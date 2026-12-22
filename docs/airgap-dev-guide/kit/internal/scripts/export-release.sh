#!/usr/bin/env bash
# [외부망 PC] 외부 릴리스 한 벌(소스 번들 + 이미지)을 반입용 폴더로 묶는다. 사내 코드는 다루지 않는다.
#   외부 저장소 clone 안에서:  docs/airgap-dev-guide/kit/internal/scripts/export-release.sh <버전> [사내가 이미 가진 버전]
set -euo pipefail
KIT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$(git rev-parse --show-toplevel)"

VER="${1:?외부 릴리스 버전을 넣는다 (예: 2.12.0)}"
PREV="${2:-}"
OUT="release-$VER"
CTR="${CTR_CLI:-docker}"
PLATFORM="${PLATFORM:-linux/amd64}"
ctx="$(mktemp -d)"; trap 'rm -rf "$ctx"' EXIT
mkdir "$OUT"

git fetch origin --tags
git bundle create "$OUT/source.bundle" "${PREV:+v$PREV..}v$VER"

mapfile -t images < <(grep -vE '^(#|$)' "$KIT/internal/images.txt" | sed "s/@UP@/$VER/g" | cut -d' ' -f1)
for i in "${images[@]}"; do "$CTR" pull --platform "$PLATFORM" "$i"; done

# 사내 빌드·테스트가 인터넷 없이 되도록 npm 패키지와 pytest 를 담은 이미지를 여기서 만든다.
git archive "v$VER" frontend/package.json frontend/package-lock.json | tar -x -C "$ctx"
"$CTR" build --platform "$PLATFORM" -t "pep-build/frontend-deps:$VER" -f "$KIT/internal/docker/frontend-deps.Dockerfile" "$ctx/frontend"
"$CTR" build --platform "$PLATFORM" -t "pep-build/backend-test:$VER" -f "$KIT/internal/docker/backend-test.Dockerfile" \
  --build-arg BASE_IMAGE="$(grep -oE '^[^ #]+/backend:' "$KIT/internal/images.txt")$VER" "$ctx"

"$CTR" save "${images[@]}" "pep-build/frontend-deps:$VER" "pep-build/backend-test:$VER" | gzip > "$OUT/images.tar.gz"
(cd "$OUT" && sha256sum source.bundle images.tar.gz > SHA256SUMS)
ls -lh "$OUT"
