# CIDR Calculator (`/cidr`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/CidrCalculatorPage.tsx` + `components/cidr/`(`cidrMath.ts` 계산, `clusterCidr.ts` 클러스터 CIDR, 서브넷 분할·겹침 비교·클러스터 적용·빠른 참조 카드)
- **목적 / UX**: CIDR 표기 입력만으로 네트워크/브로드캐스트/호스트 범위/서브넷마스크를 계산하고, 서브넷 균등 분할, 다중 CIDR 충돌 검사, 등록된 클러스터 CIDR과의 겹침 경고, 계산 결과를 클러스터 메타정보에 저장하는 것까지 지원하는 네트워크 유틸리티.
- **UI 구성**:
  - **`ClusterSidebar` 미사용** — 클러스터 개념이 아닌 순수 계산 도구이므로 페이지 전체가 `max-w` 중앙 정렬 단일 컬럼.
  - HERO 입력(CIDR 텍스트 입력 + 사설/공인/루프백 배지 + 주소 공간 슬라이더), 네트워크 상세(4개 stat tile + 이진 마스크 시각화(네트워크 비트는 굵은 기본색) + 클러스터 겹침 경고 — "보이는 클러스터 N개 기준", 노드·파드·서비스 대역 3종 비교, 해석 못 한 값은 "검사하지 못한 값 N개"), 좌 컬럼(서브넷 분할 — "N개 요청 → 2^k개(/p)" 표기 / 멀티 CIDR 비교 테이블 — 충돌 그룹 색상 매핑), 우 컬럼(클러스터에 적용 — 대상 클러스터와 대상 필드(노드·파드·서비스 CIDR)를 폼 필드 `<select>` 로 고른다(DESIGN_SYSTEM §12.5 예외 — per-cluster 화면 선택기가 아님), Quick Reference prefix 표).
- **Frontend**: 순수 클라이언트 계산 함수(`parseCidr`, `divideSubnets`, `computeOverlap`, `cidrsOverlap` 등, 상태 없는 비트연산 — 쉼표 목록은 나눠 각각 비교)로 구성되며 서버 데이터 의존 없음. `useClusters`는 등록 클러스터의 CIDR과 충돌 검사 및 "적용" 대상 목록 조회용(조회 실패는 겹침 영역 `ErrorState`). 적용은 `useUpdateCluster`(클러스터 캐시 무효화) + `useCanOperate(applyClusterId)` 비활성 + 사유, 실패 사유는 해제 전까지 유지(`role="alert"`), 기존 값과 다르거나 겹침이 있으면 `ConfirmDialog`("현재 x → y, 겹침 N건"). 입력 CIDR 은 `useUrlParams({ cidr })` 로 URL 과 동기화. 복사는 `navigator.clipboard?.` + 실패 토스트(HTTPS 필요). `useColumnWidths`(비교 테이블 컬럼 리사이즈).
- **Backend**: **계산 로직 자체는 백엔드 호출 없음**(완전 클라이언트 유틸). 유일한 서버 호출은 "클러스터에 적용" 버튼 → `PUT /api/v1/clusters/{id}`(`useUpdateCluster`, body: 대상 필드에 따라 `cidr/first_host/last_host` · `pod_cidr/pod_first_host/pod_last_host` · `svc_cidr/…`, `require_operator` + 클러스터 operate) — 라우터 `backend/app/routers/clusters.py`, 모델 `backend/app/models/cluster.py`(`Cluster`).
- **핵심 기능**:
  - CIDR 파싱/네트워크·브로드캐스트·마스크·와일드카드·호스트범위 계산, 사설(RFC1918)·루프백(127/8)·공인 판정.
  - 서브넷 N등분(2~256), 다중 CIDR 겹침 검사(그래프 탐색으로 충돌 그룹 색상 클러스터링).
  - 등록 클러스터 CIDR과의 실시간 충돌 경고(현재 입력/적용 예정 값 기준 양방향).
  - Quick Reference로 prefix 클릭 시 현재 입력에 즉시 적용.
- **15차 감사(2026-10-22, D-229·D-230·D-232·D-235)**: 적용 권한·실패 사유·덮어쓰기 확인을 넣었다. 겹침 검사를 3종 대역으로 넓혔다. 분할·범위 오류 문구를 바로잡았고, 숫자 입력은 blur 때 보정한다. 라벨은 한국어(사설·공인·클래스·주소·네트워크 비트·마스크·사용 가능·형식 오류 등)이고, 행 삭제·복사 버튼에 `title`+`aria-label` 을 달았다. 본문 숫자는 `text-xl`, 빈 상태는 `EmptyState compact` 다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
