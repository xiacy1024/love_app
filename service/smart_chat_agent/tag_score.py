import json

import pandas as pd

PERSONALITY_WEIGHT = 0.7
HOBBY_WEIGHT = 0.3


from agent.personality.embedded_tag import get_emb_sim


def calculate_score(row, preference_json):
    personality_tags, hobby_tags, game_tags = row["personality_tags"], row["hobby_tags"], row["game_tags"]
    hobby_tag_score = len(set(hobby_tags.split(",").intersection(preference_json.get("hobby_prefered", []))))
    game_tag_score = len(set(game_tags.split(",").intersection(preference_json.get("game_prefered", []))))

    print(row["personality_tags"])
    return 0.0


def main():
    with open("data/preference.json", "r", encoding='utf-8') as f:
        preference_json = json.load(f)

    dim_tag_score_dic = get_dim_tag_score_dic(preference_json.get("personality_prefered", []),
                          preference_json.get("personality_not_prefered", []))
    similar_tag_list = get_similar_tags(preference_json.get("personality_prefered", []))

    print("期望性格维度分值：", dim_tag_score_dic)
    print("sbert匹配的所有性格标签：%s" % ",".join(similar_tag_list))

    def get_intersect_cnt(candidate_tag_str, preference_list):
        if candidate_tag_str != candidate_tag_str:
            return 0
        return len(set(candidate_tag_str.split(",")).intersection(preference_list))

    data["personality_score"] = data.apply(lambda row:
            get_personality_score(row, dim_tag_score_dic, similar_tag_list), axis = 1)
    data["hobby_score"] = data["hobby_tags"].apply(
        lambda x: get_intersect_cnt(x, preference_json.get("hobby_prefered", [])))
    if data["hobby_score"].max() != 0.0:
        data["hobby_score"] = data["hobby_score"]*1.0/(data["hobby_score"].max())
    data["game_score"] = data["game_tags"].apply(
        lambda x: get_intersect_cnt(x, preference_json.get("game_score", [])))
    if data["game_score"].max() != 0.0:
        data["game_score"] = data["game_score"] * 1.0 / (data["game_score"].max())
    data["score"] = data["personality_score"] * PERSONALITY_WEIGHT + data["hobby_score"] * HOBBY_WEIGHT + data["game_score"] * GAME_WEIGHT

    top_personal_tags = data.sort_values("score", ascending=False).head(10)["personality_tags"]
    print("\n最终top10用户的性格标签：")
    for tag in top_personal_tags:
        print(tag)
