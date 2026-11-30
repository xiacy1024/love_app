
from utils.init_utils.tag_list import personal_tag_list, hobby_tag_list, game_tag_list
import pandas as pd

import random


def calculate_bm25_score(tf, doc_len):
    k1 = 2
    b = 0.8
    return (k1+1) * 1.0 * tf / (k1 * (1-b + b * doc_len*1.0/6.0) + tf)

def generate_tag_list(tag_list, tag_len=10, rng=None):
    """从标签池随机取 0~tag_len 个；rng 由调用方传入以推进随机序列。"""
    if not tag_list:
        return []
    rng = rng or random
    choose_len = rng.randint(0, min(tag_len, len(tag_list)))
    return rng.sample(tag_list, choose_len)


def generate_user_tag_info(user_tag_path, user_count=4000, seed=42):
    """生成用户标签 CSV。

    - 数据局部构造，避免模块级可变字典在多次调用间累积
    - 单一 rng 贯穿整轮生成，保证不同用户抽到不同标签组合且结果可复现
    """
    rng = random.Random(seed)
    data_dic = {"user_id": [], "tag_type": [], "tag_name": []}

    for idx in range(1, user_count + 1):
        personal_selected = generate_tag_list(personal_tag_list, 10, rng)
        bm_score = calculate_bm25_score(1, len(personal_selected))
        hobby_selected = generate_tag_list(hobby_tag_list, 5, rng)
        game_selected = generate_tag_list(game_tag_list, 5, rng)
        personal_len = len(personal_selected)
        hobby_len = len(hobby_selected)
        game_len = len(game_selected)
        data_dic["user_id"].extend([idx] * (personal_len + hobby_len + game_len))
        data_dic["tag_type"].extend([1] * personal_len + [2] * hobby_len + [3] * game_len)
        data_dic["tag_name"].extend(personal_selected + hobby_selected + game_selected)

    data = pd.DataFrame(data_dic)
    data.to_csv(user_tag_path, index=False, encoding="utf-8-sig", na_rep="")  # utf-8-sig：Excel 打开不乱码

