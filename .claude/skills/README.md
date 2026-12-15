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
| `add-deep-checker` | 새 점검 항목(인증서·OS·스토리지·네트워크 등)을 추가할 때 |
| `backend-feature` | 새 모델/라우터/마이그레이션(FastAPI)을 추가할 때 |
| `frontend-page` | 새 React 페이지(클러스터 선택형 포함)를 만들 때 |
| `editor-docs` | 리치텍스트 에디터·문서 템플릿·이미지/렌더 관련 작업을 할 때 |
| `release` | 새 버전 릴리스(마이너/패치) — SemVer 버전업·CHANGELOG·태그 절차 |
| `docs-sync` | 기능 추가/변경 후 문서(README·CLAUDE.md·CODE_MAP·SCREENS·CHANGELOG) 동기화. CI `docs-sync` 검사 실패 시 |
| `km-patterns` | KM(K8s Manager) 운영 패턴(실행 순서 그래프·유지보수 모드·업그레이드 사전 점검·집계 알람·재시작 대기·자동 복구 예산 등)을 PEP 에 이식할 때. 모듈형 — `modules/` 에서 필요한 것만 읽는다 |
| `host-inspector` | Cloudera Manager Host Inspector · Ambari Host Checks 분석과 PEP "노드 인스펙터"(노드 사전·정기 점검 — 이름 해석·시간·커널 튜닝·버전/UID 일치·디스크·잔여물) 이식 설계. 모듈형 — `modules/` 에서 필요한 것만 읽는다 |
| `pep-ui-design` | 새 화면·탭·목업을 그리기 전에 — 카드 대신 엑셀 시트형 표, 핵심 단어와 버튼만(용어·설명은 hover), 같은 영역 기존 화면 패턴 재사용. 절차·시트 규격·자가 점검 |
| `ux-ui-designer` | 디자인 감사·UX 점검·`DESIGN.md` 현행화/백로그 운영 (전담 에이전트: `.claude/agents/ux-ui-designer.md`) |
| `impeccable` | 프론트엔드 화면(웹/랜딩/대시보드/컴포넌트) 디자인 품질 개선 — 3rd-party 스킬([impeccable.style](https://impeccable.style)). `/impeccable init` 으로 시작, `polish`/`audit`/`critique` 등 23개 서브커맨드 + 60개 결정론적 안티패턴 감지 규칙 제공 (전담 에이전트 4종: `.claude/agents/impeccable-*.md`) |
| `ui-ux-pro-max` | UI/UX 참고 데이터(스타일·팔레트·글꼴 조합·차트·UX 지침, 스택별 규칙) 검색 — 3rd-party 스킬(`npx uipro-cli init --ai claude` 로 설치). `scripts/search.py` 로 조회. 웹폰트·그라디언트·글래스모피즘·카드 그리드 등 PEP 금지 항목과 겹치면 `pep-ui-design`·`DESIGN_SYSTEM.md` 가 우선 |

> 참고: 운영 점검(Ops Checks) 콘솔 아키텍처와 점검 소스 추가는 `add-deep-checker` 에 정리.
