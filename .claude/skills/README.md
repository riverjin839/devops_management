# Agent Skills (`.claude/skills/`)

이 폴더는 **Claude Code Agent Skills** 규칙을 따른다. 요즘 권장되는 정리 방식이며,
프로젝트의 재사용 가능한 작업 절차(playbook)를 **구조화·모듈화**해 담는다.

## 규칙 (맞는 형식)
- 한 스킬 = 한 폴더: `.claude/skills/<skill-name>/SKILL.md`
- `SKILL.md` 상단에 **YAML frontmatter**:
  ```yaml
  ---
  name: skill-name              # 소문자-하이픈
  description: 언제 이 스킬을 써야 하는지 (트리거 포함). 모델이 이걸 보고 자동 선택.
  ---
  ```
- 본문은 마크다운 절차/체크리스트. 같은 폴더에 보조 파일(스크립트·템플릿)을 둘 수 있고
  SKILL.md 에서 상대경로로 참조한다.
- 개인용은 `~/.claude/skills/`, 프로젝트 공유용은 이 저장소의 `.claude/skills/` (← 이쪽).
- 전역 컨벤션·아키텍처 설명은 `CLAUDE.md` 에, **"X 하는 법" 작업 절차**는 여기 스킬에.

## 수록 스킬
| 스킬 | 언제 쓰나 |
|---|---|
| `capture-intent` | 큰 기능(새 화면·새 실행 경로·DB 구조 변경·기능 삭제)을 설계하기 전에 — 문제·원하는 결과·성공 기준을 `intent.md` 한 쪽으로 남긴다 |
| `add-deep-checker` | 새 점검 항목(인증서·OS·스토리지·네트워크 등)을 추가할 때 |
| `backend-feature` | 새 모델/라우터/마이그레이션(FastAPI)을 추가할 때 |
| `frontend-page` | 새 React 페이지(클러스터 선택형 포함)를 만들 때 |
| `editor-docs` | 리치텍스트 에디터·문서 템플릿·이미지/렌더 관련 작업을 할 때 |
| `release` | 새 버전 릴리스(마이너/패치) — SemVer 버전업·CHANGELOG·태그 절차 |
| `sync-main` | 작업 브랜치에 최신 main 을 병합할 때 — 변경 기록을 `[Unreleased]` 로, 버전 3곳은 main 값으로, 겹친 D-번호는 새 번호로 |
| `docs-sync` | 기능 추가/변경 후 문서(README·CLAUDE.md·CODE_MAP·SCREENS·CHANGELOG) 동기화. CI `docs-sync` 검사 실패 시 |
| `km-patterns` | KM(K8s Manager) 운영 패턴(실행 순서 그래프·유지보수 모드·업그레이드 사전 점검·집계 알람·재시작 대기·자동 복구 예산 등)을 PEP 에 이식할 때. 모듈형 — `modules/` 에서 필요한 것만 읽는다 |
| `host-inspector` | Cloudera Manager Host Inspector · Ambari Host Checks 분석과 PEP "노드 인스펙터"(노드 사전·정기 점검 — 이름 해석·시간·커널 튜닝·버전/UID 일치·디스크·잔여물) 이식 설계. 모듈형 — `modules/` 에서 필요한 것만 읽는다 |
| `pep-ui-design` | 새 화면·탭·목업을 그리기 전에 — 카드 대신 엑셀 시트형 표, 핵심 단어와 버튼만(용어·설명은 hover), 같은 영역 기존 화면 패턴 재사용. 절차·시트 규격·자가 점검 |
| `ux-ui-designer` | 디자인 감사·UX 점검·`DESIGN.md` 현행화/백로그 운영 (전담 에이전트: `.claude/agents/ux-ui-designer.md`) |

> 아카이브: 범용 디자인 스킬 `impeccable`·`ui-ux-pro-max` 와 `impeccable-*` 에이전트 4종은 PEP 고정 토큰·테마 규격과 충돌해
> `.claude/skills-archive/`·`.claude/agents-archive/` 로 옮겼다(자동 로드되지 않음). 디자인 요청의 진입점은 `pep-ui-design` 하나다.

> 참고: 인스펙터 내장 점검(Python 체커)의 구조와 추가 방법은 `add-deep-checker` 에 정리.
