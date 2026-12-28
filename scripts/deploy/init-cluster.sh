#!/bin/bash
# ============================================
# 폐쇄망 K8s 클러스터 초기 등록 스크립트
# ============================================

API_URL="${API_URL:-http://localhost:8000}"
CLUSTER_NAME="${CLUSTER_NAME:-dev-cluster}"
CLUSTER_IP="${CLUSTER_IP:?클러스터 API 서버 IP 를 지정한다 (예: CLUSTER_IP=10.0.0.1 $0)}"
API_PORT="${API_PORT:-6443}"
PEP_USER="${PEP_USER:-admin}"
PEP_PASS="${PEP_PASS:-admin}"

echo "=========================================="
echo " K8s Daily Monitor - 클러스터 등록"
echo "=========================================="
echo ""
echo "API URL: ${API_URL}"
echo "Cluster Name: ${CLUSTER_NAME}"
echo "Cluster IP: ${CLUSTER_IP}:${API_PORT}"
echo ""

TOKEN=$(curl -s -X POST "${API_URL}/api/v1/auth/login" -H "Content-Type: application/json" \
  -d "{\"username\":\"${PEP_USER}\",\"password\":\"${PEP_PASS}\"}" | grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)
if [ -z "$TOKEN" ]; then
  echo "로그인 실패 — PEP_USER·PEP_PASS 와 백엔드 기동 여부를 확인한다" >&2
  exit 1
fi

# 1. 클러스터 등록
echo "[1/3] 클러스터 등록 중..."
CLUSTER_RESPONSE=$(curl -s -X POST "${API_URL}/api/v1/clusters/" \
  -H "Authorization: Bearer ${TOKEN}" -H "Content-Type: application/json" \
  -d "{
    \"name\": \"${CLUSTER_NAME}\",
    \"api_endpoint\": \"https://${CLUSTER_IP}:${API_PORT}\",
    \"kubeconfig_path\": \"/root/.kube/config\"
  }")

echo "Response: ${CLUSTER_RESPONSE}"
CLUSTER_ID=$(echo ${CLUSTER_RESPONSE} | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)

if [ -z "$CLUSTER_ID" ]; then
  echo "클러스터 등록 실패 또는 이미 존재"
  # 기존 클러스터 조회
  CLUSTER_ID=$(curl -s -H "Authorization: Bearer ${TOKEN}" "${API_URL}/api/v1/clusters/" | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
fi

echo "Cluster ID: ${CLUSTER_ID}"
echo ""

# 2. 정기 점검 설정 (매일 09·13·18시) — K8S 인스펙터 「정기 점검」 그룹
echo "[2/3] 정기 점검 설정 중..."
curl -s -X PUT "${API_URL}/api/v1/inspector/clusters/${CLUSTER_ID}/schedules/regular" \
  -H "Authorization: Bearer ${TOKEN}" -H "Content-Type: application/json" \
  -d '{"cron": "0 9,13,18 * * *", "enabled": true}' | python3 -m json.tool 2>/dev/null || echo "정기 점검 설정 완료"

echo ""

# 3. 즉시 체크 실행
echo "[3/3] 헬스 체크 실행 중..."
CHECK_RESULT=$(curl -s -X POST "${API_URL}/api/v1/health/check/${CLUSTER_ID}" -H "Authorization: Bearer ${TOKEN}")

echo ""
echo "=========================================="
echo " 체크 결과"
echo "=========================================="
echo "${CHECK_RESULT}" | python3 -m json.tool 2>/dev/null || echo "${CHECK_RESULT}"

echo ""
echo "완료!"
echo ""
echo "대시보드 접속: ${API_URL}"
echo "API 문서: ${API_URL}/docs"
