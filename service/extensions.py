
from flask import Flask, jsonify, request, g

import base_utils
from base_utils import *
from utils.db_utils import execute_sql, insert_data_by_sql
from wechat import wechat_bp
import json
import datetime

from utils.redis_utils import redis_publish
from utils.upload_utils import s3

app = Flask(__name__)

# 免登录接口：登录本身、以及游客可浏览的推荐列表
PUBLIC_PATHS = {'/api/wechat/login', '/api/get_user_profile'}

@app.before_request
def authenticate():
    """除白名单外，所有 /api/ 接口校验 Bearer token，身份写入 g.current_user_id。"""
    if request.path not in PUBLIC_PATHS and request.path.startswith('/api/'):
        header = request.headers.get('Authorization', '')
        token = header[7:].strip() if header.startswith('Bearer ') else ''
        if not token:
            return jsonify({"error": "未登录，请先登录"}), 401
        rows = execute_sql(
            "select user_id from auth_token where token = ? and expires_at > datetime('now')",
            (token,)
        )
        if not rows:
            return jsonify({"error": "登录已过期，请重新登录"}), 401
        g.current_user_id = rows[0][0]


@app.route('/api/get_user_profile', methods=['GET'])
def get_user_profile():
    gender = request.args.get('gender', type=int)
    if gender is None:
        return jsonify({"error": "gender is required"}), 400
    rows = execute_sql("select * from user_profile where gender = ? and recommend_score>0 order by recommend_score desc", (gender,))
    result = [dict(row) for row in rows]
    return jsonify(result)

@app.route('/api/profile', methods=['GET'])
def get_profile():
    rows = execute_sql("select * from user_profile where id = ?", (g.current_user_id,))
    result = [dict(row) for row in rows]
    return jsonify(result)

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
        if value is None or value == '':
            continue
        if key in ALLOWED_INT:
            try:
                value = int(value)
            except (ValueError, TypeError):
                continue

        update_stmt_list.append(key + " = ?")
        params.append(value)
    if not update_stmt_list:
        return jsonify({"error": "没有可更新字段"}), 400
    params.append(user_id)
    execute_sql("update user_profile set " + ", ".join(update_stmt_list) + " where id = ?", tuple(params))
    return jsonify({"result": "success"})

@app.route('/api/upload_image', methods=['POST'])
def upload_image():

    ALLOWED = {"image/jpeg": ".jpg", "image/png": ".png"}
    f = request.files.get("file")  # 字段名要和 wx.uploadFile 的 name 一致
    if not f:
        return jsonify(code=1, msg="没有收到文件"), 400
    if f.mimetype not in ALLOWED:
        return jsonify(code=1, msg="不支持的类型"), 400

    # s3.create_bucket(Bucket="pics")  # 已存在会抛错，自己 try/except
    import uuid
    file_name = uuid.uuid4().hex + ".jpg"
    s3.upload_fileobj(
        Fileobj=f.stream, Bucket = "pics", Key = file_name,
        ExtraArgs={"ContentType": f.mimetype})
    print(file_name)
    return jsonify({"image_url": file_name})

@app.route('/api/recommend/reaction', methods=['POST'])
def set_action():
    body = request.get_json(silent=True) or {}
    sender_id = g.current_user_id
    receiver_id = body.get("receiver_id")
    action = body.get("action")
    if receiver_id is None or action is None:
        return jsonify({"error": "receiver_id 和 action 必填"}), 400
    insert_data_by_sql(
        "insert into user_action_log(sender_id, receiver_id, action) values (?, ?, ?)",
        (sender_id, receiver_id, action)
    )
    return jsonify({"status": "success"})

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
    return jsonify(result)

@app.route('/api/get_chat_history', methods=['GET'])
def get_user_chat_list():
    user_id = g.current_user_id
    target_id = request.args.get('target_id', type=int)
    limit = request.args.get('limit', type=int)
    before_id = request.args.get('before_id', type=int)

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
        return jsonify([dict(row) for row in rows])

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
    sql += " order by id desc limit ?"
    params.append(page_size + 1)
    rows = execute_sql(sql, tuple(params))
    has_more = len(rows) > page_size
    items = [dict(row) for row in rows[:page_size]]
    items.reverse()
    return jsonify({"list": items, "has_more": has_more})

@app.route('/api/send_message', methods=['POST'])
def send_message():
    body = request.get_json(silent=True) or {}
    sender_id = g.current_user_id
    receiver_id = body.get("receiver_id")
    content = body.get("content")
    if not content or not receiver_id:
        return jsonify({"error": "content 和 receiver_id 必填"}), 400
    insert_data_by_sql(
        "insert into user_chat_log(sender_id, receiver_id, content) values (?, ?, ?)",
        (sender_id, receiver_id, content)
    )

    message = {
        "from": sender_id,
        "to": receiver_id,
        "content": content,
        "time": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    }

    redis_publish(base_utils.REDIS_CHAT_PREFIX + str(receiver_id), json.dumps(message, ensure_ascii=False))
    return jsonify(message)

@app.route('/api/set_read', methods=['POST'])
def set_read():
    body = request.get_json(silent=True) or {}
    sender_id = body.get("sender_id")
    receiver_id = g.current_user_id
    if sender_id is None:
        return jsonify({"error": "sender_id 必填"}), 400
    execute_sql(
        "update user_chat_log set read = 1 where sender_id = ? and receiver_id = ? "
        "and (read = 0 or read is null)",
        (sender_id, receiver_id)
    )
    return jsonify({"status": "success"})
app.register_blueprint(wechat_bp)

