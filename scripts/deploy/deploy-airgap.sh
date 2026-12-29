#!/bin/bash
set -e

# ============================================
# 폐쇄망 K8s 배포 스크립트
# ============================================

# 프로젝트 루트 경로 (스크립트 위치 기준으로 상위 디렉토리)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

# 기본값
NAMESPACE="${NAMESPACE:-k8s-monitor}"
IMAGE_TAG="${IMAGE_TAG:-latest}"

# 인클러스터 자체 LLM(Ollama) 이미지 — 모델이 pre-baked 된 커스텀 이미지.
# deploy/helm/k8s-daily-monitor/values.yaml 의 ollama.image 기본값과 반드시 일치시킬 것.
# SKIP_OLLAMA=1 로 이 이미지의 미러링/저장 단계를 건너뛸 수 있다(사내 LLM 프로필만
# 쓰거나, docs/AIRGAP_LLM_NEXUS.md 의 다른 방법으로 이미 반입한 경우).
OLLAMA_IMAGE="${OLLAMA_IMAGE:-ghcr.io/riverjin839/devops_management/ollama-qwen2.5-coder}"
OLLAMA_TAG="${OLLAMA_TAG:-7b}"
SKIP_OLLAMA="${SKIP_OLLAMA:-}"

# 노드 에이전트(DaemonSet, 정적 Rust 바이너리) 이미지 — ${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG} 로 반입한다.
# 폐쇄망에는 crates.io 가 없어 agent-rs/Dockerfile 로 직접 빌드할 수 없다 → 인터넷이 되는 PC 에서
#   NODE_AGENT_SOURCE_IMAGE=ghcr.io/riverjin839/devops_management/node-agent:<릴리스 버전>
# 처럼 공개 이미지를 지정해 pull+retag 하는 것이 기본 경로다(릴리스 1.106.0 이상에서 제공).
# 지정하지 않으면 agent-rs/ 를 직접 빌드한다(인터넷 필요). SKIP_NODE_AGENT=1 이면 건너뛴다(에이전트를 쓰지 않는 경우).
# 반입 후 PEP 화면(노드 ▸ 메트릭 ▸ 설정)의 매니페스트에서 image 를 ${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG} 로 바꾼다.
NODE_AGENT_SOURCE_IMAGE="${NODE_AGENT_SOURCE_IMAGE:-}"
SKIP_NODE_AGENT="${SKIP_NODE_AGENT:-}"

# K8S 구축(`/build`)의 설치 Job 이미지 — 쓸 때만 지정한다(Kubespray 이미지는 1GB 가 넘는다). 원본을 pull+retag 해 옮긴다.
#   KUBESPRAY_VERSIONS="v2.31.0 v2.32.0"
#   BUILD_REPORTER_SOURCE_IMAGE=ghcr.io/riverjin839/devops_management/build-reporter:<릴리스 버전>
# 반입 후 K8S 구축 ▸ 설정의 「Kubespray 이미지」를 ${REGISTRY}/k8s-monitor/kubespray:{version},
# 「보고기 이미지」를 ${REGISTRY}/k8s-monitor/build-reporter:${IMAGE_TAG} 로 바꾼다.
KUBESPRAY_VERSIONS="${KUBESPRAY_VERSIONS:-}"
BUILD_REPORTER_SOURCE_IMAGE="${BUILD_REPORTER_SOURCE_IMAGE:-}"
CLUSTER_BUILD_IMAGES=()
for v in ${KUBESPRAY_VERSIONS}; do
    CLUSTER_BUILD_IMAGES+=("quay.io/kubespray/kubespray:${v} kubespray:${v}")
done
if [ -n "${BUILD_REPORTER_SOURCE_IMAGE}" ]; then
    CLUSTER_BUILD_IMAGES+=("${BUILD_REPORTER_SOURCE_IMAGE} build-reporter:${IMAGE_TAG}")
fi

# 앱 이미지 외에 배포에 필요한 공개 이미지 — "원본 사내레지스트리에서의경로". deploy/k8s/overlays/airgap 의 images 와 짝이다
# (backend/tests/test_airgap_images.py 가 어긋남을 검사). podman 은 짧은 이름을 거부할 수 있어 원본은 전체 이름으로 적는다.
BASE_IMAGES=(
    "ghcr.io/riverjin839/devops_management/postgres-pgvector:pg15 k8s-monitor/postgres-pgvector:pg15"
    "docker.io/library/redis:7-alpine library/redis:7-alpine"
    "docker.io/prom/prometheus:v2.51.0 prom/prometheus:v2.51.0"
    "docker.io/prom/node-exporter:v1.7.0 prom/node-exporter:v1.7.0"
    "docker.io/prom/blackbox-exporter:v0.25.0 prom/blackbox-exporter:v0.25.0"
    "docker.io/grafana/grafana:10.4.0 grafana/grafana:10.4.0"
    "docker.io/grafana/grafana-image-renderer:latest grafana/grafana-image-renderer:latest"
    "registry.k8s.io/kube-state-metrics/kube-state-metrics:v2.12.0 kube-state-metrics/kube-state-metrics:v2.12.0"
)

# 폐쇄망 Nexus 프록시 설정 (선택, backend+frontend 모두 Alpine 기반)
# ALPINE_MIRROR_URL - Alpine apk 미러 (예: http://nexus:8081/repository/alpine-proxy)
# PIP_INDEX_URL     - PyPI 프록시 (예: http://nexus:8081/repository/pypi-proxy/simple)
# PIP_TRUSTED_HOST  - pip trusted-host (예: nexus)
# NPM_REGISTRY      - npm 프록시 (예: http://nexus:8081/repository/npm-proxy/)
# KUBECTL_MIRROR_URL · HUBBLE_MIRROR_URL · HELM_MIRROR_URL - backend 이미지에 넣는 CLI 의 미러 (경로 형식은 backend/Dockerfile)
ALPINE_MIRROR_URL="${ALPINE_MIRROR_URL:-}"
PIP_INDEX_URL="${PIP_INDEX_URL:-}"
PIP_TRUSTED_HOST="${PIP_TRUSTED_HOST:-}"
NPM_REGISTRY="${NPM_REGISTRY:-}"
KUBECTL_MIRROR_URL="${KUBECTL_MIRROR_URL:-}"
HUBBLE_MIRROR_URL="${HUBBLE_MIRROR_URL:-}"
HELM_MIRROR_URL="${HELM_MIRROR_URL:-}"

# 색상 출력
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

# ============================================
# 컨테이너 런타임 선택
# ============================================
select_container_cli() {
    if [ -n "${CTR_CLI:-}" ]; then
        # 환경변수로 이미 지정된 경우
        if ! command -v "${CTR_CLI}" &>/dev/null; then
            echo -e "${RED}오류: ${CTR_CLI} 명령어를 찾을 수 없습니다.${NC}"
            exit 1
        fi
        echo -e "${GREEN}컨테이너 런타임: ${YELLOW}${CTR_CLI}${NC}"
        return
    fi

    echo -e "${CYAN}========================================${NC}"
    echo -e "${CYAN} 컨테이너 런타임 선택${NC}"
    echo -e "${CYAN}========================================${NC}"

    # 사용 가능한 CLI 탐지
    local available=()
    for cli in podman nerdctl docker; do
        if command -v "${cli}" &>/dev/null; then
            available+=("${cli}")
        fi
    done

    if [ ${#available[@]} -eq 0 ]; then
        echo -e "${RED}오류: 사용 가능한 컨테이너 런타임이 없습니다.${NC}"
        echo -e "${RED}podman, nerdctl, docker 중 하나를 설치해 주세요.${NC}"
        exit 1
    fi

    echo ""
    echo -e "사용 가능한 컨테이너 런타임:"
    for i in "${!available[@]}"; do
        local ver
        ver=$("${available[$i]}" --version 2>/dev/null | head -1)
        echo -e "  ${YELLOW}$((i+1)))${NC} ${available[$i]}  ${CYAN}(${ver})${NC}"
    done
    echo ""

    if [ ${#available[@]} -eq 1 ]; then
        CTR_CLI="${available[0]}"
        echo -e "자동 선택: ${YELLOW}${CTR_CLI}${NC}"
    else
        while true; do
            read -rp "선택 [1-${#available[@]}] (기본: 1): " choice
            choice="${choice:-1}"
            if [[ "$choice" =~ ^[0-9]+$ ]] && [ "$choice" -ge 1 ] && [ "$choice" -le ${#available[@]} ]; then
                CTR_CLI="${available[$((choice-1))]}"
                break
            fi
            echo -e "${RED}잘못된 입력입니다.${NC}"
        done
    fi

    echo -e "${GREEN}선택됨: ${YELLOW}${CTR_CLI}${NC}"
    echo ""
}

# ============================================
# 레지스트리 정보 입력
# ============================================
input_registry_info() {
    if [ -n "${REGISTRY:-}" ]; then
        echo -e "레지스트리: ${YELLOW}${REGISTRY}${NC}"
        return
    fi

    echo -e "${CYAN}========================================${NC}"
    echo -e "${CYAN} Private 레지스트리 설정${NC}"
    echo -e "${CYAN}========================================${NC}"
    echo ""

    read -rp "레지스트리 주소 (예: harbor.local:5000): " REGISTRY
    if [ -z "${REGISTRY}" ]; then
        echo -e "${RED}오류: 레지스트리 주소를 입력해 주세요.${NC}"
        exit 1
    fi

    echo -e "${GREEN}레지스트리: ${YELLOW}${REGISTRY}${NC}"
    echo ""
}

# ============================================
# 레지스트리 로그인
# ============================================
registry_login() {
    echo -e "${CYAN}========================================${NC}"
    echo -e "${CYAN} 레지스트리 로그인${NC}"
    echo -e "${CYAN}========================================${NC}"
    echo ""

    # 이미 로그인 되어있는지 확인 시도
    if [ -n "${REGISTRY_USER:-}" ] && [ -n "${REGISTRY_PASS:-}" ]; then
        echo -e "환경변수에서 계정정보 사용: ${YELLOW}${REGISTRY_USER}${NC}"
        echo "${REGISTRY_PASS}" | ${CTR_CLI} login "${REGISTRY}" -u "${REGISTRY_USER}" --password-stdin
        echo -e "${GREEN}✓ 로그인 성공${NC}"
        return
    fi

    read -rp "로그인이 필요합니까? [Y/n]: " need_login
    need_login="${need_login:-Y}"

    if [[ "${need_login}" =~ ^[Yy]$ ]]; then
        read -rp "사용자명: " REGISTRY_USER
        read -rsp "비밀번호: " REGISTRY_PASS
        echo ""

        if [ -z "${REGISTRY_USER}" ] || [ -z "${REGISTRY_PASS}" ]; then
            echo -e "${RED}오류: 사용자명과 비밀번호를 입력해 주세요.${NC}"
            exit 1
        fi

        echo "${REGISTRY_PASS}" | ${CTR_CLI} login "${REGISTRY}" -u "${REGISTRY_USER}" --password-stdin
        echo -e "${GREEN}✓ 로그인 성공${NC}"
    else
        echo -e "${YELLOW}로그인 건너뜀${NC}"
    fi
    echo ""
}

# ============================================
# 설정 요약 출력
# ============================================
print_config() {
    echo -e "${GREEN}========================================${NC}"
    echo -e "${GREEN} K8s Daily Monitor - 폐쇄망 배포${NC}"
    echo -e "${GREEN}========================================${NC}"
    echo ""
    echo -e "  프로젝트 경로 : ${YELLOW}${PROJECT_ROOT}${NC}"
    echo -e "  컨테이너 CLI  : ${YELLOW}${CTR_CLI}${NC}"
    echo -e "  Registry      : ${YELLOW}${REGISTRY}${NC}"
    echo -e "  Namespace     : ${YELLOW}${NAMESPACE}${NC}"
    echo -e "  Image Tag     : ${YELLOW}${IMAGE_TAG}${NC}"
    if [ -n "${ALPINE_MIRROR_URL}" ]; then
        echo -e "  Alpine Mirror : ${YELLOW}${ALPINE_MIRROR_URL}${NC}"
    fi
    if [ -n "${PIP_INDEX_URL}" ]; then
        echo -e "  PyPI Proxy    : ${YELLOW}${PIP_INDEX_URL}${NC}"
    fi
    if [ -n "${NPM_REGISTRY}" ]; then
        echo -e "  NPM Registry  : ${YELLOW}${NPM_REGISTRY}${NC}"
    fi
    if [ -n "${KUBECTL_MIRROR_URL}" ]; then
        echo -e "  kubectl 미러  : ${YELLOW}${KUBECTL_MIRROR_URL}${NC}"
    fi
    if [ -n "${HUBBLE_MIRROR_URL}" ]; then
        echo -e "  hubble 미러   : ${YELLOW}${HUBBLE_MIRROR_URL}${NC}"
    fi
    if [ -n "${HELM_MIRROR_URL}" ]; then
        echo -e "  helm 미러     : ${YELLOW}${HELM_MIRROR_URL}${NC}"
    fi
    if [ -n "${SKIP_OLLAMA}" ]; then
        echo -e "  Ollama 이미지 : ${YELLOW}건너뜀 (SKIP_OLLAMA=1)${NC}"
    else
        echo -e "  Ollama 이미지 : ${YELLOW}${OLLAMA_IMAGE}:${OLLAMA_TAG}${NC}"
    fi
    if [ -n "${SKIP_NODE_AGENT}" ]; then
        echo -e "  노드 에이전트 : ${YELLOW}건너뜀 (SKIP_NODE_AGENT=1)${NC}"
    elif [ -n "${NODE_AGENT_SOURCE_IMAGE}" ]; then
        echo -e "  노드 에이전트 : ${YELLOW}${NODE_AGENT_SOURCE_IMAGE} → ${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG}${NC}"
    else
        echo -e "  노드 에이전트 : ${YELLOW}agent-rs/ 직접 빌드 (인터넷 필요)${NC}"
    fi
    echo ""
}

# ============================================
# 노드 에이전트 이미지 — 공개 이미지를 pull+retag(권장) 하거나 agent-rs/ 를 빌드한다.
# 실패해도 전체 흐름을 막지 않는다: 노드 에이전트는 선택 구성이라 경고만 남긴다.
# ============================================
prepare_node_agent_image() {
    local target="${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG}"
    if [ -n "${SKIP_NODE_AGENT}" ]; then
        return 0
    fi
    if [ -n "${NODE_AGENT_SOURCE_IMAGE}" ]; then
        echo -e "  → 노드 에이전트 이미지 미러링 중 (${NODE_AGENT_SOURCE_IMAGE})..."
        if ${CTR_CLI} pull "${NODE_AGENT_SOURCE_IMAGE}" && ${CTR_CLI} tag "${NODE_AGENT_SOURCE_IMAGE}" "${target}"; then
            echo -e "  ${GREEN}✓ 노드 에이전트 이미지 준비 완료${NC}"
        else
            echo -e "  ${YELLOW}⚠ 노드 에이전트 이미지 pull 실패 — 건너뜁니다. NODE_AGENT_SOURCE_IMAGE 의 주소와 태그를 확인하세요.${NC}"
        fi
        return 0
    fi
    echo -e "  → 노드 에이전트 이미지 빌드 중 (agent-rs/, crates.io 접근 필요)..."
    if ${CTR_CLI} build -t "${target}" -f "${PROJECT_ROOT}/agent-rs/Dockerfile" "${PROJECT_ROOT}/agent-rs"; then
        echo -e "  ${GREEN}✓ 노드 에이전트 이미지 빌드 완료${NC}"
    else
        echo -e "  ${YELLOW}⚠ 노드 에이전트 이미지 빌드 실패 — 건너뜁니다. 폐쇄망이면 NODE_AGENT_SOURCE_IMAGE 로 미리 받은 이미지를 지정하세요.${NC}"
    fi
}

prepare_cluster_build_images() {
    local entry src target
    for entry in "${CLUSTER_BUILD_IMAGES[@]}"; do
        src="${entry%% *}"
        target="${REGISTRY}/k8s-monitor/${entry#* }"
        echo -e "  → K8S 구축 이미지 미러링 중 (${src})..."
        if ! { ${CTR_CLI} pull "${src}" && ${CTR_CLI} tag "${src}" "${target}"; }; then
            echo -e "  ${YELLOW}⚠ ${src} pull 실패 — 건너뜁니다. 주소와 태그를 확인하세요.${NC}"
        fi
    done
}

# ============================================
# Ollama(자체 LLM) 이미지 미러링 — build 가 아니라 pull+retag.
# 모델이 이미 이미지에 구워져 있으므로 backend/frontend 처럼 빌드하지 않는다.
# 이 함수를 호출하는 쪽(build_images/save_images)이 각자의 흐름에 맞게 pull 시점을
# 정한다 — 여기서는 pull 성공 여부만 판단해 이후 tag 를 건다.
# ============================================
_ollama_pull_ok=""
pull_ollama_image() {
    if [ -n "${SKIP_OLLAMA}" ]; then
        echo -e "  ${YELLOW}Ollama 이미지 미러링 건너뜀 (SKIP_OLLAMA=1)${NC}"
        return
    fi
    echo -e "  → Ollama 이미지 pull 중 (${OLLAMA_IMAGE}:${OLLAMA_TAG})..."
    if ${CTR_CLI} pull "${OLLAMA_IMAGE}:${OLLAMA_TAG}"; then
        ${CTR_CLI} tag "${OLLAMA_IMAGE}:${OLLAMA_TAG}" "${REGISTRY}/ollama-qwen2.5-coder:${OLLAMA_TAG}"
        _ollama_pull_ok=1
    else
        echo -e "  ${YELLOW}⚠ Ollama 이미지 pull 실패 — 이 빌드 네트워크에서 ghcr.io 에 접근할 수 없다면${NC}"
        echo -e "  ${YELLOW}  docs/AIRGAP_LLM_NEXUS.md 의 Nexus 경유 방법을 사용하거나 SKIP_OLLAMA=1 로 건너뛰세요.${NC}"
    fi
}

# ============================================
# 1. 컨테이너 이미지 빌드
# ============================================
build_images() {
    echo -e "${GREEN}[1/3] 컨테이너 이미지 빌드 중...${NC}"
    echo ""

    # 폐쇄망 프록시 build-arg 구성 (backend + frontend 모두 Alpine)
    local backend_args=() name
    for name in ALPINE_MIRROR_URL PIP_INDEX_URL PIP_TRUSTED_HOST KUBECTL_MIRROR_URL HUBBLE_MIRROR_URL HELM_MIRROR_URL; do
        if [ -n "${!name}" ]; then
            backend_args+=(--build-arg "${name}=${!name}")
        fi
    done

    local frontend_args=()
    if [ -n "${NPM_REGISTRY}" ]; then
        frontend_args+=(--build-arg "NPM_REGISTRY=${NPM_REGISTRY}")
    fi
    if [ -n "${ALPINE_MIRROR_URL}" ]; then
        frontend_args+=(--build-arg "ALPINE_MIRROR_URL=${ALPINE_MIRROR_URL}")
    fi

    echo -e "  → backend 빌드 중..."
    ${CTR_CLI} build \
        "${backend_args[@]}" \
        -t "${REGISTRY}/k8s-monitor/backend:${IMAGE_TAG}" \
        -f "${PROJECT_ROOT}/backend/Dockerfile" \
        "${PROJECT_ROOT}/backend"

    echo ""
    echo -e "  → frontend 빌드 중..."
    ${CTR_CLI} build \
        "${frontend_args[@]}" \
        -t "${REGISTRY}/k8s-monitor/frontend:${IMAGE_TAG}" \
        -f "${PROJECT_ROOT}/frontend/Dockerfile" \
        "${PROJECT_ROOT}/frontend"

    echo ""
    prepare_node_agent_image
    prepare_cluster_build_images

    echo ""
    echo -e "  → Ollama(자체 LLM) 이미지 미러링 중..."
    pull_ollama_image

    echo ""
    echo -e "${GREEN}✓ 이미지 빌드 완료${NC}"
    echo ""
}

# ============================================
# 공개 이미지(DB·캐시·모니터링 등) — 로컬에 없으면 원본에서 받는다
# ============================================
ensure_base_image() {
    ${CTR_CLI} image inspect "$1" &>/dev/null || ${CTR_CLI} pull "$1" &>/dev/null
}

# 레지스트리에 이미 있으면 건드리지 않는다(다른 팀과 같이 쓰는 경로일 수 있다).
# 못 올린 이미지가 있어도 전체 push 는 계속하고, 무엇이 빠졌는지 남긴다.
push_base_images() {
    local entry src target
    for entry in "${BASE_IMAGES[@]}"; do
        src="${entry%% *}"
        target="${REGISTRY}/${entry#* }"
        if ${CTR_CLI} pull "${target}" &>/dev/null; then
            echo -e "  ${GREEN}✓ ${target} 이미 있음${NC}"
        elif ! ensure_base_image "${src}"; then
            echo -e "  ${YELLOW}⚠ ${target} 없음 — 원본 ${src} 도 받을 수 없습니다. 이 이미지를 쓰는 파드는 뜨지 않습니다.${NC}"
        elif ${CTR_CLI} tag "${src}" "${target}" && ${CTR_CLI} push "${target}"; then
            echo -e "  ${GREEN}✓ ${target} 푸시 완료${NC}"
        else
            echo -e "  ${YELLOW}⚠ ${target} 푸시 실패 — 레지스트리의 쓰기 권한을 확인하세요.${NC}"
        fi
    done
}

# ============================================
# 2. 이미지 푸시
# ============================================
push_images() {
    echo -e "${GREEN}[2/3] 이미지 푸시 중...${NC}"

    ${CTR_CLI} push "${REGISTRY}/k8s-monitor/backend:${IMAGE_TAG}"
    ${CTR_CLI} push "${REGISTRY}/k8s-monitor/frontend:${IMAGE_TAG}"

    # 노드 에이전트 — 로컬에 태그가 있을 때만(SKIP_NODE_AGENT·pull/빌드 실패면 조용히 건너뜀)
    if [ -z "${SKIP_NODE_AGENT}" ] && ${CTR_CLI} image inspect "${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG}" &>/dev/null; then
        ${CTR_CLI} push "${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG}"
        echo -e "  ${GREEN}✓ 노드 에이전트 이미지 푸시 완료${NC}"
    fi

    local entry target
    for entry in "${CLUSTER_BUILD_IMAGES[@]}"; do
        target="${REGISTRY}/k8s-monitor/${entry#* }"
        if ${CTR_CLI} image inspect "${target}" &>/dev/null; then
            ${CTR_CLI} push "${target}"
        fi
    done

    push_base_images

    # Ollama(자체 LLM) — build 단계에서 미러링된 태그가 있을 때만 푸시.
    # 없으면(SKIP_OLLAMA 또는 pull 실패) 조용히 건너뛴다: 사내 LLM 프로필만 쓰는
    # 배포도 유효한 구성이라 이 단계 실패로 전체 push 를 막지 않는다.
    if [ -z "${SKIP_OLLAMA}" ]; then
        if ${CTR_CLI} push "${REGISTRY}/ollama-qwen2.5-coder:${OLLAMA_TAG}" 2>/dev/null; then
            echo -e "  ${GREEN}✓ Ollama 이미지 푸시 완료${NC}"
        else
            echo -e "  ${YELLOW}⚠ Ollama 이미지 푸시 건너뜀 (로컬에 미러링된 태그 없음 — 먼저 'build' 를 실행했는지 확인)${NC}"
        fi
    fi

    echo -e "${GREEN}✓ 이미지 푸시 완료${NC}"
    echo ""
}

# ============================================
# 3. 이미지 저장 (오프라인 전송용)
# ============================================
save_images() {
    echo -e "${GREEN}[2/3] 이미지를 tar 파일로 저장 중...${NC}"

    local img_dir="${PROJECT_ROOT}/images"
    mkdir -p "${img_dir}"

    ${CTR_CLI} save "${REGISTRY}/k8s-monitor/backend:${IMAGE_TAG}" | gzip > "${img_dir}/backend.tar.gz"
    ${CTR_CLI} save "${REGISTRY}/k8s-monitor/frontend:${IMAGE_TAG}" | gzip > "${img_dir}/frontend.tar.gz"

    # 노드 에이전트(수 MB) — 로컬에 있을 때만 저장
    if [ -z "${SKIP_NODE_AGENT}" ]; then
        if ${CTR_CLI} image inspect "${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG}" &>/dev/null; then
            ${CTR_CLI} save "${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG}" | gzip > "${img_dir}/node-agent.tar.gz"
        else
            echo -e "  ${YELLOW}⚠ 노드 에이전트 이미지가 로컬에 없어 저장을 건너뜁니다 ('build' 를 먼저 실행했는지 확인).${NC}"
        fi
    fi

    local entry src file target
    for entry in "${CLUSTER_BUILD_IMAGES[@]}"; do
        target="${REGISTRY}/k8s-monitor/${entry#* }"
        file="${entry#* }"
        if ${CTR_CLI} image inspect "${target}" &>/dev/null; then
            ${CTR_CLI} save "${target}" | gzip > "${img_dir}/${file//:/-}.tar.gz"
        else
            echo -e "  ${YELLOW}⚠ ${target} 가 로컬에 없어 저장을 건너뜁니다.${NC}"
        fi
    done

    for entry in "${BASE_IMAGES[@]}"; do
        src="${entry%% *}"
        file="${src##*/}"
        if ensure_base_image "${src}"; then
            ${CTR_CLI} save "${src}" | gzip > "${img_dir}/${file//:/-}.tar.gz"
        else
            echo -e "  ${YELLOW}⚠ ${src} 를 받을 수 없어 저장을 건너뜁니다.${NC}"
        fi
    done

    # Ollama(자체 LLM) — build_images() 가 이미 pull_ollama_image() 로 미러링했다.
    # 수 GB 크기라 오프라인 전송 매체 용량을 확인할 것.
    if [ -z "${SKIP_OLLAMA}" ]; then
        if ${CTR_CLI} image inspect "${REGISTRY}/ollama-qwen2.5-coder:${OLLAMA_TAG}" &>/dev/null; then
            echo -e "  → Ollama 이미지 저장 중 (수 GB — 시간이 걸릴 수 있습니다)..."
            ${CTR_CLI} save "${REGISTRY}/ollama-qwen2.5-coder:${OLLAMA_TAG}" | gzip > "${img_dir}/ollama.tar.gz"
        else
            echo -e "  ${YELLOW}⚠ Ollama 이미지가 로컬에 없어 저장을 건너뜁니다.${NC}"
        fi
    fi

    echo -e "${GREEN}✓ 이미지 저장 완료 (${img_dir}/)${NC}"
    echo ""
}

# ============================================
# 4. 이미지 로드 (오프라인 전송 받은 후)
# ============================================
load_images() {
    echo -e "${GREEN}이미지 로드 중...${NC}"

    local img_dir="${PROJECT_ROOT}/images"

    if [ ! -d "${img_dir}" ]; then
        echo -e "${RED}오류: ${img_dir} 디렉토리가 없습니다.${NC}"
        exit 1
    fi

    for tarfile in "${img_dir}"/*.tar.gz; do
        if [ -f "${tarfile}" ]; then
            echo -e "  → $(basename "${tarfile}") 로드 중..."
            ${CTR_CLI} load < "${tarfile}"
        fi
    done

    echo -e "${GREEN}✓ 이미지 로드 완료${NC}"
    echo ""
}

# ============================================
# 5. 앱 Secret — 저장소에 값을 두지 않고 설치 시 만든다
# ============================================
APP_SECRET_NAME="k8s-monitor-secret"
INGEST_TOKEN_KEY="NODE_PARAM_INGEST_TOKEN"
_secret_key_rotated=""
_ingest_token_added=""

# backend main.py _assert_secret_key_is_safe 와 같은 기준(DEBUG=false 면 이 키로는 기동하지 않는다)
is_weak_secret_key() {
    local key="$1" lower
    lower="$(printf '%s' "${key}" | tr '[:upper:]' '[:lower:]' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
    case "${lower}" in
        your-secret-key-change-in-production|your-super-secret-key-change-this-in-production|change_me_in_production|changeme|secret|"")
            return 0 ;;
    esac
    [ "${#key}" -lt 32 ]
}

random_alnum() {
    LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"
}

# 없으면 만들고, 있으면 그대로 쓴다(DB 볼륨은 처음 만든 비밀번호로 초기화돼 있으므로 바꾸지 않는다).
# 기존 Secret 의 SECRET_KEY 가 약하면 멈춘다 — 바꾸면 저장된 자격증명(Jira·Isilon 등) 암호문을 풀 수 없게 되므로
# 운영자가 ROTATE_SECRET_KEY=1 로 명시했을 때만 SECRET_KEY 하나를 새로 만든다.
ensure_app_secret() {
    if kubectl get secret "${APP_SECRET_NAME}" -n "${NAMESPACE}" &>/dev/null; then
        local current
        current="$(kubectl get secret "${APP_SECRET_NAME}" -n "${NAMESPACE}" -o jsonpath='{.data.SECRET_KEY}' | base64 -d)"
        if ! is_weak_secret_key "${current}"; then
            echo -e "  ${GREEN}✓ 기존 Secret ${APP_SECRET_NAME} 재사용${NC}"
            return
        fi
        if [ "${ROTATE_SECRET_KEY:-}" != "1" ]; then
            echo -e "${RED}오류: 기존 Secret ${APP_SECRET_NAME} 의 SECRET_KEY 가 기본값이거나 32자 미만입니다.${NC}"
            echo -e "${RED}  이대로는 backend 가 기동하지 않습니다(DEBUG=false). 새 키로 바꾸려면 다시 실행하세요:${NC}"
            echo -e "${YELLOW}  ROTATE_SECRET_KEY=1 $0 deploy${NC}"
            echo -e "${YELLOW}  키를 바꾸면 화면에 저장한 자격증명(Jira·Isilon·LLM 키 등)은 다시 입력하고, 로그인도 다시 해야 합니다.${NC}"
            exit 1
        fi
        local new_key="${SECRET_KEY:-$(random_alnum 48)}"
        if is_weak_secret_key "${new_key}"; then
            echo -e "${RED}오류: SECRET_KEY 환경변수가 기본값이거나 32자 미만입니다.${NC}"
            exit 1
        fi
        kubectl patch secret "${APP_SECRET_NAME}" -n "${NAMESPACE}" --type merge \
            -p "{\"stringData\":{\"SECRET_KEY\":\"${new_key}\"}}" >/dev/null
        _secret_key_rotated=1
        echo -e "  ${YELLOW}⚠ SECRET_KEY 를 새로 만들었습니다 — 저장한 자격증명은 화면에서 다시 입력하세요.${NC}"
        return
    fi

    local secret_key="${SECRET_KEY:-$(random_alnum 48)}"
    local db_password="${DATABASE_PASSWORD:-$(random_alnum 24)}"
    if is_weak_secret_key "${secret_key}"; then
        echo -e "${RED}오류: SECRET_KEY 환경변수가 기본값이거나 32자 미만입니다.${NC}"
        exit 1
    fi
    # DATABASE_URL 에 그대로 들어가므로 URL 인코딩이 필요 없는 문자만 받는다
    if ! [[ "${db_password}" =~ ^[A-Za-z0-9._~-]+$ ]]; then
        echo -e "${RED}오류: DATABASE_PASSWORD 는 영문·숫자·. _ ~ - 만 쓸 수 있습니다.${NC}"
        exit 1
    fi

    # 값이 프로세스 인자(ps)에 드러나지 않게 권한 600 임시 파일로 넘긴다
    local env_file
    env_file="$(umask 077 && mktemp)"
    {
        echo "DATABASE_USER=postgres"
        echo "DATABASE_PASSWORD=${db_password}"
        echo "SECRET_KEY=${secret_key}"
        echo "DATABASE_URL=postgresql://postgres:${db_password}@postgres:5432/k8s_monitor"
        echo "REDIS_URL=redis://redis:6379/0"
        echo "CELERY_BROKER_URL=redis://redis:6379/0"
        echo "CELERY_RESULT_BACKEND=redis://redis:6379/0"
    } > "${env_file}"
    if ! kubectl create secret generic "${APP_SECRET_NAME}" -n "${NAMESPACE}" --from-env-file="${env_file}" >/dev/null; then
        rm -f "${env_file}"
        echo -e "${RED}오류: Secret ${APP_SECRET_NAME} 생성 실패 (네임스페이스 ${NAMESPACE} 권한 확인)${NC}"
        exit 1
    fi
    rm -f "${env_file}"
    echo -e "  ${GREEN}✓ Secret ${APP_SECRET_NAME} 생성 — 값은 클러스터에만 있다(백업: kubectl get secret ${APP_SECRET_NAME} -n ${NAMESPACE} -o yaml)${NC}"
}

# 노드 에이전트 보고 수신 토큰. 이 키가 생기기 전에 만든 Secret 에도 채워 준다. 이미 있으면 에이전트들이 쓰는 값이므로 바꾸지 않는다.
ensure_ingest_token() {
    local current
    current="$(kubectl get secret "${APP_SECRET_NAME}" -n "${NAMESPACE}" -o jsonpath="{.data.${INGEST_TOKEN_KEY}}")"
    if [ -n "${current}" ]; then
        return
    fi
    kubectl patch secret "${APP_SECRET_NAME}" -n "${NAMESPACE}" --type merge \
        -p "{\"stringData\":{\"${INGEST_TOKEN_KEY}\":\"$(random_alnum 48)\"}}" >/dev/null
    _ingest_token_added=1
    echo -e "  ${GREEN}✓ ${INGEST_TOKEN_KEY} 생성 — 노드 에이전트 Secret 에 같은 값을 넣는다. 확인:${NC}"
    echo "    kubectl get secret ${APP_SECRET_NAME} -n ${NAMESPACE} -o jsonpath='{.data.${INGEST_TOKEN_KEY}}' | base64 -d"
}

# ============================================
# 6. K8s 배포
# ============================================
deploy() {
    echo -e "${GREEN}[3/3] Kubernetes에 배포 중...${NC}"

    # 네임스페이스 생성
    kubectl create namespace "${NAMESPACE}" --dry-run=client -o yaml | kubectl apply -f -

    ensure_app_secret
    ensure_ingest_token

    # 배포
    # overlay 에는 예시 레지스트리 주소와 latest 가 적혀 있다 — 파일은 고치지 않고(다음 checkout 과 충돌) 적용할 때만 실제 값으로 바꾼다.
    kubectl kustomize "${PROJECT_ROOT}/deploy/k8s/overlays/airgap" \
        | sed -E \
            -e "s#registry\.company\.internal:5000/#${REGISTRY}/#g" \
            -e "s#(image: ).*/(k8s-monitor/(backend|frontend)):.*#\1${REGISTRY}/\2:${IMAGE_TAG}#" \
            -e "s#(image: ).*/(ollama-qwen2\.5-coder):.*#\1${REGISTRY}/\2:${OLLAMA_TAG}#" \
        | kubectl apply -f -

    # 바뀐 Secret 값은 파드가 다시 떠야 읽힌다(스펙이 같으면 apply 만으로는 재시작되지 않는다)
    if [ -n "${_secret_key_rotated}" ]; then
        kubectl rollout restart deployment -n "${NAMESPACE}"
    elif [ -n "${_ingest_token_added}" ]; then
        kubectl rollout restart deployment/backend -n "${NAMESPACE}"
    fi

    echo ""
    echo -e "${GREEN}✓ 배포 완료!${NC}"
    echo ""

    # Node IP 자동 탐지
    local node_ip
    node_ip=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[?(@.type=="InternalIP")].address}' 2>/dev/null || echo "<NODE_IP>")

    echo -e "Frontend:    ${YELLOW}http://${node_ip}:30080${NC}"
    echo -e "Backend API: ${YELLOW}http://${node_ip}:30800${NC}"
    echo -e "API Docs:    ${YELLOW}http://${node_ip}:30800/docs${NC}"
    echo ""
}

# ============================================
# 7. 상태 확인
# ============================================
status() {
    echo -e "${GREEN}배포 상태 확인 중...${NC}"
    echo ""
    kubectl get all -n "${NAMESPACE}"
    echo ""
    echo -e "${CYAN}--- Pod 상태 상세 ---${NC}"
    kubectl get pods -n "${NAMESPACE}" -o wide
}

# ============================================
# 8. K8s API 서버 헬스 체크
# ============================================
check_api_server() {
    echo -e "${GREEN}K8s API 서버 상태 확인 중...${NC}"

    if kubectl cluster-info &>/dev/null; then
        echo -e "${GREEN}✓ API 서버 정상${NC}"
        kubectl get --raw='/healthz' 2>/dev/null && echo ""
        kubectl get nodes -o wide
        return 0
    else
        echo -e "${RED}✗ API 서버 연결 실패${NC}"
        return 1
    fi
}

# ============================================
# 메인
# ============================================
case "${1:-}" in
    build)
        select_container_cli
        input_registry_info
        print_config
        build_images
        ;;
    push)
        select_container_cli
        input_registry_info
        registry_login
        print_config
        push_images
        ;;
    save)
        select_container_cli
        input_registry_info
        print_config
        build_images
        save_images
        ;;
    load)
        select_container_cli
        load_images
        ;;
    deploy)
        input_registry_info
        deploy
        ;;
    all)
        select_container_cli
        input_registry_info
        registry_login
        print_config
        build_images
        push_images
        deploy
        ;;
    status)
        status
        ;;
    check)
        check_api_server
        ;;
    *)
        echo -e "${GREEN}========================================${NC}"
        echo -e "${GREEN} K8s Daily Monitor - 폐쇄망 배포${NC}"
        echo -e "${GREEN}========================================${NC}"
        echo ""
        echo "사용법: $0 {build|push|save|load|deploy|all|status|check}"
        echo ""
        echo "  build   - 컨테이너 이미지 빌드"
        echo "  push    - 레지스트리에 이미지 푸시 (로그인 포함)"
        echo "  save    - 이미지를 tar.gz로 저장 (오프라인 전송용)"
        echo "  load    - tar.gz 이미지 로드 (폐쇄망에서 수신 후)"
        echo "  deploy  - K8s에 배포"
        echo "  all     - 빌드 → 로그인 → 푸시 → 배포"
        echo "  status  - 배포 상태 확인"
        echo "  check   - K8s API 서버 헬스 체크"
        echo ""
        echo "환경변수 (선택, 미입력시 대화형으로 입력받음):"
        echo "  CTR_CLI        - 컨테이너 런타임 (docker|podman|nerdctl)"
        echo "  REGISTRY       - 컨테이너 레지스트리 주소"
        echo "  REGISTRY_USER  - 레지스트리 사용자명"
        echo "  REGISTRY_PASS  - 레지스트리 비밀번호"
        echo "  NAMESPACE      - K8s 네임스페이스 (기본: k8s-monitor)"
        echo "  IMAGE_TAG      - 이미지 태그 (기본: latest)"
        echo ""
        echo "앱 Secret (deploy/all — 미입력시 처음 설치 때 무작위로 만들고, 이미 있으면 재사용):"
        echo "  SECRET_KEY        - JWT 서명·자격증명 암호화 키 (32자 이상)"
        echo "  DATABASE_PASSWORD - PostgreSQL 비밀번호 (영문·숫자·. _ ~ -)"
        echo "  ROTATE_SECRET_KEY - 1 이면 기존 Secret 의 약한 SECRET_KEY 를 새로 만든다 (저장된 자격증명 재입력 필요)"
        echo ""
        echo "폐쇄망 Nexus 프록시 환경변수 (선택, backend+frontend 모두 Alpine):"
        echo "  ALPINE_MIRROR_URL - Alpine apk 미러 URL"
        echo "  PIP_INDEX_URL     - PyPI 프록시 URL"
        echo "  PIP_TRUSTED_HOST  - pip trusted-host 도메인"
        echo "  NPM_REGISTRY      - npm 레지스트리 프록시 URL"
        echo "  KUBECTL_MIRROR_URL - kubectl 미러 (기본 https://dl.k8s.io/release)"
        echo "  HUBBLE_MIRROR_URL  - hubble CLI 미러 (기본 GitHub cilium/hubble 릴리스)"
        echo "  HELM_MIRROR_URL    - helm 미러 (기본 https://get.helm.sh, 못 받으면 Helm 롤백만 안 됨)"
        echo ""
        echo "예시:"
        echo "  $0 build                             # 대화형으로 CLI/레지스트리 입력"
        echo "  $0 all                               # 빌드부터 배포까지 전체 수행"
        echo "  CTR_CLI=podman REGISTRY=10.0.0.1:5000 $0 build  # 환경변수로 지정"
        echo ""
        echo "  # 폐쇄망 Nexus 프록시 빌드 예시:"
        echo "  ALPINE_MIRROR_URL=http://nexus:8081/repository/alpine-proxy \\"
        echo "  PIP_INDEX_URL=http://nexus:8081/repository/pypi-proxy/simple \\"
        echo "  NPM_REGISTRY=http://nexus:8081/repository/npm-proxy/ \\"
        echo "  REGISTRY=10.0.0.1:5000 $0 build"
        echo ""
        exit 1
        ;;
esac
