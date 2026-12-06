
from smart_chat_agent.base import *
from pydantic import BaseModel, Field

with open("smart_chat_agent/prompt/chat.prompt", 'r', encoding='utf-8') as f:
    chat_template_str = f.read()

class ChatTextOutput(BaseModel):
    text: str = Field(description="对话文本")

structured_llm = llm.with_structured_output(ChatTextOutput, method="function_calling")
# print("chat_template_str", chat_template_str)
import json
def chat_node(target_gender: int, hist_chat_list: list, user_preference: dict) -> dict:
    input_str = json.dumps({
        "target_gender": {1: '男', 2: '女'}.get(target_gender, ''),
        "hist_chat_list": hist_chat_list,
        "user_preference": user_preference
    },  ensure_ascii=False)
    # system_content = chat_template_str.replace("{input_json}", input_str)

    print(input_str)

    messages = [
        {"role": "system", "content": chat_template_str},
        {"role": "user", "content": f"请处理以下 JSON 数据：\n{input_str}"},
    ]

    result = structured_llm.invoke(messages)
    return result.text