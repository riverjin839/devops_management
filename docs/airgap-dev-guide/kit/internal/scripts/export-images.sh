#!/usr/bin/env bash
# [외부망 PC] 이 소스와 같은 버전의 이미지를 반입용 폴더로 묶는다. 소스 폴더 옆에 pep-images-<버전>/ 이 생긴다.
#   외부 소스 폴더 안에서:  bash docs/airgap-dev-guide/kit/internal/scripts/export-images.sh
set -euo pipefail
KIT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$(cd "$KIT/../../.." && pwd)"
VER="$(sed -nE 's/^  "version": "([0-9.]+)".*/\1/p' "$SRC/frontend/package.json")"
OUT="$SRC/../pep-images-${VER:?frontend/package.json 에서 버전을 읽지 못했다}"
CTR="${CTR_CLI:-docker}"
PLATFORM="${PLATFORM:-linux/amd64}"
ctx="$(mktemp -d)"; trap 'rm -rf "$ctx"' EXIT
mkdir "$OUT"

mapfile -t images < <(grep -vE '^(#|$)' "$KIT/internal/images.txt" | sed "s/@UP@/$VER/g" | cut -d' ' -f1)
for i in "${images[@]}"; do "$CTR" pull --platform "$PLATFORM" "$i"; done

# 사내 빌드·테스트가 인터넷 없이 되도록 npm 패키지와 pytest 를 담은 이미지를 여기서 만든다.
cp "$SRC"/frontend/package.json "$SRC"/frontend/package-lock.json "$ctx"
"$CTR" build --platform "$PLATFORM" -t "pep-build/frontend-deps:$VER" -f "$KIT/internal/docker/frontend-deps.Dockerfile" "$ctx"
"$CTR" build --platform "$PLATFORM" -t "pep-build/backend-test:$VER" -f "$KIT/internal/docker/backend-test.Dockerfile" \
  --build-arg BASE_IMAGE="$(grep -oE '^[^ #]+/backend:' "$KIT/internal/images.txt")$VER" "$ctx"

"$CTR" save "${images[@]}" "pep-build/frontend-deps:$VER" "pep-build/backend-test:$VER" | gzip > "$OUT/images.tar.gz"
(cd "$OUT" && sha256sum images.tar.gz > SHA256SUMS)
ls -lh "$OUT"
