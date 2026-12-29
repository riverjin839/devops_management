# K8S 노드 이미지 (`/node-images`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-23, D-240 2단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/node-images` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect. 허브 안에서는 허브가 고른 클러스터를 쓴다(`useK8sHub`).

- **파일**: `frontend/src/pages/NodeImagesPage.tsx` (+ `components/node-images/NodeImagesTable.tsx`, `NodeLabelGroupView.tsx`, `ImageCentricView.tsx`, `NodeImagesCsvExportMenu.tsx`, `ImageDistributeDialog.tsx`, `components/common/SnapshotProgressCard`)
- **목적 / UX**: 선택한 클러스터의 모든 노드에 캐시된 컨테이너 이미지를 노드별/라벨그룹별/이미지별 3가지 시각으로 확인해, 불필요한 이미지·중복 적재·용량을 파악한다. 또한 특정 노드의 이미지를 아직 없는 다른 노드(동일/타 클러스터)로 배포(prepull)할 수 있다.
- **UI 구성**:
  - `ClusterSidebar` — 단일 선택(`iconOnly`, `allowAll` 없음)
  - 통계 요약 타일 4개(노드 수/총 이미지 슬롯/고유 이미지/총 용량)
  - 검색창 + 탭(`노드별(Table)` / `라벨 그룹(Card)` / `이미지별`)
  - 각 이미지 행의 **배포** 버튼 → `ImageDistributeDialog`(대상 클러스터/노드 선택 · 보유/미보유 배지 · 런타임/sudo/SSH 자격증명 · 노드별 결과 표)
  - 백그라운드 집계 중이면 `SnapshotProgressCard` 진행률 표시, CSV 내보내기(`NodeImagesCsvExportMenu`) + 화면 캡처(`ExportMenu`)
- **Frontend**: `useClusters()`, `useNodeImageList(activeClusterId)` — `status: 'computing'|'ready'`인 백그라운드 스냅샷 envelope을 폴링(computing 중 1.5s, 완료 후 60s). 로컬 state: `selectedClusterId`, `searchQuery`, `view`, `distributeImage`. 호출 함수: `nodeImagesApi.getNodeImages`, `nodeImagesApi.exportCsv`, `nodeImagesApi.distribute`. 배포 다이얼로그는 대상 클러스터의 `bulkExecApi.nodeList` + `useNodeImageList`(보유 여부 계산)를 사용.
- **Backend**: `GET /api/v1/clusters/{cluster_id}/node-images` (백그라운드 집계 결과 or 진행 상태), `GET /api/v1/clusters/{cluster_id}/node-images/export.csv?sort=`, `POST /api/v1/clusters/{cluster_id}/node-images/distribute` (이미지 참조 검증 후 `ssh_runner.run_bulk` 로 대상 노드에 pull 명령 일괄 실행, `require_operator` + 감사 로그) — `backend/app/routers/node_images.py`. K8s 노드/이미지 목록을 `kubectl`/SDK로 수집해 노드당 imageCount/totalSizeBytes/images[]로 집계(스냅샷 캐시, computing/ready/stale 상태 포함).
- **핵심 기능**:
  - 노드별/라벨그룹별/이미지별 3-way 뷰
  - 이미지 배포(prepull) — 특정 이미지를 미보유 노드(동일/타 클러스터)로 SSH pull, 보유/미보유 자동 선별, 노드별 실행 결과 표시
  - 백그라운드 집계 진행률 표시(대형 클러스터 대응)
  - 정렬 옵션이 있는 CSV 내보내기(`sort=default|size|lines`)
  - 검색(노드명/이미지명), 고유 이미지 dedup 카운트
- **이미지 배포(prepull) 사용법**:
  1. **뷰 선택** — `노드별(Table)` 뷰에서 소스 노드 행을 펼치거나, `이미지별` 뷰를 연다. 각 이미지 행 우측에 **배포** 버튼(종이비행기 아이콘)이 있다.
  2. **배포** 버튼 클릭 → `이미지 배포` 다이얼로그가 열린다(상단에 배포할 이미지 참조 표시).
  3. **대상 클러스터 선택** — 기본값은 출처(현재) 클러스터. 드롭다운에서 **다른 클러스터**로도 바꿀 수 있다. 대상 클러스터의 노드 목록과 이미지 스냅샷을 불러와 각 노드에 **보유/미보유** 배지를 표시한다(스냅샷 수집 중이면 잠시 후 반영).
  4. **대상 노드 선택** — **미보유 노드가 자동 선택**된다(일괄 작업 제외로 유지보수 중인 노드는 빼고 「유지보수」로 표시 — 필요하면 개별 체크). `미보유만` / `모두` / `해제` 버튼으로 조정하거나 개별 체크. NotReady·master 노드는 배지로 구분된다.
  5. **런타임/옵션** — `auto`(crictl→nerdctl→ctr 자동 감지) 권장. 비 root 계정이면 `sudo` 체크. nerdctl/ctr 사용 시 containerd namespace(기본 `k8s.io`) 지정. `parallelism`(동시 pull 수)·`timeout`(노드당 초) 조정 가능.
  6. **SSH 자격증명** — `비밀번호` 또는 `개인키(PEM)` 입력. **비밀번호는 세션 자동 입력(D-304), 개인키는 저장하지 않는다**(operator 이상 권한 필요, 감사 로그에 `node_image.distribute` 기록).
  7. **배포 실행** — 선택 노드에 병렬로 pull 실행. 완료 후 노드별 결과 표(상태·exit code·소요시간)가 뜨고, 행을 펼치면 stdout/stderr 전체를 확인할 수 있다. 실행 중 **중지**로 취소 가능.
  - ⚠️ 대상 노드가 이미지 **레지스트리에 도달 가능**해야 pull 이 성공한다(레지스트리 재-pull 방식 — 대용량 tar 전송 없음). 폐쇄망에서 레지스트리 접근이 없는 노드는 별도 방식이 필요하다.
- **12차 감사(2026-10-20)**: 이미지 배포는 실행 전 별도 `ConfirmDialog`(이미지·대상 클러스터·런타임·노드), 노드별 결과는 `ExecOutputTabs`, 출처·대상 클러스터 모두 `useCanOperate`. 클러스터·노드 조회 실패는 `ErrorState`, 행 펼침 버튼(`aria-expanded`), master → "컨트롤 플레인".
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
