# 외부 릴리스 이미지 위에 소스만 덮는다 — apk·pip·kubectl·helm 다운로드가 없어 폐쇄망에서 그대로 빌드된다.
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
COPY . /app/
# 사내에서만 쓰는 파이썬 패키지가 생기면 backend/internal/requirements.txt 를 만들고 사내 PyPI 로 설치한다:
# RUN pip install --no-cache-dir --index-url http://nexus.corp.example/repository/pypi/simple -r internal/requirements.txt
CMD ["uvicorn", "internal.asgi:app", "--host", "0.0.0.0", "--port", "8000"]
