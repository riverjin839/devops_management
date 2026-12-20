# DOCUMENTS 고도화 — 아키텍처·계획 (검토용)

> 상태: **설계·목업만** — 앱 코드 변경 없음. 목업 `preview/mockups.html`(실제 앱 Manager 클래식 테마 실측값으로 그림 — 아이콘 레일·상단바·PageHeader·MacCard·표 규격이 지금 화면과 같다. 브라우저로 열기, 상단 버튼으로 화면 전환,
> 우측 상단 「목업 편집」으로 글자·표를 직접 고쳐 브라우저에 저장, 「내보내기」로 고친 목업 HTML 저장).
> 요청(2026-12-18): Documents 안에서 모든 문서를 관리 · LLM·MCP·LLM 위키로 문서 효율화 · Jira·Confluence 연계 협업 ·
> K8S·주요 서비스별 SOP·작업 이력·장애 대응·운영 작업 자동 정리 · 별도 LLM 채팅.
> 앞선 계획 `docs/02-design/unified-docs/`(2026-12-14)를 잇는다 — 그 계획의 1단계(상단바 정리)는 반영됐고, 2~4단계(통합 문서함·열람·인용)는
> 미착수다. 이 문서가 그 2단계 이후를 **대체**한다(§8 차이).
> **변경(2026-12-18 검토 피드백)**: 「작업 이력」을 기록에서 뽑아내는 대신 **내가 하는 작업을 등록**하면 히스토리가 자연스럽게 쌓이게 한다(§2.4).
> 자동 수집 기록은 이제 이력의 본체가 아니라 등록한 작업에 붙는 **근거 후보**다.

## 0. 한 장 요약

| 질문 | 답 |
|---|---|
| 문서 집은 어디 | **`/documents` 하나** — 문서 10종(기존 9종 + 자동 정리 문서)을 한 시트로. 앞선 계획의 `/assistant/docs` 대신 사이드바 「지식·문서」 진입점을 그대로 키운다(§8 결정 1). |
| 문서를 무엇으로 나누나 | **서비스 × 유형 매트릭스** — 행 = 서비스(K8S·Cilium·Keycloak·Jenkins·ArgoCD·Nexus·LDAP AD·MinIO…, 서비스 카탈로그), 열 = 유형(SOP·작업 등록·장애 대응·운영 작업·설계·회의/기타 — 작업 등록 칸은 완료한 등록 작업 수). 칸 = 건수, 오래된·검토 대기만 상태색. |
| 작업 → 히스토리 | **「작업 시작」으로 내가 하는 일을 등록**(`work_items` 재사용 — 업무 관리·Jira·주간보고와 같은 데이터). 하는 동안 한 줄 기록을 남기고, 끝내면 결과를 적는다. 그 사이 같은 서비스·클러스터에서 일어난 변경·실행·알림은 **근거 후보**로 자동으로 붙는다(체크해서 채택). 완료한 작업이 곧 히스토리이고, 서비스 화면·문서 「연결」·SOP 개선 제안이 여기서 나온다. |
| 자동 정리 | 이미 쌓이는 기록(Jira 업무·K8S 변경·서비스 구성 변경·장애 분석·점검 결과·플레이북/배치 실행·감사 로그)을 **결정적 집계 → LLM 서술 → 변경 제안 → 사람 승인 → 문서** 순으로 만든다. 승인 없이는 게시하지 않는다. |
| LLM 위키와의 관계 | 모든 PEP 문서를 LLM 위키의 **내장 소스(`pep_docs`)** 로 편입 → 청크·임베딩·인용·의미 검색이 한 색인. 문서별 통째 임베딩(`work_guides.embedding`)은 2단계 뒤 은퇴. |
| MCP | **PEP = MCP 서버**(문서 검색·읽기·SOP 찾기·이력 조회 + 「초안 제안」 1개)로 Claude Code/Desktop·IDE 에서 PEP 문서를 쓴다. **PEP = MCP 클라이언트**는 관리자가 등록·허용한 읽기 도구만 어시스턴트에 붙인다(마지막 단계). |
| Jira·Confluence | 문서 ↔ 이슈 **연결 시트**, 문서에서 Jira 이슈 만들기(조치 항목), 서비스×유형 → Confluence 스페이스/상위 페이지 **매핑 표**로 승인 시 자동 게시. 기존 충돌 보호(`force`)는 그대로. |
| 협업 | 상태 흐름 **초안 → 검토 → 승인 → 오래됨 → 보관**, 담당·검토자·검토 주기, 댓글·멘션·구독(개인 알림), 함께 편집은 시트에서 쓰는 Yjs 재사용(마지막 단계). |
| LLM 채팅 | 문서 화면 오른쪽 **「묻기」 패널**(이 문서·이 서비스 범위) + 기존 `/assistant` 전체 채팅에 `docs_search` 도구·근거 문서 시트·**「문서로 저장」**. |

---

## 1. 현재 자산 — 새로 만들 것보다 이을 것이 많다

| 영역 | 이미 있는 것 | 부족한 것 |
|---|---|---|
| 문서 편집 | `WorkGuide`(TipTap, 계층, draft/active/archived, Confluence 가져오기·게시·충돌 보호), `/documents` 시트, `/work-guides/:id` 편집 | 유형·서비스·클러스터 축이 없다(분류 `category` 자유 글자) · 담당·검토 주기 없음 |
| 기타 문서 | Q&A 노트·명령어·위키 페이지/원문·아키텍처 문서·운영 점검 리포트·마인드맵·기술 동향 — 화면이 제각각 | 한 목록·한 검색이 없다(지식 허브는 프론트에서 API 5개 합침) |
| LLM 위키 | 소스(git·서버 경로·업로드·Confluence) → 헤딩 청크 → 임베딩, 주제 위키 페이지 + **변경 제안 승인** 흐름, 의미 검색 | PEP 자체 문서가 소스가 아니다(가이드는 통째 임베딩 따로) |
| 어시스턴트 | `/assistant` 읽기 전용 조사 루프 · 도구 `wiki_search`·`work_items_search`·`ops_notes_search` · 기능(스킬)·프로젝트 · 근거 번호 | 문서 범위 대화, 통합 문서 검색 도구, 답 → 문서 저장 |
| Jira | SSO 세션, JQL 가져오기, Excel 가져오기, `work_items.jira_*` 동기화 필드 | 문서 ↔ 이슈 연결, 문서에서 이슈 만들기 |
| Confluence | 문서 단위 가져오기·게시, LLM 위키 Confluence 소스 | 서비스·유형별 게시 위치 규칙, 승인 시 자동 게시 |
| 업무 등록 | `work_items`(서비스·`cluster_ids`·`started_at`·`closed_at`·`resolution`·담당·Jira 키) · `work_item_comments` · `work_item_time_blocks`(시간 블록) · 주간보고 | 「지금 하는 작업」을 빠르게 시작·기록·종료하는 동선, 작업 중 일어난 시스템 기록과의 연결 |
| 기록(자동 정리 재료) | `work_items`(Jira 포함) · `k8s_resource_changes` · `service_config_changes` · `common_service_changes` · `incident_analyses`(근본 원인·조치·인용) · 점검 매트릭스 결과 · `playbook_runs` · `batch_job_runs` · `audit_logs` · `llm_ops_reports` | 이 기록들을 서비스 기준으로 엮어 **사람이 읽는 문서**로 만드는 층 |
| 함께 편집 | 시트(`sheets_collab` WebSocket + Yjs) | 문서 에디터 적용 |

`command_trace.record()` 는 컨텍스트 싱크가 있을 때만 남는다(영구 저장 아님) — 운영 작업 기록의 재료로는 `audit_logs`·실행 이력 테이블을 쓰고,
명령 원문이 필요하면 3단계에서 영구 싱크를 따로 정한다(§7 결정 6).

---

## 2. 아키텍처

```
                         ┌──────────────────────── 입력 ─────────────────────────┐
 Jira(SSO)  Confluence   │ work_items · k8s_resource_changes · service_config_*  │  PEP 자체 기록
   │  ▲        │  ▲      │ common_service_changes · incident_analyses · runs     │
   │  │        │  │      │ audit_logs · check results · llm_ops_reports          │
   ▼  │        ▼  │      └───────────────┬───────────────────────────────────────┘
 ┌────┴────────┴──┴──┐                   │ ① 수집(결정적, SQL) — 서비스·클러스터·기간 기준으로 묶음
 │ 연계 계층          │                   ▼
 │ jira_service      │      ┌──────────────────────────────┐   ② LLM 서술(llm 큐, Ollama/Claude)
 │ confluence_service│      │ services/doc_autogen/        │──▶ 근거 인용 필수 · 실패 시 골격만
 │ 게시 매핑 규칙      │◀─┐   │ generators: history·incident │
 └───────────────────┘  │   │ ·ops_log·sop·stale           │   ③ 변경 제안 doc_proposals
                        │   └──────────────┬───────────────┘      (사람 승인 / 고쳐서 승인 / 거절)
                        │                  ▼
 ┌──────────────────────┴─────────────────────────────────────────────────────────┐
 │ 문서 계층  (원본은 각 종류 테이블 그대로)                                        │
 │  work_guides(+doc_type·service_key·cluster_id·owner·review_due·state)  ← 편집 문서 │
 │  ops_notes · commands · llm_wiki_pages/documents · service_arch_docs · ...      │
 │  doc_index (읽기 투영: 종류·id·제목·서비스·유형·상태·동기화·권한 범위)            │
 │  doc_links (문서 ↔ Jira 키·업무·장애 분석·클러스터·서비스·다른 문서)              │
 │  doc_comments · doc_watchers · doc_proposals · doc_publish_rules               │
 └──────────┬──────────────────────────────────┬──────────────────────────────────┘
            │ ④ 색인 — LLM 위키 내장 소스 pep_docs │
            ▼                                  ▼
 ┌─────────────────────────┐        ┌───────────────────────────────────────────┐
 │ llm_wiki_chunks(+임베딩) │◀──────▶│ 질의 계층                                   │
 │ 헤딩 경로 단위 · 인용 위치 │        │  어시스턴트 도구 docs_search / doc_get       │
 └─────────────────────────┘        │  /documents 묻기 패널 · /assistant 채팅      │
                                    │  MCP 서버 /mcp (읽기 6 + 초안 제안 1)         │
                                    └───────────────────────────────────────────┘
```

### 2.1 원칙

1. **원본은 옮기지 않는다.** 각 종류는 지금 테이블에 그대로 두고, `doc_index` 는 목록·검색·권한용 **투영**이다(재생성 가능 → 백업 제외).
2. **AI 는 제안만 한다.** 자동 정리·AI 초안·MCP 「초안 제안」은 전부 `doc_proposals` 로 들어가고 사람이 승인해야 문서가 된다
   (LLM 위키 변경 제안과 같은 철학, 어시스턴트 읽기 전용 원칙 유지).
3. **근거 없는 문장은 쓰지 않는다.** 생성기는 결정적 집계(표·타임라인)를 먼저 만들고 LLM 은 그 위의 서술만 채운다. 문장마다 근거 번호
   (업무 키·변경 id·분석 id). LLM 이 죽으면 골격(표·타임라인)만으로 제안한다(fail-safe).
4. **환경 차이는 화면 설정으로(UI-First).** 생성 주기·대상 서비스·템플릿·Confluence 게시 위치·MCP 허용 도구는 AppSetting/표 — 코드에 박지 않는다.
5. **권한은 기존 그대로.** 어댑터마다 원본 화면과 같은 테넌트 범위(`services/tenant_scope.py`). MCP·어시스턴트도 호출한 사용자 권한으로만 읽는다.

### 2.2 데이터 모델 (추가·변경)

| 대상 | 변경 | 비고 |
|---|---|---|
| `work_guides` | `doc_type`(sop·history·incident·ops·design·meeting·etc) · `service_key` · `cluster_id` · `owner` · `reviewer` · `review_due` · `review_state`(draft·review·approved·stale·archived) · `generated_from`(JSONB: 생성기·근거 id) · `template_key` | `_safe_add_column`. 기존 `status` 는 `review_state` 로 이행(backfill: active→approved) |
| `doc_index` (신규) | `kind`·`ref_id`·`title`·`doc_type`·`service_key`·`cluster_id`·`state`·`sync_state`·`tenant_id`·`owner`·`updated_at`·`open_url` | 원본 저장 훅 + 야간 전수 재생성. 백업 제외 목록 |
| `doc_links` (신규) | `doc_kind`·`doc_id`·`target_type`(jira·work_item·incident·cluster·service·doc·change)·`target_ref`·`relation`(근거·조치·관련) | 자동 정리는 근거를 링크로 남긴다 |
| `doc_proposals` (신규) | `generator`·`target_doc_id?`·`doc_type`·`service_key`·`period`·`draft_html`·`citations`·`status`(pending·approved·rejected)·`decided_by` | `LlmWikiProposal` 과 같은 화면 흐름(현재/제안 나란히) |
| `doc_comments` · `doc_watchers` | 문서 댓글(블록 위치 선택)·멘션·구독 | 알림은 `user_notifications` 재사용 |
| `doc_publish_rules` (신규) | `service_key`·`doc_type` → `space_key`·`parent_page_id`·`labels`·`auto_publish` | Confluence 게시 매핑 표(화면 편집) |
| `llm_wiki_sources` | `kind='pep_docs'` 내장 소스 1행(삭제 불가) | 문서 저장 시 해당 문서만 다시 청크 |

### 2.3 자동 정리 생성기 (`services/doc_autogen/`)

| 생성기 | 재료 | 주기(기본, 화면에서 변경) | 결과 문서 |
|---|---|---|---|
| **작업 요약** (`history`) | 기간 내 **등록 작업**(완료·진행, 각 작업의 기록·결과·채택한 근거) — 시스템 기록을 따로 긁지 않는다 | 서비스별 매주 금 16:30(끄기 가능) | 「Cilium 주간 작업 2026-W51」 — 요약 3줄 + 작업 시트 + 이월. 주간보고와 같은 재료 |
| **장애 대응** (`incident`) | `incident_analyses`(근본 원인·조치·인용) · 전후 30분 변경·이벤트·알림 · 연결 업무 | 분석 완료 시 + 수동 | 사후 보고서 템플릿 — 영향·타임라인·원인·조치·재발 방지(조치 항목 → Jira 이슈 만들기) |
| **운영 작업** (`ops`) | 감사 로그의 변경 동작 · 실행 이력(플레이북·배치·노드 작업·스케일) · 유지보수 창 | 매일 00:40 | 「운영 작업 기록 12-17」 — 작업 시트(누가·무엇·대상·결과), 실패만 위로 |
| **SOP 초안·개선** (`sop`) | 같은 종류 등록 작업이 N회 이상 반복된 기록·근거 / SOP 를 연결해 수행한 작업의 기록이 SOP 단계와 다를 때 | 매주 · 작업 완료 시 | 「Keycloak 인증서 교체 SOP」 초안 — 준비·절차·확인·롤백 |
| **오래됨 감지** (`stale`) | 문서의 `service_key` 구성 변경이 `last_reviewed_at` 뒤에 있음 · `review_due` 경과 | 매일 | 문서 상태 → `stale` + 담당 알림(제안 아님) |
| **미등록 변경 알림** (`unlinked`) | 어느 등록 작업에도 근거로 채택되지 않은 운영 변경(감사 로그·구성 변경) | 매일 | 수행자에게 「작업으로 남기기」 알림(한 번에 묶음) — 기록이 빠지지 않게 하는 그물이지 이력 생성이 아니다 |

Celery: beat `doc-autogen-dispatcher`(매분, AppSetting `doc_autogen.schedules` cron 평가) → `run_doc_autogen`(**llm 큐**).
CLAUDE.md §Celery 표·`check_docs_sync` 개수 검사 갱신 대상.

### 2.4 작업 등록 → 히스토리 (작업 관리)

**사람이 남긴 작업이 이력의 본체**다. 시스템 기록만으로 만든 이력은 "무엇이 바뀌었나"는 알려도 "왜·무엇을 하려고"가 없어서 SOP·인수인계에 못 쓴다.

```
[작업 시작] 제목 · 서비스 · 클러스터 · 종류(정기·변경·장애·요청) · SOP(선택) · Jira(선택)
     │  → work_items 1행 (type=task, kanban=in_progress, started_at=지금, 담당=나)
     ▼
[기록]  한 줄씩: 메모 · 명령 · 결과 · 첨부      → work_item_comments(kind=log)
        SOP 를 골랐으면 SOP 단계가 체크리스트로 뜨고 단계마다 체크·메모
        근거 후보(자동): 작업 시간 창 × 같은 서비스·클러스터의
          K8S 변경 · 서비스 구성 변경 · 플레이북/배치 실행 · 알림 · 내 감사 로그  → 체크하면 채택
     ▼
[완료]  결과(성공·부분·실패·취소) + 한 줄 결과  → closed_at · resolution · kanban=done
        선택: Jira 에 댓글·상태 반영 / SOP 와 다르게 한 단계 → SOP 개선 제안(제안함) / 운영 노트로 남기기
     ▼
[히스토리] 서비스별·클러스터별·사람별 「완료한 작업」 시트 = 이력.  주간보고·작업 요약·MCP work_history 가 같은 데이터를 읽는다.
```

| 항목 | 설계 |
|---|---|
| 데이터 | 새 테이블 없이 `work_items` + `work_item_comments`(`kind` 컬럼 추가: comment·log·step) + 근거는 `doc_links`(`target_type=work_item` 쪽에서 change·run·alert 를 가리킴, `relation=근거`). `work_items` 에 `work_kind`(정기·변경·장애·요청)·`sop_doc_id`·`outcome` 추가(`_safe_add_column`). |
| 시작 동선 | `/documents/work` 상단 한 줄 입력(제목만 쳐도 시작, 나머지는 서비스 칩·클러스터 선택) · 문서(SOP) 화면 「이 절차로 작업 시작」 · 업무 관리 행의 「시작」 · 채팅 「작업으로 시작」. 동시에 진행 중인 내 작업은 여러 개 가능(시간 블록은 기존 `work_item_time_blocks` 로 자동 기록). |
| 근거 후보 | 결정적 조회(LLM 아님) — 시간 창 `started_at-10분 ~ closed_at(또는 지금)`, 대상 = 작업의 서비스·클러스터. 내가 한 것(감사 로그 사용자 일치)은 기본 체크, 남이 한 것은 기본 해제. |
| 완료 후 AI | 기록·근거로 「결과 요약」 한 단락 **제안**(바로 저장 안 함) · SOP 차이 감지 → 제안함. LLM 없으면 생략. |
| 히스토리 보기 | 따로 없다 — `/documents/work` 게시판에서 「완료」로 거르면 그것이 이력(행 = 작업: 상태·제목·서비스·클러스터·종류·담당·기간·기록 수·근거 수·결과·SOP). 서비스 사이드바·매트릭스 「작업 등록」 칸에서 같은 게시판으로 들어온다. 문서 화면 「연결」 탭에는 그 문서(SOP)로 수행한 작업이 쌓인다. |
| 권한 | 등록은 viewer 도 자기 작업만(쓰기는 기존 업무 관리 권한 규칙), 남의 작업 보기는 기존 테넌트 범위. |

### 2.5 LLM·MCP

| 구성 | 내용 |
|---|---|
| 색인 | `pep_docs` 소스 — 문서 저장 시 그 문서만 헤딩 청크·임베딩(llm 큐). 임베딩 없으면 키워드 폴백(`knowledge_search.py` 패턴). |
| 어시스턴트 도구 | `docs_search`(종류·서비스·유형 필터, 결과 `{kind,id,title,heading,snippet}`) · `doc_get`(본문 일부) — 읽기 그룹 「지식」. 기존 `wiki_search`·`ops_notes_search` 는 스킬 호환 위해 유지 |
| 문서 범위 대화 | `POST /agent/chat/stream` `context.doc={kind,id}` 또는 `context.service=` — 앞에 본문/서비스 문서 목록을 붙이고 근거를 그 범위로 제한 |
| AI 편집 동작 | 에디터 선택 영역 「요약·다듬기·단계로·표로」 → **제안 diff**(바로 덮어쓰지 않음) |
| **MCP 서버** | `/api/v1/mcp`(Streamable HTTP). 도구: `docs_search` · `doc_get` · `sop_for_service` · `work_history` · `incident_history` · `doc_propose`(→ `doc_proposals`, operator 이상). 인증은 개인 액세스 토큰(만료·폐기·사용 이력, 화면 「연동」 탭). 감사 로그 + 호출 상한 |
| MCP 클라이언트 | 관리자가 서버 URL·허용 도구 목록 등록(기본 꺼짐, 쓰기 표시 도구는 등록 거부 — `tools.py` `_assert_read_only` 와 같은 검사). 폐쇄망 기본 비활성 |

### 2.6 Jira·Confluence 연계

| 흐름 | 동작 |
|---|---|
| 문서 → Jira | 문서 「연결」 탭에서 이슈 키 연결 / 「이슈 만들기」(장애 대응 조치 항목, 프로젝트·유형은 AppSetting 기본값) — 세션 사용자 권한 |
| Jira → 문서 | Jira 키를 단 등록 작업은 완료 시 이슈에 댓글·상태 반영(선택) · Jira 에서 가져온 업무에서 바로 「작업 시작」 · 이슈에 연결된 문서는 업무 상세에 「문서」 열로 |
| 문서 → Confluence | 승인 시 `doc_publish_rules` 에 `auto_publish` 면 해당 스페이스·상위 페이지로 게시(기존 export + 충돌 보호). 수동 게시는 지금 대화상자 |
| Confluence → 문서 | 기존 가져오기 위저드 + LLM 위키 Confluence 소스(읽기 색인) 그대로 |

---

## 3. 화면 (목업 `preview/mockups.html`)

| # | 경로 | 핵심 |
|---|---|---|
| ⓐ 아키텍처 | — | 위 §2 구성도(검토용) |
| ⓪ 랜딩 | `/documents` | 지식·문서 첫 화면(검토용 — 2026-12-20). 검색/묻기 한 줄(묻기 → 채팅) · **내 차례** 시트(나에게 온 일: 검토·진행 중 작업·제안 승인·오래됨·게시 오류·작업에 안 붙은 내 변경, 급한 것 먼저) · **서비스** 시트(문서·진행·문제 수, 문제 있는 서비스 먼저·정상 접기) · **팀 활동** 시트(사람·AI·자동 정리의 최근 변화). KPI 타일·카드 격자 없음 |
| ① 문서 홈 | `/documents/list` | 보조 사이드바(서비스 목록·건수 / 내 문서·검토 대기·제안함) · 문제 한 줄(검토 대기·오래됨·재게시 필요) · **서비스 × 유형 매트릭스 시트** · 아래 문서 시트(문제 먼저, 「정상 N개」 접기) · 우측 묻기 패널(접힘) |
| ② 문서 편집 | `/documents/d/:id` | 머리(제목·유형·서비스·상태 흐름·게시·이슈 만들기) · TipTap 본문(목업은 직접 편집 가능) · 선택 영역 AI 동작 · 오른쪽 탭 **묻기 · 연결 · 정보 · 이력** |
| ③ 제안함 | `/documents/proposals` | 자동 정리·AI 초안 시트(생성기·서비스·기간·근거 수·생성) → 선택 시 현재/제안 나란히 + 근거 칩 → 승인·고쳐서 승인·거절 |
| ④ 장애 대응 | `/documents/d/:id` (incident) | 자동 타임라인 시트(시각·출처·내용·근거) · 원인·조치 · 조치 항목 시트 → Jira 이슈 만들기 |
| ⑤ 작업 관리 | `/documents/work` | **한 개의 큰 게시판** — 행 = 작업(진행·완료 함께, 진행이 위). 상단 「작업 시작」 한 줄 → 맨 위에 「진행」 줄. 줄을 누르면 그 아래로 SOP 체크리스트·한 줄 기록·**근거 후보**(체크 채택)·「완료」가 펼쳐지고, 완료하면 같은 줄이 결과와 함께 이력이 된다. 「전체·진행·완료」·서비스·클러스터·담당·기간은 거르기만(탭 이동 없음) |
| ⑥ 채팅 | `/assistant/c/:id` | 답 + 근거 문서 시트 + 「문서로 저장」(→ 제안함) |
| ⑦ 연동 | `/documents/settings` | 탭: 자동 정리(생성기 × 주기·대상·켜짐) · Confluence 게시 매핑 · Jira 기본값 · MCP(토큰·외부 서버) — 모두 시트 인라인 편집 |

UI 규칙: 카드 그리드 금지(매트릭스·시트), 라벨 1~2단어, 설명은 **제목 hover**(ⓘ 아이콘 없이 페이지·카드·구역 제목에 마우스를 올리면 설명 — 2026-12-19 결정. 구현은 공용 `InfoHint` 대신 제목을 감싸는 hover 변형을 `common/` 에 추가), 정상 칸은 회색·상태색은 문제에만, Manager 테마 토큰,
실행 로그 패널 없음(생성 실패는 토스트 + 제안함 「실패」 행 사유).

---

## 4. API (요약)

| 경로 | 용도 |
|---|---|
| `GET /docs/index?q=&kind=&type=&service=&state=&cursor=` · `GET /docs/index/matrix` | 문서 시트 · 서비스×유형 건수/문제 수 |
| `GET|PATCH /docs/{kind}/{id}/meta` | 유형·서비스·담당·검토 주기·상태 전이 |
| `GET|POST|DELETE /docs/{kind}/{id}/links` | 연결(Jira·업무·장애·클러스터·문서) · `POST …/links/jira-issue`(이슈 만들기) |
| `GET|POST /docs/{kind}/{id}/comments` · `PUT|DELETE /docs/{kind}/{id}/watch` | 댓글·구독 |
| `GET /docs/proposals` · `POST /docs/proposals/{id}/decide` · `POST /docs/autogen/{generator}/run` | 제안함 · 수동 생성 |
| `GET|PUT /docs/settings/{autogen,publish-rules,jira}` | 화면 설정 |
| `GET|POST|DELETE /mcp/tokens` · `POST /mcp`(Streamable HTTP) · `GET|PUT /mcp/clients` | MCP |
| `POST /work-items/start` · `POST /work-items/{id}/log` · `POST /work-items/{id}/finish` | 작업 시작(최소 입력)·한 줄 기록·완료(결과·Jira 반영·SOP 제안 선택) — 기존 `work_items` 라우터 확장 |
| `GET /work-items/{id}/evidence` · `PUT /work-items/{id}/evidence` | 근거 후보 조회(시간 창 × 서비스·클러스터) · 채택 저장(`doc_links`) |
| `GET /work-items/history?service=&cluster=&assignee=&from=&to=` | 완료 작업 히스토리 시트 |

---

## 5. 단계

| 단계 | 범위 | 완료 기준 | 크기 |
|---|---|---|---|
| **0** | 이 계획 + 목업 검토 | §7 결정 확정 | — |
| **1. 문서 허브** | `work_guides` 축 컬럼 · `doc_index` + 어댑터 10종 · `/documents` 매트릭스·시트·보조 사이드바 · `/docs` redirect | 모든 문서가 한 시트, 서비스×유형으로 찾힘, 기존 동기화 동작 유지 | L |
| **2. 한 색인·묻기** | `pep_docs` 위키 소스 · `docs_search`/`doc_get` 도구 · 묻기 패널 · 채팅 「문서로 저장」 · AI 편집 동작(제안 diff) | 답이 PEP 문서를 헤딩 단위로 인용 | M |
| **3. 작업 관리** | 작업 시작·기록·완료 API · 근거 후보 · `/documents/work`(한 게시판) · SOP 「이 절차로 작업 시작」 · Jira 반영 | 작업 하나를 시작→기록→완료하면 서비스 히스토리·SOP 연결에 바로 보임 | M |
| **3b. 자동 정리** | `doc_proposals` · 생성기 history·incident·ops·unlinked · 제안함 · beat 디스패처 · 설정 탭 | 장애 사후 보고서·주간 작업 요약·미등록 변경 알림 | L |
| **4. 협업·연계** | 상태 흐름·담당·검토 주기 · 댓글·멘션·구독 · `doc_links` · Jira 이슈 만들기 · Confluence 게시 매핑·자동 게시 | 승인 문서가 정해진 스페이스에 게시, 조치 항목이 Jira 로 | L |
| **5. SOP·오래됨·MCP 서버** | sop·stale 생성기 · MCP 서버 + 개인 토큰 | Claude Code 에서 `sop_for_service` 로 PEP SOP 조회 | M |
| **6. (선택)** | MCP 클라이언트 · 문서 함께 편집(Yjs + TipTap) · 문서 통째 임베딩 은퇴 | — | M |

각 단계 PR 은 §문서 동기화(`docs/SCREENS.md` `/documents` 섹션·`CODE_MAP.md`·`CHANGELOG.md`·CLAUDE.md Celery 표·`docs/ENVIRONMENT.md`)를 함께 바꾼다.

---

## 6. 계획 검토 — 위험과 대응

| 위험 | 영향 | 대응 |
|---|---|---|
| LLM 환각·잘못된 절차가 SOP 로 굳음 | 운영 사고 | 승인 전 게시 없음 · 문장별 근거 번호 · 근거 없는 문장은 「확인 필요」 표시 · SOP 는 검토자 지정 필수 |
| 폐쇄망 소형 모델(`qwen2.5-coder:7b`)의 한국어 서술 품질 | 읽기 어려운 초안 | 결정적 골격(표·타임라인)이 본체, LLM 은 요약 3줄·원인 서술만 · 생성기별 모델 선택(AppSetting) · LLM 없으면 골격만 |
| 민감정보(토큰·비밀번호·IP)가 자동 문서·MCP 응답으로 유출 | 보안 | `command_mask` 통과 후 생성 · Secret 값 미수집(기존 실행기 규칙) · MCP 는 호출자 권한·감사·상한 · 토큰 폐기 |
| 등록을 안 하면 이력이 비어 있음 | 히스토리 공백 | 시작은 제목 한 줄 · 업무 관리·Jira·SOP·채팅 어디서나 시작 · 미등록 변경 알림(`unlinked`)으로 「작업으로 남기기」 · 근거 후보는 자동이라 기록 부담 최소 |
| 자동 문서 폭증(서비스 × 주 × 생성기) | 목록 소음·저장량 | 기본 대상 서비스 opt-in · 「변경 없음」 기간은 생성 안 함 · 제안 30일 미결 자동 만료 · 매트릭스에 자동 문서 숨김 토글 |
| `doc_index` 와 원본 불일치 | 목록 오류 | 저장 훅 + 야간 재생성 + 어댑터별 "원본 목록 API 와 같은 결과" 테스트 |
| 권한 누수(테넌트·클러스터) | 보안 | 어댑터·MCP·도구 모두 `tenant_scope` 경유, MCP 테스트에 다른 테넌트 문서 0건 검증 |
| Confluence 자동 게시 충돌 | 원격 덮어쓰기 | 기존 `force` 없는 conflict 유지 → 자동 게시 실패는 「재게시 필요」로만 |
| llm 큐 포화(장애 분석·리포트와 경쟁) | 지연 | 생성기는 저우선·야간 기본 · 한 번에 서비스 N개 상한 |
| 화면 이원화(`/documents` vs `/assistant`) | 동선 혼란 | 문서 = `/documents`, 대화 = `/assistant` 로 역할 고정 · 서로 링크(묻기 ↔ 문서로 저장) |

---

## 7. 결정 필요

| # | 질문 | 제안(권장) | 대안 |
|---|---|---|---|
| 1 | 문서 집 위치 | **`/documents`**(사이드바 「지식·문서」 진입점 확장) | 앞선 계획대로 `/assistant/docs` |
| 2 | 서비스 축 원천 | **서비스 카탈로그**(`service_category`·`useServiceCatalog`) + K8S 는 클러스터 하위 | 자유 태그 |
| 3 | 유형 목록 | SOP · 작업 등록 · 장애 대응 · 운영 작업 · 설계 · 회의 · 기타(7) | 화면에서 추가 가능한 목록 |
| 4 | 자동 정리 기본값 | **제안만**(승인 필요), 대상 서비스 opt-in | 작업 요약·운영 기록은 바로 게시 |
| 5 | 문서 본체 모델 | **`work_guides` 확장**(편집·Confluence·임베딩 이미 있음) | 새 `documents` 테이블로 이행 |
| 6 | 운영 작업 기록의 명령 원문 | **감사 로그·실행 이력만**(명령 원문 미포함) | `command_trace` 영구 싱크 신설 |
| 7 | MCP 서버 노출 범위 | 읽기 6 + `doc_propose` 1, 개인 토큰 | 읽기 전용만 |
| 8 | 자동 게시 | 매핑 표에서 칸마다 켬(기본 끔) | 전부 수동 게시 |
| 9 | 작업 등록 저장소 | **`work_items` 재사용**(업무 관리·Jira·주간보고와 한 데이터) | 문서 허브 전용 `work_logs` 테이블 |
| 10 | 근거 후보 기본 체크 | **내가 한 것만 기본 체크** | 전부 해제 / 전부 체크 |
| 11 | 기존 업무 관리(`/tasks-mgmt`)와의 관계 | **두 화면 유지(2026-12-19 결정)** — 문서 허브 보조 사이드바에 「업무 관리」(지금 화면 링크)를 「작업 관리」 바로 위에 둔다. 업무 관리 = 계획·Jira·스프린트, 작업 관리 = 지금 하는 일의 기록·근거·결과. 데이터는 같은 `work_items` | 업무 관리에 작업 기록을 합치고 작업 관리 화면 없앰 |

## 7.1 디자인 검토 (2026-12-19, `pep-ui-design` 점검표 기준)

| # | 화면 | 지적 | 조치 |
|---|---|---|---|
| 1 | 문서 홈 | 알림 줄 「제안 7」 과 사이드바 「제안함 4」 숫자가 다름 | 같은 값(`data-pend`)으로 묶음 |
| 2 | 문서 홈 | 첫 열 상태 아이콘과 「상태」 열 색 배지가 같은 뜻을 두 번 표시 · 검토 대기에 장애(빨강) 아이콘 | 상태 열은 글자만, 색은 첫 열 아이콘 하나(검토 = 주황 눈) |
| 3 | 문서 홈 | 매트릭스 칸 옆 주황 숫자의 뜻이 화면 어디에도 없음 | 카드 제목 hover 로 설명 |
| 4 | 문서 편집 | 버튼 「이 절차로 작업 시작」 4단어 | 「작업 시작」 |
| 5 | 제안함 | 상태·생성기 거르기가 칩 10개 한 줄(다른 화면은 세그먼트 + 선택 상자) · 비교 영역 제목·버튼이 카드 밖에 떠 있고 현재/제안이 카드 2장 | 상태 = 세그먼트, 생성기·서비스 = 선택 상자 · 비교는 카드 1장(머리 = 제목 + 거절·고쳐서 승인·승인, 안 = 두 칸) |
| 6 | 작업 관리 | 「작업 시작」 줄과 거르기 줄이 똑같은 선택 상자 두 줄이라 만들기/거르기가 구분 안 됨 | 거르기(전체·진행·완료·서비스·클러스터·담당·기간)를 게시판 카드 머리로, 「주간 요약」 은 페이지 머리로 |
| 7 | 연동 설정 | 바로 고치는 칸이 항상 노란 바탕 — 경고색으로 읽힘 | 평소엔 바탕 없음, hover 밑줄 · focus 테두리(목업 편집 모드에서만 노랑) |

| 8 | 문서 홈 | 머리 주 버튼이 「Confluence 가져오기」(옛 화면 그대로) | 주 버튼 = 「새 문서」, 가져오기는 보조 버튼 |
| 9 | 문서 홈·장애 대응 | 출처 「자동」·「Confluence」 칩이 파란색 — 상태가 아닌 분류에 색 | 회색 칩(분류는 중립색). Jira 키 칩만 링크색 유지 |
| 10 | 장애 대응 | 본문 폭(1100px)이 문서 편집(860px)과 다름 | 문서 밀도 한 폭(860px)으로 통일 — 구현은 `PageShell` 문서 밀도 |
| 11 | 전체 | ⓘ 아이콘 11개가 제목 옆에 흩어져 있음 | 아이콘 없애고 제목 hover 로 대체(제목에 마우스를 올리면 점선 밑줄 + 설명) |

## 8. 앞선 계획(`unified-docs`)과의 차이

| 항목 | 앞선 계획 | 이번 계획 |
|---|---|---|
| 문서함 경로 | `/assistant/docs` | `/documents` (대화와 역할 분리) |
| 분류 축 | 종류 9가지 | 종류 + **서비스 × 유형** 매트릭스 |
| AI 역할 | 검색·인용 | 검색·인용 + **자동 정리·초안 제안** |
| 색인 | 종류별 검색 합침 | LLM 위키 한 색인(`pep_docs`) |
| 외부 | Confluence 기존 동작 유지 | Jira 연결·이슈 만들기, Confluence 게시 매핑, MCP |
| 그대로 이어받음 | `doc_index` 어댑터·권한 테스트·`docs_search` 인용 시트·근거 문서 클릭 열람 | 동일 |
