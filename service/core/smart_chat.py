
from flask import Blueprint, request

smart_chat_bp = Blueprint('smart_chat', __name__, url_prefix='/api/smart_chat')
from utils.response import ok, fail

from smart_chat_agent.chat import chat_node
from smart_chat_agent.chat_preference import chat_preference_node
from smart_chat_agent.get_recommendation import get_recommendation_by_preference

@smart_chat_bp.route('/chat', methods=['POST'])
def chat():
    body = request.get_json(silent=True) or {}
    question = chat_node(
        target_gender = body.get("target_gender", 0),
        hist_chat_list = body.get('hist_chat_list', []),
        user_preference = body.get("user_preference", {}),
    )
    return ok(question)

@smart_chat_bp.route('/chat_preference', methods=['POST'])
def chat_ans():
    body = request.get_json(silent=True) or {}
    user_preference = chat_preference_node(
        target_gender= body.get("target_gender", 0),
        hist_chat_list = body.get('hist_chat_list', []),
        user_preference = body.get("user_preference", {}),
    )
    # print("mmmmm", user_preference)
    return ok(user_preference.model_dump())

@smart_chat_bp.route('/get_recommendation', methods=['POST'])
def get_recommendation():
    body = request.get_json(silent=True) or {}
    recommend_rows = get_recommendation_by_preference(
        target_gender= body.get("target_gender", 0),
        user_preference = body.get("user_preference", {}),
    )
    recommend_result = [dict(row) for row in recommend_rows]
    return ok(recommend_result)
