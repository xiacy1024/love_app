from flask import Blueprint, request
import requests
import secrets
import datetime
from utils.db_utils import execute_sql, insert_data_by_sql, get_profile_by_userid
from utils.response import ok, fail

TOKEN_EXPIRE_DAYS = 7

wechat_bp = Blueprint('wechat', __name__, url_prefix='/api/wechat')

import os
APP_ID = os.environ.get("WECHAT_APP_ID")
APP_SECRET = os.environ.get("WECHAT_APP_SECRET")

def issue_token(user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    expire_at = (datetime.datetime.now() + datetime.timedelta(days=TOKEN_EXPIRE_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
    insert_data_by_sql(
        "insert into auth_token (token, user_id, expires_at) values (?, ?, ?)",
        (token, user_id, expire_at)
    )
    return token


def code_to_openid(code: str) -> dict:
    """
    """
    url = "https://api.weixin.qq.com/sns/jscode2session"
    params = {
        "appid": APP_ID,
        "secret": APP_SECRET,
        "js_code": code,
        "grant_type": "authorization_code",  # 固定值
    }

    # 设置超时，避免微信接口异常时阻塞服务
    resp = requests.get(url, params=params, timeout=(3, 5))
    data = resp.json()

    if data.get("errcode"):
        raise ValueError(f"微信接口错误 [{data['errcode']}]: {data.get('errmsg')}")

    openid = data["openid"]
    result = execute_sql("select user_id from auth_wechat where open_id = ?", (openid,))
    if len(result) == 0:
        user_id = insert_data_by_sql("insert into user_profile (name) values (?)", (None,))
        insert_data_by_sql(
            "insert into auth_wechat (open_id, user_id) values (?, ?)",
            (openid, user_id)
        )
        return {"user_id": user_id, "token": issue_token(user_id)}
    else:
        user_id = result[0][0]
        profile_res = get_profile_by_userid(user_id)
        if len(profile_res) == 1:
            profile_row = get_profile_by_userid(result[0][0])[0]
            profile = dict(profile_row)
            profile["user_id"] = profile["id"]
            profile["token"] = issue_token(profile["user_id"])
            return profile
        else:
            insert_data_by_sql("insert into user_profile (id) values (?)", (user_id,))
            return {"user_id": user_id, "token": issue_token(user_id)}


@wechat_bp.route('/login', methods=['POST'])
def login():
    body = request.get_json(silent=True) or {}
    if not body.get("code"):
        return fail("缺少 code 参数", 400, 400)

    try:
        return ok(code_to_openid(body["code"]))
    except ValueError as e:
        return fail(str(e), 401, 401)
    except requests.RequestException:
        return fail("网络请求微信接口失败", 500, 500)
