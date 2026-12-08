
from utils.db_utils import execute_sql
from base_utils import personality_tag_list, hobby_tag_list
from smart_chat_agent.base import *
from pydantic import BaseModel, Field
import json
PERSONALITY_WEIGHT = 0.8
HOBBY_WEIGHT = 0.2

import pandas as pd

from smart_chat_agent.personality_tag_score.personality_score import get_dim_tag_score_dic, get_similar_tags, get_personality_score_stmt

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

def get_preference_tag_from_llm(query_list, target_tag_list):
    prompt = """
    你需要把query中的元素内容匹配到target里面，如果能匹配到的就返回target中的命中元素，不能匹配到的就丢弃。
    返回结果为被命中的target元素列表"""
    content = json.dumps({ "query": query_list, "target": target_tag_list},  ensure_ascii=False)
    messages = [
        {"role": "system", "content": prompt},
        {"role": "user", "content": f"请处理以下数据：\n{content}"}
    ]
    class TagTargetOutput(BaseModel):
        target_tag_list: list[str] = Field(description = "目标标签列表")

    structured_llm = llm.with_structured_output(TagTargetOutput, method="function_calling")
    result = structured_llm.invoke(messages)
    return result

def get_recommendation_by_preference(target_gender: int, user_preference: dict):
    select_base_sql = "select p.*"#, p_tag.*, h_tag.*"
    from_sql = "from user_profile p"
    from_sql += " left join user_tag_personality p_tag on p.id = p_tag.user_id "
    from_sql += " left join user_tag_hobby h_tag on p.id = h_tag.user_id "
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
        age_key = "CAST(strftime('%Y', 'now') AS INTEGER) - CAST(strftime('%Y', birthday) AS INTEGER)"
        filter_key = key if key != "age" else age_key
        if key_valid(key, user_preference):
            result = get_preference_range_from_llm(prompt_dic[key], user_preference[key])
            if key_valid("min", result.model_dump()):
                where_sql += f" and {filter_key} >= ?"
                params += (result.min,)
            if key_valid("max", result.model_dump()):
                where_sql += f" and {filter_key} <= ?"
                params += (result.max,)

    personality_score_stmt = "0.0"
    if key_valid("personality_prefered", user_preference) \
            or key_valid("personality_not_prefered", user_preference):
        personality_prefered_list = user_preference.get("personality_prefered", [])
        personality_not_prefered_list = user_preference.get("personality_not_prefered", [])

        target_personality_res = []
        if os.getenv("SMART_CHAT_PERSONALITY_CHECK", False):
            target_personality_res = get_preference_tag_from_llm(
                user_preference["personality_prefered"], personality_tag_list).model_dump().get("target_tag_list", [])
        dim_tag_score_dic = get_dim_tag_score_dic(personality_prefered_list, personality_not_prefered_list)
        similar_tag_list = get_similar_tags(personality_prefered_list, target_personality_res)
        personality_score_stmt = get_personality_score_stmt(dim_tag_score_dic, similar_tag_list)

    hobby_score_stmt = "0.0"
    if key_valid("hobby_prefered", user_preference):
        target_hobby_res = get_preference_tag_from_llm(user_preference["hobby_prefered"], hobby_tag_list)
        if target_hobby_res and "target_tag_list" in target_hobby_res.model_dump() and target_hobby_res.target_tag_list:
            target_hobby_list = target_hobby_res.model_dump().get("target_tag_list", [])
            target_sum = "(" + '+'.join([ "h_tag.%s" % target_tag for target_tag in target_hobby_list ]) + ")"
            user_sum = "(" + '+'.join([ "h_tag.%s" % user_tag for user_tag in hobby_tag_list ]) + ")"
            hobby_score_stmt = f"{target_sum}*1.0/{user_sum}"

    select_sub_sql = (f" {select_base_sql}, "
        f"({personality_score_stmt} * {PERSONALITY_WEIGHT} + {hobby_score_stmt} * {HOBBY_WEIGHT})*p_tag.score as preference_score "
        f"{from_sql} {where_sql}")
    select_final_sql = (f" select * from ({select_sub_sql})t1 order by preference_score desc limit 20")

    candidate_res = execute_sql(select_final_sql, params)

    return candidate_res




