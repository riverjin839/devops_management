# 문서 색인 (docs)

PEP 문서 모음. 루트의 [README](../README.md) · [CHANGELOG](../CHANGELOG.md)(1.99.0 이전은 [changelog/archive-v1.0-1.99.md](changelog/archive-v1.0-1.99.md)) ·
[CONTRIBUTING](../CONTRIBUTING.md) · [SECURITY](../SECURITY.md) 도 함께 참고.

## 운영 / 사용
- [MAC_LOCAL_TEST_GUIDE.md](MAC_LOCAL_TEST_GUIDE.md) — Apple Silicon Mac 로컬 테스트(kind+Vagrant 클러스터 2대 + PEP 기동)
- [WIN_LOCAL_TEST_GUIDE.md](WIN_LOCAL_TEST_GUIDE.md) — Windows 로컬 테스트(VirtualBox + AlmaLinux kubeadm VM **2 클러스터** = 폐쇄망 동일 SSH/서버정보 + 멀티클러스터)
- [DEPLOY_GUIDE.md](DEPLOY_GUIDE.md) — 로컬(Docker Compose)·3단계 배포(kind / 폐쇄망 / 프로덕션) + 배포·실험 환경 지도(`labs/` · `scripts/deploy|lab`)
- [airgap-dev-guide/index.html](airgap-dev-guide/index.html) — **폐쇄망 개발 가이드**(HTML): 사내 코드를 코어와 분리하는 구조, 반입·유출 차단, API 개발, K8S 재배포, 소스를 파일로 복사해 반입하고 외부 릴리스를 병합하는 절차. 전체 API 목록 [`api-reference.html`](airgap-dev-guide/api-reference.html)(생성기 `build_api_reference.py`), 복사해 쓰는 파일 `kit/`
- [NODE_AGENT_GUIDE.md](NODE_AGENT_GUIDE.md) — **노드 에이전트 설치 가이드**: 수신 토큰(`NODE_PARAM_INGEST_TOKEN`) 만들기·확인, 설치 방식별 이름, 매니페스트에서 고칠 값, 401·503·404 조치
- [ENVIRONMENT.md](ENVIRONMENT.md) — **환경변수 전수 레퍼런스**(`config.py` Settings 기준, 기본값·설명)
- [BACKEND_REFERENCE.md](BACKEND_REFERENCE.md) — 백엔드 레퍼런스: Celery Beat 표(전수, CI 검사 대상)·헬스 체크 로직·PromQL 카드·도메인별 모델 지도 (루트·`backend/CLAUDE.md` 에서 이동)
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — 이 환경 고유의 함정(Compose kubeconfig, PromQL offline) (루트 CLAUDE.md 에서 이동)
- [AIRGAP_LLM_NEXUS.md](AIRGAP_LLM_NEXUS.md) — 폐쇄망 LLM(Ollama) 모델 수급(Nexus/오프라인)
- [LLM_CHATBOT_SETUP.md](LLM_CHATBOT_SETUP.md) — Ollama 챗봇 연동 트러블슈팅 + K8s 운영 전용 모델(`pep-k8s-ops`)·챗봇 셋팅 가이드 (구성도 `diagrams/llm-chatbot-flow.drawio`)
- [AIRGAP_LLM_ARCHITECTURE.md](AIRGAP_LLM_ARCHITECTURE.md) — 폐쇄망 LLM 아키텍처 상세(내부 모델 서빙, K8s 로그 자동 분석·조치 가이드, PEP 지식 RAG)
- [LLM_AGENT_K8S_OPS.md](LLM_AGENT_K8S_OPS.md) — LLM 에이전트로 K8s 운영하기: GPU 서빙 모델(`ai-serving`) 연결, 용도별 라우팅, 자동화 단계(L0 분석 → L3 제한 자동 실행), 런북 승인·RBAC·보안 체크리스트
- [MCP_GUIDE.md](MCP_GUIDE.md) — **MCP 가이드**: 로컬 LLM·AI 클라이언트로 PEP 의 점검·모니터링·대응·작업 도구를 쓰는 방법, 도구 목록, 권한, `pep_mcp.py` 사용법
- [ADMIN_MANUAL.md](ADMIN_MANUAL.md) — 관리자 매뉴얼
- [BACKUP_RESTORE_GUIDE.md](BACKUP_RESTORE_GUIDE.md) — 데이터 백업·복구(JSON export/import, merge/replace)
- [DEEP_CHECKER_GUIDE.md](DEEP_CHECKER_GUIDE.md) — K8S 인스펙터 내장 점검(Python 체커) 구조·목록·SSH 스냅샷 경로
- [manuals/K8S_INSPECTOR_MANUAL.pdf](manuals/K8S_INSPECTOR_MANUAL.pdf) — **K8S 인스펙터 사용 매뉴얼(PDF, 화면 캡처 중심)**: 로그인 → DevOps Manager ▸ 라이프사이클 → 클러스터 ▸ K8S 인스펙터, 점검 종류·항목 선택, 실행 로그, 결과 읽기, 수동 확인, 단계 전환 게이트, 이력, 사용자 정의 점검 종류, 권한, 문제 해결
- [K8S_ALLOCATION_GUIDE.md](K8S_ALLOCATION_GUIDE.md) — **K8S 자원 관리 운영 매뉴얼**(`/k8s-allocation`): 노드/NS 용량 계획 화면 + 효율화 탭 사용법(추천 적용/롤백, NS 정책 opt-in, ResourceQuota 탄력, 오퍼레이터 CR 어댑터), 트러블슈팅
- [OBSERVABILITY_7LAYER_PLAN.md](OBSERVABILITY_7LAYER_PLAN.md) — **7계층 관측 검토 계획**(목표·완료 기준·금지선, 1차 계층 시트 → 2차 서비스 매트릭스 → 3차 원인 화면 연결)
- [OBSERVABILITY_GUIDE.md](OBSERVABILITY_GUIDE.md) — **관측 스택 대시보드 · 인시던트 알람 수신**(Alertmanager receiver 설정, pull/push 수집 모드, 알림 라우팅·중복 억제, 모듈 확장법)
- [K8S_OPS_CHECKLIST.md](K8S_OPS_CHECKLIST.md) — K8s 운영 점검 체크리스트
- [LONGHORN_V2_VSAN_TROUBLESHOOTING.md](LONGHORN_V2_VSAN_TROUBLESHOOTING.md) — **Longhorn V2(SPDK) on vSAN VM `nvme` I/O 에러·행 걸림 원인 분석/해결 가이드**(I/O 경로·장애 전파·판별 플로우 Mermaid 다이어그램, 진단 명령, 복구·재발 방지·아키텍처 대안)
- [K8S_APISERVER_PROTECTION.md](K8S_APISERVER_PROTECTION.md) — **대상 K8s apiserver 보호**(PEP 쪽 클라이언트 풀·동시 호출 상한·목록 캐시·RV=0·페이지 조회·지터 + 대상 클러스터 APF FlowSchema 적용법)
- [PROJECT_FLOW_GUIDE.md](PROJECT_FLOW_GUIDE.md) — 요청/작업 흐름
- [JIRA_기능정리.md](JIRA_기능정리.md) — Jira 연동 기능 정리(Excel 가져오기, 양방향 반영)

## 화면 / 설계 레퍼런스
- [DECISIONS.md](DECISIONS.md) — **결정 대장**(D-번호별 현행 여부 — 유효·대체됨→D-xxx·확인 필요, 결정일, 원천 문서 위치). 문서끼리 결정이 다르면 이 표가 원천
- [SCREENS.md](SCREENS.md) — **화면 단위 명세서 색인**(전 라우트의 UX/UI/Frontend/Backend/핵심 기능 — 화면 1개 = 파일 1개로 [`screens/`](screens/shell.md) 에, 화면별 개선 요청 기록용)
- [KNOWLEDGE_BASE_DESIGN.md](KNOWLEDGE_BASE_DESIGN.md) — 지식 베이스 설계
- [dc-inventory/DESIGN.md](dc-inventory/DESIGN.md) — **DC 인벤토리 설계·결정·2단계 구현 메모**: 랙·장비·케이블·IPAM 데이터 모델, 서버 단일 원본 통합(`dc_devices`), API·화면·단계별 계획·열린 질문
- [design/](design/ROADMAP.md) — **디자인 운영 아카이브**(루트 `DESIGN.md` 에서 분리): 감사 라운드 원문 [`audits/R4-01~16.md`](design/audits/) · 1회차 [`audits/BASELINE.md`](design/audits/BASELINE.md) · 점검 이력 [`audits/LOG.md`](design/audits/LOG.md) · 고도화 로드맵 [`ROADMAP.md`](design/ROADMAP.md). 열린 백로그·현행 지표는 루트 `DESIGN.md`

## 릴리스 / 프로세스
- [branch-tag-strategy.md](branch-tag-strategy.md) — 브랜치·태그·릴리스(SemVer, trunk)
- [reports/ai-dev-report.html](reports/ai-dev-report.html) — **AI 개발 리포트**(HTML, 매월 자동 갱신 — `scripts/report/`, `.github/workflows/ai-dev-report.yml`). 2026-10 PPT 판은 git 에 두지 않는다 — `node docs/reports/build_ai_dev_report.js` 로 생성(pptxgenjs)
- [reports/ai-dev-report-script.md](reports/ai-dev-report-script.md) — AI 개발 리포트 **팀 발표 구두 스크립트**(발표 모드 43장 순서, 슬라이드별 멘트·시간 배분·예상 Q&A)
- [reports/node-metrics-report.pptx](reports/node-metrics-report.pptx) — **LAKE K8S 노드 운영 관리**(PPT 18장, v2.11.0 기준·부하 시험 v2.16.1 다음 릴리스): 수집 항목·동작 방식·CM 비교·상태 판정과 알림, 노드 수별 부하(100~1,000대), 메트릭 사용법(보기·추가·기준·알림·차트). 화면은 시험용 데이터
- [reports/k8s-operations-report.pptx](reports/k8s-operations-report.pptx) — **K8S 운영 고도화 통합 보고서**(PPT 18장): 일상점검은 K8S 인스펙터(항목 → 그룹 → 노드 수행 → 결과), 모니터링은 K8S METRIC AGENT(15~60초 수집 → 판정 → 알림), 두 도구를 잇는 운영 흐름과 주기표, 지금 되는 것과 다음에 만들 것(예약 실행·보고서 발송). 화면은 시험용 클러스터
- [reports/k8s-inspector-day3-report.pptx](reports/k8s-inspector-day3-report.pptx) — **K8S 인스펙터 기능 설명**(PPT 22장, 고객 설명용, DAY3 고도화 단계 기준, v2.18.0 다음 릴리스 화면): 사용법 여섯 단계, 내부 구조 해부도(구성·실행 흐름·판정)와 조회 전용 장치, 탭 7개의 뜻과 사용법, 시작 순서. 화면은 시험용 클러스터
- [reports/k8s-ops-advancement/](reports/k8s-ops-advancement/k8s-ops-advancement.html) — **K8S 운영 고도화 보고서**(Confluence 형식, v2.32.0 다음 릴리스): 점검·모니터링·대응·작업별 가능 여부, 안 되는 것의 설계 6개, MCP 사용법. `*.confluence.xml` 은 소스 편집기용, `.html` 은 복사·보기용, `k8s-ops-item-group-sheet.xlsx` 는 점검 항목·그룹·지표 시트. 화면은 시험용 환경, 「설계안」 그림은 아직 없는 화면
- [reports/metric/node-metrics-checklist.xlsx](reports/metric/node-metrics-checklist.xlsx) — **노드 메트릭 점검 항목**(엑셀, v2.14.1 코드 기본값 기준): 전체 100개, 경고·위험 기준 17개, 노드 상태 판정 규칙, 읽기 명령

## 아키텍처 / 로드맵
- [REFERENCE_PROJECTS.md](REFERENCE_PROJECTS.md) — 문서·에디터·협업 기능 벤치마킹 기준 오픈소스(AppFlowy·AFFiNE) (루트 CLAUDE.md 에서 이동)
- [openlens-architecture-roadmap.md](openlens-architecture-roadmap.md) — 범용 K8s 관리 + 300노드 실시간 로드맵(P0~P5)
- [collab-tooling-borrow-report.md](collab-tooling-borrow-report.md) — AFFiNE/AppFlowy 차용 분석
- [03-analysis/check-matrix-commercial-review.md](03-analysis/check-matrix-commercial-review.md) — **점검 매트릭스 상용화 전면 재검토(2026-10)**: 상용화 불가 판정 원인(테넌트 격리·값 유실·실행 피드백·스케줄러·직관성) 감사와 조치, 잔여 백로그, 재검증 체크리스트
- [03-analysis/ai-look-audit-2026-10.md](03-analysis/ai-look-audit-2026-10.md) — **AI 개발티 조합 수준 감사(2026-10)**: 페이지 헤더 템플릿·KPI 타일 복붙·정상 과잉 채색·무지개 팔레트·카드 남용·밀도·빈 상태·이모지·용어 전수 증거(file:line), 화면별 매트릭스, D-117~D-134 백로그, DESIGN_SYSTEM §12.12 조합 규칙 근거, 재집계 명령·재검증 체크리스트
- [03-analysis/ai-look-audit-2026-12.html](03-analysis/ai-look-audit-2026-12.html) — **AI 템플릿 티 재감사(2026-12)**: §12.12 이후 남은 7개 패턴(모달 아이콘 타일·측면 강조선·큰 숫자 카드·템플릿 이모지·AI 반짝이·굵은 제목·hover 전용 버튼) file:line 과 변경 전후 목업, UI/UX 스킬 코드 결함(S1~S5), 백로그 등재안 D-248~D-255
- [03-analysis/audit-2026-12.md](03-analysis/audit-2026-12.md) — **바이브코딩 구조 진단(2026-12)**: AI 작업용 문서 비대·원천 충돌(C-1~C-5)·디자인 스킬 중복·디자인 준수 지표·k8s 배포 위생 진단과 main 기준 검증 결과(§6 — 보정·누락 발견, airgap 배포 경로·DEBUG 가드 우회), 확정 실행 계획·사용자 확인 질문
- [03-analysis/backend-language-migration-review.md](03-analysis/backend-language-migration-review.md) — **백엔드 언어 변경(Python→TypeScript) 검토**: 무응답 원인(스레드풀 고갈)·타입 게이트 부재 실측, 권고 = 변경하지 않음
- [03-analysis/v2-reset-2026-12.md](03-analysis/v2-reset-2026-12.md) — **v2 전환 전 전체 진단(2026-12)**: 의도·실측 규모(라우트 127·엔드포인트 982·점검 모델 15)·의심할 사안 순위·선택지·단순화 목표·기본 점검 결과
- [03-analysis/personalization-review.md](03-analysis/personalization-review.md) — **개인화 설정 상용화 검토**: 배포 후 사이드바 설치 목록 초기화 버그 원인(전역 sentinel + 운영 DB pytest)·수정, 남은 P1/P2 과제
- [03-analysis/k8s-allocation-audit-2026-07.md](03-analysis/k8s-allocation-audit-2026-07.md) — K8S 자원 관리 화면 감사(2026-07)
- [03-analysis/knowledge-services-coherence.analysis.md](03-analysis/knowledge-services-coherence.analysis.md) — 지식 서비스(가이드·노트·온톨로지) 일관성 분석
- [03-analysis/work-status-audit.md](03-analysis/work-status-audit.md) — 업무 현황 화면 감사
- [architecture.drawio](architecture.drawio) — 아키텍처 다이어그램 소스
- [observability-agentic-architecture.drawio](observability-agentic-architecture.drawio) — 관측/에이전틱 아키텍처 다이어그램 소스

## 설계/기획 (내부)
- `02-design/`, `03-analysis/` — 기능별 설계/분석. 큰 기능은 `02-design/<기능>/intent.md`(무엇을 왜)를 설계보다 먼저 쓴다 — 스킬 `capture-intent`
  - [02-design/nic-apply.md](02-design/nic-apply.md) — **NIC 적용(2차) 설계**: ring buffer·채널·offload·본딩 해시/LACP rate/miimon 을 서비스 구성 9번째 서비스 `nic` 으로 버전 관리·드리프트, **SSH 현재 값 수집(에이전트는 선택)**, SSH 적용(하위 인터페이스 순차·LACP 재집계 확인·데드맨 원복)·NetworkManager 영구 기록, 500노드 동시 상한. 2-a(설정 버전·드리프트·SSH 수집)·2-b(적용) 구현
  - [02-design/cluster-build/README.md](02-design/cluster-build/README.md) — **K8S 구축 관리**(D-345~D-349, Kubespray · GitOps · 설치 전용 Job): 브랜치별 구성, 설치 전후 K8S 인스펙터 점검, 노드 추가·업그레이드·삭제, 시험 결과 — 요청은 [`intent.md`](02-design/cluster-build/intent.md)
  - [02-design/load-test/README.md](02-design/load-test/README.md) — **K8S 부하 테스트**(D-360~D-365, fio · iperf3 · etcdctl · kubestr · kube-burner 실행, 한 번에 테스트, 합격 기준 관리, AI 분석, 보고서, 시험 결과) — 요청은 [`intent.md`](02-design/load-test/intent.md) · 진입·구축 후 안내·버전별 기준 [`entry.md`](02-design/load-test/entry.md)
  - [02-design/gitlab-sync/README.md](02-design/gitlab-sync/README.md) — **GitLab 동기화**(D-321): 노드 메트릭 정의·인스펙터 항목·그룹·정기 실행을 클러스터별 브랜치로 관리 — 클러스터별 값 저장, 3방향 비교 → MR → 가져오기 → 버전 롤백, 안전장치, 시험한 것과 못 한 것
  - [02-design/nic-bond-filter/README.md](02-design/nic-bond-filter/README.md) — **NIC 상태 본딩(bond0/bond1) 필터** 설계 메모: 인터페이스 표를 본딩 + 하위 + VLAN 단위로 좁히기, 표현 안 A/B, 실제 구현 시 변경 지점(목업만)
  - [02-design/devops-ai-assistant/README.md](02-design/devops-ai-assistant/README.md) — **DEVOPS AI ASSISTANT 설계**(상단 화면 검색 → 어시스턴트 아이콘, `/assistant` 사이드바: 새 대화·채팅·기능 센터·프로젝트, Claude 도구 호출 루프 + 읽기 전용 K8S/PEP 도구, 기능 센터 스킬 목록·생성·편집기(SKILL.md 호환·버전), 업무 관리 → LLM Wiki ingest/query/lint) (설계만)
  - [02-design/chat-output/README.md](02-design/chat-output/README.md) — **채팅 출력 개선**: 어시스턴트 답 서식·스트리밍·스크롤 가이드와 현재/개선 목업(검토용)
  - [02-design/unified-docs/README.md](02-design/unified-docs/README.md) — **통합 문서 계획**(상단바 앱 기능 제거 → 우측 챗봇 아이콘 단일 진입점 — 구현. 문서함·열람·묻기는 `/documents` 로 옮겨 구현(documents-hub), `docs_search` 도구·근거 문서 인용은 남음)
  - [02-design/documents-hub/README.md](02-design/documents-hub/README.md) — **DOCUMENTS 고도화 아키텍처·계획**(`/documents` 문서 허브: 서비스×유형 매트릭스·문서 10종 한 시트, 자동 정리(작업 이력·장애 대응·운영 작업·SOP·오래됨) → 변경 제안 승인, LLM 위키 내장 소스 `pep_docs` 한 색인, MCP 서버/클라이언트, Jira 연결·이슈 만들기, Confluence 게시 매핑, 협업 상태 흐름, 결정 필요 8건) (설계만)
  - [02-design/weknora-deerflow/README.md](02-design/weknora-deerflow/README.md) — **WeKnora · DeerFlow 적용 검토**: PEP LLM 위키·RAG·어시스턴트와의 대응, 적용 방식 후보(대체/사이드카/패턴 이식), 영향도·장단점·단계 계획(권고: WeKnora = 선택형 문서 파서 사이드카 PoC, DeerFlow = 심층 조사 패턴만 이식), 결정 필요 5건 (계획만)
  - [02-design/spreadsheet/PLAN.md](02-design/spreadsheet/PLAN.md) — **시트(Excel 호환 문서) 계획 초안**: `/sheets` 목록·Excel 배치 편집기·xlsx 가져오기(호환 보고서 · 오류는 토스트, 실행 로그 화면 없음), xlsx 왕복 호환(백엔드 openpyxl I/O · 브라우저 수식 계산 · 미지원 파트 보관/복원), 데이터 모델·API·디자인 규칙 충돌·결정 사항 (계획만)
  - [02-design/k8s-efficiency-automation.md](02-design/k8s-efficiency-automation.md) — K8S 자원 효율화 자동화(request 축소 추천·적용/롤백·NS 정책·Quota 탄력·CR 어댑터) 설계와 안전장치
  - [02-design/ops-control-plane/ops-control-plane-proposal.md](02-design/ops-control-plane/ops-control-plane-proposal.md) — **운영 관리 평면 고도화 제안**(Cloudera Manager 설계 원리 적용): 기준 설정 계층·편차 판정, 컴포넌트 Health·수집 생존 신호, 통합 이벤트·유지보수 모드. 그림 원본 `drawio/`(생성기 `_src/build_figures.py`)
  - [02-design/cdp-ds-hosts/cdp-ds-hosts-architecture.md](02-design/cdp-ds-hosts/cdp-ds-hosts-architecture.md) — **Cloudera Data Services 1.5.4 호스트 아키텍처**(ECS·OpenShift 호스트 역할·사양·OS·스토리지·포트·DNS 원문 정리)와 K8S 인스펙터·노드 에이전트 비교 검토(빠진 CDP 검사 21개 구현)
- 완료된 기능의 옛 계획·설계·리포트(`archive/`·`superpowers/`·`01-plan/`, 2026-05)는 정리했다 — 필요하면 git 이력에서 꺼내 본다.

> 참고: AI 어시스턴트 컨텍스트는 루트 [CLAUDE.md](../CLAUDE.md), 재사용 작업 절차는
> [`.claude/skills/`](../.claude/skills/) 에 있다.
