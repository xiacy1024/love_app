from flask import Flask, Blueprint, request
from flask_sock import Sock
# from extensions import sock

# ws_bp = Blueprint('ws', __name__)
import redis
import traceback
import json
import time
import threading
from utils.redis_utils import get_redis
from utils.db_utils import execute_sql
from base_utils import *

from extensions import app
sock = Sock(app)

HEARTBEAT_SEC = 25        # 心跳间隔（秒），前端按 2 个周期判定超时
POLL_TIMEOUT_SEC = 1.0    # Redis 轮询最长阻塞时间，替代 pubsub.listen() 的无限阻塞


def verify_ws_token(token, receiver_id):
    """校验 WS 身份：token 有效未过期，且 token 所属用户必须等于被订阅的 receiver_id。"""
    if not token:
        return False, '缺少登录凭证'
    rows = execute_sql(
        "select user_id from auth_token where token = ? and expires_at > datetime('now')",
        (token,)
    )
    if not rows:
        return False, '登录已过期，请重新登录'
    try:
        token_user_id = int(rows[0][0])
    except (TypeError, ValueError):
        return False, '登录凭证无效'
    if token_user_id != int(receiver_id):
        return False, '无权订阅其他用户的消息'
    return True, ''


@sock.route('/ws/get_chat_latest/<int:receiver_id>/stream')
def get_chat_latest(ws, receiver_id):
    # 鉴权：token 从 query 传入（小程序 WS 握手无法自定义 header）
    token = request.args.get('token', '')
    passed, message = verify_ws_token(token, receiver_id)
    if not passed:
        # 先推送一条可读的错误，再关闭连接；前端据此清登录态并停止重连
        try:
            ws.send(json.dumps({'type': 'auth_error', 'message': message}, ensure_ascii=False))
        except Exception:
            pass
        try:
            ws.close()
        except Exception:
            pass
        return

    channel = REDIS_CHAT_PREFIX + str(receiver_id)
    pubsub = get_redis().pubsub()
    pubsub.subscribe(channel)
    closed = threading.Event()

    # 读线程：receive() 返回 None 即客户端已关闭，精确感知断连并唤醒主循环退出
    def read_loop():
        try:
            while not closed.is_set():
                if ws.receive() is None:
                    closed.set()
                    break
        except Exception as re:
            print(f'[ws read] type={type(re).__name__}, msg={re!r}')
            closed.set()

    threading.Thread(target=read_loop, daemon=True).start()

    last_ping = time.time()
    try:
        # 非阻塞轮询：最长阻塞 1 秒，无消息时也能检查心跳与断连，避免 pubsub 泄漏
        while not closed.is_set():
            msg = pubsub.get_message(timeout=POLL_TIMEOUT_SEC)
            if msg and msg['type'] == 'message':
                ws.send(msg['data'])   # 发送失败会抛异常，由下方统一处理
                continue
            if time.time() - last_ping >= HEARTBEAT_SEC:
                ws.send(json.dumps({'type': 'ping'}, ensure_ascii=False))
                last_ping = time.time()
    except Exception as e:
        print(f'[ws closed] type={type(e).__name__}, msg={e!r}')
        traceback.print_exc()
        if isinstance(e, (ConnectionResetError, BrokenPipeError)):
            print('[ws closed] 底层 TCP 已断（客户端断网/崩溃/被代理切断）')
        elif isinstance(e, ConnectionError):
            print('[ws closed] WebSocket 层连接异常（客户端正常关闭，或 Werkzeug 开发服务器问题）')
        elif isinstance(e, redis.exceptions.ConnectionError):
            print('[ws closed] Redis 连接异常')
    finally:
        closed.set()
        try:
            ws.close()   # 唤醒阻塞在 receive() 的读线程
        except Exception:
            pass
        try:
            pubsub.close()
        except Exception as ce:
            print(f'[pubsub close] type={type(ce).__name__}, msg={ce!r}')