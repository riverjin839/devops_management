# K8S 운영 — 지역·클러스터 현황 (`/manager`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-31] 첫 화면 = 그래프(D-381)** — `/manager`(지역을 고르지 않은 상태)는 위에서부터 **클러스터 그래프**(`components/manager/ClusterChart.tsx`) · **문제 클러스터** 표(`ProblemClusterSheet` — 클러스터 · 지역 · K8S · 노드 OS · 앱 · 점검) · 추이다. 지역이 하나여도 같다.
> 그래프 보기 탭(`?view=`): **K8S 개별**(기본 — 클러스터마다 막대 하나, 운영 레벨은 설정 순서대로 위에서부터, 묶음 안은 문제 먼저) · **운영레벨**(`level`) · **지역**(`zone`, 지역 이름 → `?zone=`). 뒤의 둘은 한 줄이 묶음, 칸 하나가 클러스터이고 문제 클러스터의 이름·사유를 막대 아래에 적는다.
> 길이 = 노드 수, 위험·경고만 상태색, 상태를 읽지 못했으면 빗금(노드 수를 모르면 짧은 고정 길이), 정상은 옅은 파랑. 「표로 보기」 = `?zone=all`(클러스터 시트). 사유는 `checkCell.ts` `mainReason`.
> 지역·전체를 고른 뒤에는 탭 행의 「첫 화면」으로 돌아온다. 탭 행 오른쪽에 마지막으로 읽은 시각(NIC 탭 제외), 갱신이 실패하면 이전 값을 남기고 「갱신 실패 · HH:MM 값」. 점검 결과가 하나도 없으면 「점검」 칸은 「결과 없음」. 탭은 주소(`?tab=`)만 따른다.
> 아래 2026-12-22 의 지역 표(`ZoneSheet`)는 지웠다.

> **[2026-12-22] 지역(ZONE) 단계 — K8S 운영(D-305)** — 처음 열면 **지역 표**(`components/manager/ZoneSheet.tsx` — 지역 · 클러스터 · 위험 · 경고 · 문제 클러스터 · 노드, 맨 아래 「전체」)이고,
> 지역을 누르면 `?zone=<지역>` 의 클러스터 시트와 추이가 나온다(「전체」 = `?zone=all`). 지역이 하나뿐이면 지역 표를 건너뛴다. 구성·NIC 탭과 추이 차트도 고른 지역만 본다.
> 지역은 클러스터의 `region`, 값이 없으면 「미지정」, 순서는 설정 ▸ 운영레벨·지역. 판단은 `hooks/useZones.ts`·`lib/zones.ts` 한 곳.
> 점검 전용 화면은 [`inspect.md`](inspect.md) 로 나뉘었다. 이 화면의 이름은 「K8S 운영」 — 아래 「K8S MANAGER」는 이력이다.
> 클러스터 시트의 「점검」 머리글과 문제 칸은 K8S 인스펙터로 간다(D-319). 칸 판정은 `components/manager/checkCell.ts`.

> **[2026-12-18] NIC 탭(`?tab=nic&cluster=<id>`)** — 클러스터 하나의 물리 NIC 인벤토리 시트(`components/manager/ManagerNicTab.tsx`).
> 랜딩 패턴(뒤 빛 번짐 `lib/landing.ts` `NIC_GLOW_BG` — 바이올렛 없는 파랑·청록 + 유리판 `MacCard`) 위 시트 1장. 머리 행: 클러스터 셀렉트(이름만, 메뉴는 반투명·트리거 폭) · 「전체 | DIFF N」 탭 ·
> 검색(전체 탭만) · 마지막 보고 시각(「3분 전」) · 수집(이 화면에서 SSH 수집 모달 `NicCollectModal` — operator 이상, 끝나면 시트를 다시 읽고 버튼은 「완료」·「다시 실행」으로 바뀜) · CSV. 두 버튼은 기호만 있는 `BTN_ICON`(D-296). 기준일 선택은 없다 — 늘 마지막 보고를 보여 준다.
> 1분마다 조용히 갱신한다(2026-12-22) — 갱신 버튼·「실시간」 토글은 없고, 탭 행의 「다시 읽기」도 이 탭에서는 보이지 않는다. 인터페이스를 하나도 못 읽은 노드는 실패로 표시하고 이전 값을 남긴다.
> 열 = Node · IP(노드의 SSH 접속 주소) · Bond(모드는 hover) · Iface · 제조사(PCI vendor, ID·드라이버·FW 는 hover) · Ring RX/TX(현재·최대) · 채널 · 튜닝(아이콘 — 최대보다 작으면 강조색) · LACP(Rate·해시·miimon·Agg) · 변경(가장 최근 일 스냅샷 00:30 대비) · Link(up / down).
> 머리글을 누르면 그 열의 셀렉트 — 오름차순·내림차순 정렬과 값으로 거르기(정렬·필터가 걸린 열은 머리글 색으로만 표시). 기본은 문제 노드 먼저·노드 묶음(노드 안은 bond0 부터 → Iface),
> 정상 노드는 「정상 노드 N개 · NIC N ▸」로 접는다.
> **DIFF 탭** — Bond·제조사·Ring(현재·최대)·채널·LACP(Rate·해시·miimon) 값이 모두 같은 NIC 를 한 줄로 묶은 시트(N = 묶음 수, NIC 많은 묶음 먼저).
> 열은 전체 탭과 같고(IP 자리는 노드 수), Node·Iface 칸은 묶음이 아무리 커도 한 줄로 줄인다(`prod-w01~03 외 4` — 전부는 hover). 변경·Link 는 바뀐/down NIC 수.
> 머리글 셀렉트(정렬·값으로 거르기)와 검색은 전체 탭과 함께 쓴다 — 걸러진 NIC 만으로 묶고, 기본 순서는 NIC 많은 묶음부터.
> 줄을 누르면 탭은 그대로 두고 그 자리에서 소속 NIC(노드·IP·튜닝 아이콘 포함)를 펼친다 — 20개씩, 「나머지 N ▸」 로 더 보기. 묶음은 화면에서 계산한다(API 변경 없음).
> **LACP 칸** — 커널 `bonding`(`/sys/class/net/<bond>/bonding/*` + `/proc/net/bonding/<bond>`)과 team·OVS 본딩을 읽는다. team·OVS 는 데몬에게 물어야 해(`teamdctl … state dump`·`ovs-appctl bond/show`·`lacp/show`, 보통 root·sudo)
> **SSH 수집만** 채우고(`services/nic_watch/lag.py`), 에이전트 보고가 와도 상위가 그대로면 그 값을 유지한다 — 읽은 때는 Bond 칸 hover. 해시는 team `tx_hash`·OVS `bond_mode` 그대로라 기준과 비교하지 않고, miimon 과 OVS 의 Agg 는 없어 `—`.
> 읽지 못한 상위(브리지, 수집 제외된 본딩, 조회 실패)는 Bond 칸에 이름을 흐리게, LACP 칸에 `—` 를 보이고 이유는 hover. 상위가 없는 NIC 은 빈칸. 명령 경로는 NIC 설정(`NicSettingsDialog`).
> **튜닝 창**(`/nic-tune/popup`, `pages/NicTunePopupPage.tsx`, D-298) — Iface 의 튜닝 아이콘(operator 이상)이 여는 별도 창. SSH 접속(자격증명은 창 메모리에만, 포트·sudo 는 브라우저에 기억) →
> 단계 레일(접속 → 현재 값 → 원복 준비 → 튜닝 → 확인 → 저장) · 명령 결과 · 입력줄 · 현재/목표/최대 표 · 단계별 명령 힌트(누르면 입력줄에 채움).
> **현재 값 시트**(`components/manager/NicNodeSheet.tsx`, D-382) — 노드의 본딩(bond0, bond1 …)마다 모드·LACP rate·해시·miimon·up 하위 수 한 줄, 그 아래 하위 NIC 의 Link·Ring(현재·최대)·채널·Agg. 본딩 없는 NIC 은 「본딩 없는 NIC N ▸」로 접는다.
> 접속 전에는 저장된 보고(`useNicInventory`, 「보고 · 3분 전」), 접속하면 노드에서 읽은 값(`/state`·`/run` 응답의 `nics`, 「SSH · …」) — 둘 중 새로운 쪽. 세션에 보관된 SSH 계정(D-304)이 있으면 열자마자 한 번 자동 접속하고, 실패하면 접속 폼을 보인다.
> 줄을 누르면 튜닝 대상이 그 NIC 으로 바뀐다(처음 단계부터, 접속은 그대로) — 원복 타이머가 켜져 있거나 명령 실행 중에는 바꿀 수 없다. 접속 정보는 상단 열쇠 버튼으로 다시 연다.
> Ring 목표는 RX·TX 따로 — 현재 값과 다른 쪽만 명령(`ethtool -G <if> rx N`)에 넣고, 비우면 그 항목은 바꾸지도 저장하지도 않는다.
> Ring RX 최대·Ring TX 최대·채널 최대 명령 힌트는 접속 직후부터 단계와 상관없이 늘 보인다(이미 최대면 「이미 최대」로 비활성, 누르면 목표도 최대로 맞춘다). 목표 명령은 튜닝 단계에서 그 위에 나온다.
> **묶음 튜닝 창**(`/nic-tune/group`, `pages/NicTuneGroupPage.tsx`, D-306) — DIFF 묶음 줄의 튜닝 아이콘이 묶음의 NIC 전부를 대상으로 연다(펼친 NIC 줄의 아이콘은 개별 창). 접속 정보·목표를 한 번 정하고 NIC 수를 입력해 확인하면
> NIC 마다 원복 타이머 → 변경 → 본딩 재합류 확인 → 타이머 해제 → 저장을 돌린다(`lib/nicTune.ts` `tuneNic`, API 는 개별 창과 같음). 첫 노드가 끝나야 나머지를 「동시 노드」 수만큼 시작하고, 같은 노드의 NIC 은 하나씩, 하나라도 실패하면 새 NIC 을 시작하지 않는다.
> 두 튜닝 창은 수집 모달과 같은 크기·같은 자리에 뜬다(`lib/popupRect.ts`). 튜닝이 끝나면 값을 바꾼 노드만 `POST /clusters/{id}/collect-nic` 로 다시 수집해 변경 전 → 후를 보이고(개별 창은 「변경 전후」 표, 묶음 창은 Ring·채널 칸),
> 묶음 창에서 실패해 자동 원복될 노드는 원복이 끝난 뒤에 수집하고 그동안 다시 튜닝하지 않는다.
> 열려 있는 NIC 시트도 바로 다시 읽는다(BroadcastChannel). 다시 수집은 기호 버튼으로 또 할 수 있다.
> 이중화가 없거나 원복 타이머가 이미 켜진 NIC 은 건너뛴다. 순서는 창이 쥐고 있어 창을 닫으면 거기서 멈추고, 진행 중이던 NIC 은 원복 타이머가 되돌린다.
> 명령은 입력줄로만 보내고 서버(`services/nic_tune.py` `classify`)가 조회로 확인된 것만 바로 실행한다 — 나머지는 확인 팝업(대상·이중화·원복 상태). 이중화가 없는 NIC 은 자동 원복 타이머가
> 걸려 있어야 하고 이름을 입력해야 실행된다. 단계는 서버가 다시 읽은 값으로 정한다. API `POST /nic-tune/clusters/{id}/state`·`/run`(감사 `nic.tune.run`, `PEP_NODE_SSH_ENABLED` 를 따름).
> 판정은 행 단위(`services/nic_watch/inventory.py`): ring·채널이 최대보다 작음, 본딩 모드·LACP rate·해시가 NIC 감시 실효 기준과 다름, miimon 0,
> Aggregator 불일치·상대 MAC 0(위험), 제조사가 클러스터 다수와 다름. API `GET /nic-watch/clusters/{id}/inventory?day=`(`useNicInventory`).

> **[2026-12-17] 첫 화면에서 하위 화면으로** — 첫 화면은 「DevOps 홈」(`/`, 아래 홈 섹션)이 되고 이 화면은 `/manager` 로 내려갔다
> (`App.tsx` — 옛 `RedirectManagerHome` 제거, 쿼리 `?tab=ai&report=` 는 그대로 읽는다). 상단 메뉴 제목·「전체 클러스터」·클러스터 flyout 「허브」가
> `/manager` 로 간다. **라이프사이클 탭은 지웠다**(`components/manager/lifecycle/`·`useLifecycle`·`lifecycleApi.overview` 제거 —
> 백엔드 `GET /lifecycle/overview` 와 인스펙터 DAY 전환은 그대로). 아래 2026-12-09 설명의 `/` 는 이제 `/manager` 로 읽는다.

> **[2026-12-09] 로그인 첫 화면 · 레일 앱 제거** — DevOps Manager 가 `/` 가 됐다(로그인하면 여기로 온다, 레일 로고 = 이 화면).
> 옛 `/manager` 는 쿼리(`?tab=ai&report=`)를 지닌 채 `/` 로 넘긴다(`App.tsx` `RedirectManagerHome`). 사이드 레일의 앱
> 「DevOps Manager」(`/manager`)·「K8s 클러스터」(`/k8s`)는 지웠다 — 클러스터 목록 flyout(`K8sClusterFlyoutBody`)은 레일 로고에
> 마우스를 올리면 열린다. 저장된 설치 목록·즐겨찾기의 두 경로는 서버가 읽을 때 버린다(`services/home_prefs.py` `RETIRED_PATHS`,
> 신규 계정 기본 레일은 빈 목록). 클러스터 화면은 아래 「Manager 클러스터 화면」 섹션.
> 상단 메뉴의 노드·진단·차트 항목은 클러스터 화면 뷰다 — 첫 화면에서는 문제 먼저 정렬한 첫 클러스터, 클러스터 화면에서는 그 클러스터로
> 가고 메뉴 머리에 「<클러스터> 기준」이 보인다(관리 ▸ 서비스 구성도 같다).

> **[2026-12-17] 클러스터 시트 하나로** — 상태 탭의 왼쪽 클러스터 목록(펼침 트리, `ManagerClusterList`)과 오른쪽 상태 그리드(`ManagerStatusGrid`)를
> **클러스터 시트**(`ManagerClusterSheet`) 하나로 합쳤다 — 같은 문제를 두 번 그리던 것을 없앴다. 행 = 클러스터(운영 레벨 묶음, 위험·경고 먼저),
> 열 = 상태 · 클러스터(→ 클러스터 화면 — 이름만, 구성 문제·AI 이슈 개수 배지는 2026-12-18 뺐다) · **K8S**(문제 서비스 이름) · **노드 OS**(첫 사유) · **앱**(`이름 ready/total`, 등록 없으면 —) ·
> **점검**(K8S 인스펙터 정기 실행의 문제 항목 — 「이름 외 N」, D-319) · 버전 · 노드. 이상 칸만 상태색 + 짧은 사유(전문은 칸 hover, 누르면 해당 화면), 정상 칸은 회색 점.
> 행 상태·접기는 인스펙터 결과까지 합친 레벨로 판정한다(개요 `level` 에 없는 점검 문제도 위로). 정상 클러스터는 묶음마다 「정상 N개 · 이름들」 한 줄로 접힌다(누르면 펼침).
> 카드 머리 = 상태별 개수 + 「+」 앱 서비스 등록(`ManagerAppDialog`, 클러스터는 대화상자에서). 오른쪽은 **DevOps 서비스** 시트(`ManagerDevopsList` — 상태 · 서비스(종류 아이콘) · 문제,
> 문제 먼저·정상 접기, 종류별 묶음은 없앴다), 추이 차트는 그 아래 전체 폭(1280px 미만은 DevOps 서비스가 시트 아래로). 그리드의 영역별 펼침(`mgr:status-grid:expanded`)은 없어졌다 — 점검 항목별은 K8S 인스펙터.
> 공용 줄(`ServiceLine`·`AppLine`·`OkFold`)은 `components/manager/ManagerLines.tsx` 로 옮겼다.

> **[2026-12-09] 상태 그리드 고정 · 실시간 추이 · Grafana 공유 패널** — 상태 탭 오른쪽 위에 **상태 그리드**(`ManagerStatusGrid`)가 늘 보인다
> (「서비스 매트릭스」 토글·`ManagerMatrix` 삭제). 열 = 클러스터(왼쪽 목록과 같은 순서 — 운영 레벨별·문제 먼저, 2026-12-16) + 「이상」 수, 행 = **서비스**(K8S 서비스 7개·노드 OS·앱 서비스(정상/전체))
> + **점검**(K8S 인스펙터 영역 K8S·네트워크·스토리지·OS·앱 — 영역은 가장 나쁜 상태, ▸ 로 항목별 펼침, 펼침 상태는 localStorage `mgr:status-grid:expanded`).
> 정상 칸은 회색, 경고·위험만 상태색 · 상태형 실패 빗금 · 판정 보류 점선 · 결과 없음 테두리 · 최근 실행 실패 점(`heatmapModel` 재사용). 칸 hover = 사유 툴팁 + 왼쪽 목록 행과 열 강조(서로),
> 칸 클릭 = 서비스·노드 OS·앱·점검 화면. 범례는 카드 ⓘ. 왼쪽 목록의 걸러 보기·검색 줄은 지웠다.
> 그 아래 **추이**(`ManagerCharts`) — 접기(localStorage `mgr:charts:open`) · 고른 범위 안에서 **실시간 갱신**(30분 10초·1시간 15초·6시간 30초·1일 1분·7일 5분마다,
> 서버 점 간격 15초·15초·1분·5분·30분) · 「실시간 · N초마다 · M초 뒤 갱신」 · 일시정지 · 탭이 숨겨지면 멈춤. 관리자 「+ 차트 추가」(`ManagerChartAddPane`, 오른쪽 패널) —
> **PromQL** 또는 **Grafana 공유**(패널 공유 「링크」/「임베드」 코드 붙여넣기 → 「읽기」: 호스트(허용 목록)·대시보드·패널·조직·변수·시간 + 패널 분석(종류·데이터소스·쿼리·단위·직접 그리기 가능 여부)
> → 변수 매핑(클러스터마다 `$cluster` | 고정) · 제목·단위·최대 · 화면 시간 범위 따르기 · 표시 방식 **실시간 — PEP 가 그림(기본)** | **Grafana 임베드(예비, 히트맵·표·변환·수식 패널은 자동 전환)**).
> 같은 패널에 「Grafana 연결」(허용 호스트·서비스 계정 토큰(암호화 저장, 화면엔 있음/없음만)·TLS 검증). Grafana 차트 카드에 「Grafana 에서 열기」.
> 임베드는 Grafana `allow_embedding`·사용자 로그인(또는 익명)과 PEP nginx CSP `frame-src` 에 Grafana 주소가 필요하다(실시간 모드는 필요 없음).

> **[2026-12-16] 첫 화면 정리** — 상태 그리드 열 순서를 왼쪽 목록과 같게(운영 레벨별·문제 먼저, `shared.ts` `groupClusters`), 그리드를 카드 왼쪽에 붙임.
> 목록 묶음 머리 개수는 K8S·앱 서비스·점검 모두 「문제/전체」(문제 없으면 전체 수). 추이 차트는 위험·경고 클러스터 선을 먼저 색칠.
> DevOps 관리 서비스의 미등록 종류는 「미등록」 한 줄. 탭·라이프사이클 개수 배지는 공용 `CountBadge`(`badges.tsx`, 글자 칩 `rounded`).

> **[2026-12-14] 색 정리** — 색은 상태(어디가 문제인가)와 운영 레벨(어느 환경인가) 두 가지만. 목록 그룹 머리 = 운영 레벨 색(`levelSectionClasses`),
> 그리드 열 아래 운영 레벨 띠, 위험·경고 클러스터 머리 줄 옅은 상태색, 그리드 이상 수 글자색 = 행의 가장 나쁜 칸, 이상 없는 행 이름은 흐리게.

> **[2026-12-16] 알람 기능 제거** — 「열린 알람」 줄(`ManagerAlarmList`)·상태 그리드 「알람」 묶음·서비스 줄 알람 배지·인박스 링크를 걷어냈다. 문제는 서비스·앱·점검 판정만으로 모은다.
> Backend: 개요 `alarms.items`(`_alarms` — `ALARM_ITEMS_LIMIT` 20, 귀속 `owner` = 서비스 구성 감시 `labels.service`·노드 파라미터 에이전트(LINUX)·앱 리소스 일치) · 서비스 행 `alert_counts`.

> **[2026-12-11] 브라우저 탭 이름 고정** — `/` 와 `/manager/*` 하위 화면 전부 탭 이름이 「DevOps Manager」(`hooks/usePageTitle.ts` `DEVOPS_MANAGER_TITLE` — 라벨 오버라이드·로케일·앱 제목과 무관).

- **파일**: `frontend/src/pages/ManagerPage.tsx` + `frontend/src/components/manager/{ManagerClusterSheet,ManagerDevopsList,ManagerLines,ManagerCharts,ManagerChartAddPane,ManagerChartSettingsDialog,ManagerIssues,badges}.tsx`·`shared.ts`, 훅 `hooks/useManager.ts`, API `managerApi`(`services/api.ts`). Backend `routers/manager.py` + `services/manager_overview.py` + `services/manager_grafana.py`.
- **목적 / UX**: (2026-12-04) 여러 클러스터를 한 화면에서 보는 홈 — Cloudera Manager 홈처럼 「클러스터 ▸ 서비스」 상태를 한눈에. 홈(`/`)과 별개 화면이고 사이드바 「K8s 클러스터」 그룹에 있다. 클러스터 10개 이상을 가정해 **클러스터 한 줄 요약 + 문제 먼저**로 그린다.
- **UI 구성**:
  - 헤더 actions: 다시 읽기(NIC 탭 제외). 탭: **상태 / 구성(개수) / NIC**(「모든 문제」 탭은 2026-12-19 뺐다 — 옛 `?tab=issues` 는 상태 탭으로 열린다).
  - 상태 탭 — 클러스터 시트(`ManagerClusterSheet`, 위 2026-12-17 참고). 아래는 옛 목록(`ManagerClusterList`, 지움) 설명: **운영 레벨**(클러스터 `operation_level`, Settings 의 운영 레벨 목록 순서)별 묶음, 문제 있는 클러스터가 위. 한 줄 = 펼치기 ▸ · 상태 아이콘 · 이름(→ 허브 노드) · K8S 버전 · 노드 수 · 구성 문제 배지. 문제 있는 클러스터는 처음부터 펼쳐지고 **K8S** 그룹(문제 서비스만, 정상은 「정상 N개」 한 줄 — 누르면 전부) · **점검** 문제 · **노드 OS**(LINUX·NIC 서비스 구성 + 최근 노드 인스펙터 판정 → 노드 인스펙터) 줄. kubeconfig 미등록 클러스터는 「미등록」 + 「등록」(→ `/cluster-manage`) 한 줄만.
  - 상태 탭 아래 — 추이 차트(`ManagerCharts` — 시간 범위 30분~7일, 클러스터가 4개를 넘으면 마지막 값 상위 3개만 `--chart-1~3` 색, 나머지는 옅은 회색 선 + 범례 「나머지 N개」 hover). 범례 값은 갱신 때 바뀐 자리만 밀려 바뀐다(`MorphText`). Prometheus 연동 꺼진 클러스터는 ⓘ 로 알리고, 전부 꺼졌으면 빈 상태 하나.
  - 관리자 — 차트 편집 대화상자(제목·단위·최대값·PromQL, `$cluster`·`$w` 치환, 기본값 되돌리기).
- **Backend**: `GET /api/v1/manager/overview`(클러스터별 K8S 서비스 7개 = `service_config.status.service_status`, 노드 OS = LINUX·NIC + 최근 `NodeInspectRun`, 점검 = `inspector/health.py` `check_summary`. 볼 수 있는 클러스터만, 클러스터별 20초 캐시, 한 서비스 실패는 그 칸만 `unknown`) · `GET /manager/charts?range=`(클러스터별 Prometheus 범위 질의 병렬, 20초 예산, 범위·클러스터 집합별 8초 캐시 — 여러 화면의 실시간 조회가 겹쳐도 한 번만 질의. Grafana live 차트는 `/api/ds/query` 로 클러스터마다) · `GET|PUT /manager/settings`(AppSetting `manager.charts`, PUT 은 admin + 감사, Grafana 차트는 홈 범위·허용 호스트만) · `GET|PUT /manager/grafana/settings`(admin, AppSetting `manager.grafana` — 허용 호스트·토큰 `secret_box` 암호화, 감사 `manager.grafana.update`) · `POST /manager/grafana/inspect`(admin — 공유 주소 읽기 + `/api/dashboards/uid/{uid}` 패널 분석(접힌 행 포함, `${ds}` 변수 해석) + 임베드 허용(X-Frame-Options) 확인, 실패는 `error` 로).
- **세 묶음(2026-12-04)**: 클러스터를 펼치면 같은 단계에 **K8S · 앱 서비스 · 노드 OS**. 앱 서비스 묶음 머리의 「+」(operator·클러스터 편집 권한, 아니면 비활성 + 사유)로 `ManagerAppDialog` 등록 — 클러스터 · 네임스페이스(K8S 목록) · 서비스 이름 · 대상 리소스(**라벨 셀렉터**: 입력하는 동안 네임스페이스 리소스의 일치 여부 표시, 워크로드 라벨에서 추천 셀렉터 칩 / **직접 고르기**: 체크) · 정상 기준(모든 레플리카 Ready | 최소 50%) · 담당자 · 설명. 앱 줄 = 상태 · 이름 · 네임스페이스 칩, 정상 앱은 「정상 N개」로 접힘. 노드 OS 줄 = 상태 · OS·커널 요약(→ `/manager/os/:clusterId`). 클러스터 행에 앱 서비스 수, 상태 그리드에 「앱 서비스」 행(정상/전체), 「모든 문제」 탭에 앱·노드 OS 문제 포함.
- **Backend 추가**: 개요가 앱 서비스(`manager_apps.apps_status_bulk` — (클러스터, 네임스페이스)마다 K8S 목록 한 번, 병렬, 12초 예산)와 노드 목록(`os_nodes_bulk` — 기준·다수결 불일치·NotReady·에이전트 무응답)을 캐시에 없는 클러스터만 먼저 읽는다. 차트 정의는 범위 3개(cluster·app·os) — AppSetting `manager.charts` 의 `charts`·`app_charts`·`os_charts`, 차트 편집 대화상자에 범위 탭.
- **[2026-12-17 목업 Page 2] 탭 = 상태 / 모든 문제 / 구성**(「모든 문제」는 2026-12-19 제거) — 「AI 운영」 탭과 상태 탭 오른쪽 「DevOps 서비스」 시트는 K8S 화면이 아니라 화면에서 뺐다.
  클러스터 시트가 전체 폭이고 상태 열·카드 머리 상태별 개수도 지웠다. AI 운영·DevOps 서비스는 숨김 주소 `?tab=ai`(리포트 알림·설정 링크)·`?tab=devops` 로만 열린다(탭 버튼 없음).
  상단바 셀렉트 목록은 이름만(상태·버전·노드 수는 hover), 요약 줄 없음, 글자 폭 반투명 상자(`rounded-home` — 모서리 설정과 무관하게 둥글게).
- **AI 운영 탭(2026-12-07, K8S LLM OPS)**: 탭 **상태 / 모든 문제 / 구성 / AI 운영(열린 AI 이슈 수)**, `?tab=ai`(`&report=<id>`)로 URL 동기화. 왼쪽 「클러스터별 AI 이슈」(`components/manager/ManagerAiTab.tsx` — 심각·경고 수·상위 이슈 제목, 누르면 허브 `/manager/clusters/:id/ai-diagnose`, 아래 줄에 자동 분석·리포트 cron 설정 요약) · 오른쪽 「운영 점검 리포트」(날짜 목록 + `ReportView` — 요약·권장 조치는 LLM, 집계 표는 코드 집계, LLM 장애 시 「집계만」 표시, MD 내보내기) · 「지금 생성」(admin, `POST /llm-ops/reports/generate/stream` SSE, 오류·경고는 토스트(D-261), 중지는 따라가기만 멈춤). 상태 탭 클러스터 행의 `AiBadge`(열린 AI 이슈)는 2026-12-18 뺐다. Backend `routers/llm_ops.py` `/overview` · `/reports*`, `services/llm_ops/report.py`.
- **(2026-12-17 지움) 라이프사이클 탭(2026-12-09 목업 · 12-10 시트 · 12-11 실제 데이터)**: `?tab=lifecycle` — `GET /api/v1/lifecycle/overview`(저장된 최신 판정만 읽음, 판정 없음). 「라이프사이클」 시트(행 = 클러스터, 문제 먼저·정상은 「정상 N개」로 접기 / 열 = 상태 · 클러스터 · 운영 레벨 · 단계(미지정이면 「Day 2 운영 미지정」) · Day 0~3 · 문제(필수 미통과·경고 수)). Day 칸 = 지난 단계 「완료」 · 현재 단계 `통과/전체`(문제면 상태 아이콘) · 다음 단계 「–」, 개수 사유는 칸 hover. 아래 「<클러스터>」 시트(행 = Day — 상태 · 진행 · 통과 · 현재 단계 문제 항목 · 「점검」 → K8S 인스펙터 `?groups=dayN`). 단계별 수·문제는 K8S 인스펙터 DAY 그룹 결과로 센다. `components/manager/lifecycle/{LifecycleTab.tsx,meta.ts}` · `useLifecycleOverview`. 백엔드 `routers/lifecycle.py` 는 이 개요 하나만 둔다.

- **클러스터 셀렉트(2026-12-17)**: 전역 상단바 왼쪽 「K8S | <클러스터> ▾」(`ManagerClusterSelect`, Manager 화면에서만 — 첫 화면은 「전체」). 펼치면 「전체 N · 위험 x · 경고 y」 + 운영 레벨별 등록 클러스터(`LevelIcon`·이름·버전 · 노드 수, 지금 클러스터 강조) + 「전체 클러스터」·「클러스터 관리」. 고르면 클러스터 화면(클러스터 화면 안에서는 같은 뷰, 전환 가드 D-244). 옛 상단 메뉴(클러스터·노드·진단·감사·차트·관리)는 지웠다 — 뷰는 클러스터 화면 탭, 감사·설정은 사용자 메뉴, 서버 사양·공통 서비스는 ⌘K.
- _(이력)_ **상단 메뉴(2026-12-04 · 12-14 상단바로 이동)**: 전역 상단바 왼쪽 「DevOps Manager」 + `ManagerMenuBar`(Manager 화면에서만, 본문 제목줄은 화면 읽기용 `h1` 만 남기고 다시 읽기 버튼은 탭 행 오른쪽, 감사·설정은 관리자만) — **클러스터**(상태 순 목록 → 허브 노드, 클러스터 관리) · **노드**(전체 노드·노드 인스펙터·OS 파라미터 감시·노드 라벨·서버 사양) · **진단**(파드 병목·Cilium BPF 추적·Cilium 데이터패스·패킷 흐름·AI 장애 분석) · **감사**(→ Settings 감사 로그 탭) · **차트**(클러스터 추이·관측 지표·실시간 이벤트) · **관리**(클러스터 관리·공통 서비스·버전·설정). Radix DropdownMenu, 이미 있는 화면으로 바로 간다.
- **DevOps 관리 서비스(2026-12-04)**: 클러스터 목록 아래 `ManagerDevopsList` — 종류별 묶음 **Jenkins · ArgoCD · Keycloak · Isilon NAS · Nexus Private Registry**(머리 = 가장 나쁜 상태·개수·「+」 등록), 문제 인스턴스만 보이고 정상은 「정상 N개」. 등록이 없는 종류는 묶음을 그리지 않고 맨 아래 「미등록」 한 줄에 종류 이름(누르면 등록)으로 모은다(2026-12-16). 줄 = 상태 · 이름 · 버전 칩. 섹션 머리 「+」 등록 · 관리자 임계치(Isilon 쿼터 경고·위험 %, AppSetting `manager.devops`). 등록 대화상자 `ManagerDevopsDialog` — 종류 · 이름 · 호스팅(K8S: 클러스터·네임스페이스·워크로드 | Podman: SSH 호스트·컨테이너·SSH 계정 | 외부) · 주소 · 접속 정보(쓰기 전용, 암호화 저장) · 사용 클러스터 · 변경 감지 · 담당자 · 설명. Jenkins·ArgoCD·Keycloak·Nexus 는 공통 서비스 인스턴스, Isilon 은 Isilon 서버로 저장된다. 「모든 문제」 탭에 위치 「DevOps」 로 함께 모인다.
- **Backend 추가**: `GET /manager/devops`(공통 서비스 상태·버전(앱 API meta.version → 이미지 태그)·24시간 변경 수, Isilon 은 연결 상태 + 마지막 수집 캐시의 쿼터 판정) · `POST|PUT|DELETE /manager/devops/{kind}[/{id}]`(operator, 호스팅 클러스터 operate, 감사 `manager.devops.*`) · `PUT /manager/devops/settings`(admin) — `services/manager_devops.py`, 메타(담당자·Isilon 사용 클러스터) `manager_devops_meta`.
