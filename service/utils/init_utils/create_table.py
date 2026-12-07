
from utils.db_utils import execute_sql, personality_tag_list, hobby_tag_list

# 标签列名来自 base_utils 标签池，用白名单校验（含中文），防止拼接注入
_TAG_WHITELIST = set(personality_tag_list) | set(hobby_tag_list)


def _safe_column(name):
    """ALTER TABLE 列名不能参数化；限定必须是标签池内的列，并用双引号包裹。"""
    if name not in _TAG_WHITELIST:
        raise ValueError("非法列名: %r" % name)
    return '"' + name + '"'

create_user_sql = """
    CREATE TABLE IF NOT EXISTS user_profile(
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        gender        INTEGER NOT NULL default 1,  -- 1 男 2 女
        name          TEXT,
        birthday      TEXT    NOT NULL default '2000-01-01',
        height        INTEGER,
        education     INTEGER,    -- 1 高中以下  2 大专  3 本科  4 硕士  5 博士
        school        text,     
        job           text,
        income        INTEGER,    -- 1 5k 以下   2 5k-10k  3 10k-20k 4 20k-50k  5 50k 以上
        current_city  text,
        image_url     text,
        self_intro    text,
        vip           INTEGER,
        recommend_score  float
    )
"""

create_tab_sql = """
    CREATE TABLE IF NOT EXISTS user_tag(
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL,
        tag_type      INTEGER NOT NULL,  -- 1 性格  2 爱好 3 游戏
        tag_name      TEXT    NOT NULL
    )
"""

create_tab_personality_sql = """
    CREATE TABLE IF NOT EXISTS user_tag_personality(
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL,
        score         float
    )
"""

create_tab_hobby_sql = """
    CREATE TABLE IF NOT EXISTS user_tag_hobby(
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL
    )
"""

create_action_sql = """
    CREATE TABLE IF NOT EXISTS user_action_log(
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id     INTEGER NOT NULL,
        receiver_id   INTEGER NOT NULL,
        action        INTEGER NOT NULL, -- 1 赞  0 不喜欢
        create_time   TEXT DEFAULT (datetime('now', 'localtime'))
    )
"""

create_chat_sql = """
    CREATE TABLE IF NOT EXISTS user_chat_log(
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id     INTEGER NOT NULL,
        receiver_id   INTEGER NOT NULL,
        content       TEXT NOT NULL, -- 1 赞  0 不喜欢
        create_time   TEXT DEFAULT (datetime('now', 'localtime')),
        read          INTEGER default 0
    )
"""

create_auth_wechat_sql = """
    CREATE TABLE IF NOT EXISTS auth_wechat(
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL,
        open_id       TEXT NOT NULL
    )    
"""

create_auth_wechat_index_sql = """
    CREATE INDEX IF NOT EXISTS auth_wechat_openid
        ON auth_wechat(open_id)
"""

create_token_sql = """
    CREATE TABLE IF NOT EXISTS auth_token(
        token      TEXT PRIMARY KEY,
        user_id    INTEGER NOT NULL,
        expires_at TEXT
    )
"""

create_user_preference = """
    CREATE TABLE IF NOT EXISTS user_preference(
        user_id                    TEXT PRIMARY KEY,
        personality_prefered       TEXT,
        personality_not_prefered   TEXT,
        hobby_prefered             TEXT,
        age                        TEXT,
        education                  TEXT,
        income                     TEXT
    )
"""

create_token_index_sql = """
    CREATE INDEX IF NOT EXISTS auth_token_user
        ON auth_token(user_id)
"""

def init_create_table():
    execute_sql(create_user_sql)
    #execute_sql(create_tab_sql)
    execute_sql(create_tab_personality_sql)
    personality_column_info = execute_sql("PRAGMA table_info(user_tag_personality)")
    personality_column_list = [ row[1] for row in personality_column_info]
    for tag in personality_tag_list:
        if tag in personality_column_list:
            continue
        execute_sql(f""" ALTER TABLE user_tag_personality ADD COLUMN {_safe_column(tag)} integer """)
    execute_sql(create_tab_hobby_sql)
    hobby_column_info = execute_sql("PRAGMA table_info(user_tag_hobby)")
    hobby_column_list = [row[1] for row in hobby_column_info]
    for tag in hobby_tag_list:
        if tag in hobby_column_list:
            continue
        execute_sql(f""" ALTER TABLE user_tag_hobby ADD COLUMN {_safe_column(tag)} integer """)
    execute_sql(create_action_sql)
    execute_sql(create_chat_sql)
    execute_sql(create_auth_wechat_sql)
    execute_sql(create_auth_wechat_index_sql)
    execute_sql(create_token_sql)
    execute_sql(create_token_index_sql)
    execute_sql(create_user_preference)