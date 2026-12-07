# create table
# generate data

import os

from base_utils import get_abs_path, personality_tag_list, hobby_tag_list
from utils.db_utils import load_csv_to_db, execute_sql
from utils.init_utils.create_table import init_create_table
from utils.init_utils.generate_user import generate_user_profile
from utils.init_utils.generate_tags import generate_user_tag_info

init_create_table()

user_profile_path = get_abs_path("data/user_profile.csv")
personality_path = get_abs_path("data/user_tag_personality.csv")
hobby_path = get_abs_path("data/user_tag_hobby.csv")

if not os.path.exists(user_profile_path):
    generate_user_profile(user_profile_path)
    execute_sql("delete from user_profile")
    load_csv_to_db(user_profile_path, "user_profile", 14)

if not os.path.exists(personality_path) or not os.path.exists(hobby_path):
    generate_user_tag_info(personality_path, hobby_path)

    execute_sql("delete from user_tag_personality")
    personality_columns = ["user_id", "score"] + list(personality_tag_list)
    load_csv_to_db(personality_path, "user_tag_personality",
                   len(personality_columns), personality_columns)

    execute_sql("delete from user_tag_hobby")
    hobby_columns = ["user_id"] + list(hobby_tag_list)
    load_csv_to_db(hobby_path, "user_tag_hobby",
                   len(hobby_columns), hobby_columns)
