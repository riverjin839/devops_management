#!/usr/bin/env bash
# [사내망] 반입한 폴더를 검증하고 소스는 upstream/v<버전> 태그로, 이미지는 사내 레지스트리로 올린다. 현재 브랜치는 건드리지 않는다.
#   사용: internal/scripts/import-release.sh <버전> <반입 폴더>
set -euo pipefail
VER="${1:?버전}"; DIR="$(cd "${2:?반입 폴더}" && pwd)"
cd "$(git rev-parse --show-toplevel)"
REGISTRY="${REGISTRY:-registry.corp.example}"
CTR="${CTR_CLI:-docker}"

(cd "$DIR" && sha256sum -c SHA256SUMS)
git bundle verify "$DIR/source.bundle"
git fetch --no-tags "$DIR/source.bundle" "refs/tags/v$VER:refs/tags/upstream/v$VER"

"$CTR" load -i "$DIR/images.tar.gz"
{
  grep -vE '^(#|$)' internal/images.txt | sed "s/@UP@/$VER/g"
  echo "pep-build/frontend-deps:$VER upstream/frontend-deps:$VER"
  echo "pep-build/backend-test:$VER upstream/backend-test:$VER"
} | while read -r src dst; do
  "$CTR" tag "$src" "$REGISTRY/$dst"
  "$CTR" push "$REGISTRY/$dst" </dev/null
done
echo "반입 완료: upstream/v$VER"
