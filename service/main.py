
import extensions
from extensions import app

import logging
import os

from utils.init_utils.create_table import init_create_table
init_create_table()

import ws_module

if __name__ == '__main__':
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", 8000))
    # debug 的 reloader 会让 WS 路由重复注册、连接不稳；默认关闭，需要时显式开启
    debug = os.getenv("FLASK_DEBUG", "0") == "1"
    logging.basicConfig(level=logging.DEBUG if debug else logging.INFO)
    app.run(debug=debug, host=host, port=port, threaded=True)