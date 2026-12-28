#!/usr/bin/env bash
# 빌드 → 푸시 → 배포 → 확인.  사용: internal/scripts/redeploy.sh <사내 리비전>   예) redeploy.sh 7  → 태그 2.11.0-int.7
#   SKIP_BUILD=1  이미 레지스트리에 있는 태그를 다시 배포(롤백)
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

REV="${1:?사내 리비전 번호를 넣는다 (예: 7)}"
REGISTRY="${REGISTRY:-registry.corp.example}"
CTR="${CTR_CLI:-docker}"
NS=k8s-monitor
UP="$(cat internal/UPSTREAM_VERSION)"
TAG="${UP}-int.${REV}"

if [ -z "${SKIP_BUILD:-}" ]; then
  [ -z "$(git status --porcelain)" ] || { echo "커밋하지 않은 변경이 있다 — 이미지와 소스가 어긋난다" >&2; exit 1; }
  internal/scripts/check-boundary.sh
  if "$CTR" manifest inspect "$REGISTRY/pep/backend:$TAG" >/dev/null 2>&1; then
    echo "$TAG 는 이미 있다 — 리비전을 올린다" >&2; exit 1
  fi
  "$CTR" build -t "$REGISTRY/pep/backend:$TAG" -f internal/docker/backend.Dockerfile \
    --build-arg BASE_IMAGE="$REGISTRY/upstream/backend:$UP" backend
  "$CTR" build -t "$REGISTRY/pep/frontend:$TAG" -f internal/docker/frontend.Dockerfile \
    --build-arg DEPS_IMAGE="$REGISTRY/upstream/frontend-deps:$UP" \
    --build-arg BASE_IMAGE="$REGISTRY/upstream/frontend:$UP" frontend
  "$CTR" push "$REGISTRY/pep/backend:$TAG"
  "$CTR" push "$REGISTRY/pep/frontend:$TAG"
fi

kubectl kustomize deploy/internal | sed "s/:INTERNAL_TAG\$/:$TAG/" | kubectl apply -f -
for d in backend celery-worker celery-worker-llm celery-beat frontend; do
  kubectl rollout status "deployment/$d" -n "$NS" --timeout=600s
done
kubectl get deploy -n "$NS" -o custom-columns='NAME:.metadata.name,READY:.status.readyReplicas,IMAGE:.spec.template.spec.containers[0].image'
