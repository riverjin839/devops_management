---
name: release
description: 새 버전을 릴리스할 때(마이너 기능 추가/패치) 사용. SemVer 버전업, CHANGELOG 갱신, main 병합 후 vX.Y.Z 태그·GitHub Release 까지 trunk 기반 절차를 따른다.
---

# 릴리스 (SemVer + trunk 기반)

전략 상세: `docs/branch-tag-strategy.md`. `main` 단일 트렁크 + `vX.Y.Z` 태그.

> **기본적으로는 이 스킬을 수동 실행할 필요가 없다.** `feat:`/`fix:` 등 conventional commit
> prefix(scope 포함 `feat(ui):` 도 인식 — `scripts/release/decide_bump.py`)를 가진 PR 이 `main` 에 머지되면 `.github/workflows/auto-release.yml` 이 버전업 →
> CHANGELOG 확정 → 태그 push 까지 자동으로 수행한다. 이 스킬은 hotfix 나 자동화가 실패했을
> 때(예: `RELEASE_PAT` 미설정으로 태그 push 가 `release.yml` 을 못 띄운 경우)의 수동 fallback
> 절차다.

## 버전 결정
- `feat:` 포함 → **MINOR**(x.Y.0). `fix:`/`docs:`/`chore:` 만 → **PATCH**(x.y.Z).
  하위호환 깨짐 → **MAJOR**.

## 절차
1. 대상 PR 들을 `main` 에 squash 병합. 게이트 그린 확인:
   - frontend: `cd frontend && npm run lint && npx tsc --noEmit && npm run build`
   - backend: CI `pytest`(Postgres/Redis 서비스 컨테이너).
2. **버전 3곳** 동시 수정 → 새 `X.Y.Z`:
   - `frontend/package.json` `"version"`
   - `backend/app/main.py` FastAPI `version="..."`
   - `backend/app/main.py` `root()` 응답 `"version": "..."`
3. `CHANGELOG.md` 최상단에 새 섹션(`## [X.Y.Z] - YYYY-MM-DD`) + Added/Changed/Fixed + 하단 링크.
   (2~3 은 `python3 scripts/release/bump_version.py <minor|patch>` 로 한 번에 처리 가능 —
   `--dry-run` 으로 먼저 결과 미리보기 권장.) 사이드바 "릴리즈 노트" 패널은 이 파일을 backend
   API(`/api/v1/release-notes`)로 직접 파싱해 보여주므로 별도 동기화 파일은 없다.
4. `chore(release): vX.Y.Z` 커밋 → PR → main 병합.
5. 병합된 main 에 annotated 태그 push — **여기까지가 수동 마지막 단계**:
   ```bash
   git checkout main && git pull
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z
   ```
6. (자동) 태그 push 시 `.github/workflows/release.yml` 이 **GitHub Release 생성**(본문 = CHANGELOG `## [X.Y.Z]` 섹션) + **GHCR 이미지 `:X.Y.Z`/`:X.Y`/`:latest` 태깅**을 수행한다. 손으로 Release 를 만들거나 이미지를 태깅하지 않는다.

> 환경 제약: 격리된 실행 환경에서는 태그 ref push 가 막혀 있을 수 있다(403). 그 경우 5단계는 push 권한 있는 곳에서 수행하거나 GitHub UI "Draft a release from tag(Target=main)" 로 태그를 만들면 `release.yml` 이 동일하게 동작한다.

## 규칙
- 태그는 **main 커밋에만**(작업 브랜치 금지). 접두사 `v`. pre-release `vX.Y.Z-rc.N`.
- 커밋은 Conventional Commits 유지(`feat`/`fix`/`docs`/`refactor`/`chore`).
- 핫픽스: `hotfix/<설명>` → PR → main → PATCH 태그.
- 이미 릴리스된 CHANGELOG 섹션을 고치는 정리 PR 은 제목에 `[changelog-fix]` 를 붙인다(CI 가드·
  auto-release 구제 우회). 수동 bump 에서 끼어든 항목을 되돌리려면
  `bump_version.py <kind> --rescue-from <직전 main ref>` (`docs/branch-tag-strategy.md` 참고).
- 오래된 릴리스 섹션은 `docs/changelog/archive-*.md` 로 **원문 그대로** 옮긴다(현재 `archive-v1.0-1.99.md`). 섹션 보호 검사는
  아카이브에 같은 본문이 있으면 통과시키고, 릴리즈 노트 API 는 아카이브도 읽는다 — 옮기면서 본문을 고치지 않는다.

## CHANGELOG · 버전 관리 상세 (루트 CLAUDE.md 에서 이동)

**기능 추가(`feat:`)나 패치(`fix:`)를 담은 PR 은 `CHANGELOG.md` 의 `## [Unreleased]` 섹션에
항목을 추가해야 한다.** PR 본문만 쓰고 CHANGELOG 갱신을 빠뜨리지 않는다 — 릴리스 버전 섹션과
사이드바 "릴리즈 노트" 패널 모두 이 섹션에서 파생된다.

- 위치: `CHANGELOG.md` 최상단 `## [Unreleased]` 아래, 변경 성격에 따라 `### Added` /
  `### Fixed` / `### Changed` 하위에 한두 줄로 추가 (기존 항목 형식 참고 — 굵게 기능명,
  이어서 사용자 관점 요약, 필요 시 `Backend:`/`Frontend:` 로 구현 포인트 짧게).
- 버전/브랜치/태그 전체 전략은 `docs/branch-tag-strategy.md` 참고. SemVer(`vMAJOR.MINOR.PATCH`),
  버전 소스는 `frontend/package.json` `version` + `backend/app/main.py` FastAPI `version`.
- **릴리스 자동화**: `feat:`/`fix:` 등 conventional commit prefix PR(scope 포함 `feat(ui):` 도
  인식 — 판정은 `scripts/release/decide_bump.py`)이 `main` 에 머지되면
  `.github/workflows/auto-release.yml` 이 SemVer 버전을 자동으로 올리고(`feat`→MINOR,
  `fix`/`docs`/`chore`/`refactor`→PATCH) `CHANGELOG.md` 의 `[Unreleased]` 를 새 버전 섹션으로 확정한 뒤 `vX.Y.Z` 태그를
  push 한다(→ `release.yml` 이 GHCR 이미지 태깅 + GitHub Release 생성). 버전 3곳 수정과
  CHANGELOG 섹션 확정은 `scripts/release/bump_version.py` 로 자동화돼 있다. 수동 `/release`
  스킬은 hotfix 나 자동화 실패 시의 fallback 이다 — 평소엔 실행할 필요 없음.
- **이미 릴리스된 섹션은 고치지 않는다.** PR CI 가 base 에 있던 `## [X.Y.Z]` 섹션 변경을 막고
  (`scripts/release/check_changelog_sections.py`), CI 이후 릴리스가 끼어든 경우는 auto-release 가
  끼어든 항목을 `[Unreleased]` 로 되돌린다. 의도적 위치 정리 PR 만 제목에 `[changelog-fix]`.
  상세는 `docs/branch-tag-strategy.md` "이미 릴리스된 섹션 보호".
- **머지에 실패해 남은 `chore(release)` PR 은 충돌 해결로 머지하지 않는다.** auto-release 는 한 줄로
  돌고(`concurrency`) 실패한 릴리스 PR 을 스스로 닫는다. 버전 3곳·CHANGELOG 최신 섹션 일치는 CI 가
  `scripts/release/check_versions.py` 로 검사한다(1.64.2 충돌 머지로 `main.py` 버전 줄 중복 → backend 기동 불가 이력).

### 사이드바 "릴리즈 노트" 패널

상단바 오른쪽 끝 도움말(?) 메뉴의 "릴리즈 노트" 항목을 클릭하면
우측 SidePane(`ReleaseNotesPanel`)에 버전별 변경 이력이 테이블(버전/날짜/요약)로 표시되고, 행을
클릭하면 섹션별(Added/Fixed/Changed 등) 상세가 펼쳐진다. Backend `GET /api/v1/release-notes`
(`release_notes` 라우터)가 `CHANGELOG.md` 를 이미지 안에서 직접 파싱해 응답하므로 **별도로
동기화해야 하는 사본 파일이 없다** — `CHANGELOG.md` 만 정확히 갱신하면 자동으로 반영된다
(`[Unreleased]` 섹션은 이 API 응답에서 제외).
