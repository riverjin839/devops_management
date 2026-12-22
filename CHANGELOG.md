# Changelog

이 프로젝트의 주요 변경을 기록한다. 형식은 [Keep a Changelog], 버전은 [SemVer] 를 따른다.
브랜치·태그·릴리스 절차는 `docs/branch-tag-strategy.md` 참고.
1.99.0 이전 기록은 [`docs/changelog/archive-v1.0-1.99.md`](docs/changelog/archive-v1.0-1.99.md) 로 옮겼다(원문 그대로).

[Keep a Changelog]: https://keepachangelog.com/ko/1.1.0/
[SemVer]: https://semver.org/lang/ko/

## [Unreleased]

2.20.0 이후 main 에 병합된 변경 (다음 릴리스 후보).

### Added
- 문서 작성 화면에서 빈 새 문서는 제목 아래 「템플릿」 줄(파트 템플릿·실무 템플릿 + 「더보기」)로 바로 시작한다 — 고르면 본문을 채우고 파트 템플릿의 유형도 넘긴다 (D-303).
- 상위 문서를 문서 트리(들여쓰기)에서 고르고, 검색하면 경로로 좁힌다(↑↓·Enter) (D-303).

### Changed
- 문서 작성 화면의 편집기 툴바를 한 줄로 줄였다 — 정렬은 메뉴 하나, 이미지·표·코드 블록·인용문·콜아웃·토글·구분선·draw.io·Mermaid·HTML·마크다운 가져오기는 「+ 삽입」 안으로 옮겼다. 다른 화면의 편집기는 그대로다 (D-303).

## [2.20.0] - 2026-12-22

### Changed
- **모든 화면을 같은 모양으로** — 회색 바탕, 얕은 그림자의 흰 카드, 진한 회색 머리 줄, 굵은 가운데 항목명, 연한 바이올렛 행 hover 를 자원 할당·일일 리포트·이벤트·콘솔 결과·대화상자까지 맞췄다. 새 화면도 이 모양이 기본이다(D-311).

## [2.19.1] - 2026-12-22

### Added
- 노드 에이전트 설치 가이드(`docs/NODE_AGENT_GUIDE.md`) — 토큰 만들기, 설치 방식별 이름, 매니페스트에서 고칠 값, 로그별 원인과 조치.

### Fixed
- 노드 에이전트 토큰(`NODE_PARAM_INGEST_TOKEN`)이 배포 매니페스트에 빠져 있어 에이전트 보고가 503 으로 거부되던 문제를 고쳤다. Kustomize backend 는 앱 Secret 에서 읽고, Helm 은
  `secrets.nodeParamIngestToken` 으로 넣으며, 폐쇄망 설치 스크립트는 없을 때 자동으로 만든다. 이미 설치한 환경에 넣는 방법은 `docs/NODE_AGENT_GUIDE.md`.

## [2.19.0] - 2026-12-22

### Changed
- **라이트 테마 회색 바탕** — 바탕을 연회색으로 바꿔 흰 행과 카드가 도드라진다. 상단바·카드 헤더·표 머리글은 조금 더 진한 회색이고, 카드에 얕은 그림자를 넣었다(D-309).
- 표 항목명과 카드 제목을 더 크게 쓰고, 항목명은 굵게 가운데 정렬한다. 라이트 테마에서 행에 마우스를 올리면 연한 바이올렛이 된다.

## [2.18.0] - 2026-12-22

### Added
- **노드 메트릭 설정에서 에이전트 매니페스트 편집** — 파일로 받지 않고 화면에서 바로 보고 고친 뒤 복사하거나 받는다. HTTP 로 연 PEP 에서도 복사되며, 고친 내용은 저장하지 않는다.

## [2.17.1] - 2026-12-22

### Fixed
- SSH 비밀번호 자동 입력 칸을 전부 지우고 `_` 로 시작하거나 끝나는 비밀번호를 붙여 넣으면 그 글자가 빠지던 문제를 고쳤다.
- SSH 비밀번호 안내 문구가 좁은 화면(노드 일괄 실행)에서 두 줄로 넘쳐 잘리던 것을 한 줄로 줄였다.

### Changed
- 문서 작성·수정 화면 위 막대에 문서 위치(「문서 관리 › 운영 › K8S 클러스터 › 제목」 — 링크)를 보이고, 본문은 넓은 화면에서도 폭을 다 쓰며(본문 줄 넓힘) 속성 패널은 좁혔다 (D-303).

## [2.17.0] - 2026-12-22

### Added
- **containerd·kubelet 설정 변경 알림** — 노드에서 설정 파일이 바뀌면 무엇이 어떤 값에서 어떤 값으로 바뀌었는지 노드 메트릭 ▸ 상태 기록에 남기고 알린다. 켜기와 경고·위험 건수는
  「알림」의 규칙 「설정 변경」에서 정한다. PEP 가 적용한 변경은 기록만 하고, 비밀번호·토큰은 값을 적지 않는다. 설정 파일을 읽지 못하는 노드는 상태 화면 위에 사유가 보인다 (D-308).
- 노드 에이전트 2.2.1 — 설정 파일이 바뀐 것을 알면 1초 기다렸다 읽어, 쓰는 도중의 내용을 보내지 않는다. 2.2.0 도 설정 변경 알림을 그대로 쓸 수 있다.

### Changed
- 노드 에이전트 보고를 처리하는 서버 CPU 를 약 30% 줄였다(500대·60초 주기 0.38 → 0.26코어) — 보고마다 세 번 읽던 메트릭 정의를 한 번만 읽는다. 화면에서 고친 정의가 다음 보고부터 쓰이는 것은 같다.

## [2.16.1] - 2026-12-22

### Fixed
- **자원 집계가 「집계 중」에 머물거나 옛 결과로 되돌아가던 문제** — 멈춘 집계를 다른 서버가 이어받는 순간 멈췄던 쪽이 잠금을 되찾아 인계가 실패하거나, 이미 끝난 새 결과를 나중에 덮어쓸 수 있었다. 잠금을 한 번에 넘기고, 이어받은 뒤에는 멈췄던 쪽이 쓰지 못한다.

## [2.16.0] - 2026-12-22

### Added
- **NIC DIFF 묶음 튜닝** — DIFF 탭의 묶음 줄에서 그 묶음의 NIC 전부를 한 번에 튜닝한다. NIC 마다 자동 원복을 걸고 하나씩 바꿔 본딩에 다시 합류했는지 확인하며, 첫 노드가 끝나야 나머지를 시작하고 실패하면 멈춘다. 이중화 없는 NIC 은 건너뛴다 (D-306).
- NIC DIFF 탭에서도 머리글로 정렬·필터하고 검색할 수 있다 — 걸러진 NIC 만으로 묶는다.

### Changed
- NIC 튜닝 창에서 Ring RX·TX·채널을 최대로 올리는 명령 힌트가 접속 직후부터 늘 보인다 — 전에는 원복 타이머를 건 뒤 튜닝 단계에서만 나왔다. 이미 최대인 항목은 「이미 최대」로 보인다.

## [2.15.0] - 2026-12-22

### Added
- **TCPDUMP 캡처 설정 마법사** — 팝업에서 호출 → 탐색 → 대상 → 추가 순서로 정한다. 테스트 호출을 보내는 동안 K8S 노드에서 짧게 캡처해 패킷이 지난 노드와
  백엔드 파드를 추천하고, 나머지 K8S 노드도 바로 고를 수 있다. 테스트를 보내는 노드는 판정 기준이라 항상 들어간다(D-307).
- **TCPDUMP 캡처 창** — 대상마다 창을 하나씩 띄워 한 화면을 채우고 패킷을 실시간으로 보여 준다. 창이 4개를 넘으면 나머지를 별도 브라우저 창으로 뺄 수 있다.
  창마다·묶음·전체로 종료하고, 묶은 창의 노드에 같은 명령을 한 번에 보낸다(변경 명령은 확인을 거친다).

### Fixed
- TCPDUMP 판정이 옆 호출의 패킷을 섞거나, 나란한 백엔드 노드를 경유지로 봐서 유실 구간을 잘못 짚던 문제.

## [2.14.1] - 2026-12-22

### Added
- **SSH 비밀번호 자동 입력** — SSH 화면(노드 SSH·k9s·NIC 수집·일괄 실행·etcdctl 등)에서 한 번 접속에 성공하면 그 계정을 로그아웃할 때까지 보관해 다른 SSH 화면이 다시 묻지 않는다.
  서버에 암호문으로만 두고 키는 브라우저가 따로 가지며, 비밀번호는 화면으로 돌아오지 않는다. PEP 에 등록된 서버에만 자동으로 쓰고, 한 번 거부된 서버에는 다시 시도하지 않는다.
  사용자 메뉴의 「SSH 계정 지우기」로 바로 지울 수 있다. 개인키는 보관하지 않는다 (D-304).

### Changed
- 플레이북은 실행할 때마다 자격증명 창이 열리고 보관된 계정이 채워져 있다. 「전체 실행」은 인벤토리가 없는 플레이북에만 보관된 계정을 쓴다.

### Removed
- 플레이북 「이 세션 동안 기억하기」 — 비밀번호·개인키를 브라우저에 평문으로 두던 기능이다. 비밀번호는 자동 입력이 대신하고, 개인키와 sudo 비밀번호는 실행할 때마다 넣는다.

## [2.14.0] - 2026-12-22

### Changed
- 문서 작성·수정 화면(`/documents/guide/new`·`/documents/guide/:id/edit`)을 편집기 중심으로 바꿨다 — 위 막대(뒤로·상위 경로·임시 저장 시각·취소·저장)·편집기 툴바·속성 패널이 화면 위에 붙고, 가운데는 큰 제목과 본문만 둔다. 속성(상위·유형·서비스·상태·공개·작성자)은 오른쪽 패널로, 우선순위·태그·Confluence·테넌트는 「더보기」로 옮겼다. 상위 문서는 경로(「운영 › K8S」)로 고른다 (D-303).
- 문서 작성 중 입력을 이 브라우저에 임시 저장하고 다시 열면 「복원」·「버리기」를 묻는다. 저장하지 않고 나가면 확인을 받고, Ctrl/⌘+S 로 저장한다. 저장 오류는 토스트로 띄우고 작성자는 로그인한 사람으로 채운다 (D-303).

## [2.13.2] - 2026-12-22

### Fixed
- **로그인 없이 열려 있던 클러스터 상태 API 를 막음** — `/api/v1/health/*` 로 누구나 애드온을 만들고 고치고 지우고 점검을 실행할 수 있었다. 이제 조회는 로그인,
  변경·실행은 operator 이상이 필요하고 클러스터 접근 범위도 다른 화면과 똑같이 적용된다. 이 주소를 로그인 없이 부르던 외부 모니터링은
  `/health`·`/health/ready`(그대로 공개)로 바꾼다.

## [2.13.1] - 2026-12-22

### Changed
- 배포 파일에 적혀 있던 사내 레지스트리·클러스터 주소를 예시 주소(`registry.company.internal:5000`)로 바꿨다. 이 기본값에 기대던 Jenkins·Helm·ArgoCD 배포는
  `REGISTRY` 환경변수나 `global.imageRegistry` 에 실제 주소를 넣어야 한다. `deploy-airgap.sh` 는 입력한 레지스트리를 모든 이미지에 적용하고,
  `init-cluster.sh` 는 `CLUSTER_IP` 를 반드시 받는다.

## [2.13.0] - 2026-12-22

### Added
- **K8S 점검 화면** — 첫 화면과 왼쪽 메뉴에서 K8S 가 「K8S 운영」과 「K8S 점검」으로 나뉜다. 점검은 클러스터별 통과·실패·경고·AI 진단 수를 한 표로 보여 주고, 히트맵과 점검 항목 관리가 이 화면의 탭이 된다.
  클러스터 화면도 운영·점검으로 나뉘며 머리의 「운영 | 점검」으로 오간다. 옛 점검 주소와 북마크는 새 주소로 넘어간다 (D-303).
- **지역(ZONE) 단계** — K8S 운영·점검은 지역 목록에서 시작해 지역을 누르면 그 지역의 클러스터가 나온다. 지역이 하나뿐이면 바로 클러스터가 나온다. 지역 이름과 순서는 설정 ▸ 운영레벨·지역에서 관리하고, 클러스터 등록·수정에서는 목록에서 고른다 (D-303).
- **접힌 왼쪽 메뉴** — 아이콘에 마우스를 올리면 진한 회색 상자에 이름이 뜨고, 누르면 지역과 클러스터 목록이 옆에 열린다 (D-303).
- 클러스터 화면의 「클러스터 전환」 버튼은 상단바 셀렉트로 합쳤다. 셀렉트는 지역별로 묶어 보여 준다.

## [2.12.0] - 2026-12-22

### Changed
- NIC 튜닝 창에서 Ring buffer 목표를 RX·TX 따로 정한다 — 바꾸는 쪽만 명령에 들어가고, 비우면 그대로 둔다. Ring RX·TX·채널을 각각 최대로 올리는 명령 힌트도 나온다.

## [2.11.1] - 2026-12-22

### Fixed
- **차트메이커 카토그램이 노드 메트릭 색에서 권한 오류로 막히던 문제** — 네임스페이스를 넣은 차트를 카토그램으로 바꾸고 색을 노드 메트릭으로 고르면
  숨은 네임스페이스 값 때문에 그려지지 않았다. 노드 메트릭만 쓰는 차트는 네임스페이스를 보지 않는다.
- **노드 메트릭 차트의 마지막 점에 기간 뒤 값이 섞이던 문제** — 지난 기간을 볼 때 마지막 점이 끝 시각 이후의 보고까지 평균했다. 끝 시각까지의 값만 쓴다.

## [2.11.0] - 2026-12-22

### Added
- **차트메이커에서 노드 메트릭으로 차트 만들기** — 캔들스틱·이중 축·호라이즌·카토그램에서 PromQL 대신 노드 메트릭을 목록에서 골라 그린다. Prometheus 가 없는 클러스터도 되고, 한 차트에 PromQL 과 섞을 수 있다.
  노드 메트릭 화면의 추이 옆 「차트」를 누르면 그 메트릭을 모든 노드로 비교하는 차트가 바로 열린다. 볼 수 있는 기간은 노드 메트릭 이력 보관 시간(기본 6시간, 설정에서 72시간까지)이다 (D-302).

### Changed — 디자인 일관성 정리 2차 (R-4 17차)
- 표 머리글 칸을 공용 모양(`SHEET_TH`)으로 맞췄다 — 화면마다 82가지였던 머리글이 같은 바탕·글자 크기·굵기·높이가 됐다. 직접 조립한 머리글은 `check_sheets.py` 가 막는다(D-300). 이 표들도 시트 행 간격(행 사이 3px·행 바탕, D-295)을 따른다.
- 인증 방식·실행 방식·언어·보기 방식 등 손으로 만든 분절 토글 25곳을 공용 `SegTabs` 로 바꿨다 — 선택 표시가 다른 화면의 탭과 같은 미끄러지는 표시자가 됐다(D-301).

## [2.10.0] - 2026-12-22

### Added
- **노드 상태 판정과 기록**(노드 메트릭 ▸ 상태) — 30초마다 노드를 정상·경고·위험·미확인·유지보수로 판정하고, 문제가 생기고 심해지고 풀린 기록을 90일 남긴다. 24시간·7일·30일 시간대와 정상 비율이 보인다.
  판정은 에이전트 무응답, K8S NotReady, 에이전트 없음, 커널 기준 위반, 메트릭 기준 초과(연속 N회)를 본다.
- **노드 알림**(노드 메트릭 ▸ 알림) — 문제 발생·악화·복구를 고른 역할의 알림 종으로 보내고, 각자 메일·메신저를 더할 수 있다. 같은 문제는 한 번만, 여러 노드의 같은 문제는 하나로 묶어 보내며 유지보수 중인 노드는 보내지 않는다.
  규칙과 기준은 화면에서 고친다. **처음에는 꺼져 있다** — 기록을 보고 기준을 맞춘 뒤 관리자가 「보내기」를 켠다 (D-299).
- 상태 비율·이벤트·알림 수 메트릭 9개(모두 100개). PEP 서버가 판정 기록에서 읽으므로 에이전트를 다시 배포하지 않는다.

## [2.9.0] - 2026-12-22

### Added
- K8S ▸ NIC 의 LACP 칸이 team(teamd)·OVS 본딩도 읽는다 — SSH 수집 때 `teamdctl`·`ovs-appctl` 로 조회하고, 명령 경로는 NIC 설정에서 바꾼다.
  집계에 들지 못한 하위와 스위치 협상 실패도 경고한다. 읽지 못하면 이유를 hover 로 보인다.

## [2.8.0] - 2026-12-22

### Added
- K8S ▸ NIC 탭에서 인터페이스마다 Ring buffer·채널을 튜닝하는 새 창 — SSH 로 명령을 치고 결과를 보며, 진행 단계·명령 힌트·실행 전 확인 팝업·
  자동 원복 타이머를 갖췄다 (D-298).
- NIC 시트에 노드 IP 열(검색·CSV 포함).

### Changed
- NIC ▸ DIFF 의 Node·Iface 칸은 묶음이 커도 한 줄로 줄여 시트가 옆으로 길어지지 않는다.

### Fixed
- NIC ▸ DIFF 에서 줄을 누르면 전체 탭으로 넘어가던 문제 — 그 자리에서 소속 NIC 를 펼친다.
- 노드 수집(NIC·커널 파라미터·kubelet·containerd·etcd·인증서)이 실패하면 토스트가 두 번 뜨던 문제.
- LACP 를 읽지 못한 NIC 이 이유 없이 빈칸이던 문제 — 상위 인터페이스(team·OVS 등) 이름과 이유를 보인다. 일반 사용자 SSH 수집에서도 활성 Aggregator 를 읽는다.

## [2.7.0] - 2026-12-22

### Added
- **노드 메트릭**(K8S 허브 ▸ 노드 ▸ 메트릭) — 노드 에이전트가 CPU·메모리·파일시스템·디스크 입출력(디스크마다)·네트워크(NIC마다)·TCP 연결·시스템·에이전트 값 91개를 보고 주기(15초~)마다 보낸다. 값을 누르면 추이와 명령·원문·꺼낸 값·계산·판정 과정이 보인다.
  관리자는 명령·계산식·기준을 고치고, 원문에서 숫자를 눌러 새 메트릭을 만들고, 기본값으로 되돌릴 수 있다. 정의를 바꿔도 에이전트를 다시 배포하지 않는다. **노드 에이전트 2.2.0 이상**이 필요하다.
- 노드 표에 CPU·메모리·디스크 사용률 열(표에 보일 메트릭은 관리자가 고른다).

### Fixed
- K8S 인스펙터의 K8S API 점검 항목이 모두 「수집 실패」(`'tuple' object has no attribute 'data'`)로 나오던 문제 — 응답 본문을 제대로 읽는다.
- K8S 허브 ▸ 상태 ▸ 노드 OS 의 「최근 OS 파라미터 변경」·인스펙터 완료 시각이 한국 시간보다 9시간 이르게 보이던 문제.

## [2.6.0] - 2026-12-22

### Changed
- K8S ▸ NIC 탭의 버튼을 「수집」 하나로 모았다 — 「다시 읽기」를 없애고 시트가 1분마다 스스로 갱신된다. 마지막 보고 시각이 수집 버튼 옆에 보인다.
- K8S 화면의 수집·CSV·다시 읽기 버튼을 기호만 남긴 입체 버튼(얕은 그림자, 누르면 눌림)으로 바꿨다. 이름은 마우스를 올리면 보인다 (D-296).

## [2.5.0] - 2026-12-22

### Changed
- 표(시트) 행 사이에 3px 공백을 두고 행마다 옅은 회색 바탕을 깔았다 — 행 구분선 대신 공백으로 줄이 나뉜다. 공용 시트 칸을 쓰는 모든 표에 한 번에 적용된다 (D-295).

## [2.4.1] - 2026-12-22

### Changed
- K8S ▸ NIC 탭에서 「실시간」(1분 자동 갱신) 버튼을 뺐다. 「수집」은 서비스 구성으로 넘어가지 않고 이 화면에서 SSH 수집 창을 연다(operator 이상). 탭 행의 「다시 읽기」가 NIC 시트도 다시 읽는다.

### Fixed
- NIC 수집이 끝나도 NIC 탭·서비스 구성 ▸ NIC 상태가 옛 값으로 남던 문제 — 수집이 끝나면 바로 다시 읽는다.
- NIC 수집에서 인터페이스를 하나도 못 읽은 노드가 「저장」으로 처리되며 이전 값이 지워지던 문제 — 실패로 알리고 이전 값을 남긴다.

## [2.4.0] - 2026-12-21

### Added
- DevOps 홈의 NEXUS 카드를 누르면 공통 서비스에 등록된 Nexus 웹 화면이 새 탭으로 열린다(첫 http/https `endpoint_url`, 클러스터 내부 `*.svc` 주소 제외). 카드 이름 옆에 새 탭 표시가 붙고, 등록된 주소가 없으면 지금처럼 공통 서비스 Nexus 화면으로 간다.

## [2.3.0] - 2026-12-21

### Added
- 문서 관리에 문서 트리(끌어 놓아 상위 변경)와 서비스 × 유형 매트릭스를 넣었다 — 문서마다 유형(SOP·작업 이력·장애 대응·운영 작업·설계·회의·기타)과 서비스를 고른다 (D-287).
- 문서 공개 범위(파트 공유·나만 보기)와 작성자 표시 여부를 문서마다 정한다 — 나만 보기 문서는 목록·검색·AI 검색·Confluence 에서도 소유자·관리자만 본다 (D-288).
- 편집기에 draw.io·Mermaid(UML)·HTML 임베드 블록을 넣었다 — 파일 가져오기(.drawio·.svg·.html), 크기는 수치 입력과 끌기, 이미지도 크기 조절. draw.io 편집은 문서 연동에서 사내 draw.io 주소를 넣으면 열린다 (D-289).
- 문서 템플릿 화면(`/documents/templates`) — 파트 템플릿을 함께 고치고, 기본 템플릿은 복사해 고친다. 편집기 템플릿 메뉴에 파트 템플릿이 먼저 뜬다 (D-290).
- 문서 이력·댓글 — 저장마다 이전 본문이 남고 열람 화면 「이력」에서 보고 되돌린다. 「댓글」 탭 추가 (D-291).
- 작업·장애 기록 화면(`/documents/work`) — 업무 관리의 작업·이슈를 서비스별로 보고 한 건을 문서로 정리한다 (D-292).
- AI 정리 제안함(`/documents/proposals`) — 고른 문서로 LLM 이 요약·SOP·FAQ·장애 회고 초안을 만들고, 고쳐서 승인하면 문서가 된다 (D-293).
- 문서 연동 화면(`/documents/settings`) — 위계를 폴더로 담은 zip 내보내기·가져오기(.md·.html), 사내 메신저 알림 채널(승인·장애 문서·열람 화면 「공유」), draw.io 주소 (D-294).
- **업그레이드 주의**: 처음 뜰 때 `work_guides` 에 `doc_type`·`service_key`·`visibility`·`show_author`·`created_by`·`work_item_id` 컬럼을 더하고 `doc_templates`·`work_guide_versions`·`work_guide_comments`·`doc_proposals` 테이블을 만든다. 기존 문서는 모두 「파트 공유」로 시작한다.

## [2.2.2] - 2026-12-21

### Removed
- 파드 병목 진단(`/pod-bottleneck`, 클러스터 화면 진단 ▸ 파드 병목)을 지웠다 — 화면·실행 상세·API·프로브 (D-286).
- **업그레이드 주의**: 새 버전이 처음 뜰 때 `bottleneck_runs` 테이블(지난 진단 기록)을 DROP 한다. 남길 기록이 있으면 업그레이드 전에 백업한다.

## [2.2.1] - 2026-12-21

### Changed — 디자인 일관성 정리 1차 (R-4 17차)
- 모서리 클래스를 값마다 이름 하나로 맞췄다 — `rounded-md`→`rounded-xl`, `rounded-sm`→`rounded`, `rounded-2xl`→`rounded-lg`(같은 값이라 화면은 그대로). 별칭은 ESLint 가 막는다(D-281).
- 화면마다 따로 조립하던 주·위험·아웃라인 버튼 137개를 공용 버튼 모양(`buttonVariants`)으로 바꿨다 — 높이 32px, 굵기·여백·모서리가 같아졌다(D-282 1차).
- 공용 버튼이 비활성일 때도 마우스오버 사유(권한 부족·비활성 잡 등)가 뜬다 — 비활성 버튼이 포인터를 막던 설정을 뺐다.
- 대화상자 뒤 어두운 막을 한 농도(`bg-black/50`)로 맞췄다(D-283).
- 입력 상자 8곳을 공용 입력 모양으로, 차트 8개의 축·툴팁·범례를 공용 상수로(축 글자 12px), 메뉴의 고정 px 글자를 화면 밀도 설정을 따르는 크기로 바꿨다(D-284).

## [2.2.0] - 2026-12-21

### Added
- K8S 상세 관리 리소스 서랍에 「조사」 탭을 더했다(Deployment·StatefulSet·DaemonSet·Pod·Service). 「조사」를 누르면 파드 상태·Warning 이벤트·문제 파드 로그(재시작했으면 이전 로그)·최근 7일 변경 기록·Service 경로 판정을 읽어 발견 시트(발견·근거·출처)를 만들고, 설정된 분석기(규칙·로컬 LLM·Claude)가 결론·제안을 쓴다. 출처를 누르면 근거가 있는 탭으로 간다. 클러스터는 바꾸지 않고 제안은 복사만 한다. 분석기가 실패해도 발견은 보이고 결론은 「대체 결과」로 표시된다. 감사 로그 `k8s.investigate`. API `GET /k8s/{id}/resources/{kind}/{ns}/{name}/investigate`.

## [2.1.1] - 2026-12-20

### Removed
- 표준 작업 가이드 화면(`/work-guides`)을 지웠다 — 문서 작성·수정·삭제는 문서 관리의 `/documents/guide/new`·`/documents/guide/:id/edit` 에서 한다(열람 화면에 「편집」「하위 문서」). 옛 주소는 redirect, 문서 데이터는 그대로다 (D-278).
- DevOps Q&A(운영 노트보드 `/ops-notes`)를 지웠다 — 화면·API·AI 검색 출처·어시스턴트 도구(`ops_notes_search`)·문서 관리 색인에서 빠진다 (D-279).
- 주요 명령어(`/commands`)를 지웠다 — 화면·API·문서 관리 색인에서 빠진다 (D-280).
- **업그레이드 주의**: 새 버전이 처음 뜰 때 `ops_notes`·`command_entries` 테이블과 운영 노트 공감(reactions)을 DROP 한다. 남길 데이터가 있으면 업그레이드 전에 백업한다.

## [2.1.0] - 2026-12-20

### Changed
- 디자인 규칙 중 장식 금지(그라디언트·hover 떠오르기·큰 그림자·blur·`transition-all`)와 토큰만 쓰기(raw hex·고정 팔레트·흑백 고정색)를 문서와 ESLint 에서 걷었다(D-277).
- DevOps 홈(`/`) 서비스 카드 위에 히어로를 넣었다 — 제목 「DEVOPS MANAGER」·키워드 한 줄·「찾기」 칸(누르면 Ctrl/⌘+K 화면 검색이 열린다). 홈에서는 상단바 밑줄을 뺐다.
- DevOps 홈 히어로 제목 「DEVOPS MANAGER」에 천천히 흐르는 그라디언트 글자를 입혔다(움직임 줄이기 설정이면 멈춘다).
- 메인 레일의 접기 버튼(≫ ↔ ≪)과 하위 메뉴 화살표(› ↔ ⌄)가 돌지 않고 선 모양이 바뀌며 넘어간다(`common/MorphChevron`).
- 메인 레일 왼쪽 위 홈 버튼을 말랑한 3D 클레이 모양(강조색 파스텔, 누르면 눌림)으로 바꿨다.

## [2.0.2] - 2026-12-19

### Changed — 큰 화면 파일 분할

- 1,300줄이 넘던 화면 파일 6개(K8S 관리·노드 일괄 실행·LLM 설정·CIDR 계산기·시트 편집기·워크플로우 보드)를 `components/<화면>/` 하위 파일로 나눴다. 동작·화면은 그대로다.
- 화면 회귀(visual) 대상에 위 화면 5개를 더했다(노드 일괄 실행은 기존 대상).

## [2.0.1] - 2026-12-19

### Fixed
- K8S 클러스터 ▸ 상태의 「지금 문제」·「점검」 행이 「클.」·「C..」처럼 잘려 보이던 문제 — 상태 원을 없앤(D-266) 뒤에도 18px 첫 열이 남아 글자가 그 열에 들어갔다.
- 화면 회귀(visual) 기준 이미지를 D-266(둥근 모서리·굵은 라벨·색 글자)에 맞춰 갱신. 둥근 모서리 안티앨리어싱이 래스터 스레드 타이밍에 따라 1~4px 흔들려
  간헐 실패하던 것을 Chromium 단일 래스터 스레드로 고정(`playwright.config.ts`).

## [2.0.0] - 2026-12-19

### Changed — v2 시작
- **메이저 버전으로 올린다.** 1.176.1 에서 화면·API·테이블을 지운 변경(D-269 ~ D-275: 테마 2종, 온톨로지·기술 동향, 토폴로지 6화면, Cilium 데이터패스·BPF 노드 에이전트, 마인드맵)이 하위호환을 깨기 때문이다. 기능 변경은 없다 — 내용은 1.176.1 노트를 본다.
- 1.176.0 이하에서 올리면 지운 기능의 테이블이 부팅 때 삭제된다. 올리기 전에 Settings ▸ 백업 / 복구로 백업하고, 클러스터에 깔아 둔 `pep-bpf-agent` DaemonSet 은 직접 지운다.
- 1.176.1 노트의 TCPDUMP 위치 정정: K8S 허브 「콘솔」 탭(etcdctl·k9s·SSH 다음)에 있다.

## [1.176.1] - 2026-12-19

### Removed — 마인드맵 (D-275)
- 마인드맵 화면(`/mindmap`)과 API 를 지웠다. 「지식·문서」 메뉴와 문서 관리 표·「새 문서」 종류에서도 빠진다.
- 업그레이드하면 `mindmaps`·`mindmap_nodes` 테이블을 지운다 — 필요하면 업그레이드 전에 백업한다.

### Removed — Cilium 데이터패스 · BPF 노드 에이전트 (D-273)
- K8S 허브 「진단」의 Cilium 데이터패스 뷰와 Rust 노드 에이전트(`pep-bpf-agent`)를 지웠다. 배포 매니페스트(`deploy/k8s/cilium-bpf-agent/`)·`bpf-agent` 이미지 빌드·`CILIUM_BPF_AGENT_TOKEN` 도 빠진다.
- 업그레이드하면 `cilium_bpf_agents`·`cilium_datapath_runs` 테이블을 지운다. 클러스터에 깔아 둔 에이전트 DaemonSet 은 직접 지운다(`kubectl delete -k deploy/k8s/cilium-bpf-agent` — 이전 버전 체크아웃에서).

### Removed — 토폴로지 화면 6개 (D-272)
- 인프라 토폴로지·서비스 토폴로지·서비스 아키텍처·서비스 모듈 관계도·패킷 흐름 분석·Cilium BPF 추적을 지웠다. 사이드바 「토폴로지」 그룹도 없어진다.
- 업그레이드하면 `service_arch_*`·`service_topology_*` 테이블을 지운다. 문서 관리의 「아키텍처」 문서와 LLM 용도 「아키텍처 문서」도 함께 빠진다.
- tcpdump 는 남는다 — K8S 허브 「진단」의 **TCPDUMP** 뷰(`/tcpdump`)에서 여러 지점 동시 캡처와 노드 한 곳 캡처를 함께 쓴다. API 는 `/api/v1/tcpdump` 로 옮겼다(옛 `/api/v1/topology-trace/tcpdump*`).

### Removed — 온톨로지 그래프 · 기술 동향 (D-271)
- 두 화면과 API, 수집 작업(매일 기술 동향 수집)을 지웠다. 업그레이드하면 `ontology_*`·`trend_*` 테이블을 지운다 — 필요하면 업그레이드 전에 백업한다.
- AI 검색 근거에서 「구성변경 영향분석」이 빠지고, LLM 설정에서 「기술 트렌드 요약」 용도가 빠진다. LLM 위키는 그대로다.

### Removed — 테마 18종 → 2종 (D-269)
- 바탕 테마를 Manager 클래식(라이트, 기본)과 다크 두 가지로 줄였다. 테마 갤러리·강조색 6종·그림 테마를 뺐다.
  예전에 고른 테마는 다크 계열이면 다크로, 나머지는 Manager 클래식으로 열린다.

### Fixed
- **백엔드 부팅 경로의 미정의 이름** — `app/main.py` 의 projects 테이블 마이그레이션 실패 분기(`logger`)와 Isilon builtin 명령 시드의 무효 명령 분기(`_startup_log`)가 그 분기를 탈 때 원래 원인 대신 `NameError` 를 내던 것을 고쳤다(`uuid` 타입 주석도 import). `tests/test_main_undefined_names.py` 가 `pyflakes` 로 `main.py` 의 undefined name 을 막는다.

## [1.176.0] - 2026-12-19

### Changed — 마이크로 인터랙션 (D-268)
- 모션을 최소로 두지 않는다. 디자인은 그대로 두고 움직임만 더했다 — 버튼을 누르면 살짝 줄었다 튕기듯 돌아오고, 분절 탭은 선택 표시자가 미끄러지며,
  요약 숫자는 값이 바뀌면 굴러간다. 팝오버·툴팁·다이얼로그는 누른 쪽에서 자라나고, 팝업·토스트는 여는 도중 닫으면 그 자리에서 바로 되돌아간다.
  홈 런처 타일은 마우스를 올리면 테두리가 강조색 네온처럼 은은하게 빛나고, 레일 접기 아이콘은 돌며 바뀐다. 「+」 버튼은 라벨을 펼치고,
  마법사는 진행 방향으로 넘어가며, 정렬한 표는 행이 새 자리로 미끄러진다. 「정상 N개」는 그 자리에서 펼쳐진다.
  운영 노트(Q&A) 삭제는 확인 창 대신 「되돌리기」 토스트 — 되돌리면 원래 자리로 돌아오고, 토스트가 닫힐 때(시간 만료·닫기·새 토스트에 밀려남) 실제로 지운다 — 토스트가 보이는 동안은 언제든 되돌릴 수 있다(`Toast` `onClose`).
  OS 「동작 줄이기」 설정은 그대로 따른다.

## [1.175.0] - 2026-12-19

### Added
- **K8S 인스펙터 ▸ 모범 사례** — 워크로드(Deployment·StatefulSet·DaemonSet·CronJob) 파드 템플릿을 규칙 9개(root 실행·특권·호스트 네임스페이스·hostPath 쓰기·limits/requests 없음·readiness 없음·latest 태그·PDB 없음)로 판정한다. 문제만 시트로, 정상은 접는다. 규칙 끄기·제외 네임스페이스는 「규칙」(admin, AppSetting `k8s_audit.settings`).
  Backend: `GET /k8s/{id}/audit/best-practices` · `GET|PUT /k8s-audit/settings`.
- **K8S 인스펙터 ▸ 업그레이드 영향** — 목표 버전까지 올리면 제거되는 API 를 쓰는 리소스(managedFields·last-applied 기준)와 Helm 릴리스 매니페스트, 단계별 제거 API, kubelet 버전 차이를 보인다.
  Backend: `GET /k8s/{id}/audit/upgrade?target=1.NN`.
- **K8S 상세 관리 서랍 ▸ 경로 탭**(Service·Ingress) — Ingress → Service → EndpointSlice → Pod → 컨테이너 포트를 구간별로 판정한다(준비된 엔드포인트 0·라벨 맞는 Pod 없음·targetPort 불일치, 적용 NetworkPolicy 수).
  Backend: `GET /k8s/{id}/resources/{kind}/{ns}/{name}/path`.
- **읽기 전용 MCP 서버** — 외부 AI 클라이언트가 `POST /api/v1/mcp`(Streamable HTTP, JSON 응답)로 클러스터 목록·리소스 정의(Secret 값은 해시)·변경 기록·모범 사례·업그레이드 영향·경로 진단을 조회한다. 쓰기 도구는 없다. 설정 ▸ MCP 에서 켜고(기본 꺼짐) 도구를 허용하며, 토큰은 각자 발급(원문은 한 번만, SHA-256 해시만 저장)하고 토큰 소유자의 클러스터 read 범위를 따른다. 호출은 감사 로그 `mcp.tool_call`.
  Backend: 새 테이블 `mcp_tokens` · `GET|PUT /mcp/settings` · `GET|POST /mcp/tokens` · `DELETE /mcp/tokens/{id}`.

## [1.174.1] - 2026-12-19

### Added
- **관측 카탈로그 ▸ K8S 7계층 신호 시드** — 관측 카탈로그에 「K8S 7계층」 모듈과 기본 신호 24개(카테고리 L1~L7 — node-exporter·kube-state-metrics·cilium·ingress-nginx·coredns·blackbox·cert-manager)를 모듈을 처음 넣는 부팅에 한 번 시드한다(운영자가 지운 신호는 되살리지 않음). 관측 지표 화면이 제거돼(1.168.1) 계층 화면은 이 PR 에서 뺐고, 목표·완료 기준·금지선과 화면 목업은 `docs/OBSERVABILITY_7LAYER_PLAN.md` 에 남겼다.

### Changed
- **표 규격 통일(D-267)** — 게시판형·엑셀형 표의 머리글·칸 클래스를 공용 `components/ui/sheet.ts`(`SHEET_TH`·`SHEET_TD`·`SHEET_TD_TOP`)로 모았다. DevOps Manager·서비스 구성·외부 서비스·DC 인벤토리·공통 서비스·TCPDUMP 등 20개 파일의 표가 같은 머리글 높이·배경·정렬로 보인다. CI 가 `scripts/ui/check_sheets.py` 로 파일별 지역 `TH/TD` 정의를 막는다.

## [1.174.0] - 2026-12-19

### Added — TCPDUMP 여러 지점 동시 캡처
- K8S 클러스터 ▸ 진단 ▸ **TCPDUMP**(`/manager/clusters/:id/tcpdump`) — 출발지·경유지 노드와 백엔드 파드에서 동시에 tcpdump 를 뜨고,
  출발 포트를 고정한 테스트 호출(nc·curl·직접)로 호출 × 지점 시트를 만들어 유실 구간("lb → api-a 구간 유실")·RST·파드 응답 없음을 판정한다.
  단계 칩(SSE)·명령 미리보기·클러스터별 프리셋(자격증명 없음). API `POST /topology-trace/tcpdump/multi/{plan,stream}`·`/tcpdump/pods`·`GET|PUT /tcpdump/presets`,
  서비스 `services/tcpdump_multi.py`, 감사 `tcpdump.multi`·`tcpdump.presets`. 패킷 흐름 분석 ▸ 원격 tcpdump 탭에서 링크.
- `StepRail` `orientation="horizontal"` — 한 줄 단계 칩 + 화살표(현재 = 강조색 채움, 끝남 = 옅은 강조색, 이후 = 회색 테두리).
- **ⓘ 아이콘 없앰** — `InfoHint` 가 아이콘을 그리지 않고, 놓인 자리의 라벨·머리글·제목에 hover·키보드 포커스 툴팁을 붙인다(214곳 호출부는 그대로, 스크린리더는 `aria-describedby`).
- **모서리 기본 둥글게** — 버튼·입력 6px, 카드·대화상자 8px. 저장돼 있던 「각진」은 1회 둥근 모서리로 옮기고, 각진 모양은 설정 > 화면 「모서리」에서 고른다.
- **라벨·표 머리글 굵게** — 머리글 상수 27·`<th>` 92·필드 라벨 203곳을 `font-semibold text-foreground` 로.
- **상태 원 대신 색 글자** — `LevelIcon` 을 없애고 DevOps Manager·K8S 인스펙터·Ansible 결과·K8S 변경·관계 표의 상태 열을 걷었다. 이상 행은 이름·사유가 상태색 글자(스크린리더용 레벨 이름 포함). 글자가 있는 `StatusBadge` 도 원을 그리지 않는다.
- 남은 것: 글자 없이 상태 원만 쓰는 자리(`CIRCLE_ICON`·`StatusDot`·`StatusIcon` 등 약 60개 파일)는 2차에서 자리별로 바꾼다.

## [1.173.0] - 2026-12-19

### Changed — K8S MANAGER ▸ NIC 탭 캔버스 반영
- NIC 탭 빛 번짐에서 바이올렛을 뺐다(파랑·청록 두 겹, `NIC_GLOW_BG`). 랜딩 배경은 그대로.
- 클러스터 선택 메뉴를 반투명(카드 40% + 배경 흐림)으로 바꾸고, 폭은 고정 240px 대신 트리거 폭에 맞춘다.

## [1.172.0] - 2026-12-19

### Added — 어시스턴트 `doc_get` 도구·`docs_search` 필터
- `docs_search` 필터 `kind`(종류 목록)·`service`(서비스·클러스터 이름 일부 — 서비스 축이 생기기 전까지 분류·제목에서 찾음).
- 새 도구 `doc_get`(지식, 읽기) — 문서 본문을 절(`heading`, 인용의 절 경로 그대로)·줄 범위(`lines` 12-30)로 읽는다. HTML 문서는 제목을 살린 평문으로 읽고, 가시 범위는 열람 화면과 같다. 읽은 부분도 「인용 문서」 시트에 절·줄 범위로 남는다.
- 유형 필터는 유형 축(설계 `documents-hub` §7 결정 3) 뒤로 미룬다.

## [1.171.1] - 2026-12-19

### Removed — K8S MANAGER 「모든 문제」 탭
- K8S MANAGER 탭줄에서 「모든 문제」를 뺐다(탭 = 상태 · 구성 · NIC). 문제는 상태 탭 클러스터 시트(문제 먼저)와 클러스터 화면 상태 탭에서 본다.
  옛 주소 `/manager?tab=issues` 는 상태 탭으로 열린다.

## [1.171.0] - 2026-12-19

### Changed
- **움직임은 최소, 반응은 즉시** — 툴팁은 앱 전체가 한 그룹이라 머리글 ⓘ 를 훑을 때 첫 툴팁만 기다리고 이후는 바로 열린다. 버튼(`ui/button`·Manager `BTN`)은 누르는 동안 색이 한 단계 짙어진다. 진행 막대는 width 대신 transform 으로 움직이고 0.5초에서 0.3초로 짧아졌다. CIDR 계산기 슬라이더 채움은 손을 바로 따라온다. 디자인 스킬 `pep-ui-design` 원칙 4·`DESIGN_SYSTEM.md` §7(코드 토큰 값으로 정정).

### Fixed
- **토스트가 읽는 중에 사라짐** — 마우스·포커스가 토스트 위에 있는 동안 자동 닫기를 멈춘다(오류 토스트의 요청 ID 복사 중 사라지던 문제). 닫힐 때는 들어올 때보다 짧은 퇴장 애니메이션이 붙는다.

## [1.170.1] - 2026-12-19

### Removed
- **미사용 클러스터 상세 화면 코드 정리** — 2026-12-02 클러스터 화면 「개요」 탭에서 빠진 뒤 어디서도 열리지 않던 `ClusterDetailPage.tsx` 와 그 화면만 쓰던 코드(`components/ops-check/`, `components/dashboard/` 의 애드온·현황 아이템 카드·점검 이력 히트맵, `hooks/useClusterItems.ts`, 관련 hook 15개·API 함수 20개·타입 15개)를 지웠다. 화면 동작 변화는 없다(`/clusters` 는 그대로 노드 탭으로 이동). 백엔드 API 는 그대로다.
- **미사용 예전 홈 대시보드 코드 정리** — 라우트에 연결되지 않던 `HomeDashboard.tsx` 와 그 화면만 쓰던 코드(점검 매트릭스 표·항목 등록 마법사·설정·도움말·수행 로그 창, 당일 스케줄·주간 진행 현황·월간 달력·담당자별 할일, `homeStore`·`useServiceCatalog`·`Sparkline`·`i18n/format`·`statusColors`, 쓰이지 않던 hook·API 함수·타입)를 지웠다. 설정 ▸ 화면 UI 설정에서 아무 화면에도 영향을 주지 않던 항목(기본 홈 탭·스케줄 배경색·주간 막대 투명도/글자색·실행 로그 표시)을 뺐다. 백엔드 API 는 그대로다.

## [1.170.0] - 2026-12-19

### Added — K8S MANAGER ▸ NIC 탭 DIFF(설정 묶음)
- 시트 머리 행에 「전체 | DIFF」 탭. DIFF 는 Ring·채널·LACP 설정이 같은 NIC 를 한 줄로 묶어(전체 탭과 같은 열) 설정이 몇 갈래인지 보여 주고,
  노드 이름은 이어지는 번호를 한 줄로 접었다가 ⌄ 로 펼친다. 줄을 누르면 전체 탭이 그 묶음만 보인다(띠의 × 로 해제).
- 머리 행의 「노드 N · NIC N · 보고 시각」 글자와 머리글 옆 필터 값·정렬 화살표를 뺐다 — 정렬·필터가 걸린 열은 머리글 색으로 표시.

## [1.169.2] - 2026-12-19

### Removed

- **DevOps 홈 ▸ OBSERVABILITY 바로가기 제거** — 관측 지표 화면(`/observability`)을 지운 뒤에도 남아 있던 홈 카드와 메인 레일 아이콘을 뺐다(서비스 5종). `docs/OBSERVABILITY_GUIDE.md` 는 화면 없이 남은 백엔드 API·push 수집기·지표 카탈로그 기준으로 고쳤다.

## [1.169.1] - 2026-12-19

### Changed — CHANGELOG 아카이브
- `CHANGELOG.md` 의 1.99.0 이전 기록(176개 버전)을 `docs/changelog/archive-v1.0-1.99.md` 로 원문 그대로 옮겨 690KB → 160KB 로 줄였다. 릴리즈 노트·버그 픽스 로그 패널은 아카이브도 읽어 이전과 같은 이력을 보여준다(이미지 빌드 시 `backend/changelog/` 로 복사).
- 릴리스 섹션 보호 검사가 아카이브로 그대로 옮긴 섹션은 변경으로 보지 않는다.

## [1.169.0] - 2026-12-19

### Added — Helm 백엔드 추가 볼륨 (`backend.extraVolumes`·`extraVolumeMounts`)
- Helm 차트 백엔드 Deployment 에 `backend.extraVolumes`·`backend.extraVolumeMounts` 를 추가했다. 폐쇄망에서 사내 IAM 이 사내 CA 를 쓰는 https 일 때 CA Secret 을 마운트해 사내 토큰 SSO 「CA 번들」로 쓴다(D-264). 기본값은 빈 목록이라 기존 배포의 렌더링 결과는 그대로다. 예시는 `values-airgap.yaml` 주석, 설명은 `docs/DEPLOY_GUIDE.md` values-airgap 표.

## [1.168.3] - 2026-12-19

### Changed
- 클러스터 관리(`/cluster-manage`)·정보 수정(`/cluster-manage/:id/edit`)을 시트·hover 설명 규칙에 맞췄다 — 상태 첫 열, 행 상태색·아이콘 타일 제거, K8S·Cilium 버전 열 분리, 한 줄 행(상세는 hover). 재수집 미리보기는 바뀐 필드만 시트로(변경 없음은 접힘), Cilium 설정은 키 | 값 시트 + 검색, 수정 화면은 라벨 | 입력 행과 NIC·CIDR 시트 입력.

## [1.168.2] - 2026-12-19

### Fixed — white·black 고정색 정리 + lint 잠금 (D-265)
- 업무 등록·수정의 제목 입력이 다크 테마에서 흰 상자로 뜨던 문제를 고쳤다. 다른 입력칸과 같은 테마 색을 쓴다.
- 서비스 사이드바 툴팁, 표 스타일 스위치, 표 헤더 기본 배경을 테마 토큰으로 바꿨다. 스위치는 꺼짐 상태가 다크 테마에서도 보인다.
- ESLint 가 white·black 고정색(`text-white`·`bg-white`·`bg-black` 등)을 막는다. 예외는 모달 스크림 `bg-black/N` 과 유색 배경 위 `text-white` 뿐(`DESIGN.md` §1.3).

## [1.168.1] - 2026-12-19

### Fixed — 컨테이너 권한 축소·probe 보강 (dev·kind 먼저)

- 새 컴포넌트 `deploy/k8s/components/hardening` 을 dev·kind overlay 에 켰다. 모든 파드에 seccomp RuntimeDefault, 모든 컨테이너에 권한 상승 금지·capability 전부 제거(nginx·postgres·blackbox 는 필요한 것만 다시 허용), 이미지가 지원하는 redis·grafana·prometheus·exporter·init 컨테이너는 비루트로 돈다. prod·airgap·Helm 은 아직 바뀌지 않았다.
- celery-worker·celery-worker-llm liveness 가 다른 워커의 응답으로도 통과하던 것을 자기 노드만 ping 하게 고치고 readiness 를 더했다. node-exporter·blackbox-exporter probe, grafana-renderer liveness 를 추가했다. 설정 근거: `docs/DEPLOY_GUIDE.md` §컨테이너 보안 설정.

### Removed

- **DevOps Manager 상단 메뉴 「차트」 제거** — 클러스터 추이·관측 지표·실시간 이벤트 화면과 그 화면 전용 프런트엔드 코드(PromQL 메트릭 카드 패널 포함)를 지웠다. 옛 주소(`/cluster-trends`·`/observability`·`/k8s-events`, 클러스터 화면 `trends`·`metrics`·`events` 뷰)는 클러스터 상태 탭으로 이동한다.
- **클러스터 화면 점검 ▸ 점검 항목·OS 파라미터 감시 화면 제거** — 옛 주소 `checks` 는 K8S 인스펙터로, `os-param-watch` 는 상태 탭으로 이동한다. 상단 노드 메뉴의 「OS 파라미터 감시」, 서비스 구성의 변경 이력 링크·NIC 상태의 「에이전트 설치 화면으로」 버튼도 뺐다. 백엔드 수집·API 는 그대로다.

## [1.168.0] - 2026-12-18

### Added
- **K8S 상세 관리 ▸ Helm 릴리스 서랍** — 릴리스 「보기」가 리비전·values·비교 서랍을 연다. 리비전 시트(실패·진행 중만 상태색), 리비전별 사용자 values, 두 리비전 비교(values 경로별 이전·이후 + 매니페스트 리소스별 unified diff — Secret 값은 해시만), 이전 리비전으로 **롤백**(operator, 위험 확인, 실패 사유는 toast).
  Backend: `GET /k8s/{id}/helm/releases/{ns}/{name}/history` · `.../values?revision=` · `.../diff?from=&to=` · `POST .../rollback`(operator, 감사 기록 `helm.rollback`). 목록·리비전·values·비교는 helm 바이너리 없이 릴리스 Secret(없으면 ConfigMap)을 K8S API 로 읽는다 — 지금까지 helm 이 이미지에 없어 503 이던 Helm 화면이 동작한다. 롤백만 helm CLI — 백엔드 이미지에 helm 을 넣었다(`HELM_VERSION`·폐쇄망 `HELM_MIRROR_URL`, 받지 못하면 건너뛰고 롤백만 503).
- **K8S 상세 관리 서랍 ▸ 비교 탭** — 같은 리소스를 다른 클러스터들과 맞댄다. 클러스터마다 같음·다름 N·없음·오류(문제 먼저), 행을 누르면 이 클러스터 기준 diff. 정규화는 변경 이력과 같고(Secret 값은 해시) 클러스터가 정하는 값(clusterIP·nodePort·ipFamilies 등)은 뺀다. 볼 권한이 있고 kubeconfig 가 있는 클러스터만, 앞 20개.
  Backend: `GET /k8s/{id}/resources/{kind}/{ns}/{name}/compare`(클러스터별 실패는 그 행에만).

### Added — 화면 스크린샷 회귀 보고 CI

- 프론트엔드를 바꾼 PR 마다 `visual.yml` 이 base·head 프론트를 같은 러너·같은 백엔드로 찍어(13 화면 × `manager`·`dark`) 바뀐 화면을 job summary 에 표로, 원본·diff 이미지를 `visual-diff` 아티팩트로 남긴다. 보고만 하고 PR 을 막지 않는다. 로컬에서는 `scripts/visual/screenshot_diff.py` 로 같은 비교를 돌린다. 앱 동작 변경 없음.

## [1.167.0] - 2026-12-18

### Added — 사내 토큰 SSO 로그인 (D-264)
- 표준(OIDC/SAML)이 아닌 사내 통합로그인을 붙이는 「사내 토큰 SSO 로그인」 설정을 Settings ▸ 접근 제어에 추가했다. SSO 로그인 페이지를 거친 뒤 브라우저에 남은 토큰 쿠키(예: `AMTOKEN`)를 PEP 백엔드가 사내 IAM 검증 API 로 확인하고, 응답의 사번으로 PEP 계정에 로그인한다(없으면 선택적으로 자동 생성).
- 로그인·검증 주소, 복귀 파라미터, 토큰 쿠키 이름, 요청 본문 JSON 템플릿(`{token}`·`{client_ip}`·`{client_id}`·`{service_key}`·`{cookie:이름}`), 응답 경로·성공 판정, Client ID·service key(암호화 저장·백업 마스킹)·CA 번들을 화면에서 넣는다 — DEV/PROD 는 값만 다르다.
- 「연결 확인」은 관리자 브라우저의 토큰 쿠키(또는 직접 넣은 토큰)로 검증 API 를 불러 보고, 토큰처럼 보이는 값을 가린 응답 원문을 보여 줘 경로를 정할 수 있게 한다.
- 「자동 진입」을 켜면 로그인 안 된 사용자를 로그인 폼 없이 SSO 로그인 페이지로 보낸다. 비밀번호 로그인은 `/login?local=1`, SSO 실패로 돌아오면 자동 진입하지 않는다.
- OIDC·토큰 SSO 가 같은 계정 자동 생성 로직(`services/sso_accounts.py`)을 쓴다.

### Added — 문서 허브 1단계: 문서 색인(`/documents`)
- `/documents` 가 문서(WorkGuide)·시트·운영 노트·명령어·마인드맵·위키 페이지·위키 원본·서비스 아키텍처·운영 리포트·트렌드를 한 시트로 보여준다. 종류 칩(볼 수 있는 건수), 상태 필터(확인 필요/정상), 문제 행 먼저·「정상 N개」 접기. 문서 행의 Confluence 게시·다시 가져오기·일괄 재게시는 그대로다.
- `GET /api/v1/docs/index`·`/docs/index/summary` — 종류별 어댑터가 원래 목록 API 와 같은 가시 범위(테넌트·클러스터)를 따른다(`services/doc_index.py`).
- `/docs`(옛 지식 허브)는 `/documents` 로 redirect 하고 `KnowledgeHubPage` 를 지웠다. 서비스×유형 매트릭스는 설계 §7 결정 뒤에 붙인다.
- 통합 문서 계획의 `/assistant/docs` 내용을 문서 허브로 옮겼다: 문서 열람 `/documents/:kind/:id`(본문 + 묻기·관련·정보 — 묻기는 어시스턴트 새 대화에 질문과 문서 본문 첨부를 채운다, 관련은 저장된 임베딩 거리순), 「새 문서」 종류 고르기, 어시스턴트 사이드바 문서 관리 옆 「확인 필요」 건수.
- 어시스턴트 도구 `docs_search`(지식, 읽기) — 가이드·운영 노트·위키·내부 문서는 RAG, 아키텍처 문서·운영 리포트·명령어는 낱말로 찾는다(가시 범위는 문서 허브와 같다). 걸음에 인용 `{kind,id,title,heading,line_range,snippet}` 을 실어 저장하고, 답 아래 「인용 문서」 시트(#·제목·종류·위치)에서 열람 화면 `/documents/:kind/:id` 로 연다. 기본 기능 「파드 장애 분석」「vLLM 튜닝 점검」은 새로 설치할 때 `wiki_search` 대신 쓴다. `wiki_search`·`ops_notes_search` 는 기존 기능 호환을 위해 남긴다.

## [1.166.6] - 2026-12-18

### Fixed — 운영·Helm 배포 Secret 평문 제거

- `deploy/k8s/overlays/prod` 가 `SECRET_KEY`·DB 비밀번호 `CHANGE_ME_IN_PRODUCTION` 을 렌더링해, `cd.yml` 배포 때마다 클러스터의 Secret 을 덮어쓰고 SECRET_KEY 기동 가드에 걸리던 것을 없앴다. prod 는 미리 만든 `k8s-monitor-secret` 을 참조하고, `cd.yml` 이 배포 전에 필수 키와 SECRET_KEY 강도를 확인한다. 예전 `prod-k8s-monitor-secret` 은 이관이 필요하다(`docs/DEPLOY_GUIDE.md` §운영 앱 Secret).
- Helm `values-prod.yaml`·`values-airgap.yaml` 의 평문 값을 없애고 `secrets.existingSecret`(`k8s-monitor-app-secret`)을 참조하게 했다. `values-airgap.yaml` 은 `DEBUG=false` 로 바꿔 기동 가드를 켰다. 기존 Helm 설치는 업그레이드 전에 Secret 을 복사해야 한다(§Helm 앱 Secret).

## [1.166.5] - 2026-12-18

### Fixed — 폐쇄망 배포 Secret 평문 제거

- `deploy/k8s/overlays/airgap` 이 `SECRET_KEY=airgap-secret-key-change-this`·DB 비밀번호 `postgres` 를 평문으로 렌더링하던 것을 없앴다. 앱 Secret 은 `scripts/deploy/deploy-airgap.sh` 가 배포 직전에 무작위 값으로 만들고, 이미 있으면 재사용한다.
- airgap overlay 를 `DEBUG=false` 로 바꿔 SECRET_KEY 기동 가드(기본값·32자 미만이면 기동 거부)를 켰다. 예전 overlay 로 만든 약한 키가 남은 설치는 배포가 멈추고 안내가 나온다 — `ROTATE_SECRET_KEY=1` 로 새 키를 만들면 저장한 자격증명(Jira·Isilon·LLM 키 등)은 다시 입력해야 한다.
- `deploy-airgap.sh` 의 overlay 경로(`k8s/overlays/airgap` → `deploy/k8s/overlays/airgap`)가 깨져 `deploy` 가 동작하지 않던 것을 고쳤다.

## [1.166.4] - 2026-12-18

### Docs — DESIGN.md 명세 요약 제거

- 범용 디자인 스킬용이던 `DESIGN.md` 앞부분 Colors·Typography·Components 명세 요약과 `PRODUCT.md` 의 `impeccable` 스키마 표식을 걷어냈다(D-263). 규격은 `DESIGN_SYSTEM.md`, 불변 규칙은 `frontend/CLAUDE.md` 한 곳에만 둔다. 앱 동작 변경 없음.

## [1.166.3] - 2026-12-18

### Docs — backend/CLAUDE.md 다이어트
- `backend/CLAUDE.md` 의 도메인별 모델 지도(한 줄 최장 3,600자)를 `docs/BACKEND_REFERENCE.md` §Model Families 로 옮기고, 코드 작성 규칙(DC 인벤토리 쓰기 경로·접근 판정)만 남겼다(24KB → 12KB). 앱 동작 변경 없음.

## [1.166.2] - 2026-12-18

### Docs — 디자인 작업 진입점 결정 등록

- 범용 디자인 스킬(`impeccable`·`ui-ux-pro-max`)과 `impeccable-*` 에이전트 아카이브, 화면 작업 진입점 `pep-ui-design` 단일화를 결정 D-263 으로 `docs/DECISIONS.md`·`docs/design/audits/R4-16.md` 에 등록했다. 앱 동작 변경 없음.

## [1.166.1] - 2026-12-18

### Docs — 결정 대장(`docs/DECISIONS.md`)

- 흩어진 D-번호(D-001~D-260)를 한 표로 모으고 현행 여부(유효·대체됨→D-xxx·확인 필요)를 매겼다. 번호가 없던 두 결정을 새로 발급했다 — D-261 실행 로그 패널 제거·오류는 토스트(2026-12-14), D-262 기본 테마 Manager 클래식(2026-12-11).
- 문서끼리 어긋나던 결정을 D-번호 참조로 맞췄다 — `PRODUCT.md`(실행 로그·글꼴 미결정), `DESIGN.md`(기본 테마·글꼴 스택·실행 버튼), `DESIGN_SYSTEM.md`(기본 테마), `docs/SCREENS.md`(폐기된 「실행 로그 / 로그 보기」 서술 78줄).
- 보강: D-134·D-164·D-242·D-245 를 「일부 대체」로 바로잡고 D-001~D-010 결정일(1회차 감사 2026-07-19)을 채웠다. `DESIGN_SYSTEM.md` 머리말의 「테마 4종·기본 `light`」, `DESIGN.md` §1.2 `RunLogPanel` 지표, `SCREENS.md` 실행 로그 표시 설정 문구를 D-261·D-262 에 맞췄다.

## [1.166.0] - 2026-12-18

### Changed — K8S MANAGER ▸ NIC 탭 목업 반영

- 열 순서를 Node · Bond · Iface · 제조사 · Ring RX/TX · 채널 · LACP · 변경 · Link 로 바꾸고, 링크 상태를 맨 뒤 Link 열로 뺐다. 노드 안 행은 bond0 부터 정렬.
- 머리글을 누르면 그 열의 셀렉트가 열린다 — 오름차순·내림차순 정렬과 열 값으로 거르기.
- 전체/문제만 버튼과 기준일 선택을 없앴다. 「변경」은 가장 최근 일 스냅샷(00:30) 대비.
- 실시간 버튼이 켜짐(초록)·멈춤(회색 「멈춤」)을 색으로 구분한다.

## [1.165.0] - 2026-12-18

### Changed
- K8S 화면(`/manager`) 클러스터 시트: 클러스터 이름 옆 개수 배지(구성 문제·AI 이슈)를 뺐다 — 문제는 각 열 칸의 상태 표시로만 보인다.

## [1.164.0] - 2026-12-18

### Added
- **K8S MANAGER ▸ NIC 탭** — 클러스터를 골라 노드 물리 NIC 를 시트 한 장으로 본다: Node · Iface · Bond · LACP(Rate·해시·miimon·Aggregator) · 제조사 · Ring RX/TX 현재·최대 · 채널 · 전일 대비 변경. 문제 노드가 먼저 오고 정상 노드는 접힌다. 머리글을 누르면 그 열로 정렬된다. 실시간(1분마다 갱신, 멈춤 가능)과 기준일(매일 00:30 일 스냅샷, 90일 보관) 두 보기, 검색·문제만·CSV. 노드 에이전트(Python·Rust)와 SSH 수집이 NIC 의 PCI 제조사 ID 를 함께 읽는다. Backend: `GET /nic-watch/clusters/{id}/inventory` · `services/nic_watch/inventory.py` · `models/node_nic_daily.py` · beat `nic-daily-snapshot`. Frontend: `components/manager/ManagerNicTab.tsx` · `lib/landing.ts`(홈과 같은 뒤 빛 번짐).

## [1.163.0] - 2026-12-18

### Changed
- 글꼴: 전 화면·새 화면 Pretendard 고정 — 설정 > 화면 UI 설정 > 페이지 스타일의 폰트 선택(Outfit·Geist·명조 등)을 없애고 예전에 저장된 페이지 글꼴은 무시한다. Outfit·Geist 번들 삭제, 시트 인쇄도 Pretendard, ESLint 가 다른 글꼴 지정(`font-serif`·`font-[..]`·`font-family`)을 막는다(고정폭·시트 셀 글꼴만 예외).
- K8S 화면(`/manager`): 「AI 운영」 탭과 「DevOps 서비스」 카드를 화면에서 뺐다 — 클러스터 시트가 전체 폭을 쓴다. AI 운영·DevOps 서비스 목록은 알림·설정 링크가 쓰는 주소(`?tab=ai`·`?tab=devops`)로만 열린다. 클러스터 시트의 상태 열과 카드 머리 상태별 개수도 지웠다.
- 상단바 클러스터 셀렉트: 목록은 클러스터 이름만(상태·버전·노드 수는 hover), 맨 위 요약 줄 삭제, 글자 폭에 맞춘 반투명 상자(모서리는 모서리 설정과 무관하게 둥글게).
- 메인 레일: 펼친 레일의 홈은 큰 아이콘 + 「DEVOPS / MANAGER」 두 줄, K8S(등록 클러스터)·CICD(Jenkins·ArgoCD) 하위는 기본 접힘(▸ 로 펼침, 그 화면 안에서는 펼침), 「공지사항」은 레일에서 뺐다(DevOps 홈 롤링 공지에서 들어간다). 홈 카드 제목 「K8S MANAGER」→「K8S」.

## [1.162.0] - 2026-12-17

### Changed
- **DevOps 홈 ▸ 카드 배치 정리** — 큰 제목과 회색 히어로 판을 없애고 서비스 카드 6개를 화면 높이 가운데에 두었다. 공지 한 줄은 카드 아래로 옮겼다. 카드 아이콘은 색 칩 대신 사이드바처럼 선 아이콘(46px)으로 바꾸고, 오른쪽 아래에 대표 기능 미니 배지(점검·배포 실행·받기·계정·지표·검색)를 걸쳤다. 카드는 더 투명하게(50%), 그림자는 절반으로 줄였다.
- **K8S MANAGER ▸ 클러스터 셀렉트** — 상단바 왼쪽 「K8S MANAGER」 제목과 클러스터·노드·진단·감사·차트·관리 메뉴를 「K8S | <클러스터> ▾」 셀렉트 하나로 바꿨다. 펼치면 「전체 N · 위험 · 경고」 요약 아래 등록 클러스터가 운영 레벨별로 상태 점·버전·노드 수와 함께 나오고, 맨 아래 「전체 클러스터」·「클러스터 관리」가 있다. 메인 레일의 등록 클러스터 배지는 이 셀렉트로 옮겨 없앴다. 노드·진단·차트 화면은 클러스터 화면의 탭, 감사·설정은 사용자 메뉴, 서버 사양·공통 서비스는 ⌘K 화면 검색으로 간다. Frontend: `components/manager/ManagerClusterSelect.tsx`(새로) · `AppTopBar`·`Sidebar` — `ManagerMenuBar`·`ClusterRail` 삭제.
- **메인 레일 ▸ 펼친 메뉴 트리** — 레일을 펼치면(») K8S 아래에 등록 클러스터 이름이(문제 먼저, 상태·버전은 마우스를 올리면), CICD 아래에 Jenkins·ArgoCD 가 나온다. CICD 하위는 기본 접힘(오른쪽 ▸ 로 펼침, CICD 화면 안에서는 펼쳐짐). 레일 이름은 「K8S」로 줄였고(홈 카드 제목은 그대로) 맨 아래 「공지사항」이 생겼다. Frontend: `components/layout/{ServiceRail,devopsServices}.tsx`.

## [1.161.0] - 2026-12-17

### Changed
- **본문 글꼴 Pretendard(전체 화면)** — 모든 화면의 기본 글꼴을 Pretendard 로 바꿨다. CDN 이 아니라 앱 번들(프론트엔드 이미지 안)에 들어가 폐쇄망에서도 인터넷 없이 나오고, 화면에 쓰인 글자 범위의 파일만 받는다. Pretendard 를 못 읽으면 예전 시스템 글꼴로 나온다.

## [1.160.1] - 2026-12-17

### Fixed
- **공지사항 ▸ 구분 칩·탭 순서 / DevOps 홈 색 번짐** — 공지 시트의 구분 칩(점검·장애·안내)이 좁은 칸에서 한 글자씩 줄바꿈되던 것을 고쳤다. 구분 탭 순서를 목업대로 전체·점검·장애·안내로 바꿨다. 홈 서비스 카드 뒤 색 번짐이 바탕에 가려 안 보이던 것을 보이게 했다.
- **DevOps 홈 ▸ 목업대로 다시 맞춤** — 기본 테마(manager)가 모든 `h1` 을 보통 굵기로 고정해 「DEVOPS MANAGER」 제목이 가늘게 보이던 것을 목업대로 굵게(52px·800) 했다. 제목·공지 줄 뒤에 위에서 아래로 옅어지는 히어로 판을 깔고, 서비스 카드는 높이를 같게(설명이 두 줄인 CICD 만 길어지던 것), 아이콘 칩은 54px, 뒤 색 번짐은 목업의 방사형 3색으로 바꿨다. 공지 줄 제목은 왼쪽 정렬.

## [1.160.0] - 2026-12-17

### Added
- **첫 화면 DevOps 홈 · 공지사항** — 로그인 첫 화면(`/`)을 서비스 런처로 바꿨다: 「DEVOPS MANAGER」 제목, 그 아래 한 줄 롤링 공지(약 4초마다 바뀌고 마우스를 올리면 멈춤, 「전체」 → 공지사항), 서비스 카드 3×2(K8S MANAGER·CICD·NEXUS·KEYCLOAK·OBSERVABILITY·DOCUMENT). 공지사항 화면(`/notices`)은 구분(안내·점검·장애) 탭·제목 검색·시트(고정 공지 먼저)와 글쓰기·편집·삭제(operator 이상)를 둔다.
  Backend: `/api/v1/notices` CRUD, 새 테이블 `notices`.

### Changed
- **DevOps 랜딩 → DevOps 홈, DevOps Manager → K8S MANAGER** — 1.158.0 의 3D 카드 랜딩을 DevOps 홈(위)으로 바꿨다(서비스 정의는 메인 레일과 그대로 공유). `/manager` 의 클러스터 집계 화면은 「K8S MANAGER」로 이름을 바꿨다(상단 메뉴 제목·레일·홈 카드). 라이프사이클 탭은 지웠다(단계 전환은 K8S 인스펙터에서 그대로).
- **K8S MANAGER ▸ 클러스터 시트** — 상태 탭의 클러스터 목록(펼침 트리)과 상태 그리드를 시트 하나로 합쳤다. 행 = 클러스터(운영 레벨별·문제 먼저), 열 = K8S·노드 OS·앱·점검·버전·노드, 이상 칸에만 상태색과 짧은 사유(전문은 hover)를 적고 정상 클러스터는 묶음마다 「정상 N개」로 접는다. 점검 칸은 운영 점검과 점검 매트릭스 문제를 함께 보여 주고, 점검 매트릭스에서만 문제가 난 클러스터도 위로 올라온다. DevOps 서비스는 오른쪽 시트(문제 먼저·정상 접기)로 옮겨 처음 화면에서 보이고, 추이 차트는 아래 전체 폭을 쓴다.

## [1.159.0] - 2026-12-17

### Added
- **DevOps 랜딩(첫 화면)** — 로그인하면 서비스 6종(K8S MANAGEMENT · CICD · NEXUS · KEYCLOAK · OBSERVABILITY · DOCUMENT)을 가운데 정렬 3D 카드 아이콘 · 이름 · 한 줄 설명으로 보여 주고, 누르면 각 화면으로 들어간다. 메인 레일에도 홈 아래 같은 6종 아이콘이 생겼고, 레일을 펼치면 아이콘 옆에 이름(홈 버튼은 「DevOps 홈」)이 보인다. DevOps Manager 는 `/manager`(K8S MANAGEMENT)로 옮겼다.
- **DevOps Manager 첫 화면 정리** — 상태 그리드 열을 왼쪽 클러스터 목록과 같은 순서(운영 레벨별·문제 먼저)로 맞추고 카드 왼쪽에 붙였다. 목록 묶음 머리 개수는 K8S·앱 서비스·점검 모두 「문제/전체」로 통일했다. 추이 차트는 위험·경고 클러스터 선을 먼저 색칠한다(정상 클러스터 값이 크다고 문제 클러스터가 회색으로 묻히지 않게). DevOps 관리 서비스의 미등록 종류는 종류마다 「등록 없음」 두 줄 대신 「미등록」 한 줄로 모은다. 탭·라이프사이클 개수 배지는 공용 `CountBadge` 로 합쳤다.

## [1.158.0] - 2026-12-17

### Added
- **클러스터 화면 ▸ 변경** — 「무엇이 언제 어떻게 바뀌었나」를 보는 새 탭(`/manager/clusters/:id/changes`). 감시 종류(기본 Deployment·StatefulSet·DaemonSet·CronJob·Service·Ingress·ConfigMap·Secret·HPA·Node)의 변경을 필드 경로별 이전·이후 값(diff)과 변경 주체(managedFields — helm·kubectl·argocd…)로 기록하고, 경고 이벤트와 한 시간축에 보여 준다. 좌 거르기(기간·네임스페이스·종류·이름) / 가운데 시트 / 우 diff. 「수집」으로 바로 수집, 관리자는 「설정」에서 켜기·주기·감시 종류·제외 네임스페이스·대상 클러스터·종류당 상한·보관 일수를 고친다.
  Backend: `GET /k8s/{id}/changes`(`events=true` 면 경고 이벤트 라이브 조회, 실패해도 변경은 그대로) · `GET /k8s/{id}/changes/{kind}/{ns}/{name}` · `POST /k8s/{id}/changes/collect`(operator) · `GET|PUT /k8s-changes/settings`(저장 admin). 모델 `K8sResourceState`·`K8sResourceChange`, Celery Beat `k8s-changes-dispatcher`(매분, 설정 주기 기본 5분). 잡음(resourceVersion·managedFields·status·last-applied 등) 제거, Secret 값은 해시만 저장해 값 없이 「바뀌었다」만 보인다. 첫 수집은 기준점만 만들고, 목록이 상한을 넘으면 삭제를 판정하지 않는다.
- **K8S 상세 관리 서랍 ▸ 관계·변경·로그 탭** — 리소스 서랍에 「관계」(소유 체인·파드 상태·ReplicaSet·노출 Service/Ingress·설정 참조(없는 ConfigMap/Secret 은 경고)·사용처·HPA·Helm 릴리스, 이름을 누르면 그 리소스 서랍), 「변경」(이 리소스의 변경 이력·diff), 「로그」(파드 최근 200줄 현재·이전 — 워크로드·Service 는 관계의 파드 중 선택)를 더했다.
  Backend: `GET /k8s/{id}/resources/{kind}/{ns}/{name}/relations`(같은 네임스페이스 LIST 몇 번으로 계산, `services/k8s_changes/relations.py`).

## [1.157.0] - 2026-12-16

### Added
- **클러스터 콘솔 ▸ Ansible 모듈 실행·프리셋** — 「실행 조건」에 **플레이북 | 모듈** 전환을 더했다. 모듈은 ansible 모듈 1개(ad-hoc)를 대상·인자·sudo 로 실행하고, 결과를 호스트 시트 + 호스트별 출력(rc·stdout·stderr)·원문·이력으로 본다. 조회(ping·setup·stat… 와 조회 명령의 command·shell)는 바로, 변경 모듈·명령은 사유와 함께 확인하고, **보호 등급 클러스터는 클러스터 이름을 입력해야** 실행된다(플레이북 변경 실행도 같다). 프리셋(가동 시간·디스크·kubelet 상태·kubelet 재시작 등)은 화면에서 추가·편집(operator)하고, 조회 모듈 목록·제한 시간은 관리자가 고친다.
  Backend: `/api/v1/ansible-console`(모듈 실행 시작·진행·취소·기록, 설정·프리셋). 새 실행기 없이 모듈 1개짜리 플레이북을 기존 실행기로 돌린다. 기록 `ansible_adhoc_runs`(로그성 365일, 인자 비밀값은 가려 저장), 설정 AppSetting `ansible_console.settings`.

## [1.156.0] - 2026-12-16

### Removed
- **알람 기능 제거** — 알람 인박스(`/alerts`)·알림 규칙·알람 등록 요청(`/alarm-requests`, PrometheusRule 적용 포함)과 기능별 알람 발생(서비스 구성 변경·드리프트, 공통 서비스 변경·수집 실패, 노드 파라미터 위반·변경·에이전트 무응답(`node-param-agent-watchdog` Beat 포함), Cilium BPF 맵 사용률, 유지보수 알람 억제)을 걷어냈다. DevOps Manager·클러스터 관리·노드 허브의 열린 알람 줄·배지, 어시스턴트 `alarms` 도구, 운영 점검 리포트의 알람 소스, Lifecycle 점검 `pep.alarm`·`pep.routing`·`pep.critical` 도 함께 뺐다. 상태 판정은 드리프트·적용 결과·에이전트 무응답·점검 결과만으로 한다.
  Backend: `/observability/alerts*`·`/alarm-requests*` 엔드포인트와 모델·서비스 삭제. DB 테이블(`alert_events`·`alert_notify_rules`·`alarm_requests`·`alarm_catalog_items`)은 DROP 하지 않고 남긴다. 어시스턴트 스킬의 `alarms` 도구와 인스펙터 결과의 제거된 항목은 부팅 마이그레이션이 정리한다. `ALERT_INGEST_TOKEN` 은 관측 스냅샷 수신용으로 유지. 상단 벨 「운영」 탭은 K8S 이벤트·가입 신청·계정 잠금·운영 점검 리포트 알림이 쓰므로 남겼다.

## [1.155.0] - 2026-12-15

### Added
- **클러스터 콘솔 ▸ Ansible** — Manager 클러스터 화면 콘솔 메뉴에 Ansible(`/manager/clusters/:id/ansible`)을 더했다. 이 클러스터에 등록된 플레이북을 골라 대상(`--limit`)·태그·점검 모드(`--check`, 기본 켜짐)를 정해 실행하고, 결과를 호스트별 표(문제 먼저·「정상 N개」 접기)·실패 태스크·원문·이력으로 본다. 점검 모드는 바로, 끄면 실행 전 확인. 「실패만 다시」는 실패·접속 불가 호스트만 limit 로 다시 실행한다. 오류는 토스트. 등록·편집은 `/playbooks` 그대로.
  Backend: `POST /playbooks/{id}/runs` 본문에 `limit`·`tags`·`check_mode`(이번 실행에만, 옵션 주입을 막는 패턴 검사). 하나라도 쓴 부분 실행은 플레이북 상태·최신 결과를 바꾸지 않고 실행 이력에만 남는다.

## [1.154.0] - 2026-12-15

### Added
- **시트 2·3단계 — 업무용 확장·함께 편집·차트·피벗** — `/sheets/:id` 에 채우기 핸들(계열 추론·수식 복사), 자동 필터, 셀 서식(Ctrl+1), 행·열 숨기기, 값만 붙여넣기(Ctrl+Shift+V), 조건부 서식(셀 값·텍스트·중복·색조·데이터 막대), 데이터 유효성(목록), 메모, 찾기/바꾸기(Ctrl+F/H), 정의된 이름, 인쇄 영역·인쇄(PDF), 버전 셀 단위 비교, 범위 링크(`?sheet=&range=`), PEP 데이터(클러스터·노드 목록 → 새 시트), 읽기 전용 `=PEP.PROM("쿼리","클러스터")`, 차트(막대·꺾은선·원형 등), 피벗(새 시트), 여러 사람 동시 편집(다른 사람 커서·선택 표시). xlsx 의 원본 차트·그림·매크로(VBA — 실행하지 않음)를 보관했다가 내보낼 때 되살리고, 수식 셀엔 계산값을 함께 저장한다. `/documents` 표에 종류 「시트」 표시.
  Backend: `sheet_original_parts` 테이블, `sheet_tabs.extras`·`sheet_docs.names` 컬럼, `services/spreadsheet/`(`xlsx_extras`·`xlsx_package`·`diff`·`sources`), `GET /sheets/{id}/versions/{v}/diff`·`GET /sheets/sources/{kind}`·`POST /sheets/prom`·`GET /sheets/{id}/version`, WebSocket `sheets_collab`(Yjs 중계, Redis pub/sub). Frontend: `components/sheets/`(`collab`·`features`·`SheetDialogs`·`SheetPanels`·`tools`·`promCache`).
- **시트 머리글 테두리 두 번 클릭** — 테두리를 살짝 빗겨 누르면 열 전체가 선택되며 화면이 시트 끝(1,048,576행)으로 튀던 문제. 잡는 영역을 테두리 양쪽으로 넓히고, 열·행 전체 선택은 그 축으로 스크롤하지 않는다. 여러 열을 고르고 내용에 맞추면 열마다 제 내용에 맞춘다.

## [1.153.0] - 2026-12-15

### Changed
- **클러스터 관리 화면 정리** — 카드 뷰를 없애고 표 하나로, 필터 패널을 한 줄 툴바(검색·문제만·운영레벨·그룹·등록·도구)로 합쳤다. 기본 정렬은 상태(문제 먼저)이고 그룹마다 정상 클러스터는 「정상 N개」로 접힌다. 행은 한 줄 — 이름이 수정 링크, 수정은 `⋯` 메뉴로, 노드 열은 대수·공인 IP·다중 IP 요약(노드별 IP 는 hover). 머리글 설명은 글자 hover 로 옮겼다.

## [1.152.1] - 2026-12-15

### Fixed

- **K8S 인스펙터 ▸ 노드 보기 실행 실패 표시** — 실행 실패를 실행 바 위 빨간 상자로 남기던 것을 걷어내고 오류 토스트(구체 사유 한 줄)로만 띄운다(실행 로그 화면을 두지 않는 규칙). 서버가 실패로 끝낸 실행도 토스트로 알린다(전에는 상자만). 화면 명세의 실행 로그 패널 설명도 현행 화면에 맞췄다.

## [1.152.0] - 2026-12-15

### Changed
- **화면별 상태 아이콘도 원으로** — 점검 매트릭스 셀·그룹 집계·범례, 클러스터 사이드바, 실행 결과 배지(일괄 실행·etcdctl·mc·이미지 배포·배치잡), 노드 수집·검사 결과, Hubble·패킷 흐름 판정, K8S 이벤트 심각도, 노드 Ready, 연결 테스트 결과, 자원 할당 경고 표식 등 상태를 나타내던 체크·삼각형·X·와이파이 아이콘을 같은 원(`CIRCLE_ICON`)으로 바꿨다. 오류 문구·경고 배너·버튼·토스트·위험도 표식은 그대로다.

## [1.151.4] - 2026-12-15

### Removed
- **옛 라이프사이클 판정 테이블 DROP** — 앞서 모델을 뺀 `lifecycle_checks`·`lifecycle_check_results`·`lifecycle_runs`·`lifecycle_kinds` 테이블과 AppSetting `lifecycle.seeded` 를 부팅 마이그레이션이 지운다(있을 때만, `_safe_exec`). 옛 수동 확인·점검 종류·실행 이력 데이터가 함께 사라진다 — 필요하면 배포 전에 백업한다. 단계 상태 `lifecycle_cluster_states` 는 그대로다.

## [1.151.3] - 2026-12-15

### Fixed
- **시트 편집 버그 7건** — ① 테두리가 다른 서식을 같은 서식으로 보고 엉뚱한 테두리를 붙이던 문제(스타일 키가 안쪽 객체 키를 걸러 모든 테두리가 `{"border":{}}` 로 같아짐). ② 자동 저장과 내보내기·되돌리기가 동시에 저장하면 같은 기준 버전을 두 번 보내 자기 저장끼리 「저장 충돌」이 나던 문제 — 저장을 한 번에 하나만 보낸다. ③ 편집 화면의 「가져오기」가 1.5초 안의 저장 안 된 변경을 버리던 문제 — 가져오기 전에 먼저 저장하고, 가져오기·되돌리기 중 늦게 온 저장 응답이 버전을 예전 값으로 되돌리지 않는다. ④ 열·행 전체를 고르고 Ctrl+D/Ctrl+R 하면 104만 행을 돌며 브라우저가 멈추던 문제 — 쓰인 영역까지만 채운다. ⑤ csv 내보내기가 항상 첫 시트를 내보내던 문제 — 지금 보는 시트를 내보내고 파일 이름에 시트 이름을 붙인다. ⑥ 열·행 머리글을 누르면 시트 맨 끝(1,048,576행·XFD열)으로 스크롤되던 문제. ⑦ 1000번째 행·열 밖 틀 고정이 저장 뒤 조용히 사라지던 문제 — 서버 한도와 같게 막고 사유 토스트. Frontend: `components/sheets/`(`model.ts` `styleIndex`·`store.ts` `fill`·`SheetEditor.tsx` `saveNow`·`SheetImportDialog.tsx` `beforeImport`), `pages/SheetEditorPage.tsx`.

## [1.151.2] - 2026-12-15

### Removed

- **옛 라이프사이클 판정 API 정리** — K8S 인스펙터 재설계로 화면에서 쓰지 않게 된 `/lifecycle/checks`·`/kinds`·`/clusters/{id}`(상세·실행 SSE·이력·수동 확인·단계 전환·단계 직접 지정)를 없앴다. `/lifecycle/overview` 만 남는다(단계별 수는 인스펙터 DAY 그룹 결과). 모델 `LifecycleCheck`·`LifecycleCheckResult`·`LifecycleRun`·`LifecycleKind` 와 부팅 시드·마이그레이션도 제거했다 — 기존 DB 의 해당 테이블·데이터는 지우지 않고 남긴다(백업 대상에서는 빠진다). 단계 상태(`lifecycle_cluster_states`)와 판정기(`services/lifecycle/probes.py`)는 인스펙터가 계속 쓴다.

## [1.151.1] - 2026-12-15

### Changed
- **DEVOPS AI ASSISTANT 중지 화면 다듬기** — 답하는 중 「중지」를 누르면 진행 중이던 조사 걸음을 실패(빨강)가 아니라 회색 「중단됨」으로 표시하고(머리 줄 「중단 N」, 「확인 못 함」 줄에도 넣지 않음), 안내는 「중지됨」 한 단어로 줄이고 '대화 기록에 남지 않음'은 hover(ⓘ)로 옮겼다. 내용이 빈 답에는 복사 버튼을 띄우지 않는다. 스트림이 끊긴 경우는 그대로 실패로 둔다. Frontend: `assistant/AssistantChat.tsx`·`InvestigationSteps.tsx`, `AssistantStep.status` 에 `stopped`.

## [1.151.0] - 2026-12-15

### Added

- **K8S 인스펙터 재설계 — 실행기 4종 · 점검 항목 · 그룹(DAY0~3) 실행** — 클러스터의 LINUX OS·K8S·OS HW·코어 서비스를 **Bash(노드 SSH) · Ansible · Python · K8S API** 4가지 실행기로 점검한다. 화면은 「실행 | 항목 | 그룹 | 실행기 | 노드」. 점검 항목마다 명령과 통과 조건(출력 해석 → 연산자 → 기준값, 노드 간 같음)을 시트에서 보고 고치며, 실행기별 입력은 파일로 가져올 수 있다(끌어 놓기, 서버 검증). 항목은 여러 그룹에 속하고 그룹 단위로 실행한다 — 기본 그룹 DAY0~3(단계 전환 게이트)·노드 추가 전·정기 점검 + 사용자 그룹. 실행 중에는 실행기 단계 레일이 회전·색(대기·진행·완료·문제)과 진행 막대로 진행을 보여 주고 결과 시트는 문제 먼저 보인다. 실행기는 전부 조회 전용(쓰기 명령·Ansible 모듈·Python import·K8S 경로 차단), SSH 접속 정보는 실행 때만 쓰고 저장하지 않으며, Python 코드 작성은 관리자만. 항목 JSON 내보내기·가져오기, 저장 전 시험 실행, 실행 이력. DevOps Manager 라이프사이클 개요는 인스펙터 DAY 그룹 결과로 센다. (`routers/inspector.py`, `services/inspector/`, 모델 `inspector_items`·`inspector_groups`·`inspector_results`·`inspector_runs`)

### Removed

- **옛 K8S 인스펙터 생명주기 보기·점검 종류 만들기** — 위 재설계로 대체. 라이프사이클 수동 확인 항목은 옮기지 않았다.

### Changed
- **상태 아이콘을 원 하나로 통일** — 공용 `StatusIcon`·`StatusBadge`·`ClusterCheckIcon`·Manager `LevelIcon` 이 같은 채운 원(`StatusCircle`)을 쓰고 상태는 색으로만 구분한다(체크·삼각형·X 모양 제거). 정상은 중립, 경고·위험·미연결·정보는 상태색, 결과 없음·알 수 없음은 옅은 회색, 상태 이름은 툴팁. 실행 중은 스피너 그대로.
- **클러스터 관리 상태 칸을 DevOps Manager 패턴으로** — 상태 원(위험·경고·정상·알 수 없음)·열린 알람 배지(위험 알람이 있으면 빨강, 누르면 알람 인박스)·구성 문제 배지·kubeconfig 없으면 「미등록」을 Manager 클러스터 목록과 같은 판정(`useManagerOverview`)으로 그린다. 위험·경고 행은 옅은 상태색, 상태 원 hover 에 문제 사유, 누르면 클러스터 상태. 「문제만」·상태 정렬도 같은 판정(+ CIDR 겹침)을 따른다. 표·카드 공통.

## [1.150.1] - 2026-12-14

### Changed
- **차트메이커 화면 slop 정리(DESIGN_SYSTEM §12.12)** — 차트 안 ⚠·✕ 문자를 경고·실패 선 아이콘으로 바꾸고(상태색은 아이콘에만), 상시 보이던 설명 문장(상관계수 주의·생략 사유·정책 기준)은 메모 hover 로 옮겼다. 필드 라벨의 괄호 설명((권장)·(cordon)·(0–1) 등)과 문장형 라벨을 1~2단어로 줄이고, 미리보기 카드 제목을 「미리보기」로(유형 이름 중복 제거), 조회 시각을 24시간제로, 성공 토스트를 「저장됨」·「삭제됨」으로, 「새 차트로 저장」을 「사본 저장」으로 맞췄다. 차트 글자 크기·버튼 모서리는 화면 밀도·모서리 설정을 따르고, 차트 버튼에 hover·키보드 포커스 표시를 더했다. Prometheus 꺼짐 경고는 Prometheus 를 쓰는 차트에서만 보인다.

## [1.150.0] - 2026-12-14

### Added

- **DEVOPS AI ASSISTANT 답 품질 — 추측 금지·근거 번호·답 평가** — 조사 도구가 실패하면(예: promql 시간 초과) 답 위에 「확인 못 함」 줄을 서버 데이터로 그리고, 답 프롬프트에 그 항목은 짐작하지 말고 '확인하지 못했다' 고만 쓰라는 규칙을 넣는다. 조사 결과로 말한 문장 끝에 걸음 번호 [n] 을 붙여 마우스를 올리면 그 걸음의 도구·대상·결과가 보이고, 누르면 조사 과정의 그 행으로 간다 — 없는 걸음·실패한 걸음 번호는 서버와 화면이 같은 규칙으로 지운다(가짜 근거 방지). 답 아래 좋아요/아쉬워요(사유 필수·메모) 평가를 저장하고, 기능 센터 시트의 「평가」 열과 아쉬워요 목록(관리자·기능 작성자 — 답·조사 과정 펼쳐 보기, 실패 걸음 수)으로 고칠 기능을 찾는다. 허용 밖 도구·같은 호출 반복은 실패가 아니라 「건너뜀」. Backend: `services/assistant/runner.py`(`sanitize_citations`·`gaps`·답변 규칙), `services/assistant/feedback.py`, `routers/agent.py`(`PUT /agent/messages/{id}/feedback`, 스트림 done `message_id`), `routers/assistant.py`(`GET /assistant/skills/{id}/feedback`, 기능 목록 `feedback`), `agent_messages.skill_id`·`feedback*` 열. Frontend: `components/assistant/AnswerQuality.tsx`·`citations.ts`·`SkillFeedbackList.tsx`, `AssistantChat`·`InvestigationSteps`·`SkillsView`.

## [1.149.0] - 2026-12-14

### Added
- **차트메이커 메뉴(`/chart-maker`) — PEP 화면으로 이식** — 지식·문서 그룹에 「차트메이커」 메뉴를 더했다. 저장한 차트 목록(시트형 표)과 편집 화면(좌 스펙 양식 / 우 미리보기)에서 차트 9종을 만들고 저장·버전 불러오기를 한다. 데이터는 PEP 에 등록된 클러스터(Prometheus·kubeconfig)와 지식 허브 표준 작업 가이드(문서 원천 `pep`)에서 여는 사람의 클러스터 접근 권한으로 읽고, 차트 색은 PEP 테마 토큰을 따른다. Backend: `routers/chart_maker.py`(Prometheus `query`/`query_range`·K8S 목록 8종 읽기 전용 프록시·차트 CRUD·`base_version` 409), `services/chart_maker.py`, 모델 `chart_maker_charts`·`chart_maker_versions`. Frontend: `pages/ChartMaker{,Editor}Page.tsx`, `components/chart-maker/`, `lib/chartMaker.ts`(원천 어댑터 — 변환·그리기는 브라우저), `vendor/chart-maker/`(원본 사본, CI 가 `scripts/chart-maker/sync_vendor.py --check` 로 원본과 비교).
- **차트메이커 원본 — 브라우저에서도 데이터 변환** — 조회 결과 변환(`resolvers`)을 서버 전용에서 `src/resolve/` 로 옮겨 PEP 화면이 같은 코드를 쓴다. 문서 원천에 `pep`(PEP 지식 허브)을 더했고, 색 변수 정의를 명시도 0(`:where`)으로 바꿔 넣는 화면이 테마 토큰으로 덮을 수 있게 했다. 화면 표기를 K8S·파드로 맞췄다.

### Fixed
- **알림 작은 문제 4건 정리** — ① 업무 지연 알림을 '지연된 첫날' 08:40 실행이 빠지면(배포·장애) 끝내 보내지 않던 문제: 지연 7일 안이면 다음 실행이 한 번 보낸다(키 날짜 = 지연된 첫날이라 기존 행과 호환, 두 번 보내지 않음). ② 중복 방지 키에 DB 유일 인덱스(받는 사람, 키)를 걸어 실행이 겹쳐도 같은 알림이 두 건 생기지 않는다(부팅 시 기존 중복은 가장 먼저 만든 행만 남김). ③ 실시간 알림 스트림이 5초마다 쿼리 약 6개를 돌던 것을 2개(사용자 확인 + 집계 1회)로 줄이고 최신 알림 본문은 바뀐 때만 읽으며, 화면은 보이는 탭에서만 연결한다. ④ 사용자 비활성화·토큰 만료·비밀번호 변경이면 스트림을 바로 끝낸다. Backend: `services/work_alarms.run_due_reminders`(`OVERDUE_CATCHUP_DAYS`)·`services/user_notify.create_notification`(savepoint)·`uq_user_notifications_recipient_dedupe`·`routers/notifications._stream_snapshot`. Frontend: `useNotificationStream`.

## [1.148.0] - 2026-12-14

### Changed
- **메인 레일 = 등록 클러스터 · DevOps Manager 메뉴는 상단바 · 설정은 사용자 메뉴로** — 좌측 레일이 등록 클러스터를 문제 먼저 보여 준다(정상은 「정상 N」 아래로 접힘, 지금 보는 클러스터는 늘 보임). 기본은 접힘(아이콘 + 상태 점, 이름·상태·버전은 마우스를 올리면), 맨 아래 » 로 펼치면 클러스터명·버전까지 보이고 브라우저에 기억한다. 「DevOps Manager」 제목과 클러스터·노드·진단·감사·차트·관리 메뉴는 Manager 화면에서 본문 제목줄 대신 상단바 왼쪽에 있다(감사·설정 항목은 관리자만). 설정은 상단바 사용자 메뉴의 로그아웃 위로 옮겨 관리자에게만 보인다. 레일의 설치 앱·「사이드바에 앱 추가(+)」·로고 hover 클러스터 목록은 없앴다(저장된 설치 목록은 그려지지 않는다). Frontend: `components/layout/{ClusterRail,Sidebar,AppTopBar}.tsx`, `components/manager/ManagerMenuBar.tsx`, `stores/sidebarStore.ts`(`railExpanded`·`useNavMetrics`), `pages/{ManagerPage,ManagerClusterPage}.tsx`, `AddAppDialog.tsx` 삭제.
- **Settings 「기본 앱 구성」 제거** — 화면 UI 설정의 조직 기본 앱 구성(사이드바·상단바) 카드를 지웠다. 레일이 등록 클러스터로 바뀌어 고를 앱이 없다. 서버에 저장된 기본값·API 는 그대로 남는다. Frontend: `components/settings/DefaultAppsManager.tsx`·`components/layout/installableApps.ts` 삭제, `hooks/useHomePrefs.ts`·`services/api.ts`·`types`·i18n 에서 쓰지 않는 기본값·카탈로그 항목 정리.

## [1.147.0] - 2026-12-14

### Added
- **차트메이커(`chart-maker/`) — Grafana 기본 패널에 없는 차트 9종 + 편집 화면** — 간트·캔들스틱·호라이즌·코드 다이어그램·아크 다이어그램·덴드로그램·카토그램·잔차 플롯·이중 축 차트를 zod 로 검증하는 스펙 하나로 그린다. API 서버가 요청자 토큰으로 K8S·Prometheus 를 조회(K8S RBAC·`$namespace` 치환)하고, 편집 화면에서 유형 선택·PromQL 결과 라벨로 필드 매핑·샘플/실데이터 미리보기·버전 저장·비교·되돌리기를 한다. PEP 앱과 별도로 빌드·실행하는 독립 프로젝트다(TypeScript·D3·express, vitest 163개). 실행 방법은 `chart-maker/README.md`.

## [1.146.2] - 2026-12-14

### Changed
- **K8S 인스펙터 — 노드 검사 안내를 「K8S 인스펙터 노드 보기」로** — 생명주기 항목이 노드 검사 결과를 기다릴 때 뜨던 「노드 인스펙터 「…」 실행 필요」·「… 오래됨 — 다시 실행」 문구와 기본 항목 설명·화면 도움말을 노드 인스펙터가 합쳐진 이름 「K8S 인스펙터 노드 보기」로 바꿨다. 이미 들어간 기본 항목 설명도 부팅 때 같이 바뀐다(관리자가 고친 설명은 그대로). 매뉴얼 PDF 도 새 문구와 실행 로그가 빠진 화면(실패는 알림)으로 다시 찍었다. Backend: `services/lifecycle/{probes,catalog}.py`, `main.py` 마이그레이션. Frontend: `components/manager/lifecycle/meta.ts`, `pages/K8sInspectorPage.tsx`.

## [1.146.1] - 2026-12-14

### Changed
- **화면 전반 slop 정리 2차(DESIGN_SYSTEM §12.12-11)** — 빈 값 표시 `-` 를 `—` 로 통일(클러스터 관리 표·업무 표·서비스 구성 NIC·시스템 진단·시스템 오류·감사 로그·노드 스펙·자원 관리 추이·NS 마이그레이션 등 표와 상세 줄, 선택 상자 빈 옵션 포함 — 데이터 키로 쓰는 값은 그대로). 「Pod」 표 머리·오류 문구를 「파드」로, 「헬스체크·헬스 체크」를 「헬스 점검」으로.

## [1.146.0] - 2026-12-14

### Changed
- **DevOps Manager 첫 화면 색 정리** — 정상은 중립으로 두고 색은 「어디가 문제인가」(상태색)와 「어느 환경인가」(운영 레벨색)만 말한다. 클러스터 목록 그룹 머리를 관리자가 고른 운영 레벨 색으로(클러스터 flyout 과 같은 chart-N·customHex), 상태 그리드 클러스터 열 아래에 운영 레벨 띠, 위험·경고 클러스터 머리 줄에 옅은 상태색 바탕, 그리드 이상 수 글자색을 행의 가장 나쁜 칸에 맞춤(경고뿐인 행은 호박색), 이상 없는 행 이름은 흐리게. Frontend: `ManagerClusterList`·`ManagerStatusGrid`, `levelSectionClasses().dot`.

## [1.145.1] - 2026-12-14

### Changed
- **화면 전반 slop 정리 3차(DESIGN_SYSTEM §12.12-11)** — 화면 표기 `Pod` 를 `파드` 로 통일(자원 관리 요약·상세·문제 파드 팝업, 클러스터 관리 CIDR·노드당 최대 파드, 패킷 흐름·병목 진단 라벨(출발/도착 파드), 토폴로지, RBAC 위험 설명 등). K8S 리소스 종류 탭(`Pods`·`Pod Disruption Budgets`)·CSV 헤더·저장 값은 그대로.

## [1.145.0] - 2026-12-14

### Added
- **시트 (Excel 호환 문서)** — 새 화면 `/sheets`. Excel 과 같은 도구 모음·이름 상자·수식 입력줄·격자·시트 탭·상태 표시줄로 편집하고, xlsx/csv 를 가져와 값·수식·서식·병합·열 너비·틀 고정을 유지한 채 다시 xlsx 로 내보낸다. 수식 290여 개(SUMIFS·XLOOKUP 등 포함)를 통합 문서 전체에서 재계산하고, Excel 과 서식째 복사·붙여넣기한다. 가져오기 전에 버려지는 기능(차트·피벗·조건부 서식 등)을 보고서로 보여 준다. 자동 저장·버전 복원, 다른 사람이 먼저 저장하면 충돌을 알린다. Backend: `routers/sheets.py`, `services/spreadsheet/`(openpyxl), `models/sheet.py`. Frontend: `components/sheets/`(fast-formula-parser).

### Changed
- **실행 로그 패널 제거 — 오류는 토스트로** — 전 화면의 실행 로그 패널(`RunLogPanel`)·「로그 보기」 토글·서비스 구성 실행 로그 탭을 걷어냈다. 실행하면 결과만 보이고, 실패·경고는 구체적 사유를 담은 토스트(앞 3건 + 「외 N건」)로 한 번 알린다. 「실행 로그에서 확인하세요」 류 문구는 실제 사유(노드별 오류·필드별 오류·미리보기와 다른 값 등)로 바꿨다. 점검 매트릭스 수행 로그·적용 이력 같은 저장된 실행 기록 화면은 그대로다. Frontend: `useRunLog` 를 상태 + 오류 토스트 집계로 축소, `RunLogPanel`·`useLogPref`·`ExecLogPanel` 삭제.

## [1.144.1] - 2026-12-14

### Fixed
- **화면 표기 「K8S」로 통일** — 메뉴·페이지 제목·라벨·안내·영문 메뉴(en)에 섞여 있던 「K8s」를 「K8S」로 맞췄다(데이터 키는 그대로). 용어 규칙(DESIGN_SYSTEM §12.12 #11·CLAUDE.md)도 화면 표기를 K8S 로 바꿨다. Frontend: `navConfig.ts`·`i18n/resources/{ko,en}.ts` 외 화면 문자열.

## [1.144.0] - 2026-12-14

### Changed
- **DevOps Manager 첫 화면 색 정리** — 정상은 중립으로 두고 색은 「어디가 문제인가」(상태색)와 「어느 환경인가」(운영 레벨색)만 말한다. 클러스터 목록 그룹 머리를 관리자가 고른 운영 레벨 색으로(클러스터 flyout 과 같은 chart-N·customHex), 상태 그리드 클러스터 열 아래에 운영 레벨 띠, 위험·경고 클러스터 머리 줄에 옅은 상태색 바탕, 그리드 이상 수 글자색을 행의 가장 나쁜 칸에 맞춤(경고뿐인 행은 호박색), 이상 없는 행 이름은 흐리게. Frontend: `ManagerClusterList`·`ManagerStatusGrid`, `levelSectionClasses().dot`.

## [1.143.6] - 2026-12-14

### Fixed
- **K8S 인스펙터 ▸ 노드 화면 문구 정리(§12.12 조합 규칙)** — 검사 편집기의 「명령 원문은 관리자만 볼 수 있습니다」·「SSH 명령은 관리자만 정할 수 있습니다」 문단을 「관리자 전용」 태그(사유는 마우스오버)로, 시계 차이·노드 간 시험 실행 설명 문장을 ⓘ 툴팁으로 옮겼다. 화면의 「K8S」 표기를 「K8s」로 고쳤고, 실행 결과·이력·노드별·검사 목록의 빈 상태에 다음 행동(실행 방법·대상 노드 확인·「필터 지우기」)을 붙였다. Frontend: `components/node-inspector/{CheckEditor,CheckTestPanel,HistoryTab,NodesTab,ChecksManager,PrejoinWizard}.tsx` · `components/k8s-inspector/NodeInspectorView.tsx`.

1.143.5 이후 main 에 병합된 변경 (다음 릴리스 후보).

## [1.143.5] - 2026-12-14

### Changed
- **라이프사이클 탭 · K8S 인스펙터 화면 다듬기** — 디자인 규칙(§12.12) 점검 반영. 항목 근거 글·노드 칩·전환 게이트 항목은 무채색으로 두고 상태는 점 하나로만 표시, 실행 진행 막대(같은 뜻 중복·인라인 스타일) 제거, 실행 이력을 Manager 표준 시트(통과·경고·실패·대기 열 분리)로, 로딩·오류·빈 상태를 공용 `LoadingState`·`ErrorState`(다시 시도)·`EmptyState` 로, 빈 값 「—」, 글자 칩 모서리 통일, 화면에 깔린 설명 문장(점검 종류 대화상자 설명·사용자 정의 안내·단계 「(관리자만 지정)」)은 ⓘ·툴팁 뒤로. Frontend: `pages/K8sInspectorPage.tsx`, `components/manager/lifecycle/LifecycleTab.tsx`, `components/k8s-inspector/KindDialog.tsx`.

### Added
- **K8S 인스펙터 사용 매뉴얼(PDF)** — 메인 화면 접속부터 라이프사이클 탭, K8S 인스펙터의 점검 실행·결과 읽기·수동 확인·단계 전환·이력·사용자 정의 점검 종류·「노드」 보기(노드 OS 검사)·권한·문제 해결까지 화면 캡처와 번호 표시로 설명한다. `docs/manuals/K8S_INSPECTOR_MANUAL.pdf`.

### Changed

- **화면 전반 slop 정리(DESIGN_SYSTEM §12.12)** — UI 의 `<b>`·`<strong>` 굵기를 semibold(600)로 낮춤(사용자 문서 본문은 700 유지, D-254). 가져오기·동기화 결과 용어를 「추가 · 갱신 · 변경 없음 · 건너뜀」으로 통일(Jira 가져오기·Confluence 연결·노드 스펙 CSV/붙여넣기·Host Facts·백업 복구·배치잡 일괄 실행, 「신규·업데이트·스킵·변경없음」 제거)하고 Jira 가져오기·노드 스펙 diff 의 「추가」 배지와 결과 숫자에서 녹색을 뺌(정상 동작은 무채색). 오류 문구의 `text-destructive` 를 `text-status-critical` 로 바꿈(로그인·가입·계정 잠금 해제·프로필·SSO/LDAP/가입 설정·LLM 설정·LLM 위키·AI ASSISTANT — `destructive` 는 파괴 버튼 전용). 대시보드 애드온·메트릭 카드 모달의 영어 버튼(Save·Add Check·Test Query·Create Card)을 한국어로, 입력 안내의 `...` 를 `…` 로.

### Changed
- **상단바 앱 기능 제거 — 챗봇 아이콘이 첫 진입점** — 상단바에는 오른쪽 끝 DEVOPS AI ASSISTANT(Ctrl/⌘+J) · 알람 벨 · 도움말/계정만 남기고, 설치한 업무 앱 버튼 · 즐겨찾기 · 「+」 앱 추가 · 좁은 화면 「메뉴」를 없앴다. 업무(업무 관리·오늘 할 일·스프린트·WBS·주간보고 등)와 지식·문서 화면은 어시스턴트 사이드바의 「업무」·「지식·문서」 묶음에서 연다(펼침 상태는 브라우저에 기억, 접힌 레일에선 묶음 아이콘). 즐겨찾기 목록은 Ctrl/⌘+K 화면 검색 맨 위 「즐겨찾기」 섹션으로 옮겼다(별표 추가/해제는 그대로). Settings 「기본 앱 구성」은 사이드바만 보인다. 계획·목업 `docs/02-design/unified-docs/`. Frontend: `layout/AppTopBar.tsx`, `assistant/AssistantScreenGroups.tsx`·`AssistantSidebar.tsx`, `stores/assistantUiStore.ts`, `layout/CommandPalette.tsx`, `settings/DefaultAppsManager.tsx`(`FavoritesFlyoutBody`·`topbarAppSections` 삭제).

## [1.143.4] - 2026-12-14

### Changed
- **노드 인스펙터 → K8S 인스펙터로 통합** — K8s 클러스터 허브 ▸ 점검의 「노드 인스펙터」 탭을 없애고 K8S 인스펙터 안으로 옮겼다. 머리의 「생명주기 | 노드」로 보기를 바꾸며, 노드 보기에서 정기·업그레이드 전 실행·노드 추가 전 마법사·검사 관리를 그대로 쓴다. 옛 주소(`/node-inspector`, `…/node-inspector`)·점검 항목의 「결과 보기」·노드 행 메뉴·DevOps Manager 링크는 `inspector?scope=node` 로 연결되고, 노드 검사 결과(실패·경고)는 K8S 인스펙터 탭 배지에 보인다. 접근 제어 키(`/node-inspector`)는 그대로이고 이름만 「K8S 인스펙터」. Frontend: `pages/K8sInspectorPage.tsx`(셸 + 생명주기 보기), `components/k8s-inspector/NodeInspectorView.tsx`, `components/k8s-hub/hubViews.ts`(`retiredHubTarget`). Backend: 결과 보기 `view`·생명주기 항목 링크를 새 주소로.
- **문서 관리(`/documents`) 표기 정리** — Confluence 가져오기의 작업 배지(추가·갱신·변경 없음)에서 상태색을 빼고 오류만 색으로 표시, 「신규」→「추가」로 용어 통일, 가져오기 결과를 한 줄 요약(추가 · 갱신 · 건너뜀)으로 줄이고 굵은 숫자(`<b>`)를 걷어냄. 아이콘 버튼 모서리를 버튼 토큰(`rounded-xl`)으로 맞춤. Frontend: `ConfluenceImportModal`·`ConfluenceExportDialog`·`ConfluenceDocsSettingsDialog`·`DocumentsPage`.

## [1.143.3] - 2026-12-11

### Fixed
- **DEVOPS AI ASSISTANT 대화 전환 스피너·동시 답 상한** — 답하는 중에 「새 대화」나 다른 대화로 옮기면 새 화면에서도 스피너(중지 버튼)가 계속 돌고, 답이 끝나면 이전 대화로 끌려가던 문제를 고쳤다 — 옮기면 그 답은 끊지 않고 뒤에서 끝까지 받아 기록에 남긴다. 사용자당 동시에 진행 중인 답을 3개(AppSetting `assistant.limits`)로 묶어 질문을 쌓아 DB 커넥션·LLM 줄을 독점하지 못하게 했다(넘치면 429 안내). Backend: `services/assistant/inflight.py`, `routers/agent.py`. Frontend: `components/assistant/AssistantChat.tsx`, `components/agent/AgentChat.tsx`.

## [1.143.2] - 2026-12-11

### Fixed
- **DEVOPS AI ASSISTANT 조사 버그** — 이어지는 질문(「그 파드 로그도」)에서 조사가 앞선 대화의 대상을 몰라 엉뚱한 도구를 고르던 문제, 모델 답의 문자열에 `\"` 가 홀수 개면 조사가 조용히 멈추던 문제, 클러스터 설정에서 Prometheus 를 꺼 둬도 PromQL 조회가 나가던 문제, 숨김 클러스터가 있는 사용자가 클러스터 없이 전역 Prometheus 를 조회할 수 있던 문제, 시각이 빈 점검 결과 하나로 점검 결과 도구 전체가 실패하던 문제, 「다시 생성」이 원래 질문의 기능 대신 지금 고른 기능으로 보내던 문제를 고쳤다. 도구 관찰(로그·이벤트)과 사내 참고자료(업무·노트·위키)는 데이터 표지로 감싸 모델에 넘긴다. AI 어시스턴트 QA(OWASP LLM Top 10) 점검으로 파드·워크로드 describe 의 env 값 중 비밀번호·토큰처럼 보이는 값이 모델로 가던 문제를 가리고, 요청 context(첨부) 크기를 서버에서도 100,000자로 막고, 답하는 중 **중지** 버튼을 더했다. Backend: `services/assistant/{runner,executors}.py`, `routers/agent.py`. Frontend: `components/assistant/AssistantChat.tsx`.

### Changed
- **문서 관리 — 문제 문서 먼저·일괄 재게시** — 요약 타일 4개(출처 필터와 같은 일)를 없애고, 동기화가 어긋난 문서가 있을 때만 「동기화 필요 N건」 알림 줄(보기 · 재게시 N건)을 보인다. 목록은 재게시 필요·동기화 오류 문서가 맨 위. 「재게시 N건」은 확인 뒤 재게시 필요 문서를 차례로 게시하고, Confluence 에서 먼저 고친 문서는 덮지 않고 건너뛴다(실행 로그에 문서별 결과). Frontend: `pages/DocumentsPage.tsx`.
- **문서 관리 — 한국어 표기·설명은 hover** — 상태 `draft/active/archived` → 초안/활성/보관(작업 가이드 트리와 같은 배지), 가져오기 미리보기 `create/update/unchanged` → 신규/갱신/변경 없음, 가져오기 결과의 「다시 가져오기」 → 「새로 가져오기」(행의 Confluence 다시 가져오기와 구분). 화면 설명 문장(머리말·게시 변환 안내·설정 접속 안내·미리보기 안내·의미 검색 불가 사유)은 ⓘ 로 옮겼다.
- **문서 관리 — 가져오기 미리보기의 로컬 수정 덮어쓰기 표시** — 게시 안 한 PEP 수정본을 덮는 갱신 문서는 「로컬 수정 덮어씀」 배지를 달고 기본 해제한다. 체크하면 버튼 옆에 덮어쓸 건수를 보인다. Backend: 미리보기 항목 `overwrites_local`.
- **문서 관리 — 키보드 접근** — 목록 제목이 링크라 Tab·Enter 로 읽기 화면을 연다. 행 동작 버튼을 흐리게(40%) 두지 않는다. 가져오기 미리보기 펼치기에 `aria-expanded`.

## [1.143.1] - 2026-12-11

### Removed
- **`islands` 테이블 삭제** — 나의 아일랜드를 지우면서(1.125 계열) 남겨 두었던 DB 테이블을 부팅 마이그레이션이 지운다(있을 때만, `_safe_exec` — 실패해도 부팅은 계속). 남아 있던 아일랜드 데이터는 복구할 수 없으니 필요하면 업그레이드 전에 백업한다. Backend: `main.py` `_run_migrations` · `tests/test_retired_tables.py`.

## [1.143.0] - 2026-12-11

### Changed
- **메인 레일 홈 버튼 둥근 모서리** — 좌측 레일 맨 위 홈(로고) 버튼을 모서리 설정(기본 각진)과 무관하게 둥근 모서리로 그린다. Frontend: `rounded-home`(= `--radius`) 예외 토큰.

## [1.142.0] - 2026-12-11

### Added
- **클러스터 라이프사이클(Day 0~3) · K8S 인스펙터 실제 구현** — 목업이던 DevOps Manager 라이프사이클 탭과 K8S 인스펙터가 실제 데이터로 동작한다. 체크 항목 33개(클러스터 22 · 노드 11)는 DB 행이라 관리자가 필수 여부·켜기/끄기·기준 값을 바꾸고, 자동 항목은 기존 기능 데이터(DC 인벤토리 Prefix·아키텍처 문서·권한 지정·알람 요청·서비스 구성 버전·운영 점검·인증서 만료 결과·위험 알람·효율화 정책 등)와 K8S 노드 정보·노드 인스펙터 마지막 결과로 판정한다. 점검 실행은 실시간 로그(SSE, 관리자에게 K8S 조회 명령 표시)와 항목별 진행을 보여 주고, 결과·실행 이력이 남는다. 수동 항목(DR·백업 등)은 담당자 「확인」, 다음 단계 전환은 필수 항목 통과 + 경고 확인 뒤에만 되며, 사용자 정의 점검 종류(항목 묶음)를 저장해 같은 엔진으로 돌린다. Backend: `routers/lifecycle.py`, `services/lifecycle/`(catalog·probes·service), `models/lifecycle.py`(로그성 `lifecycle_runs` 365일). Frontend: `pages/K8sInspectorPage.tsx`, `components/manager/lifecycle/`, `components/k8s-inspector/KindDialog.tsx`, `hooks/useLifecycle.ts`.

## [1.141.1] - 2026-12-11

### Fixed
- **문서 관리 — Confluence 다시 가져오기가 게시 안 한 PEP 수정본을 지우던 문제** — 「재게시 필요」 문서의 다시 가져오기는 이제 확인 창(먼저 게시 / 덮어쓰기 / 취소, 기본 포커스는 「먼저 게시」)을 거친다. 서버도 `force` 없이는 `conflict` 로 돌려주고 덮어쓰지 않는다. 아이콘은 새로고침 대신 구름↓. Backend: `routers/confluence.py` `pull_doc`. Frontend: `hooks/useGuardedPull.ts`, `components/documents/ConfluencePullConfirm.tsx`(`/documents`·`/work-guides/:id` 공용).
- **문서 관리 — 게시가 Confluence 에서 먼저 고친 내용을 덮던 문제** — 게시 대화상자를 열 때 Confluence 지금 버전을 조회해, PEP 기준 버전보다 앞서 있으면 경고·버전 비교(수정 시각·수정자)·「Confluence 열기」를 보이고 버튼이 「덮어쓰고 게시」(위험색)로 바뀐다. 서버도 `force` 없이는 `conflict`. Backend: `GET /confluence/docs/remote/{id}`, `export_doc`.
- **문서 관리 — viewer 에게 가져오기·게시·다시 가져오기가 눌리는 상태로 보이던 문제** — 서버가 operator 이상만 허용하므로 숨기지 않고 비활성 + 사유(`useCanOperate`)를 붙였다(`/documents` 툴바·행 동작, 문서 읽기 헤더, 게시 대화상자).

## [1.141.0] - 2026-12-11

### Changed
- **메인 셸 상단바·레일 정리** — 상단바 왼쪽의 이름·날짜를 지우고, 좌측 하단에 있던 도움말·사용자 프로필을 상단바 오른쪽 끝(AI · 알림 · 도움말 · 프로필 순)으로 옮겼다. 두 메뉴는 버튼 아래로 열린다. 도움말 메뉴의 「화면 검색」 항목은 뺐다(Ctrl/⌘+K 단축키는 그대로). 좌측 레일의 AI 아이콘을 지우고(상단바 AI 버튼만 남김), 레일은 상단바와 같은 기본 바탕색에 테두리·그림자를 준 떠 있는 바로 바꿔 화면 왼쪽·위·아래에서 8px 띄웠다. Frontend: `AppTopBar` 오른쪽 끝 slot(`TOPBAR_ACCOUNT_SLOT_ID`)에 `Sidebar` 가 포털로 그린다, `NAV_GAP`·`NAV_OFFSET`(`stores/sidebarStore.ts`), 그림자 토큰 `--rail-shadow`(`shadow-rail`).

## [1.140.0] - 2026-12-11

### Changed
- **운영 레벨 아이콘을 채운 원 + 색상으로 단순화** — `LevelIcon`(DevOps Manager·클러스터 화면·앱 서비스·노드 OS·라이프사이클 등 전 사용처)을 레벨마다 모양이 다른 선 아이콘에서 같은 채운 원으로 바꿨다. 레벨은 색으로만 구분한다 — 위험·경고는 상태색, 정상은 중립(Manager 클래식 테마는 녹색), 알 수 없음은 같은 회색을 옅게. 마우스를 올리면 레벨 이름이 뜨고 화면 낭독기도 읽는다. Frontend: `components/manager/badges.tsx`.

## [1.139.0] - 2026-12-11

### Changed
- **DevOps Manager 알람 표시 위치 개선** — 열린 알람이 숫자만이 아니라 알람 이름·대상·귀속(서비스·앱)으로 맨 위에 보인다. 클러스터를 펼치면 첫 줄(상위 3건 + 그 밖 N건), 상태 그리드는 맨 위 「알람」 묶음, 클러스터 화면 상태 탭은 「지금 문제」 옆 「열린 알람」 카드. 「모든 문제」 탭은 알람 한 건 = 한 줄로 바꾸고 알람만으로 생긴 서비스·앱 문제 줄을 빼 중복 집계를 없앴다. 앱·DevOps 서비스의 「알람 인박스」는 그 대상으로 거른 목록을 연다. Backend: `services/manager_overview.py` 개요 `alarms.items`(위험 먼저 상위 20건, 귀속 `owner`)·서비스 행 `alert_counts`. Frontend: `components/manager/ManagerAlarmList.tsx`.

### Fixed
- **DevOps Manager 서비스 알람 배지 색** — 서비스 줄 알람 배지가 알람 심각도가 아니라 서비스 상태로 색을 정해, 다른 이유로 위험인 서비스의 경고 알람 1건도 빨갛게 보이던 것을 고쳤다.

## [1.138.0] - 2026-12-11

### Added
- **앱 서비스 상세 상태 일러스트** — 앱 서비스 상세 오른쪽 위에 「상태」 칸을 두고 등각 선화(@lucasmarkes/hairline `Exploded`, MIT)로 운영 레벨을 보인다. 레벨이 높을수록 포인터에 세게 반응하고, 경고·위험은 그림이 스스로 움직인다(동작 줄이기 설정이면 쉼). 켜진 선만 레벨 색, 색은 테마 토큰에서 온다. Frontend: `components/manager/LevelFigure.tsx`, `index.css` `.hairline-level`, 의존성 `@lucasmarkes/hairline` 0.5.1.
- **운영 레벨 아이콘 일괄 변경(hairline 선)** — `LevelIcon`(DevOps Manager·클러스터 화면·앱 서비스·노드 OS·라이프사이클 등 전 사용처)을 채워진 lucide 아이콘에서 1.2px 선 아이콘으로 바꿨다. 윤곽은 중립색, 안쪽 기호만 상태색이고 모양이 레벨마다 다르다(정상 원+체크 · 알 수 없음 원+가로선 · 경고 삼각형+! · 위험 팔각형+×) — 색을 못 구분해도 모양으로 읽힌다. 선 굵기는 아이콘 크기와 상관없이 1.2px. Frontend: `components/manager/badges.tsx`.

## [1.137.0] - 2026-12-11

### Added
- **DEVOPS AI ASSISTANT 입력창 개편·파일 첨부** — 새 대화는 「무엇을 도와드릴까요?」·자주 쓰는 기능 버튼·가운데 입력창으로 시작한다. 입력창 좌하단 @ 로 등록한 기능을 고르고, 클립으로 로그·YAML 같은 글자 파일을 첨부하면 조사와 답의 근거로 쓴다(서버 저장 없음). 프로젝트·클러스터·네임스페이스는 입력창 우하단.

## [1.136.3] - 2026-12-11

### Fixed
- **AI 분석 완료 알림이 볼 수 없는 사용자에게도 가던 문제** — 알람·K8S 이벤트의 AI 원인 분석 완료 알림이 테넌트에 묶인 클러스터여도 활성 사용자 전원에게 갔다. 이제 그 클러스터를 볼 수 있는 사용자에게만 간다. Backend: `celery_app.py` 두 `notify_broadcast` 에 `cluster_id`.
- **메일·메신저 알림 중복 발송** — 채널이 느려 발송 실행이 1분을 넘기면 다음 실행이 같은 알림을 다시 보낼 수 있었다. 대기 건을 `FOR UPDATE SKIP LOCKED` 로 점유(`sending` + 점유 기한)한 뒤 보내고, 한 건씩 확정한다. 워커가 죽어 남은 점유는 10분 뒤 다시 집는다. Backend: `services/user_notify_delivery.py`, `user_notifications.external_next_at`.
- **방해 금지·하루 요약 보류 건이 다른 사람 알림을 막던 문제** — 보류 건이 오래된 순 500건 배치를 차지해 즉시 발송 알림이 나가지 않을 수 있었다. 보류 건은 다음 시도 시각(방해 금지 끝·요약 시각, 최대 30분마다 재판정)까지 조회에서 빠진다. 하루 요약은 배치에서 잘린 건까지 한 번에 묶는다(100줄 넘으면 「외 N건」). 알림 이력에 「외부 발송 중」 상태 표시.

## [1.136.2] - 2026-12-11

### Fixed
- **업무 관리 게시판 목록 레이아웃** — 남는 가로 폭을 상태·날짜 같은 짧은 컬럼이 나눠 갖고 정작 「작업 제목」은 두 줄로 접혀 행 높이가 들쭉날쭉하던 문제를 고쳤다. 이제 제목 컬럼이 남는 폭을 전부 가져가고(저장 폭은 최소 폭), 나머지 컬럼은 내용이 실제로 필요한 폭으로 맞춘다(기본폭보다 좁게도). 필터 줄은 기간(순환 버튼 · 시작 ~ 끝)이 한 덩어리로 줄바꿈되고 초기화 · 필터 저장 · 컬럼이 오른쪽 끝에 함께 모인다. 표 위에 생기던 빈 가로 스크롤 레일(마지막 컬럼 리사이즈 손잡이가 2px 넘침)도 없앴다. Frontend: `hooks/useColumnWidths.ts`(`measure: 'intrinsic'` 측정 옵션, 손댄 컬럼만 저장 — 기본폭까지 저장돼 다음 방문에 자동맞춤이 영영 돌지 않던 문제), `pages/WorkItemBoardPage.tsx`, `components/work-items/WorkItemFilterBar.tsx`.

## [1.136.1] - 2026-12-11

### Fixed
- **DevOps Manager 브라우저 탭 이름 고정** — 첫 화면(`/`)과 하위 화면(`/manager/*` — 클러스터·앱 서비스·DevOps 관리 서비스 상세)의 브라우저 탭 이름이 항상 「DevOps Manager」다. 하위 화면에서 「PEP — Platform Engineering Portal」로 바뀌거나 메뉴 라벨 변경·언어에 따라 달라지던 것을 막았다. Frontend: `hooks/usePageTitle.ts` `DEVOPS_MANAGER_TITLE`.

## [1.136.0] - 2026-12-11

### Changed
- **기본 테마 Manager 클래식** — 기본 바탕 테마가 라이트(슬레이트) → Manager 클래식(`manager`)으로 바뀌었다. 테마 이름 「라이트 (기본)」 → 「라이트」, 「Manager 클래식」 → 「Manager 클래식 (기본)」, 테마 갤러리 첫 칸과 사용자 메뉴 빠른 선택에 Manager 클래식이 들어갔다. 이미 저장된 `light` 는 1회만 Manager 클래식으로 옮기고(첫 로드 때 자동 저장된 값과 직접 고른 값을 구분할 수 없어서), 이후 라이트를 다시 고르면 유지된다. Frontend: `stores/themeStore.ts`(`DEFAULT_THEME`, 1회 이전 키 `k8s:theme-migrated-manager-default`), `index.html` 테마 선적용 스크립트(`manager` 누락으로 Manager 클래식 사용자에게 라이트가 잠깐 보이던 플래시도 함께 해결).

### Added

- **DEVOPS AI ASSISTANT 조사 루프** — 어시스턴트가 답하기 전에 읽기 도구를 직접 불러 확인한다(파드 목록·describe·로그·top·롤아웃 이력, PEP 알람·점검 결과·노드 인스펙터·최근 변경·PromQL, 위키·업무·운영 노트 검색). 답 위의 「조사 과정」 시트에 걸음마다 도구·대상·결과·시간이 실시간으로 쌓이고, 관리자는 실제로 나간 명령까지 본다. 쓰기 없음 — Secret 은 조회 거부, 클러스터는 사용자 read 권한만. Backend: `services/assistant/{executors,runner}.py`, `/agent/chat/stream` `step` 이벤트·`agent_messages.steps`. Frontend: `components/assistant/InvestigationSteps.tsx`.
- **DEVOPS AI ASSISTANT** — 상단바 우측 화면 검색 버튼 자리에 어시스턴트 아이콘(hover 「DEVOPS AI ASSISTANT」, Ctrl/⌘+J)을 두고 `/assistant` 화면을 열었다. 접고 펼 수 있는 사이드바에 새 대화 · 채팅(이력 — 이름 바꾸기·삭제) · 기능 센터 · 프로젝트. 대화는 기능(`/호출`)·프로젝트·클러스터/네임스페이스 범위를 칩으로 고르고 스트림으로 답한다. 읽기 전용 — 조치는 실행하지 않고 제안과 PEP 화면 링크로 답하며, 실행 로그 패널은 두지 않는다. 화면 검색은 Ctrl/⌘+K 단축키로 남는다. Backend: `routers/assistant.py`, `services/assistant/`, `models/assistant.py`, `POST /agent/chat[/stream]` 의 `assistant`·`skill`·`project_id`·`scope`, `PATCH /agent/conversations/{id}`. Frontend: `pages/AssistantPage.tsx`, `components/assistant/`, `hooks/useAssistant.ts`.
- **기능 센터 — 스킬 생성·편집** — 기능(스킬) 시트(켜짐·고정·복사·검색·분류)와 읽기 전용 도구 레지스트리. 편집기는 지침(변수 삽입, 쓰기 동사 저장 거부)·도구·출력 틀·참고 자료·예시 질문과 SKILL.md 실시간 미리보기, 버전 이력·되돌리기, AI 초안, SKILL.md 가져오기/내보내기를 지원한다. 범위는 나만/프로젝트(operator 이상)/전체(관리자), 동시 저장은 충돌(409)로 막는다. 기본 기능 10개 시드.
- **어시스턴트 프로젝트** — 지침 · 지식(위키·업무·운영 노트) · 기본 범위 · 기본 기능을 묶고, 프로젝트에서 시작한 대화는 이를 먼저 본다. 삭제해도 대화는 남는다.

## [1.135.0] - 2026-12-10

### Changed
- **DevOps Manager 라이프사이클 탭 시트 재구성(목업)** — Day 열마다 카드를 쌓던 보드를 클러스터 × Day 시트로 바꿨다. 문제 있는 클러스터가 위, 정상은 「정상 N개」로 접히고, Day 칸은 완료 · 현재 n/m · – 만 보이며 사유·단계 설명·담당은 hover 로 옮겼다. Frontend: `components/manager/lifecycle/LifecycleTab.tsx`, 시트 상수 `SHEET_TH`·`SHEET_TD`(`components/manager/shared.ts`).
- **디자인 스킬 `pep-ui-design`** — 새 화면은 카드 대신 엑셀 시트형 표, 핵심 단어와 버튼만(용어·설명은 hover), 같은 영역 기존 화면 패턴 재사용. `DESIGN_SYSTEM.md` §12.12.1 보강 · §12.12.3 · §12.12.4.

## [1.134.0] - 2026-12-10

### Changed
- **사용자 메뉴 정리** — 아바타 메뉴가 「내 정보 변경」 · 「테마(라이트·다크)」 · 「로그아웃」만 남았다. 비밀번호 변경은 「내 정보 변경」 패널 아래 「계정 보안」 버튼으로 옮겼고, 강조색·네비게이션 스타일·언어와 그 밖의 바탕 테마는 메뉴에서 뺐다(바탕 테마·강조색은 설정 ▸ 화면 UI 설정 ▸ 테마 갤러리). Frontend: `layout/Sidebar.tsx` 사용자 flyout, `layout/SelfAssigneePanel.tsx` `onChangePassword`.

### Removed
- **개인 설정 내보내기/가져오기** — 개인 설정은 계정별 서버 동기화(`home_prefs`·`local_prefs`)로 앱이 관리하므로 파일 내보내기/가져오기를 없앴다. Backend: `GET /me/settings-export`·`POST /me/settings-import`, `services/personal_settings.py` 삭제. Frontend: `usePersonalSettingsTransfer`·`lib/personalSettingsFile.ts` 삭제.

## [1.133.0] - 2026-12-09

### Changed
- **AI 진단 실행 로그 — 근거 검색·명령 분류 상세** — 근거 검색 단계가 종류별 건수(위키 페이지·원문 청크·작업 가이드·운영 노트)와 검색 방식(하이브리드·벡터·키워드 후보 수)을 보이고, 임베딩이 실패해 키워드로만 찾았으면 그렇게 적는다. 저장 단계는 가이드 명령을 확인·변경으로 나눈 수를 보인다. Backend: `services/llm_ops/analyzer.py`.

## [1.132.0] - 2026-12-09

### Added
- **DevOps Manager 상태 그리드 · 실시간 추이 · Grafana 공유 패널 차트** — 첫 화면 오른쪽 위에 상태 그리드가 늘 보인다. 열은 클러스터(문제 많은 순), 행은 서비스(K8S 서비스 7개·노드 OS·앱 서비스 정상/전체·알람)와 점검(운영 점검 + 점검 매트릭스 영역, 영역은 펼쳐 항목별로)이고, 정상 칸은 회색·이상만 상태색(실패 빗금·판정 보류 점선·최근 실행 실패 점)이다. 칸에 마우스를 올리면 사유가 뜨고 왼쪽 클러스터 목록과 함께 강조되며, 누르면 해당 화면으로 간다. 그 아래 「추이」 차트는 고른 시간 범위 안에서 실시간으로 다시 그린다(30분 10초 ~ 7일 5분마다, 남은 시간 표시·일시정지·탭이 숨겨지면 멈춤, 접기). 관리자는 「+ 차트 추가」에서 PromQL 이나 Grafana 패널 공유 주소(링크·임베드 코드)를 붙여넣어 차트를 더한다 — 패널을 분석해 Prometheus 시계열이면 PEP 가 직접 그리고(Grafana 로그인 불필요, 변수는 클러스터마다 `$cluster` 또는 고정), 히트맵·표·변환·수식 패널은 Grafana 임베드로 띄운다. Grafana 연결(허용 호스트·서비스 계정 토큰 암호화 저장)도 같은 패널에서 고친다. Backend: `services/manager_grafana.py` · `routers/manager.py` `/manager/grafana/settings|inspect` · 홈 차트 범위·클러스터별 짧은 캐시. Frontend: `components/manager/{ManagerStatusGrid,ManagerChartAddPane}.tsx` · `ManagerCharts` 실시간 갱신.

### Changed
- **DevOps Manager 「서비스 매트릭스」 토글 · 클러스터 목록 걸러 보기·검색 줄 제거** — 상태 그리드가 늘 보이므로 토글을 지웠고, 클러스터 목록은 운영 레벨별 목록만 남겼다.

## [1.131.0] - 2026-12-09

### Added
- **LLM 위키 Confluence 소스** — LLM 위키 소스 종류에 Confluence 를 더했다. 스페이스 키·상위 페이지·라벨(또는 직접 쓴 CQL)로 범위를 정하고 「범위 확인」 으로 대상 페이지를 미리 본다. 동기화는 페이지 버전을 비교해 바뀐 페이지 본문만 받고, 받은 storage 본문을 Markdown 으로 바꿔 청크·임베딩한다(사라진 페이지는 삭제). 인증은 기존 Jira·Confluence SSO 세션을 쓴다 — 수동은 실행한 사람, 주기 동기화는 「세션 사용자」(비우면 소스를 만든 사람). 원문 문서와 챗봇 근거에 「원문」 링크가 붙는다. Backend: `services/llm_wiki/confluence_source.py`, `POST /llm-wiki/sources/confluence/preview`, `llm_wiki_documents.source_rev·source_url`. Frontend: `pages/LlmWikiPage.tsx`.
- **근거 검색 하이브리드(벡터 + 키워드)** — 챗봇·장애 분석·AI 진단의 사내 지식 검색이 의미가 비슷한 문서(벡터)와 같은 단어가 든 문서(키워드 — `etcdctl defrag`·`DiskPressure` 같은 명령어·오류 이름)를 순위 합성(RRF)한다. 임베딩 서버가 꺼져 있어도 키워드로 근거를 찾는다. 설정 → AI·LLM 에서 하이브리드·벡터만·키워드만을 고른다. 위키 테이블은 `pg_trgm` 인덱스(확장이 없으면 인덱스 없이 동작). Backend: `services/rag_service.py`.
- **챗봇 이어지는 질문 재작성 · 검색 재순위 · 긴 대화 요약 기억** — 「그거 왜 그래?」 같은 이어지는 질문을 이전 대화로 완결된 검색어로 바꿔 근거를 찾는다(기본 켬, 새 용도 「질문 재작성」). 검색 후보를 LLM 으로 다시 고르는 「검색 재순위」, 최근 12개 메시지 밖의 대화를 요약해 넘기는 「긴 대화 요약 기억」 은 기본 끔. 근거 목록은 키워드 일치 여부와 재작성된 검색어(ⓘ)를 보인다. Backend: `services/chat_retrieval.py`, `routers/agent.py`, `agent_conversations.summary`. Frontend: `components/settings/LlmSettingsTab.tsx`, `components/common/CitationList.tsx`.

### Fixed
- **LLM fallback 실패가 진짜 원인을 가리던 문제** — primary(예: LiteLLM 인증 실패)와 fallback(예: 꺼진 Ollama 연결 실패)이 모두 실패하면 마지막 fallback 오류만 보여 「오프라인」 으로 오해하게 했다. 이제 primary 오류를 앞에 두고 fallback 오류를 덧붙인다(`인증 실패 (fallback local-ollama 도 실패: 연결 실패)`).
- **AI·LLM 설정 저장이 다른 파드에 늦게 반영되던 문제** — 설정 캐시가 프로세스마다 60초라 저장 뒤 다른 backend·celery 워커가 1분 가까이 옛 설정을 썼다. 저장 시 Redis 버전을 올리고 각 프로세스가 5초마다 확인한다(Redis 가 없으면 예전처럼 60초).
- **AI·LLM 설정 화면 보강** — 프로필 이름을 바꾸거나 fallback 프로필을 지우면 라우팅의 용도별 모델 지정이 함께 지워지던 문제, 자격증명 목록이 비었는데 「저장된 자격증명」 을 고르면 빈 참조(`credential:`)가 저장되던 문제를 고쳤다. 라우팅 표 아래에도 저장 버튼과 「저장하지 않은 변경」 표시를 둔다. 연결 진단은 키를 못 찾은 이유(참조 비어 있음·자격증명 이름 불일치(저장된 이름 목록)·환경 변수 없음)를 구체적으로 알려 준다.
- **챗봇 스트리밍 응답의 근거 아이콘·링크** — 스트리밍 응답의 근거 인용 키가 snake_case 그대로라 종류 아이콘이 모두 작업 가이드로 보이던 문제.
- **AI 챗봇 두 번째 질문부터 「오프라인」** — 새 대화의 첫 답변 뒤 같은 대화로 묻으면 `/agent/chat/stream`·`/agent/chat` 이 404(대화를 찾을 수 없음)로 실패해 오프라인으로 보이던 문제. 스트리밍 응답 본문이 돌기 전에 요청 DB 세션이 닫혀 새 대화 행이 저장되지 못했다. 이제 대화를 스트림 전에 확정하고 메시지는 새 세션으로 저장한다. 챗봇은 LLM 실패 사유(시간 초과·연결 실패·HTTP 429·인증 실패 등)를 함께 보이고, 이어갈 대화가 서버에 없으면 새 대화로 다시 묻는다. Backend: `routers/agent.py`. Frontend: `components/agent/AgentChat.tsx`.

## [1.130.0] - 2026-12-09

### Added
- **DevOps Manager 라이프사이클 탭(목업)** — `/?tab=lifecycle` 에서 클러스터를 Day 0 설계·Day 1 구축·Day 2 운영·Day 3 고도화 단계 보드로 보고, 단계별 체크리스트(전환 게이트)·재평가 실행 로그·기존 화면 바로가기를 확인한다. 지금은 가짜 데이터로 그리는 화면 검토용 목업. Frontend: `components/manager/lifecycle/`.
- **K8S 인스펙터(목업)** — 노드 인스펙터를 Day 0~3 점검 종류로 넓힌 화면(`/manager/clusters/:id/inspector`). 각 Day 안에 클러스터 검사와 노드 검사(설계 일치·노드 추가 전·정기·업그레이드 전·튜닝)를 나눠 실행 로그·결과·전환 게이트를 보여 준다. DevOps Manager 라이프사이클 탭은 단계 보드와 Day별 요약만 남기고 인스펙터로 연결. Frontend: `pages/K8sInspectorPage.tsx`, `components/k8s-inspector/`.
- **K8S 인스펙터 부분 실행·실시간 진행·점검 종류 만들기(목업)** — 검사를 골라(그룹 체크·전체/필수만/문제만/해제) 일부만 실행하고, 실행 중 검사마다 대기 → 진행 중 → 결과와 진행 n/m 을 실시간으로 보여 준다. Day 0~3 외에 검사를 묶은 사용자 정의 점검 종류를 만들고 고치고 지울 수 있다. Frontend: `components/k8s-inspector/KindDialog.tsx`.

## [1.129.0] - 2026-12-09

### Added
- **클러스터 화면 「상태」 탭** — 클러스터를 열면 맨 앞 「상태」 탭부터 보인다. 첫 화면에서 클러스터 행을 펼쳐야 보이던 지금 문제·K8S 서비스·앱 서비스(문제만, 정상은 접힘, 「+ 등록」)·노드 OS·차트(이 클러스터 선만)·열린 알람·점검을 그 클러스터 것만 한 화면에 모았다. 따로 있던 노드 OS 화면(`/manager/os/<클러스터>`)은 상태 탭의 노드 OS 카드로 들어왔고 옛 주소·첫 화면 링크는 그 카드로 간다. 「클러스터 전환」은 지금 보던 탭을 유지한다. Backend: `GET /manager/charts?cluster_id=`. Frontend: `pages/ManagerClusterStatusPage.tsx` · `components/manager/ManagerOsCard.tsx`(옛 `ManagerOsPage` 삭제) · `hubViews` `DEFAULT_HUB_VIEW = status`.

## [1.128.0] - 2026-12-09

### Added
- **DevOps Manager DevOps 관리 서비스·상단 메뉴** — 클러스터 목록 아래 「DevOps 관리 서비스」가 생겼다. Jenkins·ArgoCD·Keycloak·Isilon NAS·Nexus Private Registry 를 종류별로 묶어 상태·버전·열린 알람을 보이고(정상은 접힘, 「모든 문제」 탭에도 포함), 「+」로 호스팅(K8S·Podman·외부)·주소·접속 정보(암호화 저장)·사용 클러스터·담당자를 등록한다. 상세(`/manager/devops/:kind/:id`)에서 수집한 설정·변경 이력·수집 이력(공통 서비스) 또는 쿼터 사용률·NFS 내보내기(Isilon)를 보고 「지금 수집」을 실시간 로그로 실행한다. Isilon 쿼터 경고·위험 임계치는 관리자가 화면에서 고친다. 제목 옆에 클러스터·노드·진단·감사·차트·관리 메뉴가 생겨 관련 화면으로 바로 간다. Backend: `services/manager_devops.py` · `models/manager_service.py`(`manager_devops_meta`) · `routers/manager.py` `/manager/devops*` — 본체는 기존 공통 서비스·Isilon 서버를 그대로 쓴다. Frontend: `pages/ManagerDevopsPage.tsx` · `components/manager/{ManagerDevopsList,ManagerDevopsDialog,ManagerMenuBar}.tsx`.

### Changed
- **DevOps Manager 가 로그인 첫 화면 · K8S 클러스터 앱을 Manager 로 이관** — 로그인하면 DevOps Manager 가 바로 열리고(`/`), 사이드 레일의 「K8S 클러스터」·「DevOps Manager」 앱이 없어졌다. 클러스터 화면(노드·상세 관리·자원·점검·구성·콘솔)은 DevOps Manager 안 `/manager/clusters/<클러스터>/<화면>` 으로 옮겨 「← DevOps Manager」·클러스터 전환·상단 메뉴와 함께 열린다. 상단 메뉴의 노드·진단·차트 항목은 지금 보는 클러스터(첫 화면에서는 문제 먼저 첫 클러스터)의 화면으로 바로 간다. 레일 로고에 마우스를 올리면 클러스터 목록이 열린다. 옛 `/k8s/...`·`/manager` 주소와 북마크는 새 주소로 넘어가고, 레일·즐겨찾기에 남은 두 앱은 자동으로 빠진다(신규 계정 기본 레일은 비어 있음). Frontend: `pages/ManagerClusterPage.tsx`(옛 `K8sHubPage`) · `lib/clusterHref.ts` · `ManagerMenuBar` · `Sidebar` 로고 flyout. Backend: `home_prefs.RETIRED_PATHS`.

### Removed
- **나의 아일랜드 삭제** — 개인 커스텀 화면(`/island`)과 상단바 「나의 아일랜드」 앱을 지웠다. 옛 주소는 첫 화면으로 간다. 기존 아일랜드 데이터(`islands` 테이블)는 지우지 않고 남겨 두었다. Backend: `routers/island.py`·`models/island.py` 삭제. Frontend: `pages/IslandPage.tsx`·`components/island/` 삭제.

## [1.127.0] - 2026-12-09

### Changed
- **버튼·입력 높이 한 가지(32px)로** — 같은 줄에 놓인 입력·선택 상자와 버튼의 높이가 34~40px 로 제각각이던 것을 32px 하나로 맞췄다(표 안 작은 칸은 28px). Frontend: `ui/button` 기본·sm·icon `h-8`, `ui/input` `Input`·`Select` `h-8`, 한 줄 입력 440여 곳 `py-*`→`h-8`, 화면별 버튼 상수 31개, 직접 클래스를 쓴 동작 버튼 560여 곳(공용 빈 상태 버튼 포함) (D-257).
- **입력 상자 테두리가 또렷해지고 모양이 하나로** — 입력·선택 상자의 테두리가 바탕보다 3배 이상 진해져(기본 라이트 테마에서 1.24:1 → 3.22:1, 다크·comfort 테마 포함) 칸 경계가 잘 보인다. 회색으로 채운 입력과 흐린 파란 후광 포커스를 없애고, 카드와 같은 바탕에 포커스는 파란 테두리 한 줄로 화면 전체를 맞췄다. Frontend: 공용 `components/ui/input.tsx`(`Input`·`Textarea`·`Select`·`fieldClass`), `--input` 토큰 전 테마 3:1 이상, 입력 클래스 상수 73개·JSX 입력 450여 곳 치환 + `border-border` 입력의 테두리를 `--input` 으로 바꾸는 index.css 규칙 (D-256).
- **모서리 기본값 각진(square) 패턴** — 카드·버튼·입력·글자 칩의 모서리가 기본으로 직각이 됐다. 예전 둥근 모서리는 설정 ▸ 화면 UI 설정 「모서리」에서 고를 수 있고 같은 계정의 다른 기기에도 따라온다. 점·아바타·스위치 같은 원형은 그대로다. Frontend: Tailwind `rounded-sm~2xl`·index.css 고정 radius 가 `--corner` 배율(기본 0)을 곱한다(`stores/cornerStore.ts`, `<html data-corners>`), 알약형 글자 칩 `rounded-full` → `rounded` (D-258).

## [1.126.1] - 2026-12-09

### Fixed
- **점검 히트맵 — 오래된 결과·보류·갱신 실패 구분**: 표시 값보다 새로운 실행이 실패/건너뛴 셀에 표식(점)과 툴팁 안내를 붙이고 「이상」 건수에 포함한다. 수동 입력의 「판정 보류」를 「결과 없음」과 다른 점선 셀로 보이고, 60초 자동 갱신이 실패하면 캐시된 결과 위에 「새로고침 실패」 안내를 띄운다. Frontend: `heatmapModel.lastRunProblem`·`isIssue`, `CheckHeatmapPage` 경고 줄.

## [1.126.0] - 2026-12-09

### Changed
- **서비스 구성 설정 버전 이름을 날짜로** — K8S 허브 ▸ 구성 ▸ 서비스 구성의 버전이 `V3` 대신 저장 시각 `20261209-14:32`(같은 분이면 `.2`)로 보인다. 버전 선택·비교·적용 대화상자·노드 탭(적용된 버전)·적용 이력·요약·드리프트 배너·실행 로그·드리프트 알람 문구 모두 같은 이름을 쓰고, URL `?version=` 도 날짜 이름이다(옛 순번 링크도 열린다). 시간대는 적용 설정 「버전 이름 시간대」(기본 Asia/Seoul). 내부 순번은 그대로라 저장 충돌 검사·노드 백업 파일(`.pep-bak-v{n}`)은 바뀌지 않고, 적용 실행 로그 시작 줄에 기준 버전 이름과 백업 접미사 대응을 남긴다. 기존 버전은 부팅 마이그레이션이 저장 시각으로 이름을 채운다. Backend: `services/service_config/version_label.py` · `service_config_versions.version_label`·`service_config_apply_runs.version_label`. Frontend: `components/service-config/versionName.ts`.

### Added
- **클러스터 권한 — 역할별 지정** — 설정 ▸ 클러스터 권한에 「사용자별 / 역할별」 탭이 생겼다. 역할별 탭에서는 클러스터 × 역할(operator·viewer) 한 표로 역할 사용자 전원의 숨김·읽기·편집을 한 번에 지정하고 일괄 저장한다(감사 로그). 적용 순서는 admin → 사용자 직접 지정 → 역할 지정 → 테넌트 → 기본 규칙이고, 역할 지정은 클러스터를 제한하지 않아 다른 역할에는 영향이 없다. 사용자별 표에 「역할 지정」 열과 근거 `역할 <role>` 이 보인다. Backend: `models/tenant.py` `ClusterRoleGrant`(`cluster_role_grants`) · `services/cluster_access.py` · `routers/cluster_access_grants.py` `GET /cluster-access/roles`·`PUT /cluster-access/role-grants/bulk` · 알림 수신자·`my-cluster-access` 도 같은 판정. Frontend: `components/settings/ClusterAccessManager.tsx`.

### Changed
- **설정 화면 설명은 hover 로** — 설정(`/settings`) 전 탭에서 상시 보이던 설명 문장·라벨 괄호 설명·입력 아래 도움말·사용 팁 카드를 제목·라벨 옆 ⓘ(`InfoHint`)와 선택지 툴팁으로 옮겼다. 화면에는 값·상태·경고·오류만 남는다(디버그 모드 이벤트 수는 카드 부제, 테넌트 제한 클러스터 수는 한 줄 요약).

## [1.125.1] - 2026-12-09

### Removed
- **설정 ▸ 클러스터 「아이콘 일괄 생성」 버튼 삭제** — 아이콘이 없는 클러스터에 빌더 아이콘을 한 번에 만들던 버튼과 확인 창을 없앴다. 클러스터 아이콘은 행의 아이콘 picker 로 하나씩 설정한다(이미 생성된 아이콘은 그대로). Frontend: `pages/SettingsPage.tsx`.

## [1.125.0] - 2026-12-08

### Added
- **K8S LLM OPS — AI 진단·조치 가이드** — 클러스터 허브 ▸ 점검 ▸ **AI 진단**에서 등록된 LLM(설정 ▸ AI·LLM 의 용도 `ops_findings`)이 최근 점검 매트릭스·심층 점검·알람·노드 인스펙터 결과를 원인 단위 이슈로 묶고 원인과 확인/변경 단계 조치 가이드를 추천한다. 사내 문서(LLM 위키)·업무 가이드·운영 노트를 근거로 인용한다. 분석 전용이라 실행 버튼이 없고(명령 복사·콘솔 이동만), 변경 여부는 LLM 라벨이 아니라 서버가 명령을 다시 분류한다. 실행 로그가 실시간으로 흐르고 LLM 이 없거나 응답이 깨지면 규칙 기반 이슈로 남는다. 점검 매트릭스 결과가 경고·심각이면 디바운스를 두고 자동 분석한다. 이슈는 열림·확인함·해결됨·무시와 피드백을 남기고 같은 원인은 재발 횟수로 쌓인다. Backend: `routers/llm_ops.py` · `services/llm_ops/` · `models/llm_ops.py`. Frontend: `pages/AiDiagnosePage.tsx` · `components/llm-ops/`.
- **운영 점검 리포트** — DevOps Manager ▸ **AI 운영** 탭에서 하루 운영 점검 리포트(전체 + 클러스터별)를 본다. 숫자·표는 코드가 집계하고 LLM(`ops_daily_report`)은 요약·권장 조치만 쓰며, LLM 장애 시 집계만 있는 리포트를 만든다. cron(기본 07:30 Asia/Seoul)으로 자동 생성·관리자 앱 알림, 「지금 생성」은 실시간 로그와 함께, MD 로 내보낸다. 클러스터 행에 AI 이슈 배지. Backend: `services/llm_ops/report.py` · beat `llm-ops-report-dispatcher`.
- **LLM 위키(`/llm-wiki`)** — 사내 DevOps MD 문서를 Git(HTTPS)·서버 경로·업로드(.zip/.md)로 등록해 헤딩 단위로 자르고 임베딩해 AI 진단·챗봇·장애 분석의 RAG 근거로 쓴다. 바뀐 파일만 다시 동기화하고(실시간 로그, 관리자는 git 명령 줄까지), LLM(`wiki_compile`)이 주제별 위키 페이지 초안을 만들면 관리자가 승인해야 반영된다. 해결된 AI 이슈는 관련 위키 페이지에 「운영 사례」 변경 제안으로 환류된다. Backend: `routers/llm_wiki.py` · `services/llm_wiki/` · `rag_service` 검색원 `wiki_page`·`wiki_chunk` · beat `llm-wiki-sync-dispatcher` · 이미지에 git 추가. Frontend: `pages/LlmWikiPage.tsx` · Settings ▸ AI·LLM ▸ LLM OPS 섹션.

### Changed
- **허브 점검▾ 「결과 리뷰」 → 「AI 진단」** — 점검 하위 메뉴의 하루 점검 AI 리뷰 자리를 AI 진단이 대신한다. 옛 결과 리뷰 뷰는 링크로 계속 열린다.

## [1.124.1] - 2026-12-04

### Added
- **DevOps Manager(`/manager`)** — 등록한 클러스터 전부를 한 화면에서 보는 홈이 생겼다(홈 `/` 과 별개, 사이드바 K8s 클러스터 그룹). 클러스터마다 한 줄(상태·버전·노드 수·알람·구성 문제)로 운영 레벨별로 묶고 문제 있는 클러스터가 위로 오며, 펼치면 문제 있는 K8S 서비스·열린 알람·점검 문제·노드 OS 만 보이고 정상은 「정상 N개」로 접힌다. 「서비스 매트릭스」로 클러스터 × 서비스 상태를 한 표로, 차트는 클러스터별 CPU·메모리·API 요청·etcd fsync 를 그리되 많으면 상위 3개만 색으로 강조한다. 「모든 문제」·「구성」 탭은 전체 클러스터의 문제·기준과 다른 구성을 한 표로 모은다. 관리자는 차트 PromQL 을 화면에서 고친다. 환경 구분은 기존 클러스터 운영 레벨을 쓴다. Backend: `routers/manager.py` · `services/manager_overview.py`(새 수집 없이 서비스 구성·노드 인스펙터·운영 점검·알람 집계, AppSetting `manager.charts`). Frontend: `pages/ManagerPage.tsx` · `components/manager/`.
- **DevOps Manager 앱 서비스·노드 OS 서비스** — 클러스터를 펼치면 K8S 와 같은 단계에 「앱 서비스」·「노드 OS」가 생겼다. 앱 서비스는 네임스페이스 안의 주요 앱을 라벨 셀렉터(입력하는 동안 일치 리소스 표시·추천 셀렉터) 또는 직접 고른 리소스로 등록하고, 워크로드 Ready(정상 기준: 모든 레플리카 | 최소 50%)·CronJob 최근 실패·연결된 열린 알람으로 상태를 본다. 앱 상세(`/manager/apps/:appId`)에서 리소스·이벤트·알람·차트를 보고 재시작·스케일을 실시간 로그로 실행한다(관리자는 kubectl 동등 명령 줄). 노드 OS 상세(`/manager/os/:clusterId`)는 노드별 OS·커널·containerd 를 기준(설정, 없으면 노드 다수결)과 비교하고 NotReady·파라미터 위반·에이전트 무응답·노드 인스펙터 판정·최근 OS 파라미터 변경을 모은다. 서비스 매트릭스에 앱 서비스 열, 차트 편집에 범위(클러스터·앱 서비스·노드 OS) 탭. Backend: `services/manager_apps.py` · `models/manager_service.py`(`manager_app_services`·`manager_os_services`) · `routers/manager.py` 앱·OS 엔드포인트. Frontend: `pages/ManagerAppPage.tsx` · `pages/ManagerOsPage.tsx` · `components/manager/ManagerAppDialog.tsx`.
- **Manager 클래식 테마** — 테마 선택(설정 · 사이드바 테마 메뉴)에 「Manager 클래식」이 추가됐다. 흰 바탕 · 링크 블루 · 차콜 사이드바 · 3px 라운딩 · Helvetica 계열 글꼴 · 자간 0 의 클래식 관리 콘솔 모습이고, 이 테마에서만 정상 상태가 녹색으로 보인다. Frontend: `stores/themeStore.ts` `manager`(standalone) · `index.css` `html.manager` · `.status-ok`/`.hub-tab`/`.row-menu-btn` 훅 클래스 · `DESIGN_SYSTEM.md` §12.1.

### Fixed
- **LiteLLM 연결 시 "모델이 비어 있다"** — `/v1/models` 가 없는 LiteLLM(1.108 등)에서도 모델 목록이 나온다: 목록 조회가 `/v1/models` → `/models` → `/model_group/info` → `/model/info` 순으로 시도해 처음 모델이 나온 경로를 쓴다(프로필 '목록 조회'·라우팅 표 모델 후보·연결 진단 공통). 실패하면 "비어 있음" 대신 경로별 HTTP 코드와 원인(API 키 미지정·키 허용 모델 없음)을 보여 준다. 연결 진단은 기본 모델이 비면 용도별 라우팅에서 고른 모델로 응답을 시험하고, `/v1/chat/completions` 가 404 면 `/v1` 없이 다시 시도해 API 경로 설정을 안내한다. Backend: `services/llm/openai_provider.py` `probe_model_list` · `diagnostics.py` · `routers/llm_settings.py` `_route_models_for`.

### Changed
- **K8S 허브 탭 개편** — 탭이 「노드 · 상세 관리 · 자원 · 점검▾ · 구성▾ · 콘솔▾」 한 줄 내비게이션이 됐다(리소스 탭을 풀어 노드·상세 관리를 상위로, 관측·로그·진단 탭은 뺐다 — 화면 자체는 남아 링크로 열면 임시 탭으로 보인다). 하위 화면이 있는 탭은 마우스를 올리면 바로 하위 메뉴가 열려 한 번에 고르고, 탭과 하위 메뉴에 실패·경고 개수 배지가 붙는다(점검 항목·노드 인스펙터·OS 파라미터 감시·서비스 구성). 탭 아래 화면 제목·설명을 없애고 화면 버튼은 탭 행 오른쪽으로 옮겼으며, kubeconfig 미등록 같은 클러스터 문제는 본문 띠 대신 클러스터 이름 옆 `⚠ N` 배지로 보인다. 노드 표 행 끝 `⋯` 메뉴로 노드 인스펙터·SSH·노드 라벨·유지보수 시작·cordon · drain 에 바로 간다. Frontend: `components/k8s-hub/{HubTabs,HubClusterProblems,useHubBadges}` · `PageHeader` 허브 모드 · `node-hub/NodeRowMenu` · `DESIGN_SYSTEM.md` §12.12.2.
- **AI 템플릿 티 2차 정리(디자인 재감사 D-248~D-255)** — 모달 12곳 머리의 아이콘 상자를 없애고 설명 문장은 제목 옆 ⓘ 로 옮겼다. 카드·표 행 왼쪽의 색 띠(클러스터 카드·명령어 표·배치잡 행·WBS 흐름·CIDR 행 등)를 걷어 상태는 배지·아이콘 하나로만 보인다. 대시보드 지표 카드 숫자를 `text-xl` 로 줄이고 이모지 기본 아이콘을 아이콘으로 바꿨으며, 애드온 추가 템플릿은 한국어 이름·아이콘으로 바뀌었다. 장애 분석의 반짝이 아이콘은 「원인 분석」으로, 굵은 제목(`font-bold`)은 `font-semibold` 로 맞췄다. 마우스를 올려야만 보이던 행 버튼 11곳(편집·삭제·Grafana 열기 등)은 평소에도 흐리게 보이고 키보드 포커스로도 나타난다. Frontend: `.eslintrc.cjs` `SLOP_RE` 로 회귀를 막고 `DESIGN_SYSTEM.md` §12.12-1·4·10 확장 + #15 신설. 디자인 감사 스킬(`ux-ui-designer`)이 옛 기준(카드 `rounded-2xl`)으로 판정하던 문제도 고쳤다.

## [1.124.0] - 2026-12-04

### Added
- **노드 인스펙터 판정 엔진·API(1단계)** — 클러스터 노드들의 버전(kubelet·컨테이너 런타임·kube-proxy·PEP 에이전트)·커널·OS 일치와 sysctl 기준(ip_forward·swappiness)을 한 번에 검사해, 문제 행이 먼저 오는 전 항목 결과·노드별 근거·직전 실행 대비 새로 생긴/해소된 문제를 남긴다. 노드를 바꾸지 않는 조회형이며 실행 로그(관리자는 실제 나간 명령 포함)와 단계(대상 확인 → 사실 읽기 → SSH 수집 → 판정 → 결과)를 실시간으로 흘린다. 유지보수 중인 노드는 제외하고, 실패가 있으면 경고 확인을 막는다. Backend: `routers/node_inspector.py` · `services/node_inspector/` · `NodeInspectCheck`(검사 정의 DB 행, 클러스터 재정의)·`NodeInspectRun`(로그성 365일).
- **노드 인스펙터 화면** — K8S 허브 ▸ 점검에 「노드 인스펙터」 탭을 더했다. 왼쪽 실행 조건(모드·검사 그룹·대상 노드·유지보수 노드 포함)으로 실행하면 실행 로그가 실시간으로 쌓이고, 실행 단계 레일(대상 확인 → 사실 읽기 → SSH 수집 → 판정 → 결과) 옆에 「상태 | 결과」 표가 나온다. 경고·실패 행은 해당 노드·조치 명령(복사)·「자세히 보기」(기준·노드별 근거)를 보여 주고, 「문제만 보기」·노드별·버전 표·이력 탭, 다시 판정, 경고 확인, 텍스트 보고서·JSON 내보내기를 지원한다. Frontend: `pages/NodeInspectorPage.tsx` · `components/node-inspector/` · 공용 `StepRail`(DESIGN_SYSTEM §12.6.2). Backend: `GET …/runs/{id}/report.txt`·`report.json`.
- **노드 인스펙터 SSH 묶음 수집** — 실행 조건에서 「SSH 수집」을 켜고 계정·비밀번호(또는 개인 키)를 넣으면 노드마다 한 번만 접속해 이름 해석(자기 FQDN·역방향·localhost·/etc/hosts·다른 노드 이름)·시간 동기·시계 차이·시간대·스왑·THP·nofile·디스크/inode 여유·필수 명령을 조회 명령 묶음으로 읽어 판정한다. 접속 정보는 그 실행에만 쓰고 실행 기록·감사·로그 어디에도 저장하지 않으며, 관리자는 실행 로그에서 실제 나간 명령을 본다. 검사 명령은 DB 행이고 쓰기·변경 명령(파일 쓰기 리다이렉트·rm·systemctl start/stop/restart·sysctl -w·kubeadm 등)이 든 검사는 실행하지 않는다. SSH 없이 돌리면 SSH 검사는 「해당 없음」. Backend: `services/node_inspector/{script,ssh_collect,ssh_parse}.py`, 디스크처럼 경고·실패 2단계 기준(`params.fail_op`). Frontend: `components/node-inspector/SshAccessFields.tsx`.
- **노드 인스펙터 검사 관리** — 노드 인스펙터 머리글의 「검사 관리」에서 검사 정의를 화면으로 추가·수정·삭제한다. 기본 검사는 사실·명령·판정 방식이 잠기고 기준값·심각도·문장·조치·대상만 바꿀 수 있으며 「기본값으로」 되돌린다. 「이 클러스터」로 저장하면 그 클러스터만 재정의(operator), 「공통」은 관리자만. 쓰기·변경 명령이 든 SSH 명령은 입력 중 「저장 불가」로 표시되고 서버가 저장을 거부하며, 명령 원문은 관리자만 보고 고친다. 「시험 실행」은 저장 전 편집 내용으로 노드 1대(노드 간 검사는 전부)를 돌려 판정·노드별 값·원래 출력을 실시간 로그와 함께 보여 주고 아무것도 저장하지 않는다. 생성·수정·재정의·삭제·되돌리기·시험 실행은 감사 로그에 남는다(바뀐 필드 이름만). Backend: `services/node_inspector/checks.py`(검증·CRUD) · `routers/node_inspector.py`. Frontend: `components/node-inspector/{ChecksManager,CheckEditor,CheckTestPanel}.tsx`.
- **노드 인스펙터 점검 연동** — 심층 점검 「노드 인스펙터」(`node_inspector`)가 점검 매트릭스 cron·점검 항목·점검 결과 리뷰에 들어간다. SSH 접속 정보 없이 K8S API·노드 에이전트 사실만으로 같은 엔진을 돌려 실패는 위험, 경고는 경고로 판정하고(수집 실패만 있을 때 상태는 설정), 실행은 노드 인스펙터 이력에도 남는다. 점검 항목 행의 마지막 상태는 인스펙터 탭에서 직접 돌린 최근 실행도 반영해 클러스터 상태 아이콘이 따라오며, 「결과 보기」로 인스펙터 탭으로 이동한다. Backend: `registered_checks/node_inspector_checker.py`(런북 명령·단계·셀 대표값 「건」) · `ops_check_service` 카탈로그 `view`.
- **노드 추가 전 마법사·업그레이드 전 게이트** — 노드 인스펙터 머리글 「노드 추가 전」에서 4단계(노드 지정 → 접속 정보 → 검사 → 노드 그룹)로 클러스터에 넣기 전 새 호스트를 검사한다. 호스트 패턴(`wk-[09-12].dc1…`, IP 범위)을 넣고 「확인」하면 이름 해석·SSH 포트 응답·이미 노드인지가 실시간 로그와 함께 표로 나오고, 고른 호스트를 SSH 로 한 번씩 읽어 이름 해석(기존 노드 포함)·시간·스왑·THP·디스크·필수 명령·이전 클러스터 잔여물을 판정한다. 실패가 있거나 한 대도 못 읽으면 계속할 수 없고, 경고·수집 실패만 있으면 「N건 확인」(확인자 기록) 뒤 계속하며, 마지막에 서비스 구성 노드 그룹 일치를 보고 완료 결정을 실행 기록에 남긴다. 업그레이드 전 실행은 결과 위에 「업그레이드 준비 — 됨/안 됨」(실패 0 · 경고 확인 · 24시간 안)을 보여 준다. 이름 해석 쌍 검사는 큰 클러스터에서 이름순 고리 이웃만 고르는 결정적 표본으로 바꿨다. Backend: `services/node_inspector/prejoin.py` · 게이트·prejoin API. Frontend: `components/node-inspector/PrejoinWizard.tsx`.

## [1.123.0] - 2026-12-04

### Added
- **점검 히트맵(`/check-heatmap`)**: 점검 매트릭스 결과를 클러스터(가로) × 점검 항목(세로) 정사각형 셀 히트맵으로 한 화면에 본다. 정상 초록·경고 주황·위험 빨강(지표형)·비정상 빨강 빗금(상태형), 기본 크기는 가로·세로 모두 한 화면에 맞추고, 셀 범위를 끌면 그 범위로 확대·더블클릭으로 복귀·Ctrl+휠로 확대/축소한다. 셀을 누르면 점검 매트릭스와 같은 셀 상세가 열리고, 「설정」 드로어에서 상태 색을 개인 지정(이 브라우저 저장)하고 지표형 항목의 임계치 편집 화면으로 간다. 메뉴: 점검·진단 ▸ 점검 히트맵. Frontend: `pages/CheckHeatmapPage.tsx`·`components/check-heatmap/`·`stores/checkHeatmapStore.ts`(새 API 없음 — `GET /check-matrix/grid` 재사용).

### Changed
- **서비스 구성 — 「수집」 하나 · 수집 이력(날짜별 diff·원복) · 노드 탭 적용·롤링 재시작**: "현재 값으로 V1 만들기" 버튼을 없앴다 — 수집된 값이 있으면 화면을 열 때 첫 값이 자동으로 기준 버전(V1 · 가져옴)이 되고, 값이 없을 때만 「수집」을 누른다. 서비스마다 따로 있던 「K8S API 로 수집」·「SSH 로 수집」 버튼은 「수집」 하나로 합쳐 서비스의 수집 방식(K8S API 는 바로, SSH 는 수집 창)으로 나눠 실행한다. 새 **수집 이력** 탭은 값이 바뀐 수집을 날짜별로 보여 주고 그날 값 ↔ 지금 값을 키·노드별로 비교하며, 「이 날짜 값으로 원복」이 그날 값으로 새 버전(저장됨·미적용)을 만든다. 적용은 설정 화면에서 **노드** 탭(CILIUM 은 「적용」)으로 옮겼다 — Cloudera Manager 처럼 노드 표(적용된 버전·설정 대기 — 재시작 필요·드리프트·현재 값 출처·마지막 재시작)에서 골라 적용하고, CONTAINERD·KUBELET·CILIUM 은 「적용 후 바로 재시작」을 끄면 파일·ConfigMap 만 바꿔 두었다가 「롤링 재시작」(한 번에 N대·배치 사이 대기·실패 시 중단·cordon/drain)·「선택 노드 재시작」으로 나중에 반영한다. Backend: `services/service_config/history.py`·`nodes.py`, `GET …/history`·`…/history/diff`·`POST …/history/restore`·`GET …/nodes`·`POST …/restart/stream`(실행 이력 `options.action=restart`), 적용 옵션 `restart=false` 를 CONTAINERD·KUBELET 에도. Frontend: `NodesView`·`CollectHistoryView`·`RestartDialog`.

## [1.122.0] - 2026-12-03

### Changed
- **K8S 접근 권한 — 권한 프리셋을 한 줄 목록으로**: 같은 크기 카드 5장을 이름·요약·범위·위험이 열로 맞는 목록 하나로 바꿨다. 고른 프리셋만 펼쳐 실제 허용 대상(쓰기/읽기/진입)을 보여 주고, 위험은 보통·높음일 때만 표시한다. Frontend: `components/k8s-rbac/PresetList.tsx`.
- **K8S 접근 권한 — 선택·탐색 정리**: 네임스페이스·롤·ServiceAccount 선택을 검색 가능한 선택기로 바꾸고, 클러스터 허브 안에서는 중복 제목을 없앴으며, 「시스템 포함」 상태를 주소(`?sys=1`)에 둬 새로고침·링크 공유에도 유지한다. 탭과 패널을 스크린리더용으로 연결했다.

## [1.121.1] - 2026-12-03

### Fixed
- **서비스 구성 ▸ CONTAINERD 적용 — 실패 시 certs.d 도 되돌림**: certs.d(hosts.toml·인증서)를 먼저 쓴 뒤 config.toml 편집·재시작·확인이 실패하면 config.toml 만 백업으로 복원되고 새 hosts.toml·인증서는 노드에 남던 문제를 고쳤다. 자동 복원이 켜져 있으면 이번에 기록한 파일은 백업으로(새로 만든 파일은 지움), 옮긴 레지스트리는 제자리로 되돌리고 노드 결과에 「certs.d 백업으로 복원함」을 남긴다. Backend: `apply_nodes._restore_certs_d`.

## [1.121.0] - 2026-12-02

### Changed
- **K8s 클러스터 허브 개요 탭 제거** — `/k8s` 1행 카테고리에서 「개요」(클러스터 상세)를 없애고 기본 화면을 리소스 ▸ 노드로 바꿨다. 옛 `/k8s/:id/overview`·`/clusters` 링크는 노드 화면으로 이동한다. Frontend: `hubViews.ts` `DEFAULT_HUB_VIEW='nodes'`·`RETIRED_HUB_VIEWS.overview`.

## [1.120.4] - 2026-12-02

### Fixed
- **kubeconfig 는 정상인데 `kubectl get nodes` 만 401(`memcache.go:265`)로 실패하던 문제**: kubectl 이 `--server <API Endpoint>` 로 kubeconfig 의 server 를 덮어써, API Endpoint 를 나중에 다른 주소로 고친 클러스터는 이 클러스터의 토큰을 다른 apiserver 에 보내 인증 거부됐다(같은 kubeconfig 로 새로 등록하면 둘이 다시 일치해 정상). Backend: 연결 검증·cilium-config 조회·심층 점검 kubectl 이 kubeconfig server 로 접속하고, 연결 검증은 API Endpoint ≠ kubeconfig server 를 사유로 알리며 kubectl 오류를 klog 접두사 없이 끝까지(인증 거부 표시) 보여준다. kubeconfig server 가 허용 대역 밖이면 kubectl 단계도 건너뛴다.
- **모델에 없는 레거시 테이블 때문에 클러스터 삭제가 막히던 문제(`task_cluster_id_fkey`)**: 1.120.3 의 연관 데이터 정리가 모델 메타데이터만 보고 있어, 운영 DB 에만 남은 테이블의 FK 위반으로 삭제가 계속 실패했다. Backend: `cluster_purge` 가 운영 DB 카탈로그(`pg_constraint`)의 실제 FK 그래프로 자식·손자 행을 정리하고(nullable 이면 연결만 해제), 모델 밖 테이블에서 지운 행 수는 삭제 감사 기록(`purged_unmanaged_tables`)에 남긴다.
- **SECRET_KEY 가 바뀐 뒤 kubeconfig 암호문이 그대로 쓰이던 문제**: 저장된 kubeconfig 가 현재 키로 복호화되지 않으면 암호문이 평문처럼 흘러나와 kubeconfig 파일을 덮어쓸 수 있었다. Backend: `resolve_kubeconfig` 가 이를 감지해 남은 파일로 DB 를 다시 채우거나(현재 키로 재암호화), 파일이 없으면 「SECRET_KEY 불일치 — 재업로드」 사유를 돌려준다.

## [1.120.3] - 2026-12-02

### Fixed
- **kubeconfig 갱신 후에도 일부 클러스터만 401 이 나던 문제**: kubeconfig 를 다시 저장해도 그 요청을 받지 않은 다른 backend 파드·celery 워커의 `/tmp` 에 남은 옛 파일(만료 토큰)이 계속 쓰여 401 이 났다(같은 kubeconfig 로 새로 등록하면 새 경로라 정상). Backend: `resolve_kubeconfig` 가 표준 저장 경로 파일을 DB 내용과 비교해 다르면 원자적으로 다시 쓴다(운영자가 지정한 외부 경로는 파일이 원본 — DB 사본 갱신). cilium-config 실시간 조회도 경로 직접 사용 대신 resolver 경유.
- **이력이 쌓인 클러스터가 삭제되지 않던 문제**: 클러스터 삭제 시 손자 테이블을 손 목록으로만 정리해, 목록에 없던 `playbook_runs → playbooks` 등 FK 위반으로 삭제가 500 으로 막혔다. Backend: `cluster_purge` 가 삭제 대상 행을 참조하는 자식 테이블을 메타데이터에서 자동 탐지해 재귀적으로 먼저 정리(nullable·SET NULL·보존 대상은 연결만 해제).

## [1.120.2] - 2026-12-02

### Fixed
- **K8s 허브 오류·없는 클러스터 상태 표시**: `/k8s/:clusterId` 에서 클러스터 목록 조회가 실패하거나 주소의 클러스터가 목록에 없을 때(삭제·권한 없음) 서브뷰를 클러스터 정보 없이 그대로 열던 것을, 서버 사유와 「다시 시도」가 있는 오류 화면 / 「클러스터를 찾을 수 없습니다」 안내로 바꿨다(탭은 숨김, 목록 로딩 중에는 막지 않음).
- **K8s 허브 「클러스터 전환」 버튼 키우기·`[` `]` 단축키 안내 상시 표시**: 전환 버튼 높이를 약 24px → 30px 로 키웠고, 화면 이동 단축키 안내를 좁은 화면에서도 보이게(`이동`) 하고 스크린리더용 설명·`aria-keyshortcuts` 를 붙였다.

## [1.120.1] - 2026-12-02

### Changed
- **서비스 구성 화면 비평 반영** — 헤더 조작을 줄이고 실행 로그를 한곳으로 모은다. 헤더는 버전·비교·**적용…**(주 행동)·**현재 값 수집 ▾**(방식 메뉴, "읽기만 한다" 안내)·**⋯**(적용 설정·항목 관리)로 정리하고, K8S API 수집·적용 로그는 **한 패널·한 「로그 보기」 토글**(수집/적용 탭)로 합쳤다. 본문 카드를 `MacCard` 로 바꾸고 집계 줄은 비정상 수치만 경고색으로 강조. SSH 수집 모달의 로그 통합은 후속. Frontend: `ServiceHeaderMenus`·`ExecLogPanel` 추가, `ApplyRunPanel hideLog`.

## [1.120.0] - 2026-12-02

### Changed
- **업무 관리 게시판 필터 줄 통일 + 권한 안내**: `/tasks-mgmt` 의 선택형 필터(분류·상태·우선순위·등록 타입·모듈·스프린트)를 하나의 `FilterSelect`(Base UI Select — 방향키 이동·타입어헤드·Esc 닫기·포커스 복귀)로 통일하고, 필터가 걸린 항목은 강조색으로 보이게 했다. 헤더 버튼·입력은 `rounded-xl`·36/34px 로 맞췄다. viewer 는 JIRA·Confluence 가져오기와 업무 추가 버튼이 숨겨지는 대신 비활성 + 사유(`useCanOperate`)로 보인다. Frontend: 필터 줄을 `components/work-items/WorkItemFilterBar.tsx` 로 분리.

## [1.119.0] - 2026-12-02

### Added
- **서비스 구성 ▸ CONTAINERD — 레지스트리(certs.d) 탭**: 지금까지 config.toml 만 읽어 빠져 있던 `/etc/containerd/certs.d/<레지스트리>/hosts.toml`(미러·server·capabilities·skip_verify·ca·override_path·header)과 인증서 파일을 노드별로 수집·비교하고 설정 버전으로 저장·적용한다. 「SSH 로 수집」에 「certs.d 함께 수집」(기본 켬, 디렉터리는 config.toml `registry.config_path` 를 따름)이 생겼고, 개인 키(`*.key`·PRIVATE KEY 가 든 파일)는 노드에서 걸러 크기·권한만 가져온다. 새 탭은 왼쪽 레지스트리 목록 / 오른쪽 hosts.toml 편집 폼·미리보기·노드 현재 값(같은 값끼리 묶고 다른 노드는 줄 단위 차이)·파일 표(인증서 주체·만료 D-N·노드 간 일치)로 구성되고, 편집은 설정 탭과 같은 저장 바로 새 버전에 담긴다(노드 그룹은 레지스트리 단위 재정의). 적용은 바뀐 파일만 백업 후 기록·확인하고, 버전에서 지운 레지스트리는 `.pep-bak-v{n}` 로 옮기며, config.toml 값이 그대로면 cordon·재시작하지 않는다(containerd 가 이미지 받을 때마다 hosts.toml 을 다시 읽음). 노드와 버전이 다른 hosts.toml·인증서는 드리프트·변경 이력·알람으로, 인증서 만료 임박(기본 30일, 적용 설정에서 변경)·만료는 레일 상태 점과 요약 탭 「인증서 만료 임박」으로 보인다. Backend: `services/service_config/registry_hosts.py`, `service_config_versions.files`(JSONB, 개인 키 제외), 적용 설정 `containerd_certs_dir`·`certs_expiry_warn_days`, `collect-containerd-config` 의 `collect_certs_d`·`certs_d_dirs`. Frontend: `RegistryHostsPanel`, `useRegistryDraft`, `registryToml`.

## [1.118.1] - 2026-12-02

### Added
- **노드 화면 + 유지보수 모드**: K8s 허브 ▸ 리소스 ▸ **노드**(`/k8s/:clusterId/nodes`, `/nodes` 는 허브로 이동)에서 K8S 상태 · 열린 알람 · 노드 에이전트 보고 · DC 위치 · 유지보수 여부를 노드 한 행으로 본다. 보기는 **표**(역할·검색(glob)·비정상/유지보수/cordon/에이전트 무응답 필터)와 **랙 지도**(DC 홀 → 랙 → U, 노드 1대 = 칸 1개, 위치는 DC 인벤토리의 노드 이름 연결) 두 가지이고, 노드를 고르면 판정 근거·알람·에이전트·위치·진행 중 유지보수가 오른쪽에 나온다. **유지보수 시작**(노드 glob 또는 클러스터 전체, 종료 시각·사유 필수, 최대 기간 AppSetting `maintenance.settings.max_hours` 기본 72시간)을 걸면 상태 판정은 계속되고 그 노드 알람은 인박스에 남되 개인 알림·채널 전송만 멈춘다(`suppressed_count` 증가). 시작·종료는 operator, 감사 `maintenance.start`·`maintenance.end`. Backend: `routers/node_hub.py`(`GET /clusters/{id}/node-overview`·`GET|POST /clusters/{id}/maintenance`·`POST …/maintenance/{wid}/end`), `services/node_hub.py`(집계 — K8S 조회 실패 시 DB 가 아는 노드만 unknown), `services/maintenance.py`(판정 단일 원본), `models/maintenance_window.py`, `alert_router.apply_notification` 의 `skipped_maintenance`. Frontend: `pages/NodesPage.tsx`, `components/node-hub/`, `hooks/useNodeHub.ts`.

## [1.118.0] - 2026-12-02

### Added
- **서비스 구성 — 컴포넌트 버전별 설정 키**: 항목마다 버전 규칙(이 버전부터 있음·제거됨·대체 키·메모·버전별 값 위치)을 두고, 이미 수집된 스냅샷에서 감지한 실행 버전(정적 파드 이미지 태그·kubelet/containerd/커널 버전·cilium 에이전트 이미지)으로 판정한다. 화면에 실행 버전과 항목별 버전 규칙이 보이고, 값이 없는 이유가 버전이면 「이 버전에 없음」으로, 실행 버전에 없는 키가 설정돼 있으면 「확인 필요」로 표시한다. 적용은 대상 노드 버전에 없는 키를 빼고 실행 로그·적용 대화상자에 남기며, 버전마다 키 이름·경로가 다르면 그 버전의 위치로 읽고 쓴다. 툴바 「항목 관리」에서 관리자가 버전 규칙·값 위치를 고치거나 새 버전에 생긴 키를 추가한다(코드 수정·재배포 없이). 시드: cilium `tunnel`→`routing-mode`·`tunnel-protocol`(1.14/1.15), kubelet 1.20~1.27 신규 필드. Backend: `services/service_config/version_rules.py`(실행 버전은 `component_versions` 감지 결과를 씀), `service_config_items.versions`, `GET|POST /service-config/catalog/{service}`·`PUT /service-config/catalog/items/{id}`, 적용 계획 `version_check`. Frontend: `CatalogDialog`, 설정 표 버전 규칙 줄.

## [1.117.0] - 2026-11-30

### Added
- **계정 잠금 — 5회 실패 잠금 + 메일 6자리 인증번호 해제**: 로컬 비밀번호 계정이 비밀번호를 연속 5회 틀리면 잠기고, 풀어 줄 때까지 유지된다(맞는 비밀번호도 거부). 로그인 화면은 잠기기 전 "n회 더 틀리면 잠깁니다" 를 알리고, 잠기면 등록 메일로 6자리 인증번호를 받아 직접 풀 수 있다(10분 유효·60초 재발송·5회 틀리면 무효, 번호는 해시만 저장). 요청 IP 가 담당자 표에 등록된 그 사람의 IP 와 같으면 실패를 세지 않고 이미 잠긴 계정도 비밀번호 확인을 받는다. 잠기면 관리자 알림 종(`account_locked`)과 감사 기록(`auth.lock`·`auth.unlock`). 실패 횟수·등록 IP 예외·인증번호 유효 시간 등은 Settings ▸ 접근 제어 ▸ **계정 잠금 정책** 에서 고친다(AppSetting `auth.lockout`). Backend: `services/account_lockout.py`, `POST /auth/unlock/request`·`/auth/unlock/verify`(public)·`POST /auth/users/{id}/unlock`·`GET/PUT /auth/lockout/settings`(admin), `users.failed_login_count`·`locked_at`·`locked_ip`·`unlock_code_*`(백업 마스킹 `unlock_code_hash`). Frontend: `components/auth/AccountUnlockPanel.tsx`, `components/settings/AccountLockoutSettings.tsx`.
- **Settings ▸ 시스템 담당자 — 한 화면 표 + 잠금 해제 버튼**: 가로 스크롤 없이 고정 비율 열로 바꾸고(긴 값은 말줄임 + 전체 값 hover), 행 높이를 줄였다(아바타 제거, 좌석은 이름 아래 보조 줄, 사번과 로그인 아이디는 한 열, 역할은 별도 열). 카드 설명·안내 배너는 제목 옆 정보 아이콘 hover 로 옮겼다. 비밀번호 재설정 옆 **잠금 아이콘**이 잠긴 계정에서만 빨갛게 켜지고 hover 로 상태(정상·연속 실패 n회·잠긴 시각과 IP)를 보이며, 눌러서 잠금 해제(실행 로그, 해제 후 비밀번호 재설정 선택). "관리자 계정 추가"·"담당자 추가" 두 버튼은 **계정 추가** 하나로 합쳤다 — 사번·이름·이메일·IP·좌석·담당 업무·역할을 한 창에서 넣는다.

## [1.116.0] - 2026-11-30

### Added
- **서비스 구성 — 구성 요소 버전 탭**: 9개 서비스마다 **버전** 탭이 생겨 구성 요소(etcd·컨트롤 플레인 정적 파드·kubelet·kube-proxy·containerd·커널·OS 이미지·cilium agent/operator/config·NIC 드라이버·펌웨어)의 노드별 버전·출처·기록 시각을 본다. 서비스 이름 옆 대표 버전 칩(여러 가지면 경고색), 노드 간 버전 혼재와 Kubernetes 버전 차이 정책(kubelet ≤ API 서버·3 minor, controller-manager·scheduler 1 minor, HA API 서버 1 minor) 위반 경고, 레일 상태 점 사유·요약 탭 버전 한 줄. 「버전 수집」은 기존 K8S API·정적 파드·NIC SSH 수집을 실시간 실행 로그와 함께 다시 부른다. Backend: `services/service_config/component_versions.py`(기존 스냅샷에서 파생) · `GET /service-config/clusters/{id}/component-versions`·`/{service}/component-versions` · 버전 수집이 cilium agent 를 노드별(`cilium_agent:{node}`)로도 기록. Frontend: `components/service-config/ComponentVersionsView.tsx`.

## [1.115.0] - 2026-11-27

### Changed
- **K8s 클러스터 목록(사이드바 flyout·「클러스터 전환」) — 운영등급 섹션 + 가독성**: 클러스터를 운영등급별 색 섹션(머리글 + 개수, 옅은 배경·테두리 — `--chart-*`)으로 묶고, 섹션 순서는 Settings 운영레벨 목록 순서를 따른다(기본 PROD → DEV → STAGE). 이름은 고정폭 글꼴 대신 화면 본문 글꼴 14px, 아래 줄에 리전 · 버전 · 노드 수를 보인다. 목록 폭을 320px 로 넓혔고, 「비정상 N개만 보기」 토글과 하단 「클러스터 등록」 항목은 걷어냈다(상태는 행마다 아이콘, 등록은 클러스터 관리 화면).
- **운영레벨 약칭**: Settings ▸ 운영레벨에 「약칭」 칸(예: PROD)을 추가 — 클러스터 목록 섹션 머리글에 쓰이고, 비우면 표시 라벨을 쓴다. 기본 레벨은 PROD·DEV·STAGE·TEST·DR 약칭과 운영 → 개발 → 스테이징 순서로 바뀌었고, 스테이징 기본 색은 경고 아이콘과 겹치지 않게 emerald. Backend: `OperationLevelItem.short_label`(약칭 없는 예전 데이터는 기본 레벨 value 기준 기본 약칭). Frontend: `levelShortLabel`·`levelSectionClasses`·`levelSectionStyle`, `FlyoutShell` `wide`.

## [1.114.0] - 2026-11-27

### Added
- **SSH — 여러 노드 화면 안 4분할 터미널 · 즐겨찾기 명령**: 콘솔 ▸ 「노드 SSH」를 **SSH** 로 이름을 줄이고, 연결하면 새 창(플로팅 창)이 아니라 화면 안 분할 칸에 터미널이 열린다. 허브 「SSH」 탭 옆 「대상 노드」 리스트박스에서 여러 노드를 고르고(다른 K8S 클러스터 노드·직접 입력 호스트도) 한 번에 연결하면 **Ⅰ → Ⅳ → Ⅱ → Ⅲ 사분면** 순서로 칸을 채우고, 4개가 넘으면 다음 쪽으로 넘긴다(최대 16세션, 칸 크게 보기, 클러스터를 바꿔도 세션 유지). 터미널 창마다 **★ 즐겨찾기** 메뉴와 칩 바로 자주 쓰는 명령을 입력·실행하고(변경 명령은 확인, 보이는 모든 창에 동시 보내기), 즐겨찾기는 추가·편집·삭제·순서·기본값 복원이 되며 **서버에 저장**된다(기본 명령 = 옛 커널 파라미터 콘솔 프리셋). 연결 단계·종료 사유·즐겨찾기 보내기는 노드별 실시간 로그(「로그 보기」). Backend: `routers/ssh_favorites.py`, `models/ssh_favorite.py`(`ssh_favorite_commands`), `services/ssh_favorites.py`. Frontend: `NodeSshPage`, `components/node-ssh/`, `SshTerminalWindow` `embedded` 모드, 허브 툴바 자리(`toolbarSlot`)·`keepAcrossClusters`.

### Added
- **알람 등록 요청 — PrometheusRule 자동 적용**: 「클러스터에 적용」으로 요청의 임계치를 적용 클러스터마다 `PrometheusRule`(알람 항목당 1개, 심각도별 rule)로 만들거나, PEP 가 만든 같은 규칙을 새 임계치로 교체한다(다른 도구가 만든 같은 이름은 덮어쓰지 않음). 실행은 실시간 로그로 보이고(관리자에게는 실제로 보낸 K8S API 호출부터), 클러스터별 결과·로그가 요청에 남으며, 모두 성공하면 「진행」 요청이 자동으로 「완료」가 된다. 「규칙 미리보기」로 적용 전 YAML 을 보고, 「적용 설정」에서 네임스페이스·ruleSelector 라벨·이름 접두사·알람 라벨·클러스터별 재정의를 고친다. Backend: `services/alarm_rule_apply.py`, `/alarm-requests/{id}/apply-rules/stream`·`/rule-preview`·`/apply-settings`, `alarm_requests.apply_runs`. Frontend: `RuleApplyPanel`, `RulePreviewDialog`, `ApplySettingsDialog`.

### Changed
- **알람 등록 요청 — 승인 절차 대신 상태 항목 하나(진행·완료·반려)**: 등록하면 바로 「진행」이고, 처리 담당(operator 이상)이 상세의 상태 항목을 진행 / 완료 / 반려 로 바꾼다(반려는 사유 필수, 어느 상태로든 다시 변경 가능). 완료로 바꾸면 수정 임계치가 알람 카탈로그 기본값이 된다. 기존 요청은 부팅 때 요청됨·검토 중·승인 → 진행, 반영 완료 → 완료로 바뀐다. Backend: `POST /alarm-requests/{id}/status`(기존 `/action` 대체). Frontend: 상세의 상태 라디오 그룹 + 처리 메모.

## [1.113.0] - 2026-11-26

### Added
- **알람 등록 요청**: 서비스 담당자가 `/alarm-requests`(사이드바 「관측」)에서 운영 알람 추가·임계치 변경을 요청한다 — 요청자(로그인 사용자 자동), 서비스 명(k8s·cilium·aistor·cnpg·keycloak·nexus·jenkins·argocd 등), metric 명(알람 항목), 알람 의미, 심각도별 **기본 임계치(expr·for)·수정 임계치(expr·for)** 표, 적용 클러스터(복수 선택), 비고. 관리자(operator 이상)는 검토 시작·승인·반려(사유 필수)·반영 완료로 처리하고 모든 처리가 이력·감사 로그에 남으며, 새 요청은 관리자에게·처리 결과는 요청자에게 알림이 간다. 알람 항목을 고르면 서비스별 **알람 카탈로그**의 의미·기본 임계치가 채워지고, 반영 완료된 수정 임계치는 카탈로그 기본 임계치로 저장된다(카탈로그는 화면에서 편집). 반영 완료는 처리 기록이며 클러스터에 명령을 보내지 않는다. Backend: `routers/alarm_requests.py`, `services/alarm_requests.py`, `alarm_requests`·`alarm_catalog_items` 테이블. Frontend: `pages/AlarmRequestsPage.tsx`, `components/alarm-requests/`.

## [1.112.0] - 2026-11-26

### Added
- **Namespaces 목록 Quota 사용/한도 열** — K8S 상세 관리 Namespaces → 목록에 NS 별 ResourceQuota 의 CPU 요청·메모리 요청·CPU 한도·메모리 한도·Pods 를 "사용 / 한도" + 사용률 막대로 보여준다(80% 이상 경고·100% 이상 위험 색, 정상은 중립색). 같은 자원을 여러 quota 가 걸면 먼저 막히는(사용률이 가장 높은) 것을 보이고, 셀에 마우스를 올리면 quota 이름이 보인다. 「사용률 높은 순」 정렬 버튼, 컬럼 표시/숨김 지원. Backend: `GET /k8s/{id}/namespace-quotas`(전 NS quota 1회 LIST, 목록 캐시 경유). Frontend: `components/k8s-manage/NsQuotaCell.tsx`.

## [1.111.0] - 2026-11-26

### Added
- **첫 로그인 「내 정보 등록」 팝업**: 이메일·IP 주소·좌석 위치 중 하나라도 비어 있으면 로그인 직후 닫을 수 없는 팝업이 떠서 등록해야 화면을 쓸 수 있다(빠져나가는 길은 로그아웃뿐, 담당 업무는 선택).
- **첫 로그인 비밀번호 변경**: 초기 비밀번호로 로그인한 계정(사번으로 자동 발급·관리자가 만들거나 재설정·부트스트랩 admin)은 같은 팝업에서 새 비밀번호(영문+숫자 8자 이상, 아이디·사번과 다르게)를 정해야 한다. 이미 사번으로 발급된 뒤 한 번도 바꾸지 않은 계정도 부팅 시 대상으로 표시된다. LDAP·SSO 계정은 제외. Backend: `users.must_change_password` 를 다시 사용(매 부팅 FALSE 초기화 제거), `POST /auth/me/password` 가 아이디·사번과 같은 새 비밀번호를 400 으로 거부. 이메일·IP 형식을 검사하고, 관리자가 값을 지워 다시 비면 다음 접속 때 같은 팝업이 뜬다. 사용자 메뉴의 내 정보 패널도 세 항목을 비운 채 저장할 수 없다. Backend: `GET /ui-settings/assignees/me`(`profileComplete`), `PUT /ui-settings/assignees/me` 이메일·IP 형식 검사. Frontend: `components/layout/ProfileSetupDialog.tsx`.

### Changed
- **홈(Main UI) 비우기 + 신규 사용자 기본 앱 K8s 클러스터**: 홈(`/`)은 모든 사용자에게 「메인 화면 준비 중」 안내와 「K8s 클러스터 열기」 버튼만 보여 준다(로그인 후 자동 이동 없음). 예전 홈의 업무 현황·플랫폼 현황(점검 매트릭스) 탭은 화면에서 빠지고 코드는 `pages/HomeDashboard.tsx` 에 남겨 둔다. 앱을 직접 고른 적 없는 사용자의 내장 기본 앱이 상단바 「업무 관리」에서 사이드바 「K8s 클러스터(/k8s)」로 바뀐다 — 관리자가 Settings 에 저장한 조직 기본 구성이 있으면 그대로 따른다. 배치잡은 `/batch-jobs` 에서 바로 연다.
- **정 담당역할·부담당 역할 → 「담당 업무」 한 칸으로 통합**: Settings ▸ 시스템 담당자 표·내 정보 패널·팀원 보드가 담당 업무 하나만 보여 준다. 기존 값은 부팅 시 「정, 부」 순서로 쉼표로 이어 `users.duty` 에 한 번 옮겨지고(옛 두 컬럼은 DB 에 남지만 쓰지 않는다), API 필드는 `primaryRole`/`secondaryRole` 대신 `duty` 다.

## [1.110.1] - 2026-11-26

### Fixed
- **노드 에이전트 이미지 안내 버전 정정**: 전용 Rust 에이전트 이미지(`node-agent`)가 처음 나온 릴리스를 1.106.0 으로 안내하던 것을 실제 첫 빌드인 **1.107.1** 로 고쳤다(1.107.0 이전 릴리스에는 이 이미지를 빌드하는 단계가 없었다). OS 파라미터 감시 설치 화면 안내·설치 매니페스트 주석·`deploy/k8s/node-param-agent/README.md`·`docs/DEPLOY_GUIDE.md`.

## [1.110.0] - 2026-11-26

### Added
- **로그인 화면 가입 신청 + 관리자 승인**: 관리자가 Settings ▸ 가입 신청에서 창구를 켜면(기본 꺼짐) 로그인 화면에 "가입 신청" 이 생기고, 아이디·이름·이메일·소속·사유·비밀번호로 신청한다. 관리자는 같은 탭에서 역할(viewer·operator)을 골라 승인하면 계정이 만들어지고, 거절 사유는 신청자가 로그인을 시도할 때 보인다(비밀번호가 맞을 때만 — 신청 여부를 캐는 경로가 되지 않게). 허용 이메일 도메인·비밀번호 최소 길이(영문+숫자, 아이디 포함 금지)·대기 기한·기록 보관 일수·대기 건수 상한을 화면에서 정하고, IP 당 제출 횟수 제한·봇 차단 숨김 필드·예약 아이디 차단·관리자 알림·감사 로그(`signup.*`)가 붙는다. 비밀번호는 신청 때부터 해시로만 보관하고 승인 뒤 신청 기록에서 지운다. Backend: `routers/auth_signup.py`, `services/signup_service.py`, `signup_requests` 테이블(백업 시 해시 마스킹). Frontend: `components/auth/SignupForm.tsx`, `components/settings/SignupRequestsPanel.tsx`.

### Changed
- **클러스터 상태 — 글자 라벨 대신 아이콘, 점검 탭 결과 기준**: 클러스터 옆 「위험」「경고」 글자를 없애고 아이콘 모양·색(정상 체크 · 경고 삼각형 · 실패 X · 결과 없음 빈 원)으로만 구분한다. 상태는 K8s 허브 「점검」 탭 항목들의 마지막 결과 중 가장 나쁜 값이고, 아이콘을 누르면 그 클러스터의 점검 탭이 경고·실패 항목만 걸러서 열린다(툴팁에 문제 항목 이름). 허브 헤더·사이드바 클러스터 목록·클러스터 레일·클러스터 관리 표·카드·점검 탭 상태 칸에 적용. Backend: `GET /ops-checks/summary`. Frontend: `ClusterCheckIcon`, `StatusIcon`, 점검 탭 `?filter=problem`.

## [1.109.0] - 2026-11-26

### Added
- **업무 알람 상용화 — 알림 화면·알림 설정·실시간 수신**: 상단 알림 종을 **업무 / 운영** 탭으로 나누고, 업무 탭은 일정 알람(지연·오늘 마감·**내일 마감**)과 업무 알림을 함께 보여준다. 새 알림은 실시간(SSE)으로 받아 토스트로 알린다. 새 화면 `/notifications` 에서 읽은 알림까지 다시 보고(종류·안 읽음·검색 필터, 안 읽음으로 되돌리기·삭제), 알림 종류마다 **앱·메일·메신저** 중 받을 곳과 하루 한 번 요약·방해 금지 시간을 고른다. 관리자는 메일(email 채널)·메신저(webhook 채널) 발송 채널을 지정한다. Backend: `GET /notifications/my/history`·`/my/stream`·`GET|PUT /my/prefs`·`GET|PUT /delivery-settings`, `UserNotificationPref`, Beat `user-notify-delivery`(매분). Frontend: `NotificationsPage`, `components/notifications/`, `ui/popover.tsx`.
- **업무 이벤트 알림 확대 — 배정·상태 변경·@멘션·마감 알림·구독**: 담당자로 지정되면 '업무 배정', 담당·등록·구독 중인 업무의 상태가 바뀌면 '상태 변경', 댓글에서 `@username` 으로 언급되면 '멘션'(같은 댓글의 댓글 알림과 겹치지 않음) 알림을 받는다. 매일 08:40 담당자에게 내일 마감·오늘 마감·지연 전환 알림을 하루 한 번 보낸다. 업무 상세 「구독」으로 담당자가 아니어도 그 업무의 알림을 받는다. Backend: `services/user_notify.py`, `services/work_alarms.py`, Beat `work-item-due-reminder`, `work_items.watchers`, `POST|DELETE /work-items/{id}/watch`.
- **일정 알람 라인별 '오늘 그만 보기'**: 알림 종의 지연·마감 라인마다 숨김 버튼을 둔다 — 오늘만 숨기고 내일도 미완료면 다시 보인다. 「숨긴 n건 다시 보기」로 되돌린다. Backend: `POST /work-items/my-alarms/{id}/dismiss`, `DELETE /work-items/my-alarms/dismissals`(`work_alarm_dismissals`, 30일 보존).
- **알림 채널 API 권한·비밀 값 노출**: 로그인만 하면 viewer 도 알림 채널을 만들고·고치고·지우고·테스트 발송할 수 있었고, 목록 응답에 SMTP 비밀번호·웹훅 헤더가 그대로 담겼다. 이제 조회는 operator(비밀 값 `********`, admin 이 아니면 웹훅 URL 도 가림), 생성·수정·삭제·테스트 발송·발송 이력은 admin 만 한다. 웹훅 대상은 http(s) 만 받고 루프백·링크 로컬(클라우드 메타데이터) 주소는 거부한다(사내 메신저 게이트웨이의 사설 IP 는 허용). 가려진 값을 그대로 저장하면 기존 값을 유지하고, 채널 변경은 감사 로그에 남는다.
- **동명이인에게 알림이 잘못 가던 문제**: 알림을 이름 문자열로 매칭해 같은 이름의 사용자가 서로의 알림(업무·장애 내용)을 봤다. 이제 생성 시 사용자 ID(`recipient_user_id`)로 저장해 그 ID 로 조회한다. 이름이 두 명 이상에게 해당하면 보내지 않고, 예전 행은 username·사번·유일한 이름일 때만 보인다(기동 시 기존 행 채움).
- **업무 알람의 지연·마감 판정 오류**: 마감일을 무시하고 시작일로 판정해 진행 중 업무가 전부 'N일 지연'으로 떴고, 지난 회의·교육도 지연으로 쌓였다. 또 화면이 최근 업무 500건만 받아 걸러, 업무가 많으면 가장 오래 밀린 건부터 알람에서 빠졌다. 이제 서버(`GET /work-items/my-alarms`)가 마감일 우선(없으면 시작일, 서비스 시간대)으로 판정하고 완료·회의·교육을 빼며, 담당자를 username·이름·사번으로 정확히 맞춘다.
- **알림 보관 기간**: 읽은 알림은 90일, 안 읽은 알림은 1년 보관한다(예전엔 안 읽은 알림도 90일에 지웠다).
- **알림 종 접근성**: 직접 만든 팝오버를 Base UI Popover 로 바꿔 포커스 가둠·Escape·포커스 복귀를 지원하고, 라인별 지우기 버튼을 마우스를 올리지 않아도 보이게 했다.

## [1.108.0] - 2026-11-26

### Added
- **Cilium 데이터패스(eBPF) — Rust 노드 에이전트로 BPF 맵 용량 상시 감시**: K8S 허브 ▸ 진단 ▸ **Cilium 데이터패스**. 노드마다 뜨는 `pep-bpf-agent`(Rust)가 Cilium 이 고정한 BPF 맵(CT·NAT·LB·ipcache·정책·이웃 등)을 읽기 전용으로 열어 항목 수·최대치를 세고 요약만 보고한다(원본 키·값은 노드 밖으로 나가지 않는다). 노드 × 맵 사용률 히트맵, 칸 상세(설정 추천 — cilium-config 키), 임계치(기본 주의 70%·위험 90%)를 넘으면 알람 인박스 `CiliumBpfMapPressure`. 「지금 수집」 은 에이전트에 바로 작업을 보내고 노드별 단계 로그를 실시간으로 보여준다(로그 보기 선택, 관리자는 노드에 넘긴 작업 명령 줄부터 본다). 노드별 커널 기능(CAP_BPF·drop reason 지원 등)과 BPF 프로그램 목록(기준 대비 다시 로드된 프로그램 표시, CAP_SYS_ADMIN 설정 시)도 본다. 임계치·주기·시간 예산·고정 경로·권한은 화면 설정. Backend: `routers/cilium_datapath.py`(에이전트 수신은 `CILIUM_BPF_AGENT_TOKEN` fail-closed) · `services/cilium_datapath/` · 모델 `CiliumBpfAgent`·`CiliumDatapathRun`. Agent: `agents/pep-bpf-agent/`(libbpf 없이 `bpf(2)` 직접 호출, CAP_BPF 만) · 배포 `deploy/k8s/cilium-bpf-agent/`. 데이터패스 일관성·드롭 사유 탭은 다음 단계.

## [1.107.3] - 2026-11-26

### Fixed
- **실행 로그 명령 줄 — 역할 변경이 모든 백엔드 워커에 바로 반영**: 관리자 판정 캐시(10초)가 프로세스마다 따로라, 역할을 바꾼 요청을 처리하지 않은 다른 워커·replica 에서는 강등된 관리자가 최대 10초 동안 실행 명령(CMD 줄)을 더 받을 수 있던 문제를 고쳤다. 역할 변경·사용자 삭제 때 Redis 에 사용자별 세대 값을 올리고, 모든 워커가 캐시를 쓰기 전에 세대를 비교한다. Redis 를 못 쓰면 캐시를 쓰지 않고 매번 DB 를 본다. Backend: `command_trace.forget_user`·`resolve_admin`(Redis `pep:cmdtrace:admin_gen:*`).

## [1.107.2] - 2026-11-25

### Fixed
- **실행 로그 명령 줄 — 강등된 관리자 노출·동시 실행 섞임 수정**: 역할을 바꾸거나 비활성화·비밀번호 변경을 해도 옛 관리자 토큰으로 실행 명령(CMD 줄)이 계속 보이던 문제를 고쳤다 — 이제 토큰과 함께 DB 의 현재 역할·활성 상태를 확인한다(10초 캐시, 역할 변경·삭제 시 즉시 지움). 한 화면에 실행 로그가 여럿이고 동시에 돌 때 서로의 명령이 양쪽에 붙던 문제도 고쳤다 — 명령은 그 요청을 보낸 실행에만 붙고, 어느 실행 것인지 모르는 배경 요청의 명령은 실행이 하나일 때만 붙인다. Backend: `command_trace.resolve_admin`·`forget_user`(`routers/auth.py` 역할 변경·삭제). Frontend: `lib/commandTrace.ts` `registerRun`·`claimRequests`(요청 config 에 실행 owner), `RunLogHandle.claim`(`pollIntoRunLog` 가 폴링마다 claim).

## [1.107.1] - 2026-11-24

### Fixed
- **node-agent 이미지 빌드가 릴리스를 붙잡지 않도록 분리** — amd64+arm64(QEMU) 빌드가 `build-and-push` 안에 있어 10분 가까이 GitHub Release·dev 배포를 늦추고, 실패하면 함께 막힐 수 있었다. 별도 잡 `build-node-agent` 로 옮겨, 실패해도 릴리스는 진행되고 실패는 그 잡에 남는다(같은 태그로 `workflow_dispatch` 재실행하면 재시도).
- **노드 에이전트 폐쇄망 반입·canary 전환 절차** — `deploy-airgap.sh` 가 `node-agent` 이미지를 build/push/save 한다(`NODE_AGENT_SOURCE_IMAGE` 로 공개 이미지를 pull+retag 하는 것이 폐쇄망 권장 경로, `SKIP_NODE_AGENT=1` 로 건너뜀, 실패해도 나머지 흐름은 계속). 설치 매니페스트에 이미지 부재 시 안내 주석 추가. `deploy/k8s/node-param-agent/README.md` 에 Python → Rust canary 전환 절차(노드 라벨 분리·출력 비교·확대·되돌리기).

## [1.107.0] - 2026-11-24

### Added
- **서비스 구성 ▸ NIC 적용(노드 반영)**: NIC 설정 버전을 「적용…」으로 노드에 반영한다(SSH, 자격증명 저장 안 함, 실시간 실행 로그·중지·이력). 노드마다 현재 값을 다시 읽어 `max` 를 인터페이스 최대값으로 풀고, 본딩 해시·LACP rate·miimon 은 끊김 없이 바꾼 뒤 ring·채널·offload 는 **본딩 하위 인터페이스를 하나씩** 바꾸며 바꾼 하위가 링크·LACP 활성 Aggregator 에 다시 들어온 걸 확인하고 다음으로 간다. 시작 전에 노드에 **원복 타이머**(기본 120초)를 걸어, 확인 전에 연결이 끊기면 노드가 스스로 이전 값으로 돌아간다. 재합류 실패·다시 읽은 값 불일치면 그 노드를 즉시 원복하고(실패 시 중단 기본), 이중화가 확인되지 않은 인터페이스·`[fixed]`·드라이버 미지원은 건너뛴다. 최대값을 넘는 값은 시작 전에 막는다. 확인이 끝나면 NetworkManager 연결 설정에도 기록해 재부팅 뒤 유지된다(연결을 다시 올리지 않음, NM 이 관리하지 않는 인터페이스는 런타임만 + 메모). lacp_rate 를 커널이 거부하면 영구 기록만 하고 '본딩 재기동 후 반영' 으로 남긴다. 동시 노드 수 최대 20, 대기·제한 시간·ethtool 경로는 적용 설정에서 바꾼다. Backend: `services/service_config/apply_nic.py`, 적용 옵션 `member_wait_sec`·`rejoin_timeout_sec`·`rollback_timer_sec`, 적용 설정 `nic_*`. Frontend: `ApplyDialog`·`ApplySettingsDialog` NIC 구역, 실행 결과 메모 열.
- **서비스 구성 ▸ NIC 설정 버전·드리프트 + SSH 현재 값 수집**: NIC 가 서비스 구성의 9번째 서비스가 됐다(탭: 설정·상태·요약). 본딩 하위 인터페이스의 ring buffer·채널 수·offload 6개와 본딩 해시 정책·LACP rate·링크 감시를 다른 서비스처럼 설정 버전으로 관리하고(V1 가져오기·비교·되돌리기·노드 그룹 재정의), 노드 값이 기준 버전과 다르면 드리프트 배너·알람, 값이 바뀌면 변경 이력·알람이 남는다. ring·채널은 숫자 또는 `max`(인터페이스별 최대값)로 적을 수 있고 노드 값은 `현재/최대` 로 보인다. 에이전트 없이도 쓰도록 **SSH 로 수집**(조회 명령만, 동시 20대, 실시간 실행 로그)을 추가했고, 에이전트가 있으면 1분마다 같은 경로로 들어온다. 상태 탭의 판정 기준(해시 정책·LACP rate·offload)은 설정 버전이 있으면 버전 값을 따른다. Backend: `services/nic_watch/{snapshot,ssh_collect}.py`, `POST /clusters/{id}/collect-nic(/stream)`, `current.same_value`, `node_nic_states.source`, 에이전트 채널 수 보고(Rust `agent-rs` 2.1.0 · Python 1.3.0). Frontend: `NicCollectModal`, NIC 탭 구성, `int_or_max` 입력.

### Changed
- **서비스 구성 ▸ NIC — 노드 수백 대 클러스터 대응**: 인터페이스 표의 검색(이름 일부 또는 glob)·종류·경고만 필터와 페이지(100행)를 서버에서 처리하고, 카운터·offload 전체·본딩 하위 상태는 행을 펼칠 때만 따로 읽는다. 레일 상태 점은 요약만 받는다. 500노드 기준 첫 화면 응답이 약 3MB → 150KB, 레일용 요청은 2KB. 판정 결과는 클러스터별로 20초 캐시하고, 에이전트 보고는 카운터 말고 바뀐 게 없으면 5분 동안 받은 시각만 갱신해 노드마다 매분 다시 쓰지 않는다. Backend: `nic_watch` 조회 쿼리(`q`·`kind`·`only_flagged`·`offset`·`limit`), `GET /nic-watch/clusters/{id}/nodes/{node}/interfaces/{iface}`. Frontend: `NicStatusView` 페이지·상세 지연 조회, `useNicWatchSummary`·`useNicInterfaceDetail`.

## [1.106.4] - 2026-11-24

### Removed
- **K8S 클러스터 허브 — 구성 ▸ 「버전 / 설정」 화면 삭제**: 서비스 구성이 같은 수집(K8S API·SSH)과 현재 값 보기를 대체해 옛 화면을 지웠다. 컴포넌트 전체 이력·두 스냅샷 비교·CSV 내보내기·3D 관계 그래프(`/versions/:id/graph`)·MinIO 수집 버튼도 함께 없어졌다. 옛 주소(`/versions`, `/versions/:id/graph`, `/k8s/:id/versions`)는 서비스 구성으로 이동한다. Backend: 수집 API(`routers/versions.py` `collect-*`)는 서비스 구성·점검(인증서 만료·etcd defrag)이 계속 써서 유지. Frontend: `VersionsPage`·`VersionGraphPage`·`CsvExportModal` 삭제, 허브 `RETIRED_HUB_VIEWS` 로 옛 뷰 id 연결.

## [1.106.3] - 2026-11-24

### Fixed
- **사이드바 K8s 클러스터 목록 — 보던 화면 상태 유지** — 허브 화면(예: 서비스 `?service=`)에서 사이드바 목록으로 클러스터를 바꾸면 주소의 쿼리가 빠져 보던 선택이 풀리던 문제를 고쳤다. 허브의 클러스터 선택기처럼 쿼리를 그대로 넘긴다. Frontend: `components/layout/K8sClusterFlyoutBody.tsx`.
- **실행 로그 — 실제로 나간 명령부터 표시(관리자 전용)**: 모든 "로그 보기"(실행 로그 패널)에서 관리자는 그 실행이 노드·클러스터에 실제로 날린 명령을 `CMD $ [ssh root@10.0.0.1:22] sysctl -e …` 줄로 먼저 본다(SSH·SFTP·kubectl/helm/ansible-playbook 등 로컬 프로세스·파드 exec). 비밀번호·토큰·Authorization·URL 자격증명은 가리고, kubeconfig 경로는 `<kubeconfig>`, heredoc 파일 내용은 앞 몇 줄만 남긴다. 실행 로그 헤더의 「명령」 토글로 숨길 수 있다(전 화면 공통, 관리자에게만 보임). 비관리자에게는 서버가 명령 줄을 보내지 않는다. Backend: `services/command_trace.py`(명령 길목 기록 — `ssh_runner`·`isilon_service`·`kubectl_exec`·`etcd_checker` + `subprocess.Popen` 감사 훅, `CommandTraceMiddleware` → 단건 응답 헤더 `X-PEP-Commands`, SSE `log{level:"cmd"}`, 이벤트 루프 기본 executor 가 contextvars 를 넘기게), DB 실행 로그(서비스 구성 적용·공통 서비스·플레이북·점검 매트릭스 수행)에 `cmd` 줄 저장 + 조회 시 비관리자 제외. Frontend: `lib/commandTrace.ts`(axios 인터셉터 → 진행 중 실행 로그), `RunLogLevel` `cmd`, `RunLogPanel` 「명령」 토글(`logWindowStore.showCommands`), `LogViewer` CMD 줄 색.

## [1.106.2] - 2026-11-24

### Fixed
- **K8S 클러스터 허브 — 탭 이동 때도 터미널 세션 확인 · `[` `]` 단축키 수정**: k9s·노드 SSH 탭에서 세션이 열려 있거나 연결 중이면 다른 탭으로 옮길 때(클릭·`[` `]` 단축키) 「세션 끊고 이동」 확인 창이 뜬다. 닫힌 사이드 패널이 열린 대화상자로 잘못 세어져 허브 `[` `]` 단축키가 동작하지 않던 문제도 고쳤다. Frontend: `HubTabs` 이동 전 가드 호출, `useHubTabShortcuts` 대화상자 판정.
- **실행 로그 새 창이 화면을 가리지 않게**: 「로그 보기」 새 창이 760×640(점검 매트릭스는 820×720) 고정 크기라 노트북 화면에서는 작업 화면을 거의 덮었다. 이제 앱 화면을 4등분한 오른쪽 위 1/4(1사분면) 크기·위치로 열린다(너무 작은 화면은 최소 480×320). Frontend: `PopoutWindow` 기본 크기·위치 계산.
- **K8S 클러스터 허브 — 터미널 세션이 있을 때 클러스터 전환 확인**: 허브 k9s·노드 SSH 탭에서 세션이 열려 있거나 연결 중이면, 「클러스터 전환」이나 사이드바 클러스터 목록으로 다른 클러스터를 고를 때 「세션 끊고 전환」 확인 창이 다시 뜬다(허브로 옮기며 빠졌던 확인). 노드 SSH 도 k9s 처럼 연결 중인 세션에서 확인한다. Frontend: `stores/clusterSwitchGuardStore.ts`, `K8sClusterFlyoutBody` 이동 전 가드 호출.

## [1.106.1] - 2026-11-24

### Removed
- **K8S 허브 콘솔 ▸ 커널 파라미터 뷰 삭제**: 커널 파라미터(sysctl) 조회·관리는 구성 ▸ 서비스 구성 LINUX(OS)(현재 값 수집·노드별 비교·설정 버전·적용)로 대체됐다. 옛 `/kernel-params`·`/k8s/:id/kernel-params` 경로는 따로 이동시키지 않는다(허브의 모르는 뷰는 개요로). sysctl 이외의 ad-hoc 조회(ulimit·디스크/IO·커널 모듈 등)는 노드 일괄 실행(`/bulk-exec`)·노드 SSH 를 쓴다. Frontend: `KernelParamsPage` 와 허브 뷰·아일랜드 패널·메뉴 항목 제거(백엔드 SSH 수집 `collect-kernel-params` 는 서비스 구성이 계속 사용).

## [1.106.0] - 2026-11-24

### Changed
- **서비스 구성 — 수치형 설정 막대 그래프·끌어서 값 변경**: 정수·크기 항목은 VALUE 칸에 설정 값·노드 현재 값·기본값을 위아래 막대로 비교하고(수치는 오른쪽, 노드마다 다르면 값별 막대·경고색), 설정 막대를 끌거나 키보드(←/→·PgUp/PgDn·Home/End)로 값을 바꾼다. 눈금은 값에 맞춰 잡히고 끝까지 끌면 늘어나며, swappiness·imageGC %·maxPods·CIDR 마스크 등은 정해진 범위 안에서만 움직인다(항목 `min_value`/`max_value`, DB 행). Frontend: `NumericBars`. Backend: `service_config_items.min_value`·`max_value`(+ 시드 범위).

## [1.105.0] - 2026-11-24

### Added
- **공통 서비스(`/common-services`) — 1단계: 등록 · 설정값 가져오기 · 변경 감지 · 실행 로그**: 여러 K8S 클러스터가 함께 쓰는 LDAP AD·KEYCLOAK·JENKINS·ARGOCD·NEXUS 를 인스턴스로 등록한다(등록 클러스터 안 워크로드는 「K8S 에서 가져오기」, 일반 노드 Podman 컨테이너는 SSH, 클러스터 밖은 주소 직접 입력, 사용 클러스터 지정). 「지금 수집」·「접속 테스트」는 실시간 실행 로그(로그 보기 토글)로 배포 설정(워크로드 spec·env·ConfigMap / podman inspect)과 앱 설정(Keycloak realm·클라이언트·IdP, Jenkins 시스템·플러그인·JCasC, ArgoCD ConfigMap·클러스터·저장소, Nexus 저장소·보안·nexus.properties, AD rootDSE·도메인 정책)을 읽고, 직전 값과 다르면 변경 이력·알람으로 남긴다. 주기 수집(기본 30분)·알람은 「감시 설정」(admin). 비밀처럼 보이는 값은 해시로만 저장해 변경만 감지한다. Backend: `routers/common_services.py`, `services/common_services/`, `models/common_service.py`(접속 정보는 암호화 저장·백업 마스킹), Celery `common-services-watch-dispatcher`. Frontend: `CommonServicesPage`, `components/common-services/`, 서비스 레일은 서비스 구성 레일 재사용.

### Added

- **NIC 클러스터별 판정 기준** — 클러스터마다 본딩 구성(bond0/bond1, bond0만, ens·eth0)과 속도가 달라 공통 기준 한 벌로는 오탐이 나던 문제. 설정 화면에 「이 클러스터 / 공통 기준」 탭을 두고, 이 클러스터에서 바꾼 항목만 재정의로 저장한다(나머지는 공통을 따름, 항목별 되돌리기·전체 지우기). "관측 값으로 채우기"가 보고된 구성에서 본딩 모드·해시·LACP·최소 속도를 제안하고 본딩이 없으면 본딩 기준을 비운다. 에이전트 수집 대상과 판정이 모두 클러스터 실효 기준을 따른다. Backend: `nic_watch/settings.py`(`nic_watch.cluster_overrides`, `merge_effective`), `learn.py`, `GET|PUT|DELETE /nic-watch/clusters/{id}/settings`·`/observed`·`/overrides`(감사 로그). Frontend: `NicSettingsDialog`.
- **노드 에이전트 Rust 구현** — DaemonSet 에이전트(`node_param_agent`)를 정적 바이너리로 다시 구현하는 `agent-rs/` 크레이트 추가. sysctl 런타임·영구 설정 값, 서비스 설정 파일 해시/내용, 보고 루프를 Python 에이전트와 같은 환경 변수·보고 프로토콜로 처리한다(서버 무변경, `--dry-run` 출력이 Python 과 동일). NIC 상태 수집(본딩/LACP·링크·MTU·ring·offload·드롭 카운터, ethtool GET ioctl)도 같은 보고 계약으로 구현. 전용 이미지(`…/node-agent`, distroless·amd64/arm64)를 릴리스에서 빌드하고, 설치 매니페스트·`deploy/k8s/node-param-agent/` 가 이 이미지를 기본으로 쓴다(노드당 requests 48Mi → 8Mi). `agent_image` 를 backend 이미지로 둔 기존 설치는 Python 에이전트 방식으로 그대로 렌더된다. CI 에 `agent-rs` 잡(fmt·clippy·test·이미지 빌드) 추가. 서비스 구성 설정 파일(containerd·kubelet)과 sysctl.d 가 바뀌면 보고 주기를 기다리지 않고 inotify 로 바로 보고한다(대상 파일 이름만 깨우고 최소 5초 간격).

## [1.104.0] - 2026-11-23

### Changed
- **K8S 클러스터 허브 — 클러스터 목록 중복 정리 · k9s·노드 SSH·노드 라벨 흡수**: 사이드바 K8S 클러스터 아이콘의 클러스터 목록과 허브 안 클러스터 레일이 동시에 보이던 것을 정리했다. 허브 레일을 없애고 클러스터 이름 옆 **「클러스터 전환」**으로 같은 목록을 연다. 목록 상단에 「비정상 N개만 보기」 토글이 생겼다. 콘솔 탭의 "터미널" 실행 카드는 **k9s**·**노드 SSH** 탭이 돼 허브 안에서 바로 접속하고, 노드 라벨은 툴바의 「이 클러스터 / 전체 클러스터」로 전체 클러스터를 한 표로 본다. 옛 `/k9s`·`/node-ssh`·`/node-labels` 주소는 허브 탭으로 연결되고 메뉴·즐겨찾기에서는 K8S 클러스터 하나로 합쳐진다(터미널 새 창은 그대로). Frontend: `HubClusterSwitcher`, `K8sClusterFlyoutBody` 비정상 필터, `HubTerminalsView` 삭제. Backend: `home_prefs.RETIRED_PATH_ALIASES` 에 세 경로 추가.

## [1.103.1] - 2026-11-23

### Changed
- **로그 중심 화면은 실행 로그를 화면 안에 유지** — `/etcdctl`·`/bulk-exec`·`/mc`·`/cilium-trace`·`/kernel-params`·`/isilon-nfs` 처럼 로그가 화면 중심인 실행 화면(`RunLogPanel fill`)은 "실행 로그 표시" 설정이 새 창이어도 화면 안에 그대로 표시한다(이 화면들에선 창 전환 버튼도 숨김). 필요하면 로그 툴바의 "새 창으로 열기" 로 따로 띄울 수 있다.

## [1.103.0] - 2026-11-23

### Added
- **실행 로그 새 창 표시(기본값)** — 모든 화면의 "로그 보기" 실행 로그가 화면 안이 아니라 브라우저 우측 상단의 별도 창(팝업)에 뜨고 실시간으로 따라간다. Settings → 화면 UI 설정 → **실행 로그 표시**(새 창/화면 안) 또는 각 로그 패널 헤더의 창 전환 버튼으로 바꿀 수 있고, 팝업이 차단되면 화면 안 표시로 자동 폴백한다. 창을 닫으면 다음 실행 때 다시 열린다. `LogViewer` 툴바에도 "새 창으로 열기" 버튼을 추가했다. Frontend: `PopoutWindow`(portal + 스타일·테마 동기화), `stores/logWindowStore`, `RunLogPanel`·`EfficiencyRunLog`·`CheckMatrixRunLogPanel` 적용.

## [1.102.0] - 2026-11-23

### Added
- **서비스 구성 ▸ NIC — 노드 NIC 상태·경고**: 서비스 구성 레일에 NIC 항목이 생겼다. 노드 파라미터 에이전트(1.2.0)가 보고 주기마다 인터페이스 상태를 함께 보내고, 화면이 노드 × 인터페이스 표와 경고로 보여준다(읽기 전용). 경고: 본딩/LACP(LACP 집계 실패·스위치와 협상 안 됨·하위 인터페이스 다운·해시 정책 layer2·LACP rate slow·링크 감시 꺼짐) · 링크(속도·half duplex·플래핑) · MTU(VLAN > 부모, 노드 간 차이) · ring buffer + 수신 드롭 증가(ring 에 여유가 있으면 `ethtool -G` 제안)·CRC 증가 · offload(LRO 켜짐, 노드 간 차이) · 보고 끊김. 기대 값·임계치·수집 대상(인터페이스 종류·제외 이름)은 NIC 설정(admin)에서 바꾼다. 에이전트는 sysfs·`/proc/net/bonding`·ethtool 조회 ioctl 만 써서 권한·마운트가 그대로라 이미지만 올려 재배포하면 된다. Backend: `routers/nic_watch.py`, `NodeNicState`(`node_nic_states`), `services/nic_watch/`, 에이전트 `node_param_agent/nic.py`(보고 `nic` 필드). Frontend: `NicStatusView`·`NicSettingsDialog`, `hooks/useNicWatch.ts`.

### Fixed
- **서비스 구성 — 적용 설정이 지금 서비스 것만 보이게**: 서비스 화면의 「적용 설정」 대화상자가 8개 서비스의 경로·명령을 한꺼번에 보여주던 것을, 지금 보고 있는 서비스의 구역만 보이도록 고쳤다(변경 감지는 서비스 공통이라 함께 표시). 제목도 「<서비스> 적용 설정」으로 바뀐다. 툴바에서 이름 없이 아이콘만 있던 「적용 이력」 버튼은 없앴고(요약 탭 「최근 적용 ▸ 적용 이력」으로 연다), 톱니 아이콘에는 「적용 설정」 글자를 붙였다. Frontend: `ApplySettingsDialog`(`service` prop), `ServiceConfigPage`.

## [1.101.0] - 2026-11-23

### Added

- **사이드바 K8s 클러스터 목록** — 레일의 K8s 클러스터 아이콘에 마우스를 올리거나 클릭하면 접근 권한이 있는 클러스터 목록이 오른쪽에 펼쳐지고, 골라서 보던 허브 화면 그대로 그 클러스터로 이동한다. 경고·위험 상태와 읽기 전용 권한이 목록에 표시된다. Frontend: `components/layout/K8sClusterFlyoutBody.tsx`, `Sidebar.tsx`.

## [1.100.0] - 2026-11-23

### Added
- **사용자별 클러스터 권한 (Settings ▸ 클러스터 권한)**: admin 이 사용자 한 명 단위로 등록된 클러스터마다 숨김·읽기·편집을 지정한다. 직접 지정이 테넌트 권한보다 우선하고, 한 명에게라도 읽기·편집을 지정한 클러스터는 지정되지 않은 사용자(테넌트 바인딩 멤버 제외)에게 숨겨진다. 숨김만 지정하면 그 사용자만 가려진다. 「편집」은 범위만 열 뿐이라 viewer 역할은 여전히 실행할 수 없다. 화면에서 실제 적용 권한과 근거(직접 지정·테넌트·제한 없음)를 함께 보여준다. Backend: `ClusterUserGrant`(`cluster_user_grants`), `services/cluster_access.py` 판정 확장, `routers/cluster_access_grants.py`(감사 로그 `cluster_access.grant`). Frontend: `ClusterAccessManager`.
