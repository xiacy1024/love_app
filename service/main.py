
import extensions
from extensions import app

import os

from utils.init_utils.create_table import init_create_table
init_create_table()

import ws_module  # noqa: F401

if __name__ == '__main__':
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", 8000))
    app.run(debug=True, host = host, port = port, threaded=True)