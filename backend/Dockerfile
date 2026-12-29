FROM python:3.11-alpine

WORKDIR /app

# ── 폐쇄망 Nexus 프록시 지원 ──
# 사용법: docker build --build-arg ALPINE_MIRROR_URL=http://nexus:8081/repository/alpine-proxy \
#                      --build-arg PIP_INDEX_URL=http://nexus:8081/repository/pypi-proxy/simple \
#                      --build-arg PIP_TRUSTED_HOST=nexus \
#                      --build-arg KUBECTL_MIRROR_URL=http://nexus:8081/repository/kubernetes-raw/release .
ARG ALPINE_MIRROR_URL=""
ARG PIP_INDEX_URL=""
ARG PIP_TRUSTED_HOST=""
ARG KUBECTL_VERSION="v1.30.0"
ARG KUBECTL_MIRROR_URL=""
ARG HUBBLE_VERSION="v1.16.3"
ARG HUBBLE_MIRROR_URL=""
ARG HELM_VERSION="v3.16.4"
ARG HELM_MIRROR_URL=""
# mc(MinIO/AIStor client) — 대화창 도구 aistor_mc·공통 서비스 AIStor 수집이 조회 명령(ls·du·stat·admin info)에 쓴다.
# 폐쇄망이면 MC_DOWNLOAD_URL 을 Nexus raw 저장소의 mc 바이너리로. 받기 실패는 빌드를 막지 않는다(optional 의존).
ARG MC_DOWNLOAD_URL=""
ARG TARGETARCH="amd64"

# Alpine apk 미러를 Nexus 프록시로 변경 (폐쇄망)
RUN if [ -n "${ALPINE_MIRROR_URL}" ]; then \
        echo "${ALPINE_MIRROR_URL}/v$(cat /etc/alpine-release | cut -d. -f1,2)/main" > /etc/apk/repositories && \
        echo "${ALPINE_MIRROR_URL}/v$(cat /etc/alpine-release | cut -d. -f1,2)/community" >> /etc/apk/repositories; \
    fi

# 시스템 패키지 (ansible SSH 연결, kubectl 다운로드용)
# - ansible / ansible-core 는 pip 로 설치하므로 여기서는 아래 의존성만 둔다.
# - py3-cryptography 등 ansible-core 빌드 의존성은 alpine 의 python 3.11 패키지로 충당.
RUN apk add --no-cache openssh-client sshpass curl git ca-certificates \
    gcc musl-dev libffi-dev openssl-dev python3-dev cargo

# kubectl 설치 — 체커/자동업데이트에서 subprocess 로 호출
# 폐쇄망이면 KUBECTL_MIRROR_URL 로 Nexus raw 저장소를 가리키게 함
RUN set -eux; \
    BASE="${KUBECTL_MIRROR_URL:-https://dl.k8s.io/release}"; \
    curl -fsSL -o /usr/local/bin/kubectl \
        "${BASE}/${KUBECTL_VERSION}/bin/linux/${TARGETARCH}/kubectl"; \
    chmod +x /usr/local/bin/kubectl; \
    kubectl version --client --output=yaml || true

# mc 설치 (optional) — 없으면 aistor_mc 도구가 "mc 를 찾을 수 없습니다" 로 응답한다
RUN URL="${MC_DOWNLOAD_URL:-https://dl.min.io/aistor/mc/release/linux-${TARGETARCH}/mc}"; \
    if curl -fsSL -o /usr/local/bin/mc "${URL}"; then \
        chmod +x /usr/local/bin/mc; mc --version || true; \
    else \
        rm -f /usr/local/bin/mc; echo "WARN: mc 다운로드 실패(${URL}) — AIStor 조회 비활성"; \
    fi

# hubble CLI 설치 — Cilium Hubble Relay 로부터 flow 조회용
# 폐쇄망이면 HUBBLE_MIRROR_URL 로 Nexus raw 저장소를 가리키게 함
RUN set -eux; \
    BASE="${HUBBLE_MIRROR_URL:-https://github.com/cilium/hubble/releases/download}"; \
    curl -fsSL -o /tmp/hubble.tar.gz \
        "${BASE}/${HUBBLE_VERSION}/hubble-linux-${TARGETARCH}.tar.gz" \
        || curl -fsSL -o /usr/local/bin/hubble \
            "${BASE}/${HUBBLE_VERSION}/hubble-linux-${TARGETARCH}"; \
    if [ -f /tmp/hubble.tar.gz ]; then \
        tar -xzf /tmp/hubble.tar.gz -C /usr/local/bin hubble \
        && rm -f /tmp/hubble.tar.gz; \
    fi; \
    chmod +x /usr/local/bin/hubble; \
    hubble version || true

# helm CLI 설치 — Helm 릴리스 롤백 전용(목록·리비전·비교는 K8S API 로 읽어 helm 없이 동작)
# 폐쇄망이면 HELM_MIRROR_URL 로 Nexus raw 저장소를 가리키게 함. 받지 못하면 건너뛰고 롤백만 503 이 된다.
RUN set -eux; \
    BASE="${HELM_MIRROR_URL:-https://get.helm.sh}"; \
    if curl -fsSL -o /tmp/helm.tar.gz "${BASE}/helm-${HELM_VERSION}-linux-${TARGETARCH}.tar.gz"; then \
        tar -xzf /tmp/helm.tar.gz -C /tmp "linux-${TARGETARCH}/helm" \
        && mv "/tmp/linux-${TARGETARCH}/helm" /usr/local/bin/helm \
        && rm -rf /tmp/helm.tar.gz "/tmp/linux-${TARGETARCH}"; \
        helm version --short || true; \
    else \
        echo "helm 다운로드 실패 — 건너뜀(롤백 불가)"; \
    fi

# pip 프록시 설정 (폐쇄망)
RUN if [ -n "${PIP_INDEX_URL}" ]; then \
        pip config set global.index-url "${PIP_INDEX_URL}" && \
        pip config set global.trusted-host "${PIP_TRUSTED_HOST:-$(echo ${PIP_INDEX_URL} | sed 's|https\?://\([^:/]*\).*|\1|')}"; \
    fi

# 의존성 설치
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 앱 복사
COPY . .

# 포트 노출
EXPOSE 8000

# 실행
# 워커 수 = WEB_CONCURRENCY(uvicorn 이 --workers 미지정 시 읽는 표준 env, 기본 2).
# 단일 프로세스는 sync 라우트(전체의 89%)가 전부 같은 anyio 스레드풀을 나눠 쓰므로, 로그 스트림 등
# 오래 걸리는 요청 하나가 한 프로세스의 슬롯을 다 먹으면 그 프로세스가 받는 나머지 요청 전체가 멈춘다.
# 워커 2개로 그 장애가 최소 절반의 용량에만 미치게 한다. 대신 워커당 메모리(유휴 약 280MiB)가 그대로
# 배수로 늘어나므로, 메모리 한도가 빠듯한 환경(폐쇄망 등)은 이미지를 다시 빌드하지 않고 배포 매니페스트의
# WEB_CONCURRENCY 로 줄인다. DB 풀(DB_POOL_SIZE/DB_MAX_OVERFLOW)은 워커마다 따로 생기니 함께 맞춘다.
# celery worker/beat 는 별도 커맨드로 이 이미지를 쓰므로 영향 없음.
ENV WEB_CONCURRENCY=2
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
