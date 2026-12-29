# 클러스터 관리 (`/cluster-manage`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-22] 지역은 고르는 값(D-305)** — 표의 지역 칸과 등록·수정 폼이 글자 입력에서 선택으로 바뀌었다(`common/RegionSelect`, 목록은 설정 ▸ 운영레벨·지역). 목록에 없는 기존 값도 그대로 보인다. 맨 아래 「+ 새 지역」은 직접 입력(Enter·포커스 이동에 확정, Esc 취소).

> **2026-12-18 (시트·hover 규칙)**: 상태가 첫 열. 행 상태색 배경(`levelRowTint`)·클러스터 아이콘 타일 제거, 운영레벨은 글자만. K8S·Cilium 버전을 두 열로 나눴고 Cilium 버전을 누르면 `CiliumConfigModal`(키 | 값 시트 + 검색, 출처 실시간/저장본은 hover). 내부 IP 는 첫 대역 + `+N`, CIDR 범위·노드 상세는 hover, CIDR 계산기는 행 hover 에서만. 숫자 열(최대 파드·노드)은 오른쪽 정렬. 재수집 미리보기(`ClusterUpdateDiffDialog`)는 필드 | 지금 | → | 수집값 시트 한 장에 바뀐 필드만, 나머지는 「변경 없음 N」으로 접힘(설명은 제목 옆 ⓘ). 아래 2026-12-15 의 「문제 행은 상태색 옅은 배경」은 이력이다.

> **2026-12-15 (목업 개선안 반영)**: **카드 뷰 삭제**(`ClusterCard`·`ViewModeBar`·`?view=` 제거 — 표 하나). 필터 패널을 없애고 **한 줄 툴바**(검색 · 「문제만」 · 운영레벨 · 그룹 · 「초기화」 | 「네트워크 숨김」 · 「등록」(관리자, → Settings 클러스터 탭) · 일괄 재수집 진행 · `⋯` 도구)로 합쳤다. **기본 정렬 = 상태**(문제 먼저), 상태 정렬·검색 없음일 때 그룹마다 정상(Manager 정상 + CIDR 겹침 없음) 클러스터는 「정상 N개」 한 줄로 접힘(누르면 펼침). 그룹 머리글에 위험·경고 수. 머리글 설명 아이콘(ⓘ)을 없애고 **머리글 글자 hover = 설명**, 누르면 정렬. 행 **한 줄**(`py-1.5`) — 이름 = 수정 링크(hostname·갱신 시각은 hover), 수정 버튼은 `⋯` 메뉴 첫 항목, 「노드 IP」 열은 **「노드」 요약**(N대 · 공인 IP · 다중 IP · NIC 미수집, 노드별 IP 는 hover). 문제 행은 상태색 옅은 배경.

> **2026-12-15**: 상태 칸을 DevOps Manager 패턴으로 바꿨다(`components/cluster-manage/ClusterLevelCell` — `LevelIcon` 상태 원 · `ConfigBadge` 구성 문제, kubeconfig 없으면 「미등록」). 판정 원천은 점검 탭 결과(`ClusterCheckIcon`)에서 Manager 집계(`useManagerClusterMap` ← `useManagerOverview`)로 옮겼다. 위험·경고 행은 옅은 상태색(`levelRowTint`), 원 hover = 문제 사유, 원 클릭 = 클러스터 상태. 「문제만」 = Manager 판정 ≠ 정상 또는 CIDR 겹침, 상태 정렬 = 위험 → 알 수 없음 → 경고 → 정상. 아래 2026-11-24 서술은 이력이다.

> **2026-11-24**: 상태 칸·카드의 「정상/경고/위험」 글자 배지를 `ClusterCheckIcon`(점검 탭 결과 원천, 누르면 점검 탭 문제 항목)으로 바꿨다. 「문제만」·상태 정렬도 같은 기준(+ CIDR 겹침).

> **2026-10-15 (D-135) → 2026-12-14 D-261 로 대체**: 검증·추가 흐름은 결과만 보이고 오류·경고는 토스트로 알린다(`components/cluster-manage/verifyLogged.ts`).

- **파일**: `frontend/src/pages/ClusterManagePage.tsx` (+ `components/cluster-manage/{CiliumConfigModal,ClusterLevelCell,ClusterTableRow,ClusterUpdateDiffDialog,ClusterCustomFieldsManager,StandardizeClusterNamesModal}`, `components/versions/NodeNicsCollectModal`)
>
> **2026-10-22 (디자인 검토 반영)**: 툴바 「문제만」(`?problems=1` — 상태 ≠ 정상 또는 CIDR 겹침) · 이름/상태/운영레벨 **머리글 클릭 정렬**(다시 누르면 수동). 쓰기 동사를 **재수집**으로 통일 — 편집 칸 ↻ = 재수집(미리보기), 노드 IP 칸 = 재수집(바로 반영, 확인), 툴바 = **일괄 재수집**(확인 다이얼로그에서 범위 선택: 노드 IP 빈 클러스터 / 지금 화면 목록). 적용 시 미리보기 값과 반영값을 대조해 다른 필드를 토스트로 표시(`diffFormat.ts` 공용 라벨·값 표기). 삭제는 이름 재입력(`ConfirmDialog confirmDisabled`) , 이름 표준화는 "바뀐 N개 모두 적용"(오류·경고는 토스트(D-261)). 행·카드 실행 버튼은 `useCanOperate(cluster.id)` 로 테넌트 바인딩을 판정해 비활성 + 사유(역할 미달은 기존대로 숨김·"조회 전용"). 인라인 편집은 성공 시에만 닫힌다. 편집 칸 기본 폭 184px. 카드 뷰는 KPI 타일·중첩 박스 제거, 탭 `role="tablist"`, Cilium 설정 보기 버튼.
- **목적 / UX**: 등록된 전체 클러스터를 테이블/카드 뷰로 관리 — 검색/필터/정렬/그룹화(지역·운영레벨), CIDR 겹침 감지, kubeconfig 기반 자동 정보 수집(diff 미리보기 후 적용), 커스텀 컬럼 추가, 드래그 정렬. `/cluster-manage/:id/edit`으로 이동해 상세 메타를 편집한다.
- **UI 구성**:
  - 이 페이지 자체는 **ClusterSidebar를 사용하지 않음** — 전체 클러스터를 관리하는 목록/테이블 화면이라 별도 좌측 사이드바 없이 본문 전체가 테이블/카드
  - 헤더: 테이블/카드 뷰 토글(`ViewModeBar`), 검색, 「문제만」, 필터 · 정렬(정렬 select 와 머리글 클릭은 같은 상태), 도구(일괄 재수집 · 이름 표준화 · 컬럼 관리(커스텀 필드) · 너비 리셋 · 표시 컬럼 — 일괄 재수집 실행 중에만 툴바에 「재수집 중 n/N — 중단」 버튼 노출). 개수(`x / N`)는 pill 없는 중립 텍스트. 액션이 많아 좁은 폭에서는 줄바꿈(`flex-wrap`)
  - 검색/필터 패널과 표 컨테이너는 `MacCard`(표는 `bodyPadding="p-0"`), 표 본문은 `DoubleScrollX bodyClassName="max-h-…"` 안에서 세로 스크롤되며 **`thead` 가 sticky 로 고정**된다. 셀은 `overflow-hidden`+`truncate`(툴팁 병행)이라 컬럼을 좁혀도 이웃 열로 넘치지 않는다
  - 색은 전부 테마 토큰 — 상태 `status-*`, 범주(BGP·bond0/1·버전·CIDR 겹침 그룹) categorical `chart-*` (고정 팔레트 0건)
  - 상태 표시는 3분기: 로딩=표 skeleton / 조회 실패=`EmptyState`+사유+다시 시도 / 0건·검색 무결과=`EmptyState`+CTA(Settings 등록·필터 초기화)
  - **검색/필터/정렬/그룹/뷰모드/「문제만」은 URL 쿼리(`?q=&level=&sort=&group=&view=&problems=`)에 영속화**(기본값 생략, `replace: true` 로 히스토리 미적재) — 새로고침·공유·뒤로가기에서 유지
  - 테이블 뷰: 리사이즈 가능한 다열 테이블(이름/상태/지역/운영레벨/BGP/CIDR/bond0·1/Pod·Svc CIDR/Max Pods/K8s·Cilium 버전/노드 IP + 커스텀 필드), 지역/운영레벨 그룹 헤더 행. **수동 정렬 모드에서 행 드래그 지원**(이름 셀 좌측 그립, `DndContext`+그룹별 `SortableContext`)
  - 카드 뷰: `dnd-kit` 드래그 정렬 가능한 `ClusterCard` 그리드(그룹 내에서만 순서 변경)
  - 드래그 정렬(테이블/카드 공통)은 **정렬이 `수동(드래그)` 일 때만 활성** — 이름/상태/운영레벨순에서는 핸들이 노출되지 않음(D-045). 정보 수집(auto-update)은 클러스터별로 동시 실행·개별 중지 가능(D-047)
  - 행/카드 액션: **연결 검증**(`POST /clusters/{id}/verify/stream` SSE — API server·kubeconfig 인증·kubectl 단계 진행 후 결과를 보이고(오류는 토스트, D-261) `cluster.status` 갱신, 진행 중 다시 누르면 중지(상태 유지·감사 `aborted`), operator 이상에게만 노출), 재수집(auto-update dry-run → `ClusterUpdateDiffDialog`), 수정(`/cluster-manage/:id/edit`)은 아이콘으로 상시 노출하고, **NIC 수집·삭제는 「더보기」(`…`, Radix DropdownMenu) 메뉴**로 분리(삭제 오클릭 방지, 테이블 행·카드 동일). Cilium 설정 보기(`CiliumConfigModal`)
- **Frontend**: `useClusters()`(`isLoading`/`isError`/`refetch` 사용 — 목록이 비어 있을 때 로딩 skeleton / 조회 실패(사유+다시 시도) / 진짜 0건 3분기, 로딩·실패를 "클러스터 없음" 으로 위장하지 않음) + `useClusterStore()`(Zustand, 클러스터 목록 캐시), `useOperationLevels()`, `useClusterCustomFields()`. 로컬 state: 검색/필터/정렬/그룹, 다수의 진행중 ID(`deletingId`,`autoUpdatingId` 등)와 확인 다이얼로그 대상(`deleteTarget`,`bulkConfirmOpen`,`bulkProgress`). 호출 함수: `clustersApi.{delete,autoUpdate,reorder,update(via edit page)}`, `clusterCustomFieldsApi`(via `ClusterCustomFieldsManager`). 표의 인라인 편집(지역/운영레벨/INTERNAL_IP/Pod·Svc CIDR)은 빈 입력을 **`null` 로 전송**해 값 해제가 저장되고(D-041), 저장 실패는 토스트로 고지(D-042).
- **Backend**: `GET /api/v1/clusters`, `POST /api/v1/clusters/reorder`, `POST /api/v1/clusters/{id}/verify`(동기) · `POST /api/v1/clusters/{id}/verify/stream`(SSE), `DELETE /api/v1/clusters/{id}`, `POST /api/v1/clusters/{id}/auto-update?dry_run=`, `GET /api/v1/clusters/{id}/cilium-config` — `backend/app/routers/clusters.py`. 목록·상세·Cilium 설정은 viewer 네트워크 정보 숨김 정책(Settings → 접근 제어, `services/cluster_network_mask.py`)을 따른다 — 숨김 응답(`networkMasked`)이 하나라도 있으면 목록 위에 안내 카드를 띄운다. 커스텀 컬럼은 `GET/POST/PUT/DELETE /api/v1/cluster-custom-fields`, `PUT /api/v1/clusters/{id}/custom-values` — `backend/app/routers/cluster_custom_fields.py`, 모델 `ClusterCustomField`(`backend/app/models/cluster_custom_field.py`) + `Cluster.custom_values`(JSONB). `Cluster` 모델(`backend/app/models/cluster.py`)의 `seq`(드래그 정렬), `cidr/pod_cidr/svc_cidr`, `bond0_ip/bond1_ip`, `node_ips` 등이 테이블 컬럼 데이터 소스.
- **핵심 기능**:
  - kubeconfig 기반 auto-update(dry-run diff 미리보기 → 적용) — K8s 버전, node IP, CIDR, Max Pods 등 자동 갱신
  - CIDR 겹침(internal/pod/svc) 자동 탐지 + 경고 배지
  - 지역/운영레벨 그룹화, 드래그 앤 드롭 수동 정렬(`clustersApi.reorder`) — 전송 순서는 화면(필터된) 목록이 아니라 **전체 클러스터 기준**으로 재구성해 검색/필터 중 드래그해도 가려진 클러스터의 순서가 오염되지 않음(D-044)
  - 클러스터별 커스텀 컬럼 CRUD(`ClusterCustomFieldsManager`) + 값 편집 — 편집 진입 시점의 서버 값으로 초기화(stale draft 방지), 저장 실패 시 토스트+편집 유지
  - 이름 일괄 표준화(`StandardizeClusterNamesModal`), 노드 IP 일괄 수집 — 일괄 수집은 실행 전 `ConfirmDialog`(대상 수·이름 미리보기·hostname/CIDR/버전까지 갱신됨을 명시) → 진행률 `n/N` 버튼 표기 → 재클릭으로 중단, 결과는 완료/중단/부분 실패/전건 실패 구분 토스트(D-048)
  - 클러스터 삭제는 `ConfirmDialog`(danger) — Addon·Playbook·점검 이력 연쇄 삭제 범위를 명시(D-048)
- **URL 상태(D-029)**: `?q=` · `level` · `sort`(기본 status) · `group` · `problems` (D-053, 공용 훅으로 이전). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
