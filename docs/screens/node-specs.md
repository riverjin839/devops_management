# 노드 서버스펙 관리 대장 (`/node-specs`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-10-15 (D-135) → 2026-12-14 D-261 로 대체**: Host Facts 수집·클러스터 임포트의 오류는 토스트로 모아 알린다.

- **파일**: `frontend/src/pages/NodeSpecPage.tsx` (+ `components/node-specs/NodeSpecEditModal.tsx`, `NodeSpecCsvUploadModal.tsx`, `NodeSpecPasteModal.tsx`, `columns.tsx`)
- **목적 / UX**: 물리 서버(호스트명, CPU/RAM/Disk, bond0/bond1 IP, OS/커널, SSD/VM 여부, 랙 위치, 현재 용도)를 자산 대장 형태로 등록·조회한다. kubeconfig 기반 클러스터 임포트, CSV 업로드/붙여넣기(엑셀), SSH Host Facts 수집(bond IP·디스크·SSD 자동판별)으로 대량 입력 부담을 줄이는 것이 핵심 목적.
- **UI 구성**:
  - `ClusterSidebar`는 `allowAll`(`allLabel="전체 (등록 + 미배정)"`) + `iconOnly` 단일선택 패턴.
  - 상단 상태별 pill(전체/운영중/예비/점검/폐기, 클릭 시 필터), 검색/역할 필터, 전체 CPU(vCPU)·메모리 합계 배지.
  - 커스텀 그리드 테이블(`useGridSelection`으로 블록 선택 + Ctrl+C TSV 복사), 셀 인라인 편집(`InlineTextCell`, SSD/VM 클릭 토글), 컬럼 리사이즈(`useColumnWidths`).
  - CSV 내보내기/템플릿 다운로드/업로드 모달, 엑셀 붙여넣기 모달(`Ctrl+V` 전역 캡처), Host Facts 수집 모달(SSH user/password/key + 노드 다중선택), 신규등록/수정 모달, 삭제 `ConfirmDialog`.
- **Frontend**: `useClusters`(사이드바), `useQuery(['node-specs', clusterId, statusFilter, roleFilter, search])` → `nodeSpecsApi.list`; `useAbortableMutation`으로 `nodeSpecsApi.importFromCluster`; `nodeSpecsApi.update/delete/collectHostFacts`; `useGridSelection`, `useColumnWidths`, `useAbortableMutation` 훅.
- **Backend**: `GET/POST /api/v1/node-specs`, `GET/PUT/DELETE /api/v1/node-specs/{id}`, `POST /api/v1/node-specs/import/{cluster_id}`, `POST /api/v1/node-specs/collect-host-facts/{cluster_id}`, `POST /api/v1/node-specs/csv/preview`·`/csv/apply` — 라우터 `backend/app/routers/node_server_specs.py`, 모델 `backend/app/models/node_server_spec.py` (`NodeServerSpec`).
- **핵심 기능**:
  - kubeconfig 임포트 시 자동수집 필드만 upsert(벤더/자산태그/랙 등 수기 필드는 보존).
  - **DC 인벤토리 연결**: 저장하면 같은 호스트명의 DC 인벤토리 장비(`device_id`)에 연결되고(없으면 랙 미배정 장비로 생성) 호스트명·시리얼·상태·클러스터·랙·U 가 그 장비와 같은 값이 된다. DC 인벤토리에 등록된 랙으로 옮길 때 U 가 겹치면 409 로 사유를 알린다. 등록되지 않은 랙 이름은 예전처럼 자유 입력으로 남는다. 같은 호스트명이 다른 클러스터 장비로 이미 있으면 자동 연결하지 않는다(`/dc-inventory` ▸ 기존 데이터 연결).
  - SSH 기반 Host Facts 수집으로 bond0/bond1 IP, lsblk 기반 SSD/디스크 종류 자동판별.
  - CSV 템플릿/업로드/미리보기(preview→apply 2단계) 및 엑셀 클립보드 붙여넣기 지원.
  - 그리드 블록 선택 + TSV 복사, 컬럼 너비 드래그 리사이즈(localStorage 영속화).
  - 상태(운영중/예비/점검/폐기)별 pill 필터 + 역할(control-plane/worker/etcd/storage/spare) 필터.
- **URL 상태(D-029)**: `?status=` · `role` · `q` · `cluster`. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
