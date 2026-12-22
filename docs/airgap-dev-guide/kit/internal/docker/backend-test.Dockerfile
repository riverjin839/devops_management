# export-release.sh 가 외부망 PC 에서 빌드해 반입한다 — 사내 백엔드 테스트용.
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
RUN pip install --no-cache-dir pytest pytest-asyncio
