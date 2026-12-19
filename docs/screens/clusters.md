# 클러스터 상세 (`/clusters`, `/clusters/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **전체 점검 · 점검 항목 이동(2026-11-23, D-242)**: 헤더 주 버튼이 **「전체 점검」**이다 — `useOpsCheckCatalog` 의 활성(`enabled !== false`) 항목 전부를 `useStartOpsRun` 실행 묶음 1건으로 돌린다. 실행 전 `ConfirmDialog danger`(대상 건수 + 소스별 개수 칩 + 항목 목록), 진행은 상태 근거 바로 아래 `OpsRunProgressCard`(총계·항목별 상태·취소·항목 상세, actions 에 「점검 항목에서 보기」 → `/manager/clusters/:id/checks?run=<id>`). 묶음이 끝나면 상태 근거를 즉시 재조회. 활성 항목 0건·viewer 는 비활성 + 사유. 예전 「점검 실행」(애드온 헬스 `POST /health/check/{id}`)은 「더 보기 ▸ 애드온 헬스만 점검」으로 옮겼고(오류·경고는 토스트(D-261)), 「더 보기」에 「점검 항목」 링크가 늘었다. **아래 설명의 `ClusterOpsCheckPanel`(카탈로그 표)은 개요에서 빠지고 허브 점검 ▸ 점검 항목으로 갔다.**

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/overview` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/ClusterDetailPage.tsx` (+ `components/ops-check/ClusterOpsCheckPanel.tsx` — 카탈로그/실행/로그를 `/ops-checks` 와 공유, `components/common/{ClusterSidebar,StatusBadge}`, `components/dashboard/{AddonGrid,AddAddonModal,ClusterItemsGrid,ClusterItemModal,KubeconfigEditModal,CheckHistoryHeatmap}`, `components/playbooks/{PlaybookCard,AddPlaybookModal,RunCredsModal}`)
- **목적 / UX**: 매트릭스 재편 로드맵 3단계(F3) — 점검 매트릭스의 클러스터명 클릭이 도착하는 클러스터 상세 화면. 이 클러스터의 **종합 상태(정상/경고/위험)와 그 원인**을 한눈에 보여주고, 바로 아래에 점검 카탈로그(등록된 모든 실행 기술 — deep_check/addon/배치잡(SSH)/플레이북(Ansible), D-066 로 전부 편입 완료)로 이어진다. "왜 이 클러스터가 warning 인가"를 카드 하나로 답하는 게 목적 — 예전엔 애드온 그리드만 봐서는 심층 점검이 원인이어도 보이지 않았다(D-067).
- **UI 구성**:
  - `ClusterSidebar` `iconOnly` — 다른 per-cluster 화면과 동일 패턴.
  - 헤더 제목 아래 **상태 한 줄**(2026-11-04) — `StatusBadge`(healthy/warning/critical) + "N개 신호 종합" + "마지막 점검 <상대시각>"(원인 중 가장 최근 `checkedAt`).
  - MacCard "상태 근거" — 원인 목록(source 배지 "핵심 점검 번들"/"애드온"/"심층 점검" + 이름 + 메시지 + 마지막 확인 시각)을 severity(critical→warning→pending/unknown→healthy) 순으로 정렬하고 **정상 항목은 접어 둔다**("정상 N개 보기"/"정상 항목 접기"). 경고·위험이 없으면 "경고·위험 신호가 없습니다", 결과가 없으면 「점검 실행」 안내, 로드 실패는 "다시 시도" 버튼.
  - 그 아래 `ClusterOpsCheckPanel` — 카탈로그 테이블 + 일괄/개별 실행 + 실행 진행 + 결과 상세 모달(`/ops-checks` 섹션과 동일 컴포넌트, 위 참고).
  - 헤더 액션은 3개 — **점검 실행**(주 버튼, 애드온 헬스 체크 `POST /health/check/{id}`) + 「내보내기」 메뉴(일일 리포트 마크다운/CSV, `healthApi.exportReport`, 이 클러스터) + 「더 보기」 메뉴("결과 리뷰" = 허브 점검 결과 리뷰 뷰 `/manager/clusters/:clusterId/review`, "점검 항목 관리" = `/daily-check/settings`, "접속 정보(kubeconfig)" = `KubeconfigEditModal`, operator 이상).
  - 점검 실행·애드온 ▶·현황 아이템 ▶·플레이북 실행은 결과만 화면에 보이고 오류·경고는 토스트(D-261).
  - MacCard "애드온" — `AddonGrid`(애드온별 헬스 카드, 단건 ▶·편집·삭제) + "점검 항목" 추가(`AddAddonModal`) + 기본 애드온(etcd Leader/Node Status/Control Plane/CoreDNS) 일괄 추가(실패 항목은 토스트로 모아 알림(D-261), 아이콘은 DB 에 저장하지 않고 `AddonCard` 가 lucide 로 그림). 미연결(pending)이면 안내 배너 + 카드 영역 `opacity-70` + `inert`(포인터·키보드 모두 차단).
  - MacCard "현황 아이템" — `ClusterItemsGrid`/`ClusterItemModal`(사용자 정의 카드 실행/리사이즈/삭제).
  - (카탈로그 아래) MacCard "플레이북 점검" — `/playbooks` 에서 "클러스터 상세에 표시"로 지정한 이 클러스터 플레이북(`useDashboardPlaybooks`, 백엔드 `show_on_dashboard`) 실행(SSH 자격증명 세션 캐시 + 실행 전 확인)·수정·삭제.
  - MacCard "최근 점검 이력" — `CheckHistoryHeatmap`(이 클러스터 로그만).
  - 2026-10-22: 구 `/cluster-overview`("클러스터 현황")의 클러스터 단위 기능을 이 화면으로 합쳤다. `/cluster-overview` 는 `/clusters` 로 redirect(그 뒤 허브 개요로), 전 클러스터 한눈 보기는 홈 `PlatformStatusMatrix`, 업무 현황 차트는 `/tasks-mgmt` 가 대신한다. 저장된 사이드바 설치 목록·고정 경로의 `/cluster-overview` 는 읽을 때 `/k8s` 로 치환한다(`services/home_prefs.py` `RETIRED_PATH_ALIASES` — 처음엔 `/clusters`, D-240 3단계부터 허브).
- **Frontend**: `useClusters`, `useClusterStatusBreakdown(clusterId)`(신규 — `clustersApi.getStatusBreakdown`, 30초 폴링, 호출마다 서버가 재집계), `useClusterRouteParam('/clusters', clusters)`(아일랜드 임베드 호환), `useAddons`/`useHealthCheck`/`useCreateAddon`/`useDeleteAddon`/`useAddonHealthCheck`/`useCheckHistoryHeatmap`(`hooks/useCluster.ts`), `useClusterItems`/`useRunClusterItem`/`useUpdateClusterItem`/`useDeleteClusterItem`, `useDashboardPlaybooks`/`useRunPlaybook`/`useDeletePlaybook`/`useToggleDashboard`/`useUpdatePlaybook`, `useRunLog`, `useCanOperate`. 카탈로그/실행 훅은 `ClusterOpsCheckPanel` 내부에서 `/ops-checks` 섹션과 동일하게 사용.
- **Backend**: 애드온·점검 실행·리포트는 `routers/health.py`(`GET /health/addons/{id}`, `POST /health/check/{id}`, `POST /health/check/{id}/addons/{addonId}`, `POST/PUT/DELETE /health/addons...`, `GET /health/report`), 현황 아이템은 `routers/cluster_items.py`, 플레이북은 `routers/playbooks.py`. `GET /api/v1/clusters/{cluster_id}/status-breakdown` — `backend/app/routers/clusters.py`, `services/cluster_status_service.py::recompute()` 를 그대로 다시 실행해 최신 원인 목록을 돌려준다(멱등이라 조회만으로 재계산해도 부작용 없음). 카탈로그/실행 API 는 `/ops-checks` 섹션과 동일.
- **핵심 기능**:
  - 클러스터 종합 상태의 **단일 롤업**(`cluster_status_service.recompute()`) — 예전엔 `DailyChecker`(core_bundle)·`HealthChecker`(addon)가 각자 `Cluster.status` 를 직접 덮어써(마지막 실행이 이김) 서로의 판정을 지웠고, 애드온 단일 실행(`run_single_addon_check`)은 핵심 번들의 연결 확인 없이 애드온 결과만으로 클러스터 전체 상태를 다시 계산하는 비대칭이 있었다(D-067). 지금은 `DailyChecker`/`HealthChecker`/`DeepCheckService` 세 곳 모두 자기 도메인 결과를 커밋(flush)한 뒤 `recompute()` 하나만 호출한다.
  - 심층 점검은 **opt-in**(`DeepCheckDefinition.affects_cluster_status`, 기본 `false`) — 정의 편집 폼(`/daily-check/settings`)에서 "클러스터 상태에 반영" 토글로 켠다. 애드온은 기존처럼 항상 반영(클러스터별 인스턴스라 opt-in 개념 없음).
  - 우선순위 critical > warning > healthy, 단 핵심 번들이 미연결(pending)이면 다른 신호와 무관하게 전체가 pending(다른 신호는 "연결이 안 되니 의미 없음"으로 무시). 애드온의 개별 pending(연결 실패)은 warning 으로 승격되지만, 심층 점검의 개별 pending(미판정)은 원인 목록에서 제외된다(집계 노이즈 방지).
  - 점검 매트릭스 그리드(`GET /check-matrix/grid`)의 `clusters[].status` 도 같은 롤업 값을 읽는다 — 매트릭스 열 헤더 cron 배지(`ClusterCronBadge`)가 예전 `coreHealth`(core_bundle 셀 상태만) 대신 이 값으로 색을 정한다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
