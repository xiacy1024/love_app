"""统一 API 响应结构：{code, message, data}。

code = 0 表示成功，非 0 表示失败（与 HTTP 状态码保持一致，便于排查）。
所有接口都通过 ok() / fail() 返回，禁止再直接 jsonify 业务数据。
"""
from flask import jsonify

SUCCESS = 0


def ok(data=None, message='success'):
    """成功响应。data 可以是数组、对象或 None。"""
    return jsonify({"code": SUCCESS, "message": message, "data": data})


def fail(message, code=1, status=400):
    """失败响应。code 为业务码，status 为 HTTP 状态码。"""
    return jsonify({"code": code, "message": message, "data": None}), status
