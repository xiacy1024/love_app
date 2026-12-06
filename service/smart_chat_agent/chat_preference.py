
from smart_chat_agent.base import *
from pydantic import BaseModel, Field

with open("smart_chat_agent/prompt/chat_preference.prompt", 'r', encoding='utf-8') as f:
    chat_preference_template_str = f.read()

class ChatPreferenceOutput(BaseModel):
    personality_prefered: list[str] = Field(description="用户性格偏好")
    personality_not_prefered: list[str] = Field(description="用户不喜欢的性格")
    hobby_prefered: list[str] = Field(description="用户爱好偏好")
    age: str = Field(description="用户偏好的年龄")
    education: str = Field(description="用户偏好的教育程度")
    income: str = Field(description="用户偏好的收入区间")

structured_llm = llm.with_structured_output(ChatPreferenceOutput, method="function_calling")

import json
def chat_preference_node(target_gender: int, hist_chat_list: list, user_preference: dict) -> dict:
    input_str = json.dumps({
        "target_gender": {1: '男', 2: '女'}.get(target_gender, ''),
        "hist_chat_list": hist_chat_list,
        "user_preference": user_preference
    },  ensure_ascii=False)

    messages = [
        {"role": "system", "content": chat_preference_template_str},
        {"role": "user", "content": f"请处理以下 JSON 数据：\n{input_str}"},
    ]

    result = structured_llm.invoke(messages)
    return result