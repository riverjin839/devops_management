import os

os.environ.setdefault("DEBUG", "true")  # 테스트용 SECRET_KEY 로 lifespan 이 뜨게 한다

# 운영 DB 보호 가드(DB 이름에 test 가 없으면 중단)와 기본 환경변수를 코어 테스트와 똑같이 쓴다.
from tests.conftest import pytest_configure  # noqa: E402,F401
