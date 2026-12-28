"""사내 기동 진입점 — uvicorn internal.asgi:app

코어 앱을 그대로 불러온 뒤 사내 라우터만 덧붙인다. app/main.py 는 고치지 않는다.
모델은 lifespan(create_all) 전에 import 돼 있어야 테이블이 만들어진다 — 라우터가 모델을 import 하므로 충족된다.
"""
from app.main import app

from internal.core import AUTH
from internal.routers import asset_notes

PREFIX = "/api/v1/internal"

for module in (asset_notes,):
    app.include_router(module.router, prefix=PREFIX, dependencies=AUTH)
