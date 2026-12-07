
import csv
import random

from base_utils import personality_tag_list, hobby_tag_list

def calculate_bm25_score(tf, doc_len):
    k1 = 2
    b = 0.8
    return (k1+1) * 1.0 * tf / (k1 * (1-b + b * doc_len*1.0/6.0) + tf)

def generate_tag_list(tag_list, tag_len=10, rng=None):
    if not tag_list:
        return []
    rng = rng or random
    choose_len = rng.randint(0, min(tag_len, len(tag_list)))
    return rng.sample(tag_list, choose_len)


def _write_csv(path, columns, rows):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)


def generate_user_tag_info(personality_path, hobby_path, user_count=260, seed=42):
    """生成两张用户标签宽表 CSV（列顺序严格按 base_utils 标签池）。

    - user_tag_personality.csv: user_id, score, <性格标签列...>，每个用户一行，
      score 用 bm_score（按选中性格标签数计算）写入，选中的标签列置 1，其余 0。
    - user_tag_hobby.csv: user_id, <爱好标签列...>，选中的标签列置 1，其余 0。

    单一 rng 贯穿整轮生成，保证不同用户抽到不同标签组合且结果可复现。
    仅用标准库 csv，无需 pandas。
    """
    rng = random.Random(seed)

    personality_columns = ["user_id", "score"] + list(personality_tag_list)
    hobby_columns = ["user_id"] + list(hobby_tag_list)

    personality_rows = []
    hobby_rows = []
    for uid in range(1, user_count + 1):
        personal_selected = generate_tag_list(personality_tag_list, 10, rng)
        hobby_selected = generate_tag_list(hobby_tag_list, 5, rng)
        bm_score = calculate_bm25_score(1, len(personal_selected))

        p_row = {"user_id": uid, "score": round(bm_score, 6)}
        for tag in personality_tag_list:
            p_row[tag] = 1 if tag in personal_selected else 0
        personality_rows.append(p_row)

        h_row = {"user_id": uid}
        for tag in hobby_tag_list:
            h_row[tag] = 1 if tag in hobby_selected else 0
        hobby_rows.append(h_row)

    _write_csv(personality_path, personality_columns, personality_rows)
    _write_csv(hobby_path, hobby_columns, hobby_rows)
