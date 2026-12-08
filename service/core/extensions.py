
import logging

from flask import Flask, request, g
from werkzeug.exceptions import HTTPException
from botocore.exceptions import ClientError, BotoCoreError

import base_utils
from base_utils import personality_tag_list, hobby_tag_list
from utils.db_utils import execute_sql, insert_data_by_sql, get_conn
from utils.response import ok, fail
from core.wechat import wechat_bp
import json
import datetime
import os

from utils.redis_utils import redis_publish
from utils.upload_utils import s3

app = Flask(__name__)
logger = logging.getLogger(__name__)

MAX_UPLOAD_SIZE = 10 * 1024 * 1024  # 上传大小上限 10MB


#@app.errorhandler(Exception)
def handle_error(error):
    """兜底错误处理：框架级异常也统一返回 {code, message, data}，避免 HTML 500。"""
    if isinstance(error, HTTPException):
        status = error.code or 500
        # 4xx 可以把描述给前端，5xx 不暴露内部细节
        message = str(error.description) if status < 500 else '服务器内部错误'
        return fail(message, status, status)
    return fail('服务器内部错误', 500, 500)

# 免登录接口：登录本身、以及游客可浏览的推荐列表
PUBLIC_PATHS = {'/api/wechat/login', '/api/get_user_profile'}

@app.before_request
def authenticate():
    """除白名单外，所有 /api/ 接口校验 Bearer token，身份写入 g.current_user_id。
    注意：/api/user_tag 的 GET 用于游客读取他人标签，可免登录；
    但 POST 必须登录，因为要从 token 解析当前 user_id。"""
    is_public = request.path in PUBLIC_PATHS or (
        request.path == '/api/user_tag' and request.method == 'GET'
    )
    if not is_public and request.path.startswith('/api/'):
        header = request.headers.get('Authorization', '')
        token = header[7:].strip() if header.startswith('Bearer ') else ''
        if not token:
            return fail("未登录，请先登录", 401, 401)
        rows = execute_sql(
            "select user_id from auth_token where token = ? and expires_at > datetime('now')",
            (token,)
        )
        if not rows:
            return fail("登录已过期，请重新登录", 401, 401)
        g.current_user_id = rows[0][0]


@app.route('/api/get_user_profile', methods=['GET'])
def get_user_profile():
    gender = request.args.get('gender', type=int)
    if gender is None:
        return fail("gender is required", 400, 400)
    rows = execute_sql("select * from user_profile where gender = ? and recommend_score>0 order by recommend_score desc", (gender,))
    result = [dict(row) for row in rows]
    return ok(result)

@app.route('/api/profile', methods=['GET'])
def get_profile():
    rows = execute_sql("select * from user_profile where id = ?", (g.current_user_id,))
    result = [dict(row) for row in rows]
    return ok(result)

@app.route('/api/profile', methods=['POST'])
def set_profile():
    body = request.get_json(silent=True) or {}
    user_id = g.current_user_id
    ALLOWED_STR = ["name", "birthday", "current_city", "job", "school", "self_intro", "image_url"]
    ALLOWED_INT = ["gender", "education", "height", "income"]
    update_stmt_list = []
    params = []
    for key in ALLOWED_STR + ALLOWED_INT:
        if key not in body:
            continue
        value = body[key]
        # 允许用空字符串/0 清空字段；只有 None（显式未提供）才跳过
        if value is None:
            continue
        if key in ALLOWED_INT:
            if isinstance(value, str) and value.strip() == '':
                value = None   # 数字字段清空 -> NULL
            else:
                try:
                    value = int(value)
                except (ValueError, TypeError):
                    continue

        update_stmt_list.append(key + " = ?")
        params.append(value)
    if not update_stmt_list:
        return fail("没有可更新字段", 400, 400)
    params.append(user_id)
    execute_sql("update user_profile set " + ", ".join(update_stmt_list) + " where id = ?", tuple(params))
    return ok()

@app.route('/api/upload_image', methods=['POST'])
def upload_image():

    ALLOWED = {"image/jpeg": ".jpg", "image/png": ".png"}
    f = request.files.get("file")  # 字段名要和 wx.uploadFile 的 name 一致
    if not f:
        return fail("没有收到文件", 400, 400)
    if f.mimetype not in ALLOWED:
        return fail("不支持的类型", 400, 400)

    if f.content_length and f.content_length > MAX_UPLOAD_SIZE:
        return fail("图片过大，请控制在 10MB 以内", 400, 400)

    import uuid
    # 按真实类型决定扩展名，避免 PNG 被存成 .jpg
    file_name = uuid.uuid4().hex + ALLOWED[f.mimetype]
    try:
        s3.upload_fileobj(
            Fileobj=f.stream, Bucket="pics", Key=file_name,
            ExtraArgs={"ContentType": f.mimetype})
    except (ClientError, BotoCoreError) as error:
        logger.error("上传图片失败: %s", error)
        return fail("上传失败，请稍后重试", 500, 500)
    return ok({"image_url": file_name})

@app.route('/api/recommend/reaction', methods=['POST'])
def set_action():
    body = request.get_json(silent=True) or {}
    sender_id = g.current_user_id
    receiver_id = body.get("receiver_id")
    action = body.get("action")
    if receiver_id is None or action is None:
        return fail("receiver_id 和 action 必填", 400, 400)
    insert_data_by_sql(
        "insert into user_action_log(sender_id, receiver_id, action) values (?, ?, ?)",
        (sender_id, receiver_id, action)
    )
    return ok()

@app.route('/api/get_like_list', methods=['GET'])
def get_user_like_list():
    user_id = g.current_user_id
    rows = execute_sql("""
        select p.* from user_profile p 
        inner join user_action_log ac
            on p.id = ac.receiver_id
        where ac.sender_id = ? and ac.action = 1 order by ac.create_time desc
    """, (user_id,))
    result = [dict(row) for row in rows]
    # result.sort(key= lambda item: item["recommend_score"], reverse=True)
    return ok(result)

@app.route('/api/get_chat_history', methods=['GET'])
def get_user_chat_list():
    user_id = g.current_user_id
    target_id = request.args.get('target_id', type=int)
    limit = request.args.get('limit', type=int)
    before_id = request.args.get('before_id', type=int)
    after_id = request.args.get('after_id', type=int)

    # 兼容旧调用（会话列表、未读同步）：不传 limit 时仍返回全量裸数组
    if not limit:
        if target_id:
            rows = execute_sql("""
            select * from user_chat_log chat
            where (sender_id = ? and receiver_id = ?)
            or (receiver_id = ? and sender_id = ?)
            order by create_time desc
            """, (user_id, target_id, user_id, target_id))
        else:
            rows = execute_sql("""
            select * from user_chat_log
            where sender_id = ? or receiver_id = ?
            order by create_time desc
            """, (user_id, user_id))
        return ok([dict(row) for row in rows])

    # 分页模式：以自增 id 为游标向前翻（比 create_time 稳定，避免同秒多条丢失）
    # 多取一条判断 has_more，倒序取出的结果反转成时间正序（旧→新）交给前端
    page_size = min(max(limit, 1), 100)
    sql = "select * from user_chat_log where "
    params = []
    if target_id:
        sql += "((sender_id = ? and receiver_id = ?) or (receiver_id = ? and sender_id = ?))"
        params.extend([user_id, target_id, user_id, target_id])
    else:
        sql += "(sender_id = ? or receiver_id = ?)"
        params.extend([user_id, user_id])
    if before_id:
        sql += " and id < ?"
        params.append(before_id)
    if after_id:
        sql += " and id > ?"
        params.append(after_id)
    sql += " order by id desc limit ?"
    params.append(page_size + 1)
    rows = execute_sql(sql, tuple(params))
    has_more = len(rows) > page_size
    items = [dict(row) for row in rows[:page_size]]
    items.reverse()
    return ok({"list": items, "has_more": has_more})

@app.route('/api/send_message', methods=['POST'])
def send_message():
    body = request.get_json(silent=True) or {}
    sender_id = g.current_user_id     #body.get("sender_id")
    receiver_id = body.get("receiver_id")
    content = body.get("content")
    if not content or not receiver_id:
        return fail("content 和 receiver_id 必填", 400, 400)
    create_time = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    msg_id = insert_data_by_sql(
        "insert into user_chat_log(sender_id, receiver_id, content, create_time) values (?, ?, ?, ?)",
        (sender_id, receiver_id, content, create_time)
    )

    # 带上数据库真实 id/create_time：前端去重与锚点定位可直接使用
    message = {
        "id": msg_id,
        "sender_id": sender_id,
        "receiver_id": receiver_id,
        "content": content,
        "time": create_time,
        "create_time": create_time,
    }

    redis_publish(base_utils.REDIS_CHAT_PREFIX + str(receiver_id), json.dumps(message, ensure_ascii=False))
    return ok(message)

@app.route('/api/set_read', methods=['POST'])
def set_read():
    body = request.get_json(silent=True) or {}
    sender_id = body.get("sender_id")
    receiver_id = g.current_user_id
    if sender_id is None:
        return fail("sender_id 必填", 400, 400)
    execute_sql(
        "update user_chat_log set read = 1 where sender_id = ? and receiver_id = ? "
        "and (read = 0 or read is null)",
        (sender_id, receiver_id)
    )
    return ok()


def _tag_names_from_row(row, columns, table_columns):
    """把宽表行中值为 1 的列转成标签名列表。"""
    if not row:
        return []
    tags = []
    for col in columns:
        # 列名来自 base_utils 白名单，可直接索引 sqlite3.Row
        if col in table_columns and row[col] == 1:
            tags.append(col)
    return tags


@app.route('/api/user_tag', methods=['GET'])
def get_user_tag():
    """按 user_id 查询性格/爱好标签，返回 {personality: [...], hobby: [...]}。"""
    user_id = request.args.get('user_id', type=int)
    if user_id is None:
        return fail("user_id is required", 400, 400)

    table_columns = {
        'user_tag_personality': [r[1] for r in execute_sql("PRAGMA table_info(user_tag_personality)")],
        'user_tag_hobby': [r[1] for r in execute_sql("PRAGMA table_info(user_tag_hobby)")],
    }
    p_rows = execute_sql("select * from user_tag_personality where user_id = ?", (user_id,))
    h_rows = execute_sql("select * from user_tag_hobby where user_id = ?", (user_id,))
    return ok({
        "personality": _tag_names_from_row(p_rows[0] if p_rows else None,
                                           personality_tag_list, table_columns['user_tag_personality']),
        "hobby": _tag_names_from_row(h_rows[0] if h_rows else None,
                                     hobby_tag_list, table_columns['user_tag_hobby']),
        "score": p_rows[0]["score"] if p_rows else None,
    })


@app.route('/api/user_tag', methods=['POST'])
def set_user_tag():
    """更新当前登录用户的标签：先删旧行，再按白名单把选中标签列置 1。"""
    body = request.get_json(silent=True) or {}
    user_id = g.current_user_id
    personality = body.get("personality", [])
    hobby = body.get("hobby", [])
    if not isinstance(personality, list) or not isinstance(hobby, list):
        return fail("personality 和 hobby 必须是数组", 400, 400)

    personality = [t for t in personality if t in personality_tag_list]
    hobby = [t for t in hobby if t in hobby_tag_list]
    # 数量上限：性格最多 10 个，爱好最多 8 个
    if len(personality) > 10:
        return fail("性格标签最多选择 10 个", 400, 400)
    if len(hobby) > 8:
        return fail("爱好标签最多选择 8 个", 400, 400)

    conn = None
    try:
        conn = get_conn()
        with conn:
            conn.execute("delete from user_tag_personality where user_id = ?", (user_id,))
            conn.execute("delete from user_tag_hobby where user_id = ?", (user_id,))
            if personality:
                # score 与初始化保持一致：按选中性格标签数计算 bm_score
                from utils.init_utils.generate_tags import calculate_bm25_score
                score = round(calculate_bm25_score(1, len(personality)), 6)
                cols = ["user_id", "score"] + list(personality)
                placeholders = ", ".join(["?"] * len(cols))
                conn.execute(
                    "insert into user_tag_personality (%s) values (%s)" % (", ".join('"' + c + '"' for c in cols), placeholders),
                    [user_id, score] + [1] * len(personality)
                )
            if hobby:
                cols = ["user_id"] + list(hobby)
                placeholders = ", ".join(["?"] * len(cols))
                conn.execute(
                    "insert into user_tag_hobby (%s) values (%s)" % (", ".join('"' + c + '"' for c in cols), placeholders),
                    [user_id] + [1] * len(hobby)
                )
    except Exception as error:
        logger.error("保存用户标签失败: %s", error)
        return fail("保存失败，请稍后重试", 500, 500)
    finally:
        if conn is not None:
            conn.close()

    return ok({"personality": personality, "hobby": hobby})


app.register_blueprint(wechat_bp)
if os.getenv("SMART_CHAT_ENABLED", False):
    from core.smart_chat import smart_chat_bp
    app.register_blueprint(smart_chat_bp)

