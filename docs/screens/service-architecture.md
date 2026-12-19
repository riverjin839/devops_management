# 서비스 아키텍처 (`/service-architecture`, `/service-architecture/:clusterId`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-10-15 (D-136) → 2026-12-14 D-261 로 대체**: 동기화·정리 동기화·AI 재생성은 결과만 보이고 partial 경고·failed 오류는 토스트로 알린다.

- **파일**: `frontend/src/pages/ServiceArchitecturePage.tsx` (+ `components/serviceArch/{ArchDocCanvas,ArchDocListView,ArchScheduleDialog,ManualNodeDialog,ManualEdgeDialog,NodeDetailPanel,LlmSummaryPanel,exportDiagram}.tsx`)
- **목적 / UX**: Settings 에 등록된 서비스 모듈(`LakeService` — cluster+namespace) 단위로 K8s 리소스를 자동 탐색해 **아키텍처 다이어그램/서비스 플로우 도식을 영속 문서로 생성·현행화**하고, 자동화가 부족한 부분(외부 DB/API 연계, 주석, 배치)은 사용자가 수동 편집한다. LLM(Ollama) 이 있으면 아키텍처 요약·컴포넌트 역할·플로우 스텝을 자동 서술한다(없어도 완전 동작).
- **UI 구성**:
  - `ClusterSidebar`(`iconOnly` 단일선택, 선택은 경로 `/service-architecture/:clusterId` — `useClusterRouteParam`) + 좌측 "서비스 모듈" 목록 패널(sync 상태 dot + 드리프트 Δ 배지). 모듈·뷰는 URL `?module=`·`?view=`.
  - 툴바: [아키텍처|서비스 플로우] 뷰 탭, 캔버스/"목록 보기" 토글(선택은 localStorage), 마지막 현행화 시각/드리프트 배지, 편집 모드, 수동 노드 추가, PNG/SVG 내보내기, 정리 동기화(prune — 제거 예정 stale 노드 수 확인 창), 동기화, "현행화 주기"(`ArchScheduleDialog` — 조회는 누구나, 편집은 admin).
  - 캔버스: `ArchDocCanvas`(커스텀 SVG, pan/zoom/드래그, 줌 컨트롤은 HTML 버튼, 휠은 non-passive 리스너) — 노드 배치는 뷰별로 **DB 영속**(800ms 디바운스 bulk PATCH, 대기분은 서비스별로 보관해 모듈 전환·언마운트 때 flush), stale(사라진) 노드는 점선 ghost("사라진 노드"), 수동 노드는 오렌지 점선. 플로우 뷰는 실트래픽 엣지 + LLM flow_steps 순번 뱃지.
  - 목록 보기: `ArchDocListView` — 노드·연결 표(키보드로 노드 선택 → 주석·수동 연결).
  - 선택 노드 `NodeDetailPanel`(AI 역할, 주석 편집 — 저장 안 한 주석은 노드 전환 전 확인, 수동 연결 목록, 수동 노드 수정/삭제 — 삭제는 `ConfirmDialog`("연결 n개도 함께 삭제")), 하단 `LlmSummaryPanel`(요약 — 사용자 수정본 우선(중립색 배지), 재생성 버튼, 오프라인/호출 실패 사유 `llm_error` 표시).
  - 편집 모드에서 노드 2개 클릭 → `ManualEdgeDialog` 로 수동 연결(유형/뷰/순서/라벨).
- **Frontend**: `useArchDocs`(`enabled: !!clusterId`)/`useArchDoc`/`useSyncArchDoc`/`useRegenerateLlm`/`usePatchArchDoc`/`useUpdateArchLayout`(서비스별 디바운스 배치 저장 + flush, 실패 토스트)/수동 노드·엣지 mutations/`useArchDocSchedule`·`useSetArchDocSchedule` (`frontend/src/hooks/useArchDoc.ts`, `architectureDocsApi` 래핑); `useClusters`, `useClusterRouteParam`, `useUrlParam('module'|'view')`. 쓰기 버튼(동기화·정리·재생성·수동 노드/엣지·주석)은 `useCanOperate(clusterId)` 비활성 + 사유, 모듈·문서 조회 실패는 `ErrorState`.
- **Backend**: `GET /api/v1/architecture-docs?cluster_id=`(모듈별 요약 — `cluster_id` 생략은 admin 만, 그 외 422), `GET/PATCH /api/v1/architecture-docs/{service_id}`(GET 은 문서 행을 만들지 않는다 — 없으면 `has_doc=false` 빈 응답), `POST .../sync?prune=`, `POST .../llm-regenerate`, `PATCH .../layout`(문서 노드가 아닌 id 는 버림), `POST/PATCH/DELETE .../manual-nodes|manual-edges`, `GET .../audit`, `GET/PUT /api/v1/architecture-docs/schedule`(PUT 은 admin + 감사 `arch_doc.schedule.update`) — 권한은 `_visible_service`(서비스의 클러스터 기준: 조회 read, 쓰기 operator + operate). LLM 호출(수동·Celery `generate_arch_doc_llm`)은 클러스터 소유 테넌트 라우팅 컨텍스트에서 돈다. `llm_status` = none·pending·ok·offline·error(사유 `llm_error`)·failed(노드 없음), 10분 넘은 pending 은 조회 시 error 로 복구. 테스트 `test_architecture_docs_round15.py`. 라우터 `backend/app/routers/architecture_docs.py`, 서비스 `backend/app/services/architecture_doc_service.py`(기존 `collect_topology`/`build_traffic` 재사용), 모델 `backend/app/models/service_arch_doc.py`(`ServiceArchDoc`, `ServiceArchManualNode`, `ServiceArchManualEdge`).
- **핵심 기능**:
  - 자동 탐색 그래프를 아키텍처 수준으로 단순화(pods collapse, ConfigMap/Secret 제거) 후 문서로 영속화 — 요청마다 재계산하지 않음.
  - **현행화(sync)**: 수동 "동기화" + Celery 주기(cron 은 `GET/PUT .../schedule`, beat `arch-doc-sync-dispatcher`) — 수동 편집(노드/엣지/배치/주석/요약)은 절대 덮어쓰지 않고, 사라진 리소스는 stale 마킹 후 drift 로 보고, `TopologyAuditLog`(entity_type=arch_doc) 에 이력 기록.
  - LLM enrichment 는 fail-safe — Ollama 오프라인이나 호출 실패면 상태·사유만 표기하고 기존 콘텐츠 보존.
- **15차 감사(2026-10-22, D-194·D-203~D-207·D-213~D-215)**: 라우터 전체에 테넌트·역할 판정이 들어갔다. 배치 대기분 유실·다른 모듈 기록을 막았다. 삭제·정리는 확인을 거친다. LLM 실패 사유를 구분한다. "목록 보기"·URL 상태를 넣고 한국어 라벨로 바꿨다. 탭을 닫을 때 배치 대기분을 보내는 `keepalive` 전송은 아직 없다(후속).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
