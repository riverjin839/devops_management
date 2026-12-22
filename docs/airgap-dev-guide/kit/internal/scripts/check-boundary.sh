#!/usr/bin/env bash
# 코어/사내 경계 검사 — 병합 뒤와 모든 MR 에서 돌린다. 하나라도 어긋나면 종료 코드 1.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

REGISTRY="${REGISTRY:-registry.corp.example}"
BASE="upstream/v$(cat internal/UPSTREAM_VERSION)"
OWN='^(internal|backend/internal|frontend/src/internal|deploy/internal)/'
fail=0
err() { echo "실패: $*" >&2; fail=1; }

git merge-base --is-ancestor "$BASE" HEAD || err "$BASE 가 현재 브랜치에 병합돼 있지 않다"

# 1) 외부가 사내 전용 경로를 쓰기 시작했는가
taken="$(git ls-tree -r --name-only "$BASE" | grep -E "$OWN" || true)"
[ -z "$taken" ] || err "외부 버전에 사내 전용 경로가 생겼다:"$'\n'"$taken"

# 2) 목록에 없는 코어 파일을 고쳤는가
changed="$(git diff --name-only "$BASE" HEAD | grep -vE "$OWN" || true)"
extra="$(comm -23 <(sort <<<"$changed") <(grep -v '^#' internal/core-patches.txt | sort) | sed '/^$/d')"
[ -z "$extra" ] || err "core-patches.txt 에 없는 코어 변경:"$'\n'"$extra"

# 3) 프론트 접점 두 줄이 살아 있는가
grep -q "@/internal/routes" frontend/src/App.tsx && grep -q "{internalRoutes}" frontend/src/App.tsx \
  || err "frontend/src/App.tsx 의 사내 라우트 접점이 사라졌다"

# 4) 사내 백엔드가 core.py 를 거치지 않고 app.* 를 직접 쓰는가
direct="$(grep -rnE '^\s*(from|import) app(\.|\s)' backend/internal --include='*.py' | grep -vE '/(core|asgi)\.py:' || true)"
[ -z "$direct" ] || err "app.* 직접 import (core.py 를 거칠 것):"$'\n'"$direct"

# 5) 배포 정의가 렌더링되고, 모든 이미지가 사내 레지스트리를 가리키는가
rendered="$(kubectl kustomize deploy/internal)" || { err "kustomize 렌더링 실패"; rendered=""; }
outside="$(grep -E '^\s*-?\s*image:' <<<"$rendered" | grep -v "$REGISTRY/" || true)"
[ -z "$outside" ] || err "사내 레지스트리가 아닌 이미지:"$'\n'"$outside"

# 6) 배포에 쓰는 이미지가 반입 목록에 있는가 — 외부 업데이트로 새 이미지·새 태그가 생기면 여기서 걸린다
missing="$(grep -oE "$REGISTRY/[^\" ]+" <<<"$rendered" | sed "s#^$REGISTRY/##" | grep -vE '^pep/(backend|frontend):' | sort -u \
  | while read -r i; do grep -qE " $i\$" internal/images.txt || echo "$i"; done)"
[ -z "$missing" ] || err "internal/images.txt 에 없는 이미지:"$'\n'"$missing"

# 7) CI 가 같은 외부 버전의 이미지를 쓰는가
grep -q "UPSTREAM: \"$(cat internal/UPSTREAM_VERSION)\"" internal/ci/.gitlab-ci.yml || err ".gitlab-ci.yml 의 UPSTREAM 이 UPSTREAM_VERSION 과 다르다"

[ "$fail" = 0 ] && echo "경계 검사 통과 ($BASE)"
exit "$fail"
