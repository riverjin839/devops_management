---
name: sync-main
description: 작업 브랜치에 최신 main 을 병합하면서 변경 기록(CHANGELOG)·버전 3곳·결정 번호(D-번호)를 바로잡을 때 사용. "main 병합해줘", "최신 main 반영", "브랜치 최신화", "PR 충돌 해결", "결정 번호 겹침" 요청이 오거나, CI 의 릴리스 섹션 보호 검사(check_changelog_sections)가 실패하면 이 스킬을 따른다.
---

# sync-main — main 병합 정리

브랜치를 만든 뒤 auto-release 와 다른 PR 이 끼어들면 세 가지가 어긋난다. **충돌 없이 병합돼도 어긋날 수 있으니**
3~5 는 항상 확인한다.

- 내 변경 기록이 이미 릴리스된 `## [X.Y.Z]` 섹션 안으로 들어간다.
- 버전 3곳이 충돌하거나 줄이 겹친다.
- 같은 D-번호를 두 PR 이 다른 결정에 쓴다.

## 절차

1. 작업 트리가 깨끗한지 본다(`git status --short`). 커밋하지 않은 변경이 있으면 먼저 커밋한다.
2. 병합한다. 커밋은 정리를 끝낸 뒤 6 에서 한다.
   ```bash
   git fetch origin main
   git merge --no-commit --no-ff origin/main
   ```
   코드 충돌은 양쪽 의도를 모두 살려 푼다. 어느 쪽이 맞는지 코드로 판단할 수 없으면 사용자에게 묻는다.
3. **버전 3곳은 main 값을 그대로 쓴다** — `frontend/package.json`, `backend/app/main.py` 의 `FastAPI(version=…)` 와
   `root()` 응답. 브랜치에서 버전을 올리지 않는다.
4. **CHANGELOG** — 릴리스된 섹션과 `X.Y.Z 이후 main 에 병합된 변경` 줄은 main 그대로 두고, 내 항목만
   `## [Unreleased]` 아래로 옮긴다. main 의 [Unreleased] 에 같은 제목(`### Added` 등)이 있으면 그 아래에 합친다.
   ```bash
   git diff origin/main -- CHANGELOG.md
   ```
   여기에 내 항목이 추가된 줄만 [Unreleased] 안에 보여야 한다.
5. **D-번호** — 겹친 번호를 찾는다. main 에 먼저 들어간 결정이 번호를 갖고, **내 결정을** 새 번호로 옮긴다.
   ```bash
   ids() { sed -n '/^## 결정 표/,$p' | grep -oE '^\| D-[0-9]+' | sort; }
   diff <(git show origin/main:docs/DECISIONS.md | ids | uniq -d) <(ids < docs/DECISIONS.md | uniq -d)  # 새로 겹친 번호
   ids < docs/DECISIONS.md | sort -V | tail -1           # 마지막 번호
   git diff origin/main | grep -E '^\+.*D-<옛 번호>'     # 내가 쓴 곳
   ```
   - 저장소 전체를 일괄 치환하지 않는다 — main 쪽 결정을 가리키는 참조까지 바뀐다. 마지막 명령에 나온 줄에서만,
     내 결정을 가리키는 것만 고친다(코드 주석·`CODE_MAP.md`·`docs/screens/`·CHANGELOG 포함).
   - 옛날에 두 번 발급된 번호(D-031 등)는 `diff` 에 나오지 않는다 — 건드리지 않는다.
   - 새 파일은 `git add` 해야 이 diff 에 나온다.
   - 감사 라운드 파일과 `DESIGN.md` §2.1 찾기 표·마지막 번호도 맞춘다.
6. 검사를 통과시킨 뒤 커밋한다. 충돌 표식 검사와 정적 검사는 아래와 같고, 병합으로 바뀐 영역의
   lint·tsc·build·pytest 는 루트 `CLAUDE.md` 의 머지 전 게이트를 따른다.
   ```bash
   git add -A && git diff --cached --check
   python3 scripts/release/check_changelog_sections.py origin/main
   python3 scripts/release/check_versions.py
   python3 scripts/docs/check_docs_sync.py
   ```
   커밋 제목은 실제로 조정한 것만 적는다. 예: `Merge origin/main (v2.36.3) — 드롭 추적 결정을 D-327 로, 변경 기록을 Unreleased 로 옮김`
7. 작업 브랜치에 push 한다. rebase·force push 는 하지 않는다. PR 제목·본문에 옛 D-번호가 있으면 함께 고친다.

## 하지 않는 것

- `chore(release)` PR 의 충돌을 풀어 머지하지 않는다 — `release` 스킬 참고.
- 릴리스 섹션 보호 검사를 넘기려고 PR 제목에 `[changelog-fix]` 를 붙이지 않는다. 의도적인 위치 정리 PR 전용이다.
