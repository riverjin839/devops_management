#!/usr/bin/env bash
# [사내망] 반입한 이미지 폴더를 검증하고 사내 레지스트리로 올린다.
#   사용: internal/scripts/import-images.sh <버전> <pep-images-버전 폴더>
set -euo pipefail
VER="${1:?버전}"; DIR="$(cd "${2:?반입 폴더}" && pwd)"
cd "$(git rev-parse --show-toplevel)"
REGISTRY="${REGISTRY:-registry.corp.example}"
CTR="${CTR_CLI:-docker}"

(cd "$DIR" && sha256sum -c SHA256SUMS)

"$CTR" load -i "$DIR/images.tar.gz"
{
  grep -vE '^(#|$)' internal/images.txt | sed "s/@UP@/$VER/g"
  echo "pep-build/frontend-deps:$VER upstream/frontend-deps:$VER"
  echo "pep-build/backend-test:$VER upstream/backend-test:$VER"
} | while read -r src dst; do
  "$CTR" tag "$src" "$REGISTRY/$dst"
  "$CTR" push "$REGISTRY/$dst" </dev/null
done
echo "이미지 올리기 완료: $VER"
