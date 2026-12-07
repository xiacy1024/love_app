
import sqlite3
from contextlib import closing

import base_utils
from base_utils import get_abs_path, DB_PATH, personality_tag_list, hobby_tag_list

# 允许 load_csv_to_db 写入的表；表名/列名不能参数化，用白名单约束
ALLOWED_TABLES = {
    'user_profile', 'user_tag', 'user_tag_personality', 'user_tag_hobby',
    'user_action_log', 'user_chat_log', 'auth_wechat', 'auth_token'
}


def get_conn():
    # timeout + busy_timeout：并发写冲突时等待而不是立刻 database is locked
    conn = sqlite3.connect(get_abs_path(DB_PATH), timeout=30)
    conn.row_factory = sqlite3.Row        # 结果可按列名访问 row["name"]
    conn.execute("PRAGMA busy_timeout = 30000")
    # WAL：读不阻塞写、写不阻塞读，适合 Flask threaded 场景
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn

def execute_sql(sql, params=()):
    with closing(get_conn()) as conn:  # closing 保证连接关闭
        with conn:  # with 管理事务：正常 commit，异常 rollback
            cur = conn.execute(sql, params)
            return cur.fetchall()

def insert_data_by_sql(sql, params=()):
    with closing(get_conn()) as conn:  # closing 保证连接关闭
        with conn:  # with 管理事务：正常 commit，异常 rollback
            cursor = conn.cursor()
            cursor.execute(sql, params)
            return cursor.lastrowid


def _check_identifier(name):
    """表名/列名白名单校验：只允许字母、数字、下划线，且不以数字开头。"""
    if not isinstance(name, str) or not name.replace('_', '').isalnum() or name[0].isdigit():
        raise ValueError("非法标识符: %r" % name)
    return name


def load_csv_to_db(csv_path, table_name, column_cnt, column_list=None):
    import csv
    # 表名走白名单，列名校验格式，避免 f-string 拼接带来注入风险
    if table_name not in ALLOWED_TABLES:
        raise ValueError("不允许写入的表: %s" % table_name)
    table = _check_identifier(table_name)
    columns = [_check_identifier(c) for c in (column_list or [])]

    with open(csv_path, "r", encoding="utf-8") as f:
        reader = csv.reader(f)
        next(reader)  # 跳过表头
        rows = [tuple(row) for row in reader]

    placeholders = ', '.join(['?'] * column_cnt)
    if columns:
        sql = "INSERT INTO %s (%s) VALUES (%s)" % (table, ', '.join(columns), placeholders)
    else:
        sql = "INSERT INTO %s VALUES (%s)" % (table, placeholders)

    with closing(get_conn()) as conn:  # closing 保证连接关闭
        with conn:  # with 管理事务：正常 commit，异常 rollback
            conn.executemany(sql, rows)

def get_profile_by_userid(user_id):
    rows = execute_sql("select * from user_profile where id = ?", (user_id,))
    return rows