
from utils.db_utils import execute_sql
from base_utils import personal_tag_list, hobby_tag_list
from smart_chat_agent.base import *
from pydantic import BaseModel, Field
import json
PERSONALITY_WEIGHT = 0.8
HOBBY_WEIGHT = 0.2

import pandas as pd

from smart_chat_agent.personality_tag_score.personality_score import get_dim_tag_score_dic, get_similar_tags, get_personality_score

def get_preference_range_from_llm(prompt_base_str, input_str):

    prompt_requirement = \
        "输出格式为json {'min':最小值，正整数, 'max':最大值，正整数}" + \
        "不要编造信息，如果不确定就返回None"

    class PreferenceRangeOutput(BaseModel):
        min: int = Field(description = "最小值标识")
        max: int = Field(description="最大值标识")

    structured_llm = llm.with_structured_output(PreferenceRangeOutput, method="function_calling")
    messages = [
        {"role": "system", "content": prompt_base_str + prompt_requirement},
        {"role": "user", "content": f"请处理以下数据：\n{input_str}"},
    ]
    result = structured_llm.invoke(messages)
    return result

def get_preference_hobby_from_llm(query_list):
    prompt = """
    你需要把query中的元素内容匹配到target里面，如果能匹配到的就返回target中的命中元素，不能匹配到的就丢弃。
    返回结果为被命中的target元素列表"""
    content = json.dumps({ "query": query_list, "target": hobby_tag_list},  ensure_ascii=False)
    messages = [
        {"role": "system", "content": prompt},
        {"role": "user", "content": f"请处理以下数据：\n{content}"}
    ]
    class HobbyTargetOutput(BaseModel):
        target_hobby: list[str] = Field(description = "目标爱好列表")

    structured_llm = llm.with_structured_output(HobbyTargetOutput, method="function_calling")
    result = structured_llm.invoke(messages)
    return result

def get_recommendation_by_preference(target_gender: int, user_preference: dict):
    select_sql = "select p.id"
    from_sql = "from user_profile p"
    where_sql = "where gender = ? and recommend_score>0"
    params = (target_gender,)

    prompt_dic = {
        "age": "请把以下关于年龄的描述转换为数值范围.",
        "education": "请把以下关于学历的描述转换为数值范围(1 高中以下  2 大专  3 本科  4 硕士  5 博士)",
        "income": "请把以下关于收入的描述转换为数值范围(1 5k 以下   2 5k-10k  3 10k-20k 4 20k-50k  5 50k 以上)"
    }

    key_valid = lambda key, dict_item: (
            dict_item and key in dict_item and dict_item[key])

    for key in ["age", "education", "income"]:
        if key_valid(key, user_preference):
            result = get_preference_range_from_llm(prompt_dic[key], user_preference[key])
            if key_valid("min", result):
                where_sql += f" and {key} >= ?"
                params += (result["min"],)
            if key_valid("max", result):
                where_sql += f" and {key} <= ?"
                params += (result["max"],)
    cal_personality_flag = 0
    if key_valid("personality_preference", user_preference) \
            or key_valid("personality_not_preference", user_preference):
        select_sql += ", p_tag.*"
        from_sql += " left join tag_personality p_tag on p.id = p_tag.user_id "
        personality_prefered_list = user_preference.get("personality_prefered", [])
        personality_not_prefered_list = user_preference.get("personality_not_prefered", [])

        dim_tag_score_dic = get_dim_tag_score_dic(personality_prefered_list, personality_not_prefered_list)
        similar_tag_list = get_similar_tags(personality_prefered_list)
        cal_personality_flag = 1

    target_hobby_list = []
    if key_valid("hobby_prefence", user_preference):
        target_hobby_res = get_preference_hobby_from_llm(user_preference["hobby_prefence"])
        if target_hobby_res and "target_hobby" in target_hobby_res and target_hobby_res["target_hobby"]:
            target_hobby_list = target_hobby_res["target_hobby"]
    if target_hobby_list:
        select_sql += ", h_tag.*"
        from_sql += " left join tag_hobby h_tag on p.id = h_tag.user_id "

    data = pd.DataFrame(execute_sql(select_sql, params))
    data["hobby_score"] = 0.0
    data["personality_score"] = 0.0

    if target_hobby_list:
        data["hobby_score"] = data.apply(lambda row:
            sum([row[tag] for tag in target_hobby_list])*1.0/
            sum([row[tag] for tag in hobby_tag_list]), axis=1)
    if cal_personality_flag:
        data["personality_score"] = data.apply(lambda row:
            get_personality_score(row, dim_tag_score_dic, similar_tag_list), axis = 1)

    data["score"] = data["personality_score"] * PERSONALITY_WEIGHT + data["hobby_score"] * HOBBY_WEIGHT

    top_personal_tags = data.sort_values("score", ascending=False).head(10)["personality_tags"]
    print(data)
    return data







