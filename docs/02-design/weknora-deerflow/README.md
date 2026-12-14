# WeKnora · DeerFlow 적용 검토 — 목업 · 영향도 · 장단점 · 계획

> 상태: **검토·계획만** (코드 변경 없음). 목업 `preview/mockups.html`.
> 작성 2026-12-14. 외부 프로젝트 정보는 같은 날 각 저장소 README 기준이다 — WeKnora `v0.9.1`, DeerFlow `2.0`(1.x 와 코드 공유 없는 재작성).
> README 에 없는 내부 구조(저장소 스키마·API 세부)는 **P0 PoC 에서 확인할 항목**으로 표시했다.

## 0. 한 장 요약

| 질문 | 답 |
|---|---|
| 무엇을 검토했나 | **WeKnora**(Tencent, MIT — 문서 이해·하이브리드 검색·지식 그래프·위키·에이전트) 와 **DeerFlow**(ByteDance, MIT — LangGraph 기반 하위 에이전트·메모리·샌드박스 "super agent harness") 를 PEP 의 지식·AI 기능에 붙일지 |
| 겹치는 PEP 자산 | WeKnora ↔ **LLM 위키**(`services/llm_wiki/`) + **RAG 검색**(`services/rag_service.py`, pgvector + 키워드 RRF). DeerFlow ↔ **DEVOPS AI ASSISTANT**(`services/assistant/` 읽기 전용 도구 루프·기능·프로젝트) + **K8S LLM OPS** 리포트(`services/llm_ops/`) |
| 결론(권고) | **WeKnora = 선택형 사이드카(문서 파서 + 보조 검색 엔진)로 PoC 후 결정.** PEP 위키·RAG 를 대체하지 않는다. **DeerFlow = 런타임 도입 안 함, 설계 패턴만 이식**(계획 → 하위 조사 → 리포트, 계획 승인, 컨텍스트 압축). |
| 왜 대체하지 않나 | 둘 다 자체 UI·사용자·권한·DB 를 가진 **완결형 제품**이다. PEP 의 테넌트·클러스터 권한(`cluster_access.py`), 읽기 전용 원칙, 폐쇄망 단일 이미지, 디자인 시스템과 이중화된다. |
| 가장 큰 이득 | WeKnora: **PDF·Word·Excel·이미지 문서 파싱**(현재 LLM 위키는 `.md/.markdown/.mdx/.txt` 만 — `llm_wiki/sources.py` `TEXT_EXTS`) · 지식 그래프. DeerFlow: **여러 단계 조사형 답**(지금 어시스턴트는 단일 루프, effort 별 최대 3/6/10 걸음) |
| 가장 큰 위험 | DeerFlow 는 **명령 실행·파일 쓰기가 기본 능력**이고 "도구 승인은 기본 꺼짐"(README Security Notice) — PEP 어시스턴트의 "쓰기 동사 없음" 원칙과 정면 충돌. WeKnora 는 Go 서비스 + 별도 저장소 추가로 **폐쇄망 반입 이미지·운영 대상 증가**. |
| 결정 필요 | §7 의 5건 (WeKnora PoC 진행 여부, 저장 위치, DeerFlow 패턴 이식 범위 등) |

---

## 1. 대상 개요

| 항목 | WeKnora | DeerFlow 2.0 |
|---|---|---|
| 성격 | 지식 관리 프레임워크 — RAG(질의) · Agent(다단계 작업) · Wiki(지식 정리) 세 모드가 같은 지식 베이스를 쓴다 | 에이전트 실행 하네스 — 계획·하위 에이전트 생성·파일시스템·메모리·스킬·샌드박스 |
| 언어·기반 | Go 백엔드 + 웹 UI, 문서 파서(Office 는 in-process `anydoc`) | Python 3.12+ (LangGraph·LangChain) + Node 22 프런트, nginx |
| 기동 | `docker compose up -d` — 선택 프로필 `neo4j`(지식 그래프) · `minio`(객체 저장) · `langfuse`(추적) | `make setup` → `make docker-init`(샌드박스 이미지) → `make docker-start` |
| 모델 | 31개 공급자, **Ollama 지원** | OpenAI 호환 API 면 무엇이든. 100k+ 문맥·추론·tool calling 강한 모델 권장 |
| 데이터 소스 | Confluence · GitLab · Notion · Feishu · RSS 등 자동 동기화, PDF/Word/이미지/Excel/XMind 등 10+ 형식 | 업로드·웹 검색·크롤링, 사설 지식은 RAGFlow 연동 |
| 권한·운영 | 워크스페이스 RBAC(4역할)·감사 로그·API 키·작업 큐 대시보드 | 게이트웨이 관리자 = 호스트 코드 실행과 동급(README 경고), 로컬 신뢰 환경 전제 |
| 외부 노출 | **내장 MCP 서버**, REST API, 임베드 위젯 | MCP 클라이언트, Python 클라이언트, IM 채널 |
| 라이선스 | MIT | MIT |

---

## 2. PEP 현재 자산과의 대응

| 능력 | PEP 현재 | WeKnora | DeerFlow |
|---|---|---|---|
| 문서 수집 | git·서버 경로·업로드(zip/MD)·Confluence, sha 증분 (`llm_wiki/sync.py`) | 더 많은 소스·**바이너리 문서 파싱** | 해당 없음(업로드 위주) |
| 청크·임베딩 | 헤딩 경로·줄 범위 청크, pgvector (`llm_wiki/chunker.py`) | 청크 편집·diff·롤백 | — |
| 검색 | 벡터 + 키워드 RRF, 최소 유사도 0.35 (`rag_service.py`) | 하이브리드 + **지식 그래프(Neo4j)** | RAGFlow 위임 |
| 위키 | 승인본·버전·LLM 초안 제안·관리자 승인 (`llm_wiki/compiler.py`) | 위키 모드·그래프·롤백 | — |
| 조사형 대화 | 읽기 도구 텍스트 JSON 루프, 걸음 상한 3/6/10 (`assistant/runner.py`) | ReAct 에이전트 + 샌드박스 | **계획 → 하위 에이전트 병렬 → 리포트**, 컨텍스트 압축·목표·증거 기반 결정 |
| 스킬 | 기능 센터 — SKILL.md 가져오기/내보내기·버전 (`assistant/skills.py`) | ClawHub/Git/ZIP 스킬 + 샌드박스 | 스킬·Claude Code 연동 |
| 정기 리포트 | 운영 점검 리포트 cron (`llm_ops/report.py`) | — | 예약 작업 |
| 권한 | 테넌트·클러스터 권한·관리자 전용 cmd 줄 | 자체 RBAC (PEP 와 별개) | 사실상 단일 관리자 |
| 쓰기 | **없음**(`_assert_read_only`) | 샌드박스 실행 가능 | 셸·파일 쓰기 기본 |

→ PEP 에 **비어 있는 칸**은 두 개뿐이다: (1) 바이너리 문서 파싱·지식 그래프, (2) 다단계 계획형 조사. 나머지는 이미 있고 PEP 의 권한 모델에 묶여 있다.

---

## 3. 적용 방식 후보

### 3.1 WeKnora

| 안 | 내용 | 판단 |
|---|---|---|
| W-A 대체 | LLM 위키·RAG 를 걷어내고 WeKnora 를 지식 엔진으로 | **비권장** — 위키 승인 흐름·인용 딥링크(`route`)·테넌트 범위·백업 서비스가 전부 다시 만들어져야 함. 사용자·권한이 두 벌 |
| **W-B 사이드카** | WeKnora 를 내부 서비스로 띄우고 PEP 가 **API 로만** 호출. ① 업로드 바이너리 문서 → WeKnora 파싱 → 결과 텍스트를 PEP 청크로 저장 ② (선택) RAG 검색에 WeKnora 결과를 세 번째 후보로 RRF 합성. UI 는 PEP 것만 | **권고(PoC 조건부)** — 끄면 지금과 같고(fail-safe), 화면·권한은 PEP 가 유지 |
| W-C 패턴만 | 파서 라이브러리만 파이썬으로 따로 도입(예: Office/PDF 파서), WeKnora 자체는 안 씀 | 대안 — 이미지 1개 유지가 최우선이면 이쪽. 지식 그래프는 포기 |

### 3.2 DeerFlow

| 안 | 내용 | 판단 |
|---|---|---|
| D-A 대체 | 어시스턴트 백엔드를 DeerFlow 로 교체 | **비권장** — 읽기 전용 보장 불가, Python 3.12 vs PEP 3.11, LangGraph 의존 대량 추가, 권한 위임(`cluster_access`) 재구현 |
| D-B 사이드카 | "심층 조사" 만 DeerFlow 에 위임, PEP 읽기 도구를 MCP 로 노출 | 비권장 — 샌드박스·셸 도구를 끈 채 운영해야 하고, 끈 DeerFlow 는 이득이 작다. 감사(`command_trace`) 경로가 PEP 밖으로 샌다 |
| **D-C 패턴 이식** | `assistant/runner.py` 에 **계획 단계 + 하위 조사 병렬 + 리포트 합성 + 문맥 압축**을 직접 구현. 도구는 기존 읽기 레지스트리 그대로 | **권고** — 의존 추가 0, 읽기 전용·감사·권한 유지 |

---

## 4. 영향도 (권고안 W-B + D-C 기준)

| 영역 | W-B (WeKnora 사이드카) | D-C (DeerFlow 패턴) |
|---|---|---|
| Backend | 새 어댑터 `services/llm_wiki/parsers/weknora.py`(fail-safe, offline dict), `sources.py` 업로드 확장자 확장(파서 켜졌을 때만), `rag_service.py` 에 선택 후보 1개 | `assistant/runner.py` 단계 구조 변경(plan → sub-investigations → synthesize), `assistant/context.py` 압축, 새 기능 effort `deep` |
| DB | `llm_wiki_documents` 에 `parser`·`source_mime` 컬럼(`_safe_add_column`). 원본 파일은 저장 안 함(텍스트만) | `agent_messages.steps` 에 계획·하위 조사 구조 추가(JSONB, 스키마 변경 없음) |
| 설정 | AppSetting `llm_wiki.parser` (엔진 builtin\|weknora, URL, 허용 형식, 타임아웃) — UI-First | AppSetting `assistant.limits` 에 deep 상한(하위 조사 수·총 걸음·시간) |
| Frontend | LLM 위키 소스 시트 「형식」 열, 업로드 허용 형식, 설정 ▸ AI·LLM 「문서 파서」 블록 | 어시스턴트 「심층 조사」 기능 — 계획 시트(승인/수정) → 조사 과정 시트 하위 행 → 리포트 |
| 배포 | Helm/Kustomize 에 선택 컴포넌트(`weknora.enabled=false` 기본), **폐쇄망 반입 이미지 +N개**(본체·파서·저장소 — PoC 에서 확정) | 없음 |
| 보안 | WeKnora 에 PEP 전용 API 키, 네트워크 정책으로 PEP backend 에서만 접근. WeKnora 의 에이전트·샌드박스·브라우저 기능은 **끈다** | 쓰기 동사 없음 유지, 하위 조사도 같은 `_assert_read_only` 레지스트리 |
| 백업 | WeKnora 측 데이터는 PEP 백업 밖 — 파싱 결과 텍스트는 PEP 쪽에 있으므로 재파싱 없이 복구 가능 | 영향 없음 |
| 테넌트 | 위키는 전사 공유(현행과 동일). WeKnora 쪽 워크스페이스 1개만 사용 | 기존 대화·프로젝트 범위 그대로 |
| 문서·CI | `docs/SCREENS.md`(`/llm-wiki`·`/assistant`), `CODE_MAP.md`, `docs/ENVIRONMENT.md`(값을 Settings 로 두면 불필요), CHANGELOG | `docs/SCREENS.md`, CHANGELOG, 어시스턴트 설계 문서 §갱신 |

---

## 5. 장단점

### 5.1 WeKnora

| 장점 | 단점 |
|---|---|
| PDF·Word·Excel·이미지 등 **운영 문서 원본을 그대로** 위키 소스로 (현재 MD 변환 수작업) | Go 서비스 + 파서 + 저장소 — **운영 대상·반입 이미지 증가**, 버전 추적(0.x, 변화 빠름) |
| 지식 그래프·하이브리드 검색으로 명칭·관계 질의 보강 | 권한·사용자 모델이 PEP 와 별개 — UI 를 노출하면 이중 권한, 숨기면 기능 일부만 씀 |
| Ollama 지원 → 폐쇄망 모델 그대로 | 임베딩 공간이 두 개(PEP pgvector · WeKnora) — 순위 합성 품질은 PoC 로 검증 필요 |
| MIT, 내장 MCP 서버 — 나중에 어시스턴트 도구로도 연결 가능 | 중국 클라우드·메신저 연동이 기본 구성에 섞여 있어 폐쇄망용 최소 구성 정리 필요 |

### 5.2 DeerFlow (패턴 이식 기준)

| 장점 | 단점 |
|---|---|
| "원인 조사해줘" 류 질문을 **계획 → 병렬 조사 → 근거 리포트**로 — AI 진단·운영 점검 리포트 품질 향상 | 직접 구현 비용(런타임 도입보다 큼). 하위 조사 병렬은 LLM 호출 수 ×N → 폐쇄망 GPU 부담 |
| 의존 추가 없음, 읽기 전용·감사·권한 그대로 | 폐쇄망 모델(7B 급)은 계획 품질이 낮을 수 있음 — `deep` 은 모델 조건부 기능이 됨 |
| 계획 승인 단계 = 사람이 조사 범위를 고정 → 예측 가능 | DeerFlow 의 샌드박스·코드 실행형 능력(데이터 가공·차트)은 얻지 못함 — 의도된 손실 |

---

## 6. 계획

| 단계 | 기간(추정) | 내용 | 완료 기준 |
|---|---|---|---|
| **P0 PoC** | 1주 | WeKnora 를 kind 옆 compose 로 기동, 운영 문서 표본 30개(PDF·DOCX·XLSX) 파싱 품질 비교(표·코드 블록·한글). 반입 이미지 목록·크기, 저장소 구성, 파싱 API 형태 확인. 에이전트·샌드박스 끄기 가능 여부 확인 | 파싱 품질 표 + 이미지 목록 → §7 결정 1·2 |
| P1 파서 연동 | 1~2주 | AppSetting `llm_wiki.parser` + 어댑터 + 업로드 형식 확장 + 소스 시트 「형식」 열. 파서 장애 시 해당 파일만 `skipped` 사유 기록·토스트 | 끄면 현행과 동일, pytest 어댑터 fail-safe 테스트 |
| P2 심층 조사 | 2주 | 어시스턴트 `deep` effort: 계획 JSON(질문 분해 ≤5) → 사용자 승인 → 하위 조사(기존 루프 재사용, 각 ≤6걸음, 동시 2) → 합성·인용. 조사 과정 시트에 하위 행 | 읽기 전용 테스트 통과, 상한 초과 시 중단 사유 토스트 |
| P3 선택 | 결정 후 | WeKnora 검색 결과를 RRF 세 번째 후보로 / 지식 그래프 / AI 진단·운영 리포트에 심층 조사 재사용 | 검색 평가셋(질문 50개) 적중률 비교 |

롤백: P1·P3 은 설정 끄기, P2 는 기능 `deep` 비활성 — 모두 재배포 없이.

---

## 7. 결정 필요

1. WeKnora **P0 PoC 진행** 여부 (안 하면 W-C: 파이썬 파서 라이브러리만 도입 검토).
2. 폐쇄망 반입 이미지 증가 허용 범위 (본체만 / 그래프 Neo4j 까지).
3. WeKnora 웹 UI 를 **운영자에게 노출하지 않는다**(PEP 화면만) — 동의 여부.
4. 심층 조사의 **계획 승인 단계** 필수 여부 (필수면 느리지만 예측 가능).
5. 심층 조사를 폐쇄망 모델에서도 켤지, 모델 조건(문맥 길이·tool calling) 미달 시 숨길지.

---

## 8. 목업 (`preview/mockups.html`)

| 화면 | 보여 주는 것 |
|---|---|
| ① LLM 위키 — 소스 | 소스 시트에 「형식」 열, 업로드 허용 형식 확장, 파서 엔진 표시(내장 / WeKnora) |
| ② 설정 ▸ AI·LLM — 문서 파서 | 엔진 선택·주소·허용 형식·연결 확인 — 키=값 블록 1장 |
| ③ 어시스턴트 — 심층 조사 | 계획 시트(승인 전) → 조사 과정 시트의 하위 조사 행 → 인용 달린 리포트 |

디자인 규칙: Manager 클래식 토큰, 카드 대신 시트, 설명은 hover(ⓘ), 실행 로그 패널 없음(오류는 토스트 예시만).
