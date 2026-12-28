#!/usr/bin/env bash
# [사내망] 복사해 온 외부 소스 폴더를 upstream/v<버전> 태그로 등록한다. 현재 브랜치와 작업 파일은 건드리지 않는다.
#   사내 저장소 안에서:  bash internal/scripts/import-source.sh <복사해 온 소스 폴더>
# 태그가 앞 버전에 이어지므로 외부 .git 없이도 병합할 때 외부가 바꾼 부분만 들어온다.
set -euo pipefail
SRC="$(cd "${1:?복사해 온 소스 폴더를 넣는다}" && pwd)"
cd "$(git rev-parse --show-toplevel)"
[ "$SRC" != "$PWD" ] || { echo "사내 저장소에 덮어쓰지 말고 다른 폴더에 복사한 뒤 그 폴더를 넣는다" >&2; exit 1; }

for d in backend/app frontend/src deploy/k8s/base docs scripts frontend/package.json CHANGELOG.md .gitattributes; do
  [ -e "$SRC/$d" ] || { echo "복사가 덜 됐다: $d 가 없다" >&2; exit 1; }
done
VER="$(sed -nE 's/^  "version": "([0-9.]+)".*/\1/p' "$SRC/frontend/package.json")"
TAG="upstream/v${VER:?frontend/package.json 에서 버전을 읽지 못했다}"
PREV="$(git for-each-ref --count=1 --sort=-v:refname --format='%(refname:strip=2)' 'refs/tags/upstream/v*')"
if [ -n "$PREV" ] && [ "$(printf '%s\n' "$PREV" "$TAG" | sort -V | tail -1)" = "$PREV" ]; then
  echo "$TAG 는 이미 등록된 $PREV 보다 새 버전이 아니다" >&2; exit 1
fi

GIT_DIR="$(git rev-parse --absolute-git-dir)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
export GIT_DIR GIT_WORK_TREE="$SRC" GIT_INDEX_FILE="$tmp/index"
cd "$SRC"
git -c core.fileMode=false -c core.safecrlf=false add -A -f -- . \
  ':(exclude,glob)**/node_modules/**' ':(exclude,glob)**/__pycache__/**' ':(exclude,glob)**/.venv/**' \
  ':(exclude,glob)**/dist/**' ':(exclude,glob)**/.env'
# 압축 파일이나 Windows 를 거치면 실행 권한이 사라진다 — 복사 경로와 무관하게 늘 같은 결과가 되도록 #! 줄로 정한다.
git ls-files -z | while IFS= read -r -d '' f; do
  head=""; IFS= read -r -n2 head <"$f" 2>/dev/null || true
  [ "$head" != '#!' ] || printf '%s\0' "$f"
done | git update-index -z --chmod=+x --stdin

commit="$(git commit-tree "$(git write-tree)" ${PREV:+-p "$PREV"} -m "외부 v$VER 소스")"
git tag "$TAG" "$commit"
echo "등록 완료: $TAG (파일 $(git ls-files | wc -l)개)"
[ -z "$PREV" ] || { echo "$PREV 와 비교:"; git diff --shortstat "$PREV" "$TAG"
  echo "외부에서 없어진 파일 $(git diff --name-only --no-renames --diff-filter=D "$PREV" "$TAG" | wc -l)개 — 예상보다 많으면 복사가 덜 된 것이다"; }
