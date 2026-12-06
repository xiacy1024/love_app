
from smart_chat_agent.personality_tag_score.dimension_score_api import personality_dimention_node
from smart_chat_agent.personality_tag_score.dimension_utils import *
from smart_chat_agent.base import get_emb_sim_dic

PERSONALITY_DIM_WEIGHT = 0.7
PERSONALITY_TAG_SIMILARITY_WEIGHT = 0.3

def get_dim_tag_score_dic(prefered_list, not_prefered_list):
    personality_preference_dic = {
        "personality_prefered": prefered_list,
        "personality_not_prefered": not_prefered_list
    }
    print("用户性格偏好：", personality_preference_dic)
    personality_dimension_dic = personality_dimention_node(personality_preference_dic)
    print("期望性格维度分值：", personality_dimension_dic)
    personality_dimension_dic = {key: personality_dimension_dic[key]
         for key in personality_dimension_dic if personality_dimension_dic[key] > 0
    }
    dim_map_dic = {
        '外向': extra_dim_dic, '内向': intra_dim_dic, '计划性': judge_dim_dic, '开放性': open_dim_dic, '宜人性': agreeable_dic, '情绪稳定性': stable_dic}

    dim_tag_score_dic = {}
    for dim_key in personality_dimension_dic:
        dim_score = personality_dimension_dic[dim_key]
        for tag_key in dim_map_dic[dim_key]:
            dim_tag_score_dic[tag_key] = dim_tag_score_dic.get(tag_key, 0) + dim_score
    return dim_tag_score_dic

def get_emb_sim(description, check = True):
    sim_tag_dic = get_emb_sim_dic(description)
    sim_tag_items = list(sim_tag_dic.items())
    sim_tag_items.sort(key=lambda x: x[1], reverse=True)
    output_list = [ item[0] for item in sim_tag_items[:5] if item[1]>0.55]

    return output_list

def get_similar_tags(preference_list):
    similar_tag_list = []
    for desc in preference_list:
        similar_tag_list.extend(get_emb_sim(desc))
    return list(set(similar_tag_list))

def get_personality_score(row, dim_tag_score_dic, similar_tag_list):

    dim_score = 0
    tag_similarity_score = 0

    for tag_key in dim_tag_score_dic.keys():
        dim_score += row[tag_key + "_score"] * dim_tag_score_dic[tag_key]
    for tag_key in similar_tag_list:
        tag_similarity_score += row[tag_key + "_score"]
    return dim_score * PERSONALITY_DIM_WEIGHT + tag_similarity_score * PERSONALITY_TAG_SIMILARITY_WEIGHT
