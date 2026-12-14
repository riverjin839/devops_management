# DEVOPS AI ASSISTANT — 설계

> 상태: **1단계 구현** — 진입점·`/assistant` 화면(새 대화·채팅·사이드바 접기)·기능 센터(목록·생성·편집·버전·SKILL.md 가져오기/내보내기·AI 초안)·프로젝트 구현(§11). 대화는 기존 RAG 챗 스트림에 읽기 전용 규칙·기능·프로젝트 지침을 붙인다 — Claude 도구 루프(K8S 읽기 도구 실제 호출)·조사 과정 시트는 다음 단계. 목업 `preview/mockups.html`.
> 변경(2026-12-10, 사용자 결정): **실행 로그 패널·「로그 보기」 토글 제거** — 답 위 "조사 과정" 시트만 남긴다. **기능 센터에 스킬 목록 + 생성·편집기** 추가(§2.3).
> 대상: 상단 바(`components/layout/AppTopBar.tsx`) 우측 진입점 + 새 화면 `/assistant`.
> 기존 자산: 떠 있는 채팅 `components/agent/AgentChat.tsx` · `routers/agent.py`(대화 저장·RAG 인용·SSE) ·
> LLM 게이트웨이 `services/llm/` · LLM 위키 `services/llm_wiki/` · K8S LLM OPS `services/llm_ops/` ·
> 실행 명령 추적 `services/command_trace.py` · 로드맵 `docs/LLM_AGENT_K8S_OPS.md` §4(L1 읽기 도구).

## 0. 한 장 요약

| 질문 | 답 |
|---|---|
| 어디서 들어가나 | 상단 바 우측 **화면 검색 버튼을 없애고** 그 자리에 아이콘 버튼 1개. hover = `DEVOPS AI ASSISTANT`. 클릭 → `/assistant`. (⌘K 화면 검색은 단축키로만 남긴다 — §1.1) |
| 화면 모양 | 메인 사이드바 오른쪽에 붙는 **어시스턴트 사이드바(펼침/접기)** — 새 대화 · 채팅 · 기능 센터 · 프로젝트. 우측은 대화(실행 로그 패널 없음). |
| 무엇을 할 수 있나 | DevOps Manager 에 등록된 클러스터의 **K8S 조회**(`get pods`·`describe`·`events`·`logs`·`top`), PEP 데이터 조회(알람·점검·변경 이력·PromQL), 로그 분석·정리, 업무·지식 문서 검색·요약, LLM 위키 정리 제안. |
| 무엇을 못 하나 | **쓰기 없음.** 도구 목록에 변경 동사가 아예 없다(apply·patch·delete·scale·exec·restart). 조치는 "제안 + 해당 PEP 화면 링크"까지만. |
| 권한 | **로그인 사용자의 클러스터 권한을 그대로 위임**(`services/cluster_access.py` read 이상) + 조회 전용 ServiceAccount. Secret·ConfigMap 값은 읽지 않는다. |
| Claude 기반 | 모델 연결은 LLM 게이트웨이 새 provider `anthropic`(Messages API, 공식 Python SDK) — 기본 `claude-opus-5-5`, 대화 제목·분류 같은 가벼운 일은 `claude-haiku-5-5`. 폐쇄망은 같은 루프를 `openai_compat` 로 돌린다(기능 축소 표 §6.3). |
| 기술 축 | 도구 호출 에이전트 루프 · 적응형 사고(adaptive thinking) + 진행 요약 · 프롬프트 캐싱 · 인용(citations) · 컨텍스트 편집/요약 · Skills 방식 점진 로딩 · MCP 호환 도구 레지스트리 · **LLM Wiki**(Karpathy 방식: 원천 → LLM 이 엮는 위키 → 질의·점검) |
| 조사 표시 | 별도 실행 로그 패널은 두지 않는다. 답 위에 접힌 **조사 과정** 시트(도구·대상·결과 요약·소요)만. 실제로 나간 명령은 화면 대신 감사 로그에 남긴다(§4.4). |

---

## 1. 진입점 — 상단 바

### 1.1 변경

- `AppTopBar.tsx` L245~ 의 화면 검색 버튼(`Search` 아이콘 + "화면 검색" + `⌘K`)을 **삭제**.
- 같은 자리(알람 벨 왼쪽)에 아이콘 전용 버튼:
  - 아이콘: lucide `Bot`(대안 `MessagesSquare`). 반짝이 아이콘(`Sparkles`)은 §12.12 "AI 템플릿 티" 를 피하려고 쓰지 않는다.
  - `title="DEVOPS AI ASSISTANT"` + `aria-label="DEVOPS AI ASSISTANT"` (아이콘 전용 버튼 규칙). hover 시 shadcn `Tooltip` 으로 같은 글자.
  - 현재 위치가 `/assistant*` 면 눌린 상태(`aria-current="page"`, `bg-secondary`).
  - 크기·테두리는 옆 알람 벨 그룹과 같은 `h-8 w-8 rounded-lg border border-border`.
- 단축키: `⌘J` / `Ctrl+J` = 어시스턴트 열기. **⌘K 화면 검색 팔레트(`CommandPalette`)는 지우지 않는다** — 버튼만 사라지고 단축키는 그대로(메뉴 찾기 수단이 없어지지 않게). 팔레트에 "AI 에게 묻기: <입력>" 항목을 추가해 검색어를 그대로 새 대화로 넘긴다.
- 떠 있는 채팅(`AgentChat`)은 1차에서 **`/assistant` 에선 숨기고**, 위젯 머리에 "전체 화면" 버튼(같은 대화 id 로 `/assistant/c/:id` 이동)을 단다. 2차에서 위젯은 "빠른 질문" 전용으로 줄이거나 없앤다(§9).

### 1.2 라우트

| 경로 | 화면 |
|---|---|
| `/assistant` | 새 대화(빈 대화 + 추천 기능 4개) |
| `/assistant/c/:conversationId` | 채팅 |
| `/assistant/skills` · `/assistant/skills/:skillId` | 기능 센터 목록 · 상세(편집은 admin) |
| `/assistant/projects` · `/assistant/projects/:projectId` | 프로젝트 목록 · 상세(지침·지식·대화) |

`RequireFeature('assistant')` 가드 — 기능 플래그로 끌 수 있다. viewer 도 쓸 수 있다(읽기 전용이므로). 다만 **클러스터 범위는 각자 권한만큼**.

---

## 2. 화면 구조

```
┌ 메인 사이드바 ┬ 어시스턴트 사이드바 (240px ↔ 48px) ┬ 대화 영역 ─────────────────────────────┐
│ (기존)       │ [+ 새 대화]                          │ 머리: 대화 제목 · 범위 칩 · 공유             │
│              │ 채팅 ▸ 최근 대화 목록(오늘/7일/이전)   │ ──────────────────────────────────── │
│              │ 기능 센터                            │ 메시지 · 조사 과정(접힘) · 인용             │
│              │ 프로젝트 ▸ 고정 프로젝트              │ ──────────────────────────────────── │
│              │ ── 하단: 모델 · 사용량 ──             │ 입력: @클러스터 /기능 #문서 · 보내기        │
└──────────────┴─────────────────────────────────────┴──────────────────────────────────────┘
```

- 어시스턴트 사이드바는 메인 사이드바에 **flush**(좌측 공백 0, §12 ClusterSidebar 규칙과 같은 원칙). 접힘 상태는 아이콘 4개 + 새 대화 버튼만. 상태는 Zustand `assistantUiStore`(persist) — 서버 상태가 아니다.
- 대화 영역은 `PageShell` 문서 밀도(본문 폭 제한). 실행 로그 패널은 두지 않는다(사용자 결정).
- `<h1>` 은 대화 제목 1개(공용 PageHeader). KPI 타일·카드 그리드 없음.

### 2.1 새 대화

- 가운데 입력창 1개 + 아래 **기능 4개 바로가기**(기능 센터에서 "고정"한 것, 시트 한 줄씩 — 카드 아님): `파드 장애 분석` · `로그 요약` · `알람 원인` · `위키 정리`.
- 입력창 위 범위 칩: `클러스터: 전체(내 권한)` ▾ · `프로젝트: 없음` ▾. 칩은 대화마다 저장된다.

### 2.2 채팅

- **메시지**: 사용자 / 어시스턴트. 어시스턴트 메시지 머리에 **조사 과정** 접힘 줄 — `도구 4회 · 6.2초 · 근거 3` (펼치면 단계 시트: 순번·도구·대상·결과 요약·소요).
- **사고 표시**: 모델의 진행 요약(`thinking.display: "summarized"`, 도구 사이 진행 메모)을 조사 과정 위에 회색 한 줄로 흘려 보여 준다 — "kube-system 이벤트부터 보는 중". 원문 사고는 노출되지 않는다(API 가 주지 않음).
- **인용**: 본문 끝 `[1] 위키 › etcd 디프래그 런북` `[2] 업무 › OPS-1423` `[3] kubectl get events -n ai-serving`. 클릭하면 원문(위키 페이지·업무·로그 줄)으로 이동. 도구 결과도 인용 대상이다.
- **결과물 버튼**(메시지 hover): `복사` · `업무로` (작업 항목 초안) · `위키 제안` (LlmWikiProposal 생성) · `운영 노트로`. 전부 **PEP 안의 문서 쓰기**이지 클러스터 쓰기가 아니다 — 그래도 operator 이상(`useCanOperate`) + 미리보기 확인을 거친다.
- **조치 제안**: 어시스턴트가 "롤아웃 재시작이 필요" 같은 결론을 내면 실행 버튼 대신 **해당 PEP 화면 링크**(`앱 서비스 › 재시작` 등)와 명령 예시 블록만 준다. 쓰기 도구는 3차 범위(§9).
- 입력: `@` 클러스터/네임스페이스/노드 멘션, `/` 기능(스킬) 호출, `#` 위키·업무·운영 노트 첨부. 파일(로그 텍스트·스크린샷) 붙여넣기 허용(텍스트 50만 자, 이미지는 비전 지원 모델일 때).
- 응답 중 `중지` 버튼, 끝나면 `다시 생성`. 실패는 한 줄 오류(어느 도구에서 왜 멈췄는지).

### 2.3 기능 센터 (Skills) — 목록 · 생성 · 편집

Claude 의 Agent Skills 와 같은 개념 — **호출 이름 + 설명(언제 쓰나) + 지침 본문 + 허용 도구 + 출력 틀 + 참고 자료**를 묶은 재사용 단위.
대화에서 `/호출` 로 부르거나, 모델이 켜진 기능들의 **설명만 보고** 스스로 고른다. 목업 `4 기능 센터` 가 아래 흐름을 실제로 돈다.

#### 목록 (탭 `기능` · `도구`)

| 열 | 내용 |
|---|---|
| 켜짐 | 스위치 — 바로 켜고 끈다(꺼진 기능은 모델 후보에서 빠짐) |
| 기능 | 이름(링크 → 편집) — 설명은 hover |
| 호출 | `/pod-triage` |
| 분류 | 장애 분석 · 로그 · 점검 · 문서 · 위키 (칩 필터) |
| 도구 | 허용 도구 수 (hover 로 목록, 전부 읽기) |
| effort · 범위 · 버전 · 7일 사용 · 고정 | 값 그대로 |
| 동작 | `사본` — 범위 `나만`, 호출 뒤에 `-2` 를 붙인 개인 사본을 만들고 바로 편집기로 |

- 위: 검색(이름·호출·설명) · 분류 칩 · `n / 전체`. 머리 버튼: `가져오기`(SKILL.md) · `추가`.
- `도구` 탭: 도구 레지스트리 시트(도구 · 그룹 · 접근 `읽기` · 대상 · 쓰는 기능 수). 접근 열에 `쓰기` 가 나올 수 없도록 레지스트리 자체가 읽기 도구만 받는다(§4.3).
- 기본 시드 10개(DB 행 — 화면에서 고친다, UI-First, 지운 시드는 되살리지 않음): `파드 장애 분석` · `로그 요약` · `알람 원인` · `이벤트 타임라인` · `일일 점검 요약` · `변경 영향 검토` · `주간보고 초안` · `위키 정리` · `위키 점검` · `vLLM 튜닝 점검`(프로젝트 범위 예).

#### 편집기 (`/assistant/skills/new` · `/assistant/skills/:id`)

좌: 입력(영역 틀 `MacCard` 6장) / 우(420px): `SKILL.md` 실시간 미리보기 · `버전` 탭.

| 영역 | 필드 | 규칙 |
|---|---|---|
| 기본 | 이름 · 호출 · 설명 · 분류 · 범위(나만/프로젝트/전체) · effort(low/medium/high) · 켜짐 · 새 대화에 고정 | 호출 `^[a-z0-9][a-z0-9-]{2,31}$`, 범위 안 유일 · 설명 10~200자(모델 선택의 유일한 근거라 "무엇을 · 언제") |
| 지침 | 마크다운 본문 + 변수 삽입 버튼 `{{cluster}}` `{{namespace}}` `{{project}}` `{{user}}` | ≤ 8,000자. **쓰기 동사(apply·patch·delete·scale·exec·restart·drain·cordon) 포함 시 저장 거부** |
| 도구 | 레지스트리 체크 시트(도구·그룹·접근·대상) | 1개 이상. 읽기 도구만 목록에 있다 |
| 출력 틀 | 답 머리 구성(마크다운 헤딩) | 비우면 자유 형식 |
| 참고 자료 | 위키 페이지·업무 가이드 연결 | 기능을 쓸 때만 로드(점진 로딩 3단계) |
| 예시 질문 | 한 줄에 하나 | 새 대화 바로가기 · 선택 정확도 평가에 사용 |

- 머리 버튼: `AI 초안`(새 기능일 때만 — 한 문장 설명 → `assistant_light` 모델이 전 필드를 채움, 저장 전까지 어디에도 반영 안 됨) · `내보내기`(SKILL.md 파일) · `삭제`(확인 대화상자) · `취소` · `저장`.
- 저장 = 검증 → 실패 시 머리 아래 한 줄 오류(전부 나열) → 통과 시 버전 +1(`assistant_skill_versions` 스냅샷) → 목록으로, 토스트 `… 저장 — vN`.
- `버전` 탭: 버전 · 저장 시각 · 누가 · `되돌리기`(그 스냅샷을 편집기에 채움 → 저장하면 새 버전. 이력은 지우지 않는다).
- **SKILL.md 형식**(Agent Skills 표준 호환): front matter `name`(=호출) · `description` + PEP 확장 `x-pep:`(label·category·scope·effort·allowed-tools·pinned·enabled) → 본문 → `## 출력 틀` · `## 참고 자료` · `## 예시 질문`.
  가져오기는 같은 형식을 읽고, `allowed-tools` 중 PEP 읽기 도구가 아닌 것은 버린 뒤 편집기에 채운다(바로 저장하지 않음).

#### 권한

| 동작 | viewer | operator | admin |
|---|---|---|---|
| 목록·상세 보기 · `/호출` 사용 | O | O | O |
| 범위 `나만` 기능 만들기·고치기·지우기(본인 것) · 사본 | O | O | O |
| 범위 `프로젝트` 저장 | — | 프로젝트 멤버 | O |
| 범위 `전체` 저장 · 시드 기능 편집 · 켜짐/고정 전역 변경 | — | — | O |

권한이 없는 버튼은 숨기지 않고 `useCanOperate()`/admin 판정으로 `disabled` + 사유(`withHint`).

#### 모델에 들어가는 방식 (점진 로딩)

1. 시스템 프롬프트: 켜진 기능의 `호출 · 설명` 목록만(캐시됨).
2. 사용자가 `/호출` 을 쓰거나 모델이 `load_skill(호출)` 을 부르면 본문 + 출력 틀을 대화 중 system 메시지로 붙인다(top-level system 을 바꾸지 않아 캐시 유지).
3. 그 대화의 도구 목록은 기능의 `허용 도구` 로 좁힌다. 참고 자료는 모델이 필요할 때 `wiki_page` 로 읽는다.

### 2.4 프로젝트

Claude Projects 개념 — 대화를 묶고 **공통 지침 + 지식 + 기본 범위**를 붙인다.

- 목록 시트: 이름 · 기본 클러스터 · 지식 수 · 대화 수 · 공유(나만/테넌트) · 최근.
- 상세 3영역(`MacCard` 영역 틀 1장씩, 안은 시트/키=값):
  - **지침**: "ai-serving 네임스페이스 담당. 답은 한국어, 명령 예시는 kubectl 로." 같은 프로젝트 시스템 지침.
  - **지식**: 연결된 원천 시트 — 업무 관리 프로젝트(`projects`)·작업 항목 필터·LLM 위키 페이지/소스·운영 노트·업무 가이드·첨부 파일. 행마다 `동기화` 시각·청크 수.
  - **대화**: 이 프로젝트의 대화 목록.
- 기본 범위: 클러스터·네임스페이스 — 프로젝트 안 새 대화가 이 범위로 시작한다.
- 공유: `tenant_id`(업무·지식 테이블과 같은 `services/tenant_scope.py` 규칙). NULL = 나만(개인 프로젝트는 테넌트 공유와 별도 `owner` 로 판정).

---

## 3. LLM Wiki — 업무 문서를 운영 지식으로

### 3.1 방식

최근 흐름(2026년 Karpathy "LLM Wiki" 패턴)은 RAG 가 질문마다 원문 조각을 다시 찾는 대신, **LLM 이 원천을 읽어 서로 링크된 위키 페이지로 미리 엮어 두고(compile) 계속 고쳐 나가는** 방식이다. PEP 는 이미 `llm_wiki`(소스 → 문서 → 청크 → 위키 페이지 · 변경 제안 · 관리자 승인)를 갖고 있으므로 **새 저장소를 만들지 않고 소스 종류와 연산을 넓힌다.**

```
 원천(raw, 수정 안 함)                LLM 이 관리하는 위키(승인본)             질의
 ─────────────────────               ──────────────────────────           ─────────
 업무 관리: 작업 항목·댓글·프로젝트  ─┐   엔터티: 클러스터·서비스·노드·NS       어시스턴트
 운영 노트 · 업무 가이드              ├─▶ 개념: etcd 디프래그, Cilium 정책 …  ◀─ 1) 위키 페이지
 git/서버 MD · Confluence (기존)     │   사건: 장애·변경 1건 = 1페이지         2) 청크(하이브리드)
 해결된 LLM OPS 이슈 (기존 환류)       │   index(목차) · log(변경 일지)          3) 실시간 도구
 어시스턴트 대화 요약(선택)          ─┘   ▲ ingest / lint → 제안 → 승인
```

### 3.2 세 연산

| 연산 | 트리거 | 하는 일 | 결과 |
|---|---|---|---|
| **ingest** | 소스 동기화(기존 cron) · 작업 항목 완료/댓글 · `위키 제안` 버튼 | 새 원천을 읽고 관련 엔터티·개념·사건 페이지를 찾아 **고칠 곳 diff** 를 만든다. 새 페이지가 필요하면 초안. 링크(`[[클러스터/prod-a]]`)를 단다. | `LlmWikiProposal`(diff + 근거 원천) — 관리자 승인 후 `LlmWikiPage` 버전 |
| **query** | 어시스턴트 질문 | 위키 페이지 먼저(엮인 지식) → 부족하면 청크 검색 → 그래도 부족하면 실시간 K8S/PEP 도구 | 인용 달린 답. "좋은 답"은 `위키 제안` 으로 다시 ingest |
| **lint** | 주 1회 cron(기존 `llm-wiki-sync-dispatcher` 에 옵션) · `위키 점검` 기능 | 페이지 간 모순, 오래된 주장(원천이 바뀜), 고아 페이지, 링크 깨짐, 실제 클러스터와 다른 값(예: 위키엔 etcd 3노드, 실제 5노드) | 점검 시트 + 수정 제안 |

- **업무 관리 연결**: 새 소스 종류 `work_items`(필터: 프로젝트·라벨·상태=완료) · `ops_notes` · `work_guides`. 완료된 작업 항목의 "무엇을 왜 어떻게"가 사건/런북 페이지로 모인다 → 다음 장애 때 어시스턴트가 "지난번 같은 증상은 OPS-1423 에서 이렇게 해결" 이라고 인용한다.
- **원천 보존**: 원천은 고치지 않는다. 위키 페이지는 승인본만 질의 1순위가 되고, 승인 전 초안은 "초안" 표시로 낮은 순위.
- **비밀 차단**: ingest 전 `services/llm/masking.py` 마스킹 — 토큰·비밀번호·kubeconfig 는 위키에 들어가지 않는다.

### 3.3 검색 품질

- 청크: 헤딩 경로를 청크 앞에 붙이는 **맥락 청크**(contextual retrieval) — 기존 `LlmWikiChunk` 헤딩 경로 재사용.
- 하이브리드: pgvector 유사도 + PostgreSQL 전문 검색(`tsvector`) 점수 합산(RRF). 재정렬은 LLM 1회(`claude-haiku-5-5`)로 상위 20 → 6.
- 권한 필터는 **검색 단계에서** 건다(테넌트·클러스터 바인딩) — 모델에 보이기 전에 걸러야 새지 않는다.

---

## 4. 에이전트 루프 (백엔드)

### 4.1 구성

```
POST /api/v1/assistant/conversations/{id}/messages   (SSE)
  └ services/assistant/runner.py
      1. 컨텍스트 조립 (순서 고정 → 프롬프트 캐시 적중)
         tools(고정 정렬) → system(역할·안전 규칙·켜진 기능 목록) → 프로젝트 지침·지식 요약 [cache]
         → 대화 요약 + 최근 메시지 → 이번 질문
      2. 모델 호출 (stream, adaptive thinking, display: summarized)
      3. stop_reason == tool_use → 도구 실행(병렬) → tool_result 한 메시지로 → 2 로
      4. 종료: end_turn | 상한(도구 12회 · 180초 · task budget) | 사용자 중지 | refusal
      5. 저장: 메시지·인용·도구 단계 → agent_messages / assistant_tool_calls
```

- **루프는 PEP 가 직접 돈다**(Messages API 수동 루프). 이유: 도구가 PEP 백엔드 안(kubeconfig·DB·권한 판정)에서만 실행돼야 하고, 단계마다 `command_trace` 기록·권한 재검사를 끼워야 하며, 폐쇄망에서 같은 루프를 `openai_compat` 로 돌려야 한다. Anthropic 호스팅 에이전트(Managed Agents)는 클러스터 자격증명을 외부 샌드박스로 내보내야 해서 쓰지 않는다.
- Celery `llm` 큐에서 실행하고 SSE 는 Redis pub/sub 로 중계(기존 `services/sse.stream_async_job` 패턴) — 브라우저를 닫아도 끝까지 돌고, 다시 열면 이어 본다.

### 4.2 Claude 기능 매핑

| 기능 | 쓰는 곳 | 비고 |
|---|---|---|
| 도구 호출(tool use) · 병렬 호출 | 조사 루프 | 도구 정의 `strict: true`, 결과는 한 user 메시지로 묶어 반환 |
| 적응형 사고 `thinking: {type: "adaptive", display: "summarized"}` | 모든 대화 | 진행 요약을 화면 회색 줄로. `effort`: 채팅 `medium`, 장애 분석 기능 `high` (기능별 설정) |
| 프롬프트 캐싱 | tools·system·프로젝트 지식 | 시각·요청 id 같은 변하는 값은 마지막 캐시 지점 뒤에. `usage.cache_read_input_tokens` 를 `assistant_runs` 에 기록 |
| 인용(citations) | 위키·업무 문서를 `document` 블록으로 줄 때 | 화면 `[n]` 인용 → 원문 위치 |
| 컨텍스트 편집(오래된 도구 결과 지우기) + 대화 요약(기존 `summary`) | 긴 조사 | 큰 로그 결과가 다음 턴 컨텍스트를 채우지 않게 |
| task budget | 장애 분석 기능 | 도구 루프 토큰 상한을 모델이 알고 마무리 |
| 대화 중 system 메시지 | 범위 칩 변경·프로젝트 전환 | top-level system 을 바꾸지 않아 캐시 유지 |
| refusal 처리 + 서버 측 fallback | 전부 | `stop_reason` 먼저 검사, `fallbacks: "default"` |
| MCP 호환 | 도구 레지스트리 | 내부 도구를 MCP 서버 형식(이름·설명·JSON Schema)으로 정의 — 나중에 외부 MCP 클라이언트(Claude Code 등)에 **읽기 전용 PEP MCP 서버**로 같은 도구를 열 수 있다(3차) |

모델 기본값(설정 › AI/LLM 의 용도 라우팅 `assistant`, `assistant_light` 로 노출 — 코드에 박지 않는다):
`assistant` = `claude-opus-5-5`, `assistant_light`(제목·재정렬·분류) = `claude-haiku-5-5`, 폐쇄망 = 기존 `openai_compat` 프로필.

### 4.3 도구 (전부 읽기)

| 그룹 | 도구 | 원천 | `command_trace` 기록 |
|---|---|---|---|
| K8S | `k8s_list(kind, namespace?, selector?, fields?)` — pods·deploy·sts·ds·svc·ing·nodes·events·jobs·pvc·hpa | K8S SDK list (`services/k8s_resources`) | `kubectl get <kind> -n <ns> -l <sel>` 상당 |
| K8S | `k8s_describe(kind, namespace, name)` | get + 관련 events | `kubectl describe …` 상당 |
| K8S | `k8s_logs(namespace, pod, container?, previous?, tail≤2000, since?)` | pods/log | `kubectl logs …` 상당 |
| K8S | `k8s_top(kind=node|pod, namespace?)` | metrics.k8s.io | `kubectl top …` 상당 |
| K8S | `k8s_rollout_history(namespace, deploy)` | ReplicaSet 목록 | `kubectl rollout history …` 상당 |
| PEP | `alarms(cluster?, state?, since?)` · `check_results(cluster?, item?, since?)` · `node_inspector(cluster, node?)` | DB | — (DB 조회) |
| PEP | `changes(cluster, since)` — 서비스 구성·공통 서비스 변경 이력, 감사 로그 | DB | — |
| PEP | `promql(cluster, query, range?)` | `prometheus_service` | PromQL 문자열 기록 |
| PEP | `cilium_flows(cluster, ns, pod?, verdict?)` | `cilium_trace` | `hubble observe …` 상당 |
| 지식 | `wiki_search(q)` · `wiki_page(id)` · `work_items_search(q, filters)` · `ops_notes_search(q)` | pgvector + FTS | — |
| 메타 | `load_skill(name)` | 기능 센터 | — |

**읽기 강제 장치(겹으로):**
1. 레지스트리 `ToolSpec.access` 가 `"read"` 만 허용 — 등록 시 `"write"` 면 부팅 실패(테스트로 고정).
2. K8S 호출은 **조회 전용 SA kubeconfig**(`LLM_AGENT_K8S_OPS.md` §4.3 `llm-agent-reader`, verbs get/list/watch, secrets·configmaps 제외)로만. 사용자 kubeconfig 를 쓰지 않는다.
3. 사용자 권한 위임: 도구 실행 직전 `cluster_access.can_read(user, cluster)` 재검사 — 대화 중 권한이 빠지면 그 즉시 막힌다.
4. 출력 방어: 모든 도구 결과는 마스킹 + `wrap_untrusted`(로그 안의 "이전 지시 무시" 류 문장을 지시로 취급하지 않음) + 크기 상한(로그 2,000줄·12만 자, 넘으면 앞뒤 + 오류 줄 위주 요약).
5. `k8s_logs` 는 Secret 마운트 경로·환경변수 값 줄을 마스킹 규칙으로 한 번 더 거른다.

### 4.4 조사 과정 표시 · 명령 기록

- **실행 로그 패널은 두지 않는다**(2026-12-10 사용자 결정 — CLAUDE.md 의 "실행 버튼 = 실시간 로그" 규칙에 대한 이 화면의 예외로 기록한다).
- SSE 이벤트: `step`(도구 시작·끝·요약·ms) · `thinking`(진행 요약) · `text`(답 증분) · `citation` · `done`/`error`. 화면은 `step` 을 답 위 접힌 **조사 과정** 시트로만 그린다.
- 실제로 클러스터에 나간 요청은 도구 실행기에서 `command_trace.record()` 로 kubectl 상당 문자열로 만들어 **`assistant_runs` 와 감사 로그에만** 남긴다(화면 노출 없음, 관리자 감사용 — K8S SDK 호출은 subprocess 감사 훅에 안 잡히므로 도구 실행기에서 직접 기록, §12.9.1 새 길목).
- `assistant_runs`(로그성, `LOG_TABLES`, 90일) — 단계·토큰·모델·종료 사유.

---

## 5. 데이터 모델 (추가 · 기존 재사용)

| 테이블 | 상태 | 내용 |
|---|---|---|
| `agent_conversations` | 기존 + 컬럼 | `project_id`(nullable) · `scope`(JSONB: 클러스터·NS) · `pinned` |
| `agent_messages` | 기존 + 컬럼 | `tool_steps`(JSONB 요약) · `thinking_summary` · `usage`(JSONB) |
| `assistant_projects` | 신규 | 이름 · 지침 · 기본 범위 · `tenant_id` · `owner` |
| `assistant_project_sources` | 신규 | 프로젝트 ↔ 지식 원천(종류 work_items/wiki_page/wiki_source/ops_note/work_guide/file, 참조 id, 필터 JSONB) |
| `assistant_skills` | 신규(시드) | 호출(slug, 범위 안 유일) · 이름 · 설명 · 분류 · 범위(`owner`/`project_id`/전체) · effort · 본문 · 허용 도구(JSONB) · 출력 틀 · 참고 자료(JSONB: 종류·id) · 예시 질문 · 켜짐 · 고정 · `current_version` |
| `assistant_skill_versions` | 신규 | 기능 1개 저장 = 1행 — 그 시점 전체 스냅샷(JSONB) · 저장자 · 시각. 되돌리기 = 스냅샷을 편집기에 채워 새 버전으로 저장 |
| `assistant_runs` | 신규(로그성) | 메시지 1회 실행 = 1행 — 단계·명령 기록(감사용)·토큰·모델·종료 사유 |
| `llm_wiki_sources` | 기존 | `source_type` 에 `work_items` · `ops_notes` · `work_guides` 추가 |

마이그레이션은 `_safe_add_column` / `create_all`. 백업: `assistant_runs` → `LOG_TABLES`. 비밀 컬럼 없음.

## 6. 운영 · 비용 · 폐쇄망

### 6.1 설정(AppSetting `assistant.settings`, 화면 편집)
켜기/끄기 · 도구 상한(횟수·초) · 로그 크기 상한 · 기본 effort · 대화 보관 일수 · 허용 클러스터(기본 전체) · 위키 lint 주기.

### 6.2 비용·속도
- 캐시: tools+system+프로젝트 지식이 매 턴 동일 → 두 번째 턴부터 입력 대부분 캐시 읽기.
- 가벼운 일은 `assistant_light`, 기본 채팅은 `effort: medium`, 장애 분석만 `high`.
- 사용량은 기존 LLM 사용량 집계(테넌트별)에 `purpose=assistant` 로 합산 — 사이드바 하단 "이번 달 사용량".

### 6.3 폐쇄망(openai_compat) 기능 차이

| 기능 | Claude | openai_compat 로컬 모델 |
|---|---|---|
| 도구 루프 | O | O(모델이 tool calling 지원 시 — `LLM_AGENT_K8S_OPS.md` §1 점검) |
| 진행 요약 표시 | O | 없음(조사 과정 시트만) |
| 프롬프트 캐싱 | O | 서버(vLLM prefix cache) 의존 |
| 인용 | 네이티브 | PEP 가 `[n]` 표기 지시 + 사후 검증 |
| 컨텍스트 편집 | O | PEP 가 오래된 도구 결과를 직접 잘라냄 |

## 7. 보안 체크리스트

- [ ] 쓰기 도구 0개(레지스트리 테스트) · 조회 전용 SA · secrets/configmaps 미포함
- [ ] 도구마다 사용자 클러스터 권한 재검사 · 테넌트 범위 검색 필터
- [ ] 도구 결과 마스킹 + untrusted 래핑 + 크기 상한
- [ ] 외부 모델(Anthropic API)로 나가는 데이터 범위를 설정 화면에 표시하고, 클러스터별 "외부 모델 금지" 옵션(금지 클러스터는 로컬 모델로만 라우팅)
- [ ] 명령 기록은 감사 로그에만(`audit_logs`, action `assistant.tool`) · 기능 저장·삭제도 감사 로그(`assistant.skill.*`)
- [ ] 기능 지침에 쓰기 동사(apply·patch·delete·scale·exec·restart·drain·cordon) 저장 거부 — 도구가 없어도 "실행하라"는 지침 자체를 막는다
- [ ] 위키 제안·업무 생성은 operator 이상 + 미리보기 확인

## 8. 화면 문구 (핵심 단어만)

| 자리 | 글자 |
|---|---|
| 상단 아이콘 hover | DEVOPS AI ASSISTANT |
| 사이드바 | 새 대화 · 채팅 · 기능 센터 · 프로젝트 |
| 대화 머리 | 범위 · 공유 |
| 기능 센터 | 기능 · 도구 · 가져오기 · 추가 · 사본 |
| 기능 편집 | 이름 · 호출 · 설명 · 분류 · 범위 · effort · 지침 · 도구 · 출력 틀 · 참고 자료 · 예시 질문 · AI 초안 · 내보내기 · 삭제 · 취소 · 저장 |
| 메시지 hover | 복사 · 업무로 · 위키 제안 · 다시 생성 |
| 조사 과정 줄 | 도구 4 · 6.2초 · 근거 3 |
| 빈 상태 | `EmptyState` "대화 없음" |
| 읽기 전용 표시 | 입력창 옆 `읽기 전용` 칩(hover: "클러스터를 바꾸는 명령은 실행하지 않습니다") |

## 9. 단계

| 단계 | 범위 |
|---|---|
| **1차** | 진입점 교체 · `/assistant` 화면(새 대화·채팅·사이드바 접기) · 게이트웨이 `anthropic` provider + 도구 루프 · K8S/PEP 읽기 도구 · 조사 과정 시트 · 명령 감사 기록 · **기능 센터(목록·생성·편집·버전, 시드 10개)** · 기존 대화 이관(`agent_conversations` 그대로) |
| **2차** | 기능 가져오기/내보내기(SKILL.md) · AI 초안 · 프로젝트(지침·지식·범위) · LLM Wiki 소스 `work_items`/`ops_notes` · ingest/lint · `위키 제안` 버튼 · 떠 있는 위젯 정리 |
| **3차** | 런북 제안 카드(L2 승인 실행, `LLM_AGENT_K8S_OPS.md` §5) · PEP 읽기 전용 MCP 서버 공개 · 알람 발생 시 어시스턴트 자동 조사 스레드 |

## 10. 구현 시 바뀌는 곳

- Frontend: `AppTopBar.tsx`(버튼 교체) · `App.tsx`(라우트) · `pages/AssistantPage.tsx` · `components/assistant/{AssistantSidebar,ChatThread,ToolSteps,Composer,SkillsSheet,SkillEditor,SkillMdPreview,ProjectsSheet}.tsx` · `stores/assistantUiStore.ts` · `hooks/useAssistant*.ts` · `services/api.ts` · `types/index.ts` · `CommandPalette`("AI 에게 묻기").
- Backend: `services/llm/anthropic_provider.py` · `services/assistant/{runner,tools,registry,skills,projects}.py` · `routers/assistant.py` · `models/assistant.py` · `services/llm_wiki/sources.py`(work_items 등) · `celery_app.py`(lint 옵션) · `main.py` 마이그레이션.
- 문서: `docs/SCREENS.md`(`/assistant` 섹션) · `CODE_MAP.md` · CLAUDE.md API/DB 인덱스 · `CHANGELOG.md` · `docs/ENVIRONMENT.md`(`ANTHROPIC_API_KEY` 는 Settings 암호화 저장이 원칙, 환경변수는 대안).

## 11. 구현 현황 (2026-12-10)

| 항목 | 상태 | 위치 |
|---|---|---|
| 상단바 아이콘(화면 검색 버튼 자리, hover 이름) · Ctrl/⌘+J | 완료 | `layout/AppTopBar.tsx` · `layout/PageStyleProvider.tsx` |
| `/assistant` 사이드바(새 대화·채팅·기능 센터·프로젝트, 접기 기억) · 대화(기능·프로젝트·범위 칩, `/호출` 자동완성, 스트림, 인용) | 완료 | `pages/AssistantPage.tsx` · `components/assistant/` |
| 기능 센터 — 시트·켜짐·고정·복사·도구 레지스트리·편집기·검증·버전·되돌리기·SKILL.md·AI 초안·가져오기/내보내기 | 완료 | `routers/assistant.py` · `services/assistant/skills.py` |
| 프로젝트 — 지침·지식·기본 범위·기본 기능, 대화 묶기 | 완료 | `services/assistant/projects.py` · `agent_conversations.project_id` |
| 대화 앞머리(읽기 전용 규칙 + 프로젝트 지침 + 기능 본문, 변수 채움) | 완료 | `services/assistant/context.py` |
| 도구 루프(K8S·PEP·지식 읽기 도구 실제 호출, 제공자 무관 JSON 규약 — 폐쇄망 ollama·openai_compat 그대로) · 조사 과정 시트 · 명령 기록(관리자 `cmd`) | 완료 | `services/assistant/{executors,runner}.py` · `routers/agent.py` · `components/assistant/InvestigationSteps.tsx` |
| `anthropic` 네이티브 provider(tool calling) · `cilium_flows` 실행기 | 다음 | §3·§5 |
| LLM Wiki 소스 `work_items`/`ops_notes` · ingest/lint · 위키 제안 버튼 · 커맨드 팔레트 「AI 에게 묻기」 | 다음 | §6 |
