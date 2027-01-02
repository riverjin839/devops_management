# K8S 구축 (`/build` · `/build/new` · `/build/clusters/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-30] 저장소 방식·버전(D-378·D-379).** 설정 「저장소」(직접 | Nexus), 확인한 적 없는 실행 클러스터는 신규 구축에서 바로 확인, 「버전」 탭(버전표·업그레이드 비교), 신규 구축의 컴포넌트 고정과 「설치 파일」 확인.

> **[2026-12-29] GitLab 그룹 지정(D-358).** 설정에 그룹을 넣으면 「구축 등록」·「등록 정보」에서 클러스터마다 프로젝트를 고른다. 프로젝트 칸은 ID 도 받는다.

> **[2026-12-28] 신설(D-345~D-349).** Kubespray 로 신규 구축·노드 추가·업그레이드·노드 삭제를 PEP 에서 한다. 설계와 시험 결과는 [`02-design/cluster-build/README.md`](../02-design/cluster-build/README.md).

> **[2026-12-29] 신규 구축 4단계(D-351·D-352).** 등록을 「신규 구축」(`/build/new`)과 「기존 클러스터 등록」으로 나누고, 서버를 골라 역할·API 주소·인벤토리를 추천받는다. 실행 클러스터를 여러 개 둔다.

- **파일**: `frontend/src/pages/{BuildPage,BuildNewPage,BuildClusterPage}.tsx` + `components/cluster-build/`(`RunTab` 진행 · `ConfigTab` 구성 · `HistoryTab` 이력 · `UpgradeTab` 업그레이드 영향 · `SettingsTab` 설정 · `BuildStepper` · `CheckPanel` · `StepsPanel` · `RunnersCard` 실행 클러스터 · `SourceEdit`·`SourceEditor` 원문 · `new/` 신규 구축 단계 · `dialogs` · `ModeTabs` · `BuildClusterSelect`), `hooks/useClusterBuild.ts`, api.ts `clusterBuildApi`. 부하 테스트은 `components/load-test/` · `hooks/useLoadTest.ts` · `loadTestApi`.
- **목적 / UX**: 클러스터 구성은 GitLab 브랜치에 두고, 점검은 K8S 인스펙터로 하고, 실행은 K8S Job 이 한다. 이 화면은 셋을 작업 1건으로 묶어 보인다.
- **UI 구성**
  - `/build` — 탭 **클러스터**(문제·실행 중 먼저, 행 전체가 링크) · **부하 테스트**(`?tab=bench`, 현황 | 합격 기준 `&view=criteria`) · **설정**(`?tab=settings`, 고치기는 관리자, 아래에 「부하 테스트」). 「신규 구축」은 `/build/new`, 「기존 클러스터 등록」은 창. 설정의 **실행 클러스터** 표에서 추가하고 「준비 확인」을 통과해야 구축할 때 고를 수 있다.
  - **버전**(`?tab=versions`, `VersionsTab`): 「Kubespray」(`KubesprayCard` — 고를 수 있는 버전과 K8S 범위, 「새 릴리스」·추가·삭제·저장, 고치기는 관리자) · 「버전표」(행 = 컴포넌트, 열 = Kubespray 최근 4개, 열마다 K8S 선택, 왼쪽과 다른 칸 강조) · 「업그레이드 비교」(바뀐 것만, 「같음 N개」).
  - **설정 「저장소」**(`RepoCard`): 직접 | Nexus. Nexus 는 주소·계정과 원본별 「대신 받을 주소」, 접는 「CA 인증서」, 「실행 클러스터 이미지」·「새 노드 이미지」(Nexus 주소 | 원본 주소 — containerd 미러가 있는 곳, D-380), 「자동 찾기」·「접속 확인」(PEP 에서). 실행 클러스터의 이미지 칸은 비우면 저장소 설정과 PEP 버전으로 만들고, 저장 전이면 버튼이 「저장·확인」.
  - `/build/new` 추가: 1단계에 「컴포넌트」(버전·고정)와 새 릴리스 링크, 확인한 적 없는 실행 클러스터는 관리자에게 자동 준비 확인(`useRunnerPrepare`). 3단계에 「설치 파일」 확인(실패만 표로).
  - `/build/new` — **클러스터 정보**(실행 클러스터 포함) → **설치할 노드**(서버 목록·붙여넣기·범위, 랙·Shift 선택, 역할 추천, 접속 확인, API 주소) → **인벤토리 확인**(추천 넣기, 표와 원문 편집, 줄 번호로 오류) → **등록**(실패하면 이어서 하기). 쓰던 내용은 브라우저에 남고 접속 정보는 남지 않는다. `?cluster=<id>` 는 등록만 끝난 클러스터를 이어서 한다.
  - `/build/clusters/:clusterId` — 탭 **진행**(기본) · **업그레이드 영향**(`?tab=upgrade`) · **구성** · **시험** · **이력**(`?tab=`). 지난 작업은 `?run=<id>` 로 열고 그대로 공유한다. 등록하지 않은 클러스터는 진행(등록 안내)과 업그레이드 영향만, 설치 전 클러스터는 업그레이드 영향과 시험 없이 보인다.
  - **진행**: 큰 단계 5개(구성 확인 → 작업 전 점검 → 설치·추가·업그레이드·삭제 → 사후 점검 → 브랜치 저장), 진행률, 지금 할 수 있는 동작 버튼. 단계를 누르면 아래가 바뀐다.
    - 구성 확인: 조치 필요 문구와 「MR 만들기」, 열린 MR 과 승인 수.
    - 점검: 「조치 필요」(대상·사유와 기준·조치)와 항목별 결과. 「예외」는 관리자만, 사유 필수.
    - 실행: 세부 단계(Ansible 플레이) → 호스트별 결과와 로그(D-346 — 단계를 눌렀을 때만).
  - **업그레이드 영향**(`UpgradeTab`, D-366 — K8S 인스펙터에서 옮김, 조회 전용): 목표 버전(다음 minor ~ +5) 선택 → 「제거되는 API」 시트(리소스·현재 apiVersion·대체·제거 버전·출처 = 직접 적용|Helm 릴리스|API 호출) + 「단계」 시트(1 minor 씩, 제거 API 종류는 hover, 사용 중 수) + 제목 옆 kubelet 호환 수(먼저 올릴 노드는 ⓘ). 「어떤 버전으로 만들었나」는 `managedFields[].apiVersion`·`last-applied-configuration` 과 Helm 최신 리비전 매니페스트로 본다. 「API 호출」(2027-01-01, 수준 주의)은 API 서버 지표 `apiserver_requested_deprecated_apis` 에 남은 호출이고 동작별 횟수는 hover. 지표는 API 서버마다 따로라, 클러스터의 Prometheus 가 모든 대를 모으면 최근 24시간, 아니면 접속한 한 대의 `/metrics`(시작 뒤 횟수)를 보고 카드 머리에 「호출 확인 n / m」을 보인다(`services/k8s_audit/api_calls.py`). 누가 불렀는지는 지표에 없다. 정기 점검 `check.removed_api` 에는 넣지 않았다.
  - **구성**: 서버·변수 시트(연필 = 값 고쳐 MR), 「비교」(지난 커밋·다른 클러스터), 「원문 고치기」(인벤토리·extra vars 를 고쳐 MR), 「대조」(Git 과 실제 클러스터). 오른쪽 「등록 정보」(브랜치·경로·버전)·「등록 해제」(관리자).
  - **부하 테스트**(D-360~D-365·D-373·D-374): 테스트 6종(etcd 디스크·스토리지·네트워크·etcd 부하·스토리지 진단·클러스터 부하)의 마지막 결과와 「실행」, 아래 이력. 실행 창은 대상·강도(가벼움·표준·강함)·고급 값·명령 미리보기·클러스터 이름 입력.
    `?bench=<id>` 는 결과 — 지표(값·기준·이전·변화·판정), 단계(누르면 로그), 「중지」·「다시 실행」, 지우지 못한 자원.
    「한 번에 테스트」(`?ask=suite` 로 창을 연 채 시작)은 고른 시험을 차례로 돌리고 `?suite=<id>` 에 묶음 결과를 보인다. 신규 구축에는 여섯 번째 권장 단계로 붙어, 끝나면 「진행」 탭에서 바로 고르고 진행과 결과까지 본다(`AfterBuild`).
    시험과 묶음 모두 「AI 분석」(D-365)과 「내보내기」(HTML·PDF·CSV)가 있다.
  - **부하 테스트 현황**(`/build?tab=bench`): 클러스터마다 테스트 6종의 마지막 판정. 미달 → 안 함 → 정상 순. 클러스터 탭에도 「부하 테스트」 열이 있다.
  - **합격 기준**: 적용할 K8S 버전 범위를 둘 수 있다. 항목 추가·수정·사용·삭제·「기본 항목」 되살리기. 값이 비면 판정하지 않는다. 근거는 「출처」(링크)로 보이고 설명은 항목 이름 hover 다. 「직접 지정」은 도구 출력의 JSON 경로(글로 출력하는 도구는 정규식)로 새 지표를 만든다.
  - 상단바: 등록한 클러스터 셀렉트, 「운영 | 점검 | 구축」 전환(설치 전이면 숨김).
- **Backend**: `routers/cluster_build.py`(`/cluster-build`, Job 보고용 `/cluster-build-report` 는 작업마다 다른 토큰) · `routers/cluster_build_plan.py`(서버 목록·추천·검사·접속 확인) → `services/cluster_build/`(`repos` 받는 곳 · `kubespray` 태그의 버전·파일 목록 · `plan` 추천과 검사 · `servers` 서버 목록 · `probe` 준비·접속 확인 Job · `inventory` 인벤토리·변수 읽기 · `source` Git·MR · `versions` 버전 규칙 · `job` K8S Job · `runs` 상태 전이 · `settings`), 점검 항목 `services/inspector/cluster_build.py`. 업그레이드 영향은 `routers/k8s_audit.py` `GET /k8s/{id}/audit/upgrade?target=1.NN` → `services/k8s_audit/upgrade.py`(제거 API 표·스캔·kubelet 차이).
  모델 `cluster_builds`·`cluster_build_runs`·`cluster_build_logs`·`cluster_build_probes`. 부하 테스트은 `routers/load_test.py`(`/load-test`) → `services/load_test/`, 모델 `bench_runs`·`bench_logs`·`bench_criteria`·`bench_analyses`, Celery `run_load_test`·`run_load_test_analysis`(llm 큐). beat `cluster-build-watch`. 설정 AppSetting `cluster_build.settings`. Job 안 보고기는 `build-reporter-rs/`(Rust).
- **핵심 규칙**
  - 점검한 커밋과 지금 브랜치가 다르거나 점검이 오래되면 시작할 수 없다. 시작할 때 클러스터 이름(노드 삭제는 노드 이름)을 입력한다.
  - 클러스터의 프로젝트를 비우면 설정의 프로젝트를 쓴다. 고를 수 있는 것은 설정 그룹(하위 그룹 포함)의 프로젝트뿐이다(`GET /cluster-build/projects`, operator).
  - SSH 접속 정보와 Vault 비밀번호는 요청에만 쓰고 저장하지 않는다.
  - 사후 점검은 작업이 끝난 뒤 기본 10분 동안 1분마다 다시 한다. 다시 시도할 때 이 작업의 앞 시도가 남긴 흔적은 막지 않는다.
  - 업그레이드는 한 단계씩, 노드 삭제는 워커 1대씩. 노드 삭제만 MR 승인 → 삭제 → PEP 가 병합 순서다.
  - 작업은 시작할 때의 실행 클러스터를 끝까지 쓴다. 접속 확인은 PEP 와 실행 클러스터 두 곳에서 한다. 파드 대역이 노드 수보다 작으면 다음으로 갈 수 없다.
  - PEP Job 이 도는 클러스터는 작업할 수 없다. 설치 전 클러스터는 정기 수집·점검에서 빠진다.
  - 부하 테스트은 클러스터마다 하나씩이고, 구축 작업과 동시에 하지 않는다. 운영레벨이 보호(운영·DR)이거나 비어 있으면 관리자만 실행한다.
  - 시험은 등록된 kubeconfig 로 `pep-bench` 네임스페이스에 파드·PVC·Service 를 만들고, 끝·실패·중지 모두 지운다. etcdctl 이 남긴 키는 파드가 끝난 뒤 지운다. kubestr·kube-burner 는 `pep-bench-<시험 id>` 네임스페이스와 임시 ClusterRole 을 따로 만들고 통째로 지운다.
- **배포**: 설치 Job 네임스페이스와 권한은 `kubectl apply -k deploy/k8s/cluster-build`(Helm 은 `clusterBuild.enabled`).
- **요청사항 (수정 요청)**:
  - _(여기에 적어주세요)_
