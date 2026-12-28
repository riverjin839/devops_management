# DC 인벤토리 (`/dc-inventory`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **토폴로지 편집(2026-11)**: 첫 탭이 **토폴로지** — 도형을 끌어다 놓아 구간·랙·FA 코어 → super-spine → spine → leaf·서버를 만들고, 손잡이를 끌어 잇고, 속성 패널에서 바로 고친다. 그 뒤로 장비 목록(읽기) · 일괄 등록 · 기존 데이터 연결. 42U 정밀 배치도·장비 상세(인터페이스·케이블·IP)·경로 추적은 다음 단계 — 설계·결정은 `docs/dc-inventory/DESIGN.md`.

- **파일**: `frontend/src/pages/DcInventoryPage.tsx` (+ `components/dc-inventory/DcDeviceTable.tsx`, `DcImportPanel.tsx`, `DcLinkPanel.tsx`, `shared.ts`)
- **목적 / UX**: Excel 로 관리하던 데이터센터 물리 구간(랙·서버·ToR 스위치·패치패널·케이블·서브넷·ASN)을 한 곳에서 관리한다. 여기 등록한 장비가 서버 신원·물리 위치의 **단일 원본**이고 노드 서버스펙·인프라 토폴로지가 같은 값을 본다. 스위치·K8s 로 나가는 동작은 없다(기록만 다룬다).
- **UI 구성**:
  - 클러스터 단위 화면이 아니므로 `ClusterSidebar` 없음. `PageShell`(hub) + `PageHeader`(건수 한 줄 — 랙·장비·케이블·Prefix·랙 미배정·연결 안 된 기존 서버) + `SegTabs`(tabs) 3개.
  - **토폴로지**(`DcTopologyBoard`): draw.io 처럼 쓰는 편집기. 왼쪽 **도형 팔레트**(`topology/Palette` — FA 코어·super-spine·spine·leaf·랙·서버·구간, 캔버스로 끌어다 놓으면 자동 이름으로 바로 생성: 랙은 구간 상자 안, 서버·leaf 는 랙 위의 빈 U, 누르면 기본 위치/선택한 랙에) · 가운데 **캔버스**(`topology/Canvas` — 계층 색 띠, 구간 상자 + 클러스터 칩, 접힌 랙 카드(ToR·서버 수·U 막대, 펼치면 U 순서 장비 목록), 랙 위 leaf 칩, 상위 장비는 하위 장비 가운데 자동 정렬, 연결선 — 케이블 실선·화면에서 그은 연결 점선) · 오른쪽 **속성 패널**(`DcTopologyInspector` — 이름·역할·상태·랙/U·클러스터 즉시 저장, 구간 번호·이름·설명·클러스터 연결, 관계 목록, 자세히(`DcEntityDialog`)·삭제). 선택한 장비의 파란 손잡이를 끌거나 도구줄 **연결 모드**로 두 장비를 차례로 누르면 연결(이을 수 없는 장비는 흐려짐). 빈 곳 끌기 = 이동, 휠 = 확대/축소, 처음 열 때 화면 맞춤, 미니맵. 더블클릭/Enter = 이름 고치기, Delete = 삭제(`ConfirmDialog`), ←/→ = 상위 장비 이동(위치 저장), Esc = 해제, 우클릭 = 보조 메뉴. viewer 는 읽기 전용(사유 표시).
  - **서버 일괄 등록**(`DcServerImportPanel`): 입력 방식 토글(엑셀에서 붙여넣기 / 파일 올리기) + 양식 받기 · 붙여넣으면 바로 표(머리글마다 "→ 읽는 항목" 또는 "무시") · 미리보기(함께 만들어질 DC·구간·랙, 경고, 행별 추가·변경·오류 — 오류 맨 위)  · 확정 바(viewer 는 disabled+사유). 열: 서버구성 · 서버환경 · 호스트명 · 서버용도 · OS버전 · NW설정 · 이중화 · DC 위치 · RACK 열 · 랙 No. · 하단 위치(+ 선택 높이(U)).
  - **장비**: 호스트명·시리얼 검색, 역할 토글, "랙 미배정만", 표(호스트명·역할·장비 종류·랙·U·시리얼·클러스터·상태 — 정상 상태는 표시하지 않음).
  - **일괄 등록**: 단계 표시(파일 올리기 → 미리보기·검증 → 확정), 양식 받기·현재 데이터 내보내기, 파일 카드(건수 요약), 시트 탭(오류 건수 표시) + 판정 필터(오류·변경·추가) + 행 표(행 번호·키·판정·내용), 확정 바(오류·경고는 토스트(D-261)).
  - **기존 데이터 연결**: 분류 탭(값이 다름 · 장비 생성 후 연결 · 바로 연결 · 호스트명 중복) + 선택 표 + 값이 다른 행의 "기존 값 사용 / 장비 값 사용" 토글(오류·경고는 토스트(D-261)).
- **Frontend**: `useDcOverview`·`useDcDevices`·`useDcLinkPreview`(`hooks/useDcInventory.ts`, 검색은 `useDebouncedValue`+`keepPreviousData`), `dcApi`(`services/api.ts`), 탭은 `?tab=`(`useUrlParam`). 확정·연결은 `postSse`(일괄 등록은 `FormData{file, sha256}`) → `applyRunEvent`, 오류·경고는 토스트(D-261).
- **Backend**: `backend/app/routers/dc_inventory.py` — `GET /api/v1/dc/overview`·`/changes`·`/devices/lookup`·`/devices/{id}/detail`, 토폴로지 `GET /dc/topology`·`PUT|DELETE /dc/topology/positions` + 리소스 `zone-clusters`·`links`, 서버 일괄 등록 `GET /dc/import/servers/template.xlsx`·`POST /dc/import/servers/preview`(multipart `file` 또는 `rows_json`)·`/apply/stream`, 리소스 CRUD `/dc/{sites|halls|rack-rows|racks|device-types|devices|interfaces|cables|vrfs|prefixes|ip-addresses|asns}`, 일괄 작업 `POST /dc/devices/bulk`·`/interfaces/bulk-update`·`/cables/bulk`·`/ip-addresses/bulk`, 일괄 등록 `GET /dc/import/template.xlsx`·`POST /dc/import/preview`·`/import/apply`(+`/stream`)·`GET /dc/export.xlsx`, 연결 `GET /dc/devices/link/preview`·`POST /dc/devices/link/apply`(+`/stream`). 서비스 `services/dc_inventory/`, 모델 `models/dc_inventory.py`. **권한**: 조회·미리보기·내보내기 = 로그인 사용자, 쓰기·확정 = operator 이상, 장비 삭제·기존 데이터 연결 = admin. 화면 접근 제어 키 `/dc-inventory`(`^/dc`).
- **핵심 기능**:
  - 제약 위반은 저장 전에 사유와 함께 거부: 같은 랙 U 겹침(전체 깊이는 앞·뒤 무관, 반깊이는 같은 면만), 랙 높이 초과, 인터페이스당 케이블 1개, Prefix 밖·중복 IP, 같은 VRF 의 Prefix 겹침, 이름·호스트명·시리얼·케이블 라벨·ASN 번호 중복.
  - 일괄 등록은 upsert(키 열로 찾아 바뀐 열만 수정, 없는 행 추가, 파일에 없는 행은 그대로). 빈 칸은 값 지우기, 빼 놓은 열·시트는 건드리지 않음. 오류가 하나라도 있으면 확정 불가이고 서버도 전부 되돌린다. 확정은 미리보기한 파일과 같은 파일(sha256)이어야 한다.
  - 미리보기는 DB 를 바꾸지 않는다. 오류 행이 맨 위에 오고 시트·판정별 300행까지만 싣는다(건수는 전체).
  - 오류·경고: 미리보기는 오류 행을 표에 남기고, 확정·연결의 오류·경고는 토스트로 모아 알린다(D-261).
  - viewer 는 확정 버튼이 `disabled` + 사유(`useCanOperate`), 연결 적용은 admin 이 아니면 `disabled` + 사유.
  - 변경 이력(`dc_change_logs`): 생성·수정·삭제마다 이전 → 이후 값과 실행자, 일괄 작업은 같은 `batch_id`.
- **URL 상태**: `?tab=topology|devices|servers|import|link`(기본 topology). 기존 "일괄 등록" 탭은 "전체 양식 등록" 으로 이름만 바뀌었다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
