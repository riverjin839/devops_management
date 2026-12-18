# 통합 문서 — 설계 계획 (검토용)

> 상태: **1단계(상단바) 구현 · 문서함 이후는 `docs/02-design/documents-hub` 로 대체.** `/assistant/docs`(② 문서함)·`/assistant/docs/:kind/:id`(③ 열람·묻기)는 `/documents`·`/documents/:kind/:id` 로 옮겨 구현했다(2026-12-18) — 아래 `/assistant/docs` 표기는 계획 당시 기록이다. 목업 `preview/mockups.html`(브라우저로 열기, 상단 버튼으로 화면 전환).
> 요청(2026-12-14): devops_management 안의 모든 문서 관리를 한 페이지로 통합. **우측 상단 챗봇 아이콘이 메인 UI 의 첫 진입점**, **기존 상단바 앱 기능은 모두 제거**.
> 기반: DEVOPS AI ASSISTANT(`/assistant`, `docs/02-design/devops-ai-assistant/`) · 문서 관리(`/documents`) · 지식 허브(`/docs`).

## 0. 한 장 요약

| 질문 | 답 |
|---|---|
| 어디서 들어가나 | 상단바 우측 `Bot` 아이콘 하나(⌘/Ctrl+J). 클릭 → `/assistant` — 대화 + 문서함이 한 화면 셸 안에 있다. |
| 상단바에 남는 것 | **어시스턴트 · 알람 벨 · 도움말/계정** 3개뿐. 설치 앱 버튼·즐겨찾기·「+」 앱 추가·좁은 화면 「메뉴」 트리거는 삭제. |
| 통합 문서함 | `/assistant/docs` — 문서 종류 9가지를 **한 장의 시트**(행 = 문서)로. 문제(재게시 필요·동기화 오류·승인 대기 제안) 먼저, 검색 + AI 검색 + 종류 칩. |
| 문서 열기 | `/assistant/docs/:kind/:id` — 가운데 본문, 오른쪽 「묻기」 패널(이 문서 범위로 어시스턴트에 질문). 편집은 1단계에서 기존 편집 화면으로 이동. |
| 대화에서 문서 | 어시스턴트가 통합 문서 검색 도구(`docs_search`)로 찾고, 답 아래 **근거 문서 시트**로 인용 → 클릭하면 문서함 열람. |
| 기존 화면 | `/docs`(지식 허브)·`/documents` 는 `/assistant/docs` 로 redirect. 편집 화면(`/work-guides/:id/edit` 등)·전용 캔버스(마인드맵·온톨로지)는 유지. |

---

## 1. 현재 상태 — 문서가 흩어진 곳

| 종류 | 현재 화면 | 모델 | 편집 | 외부 연동 | 검색/RAG | 통합 방식 |
|---|---|---|---|---|---|---|
| 작업 가이드(파트 문서) | `/documents`, `/work-guides` | `work_guide` | TipTap | Confluence 가져오기·게시 | 임베딩 ○ | **1급** — 문서함 행 + 열람 + 동기화 동작 |
| Q&A 노트 | `/ops-notes` | `ops_note` | Rich | — | 임베딩 ○ | **1급** |
| 위키 페이지(승인본) | `/llm-wiki` | `LlmWikiPage` | 승인 흐름 | — | 청크 ○ | **1급** 열람 · 변경 제안 승인은 기존 화면 |
| 위키 원문(MD 소스) | `/llm-wiki` 소스 | `LlmWikiDocument` | 읽기 전용 | git·서버 경로·업로드 | 청크 ○ | **1급** 열람 — 저장소 `docs/*.md`·`CLAUDE.md` 도 git 소스로 이 종류에 들어온다 |
| 서비스 아키텍처 문서 | `/service-architecture` | `service_arch_doc` | 자동 현행화 | cron | 신규 | **1급** 열람 |
| 운영 점검 리포트 | `/llm-ops` | `LlmOpsReport` | 읽기 전용 | — | 신규 | **1급** 열람 |
| 명령어 | `/commands` | `command_entry` | 폼 | — | 신규 | **1급** |
| 마인드맵 | `/mindmap` | `mindmap` | 캔버스 | — | — | 행만 — 열면 기존 캔버스 |
| 기술 동향 | `/trends` | `trend` | 자동 수집 | RSS·GitHub | — | 행만 — 기본 필터에서 제외(건수 많음) |
| 온톨로지 그래프 | `/ontology` | `ontology` | 그래프 | — | — | **제외**(문서 아님) — 사이드바 링크만 |
| 지식 허브 | `/docs` | (조합 화면) | — | — | — | **흡수** → redirect |

지식 허브(`KnowledgeHubPage`)는 프론트에서 API 5개를 각각 불러 합친다(`opsNotesApi`·`commandsApi`·`workGuidesApi`·`workItemsApi`·`workflowsApi`). 통합 문서함은 이를 **서버 한 엔드포인트**로 옮긴다(§4).

---

## 2. 상단바 변경 (`components/layout/AppTopBar.tsx`)

| 요소 | 처리 |
|---|---|
| 설치 앱 버튼(`renderInstalled` — 업무 도메인 leaf) | **삭제** |
| 즐겨찾기 버튼 + flyout(`FavoritesFlyoutBody`) | **삭제** — §6 결정 2 |
| 「+」 앱 추가(`AddAppDialog`, `topbarAppSections`) | **삭제**(다이얼로그 자체는 사이드바가 계속 사용) |
| 1024px 미만 「메뉴」 트리거 + flyout | **삭제** |
| `Bot` 어시스턴트 링크 | **유지·강조** — 오른쪽 그룹 맨 앞, 현재 위치면 눌림 |
| `WorkAlarmBell` · 계정 슬롯(`TOPBAR_ACCOUNT_SLOT_ID`) | 유지 |

- 남는 코드가 거의 없으므로 `AppTopBar` 는 ~60줄로 줄어든다. flyout·hover 타이머·포커스 로직 전부 제거.
- `home_prefs.installedApps` 의 업무 도메인 항목은 **데이터는 두고 그리지 않는다**(되돌릴 수 있게). 정리는 2단계.
- ⌘K 화면 검색 팔레트는 그대로 — 상단바에서 버튼이 사라져도 모든 화면에 갈 수 있는 길로 남는다.
- i18n `shell.topbar.*` 에서 쓰지 않는 키 정리, `DESIGN_SYSTEM.md` §12.8(flyout) 의 상단바 언급 갱신.

### 2.1 ⚠ 영향 — 업무 도메인 진입로가 사라진다

메인 사이드바는 `platform`·`system` 도메인만 그린다(`Sidebar.tsx` L193). **업무(`/tasks-mgmt` `/todo-today` `/sprints` `/wbs` `/weekly-report` …)와 지식·문서 화면의 진입로는 지금 상단바뿐**이다. 상단바 앱을 지우면 ⌘K·URL 로만 들어갈 수 있다.

→ 제안: 어시스턴트 사이드바에 **문서**(통합 문서함)와 **업무**(기존 화면 링크) 묶음을 둔다. 챗봇 아이콘 하나로 대화·문서·업무에 모두 닿는다(목업 ①). 대안은 §6 결정 1.

---

## 3. 화면 구성 (목업 ①~④)

```
┌ 상단바: (비움) ······································ [Bot] [벨] [?] [계정] ┐
├ 메인 사이드바 ┬ 어시스턴트 사이드바 240px ┬ 본문 ─────────────────────────────┤
│ (플랫폼 그대로)│ [+ 새 대화]               │ ① 새 대화: 입력창 + 최근 문서 시트   │
│               │ 문서함  ▸ 종류 9개(건수)  │ ② 문서함: 필터 한 줄 + 문서 시트     │
│               │ 업무    ▸ 기존 화면 링크   │ ③ 문서: 본문 │ 묻기 패널 340px       │
│               │ 기능 센터 · 프로젝트       │ ④ 대화: 답 + 근거 문서 시트          │
│               │ 채팅 (오늘/7일/이전)       │                                     │
└───────────────┴──────────────────────────┴─────────────────────────────────────┘
```

| 목업 | 경로 | 핵심 |
|---|---|---|
| ⓪ 상단바 | — | 전/후 비교 |
| ① 첫 화면 | `/assistant` | 기존 빈 대화 화면 + 입력창 범위 칩 「문서 전체」 + 아래 **최근 문서** 시트 5행 · 「동기화 필요 N」 한 줄(있을 때만) |
| ② 문서함 | `/assistant/docs` (`?kind=&q=&status=&src=`) | 시트 열: 상태 · 제목 · 종류 · 분류 · 작성 · 출처 · 동기화 · 수정. 문제 먼저, 나머지 최근 수정 순. 「새 문서」(종류 선택 → 기존 작성 화면) · 「Confluence 가져오기」(기존 위저드 재사용) |
| ③ 문서 열람 | `/assistant/docs/:kind/:id` | 머리: 제목 · 종류 · 「편집」「게시」「다시 가져오기」. 재게시 필요면 경고 한 줄. 오른쪽 패널 탭 **묻기 · 관련 · 정보**(묻기 = 이 문서 범위 대화, 관련 = 임베딩 유사 문서 시트, 정보 = 키=값) |
| ④ 대화 인용 | `/assistant/c/:id` | 조사 과정(접힘)에 `docs_search` 단계 · 답 아래 **근거 문서** 시트(번호 · 문서 · 종류 · 위치(헤딩) · 일치) |

UI 규칙(`pep-ui-design`): 문서마다 카드 금지 → 시트, 라벨 1~2단어, 설명은 ⓘ hover, 정상 행은 상태 칸 비움(상태색은 문제에만), Manager 영역 `SHEET_TH`·`SHEET_TD`·`BTN` 재사용.

---

## 4. 백엔드

| 항목 | 내용 |
|---|---|
| 새 라우터 `doc_index` | `GET /api/v1/docs/index?q=&kind=&status=&src=&limit=&cursor=` → `{kind,id,title,category,status,author,source,sync_state,sync_version,updated_at,open_url,edit_url}` · `GET /api/v1/docs/index/summary`(종류별 건수 · 문제 건수 — 사이드바 숫자) |
| 서비스 `services/doc_index/` | 종류별 어댑터(`kinds/{work_guide,ops_note,wiki_page,wiki_doc,arch_doc,ops_report,command,mindmap,trend}.py`)가 같은 행 모양을 낸다. 1단계는 **테이블 추가 없이** 종류별 쿼리 UNION(+ 정렬·페이지네이션은 서비스에서). 느리면 2단계에 `doc_index` 테이블(행 변경 시 upsert) |
| 권한 | `services/tenant_scope.py` 범위를 종류별 어댑터가 그대로 적용(현재 각 화면과 같은 결과). 위키 원문은 소스 권한 |
| AI 검색 | 임베딩 있는 종류(가이드·Q&A·위키 청크)는 벡터 검색, 나머지는 ILIKE — 결과에 `match: semantic|keyword` 표시. Ollama 미기동 시 ILIKE 폴백(기존 `knowledge_search.py` 패턴, fail-safe) |
| 어시스턴트 도구 | `services/assistant/tools.py` 에 `docs_search`(지식 그룹, 읽기) 추가 — `wiki_search`·`ops_notes_search` 를 감싸고 가이드·아키텍처·리포트까지. 결과는 `{kind,id,title,heading,line_range,snippet}` 로 인용 시트에 쓴다. 기존 두 도구는 기능(스킬) 호환을 위해 유지 — **구현됨(2026-12-18, 인용은 `/documents/:kind/:id` 로 연다)** |
| 문서 범위 대화 | `POST /agent/chat/stream` 의 `context` 에 `doc:{kind,id}` — 해당 문서 본문을 앞에 붙이고 근거를 그 문서로 제한(첨부 파일과 같은 경로) |
| 마이그레이션 | 1단계 없음. 2단계 `doc_index` 테이블 시 `_safe_*` + 백업 `LOG_TABLES` 아님(재생성 가능 → 백업 제외 목록) |

---

## 5. 단계

| 단계 | 범위 | 완료 기준 |
|---|---|---|
| **0. 지금** | 이 계획 + 목업 검토 | §6 결정 확정 |
| 1. 상단바 | 상단바 정리 + 어시스턴트 사이드바 「업무」 링크 묶음 | 상단바 3개 요소 · 업무 화면 전부 사이드바에서 진입 가능 |
| 2. 문서함 | `doc_index` API + `/assistant/docs` 시트 + 사이드바 「문서함」 건수 · `/docs`·`/documents` redirect | 9종 한 시트, 문서 관리 화면의 동기화 동작(가져오기·게시·재게시) 그대로 |
| 3. 열람·묻기 | `/assistant/docs/:kind/:id` 열람 + 묻기·관련·정보 패널 | 문서 범위 대화 · 관련 문서 |
| 4. 대화 인용 | `docs_search` 도구 + 근거 문서 시트 | 답이 문서를 인용하고 클릭으로 열람 |
| 5. (선택) 편집 통합 | 열람 화면 안 인라인 편집(가이드·Q&A) — 기존 편집 화면 은퇴 | — |

문서 동기화(각 단계 PR): `docs/SCREENS.md`(`/assistant/docs` 섹션 신설, `/docs`·`/documents` redirect 표기) · `CODE_MAP.md` · `CHANGELOG.md` · `DESIGN_SYSTEM.md` §12.8 · `docs/README.md`.

---

## 6. 결정 필요 (검토 요청)

| # | 질문 | 제안(권장) | 대안 |
|---|---|---|---|
| 1 | 업무 도메인 진입로 | **어시스턴트 사이드바 「업무」 묶음**(챗봇 = 단일 진입점과 일치) | 메인 사이드바에 「업무」 그룹 추가 |
| 2 | 즐겨찾기(상단바 전용 기능) | **⌘K 팔레트 맨 위 「즐겨찾기」 섹션으로 이동** | 기능 폐기 / 어시스턴트 사이드바로 |
| 3 | 로그인 첫 화면 | **`/` = DevOps Manager 유지**, 챗봇은 상단바 진입점 | `/` → `/assistant` 로 변경(챗봇이 말 그대로 첫 화면) |
| 4 | 통합 범위 | 표 §1 의 9종(온톨로지 제외, 기술 동향은 기본 필터 해제) | VOC 게시판·주간보고 생성본 추가 |
| 5 | 저장소 MD 문서(`docs/`, `CLAUDE.md` 등) | **LLM 위키 git 소스로 등록** → 「위키 원문」 종류로 자동 편입(코드 변경 없음) | 별도 종류 신설 |
| 6 | 편집 | 1단계는 기존 편집 화면으로 이동 | 처음부터 인라인 편집 |

## 7. 위험

- 상단바 삭제 직후 업무 화면 접근성 회귀 — 1단계에서 사이드바 링크를 **같은 PR** 에 넣는다.
- UNION 조회 성능 — 기술 동향(1천 건+)·위키 원문이 크다. 기본 필터에서 기술 동향 제외 + 커서 페이지네이션, 느리면 `doc_index` 테이블.
- 권한 누수 — 종류별 어댑터가 각 화면과 다른 범위를 쓰면 안 된다. 어댑터마다 "기존 목록 API 와 같은 결과" 테스트.
- 위키 원문·아키텍처 문서는 읽기 전용 — 「편집」 버튼은 비활성 + 사유(hover).
