# Changelog

이 프로젝트의 주요 변경을 기록한다. 형식은 [Keep a Changelog], 버전은 [SemVer] 를 따른다.
브랜치·태그·릴리스 절차는 `docs/branch-tag-strategy.md` 참고.

[Keep a Changelog]: https://keepachangelog.com/ko/1.1.0/
[SemVer]: https://semver.org/lang/ko/

## [Unreleased]

1.168.2 이후 main 에 병합된 변경 (다음 릴리스 후보).

### Added
- **K8S 인스펙터 ▸ 모범 사례** — 워크로드(Deployment·StatefulSet·DaemonSet·CronJob) 파드 템플릿을 규칙 9개(root 실행·특권·호스트 네임스페이스·hostPath 쓰기·limits/requests 없음·readiness 없음·latest 태그·PDB 없음)로 판정한다. 문제만 시트로, 정상은 접는다. 규칙 끄기·제외 네임스페이스는 「규칙」(admin, AppSetting `k8s_audit.settings`).
  Backend: `GET /k8s/{id}/audit/best-practices` · `GET|PUT /k8s-audit/settings`.
- **K8S 인스펙터 ▸ 업그레이드 영향** — 목표 버전까지 올리면 제거되는 API 를 쓰는 리소스(managedFields·last-applied 기준)와 Helm 릴리스 매니페스트, 단계별 제거 API, kubelet 버전 차이를 보인다.
  Backend: `GET /k8s/{id}/audit/upgrade?target=1.NN`.
- **K8S 상세 관리 서랍 ▸ 경로 탭**(Service·Ingress) — Ingress → Service → EndpointSlice → Pod → 컨테이너 포트를 구간별로 판정한다(준비된 엔드포인트 0·라벨 맞는 Pod 없음·targetPort 불일치, 적용 NetworkPolicy 수).
  Backend: `GET /k8s/{id}/resources/{kind}/{ns}/{name}/path`.
- **읽기 전용 MCP 서버** — 외부 AI 클라이언트가 `POST /api/v1/mcp`(Streamable HTTP, JSON 응답)로 클러스터 목록·리소스 정의(Secret 값은 해시)·변경 기록·모범 사례·업그레이드 영향·경로 진단을 조회한다. 쓰기 도구는 없다. 설정 ▸ MCP 에서 켜고(기본 꺼짐) 도구를 허용하며, 토큰은 각자 발급(원문은 한 번만, SHA-256 해시만 저장)하고 토큰 소유자의 클러스터 read 범위를 따른다. 호출은 감사 로그 `mcp.tool_call`.
  Backend: 새 테이블 `mcp_tokens` · `GET|PUT /mcp/settings` · `GET|POST /mcp/tokens` · `DELETE /mcp/tokens/{id}`.

## [1.168.2] - 2026-12-19

### Fixed — white·black 고정색 정리 + lint 잠금 (D-265)
- 업무 등록·수정의 제목 입력이 다크 테마에서 흰 상자로 뜨던 문제를 고쳤다. 다른 입력칸과 같은 테마 색을 쓴다.
- 서비스 사이드바 툴팁, 표 스타일 스위치, 표 헤더 기본 배경을 테마 토큰으로 바꿨다. 스위치는 꺼짐 상태가 다크 테마에서도 보인다.
- ESLint 가 white·black 고정색(`text-white`·`bg-white`·`bg-black` 등)을 막는다. 예외는 모달 스크림 `bg-black/N` 과 유색 배경 위 `text-white` 뿐(`DESIGN.md` §1.3).

## [1.168.1] - 2026-12-19

### Fixed — 컨테이너 권한 축소·probe 보강 (dev·kind 먼저)

- 새 컴포넌트 `deploy/k8s/components/hardening` 을 dev·kind overlay 에 켰다. 모든 파드에 seccomp RuntimeDefault, 모든 컨테이너에 권한 상승 금지·capability 전부 제거(nginx·postgres·blackbox 는 필요한 것만 다시 허용), 이미지가 지원하는 redis·grafana·prometheus·exporter·init 컨테이너는 비루트로 돈다. prod·airgap·Helm 은 아직 바뀌지 않았다.
- celery-worker·celery-worker-llm liveness 가 다른 워커의 응답으로도 통과하던 것을 자기 노드만 ping 하게 고치고 readiness 를 더했다. node-exporter·blackbox-exporter probe, grafana-renderer liveness 를 추가했다. 설정 근거: `docs/DEPLOY_GUIDE.md` §컨테이너 보안 설정.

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

## [1.99.0] - 2026-11-23

### Changed
- **K8S 클러스터 허브 — 개요 「전체 점검」 + 점검 항목을 점검 탭으로 이동**: 개요 헤더의 주 버튼이 「전체 점검」이 됐다. 이 클러스터의 활성 점검(심층 점검·애드온·SSH·Ansible) 전부를 실행 묶음 1건으로 돌리며, 실행 전 확인 창에 대상 건수·소스 구성을 보여 주고, 진행은 개요 상단 카드(총계·항목별 상태·「로그 보기」 실시간 로그·취소·항목 상세)로 바로 보인다. 예전 「점검 실행」(애드온 헬스만)은 「더 보기 ▸ 애드온 헬스만 점검」으로 옮겼다. 개요 하단에 있던 점검 항목 표는 **점검 ▸ 점검 항목**(`/k8s/:clusterId/checks`) 뷰로 옮겨 실행 → 결과 리뷰 동선이 점검 탭 안에서 끝나고, 진행 카드의 「점검 항목에서 보기」(`?run=`)로 같은 실행을 이어서 본다. 옛 `/ops-checks` 주소는 이 뷰로 연결되고, 점검 항목 표의 실행 버튼은 viewer 에게 사유와 함께 비활성화된다. Frontend: `components/ops-check/{OpsRunProgressCard,OpsRunItemDetailModal}.tsx` 추출, `hubViews.ts` `checks` 뷰.

## [1.98.0] - 2026-11-23

### Added
- **서비스 구성 — ETCD·CONTAINERD·CILIUM·컨트롤 플레인·KUBELET 변경 감지·알람**: LINUX 처럼 나머지 7개 서비스도 노드에서 값이 직접 바뀌면 변경 이력과 알람이 남는다. CILIUM·정적 파드(ETCD·APISERVER·CONTROLLER·SCHEDULER)는 백엔드가 감시 주기(기본 5분)마다 K8S API 로 읽고(설정 버전이 있는 클러스터만), CONTAINERD·KUBELET 은 노드 파라미터 에이전트(1.1.0)가 설정 파일을 읽어 보고한다(해시가 바뀐 때만 내용 전송, 에이전트 DaemonSet 재배포 필요 — `/etc/containerd`·`/var/lib/kubelet` 읽기 전용 마운트 추가). 바뀐 값은 변경 이력(감지 경로 포함) + 변경 알람, 기준 버전과 다른 값은 드리프트 알람으로 열리고 맞아지면 닫힌다(PEP 적용에 의한 변경은 변경 알람 없음). 서비스 구성 요약 탭의 열린 알람·최근 변경과 행 배지·레일 점이 8개 서비스 모두에서 동작하고, 감시 켜기·주기·알람·심각도는 설정 대화상자에서 바꾼다. Backend: `services/service_config/watch.py`, `ServiceConfigChange`, Celery Beat `service-config-watch-dispatcher`, `GET|PUT /service-config/watch-settings`, 에이전트 보고 `files`. Frontend: `ServiceSummary`·`ApplySettingsDialog`.

## [1.97.0] - 2026-11-23

### Added
- **서비스 구성 — 컨트롤 플레인 정적 파드(KUBE-APISERVER·KUBE-CONTROLLER-MANAGER·KUBE-SCHEDULER)·KUBELET 추가**: 서비스 레일에 4개 서비스가 늘었다. 정적 파드 3종은 주요 플래그(동시 요청 상한·이벤트 보존·NodePort 범위·감사 로그, 노드 무응답 대기·동시성·QPS, 스케줄러 설정·리더 선출 등)를, KUBELET 은 KubeletConfiguration(maxPods·cgroupDriver·자원 예약·축출 임계값·이미지 정리·로그 크기·CPU/토폴로지 관리자 등)을 다룬다. 현재 값은 정적 파드를 컨트롤 플레인 노드마다 K8S API 로(etcd 도 노드별로), KUBELET 은 SSH 로 읽는다. 적용은 정적 파드가 ETCD 와 같이 전 노드 health 사전 점검 → 한 대씩 매니페스트 플래그 줄 편집 → 실행 중 프로세스·health 확인 → 실패 시 자동 복원, KUBELET 은 설정 파일 편집 → 재시작 → 노드 Ready → configz 로 실효 값 확인 → 실패 시 복원. 의존 규칙: kubelet cgroupDriver=systemd ↔ containerd SystemdCgroup=true(필수, 양방향), 이미지 정리 시작 ≥ 목표 사용률(필수), QPS ≤ 버스트(권장) 등. 매니페스트 디렉터리·health 명령·kubelet 설정 파일·재시작 명령은 적용 설정에서 바꾼다. Backend: `services/service_config/collect.py`(`POST …/collect-static-pods`), `apply_nodes.py` `run_static_pod`·`run_kubelet`·`edit_kubelet_config`. Frontend: 레일 아이콘·짧은 이름, `ApplyDialog`·`ApplySettingsDialog`.

## [1.96.0] - 2026-11-23

### Changed
- **서비스 구성 — 설정 표 VALUE 한 칸 · 필터 명사형 · 설명은 ⓘ 툴팁**: 설정 표의 '설정 값'과 '현재 노드 값' 열을 **VALUE** 한 칸으로 합쳤다 — 입력 값과 노드 값이 같으면 입력만 보이고, 다를 때만 아래에 노드 값(또는 "노드 N가지 값" 펼침)이 붙는다. 편집 중에는 바꾼 값과 노드 값을 바로 비교한다. 표시 범위 탭은 `전체 N · 확인 필요 N · 편집 항목 N`(명사형 + 건수, 뜻은 hover)이고, '값 없음'만인 항목은 '확인 필요'에서 뺐다. 서비스 설명·항목 도움말·노드 그룹 규칙·배너·하단 저장 안내·요약 카드 설명 같은 상시 문장은 ⓘ 아이콘에 마우스를 올리거나 키보드로 포커스하면 보이는 툴팁으로 옮겼다. Frontend: 공용 `common/InfoHint`, `SegTabs` 옵션 툴팁(3번째 요소). DESIGN_SYSTEM §12.12-10 "설명 문장은 툴팁" 규칙 추가.

## [1.95.0] - 2026-11-20

### Added
- **서비스 구성(5단계) — 서비스 상태: 드리프트·알람·최근 변경·요약 탭**: 노드에서 값이 직접 바뀌면(예: `sysctl -w net.ipv4.ip_forward=0`) 서비스 구성 화면 안에서 바로 보인다. 서비스 레일 아이콘에 상태 점(critical/warning, 사유는 툴팁), 설정 탭 위에 "노드 값이 V{n}(적용됨)과 다름 — 노드 N · 키 M" 배너와 **다시 적용…**(기준 버전으로 다른 노드만 미리 골라 적용 대화상자를 연다), LINUX 행마다 열린 알람 배지와 "3분 전 변경 · 노드 1 → 0"(누르면 OS 파라미터 감시 변경 이력의 그 키로 이동)이 붙는다. 요약 탭은 상태 사유·기준 버전과 다른 노드 값(그룹별 다시 적용)·열린 알람·최근 24시간 변경·최근 적용을 보여 준다. 미적용 저장본은 드리프트로 치지 않는다. 화면은 노드 파라미터 에이전트 보고 주기(60초)에 맞춰 다시 읽고, 편집 중에는 멈춘다. OS 파라미터 감시 화면 탭·키 필터는 URL 쿼리로 연결된다. Backend: `services/service_config/status.py`, `GET /service-config/clusters/{id}/status`·`…/{service}/status`. Frontend: `DriftBanner`·`KeySignal`·`ServiceSummary`, `ServiceConfigRail` 상태 점, `ApplyDialog` `initialNodes`.

## [1.94.0] - 2026-11-19

### Added
- **서비스 구성(4단계) — ETCD·CONTAINERD 적용**: 네 서비스 모두 '적용…' 으로 노드에 반영한다. ETCD 는 시작 전에 대상 멤버 전체의 health 를 확인해 하나라도 비정상이면 시작하지 않고, 한 대씩(고정) 정적 파드 매니페스트의 `- --flag=값` 줄(또는 systemd env 파일의 `ETCD_*` 줄)만 바꿔 서식을 보존한 뒤, 새 설정으로 정상 기동했는지(실행 중 프로세스 값 + health) 확인한다 — 실패하면 백업(매니페스트 디렉터리 밖)으로 자동 복원하고 나머지 멤버는 건너뛴다. CONTAINERD 는 노드마다 config.toml 을 줄 단위로 고치고(version 2/3 키 경로 자동 선택, 쓰기 전 TOML 재해석 확인) cordon(선택: drain) → 기록 → 재시작 → `containerd config dump` 로 값 확인 → 노드 Ready 대기 → uncordon 하며, 실패하면 백업으로 복원·재시작한다. 성공 노드는 현재 값이 바로 갱신된다. 적용 대화상자에 서비스별 옵션과 '실행될 명령' 목록이 보이고, 경로·유닛·재시작 명령·health 명령·대기 시간은 적용 설정(admin)에서 바꾼다. Backend: `services/service_config/apply_nodes.py`(순수 편집 함수 `edit_etcd_manifest`·`edit_env_file`·`edit_containerd_toml`), 계획 응답 `commands`. Frontend: `ApplyDialog`·`ApplySettingsDialog`.
- **서비스 구성(3단계) — 적용(LINUX·CILIUM)**: 저장한 설정 버전을 '적용…' 으로 노드에 실제로 반영한다. 적용 대화상자에서 변경 내용·대상(범위 노드 전체 또는 노드 선택)·방식·영향을 확인하고, LINUX 는 SSH 자격증명(이번 적용에만 쓰고 저장하지 않음)을 넣는다. LINUX 는 노드마다 적용 전 값 읽기 → 관리 파일 백업 → PEP 관리 sysctl 파일(`/etc/sysctl.d/99-zz-pep.conf`, 설정에서 변경) 기록 → `sysctl -p` → 다시 읽어 확인을 롤링(N대씩·배치 사이 대기·실패 시 중단)으로 하고, 범위 전체에 성공하면 OS 파라미터 감시 기준값을 적용 값으로 맞춘다. CILIUM 은 cilium-config 의 바뀐 키만 고친 뒤 cilium DaemonSet 을 롤링 재시작하고 롤아웃 완료(제한 시간)까지 기다리며 현재 값을 바로 갱신한다. 진행은 로그 중심 화면(실시간 실행 로그·진행 바·노드별 전→후 결과·중지)으로 보이고, 적용 이력에 로그와 결과가 1년간 남는다. 범위 전체에 성공하면 버전이 '적용됨' 이 되어 미적용 배너가 사라진다. ETCD·CONTAINERD 적용은 다음 단계. Backend: `services/service_config/apply.py`, `ServiceConfigApplyRun`, `POST …/apply/stream`(SSE)·`apply-runs`·`stop`·`/service-config/settings`. Frontend: `ApplyDialog`·`ApplyRunPanel`·`ApplyHistoryDialog`·`ApplySettingsDialog`.
- **서비스 구성(2단계) — 설정 편집·의존 변경·저장(버전)·비교·되돌리기·노드 그룹**: 서비스 구성 설정 탭에서 값을 바로 고치면 바뀐 행이 강조되고(이전 → 새, 행 되돌리기), 함께 봐야 할 의존 관계가 즉시 표시된다 — 권장(예: somaxconn 을 올리면 tcp_max_syn_backlog 도 같은 값 이상, etcd 선출 시간 ≥ 하트비트×10, quota ≤ 8 GiB — '제안 적용' 버튼), 필수(예: etcd 선출 시간 ≥ 하트비트×5, cilium kube-proxy 대체면 API 서버 주소·포트, 네이티브 라우팅이면 CIDR, cilium 이 있으면 OS ip_forward=1 — 어기면 저장 불가), 영향(containerd SystemdCgroup ↔ kubelet cgroupDriver, cilium 롤링 재시작 등). '저장' 을 누르면 바꾼 값·같이 바꿀 값(체크해서 포함)·조건·영향·변경 메모를 확인하고 새 버전(저장됨·미적용)으로 저장한다 — 노드에는 아직 반영하지 않으며 '저장됨 · 미적용 N건' 으로 표시된다(적용은 다음 단계). 두 버전 비교와 이전 버전 값으로 되돌리기(새 버전), 그리고 일부 노드만 다른 값을 주는 노드 그룹(glob 패턴, 그룹 화면에서는 재정의 값만 저장하고 나머지는 기본 그룹 값 상속)을 지원한다. 그사이 다른 사람이 저장했으면 덮어쓰지 않고 다시 읽게 한다. 의존 규칙과 설정 목록은 DB 행으로 시드된다. Backend: `services/service_config/rules.py`, `view.py`(평가·저장·비교·되돌리기·그룹), `models/service_config.py`(`ServiceConfigRule`·`ServiceConfigGroup`), `POST /service-config/evaluate` 외. Frontend: `components/service-config/{SaveVersionDialog,VersionCompareDialog,GroupDialog}.tsx`, 편집형 `ServiceConfigSections`.
- **서비스 구성(1단계) — 서비스별 설정 목록·노드 현재 값·설정 버전 V1**: K8S 허브 ▸ 구성 ▸ **서비스 구성** 에서 ETCD·CONTAINERD·CILIUM·LINUX(OS) 를 고르면 관리 대상 설정(etcd quota·하트비트·선출 시간, containerd SystemdCgroup·샌드박스 이미지·스냅샷터, cilium 라우팅·kube-proxy 대체·BPF 맵, OS 커널 파라미터 등 70여 개)이 섹션별로 나오고, 노드에서 수집된 현재 값과 상태(일치·버전과 다름·노드 간 다름·값 없음)를 함께 보여준다. 노드마다 값이 다르면 값별 노드 목록을 펼쳐 본다. '현재 값 수집' 은 서비스별 수집(K8S API·SSH, 실시간 실행 로그)을 실행하고, '현재 값으로 V1 만들기' 로 이후 변경·적용의 기준 버전을 저장한다(노드는 그대로). 편집·의존 변경·노드 그룹·적용은 다음 단계. containerd 설정 수집(`containerd config dump`, 실패 시 설정 파일) 추가. Backend: `routers/service_config.py`, `services/service_config/`, `models/service_config.py`, `versions.py` `collect-containerd-config`(+stream). Frontend: `pages/ServiceConfigPage.tsx`, `components/service-config/`, `components/versions/ContainerdConfigCollectModal.tsx`.
- **OS 파라미터 감시 — 노드 에이전트로 커널 파라미터 변경을 바로 알림**: 노드마다 권한 없는 DaemonSet 에이전트가 감시 대상 sysctl 의 현재 값(`/proc/sys`)과 영구 설정 값(`/etc/sysctl.d` 등, systemd-sysctl 우선순위)을 주기적으로(기본 60초) 보고하고, PEP 가 **값 변경 · 기준값 위반 · 현재 값 ≠ 영구 설정(재부팅 시 되돌아감) · 에이전트 무응답** 을 알람 인박스로 보낸다(알림 규칙·중복 억제·AI 분석 그대로). 감시 대상·기준값(같음/다름/이상/이하/다음 중 하나)·적용 노드 glob·심각도는 화면에서 편집하고 에이전트는 보고 응답으로 목록을 받아 다시 배포할 필요가 없다. 같은 값이 계속 보고돼도 알람은 상태가 바뀔 때만 열리고 닫힌다. 변경 이력에는 "마지막으로 같은 값을 본 시각" 이 함께 남아 실제 변경 구간을 알 수 있다. K8s 허브 ▸ 점검 ▸ **OS 파라미터 감시** 화면에서 노드 상태·변경 이력·감시 규칙·설치 매니페스트(클러스터 값 자동 채움, 복사·내려받기)를 다룬다. Backend: `routers/node_param_watch.py`(비인증 `POST /node-params/agent/report` — `NODE_PARAM_INGEST_TOKEN` fail-closed), `services/node_param_watch/`, `models/node_param_watch.py`, 에이전트 `python -m app.node_param_agent`(backend 이미지 재사용·표준 라이브러리만), Celery Beat `node-param-agent-watchdog`(5분), 기본 공통 규칙 12개 시드. Frontend: `pages/NodeParamWatchPage.tsx`, `components/node-param-watch/`. 배포: `deploy/k8s/node-param-agent/`.

## [1.93.0] - 2026-11-19

### Changed
- **LLM 설정 단순화 — LiteLLM 프로필 1개 + 용도별 모델 선택**: 모델마다 프로필을 만들던 방식 대신, LiteLLM 처럼 한 주소에 여러 모델이 있는 엔드포인트를 프로필 하나로 등록하고 Settings → AI/LLM 의 용도별 라우팅 표에서 용도(챗봇·장애 분석 등)마다 모델을 고른다(목록은 엔드포인트의 `/v1/models`, fallback 은 같은 프로필의 다른 모델도 가능, 비우면 프로필 기본 모델). 프로필 편집의 '목록 조회' 는 저장 전에도 입력한 URL·키로 동작하고, 게이트웨이 고급 옵션은 'HTTPRoute·게이트웨이로 직접 연결' 을 켤 때만 보인다(저장값 유지). 연결 진단은 LiteLLM 응답을 감지해 키 허용 모델·`model_list` 별칭·rate limit 기준 힌트를 준다. 용도·모델이 모두 비면 저장 시 경고. Backend: 라우팅 `primary_model`/`fallback_model`(`services/llm/service.py` `route_candidates`, 테넌트 오버라이드 포함), `POST /llm/probe-models`. Frontend: `LlmSettingsTab` `RouteModelInput`.

## [1.92.2] - 2026-11-19

### Fixed
- **LLM 연결 진단 — HTTPRoute(Gateway API) 경유 모델이 '설정 확인' 에서 막히던 문제**: 모델 목록 조회가 사유 없이 비어 모델명을 못 고르면 진단이 '설정 확인 단계부터 막혀 있다' 로 끝나 화면에서 풀 수 없었다. 이제 빈 모델명은 경고로 두고 서버 모델로 응답을 시험해 '모델명 저장' 으로 바로 채운다. 진단은 실제 호출 URL·HTTP 옵션을 먼저 찍고, 새 **프록시 경로** 단계(HTTP(S)_PROXY/NO_PROXY 판정)와 응답 코드·`server` 헤더 기반 힌트(envoy 404 → hostnames/URLRewrite, TLS → CA, 401/403 → 인증 헤더, 5xx → backendRefs)를 남긴다. 모델 목록 조회도 실패 사유를 화면에 보여 준다. base_url 끝의 `/v1` 중복(`/v1/v1/models`)은 자동으로 막는다. Backend: `services/llm/diagnostics.py`, `base.py`(`LLMProfile.api_url`/`client_kwargs`/`request_headers`), `openai_provider.py`·`ollama_provider.py` `list_models_detailed`, `GET /llm/profiles/{name}/models` 에 `error`.
- **LLM 프로필 고급 옵션 — 게이트웨이(HTTPRoute·Ingress) 연결**: Settings → AI/LLM 프로필 편집에 API 경로·Host 헤더·TLS 검증/CA 번들 경로·환경 프록시 사용·인증 헤더 이름/스킴·추가 헤더를 추가했다. 코드 수정 없이 GPU 클러스터 게이트웨이 뒤 모델 서버에 맞출 수 있다(기본값은 기존 동작). 절차는 `docs/LLM_AGENT_K8S_OPS.md` §2.1.1.

## [1.92.1] - 2026-11-19

### Changed
- **DC 토폴로지 편집기 재구성 — 끌어다 놓기·손잡이 연결·속성 패널**: `/dc-inventory` 토폴로지 탭을 draw.io 처럼 바꿨다. 왼쪽 도형 팔레트에서 FA 코어·spine·leaf·랙·서버·구간을 캔버스로 끌어다 놓으면 자동 이름(`spine-03`, `R21`)으로 바로 만들어지고(서버·leaf 는 랙의 빈 U 에), 선택한 장비의 손잡이를 끌거나 연결 모드로 두 장비를 누르면 연결된다(이을 수 없는 장비는 흐려짐). 처음 열면 전체가 한 화면에 들어오고 빈 곳 끌기 이동·휠 확대·미니맵을 지원한다. 구간 상자 안에 접힌 랙 카드가 놓이고 펼치면 U 순서 장비 목록이 보인다. 오른쪽 속성 패널에서 이름·역할·상태·위치·클러스터를 즉시 저장하고, 더블클릭/Enter 이름 고치기·Delete 삭제·Esc 해제 키를 쓴다. 왼쪽 구간 패널은 속성 패널로 흡수했다. Frontend: `DcTopologyBoard.tsx`, `DcTopologyInspector.tsx`, `topology/`(`Palette`·`Canvas`·`useCanvasView`), `topologyLayout.ts`. 백엔드 변경 없음.

### Added
- **메인 레일 네비게이션 스타일 — 스포트라이트·글로우 노치**: 사이드바 사용자 메뉴의 테마·강조색 아래 **네비게이션 스타일**에서 현재 페이지 표시를 고른다. 기본은 **스포트라이트**(레일 왼쪽 빛 막대에서 빛이 퍼져 아이콘을 비춤)이고, **글로우 노치**(레일 오른쪽 테두리가 빛나는 선이 되어 아이콘을 감쌈)와 예전 **클래식**도 고를 수 있다. 레일 위에서 마우스를 움직이면 표시가 연속으로 따라오다가 멈추면 가까운 아이콘에 붙고, 레일을 벗어나면 현재 페이지로 돌아온다(페이지 이동은 클릭). 고대비 테마는 빛 없이 굵은 실선, 모션 줄이기는 즉시 이동. Frontend: `stores/navStyleStore.ts`, `components/layout/RailIndicator.tsx`·`useRailIndicator.ts`, `index.css` 레일 표시 블록.
- **LLM 에이전트 K8s 운영 가이드**: GPU 서빙 모델(`ai-serving`)을 PEP LLM 게이트웨이에 연결하는 절차, 용도별 라우팅, 환경 맞춤 4개 층(지식·도구·시스템 프롬프트·미세조정), 자동화 단계(L0 분석 → L3 제한 자동 실행), 런북 승인·RBAC·보안 체크리스트 — `docs/LLM_AGENT_K8S_OPS.md`.

## [1.92.0] - 2026-11-17

### Added
- **DC 인벤토리 서버 일괄 등록 — 현업 엑셀 열 그대로 파일 올리기·붙여넣기**: `/dc-inventory` 의 **서버 일괄 등록** 탭에서 서버구성 · 서버환경 · 호스트명 · 서버용도 · OS버전 · NW설정 · 이중화 · DC 위치 · RACK 열 · 랙 No. · 하단 위치 열을 가진 엑셀을 올리거나, 엑셀에서 복사해 그대로 붙여넣는다. 붙여넣으면 바로 표로 보이고 열마다 무엇으로 읽는지(모르는 열은 "무시") 표시되며, 미리보기에서 행별 추가·변경·오류와 함께 만들어질 DC·구간·랙 목록을 보여준다. 확정은 실시간 로그로 진행이 보이고 오류가 하나라도 있으면 아무것도 반영하지 않는다. DC 위치는 "DC 이름 + 구간"(예: `DC1 2층 A구역`)으로 읽고, 랙 이름은 `열-번호`(예: `A-07`), 하단 위치는 `21`·`U21`·`21U` 모두 받는다. 머리글 변형(`호스트 명`·`Hostname`·`이증화` 등)과 위쪽 제목 줄도 인식한다. 서버용도·OS버전은 노드 서버스펙의 현재 용도·OS 와 같은 값이 된다. Backend: `services/dc_inventory/server_sheet.py`, `POST /dc/import/servers/preview`·`/apply/stream`, `GET /dc/import/servers/template.xlsx`, `dc_devices` 에 `server_config`·`environment`·`purpose`·`os_version`·`network_config`·`redundancy`. Frontend: `components/dc-inventory/DcServerImportPanel.tsx`, 공용 `lib/tabular.ts`(붙여넣기 표 파서 — 노드 서버스펙 붙여넣기와 공유).

## [1.91.1] - 2026-11-17

### Changed
- **점검 매트릭스 비평 반영**: 행 첫 열을 이름·상태 표식·행 메뉴(실행/수정/삭제)로 줄이고 툴바를 보기|동작 두 묶음으로 정리했다(매트릭스 설정은 표시 설정으로 이동, 마지막 갱신 시각 표시, 「항목 추가」는 보조 스타일). 실행 확인창은 셀=일반·행/열=danger 로 나누고 영향 건수를 확인 버튼에 넣었으며 `실행 로그 바로 열기` 체크박스를 추가했다. 표는 방향키 이동·R 키 실행의 단일 탭 스톱(roving tabindex)으로 바꾸고 셀 실행 버튼 히트 영역을 키웠으며 셀 `aria-label` 을 짧게 줄였다. 모달·팝오버 그림자 `shadow-card` 통일, 그룹 정상 칩 제거, "K8s"→"K8S" 표기. Frontend: `components/platform-status/*`.

## [1.91.0] - 2026-11-17

### Added
- **DC 인벤토리 토폴로지 — 끌어서 그리고 우클릭으로 고치는 패브릭 편집 화면**: `/dc-inventory` 첫 탭에서 워크플로 보드처럼 DC 구조를 화면에서 바로 등록한다. ① 왼쪽에서 DC 와 **구간(구획)** 을 번호·이름·설명으로 정의하고 ② 구간마다 주요 **K8s 클러스터**를 연결하며 ③ 캔버스에 **FA 코어 → super-spine → spine → leaf(ToR) → 랙** 을 위에서 아래로 놓는다. 랙은 ToR 과 실제 서버가 U 순서로 들어 있는 박스로 보인다. 노드를 끌면 위치가 저장되고, 노드의 점을 다른 장비로 끌면 연결이 생기며(위·아래 계층은 자동 판정, 같은 계층·역방향은 사유와 함께 거부), 빈 곳·장비·랙·연결선을 우클릭하면 추가·수정·폐기·삭제 메뉴가 뜬다. 등록된 케이블이 있으면 그 연결도 함께 그려지고(실선, 케이블 수 표시) 화면에서 그은 논리 연결은 점선이다. 장비나 랙을 누르면 **관계** 패널이 그 개체의 소속·포함·상위/하위 연결·클러스터 관계를 보여준다(개체 + 관계 그래프). 역할에 `fa-core` 가 추가됐다. Backend: `services/dc_inventory/topology.py`, `GET /dc/topology`·`PUT|DELETE /dc/topology/positions`, 리소스 `zone-clusters`·`links`, 테이블 `dc_zone_clusters`·`dc_links`·`dc_canvas_positions`, `dc_halls.zone_no`. Frontend: `components/dc-inventory/DcTopologyBoard.tsx`·`DcZonePanel.tsx`·`DcEntityDialog.tsx`·`topologyLayout.ts`.

## [1.90.0] - 2026-11-17

### Changed
- **실행형 콘솔 5개 화면을 같은 로그 중심 패턴으로 재구성**: `/bulk-exec`·`/mc`·`/cilium-trace`·`/kernel-params`·`/isilon-nfs` 를 좌 제어(320px)·우 실행 로그(중심)+결과로 통일. 조회 명령은 확인 없이 실행하고 변경 명령만 danger 확인, 입력 중 조회/변경 배지, 결과 탭별 보관, 오류는 로그 + 알림 한 곳. `/cilium-trace` 는 BPF 맵 조회·직접 명령·Cilium 모니터·Hubble 흐름 4탭으로 나누고 스트림 수명주기를 실행 로그에 남기며 조회·명령·내보내기를 중지할 수 있다. `/isilon-nfs` 의 중지는 응답 대기만 중단한다(서버 명령은 조회 전용이라 그대로 끝남). `/mc` 프리셋에 변경 명령 표시 추가.

## [1.89.0] - 2026-11-16

### Added
- **DC 인벤토리 2단계 — 랙·장비·케이블·IPAM 대장과 Excel 일괄 등록**: Excel 로 관리하던 랙·서버·ToR 스위치·케이블·서브넷·ASN 을 `/dc-inventory` 에서 관리한다. 같은 랙의 U 겹침, 인터페이스당 케이블 1개, Prefix 밖 IP, 랙 이름·호스트명 중복은 사유와 함께 거부하고, 모든 생성·수정·삭제는 변경 이력(누가·언제·이전 → 이후)에 남는다. 포트 속도(1G~400G)는 인터페이스마다 가지며 케이블 양 끝 속도가 다르면 경고한다. **일괄 등록**은 양식 받기 → 올리기 → 시트별 미리보기(추가·변경·오류) → 확정 순서이고, 오류가 하나라도 있으면 아무것도 반영하지 않는다. 확정은 시트별 진행이 실시간 로그로 보이며 "로그 보기" 로 접을 수 있다. 내보낸 파일을 다시 올리면 전부 "변경 없음" 이다. **서버 단일 원본**: 노드 서버스펙·인프라 토폴로지의 서버가 DC 인벤토리 장비에 연결돼 호스트명·랙·U·시리얼·클러스터가 어느 화면에서 고쳐도 같은 값이 되고, 이미 있던 데이터는 "기존 데이터 연결" 탭에서 미리보기 후 고른 것만 연결한다(값이 다르면 어느 쪽을 쓸지 선택). 랙 배치도·장비 상세·생성/수정 폼은 다음 단계. Backend: `routers/dc_inventory.py`(`/dc/*`), `models/dc_inventory.py`(13개 테이블), `services/dc_inventory/`(crud·validation·changelog·device_registry·bulk·importer·exporter), `node_server_specs`·`infra_nodes` 에 `device_id`. Frontend: `pages/DcInventoryPage.tsx`, `components/dc-inventory/`. 스크립트: `scripts/lab/seed_dc_inventory.py`(랙 20·장비 400·케이블 1,600 가짜 시드), `scripts/dc_inventory/verify_import.py`(원본 ↔ 내보내기 행 단위 비교). 설계: `docs/dc-inventory/DESIGN.md`.

### Fixed
- **실행 로그가 끝날 때 한꺼번에 나오던 문제**: 공용 SSE 헬퍼(`services/sse.py` `stream_async_job`)로 보내는 실행 로그가 브라우저에서는 응답 압축(gzip) 버퍼에 쌓여 실행이 끝난 뒤에야 한 번에 표시됐다. 스트림을 압축 대상에서 빼 단계·로그가 진행되는 대로 보인다 이 헬퍼를 쓰는 실행 화면 전부(외부 서비스 수집, 일일 리포트 담당자 갱신, 버전·설정 수집, DC 인벤토리 일괄 등록 등)에 적용된다.

## [1.88.0] - 2026-11-05

### Changed
- **etcdctl 콘솔을 로그 중심 화면으로 재구성 + "실행 → 결과" 표준 패턴 정의**: 좌측 320px 제어(대상·인증은 접어 요약, 하단 고정 실행 바)와 우측 실행 로그(중심)·결과로 나눴다. 조회 명령·로그 조회는 확인 모달 없이 바로 실행하고 변경 명령만 danger 확인, 입력 중 `조회/변경 명령` 배지와 프리셋 위험 표시, 탭별 결과 보관, 오류 표시 일원화, `Ctrl+Enter` 실행, 탭 방향키 이동. Frontend: `RunLogPanel` 에 `fill`·`idleHint`, `LogViewer` 에 `follow` 옵션 추가(기존 사용처 기본값 불변). 패턴 정의는 `DESIGN_SYSTEM.md` §12.6.1, 신규·재구성 화면의 기준.

## [1.87.1] - 2026-11-05

### Changed
- **대시보드 폴리시·타이포 정리**: 모달 그림자를 `shadow-card` 로 통일하고 닫기 버튼 클릭 영역을 키웠으며, 임의 px 글자 크기를 `text-xs` 로, 메트릭 수치의 `font-mono` 를 `tabular-nums` 로 바꿨다. Frontend: `components/dashboard/*`.

## [1.87.0] - 2026-11-05

### Added
- **K8S 접근 권한 — 위험 발급 클러스터 확인·ServiceAccount 상세 펼침·키보드 개선**: 확인 대화상자가 적용 클러스터를 보여주고 `클러스터/이름` 전체를 재입력받아 잘못된 클러스터 발급을 막는다. 권한 규칙은 요약 후 펼쳐 보고, 토큰 유효기간에 4시간 추가, 막힌 사유 전체 표시, Ctrl+Enter 발급, 프리셋·바인딩 방식 화살표 키 이동. ServiceAccount 행을 펼치면 바인딩 → 롤 규칙과 권한 점검 바로가기를 한 자리에서 확인. 단계 진행 낭독을 현재 단계 한 줄로 줄이고 "액세스" 용어를 "권한"으로 통일. Frontend: `GrantRiskDialog`·`ProvisionWizard`·`ServiceAccountPanel`.
- **K8S 접근 권한 — 발급 마법사 단순화·위험도 실시간 요약**: 바인딩 방식·토큰 유효기간·검증을 "고급 설정"으로 접고(토큰 방식+유효기간은 하나의 select), 하단 바가 범위·읽기/쓰기·만료·확인 필요 건수를 입력과 함께 실시간으로 보여준다. 모의 실행은 별도 보조 버튼, 발급 결과 카드에서 권한 점검·회수로 바로 이동, "로그 보기"는 실행 로그 카드로 이동. 단계 칩 live region·쓰기 동사 sr-only 표기 등 접근성 보강과 ServiceAccount·롤 용어 통일. Frontend: `ProvisionWizard`·`ProvisionConsole`·`K8sRbacPage`.

### Changed
- **사이드바·메뉴 아이콘 재검토 — 중복 해소**: 같은 아이콘을 쓰던 메뉴(Database·Boxes·Activity·HardDrive·ClipboardCheck·TerminalSquare·FileText·Layers·Users)를 의미에 맞는 고유 아이콘으로 교체하고, AI 전용 느낌의 Sparkles(점검 항목 관리)·Zap(K8s 로그)을 ListChecks·Siren 으로 바꿨다. 그룹 아이콘(관측·토폴로지·자동화)도 하위 화면과 겹치지 않게 정리. Frontend: `navConfig.ts`.

## [1.86.0] - 2026-11-05

### Added
- **K8s 자원 관리 — 수치 표기 전환(사용량/사용률)·판단 문구 제거·문제 Pod 상세 팝업**: 헤더 토글로 요약·노드·네임스페이스 수치를 사용량(코어·Gi, 기본) 또는 사용률(%)로 바꿔 본다(선택은 기억). 「사용 초과」「적정」「request 과대」 판정 배지·칩·효율 열과 도움말의 적정 범위 문구를 삭제했다. 요약의 Pod 오류·Pod 대기·request 미설정 칩을 누르면 해당 Pod 목록(네임스페이스·워크로드·노드·상태 사유·재시작, 검색·CSV)을 팝업으로 보여준다. Backend: `GET /k8s/{id}/allocation/problem-pods?kind=error|pending|norequest`(최대 500건). 요약 스트립은 칩 나열 대신 문제 버튼 / 용량 한 줄 / 할당·사용 격자 표로 재구성하고(「낭비」 칩 삭제, 「Pod 스케줄 가능」 표기), 노드·네임스페이스 표는 격자선 있는 촘촘한 시트 스타일로 줄였다. Frontend: `MetricModeContext`·`ProblemPodsDialog`·`SummaryStrip`.

## [1.85.3] - 2026-11-05

### Fixed
- **k9s 콘솔 — 중단·재연결 안전성과 실패 안내 개선**: 「중단」이 SSH 인증 단계에서도 소켓째 연결을 닫는다(전엔 로그만 끝나고 원격 셸이 남을 수 있었다). 터미널 재연결 아이콘은 연결된 세션이면 확인을 받고 새 로그 실행을 시작한다. 접속 실패는 원인별(세션 만료·권한 없음·기능 비활성·웹소켓 실패·인증 전 끊김)로 안내하고, 웹소켓이 열린 뒤 30초 동안 응답이 없으면 로그에 경고한다. 로그에 연결 단계 칩(웹소켓 → SSH 인증)을 표시하고, 새 창 전달에 성공해도 10초 뒤 지연 경고가 붙던 문제를 고쳤다. 터미널 헤더(별도 창 포함)에 클러스터명·운영레벨 칩을 달고 보호 레벨의 쓰기 가능 세션은 경고색으로 표시한다. 포트 오류가 접이식을 강제로 열던 동작과 문서의 팝업 handoff 서술(localStorage → postMessage)을 바로잡았다. Frontend: `K9sPage`·`K9sPopupPage`·`K9sTerminal`·`SshTerminalWindow`.

## [1.85.2] - 2026-11-05

### Fixed
- **k9s 콘솔 — 중단·재연결 안전성과 실패 안내 개선**: 「중단」이 SSH 인증 단계에서도 소켓째 연결을 닫는다(전엔 로그만 끝나고 원격 셸이 남을 수 있었다). 터미널 재연결 아이콘은 연결된 세션이면 확인을 받고 새 로그 실행을 시작한다. 접속 실패는 원인별(세션 만료·권한 없음·기능 비활성·웹소켓 실패·인증 전 끊김)로 안내하고, 웹소켓이 열린 뒤 30초 동안 응답이 없으면 로그에 경고한다. 로그에 연결 단계 칩(웹소켓 → SSH 인증)을 표시하고, 새 창 전달에 성공해도 10초 뒤 지연 경고가 붙던 문제를 고쳤다. 터미널 헤더(별도 창 포함)에 클러스터명·운영레벨 칩을 달고 보호 레벨의 쓰기 가능 세션은 경고색으로 표시한다. 포트 오류가 접이식을 강제로 열던 동작과 문서의 팝업 handoff 서술(localStorage → postMessage)을 바로잡았다. Frontend: `K9sPage`·`K9sPopupPage`·`K9sTerminal`·`SshTerminalWindow`.

## [1.85.1] - 2026-11-05

### Fixed
- **celery-worker·celery-beat 기동 실패(redis 트랜스포트 버전 불일치)**: kombu 가 고정돼 있지 않아 새 이미지 빌드에서 kombu 5.7.0(redis-py 6.1.0 이상 요구)이 설치되고, 고정된 redis-py 5.0.1 과 충돌했다. kombu 를 5.6.2 로 고정한다. Backend: `requirements.txt`.

## [1.85.0] - 2026-11-05

### Added
- **화면별 사용 매뉴얼(`/manual`)**: 화면 안 설명 문장을 줄이고 헤더의 「사용법」 링크(새 탭)로 별도 매뉴얼 페이지를 열도록 했다. k9s 콘솔·K8s 접근 권한부터 적용. Frontend: `PageHeader` `manual` prop, `manual/manuals.ts`, `ManualPage`.

## [1.84.0] - 2026-11-04

### Added
- **K8S 접근 권한 — 발급 마법사 단순화·위험도 실시간 요약**: 바인딩 방식·토큰 유효기간·검증을 "고급 설정"으로 접고(토큰 방식+유효기간은 하나의 select), 하단 바가 범위·읽기/쓰기·만료·확인 필요 건수를 입력과 함께 실시간으로 보여준다. 모의 실행은 별도 보조 버튼, 발급 결과 카드에서 권한 점검·회수로 바로 이동, "로그 보기"는 실행 로그 카드로 이동. 단계 칩 live region·쓰기 동사 sr-only 표기 등 접근성 보강과 ServiceAccount·롤 용어 통일. Frontend: `ProvisionWizard`·`ProvisionConsole`·`K8sRbacPage`.
- **K8s 허브 — `[` `]` 화면 이동 단축키**: 허브에서 `[` 는 이전 화면, `]` 는 다음 화면으로 이동한다. 브라우저 기본 단축키·Ctrl+K·Tab 포커스 이동과 겹치지 않고, 입력창에 입력 중이거나 모달이 열려 있으면 동작하지 않는다. Frontend: `useHubTabShortcuts`(`HubTabs`).
- **화면 밀도 설정 (Settings → 화면 UI 설정)**: 글자 크기·줄간격을 「촘촘하게(12/14px) · 기본(13/14.5px) · 크게(14/16px)」 중 고른다. `text-xs`/`text-sm` 전체에 바로 적용되고 같은 계정의 다른 기기에도 따라온다(`k8s:density`). Frontend: `stores/densityStore`·`DensitySettings`·`index.css` `--fs-*`.
- **잘린 이름 전체 보기**: 모든 말줄임(`truncate`·`line-clamp`)에 마우스를 올리면 전체 값이 툴팁으로 뜬다(`useTruncateTitle`). K8S 자원 목록의 이름 열은 가운데 말줄임(`MiddleTruncate`)이라 끝 12자가 항상 보인다 — 끝에서 갈리는 Pod·노드 이름을 구분할 수 있다.
- **가독성 개선**: 기본 보조 글자를 12px → 13px 로 키우고(밀도 설정으로 되돌릴 수 있음) 내비·사이드바의 11px 글자를 `text-xs` 로 합쳤다. 흐린 자리표시자·빈 값 대시·핸들(`text-muted-foreground/30~50`, 1.5~2:1)은 3:1 이상인 `text-faint` 로 바꿨다. 본문 글꼴은 한글 글꼴을 Roboto/Helvetica 앞에 두고, 고정폭 글꼴에 D2Coding·Noto Sans Mono CJK KR 폴백을 더해 로그의 한글이 열을 깨뜨리지 않게 했다. lint 가 글자 투명도·12px 미만 임의 크기를 막는다.

## [1.83.0] - 2026-11-04

### Added
- **K8s 허브 — `[` `]` 화면 이동 단축키**: 허브에서 `[` 는 이전 화면, `]` 는 다음 화면으로 이동한다. 브라우저 기본 단축키·Ctrl+K·Tab 포커스 이동과 겹치지 않고, 입력창에 입력 중이거나 모달이 열려 있으면 동작하지 않는다. Frontend: `useHubTabShortcuts`(`HubTabs`).

## [1.82.0] - 2026-11-04

### Fixed
- **k9s 콘솔 — 연결 로그·위험 맥락·접속 편의 개선**: 연결할 때마다 단계별 실행 로그(웹소켓 시도·열림·첫 응답·종료 코드)를 쌓고 「로그 보기」로 펼칠 수 있다. 헤더에 클러스터명·운영레벨 배지를 상시 표시하고 읽기 전용은 상태 문구가 있는 안전 행으로 바꿨다. 폼에서 Enter 로 연결하고, 호스트·계정·포트·인증 방식·네임스페이스를 클러스터별로 기억한다(비밀번호·개인키는 저장하지 않음). 포트 범위 검증, 직접 입력 호스트 우선 안내, root 계정 경고, 연결 버튼 연타 방지, 세션 중 대상·읽기 전용 요약을 추가했다. 운영레벨이 미지정이거나 아직 읽지 못했으면 보호 레벨로 취급해(읽기 전용 기본 + 연결 전 확인) 판정 전 쓰기 가능 연결을 막고, 로그는 첫 응답 이후의 끊김·재연결·만료까지 이어 쓰며 「중단」 버튼과 15초 연결 지연 경고를 둔다. 웹소켓이 열려도 첫 응답 전에는 「SSH 접속 중…」으로 표시하고, 접속이 실패하면 창을 닫고 폼으로 돌아와 사유를 보여준다(입력값 유지, 성공했을 때만 기억). 포트·네임스페이스는 「고급」 접이식으로 접었다. Frontend: `K9sPage`·`K9sTerminal`·`SshTerminalWindow`(`onEvent`)·`RunLogPanel`(로그 보기 버튼 접근성 이름 정리).
- **홈·플랫폼 현황 — 접근성·반응형·성능 개선**: 점검 매트릭스/배치잡·주간/월간/담당자 토글에 선택 상태(`aria-pressed`)와 그룹 이름을 달았다. 좁은 폭에서는 탭 줄과 매트릭스 툴바가 줄바꿈되고, 터치 기기에서만 토글 높이를 키운다. 플랫폼 탭의 매트릭스·배치잡은 열 때 로드하고, 홈 탭 선택은 500ms 안에 화면을 떠나도 저장된다. 매트릭스 행의 색 막대는 둥근 모서리와 겹치지 않게 별도 요소로 그리고, 탭 배지는 99 초과 시 "99+" 로 표시한다. Frontend: `HomePage`·`PlatformStatusMatrix`·`rowColors`·`CheckMatrixCellDetailModal`.

### Changed
- **클러스터 상세(개요) — 상태 우선 배치·헤더 정리**: 제목 아래 한 줄에 종합 상태·신호 개수·마지막 점검 시각을 보이고, 「상태 근거」는 위험 → 경고 순으로 정렬해 정상 항목은 접어 둔다(「정상 N개 보기」). 헤더 버튼 6개를 「점검 실행」+「내보내기」(마크다운·CSV)+「더 보기」(결과 리뷰·점검 항목 관리·접속 정보)로 줄였다. 상태 로드 실패에 「다시 시도」, 실행 로그 패널은 상태 근거 아래로 옮겼다. 미연결 상태는 흐림을 줄이고 `inert` 로 키보드 접근도 막는다. 기본 점검 항목 추가는 실행 로그를 남기고, 기본 애드온의 이모지 아이콘·영문 설명을 걷어냈다. Frontend: `ClusterDetailPage`.

## [1.81.0] - 2026-11-04

### Added
- **K8s 허브 — NS 선택 기억**: NS 가 천 개 단위인 클러스터에서 고르는 시간을 줄인다. 선택한 NS 를 탭(내부 탭·파드 로그)을 옮겨도 그대로 유지하고, 다른 화면으로 갔다 오거나 재로그인해도 마지막 선택이 기본값으로 복원된다. NS 선택 옆에 최근 선택한 NS(기본 3개)가 칩으로 보여 한 번 눌러 선택한다. Backend: `GET/PUT /me/ns-prefs`(`user_settings` 재사용, 계정·클러스터별, 마이그레이션 없음). Frontend: `useNsSelection`(TanStack Query 캐시 공유 + 디바운스 저장)·`NsRecentChips`.

## [1.80.3] - 2026-11-04

### Changed
- **클러스터 관리 — 행 액션·툴바 정리**: 행·카드 액션을 검증·재수집·수정만 남기고 NIC 수집·삭제는 「더보기」 메뉴로 옮겨 삭제 오클릭을 줄였다. 「일괄 재수집」은 도구 메뉴로 옮기고 실행 중에만 툴바에 「중단」 버튼이 보인다. 헤더의 개수 pill 은 중립 텍스트로, 경고 pill 은 카드 라운딩(`rounded-md`)으로 맞췄다. 11px 글자를 12px 로 올리고 정렬 라벨에 머리글 클릭 연동을 안내했다. Frontend: `ClusterTableRow`·`ClusterCard`·`ClusterManagePage`.

## [1.80.2] - 2026-11-03

### Changed
- **클러스터 레일 — 현재 클러스터·보호 등급 표시**: 선택한 클러스터에 바깥 링을 둘러 이미지 타일 위에서도 분명히 보이고, 왼쪽 막대가 버튼 크기를 따라간다. Settings 운영레벨에서 보호 등급(`guarded`, 기본 운영·DR)인 클러스터는 상태와 무관하게 방패 표식과 툴팁 "보호 등급" 이 붙는다. 묶음 라벨도 운영레벨 이름을 쓴다.
- **클러스터 레일 — 로딩·오류·빈 상태 구분**: 목록을 불러오는 중에는 자리표시 타일, 조회 실패는 다시 시도 버튼, 등록된 클러스터가 없으면 클러스터 관리 링크를 보인다(예전엔 셋 다 "없음"). K8s 클러스터 허브가 먼저 적용한다.
- **클러스터 레일 — 쓰지 않던 넓은 목록·정렬 모드 제거**: 모든 화면이 아이콘 레일만 쓰고 있어, 넓은 목록 모드·드래그 정렬 모드(`onReorder`, `title`)를 걷어냈다. 클러스터 정렬은 클러스터 관리 화면에서 한다.

## [1.80.1] - 2026-11-03

### Fixed
- **실행형 콘솔 접속 주소 고정(DNS rebinding 방지)**: etcdctl·mc·일괄 실행·tcpdump·노드 SSH·k9s 가 테넌트 판정에 쓴 IP 로 실제 SSH 접속을 한다(IPv4 우선). 호스트 키 기록·검증과 감사·라벨은 원래 호스트 이름 그대로다. 테넌트 격리를 쓰는 환경에서는 DNS 로 풀리지 않고 등록 노드와도 맞지 않는 호스트 이름을 403(터미널은 4413)으로 거부한다. Backend: `cluster_access.HostScope`·`arequire_hosts_scope`, `SSHTarget.connect_ip`.
- **비표준 SSH 포트의 호스트 키 검증**: 22 외 포트에서 기록된 호스트 키가 조회되지 않아 키가 바뀌어도 그대로 접속되던 문제를 고쳤다(paramiko 의 `[host]:port` 이름과 저장 키를 맞춤).
- **Jira 가져오기 공유 범위**: 라이브 Jira 가져오기도 엑셀과 같이 소속 테넌트가 여럿이면 공유 범위를 골라야 확정할 수 있다(미리보기는 그대로). "전체 공유"를 고르는 것도 선택으로 인정하고, 소속 테넌트가 하나여도 "전체 공유"를 고르면 공유로 만든다. 고르기 전에는 "공유 범위를 선택하세요" 안내가 보인다.

## [1.80.0] - 2026-11-03

### Added
- **K8s 상세 관리 — 바인딩이 주는 권한 내용 표시**: 네임스페이스 대시보드 Access Control 의 "다른 네임스페이스의 RoleBindings"·"ClusterRoleBindings" 행 앞 화살표를 펼치면, 그 바인딩이 참조하는 Role(바인딩 NS) 또는 ClusterRole 의 규칙이 동작(verbs)·API 그룹·리소스/URL·리소스 이름 표로 나온다. 와일드카드 `*` 는 강조하고, 유효 범위(RoleBinding 이면 바인딩 NS 안, ClusterRoleBinding 이면 클러스터 전체)를 안내하며, 참조 Role 이 없거나 읽을 권한이 없으면 사유를 보여준다. "권한 모두 펼치기"도 있다. Backend: `GET /k8s/{id}/namespaces/{ns}/external-role-bindings`·`/cluster-role-bindings` 행에 `role_kind`·`role_name`·`rules`·`rules_error`(같은 참조는 1회만 읽음, 응답 예산·참조 상한).

## [1.79.3] - 2026-11-03

### Fixed
- **클러스터 레일 — 많은 클러스터에서 아래쪽이 보이지 않던 문제**: 레일 높이를 화면 안으로 제한하고 목록만 자체 스크롤한다. 선택한 클러스터는 스크롤 안으로 맞춘다. 허브의 이중 sticky 를 없앴다.
- **클러스터 레일 — 상태 전달**: 경고·위험·미연결을 색 점 대신 모양이 다른 아이콘으로 표시하고, 툴팁과 스크린리더 문구에 상태를 적는다.
- **클러스터 레일 — 키보드·스크린리더**: Tab 정지점을 하나로 줄이고 ↑/↓/Home/End 로 이동한다. 현재·선택 상태를 스크린리더가 읽고, 툴팁은 Esc 로 닫힌다. 폭 조절 핸들(`ResizeHandle`, 다른 패널 공용)도 키보드로 조절할 수 있다.

### Added
- **클러스터 레일 — 비정상만 보기·운영등급 묶음**: 비정상이 있으면 맨 위에 개수 버튼이 나타나 비정상 클러스터만 좁혀 볼 수 있다(지금 선택한 클러스터는 남는다). 클러스터는 운영등급별로 묶인다. 상태에 따라 순서를 바꾸지 않아, 폴링 중에 항목이 움직여 잘못 누르는 일이 없다.

## [1.79.2] - 2026-10-29

### Fixed
- **Jira 업무 연동 테넌트 격리**: 새로고침·Jira 내보내기·연결 해제·재연결·Confluence 동기화·Jira 이슈 생성 등 업무 단위 Jira 동작이 볼 수 없는 업무(다른 테넌트·비공개 프로젝트)에는 없는 업무와 같은 404 로 막힌다. 링크 검증은 보이는 업무만 대상으로 하고, Jira 이슈를 키로 지울 때 보이지 않는 업무의 연결은 건드리지 않는다. Backend: `jira.py` `_get_visible_item`.
- **기술 동향 GitHub 수집 SSRF 방어**: GitHub 릴리스 수집도 RSS 와 같이 검사한 IP 로 연결·redirect 마다 재검사·본문 상한을 적용하고, 다른 출처로 redirect 되면 토큰 헤더를 보내지 않는다. 관리자가 설정한 GitHub API 주소의 호스트(사내 GHE)는 허용 호스트로 본다. Backend: `github_collector` → `url_guard.guarded_get(raise_for_status=False)`.
- **옛 영향 분석 기록 재분류**: 이전 온톨로지 화면이 `config_change`·`warning` 으로 남긴 영향 분석 기록을 부팅 시 한 번 `impact_simulation`·`info` 로 바꿔 장애 분석 근거(RAG)에서 빠지게 한다.
- **서비스 아키텍처 배치 — 탭 닫기 저장**: 탭을 닫거나 새로고침할 때 남은 노드 배치를 `keepalive` 요청으로 보내 유실을 줄였다.

### Changed
- **클러스터 주요 링크 헤더**: KPI 타일 행을 없애고 페이지 설명 끝에 "클러스터 N개 · 링크 M개 · 공통 K개" 한 줄 요약으로 바꿨다.

## [1.79.1] - 2026-10-29

### Fixed
- **자원 관리 상세 창 CSV 효율 열**: 노드·네임스페이스 상세 창 CSV 의 `효율` 열이 CPU 만 보고 판정해, 메모리가 넘치는 워크로드가 "적정"으로 나갔다. 표의 배지와 같이 CPU·MEM 중 더 나쁜 쪽으로 판정하고, 두 자원 판정이 다르면 기준 자원을 `(CPU)`/`(MEM)` 으로 덧붙인다.
- **K8S 접근 권한 — 넓은 권한 확인을 모든 쓰기 경로에 적용**: 발급 마법사에만 있던 "넓은 권한 확인(사유 + 영향 범위 + 이름 재입력)"이 바인딩 생성(ClusterRoleBinding·`cluster-admin` 등)·롤 저장(이번 편집으로 새로 생기는 위험만)·kubeconfig 재발급(만료 없는 토큰)에도 걸린다. 위험 판정에 Secret 조회, Pod exec·attach·port-forward, 권한 상승(impersonate·escalate·bind, 롤·바인딩 쓰기)을 더했고, 재입력 칸에 정답을 깔아 두던 placeholder 를 없앴다. 롤 저장은 참조 바인딩이 있으면 더해지는·빠지는 권한을 비교해 보여준 뒤 저장한다. 롤 삭제 확인에 참조 바인딩 수를 적는다.
- **K8S 접근 권한 — 발급한 kubeconfig 보호**: 토큰 값을 기본으로 가려 보여주고(끝 4자, "토큰 보기"로 펼침 — 복사·저장은 원문) 카드에 클러스터 이름을 적으며 파일 이름에도 넣는다. 마법사 발급·재발급 결과를 탭 위 공용 카드로 모아, 탭·허브 뷰·클러스터를 옮겨도 닫기 전까지 남는다(메모리에만 보관). 카드가 떠 있는 동안 새로고침·창 닫기는 확인을 띄우고, 닫기도 한 번 확인한다.
- **K8S 접근 권한 — 탭을 옮기면 입력이 사라지던 문제**: 발급 마법사(SA 이름·추가 네임스페이스·직접 좁힌 규칙)와 롤 편집 내용이 탭 전환에도 남는다. 저장하지 않은 롤 편집이 있으면 다른 롤을 열기 전에 버릴지 묻는다. SA 이름 형식(DNS-1123)을 실행 전에 검사한다.
- **K8S 접근 권한 — 표준 부품·색·URL 정리**: 탭을 공용 `SegTabs`(방향키 이동)로, 스위치를 공용 `SwitchToggle` 로 바꿨다. 쓰기 동작·전역 범위 태그와 PEP 배지에 쓰던 경고색·강조색을 중립 굵기로 바꾸고 경고색은 실제 위험에만 남겼다. SA 검색·필터, 선택한 롤, 권한 점검 대상이 URL 에 남는다. 롤 목록은 키보드로 고를 수 있다. 탭 이름을 카드 제목과 맞췄다(롤·바인딩).

## [1.79.0] - 2026-10-23

### Added
- **K8s 클러스터 허브 3단계 — 진단**: 허브(`/k8s/:clusterId/:view`)에 **진단** 카테고리(파드 병목 진단·Cilium BPF 추적·패킷 흐름 분석)를 더했다.
  허브 레일에서 고른 클러스터를 그대로 따르고, 옛 URL(`/pod-bottleneck`·`/cilium-trace`·`/packet-flow`)은 해당 뷰로 redirect 된다.
  패킷 흐름의 "병목 진단으로" 이동과 병목 실행 상세의 "목록"은 같은 클러스터의 허브 병목 뷰로 간다.

### Changed
- **허브로 합친 옛 K8s 화면을 메뉴에서 정리**: 사이드바 앱 카탈로그의 "K8s 클러스터" 그룹에는 이제 허브 하나만 있다. 허브에 흡수된 옛 화면 18개는
  커맨드 팔레트·즐겨찾기·최근 방문에서도 숨고, 레일에 설치했거나 즐겨찾기에 고정해 둔 옛 화면은 "K8s 클러스터" 하나로 접힌다(중복은 합침).
  옛 주소는 계속 허브 뷰로 redirect 되고, Settings ▸ 접근 제어에서는 허브 탭별 켜기/끄기가 "K8s 클러스터" 그룹 아래에 그대로 남는다.
  레거시 운영 점검 콘솔(`/ops-checks`)도 허브 개요 뷰로 redirect 된다. 허브 2행 탭과 겹치던 파드 로그 ↔ AI 분석 전환 버튼을 지웠다.
  Frontend: `navConfig.ts` `HUB_ABSORBED_PATHS`/`isHubAbsorbed`, `CommandPalette`·`FavoritesFlyoutBody` 필터, `LogViewTabs` 삭제, `clusterStore` 의 안 쓰는 선택 필드 제거.
  Backend: `services/home_prefs.py` `RETIRED_PATH_ALIASES` 에 흡수 경로 → `/k8s`(`/cluster-overview` 도 `/k8s` 로).

## [1.78.2] - 2026-10-23

### Fixed
- **점검 매트릭스 열/행 일괄 실행 데드락**: 같은 클러스터를 동시에 처리하는 워커들이 `DeadlockDetected` 로 대부분 실패하던 문제(열 실행 21건 중 19건). 각 실행이 clusters 를 FK 로 참조하는 결과 행을 INSERT 해 `FOR KEY SHARE` 를 쥔 채 `recompute()` 에서 `SELECT ... FOR UPDATE` 를 걸어 서로 막혔다 — 잠금을 `FOR NO KEY UPDATE`(`with_for_update(key_share=True)`)로 바꿔 직렬화만 되고 교착은 없게 했다.
- **로컬 compose 에서 `/work-items` 500 (`work_items.embedding` 없음)**: `postgres:15-alpine` 에 pgvector 가 없어 부팅 마이그레이션의 embedding 컬럼 추가가 조용히 실패했다. compose 의 postgres 를 레포의 `docker/postgres-pgvector`(같은 alpine 베이스 + pgvector) 빌드로 바꿨다 — 기존 볼륨과 컬레이션이 같아 그대로 쓴다.

## [1.78.1] - 2026-10-23

### Changed
- **`k8s/`·`helm/`·`argocd/` → `deploy/`**: Kustomize 매니페스트를 `deploy/` 아래로 옮겼다(내부 상대 경로·overlay 구성은 그대로). 갱신: `cd.yml`(트리거 paths·kustomize 경로), `Makefile`, `skaffold.yaml`, `.gitignore`, `version-tag.sh`, 문서. `helm/`→`deploy/helm/`, `argocd/`→`deploy/argocd/` 도 함께 옮겼다(Jenkinsfile `HELM_CHART`·ArgoCD Application `spec.source.path` 갱신). **이미 클러스터에 적용된 ArgoCD Application 은 머지 후 `kubectl apply -f deploy/argocd/application.yaml` 로 다시 적용해야 한다.** 옛 `kubectl apply -k k8s/overlays/<env>` 는 `deploy/k8s/overlays/<env>` 로 바꿔야 한다.

## [1.78.0] - 2026-10-23

### Added
- **K8s 클러스터 허브 2단계 — 구성·콘솔**: 허브(`/k8s/:clusterId/:view`)에 **구성**(K8s 접근 권한·노드 라벨·노드 이미지·버전/설정)과
  **콘솔**(etcdctl·커널 파라미터·터미널) 카테고리를 더했다. 이 화면들도 허브 레일에서 고른 클러스터를 그대로 따르고, 옛 URL
  (`/k8s-rbac`·`/node-images`·`/versions`·`/etcdctl`·`/kernel-params`)은 해당 뷰로 redirect 된다(`?cluster=` 로 클러스터를 넘기던 옛 링크도
  그 클러스터로). k9s 콘솔·노드 SSH 터미널은 전체 높이 터미널이라 허브의 "터미널" 카드가 단독 화면을 그 클러스터로 연다(viewer 는 비활성 + 사유).
  노드 라벨은 허브 뷰(선택 클러스터)와 함께 단독 화면 `/node-labels` 의 "전체 클러스터" 모드를 그대로 둔다. 버전 관계 그래프의 뒤로가기는 허브 버전 뷰로 돌아온다.
  Frontend: `components/k8s-hub/HubTerminalsView.tsx`, `hubViews.ts`(카테고리 `config`·`console`, `extraNavKeys`), 6개 화면에 허브 우선 클러스터 선택(`useK8sHub`), `App.tsx` `RedirectToHub` 쿼리 `cluster` 처리.
- **아일랜드 패널의 점검 결과 리뷰가 앱을 패널 밖으로 끌어내던 문제**: 점검 결과 리뷰·클러스터 추이 화면이 클러스터 선택을 자체 `useParams`+`navigate` 로
  하던 것을 공용 `useClusterRouteParam` 으로 바꿨다 — 아일랜드 패널에서는 로컬 선택, 허브 안에서는 허브 선택을 쓴다.

## [1.77.1] - 2026-10-23

### Changed
- **저장소 구조 정리 — 미사용 코드·의존성·중복 파일 제거**: 화면 동작 변화는 없다. 정리한 것은 다음과 같다.
  - Frontend: 아무도 import 하지 않는 파일 7개(`src/analyzers/`, `usePacketFlow`, `WorkItemFormModal`, `WeeklyWorkTable`, `WorkItemCustomFieldsManager`), 호출되지 않는 `api.ts` 메서드 57개, 미사용 hook·유틸 41개, 미사용 패키지 3개(`@radix-ui/react-dialog`·`@radix-ui/react-toast`·`@types/dompurify`).
  - Backend: 미사용 `schemas/node_image.py`, 빈 `app/data/` 패키지, 미사용 의존성 `alembic`·`ansible-runner`(플레이북은 `ansible-core` 의 `ansible-playbook` CLI 로 실행).
  - Repo: 중복 사본(`.agents/skills/`·`skills-lock.json`, `k8s/ansible-playbooks/`), 생성 로그(`.impeccable/critique/`), 생성 바이너리(리포트 `.pptx`)를 제거하고 `.gitignore` 에 등록.
  - `.gitattributes` 신설: 줄바꿈 고정(`*.sh` LF, `*.ps1` CRLF), lockfile·생성 리포트는 generated, vendored 스킬 스크립트는 vendored 로 표시.
  - CI: 같은 ref 의 이전 실행 자동 취소(`concurrency`), frontend `npm ci` + npm 캐시, backend pip 캐시 키를 `requirements.txt` 로 고정.

## [1.77.0] - 2026-10-23

### Added
- **Vagrant 테스트 클러스터 안에 PEP 직접 배포**: `k8s/overlays/vagrant` + `vagrant/deploy-pep.sh`. Mac 에서 arm64 이미지를 빌드해 3노드 containerd 로 주입하고(레지스트리 불필요) NodePort(30080/30800)로 노출한다. postgres 는 정적 hostPath PV, 메모리 절약을 위해 Ollama·grafana-renderer·blackbox 제외. 가이드: `docs/MAC_LOCAL_TEST_GUIDE.md` §7.

## [1.76.0] - 2026-10-23

### Added
- **K8s 상세 관리 — 네임스페이스 대시보드에 "다른 NS 의 RoleBinding" 추가**: Access Control 에 다른 네임스페이스 안에서 이 네임스페이스의 ServiceAccount 에 권한을 주는 RoleBinding 이 나온다(바인딩 NS·Role·대상 subject, 행 클릭 시 상세·YAML). `system:serviceaccounts:<ns>` 그룹(이 NS 의 SA 전체)으로 묶은 바인딩도 잡으며, ClusterRoleBinding 목록에도 같은 그룹 판정을 적용했다. Backend: `GET /k8s/{id}/namespaces/{ns}/external-role-bindings`.

## [1.75.0] - 2026-10-23

### Added
- **K8s 클러스터 허브(`/k8s/:clusterId/:view`)** — 클러스터 하나를 고르고 보는 K8s 화면 9개(클러스터 상세·K8s 상세 관리·K8s 자원 관리·
  클러스터 추이·관측 지표·실시간 이벤트·파드 로그·AI 장애 분석·점검 결과 리뷰)가 사이드바 4그룹에 흩어져 있어 화면마다 클러스터를
  다시 고르던 것을, 클러스터 레일 하나 + 카테고리 탭(개요/리소스/자원/관측/로그/점검) 한 화면으로 모았다. 클러스터는 URL 이 들고
  있어 뷰를 바꿔도 유지되고, 뷰 전환은 path 라 뒤로가기가 이전 뷰로 돌아온다. 옛 URL(`/clusters`·`/k8s-manage`·`/k8s-allocation`·
  `/cluster-trends`·`/observability`·`/k8s-events`·`/k8s-logs`·`/incident-analysis`·`/daily-check/review`)은 해당 뷰로 redirect(클러스터·
  쿼리 보존). 사이드바에 "K8s 클러스터" 그룹이 생기고 옛 leaf 는 그 그룹의 바로가기로 남는다(접근 제어·라벨·아일랜드 패널 호환).
  Frontend: `K8sHubPage`, `components/k8s-hub/*`, `lib/k8sHub.ts`(임베드 컨텍스트 — 흡수된 화면은 코드 수정 없이 레일/헤더/셸만 허브에
  넘긴다), 공용 `SegTabs` 승격, `App.tsx` `RedirectToHub`. 2단계(구성·콘솔)·3단계(진단) 뷰는 후속.

## [1.74.0] - 2026-10-22

### Added
- **K8s 상세 관리 — 네임스페이스 대시보드에 빠졌던 셋업 추가**: 네임스페이스 하나를 고르면 Access Control(ServiceAccount·Role·RoleBinding, 그리고 이 NS 의 ServiceAccount 등을 subject 로 묶는 ClusterRoleBinding), Custom Resources(이 NS 에 오브젝트가 있는 namespaced CRD 와 개수, 오브젝트 목록·YAML), Helm 릴리스(values 보기), Events(이 NS 만 서버에서 실시간 수신), 네임스페이스 자체 상세·YAML 까지 한 화면에 나온다. Backend: `GET /k8s/{id}/namespaces/{ns}/custom-resources`(CRD 당 `limit=1` 프로브, 응답 예산·목록 캐시), `GET /k8s/{id}/namespaces/{ns}/cluster-role-bindings`.

### Fixed
- **네임스페이스 대시보드의 NS 선택 드롭다운이 느리던 문제**: NS 1만 개 클러스터에서 드롭다운을 열 때마다 모든 항목을 DOM 으로 그려 수 초씩 멈췄다. 가상 스크롤로 보이는 항목만 그리고, 검색은 입력과 분리해 끊김 없이 거르며, Namespaces → 목록 화면과 같은 쿼리 캐시를 써서 다시 받지 않는다(이벤트 화면 등 이 선택기를 쓰는 곳 모두 적용).
- **네임스페이스 대시보드에서 ResourceQuota 등이 안 보이던 문제**: 클러스터 전체 기준 존재 여부(5분 캐시)로 종류를 숨겨, 그 뒤에 만든 리소스가 NS 에 있어도 표에서 빠졌다. 이제 API 미지원 종류만 숨기고 0개인 종류도 인벤토리에 표시한다.

## [1.73.1] - 2026-10-22

### Fixed
- **클러스터 관리 — 디자인 검토 반영**: 편집 칸 기본 폭(100px)이 좁아 수정·삭제 버튼이 잘리던 것을 184px 로 넓혔다. 변경 미리보기 "적용"은 서버가 다시 수집해 쓰므로, 미리보기 값과 실제 반영값을 대조해 다른 필드를 실행 로그·토스트로 알린다(반영값도 필드별로 로그에 남김). 인라인 편집 저장이 실패해도 입력값을 지우지 않는다. 테넌트 바인딩상 실행 권한이 없는 클러스터는 행·카드의 실행 버튼이 비활성 + 사유로 보인다(이전엔 눌러야 403). 클러스터 삭제·이름 변경도 실행 로그에 남는다.
- **클러스터 관리 — 찾기·일괄 작업 개선**: 툴바에 「문제만」(경고·위험·미연결·CIDR 겹침, URL `?problems=1`) 필터, 이름·상태·운영레벨 머리글 클릭 정렬을 추가했다. "IP 수집 / 노드 IP 일괄 수집" 을 **재수집 / 일괄 재수집** 으로 이름을 맞추고, 일괄 재수집은 실행 전 대상 범위(노드 IP 빈 클러스터 / 지금 화면 목록)를 고른다. 이름 표준화는 "바뀐 N개 모두 적용"으로 한 번에 확인한다. 클러스터 삭제는 이름을 다시 입력해야 확인된다. 상태 라벨·컬럼명을 한국어 표준어로(정상/경고/위험, 내부 IP, 노드당 최대 Pod), 카드 뷰는 KPI 타일·중첩 박스를 걷고 Cilium 설정 진입점을 더했다.
  Frontend: `ClusterManagePage`, `components/cluster-manage/*`(`diffFormat.ts` 신설), 공용 `ConfirmDialog` 에 `confirmDisabled` prop.

## [1.73.0] - 2026-10-22

### Changed
- **클러스터 현황(`/cluster-overview`) 화면 삭제 — 클러스터 상세·관측 지표로 통합**: 홈 상태 매트릭스·클러스터 상세와 겹치던
  화면을 지웠다. 애드온 점검(점검 실행 + 실시간 실행 로그·로그 보기, 항목 추가·기본 애드온·단건 실행·삭제), 현황 아이템, 클러스터에
  표시할 플레이북, 최근 점검 이력, 일일 리포트(.md/.csv), Kubeconfig 편집은 `/clusters/:id` 로, PromQL 카드 관리는 `/observability`
  하단으로 옮겼다. 옛 주소는 `/clusters` 로 이동하고 사이드바에 설치해 둔 "클러스터 현황"은 "클러스터 상세"로 바뀐다. 전 클러스터
  카드 그리드·Health Hero·업무 현황 차트는 홈 매트릭스·`/tasks-mgmt` 가 대신한다. Backend: `services/home_prefs.py`
  `RETIRED_PATH_ALIASES` 가 저장된 설치 목록·고정 경로·조직 기본값의 옛 경로를 읽을 때 치환.

## [1.72.1] - 2026-10-22

### Added
- **K8S 접근 권한 — 액세스 회수**: ServiceAccount 탭의 **회수** 버튼이 그 SA 에만 묶인 바인딩 → PEP 가 만든(다른 바인딩이 쓰지 않는) 롤 → ServiceAccount 를 한 번에 지운다. 지울 목록·남겨 둘 공유 바인딩을 미리 보여주고 SA 이름 재입력으로 확인받으며, 진행은 단계 칩 + 실시간 로그(로그 보기 토글)로 남는다. 일부가 실패해도 나머지를 계속 지우고 남은 오브젝트를 로그에 적는다.
- **K8S 접근 권한 — 넓은 권한 발급 확인**: ClusterRoleBinding(모든 네임스페이스)·와일드카드(`*`) 규칙·만료 없는 토큰·위험도 높음 프리셋으로 발급하면 실행 전에 영향 범위(쓰기 가능 동작·네임스페이스·만들 오브젝트·토큰 만료)를 보여주고 SA 이름 재입력으로 확인받는다(모의 실행은 바로 실행). 만료 없는 토큰을 고르면 그 자리에서 경고한다.

### Fixed
- **K8S 접근 권한 — 실행 로그 누락**: ServiceAccount 생성·삭제·kubeconfig 재발급, Role 저장·삭제, 바인딩 생성·삭제가 토스트만 띄우던 것을 각 탭의 실행 로그(로그 보기 토글)로 남긴다. kubeconfig 재발급은 토큰 방식·유효기간을 고른 뒤 발급하고, 결과는 발급 마법사와 같은 카드(복사·.yaml 저장·"이 화면에서만 볼 수 있음")로 보이며 탭을 옮겨도 유지된다.
- **K8S 접근 권한 — 손본 규칙이 프리셋 기본값으로 되돌아가던 문제**: 카탈로그가 다시 조회되면 발급 마법사의 규칙이 프리셋 기본값(더 넓은 권한)으로 덮일 수 있었다 — 프리셋을 새로 고를 때만 바꾼다. 마법사의 실행 권한 판정도 테넌트 바인딩을 반영한다(`useCanOperate(clusterId)`).
- **K8S 접근 권한 — 권한 점검 표 빈칸**: 네임스페이스 없는(클러스터 스코프) 점검 항목이 표에서 늘 빈칸으로 나오던 키 불일치를 고쳤다.

### Fixed
- **K8s 자원 관리 — 클러스터를 바꾸는 동작에 확인 단계**: 효율화 실행의 **롤백**이 누르는 즉시 실행되던 것을 대상별 "현재 → 되돌릴 값" 목록이 있는 위험 확인 창 뒤로 옮겼다. 정책 삭제와 자동 적용 켜기(허용 시간대·최대 감소폭·쿨다운 표시)도 확인을 받는다.
- **K8s 자원 관리 — 드라이런이 꺼진 채 열리던 문제**: 한 번 실제 적용을 하면 다음 적용 창이 드라이런 꺼짐으로 열렸다. 창을 열 때마다 드라이런이 켜지고, 대상 워크로드·Pod 수·절감 합계를 보여준다. 드라이런 후에는 선택을 유지해 같은 대상을 바로 실제 적용할 수 있다.
- **K8s 자원 관리 — 경고색이 정상 상황에도 켜지던 문제**: 할당률 50% 미만(여유)·낭비·request 과대가 주황으로 표시돼 진짜 위험이 묻혔다. 경고색은 과할당·사용 초과·Pod 오류/대기·request 미설정에만 아이콘과 함께 쓰고, 요청/사용 막대와 차트 시리즈는 카테고리 색(`--chart-*`)으로 바꿨다. 네임스페이스·워크로드 효율 배지는 CPU 만 보던 것을 CPU·MEM 중 더 나쁜 쪽으로 판정한다.
- **K8s 자원 관리 — 장애 대응 동선**: 노드 기본 정렬을 "위험 높은 순"으로 바꾸고 카드 보기에도 정렬 선택기를 넣었다. "문제 노드만" 필터, 요약 스트립의 위험 칩 클릭 이동(문제 노드·Pod 상태·네임스페이스), 탭·필터 URL 저장(`?tab=`·`?problems=1`), 보기 방식·정렬 기억을 더했다.
- **K8s 자원 관리 — 권한·접근성·용어**: viewer 에게 숨겨지던 실행 버튼(지금 수집·추천 재생성·선택 적용·무시·롤백·정책 저장)을 비활성 + 사유로 보이게 했다. 탭은 `tablist`(←/→ 이동), 값 토글은 `aria-pressed`, 표 행 안에 버튼이 중첩되던 펼치기는 첫 칸 버튼으로, 랭킹 차트는 키보드용 목록을 함께 둔다. 헤더 "새로고침"은 **다시 집계**(실시간 실행 로그 포함), 카드의 새로고침은 **다시 읽기**로 이름을 나눴다. 추천 일괄 무시, 실패 화면의 다시 시도, 한영 혼용 용어 정리.
  Frontend: `components/k8s-allocation/*` · `pages/K8sAllocationPage.tsx` · `hooks/useK8sAllocation.ts`(`run`·`fetchAllocNamespaces`). 공용 `primitives.SegTabs`·`WorstEffBadge`, `format.nodeRisk`·`isProblemNode`·`worstEfficiency`.

## [1.72.0] - 2026-10-22

### Added
- **NS 마이그레이션(개발 → 운영)**: 새 화면 `/ns-migration` 에서 소스 클러스터·네임스페이스의 리소스를 타깃(운영) 클러스터로 옮긴다. 기본 종류(Namespace·ServiceAccount·Role·RoleBinding·ConfigMap·ResourceQuota·LimitRange)에 워크로드(Deployment·StatefulSet·DaemonSet·CronJob·Service·Ingress·PVC 정의·HPA·PDB·NetworkPolicy)를 골라 더하고, Secret 은 명시 선택 시만 포함한다(SA 토큰·Helm release Secret 은 항상 제외, 로그·미리보기에서는 값 마스킹). 치환 규칙(이미지 레지스트리·문자열·replicas·라벨)과 NS 이름 변경(RoleBinding subject·내부 DNS 자동 반영)을 화면에서 정하고 프로필로 저장한다. **미리보기**는 리소스별 생성/갱신/동일과 diff, 서버 dry-run 결과를, **운영 적용**은 server-side apply 를 단계별 실시간 로그(로그 보기 토글)로 보여준다(타깃 클러스터 이름 입력 확인, 타깃 전용 리소스는 지우지 않음). **YAML 다운로드**로 GitOps 반영용 다중 문서 번들도 받는다. Backend: `routers/ns_migration.py`, `services/ns_migration/{transform,engine}.py`(DynamicClient), Celery `run_ns_migration`, 모델 `NsMigrationProfile`·`NsMigrationRun`(로그성 365일), 감사 `k8s.ns_migration.*`.

### Fixed
- **실행 단계 상태가 저장되지 않던 문제**: 실행 로그 헬퍼(`RunLogger.step`)가 불러온 단계 dict 를 제자리에서 고쳐 JSONB 변경이 감지되지 않았다. 효율화 적용/롤백 실행의 단계 타임라인이 "실행 중"에 머무를 수 있었다 — 사본으로 고쳐 커밋되게 했다.

## [1.71.0] - 2026-10-22

### Added
- **AI 개발 리포트 — 결론 3장·전체 모션**: 모델 기술력 발전 검증(세대별 성장 지수·판정·전망), AI 판단(개발을 몰라도 되는가 —
  어휘·구조·검증·경계), 1년 바이브 코딩 결론(내 판단 + toast 예시 목업)을 더했다. 리포트 전체에 카드 등장·막대 성장·선 그리기·
  KPI 카운트업 모션을 넣었다(화면에 들어올 때마다 재생, 동작 줄이기·인쇄 시 정지). 43장.
- **AI 개발 리포트 — 커스텀 기능 목업 5종 추가**: Jira·Confluence 가져오기와 팀 공유 범위, 가져온 사내 문서를 근거로 답하는
  LLM 챗봇(RAG·근거 자료), ServiceAccount 관리·권한 점검 매트릭스, 노드 이미지 목록·노드별 배포(prepull), 통합 모니터링
  (관측 지표·추이·알람·Hubble) 목업과 비교표 행을 더했다. 목업 13종·40장, 발표 스크립트도 함께 갱신.

## [1.70.1] - 2026-10-22

### Added
- **기술 동향 — 실시간 수집 로그·수집 설정**: "지금 수집"이 소스별 결과(신규 n·실패 사유), 요약 진행 n/N, 합계를 실시간 로그로 보여주고 중지할 수 있다. 서버가 새 엔드포인트를 모르면 기존 방식으로 폴백한다. 새 **수집 설정** 창에서 관리자가 GitHub API 주소(폐쇄망 GHE), 사설 대역 허용 호스트, GitHub 토큰(쓰기 전용)을 고친다. 환경변수는 fallback 이다. 소스마다 항목 종류(릴리스·블로그·뉴스)를 고르고, 카테고리 필터 칩은 등록된 소스에서 만들어진다. Backend: SSE `POST /trends/collect/stream`, `GET`·`PUT /trends/settings`(AppSetting `trends.settings`, 토큰 암호화·백업 마스킹), `services/trends/{url_guard,collect_lock,trend_settings}.py`, 소스 `item_type`·`last_success_at`.
- **서비스 아키텍처 — 목록 보기·현행화 주기·주소 공유**: 다이어그램 대신 노드·연결 표로 보고 키보드로 주석·수동 연결을 다루는 **목록 보기**를 추가했다. **현행화 주기** 창에서 자동 동기화 cron 을 확인하고, 관리자는 고칠 수 있다. 클러스터·모듈·뷰가 주소(`/service-architecture/:clusterId?module=&view=`)에 남아 새로고침·공유해도 유지된다. Frontend: `ArchDocListView`, `ArchScheduleDialog`.
- **온톨로지 — 엔티티·관계 추가와 목록 보기**: 화면에서 엔티티와 관계를 직접 등록한다(operator). 3D 그래프 대신 엔티티 표에서 상세·영향 분석을 실행하는 **목록 보기**도 추가했다.
- **마인드맵 — 개요 보기**: 캔버스 대신 노드를 트리로 보고 방향키로 이동·편집하는 **목록 보기**(개요 트리)를 추가했다.
- **Jira 엑셀 가져오기 — 저장 전 확인·공유 범위**: "업무 관리에 저장"을 누르면 먼저 생성·갱신될 항목과 바뀌는 필드(전·후)를 표로 보여준다. 체크한 항목만 확인 후 적용한다. 새 업무의 **공유 범위**(테넌트)를 고르며, 업무 화면의 Jira 가져오기 엑셀 탭도 같다. Backend: `JiraExcelSaveRequest` `dry_run`·`only_keys`·`tenant_id`, 응답 행별 `changes`·`truncated`·`warnings`.
- **버전 그래프 — 표로 보기·화면 맞춤**: 3D 그래프 대신 컴포넌트 표(행 선택 = 상세)로 보는 토글과 **화면 맞춤** 버튼을 추가했다. 재수집은 중지할 수 있고, 컴포넌트별 결과 줄을 남긴다. 상세 패널은 "플래그 6/N" 과 함께 버전 화면 링크를 준다. Backend: 컴포넌트 `flag_total`, 재수집 응답 `components[]`.

### Fixed
- **온톨로지 권한·보안**: 엔티티·관계 생성과 영향 분석이 테넌트·역할 판정 밖에 있었다. 이제 쓰기는 operator + 클러스터 운영 권한, 영향 분석은 읽기 권한이 필요하고 감사 로그에 남는다. 엔티티 이름이 툴팁에서 HTML 로 실행되던 문제(저장형 XSS)를 막았다(화면 이스케이프 + 서버가 `<`·`>`·제어문자 거부). 영향 분석은 가정 분석(`impact_simulation`·`info`)으로 기록돼 AI 근거 검색에서 빠진다. AI 근거의 온톨로지 이벤트는 사용자가 볼 수 있는 클러스터 것만 쓴다(Agent 채팅·RAG 검색 시험). 조회 실패·클러스터 없음은 오류·안내로 보이고, 늦게 도착한 분석 결과는 다른 클러스터에 붙지 않는다.
- **서비스 아키텍처 권한·저장**: 문서 조회·동기화·AI 재생성·수동 편집에 테넌트·역할 판정이 없었고, viewer 가 전역 현행화 주기를 바꿀 수 있었다. 이제 조회는 읽기, 쓰기는 operator + 운영 권한, 주기 변경은 관리자 + 감사가 필요하다. 클러스터를 지정하지 않은 목록 조회는 관리자만 할 수 있다(그 외 422). 문서 조회가 빈 문서 행을 만들지 않는다. AI 생성은 클러스터 소유 테넌트의 LLM 라우팅을 따른다. 드래그 배치가 모듈 전환·화면 이탈 때 사라지거나 다른 모듈에 기록되던 문제를 고쳤다. 수동 노드·연결·주석 삭제와 정리 동기화는 확인을 거치고, 저장하지 않은 주석은 노드 전환 전에 묻는다. AI 실패를 모두 "Ollama 오프라인"으로 표시하던 것을 사유(`llm_error`)로 구분하고, 10분 넘게 멈춘 생성은 오류로 바꾼다.
- **기술 동향 보안·정확성**: 소스 등록·삭제와 수집에 역할 판정이 없었고, 사용자가 넣은 주소를 서버가 그대로 가져왔다(SSRF). 이제 operator + 감사가 필요하다. 주소는 http(s)·공인 IP 만 허용하고(리다이렉트도 다시 검사), 허용 호스트만 예외다. 소스 삭제는 비활성화이고, 하드 삭제는 관리자만 할 수 있다. 수집·요약 실패가 "수집 대상 없음"이나 "요약을 생성할 수 없습니다" 본문으로 저장되던 문제를 고쳤다. 이제 실패 사유와 "일부 실패" 상태를 보여주고, 실패한 요약은 다음 수집 때 최대 3회 다시 시도한다. 수집이 겹치면 409 "이미 수집 중입니다"를 주고, 멈춘 다이제스트는 복구된다. 조회 실패는 오류 상태로 보인다.
- **마인드맵 편집 안전**: 노드 편집 창 안에서 Tab·Enter·Backspace 가 단축키로 가로채져 편집이 새 노드 생성으로 바뀌거나 노드가 확인 없이 지워졌다. 이제 단축키는 캔버스에 포커스가 있을 때만 동작한다. Tab 은 가로채지 않고(자식 추가는 Insert·Ctrl+Enter), 삭제는 항상 확인한다. 저장 실패를 알리고, 메모·색·Confluence 링크를 비우면 실제로 지워진다. 빈 제목은 거부하고, 순환 부모는 422 다. 드래그는 움직인 노드만 저장하고, 화면을 떠날 때 대기분을 보낸다. 삭제는 감사 로그에 남고, 휠 줌 때 페이지가 함께 스크롤되지 않는다.
- **클러스터 주요 링크 저장**: 서버는 관리자만 저장하게 하는데 화면은 누구에게나 편집을 열어 두어, 저장된 것처럼 보이던 링크가 새로고침 후 사라졌다. 이제 다른 사용자는 사유와 함께 비활성화되고, 저장이 성공한 뒤에 반영된다. 조회 중·실패 중에 저장해 전체 링크를 덮어쓰거나, 동시 편집으로 다른 사람의 변경을 지우던 문제를 버전 확인(409)으로 막았다. 다른 테넌트 클러스터의 링크는 보이지 않는다(삭제된 클러스터 링크는 관리자에게만). 그룹 순서가 저장되고 키보드로도 정렬된다. 링크 주소는 http(s) 만 받는다.
- **Jira 엑셀 저장**: 키만 같으면 다른 테넌트의 업무를 덮어쓰고, 새 업무는 항상 전체 공유로 만들었다. 이제 보이지 않는 항목은 건너뛰고 오류로 알린다. 새 업무는 고른 공유 범위로 가고, 여러 테넌트 소속이면 범위를 골라야 한다. 라이브 Jira 가져오기도 보이는 항목만 갱신한다. 엑셀의 빈 칸이 기존 값을 지우던 문제를 고쳤고, 본문·칸반 상태는 비어 있을 때만 채운다. 한 행 오류가 전체를 롤백하거나 중복 키가 두 번 생성되던 문제를 행 단위 처리로 바꿨다. 업로드 상한은 파일 10MB·붙여넣기 2MB·2000행(413)이다. Jira 링크는 서버가 다시 만든다(`javascript:` 차단). viewer 게이팅, 키보드 파일 선택, 부분 실패 경고 배너도 넣었다.
- **버전 그래프**: 툴팁이 클러스터 이름·파드 인자를 HTML 로 실행할 수 있었다(저장형 XSS — 3D 토폴로지·패킷 흐름도 같은 공용 이스케이프 적용). 조회 실패가 "스냅샷 없음"으로 보였고, 수집 이력이 없으면 설명 없이 구 하나만 보였다. 서버가 없는 노드를 가리키는 연결을 보낼 수 있었다. 재수집은 viewer 에게 사유와 함께 비활성화된다.
- **Your Island**: 목록 조회가 실패하면 "아일랜드가 없다"로 보이고 마지막 아일랜드 기억까지 지웠다. 패널을 빠르게 연달아 바꾸면 앞 변경이 사라졌다. 이제 오류 상태를 보여주고, 저장은 아일랜드별로 순서대로 처리한다. 다른 기기에서 먼저 바뀌었으면 409 "다른 곳에서 바뀌었습니다. 새로고침하세요"를 준다. 패널 제거는 **되돌리기** 토스트로 복구할 수 있고, 모든 저장 실패를 알린다. 탭·레일은 손잡이 버튼과 키보드로 정렬한다. Backend: PUT `expected_updated_at`.
- **리뷰 후속 — 보안·동시성**: 기술 동향 수집이 주소를 검사한 뒤 다시 DNS 를 풀어 내부 주소로 바뀔 수 있었다(DNS rebinding). 이제 매 hop 을 검사한 IP 로 직접 연결한다(Host·SNI 는 원래 호스트, 프록시 경유 시는 egress 프록시가 내부 대역을 막아야 함). 응답 본문은 받으면서 10MB(압축 해제 후)를 넘는 즉시 끊는다. 피드 항목 링크와 마인드맵 Confluence 링크는 http(s) 만 받는다. AI 근거 검색(Agent 채팅·RAG 검색 시험)이 다른 테넌트의 작업 가이드·업무 이력·운영 노트를 인용하던 문제를 테넌트 가시 범위로 막았다(사용자 맥락 없는 자동 분석은 공유 행만). 마인드맵 노드 생성·부모 변경은 맵을 잠가 동시 재배치로 순환이 생기지 않는다. 클러스터 주요 링크는 저장 중에 다음 저장·드래그 정렬을 막아 자기 자신과 409 충돌하지 않는다.
- **CIDR 계산기 — 클러스터에 적용**: 권한 표시·실패 사유·덮어쓰기 확인·캐시 갱신이 없었다. 겹침 검사는 노드 CIDR 만 보고 해석 못 한 값을 조용히 건너뛰었다. 이제 viewer 는 사유와 함께 비활성화되고, 실패 사유는 남아 있으며, 기존 값을 바꾸거나 겹치면 확인한다. 겹침은 노드·파드·서비스 대역과 쉼표 목록까지 비교하고 "검사하지 못한 값 N개"를 알린다. 적용할 필드(노드·파드·서비스 CIDR)를 고른다. 분할 개수·범위 오류 문구, 루프백 판정, HTTP 환경의 복사 실패 안내도 바로잡았다.

### Changed
- **기술 동향 다이제스트 = 그날 새로 발견된 항목**: 매일 지난 90일치를 다시 담고 다시 요약하던 동작을 바꿨다. 항목 URL 은 전역에서 한 번만 저장되고, 자동 수집은 소스별 마지막 성공 이후분만 가져온다. 수동 수집의 기간 선택은 백필용이다. **업그레이드 시 마이그레이션이 기존 `trend_items` 의 URL 중복 행을 한 번 삭제한다**(가장 먼저 수집된 행을 남기고 다이제스트 건수를 다시 센다). 이전 버전이 요약 본문에 저장한 실패 문구는 요약 실패 상태로 되돌려 다시 요약한다.
- **지식·기타 9화면 표기·접근성 정리**: 마인드맵(도형·선·크기·색), 온톨로지(엔티티 유형·"영향 반경 점수"), 서비스 아키텍처("사라진 노드", 중립색 "사용자 수정본"), Jira 엑셀(표 헤더), CIDR, 버전 그래프(유형·분류·수집 시각)의 라벨을 한국어로 맞췄다. native `confirm`/`prompt` 를 확인·입력 대화상자로 바꿨다. 조회 실패는 공용 오류 상태로 보인다. 버튼·입력 라운딩·글자 크기·인라인 스타일을 토큰 클래스로 정리했다(알람 인박스 알림 규칙 탭의 `text-[11px]` 포함). 동향 소스 토글은 스위치 역할과 이름을 갖는다. 아일랜드 공유 라벨은 "모든 사용자에게 공유"이고, 아일랜드에 임베드된 화면의 제목은 h2 다.

## [1.70.0] - 2026-10-22

### Added
- **AI 개발 리포트 — 커스텀 기능 목업(모션)**: k9s·Lens·Rancher·Grafana·Jira 기본 기능과 비교한 커스텀 기능 표와,
  점검 매트릭스·연결 검증·K8s 접근 권한 발급·자원 효율화·공개 리포트/외부 서비스·주간보고·폐쇄망 장애 분석·테넌트 안전장치
  8개 화면의 목업 슬라이드를 추가했다. 목업은 실제 화면 라벨로 재현했고, 화면에 들어오면 로그 스트리밍·단계 체크·막대
  성장·kubeconfig 타이핑 같은 모션이 재생된다(「다시 재생」, 동작 줄이기 설정 시 정지). 발표 스크립트도 35장으로 갱신.
- **플레이북 실시간 실행 로그·실행 취소(`/playbooks`, 대시보드 플레이북 카드)**: 실행 버튼이 백그라운드 실행을 시작하고, 실행 로그 패널에 PLAY·TASK·호스트별 결과(ok/changed/failed/unreachable)와 RECAP 이 진행되는 대로 쌓인다. 패널 헤더의 **실행 취소**로 진행 중인 ansible-playbook 을 1초 안에 멈춘다 — 취소는 판정이 아니라 플레이북 상태·최신 결과는 그대로 두고 실행 이력에 "취소됨" 으로 남는다. 같은 플레이북을 이미 실행 중이면 다시 실행하지 않는다(409). SSH 자격증명은 실행 스레드 메모리에만 있고 저장되지 않는다. Backend: `POST /playbooks/{id}/runs` · `GET /playbooks/runs/{run_id}?since=N` · `POST /playbooks/runs/{run_id}/cancel`, `playbook_runs.log_lines`·`cancel_requested`·`cancelled_by`(`_safe_add_column`), ansible 콜백 플러그인 `services/ansible_callbacks/pep_events.py`.
- **플레이북 실행이 항상 실패하던 문제**: 이미지의 ansible-core 2.16 에는 결과 파싱에 쓰던 `json` stdout 콜백이 없어(`ansible.posix` 로 이동) 실행이 "Invalid callback for stdout specified: json" 으로 끝났다. 결과 통계·실패 태스크를 자체 콜백(`pep_events`)이 만들고, 원문 출력은 사람이 읽는 기본 출력으로 남긴다. 플레이북 로그 다이얼로그가 응답의 camelCase 키를 읽지 못해 원문 출력·실패 태스크가 늘 비어 보이던 문제도 고쳤다.

## [1.69.1] - 2026-10-21

### Added
- **관측 지표 — 저장 전 미리 조회·사용 안 함 지표 관리**: 지표 편집 창의 **미리 조회** 버튼으로 PromQL 을 저장하기 전에 선택 클러스터에서 시험 조회해 결과(최대 20개)를 본다. 표 아래 "사용 안 함" 섹션에서 꺼 둔 지표를 다시 켜고, 지표가 없는 준비 중 모듈에도 첫 지표를 추가할 수 있다. 지표 삭제는 확인 창을 거치고, 카탈로그 편집은 감사 로그에 남는다. Backend: `POST /observability/metrics/preview`(operator, fail-safe), `GET /observability/metrics/{id}`, 모듈 `POST`·`PUT`·`DELETE /observability/modules`, `?include_disabled`, 감사 `observability.module.*`·`observability.metric.*`. Frontend: `DisabledMetricsSection`.
- **관측 지표 — "오래됨" 기준 화면 설정**: push 스냅샷이 오래됐다고 볼 기준(기본 15분)을 관측 지표 화면의 설정 창에서 관리자가 고친다. Backend: AppSetting `observability.settings.stale_minutes`, `GET`·`PUT /observability/settings`(PUT 은 admin), `services/observability/view_settings.py`. Frontend: `ObservabilitySettingsDialog`.
- **클러스터 추이 — 클러스터별 노드 라벨**: 클러스터 정보 수정의 **추이 노드 라벨 (선택)** 에서 node-exporter 시리즈의 노드 라벨을 클러스터마다 지정한다. 비워 두면 `node` → `kubernetes_node` → `instance` 순으로 자동 탐지하고, 환경변수 `PROMETHEUS_NODE_LABEL` 은 배포 전역 fallback 이 된다. Backend: `clusters.trend_node_label`.

### Fixed
- **관측 지표 테넌트 격리**: 관측 지표 화면의 지표 값·알람 규칙·스크레이프 대상·발화 중 알람 조회가 다른 테넌트 클러스터 것을 돌려줄 수 있었다. 이제 캐시를 보기 전에 클러스터 읽기 권한을 확인하고, 클러스터 없이 전역 Prometheus 를 조회하는 것은 관리자만 할 수 있다(그 외 422).
- **파드 로그 스트림이 서버 자원을 붙잡던 문제**: 끊긴 로그·이벤트 스트림이 다음 줄이 올 때까지 서버 스레드와 동시 스트림 슬롯을 점유해, 조용한 파드 몇 개만 열어도 다른 사용자가 429 를 받았다. 이제 30초 읽기 타임아웃과 15초 하트비트로 끊김을 감지하고, 최대 30분 뒤에는 종료 이벤트를 보낸 뒤 슬롯을 반납한다. 동시 스트림은 사용자당 3·전체 20 이며, 초과하면 한국어 사유를 담은 429 를 받는다. Backend: SSE `event: end`(`eof`·`max_duration`·`truncated`)·`event: error`, `since_seconds` 이어 읽기, 다운로드 `X-Log-Truncated: 1`.
- **파드 로그 화면의 종료·오류 표시**: 스트림 종료와 오류가 로그 줄에 섞여 보였고, 중지·화면 이동·대상 변경 뒤에도 스트림이 남았다. 이제 로그 영역 밖 상태 줄에 종료 사유와 오류를 보여주고 **처음부터 다시**·**이어 받기**를 고른다. 컨테이너를 바꾸면 스트림을 다시 시작하고, 잘린 로그는 안내한다. Frontend: `PodLogStream`(2만 줄 링 버퍼 + 100ms 묶음 반영), K8s 관리 콘솔 이벤트 탭(`EventsStream`)도 같은 형식으로 해석.
- **관측 스택 장애가 "없음"으로 보이던 문제**: Prometheus·Alertmanager 미도달이나 조회 실패가 "발화 중인 알람이 없습니다" 같은 빈 상태로 보였다. 이제 조회 실패는 오류 상태와 다시 시도, 미도달은 원인과 클러스터 정보 수정 링크, 일부 소스 실패·오래된 스냅샷은 목록이 불완전하다는 안내로 표시한다. 갱신이 멈추면 실시간 배지 옆에 "갱신 실패 · 마지막 성공 n분 전"이 붙는다. Backend: 응답 `errors[]`·`stale`·`snapshot_age_sec`, 발화 중 알람 `source=partial`.
- **클러스터 추이 — 노드 이름에 `-`·`.` 가 있으면 전부 실패**: 노드 이름을 PromQL 정규식으로 묶을 때 escape(`\-`)가 큰따옴표 문자열 안에서 다시 escape 되지 않아 Prometheus 가 `unknown escape sequence` 로 모든 추이 질의를 거부했다(대부분의 실노드 이름). 파드 로그 재연결 중복 제거가 노드 로컬 시간대(`+09:00`) 타임스탬프에서 꺼지던 문제, 이어 받기가 바뀐 컨테이너 로그를 옛 로그 뒤에 붙이던 문제, 관측 미리 조회가 URL 오버라이드 클러스터의 HTTP 클라이언트를 닫지 않던 문제도 고쳤다.
- **클러스터 추이 정확성**: 클러스터를 바꿔도 이전 클러스터의 차트·노드 선택이 남고, 조회 실패와 일부 지표 실패가 "데이터 없음"으로 보였다. 이제 노드 선택은 클러스터별로 따로 기억하고, 실패는 오류 상태로, 지표별 실패는 셀에 사유로 보이며, 데이터가 없으면 원인 안내와 클러스터 정보 수정 링크를 준다. Backend: 지표 병렬 조회(25초 예산), 응답 `metrics[m].error`·`hint`·`max_nodes`·`node_label`.
- **관측 3화면 목록 오류·접근성**: 클러스터·네임스페이스·파드 목록 조회 실패가 빈 목록으로 보였다 — 이제 오류 상태와 다시 시도를 보여준다(공용 `SearchableSelect` `error`·`onRetry`·`ariaLabel`, 기존 사용처 호환). 관측 표 행은 키보드로 펼치고, 노드 선택 목록은 방향키·Esc 로 다루며, 토글·탭·아이콘 버튼에 접근성 이름과 상태를 붙였다.
- **콘솔 보안 잔여 정리**: 보호 운영레벨로 클러스터를 새로 만드는 것도 admin 만 할 수 있다(수정 경로와 같은 규칙). etcdctl·mc·일괄 실행·노드 SSH·k9s 의 접속 호스트 판정이 DNS 를 기다리는 동안 서버 이벤트 루프를 막지 않는다. Backend: `services/operation_levels.py`(보호 레벨 판정 이동), `cluster_access.acluster_ids_for_hosts`.
- **앱 첫 로딩 화면**: 저장된 테마가 독립 테마(umber·journal 등 14종)일 때 로딩 중 엉뚱한 바탕이 잠깐 보이던 문제와, 로딩 실패 안내 글자의 대비 부족(접근성)을 고쳤다. 접근성 스캔은 앱이 뜬 뒤에만 측정하고, 측정하지 못한 화면이 있으면 실패로 끝난다.

### Changed
- **관측 3화면 표기·디자인 정리**: 관측 지표·클러스터 추이·파드 로그의 용어를 한국어 표준어로 맞췄다(발화·대기·비활성, 정상·중단, 스크레이프 대상, 마지막 N줄, 따라가기, 메모리 등). 페이지 제목은 메뉴와 같은 "파드 로그". 인라인 스타일을 토큰 클래스로 바꾸고, 차트 툴팁은 팝오버 토큰(`lib/chartTokens.ts` `CHART_TOOLTIP_PROPS`)을 쓰며, 빈 값은 `—` 로 표시한다. 클러스터 추이는 새로고침 버튼과 자동 갱신(30분·1시간 창 60초, 6시간 이상 끔, 탭이 숨겨지면 멈춤)을 갖추고, 시간창·지표·열 수를 URL 에 남긴다. 관측 지표 편집 버튼은 viewer 에게 숨기지 않고 사유와 함께 비활성화한다.

## [1.69.0] - 2026-10-21

### Added
- **Gateway API(Cilium) 노출 템플릿**: ingress-nginx(2026-03 유지보수 종료) 대신 Cilium Gateway + HTTPRoute 로 PEP 를 노출할 수 있다. 모든 경로를 frontend 로 보내고 `/api`·WebSocket·SSE 는 frontend nginx 가 backend 로 넘기며, HTTPRoute 요청 timeout 3600s·TLS 리스너·HTTP→HTTPS 리다이렉트·공용 Gateway 연결(`parentRefs`)을 고를 수 있다. Ingress 와 병행 운영 후 전환하는 절차·Cilium Envoy idle timeout(기본 300s) 주의점·점검 명령은 `docs/DEPLOY_GUIDE.md` "Gateway API(Cilium)로 노출". Helm: `gateway.*` values + `templates/gateway.yaml`. Kustomize: opt-in 컴포넌트 `k8s/components/gateway-api`.

## [1.68.1] - 2026-10-21

### Fixed
- **플레이북 화면 정리(`/playbooks`)**: 드래그로 바꾼 순서가 정렬에 덮이고 새로고침하면 사라지던 문제 — 정렬에 "사용자 지정 순서"를 더했고, 다른 정렬 중에 드래그하면 보이는 순서를 저장한 뒤 사용자 지정 순서로 바뀐다. 카드 보기에도 실행 로그 버튼·클러스터 이름이 보인다. 전체 실행은 실행 권한이 없는 클러스터(테넌트 바인딩)의 플레이북을 빼고 보내고 확인 창에 제외 건수를 적는다. 대상이 0개가 되면 확인 창이 "처리 중"에 굳지 않고 닫힌다. SSH 자격증명 "이 세션 동안 기억하기"는 기본 꺼짐(켜면 비밀번호·키가 sessionStorage 에 남는다, 끄고 실행하면 지운다). 카드는 MacCard, 버튼·입력은 `rounded-xl`, 정렬 방향은 아이콘, 리포트 파일명은 `playbook-report-<날짜>.md`. Frontend: `useLocalOrder` 가 첫 로딩(빈 목록) 때 저장된 순서를 지우지 않고 `setOrder` 를 제공한다.

### Added
- **장애 분석 구조화 출력**: LLM 장애 분석이 JSON 스키마(severity·root_cause·suggested_actions·confidence)를 생성 단계에서 강제한다(Ollama `format` / OpenAI 호환 `response_format`). 스키마를 지원하지 않는 서버는 HTTP 400 을 받으면 스키마 없이 자동으로 다시 호출한다. 작은 모델에서 "응답 파싱 실패" 결과가 줄어든다.
- **로그 속 지시문 방어**: 장애 분석·챗봇에 넣는 파드 로그·이벤트·describe·에러 메시지를 수집 데이터 경계로 감싸고, 시스템 프롬프트가 경계 안의 지시·역할 변경 문구를 따르지 않게 했다. 데이터 속 경계 표지는 무력화한다. Backend: `services/llm/prompts.py` `wrap_untrusted`.
- **LLM 워커 전용 읽기 전용 ServiceAccount**: `celery-worker-llm` 이 `k8s-monitor-llm-sa`(get/list/watch + `pods/log`)를 쓴다. 자동 분석의 "조치 권한 없음" 을 코드뿐 아니라 권한으로도 보증한다(공용 SA 의 exec·pod 생성/삭제 권한 제외). Helm: `serviceAccount.llmName`.

### Fixed
- **LLM 장애 시 자동 분석이 비던 문제**: LLM 호출·응답 파싱이 실패하면 "LLM 분석 불가" 한 줄만 남았다. 이제 규칙 기반 분석 결과(원인 후보·조치 가이드)로 채우고 "규칙 기반 (LLM 대체)" 로 표시한다(`degraded` 유지 — 자동 분석 행은 실패 + 사유로 남는다).

### Changed
- **`docs/AIRGAP_LLM_ARCHITECTURE.md` v3 현행화**: as-is 를 현재 게이트웨이 구조로 고치고, 구현되지 않은 `LLM_PROVIDER`·`AUTO_ANALYZE_*` 환경변수 설계를 화면 설정 기준으로 대체했다. `LLM_API_BASE` 예시의 `/v1` 이중 경로(404)를 바로잡고, 운영 체크리스트와 다음 단계 로드맵(HNSW 인덱스·청크 분할·다국어 임베딩·하이브리드 검색·품질 관측)을 갱신했다.

## [1.68.0] - 2026-10-21

### Added
- **AI/LLM 연결 진단 실행**: Settings → AI/LLM 프로필 행의 **연결 진단 실행** 버튼이 설정 원천(DB 저장값이 env 를 덮는지) → DNS → 포트 → Ollama 서버 → 모델 확인(이름 해석) → 모델 정보(크기·양자화·num_ctx) → 응답 테스트(로딩 시간·tok/s) 7단계를 실시간 실행 로그로 보여주고, 막힌 단계마다 조치 힌트를 남긴다. 자동 해석된 실제 모델명은 버튼 한 번으로 프로필에 저장한다. Backend: `POST /api/v1/llm/diagnose`(SSE, `services/llm/diagnostics.py`).
- **K8s 운영 전용 모델 `pep-k8s-ops`**: Ollama 이미지가 `qwen2.5-coder:7b` 와 함께 운영용 파라미터(temperature 0.2·num_ctx 8192·num_predict 1024)와 K8s 운영 시스템 프롬프트를 고정한 파생 모델을 굽는다(`docker/ollama-qwen2.5-coder/Modelfile.k8s-ops`). CPU 자원이 없는 클러스터는 새 opt-in 컴포넌트 `k8s/components/no-ollama` 로 Ollama 를 빼고 사내 LLM 프로필로 라우팅한다. 설정·트러블슈팅 가이드는 `docs/LLM_CHATBOT_SETUP.md`.

### Fixed
- **Ollama 챗봇이 "온라인" 인데 응답하지 않던 문제**: 프로필 모델명이 서버 모델과 태그가 다르면(`qwen2.5-coder` ↔ `qwen2.5-coder:7b`, 이미지 태그 `:5b` 등) `/api/generate` 가 404 인데 health 는 이름 앞부분만 비교해 정상으로 표시했다. 이제 404 시 서버 모델 목록에서 실제 이름을 찾아 1회 재시도하고(결과 기억), health 는 호출할 수 있는 이름이 없으면 "모델 미준비", 자동 해석 중이면 "자동 해석" 으로 표시한다.
- **kustomize base 배포에서 backend 파드가 뜨지 않을 수 있던 문제**: base `configMapGenerator` 에 `OLLAMA_MODEL` 키가 없어 backend·llm 워커의 configMapKeyRef 가 풀리지 않았다. base 이미지와 같은 `qwen2.5-coder:7b` 를 넣고, Ollama 에 `OLLAMA_KEEP_ALIVE=24h` 를 줘 CPU 콜드 로딩이 챗봇 타임아웃으로 번지지 않게 했다.

## [1.67.0] - 2026-10-21

### Added
- **공개 화면 — 주간·월간 추이**: 일일 자원 리포트에 일/주/월 토글을 더했다. 주(7일)·월(30일)을 고르면 일자별 CPU·메모리 사용률 추이 차트와 **기간 평균 비효율 TOP 10**(일 평균의 평균, 최소·최대는 기간 전체)이 나와 하루 변동과 만성 낭비를 구분해 본다. Backend: `GET /public/daily-report/period`.
- **공개 화면 — NS 담당자**: 일일 리포트·외부 서비스 표의 네임스페이스 아래에 담당 팀/사람과 연락처를 보여주고, 검색으로 담당자 이름도 찾는다. 관리자가 **담당자** 화면에서 NS 패턴 규칙(위에서부터 첫 일치, 클러스터별 지정 가능)을 편집하고, 규칙이 없으면 NS 라벨/어노테이션(기본 `owner`·`team`) 값을 쓴다. 라벨은 하루 한 번·외부 서비스 수집 때 자동으로, **라벨 다시 읽기**로 즉시(실시간 로그) 갱신한다. Backend: `services/ns_owners.py`, `GET|PUT /daily-report/owners`, `POST /daily-report/owners/refresh/stream`.
- **공개 화면 — 만료 기한이 있는 공유 링크**: 화면 설정의 공개 방식을 "공유 링크만"으로 바꾸면 관리자가 발급한 링크(`?t=`)로만 열린다. 링크마다 이름·화면 범위·유효 기간(1~365일)·볼 수 있는 클러스터를 정하고, 사용 횟수·마지막 사용을 보며 언제든 폐기한다. 토큰은 발급 직후 한 번만 보여주고 해시로만 저장한다. 링크 없이·만료·폐기 링크로 열면 잠금 안내가 나온다. Backend: `public_share_links` 테이블 + `routers/public_share.py`(admin).
- **외부 서비스 — 노출 변경 이력**: 수집마다 직전 수집과 비교해 새로 열리거나 사라진 엔드포인트를 기록하고, **노출 변경 이력** 카드(7/30/90일)와 표의 **신규** 배지(기본 최근 7일)로 보여준다. 의도하지 않은 외부 노출을 빨리 알아챈다. 보관 일수·신규 표시 기간은 설정. Backend: `external_service_changes` 테이블, `GET /public/external-services/{id}/changes`.

## [1.66.1] - 2026-10-21

### Fixed
- **자동 릴리스(버전 태그)가 엉킨 문제**: 연달아 머지되면 auto-release 두 실행이 같은 버전으로 bump 해 늦은 쪽 릴리스 PR(v1.64.2)이 충돌로 열린 채 남았고, 이를 충돌 해결로 머지하자 버전 줄이 두 번씩 들어가 backend 가 기동하지 못하고(`main.py` SyntaxError) CHANGELOG 에 태그 없는 `[1.64.2]` 섹션이 1.66.0 위에 생겼다. 버전을 1.66.0 하나로 되돌리고 `[1.64.2]` 섹션을 지웠다(루트 `/` 응답이 옛 `1.8.2` 를 돌려주던 줄도 정리). 재발 방지: auto-release 를 한 줄로 세우고(`concurrency`) 항상 최신 main 에서 bump, 머지에 실패한 릴리스 PR 은 자동으로 닫는다. CI `docs-sync` 에 버전 3곳·CHANGELOG 일치 검사(`scripts/release/check_versions.py`)를 추가했다.

## [1.66.0] - 2026-10-21

### Added
- **외부 서비스 — TLS 인증서 만료일**: 외부 서비스 화면(`/external-services`)에 **인증서** 열을 더했다. https Ingress(SNI = 선언 도메인)와 TLS 포트(기본 443·8443)의 LoadBalancer·ExternalIP·NodePort 인증서를 받아 `D-23 (2026-11-13)` 처럼 만료까지 남은 일수를 보여주고, 경고(기본 30일)·위험(기본 7일)·만료·호스트 불일치(인증서 SAN 이 도메인과 안 맞음)만 색으로 표시한다. 셀에 마우스를 올리면 주체·발급자·SAN, **문제 있음** 필터와 CSV 에도 포함된다. 남은 일수는 조회 시점 기준으로 다시 계산한다. 수집 다이얼로그에서 이번 수집의 확인 여부를 고르고, SSH 노드를 주면 노드에서 `openssl s_client` 로, 아니면 backend 에서 확인한다. TLS 포트·경고/위험 일수·노드 명령은 관리자 설정. Backend: `services/external_tls.py` + `external_service_snapshots.tls_results` 컬럼(`_safe_add_column` 보강).

## [1.65.0] - 2026-10-21

### Added
- **요청 ID 추적**: 모든 API 요청에 요청 ID 가 붙는다. 서버 오류(5xx)·응답 없음(타임아웃) 토스트에 "요청 ID" 가 보이고, "요청 ID 복사"·"원인 보기"(admin)로 바로 원인을 찾는다. 서버 로그 줄마다 `[req=ID]`, 감사 로그 details 에도 같은 ID 가 남는다.
- **Settings ▸ 서버 오류**: 처리 안 된 예외·5xx 응답을 요청 ID·경로로 찾아 스택·응답한 파드·버전·같은 요청의 감사 기록을 본다(30일 보관). 처리 안 된 예외는 빈 500 대신 요청 ID 를 담은 사유로 응답한다. Backend: `GET /system-errors`, `system_error_logs` 테이블, 응답 헤더 `X-Request-ID`.
- **Settings ▸ 시스템 진단**: "지금 어디가 문제인가" 를 한 화면에서 본다 — 살아 있는 backend 파드와 각 버전(섞이면 경고 — 롤링 배포 중·새 파드 기동 실패), 부팅 마이그레이션 실패 단계·미룬 DDL, Celery 워커·큐 적체, DB lock 대기(막는 pid)·오래 열린 트랜잭션·연결 사용률, 오래 대기 중인 점검 수행, 최근 서버 오류. 수집에 실패한 섹션은 사유와 함께 "수집 실패" 로만 보인다. Backend: `GET /system-diagnostics`, 파드 heartbeat(Redis `pep:backend-pod:*`).
- **운영 점검 실행 취소·로그 보기**: 실행 진행 카드에 「취소」(남은 항목은 건너뛰고, 실행 중인 항목이 끝나면 멈춘다)와 「로그 보기」(항목별 시각·판정·사유를 시간순 실시간 로그로, 화면별 기억)를 붙였다. Backend: `POST /ops-checks/runs/{id}/cancel`, 항목 상태 `cancelled`.

### Fixed
- **오래 걸리는 실행이 60초에 끊기던 문제(K8s·Helm 배포)**: frontend nginx `/api` 와 ingress 의 read timeout 이 60초라, 일괄 SSH·플레이북·이미지 배포·백업 복구처럼 수 분 걸리는 실행이 화면 timeout 과 무관하게 504 로 끊겼다. 3600초로 맞췄다(로컬 nginx 포함).
- **동기 실행이 화면 기본 30초 timeout 에 잘리던 문제**: tcpdump 캡처(캡처 시간+접속 시간 기준)·mc·etcdctl(실행 timeout 기준)·플레이북(최대 30분)·일일 점검·심층 점검 정의 실행/테스트/미리보기·헬스 체크·Isilon 명령·Cilium exec·트렌드 수집·클러스터 자동 갱신·노드 스펙 가져오기·버전 수집·Jira/Confluence/ServiceNow 연동 요청에 서버 한도에 맞춘 timeout 을 둔다.
- **로그 없이 클러스터를 바꾸던 동작**: K8s 관리의 노드 cordon/uncordon·YAML 적용·리소스 삭제가 실행 로그(요청·대기·결과·실패 사유)를 남긴다.
- **실패가 안 보이던 테스트**: 알림 채널 테스트가 발송 실패(서버는 200 + failed)를 성공처럼 보이던 문제 — 실행 로그에 결과·사유를 남긴다. PromQL 테스트가 서버 사유를 버리고 "Prometheus 도달 실패" 로만 보이던 문제.
- **운영 점검이 브로커 장애 때 요청 안에서 전부 실행되던 문제**: Celery 큐잉이 실패하면 응답을 보낸 뒤 백그라운드에서 실행해 "응답없음" 이 되지 않는다.
- **긴 실행에 중지 버튼**: 파드 병목 진단·인프라 토폴로지 K8s 동기화(스트림)에 「중지」를 붙였다. 자원 효율화 실행은 "로그 보기" 를 꺼 둔 경우에도 토스트의 「로그 보기」로 실행 로그를 연다.
- **온톨로지 칩·범례 색이 테마를 바로 따른다**: 엔티티 필터 칩·범례·영향 목록 점·상세 패널 테두리가 인라인 색 대신 차트 색 토큰 클래스를 쓴다. 테마를 바꾸면 즉시 다시 칠해지고, 명도 변형 2종(Cilium·설정 항목)은 점 밝기·칩 점선 테두리로 구분된다. Backend 내부 정리: 버전 SSH 수집 검증(404/422)을 한 곳으로 모았다(동작 동일).

## [1.64.1] - 2026-10-20

### Added
- **보호 운영레벨**: Settings ▸ 운영레벨에서 레벨을 "보호"로 표시하면(기본 운영·DR) 그 클러스터의 k9s·노드 SSH 터미널은 접속 전에 대상·계정을 확인하고, k9s 는 읽기 전용(`--readonly`)이 기본으로 켜진다(끌 때 확인). Backend: `operation-levels` 항목에 `guarded`.
- **접근성 스캔 워크플로**: GitHub Actions 에서 수동 실행하는 `A11y scan`(`.github/workflows/a11y.yml`) — 백엔드·프론트를 띄워 테마를 골라 axe 검사하고 요약·리포트를 남긴다.
- **사내 디렉터리(LDAP/AD) 로그인**: 기존 로그인 화면 그대로 사내 디렉터리 계정으로 로그인한다 — 직접 바인드(`{username}@도메인`·DN 템플릿) 또는 서비스 계정 검색 후 재바인드, 허용 그룹, 계정 자동 생성(viewer/operator), 로컬 우선·LDAP 우선 선택, 로컬 admin 보호(기본 켬). Settings ▸ 접근 제어 ▸ "사내 디렉터리 로그인 (LDAP/AD)" 카드에서 설정하고 "연결 확인"(실행 로그)으로 검증한다. LDAP·SSO 계정은 비밀번호 변경 화면에서 "사내 디렉터리/IdP 에서 변경" 안내를 받는다. Backend: `/auth/login` 이 LDAP 바인드를 함께 시도(디렉터리 미도달은 503 으로 비밀번호 오류와 구분), `GET/PUT /auth/ldap/settings`·`POST /auth/ldap/settings/test`, `ldap3` 선택 의존(없으면 로컬 로그인만), 바인드 비밀번호 암호화·백업 마스킹.

### Fixed
- **실행형 콘솔 테넌트 격리·감사**: etcdctl·mc·tcpdump·노드 SSH·k9s 가 접속 호스트가 속한 클러스터의 실행 권한까지 확인하고, 패킷 흐름·Hubble 조회도 테넌트 조회 권한을 확인한다. 실행 감사는 실제 결과(성공·실패·종료 코드·호스트)로 남고 명령의 비밀번호·키는 `****` 로 가려진다(etcd 비밀번호가 감사 로그에 평문으로 남던 문제). 터미널 연결 거부는 세션 만료(4401)와 권한 부족(4402)으로 나뉘어 표시된다.
- **실행형 콘솔 보안 강화(13차 보안 검토)**: cilium-dbg 읽기 전용 허용 목록을 `--config`·`-H`/`--host`·앞쪽 플래그·`쓰기 명령 --help`·`debuginfo -f` 로 우회할 수 없게 했다. 접속 호스트의 클러스터 판정이 대소문자·끝 점·`::ffff:`·정수/8진/16진 IPv4 표기와 DNS 해석 IP 까지 맞춰 비교해 표기만 바꾼 테넌트 우회를 막는다. 보호 운영레벨 클러스터는 admin 이 아니면 k9s `--readonly` 를 서버가 강제하고, 보호 레벨로 바꾸거나 해제하는 변경은 admin 만 할 수 있다. 감사 마스킹이 `ETCDCTL_USER`·`curl -u`·`mc alias set` 플래그 조합·따옴표 값·`DB_PASS`/`MYSQL_PWD`·`--*-token|secret` 까지 가리고(k8s exec 감사 포함), 실행 중 예외가 나도 감사 행이 실패로 한 건 남는다.
- **위험 명령 확인**: etcdctl·mc·커널 파라미터·cilium-dbg 직접 명령은 조회 명령 목록 밖이면(etcd `del`·`put`·`check perf`, mc `rm`·`mv`·`anonymous set`, `sysctl -w`, cilium `config Key=Value` 등) 사유와 함께 위험 확인을 거친다. cilium-dbg 목록 밖 명령은 admin 만 실행할 수 있다. 확인 창·결과·저장 명령에서 비밀값을 가리고 비밀값이 든 명령은 저장하지 않는다.
- **터미널 안전성**: 새 창으로 열 때 SSH 자격증명을 브라우저 저장소에 남기지 않는다. 열린 세션을 끊거나 클러스터를 바꿀 때 확인하고, 1시간 세션 상한까지 남은 시간과 5분 전 경고를 보여준다.
- **콘솔 화면 정리**: Cilium 모니터·Hubble 일시정지가 실제로 멈추고 서버가 스트림을 닫으면 "실행 중"이 풀린다. 조회 실패를 "Hubble 미설치"·"agent 없음"·빈 목록으로 보여주지 않는다(hubble-relay 확인 실패는 "확인 실패"). 커널 파라미터 화면은 좌(컨트롤)/우(결과) 콘솔 배치로 바뀌었고, 7개 콘솔 화면의 실행 버튼은 viewer 에게 사유와 함께 비활성으로 보인다.
- **모달 접근성**: 에이전트 정보 요청·LLM 설정·업무 캘린더 패널·대시보드 캘린더 팝오버가 Escape·포커스 트랩·겹친 모달 순서를 공용 훅으로 처리한다.
- **담당자 저장 시 로그인 해제 방지**: 시스템 담당자 표에서 아무 행이나 저장해도 사번 없는 관리자 계정(부트스트랩 admin 등)과 본인 계정의 로그인이 풀리지 않는다. 사번이 있던 담당자의 사번을 비울 때만 확인 후 해제되고 감사 로그에 남는다(본인·마지막 관리자 해제는 거부). Backend: `PUT /ui-settings/assignees` 가드 + 응답 `accounts.revoked`.
- **노드 라벨 변경 권한·감사**: viewer 도 운영 노드 라벨을 바꿀 수 있던 문제를 고쳤다 — operator 이상만 변경하고, 적용 전 확인 창·실행 로그·감사 로그(`node.labels.patch`)가 붙는다.
- **주간보고 주차 정합**: 주차를 바꾸면 미리보기를 무효로 하고 다시 생성할 때까지 게시를 막는다. 게시 전 확인 창에 주차·제목을 보여주고 화면에 보이는 주로 게시한다(지난 주 문서를 덮어쓰던 문제). 형식이 틀린 `week_of` 는 422.
- **작업 가이드 하위 페이지 유실**: 하위 페이지가 있는 가이드는 삭제할 수 없고 사유를 안내한다(이전엔 하위 페이지가 트리에서 사라졌다). `DELETE /work-guides/{id}` 409.
- **조회 실패·쓰기 실패·지운 값(12차 감사)**: 작업 가이드·워크플로·WBS·주간보고·오늘 할일·담당자·버전·노드 라벨·노드 이미지·일괄 실행 화면이 조회 실패를 빈 목록 대신 사유와 "다시 시도"로 보여주고, 저장·삭제 실패를 알린다(워크플로 카드 위치는 실패 시 원복). 가이드·워크플로·프로젝트·저장 스크립트에서 지운 값이 실제로 비워진다(필수 항목은 422). 오늘 할일의 일정 없는 할일이 오늘 구역에 포함되고, WBS 날짜가 하루 밀리던 문제를 고쳤다.
- **차트 색 글자 대비**: 일반 글자에 쓰이던 차트 색(`text-chart-N`)을 글자 전용 토큰으로 바꿔 umber-light·harlequin·ozenfant 테마에서도 4.5:1 을 넘는다. axe 20개 화면 × 16테마 위반 0.

### Changed
- **모달은 공용 어댑터로만(R-2)**: `aria-modal` 모달은 `ui/dialog`·`useModalA11y`·`useModalHistory` 중 하나를 써야 하며 CI(`scripts/ui/check_dialogs.py`)가 검사한다.
- **확인·권한 UX(12차 감사)**: 이미지 배포·노드 라벨 적용·가이드/워크플로/단계/프로젝트/저장 스크립트 삭제·역할 변경은 확인 창을 거치고, SCP 업로드 확인은 덮어쓰기 경고로 바뀌었다. viewer 에게 워크플로는 읽기 전용이고, 오늘 할일·버전 수집·일괄 실행·이미지 배포 버튼은 비활성 + 사유로 보인다. 목록·트리·간트 막대·행을 키보드로 열 수 있다.
- **용어 '워크플로' 통일** 및 버전·노드·WBS 화면 영어 라벨 한국어화(SSH 사용자·컨트롤 플레인·백로그/할일 등).
- **다국어 잔여**: 영어로 바꾸면 Settings 의 기본 앱 구성·메뉴 이름 편집·화면 목록 그룹 이름·인라인 편집 버튼·공통 오류 문구('요청 실패'·'취소됨')도 영어로 보인다. 관리자가 입력한 메뉴 이름은 그대로 보이고, 기본 이름과 같은 값을 저장하면 커스텀 이름으로 남기지 않는다.

## [1.64.0] - 2026-10-20

### Added
- **외부 서비스 — 도메인 정방향 검증 · 응답 확인**: 외부 서비스 화면(`/external-services`)에 두 열을 더했다. **정방향 검증**은 Ingress 도메인과 역조회로 찾은 이름을 다시 A 레코드로 조회해 엔드포인트 IP 와 비교한다(일치 / 불일치 → 실제 IP / 조회 안 됨). **응답**은 IP:Port 에 TCP 연결하고, Ingress 는 Host 헤더를 실은 HTTP 요청으로 상태코드·지연시간을 잰다. 유형 칩 옆 **문제 있음** 필터로 불일치·응답 없음만 모아 본다(CSV 에도 포함). 수집 다이얼로그에서 이번 수집의 점검을 고르고, SSH 노드를 주면 노드(사내 DNS·내부망 기준)에서, 아니면 backend 에서 돈다. 실행 위치·명령 템플릿·타임아웃·최대 건수는 관리자 설정. Backend: `services/external_checks.py` + `external_service_snapshots.fwd_cache`/`probe_results` 컬럼(`_safe_add_column` 보강).

## [1.63.1] - 2026-10-20

### Fixed
- **Cilium BPF 조회·서비스 토폴로지 트래픽이 큰 conntrack 테이블을 통째로 올리던 문제**: 서비스 토폴로지의 트래픽 표시(Hubble 이 없을
  때 conntrack 으로 대체)가 앞쪽 최대 수천 항목만 쓰면서 `bpf ct list global` 전체를 JSON 으로 받아 파싱했다(수십만 항목이면 수백 MB)
  → 필요한 줄 수만 읽고 끊는다. `/cilium-trace` BPF 조회는 JSON 결과의 원본을 응답에 함께 싣던 것(메모리·전송량 두 배)을 빼고,
  내보내기 버튼이 원본을 서버에서 흘려받는다(워커 메모리에 모으지 않음, 실행 로그 표시). Backend: `cilium_trace_service.bpf_ct_head`·
  `bpf_raw_stream`, `POST /cilium/{id}/bpf-inspect/download`.

## [1.63.0] - 2026-10-20

### Added
- **일일 자원 리포트 (`/daily-report`, 로그인 불필요)**: K8S 자원 관리의 네임스페이스 자원을 하루 단위로 정리한 공개 리포트 화면. 클러스터·날짜를 골라(전날/다음날/날짜 지정, 과거는 보관 일수 안에서만) 클러스터 합계와 **네임스페이스 비효율 랭킹 TOP 10**(CPU·메모리 사용률 낮은 순 / 유휴량 큰 순)을 본다. NS 별 당일 CPU·메모리 request·limit, 평균·최소·최대 사용량과 사용률을 표기하고 GPU 열은 자리만 잡아 뒀다(예정). **검색 필터**로 본인 업무 모듈을 네임스페이스·워크로드·파드 이름(부분 일치)으로 찾아 TOP 10 밖이어도 순위·수치를 확인한다. URL 에 선택이 담겨 링크로 공유되고, K8s 자원 관리 화면 헤더의 **일일 리포트** 링크로도 연다. 관리자는 같은 화면의 **설정**에서 공개 여부·보관/조회 일수(롤업 데이터 양)·랭킹 개수·최소 request 컷·공개 클러스터를 조절한다. Backend: 비인증 `GET /api/v1/public/daily-report/{clusters,report,search}`(테넌트 바인딩 없는 클러스터만) + `GET|PUT /daily-report/settings`(변경 admin), 효율화 샘플을 NS 일 1행으로 롤업하는 `k8s_ns_daily_reports` 테이블과 Celery Beat `daily-report-rollup`(00:20). Frontend: `App.tsx` 가 AuthGate 밖에서 공개 경로를 분기.
- **외부 서비스 도메인·IP:Port (`/external-services`, 로그인 불필요)**: 개발자·고객 확인용으로 클러스터가 외부로 노출한 엔드포인트(Ingress host, LoadBalancer·ExternalIP·NodePort Service)를 도메인 · IP:Port · 유형 · 대상 경로와 함께 보여주는 공개 화면. 외부 IP 는 **마스터/워커 노드에서 `nslookup`**(SSH, 자격증명은 그 수집에만 쓰고 저장 안 함)으로 도메인을 역조회하고, 못 찾으면 backend PTR 로 보완한다. 유형 필터·검색·CSV 내보내기, URL 공유. 로그인한 운영자는 같은 화면에서 **지금 수집**을 돌리며 단계·로그를 실시간으로 본다(로그 보기 토글). 정기 수집(기본 매시)·노드 역조회 명령·제외 NS·공개 범위는 관리자 설정. Backend: 비인증 `GET /api/v1/public/external-services/{clusters,{cluster_id}}`(저장 스냅샷만) + SSE `POST /external-services/{id}/collect/stream` + `external_service_snapshots` 테이블 + Celery Beat `external-services-dispatcher`.

## [1.62.0] - 2026-10-20

### Changed
- **클러스터 아이콘 재디자인**: 고정 색 밴드를 쌓고 K8s 휠 워터마크를 두르던 빌더 아이콘을 화면 테마를 그대로 따르는 무채색 타일로 바꿨다 — 업무명은 크게, 속성 · 지역은 그 아래 한 줄, 운영타입은 하단 얇은 색 바로만 표시한다. 테마·강조색을 바꾸면 아이콘도 함께 바뀌고, 아이콘이 없는 클러스터는 사이드바 레일 · 클러스터 관리 표 · 설정 클러스터 탭에서 이름 이니셜 타일로 그려 모양을 통일한다(툴팁에 자동 아이콘임을 표시). Frontend: `lib/clusterIconBuilder.ts`(테마 토큰 `readIconSurfaceTokens`), `useClusterIconSrc` `monogramFallback`, 레일 툴팁 토큰화.

## [1.61.1] - 2026-10-20

### Fixed
- **겹친 모달에서 Escape 가 부모 모달까지 닫던 문제**: 플레이북 등록 모달의 파일·인벤토리 삭제 확인, Jira 연결 관리의 업무 삭제 확인처럼 모달 위에 확인 창이 떠 있을 때 Escape 1회는 맨 위 창만 닫고, 2회째에 부모를 닫는다. 확인 처리 중(busy)인 확인 창은 Escape·배경 클릭으로 닫히지 않고 부모로도 넘기지 않는다. Frontend: 열린 모달 순서를 `common/modalStack.ts` 에 쌓아 `useModalA11y` 는 맨 위일 때만 Escape·Tab 을 처리하고, `ui/dialog` 래퍼는 층을 차지하면서 맨 위가 아니면 Base UI 의 Escape 닫기를 취소한다.

## [1.61.0] - 2026-10-20

### Added
- **backend 워커 메모리 진단 로그**: 한 요청이 워커 메모리(RSS)를 크게 늘리거나(기본 100MiB 이상) 450MiB 이상에서 새 최고치를
  찍으면 그 요청의 경로·처리 함수·상태·RSS·소요 시간을 `memory-watch` 경고 로그로 남긴다. OOMKilled 는 앱이 로그를 남길 틈 없이
  죽으므로, 직전 경고를 `kubectl logs --previous` 로 보면 어떤 요청이 메모리를 키웠는지 좁힐 수 있다. 쿼리 문자열은 남기지 않는다.
  Backend: `services/memory_watch.py`(ASGI 미들웨어, `/proc/self/statm`), `MEM_WATCH_DELTA_MB`·`MEM_WATCH_RSS_MB`(0 = 끔).

## [1.60.1] - 2026-10-20

### Added
- **점검 매트릭스 실행 취소**: 대기·실행 중인 셀/일괄 실행을 실행 로그 패널의 "실행 취소"·"남은 실행 모두 취소"로 멈출 수 있다. 대기 중은 워커가 집지 않고, 실행 중은 워커 프로세스를 끊는다. 취소는 판정이 없어 셀 값은 이전 결과를 유지한다. Backend: `POST /check-matrix/runs/{id}/cancel` · `POST /check-matrix/batches/{id}/cancel`, 수행 상태 `cancelled`.
- **1.59 배포 후 backend CrashLoopBackOff · 전 화면 응답없음**: 부팅마다 이미 있는 컬럼에도 `ALTER TABLE` 을 보내 테이블 lock 을 기다리던 문제 — 이전 파드의 긴 트랜잭션 뒤에서 대기하는 동안 모든 인증 요청이 막혔다. 이제 있는 컬럼·인덱스·enum 값은 DDL 을 보내지 않고, 마이그레이션은 lock_timeout(`MIGRATION_LOCK_TIMEOUT_SECONDS`) 안에 포기한 뒤 부팅 후 백그라운드에서 재시도한다. backend 에 startupProbe(최대 5분)를 추가해 긴 부팅이 liveness 에 죽지 않는다.
- **플랫폼 현황 "▶ 전 클러스터" 실행 후 응답없음**: 브로커 전송을 응답 뒤로 미뤄 batch_id 를 즉시 돌려주고(로그 패널이 바로 열린다), 브로커가 실패하면 나머지는 재시도 없이 "큐잉 실패" 사유로 마감한다. Celery 브로커 소켓 타임아웃을 둬 무한 대기를 막는다. 수행 목록은 명령 출력이 든 details 를 읽지 않는다.
- **앱 추가(사이드바·상단바)가 아무 메시지 없이 안 되던 문제**: 설정을 못 받았거나 저장이 실패하면 사유를 토스트로 알리고 설정을 다시 불러온다.

## [1.60.0] - 2026-10-20

### Added
- **사내 SSO(OIDC) 로그인**: 로그인 화면에 비밀번호 로그인과 함께 사내 IdP 로그인 버튼이 생긴다(관리자가 켠 경우만). Authorization Code + PKCE, id_token 서명(RS*/ES*)·발급자·대상·nonce 검증, 세션 토큰은 URL 에 싣지 않는 1회용 교환 코드, 로그인 전에 보던 화면으로 복귀. 계정 자동 생성(viewer/operator)·허용 이메일 도메인(기본적으로 IdP 가 검증한 이메일만 인정)을 고를 수 있고, 실패 사유는 로그인 화면에 한국어로 안내한다. Settings ▸ 접근 제어 ▸ "사내 SSO 로그인 (OIDC)" 카드에서 설정하고 "연결 확인"(실행 로그)으로 검증한다. Backend: `/api/v1/auth/oidc/*`, AppSetting `auth.oidc`(client secret 암호화 저장 — 백업 기본 내보내기에서 마스킹, 가져오기 시 기존 값 보존).
- **화면 언어 선택(한국어/English)**: 사용자 메뉴 ▸ 언어에서 표시 언어를 고르면 사이드바·상단바·메뉴·홈·로그인 화면이 즉시 바뀌고, 계정에 저장돼 다른 기기에서도 같은 언어로 열린다(기본 한국어, 관리자 커스텀 메뉴 이름은 그대로). Frontend: `react-i18next`, `src/i18n/`(ko/en TS 리소스, 키 일치 타입 검사), NAV_MAP `labelKey`. 앱 추가 다이얼로그·커맨드 팔레트(Ctrl/⌘+K)·확인 창 버튼·로딩/빈/오류 안내·테마 갤러리도 언어를 따르고, 아일랜드 피커·팔레트·브라우저 탭 제목이 사이드바와 같은 메뉴 이름을 쓴다(관리자 커스텀 이름 우선).
- **스크립트 저장·롤백 영향 안내**: 스크립트를 저장하거나 롤백할 때 "항상 최신"으로 참조하는 배치잡 목록과 다음 실행부터 쓰일 버전을 확인 창으로 알린다. "어디서 쓰이나" 탭이 잡 이름·클러스터·고정 버전·스케줄 표로 바뀌고, 저장하지 않은 편집본이 있으면 다른 스크립트로 넘어가기 전에 묻는다. Backend: `GET /scripts`·`/scripts/{id}` 응답에 `used_by[]`.
- **Isilon 서버 삭제·저장 자격증명 해제**: 서버 편집 창에서 서버를 삭제(함께 지워지는 서버 전용 명령을 확인 창에 표시)하고 저장된 비밀번호·개인키를 지울 수 있다. 선택 서버가 사라지면 기본 서버를 다시 고르고, PV 표는 미실행·PV 없음·K8s 조회 실패를 구분하며 접속 실패는 빨간 오류 배지로 보인다. Backend: `/isilon-nfs/overview`·`/servers/{id}/run` 응답에 `k8s_nfs_pvs_error`.
- **접근성 자동 스캔 도구**: `scripts/a11y/axe_scan.py` — 주요 20개 화면을 테마별로 axe-core(WCAG 2.1 A/AA) 검사하고 규칙·화면·출처 파일별 요약을 남긴다(`--fail-on` 으로 게이트 가능).
- **접근성 대비·포커스**: 보조 글자색(`--muted-foreground`, 기본 라이트 테마)을 진하게 해 표 헤더·칩·상단바 글자가 WCAG AA 대비를 넘는다. 닫힌 사이드 패널 안 버튼으로 Tab 이 들어가던 문제(`inert`), 주간보고 필터 select 라벨 누락, 탭 안 개수 표시의 낮은 대비를 고쳤다. axe 기준 light 위반 363 → 공용 수정 반영.
- **저장·삭제 실패가 조용히 묻히던 문제(11차 감사 D-143)**: 플레이북 등록·수정이 실패하면 모달이 닫히지 않고 사유를 보여준다(대시보드에서 수정할 때 파일/인벤토리 선택이 빠지던 문제도 함께). 배치잡·명령어 삭제와 명령어 인라인 수정·추가·고정, 플레이북 삭제·대시보드 토글은 실패 시 토스트를 띄우고 중복 클릭을 막는다.
- **조회 실패를 "아무것도 없음"으로 보여주던 문제(11차 감사)**: 플레이북·배치잡·스크립트·Isilon·K8s 접근 권한·Q&A·명령어·문서·스프린트·멤버 화면이 조회 실패나 권한 부족을 빈 목록 대신 사유와 "다시 시도"(권한이면 안내)로 보여준다. 스크립트 상세가 "불러오는 중…"에서 멈추던 문제와, 멤버 화면에서 업무 행을 키보드로 열 수 없고 11번째 이후 업무에 닿을 수 없던 문제도 고쳤다.
- **지운 값이 저장되지 않던 문제**: Q&A 답변·명령어 주의사항·스프린트 목표·플레이북 설명/태그·스크립트 설명 등 선택 항목을 지우고 저장하면 실제로 비워진다(이전엔 옛 값이 돌아왔다). 필수 항목을 비우면 500 대신 422 로 사유를 알려준다.
- **명령어 필터**: 카테고리를 고르면 드롭다운이 그 하나로 줄어들던 문제와, 검색어를 칠 때마다 표가 깜빡이던 문제를 고쳤다.
- **배지·상태 글자 대비**: 모든 테마에서 카테고리 배지 글자가 4.5:1 이상이 되도록 글자 전용 색 토큰(`text-chart-N-text`)을 두었고, 점검 매트릭스의 오래된 결과는 흐리게 하지 않고 점선 테두리·시계 아이콘으로 표시한다. 클러스터 현황의 Prometheus 연결 불가 문구도 진하게 했다. axe 20개 화면 기준 라이트·다크 위반 0.
- **화면 정리(11차 감사 D-149~D-151)**: 홈 배치잡 탭 제목 중복(h1 2개) 해소, 고정 색상·인라인 스타일 제거, 플레이북 로그를 공용 로그 뷰어로, Q&A·명령어 폼 상단 바 정리. 플레이북 화면 영어 라벨과 RBAC 화면 말투 통일. 스크립트 탭·필터·행 버튼·검색/선택 상자의 스크린리더 이름 보강.
- **실행 전 확인**: 배치잡 ▶·일괄 실행과 플레이북 ▶·전체 실행은 대상 클러스터·호스트·자격증명 출처를 보여주는 확인 창을 거쳐 실행된다(클러스터를 고르지 않은 전체 실행은 경고 표시). 플레이북·인벤토리·Q&A 삭제도 브라우저 기본 창 대신 앱 확인 창으로 묻는다.
- **권한 없는 버튼은 숨기지 않고 비활성 + 사유**: viewer 에게 플레이북·배치잡·스크립트·Isilon·노드 스펙·명령어·Q&A·스프린트의 쓰기·실행 버튼을 비활성으로 보여주고 이유를 함께 표시한다(배치잡·플레이북은 클러스터 테넌트 실행 권한까지 반영).
- **스프린트 쓰기 권한 operator 이상**: 스프린트 생성·수정·삭제·이월이 업무 항목과 같이 operator 이상만 가능하다(이전엔 viewer 도 가능). Backend: `routers/sprint.py` `require_operator`.
- **회색 고정 색상 lint**: slate·gray·neutral·stone 고정 팔레트도 lint 가 막는다(터미널 콘솔 배경 zinc 만 허용).

## [1.59.1] - 2026-10-20

### Fixed
- **backend 워커 메모리 누수·급증 경로 정리(OOMKilled 대응 후속)**: 운영 로그 없이 코드로 찾은 메모리 경로를 고쳤다.
  K8s 탐색기 목록 캐시가 만료된 목록(클러스터 전체 Pod 등)을 상한 256개까지 들고 있던 것 → 저장할 때마다 만료 항목 정리.
  Secret·ConfigMap 목록을 1000개 한 응답으로 받던 것(Helm 릴리스 Secret 이 개당 ~1MiB) → 100개씩 나눠 받고 행만 유지.
  클러스터 아이템 Pod 수 집계가 전체 Pod 를 모델 객체로 한 번에 받던 것 → 페이지로 세기(끝까지 못 세면 `partial`).
  알람 통계·전체 확인이 최대 30일치 알람 행을 원본 payload 째 읽던 것 → DB 집계·id 묶음 UPDATE.
  SSH 명령 출력(일괄 실행·Isilon)을 전부 읽고 나서 자르던 것 → 읽으면서 필요한 끝/앞부분만 유지.
  점검 추세 조회 기간 상한(90일), 관측 스냅샷 정리를 id 로 삭제(최근 5건 유지가 6건이던 것도 수정), Isilon 캐시 만료 항목 정리.

## [1.59.0] - 2026-10-20

### Added
- **세션 자동 연장(R-7)**: 화면을 쓰는 동안은 로그인이 끊기지 않는다 — 만료 10분 전 토큰을 조용히 재발급하고, 활동이 없으면 5분 전 경고에 "세션 연장" 버튼을 띄운다. 로그인 후 최대 유지 시간은 24시간(`SESSION_MAX_HOURS`). 여러 탭이 토큰을 공유해, 오래 쉰 탭이 만료돼도 다른 탭은 로그아웃되지 않는다. Backend: `POST /auth/refresh`.
- **주간보고 게시 실시간 진행**: Confluence 게시가 보고서 빌드·게시 대상·세션 확인(재로그인 경로)·본문 렌더·페이지 생성/갱신·감사 기록 단계를 실시간 로그로 보여주고 중지할 수 있다. Backend: `POST /jira/weekly-report/publish/stream`(SSE), 동기·자동 게시와 같은 본체.

### Changed
- **기본 유휴 만료 24시간 → 2시간**: `ACCESS_TOKEN_EXPIRE_MINUTES` 기본값이 120 이 됐다(활동 중이면 자동 연장). 예전 동작이 필요하면 1440 으로 설정한다.
- **비밀번호를 바꾸면 다른 세션이 끊긴다**: 본인 변경·관리자 재설정 모두, 그 전에 로그인한 다른 브라우저·기기의 세션과 터미널 접속, **같은 브라우저의 다른 탭**까지 모두 끊긴다(다른 탭은 "다른 탭에서 비밀번호가 변경" 안내와 함께 로그인 화면으로 가고, 새로 고쳐도 되살아나지 않는다). 비밀번호를 바꾼 탭만 새 토큰으로 이어지며, 다음 로그인부터는 다시 탭들이 세션을 공유한다.
- **대화상자 7종·아이콘 선택도 뒤로가기로 닫힌다**: 자원 상세, 앱 추가, Jira 보내기·연결, ServiceNow 등록, 아일랜드 패널 추가·편집, 클러스터 아이콘 선택. 패널을 추가한 뒤 뒤로가기가 추가된 화면 기록을 지우지 않는다.
- **3D 토폴로지·패킷 흐름·서비스 아키텍처·마인드맵 색이 테마를 따른다**: 고정 색(hex)을 테마 토큰으로 바꿔 테마를 바꾸면 다시 칠해진다. 패킷 흐름의 허용 링크는 무채색(정상)으로 보인다. 오류 화면은 한국어 안내와 "다시 시도"를 갖는다. raw hex 는 lint 가 막는다(허용 목록 외 0).

### Fixed
- **주간보고 게시가 빈 500 으로 실패하던 경우**: 제목 형식에 잘못된 자리표시자가 있으면 422 로 사유를 알리고, 보고서 빌드 오류는 실패 사유가 담긴 결과로 돌려준다.
- **터미널 재연결이 옛 인증 정보를 쓰던 문제**: k9s·노드 SSH 콘솔이 다시 연결할 때 그 시점의 토큰을 읽는다. 인증 실패 안내는 "세션이 만료됐거나 operator 권한이 없습니다".
- **패킷 흐름 툴팁에 서버 값이 그대로 들어가던 문제**: hop 이름·인터페이스 등을 HTML escape 한다.

## [1.58.0] - 2026-10-20

### Added
- **화면 설정이 다른 PC 로도 따라온다**: 그룹 접힘·화면별 보기 모드·필터 등 브라우저에만 저장되던 개인 설정을 서버에 맞춰 둔다.
  새 PC 에서 로그인하면 같은 화면 설정으로 시작하고, 기기마다 바꾼 키는 키 단위로 합쳐진다(서로 다른 키는 둘 다 남고, 같은 키는
  마지막으로 바꾼 기기가 이긴다). 다른 기기의 변경은 다음 진입(새로 고침·로그인) 때 반영된다. 로그인 토큰·창 폭·테마(이미 서버
  저장)·이미지 캐시·저장 명령(자격증명이 섞일 수 있음)은 올리지 않는다. Backend: `GET/PATCH /me/local-prefs`
  (`services/local_prefs.py`). Frontend: `lib/localPrefsSync.ts` — 앱을 불러오기 전에 동기화(최대 1.5초 대기).
- **공용 PC 에 남는 다른 계정의 로컬 설정 정리**: 계정을 바꿔 로그인할 때 보관해 두던 이전 사람의 로컬 설정을 90일이 지나거나
  최근 5개를 넘으면 지운다(삭제·퇴사한 계정 포함). 지워져도 서버에 동기화된 설정은 그 사람이 다시 로그인할 때 돌아온다.
- **K8S 자원 관리 드릴다운 캐시가 만료 값을 계속 들고 있던 문제**: 20초짜리 NS·노드 드릴다운 캐시(Pod 목록·사용량)가
  만료 뒤에도 상한(256개)에 닿기 전까지 지워지지 않아, 큰 클러스터를 둘러보면 backend 워커 메모리에 남았다. 이제 저장할
  때마다 만료 항목을 지운다. Backend: `routers/k8s_allocation._cached`.
- **helm 차트 기본 values 렌더 실패**: `helm template`/`install` 을 기본 values 로 돌리면 `monitoring.prometheus.storage`
  가 없어 nil pointer 로 실패하던 것. values 에 기본값(`10Gi`)을 두고 템플릿도 값이 없으면 기본값을 쓴다.
- **백업 가져오기(미리보기·적용)도 backend 메모리를 넘기던 문제**: 업로드 파일을 통째로 읽어 `json.loads` 로 전부 객체로 만들고,
  미리보기는 기존 테이블 행을 모든 컬럼째 올려 운영 DB 크기 백업이면 OOMKilled 될 수 있었다. 이제 디스크에 받은 업로드를 한 번
  훑어 검증·색인한 뒤 테이블별로 행을 흘려 읽고, 기존 행은 PK 만 조회한다 — 210MB 백업 미리보기 최대 메모리 1.5GiB → 150MiB
  (5만 행 merge 적용도 150MiB). 행 오류는 응답에 앞쪽 500건만 싣고 나머지는 개수로 요약한다. Backend: `services/backup_reader.py`,
  `backup_service.open_backup_file`, `/backup/import*` sync 핸들러.

### Fixed
- **AI 장애 분석 자동 분석 고착·로그 대상 오선택**: 소유 테넌트 조회가 DB 오류로 실패하면 자동 분석이 "진행 중"에 멈춰 재분석까지 막히던 것, 재시작 끝에 정상 완료한 init 컨테이너의 로그를 기본 분석 대상으로 고르던 것.
- **알람·K8s 이벤트 "더 보기"가 행을 건너뛰던 문제**: 페이지를 불러오는 사이 앞쪽 알람이 해소·삭제되면 뒤쪽 행이 당겨져 일부가 목록에 나오지 않던 것. 이제 마지막으로 본 행 기준(키셋 커서)으로 이어 읽는다. Backend: 목록 API `cursor`·`next_cursor`(`services/list_cursor.py`).
- **AI 분석 신뢰도 과대 표시**: LLM 이 0~1 대신 5 처럼 답하면 50%로 보이던 것 — 1을 넘는 맨 숫자는 퍼센트로 낮게 읽는다(10점 척도는 "8/10" 형식만). NaN·무한대 값이 100%로 보이던 것도 고쳤다.
- **대체 결과 안내 문구**: 분석기 호출 실패(연결·API 키)도 "응답을 해석하지 못해"로 안내하던 것, 공용 분석 패널의 "(신뢰도 0%)" 오표기.
- **버전 수집 실행 로그의 저장 여부 누락**: kubeadm 인증서 수집이나 30대 초과 수집에서 호스트별 저장됨/변경 없음이 빠지던 것.
- **실행 로그 동시 실행·지우기**: 같은 화면에서 실행이 겹칠 때 파일 가져오기·SSO·Confluence 가져오기 단계 칩이 소속 없이 섞이던 것, 실행 중 로그를 지우면 버튼이 다시 켜지고 두 실행의 줄이 섞이던 것.

## [1.57.0] - 2026-10-17

### Changed
- **뒤로가기로 모달 닫기 전면 적용**: 모든 대화상자·패널이 브라우저·폰 뒤로가기로 닫힌다. 화면을 떠나지 않고, 모달 안의 확인창은 확인창만 닫힌다. 예전에는 일부 화면에서만 됐다. 팝오버·메뉴·커맨드 팔레트는 제외했다. 실행 중이라 닫을 수 없는 대화상자는 뒤로가기를 눌러도 화면을 떠나지 않는다. (DESIGN.md D-029)
- **목록 필터·탭이 주소에 남는다**: 알람·K8s 이벤트·업무 보드·지식 허브·플레이북·운영 노트·문서·노드 스펙·K8s 접근 권한·설정·클러스터 관리에서 고른 탭·필터·검색어·정렬이 URL 쿼리에 저장된다. 새로고침·링크 공유·상세에서 뒤로가기로 돌아와도 그대로 열린다. Frontend: `hooks/useUrlParams`. (DESIGN.md D-029)

### Fixed
- **모달을 닫으며 다른 모달을 열면 새 모달이 바로 닫히던 문제**: 업무 빠른 추가 → Jira 발급처럼 이어지는 대화상자에서, 앞 모달의 뒤로가기 기록 정리가 늦게 실행돼 새 모달의 기록을 지웠다. 이제 기록 정리를 순서대로 처리한다. 모달을 닫고 바로 다른 화면으로 이동했을 때 뒤로가기를 두 번 눌러야 하던 문제도 함께 고쳤다.
- **설정에서 탭을 바꾸면 주소의 다른 쿼리가 지워지던 문제**.
- **모달 안의 확인창을 취소하면 바깥 모달까지 닫히던 문제**: 확인창 안의 클릭이 바깥 모달의 "배경 클릭 = 닫기"로 전달돼, 클러스터 이름 표준화처럼 확인창을 품은 모달이 함께 닫혔다. `ConfirmDialog` 가 클릭 전파를 끊는다.

## [1.56.0] - 2026-10-17

### Added
- **연동 작업 실행 로그(Jira·Confluence·ServiceNow·AI)**: Jira 가져오기·새로고침·보내기·연결 점검·연결 해제, Confluence 문서 가져오기·게시·다시 가져오기,
  ServiceNow 등록, SSO 진단·로그인, 주간보고 생성·게시, 서비스 아키텍처 동기화·AI 재생성, AI 요약 재생성, 온톨로지 영향 분석이 실행 로그를 남긴다.
  가져온 항목·변경 필드·오류·경고가 잘리지 않고 한 건당 한 줄로 보인다. (DESIGN.md D-136)
- **실행 버튼 실시간 로그 확대(약 45개)**: 버전/설정·배치잡·플레이북·대시보드 단건 점검·심층 점검·트렌드·노드 스펙·Isilon·이미지 배포·
  K8s 접근 권한 점검·스크립트/점검 항목 테스트·장애 분석·K8s drain·설정(연결 확인·아이콘 일괄 생성·서버 ping·백업·스키마 복구)·
  클러스터 관리(검증·재수집·IP 수집·일괄 수집·적용)·콘솔(mc·etcdctl·Cilium·패킷 흐름·Hubble·tcpdump·커널 파라미터·일괄 실행)의
  실행 버튼이 요청·대기·대상별 결과·실패 사유를 시각과 함께 바로 보여준다. 로그를 펼쳐 둘지는 화면마다 기억된다. (DESIGN.md D-135)
- **SSH 수집 호스트별 실시간 진행**: 버전/설정의 수집 모달 5종이 모든 호스트가 끝나길 기다리지 않고, 호스트 하나가 끝날 때마다
  결과 줄과 진행 칩을 보여준다. Backend: `POST /clusters/{id}/collect-*/stream`(SSE, 동기 엔드포인트와 같은 결과), 공용 `services/sse.py`.

### Changed
- **알람 Info 심각도 무채색**: 알람 인박스·관측 지표(발화중 알람·알람 규칙)의 Info 를 파랑 대신 무채색으로 — K8s 이벤트와 같은 표현이고, 색은 Critical·Warning 에만 남는다.
- **알람·K8s 이벤트 200건 이후도 열람**: 목록 아래 "더 보기"로 100건씩 이어 본다. K8s 이벤트 심각도 수는 필터와 무관한 전체 집계로 바뀌었고,
  알람 요약 칩에 기준(최근 24시간·해소 포함·필터 미적용)을 적었다. 알람 검색은 입력이 멈춘 뒤 조회한다.
- **AI 장애 분석 정책·편의**: 분석 요청이 클러스터 접근 권한·테넌트 LLM 라우팅·감사 로그·입력 크기 제한을 따른다. 컨테이너를 고를 수 있고
  (기본은 실패·재시작 중인 컨테이너), 실시간 로그는 SSE 스트림으로 본다. 결과에 분석 대상·시각과 RAG 근거가 표시된다. (DESIGN.md D-111·D-112·D-114·D-115)
- **장식 고정 팔레트 정리 완료**: 남아 있던 21개 화면·컴포넌트의 Tailwind 기본 색(파랑·주황·보라·남색)을 테마 색 토큰으로 바꿔 16종 테마에서 색이 함께 바뀐다.
  표 머리 색 설정(파랑·남색)은 저장값 그대로 유지된다. 3D 그래프(버전 관계·온톨로지)의 노드·링크·배경 색도 테마를 따르고, 테마를 바꾸면 바로 다시 칠해진다. (DESIGN.md D-120)
- **클러스터 선택 사이드바 통일**: K8s 로그 AI 분석·온톨로지 그래프·버전 관계 그래프의 화면 안 클러스터 드롭다운을 다른 화면과 같은 좌측 아이콘 사이드바로 바꿨다.
  `/incident-analysis/<클러스터>?namespace=&pod=`, `/ontology/<클러스터>` 로 바로 열고 공유할 수 있고, AI 분석 ↔ 실시간 로그 탭을 오가도 클러스터가 유지된다. (DESIGN.md D-113)

### Fixed
- **같은 화면에서 실행을 겹쳐 걸면 앞 실행 로그가 사라지던 문제**: 클러스터 연결 검증처럼 실행 로그를 함께 쓰는 화면에서 두 번째 실행이 앞 실행의 줄을 지우고, 먼저 끝난 실행이 나머지까지 "완료"로 보이게 했다 — 이제 앞 실행이 진행 중이면 줄을 이어 쓰고 각 줄 앞에 `[실행 이름]` 을 붙이며, 모든 실행이 끝나야 "실행 중"이 꺼진다. Frontend: `useRunLog().begin` 이 실행별 핸들을 돌려준다.
- **AI 분석 신뢰도 척도 오판**: LLM 이 1~10 척도로 답한 신뢰도(예: 8)가 8% 로, "high"·"8/10" 같은 답은 0% 로 보이던 것 — 척도·분수·단어를 해석하고, 해석할 수 없으면 0% 대신 중립값(50%)으로 둔다.
- **정상 AI 분석이 "대체 결과"로 보일 수 있던 문제**: 알람·K8s 이벤트 분석 패널이 신뢰도 0 을 "분석기 응답 없음"으로 추정하던 것 — 이제 서버가 분석마다 대체 결과 여부를 저장해 그대로 표시하고, 추정은 그 이전에 저장된 기록에만 쓴다. Backend: `incident_analyses.degraded` 컬럼.
- **AI 장애 분석 Claude 분석기의 테넌트 LLM 정책 우회**: 테넌트가 장애 분석용 LLM(예: 사내 전용)을 지정해도 전역 분석기가 Claude 면 로그가 외부로 나가던 것 — 이제 테넌트 지정이 우선한다(자동 분석은 클러스터 소유 테넌트 기준). Claude 호출 사용량도 LLM 사용량·테넌트별 사용량에 기록된다. (DESIGN.md D-114)
- **장애 대응 화면에서 조회 실패가 "0건"으로 보이던 문제**: 알람·알림 규칙·K8s 이벤트 목록이 실패하면 "없음"·"수신 미설정"으로, 알림 전역 설정은 "불러오는 중"에
  멈춰 보이던 것. 이제 오류와 다시 시도를 보여준다. (DESIGN.md D-104)
- **알림 규칙 입력**: 담당자·라벨 조건에 쉼표를 칠 수 없어 2명 이상 지정할 수 없던 것, 보존일을 비우면 90 으로 바뀌던 것, 편집 중 설정이 새로고침에 덮이던 것. (D-106)
- **AI 장애 분석 오판·무음 실패**: 30초를 넘기면 아무 표시 없이 초기 안내로 돌아가던 것(이제 150초 + 중지 + 오류 표시), 대상 Pod 를 바꿔도 이전 Pod 로그로
  분석되던 것, LIVE 갱신이 멈춘 듯 보이며 요청만 쌓이던 것, LLM 연결 실패가 정상 "정보" 결과로 보이던 것(자동 분석은 실패로 기록). (D-109·D-110·D-112·D-115)
- **알람 반복 수에 해소가 섞이던 문제**: 해소 수신도 ×N 반복 수를 올리던 것.
- **알람 화면 권한 안내·접근성**: viewer 에게 버튼을 숨기거나 눌러야 403 을 알던 것을 사유와 함께 비활성으로, 펼침·편집·필터를 키보드·스크린리더로 조작 가능하게. (D-105·D-107)
- **다크 계열 테마의 Jira 키 대비**: umber·journal·picasso-portrait 테마에서 Jira 이슈 키가 어두운 바탕 위 진한 파랑(대비 2.2:1)으로 거의 안 보이던 문제. 글자 전용 토큰으로 6:1 이상.
- **버전 관계 그래프의 클러스터 선택과 주소 불일치**: 드롭다운을 바꿔도 주소가 이전 클러스터로 남아 새로고침·공유 시 다른 클러스터가 열리던 문제.
- **연동 결과가 성공처럼 보이던 문제**: Jira 보내기에서 일부 필드 반영 실패가 무시되던 것, Confluence 다시 가져오기 경고가 버려지던 것,
  AI 재생성 실패가 「갱신됨」 으로 보이던 것, 아키텍처 부분 동기화가 성공으로 보이던 것, AI 요약 재생성·온톨로지 영향 분석이 실패해도 표시가 없던 것을 고쳤다.
  주간보고 Confluence 게시 후 페이지 링크가 보이고, ServiceNow·LLM 연결 테스트는 요청 자체가 실패해도 사유가 화면에 남는다.
- **실패해도 아무 표시가 없던 실행 12곳**: 트렌드 지금 수집, 애드온·클러스터 아이템 단건 실행, 플레이북 실행·전체 실행, 심층 점검 단건 실행 2곳,
  Isilon 명령 실행, 장애 분석 시작, Hubble 플로우 조회, tcpdump 인터페이스 조회, 클러스터 아이콘 일괄 생성이 실패 사유를 실행 로그에 남긴다.
- **관리서버 ping 지연 시간이 표시되지 않던 문제**: 응답 키(camelCase) 불일치로 지연 값이 항상 비어 있었다.

## [1.55.1] - 2026-10-15

### Fixed
- **백업 내보내기가 backend 를 OOMKilled 시키던 문제**: Settings → 백업 내보내기가 전체 DB 를 한 워커 메모리에 올린 뒤
  JSON 을 통째로 만들어, 운영 DB 에서는 메모리 한도(1Gi)를 넘어 backend 파드가 죽었다. 이제 테이블을 조금씩 읽어
  바로 흘려보낸다 — 210MB 백업 기준 최대 메모리 1.6GiB → 131MiB. 파일 형식은 같아 기존 백업 복구와 호환된다
  (누락 테이블·오류 목록은 파일 끝에 온다). Backend: `backup_service.iter_export_json`, `GET /backup/export` 스트리밍.
- **backend 워커 수를 배포 설정으로 조정**: 이미지에 고정돼 있던 uvicorn 워커 수(2)를 `WEB_CONCURRENCY` 로 바꿨다 —
  메모리 한도가 빠듯한 환경은 이미지를 다시 빌드하지 않고 k8s base(`backend` env)·helm(`backend.workers`)에서 줄인다.

## [1.55.0] - 2026-10-15

### Changed

- **점검 매트릭스 — 연결 실패를 「위험」 이 아닌 「실행 실패」 로**: kubeconfig 로드 실패·API 서버 연결 불가·TLS 인증서 불일치처럼 클러스터에 붙지도 못한 경우, 셀을 위험으로 칠하거나 대기로 덮지 않고 이전 값을 그대로 둔 채 실패 표식과 「최근 실행 실패 — 원인 보기」 를 붙인다. 실행 로그 마감 줄에 원인별 조치(kubeconfig 재등록·엔드포인트 확인 등)가 나온다. 예외 없이 critical 을 돌려주는 kubectl 기반 점검도 명령이 하나도 성공하지 못하고 stderr 가 연결·kubeconfig·TLS 문제면 같은 수집 실패로 본다. 수집 실패 결과는 클러스터 상태 롤업에서도 빠져 직전 판정이 유지된다. Backend: `DeepCheckOutcome.collection_error`(체커 베이스 `safe_run` 분류), `check_matrix_service` deep_check 분기, `cluster_status_service._latest_group_result`.
- **점검 매트릭스 — 단계 로그 실시간 반영**: 심층 점검의 단계 진입·종료가 끝난 뒤 몰아서가 아니라 진행되는 대로 실행 로그에 쌓인다(「단계 시작 — …」 → 「단계 …: success (…ms)」). Backend: `run_definition_once(on_step=)`.

## [1.54.0] - 2026-10-15

### Added
- **실행 버튼 12개에 실시간 실행 로그 + "로그 보기"**: 버전/설정의 수집 모달 5종(kubeadm 인증서·노드 NIC·etcd systemd·커널 파라미터·
  kubelet 설정), 점검 결과 리뷰의 기본·심층 점검, 클러스터 현황의 점검 실행, LAKE 서비스 목록·상세의 지금 점검, 리소스 추이의 지금 스냅샷,
  배치잡 일괄 실행이 실행 중 단계·대상별 결과·실패 사유를 시각과 함께 바로 보여준다. 응답을 기다리는 동안 경과 시간이 흐르고,
  백그라운드로 넘어가는 실행(심층 점검·스냅샷·배치잡)은 진행을 따라가며 항목별로 기록한다. 로그를 펼쳐 둘지는 화면마다 기억된다.
  그동안 실패해도 아무 표시가 없던 기본 점검·심층 점검·LAKE 점검이 오류 사유를 보여준다. (DESIGN.md D-128, DESIGN_SYSTEM §12.9.1)
  Backend: `POST /health/check/{id}` 응답에 애드온별 요약 `addons[]` 추가. Frontend: `useRunLog` 의 `runLogged`·`pollIntoRunLog` 헬퍼.

### Changed
- **설정 화면 그룹 정리**: 한 줄에 늘어서 있던 탭 15개를 클러스터·서버 / 사용자·접근 / 연동 / 시스템 4묶음의 좌측 목록으로 바꿨다.
  숫자 배지는 실제 개수가 있는 항목에만 남기고(0 고정 배지 11개 제거), 동작하지 않던 "추후 지원" 토글을 지웠다. 라벨을 한국어로
  맞췄고(디버그·Jira 연동 등), 고른 탭이 주소에 남아 새로고침·링크 공유 후에도 그대로 열린다. (D-130)
- **사이드바 메뉴 분류 한 축으로**: "클러스터 · 관측" 같은 작업 유형 그룹과 인프라·네트워크·DevOps 같은 도메인 그룹이 섞여 있던 것을
  하는 일 기준 한 축(관측 / 점검·진단 / 운영 조작 / 구성·자산 / 토폴로지 / 자동화·도구 / 업무 / 지식·문서)으로 다시 묶었다.
  화면 주소는 그대로라 설치해 둔 메뉴·이름 바꾸기·페이지 스타일은 영향이 없다. (D-133)
- **카드 머리줄·페이지 폭 정리**: 카드마다 손으로 그리던 제목+버튼 줄을 카드 헤더 하나로 모으고, 빈 상태 한 줄이나 도움말 한 문단만
  감싸던 카드, 카드 안의 카드를 걷어냈다. 화면 폭은 콘솔(전체 폭)·목록(1600px 좌정렬)·문서(가운데 좁은 폭) 세 가지로 맞춰
  1200~2400px 로 제각각이던 폭이 사라졌다. 점검 항목 상세처럼 넓게 봐야 하는 콘솔 화면이 더 이상 좁지 않다. 카드 제목은 대문자로 바꾸지 않아 클러스터·담당자
  이름이 입력한 그대로 보인다. 다시 들어오지 않도록 고정 폭은 lint 가 막는다. (D-122·D-123)
- **글꼴을 시스템 폰트로 일원화**: 쓰이지 않고 다운로드만 되던 외부 웹폰트(Inter·JetBrains Mono)를 걷어 폐쇄망에서도 같은 글꼴로
  보인다. 큰 숫자는 고정폭 숫자 정렬(`tabular-nums`)을 쓴다. 디자인 문서의 폰트·KPI 서술을 실제 코드와 맞췄다. (D-131·D-134)
- **정상 상태는 회색으로(Phase 2)**: 정상·완료·연결됨·Ready 표시가 더 이상 초록으로 칠해지지 않는다. 색은 경고·위험에만 쓰여
  문제가 바로 눈에 띈다. 클러스터 현황은 위험·경고 클러스터가 먼저 오고, 사이드바 메뉴 아이콘은 모두 기본 색이다. 업무 칸반 단계는
  상태색 대신 구분용 색을 쓰고 완료는 회색이다. 초록은 방금 한 작업의 성공 표시·diff 의 추가·범례가 있는 차트에만 남는다. (DESIGN.md D-119)
- **장식 걷어내기**: 카드 모서리를 하나로 맞추고(작은 둥근 모서리), 마우스를 올리면 들썩이는 효과·그라데이션·반투명 유리 패널·
  큰 그림자를 없앴다. 표 머리글과 라벨의 작은 대문자 꾸밈을 지우고 영어 대문자 제목을 한국어로 바꿨다. 상태 이모지(🟢🟡🔴)와
  ⚠·✓ 문자는 아이콘으로 바꿨다. 상태 글자색은 대비가 보장되는 색으로 통일했다. 다시 들어오지 않도록 lint 가 막는다. (D-121·D-125·D-126·D-132)
- **모든 화면 제목 줄 통일(페이지 헤더 2차)**: 남은 40여 개 화면(클러스터 관리·버전·설정·업무 보드·문서·플레이북·대시보드·관측 지표·
  알람 인박스·K8s 이벤트 등)의 제목을 공용 `PageHeader` 로 바꿨다. 제목이 없던 관측 지표·알람·이벤트·업무 상세/작성·워크플로·서비스
  아키텍처 화면에 제목이 생겼고, 모든 화면의 제목 크기·아이콘 색·뒤로가기 모양이 같다. (DESIGN.md D-117)
- **요약 수치 타일 마무리**: 노드 이미지·CIDR 계산기·클러스터 링크·K8s 상세·백업·파드 용량 화면의 손으로 그린 타일을 공용 `StatTile`
  로 바꾸고, 5칸 이상(인프라 토폴로지 요약, K8s 자원 관리 요약)은 한 줄 표로 바꿨다. 정상 수치는 무채색이다. (D-118)
- **빈·로딩 상태 마무리**: 컴포넌트 18곳과 화면 23곳의 손으로 그린 빈 상태를 공용 `EmptyState` 로, 깜빡이는 회색 박스 로딩을
  `Skeleton` 으로 바꿨다. 오류 문구 색을 위험 상태색 하나로 맞췄다. (D-124)
- **카테고리 색을 차트 토큰으로**: WBS 모듈·워크플로 단계·Q&A 서비스·지식 종류·운영레벨·서비스 카탈로그 칩 등 무지개 고정색을
  테마를 따르는 `--chart-*` 로 바꿨다. 흰 글자 솔리드 칩은 옅은 배경 칩이 됐다. 장식 색 lint 예외 파일이 61→31 로 줄었다. (D-120)
- **표기 통일**: 성공 알림 제목을 "~됨" 으로(87곳), 빈 값을 "—" 로(140곳), 생성 버튼을 "업무 추가"·"명령어 추가"·"노드 추가" 로,
  문장 속 "Pod" 를 "파드" 로 맞췄다. (D-127)

## [1.53.1] - 2026-10-13

### Changed
- **페이지 헤더 표준화 1차**: 공용 `PageHeader`(제목 `text-xl font-semibold`, 아이콘은 회색, 뒤로가기는 텍스트 링크)를
  신설하고 20개 화면을 이관했다 — 배치잡·Cilium 추적·지식 허브·Q&A·WBS·LAKE 서비스(목록/상세)·Pod 병목(목록/상세)·
  CIDR 계산기·인프라 토폴로지·클러스터 상세·운영 점검·일일 점검 리뷰·점검 항목 관리·점검 항목 상세·실시간 로그·
  K8s 자원 관리·K8s 상세 관리·명령어/Q&A 폼. 색 배경 아이콘 타일과 pill 모양 뒤로가기, 3xl 제목이 사라지고 모든
  화면의 제목 줄이 같은 높이·굵기가 된다. (DESIGN.md D-117, DESIGN_SYSTEM §12.12-1)
- **요약 수치 타일 표준화 1차**: 공용 `StatTile`(라벨 작게, 숫자 `tabular-nums`, 색은 경고·위험이고 0 이 아닐 때만)을
  신설하고 Q&A·Cilium 추적·WBS·오늘 할일·문서 관리의 손으로 그린 타일을 바꿨다. 설정 ▸ 클러스터 탭 상단의 상태 KPI 4개는
  클러스터 관리 화면과 중복이라 뺐다. 클러스터 현황 KPI 는 값이 0 이면 회색으로 그린다. (DESIGN.md D-118, §12.12-2)
- **빈 상태·로딩 표시 통일 1차**: "클러스터를 선택하세요"(13개 화면, 5가지 모양)와 "불러오는 중…"(4가지 문구)을 각각 하나로
  모았고, 업무 보드·업무 상세·Q&A·플레이북·지식 허브·멤버 보드·설정 등 22개 화면의 손으로 그린 빈 상태를 공용 `EmptyState`
  로 바꿔 이유와 다음 행동을 함께 보여준다. 플레이북의 영어 빈 상태 문구와 오늘 할일의 이모지를 없앴다. (DESIGN.md D-124, §12.12-6)
- **용어·표기 통일 1차**: 클러스터 현황 화면의 옛 이름 "DEVOPS MANAGEMENT" 와 영어 섹션 제목(Cluster Status 등)을 한국어로,
  "K8S"→"K8s", "Pod 병목 진단"→"파드 병목 진단", "체크 정의"→"점검 정의", "할 일"→"할일", 안내문의 "Settings →"→"설정 →",
  진행 중 표기 "…중..."→"…중…" 으로 맞췄다. 제목이 "개요·필터·정보·요약"뿐이던 카드에 대상 명사를 붙였다. (DESIGN.md D-127, §12.12-11)
- **장식 색 lint**: 상태색만 막던 ESLint 규칙을 blue·orange·violet 등 장식·카테고리 계열까지 넓혔다. 기존 위반 61개 파일은
  allowlist 로 묶어 두고(줄이기만 한다) 새 코드부터 바로 걸린다. 종류 구분 색은 차트 토큰을 쓴다. (DESIGN.md D-120, §12.12-7)

### Fixed
- **클러스터 관리 빈 상태의 등록 버튼이 빈 설정 화면으로 가던 문제**: `/settings?tab=clusters` 가 아니라 실제 탭 id
  `cluster` 로 가고, 설정 화면은 관리자 전용이라 운영자·뷰어에게는 버튼 대신 "관리자에게 요청" 안내를 보인다.
  일일 점검 리뷰의 "기록 없음" 안내가 없는 버튼("Daily Check 실행")을 가리키던 문구를 실제 버튼명으로 고쳤다.
  레거시 운영 점검 콘솔(`/ops-checks`)을 사이드바에서 뺐고(라우트·북마크는 유지, 정본은 `/clusters/:id`),
  `/batch-jobs` 링크·북마크는 홈 첫 탭이 아니라 플랫폼 현황 ▸ 배치잡 서브탭으로 바로 떨어진다. (DESIGN.md D-129)
- **권한 없는 버튼의 접근성 이름 보존** — viewer 등 권한이 없을 때 실행·편집 버튼의 `aria-label` 이 사유 문구로 통째로 바뀌어 스크린리더가 모든 버튼을 같은 이름으로 읽던 문제를 고쳤다. 이제 "지금 실행 — operator 이상 권한이 필요합니다" 처럼 액션 이름 뒤에 사유를 붙인다. Frontend: `useCanOperate().ariaWithHint` 추가, 점검 매트릭스·RBAC·토폴로지·병목 진단·K8s 이벤트 화면 19곳 교체.

## [1.53.0] - 2026-10-13

### Added
- **테마·강조색이 다른 PC 에서도 따라온다**: 고른 바탕 테마와 강조색을 내 계정(서버)에 저장해, 다른 PC·브라우저에서 로그인해도
  같은 테마로 보인다. 이 기능 이전에 고른 테마는 첫 로그인 때 그대로 서버로 옮겨진다. Backend: `home_prefs.theme`/`accent`
  (`PUT /me/home-prefs`, 테마 id 는 모양만 검사·강조색 6종). Frontend: `hooks/useThemeSync`(서버 값 적용 + 바꾼 순간 저장).

## [1.52.1] - 2026-10-13

### Fixed
- **클러스터 API 엔드포인트 허용 대역 우회 경로 2건 차단**: ① 연결 검증을 생략하고 등록하면 업로드한 kubeconfig 의
  server 주소는 검사하지 않아, 허용된 엔드포인트에 대역 밖 server 를 가진 kubeconfig 를 짝지을 수 있었다 — 이제 등록·
  kubeconfig 경로 변경·교체 때 kubeconfig server 도 같은 대역으로 검사하고, 연결 검증은 대역 밖 server 로 인증을 시도하지
  않는다. ② 호스트명 엔드포인트를 DNS 로 풀어 CIDR 과 비교하던 판정은 실제 접속 때 DNS 응답을 바꿔 우회할 수 있어(DNS
  rebinding) 없앴다 — 호스트명은 허용 대역에 그 호스트명(또는 `*.도메인`)을 직접 적어야 허용된다.
  Backend: `routers/clusters.py` `_ensure_kubeconfig_server_allowed`, `services/cluster_endpoint_policy.py`.

## [1.52.0] - 2026-10-13

### Added
- **클러스터 API 엔드포인트 허용 대역**: Settings → 접근 제어에서 CIDR·호스트명 목록을 정하면, 그 밖의 주소로는
  클러스터를 등록하거나 엔드포인트를 바꿀 수 없고 연결 검증도 요청을 보내지 않는다(서버가 임의 주소로 요청을 보내는
  경로 차단). 비어 있으면 제한 없음(기본)이라 기존 동작은 그대로다. 변경은 감사 로그에 남는다.
  Backend: `services/cluster_endpoint_policy.py`, `GET/PUT /ui-settings/cluster-endpoint-allowlist`.
  Frontend: `ClusterEndpointAllowlistSetting`.

### Changed
- **클러스터 순서 저장 조회 1회로**: `POST /clusters/reorder` 가 클러스터마다 1건씩 조회하던 것을 한 번의 조회로
  바꿨다. `ClusterCreate.kubeconfig_content` 주석을 실제 동작(암호화 저장)에 맞게 고쳤다.

## [1.51.0] - 2026-10-13

### Added
- **개인 설정 내보내기/가져오기**: 사용자 메뉴(사이드바 하단 사람 아이콘)에서 내 설정을 파일로 받고, 새 환경·새 PC 에서
  그 파일로 되돌린다. 홈·사이드바·즐겨찾기·터미널 색상·Jira 생성 기본값(서버)과 테마·화면별 보기 설정(브라우저)을 함께
  옮기며, 비밀번호·자격증명은 담지 않는다. 가져오기는 감사 로그(`user.settings_import`)에 남는다. Backend:
  `GET /me/settings-export`, `POST /me/settings-import`(`services/personal_settings.py` 허용 목록). Frontend:
  `lib/personalSettingsFile.ts`, `usePersonalSettingsTransfer`.
- **사이드바·상단바 앱 순서 바꾸기**: "앱 추가" 창 상단 "표시 순서"에서 설치한 앱을 끌어서(또는 키보드로) 옮긴다. 한 항목만
  옮기는 원자적 연산(`installed_apps_move`)이라 다른 기기에서 동시에 앱을 추가·제거해도 서로 덮지 않는다.

### Fixed
- **공용 PC 에서 다른 사람의 테마·화면 설정을 물려받던 문제**: 브라우저에 저장되는 개인 설정(테마·강조색·그룹 접힘·화면별
  보기 모드 등)이 계정 구분 없이 저장돼, 같은 브라우저에서 다른 계정으로 로그인하면 이전 사람 설정이 그대로 보였다. 이제
  로그인할 때 다른 계정 것이 깔려 있으면 보관하고 내 것으로 바꿔 끼운다(창·패널 폭 같은 기기 설정은 그대로). 로그아웃·세션
  만료 시 탭에 기억된 플레이북 SSH 자격증명도 지운다 — 다음 사람이 이전 사람 자격증명으로 실행하던 경로 차단.
  Frontend: `lib/personalStorage.ts`, `authStore.setSession`.

## [1.50.0] - 2026-10-13

### Added
- **AI 개발 리포트 — 모듈별 변화·도입 기술**: 모듈(배포·점검·관측·K8s 운영·자원·네트워크·자산·업무·지식·자동화·플랫폼)
  × 월 커밋 히트맵(칸 클릭 → 해당 월·모듈 PR), 모듈 카드(시작일·커밋·PR·현재 파일/라인·변화 요약·도입 기술), 주요 기술
  도입 타임라인(모듈 필터)과 의존성 전체 이력(추가일·제거 여부)을 추가했다. 모듈 경로 규칙·기술 카탈로그는
  `scripts/report/ai_dev_report_narrative.json`, 의존성·경로 도입일은 git 이력에서 자동 집계한다.
- **AI 개발 리포트 — 향후 로드맵·AI 코딩 활용법**: 제품 상용화와 AI 개발 방식 두 레인의 분기별 로드맵(완료 시 종합 진척도
  예상 포함), 모델 발전 방향 5가지(긴 컨텍스트·장시간 자율 실행·도구 사용·병렬 에이전트·속도/비용 계층) → 활용법 → 이
  저장소 근거 표, DO/DON'T 운영 원칙 슬라이드를 추가했다. 근거 수치는 data.json 에서 계산해 월간 갱신 때 함께 바뀐다.
- **AI 개발 리포트 — 기능 지도·일반 개발 대비 장단점·비용 비교·실무 요청 사례**: 모듈별 화면·API 수와 주요 기능 지도,
  기존 도구에 없어 실무에서 요청해 만든 기능 사례 8건(CHANGELOG 버전 근거), 실측 근거 칩이 붙은 장점·단점 비교,
  일단가(KOSA 2025)·근무일·FTE·AI 구독료·LoC 생산성을 화면에서 바꾸면 즉시 재계산되는 비용 비교(실제 vs 기능 기반·LoC·
  COCOMO II 추정, 산식·출처 표시)를 추가했다. 화면/라우터 목록은 collector 가 `inventory` 로 자동 집계한다.
  팀 발표용 구두 스크립트 `docs/reports/ai-dev-report-script.md` 를 함께 추가했다.
- **AI 개발 리포트 — 총 사용비용 vs 고급 인력 개발비**: AI 총 사용비용(구독료 합계)·총 투입비용(1인 + AI)을 같은 결과물을
  고급 인력(KOSA 2025 직무별 일평균임금 IT아키텍트 492,609원)이 만들었을 때의 개발비·소요 기간과 비교하는 슬라이드를
  추가했다. 단가·팀 인원·구독료를 화면에서 바꾸면 즉시 재계산된다. 발표 스크립트도 26장 순서로 갱신했다.

### Changed
- **AI 개발 리포트 발표 모드 → 페이징**: 세로 스크롤 대신 한 화면에 한 슬라이드만 보이고, ←/→·PageUp/Down·Home/End,
  화면 좌우 버튼, 터치 스와이프로 넘긴다. 넘치는 슬라이드는 화면에 맞게 자동 축소하고(가로 폭을 넓혀 재배치),
  읽을 수 있는 최소 배율 아래로는 줄이지 않고 그 슬라이드 안에서만 스크롤한다. 진행 바·URL 해시가 함께 갱신된다.
- **AI 개발 리포트 슬라이드 제목 명사형 통일**: "모델 세대가 바뀔 때마다 기능 구현 규모가 커졌다" 같은 서술·질문형 제목을
  "모델 세대 변경시마다 커진 기능 구현 규모" 처럼 명사형으로 바꿔 보고서 톤을 맞췄다(HTML·발표 스크립트 공통).

## [1.49.0] - 2026-10-12

### Added
- **사이드바·상단바 조직 기본 앱 구성 + 개인 초기화**: admin 이 Settings → 화면 UI 설정 → "기본 앱 구성"에서
  앱을 직접 고른 적 없는 사용자의 사이드바·상단바 구성을 정한다(이미 고른 사용자는 그대로, 변경은 감사 로그).
  사용자는 "앱 추가" 창의 "기본값으로 초기화"로 언제든 조직 기본 구성으로 돌아간다. Backend:
  `GET/PUT /ui-settings/home-prefs-defaults`, `home_prefs.installed_apps` = `null`(기본값 따름)/리스트(사용자 지정),
  응답 `installed_apps_customized`. Frontend: `DefaultAppsManager`, `AddAppDialog` 초기화 버튼.

### Fixed
- **배포 후 사이드바·상단바 개인 설정이 초기화되던 버그**: 사이드바 설치 목록 이관이 `app_settings` 의 전역
  "1회 실행" 표식에 의존해, 표식이 지워지면(운영 DB 를 가리킨 채 돈 pytest, 구 백업 복원 등) 다음 배포에서
  다시 돌아 개인화 안 한 계정엔 앱 42개가 전부 설치되고 직접 고른 상단바 항목은 지워졌다. 이제 버전 표식이
  계정별 설정 행에 붙어 몇 번을 다시 배포해도 사용자가 고른 목록은 바뀌지 않는다. Backend:
  `_migrate_home_prefs_layout()`(행 단위 `layout_version`, 기존 3단계 이관 대체), 테스트는 DB 이름에 `test` 가
  없으면 실행을 거부(`PEP_TESTS_ALLOW_NON_TEST_DB=1` 로 우회). Frontend: 설정을 아직 못 받은 상태에서 앱 추가/제거를
  눌러 서버 목록 전체를 덮어쓰던 경로 차단.
- **두 기기·탭에서 앱을 동시에 추가/제거하면 한쪽 변경이 사라지던 문제**: 설치 목록을 통째로 저장하던 방식을
  원자적 추가/제거 연산(`installed_apps_add`/`installed_apps_remove`, 서버 행 잠금)으로 바꿨다.
- **사용자 삭제 후 개인 설정이 남던 문제**: 계정 삭제 시 `user_settings` 행도 함께 지운다(같은 id 재사용 시 설정 상속 방지).
  부팅 이관이 개인 설치 목록을 바꾸면 감사 로그(`home_prefs.layout_migrate`)에 추가/제거 항목을 남긴다.
  Jenkins 백엔드 테스트는 `TEST_DATABASE_URL`(테스트 전용 DB)이 있어야만 돌고 실패하면 파이프라인을 멈춘다.

## [1.48.0] - 2026-10-12

### Fixed
- **점검 매트릭스 상용화 재검토 — 권한·데이터·스케줄러 결함 일괄 수정**: 행 "전 클러스터 실행" 이 다른 테넌트에 묶인
  클러스터까지 실행하던 문제, 미리 실행·새 플레이북 대상·수행 로그·항목 상세가 테넌트 범위를 무시하던 문제를 막았다.
  항목 설정 편집 폼이 저장된 임계값/파라미터를 못 읽어 기본값으로 덮어쓰던 문제(응답 키 camelCase 변환)를 고쳤고,
  삭제된 커스텀 카드의 전용 정의가 다른 항목에 섞여 쓰이던 문제, 런북·실행 로그에 애드온 토큰이 그대로 보이던 문제를 고쳤다.
  주기를 새로 넣거나 바꾸면 1분 안에 엉뚱한 시각에 실행되던 문제, 디스패처 중복 발화, 비활성 항목의 자동 실행,
  재시작마다 기본 주기가 다시 붙던 문제, 대기 중이던 일괄 실행이 "워커 재시작" 으로 오인 마감되던 문제를 고쳤다.
  확인창에서 Enter 를 누르면 실행이 두 번 나가던 문제, 셀 실행이 실패해도 "실행했습니다" 가 뜨던 문제도 고쳤다.
  클러스터 상태 계산이 같은 종류의 심층 점검 카드 여러 장을 하나로 접어 최신 1건만 보던 문제(A 위험·B 정상 → 정상),
  여러 백엔드가 동시에 처음 부팅할 때 기본 항목이 두 번 만들어지던 경합, 이력 정리가 하루 25만 행에서 멈춰 대규모 설치본이
  따라잡지 못하던 문제, 배치잡 실행 계획이 K8s API·Ansible 실행기도 SSH 로 적던 문제를 고쳤다.
  Backend: `routers/check_matrix.py`(본문/아이템 경유 operate 검사·`get_cluster_scope`·감사 로그 `check_matrix.*`·입력 길이/NaN 검증),
  `check_matrix_service`(`queue_cell_now`·`start_batch` 중복 방지·`_claim` 조건부 발화·`seed_default_schedules` 1회 시드·
  `delete_dedicated_definition`), `check_matrix_runbook.mask_secrets`. Frontend: `ConfirmDialog` `busy`·Enter 이중 발화 제거.

### Added
- **점검 매트릭스 항목의 클러스터 상태 반영(opt-in)**: 배치잡·플레이북·수동 입력 항목에 「클러스터 상태에 반영」 스위치가
  생겨, 켜면 그 항목의 경고·위험이 클러스터 종합 상태(사이드바 색·열 머리글 점)와 클러스터 상세 원인 목록에 들어간다(기본 꺼짐).
  Backend: `check_matrix_items.affects_cluster_status`, `cluster_status_service.recompute` ④ 단계.
- **플레이북 실행 제한 시간**: `/playbooks` 등록·수정에서 실행 제한 시간(10~1800초)을 정한다 — 예전엔 30초 고정이라
  실제 운영 플레이북이 대부분 timed out 으로 실패했다. 점검 매트릭스 셀 태스크도 그만큼 한도를 늘린다.
  Backend: `playbooks.timeout_seconds`.
- **점검 매트릭스 목록 보기·문제만 보기**: 툴바 「표 / 목록」 으로 영역 → 항목 → 클러스터별 칩의 1열 목록을 고를 수 있다
  (1024px 미만에서는 기본 목록). 「문제만」 은 경고·위험이거나 최근 실행이 실패한 항목만 남긴다.

### Changed
- **점검 매트릭스 실행은 언제나 실시간 로그로**: 셀 "지금 실행" 이 요청 안에서 끝까지 기다리던 동기 방식(오래 걸리면 504)에서
  큐잉 후 즉시 반환으로 바뀌었고, 셀·행·열·항목 상세 어디서 실행하든 같은 실행 로그 창이 열려 대기열 등록 → 실행 시작 →
  대상 해석 → 단계 → 판정이 시각과 함께 2초마다 쌓인다. 표시 설정의 "실행하면 실행 로그 창 자동으로 열기" 로 자동 열림을
  끌 수 있고, 그때도 실행 알림의 "로그 보기" 로 연다. Backend: 수행 `log_lines`. Frontend: `useCheckMatrixLogStore`,
  `useRunFeedback`, `CheckMatrixRunLogPanel`(단일 수행/배치/전체).
- **점검 매트릭스 화면 직관성 개선**: 범례 줄(상태·미실행·실행 중·오래된 결과·최근 실행 실패·핵심 항목), 셀의 마지막 점검
  시각과 오래된 결과 흐림, 최근 실행 실패 표식, 실행 중/대기 셀 스피너를 추가했다. 클러스터 열 머리글은 상태 점과 주기 배지를
  분리했고(예전엔 주기가 꺼진 위험 클러스터가 회색), 실행 버튼은 「▶ 전체」·「▶ 전 클러스터」 처럼 범위를 글자로 적었다.
  주기 입력(`CronInput`)은 입력 즉시 검증·사람 말 설명·다음 실행 3회(KST)·프리셋을 보여 준다. 셀 상세 탭은
  값 입력(수동 항목 첫 탭)·추이 · 이력·실행 주기·실행 계획·실행 기록으로 정리했고, 등록 마법사는 점검 선택 → 설정 →
  테스트·저장 3단계로 줄였다. 비활성 항목은 기본 숨김, 행 순서 변경은 같은 영역 안에서만, 드래그는 Firefox 에서도 동작한다.

## [1.47.0] - 2026-10-12

### Added
- **AI 개발 리포트 (HTML) 월간 자동 갱신**: AI 와 함께 개발한 과정·결과 리포트를 HTML 로 제공한다. 기간 필터,
  월 막대 클릭 시 PR 목록 드릴다운, 모델 세대 구간 조정, 상용화 진척도 가정 조정, PEP 테마 16종 전환, 발표 모드,
  A4 인쇄를 지원한다. 매월 1일 GitHub Actions 가 git 이력으로 수치를 다시 집계해 갱신 PR 을 연다(`chore(report)`
  — 릴리스 대상 제외). 산출물: `docs/reports/ai-dev-report.html`. 스크립트: `scripts/report/`
  (`collect_ai_dev_metrics.py` → `build_ai_dev_report_html.py`, 판단 값은 `ai_dev_report_narrative.json`).
  워크플로: `.github/workflows/ai-dev-report.yml`.

## [1.46.1] - 2026-10-12

### Fixed
- **"앱 추가" 카탈로그에서 접근 제어로 막힌 화면 제외**: Settings → 접근 제어에서 비활성화된 화면이 사이드바·상단바
  "+" 카탈로그에 그대로 나와, 설치해도 "설치됨"으로만 표시되고 레일에는 나타나지 않던 문제를 고쳤다. 카탈로그 하단과
  접근 제어 탭에 "설치는 메뉴 표시일 뿐 권한이 아니다"라는 안내를 추가했고, `installed_apps` 가 접근 제어가 아님을
  `DESIGN_SYSTEM.md`·`docs/SCREENS.md` 에 명시했다. Frontend: `installableApps.ts` `filterSectionsByAccess`.

## [1.46.0] - 2026-10-08

### Added
- **viewer 클러스터 네트워크 정보 숨김 정책**: Settings → 접근 제어에서 켜면 viewer 는 클러스터 관리·사이드바 등에서
  내부 IP·CIDR·bond IP/MAC·호스트명·AS 번호·API 엔드포인트·Prometheus/Alertmanager 주소를 볼 수 없고 Cilium 설정 보기도
  막힌다(이름·지역·운영레벨·상태·노드 수는 유지). admin·operator 는 그대로이고 기본값은 꺼짐이라 기존 화면은 바뀌지 않는다.
  설정 변경은 감사 로그에 남는다. Backend: `services/cluster_network_mask.py`, `GET/PUT /ui-settings/cluster-viewer-mask`,
  `ClusterResponse.network_masked`. Frontend: `ClusterViewerMaskSetting`, 클러스터 관리 화면 숨김 안내.

### Fixed
- **K8s 이벤트 클러스터 필터·테넌트 격리**: kubewatch 이벤트가 항상 "클러스터 미지정"으로 저장돼 클러스터를 고르면
  늘 빈 목록이 나오고, 테넌트에 바인딩된 클러스터의 이벤트가 모두에게 보이던 문제를 고쳤다. 웹훅 URL 에
  `?cluster=<클러스터 이름 또는 id>` 를 붙이면 그 클러스터로 귀속되고, critical 알림은 그 클러스터를 볼 수 있는
  사용자에게만 간다(빈 목록일 때 설정 방법을 화면에 안내). 이벤트 삭제는 operator 이상 + 클러스터 실행 권한이
  필요하고, 확인 창·권한 사유·실패 토스트가 붙었다.
- **알람 확인·삭제·AI 분석의 테넌트 범위**: 다른 테넌트 클러스터의 알람을 확인·삭제·분석 요청하거나 분석 결과를
  읽을 수 있던 문제를 막았다(보이지 않는 알람은 404). "일괄 확인"은 화면 조건(클러스터·심각도·상태·검색어)과 같은
  미확인 알람만 처리하고, 실행 전에 대상 조건을 보여주는 확인 창을 띄운다. 알람 알림(`all` 모드)도 그 클러스터를
  볼 수 있는 사용자에게만 간다. Backend: `routers/k8s_events.py`·`routers/observability.py`,
  `user_notify.restrict_to_cluster_viewers`.

## [1.45.0] - 2026-10-08

### Added
- **클러스터 연결 검증 실시간 스트리밍**: `/cluster-manage` 의 연결 검증이 API server → kubeconfig 인증 → kubectl
  단계를 시작·끝날 때마다 실행 로그에 바로 남긴다(예전엔 최대 수십 초 동안 아무 표시 없이 기다린 뒤 한꺼번에 출력).
  진행 중 버튼을 다시 누르면 검증이 중지되고, 남은 단계는 실행하지 않으며 클러스터 상태도 바꾸지 않는다(감사 로그
  `cluster.verify` status `aborted`). Backend: `POST /clusters/{id}/verify/stream`(SSE — 동기 `/verify` 와 단계·판정
  로직 공유). Frontend: `ClusterManagePage` 가 fetch 스트림으로 소비, 검증 버튼은 진행 중 "검증 중지" 토글.

## [1.44.0] - 2026-10-08

### Added
- **인프라 토폴로지 K8s 동기화·노드 검증 실시간 로그**: "K8s 동기화"가 끝날 때까지 기다리지 않고 kubeconfig 확인 →
  kubectl get nodes(시도별 결과·재시도) → 노드별 신규/갱신 반영 → 신규 노드 자동 검증(체커 단계까지)을 진행되는 대로
  보여준다. 노드 "검증"도 Ready·Pressure·CNI 등 점검 단계가 실시간으로 쌓이고, 검증 모달 안에서 로그를 볼 수 있다.
  DB 에만 저장된 kubeconfig 로도 동기화되며, 등록된 kubeconfig 를 해석할 수 없으면 다른 클러스터를 읽지 않도록 중단한다.
  Backend: SSE `POST /infra-nodes/sync/{cluster_id}/stream` · `POST /infra-nodes/{id}/verify/stream`, 딥체커 `on_step`
  단계 훅. Frontend: `useSyncInfraNodes`/`useVerifyInfraNode` 가 스트림 소비, 공용 `applyRunEvent`·`camelizeKeys`.
- **서비스 토폴로지 "표" 보기·3D 접근성**: 2D/3D 옆에 "표" 보기가 생겨 노드(종류·상태·Pod·재시작·연결 수)·연결·
  실트래픽을 표로 읽고, 노드 이름을 눌러 상세를 열거나 링크 편집의 출발·도착을 고를 수 있다(키보드·스크린리더 대체 뷰).
  검색어가 있으면 일치 노드와 그 연결만 남긴다. 3D 보기에는 "표로 보기"·"화면 맞춤" 버튼과 조작 안내가 붙었다.
  Frontend: `components/topology/TopologyTable.tsx`, `Topology3D`, `ServiceTopologyPage`.

## [1.43.0] - 2026-10-08

### Added
- **서비스 토폴로지 노드 검색·경고 목록·"원인 후보" 요약**: 큰 그래프에서 이름(또는 kind)으로 노드를 찾으면 일치하지
  않는 노드가 흐려지고 Enter 로 첫 노드를 연다. 경고는 마우스를 올려야 보이던 툴팁 대신 펼치는 목록이 되었고, 그래프 조회
  실패 시 "다시 시도" 버튼이 생겼다. 링크 편집은 2D 에서만 하도록 자동 전환한다. Pod 병목 상세는 문제 있는 probe 를 심각도
  순 "원인 후보" 칩으로 먼저 보여준다. 인프라 토폴로지 Trace 패널은 기본 접힘이고, 랙은 가로 스크롤 대신 줄바꿈 그리드로
  나열하며, 지연·오류 근거가 없으면 "병목 의심 홉" 경고를 띄우지 않고 경로가 없으면 안내한다.
  Frontend: `ServiceTopologyPage`·`TopologyCanvas`·`InfraTopologyPage`·`PodBottleneckDetailPage`.

## [1.42.0] - 2026-10-08

### Added
- **실행 버튼 실시간 로그 + "로그 보기" (Pod 병목·인프라·서비스 토폴로지)**: Pod 병목 "지금 진단"이 probe 가
  끝나는 순서대로 단계·결과·권고를 실시간으로 보여준다(예전엔 최대 6초간 "진단 중…"뿐). 로그를 펼쳐 두면 완료 후
  "결과 상세 보기"로 이동하고, 접어 두면 예전처럼 바로 상세로 간다. 인프라 토폴로지의 K8s 동기화·노드 검증·Trace 와
  서비스 토폴로지 실트래픽 수집도 요청·결과 요약·오류·소요 시간을 실행 로그 패널에 남긴다. "로그 보기" 선택은
  화면별로 기억한다. Backend: `POST /pod-bottleneck/run/stream`(SSE, 테넌트 접근 판정 포함). Frontend: 공용
  `RunLogPanel`·`useRunLog`·`useLogPref`·`lib/sse.ts`.

### Fixed
- **토폴로지·Pod 병목 화면 접근성·테마 정리**: Trace·병목 진단 폼을 Enter 로 실행할 수 있고 입력마다 라벨이
  연결된다. 토글 버튼이 눌림 상태를 보조기기에 알리고, 아이콘 닫기 버튼에 이름이 생겼다. 상태를 색만이 아니라
  글자·아이콘으로도 표시하고, 엣지 범례가 실제 선 모양(점선 등)을 보여준다. OS 의 "동작 줄이기" 설정이면 트래픽
  흐름 애니메이션을 멈춘다. 고정 색(주황·파랑·보라 등)을 테마 토큰으로 바꿔 16개 테마에서 색이 맞고, 버튼·카드
  모서리를 표준으로 맞췄다. 그래프를 끌 때 "잡기" 커서가 실제로 바뀐다. 병목 상세의 명령·원본 JSON 은 복사 피드백이
  있는 로그 뷰어로 보여준다. Frontend: 토폴로지·Pod 병목 페이지/컴포넌트, `usePrefersReducedMotion`.
- **인프라 노드 값을 지울 수 없고 두 번째 노드 추가가 막히던 문제**: 노드 편집에서 CPU/RAM/Disk·랙·스위치를 비우면
  예전엔 기존 값이 그대로 남았는데 이제 실제로 지워진다. 빈 문자열이 저장돼 이름 없는 랙/스위치 그룹이 생기던 것도
  "(미지정)" 으로 묶인다(기존 데이터는 부팅 시 정리). 클러스터 정보(IP·설명) 자동입력은 첫 노드에만 적용해 모든
  노드가 같은 IP·메모를 갖거나 hostname 중복(409)으로 추가가 막히던 문제를 없앴다.
  Backend: `schemas/infra_node.py`(공백→NULL), `routers/infra_nodes.py`, `main.py` 마이그레이션. Frontend: `InfraTopologyPage`.
- **토폴로지·Pod 병목 화면이 클러스터를 바꿔도 이전 결과를 들고 있던 문제**: 인프라 토폴로지는 동기화·Trace 결과를,
  서비스 토폴로지는 선택·링크 편집·namespace 를 클러스터 변경 시 초기화한다. 서비스 토폴로지는 링크를 추가할 때마다
  옮겨 둔 노드 배치가 초기화되던 것을 유지하고, 새로고침이 실트래픽도 다시 모으며 조회 시각을 보여준다. Pod 병목은
  "전체 클러스터"를 골라도 원래 클러스터로 되돌아가던 문제를 고치고, 진단 이력을 50건 이후로도 "더 보기"로 볼 수 있으며
  전체 보기에서 행마다 클러스터명을 표시한다.
  Frontend: `InfraTopologyPage`·`ServiceTopologyPage`·`TopologyCanvas`·`PodBottleneckPage`·`usePodBottleneck`.
- **서비스 토폴로지 삭제 확인·드래그 오작동·키보드 접근성**: 링크·외부 노드 삭제가 확인 없이 즉시 실행되던 것을
  확인 다이얼로그(대상 표기)로 바꿨다. 노드를 끌어 옮기다 놓으면 click 이 따라 발화해 링크 편집 모드에서 시작 노드로
  잡히던 버그를 5px 이동 임계값으로 막았다(배경 팬 후 선택이 풀리던 것도 동일). 그래프 노드는 Tab/Enter/Space 로
  선택할 수 있고(포커스 링·상태 포함 `aria-label`, Esc 로 선택 해제), 줌 컨트롤은 실제 `<button>` 이 됐다.
  인프라 토폴로지 노드 카드의 편집·삭제 버튼은 키보드 포커스·터치 기기에서도 보인다.
  Frontend: `ServiceTopologyPage`·`TopologyCanvas`·`NodeDetailPanel`·`InfraTopologyPage`.
- **인프라 토폴로지·Pod 병목 진단의 "조용한 실패" 정리**: ① 두 사람이 같은 노드를 동시에 수정하면(낙관적 락 409)
  오류 객체를 그대로 렌더하다 화면 전체가 백지가 되던 크래시를 "다른 사용자가 먼저 수정했습니다" 안내로 바꿨다.
  ② K8s 동기화가 생성·갱신·실패 건수와 오류 목록을 버리던 것을 요약 배너로 보여주고(신규 0건이어도 결과가 보인다),
  노드 삭제가 실패해도 모달만 닫혀 성공한 것처럼 보이던 것을 사유와 함께 모달에 유지하며, 노드 목록 조회 실패가
  "노드가 없습니다"로 오인되던 것을 오류 상태와 "다시 시도"로 바꿨다. ③ Pod 병목 진단은 실행·삭제 버튼에 권한 표시
  (viewer 비활성+사유)를 넣고, 삭제 실패를 배너로 알리며 삭제 중 중복 클릭을 막고, 실행 실패는 서버 사유를 보여준다.
  Frontend: `InfraTopologyPage`·`PodBottleneckPage`·`PodBottleneckDetailPage`.
- **클러스터 생성 시 kubeconfig 경로 검증** — 경로로만 지정한 kubeconfig 가 실제 kubeconfig(YAML, `clusters` 항목 포함)인지 등록 시점에 확인한다. 연결 검증 생략(`skip_connectivity_check`)으로 등록해도 동일하게 적용돼, kubeconfig 조회 API 를 통해 임의 파일이 노출되는 우회로를 막는다.
  Backend: `routers/clusters.py` (`create_cluster`).
- **사이드바 하단 flyout 잘림** — 좌측 하단 도움말·사용자 아이콘 hover 시 뜨는 패널이 약 92px 로 잘려 보이던 문제. Frontend: `FlyoutShell` 이 실제 높이를 측정해 화면 안으로 끌어올린다.

## [1.41.2] - 2026-09-30

### Added
- **대형 클러스터 자원 집계 준실시간 롤링 갱신 (`/k8s-allocation`)**: 화면을 연 대형(namespace 모드) 클러스터는
  Celery 가 매분 **가장 오래된 네임스페이스부터** 시간 예산(기본 40초)만큼 다시 모아 NS 누적기를 신선하게 유지하고,
  전 NS 가 모이면 개요 스냅샷을 게시한다. 화면은 재집계 없이 1분마다 저장된 결과를 읽어 규모와 무관하게 즉시
  뜨고, 상단에 "NS 롤링 갱신 중 · 가장 오래된 NS 데이터 n분 전" 으로 데이터 나이를 보여준다. 새로고침도 최근
  5분 내 모은 NS 는 재사용해 오래된 NS 만 다시 모은다. 실패한 NS 는 직전 값을 유지하고 다음 틱에 재시도한다.
  Backend: `services/k8s_alloc_rolling.py`, Celery `k8s-alloc-rolling-dispatcher`(`dispatch_k8s_alloc_rolling` →
  `refresh_k8s_alloc_rolling_one`, 클러스터당 Redis 락), `K8S_ALLOC_ROLLING`(viewed|always|off)·`ROLLING_BUDGET`·
  `ROLLING_MIN_AGE`·`ROLLING_ACTIVE_TTL`·`NS_REUSE_MAX_AGE`, 응답 `rolling`·`ns_oldest_at`. 효율화 수집의 NS 단위
  순회 결과도 롤링 캐시에 저장한다. Frontend: 롤링 안내·데이터 나이 표시, 롤링 중 비강제 주기 재조회.

## [1.41.1] - 2026-09-30

### Fixed
- **인프라·서비스 토폴로지 변경 동작에 역할·테넌트 게이팅 추가 (보안)**: 인프라 노드 API 는 클라이언트가 보내는
  `X-API-Scopes` 헤더 문자열만 검사했고, 서비스 토폴로지 링크·외부 노드 API 는 아무 검사도 없어 viewer 나 다른
  테넌트 사용자도 노드·링크·외부 노드를 만들고 지울 수 있었다(특히 `link_id`/`node_id` 경로는 클러스터 판정이 빠져
  있었다). 이제 변경(생성·수정·삭제·검증·동기화)은 operator 이상만 가능하고, 소유 클러스터의 테넌트 바인딩까지
  서버가 판정한다. 화면에서도 viewer 는 관련 버튼이 비활성으로 보이고 사유가 툴팁으로 나온다.
  Backend: `routers/infra_nodes.py`·`routers/service_topology.py`(`require_operator` + `require_cluster_access`).
  Frontend: `InfraTopologyPage`·`ServiceTopologyPage`·`NodeDetailPanel`(`useCanOperate`).
- **인프라 노드 삭제가 항상 500 으로 실패하던 버그**: 삭제 감사 로그(`topology_audit_logs.scope` `VARCHAR(20)`)에
  24자짜리 `infra_topology.force_fix` 를 넣다가 `value too long` 으로 INSERT 가 실패해, 권한이 있어도 노드를 지울 수
  없었다(화면은 오류를 삼켜 모달만 닫혔다). 컬럼을 `VARCHAR(40)` 으로 넓히고 구버전 DB 는 부팅 시 자동 확장한다.
  Backend: `models/topology_audit_log.py`, `main.py` 마이그레이션.
- **클러스터 연결 검증 감사 로그** — `POST /clusters/{id}/verify` 실행이 `cluster.verify` 로 감사 로그에 남는다(단계별 ok/fail/skip 결과와 클러스터 상태 전이 기록, 에러 원문은 제외). 검증은 `cluster.status` 를 갱신하는 동작이라 누가 언제 돌렸는지 추적할 수 없던 공백을 메웠다.
  Backend: `routers/clusters.py`.

## [1.41.0] - 2026-09-29

### Added
- **테넌트별 백그라운드 실행 상한 · 감사 로그 테넌트 귀속 (멀티테넌시 5단계)**: Settings ▸ 테넌트 정보에 **동시 실행 상한**을
  지정하면, 그 테넌트가 소유한 클러스터(operate 바인딩 우선)에 대한 배치잡·운영 점검·점검 매트릭스 일괄 수행·심층 점검·효율화
  적용이 그 수만큼만 동시에 돈다. 넘치는 실행은 워커를 붙잡지 않고 15초마다 재시도하며 기다리고(최대 약 1시간, 점검 매트릭스는 stale 마감 전인 20분), 대기 사유는
  각 실행 로그(효율화 run 로그·매트릭스 수행 메시지·운영 점검 항목 메시지)와 새 **실행 슬롯** 카드(실행 중/대기, 5초 갱신)에
  보인다. 대기 초과 시 실행 이력에 실패로 남는다. 주기 모니터링·수집은 제한하지 않고, 상한이 없거나 Redis 가 없으면 제한 없음.
  감사 로그 각 행에는 **귀속 테넌트**가 기록되고(대상 테넌트 → 클러스터 바인딩 → 행위자 단일 소속 순으로 추정, 이름 스냅샷),
  Settings ▸ 감사 로그에 테넌트 열·필터가 생겼다. Backend: `services/tenant_concurrency.py`(`acquire_run_slot`, Redis ZSET
  슬롯), `tenants.max_concurrent_runs`, `audit_logs.tenant_id`/`tenant_name`(`_safe_add_column`), `GET /tenants/run-slots`,
  `GET /audit-logs?tenant_id=`. Frontend: `TenantManager` `TenantRunSlotsCard`, `AuditLogManager`.

## [1.40.0] - 2026-09-29

### Added
- **메트릭 카드 공유 범위 · 테넌트별 LLM 라우팅/사용량 (멀티테넌시 4단계)**: PromQL 메트릭 카드 추가/수정 모달에 "공유 범위"가
  생겨, 테넌트 전용 카드는 그 멤버·admin 대시보드에만 보인다(목록·단건·쿼리·스파크라인·`/query/all` 캐시 응답까지).
  Settings ▸ 테넌트에 **LLM 라우팅** 카드가 생겨 용도별(챗봇·장애 분석·리뷰·아키텍처 문서·트렌드) 프로필을 테넌트마다 따로
  지정할 수 있고, 멤버가 Agent 채팅을 쓰면 전역 라우팅 대신 그 프로필을 쓴다(테넌트 전용 키 프로필로 비용 분리). 임베딩은
  pgvector 호환 때문에 제외. 테넌트 목록에 최근 24h LLM 호출 수가 보인다. 지정하지 않으면 동작 변화 없음.
  Backend: `metric_cards.tenant_id`, `tenants.llm_routing`(`_safe_add_column`), `services/llm/service.py`(`llm_tenant_context`·
  `effective_route`·테넌트 사용량 `llm:tstats`), `tenant_scope.resolve_llm_tenant`, `PUT /tenants/{id}/llm-routing`·
  `GET /tenants/llm-usage`. Frontend: `AddMetricCardModal`, `TenantManager` `TenantLlmRoutingCard`.
- **업무·지식 데이터 테넌트 공유 범위 (멀티테넌시 3단계)**: 업무 항목·프로젝트·업무 가이드·운영 노트·마인드맵 작성/수정 폼에
  "공유 범위"가 생겼다. `전체 공유`(기본, 기존 데이터 전부)가 아니라 테넌트를 고르면 그 테넌트 멤버와 admin 만 목록·상세·검색에서
  보고 수정할 수 있다(그 외에는 404). 비공개 프로젝트 안의 업무 항목은 프로젝트 멤버에게만 보이고, 비공개 프로젝트를 지우면 소속
  항목이 테넌트를 물려받아 공개로 풀리지 않는다. 데이터가 남은 테넌트는 삭제가 409 로 막힌다. 테넌트를 쓰지 않으면 폼·동작 변화 없음.
  Backend: `services/tenant_scope.py`(`TenantScope`·`work_item_visibility`), 5개 테이블 `tenant_id`(`_safe_add_column`, FK RESTRICT),
  `auth/deps.get_tenant_scope`, `GET /tenants/mine`. Frontend: `components/common/TenantScopeSelect.tsx`.

## [1.39.0] - 2026-09-29

### Added
- **점검 매트릭스 대상 중복 표시**: 실행 방식(K8s API/kubectl/HTTP/Ansible 등)이 달라도 실제로는 같은
  컴포넌트(예: etcd)를 여러 곳에서 중복 점검하고 있다는 것을 알 수 없던 문제를 해소했다. 항목 수정에서
  "점검 대상"(자유 입력, 예: etcd/node/api-server)을 지정하면, 같은 대상을 **서로 다른 실행 방식**으로
  점검하는 다른 항목이 있을 때만 매트릭스·항목 상세에 "중복 N" 배지가 뜬다(같은 실행 방식끼리는 표시하지
  않아 오탐을 피한다). etcd/node/CoreDNS/인증서처럼 실제로 겹치는 것이 확인된 항목은 기본값이 자동으로
  채워진다. Backend: `check_matrix_items.target_key`, `check_matrix_service._target_duplicate_map()`.
  Frontend: `CheckMatrixItemFormModal`, 신규 `TargetDuplicateBadge`.
- **테넌트 기반 클러스터 조회 격리 (멀티테넌시 2단계)**: 테넌트에 바인딩된 클러스터는 이제 바인딩 멤버(read/operate)에게만
  **보인다**. 클러스터 목록·사이드바·대시보드 요약·점검 매트릭스 그리드·점검 이력·K8s 이벤트·알람·플레이북 목록에서
  빠지고, 경로에 클러스터가 들어간 조회 API 는 read 권한이 없으면 403 이다. 실행 버튼은 `useCanOperate(clusterId)` 로
  권한이 없으면 미리 비활성화되고 사유가 표시된다(RBAC 패널·점검 셀 상세). 바인딩이 없으면 동작 변화 없음.
  Backend: `services/cluster_access.py`(`hidden_cluster_ids`·`ClusterScope`, 경로 GET=read), `auth/deps.get_cluster_scope`,
  `main.py` `_cluster_scoped` 대상 17개 라우터 추가. Frontend: `hooks/useCanOperate.ts`(`useMyClusterAccess`).
- **테넌트 기반 클러스터 실행 권한 (Settings ▸ 테넌트, 멀티테넌시 1단계)**: 테넌트(팀)에 사용자를 넣고 클러스터를
  `operate`(실행·변경) / `read`(조회) 로 바인딩하면, 그 클러스터의 Pod exec·k9s·노드 SSH·etcdctl·mc·일괄 실행·리소스
  변경·노드 라벨·RBAC 발급·효율화 적용/롤백·배치잡/플레이북/클러스터 아이템 실행은 바인딩된 테넌트 멤버만 할 수 있다.
  바인딩이 없는 클러스터는 지금처럼 열려 있고(기존 설치 영향 없음), admin 은 항상 허용, 멤버십은 권한을 좁힐 뿐 넓히지 않는다.
  Backend: `models/tenant.py`(`tenants`/`tenant_members`/`cluster_bindings`), `services/cluster_access.py`, `routers/tenants.py`,
  `main.py` `_cluster_scoped` 의존성. Frontend: `TenantManager`, 터미널 close code `4413` 안내.
- **클러스터 관리 연결 검증 버튼** — 행/카드의 방패 버튼으로 API server → kubeconfig 인증 → kubectl 을 점검하고 단계별 성공/실패/건너뜀을 "로그 보기" 실행 로그에 남긴다(재수집·IP 수집 로그와 같은 패널). 검증 결과로 클러스터 상태가 갱신된다.
  Frontend: `ClusterManagePage`, `ClusterTableRow`, `ClusterCard`.

### Fixed
- **클러스터 관리 보안·감사 보강** — kubeconfig 저장 전에 YAML 구조와 서버 주소(API Endpoint 일치)를 검증하고, 수정 API 로 `status` 를 임의 지정하거나 kubeconfig 가 아닌 파일을 `kubeconfig_path` 로 지정하지 못하게 막았다. 클러스터 수정·kubeconfig 조회/교체가 감사 로그(`cluster.update`, `cluster.kubeconfig.read`, `cluster.kubeconfig.update`)에 남는다.
  Backend: `routers/clusters.py`, `schemas/cluster.py` (`ClusterUpdate.status` 제거).

## [1.38.0] - 2026-09-29

### Added
- **대형 클러스터 NS 단위 자원 수집 (`/k8s-allocation`)**: 노드 50개 이상 클러스터는 개요를 네임스페이스 단위로
  병렬 수집한다(NS 마다 Pod 목록 + NS 단위 Pod metrics). ① 활성 Pod 6000개를 넘으면 비어 있던 **실사용량(usage)이 대형
  클러스터에서도 표시**된다 ② 한 NS 의 조회 실패·절단은 그 NS 만 빠지고 페이지 상단에 "네임스페이스 n개 수집 실패" 로
  안내된다 ③ 완료한 NS 는 Redis 에 남아, 집계하던 파드가 죽어 다른 파드가 인계하면 **처음부터가 아니라 이어서** 모은다
  ④ 진행은 "네임스페이스 12 / 340 수집 완료" 로 보인다. 작은 클러스터는 기존 방식 그대로(요청 수 최소).
  Backend: `routers/k8s_allocation.py`(`_collect_by_namespace`, 공용 누적기 `_add_pod`/`_merge_acc`, 응답
  `collect_mode`·`failed_namespaces`, `K8S_ALLOC_COLLECT_MODE`·`NS_MODE_MIN_NODES`·`NS_WORKERS`·`NS_RESUME_TTL`),
  `services/snapshot_jobs.py`(인계 시 `Progress.resume_since`). Frontend: 페이지 상단 실패 NS 안내·진행 단계 문구.

## [1.37.6] - 2026-09-29

### Fixed
- **백업 export 가 viewer 에게도 열려 있던 권한 구멍 (Settings ▸ 백업 / 복구)**: `GET /backup/export`·`/backup/meta` 가
  인증만 요구해, viewer 도 `include_sensitive=true` 로 복호화된 kubeconfig·자격증명이 담긴 전체 백업을 받아갈 수 있었다.
  이제 import 와 같이 admin 전용이고, export 는 성공·실패 모두 감사 로그(`backup.export`)에 남는다. admin 이 아니면 탭에
  "관리자 전용" 안내가 나온다. Backend: `routers/backup.py`. Frontend: `BackupRestorePanel`, 감사 로그 필터.
- **Settings "접근 제어"가 API 에는 적용되지 않던 문제**: 화면을 막아도 같은 데이터를 주는 API 는 인증만 통과하면 응답했다
  (UI 숨김일 뿐 격리가 아니었다). 이제 인증 라우터 공통 의존성이 화면 전용 API(`/mindmaps`, `/ontology`,
  `/clusters/{id}/rbac`, `/clusters/{id}/etcdctl/run` 등 14개 화면)를 같은 규칙으로 403 차단한다. 여러 화면이 공유하는
  API 는 대상에서 뺐다. Backend: `app/auth/feature_access.py`(`FEATURE_API_PATTERNS`·`enforce_feature_access`), `main.py` `_auth`.

## [1.37.5] - 2026-09-28

### Fixed
- **대형 클러스터 자원 집계가 "집계 중 · 0 Pod 처리됨"에서 멈추던 문제 (`/k8s-allocation`)**: 376노드·3만 Pod
  클러스터에서 노드/네임스페이스/비효율 랭킹 탭이 끝나지 않았다. 원인은 둘이다. ① Pod 전수 순회가 kubernetes 모델
  역직렬화(500개 페이지당 약 2.5초 CPU)를 거쳐 집계 1회가 수 분 걸리며 웹 파드를 불안정하게 만들었다 — 이제 노드/NS/Pod 을
  원본 JSON 으로 읽는다(파싱 CPU 약 70배 감소 — 376노드·3만 Pod 개요 집계 1회 약 195초 → 약 11초, 결과는 동일). ② 집계하던 파드가 롤링 배포·OOM·liveness 로
  죽으면 "집계 중"이 최대 30분 멈춰 있었고 새로고침도 먹지 않았다 — 이제 집계 파드가 heartbeat 를 뛰고, 90초 끊기면 다른 파드가
  이어받는다(인계당한 계산은 기록을 멈춤). 진행 카드에는 현재 단계(노드 목록 / Pod n번째 페이지 / 실사용량)도 표시한다.
  Backend: `services/k8s_paging.py`(`raw`·`on_page`), `routers/k8s_allocation.py`(`K8S_ALLOC_RAW_LIST`·`K8S_ALLOC_HEARTBEAT_TIMEOUT`·
  응답 `phase`), `services/snapshot_jobs.py`(heartbeat·인계·`SnapshotSuperseded`). Frontend: `SnapshotProgressCard` `detail`.

## [1.37.4] - 2026-09-28

### Fixed
- **릴리즈 자동화 — 태그 push 가 `release.yml`(GHCR 이미지 + GitHub Release)을 트리거하지 못하던 문제**:
  `auto-release.yml` 이 `vX.Y.Z` 태그를 기본 `GITHUB_TOKEN` 으로 push 하는데, GitHub 가 `GITHUB_TOKEN`
  으로 발생한 push 이벤트는 다른 워크플로우를 재귀적으로 트리거하지 않도록 막고 있어(안내된
  `RELEASE_PAT` 시크릿도 미등록) 15개+ 태그가 push 됐음에도 `release.yml` 실행 이력이 0건이었다
  (GHCR 이미지 미태깅, GitHub Release 0개). 태그 push 직후 `gh workflow run release.yml -f
  tag=vX.Y.Z` 로 `workflow_dispatch` 를 직접 호출하도록 바꿔 우회했다(명시적 API 호출은 재귀
  제한 대상이 아니라 `RELEASE_PAT` 없이도 동작). `release.yml` 자체도 `workflow_dispatch`(수동
  백필용 `tag` 입력)를 받도록 확장하고, 버전 태그 계산을 `github.ref_name` 대신 명시적으로 뽑아
  두 트리거 경로 모두에서 동일하게 동작하게 했다.

## [1.37.3] - 2026-09-28

### Fixed
- **K8s 상세 관리 목록이 다른 화면에서 바꾼 내용을 늦게 보여주던 문제 · 이벤트 폴링 완화**: 목록 캐시 무효화가
  탐색기의 scale/restart/delete 에만 걸려 있어, K8S 효율화 적용·노드 라벨 편집·RBAC 발급·배치잡 Job 정리처럼 다른 곳에서
  바꾼 내용은 최대 30초 늦게 보였다. 이제 PEP 가 대상 클러스터에 보내는 모든 쓰기(POST/PUT/PATCH/DELETE)가 그 apiserver 의
  목록 캐시를 자동으로 무효화하고(모든 replica·워커 공유), kubectl 로 지우는 배치잡도 명시적으로 무효화한다. 리소스 상세의
  이벤트 탭은 15초 → 30초 갱신(탭이 숨겨지면 중지)으로 줄이고 서버 캐시로 같은 오브젝트를 보는 사용자들의 조회를 1회로 합쳤다.
  Backend: `services/k8s_list_cache.py`(신규), `k8s_client_pool`·`k8s_resources`·`batch_jobs/k8s_job_cleanup`. Frontend: `DetailDrawer`.
- **클러스터 자동 업데이트가 hostname·maxPod 를 건너뛰던 버그**: 노드 IP 가 /16 보다 넓게 흩어져 있거나
  IPv4 InternalIP 가 없어 Node CIDR 추정에 실패하면, 정의되지 않은 변수(`node_ips_only`) 참조로 NameError 가 나
  "nodes 조회 실패" 라는 엉뚱한 경고와 함께 뒤이은 hostname·maxPod 갱신이 조용히 빠졌다. 이제 CIDR 추정 실패만
  경고하고 나머지 필드는 정상 반영한다. Backend: `routers/clusters.py` `auto_update_cluster`.

## [1.37.2] - 2026-09-26

### Fixed
- **대상 apiserver 보호 (동시 호출 상한 · watch cache · 파드 페이지 조회 · APF 가이드)**: PEP 전체(API replica +
  Celery 워커)가 한 클러스터로 동시에 보내는 요청 수를 Redis 세마포어로 제한한다(`K8S_CLUSTER_MAX_INFLIGHT`, 기본 8 —
  초과분은 PEP 가 기다리고 대기 초과는 503 + 사유). 노드·네임스페이스 등 작은 cluster-scoped 목록은 `resource_version=0`
  으로 apiserver watch cache 에서 읽어 etcd quorum read 를 없앴다. `/k8s-manage` 파드 목록은 200건 페이지 + 무한 스크롤로
  첫 화면이 빨라졌고, 기존 1000개 상한에 잘리던 파드도 끝까지 볼 수 있다. K8S 효율화 수집 디스패처에도 점검 매트릭스와
  같은 랜덤 지터(`K8S_DISPATCH_JITTER_SECONDS`)를 적용했다. 대상 클러스터에 적용할 PEP 전용 APF FlowSchema/PriorityLevel
  매니페스트(`k8s/target-cluster/pep-apf.yaml`)와 가이드(`docs/K8S_APISERVER_PROTECTION.md`)를 추가.
  Backend: `services/k8s_concurrency.py`(신규), `k8s_client_pool`·`k8s_resources`·`celery_app`. Frontend: `PodsPanel` 무한 스크롤.

## [1.37.1] - 2026-09-26

### Added
- **피카소·후안 그리스 테마 (바탕 4종)**: 그림 팔레트로 만든 자체 색 고정 바탕 4종을 추가했다 —
  〈소녀의 머리〉 `picasso-girl`(석고 회백 + 움버, 라이트), 〈소녀의 초상〉 `picasso-portrait`(에메랄드 + 페리윙클 +
  마룬 사이드바, 다크), 〈바이올린〉 `picasso-violin`(분필 흰색 + 바이올렛 + 초콜릿 사이드바, 라이트), 후안 그리스
  〈기타〉 `gris-guitar`(민트 + 데님 블루 + 네이비 사이드바, 라이트). 글자 대비 5.0:1 이상, 입력 테두리 3.2:1 이상.
  Frontend: `index.css`, `themeStore.ts`, 사용자 메뉴·테마 갤러리.

### Fixed
- **대상 K8s 호출 안정성·성능 개선 (공용 클라이언트 풀)**: 느려진 apiserver 앞에서 백엔드가 멈추거나
  부하를 키우던 문제를 막는다. 모든 K8s 조회가 클러스터별 공유 `ApiClient` 를 재사용해 매 요청 TLS
  핸드셰이크·kubeconfig 파싱·exec 인증 플러그인 실행이 사라지고, `_request_timeout` 을 빠뜨린 호출
  (리소스 탐색기 목록/YAML·노드·CRD 등)에도 기본 타임아웃(connect 5s / read 30s)이 걸린다. urllib3 기본
  `Retry(3)` 이 read timeout 난 LIST 를 3번 더 보내던 증폭도 read 재시도 0 으로 막았다.
  전역 `config.load_kube_config()` 로 동시 요청이 **다른 클러스터로 새던 race** 와, 토폴로지 추적이
  kubeconfig 파일이 사라지면 조용히 PEP 자신의 클러스터를 조회하던 오답도 함께 제거.
  Backend: `services/k8s_client_pool.py`(신규), 라우터·체커·서비스의 클라이언트 생성부 일원화.
- **K8S 관리 화면 진입 부하 감소 (`kind-availability`)**: 종류 가용성 프로브가 약 40종을 `limit=1000`
  으로 전부(Secret·ConfigMap 본문 포함) 받아오던 것을 `limit=1` + `remainingItemCount` 로 바꿔 개수는
  오히려 정확해졌다. 결과는 클러스터 단위로 5분 캐시(replica 간 Redis 공유, 부분 결과는 1분)하고,
  25초 예산이 `ThreadPoolExecutor` 종료 대기 때문에 무시돼 60초 타임아웃이 나던 버그도 수정(예산 15초).
- **K8s 상세 관리 목록 체감 속도 개선 (서버 캐시 + 역직렬화 생략)**: 리소스 목록·노드·파드 목록이 짧은
  서버 캐시(fresh 5초 / stale 30초, stale-while-revalidate)를 거쳐 재진입·탭 전환이 즉시 뜨고, 같은 목록을
  여러 사용자·탭이 동시에 열어도 apiserver LIST 는 1회로 합쳐진다(single-flight). scale/restart/delete/
  YAML 적용/cordon/drain 직후에는 해당 클러스터 캐시가 Redis 세대 값으로 **모든 replica 에서** 무효화되고,
  패널의 새로고침 버튼은 캐시를 건너뛴다. 응답은 원본 JSON 을 그대로 읽어(모델 역직렬화 생략) 파드 1000개
  기준 파싱+행 생성이 약 3.3초 → 0.1초로 줄었다.
  Backend: `services/swr_cache.py`·`services/k8s_raw.py`(신규), `routers/k8s_resources.py`.
  Frontend: `K8sManagePage` 새로고침 버튼 → `refresh=true`.
- **점검 매트릭스 cron 최소 간격 검증 우회 버그**: 클러스터 열/셀/점검 정의 cron 저장 시
  "최소 5분 간격" 을 검사하던 `validate_cron_min_interval()` 이 base 시각 이후 **첫 두 실행
  시각의 간격만** 봐서, 한 필드 안에 값이 여러 개 섞인 cron(예: `0,4 * * * *` — 매시 정각과
  04분에 실행, 04분→다음 시 정각 구간은 56분이지만 정각→04분 구간은 4분)을 저장하면 실제로는
  4분 간격으로 도는데도 검증을 통과해버렸다. 연속 실행 시각 30개를 뽑아 그중 최솟값으로
  판정하도록 고쳐 이런 패턴도 정확히 거부한다. Backend: `services/check_matrix_service.py`.

## [1.37.0] - 2026-09-25

### Changed
- **버전 정정 (1.36.2 → 1.37.0)**: 1.36.2 에는 auto-release 가 scope 붙은 제목(`feat(ui): …`)을 스킵하던
  버그 때문에 미릴리스로 쌓여 있던 신규 테마(`### Added`)가 PATCH 로 함께 실렸다. SemVer 상 MINOR 가 맞는
  묶음이라 같은 코드로 1.37.0 을 다시 낸다 — 1.36.2 대비 코드 변경은 없고, 변경 상세는 `[1.36.2]` 섹션 참고.

## [1.36.2] - 2026-09-25

### Added
- **움버 테마 (바탕 2종)**: 입체미래주의풍 유화에서 추출한 팔레트로 만든 `umber`(움버 바탕 + 오커 강조 + 더스티
  핑크 차트)와 `umber-light`(크림 바탕 + 움버 사이드바). 오커와 겹치던 경고색은 주황으로 옮기고 핑크는 차트·장식
  전용으로 둬 상태색과 섞이지 않는다. 본문·보조 글자·버튼·링크·상태 글자 모두 4.5:1 이상, 입력 테두리 3:1 이상.
  Frontend: `index.css`(`html.umber`/`html.umber-light`), `themeStore.ts`, 사용자 메뉴·테마 갤러리.
- **플래스터 테마 (바탕 1종)**: 흰 벽 입체주의 풍경화에서 추출한 팔레트로 만든 `plaster` — 크림 석고 바탕 +
  슬레이트 블루 강조 + 파스텔(핑크·라일락·밀짚 노랑) 차트 + 나무 액자 브라운 사이드바. 상태색도 그림에서 골랐고
  (세이지·황토·크림슨·파우더 블루) 입력 테두리는 그림의 시에나 윤곽선. 글자 대비 4.9:1 이상, 입력 테두리 3.1:1.
  Frontend: `index.css`(`html.plaster`), `themeStore.ts`, 사용자 메뉴·테마 갤러리.
- **〈아침 식사〉·릴리프 테마 (바탕 2종)**: 입체주의 정물화 〈아침 식사〉에서 추출한 `journal`(검정 바탕 + 코발트 강조 + 비취 초록 +
  오커 + 크림슨 사이드바, 다크)과 석재 부조에서 추출한 `relief`(스톤 베이지 바탕 + 슬레이트 강조·사이드바 + 녹청
  초록, 라이트). 두 그림 모두 초록이 강해 primary 는 블루 계열로 두고 초록은 정상 상태·차트에만 써 상태색과 섞이지
  않는다. 글자 대비 4.9:1 이상, 입력 테두리 3.3:1. Frontend: `index.css`(`html.journal`/`html.relief`), `themeStore.ts`.
- **〈할리퀸과 목걸이를 한 여인〉 테마 (바탕 1종)**: 입체주의 인물화 〈할리퀸과 목걸이를 한 여인〉에서 추출한 `harlequin` — 은회색 바탕 + 콘플라워 블루 강조(버튼 글자
  검정) + 검정 사이드바. 무채색 위 블루 하나만 색이라 단일 강조 원칙과 맞는다. 글자 대비 5.0:1 이상, 입력 테두리 4.7:1.
- **〈오장팡 자개〉 테마 (바탕 1종)**: 오장팡의 퓨리즘 정물화에서 추출한 `ozenfant` — 자개빛 펄 그레이 바탕 + 스틸 블루 강조(버튼
  글자 흰색) + 진주 블루 사이드바, 위험 상태는 그림 속 산화철 레드. 글자 대비 5.2:1 이상, 입력 테두리 3.8:1.
  Frontend: `index.css`(`html.ozenfant`), `themeStore.ts`, 사용자 메뉴·테마 갤러리.
- **〈김환기 창〉 테마 (바탕 1종)**: 김환기의 추상화 〈창〉에서 추출한 `whanki` — 청자빛 회녹색 바탕 + 프러시안 블루 강조(버튼 글자
  흰색) + 먹빛 녹흑 사이드바. 그림의 진홍·황토·올리브를 위험·경고·정상 상태색에 그대로 대응시켰다. 글자 대비 5.2:1 이상,
  입력 테두리 3.9:1. Frontend: `index.css`(`html.whanki`), `themeStore.ts`, 사용자 메뉴·테마 갤러리.

### Fixed
- **자동 릴리스 — scope 가 붙은 PR 제목(`feat(ui):` 등)이 릴리스를 조용히 건너뛰던 문제**:
  `auto-release.yml` 이 PR 제목을 `feat:*`/`fix:*` 문자 그대로 비교해 `feat(ui): …`,
  `fix(k8s-allocation): …` 같은 제목은 "인식할 수 없는 prefix"로 스킵했다. 그 PR 의 CHANGELOG
  항목은 다음에 우연히 머지된 scope 없는 PR 의 릴리스에 섞여 엉뚱한 버전에 기록되거나 미릴리스로
  남았다(main 에 머지된 PR 163건 중 36건이 해당 — 이 섹션의 테마 항목들도 그래서 쌓여 있었다).
  판정을 `scripts/release/decide_bump.py` 로 옮겨 `type(scope)!:` 형식을 인식하게 했고, 기존에
  릴리스되던 제목의 판정은 그대로다. 단위 테스트 `scripts/release/test_decide_bump.py` 를 CI
  `docs-sync` job 에서 실행한다.
- **테마 대비(접근성) P0 — 상태 글자·primary 버튼/링크가 흐리게 보이던 문제**: 라이트 계열 테마에서
  `정상`/`경고` 상태 글자가 카드 위 2.1~2.3:1, 기본 테마(코랄) primary 버튼 글자가 3.3:1 로 WCAG AA
  (4.5:1) 에 못 미쳤다. 상태색을 면(fill)과 글자(text)로 분리하고 테마 10종 전부에서 버튼·링크·상태
  글자가 4.5:1 이상이 되게 보정했다(미달 47건 → 0건). Frontend: `index.css` 에 테마별
  `--primary-text`·`--status-*-text` 토큰 추가, `tailwind.config.js` `extend.textColor` 로
  `text-primary`/`text-status-*` 만 새 토큰에 매핑(`bg-*`/`border-*`/`fill-*` 는 기존 면색 유지).
  default·burnt-sienna·tuscan-sunset 은 primary 명도 하향, dark·electropop·summer-breeze·
  tropical-punch 는 `--primary-foreground` 를 어두운 글자로 교체.
- **상태 배지·글자가 라이트 테마에서 안 보이던 문제 (고정 팔레트 일괄 정리)**: 가장 많이 쓰인 배지
  `bg-emerald-500/10 text-emerald-400` 처럼 다크 배경 기준으로 고른 고정 팔레트가 기본(라이트) 테마에서
  1.9~2.9:1 로 읽히지 않았다. 상태 의미의 `emerald/green/red/rose/amber/yellow/sky` 약 1,630건(153개 파일)을
  `text-status-*`·`bg-status-*/NN`·`border-status-*/NN` 토큰으로 치환해 모든 테마에서 4.5:1 이상이 되게 했고,
  같은 뜻의 `dark:` 중복 90건을 걷어냈다. slate/gray 대기 배지 세트는 `status-unknown` 으로. ESLint
  `no-restricted-syntax` 로 재유입을 error 처리한다. Frontend: 전 화면 className, `.eslintrc.cjs`.
- **컴포트 테마에서 날짜 입력칸 달력 아이콘이 반전돼 보이던 문제**: 다크 전용 반전 규칙이
  `html:not(.light)` 라 라이트 계열인 컴포트에도 걸렸다. `html.dark` 로 좁혔다.

### Changed
- **기본 테마를 라이트(슬레이트)로 교체**: 첫 화면이 코랄 페이퍼 톤에서 슬레이트 + 블루 단일 강조로
  바뀐다. 기존 사용자도 저장값 `default` 를 1회 자동으로 `light` 로 옮기고, 코랄은 테마 목록에
  "코랄" 이름으로 남아 다시 고를 수 있다. Frontend: `themeStore.ts`(`DEFAULT_THEME`, 1회 마이그레이션
  표식 `k8s:theme-migrated-light-default`), 사이드바·테마 갤러리 라벨/순서, `themeSwatches.ts`.
- **컴포트·번트 시에나·토스카나 선셋 배경을 화이트 계열로**: 배경 98% · 카드 ~100% · 보조면 94~96% ·
  경계 89~90% 로 라이트 테마와 같은 명도 구조를 따르고 hue 만 테마 고유값을 남긴다. 버튼·링크·
  사이드바 색은 그대로. Frontend: `index.css` 각 테마 블록의 background/card/secondary/muted/border/
  surface-container 토큰.
- **'클러스터' 메뉴 23개를 하는 일 기준 4묶음으로 재편**: 앱 추가 카탈로그·명령 팔레트·메뉴 설정에서
  클러스터 · 관측(7) / 점검(5) / 운영 조작(5) / 구성(6)으로 나뉜다. 명령을 보내는 '운영 조작' 묶음은
  경고 톤으로 구분한다. 서버/인프라·스토리지·서비스/앱은 '인프라' 하나로 합쳤다. 설치 단위가 화면
  경로라 이미 설치한 레일 아이콘은 그대로다. Frontend: `navConfig.ts` `GROUPS`(`description`/`tone`),
  `installableApps.ts`, `AddAppDialog.tsx`.
- **테마 11종 → 바탕 4종 + 강조색 6종**: 바탕은 라이트(기본)·다크·컴포트·고대비(신규) + 시스템만 남기고,
  색 취향은 강조색(블루·틸·그린·앰버·코랄·바이올렛)으로 고른다 — 버튼·링크·선택 탭·활성 메뉴·포커스 링만
  바뀌고 배경·상태색은 바탕이 정한다. 6종 모두 라이트·다크에서 버튼 글자·링크 4.5:1 이상. 없어진 테마
  (코랄·번트 시에나·토스카나 선셋·일렉트로팝·서머 브리즈·와일드플라워 메도우·트로피컬 펀치)를 쓰던
  브라우저는 첫 로드 때 가장 가까운 바탕+강조색으로 한 번 옮긴다. 고대비는 관제실 대형 화면용(본문 21:1,
  경계 4.8:1, 포커스 링 3px). Frontend: `themeStore.ts`(`Accent`, `LEGACY_THEME_MAP`), `index.css`
  (`html.high-contrast`, `html.light|dark[data-accent]`, 옛 테마 블록 삭제), 사용자 메뉴·테마 갤러리의 강조색 선택.
- **본문 굵기·최소 글자·흐린 보조 글자 정리**: 본문 기본 굵기 500→400(라벨 600→500), 8~10px 글자 114건을
  `text-[11px]` 로 명시하고 CSS `!important` 보정 규칙 삭제, 라이트에서 2~3:1 로 흐리던
  `text-muted-foreground/50~90` 247건을 투명도 없이(4.72:1) 되돌렸다. 둘 다 ESLint 로 재유입을 막는다.
- **라운딩 전 단계를 테마 토큰으로 (P3)**: `rounded`·`rounded-xl`·`rounded-2xl` 이 4/12/16px 고정이라 컴포트처럼
  모서리가 큰 테마에서 타일이 버튼보다 둥글어지는 등 관계가 뒤집혔다. 전 단계를 `--radius` 기준으로 바꿨다
  (라이트·다크·고대비는 화면 변화 없음). 컴포트는 `--radius` 16→12px 로 카드 20 · 버튼 16 · 타일 12px.
  카드 그림자는 클래스 이름 부분 문자열 선택자 대신 `shadow-card` 토큰 유틸로, 고대비 링크 밑줄은 본문 링크로
  한정했다. MacCard 의 신호등 점 장식(`variant="mac"`, 사용처 0건)과 `--mac-*` 토큰을 삭제했다.
  Frontend: `tailwind.config.js`(`borderRadius`·`boxShadow`), `index.css`, `ui/card.tsx`, `ui/MacCard.tsx`.

## [1.36.1] - 2026-09-23

### Fixed
- **K8S 자원 관리 — 노드 상세에서 NS 가 많은 운영 노드의 사용량이 비던 문제**: 노드에 걸린
  네임스페이스가 12개를 넘으면 cluster-wide metrics 1회로 떨어졌는데, 운영 워커는 DaemonSet 만으로도
  NS 가 10개를 쉽게 넘고 대형 클러스터에서 cluster-wide metrics 는 타임아웃으로 빈 결과가 되기 쉬워
  노드 상세의 사용량 열이 통째로 비고 Deployment 귀속도 이름 추정으로 떨어졌다. NS 별 metrics·
  ReplicaSet 조회를 순차 → 병렬(8 workers)로 바꾸고 상한을 64 로 올렸으며, 상한을 넘는 노드는
  화면에 추정 결과임을 표시한다. Backend: `k8s_allocation.py` `allocation_node_pods`
  (`owner_approx` 응답 필드, `K8S_ALLOC_NODE_DRILL_NS_MAX` 기본 12→64). Tests:
  `tests/test_allocation_node_pods.py`(신규).

## [1.36.0] - 2026-09-23

### Added
- **K8S 접근 권한 — ServiceAccount 의 "연결된 권한" 클릭 시 해당 롤 상세로 바로 이동**:
  ServiceAccount 탭 표의 "연결된 권한" 태그(예: `lake-api → ClusterRole/pep-dev-hjkim`)를
  클릭하면 Role/ClusterRole 탭으로 이동해 그 롤이 바로 선택·스크롤된 상태로 열린다.
  참조 대상이 `system:*`/`view`/`edit`/`cluster-admin` 같은 빌트인 롤이라 목록에 아직
  없으면 `system:* 포함` 을 자동으로 켠 뒤 다시 찾는다. Frontend: `RbacTags.tsx`
  (`Tag` 에 클릭형 버튼 변형 추가) · `RolePanel.tsx`(`focusRequest` prop, 배경 refetch
  로 반복 재선택/토스트가 나지 않도록 token 단위로 1회만 처리) · `K8sRbacPage.tsx`
  (`handleSelectRole` — Role 스코프면 네임스페이스를 null 로, ClusterRole 이면 바인딩
  네임스페이스로 맞춰 찾는다).

## [1.35.2] - 2026-09-23

### Added
- **K8S 자원 관리 — 노드/네임스페이스 클릭 시 실제 리소스 할당·사용 상세**: 노드별 자원 ·
  네임스페이스별 자원 · 네임스페이스 비효율 랭킹 세 탭에서 기준 정보(노드명 / NS 명 / 랭킹 차트의
  막대·Y축 라벨)를 클릭하면, 그 대상이 실제로 안고 있는 리소스(Deployment/StatefulSet/DaemonSet/
  Pod)가 **자원 할당(request·limit) vs 실제 사용(usage)** 상세로 열린다. 노드 상세는 CPU/MEM 미터
  (allocatable 대비 req·use) + 그 노드에 뜬 파드를 워크로드 단위로 묶은 표(펼치면 파드·컨테이너별
  req/limit/사용량·QoS·상태), NS 상세는 NS 스탯 + 워크로드 → 파드 → 컨테이너 표이며 양쪽 다 검색·
  CSV·개별 새로고침을 제공한다. Backend: `k8s_allocation.py` `GET /k8s/{id}/allocation/nodes/{node}/pods`
  (`spec.nodeName` field-selector, 파드 행 빌더를 NS 드릴다운과 공유, NS 수에 따라 metrics 조회
  전략 전환 — `K8S_ALLOC_NODE_DRILL_NS_MAX`). Frontend: `AllocDetailDialog`·`drilldown.tsx`·
  `podGroup.ts`(신규), `useAllocNodePods`.

### Changed
- **K8S 자원 관리 — 요약 영역 압축으로 자원 탭을 화면 중앙에**: 큰 요약 카드 7장 + POD 용량/상태
  카드 2장이 세로를 다 먹어 정작 봐야 할 "노드별 자원 / 네임스페이스별 자원" 탭이 접히는 선 아래로
  밀려 잘려 보이던 문제를 고쳤다. 기본 화면은 노드/NS/파드·할당·사용효율·여유·낭비·Pod 상태를
  **칩 한 줄로 압축한 요약 스트립**이고, 기존 큰 카드는 `요약 상세` 토글(선택 유지)로만 펼친다.
  탭 바는 sticky 로 바꿔 긴 표를 스크롤해도 화면 전환이 남는다. Frontend: `SummaryStrip`(신규),
  `K8sAllocationPage.tsx`.

### Fixed
- **K8S 접근 권한 — 기존 SA 에 클러스터 스코프 권한(nodes 등) 부여가 화면만으로 끝나지
  않던 문제**: Role/ClusterRole 탭에서 `nodes` 같은 리소스를 규칙에 추가해 저장해도, 그
  롤이 RoleBinding(네임스페이스 스코프)으로만 묶여 있으면 K8s RBAC 자체 규칙상 권한이
  발동하지 않는다(노드는 네임스페이스가 없는 리소스라 RoleBinding 으로는 권한을 줄 수
  없다) — 화면은 저장 성공만 보여주고 이 사실을 알려주지 않았다. Binding 탭에 **새
  바인딩 추가**(기존 SA 에 기존 Role/ClusterRole 을 새로 묶기) 기능이 아예 없어서, 필요한
  ClusterRoleBinding 을 만들 방법도 화면에 없었다. Role/ClusterRole 탭에 저장 전 규칙에
  클러스터 스코프 리소스가 섞여 있고 참조 바인딩 중 ClusterRoleBinding 이 없으면 경고를
  띄우고, Binding 탭에 바인딩 생성 폼을 추가했다. Frontend: `BindingPanel.tsx`(생성 폼),
  `RolePanel.tsx`(`needsClusterRoleBinding` 경고), `rbacShared.ts`
  (`CLUSTER_SCOPED_RESOURCE_HINTS`), `hooks/useK8sRbac.ts`(`useCreateBinding`).

## [1.35.1] - 2026-09-22

### Added
- **K8S 상세관리 — 네임스페이스 대시보드**: 종류(Workload/Config/Network/Storage) 기준 탐색과
  별도로, `/k8s-manage`의 **Namespaces → 대시보드**에서 네임스페이스 하나를 고르면 그 안의
  workload/config/network/storage 리소스 전체가 엑셀 스타일 인벤토리 표(종류/구분/개수/정상/
  경고/위험)로 한 화면에 모인다. 표 행을 클릭하면 아래 상세 목록으로 바로 이동하고, **탭
  드릴인형**(카테고리 → 종류 하나만 표시)과 **전체 나열형**(전 카테고리·전 종류를 세로로 나열)
  두 레이아웃을 토글할 수 있다. 스케일/재시작/삭제/YAML 편집·Pod 터미널은 기존 종류별 탐색과
  동일한 `ResourceTablePanel`/`PodsPanel`을 재사용해 그대로 동작한다. 백엔드 변경 없음(기존
  `namespace` 쿼리 파라미터 재사용). Frontend: `components/k8s-manage/NamespaceDashboardPanel.tsx`
  (신규), `K8sManagePage.tsx`(`ResourceTablePanel`/`PodsPanel` `export` 전환 + `hideNsSelector?`
  prop 추가).
- **점검 매트릭스 커스텀 카드 — 정해진 카드 밖의 점검을 직접 만든다**: 점검 항목 추가 마법사의
  종류 단계에 **직접 만들기** 구역이 생겨, ① 내가 쓴 **Ansible Playbook 을 그 자리에서 등록**해
  점검으로 돌리고(이름·YAML 직접 작성/`.yml` 파일 업로드/플레이북 라이브러리 불러오기·태그·extra
  vars·실행할 클러스터 지정 → 저장 시 플레이북 파일 + 클러스터별 실행 단위 + 매트릭스 행이 한 번에
  생성) ② 커스텀 HTTP/kubectl/PromQL 점검을 **대상만 다르게 여러 장** 만들 수 있다. 등록 전
  테스트는 기본 `ansible --check`(dry-run)로 돌고, 결과 아래 **"로그 보기"** 로 실행 로그 전체를
  펼쳐 본다. Backend: `check_matrix.py`(`POST /items` 의 `new_playbook`/`dedicated_definition`,
  `GET|PUT /items/{id}/source-config`, `POST /items/preview` 의 플레이북 본문·`check_mode`) ·
  `check_matrix_service.py`(`create_dedicated_definition`/`create_playbook_card_targets`/
  `resolve_definition_for_item`) · `playbook_executor.run_playbook(check_mode=)`.
  Frontend: `components/platform-status/CheckMatrixItemFormModal.tsx`.

### Changed
- **K8S 상세관리 — 좌측 내비 접기 + 네임스페이스 대시보드 다듬기**: `/k8s-manage` 좌측 카테고리
  내비에 **대분류 접기/펼치기**가 생겼다 — 마지막으로 접거나 편 상태가 브라우저에 저장돼 다음
  방문 때도 그대로 유지되고, 지금 보고 있는 리프가 속한 카테고리는 접혀 있어도 자동으로 펼쳐
  보인다. **Namespaces** 카테고리는 자주 쓰는 위치인 **Nodes 바로 아래**로 옮겼다. 네임스페이스
  대시보드(Namespaces → 대시보드)는 네임스페이스 선택기를 종류별 탐색 화면과 같은 "전체
  네임스페이스" 버튼 + 검색 드롭다운 형태로 통일했고, **탭 드릴인형** 레이아웃에서는 탭(실제
  작업 영역)이 먼저 보이고 리소스 인벤토리 표는 그 아래로 위치가 바뀌었다(전체 나열형은 인벤토리
  표가 위인 기존 순서 그대로). 좌측 메뉴·인벤토리 표 행간도 더 촘촘하게 좁혔다. Frontend:
  `K8sManagePage.tsx`(NAV 순서, `collapsedCats` state + `localStorage`(`pep:k8s:navCollapsed`)),
  `NamespaceMultiSelect.tsx`(`singleSelect?` prop 추가), `NamespaceDashboardPanel.tsx`(필터
  컴포넌트 교체 + 인벤토리 위치 모드별 재배치). 백엔드 변경 없음.
- **Main UI 간소화 — 사이드바 opt-in 앱 카탈로그 + 홈 KPI 스트립 제거**: 좌측 사이드바가
  플랫폼 그룹을 전부 항상 보여주던 것에서, 사용자가 카드형 "앱 추가" 다이얼로그에서 필요한
  것만 골라 설치(opt-in)하는 방식으로 바뀌었다 — 신규 계정은 완전히 빈 레일 + "+" 버튼으로
  시작하고, 기존 계정은 이전과 동일하게 전체가 설치된 상태로 1회 자동 이관돼 화면이 갑자기
  비어 보이지 않는다. 홈(`/`)에서는 이 화면 최상단을 차지하던 KPI 스트립(내 할일/미해결
  이슈/위험 클러스터/점검 실패/다음 일정 + 아일랜드 진입 필)을 제거해 세그먼트 탭이 바로
  최상단에 오도록 정리했다 — 위험 신호는 플랫폼 탭 배지 하나로 압축. Backend:
  `HomePrefs.installed_apps`(`schemas/home_prefs.py`, 기존 `/me/home-prefs` 엔드포인트 재사용) +
  `main.py::_backfill_installed_sidebar_apps()`(기존 계정 1회 이관). Frontend:
  `components/layout/{sidebarApps.ts,AddSidebarAppDialog.tsx}` 신규, `Sidebar.tsx`/`HomePage.tsx`
  개편. `DESIGN_SYSTEM.md` §12.11 신설.
- **기본 등록된 점검 카드도 설정을 커스터마이즈**: 등록 마법사의 임계값/파라미터가 기본 점검
  종류에서 더 이상 읽기 전용이 아니고, 항목 수정 폼에서도 현재 값을 바로 확인·수정한다.
  **"이 항목 전용 설정으로 분리"** 를 켜면 그 행만의 점검 정의(`CheckMatrixItem.definition_id`)가
  만들어져 같은 점검 종류를 쓰는 다른 행은 영향받지 않는다 — 클러스터별 오버라이드도
  `DeepCheckDefinition.parent_id` 계보 안에서만 적용돼 카드끼리 설정이 섞이지 않는다.
- **상단바도 opt-in + leaf 단위 설치로 전환**: 위 Main UI 간소화 후속 — 상단바(이름 옆)의
  "협업" 그룹이 "업무 관리"로 이름이 바뀌었고, 문서 관리 그룹·즐겨찾기·Your Island 도 더는
  항상 보이지 않는다(사이드바와 동일하게 opt-in). 설치 단위도 그룹 전체가 아니라 **최하위
  (leaf) 페이지 하나하나**로 바뀌어, 설치한 화면 하나 = 레일/상단바 아이콘 하나(직행 링크)가
  된다. 기존 계정은 이번에도 1회 자동 이관돼 이전과 동일하게 보인다. Backend:
  `main.py::_migrate_installed_apps_to_leaf_paths()`(2단계 이관 — 그룹 id를 leaf 로 치환 +
  업무 도메인 grandfather). Frontend: `components/layout/{sidebarApps.ts,AddSidebarAppDialog.tsx}`
  → `{installableApps.ts,AddAppDialog.tsx}`(leaf 단위 카탈로그로 재작성), `Sidebar.tsx`/
  `AppTopBar.tsx` 개편. `DESIGN_SYSTEM.md` §12.11 갱신.
- **상단바 기본 노출을 "업무 관리" 하나로 축소**: 위 상단바 opt-in 전환 후에도 기존 계정은
  grandfather 이관으로 여전히 업무 관리·문서 관리 leaf 전부 + 즐겨찾기 + Your Island 가
  기본 설치돼 있어 실질적으로 예전만큼 북적였다 — 이제 상단바 기본값은 "업무 관리"
  (`/tasks-mgmt`) 하나뿐이고, 나머지는 전부 `+` 로 개인이 직접 추가해야 한다(사이드바 기본값은
  그대로 빈 레일). Backend: `HomePrefs.installed_apps` 스키마 기본값을 `["/tasks-mgmt"]`로
  변경 + `main.py::_prune_topbar_apps_to_default()`(3단계 이관 — 기존 계정의 상단바 설치
  목록에서 "업무 관리" 외 나머지를 제거, 사이드바는 그대로 둠).

### Fixed
- **flyout/툴팁 배경이 반투명해 뒤 콘텐츠와 겹쳐 보이던 문제**: `NavFlyout.tsx`(사이드바·
  상단바 드롭다운) 등에서 쓰던 `bg-popover`/`text-popover-foreground` 가 `tailwind.config.js`
  에 매핑이 없어 미인식 클래스로 조용히 무시되고 있었다 — 배경이 실제로는 완전 투명이었다.
  `tailwind.config.js` 에 `popover` 색상 토큰(기존 `index.css` 의 `--popover` 변수를 그대로
  연결)을 추가해 해결.
- **설정 ▸ 시스템 담당자(사용자 관리) 박스가 좁은 화면에서 잘려 보이던 문제**: `AssigneeManager`
  헤더 줄(제목+설명 + 4개 액션 버튼)이 줄바꿈 없이 한 줄로 강제돼, 화면이 좁으면 버튼이 카드
  밖으로 밀려나 잘려 보였다. 헤더를 `flex-wrap` 으로 바꿔 좁은 화면에서 자연스럽게 줄바꿈되게
  수정. Frontend: `components/settings/AssigneeManager.tsx`.

## [1.35.0] - 2026-09-16

### Added
- **K8S 접근 권한 발급·관리 (ServiceAccount / Role / ClusterRole / Binding)**: 개발자가 자기
  LOCAL 의 kubectl 로 클러스터에 붙어 배포하고 로그를 보는 데 필요한 SA·권한·바인딩·kubeconfig
  한 세트를 화면에서 만들고 편집·회수한다. 주 네임스페이스 외에 **다른 네임스페이스도 함께
  권한을 붙일 수 있고**(기본은 ClusterRole 1개 + 네임스페이스별 RoleBinding), 생성 직후
  SubjectAccessReview 로 "정말 배포·로그 조회가 되는지" 를 API 서버에 직접 확인한다. 권한
  프리셋(배포+로그 / 조회 전용 / 디버깅 / NS 관리자 / 클러스터 조회)은 시작 템플릿일 뿐이라
  실행 전에 규칙을 화면에서 그대로 편집한다. 새 화면 `/k8s-rbac` — 탭 5개(액세스 발급 마법사 /
  ServiceAccount / Role·ClusterRole / Binding / 권한 점검). Backend: `routers/k8s_rbac.py`(SSE
  `/provision/stream` 으로 단계별 실시간 로그) · `services/k8s_rbac_service.py` ·
  `services/k8s_rbac_presets.py` · `schemas/k8s_rbac.py`. Frontend: `pages/K8sRbacPage.tsx` ·
  `components/k8s-rbac/` · `hooks/useK8sRbac.ts`(SSE 소비 `useProvisionStream`). 실행 로그는 항상
  수집하고 "로그 보기" 토글로 펼침 여부만 정한다. 가드레일 — 빌트인(`system:*`,
  `cluster-admin`)과 네임스페이스 `default` SA 는 조회만 되고, 컨트롤플레인 네임스페이스
  (`kube-system`/`kube-public`/`kube-node-lease`)는 생성·수정·삭제와 **토큰 발급**이 막힌다
  (시스템 SA 토큰 발급은 사실상 권한 상승이다).

### Changed
- **지원 뷰포트 선언 + 상단바 축약 (D-076)**: PEP 가 지원하는 창 폭을 3단계(≥1280 정식,
  1024~1279 축약, <1024 미지원)로 선언한다. 1024px 미만에서는 전역 경고 배너
  (`ViewportSupportBanner`, 세션당 1회 닫기 가능)가 뜨고, 1024~1279px 에서는 상단바의
  업무 그룹 버튼(협업/문서 관리)이 아무 표시 없이 잘려 보이던 것을 `Menu` 트리거 하나로
  접어 전부 노출한다. Frontend: `components/layout/ViewportSupportBanner.tsx` 신규,
  `AppTopBar.tsx`(`lg:` 미만 축약 nav), `DESIGN_SYSTEM.md` §12.10(지원 뷰포트 표,
  검증 매트릭스 겸용).

## [1.34.0] - 2026-09-15

### Added
- **커맨드 팔레트 — Ctrl/⌘+K 화면 검색 (D-073)**: 화면 이름·경로·클러스터 이름으로 검색해 바로
  이동한다. 사이드바에 보이는 것과 같은 라벨 오버라이드·접근 제어(`useNavCatalog`)를 따르고,
  검색어가 비면 최근 방문이 맨 위에 온다. 진입점 3곳 — 전역 단축키, 상단바 "화면 검색" 버튼,
  사이드바 "도움말·지원 ▸ 화면 검색". Frontend: `components/layout/CommandPalette.tsx` ·
  `stores/commandPaletteStore.ts`, 키보드 ↑↓/Enter/Esc + `useModalA11y` 포커스 트랩.
- **점검 매트릭스·운영 점검 콘솔에 배치잡/플레이북 편입 (D-066)**: SSH bash/python 배치잡,
  Ansible 플레이북을 매트릭스 행·운영 점검 콘솔 항목으로 등록·실행·스케줄링할 수 있다
  (`CheckMatrixSourceType.batch_job`/`playbook` 신설, `source_ref`=배치잡/플레이북 이름 — addon
  과 동일한 "이름→클러스터별 인스턴스 해석" 방식이라 여러 클러스터에 같은 이름으로 등록해 두면
  한 행이 여러 열에서 각자 실행된다). 자격증명은 배치잡에 저장된 스케줄용 자격증명만 쓰고(무인
  실행이라 매번 입력받을 수 없음), 없으면 그 사유가 실행 로그에 남는다. Backend:
  `check_matrix_service.py`/`check_matrix_runbook.py`/`ops_check_service.py` 확장,
  `_safe_exec` 대신 `ALTER TYPE checkmatrixsourcetype ADD VALUE` 로 구버전 DB PostgreSQL enum
  보강. 신규 테스트 18건.
- **플레이북 실행 이력 (`PlaybookRun`, D-066)**: 이전에는 `Playbook.last_result` 1행 덮어쓰기뿐이라
  실행할 때마다 과거 기록이 사라졌다 — 이제 모든 실행(수동 + 매트릭스 경유)이 append-only
  이력으로 남는다. `GET /playbooks/{id}/runs` 신규, `PlaybookLogDialog` 에 "이전 실행 이력" 표
  추가. Backend: 신규 `services/playbook_service.py` 가 라우터의 수동 실행과 매트릭스 실행 로직을
  통합(중복 제거).
- **점검 항목 상세 화면 (`/checks/:itemId`, D-062·D-063·D-065)**: 점검 매트릭스 행 이름을 클릭하면
  정의·테스트·적용·실행방식·로그·히스토리 6개 탭이 있는 상세 화면으로 이동한다. 예전엔 정의 편집
  (`/daily-check/settings`)·cron 설정(셀 상세 모달·클러스터 열 배지 두 곳)·실행 로그가 서로 다른
  화면에 흩어져 있었다 — 이제 항목 하나를 한 화면에서 관리한다. deep_check 항목은 클러스터별
  오버라이드 표(글로벌 상속 vs 전용)에서 "전용으로 분리"/"글로벌로 복귀"로 클러스터 전용 정의를
  만들거나 지울 수 있다. Backend: `GET /check-matrix/items/{item_id}/detail`,
  `GET /deep-check/definitions?check_type=`(신규 필터) 2개 엔드포인트만 추가하고 나머지는 기존
  엔드포인트를 재사용. Frontend: 신규 `CheckMatrixHistoryPanel`(셀 상세 모달과 공유) 컴포넌트로
  추이 차트 코드를 중복 없이 분리.

### Changed
- **사이드바 레일 하단 개인 존 재편 (D-077)**: 무라벨 아이콘 7개(설정·테마·아일랜드·AI·사용자·
  VOC·로그아웃)를 5개로 줄였다. 테마 선택·비밀번호 변경·로그아웃은 **사용자 메뉴(아바타)**
  flyout 안으로, VOC·릴리즈 노트·버그 픽스 로그는 **도움말·지원(?)** flyout 으로 옮겼다.
  테마는 순환 클릭(최대 10클릭) 대신 목록에서 1클릭 선택(현재 테마 체크 표시), 로그아웃은
  확인 다이얼로그를 거친다, 버그 픽스 로그는 admin 에게만 보인다.
- **사이드바 메뉴 라벨 한국어 통일 (D-074 1단계)**: `Your Island`→나의 아일랜드,
  `Playbooks`→플레이북, `Work To Do`→오늘 할 일, `Batch Jobs`→배치잡, `Observability`→관측
  지표, `Settings`→설정, `Cilium BPF Trace`→Cilium BPF 추적으로 기본 라벨을 바꿨다(사용자가
  `NavMenuManager` 로 직접 오버라이드한 라벨은 그대로 유지). `K8S`/`K8s` 표기 혼재 4곳도
  `K8s` 로 통일. 같은 화면 본문 제목도 함께 맞춰 사이드바-본문 라벨 불일치를 없앴다.
- **홈 KPI 필 동작 일관성 (D-078)**: KPI 필 6개 중 "점검 실패"만 라우트 이동 없이 같은
  화면에서 탭을 바꿔 다른 필과 동작이 달랐던 것에 `ChevronDown` 표식을 붙여 구분했다.
  "다음 일정" 필은 예전엔 항상 `/tasks-mgmt` 목록으로만 갔지만, 이제 해당 업무가 있으면
  그 상세(`/tasks-mgmt/:id`)로 바로 간다.
- **테마 스와치 미리보기 + Settings 테마 갤러리 (D-072)**: 사용자 메뉴의 컬러 테마 7종이
  제네릭 아이콘 대신 실제 대표 색 원으로 미리보기된다. Settings ▸ 화면 UI 설정 탭에 신규
  "테마 갤러리" — 10종(컬러 9 + system)을 배경/보조/강조 색 미니 카드로 나열하고 클릭 즉시
  적용, 사용자 메뉴와 같은 선택을 공유한다. Frontend: 신규 `lib/themeSwatches.ts`(`index.css`
  각 테마 토큰의 정적 스냅샷), `components/settings/ThemeGallery.tsx`.
- **운영 점검 콘솔·일일 점검 리뷰 배지·문구 통일 (D-062)**: `/ops-checks`·`/clusters/:id` 가
  공유하는 `ClusterOpsCheckPanel` 이 "점검/애드온/SSH/Ansible" 구현 세부 배지 대신 점검
  매트릭스와 같은 `ExecTechBadge`(K8s API/kubectl/HTTP/PromQL/SSH bash/SSH python/Ansible 등)를
  쓴다. `DailyCheckReview` 의 "Daily Check 실행"/"Deep Check 실행" 버튼을 "기본 점검 실행"/
  "심층 점검 실행"으로 바꿔 내부 구현 용어가 그대로 버튼 문구가 되던 문제를 없앴다. Backend:
  `ops_check_service.build_catalog()` 가 4개 소스 모두 `exec_tech` 를 계산해 `CatalogItem`
  응답에 포함.

### Fixed
- **flyout 상호배타 + 전환 시 포커스 재이동 (D-080 후속, 코드 리뷰 반영)**: 그룹/즐겨찾기/
  Your Island/도움말·지원/사용자 메뉴 flyout 을 클릭으로 열 때 다른 flyout 이 이미 열려
  있으면 닫히지 않고 함께 남아 있던 문제와, 같은 flyout 이 열린 채로 다른 그룹으로 전환할 때
  `autoFocus` 값 자체는 바뀌지 않아 포커스가 새 메뉴의 첫 항목으로 옮겨가지 않던 문제를
  수정했다 — 각 클릭 핸들러가 여는 것 전에 `closeAllFlyouts()` 호출을 통일하고,
  `FlyoutShell` 의 포커스 effect 의존성에 (클릭마다 새로 계산되는) `anchorRect` 를 추가.
- **flyout 키보드 접근성 (D-080)**: 사이드바·상단바 하위 메뉴가 `Tab` 으로 도달 불가(포털이
  body 끝)였던 것을 — 클릭/Enter 로 열면 첫 항목으로 포커스가 들어가고 ↑↓/Home/End 로 이동,
  Esc 로 닫히며 트리거 버튼으로 포커스가 돌아온다(`FlyoutShell` `autoFocus`/`returnFocusTo`,
  `role="menu"`/`menuitem`, 트리거 `aria-haspopup`/`aria-expanded`). hover 로 연 flyout 은 포커스를
  건드리지 않는다.
- **viewer 권한 UX (D-082)**: 플랫폼 현황(점검 매트릭스)의 실행 ▶(클러스터/항목/셀)·항목 추가·
  수정·삭제·순서 변경·매트릭스 설정·cron 저장·수동 입력 저장·설정 편집 버튼이 viewer 에게도
  똑같이 눌리다가 403 으로 실패하던 것을 — 버튼은 보이되 `disabled` + "operator 이상 권한이
  필요합니다 (현재: viewer)" 사유를 붙인다. 공용 `hooks/useCanOperate.ts`.
- **세션 만료 UX (D-079 프론트)**: 만료 시 무언 로그아웃 → ①만료 5분 전 "작성 중인 내용을
  저장하라" 경고 토스트, ②만료 시각이 지나면 다음 401 을 기다리지 않고 로그인 화면으로 보내되
  사유·보던 경로를 기록(`authStore.markSessionExpired`), ③로그인 화면에 "세션이 만료되어
  로그아웃되었습니다" 안내, ④재로그인 후 보던 화면으로 복귀(`returnTo`). Frontend:
  `hooks/useSessionExpiryWatch.ts` · `lib/jwt.ts`(exp 읽기). refresh 토큰/SSO 는 로드맵 R-7.

## [1.33.1] - 2026-09-14

### Fixed
- **배치잡 "즉시 실행"이 꺼둔(enabled=false) 잡도 실행되던 버그**: 스케줄 디스패처와 일괄
  실행은 `enabled` 를 지켰지만, 단일 잡 "즉시 실행"(테이블 ▶ 아이콘/슬라이드오버 "실행" 폼)이
  호출하는 `POST /batch-jobs/{id}/run` 엔드포인트만 이 검사가 빠져 있어 꺼둔 잡도 클릭 한
  번으로 실행할 수 있었다. Backend: `routers/batch_jobs.py` 의 `run_job()` 에 `enabled` 가드
  추가(400). Frontend: `BatchJobRow`/`BatchJobSlideOver.RunForm` 도 서버와 동일하게 버튼을
  비활성화하고 사유를 안내.
- **점검 매트릭스 셀 상세 "실행 방식" 탭 — 실행 중 단계 색이 표시되지 않던 버그**: 실행이
  진행 중일 때 `ExecutionStepsTimeline` 에 넘기는 `steps` 를 의도적으로 `undefined` 로 지워
  "재생"을 눌러도 전부 회색(대기)으로만 보였다. 백엔드가 실행 중인 단계도 이미 `running`
  상태로 채워 보내고(2초 폴링) 있었으므로 그 값을 그대로 넘기도록 수정 — 이제 완료를 기다리지
  않고도 단계별 진행이 실시간으로 색칠된다.

### Changed
- **배치잡 활성화/비활성화 UI 명확화**: 꺼진 잡은 목록에 `PowerOff` 아이콘 + "사용 안 함"
  배지로 눈에 띄게 표시되고, 즉시 실행 버튼·실행 폼 모두 "왜 실행할 수 없는지"(꺼짐 vs
  저장된 자격증명 없음)를 구분해 안내한다. "꺼짐"의 의미(앞으로의 새 실행만 차단, 기존
  K8s 리소스는 건드리지 않음)를 문구로 명시.
- **점검 매트릭스 — 영역(카테고리)별 그룹핑 + 접기**: 점검 항목이 늘어날수록 admin 이
  한눈에 훑기 어려워지던 문제를 해소 — 행을 category(K8s/네트워크/스토리지/OS/애플리케이션)
  기준으로 묶어 그룹 헤더에 정상/경고/위험 카운트 배지를 상시 노출하고, 기본은 접되 위험/경고가
  있는 그룹만 자동으로 펼친다. 기존 "화면당 표시 행 수" 페이지네이션은 이 그룹 접기로
  대체됐다(표시 설정에 "모두 펼치기"/"모두 접기" 추가).
- **점검 매트릭스 셀 상세 "실행 방식" 탭 — 스크롤 최소화 레이아웃**: 대상/최근 수행 상태를
  한 줄로, 명령/설정값을 2열로 배치해 세로로 쌓이던 섹션 수를 줄이고, 이 탭에서만 모달이
  넓어진다(`max-w-4xl`). 명령·설정값 목록이 길어져도 팝업 전체가 아니라 그 목록만 내부
  스크롤되도록 캡핑했다.
- **Main UI 상용화 P0 — 첫인상·테마 정합 5건 (D-069/070/071/075/081)**: ①로더·로그인 카드에
  남아 있던 구 제품명 "DEVOPS MANAGEMENT" 를 `PEP — Platform Engineering Portal` 로 통일하고
  로그인 카드 하단에 앱 버전(`package.json` 원천, vite `define`)을 표기. ②새로고침·첫 진입마다
  다크→라이트로 번쩍이던 테마 플래시 제거 — `index.html` 이 React 보다 먼저 저장된 테마
  클래스를 `<html>` 에 붙이고 로더 색도 테마별로 맞춘다. ③사이드바·상단바 flyout, 레일 툴팁,
  즐겨찾기 패널이 10개 테마를 무시하던 고정 라이트 팔레트(`bg-white`/`zinc-*`)를 테마 토큰
  (`bg-popover`·`border-border`·`text-muted-foreground` 등)으로 치환 — 다크/일렉트로팝에서 흰
  팝오버가 튀지 않는다. ④브라우저 탭 제목이 전 화면에서 같던 것을 "화면명 · 앱 제목" 으로
  라우트마다 갱신(`hooks/usePageTitle.ts`, 관리자 라벨 오버라이드·`appTitle` 설정 반영).
  ⑤사용처 없는 레거시 `components/layout/Header.tsx` 삭제.

## [1.33.0] - 2026-09-10

### Added
- **클러스터 종합 상태 단일 롤업 + 클러스터 상세 화면**: 클러스터의 정상/경고/위험 판정을 여러
  곳이 각자 덮어쓰던 것을 `cluster_status_service.recompute()` 하나로 모았다 — 핵심 점검
  번들이 미연결이면 다른 신호와 무관하게 전체가 미연결로 표시되고, 애드온은 항상, 심층 점검은
  정의에서 "클러스터 상태에 반영"을 켠 것만 반영된다. 신규 `/clusters/:id` 화면에서 종합 상태와
  그 원인(어떤 점검이 왜 경고/위험을 만들었는지)을 한 번에 보고, 그 아래 점검 카탈로그에서 바로
  실행할 수 있다. 대시보드 클러스터 카드에도 원인 요약 1줄이 추가됐다. Backend:
  `services/cluster_status_service.py`, `DeepCheckDefinition.affects_cluster_status`,
  `GET /clusters/{id}/status-breakdown`. Frontend: `pages/ClusterDetailPage.tsx`,
  `components/ops-check/ClusterOpsCheckPanel.tsx`.

## [1.32.0] - 2026-09-09

### Added
- **점검 매트릭스 — 등록 마법사(저장 전 테스트) + 클러스터 오버라이드 자동 생성**: 점검 항목을
  새로 등록할 때 "실행기술 선택 → 종류 선택 → 세부정보 → 값 설정 → 테스트 → 적용" 6단계 마법사로
  안내하며, "테스트" 단계에서 아무것도 저장하지 않고 실제 클러스터를 대상으로 1회 실행해볼 수
  있다. 커스텀 점검(HTTP/kubectl/PromQL)을 처음 등록하면 입력한 임계값으로 점검 정의가 함께
  만들어져 등록 즉시 실행 가능하다. 매트릭스 셀에서 임계값을 편집할 때, 지금까지 전체 클러스터에
  공통 적용되던 정의를 편집하면 그 클러스터 전용 사본이 자동으로 만들어져(copy-on-write) 다른
  클러스터에 영향을 주지 않는다. Backend: `POST /check-matrix/items/preview`,
  `GET /check-matrix/exec-techs`, `check_matrix_service.{list_catalog,preview_item,
  ensure_deep_check_definition}`, `HealthChecker.preview_addon_check`. Frontend:
  `CheckMatrixItemFormModal`(`RegisterItemWizard`).

## [1.31.0] - 2026-09-09

### Added
- **점검 매트릭스 — 실행 기술 배지 + 홈 기본 탭 전환**: 점검 매트릭스 행의 "핵심/Deep/Addon/수동"
  소스 배지를 실제 실행 기술(K8s API 호출/kubectl/HTTP 프로브/PromQL/스냅샷/bash(SSH)/수동 입력)을
  보여주는 `ExecTechBadge` 로 교체하고, 클러스터 열 헤더 이름을 클릭하면 해당 클러스터 상세(운영
  점검 화면)로 이동한다. 로그인 직후 첫 화면(홈 기본 탭)도 업무 현황 대신 플랫폼 현황(점검 매트릭스)
  으로 바뀐다. Backend: `DeepCheckTypeSpec.exec_tech`, `checkers.EXEC_TECH`,
  `check_matrix_service._resolve_exec_tech()`. Frontend: `components/platform-status/ExecTechBadge.tsx`,
  `homeStore.ts`.

## [1.30.1] - 2026-09-09

### Added
- **ServiceNow ITSM 연동 (1차 구현) — Jira 연동 업무 수동 등록**: 이미 Jira 와 연동된
  업무를 사내에 구축된 ServiceNow ITSM 에 수동 버튼으로 등록하고 결과(티켓 번호/링크)를
  업무에 연결한다. 인증은 현재 로그인 사용자의 Jira/SSO 세션을 재사용하고(전용 인증은
  추후 개선 예정), 실제 인스턴스의 테이블명·필드 매핑은 관리자 설정에서 코드 수정 없이
  조정할 수 있다. 등록 실행 시 단계별 상세 로그를 "로그 보기" 토글로 확인할 수 있다.
  Backend: `routers/servicenow.py`, `services/servicenow_service.py`,
  `work_items.servicenow_*` 컬럼, `user_jira_credentials.servicenow_cookie_encrypted`.
  Frontend: `components/work-items/ServiceNowRegisterDialog.tsx`, `hooks/useServiceNow.ts`,
  `components/settings/ServiceNowIntegrationPanel.tsx`(Settings → 연동 (ServiceNow)).
- **K8S 자원 관리 — 자원 효율화 자동화(효율화 탭)**: 점유(request) 대비 사용률이 낮은 컨테이너의
  request 축소를 추천하고(관측 p95 × 여유율, 하한/임계/최소 절감 규칙), 드라이런(기본)→적용→롤백을
  실행 로그와 함께 수행한다. 네임스페이스별 자동 적용은 **opt-in**(전역 마스터 스위치 + NS 정책,
  쿨다운·1회 최대 감소폭·허용 시간대)이고 시스템 NS·opt-out annotation·오퍼레이터(CR) 관리
  워크로드(예: StarRocks CN)는 추천만 한다(서버가 직접 적용을 422 로 거부). NS 자원 추이
  (request/실사용/Quota 한도, 24h/7d/30d)와 저효율 NS 추이 랭킹을 가시화하고, ResourceQuota 탄력
  (used/hard ≥ 임계 시 확장, 지속 미사용 시 회수 — min/max 안에서)과 오퍼레이터 CR 어댑터
  (group/version/plural/jsonpath 로 replicas 조정)를 정책으로 등록할 수 있다. 사용률 소스는
  Prometheus 우선 → metrics-server 샘플 → 데이터 부족 순으로 자동 폴백.
  Backend: `models/k8s_efficiency.py`(NS/워크로드 샘플·추천·NS 정책·실행 로그),
  `services/k8s_efficiency/`(collector·engine·quota·apply·automation·history), `routers/k8s_efficiency.py`,
  Celery `k8s-efficiency-dispatcher`(클러스터별 cron, 기본 10분 — 수집이 Redis 스냅샷도 워밍).
  Frontend: `components/k8s-allocation/{EfficiencyTab,RecommendationTable,ApplyDialog,EfficiencyRunLog,
  NsTrendChart,LowEfficiencyRankingChart,PolicyDialog}.tsx`, `hooks/useK8sEfficiency.ts`.

### Fixed
- **K8S 자원 효율화 — 대형 클러스터에서 수집이 겹쳐 쌓여 Celery 워커를 독점하던 문제**: 300노드급
  클러스터는 전수 수집 1회가 기본 수집 주기(10분)보다 오래 걸릴 수 있는데, 디스패처가 직전 실행의
  종료 여부를 확인하지 않고 매 주기 새 실행을 계속 큐잉해 같은 클러스터의 실행이 겹쳐 쌓였다 —
  Celery 워커 pod 가 이 클러스터 하나로 계속 풀가동되고, 같은 apiserver 를 두드리는 온디맨드
  자원 집계(`/k8s-allocation`)도 덩달아 "집계중"에서 끝나지 않는 결과로 이어졌다. 클러스터당
  in-flight 락(Redis `SET NX EX`, Redis 불가 시 기존과 동일하게 fail-open)을 걸어 이전 실행이
  진행 중이면 새 실행은 무거운 조회 없이 즉시 건너뛰고 실행 이력에 "건너뜀"으로 남긴다 — 수집
  자체를 끄지 않고 클러스터별로 자기 페이스에 맞게 스로틀링된다.
  Backend: 신규 `services/k8s_efficiency/lock.py`(`try_acquire`/`release`/`guard_or_mark_skipped`),
  `celery_app.py`(`collect_k8s_efficiency_one` 진입 시 락 획득, `finally` 에서 해제),
  `services/k8s_efficiency/runs.py`(`TERMINAL` 에 `skipped` 추가). Frontend: `EffRunState`/
  `EfficiencyRunLog.tsx`(건너뜀 상태 배지).
- **K8S 자원 관리(`/k8s-allocation`) — 502 조회 실패 빈발·화면이 계속 바뀌는 문제**: 근본 원인
  두 가지를 고쳤다. (1) 자원 집계 스냅샷이 backend 프로세스 메모리에만 있어 HPA(2~10 replica)
  환경에서 1.5초 폴링이 매번 다른 파드에 맞아 파드마다 전수 스캔이 중복되고 진행률·부분 결과가
  파드마다 달랐다 → 스냅샷/진행률/락을 **Redis 에 공유**(`SET NX` 로 클러스터당 빌더 1개, Redis
  불가 시 종전 메모리 방식으로 자동 폴백). (2) POD 용량/상태 카드가 쓰던 `pods-summary` 가 전체
  Pod 를 페이징 없이 60초 요청 하나로 긁어 ingress 타임아웃(60s)과 겹쳐 502 가 났다 → 같은
  스냅샷 순회에서 상태 카운트까지 계산하는 `/allocation/pods-summary` 로 대체(전수 순회 1회).
  프론트는 GET 502/503/504·네트워크 오류를 짧은 백오프로 2회 재시도하고, 카드 프레임을 항상
  유지(early return 교체 제거)·진행바 슬롯 고정·집계 중 정렬 동결·자동갱신 타이머 재생성 방지로
  흔들림을 없앴다.
  Backend: `services/snapshot_jobs.py`(`_RedisStore`), `routers/k8s_allocation.py`(`pods_summary`
  파생, `_node_usage_one`, 드릴다운 캐시 상한), `services/k8s_paging.py`(`resource_version` 옵션 —
  노드/NS 목록 전용, Pod 순회 금지). Frontend: `services/api.ts`(GET 재시도), `hooks/useK8sAllocation.ts`
  (`useAllocProgress`, `usePodsSummary` HOLD), `components/k8s-allocation/*`(페이지 분할).
- **K8S 자원 관리 — 노드가 많을수록 느려지는 문제(최대 369노드)**: 노드 뷰가 48행을 넘으면
  `react-virtuoso` 가상 스크롤(카드 `VirtuosoGrid`/테이블 `TableVirtuoso`)로 전환하고 행 컴포넌트를
  `React.memo` 로 감싸 폴링마다 전량 리렌더되던 비용을 줄였다. 단일 노드 새로고침은 cluster-wide
  metrics 대신 노드 1건만 조회(N+1 제거). 드릴다운 캐시는 크기 상한 + 클러스터 삭제 시 무효화.
- **업무 등록(프로비저닝) — Epic 을 선택해 만든 Task 가 실제 Jira 에는 Epic 하위로 등록되지
  않던 문제**: Epic Link 는 Jira Server/DC 에서 커스텀 필드(예: `customfield_10008`)라
  인스턴스마다 필드 ID 를 설정해야 하는데, 설정 화면(Jira 연동)에 이 필드 ID 를 입력할
  곳이 아예 없어 백엔드 값이 항상 빈 채로 남아 있었다 — 그 결과 이슈 생성 자체는
  성공하지만 Epic Link 는 조용히 빠졌고, PEP DB 는 여전히 Epic 연결을 기록해 "PEP 화면엔
  Epic 하위인데 실제 Jira 는 아니다"라는 불일치가 생겼다. 설정 화면에 Epic Link 필드 ID
  입력칸을 추가했고, 백엔드는 이슈 생성 응답으로 Epic Link 가 실제로 반영됐는지
  (`epic_link_applied`)를 알려줘 반영되지 않았을 때는 PEP 에도 Epic 연결을 기록하지 않고
  생성 결과 화면에 사유를 경고로 보여준다.
  Backend: `services/jira_service.py`(`create_issue` 의 `epic_link_applied` 반환),
  `routers/jira.py`(`provision_work_item`).
  Frontend: `components/settings/JiraIntegrationPanel.tsx`(Epic Link 필드 ID 입력칸 추가),
  `components/work-items/JiraProvisionModal.tsx`(이슈 생성 성공 시에도 경고 노출).
- **에픽뷰 — Epic 이 아닌 일반 Task 가 Epic 그룹으로 잘못 노출되던 문제**: Sub-task 에
  Epic Link 값이 없으면(설정 미완료 또는 이 이슈에 값 없음) 상위(parent) Task 를 그대로
  Epic 대용으로 써서, 실제 Jira 에서는 Epic 이 아닌 일반 Task 가 에픽뷰의 Epic 그룹
  헤더로 표시되던 버그를 고쳤다. 이제 진짜 Epic Link 값이 없으면 "에픽 없음"으로 정확히
  표시하고, 실제 상하위(Task→Sub-task) 구조는 그대로 트리로 보여준다.
  Backend: `services/jira_service.py`(`extract_epic_parts` 의 parent 폴백 제거).
- **에픽뷰에 WIKI(Confluence 문서) 컬럼이 없던 문제**: 목록 뷰 컬럼 설정에서 WIKI 를
  켜도 에픽뷰는 고정 컬럼이라 반영되지 않았다. 에픽뷰에도 WIKI 컬럼을 추가했다(목록
  뷰와 동일한 `ConfluenceLinkCell` 재사용).
  Frontend: `components/work-items/WorkItemEpicView.tsx`,
  `components/work-items/ConfluenceLinkCell.tsx`(신규, 목록 뷰와 공유).

### Changed
- **업무 관리 게시판 — 컬럼 폭 자동맞춤**: 짧은 값만 들어가는 컬럼(DL#/WIKI/등록 타입 등)
  도 하드코딩 기본폭이 넉넉하면 오른쪽 여백이 계속 남고, 리사이즈 그립 더블클릭도 그
  하드코딩 기본값으로 되돌아갈 뿐이라 여백이 줄어들지 않던 문제를 고쳤다. 이제 컬럼 폭은
  실제 렌더된 셀 내용(`scrollWidth`) 기준으로 자동 계산되고, 계산된 값은 그대로 고정·저장
  된다 — 데이터가 처음 로드된 직후 아직 손대지 않은 컬럼에 한 번 적용되고, 더블클릭하면
  그 컬럼만 다시 지금 내용 기준으로 재계산한다.
  Frontend: `hooks/useColumnWidths.ts`(`autoFit`/`autoFitMissing`),
  `pages/WorkItemBoardPage.tsx`, `components/work-items/WorkItemTableRow.tsx`
  (셀마다 `data-col` 마커 추가).
  - **후속 수정**: 브라우저에서 실제로 확인해보니, 기본 뷰가 에픽뷰인 배포에서는 데이터
    로드 시점에 아직 목록 뷰(및 그 `data-col` 셀)가 DOM 에 없어 자동맞춤이 조용히 한 번
    실패하고 이후 목록 뷰로 전환해도 재시도되지 않는 문제가 있었다. 자동맞춤 effect 가
    `viewMode === 'table'` 일 때만 실행되도록 가드를 걸고 `viewMode` 를 의존성에 추가해
    목록 뷰로 전환되는 순간 다시 시도하게 했다. `ResizeGrip` 더블클릭 툴팁의 예전 문구
    ("기본값 복원")도 정리했다.

## [1.30.0] - 2026-08-26

### Added
- **Jira · Confluence 자동 생성 — Epic 생성 지원**: 업무를 Jira 이슈로 만들 때 이슈 종류로
  Epic 을 고르면 지금까지는 Jira Server/DC classic 프로젝트가 필수로 요구하는 "Epic Name"
  커스텀 필드가 빠져 있어 생성이 400 으로 실패할 수 있었다. 이제 공통 설정에서 Epic Name
  필드 ID(예: `customfield_10011`)를 지정하면 Epic 생성 시 함께 전송되고, 생성 모달에서
  이름을 직접 수정할 수 있다(미지정 시 제목으로 채움). 필드 ID 를 설정하지 않은 배포는
  기존과 동일하게 동작한다(값 전송 안 함).
  Backend: `services/jira_service.py`(`create_issue` 에 `epic_name`/`epic_name_field`
  추가 — 스킴에 없으면 그 필드만 빼고 재시도), `schemas/jira.py`
  (`JiraConfig.jira_epic_name_field`, `ProvisionRequest.epic_name`,
  `JiraCreateRequest.epic_name`), `routers/jira.py`(`/jira/config`·`/jira/provision`·
  `/jira/create` 반영).
  Frontend: `JiraIntegrationPanel.tsx`(Epic Name 필드 ID 설정 입력), `JiraProvisionModal.tsx`
  (이슈 종류가 Epic 일 때 "Epic 이름" 입력 노출).

## [1.29.1] - 2026-08-24

### Changed
- **시스템 담당자 명부와 로그인 계정을 하나로 통합**: 지금까지 담당자 명부(사번/이메일/
  좌석 등)는 `app_settings` 의 JSON 목록, 로그인 계정(`users` 테이블)은 별도 저장소였고
  둘 사이는 "사번이 있으면 로그인 계정을 한 번 만들어 준다"는 단방향·생성전용 동기화로만
  이어져 있었다 — 명부에서 이름을 고쳐도 이미 만든 계정에는 반영되지 않고, 계정 쪽에서
  역할을 바꿔도 명부에는 보이지 않는 문제가 있었다. 이제 `users` 테이블 자체가 담당자
  명부를 겸한다(사번이 있으면 로그인 필드까지 채워진 한 행, 없으면 로그인 없는 순수 명부
  행). Settings ▸ 시스템 담당자 탭의 "담당자 명부"/"로그인 계정" 서브탭 2개도 하나의 표로
  합쳐졌다 — 사번 입력 시 로그인 계정이 자동 발급되고, 사번을 지우면 자동 해제된다.
  Backend: `models/user.py`(`User` 에 `employee_id`/`email`/`ip`/`seat_location`/
  `primary_role`/`secondary_role` 추가, `username`/`hashed_password` nullable),
  `routers/ui_settings.py`(`/assignees`·`/assignees/me` 가 `users` 테이블을 직접
  다룸), `routers/jira.py`(담당자 매칭 헬퍼가 `users` 테이블 기준으로 단순화),
  `routers/work_items.py`(ownership 판정의 사번↔이름 브리지가 더 이상 별도 조회 없이
  로그인 사용자 자신의 행에서 바로 나옴), `services/assignee_accounts.py`(구 JSON
  명부를 흡수하는 1회성 마이그레이션), `main.py`(부팅 시 1회 마이그레이션 실행).
  Frontend: `components/settings/AssigneeManager.tsx`(명부+계정 통합 표, 역할 변경·
  비밀번호 재설정·삭제·명부 무관 계정 추가 포함), `SystemUserAccountManager.tsx` 제거,
  `SettingsPage.tsx`(서브탭 제거), `types/index.ts`(`Assignee` 타입에 계정 필드 추가).

## [1.29.0] - 2026-08-20

### Added
- **업무 관리 게시판 — Settings(공통 설정, admin 전용)**: 게시판 제목 옆 Settings 아이콘을
  admin 만 볼 수 있고, 클릭하면 (1) 보여주기 뷰(목록/달력/칸반/에픽뷰) 노출 여부 + 기본
  뷰, (2) 헤더 배지(전체/WIP/Done/지연) 노출 여부를 전 사용자 공통으로 설정할 수 있다.
  기본값은 에픽뷰+목록만 노출(기본 뷰=에픽뷰, 달력·칸반 숨김), 배지 4개는 전부 숨김.
  Backend: `GET/PUT /api/v1/ui-settings/work-item-board`(`routers/ui_settings.py`,
  `AppSetting` key `work_item_board_settings`, GET 은 인증만·PUT 은 `require_admin`).
  Frontend: `components/work-items/WorkItemBoardSettingsModal.tsx`,
  `hooks/useUiSettings.ts`(`useWorkItemBoardSettings`/`useUpdateWorkItemBoardSettings`),
  `pages/WorkItemBoardPage.tsx`.

## [1.28.0] - 2026-08-20

### Added
- **업무 관리 게시판 — 등록 타입(Jira 이슈 종류) 필터**: 필터 바에 등록 타입(Task/Sub-task/
  Bug/...) 드롭다운을 추가했다. Jira 이슈 종류는 프로젝트마다 값이 달라 고정 enum 이
  아니라, 그동안 어떤 조회로든 걸려든 값을 계속 누적해(`seenJiraTypes`) 옵션으로 쓴다 —
  등록 타입으로 좁혀 걸었을 때 그 값 하나만 남아 다른 선택지가 사라지는 걸 막기 위함.
  Backend: `routers/work_items.py`(`_apply_filters` `jira_issue_type` — ILIKE 정확 일치,
  `GET /work-items` · `GET /work-items/export/csv` 둘 다 적용). Frontend:
  `pages/WorkItemBoardPage.tsx`, `services/api.ts`(`WorkItemFilters.jiraIssueType`).
- **Jira 자동 생성 팝업 — Epic 키/상위 이슈 선택 목록에 텍스트 필터 추가**: 프로젝트
  이슈가 많으면 목록에서 원하는 걸 찾기 번거로워, 조회된 목록 위에 키/제목으로 좁히는
  필터 입력을 추가했다(로컬 필터 — 이미 받아온 목록만 좁히고 추가 조회는 하지 않음).
  Frontend: `components/work-items/JiraProvisionModal.tsx`(`IssueLookupPicker`).

### Changed
- **업무 관리 게시판 — 헤더 버튼 라벨 축약**: "Jira 가져오기"→"JIRA", "Confluence 연동"→
  "Confluence", "CSV 추출"→"CSV" 로 버튼 표시 텍스트를 줄였다. 전체 설명은 각 버튼의
  `title` 툴팁으로 옮겼다(CSV 버튼은 툴팁이 없었어서 새로 추가).
  Frontend: `pages/WorkItemBoardPage.tsx`.

### Fixed
- **Jira 자동 생성 팝업 — Epic/상위 이슈를 고른 뒤 입력이 안 되는(사라지는) 버그**: 폼을
  서버 기본값으로 채우는 effect 가 `[defaults, item]` 이 바뀔 때마다(모달을 열어둔 채로
  10초 넘게 있다가 창 포커스가 돌아오는 등, `useProvisionDefaults` 의 배경 재조회로도
  트리거됨) 무조건 다시 실행돼 폼 전체를 초기화했다 — 사용자가 이미 골라 넣은 Epic
  키·상위 이슈를 포함한 모든 입력이 조용히 사라져 "입력이 안 되는" 것처럼 보였다. 이
  모달이 열린 뒤 업무 1건당 **한 번만** 초기화하도록 고쳐, 배경 재조회가 입력값을 덮어
  쓰지 않는다.
  Frontend: `components/work-items/JiraProvisionModal.tsx`.

## [1.27.5] - 2026-08-18

### Added
- **업무 관리 게시판 — 에픽뷰 추가**: 목록/달력/칸반 옆에 네 번째 뷰(`에픽뷰`)를 추가했다.
  Epic → Task → Sub-task 순으로 정렬한 표로, Epic 은 Jira Epic Link(`jiraEpicKey`, 없으면
  레거시 `jiraEpic` 문자열)로 묶고 Task/Sub-task 는 PEP 자체 상하위(`parentId`) 또는 Jira
  Task→Sub-task(`jiraParentKey`→`jiraIssueKey`) 체인으로 임의 깊이까지 재귀 구성한다. Epic
  없는 업무는 "에픽 없음" 그룹으로 모아 목록에서 빠지지 않는다. Epic 그룹·각 하위 노드
  모두 기본 펼침이며 개별 접기/펼치기가 가능하다. "변경" 열 드롭다운(대표 아이콘 + hover
  메뉴)은 목록 뷰와 로직을 공유하도록 `WorkItemActionsMenu` 로 분리해 재사용한다.
  Frontend: `pages/WorkItemBoardPage.tsx`, `components/work-items/WorkItemEpicView.tsx`(신규),
  `components/work-items/WorkItemActionsMenu.tsx`(신규, `WorkItemTableRow.tsx` 에서 추출).

### Changed
- **업무 관리 게시판 — 목록 컬럼 정리**: "상위업무" 컬럼을 기본 숨김으로 전환했다(Epic→Task
  체인이 필요하면 에픽뷰를 쓰거나 컬럼 설정에서 켠다). "이슈 종류"→"등록 타입", "DL"→"DL#"
  으로 라벨을 바꾸고, 이 둘과 "WIKI" 세 컬럼은 짧은 칩 하나만 들어가는데도 기본폭이 넓어
  오른쪽에 빈 공간이 크게 남던 문제를 폭 자체를 줄이고 오른쪽 패딩도 좁혀(`tightRight`
  컬럼 메타) 해결했다. "담당자(정/부)" 컬럼은 "담당자"로 이름을 바꾸고 정/부 두 명을
  함께 관리하던 편집 UI 를 실제 담당자 한 명만 지정하는 단일 편집 셀로 단순화했다
  (`secondaryAssignee` 필드 자체는 유지 — 칸반/에픽뷰/멤버보드 등 다른 화면은 계속 참조).
  컬럼 기본값이 여러 곳에서 바뀌어 로컬 저장 키를 `item-board-table-v2`→`v3` 로 올렸다(기존
  방문자도 새 기본값을 그대로 받는다).
  Frontend: `components/work-items/workItemColumns.ts`, `WorkItemTableRow.tsx`,
  `pages/WorkItemBoardPage.tsx`.
- **업무 관리 게시판 — 컬럼 설정 박스에 "저장" 기능 추가**: 컬럼 순서/표시여부/폭은 이미
  바뀔 때마다 자동 저장됐지만 사용자가 "지금 저장됐다"를 확인할 방법이 없었다. "컬럼"
  버튼을 눌러 여는 박스에 "현재 설정을 기본값으로 저장"(디바운스 없이 즉시 저장 + 토스트
  확인) 버튼을 추가했다. "기본값으로 복원"도 그동안 순서/표시여부만 되돌리고 폭은 그대로
  두던 걸 폭까지 함께 초기화하도록 고쳤다.
  Frontend: `hooks/useColumnWidths.ts`/`useColumnLayout.ts`(`saveNow`),
  `components/work-items/ColumnSettingsMenu.tsx`, `pages/WorkItemBoardPage.tsx`.

### Fixed
- **Jira 신규 이슈 생성 — 라벨/컴포넌트가 Jira 화면에 반영되지 않는 버그**: 업무 등록에서
  Jira 신규 생성 시 우선순위/담당자/Epic 등 다른 선택 필드 하나만 프로젝트 스킴에 없어도
  400 응답을 받아 라벨·컴포넌트까지 통째로 빼고 재시도했고, 그 결과 이슈는 생성되지만
  Jira 화면엔 라벨/컴포넌트가 비어 있었다(PEP 는 요청값 그대로 저장해 표에는 정상 표시되는
  것처럼 보임). 이제 400 응답의 `errors` 에 실제로 찍힌 필드만 빼고 재시도해, 문제 없는
  라벨/컴포넌트는 그대로 전송된다. Backend: `services/jira_service.py`(`create_issue`).
- **업무 관리 게시판 — "변경" 드롭다운이 hover 시 깜빡이는 버그**: 바깥 클릭을 감지하려고
  깔았던 전체화면 `fixed inset-0` 오버레이가 (portal 이라 트리거보다 나중에 마운트되면서)
  트리거 버튼 바로 위에 얹혀 hover 이벤트를 가로챘다 — mouseleave→닫힘→오버레이 사라짐→
  다시 마우스가 트리거에 닿아 mouseenter→열림 이 반복되며 박스가 깜빡였다. `ColumnSettingsMenu`
  와 동일한 `mousedown` 전역 리스너 방식으로 바꿔 해결했다.
  Frontend: `components/work-items/WorkItemActionsMenu.tsx`.

## [1.27.4] - 2026-08-18

### Changed
- **업무 관리 게시판 — "관리" 컬럼을 "변경" 으로 개편**: 전체 수정·Jira/Confluence 생성·
  재가져오기·보내기·연결 관리·동기화·하위 업무 추가·삭제까지 최대 8개였던 개별 아이콘을
  대표 아이콘(`Settings2`) 하나로 접고, hover(또는 클릭) 시 아이콘·색상·라벨을 갖춘
  드롭다운으로 펼치도록 바꿨다. 컬럼 라벨도 "관리"→"변경"으로, 기본 폭도 110px→64px로
  줄었다. 드롭다운은 표의 가로 스크롤/모서리 라운딩 컨테이너에 잘리지 않도록 `document.body`
  로 portal + fixed 좌표 앵커링(`SearchableSelect` 의 `menuPortal` 과 동일 패턴)한다(기존
  inline `absolute` 로는 컨테이너 경계에서 잘려 보이지 않는 문제가 있었음). 이미 컬럼 폭을
  개인화해 저장한 사용자는 기존 폭을 유지하며(컬럼 설정의 "기본값으로 복원"으로 반영 가능),
  새로 게시판을 여는 사용자만 좁아진 기본 폭을 받는다. Frontend:
  `components/work-items/WorkItemTableRow.tsx`, `components/work-items/workItemColumns.ts`.

### Added
- **리치텍스트 에디터 — 마크다운 원문 붙여넣기 인식**: 업무 노트(work guide/ops note 등)
  에서 쓰는 `RichTextEditor` 에 다른 곳(VSCode·터미널·다른 마크다운 편집기 등)에서 복사한
  서식 없는 마크다운 원문을 붙여넣으면 `#`/`-`/`` ``` `` 같은 문법 기호가 그대로 박히는 대신
  자동으로 리치 콘텐츠(제목/목록/코드블록/굵게/링크/표)로 변환되도록 했다. 이미 서식 있는
  HTML 을 들고 오는 붙여넣기(Word/웹페이지 등)는 기존 동작 그대로 유지한다. 파일로 `.md` 를
  불러오는 툴바 버튼과 동일한 변환 엔진(`marked`)을 공유한다.
  Frontend: `components/editor/RichTextEditor.tsx`(`handlePaste`, `looksLikeMarkdown`,
  `RICH_HTML_TAG_RE`).

## [1.27.3] - 2026-08-12

### Fixed
- **Jira·Confluence 자동 생성 — 담당자 미등록 버그, 상위 페이지 탐색 개선**: Jira 이슈
  자동 생성 시 담당자(assignee) 필드를 아예 전송하지 않아 Jira 쪽에 담당자가 비어있던
  것을 고쳤다. 기본값은 로그인한 사용자 자신(본인 Jira 계정이 연동돼 있을 때)이고,
  화면에서 다른 PEP 사용자로 바꿀 수 있다(단, 그 사용자도 본인 Jira 계정을 연동해야
  선택 목록에 나온다 — 검증되지 않은 이름 매칭은 하지 않음). 이를 위해 사용자별 Jira
  자격증명에 표시명과 별개로 **원본 로그인 계정**(`jira_username`)을 저장하도록 스키마를
  보강했다. Confluence 문서 생성에서는 "상위 페이지 ID" 입력칸에 mouseover 하면 그
  페이지의 제목을 툴팁으로 보여주고, "가져오기" 버튼으로 그 아래 하위 페이지 목록을
  조회해 그중 하나를 새 상위 페이지로 선택할 수 있게 했다(선택한 페이지 밑에 문서 생성).
  Backend: `models/user_jira_credential.py`(`jira_username` 컬럼), `main.py`(마이그레이션),
  `services/jira_service.py`(`create_issue` assignee), `services/confluence_service.py`
  (`get_children`), `schemas/jira.py`, `routers/jira.py`(`provision_defaults`/
  `provision_work_item`/`create_jira_issue` + `/jira/confluence/page-info`,
  `/jira/confluence/children`). Frontend: `components/work-items/JiraProvisionModal.tsx`,
  `hooks/useJira.ts`, `services/api.ts`, `types/index.ts`.

## [1.27.2] - 2026-08-12

### Fixed
- **플랫폼 업무 현황 — 담당자별 진행 현황 범례 위치**: 주간 스윔레인 뷰의 상태 색 범례가
  패널 하단(스크롤해야 보임)에 있어 눈에 띄지 않던 것을 툴바 바로 아래로 옮겨 스크롤 없이
  보이게 했다. Frontend: `components/dashboard/WeeklyStatusTimeline.tsx`.
- **업무 상세 — 담당자별 진행 현황에서 열 때 "업무를 찾을 수 없습니다" 오탐**: 상세 화면이
  상한(100건)·정렬이 걸린 목록 조회 결과에서 `find` 로 항목을 찾다 보니, 홈 위젯처럼 더
  넓은 범위(500건)로 조회한 화면에서 그 범위 밖(오래된) 업무를 클릭하면 실제로는 존재하는
  업무도 "찾을 수 없음"으로 오판했다. 단건 조회 API(`GET /work-items/{id}`)를 직접 쓰도록
  고쳤다. Frontend: `hooks/useWorkItems.ts`(`useWorkItem` 신규), `pages/WorkItemDetailPage.tsx`.

### Fixed
- **업무 관리 게시판 — 필터/컬럼 개편, Jira 가져오기 제목 정리**: "필터 더보기" 팝오버를
  없애고 담당자/우선순위/모듈/스프린트/기간 필터를 전부 한 줄에 인라인으로 노출, "시간"
  토글과 "필드"(사용자 정의 필드 관리) 버튼을 제거했다. 필터는 더 이상 값이 바뀔 때마다
  자동 저장되지 않고 "필터 저장" 버튼을 눌러야 사용자별로 유지되며(기본 필터링은 항상
  빈 상태로 시작 — "내 업무" 기본 ON, 진행중 스프린트 자동 선택도 제거), 기본 컬럼
  순서를 상태·담당자·상위업무·이슈종류·DL·WIKI·작업제목·시작일·마감일·관리·업무 분류로
  재지정했다. 구 "작업 제목" 셀에 인라인으로 붙어 있던 Jira 키 칩과 Confluence 문서
  칩을 "DL"/"WIKI" 독립 컬럼으로 분리하고, Jira 가져오기 시 제목에 섞여 들어가던 이슈
  키 접두어(`"DL-42 요약"` 형식)를 제거해 요약문만 저장하도록 고쳤다. Jira 연결 관리
  다이얼로그에서 "연결 해제하고 이 업무도 삭제"를 눌렀을 때 확인 팝업이 뒤에 가려져
  동작하지 않던 버그도 함께 고쳤다(공용 `ConfirmDialog` 가 다른 모달보다 항상 위에
  그려지도록 z-index 조정). Backend: `services/jira_service.py`(`map_jira_issue`),
  `routers/jira.py`(`import_excel_save`). Frontend: `pages/WorkItemBoardPage.tsx`,
  `components/work-items/WorkItemTableRow.tsx`, `components/work-items/workItemColumns.ts`,
  `components/common/ConfirmDialog.tsx`.

### Fixed
- **Pod 로그/클러스터 이벤트 SSE 스트림 — 무응답 원인이던 스레드풀 고갈 방지**: 로그
  뷰어 탭을 여러 개 열면(특히 `follow=True` tail) kubernetes SDK 의 blocking 스트림이
  anyio 스레드풀 슬롯을 스트림 수명 내내 점유해, 그 프로세스가 받는 나머지 API 요청이
  전부 멎는 문제를 고쳤다. 프로세스당 동시 스트림 상한(`LOG_STREAM_MAX_CONCURRENT`,
  초과 시 429) · 최대 스트림 수명(`LOG_STREAM_MAX_DURATION_SECONDS`) · anyio 스레드풀
  총량 상향(`SYNC_THREADPOOL_SIZE`) · uvicorn `--workers 2` 를 추가했다. Backend:
  `routers/analyze.py`(`stream_pod_logs`, `stream_cluster_events`), `main.py`,
  `config.py`, `Dockerfile`. Infra: `k8s/base/backend/deployment.yaml`,
  `helm/.../backend-deployment.yaml`, `docker-compose.yml`(워커 배증에 맞춰
  `DB_POOL_SIZE`/`DB_MAX_OVERFLOW` 재조정).
- **버전 이력(`/versions`) — 클러스터 config 스냅샷 무제한 이력 로드**: "현재 버전",
  CSV export, 아키텍처 그래프 3개 엔드포인트가 component 당 최신 스냅샷을 고르려고
  클러스터 전체 스냅샷 이력(`cluster_config_snapshots`, 로그성 테이블이라 무한 증가)을
  Python 으로 읽어와 dedup 했던 것을, PostgreSQL `DISTINCT ON` 으로 DB 에서 바로
  최신 1건씩만 가져오도록 고쳐 운영 기간이 길어질수록 느려지던 문제를 없앴다.
  Backend: `routers/versions.py`.

### Changed
- **대용량 JSON 응답 압축 + 직렬화 속도**: 목록 API 응답에 gzip 압축을 적용하고
  (SSE 스트림 5곳은 실시간성 보호를 위해 자체 제외), JSON 직렬화를 stdlib `json` 에서
  `orjson`(Rust) 으로 바꿨다. Backend: `main.py`(`GZipMiddleware`,
  `default_response_class=ORJSONResponse`), `requirements.txt`.
- **인증 라이브러리 교체 — 유지보수 중단된 python-jose/passlib 제거**: JWT 는
  `python-jose`(마지막 릴리스 2021년)에서 `PyJWT` 로, 비밀번호 해시는 `passlib`(bcrypt
  4.1+ 와 호환 문제로 `bcrypt==4.0.1` 고정이 필요했던) 대신 `bcrypt` 를 직접 호출하도록
  바꿔 bcrypt 를 최신 버전으로 올릴 수 있게 했다. 기존 bcrypt 해시는 형식이 동일해
  재로그인/비밀번호 재설정 없이 그대로 검증된다. Backend: `auth/security.py`,
  `requirements.txt`.

## [1.27.1] - 2026-08-10

### Changed
- **메인 사이드바 — 릴리즈 노트/버그 픽스 로그를 VOC 게시판 탭으로 통합**: 하단 레일의
  "릴리즈 노트" · "버그 픽스 로그" 아이콘 2개를 없애고, "사용자 VOC 게시판" 아이콘 하나가
  여는 SidePane 안에 [VOC / 릴리즈 노트 / 버그 픽스 로그] 3개 탭으로 통합했다. 각 탭 본문은
  기존 컴포넌트를 그대로 재사용하며, 비활성 탭은 데이터를 미리 가져오지 않는다(지연 로드).
  Frontend: `components/layout/UserFeedbackPanel.tsx`(신규), `components/layout/Sidebar.tsx`.

### Fixed
- **업무 관리 게시판 — Jira 마감일 미반영 및 UX 개선**: 행 단위 "보내기"(Jira 반영)가
  제목/설명/우선순위만 전송하고 마감일(due date)은 빠뜨려 PEP 에서 마감일을 바꾸고
  보내도 Jira 쪽 duedate 가 그대로였던 것을 고쳤다. 그 외 "Jira 가져오기" 버튼 아이콘을
  행의 "보내기"(Upload) 아이콘과 대칭되는 방향(Download)으로 바꿔 일관성을 맞추고, 목록
  최상단의 인라인 "행 추가" 기능을 제거했으며(등록은 "업무 등록" 팝업으로 통일), "필터
  더보기" 버튼에 마우스오버 hover 배경을 추가했다. Backend: `routers/jira.py`
  (`push_to_jira`). Frontend: `pages/WorkItemBoardPage.tsx`,
  `components/work-items/WorkItemTableRow.tsx`(`AddWorkItemRow` 제거),
  `components/work-items/JiraPushDialog.tsx`.
- **업무 등록 팝업 — 담당자 기본값**: `QuickAddTaskModal` 신규 등록 시 담당자가 비어있던
  것을 로그인한 본인으로 기본 채움(하위 업무는 기존대로 상위 업무 담당자를 물려받음).
  Frontend: `components/dashboard/QuickAddTaskModal.tsx`.
- **업무 관리 게시판 — 담당자 뱃지 정/부 표시 제거**: 목록 뷰·칸반 카드의 담당자 뱃지에
  붙던 "정:"/"부:" 접두어를 지우고 이름만 표시. Frontend:
  `components/work-items/WorkItemTableRow.tsx`, `WorkItemKanban.tsx`.

### Added
- **스크립트 라이브러리(`/scripts`, 신규 화면)**: Batch Jobs·점검 매트릭스의 실행 로직이
  파이썬 파일에 하드코딩돼 있어 UI 편집·재사용·버전관리가 불가능하던 것을 해소하는 배치 잡
  실행 모델 재설계 **Phase 1** — Python/Ansible Playbook/Shell 스크립트를 DB 에 저장하고
  UI 에서 바로 작성·버전관리(새 버전 저장 시 자동으로 "현재 버전"이 되고 이전 버전은 불변
  보존, 롤백은 새 버전 없이 포인터만 이동)·테스트 실행(저장 전 초안도 즉시 실행, 자격증명·
  결과 모두 영속화하지 않음)할 수 있다. 테스트 실행 결과는 기존 `ExecutionStepsTimeline`/
  `CommandTraceList` 를 그대로 재사용해 단계별 진행과 실행된 명령을 시각화한다. Python
  스크립트 실행(대상 클러스터의 일회용 K8s Job)은 Phase 2 예정 — 지금은 명확한 사유와 함께
  501 을 반환한다. 권한은 `require_operator` 기본 허용 + `AppSetting` 토글로 admin 전용
  전환 가능. 아직 Batch Job/점검 항목이 스크립트를 참조하지는 않는다(연결은 Phase 2).
  설계: `docs/02-design/features/batch-jobs-execution-redesign.design.md`. Backend:
  `routers/scripts.py`, `models/executable_script.py`, `services/script_test_run.py`.
  Frontend: `pages/ScriptsPage.tsx`, `components/scripts/`, `hooks/useScripts.ts`.
- **Batch Jobs — 스크립트 라이브러리 연동 (Phase 2)**: "새 잡" 등록 시 **실행 방식** 을
  시스템 제공(기존 3종 하드코딩 executor) 또는 **스크립트 선택**(`/scripts` 라이브러리의
  Shell/Ansible Playbook 스크립트) 중 고를 수 있다 — 버전은 항상 최신 또는 특정 버전에
  고정 가능하며, 실제 실행 시점에 사용된 버전은 매 실행 기록에 스냅샷으로 남는다(스크립트가
  나중에 수정돼도 과거 실행 기록은 그때 정확히 뭐가 돌았는지 그대로 보여준다). 실행은 기존
  단계별 추적(`ExecutionStepsTimeline`/`CommandTraceList`)에 그대로 편입돼 스케줄(cron)·
  수동 실행·중지가 기존 배치 잡과 동일하게 동작한다. 스크립트가 Batch Job 에 연결돼 있으면
  스크립트 라이브러리에서 삭제할 수 없다(409, 참조 건수 안내). Python 스크립트는 아직
  지원하지 않는다(Phase 2 의 K8s Job 실행기 구현 예정). Backend: `models/batch_job.py`
  (`execution_mode`/`script_id`/`script_version_id`), `services/batch_jobs/script_executor.py`,
  `services/batch_job_service.py`, `routers/batch_jobs.py`, `routers/scripts.py`(사용 중
  스크립트 삭제 차단). Frontend: `CreateBatchJobWizard.StepType.tsx`(실행 방식 토글 +
  스크립트/버전 선택), `BatchJobRow.tsx`/`BatchJobSlideOver.tsx`/`.EditForm.tsx`(스크립트
  이름 표시).

## [1.27.0] - 2026-08-10

### Added
- **플랫폼 현황 — 점검 매트릭스 셀 즉시실행**: 매트릭스 셀에 hover 시 ▶ 버튼이 나타나고,
  클릭하면 "지금 실행하시겠습니까?" 확인 팝업 후 그 셀(항목×클러스터)만 즉시 실행한다
  (수동 입력 항목은 제외). 기존 클러스터/항목 단위 일괄 실행과 같은 확인 절차·실행
  인프라(`ConfirmDialog`, `useRunCheckMatrixCell`)를 그대로 재사용한 프론트엔드 전용
  변경으로, 스키마·API 변경은 없다(배치 잡 실행 모델 재설계 Phase 0 —
  `docs/02-design/features/batch-jobs-execution-redesign.design.md`). Frontend:
  `components/platform-status/PlatformStatusMatrix.tsx`.

### Fixed
- **버전·설정(/versions) — impeccable critique P0+P1 반영 (수집 실행 로그·raw 출력 버그)**:
  이 화면의 수집 실행 8종이 결과를 토스트 요약(오류 앞 3건 절단)으로만 남기던 것을 고쳤다.
  페이지의 **지금 수집/MinIO 수집**에 "로그 보기" 토글 + 세션 수집 로그 패널(경고 전체
  기록)을 추가했고, SSH 수집 모달 4종(etcd/인증서/커널/kubelet)의 결과 표에 호스트별
  **raw 출력(stdout/stderr/exit code) 열람** 열을 추가했다 — 백엔드가 성공 호스트에도
  원본 출력을 첨부하도록 확장(스냅샷 저장 데이터에는 미포함이라 dedup 해시 불변).
  노드 NIC 모달의 기존 raw 출력 뷰어는 **camelCase 변환 버그로 한 번도 렌더된 적이 없었다**
  — axios 응답 인터셉터가 `raw_stdout` 을 `rawStdout` 으로 바꾸는데 타입/코드가 snake_case
  를 읽고 있었다(수정). etcd 모달의 **systemd unit 입력이 표시만 바뀌고 실제 수집에는
  반영되지 않던 플라시보**였던 것을 payload 전송으로 고쳤다. 그 외: 메인 스냅샷 조회
  실패가 "스냅샷 없음" 빈 상태로 위장되던 것(+ 히스토리/diff/모달 노드 목록 동일 패턴)을
  오류·재시도 분기로 구분, 오류 목록 절단(slice 3건)을 펼침형 전체 목록으로 교체, SSH
  자격증명(password/private key) 포함 입력 전반의 키보드 포커스 표시 누락을 focus ring
  으로 보강(페이지 검색창의 이중 opt-out 포함). Backend: `routers/versions.py`(수집 5종
  per-host raw 첨부). Frontend: `pages/VersionsPage.tsx`,
  `components/versions/RawOutputDetails.tsx`(신규 공용),
  `components/versions/*Modal.tsx` 5종, `types/index.ts`.

### Fixed
- **클러스터 관리(/cluster-manage) — impeccable critique 15건 반영**: 이 화면의 수집
  실행(재수집/IP 수집/일괄 수집)이 결과를 토스트 요약으로만 남기고, 특히 일괄 수집 실패가
  익명 카운트("실패 3")로 삼켜지던 것을 고쳤다 — 새 **수집 로그** 패널("로그 보기" 토글)이
  대상별 성공/실패와 사유를 한 줄씩 기록하고, 실패분만 골라 재시도할 수 있다(CLAUDE.md
  실행-로그 필수 규칙). 행 드래그 정렬에 KeyboardSensor 를 등록해 그립이 화살표 키로도
  실제로 동작하게 했고(D-052 미완분), per-row "IP 수집"에 일괄 경로와 동일한 확인 절차를
  추가했다. 툴바를 재구성해 **검색을 상시 노출**하고 저빈도 도구(이름 표준화/컬럼 관리/너비
  리셋)를 "도구" 팝오버로 접었으며, 같은 팝오버의 **표시 컬럼** 토글로 기본 컬럼을 켜고 끌
  수 있다 — 같은 nodeIps 데이터를 반복하던 bond0/bond1 컬럼은 기본 숨김(언제든 재활성
  가능, 상세는 노드 IP 트리·카드 뷰에 유지). 그 외: 커스텀 컬럼 조회 실패를 빈 상태와
  구분(모달 에러 분기 + 헤더 경고 배지), 커스텀 컬럼 라벨/순서 저장 실패의 무음 처리 해소
  (D-042 클래스 재발분) + 순서 스왑 연타/중복 sortOrder 가드, 인라인 편집·NIC 수집 모달
  전반 focus ring 누락 보강, 컬럼 헤더 provenance 설명을 키보드/스크린리더 접근 가능한
  Tooltip 으로 병행 제공, 카드 뷰 CIDR 겹침에 상대 클러스터명 텍스트 병기(색상 단독 해소),
  클러스터명 아래 마지막 갱신 상대시각 표시, 체크박스 커스텀 셀 연타 가드+aria-pressed,
  NIC 수집 성공 호스트도 raw 출력 열람 가능, Cilium 모달 오류 사유 표시+이모지 제거,
  스켈레톤 컬럼 수 실제 표와 일치. Frontend: `pages/ClusterManagePage.tsx`,
  `components/cluster-manage/*`(ClusterTableRow, ClusterCard, ClusterCustomFieldsManager,
  ClusterCustomCell, CiliumConfigModal, StandardizeClusterNamesModal),
  `components/common/InlineEdit.tsx`, `components/versions/NodeNicsCollectModal.tsx`.

### Fixed
- **노드 서버스펙 대장(/node-specs) — impeccable critique 12건 반영**: 헤더의 CSV내보내기/
  템플릿/CSV업로드/엑셀붙여넣기/HostFacts수집/클러스터임포트 6개 버튼이 색만 다르게 동일
  비중으로 나열돼 있던 것을 "내보내기"/"가져오기" 드롭다운 메뉴 2개로 접어 "신규 등록"만
  유일한 강조 버튼으로 남겼다. **Host Facts 수집(SSH)** 실행은 CLAUDE.md 필수 규칙(실행
  버튼은 상세·실시간 로그 + 사용자가 켜고 끄는 로그 보기)을 위반해 결과를 건수 토스트
  하나로만 보여주고 실패 호스트를 알 방법이 없었다 — 실행 전 확인 절차를 추가하고, 완료
  후 모달을 자동으로 닫지 않고 호스트별 상태를 로그 뷰(접기/펼치기)로 남기게 했다.
  그 외: 목록 조회 실패가 "등록된 서버 없음"과 똑같이 보이던 것을 별도 에러 상태로 구분,
  상태 배지/헤더 버튼/디스크 타입의 하드코딩 팔레트 색을 `--status-*` 토큰으로 교체,
  CSV/엑셀 붙여넣기의 중복 hostname 사전 경고 + 적용 후 오류 itemize + 대용량 경고,
  3개 모달 닫기(X) 버튼 aria-label 보강, Host Facts 모달 입력 6곳 focus ring 추가,
  SSD/VM 순환 토글에 aria-pressed + 저장 중 재클릭 방지, 표를 `MacCard` 로 통일,
  역할 필터에 `ingress` 옵션 추가. Frontend: `pages/NodeSpecPage.tsx`,
  `components/node-specs/NodeSpecCsvUploadModal.tsx`,
  `components/node-specs/NodeSpecPasteModal.tsx`,
  `components/node-specs/NodeSpecEditModal.tsx`,
  `components/node-specs/DiffRow.tsx`(신규 — 두 모달이 공유하던 diff 행 렌더러를
  분리해 중복 제거).

## [1.26.1] - 2026-08-06

### Added
- **테마 3종 추가 — Summer Breeze / Wildflower Meadow / Tropical Punch**: Figma 색상 조합
  라이브러리의 실제 배색 3개(조합 100/97/52)를 그대로 옮긴 앱 전체 UI 테마가 추가됐다.
  기존 Burnt Sienna/Tuscan Sunset/Electropop 에 이어 사이드바 테마 순환 버튼에 편입돼
  총 10종 테마가 됐다. Frontend: `index.css` 에 `html.summer-breeze` /
  `html.wildflower-meadow` / `html.tropical-punch` 토큰 블록 추가, `themeStore.ts`
  `Theme`/`STANDALONE_THEMES` 확장, `Sidebar.tsx` 테마 순환/라벨/아이콘 갱신.
- **클러스터 아이콘 빌더 — 배색 패턴을 아이콘 빌더에서 직접 선택 가능**: 배색 패턴(Burnt
  Sienna 등 6종)이 지금까지 Settings ▸ 운영레벨 관리에만 있어 실제 아이콘 빌더 화면에서는
  적용할 방법이 없었던 문제를 고쳤다 — "빌더" 탭에 배색 패턴 스와치를 추가해, 클릭 한 번으로
  해당 아이콘 1개에만 색을 적용할 수 있다(운영등급 설정 자체는 바뀌지 않음). Frontend:
  `ClusterIconPicker.tsx` `BuilderTab` 에 `COLOR_PATTERNS` 스와치 + `patternHex` 상태 추가.
- **클러스터 아이콘 — 뷰어의 UI 테마에 맞춰 색상 자동 동기화 (커스텀 지정 시 항상 우선)**:
  아이콘 빌더로 만든 클러스터 아이콘이 이제 색을 한 번 굽어서 고정하지 않고, 보는 사람의
  현재 활성 테마(배색 패턴과 이름이 일치하면 그 팔레트, 아니면 운영타입 색상)에 맞춰
  매번 다시 렌더된다 — 같은 클러스터를 봐도 각자 테마에 맞는 색으로 보인다. 아이콘 빌더에서
  배색 패턴을 직접 골라 커스텀 지정한 경우엔 그 색이 테마 변경과 무관하게 항상 우선한다.
  Backend: `Cluster.icon_config` JSONB 컬럼 추가(`{workName, attribute, regionAbbr, shape,
  watermark, level, colorMode: 'theme'|'custom', customHex}`), `ClusterBase`/`ClusterUpdate`
  스키마에 노출. Frontend: `lib/clusterIconTheme.ts`(`resolveIconSeed`) + 신규 훅
  `hooks/useClusterIconSrc.ts` 로 렌더 시점에 색을 계산하도록 `ClusterSidebar`/
  `ClusterTableRow`/`SettingsPage` 의 아이콘 표시를 전환, `BuilderTab` 이 레시피(iconConfig)를
  함께 저장.

### Fixed
- **홈 플랫폼 현황 — "좁게" 밀도가 실제로는 줄지 않던 문제 + 페이지당 행 수 제한 추가**:
  행 높이 밀도 "좁게"가 `minHeight` 만 낮췄던 탓에, 라벨 셀이 원래 2줄(이름/카테고리 +
  소스뱃지/실행·수정·삭제) 구조라 콘텐츠 높이가 이미 그보다 커서 체감상 거의 줄지
  않았다. "좁게"에서는 두 줄을 한 줄로 접어 실제로 절반 가까이 줄어들게 했다. 점검
  항목이 많아져도 스크롤 없이 볼 분량을 직접 정할 수 있도록 "표시 설정" 팝오버에
  화면당 표시 행 수(전체/10/20/30) 선택 + 이전/다음 페이지 이동을 추가했다(정렬·드래그는
  페이지 경계와 무관하게 전체 목록 기준으로 계속 동작). Frontend:
  `components/platform-status/PlatformStatusMatrix.tsx`.

## [1.26.0] - 2026-08-06

### Changed
- **Batch Jobs 화면을 독립 사이드바 메뉴에서 홈의 "플랫폼 현황" 탭 서브탭으로 병합**:
  Batch Jobs 는 그대로 클러스터 단위 운영 화면이라 화면 수를 줄이기 위해 접었다 —
  데이터 모델/백엔드는 무변경(배치잡은 상태를 바꾸는 "액션", 점검 매트릭스는 읽기 전용
  "상태 조회"라 매트릭스 셀 자체로 흡수하지는 않음). 홈 → `플랫폼 현황` 탭 안에 **점검
  매트릭스** / **배치잡** 서브탭이 새로 생겼고, 사이드바 `DevOps` 그룹 메뉴에서는
  Batch Jobs 항목이 빠졌다. 배치잡 서브탭은 접근 제어(Settings)로 `/batch-jobs` 를
  끄면 버튼 자체가 숨는다. 구 URL `/batch-jobs` 는 `/` 로 리다이렉트(북마크 호환),
  Your Island 패널 등록은 라우트와 무관해 영향 없음.

### Changed
- **홈 플랫폼 현황 — 헤더 줄 병합 + 행/열 크기 조정**: 세그먼트 탭("업무 현황"/"플랫폼 현황")
  줄 바로 아래에 "플랫폼 현황" 제목을 다시 반복하던 매트릭스 카드 헤더 줄을 탭 줄과 한 줄로
  합쳐 세로 공간을 줄였다(제목은 탭이 이미 보여주므로 카드 쪽에서는 뺐다). 점검 항목 열/각
  클러스터 열 너비를 헤더 경계 드래그로 조정할 수 있게 됐고(더블클릭으로 기본값 복원, 너비는
  브라우저에 저장), 새 "표시 설정" 팝오버에서 행 높이를 좁게/보통/넓게 3단계로 바꿔 점검
  항목이 많아져도 한 화면에 더 많이 보이게 할 수 있다. Frontend:
  `pages/HomePage.tsx`(세그먼트 탭 줄에 툴바 portal slot 추가),
  `components/platform-status/PlatformStatusMatrix.tsx`(`toolbarSlot` prop + portal,
  `useColumnWidths`/`ResizeGrip` 로 열 리사이즈, `MatrixDisplaySettings` 행 높이 토글).

### Fixed
- **인클러스터 Ollama(qwen2.5-coder:7b) 이미지 — 모델이 실제로는 비어있던 문제**: 수동으로
  빌드/push 했던 `ghcr.io/riverjin839/ollama-qwen2.5-coder:7b` 는 헬스체크는 온라인으로
  뜨지만 실제로는 `/root/.ollama/models` 가 비어있어 챗봇/장애분석/임베딩이 전부
  "model not pulled" 로 실패하는 상태였다. `docker/ollama-qwen2.5-coder/Dockerfile` 신설
  (serve→pull→`ollama list` 검증을 한 RUN 레이어에서 끝내고, 모델이 없으면 빌드 자체를
  실패시킨다) + `.github/workflows/ollama-qwen2.5-coder.yml` 로 GHCR
  자동 빌드/게시(`ghcr.io/riverjin839/devops_management/ollama-qwen2.5-coder:7b`,
  GITHUB_TOKEN 사용) 로 교체. `k8s/base/ollama.yaml` 의 부팅 대기 로직도 curl 의존성을
  제거해 `ollama list` 기반으로 바꿔, curl 이 없는 베이스 이미지에서 무한 대기 로그만
  찍히던 부수 증상도 함께 해소. `k8s/overlays/airgap/`, `helm/k8s-daily-monitor/
  values.yaml`, `scripts/deploy-airgap.sh` 의 이미지 참조를 새 경로로 갱신.

## [1.25.2] - 2026-08-06

### Added
- **Jira·Confluence 자동 생성 — 이슈 종류 선택 + Epic/상위 이슈 목록 선택 + Confluence 옵션
  확장**: 프로젝트 키가 필수 입력으로 바뀌었고, 이슈 종류가 텍스트 입력 대신 Epic/Task/
  Sub-task 3종 선택 버튼으로 바뀌어 종류에 따라 필요한 하위 옵션만 보여준다(Epic 은 상위
  연결 입력 자체가 없고, Task 는 Epic 키, Sub-task 는 상위 이슈를 수동 입력하거나 "목록"
  버튼으로 프로젝트 내 후보를 불러와 고를 수 있다). Confluence 문서 생성 옵션에 문서 ID
  (기존 문서를 제목 검색 없이 직접 지정), 라벨, Contributor(기본값은 나 자신, 수정 가능)를
  추가했다. Backend: `routers/jira.py` `GET /jira/lookup/issues`(프로젝트+이슈종류로 후보
  조회), `provision_work_item` 이 `page_id`/`confluence_labels`/`contributor` 를 처리,
  `ConfluenceService.add_labels()` 신설, `schemas/jira.py` `ProvisionRequest`/
  `ProvisionDefaults`/`JiraIssueLookupResult` 확장. Frontend:
  `components/work-items/JiraProvisionModal.tsx` 전면 개편, `hooks/useJira.ts`
  `useJiraIssueLookup`.
- **점검 매트릭스 — 클러스터 cron on/off 스위치**: 클러스터 열 헤더의 cron 배지가 "미설정"
  하나로만 표시되던 것을, cron 을 저장한 적 없는 상태(미설정)와 저장은 돼 있지만 꺼둔 상태
  (꺼짐)로 구분했다. 배지 팝오버에 "자동 실행" 체크박스가 추가돼 cron 표현식을 지우지 않고도
  실행만 껐다 켰다 할 수 있다(항목별 `CheckMatrixSchedule.enabled` 와 동일한 패턴). Backend:
  `models/cluster.py` `check_cron_enabled` 컬럼 추가, `routers/check_matrix.py`
  `PUT /check-matrix/clusters/{id}/cron` 이 값을 받아 저장, `services/check_matrix_service.py`
  디스패처·그리드 빌드가 꺼진 클러스터를 실행 대상에서 제외. Frontend:
  `components/platform-status/PlatformStatusMatrix.tsx` `ClusterCronBadge`.
### Fixed
- **Deep check 전체 — 단계 실패의 서버 로그 추적성 + 실행 화면에서 바로 SSH 수집**: 각
  체커가 흔히 쓰는 "권한 부족/바이너리 없음 등으로 `st.status="failed"` 만 세팅하고
  예외 없이 pending 결과를 반환"하는 경로는 `safe_run()` 의 일반 예외 로깅을 타지 않아
  DB/steps 에만 기록되고 서버 로그(journalctl 등)에는 아무 흔적도 없었다(실사례:
  `kubectl exec ... kubeadm certs check-expiration` 이 "Internal error occurred" 로
  실패). `deep_checkers/base.py` 의 `_step()` 한 곳에서 실패 상태를 감지해 로깅하도록
  고쳐, 개별 체커 19종 전체가 별도 조치 없이 커버된다(cert_expiry 는 pod 이름 등 추가
  맥락을 위해 자체 로깅도 유지). 또한 `cert_expiry`/`etcd_defrag` 처럼 pod exec 이
  구조적으로 실패하기 쉬운(distroless 이미지, systemd 데몬 등) 점검은 실패를 본 셀
  상세의 "실행 방식" 탭에서 바로 SSH 수집 모달(`KubeadmCertsModal`/`EtcdSystemdModal`)을
  열 수 있는 인라인 액션을 추가해, `/versions` 를 따로 찾아가지 않아도 즉시 조치할 수
  있게 했다(같은 패턴을 쓰는 점검이 늘면 `SSH_COLLECT_ACTIONS` 맵에 추가).
  Backend: `services/deep_checkers/base.py`, `cert_expiry_checker.py`. Frontend:
  `components/platform-status/CheckMatrixRunbookPanel.tsx`.

### Changed
- **홈 플랫폼 현황(`/`, 플랫폼 현황 탭) — impeccable polish·layout·delight 고도화**: 이미 여러 차례
  critique+fix 라운드를 거친 화면을 한 단계 더 다듬었다. 행 순서 변경 그립이 마우스 드래그
  전용이던 것에 화살표 위/아래 키보드 대체 수단을 추가했고, 클러스터 cron 설정 팝오버에
  `aria-haspopup`/`aria-expanded`와 Escape-로-닫기(다른 팝오버·모달과 동일한 `useModalA11y`
  패턴)를 부여했다. 빈 셀("—")의 안내 문구를 상황별(수동 미입력/예약 대기/미실행)로 구분했고,
  일괄 실행 완료 메시지가 실패 건이 섞여도 무조건 "끝났습니다"로만 뜨던 것을 성공/실패 건수와
  아이콘·색으로 정직하게 구분했다. "등록된 클러스터/점검 항목 없음" 빈 상태를 안내 문장만 있던
  것에서 실제 동작하는 CTA 버튼(`EmptyState`)으로 교체했고, 헤더 툴바에 구분선을 추가해 화면
  정체성과 동작 버튼 그룹을 시각적으로 분리했으며, 무언가 실행 중일 때 "수행 로그" 버튼에
  은은한 점 표시를 추가해 패널을 열지 않고도 알 수 있게 했다. Frontend:
  `components/platform-status/{PlatformStatusMatrix,CheckMatrixRunLogPanel}.tsx`.
### Added
- **테마 3종 추가 — Burnt Sienna / Tuscan Sunset / Electropop**: Figma 색상 조합 라이브러리의
  실제 배색(Burnt sienna, Tuscan sunset, Electropop)을 그대로 옮긴 앱 전체 UI 테마 3개가
  추가됐다. 사이드바 레일의 테마 순환 버튼(default → comfort → 번트 시에나 → 토스카나 선셋 →
  일렉트로팝 → light → dark → system)으로 전환한다. Electropop 은 네온 액센트의 비비드
  다크 테마로, 이 앱에서 유일한 "다크 계열 + 원색 accent" 조합이다. Frontend:
  `index.css` 에 `html.burnt-sienna` / `html.tuscan-sunset` / `html.electropop` 토큰 블록
  추가, `stores/themeStore.ts` `Theme` 유니언 확장, `Sidebar.tsx` 테마 순환/라벨/아이콘 갱신.

### Changed
- **운영레벨 커스텀 색상 — 배색 패턴 프리셋을 Figma 원본 3종으로 교체**: 커스텀 색상
  선택기의 배색 패턴 프리셋을 근사값 5종에서 Figma 색상 조합 라이브러리 원본 HEX 3종
  (Burnt Sienna/Tuscan Sunset/Electropop)으로 교체했다. Frontend: `lib/colorPatterns.ts`
  `COLOR_PATTERNS` 값 갱신.
- **좌측 사이드바 + 상단바 flyout 메뉴가 마우스 오버만으로 열리도록 개선**: 클러스터/서버/
  네트워크 등 그룹 아이콘, 즐겨찾기·Your Island 아이콘(좌측 사이드바)과 협업/문서 관리
  드롭다운·즐겨찾기 버튼(상단 `AppTopBar`)이 지금까지 클릭해야만 열렸는데, 마우스를
  올리기만 해도(hover-intent) 바로 열리도록 바꿨다. 150ms 오픈 지연(레일/상단바를 스쳐
  지나가는 마우스에 깜빡이지 않도록)과 200ms 닫기 지연(아이콘→패널로 이동하는 짧은 순간
  hover 가 끊겨도 패널 진입 시 취소)을 뒀다. 클릭 동작은 그대로 즉시 토글된다. 사이드바
  아이콘은 hover 시 flyout 헤더가 이미 이름을 보여주므로, 라벨만 뜨는 중복 툴팁은 더 이상
  뜨지 않는다(flyout 이 없는 테마 토글 등은 기존처럼 툴팁만 뜬다). 구현 중 두 곳에서 서로
  다른 원인의 "hover 로 연 flyout 이 열리자마자 닫히는" 버그를 발견해 함께 고쳤다 — 사이드바는
  click-outside 캐처가 레일(`<aside>`)과 같은 z-index 라 DOM 순서상 레일 위에 그려지던 문제,
  상단바는 캐처가 `<header>` **내부의 자식**으로 렌더돼 포지션 없는 버튼들보다 z-index 값과
  무관하게 항상 위에 그려지던 문제(두 경우의 스태킹 맥락이 달라 처방도 다르다). 부수적으로
  사이드바에서 flyout 이 열린 상태에 다른 그룹 아이콘을 클릭하면 캐처에 막혀 두 번 클릭해야
  열리던 잠재 버그도 함께 해소됐다. R-4 5차 라운드(D-054~D-060) 잔여 D-057~D-059 도 함께
  처리: 마지막 고아 라우트 `/jira-import` 를 협업 그룹에 편입(D-057), '클러스터' flyout(20여
  항목)을 모니터링/콘솔/점검/관리 섹션으로 구분(D-058), flyout 이 있는 아이콘에 점 인디케이터
  추가(D-059) — 5차 라운드 전 항목 완료. Frontend: `components/layout/{Sidebar,AppTopBar,
  NavFlyout}.tsx`, `navConfig.ts`.

### Fixed
- **K8S 자원 관리(`/k8s-allocation`) — 사용효율 경고 로직·포커스 접근성·Pod 상태 노출 수정**: impeccable
  critique 진단(Design Health 30/40)에서 나온 이슈를 반영. CPU/MEM 사용효율 요약 카드의 경고
  로직이 "낭비"(30% 미만)만 반영하고 자체 툴팁이 설명하는 "스로틀/OOM 위험"(105% 초과) 케이스는
  실제로 반영하지 않던 버그를 수정했고, 경고 신호에 색상만이 아니라 아이콘을 병기했다.
  `NsRankingView`에만 없던 "집계 중(computing)" 상태 분기를 추가해 상단 배너와 탭 본문이
  모순되던 문제를 해소했다. `PageSizeSelect`·자동갱신 간격 select·카드 열 수 select·Pod
  스케줄 계산기 입력 2개 등 5개 폼 컨트롤에 키보드 포커스 인디케이터가 전혀 없던 문제(전역
  CSS가 outline을 제거한 뒤 로컬 보완이 빠짐)를 수정했다. API에는 있지만 화면 어디에도
  렌더링되지 않던 파드 `phase`(Running/Pending/Failed 등)를 파드 드릴다운 테이블에 상태
  배지로 노출해 "Pending 원인 조사" 워크플로가 화면 안에서 완결되게 했다. 그 외 노드 뷰(카드·
  테이블)에만 없던 효율 배지(`EffBadge`) 추가로 네임스페이스/워크로드 뷰와 대칭을 맞췄고,
  요약 그리드에 누락돼 있던 "MEM 사용효율" 슬롯을 추가했으며, "스케줄 가능 Pod" 수치가 두
  카드에서 중복 노출되던 것을 정리했다. 물음표 툴팁(`StatTooltip`)을 프로젝트 표준 Base UI
  `Tooltip` 프리미티브로 교체해 키보드/스크린리더 접근성을 개선했다. Frontend:
  `pages/K8sAllocationPage.tsx`.
- **홈 업무 현황(`/`, 업무 현황 탭) — 상태색 통일·에러 처리·삭제 확인·접근성 수정**: impeccable
  critique 진단(Design Health 22/40, P0 1건)에서 나온 이슈를 반영. 당일 스케줄·주간 스윔레인·
  담당자별 진행 현황 세 컴포넌트가 같은 업무 상태에 서로 다른 색 토큰을 쓰던 문제를 공용
  소스(`lib/statusColors.ts`)로 통일했고, `MemberTodayTodos`에만 남아있던 하드코딩 팔레트
  (amber/red)를 다른 패널과 같은 flat 톤으로 교체했다. `WorkCalendar`/`MemberTodayTodos`가
  API 장애를 "일정 없음"으로 뭉개던 문제를 재시도 버튼이 있는 에러 상태로 보강했고, 시간
  블록 삭제에 `ConfirmDialog(danger)` 확인 절차를 추가했다. 그 외 "다음 일정" KPI 개인화(옆의
  "내 할일"과 다른 모집단이던 문제), 상태 색상에 아이콘 보강(색맹 접근성), 시간 블록 키보드
  이동(화살표 위/아래로 15분 단위), 담당자 스윔레인 업무량순 정렬 토글, 탭 라벨 "내 업무"→
  "업무 현황"(실제 표시되는 팀 전체 콘텐츠와 정합), `/todo-today` 이동 CTA 라벨 통일, 홈 패널
  2곳의 `MacCard` 전환(+`WeeklyStatusTimeline` 자체 카드 이중중첩 해소), 아이콘 버튼 `title`
  누락 2건, `localStorage` 키의 구 브랜드(`k8s:`) 접두어를 `pep:`로 정리, 캘린더 요일 장식에
  `status-critical`/`status-info` 재사용을 중립 토큰으로 분리를 함께 수정했다. Frontend:
  `pages/HomePage.tsx`, `pages/SettingsPage.tsx`,
  `components/dashboard/{DayScheduleBoard,WeeklyStatusTimeline,WorkCalendar,MemberTodayTodos,StatusGlyph}.tsx`,
  신규 `lib/statusColors.ts`.
- **업무 관리 게시판(`/tasks-mgmt`) — 디자인 토큰 통일·필터 바 재구성·접근성 수정**: impeccable
  critique 진단(Design Health 24/40, P0 2건)에서 나온 이슈를 반영. 칸반/캘린더/Jira 모달 전반의
  고정 팔레트(`bg-red-500` 등)를 테이블 뷰(`WorkItemTableRow.tsx`)와 동일한 `--status-*`/
  `--chart-*` 토큰으로 통일해 같은 화면 안에서 뷰마다 다르던 우선순위 색 체계를 맞췄다. 필터
  바의 상시 노출 컨트롤을 15개에서 4개(유형/상태/검색/내 업무)로 줄이고 담당자·우선순위·모듈·
  스프린트·기간을 "필터 더보기" 팝오버로 묶었다(활성 조건 수 배지 표시). 그 외 Kanban 카드
  `focus-within` 액션 노출, 아이콘 버튼 `aria-label` 누락 보강, 커스텀 필드/Jira 임포트 삭제의
  `window.confirm` → `ConfirmDialog(danger)` 전환, WIP 한도 표시를 칸반과 동일한 기준으로 통일,
  마감일 지난 업무 헤더 배지 추가, CSV 추출 실패 시 무음 콘솔 로그 대신 토스트 알림, Jira push
  충돌 시 "다시 가져오기" 후속 액션 추가, 색상 단독으로만 전달되던 지연/우선순위 표시에 아이콘·
  라벨 보강을 함께 수정. Frontend: `pages/WorkItemBoardPage.tsx`,
  `components/work-items/{WorkItemKanban,WorkItemCalendar,WorkItemTableRow,WorkItemCustomFieldsManager,JiraIssueChip,JiraLinkDialog,JiraImportModal,JiraProvisionModal,workItemKanbanUtils}.tsx`.
- **클러스터 관리(`/cluster-manage`) — viewer 권한 게이팅·확인절차·접근성 수정**: impeccable
  critique 진단(Design Health 30/40)에서 나온 이슈를 반영. 커스텀 컬럼 삭제를 네이티브
  `confirm()`에서 `ConfirmDialog(danger)`로 교체했고, 커스텀 컬럼 셀에 키보드로 편집 진입할 수
  있는 연필 버튼을 추가했다. 모달 닫기 버튼 5곳(Cilium 설정·커스텀 컬럼·정보수집 diff·NIC 수집)에
  누락된 `aria-label`을 채웠다. 서버(`require_operator`)만 막던 변경성 동작(삭제·정보수집·인라인
  편집·이름 표준화·컬럼 관리)을 프론트에서도 `viewer` 역할에는 숨기거나 조회 전용으로 표시해,
  클릭 후 403으로만 실패를 알게 되던 문제를 해소했다. 그 외 카드뷰 드래그 핸들 포커스 가시성,
  `ClusterCard`의 `MacCard` 미사용, 이름 표준화 확인 절차 부재, IP 배지 색상단독 표시,
  `NodeNicsCollectModal`의 `LogViewer` 미사용·에러 상태 누락, CIDR 겹침 배지의 상대 클러스터명
  누락을 함께 수정. Frontend: `pages/ClusterManagePage.tsx`,
  `components/cluster-manage/{ClusterCard,ClusterTableRow,ClusterCustomCell,ClusterCustomFieldsManager,StandardizeClusterNamesModal,CiliumConfigModal,ClusterUpdateDiffDialog}.tsx`,
  `components/versions/NodeNicsCollectModal.tsx`.

## [1.25.1] - 2026-08-05

### Fixed
- **Deep Check 실패가 TLS/인증서 문제일 때도 "곧 나아질 것"(pending)으로 잘못 분류되던
  문제**: `HTTPSConnectionPool(...): Max retries exceeded` 는 순수 연결 불가(타임아웃 등)
  뿐 아니라 `Caused by SSLError(...)`/`x509: ...` 처럼 TLS/인증서 검증 실패(클러스터 CA
  로테이션 후 kubeconfig 미갱신, 인증서 만료 등)로도 나타난다 — 이건 재시도로 저절로
  낫는 문제가 아니라 kubeconfig 를 다시 등록해야 하는 지속적 설정 오류인데, 기존
  분류 힌트("ssl:" 하나)가 전자와 뭉뚱그려져 "pending" 으로 표시되며 운영자가 진짜
  원인을 놓쳤다. TLS/인증서 관련 패턴(`certificate verify failed`/`x509`/
  `certificate signed by unknown authority`/만료 등)을 먼저 확인해 **critical** +
  "kubeconfig 를 최신 상태로 다시 등록하세요" 안내 메시지로 분리 분류하도록 수정
  (kubectl 기반 배치잡의 `k8s_diagnose.classify_kubectl_failure` 와 같은 원칙).

## [1.25.0] - 2026-08-05

### Fixed
- **Deep Check 기반 점검(배치잡/점검 매트릭스)이 API 서버가 응답하지 않는 클러스터에서
  최대 240초씩 멈춘 뒤 `SoftTimeLimitExceeded` + `HTTPSConnectionPool(...port=6443):
  Max retries exceeded` 로 실패하던 문제**: "API 서버 응답시간"(core_bundle) 점검은
  `httpx` 에 명시적 타임아웃(30초)을 쓰기 때문에 정상 동작했지만, 대부분의 Deep Check 체커
  (`cert_expiry`/`etcd_defrag`/`oom_events`/`pod_to_pod`/`stuck_terminating`/`audit_rbac`/
  `cni_flow`/`isilon_nfs`/`pvc_health` 등)는 kubernetes 파이썬 클라이언트 호출에
  타임아웃을 넘기지 않아, 죽은 API 서버(`:6443`)에 물리면 셀 하나가 무한정 대기하다
  Celery 의 soft time limit(240초)에야 겨우 죽었다. `DeepCheckerBase._v1()`/`_wrap_api()`
  가 반환하는 클라이언트를 얇은 타임아웃 프록시로 감싸 모든 K8s API 호출에 기본
  15초 타임아웃을 강제로 주입하도록 수정(호출자가 직접 넘긴 값은 그대로 존중) — 개별
  체커 코드를 일일이 고칠 필요 없이 한 곳에서 구조적으로 막는다. 부수적으로
  `SoftTimeLimitExceeded` 가 그대로 새어나온 경우도 연결 오류로 정확히 분류되도록
  분류 힌트에 추가.
### Added
- **업무 관리 ↔ Jira 동기화 확장**: 마감일(Jira `duedate`), 스프린트(Jira Sprint
  커스텀필드 → PEP `Sprint` 이름 매칭, 설정 `jira_sprint_field`), 상위업무 체인
  (Epic→Task, Sub-task 는 상위를 1회 추가 조회해 Epic 값을 끌어옴 — 형제 Sub-task 는
  배치당 1회만 조회), Confluence 원격 링크 전체 목록(`confluence_links`, 복수 등록
  가능 — 대표 링크 `confluence_url` 은 그대로 유지)을 가져오기/재가져오기/재연결마다
  동기화한다. 담당자는 title/content 와 동일하게 이제 Jira 가 무조건 소유(매 동기화마다
  PEP 매핑 이름으로 갱신 — 이전엔 비어있을 때만 채움). 업무 관리 게시판에 **마감일**
  컬럼 신규, **상위업무**(구 Epic) 컬럼이 Epic+상위 2개 칩 체인으로, Confl. 링크
  컬럼이 다중 링크 드롭다운으로 확장. Backend: `services/jira_service.py`
  (`extract_sprint_name`, `map_jira_issue` 의 `epic_override`/`remote_confluence_links`
  파라미터), `routers/jira.py`(`_resolve_epic_chain`, `_resolve_sprint_id`,
  `_JIRA_OWNED_ATTRS`/`_SYNC_FIELDS` 확장), `models/work_item.py`(`due_date`,
  `confluence_links`). Frontend: `WorkItemTableRow.tsx`, `workItemColumns.ts`.
- **하위 업무 등록 팝업을 상위 업무 등록과 통일**: `WorkItemFormModal`(무거운 전체 폼)
  대신 `QuickAddTaskModal`(컴팩트 팝업, 저장 후 Jira/Confluence 자동 생성으로 이어지는
  흐름)을 하위 업무 등록에도 재사용 — 상위 업무를 읽기전용 칩으로 보여주고(수정 불가)
  담당자/카테고리를 상위 업무 값으로 기본 채운다. Frontend:
  `components/dashboard/QuickAddTaskModal.tsx`(`parentItem` prop 신규),
  `pages/WorkItemBoardPage.tsx`.
- **업무 관리 필터 "이번주" 버튼 4단 순환**: 이번주(월~일) → 2주(이번주+다음주) →
  이번달(1일~말일) → 해제 순으로 반복 클릭 시 넓어진다. Frontend:
  `pages/WorkItemBoardPage.tsx`(`cycleDateFilter`).
- **컬럼 순서/폭/표시여부 개인화**: 업무 관리 게시판 컬럼 레이아웃(순서/폭/표시여부)이
  필터 조건과 마찬가지로 로그인 계정별 localStorage 키로 분리 저장돼, 같은 브라우저를
  여러 계정이 써도 서로 섞이지 않는다. Frontend: `pages/WorkItemBoardPage.tsx`
  (`useColumnLayout`/`useColumnWidths` storageKey 에 username 반영).
- **Confluence 문서 가져오기 조건 추가**: 상위 페이지 ID(ancestor)·문서 제목 필터를
  추가하고, 최근 수정 기간 기본값을 "이번주"(월요일부터)로 변경(Jira 가져오기와 동일
  패턴, 수정 가능). Backend: `schemas/confluence_docs.py`(`title`, `ancestor_id`),
  `routers/confluence.py`(`_build_confluence_cql`). Frontend:
  `components/documents/ConfluenceImportModal.tsx`.

### Fixed
- **업무 완료일 — 칸반 드래그로 재오픈해도 완료일이 안 지워지던 문제**: 정식 폼 저장
  (PUT)은 done 에서 벗어나면 완료일을 해제했지만, 칸반 드래그(PATCH `/status`) 경로는
  그 분기가 없어 재오픈해도 완료일이 남아있었다 — 두 경로가 동일하게 동작하도록 수정.
  Backend: `routers/work_items.py`(`patch_status`).
- **작업 제목/작업 내용 항목명·설명 명확화**: 업무 관리 게시판의 "제목" 컬럼을
  "작업 제목"으로 변경(Jira summary 와 동기화됨을 명시).

## [1.24.3] - 2026-08-05

### Changed
- **Jira 가져오기 — 미리보기/가져오기 버튼을 하나로 통합**: 별도의 "미리보기" 버튼을 없애고
  "가져오기"를 누르면 항상 먼저 검색 결과를 미리보기로 보여준 뒤, 같은 버튼이 "가져오기 확정"으로
  바뀌어 눌러야 실제로 저장되도록 변경. 미리보기가 뜬 뒤 검색 조건(프로젝트/JQL/필터 등)을 바꾸면
  미리보기가 자동으로 무효화돼 "다시 검색"이 필요하다. Frontend: `JiraImportModal.tsx`.

### Fixed
- **Jira 가져오기 담당자 매핑 — "이름 회사명" 표시명이 그대로 담당자로 들어가던 문제**: Jira
  표시명(displayName)이 "홍길동 ACME회사"처럼 회사명이 붙어 있으면 담당자 레지스트리와 문자열이
  정확히 일치하지 않아 PEP 담당자 이름으로 변환되지 않았다. 이메일(고유 식별자)이 노출되는
  인스턴스는 이메일로 우선 매칭하고, 없으면 표시명의 첫 토큰(이름 부분)으로 레지스트리와
  매칭하도록 보강. "내게 할당"(scope=me) 가져오기는 `assignee = currentUser()` 로 대상이 로그인
  사용자 자신임이 이미 확정되므로, Jira 쪽 표시명 매칭을 아예 건너뛰고 사번(employeeId) 기준으로
  역참조한 본인의 PEP 담당자 이름을 바로 사용한다. Backend: `routers/jira.py`
  (`_build_assignee_resolver`, 신규 `_resolve_self_assignee_name`), `services/jira_service.py`.

### Changed
- **NFS 모니터링(Isilon) — mc 클라이언트 콘솔 패턴 적용, 일괄 수집 → 선택 실행으로 전환**: 페이지
  로드 시 등록된 isi 명령을 전부 자동 수집하던 방식을 없애고, mc 클라이언트처럼 등록된 명령 중
  원하는 것만 체크박스로 골라(중복 선택 가능) "선택 실행" 하도록 바꿨다. 결과는 항상 우측 결과
  패널(플레이스홀더 고정)에 표시되고 출력은 plain `<pre>` 대신 `LogViewer` 로 렌더링되며, 상태는
  ok/error `StatusBadge` 로 통일했다. K8s PV ↔ Isilon export 매칭 테이블은 직전 실행 결과 기준으로
  갱신된다. Backend: `POST /api/v1/isilon-nfs/servers/{id}/run`(선택 키만 캐시 없이 온디맨드 실행,
  `isilon_service.run_selected_commands`) 신규 추가. Frontend: `IsilonNfsPage.tsx` 재구성,
  `components/isilon/IsilonCommandSelector.tsx`(신규) + `useRunIsilonCommands` 훅,
  `useTerminalEnvSync` 최상단 호출 추가.

### Fixed
- **홈 "플랫폼 현황" 매트릭스 — 일괄 실행 확인·조회 실패 표시·색상단독 상태·접근성 수정**:
  impeccable critique/audit 진단(Design Health 26/40, Audit 12/20)에서 나온 이슈를 반영.
  클러스터/항목 단위 "전체 실행"에 `ConfirmDialog`(danger)를 추가해 삭제보다 마찰이 낮던
  문제를 해소했고, 그리드 조회 실패 시 "항목/클러스터 없음"으로 오인되던 것을 재시도 가능한
  에러 배너로 분리했다. 클러스터 cron 배지·셀 값 표시가 색상(StatusDot/배경색)에만 의존하던
  부분에 톤별 아이콘(정상/경고/위험/실행중)을 병행했고, 모달 닫기 버튼 3곳에 누락된
  `aria-label`을 채웠다. 행 편집/삭제 버튼은 hover 전용(`opacity-0`)이라 키보드 포커스 시
  보이지 않고 터치 기기에서 아예 도달 불가했던 것을 상시 노출(`opacity-40`) +
  hover/focus-within 시 100%로 바꿔 두 문제를 함께 해결했다. 행 라벨 셀에 최대 8개 요소가
  한 줄에 몰려 있던 것을 2줄로 분리해 정리. Frontend:
  `components/platform-status/PlatformStatusMatrix.tsx`,
  `CheckMatrixCellDetailModal.tsx`/`CheckMatrixItemFormModal.tsx`/`CheckMatrixSettingsModal.tsx`.

### Removed
- **PEP 서비스 / APP 서비스 완전 삭제**: 사이드바 "PEP 서비스"(`/services` 서비스 카탈로그·허브)·
  "APP 서비스"(`/app-services`) 그룹과 레거시 `/pep-services` 화면을 삭제했다 — 제공하던 서비스별
  가이드/이슈대응 노트 기능이 이미 "문서 관리" 그룹(`/docs`·`/work-guides`·`/ops-notes`)과
  중복이었다. 업무 관리의 "관련 서비스" 태그(`ServiceChip`)와 상세 페이지의 연관 ServiceEntry
  사이드바도 함께 제거했다. LAKE 서비스 모니터링(`/lake-services`)과 Settings "관리 서비스"
  (서비스 타입/카테고리 레지스트리)는 완전히 별개 기능이라 영향 없음. Backend:
  `routers/service_entries.py`·`models/service_entry.py`·`schemas/service_entry.py`·
  `data/lake_service_knowledge.py` 삭제, `service_entries` 테이블/`work_items.service` 컬럼은
  과거 데이터 보존을 위해 스키마는 그대로 둠(DROP 없음). Frontend: `PepServicesPage`·
  `AppServicesPage`·`ServicesCatalogPage`·`ServiceHubPage`·`components/service-domain/` 삭제.

### Changed
- **홈 "모드"를 사이드바 게이팅에서 분리, 업무 도메인을 전역 상단바로 이동**: 사이드바 로고
  버튼이 "업무 현황"/"플랫폼 현황" 모드를 토글하면서 반대 도메인 그룹(협업 7개 화면 또는
  클러스터·서버·네트워크·스토리지·DevOps 36개 화면)이 사이드바에서 통째로 사라지던 문제
  (R-4 5차 D-054)를 없앴다. 협업/문서 관리 그룹은 신규 전역 `AppTopBar`(모든 화면 상단,
  사용자명·날짜·알람 종 포함)로, 클러스터/서버/네트워크/스토리지/서비스/DevOps 그룹은 좌측
  사이드바에 그대로 남아 **두 도메인이 항상 동시에 보인다**. 홈 화면 안의 "업무 현황/플랫폼
  현황" 선택은 라벨 있는 세그먼트 탭(`[내 업무] [플랫폼 현황]`)으로 대체(D-055). 로그인마다
  선택이 `work` 로 강제 리셋되던 것도 제거해 기기 간 선호가 유지된다(D-056). Backend 무변경.
  Frontend: `components/layout/AppTopBar.tsx`·`NavFlyout.tsx`(신규, `Sidebar.tsx` 의 flyout
  공용화), `navConfig.ts`(`GROUPS.modes`→`GROUPS.domain`), `stores/homeStore.ts`(`mode`→
  `homeTab`, localStorage 키 `pep:homeMode`→`pep:homeTab`), `stores/authStore.ts`(강제 리셋
  제거), `pages/HomePage.tsx`, `index.css`(`--topbar-h` + `.app-min-h-screen`/`.app-h-screen`/
  `.app-max-h-screen` 유틸리티, 60여 개 페이지 적용).

### Added
- **홈 KPI 스트립에 "점검 실패" 신호 추가**: 위험 클러스터 옆에 점검 매트릭스의 critical 셀
  개수를 보여주는 필을 추가했다(R-4 5차 D-060 단기안) — 업무 탭에 있어도 플랫폼 이상 유무를
  바로 알 수 있다. 클릭하면 페이지 이동 없이 `플랫폼 현황` 탭으로 전환된다. `플랫폼 현황`
  탭 라벨에도 위험 클러스터+점검 실패 합계 배지가 붙고 0건이면 숨는다. Frontend:
  `hooks/useCheckMatrix.ts` 의 `useCheckMatrixFailureCount()`(신규, `useCheckMatrixGrid()` 와
  쿼리키를 공유해 추가 네트워크 요청 없음), `pages/HomePage.tsx`.
- **홈 개인화 — 기본 홈 탭 · 즐겨찾기 · 최근 방문**: 로그인 시 열릴 홈 탭(`내 업무`/`플랫폼
  현황`)을 서버에 저장해 기기를 넘어 유지하고(Settings "화면 UI 설정" 탭에 선택기 추가),
  전역 상단바·좌측 사이드바 flyout 메뉴 항목에 마우스를 올리면 별 아이콘으로 즐겨찾기를
  바로 추가/해제할 수 있으며, 상단바 ★ 드롭다운과 사이드바 최상단 "즐겨찾기" 레일 아이콘에서
  즐겨찾기 목록과 최근 방문(기기 로컬, 최대 5개) 화면을 확인·이동할 수 있다(R-4 5차 D-060
  잔여 해소). Backend: `routers/home_prefs.py`(신규, `GET/PUT /api/v1/me/home-prefs`,
  `user_settings` 테이블 재사용이라 스키마 변경 없음), `schemas/home_prefs.py`. Frontend:
  `hooks/useHomePrefs.ts`·`hooks/useFavorites.ts`·`stores/recentPathsStore.ts`·
  `components/layout/FavoritesFlyoutBody.tsx`(신규), `components/layout/NavFlyout.tsx`
  (`FlyoutLink` 에 즐겨찾기 토글 별 버튼 추가), `AppTopBar.tsx`·`Sidebar.tsx`·`HomePage.tsx`·
  `SettingsPage.tsx`.

## [1.24.2] - 2026-08-05

### Changed
- **사이드바 "사용자 관리" → Settings "시스템 담당자" 탭으로 통합, Settings 여백 축소**: 사이드바
  독립 아이콘이던 로그인 계정 관리(`/settings/users`)를 없애고 Settings 의 "담당자" 탭을
  "시스템 담당자" 탭으로 확장해 **담당자 명부**(기존 `AssigneeManager`) / **로그인 계정**(신규
  `SystemUserAccountManager`, 구 `UsersPage.tsx`) 두 서브탭으로 묶었다 — 담당자 명부에 사번을
  등록하면 로그인 계정이 자동 생성되던 기존 동작과 개념이 합쳐진다. 구 라우트는
  `/settings?tab=assignee` 로 자동 리다이렉트. 또한 Settings 본문 컨테이너가 `mx-auto` 로
  가운데 정렬되며 메인 사이드바로부터 과도한 여백이 생기던 문제를 좌측 정렬(flush) + 여백 축소
  (`px-8 py-8` → `px-4 lg:px-6 py-5`) + 폭 확대(`max-w-[1200px]` → `max-w-[1700px]`)로
  수정해, 클러스터/관리서버/담당자/감사로그 등 각 탭의 표가 더 넓게 표시된다. Frontend:
  `Sidebar.tsx`(레일 버튼 제거), `App.tsx`(`/settings/users` → redirect), `SettingsPage.tsx`,
  `components/settings/SystemUserAccountManager.tsx`(신규).

### Changed
- **클러스터 아이콘 빌더 — 운영타입 전용 밴드 제거, 남는 공간 재할당**: 운영타입은 색상(테두리·
  배경·밴드 명도)만으로 구분되고 텍스트 라벨이 없었는데도 아이콘 내부에 전용 밴드를 따로 차지하고
  있었다. 이제 그 밴드를 없애고 확보한 공간을 업무명/속성 밴드에 재배분했으며(지역 밴드는 값이 있을
  때만 추가), 글자 크기도 넓어진 밴드에 맞춰 커졌다. Frontend: `clusterIconBuilder.ts`
  `buildClusterIconSvg()` 가 지역 유무에 따라 2~3개 밴드로 동적 구성, `ClusterIconPicker.tsx`
  빌더 탭 라벨을 층수 표기 대신 항목명으로 정리.
- **운영레벨 커스텀 색상 — 큐레이션 배색 패턴 프리셋 추가**: Settings ▸ 운영레벨 관리의 커스텀 색상
  선택기에 Burnt Sienna/Tuscan Sunset/Electropop/Pop Art/Urban Graffiti 5가지 배색 패턴 팔레트를
  추가해 어울리는 색 조합을 클릭 한 번으로 고를 수 있다. Frontend: `lib/colorPatterns.ts`
  (`COLOR_PATTERNS`), `OperationLevelsManager.tsx` 에 `PatternColorPicker` 팝오버 추가.

## [1.24.1] - 2026-08-05

### Changed
- **업무 알람 벨 — 확인한 개인 알림이 아이폰 알림센터처럼 목록에서 자동으로 사라짐**: 댓글 등
  개인 인앱 알림을 한 번 확인(클릭)하면 벨 목록에서 즉시 빠지고, 링크로 이동하지 않고도 바로
  치울 수 있는 지우기(X) 버튼이 각 알림에 추가됐다 — 이전엔 읽어도 90일 보존기간까지 목록에
  계속 남아 있었다. Backend: `GET /notifications/my` 가 읽지 않은 알림만 반환. Frontend:
  `WorkAlarmBell.tsx` 알림 행에 개별 지우기 버튼 추가.

### Fixed
- **내 담당자 정보 — operator 가 IP 주소·좌석 등을 저장하면 "권한이 부족합니다" 오류가 나던 문제**:
  사용자 메뉴의 "내 담당자 정보" 패널이 담당자 **전체 목록**을 덮어쓰는 admin 전용 API 를 호출하고
  있어, admin 이 아닌 계정(담당자 등록 시 자동 생성되는 operator 포함)은 본인 정보조차 저장할 수
  없었다. 이제 본인 행만 부분 갱신하는 전용 API 로 저장하므로 로그인한 사용자 누구나 본인의
  이메일·IP·좌석·담당역할을 바꿀 수 있고, 다른 담당자의 데이터를 덮어쓸 위험도 사라졌다.
  이름·사번은 업무 담당자 식별 키·로그인 계정 키라서 계속 admin(Settings ▸ 담당자 탭) 전용이다.
  Backend: `PUT /api/v1/ui-settings/assignees/me` 추가(인증만 필요, 본인 행만 부분 수정).
  Frontend: `SelfAssigneePanel` 이 새 API 를 쓰고 저장 실패 시 서버 사유를 그대로 노출.

## [1.24.0] - 2026-08-05

### Added
- **점검 매트릭스(홈 → 플랫폼 현황) — 클러스터 cron 배지 색상 판독**: 클러스터 열 헤더의 cron 배지가
  더 이상 항상 같은 회색이 아니다 — **중지**(cron 미설정) / **실행중**(파랑, 지금 이 클러스터에서
  점검이 돌고 있음 — 전역 활성 수행을 4초 주기로 가볍게 폴링) / **정상·경고·위험**(초록/주황/빨강,
  핵심 점검(`core_bundle`) 행의 최근 셀 상태)로 한눈에 구분된다. Backend: `GET /check-matrix/runs`
  에 `run_state`(쉼표 다중값, 예 `queued,running`) 필터 추가.

### Fixed
- **점검 매트릭스 셀 상세 — "실행 방식"/"수행 로그" 탭이 실행 중 상태·실제 결과 색을 전혀
  보여주지 못하던 문제**: "실행 방식" 탭은 계획(설계)만 회색으로 그렸을 뿐 실제 수행 결과로
  단계를 색칠한 적이 없었고, "수행 로그" 탭은 목록/상세 모두 실행 중인 수행을 폴링하지 않아
  완료될 때까지 화면이 그대로 멈춰 있었다. 이제 "실행 방식" 탭이 이 셀의 가장 최근 수행을
  가볍게 폴링해 상태 배지 + 실제 단계 색을 보여주고(진행 중이면 완료 시 자동 반영), "수행 로그"
  탭의 목록·상세 모두 실행 중인 항목을 짧은 주기로 따라간다. 실행 단계 타임라인(`ExecutionStepsTimeline`
  — 딥체크/배치잡/점검 매트릭스 공용)의 각 단계 아이콘을 클릭하면 그 단계의 전체 로그·metrics·
  소요시간을 펼쳐 볼 수 있다(기존엔 hover 툴팁의 짧은 발췌만 가능했음).
- **점검 매트릭스 — 완료(위험)/실패 수행에서 원인을 알기 어렵던 문제**: 결과가 경고/위험이거나
  아예 실패한 수행은 상세 화면을 열면 사유 콜아웃(메시지/에러)이 강조되고 "결과 상세"(원본 필드)가
  자동으로 펼쳐진다 — 이전엔 접힌 JSON 을 직접 펼쳐야 원인을 확인할 수 있었다.
- **홈 대시보드 — 플랫폼 현황 매트릭스가 남는 세로 공간을 못 쓰고 고정 높이(520px)로 스크롤되던
  문제**: 매트릭스가 이제 페이지의 남는 공간을 모두 채우고(고정 높이 제한 제거) 카드 안쪽
  스크롤 하나만 갖는다 — 화면이 큰 모니터에서 아래쪽이 비거나 이중 스크롤이 생기던 현상 해소.

### Changed
- **AI 어시스턴트 진입점을 우하단 플로팅 버튼에서 좌측 사이드바 하단 레일로 이동**: 다른 화면
  요소(콘텐츠·모달)에 겹쳐 가리던 문제를 없애고, 릴리즈 노트·VOC 게시판 등 다른 개인 존
  아이콘과 같은 자리에 고정했다. 패널은 트리거 근처(좌하단)에서 열린다. 동작·접근 제어는
  변경 없음(기능 접근이 꺼진 사용자에게는 아이콘 자체가 보이지 않음).

## [1.23.1] - 2026-08-05

### Fixed
- **K8s 인증서 만료 점검(`cert_expiry`) — kube-apiserver 가 distroless 인 클러스터에서 상세로그 없이 실패하던 문제**: kubeadm 클러스터의 최신 apiserver 이미지는 셸/`kubeadm` 바이너리가 없는 distroless 라 `kubectl exec ... kubeadm certs check-expiration` 이 항상 실패하는데, 실행 단계·명령·stderr 가 전혀 기록되지 않아 점검 수행로그만 봐서는 원인을 알 수 없었다. `etcd_defrag` 와 동일한 `source: auto|pod|snapshot` 패턴을 적용해 (1) 각 단계(파드 탐색·`kubeadm` 실행·파싱·판정)를 실시간 타임라인으로 노출하고 실패 시 stderr 요약을 단계 상세에 남기며, (2) `source=auto`(기본값) 는 파드 실행 실패 시 `/versions` 화면에서 SSH 로 수집해둔 `kubeadm certs check-expiration` 스냅샷으로 자동 폴백한다. Backend: `POST /api/v1/versions/{cluster_id}/collect-kubeadm-certs`(요청 시에만 SSH 자격증명 사용, 미저장) + `cert_expiry_checker.py` 재작성 + `registry.py` 에 `source`/`snapshot_max_age_hours` params 노출(UI 편집 가능). Frontend: `/versions` 툴바에 "K8s 인증서(kubeadm)" 수집 모달 추가.
- **노드 일괄 실행 — "다른 노드에서 불러오기" 연결 실패 시 상세로그 없이 에러 메시지만 보이던 문제**(`/bulk-exec`): SCP 로 원격 파일을 읽어오는 `fetch_remote_file` 이 접속·stat·read 각 단계를 추적하지 않아, 실패해도 어느 단계(접속/경로 확인/읽기)에서 왜 멈췄는지 화면에서 알 수 없었다. 이제 딥체크와 동일한 단계별 실시간 타임라인(`ExecutionStepsTimeline`)과 명령 추적(`CommandTraceList`)을 결과 영역에 표시한다. `CommandTraceList` 를 batch-jobs 전용 로컬 컴포넌트에서 `components/common/` 공용 컴포넌트로 추출해 재사용.

## [1.23.0] - 2026-08-05

### Added
- **노드 일괄 실행 — SCP 업로드 내용 로컬에 저장**(`/bulk-exec`): "다른 노드에서 불러오기"로 채웠든 직접 입력했든, 현재 업로드 내용을 브라우저 다운로드로 내 컴퓨터에 파일로 저장할 수 있다. 파일명은 업로드 원격 경로의 마지막 세그먼트를 재사용하고, CSV/TXT 내보내기와 달리 BOM 없이 저장해 bash 셔뱅(`#!/bin/bash`) 등 스크립트 실행에 영향을 주지 않는다.

## [1.22.0] - 2026-08-05

### Added
- **노드 일괄 실행 — SCP 업로드 내용을 다른 노드에서 불러오기**(`/bulk-exec`): 로컬 파일 선택과 나란히, 현재 화면에 로드된 노드 중 하나를 골라 원격 경로의 텍스트 파일을 그대로 읽어와 업로드 입력창을 채울 수 있다(가져온 뒤 수정해서 다른 노드들에 재배포하는 흐름에 유용). 업로드 대상에 입력한 인증 정보를 그대로 재사용하고 별도 저장은 하지 않는다. Backend: `POST /api/v1/bulk-exec/fetch-file` + `ssh_runner.fetch_remote_file`(SFTP pull, UTF-8 텍스트·2MB 상한, 바이너리/용량초과는 에러로 반환).

## [1.21.0] - 2026-08-05

### Added
- **노드 일괄 실행 — 사용자별 저장 스크립트**(`/bulk-exec`): bash/python 스크립트를 이름·설명과 함께 저장해두고 목록에서 클릭 한 번으로 불러오거나 수정·삭제할 수 있다. 기존 localStorage 전용 `SavedCommands` 위젯을 이 화면에서 DB 백엔드 라이브러리로 교체 — 다른 브라우저/기기에서도 동일하게 보인다. 명령창 옆 bash/python 토글로 언어를 고르면, python 은 서버가 원격 `python3` 인터프리터로 감싸 실행한다(본문은 그대로 저장·표시, 인증정보는 여전히 저장하지 않음). Backend: `models/saved_script.py`(`SavedScript`, 사용자별 소유권) + `routers/saved_scripts.py`(CRUD) + `services/script_wrap.py`(python 스크립트 → heredoc 변환). Frontend: `components/bulk-exec/{SavedScriptPanel,SavedScriptEditorModal}` + `hooks/useSavedScripts.ts`.

## [1.20.1] - 2026-08-05

### Fixed
- **알림 규칙의 "모듈" 조건이 아무 알람에도 걸리지 않던 문제** (`/alerts` → 알림 규칙):
  모듈 조건이 알람 라벨 중 `module` 하나만 보고 있었는데, Alertmanager 알람에도 사내
  alert-forwarder 페이로드에도 그런 라벨은 사실상 없다. 그래서 모듈 조건을 건 규칙은
  **매칭이 조용히 실패**했고, 운영자에게는 "규칙을 만들었는데 알림이 안 온다"로 나타났다.
  이제 `module` · `job` · `service` · `component` · `app` 순으로 처음 존재하는 라벨 값에
  **정규식 부분 매칭**한다(대개 `job` 이 모듈을 알려준다 — `fluent-bit`, `opensearch` …).
  후보 라벨이 하나도 없으면 통과가 아니라 미매칭으로 처리한다.

### Added
- **알림 규칙 편집 UI 보강** (`/alerts` → 알림 규칙): 그동안 API 로만 설정할 수 있던 두 항목을
  화면에서 편집할 수 있다(CLAUDE.md §UI-First).
  ① **모듈/서비스 패턴** — 어떤 라벨을 보는지 입력 아래에 안내를 함께 표시.
  ② **재전파 채널** — 규칙에 걸린 알람을 기존 알림 채널(Slack/webhook/email)로도 보낼지
  체크박스로 선택. 규칙 목록에도 "재전파" 열과 모듈 조건(`module~…`)이 표시된다.

### Fixed
- **업무 프로비저닝 재시도가 500 으로 실패하던 문제**: Jira 는 이번에 새로 만들고 Confluence 는
  이미 연결돼 있던 상태로 재시도하면 `UnboundLocalError: page_title` 로 500 이 났다. 상호 링크
  단계가 "Confluence 를 이번에 만들었는지"가 아니라 `conf_ok`(이미 연결돼 건너뛴 경우도 True)를
  보고 있었던 탓이다. 이제 **이번 호출에서 실제로 만든 경우에만** Jira Description 에 Confluence
  링크를 덧붙인다 — 이미 연결된 문서 때문에 기존 Description 을 덮어쓰는 PUT 도 더 이상 나가지
  않는다(재시도 멱등성).

### Added
- **Batch Jobs — 단계별 실행 추적 가시화**: 실행 이력·실행 결과 카드에 **실행 단계 타임라인**(kubeconfig 해석 → kubectl 연결·Job 조회 → 대상 선정 → 삭제 / SSH 잡은 명령 조립 → SSH 실행 → 결과 정리)과 **실측 명령 trace**(실제로 나간 kubectl/SSH 명령 + exit code·소요시간·출력 발췌, kubeconfig 경로 마스킹)를 표시 — "어느 단계에서 무엇을 하다 실패했는지"를 로그를 뒤지지 않고 판독. deep check 의 `ExecutionStep`/`ExecutionStepsTimeline` 패턴을 배치잡 프레임워크에 이식(`BatchJobExecutor._step`/`_record_command`/`step_plan`), 실행마다 `batch_job_runs.steps`/`commands`(JSONB)에 영속(실패·예외 경로 포함). Backend: `services/batch_jobs/base.py` + executor 3종 계측. Frontend: `BatchJobLogDetail` 에 타임라인+`CommandTraceList`.
- **Batch Jobs — non-SSH(K8s) 잡 사전 연결테스트**: `POST /batch-jobs/{id}/test-connection` 이 non-SSH 타입을 422 로 거부하던 것을 **K8s 사전 점검**으로 대체 — kubeconfig 해석 → kubectl 바이너리 → 인증 `/healthz` 프로브 → `auth can-i list jobs`(RBAC) 를 단계별 결과로 반환하고, 실행 폼의 "사전 점검" 버튼으로 실행 전 원인 확인 가능.
- **Batch Jobs — cron 상태 색상 인터랙션**: 클러스터 그룹 섹션과 잡 행 테두리를 cron 건강 상태로 착색 — 정상 동작 초록 / 비정상(실패·평가 오류·자격증명 없음) 레드 / 중지·미설정 회색 / 실행 중 블루. 접힌 그룹에서도 상태 dot 로 판독 가능, hover 시 상태색 강조.
- **감사 로그 — batch_job 필터 + details 테이블 보기**: 감사 로그 액션 드롭다운에 `batch_job.*`(패밀리 전체 조회, 백엔드 `action_prefix`/`target_type` 필터 신설)과 개별 6종 액션 추가. 상세(details) 셀은 클릭 시 원문 JSON 대신 **key/value 테이블**로 펼쳐져 긴 페이로드도 판독 가능.

### Fixed
- **연결된 클러스터가 "미연결"로 오진되던 문제 (DailyChecker)**: anonymous-auth 를 끈 하드닝 클러스터는 익명 `/healthz` 프로브에 401/403 을 반환하는데, 일일점검이 200 이 아니면 전부 critical→pending(미연결)으로 판정해 kubectl 인증이 정상인 클러스터도 항상 미연결로 표시됐다. 401/403 을 "도달 가능(인증 필요)"으로 판정하도록 수정하고(등록 검증·HealthChecker 와 기준 통일), 익명 프로브가 완전히 실패하면 **kubeconfig 인증 프로브로 폴백**해 재확인한다. 실패 시에도 원인 힌트(DNS/포트/라우팅/TLS — `services/k8s_diagnose.py`)를 점검 상세에 남긴다.
- **배치잡 연결 실패가 전부 "에러"로 뭉개지던 문제**: k8s_job_cleanup 의 kubectl 실패를 stderr 기반으로 `connect_error`(연결 실패)/`auth_error`(인증·RBAC)/`error` 로 분류하고, headline 에 stderr 첫 줄 + 한국어 원인 힌트를 실어 상태 pill 만 봐도 원인 계열을 알 수 있게 했다.
- **kubeconfig 해석 실패 사유 무표시**: `ensure_kubeconfig_file` 이 사유 없이 None 을 반환해 "kubeconfig 미등록" 한 메시지로 뭉개지던 것을 `resolve_kubeconfig` 로 세분화 — 미등록 / **경로만 등록(DB content 없음 — Compose 워커가 파일을 못 보는 케이스)** / 파일 재생성 실패를 구분해 실행 로그·사전 점검·클러스터 연결 확인에 그대로 노출.

### Changed
- **클러스터 "연결 확인"(verify) 의미 변경**: API 서버는 도달하지만 kubeconfig 가 없거나 인증 불가면 이제 healthy 가 아니라 **warning** 으로 마킹 — "클러스터는 연결됨인데 배치잡·점검은 kubeconfig 미등록 에러" 모순을 해소. Settings 연결 확인 UI 도 한 줄 요약 대신 3개 체크(healthz/kubeconfig 인증/kubectl) 개별 결과를 행으로 표시. (기존에 healthy 로 보이던 kubeconfig 미등록 클러스터는 다음 확인부터 warning 으로 나타남)

## [1.20.0] - 2026-08-04

### Added
- **업무 관리 게시판 — 기본 필터/정렬/검색 강화**: 진입 시 기본으로 **본인 담당 + 현재(2주)
  스프린트** 기준으로 필터되며, "OOO님, 본인 담당 업무 · 'N차 스프린트' 스프린트 기준으로
  필터된 결과입니다" 안내 토스트를 1회 표시한다. "상태"(칸반) 필터 드롭다운과 제목 검색바
  (300ms 디바운스, title/content ILIKE)를 추가했고, 기본 정렬을 시작일 최신순으로 바꿨다.
  - Backend: `GET /work-items`·`/work-items/export/csv` 에 `q` 파라미터(title/content ILIKE)
    추가, `type` 필터 정규식에 누락돼 있던 `build_response` 추가(선택 시 422 나던 버그 수정).
  - Frontend: `StatusFilterDropdown`(TypeFilterDropdown과 동일 패턴), 디바운스 검색 input,
    `useCurrentSprint()` 로 스프린트 기본값 시딩(`?sprint=` 딥링크가 있으면 그쪽 우선).
- **업무 등록/수정 팝업 통일**: 업무 관리 게시판의 "업무 등록"·✏️ 수정 버튼이 홈 "업무 현황"과
  동일한 팝업(`QuickAddTaskModal`)을 쓰도록 통일 — 게시판 전용 별도 등록 폼을 없애 중복 코드를
  줄였다. `QuickAddTaskModal` 에 수정 모드(`initial` prop)를 추가해 같은 디자인/패턴으로 제목·
  시간·우선순위·담당자·클러스터·상태를 수정할 수 있다(유형은 생성 후 불변 정책에 따라 배지로만
  표시). 부분 업데이트(PUT, `exclude_unset`)만 보내 본문(content) 등 이 팝업이 다루지 않는
  필드는 건드리지 않는다 — 리치텍스트 편집 등은 팝업의 "상세 수정" 링크로 이어지는 전체 폼에서.
  - Frontend: `components/dashboard/QuickAddTaskModal.tsx`, `pages/WorkItemBoardPage.tsx`.
- **Jira·Confluence 동시 생성 시 상호 링크**: "Jira 이슈 · Confluence 문서 자동 생성"(provision)
  에서 둘 다 새로 만들면, 기존에도 Confluence 문서 본문에 Jira 링크가 들어갔던 것에 더해
  이제 **Jira Description 끝에도 Confluence 문서 제목·링크**가 자동으로 붙는다(Jira 이슈
  생성 → Confluence 문서 생성 → Jira Description PUT 갱신 순서). 이미 한쪽만 연결된 업무는
  건드리지 않는다.
  - Backend: `routers/jira.py` `provision_work_item` — `JiraService.update_issue()` 로 후속 반영.
- **Jira 가져오기 — 기본 날짜 범위 = 이번주**: "내게 할당"/"프로젝트" 스코프에 "최근 N일
  변경분" 옵션을 추가하고, 모달을 열면 이번주 월요일부터에 해당하는 일수로 기본값을 채운다
  (직접 수정 가능, 비우면 전체 이력). 기존 "조건 조합" 스코프의 동일 옵션과 공유.
  - Backend: `import_issues` 의 me/project JQL 조립에 `updated_since_days` 반영.
  - Frontend: `JiraImportModal.tsx` `daysSinceMonday()` 기본값 + me/project 스코프에도 입력 노출.
- **Confluence 연동 — 검색해서 업무로 가져오기 + 행 단위 동기화**: "Jira 가져오기" 옆에
  "Confluence 연동" 버튼을 같은 패턴(검색 → 선택 → 반영)으로 추가 — Confluence 문서를 검색해
  고른 페이지를 새 업무(유형=기타, category="Confluence")로 게시판에 등록한다. 이미 Confluence
  와 연결된 업무는 게시판 행의 "관리" 열에 새 동기화 버튼이 생겨, 수정한 내용을 Jira "반영"
  버튼과 동일한 방식으로 연결된 Confluence 문서에 재게시(page_id 기준 — 제목이 바뀌어도 같은
  문서 유지)할 수 있다.
  - Backend: `WorkItem.confluence_synced_at` 컬럼 추가, `POST /jira/confluence/link`
    (검색 결과 → 신규 업무 생성), `POST /jira/confluence/sync/{item_id}`(재게시).
  - Frontend: `ConfluenceLinkModal.tsx`(신규), `WorkItemTableRow.tsx` 동기화 버튼,
    `useConfluenceSearch`/`useConfluenceLink`/`useConfluenceSync` 훅.

## [1.19.0] - 2026-08-04

### Added
- **업무 유형에 "구축 대응" 추가**: 이슈 대응/회의/운영 대응/기타 4종이던 선택 가능 업무 유형에
  "구축 대응"(`build_response`)을 추가 — 시스템/인프라 구축 요청에 대응하는 업무를 다른 유형과
  구분해 등록할 수 있다. 업무 등록(QuickAdd 유형 picker)·업무 관리 게시판 유형 필터·CSV
  내보내기 라벨에 자동 반영.
  - Backend: `WorkItemType` Literal 에 `build_response` 추가(DB 는 이미 자유 문자열 컬럼이라
    마이그레이션 불필요), CSV 내보내기 `type_label_map` 에 라벨 추가.
  - Frontend: `WORK_ITEM_TYPE_ORDER`/`WORK_ITEM_TYPE_CONFIG`(`HardHat` 아이콘, amber 톤)에 추가.
- **홈 "업무 현황" — 당일 스케줄 패널에 업무 관리 바로가기 추가**: `DayScheduleBoard`(홈 화면
  좌측 당일 시간단위 스케줄)의 업무 등록 버튼 옆에 "업무 관리"(→ `/tasks-mgmt`) 버튼을 추가해,
  우측 "담당자별 진행 현황" 패널과 동일하게 두 버튼이 나란히 노출되도록 통일. 기존 "등록"
  버튼 라벨도 "업무 등록"으로 명확화.
  - Frontend: `components/dashboard/DayScheduleBoard.tsx`.

## [1.18.2] - 2026-07-31

### Changed
- **업무 현황 — 업무 등록 진입점 통합 + Jira/Confluence 연계**: 홈 화면 업무 현황(work)
  모드에서 동시에 노출되던 두 등록 버튼(당일 스케줄 패널의 "등록" ↔ 담당자별 진행 현황
  패널의 "업무 등록", 서로 다른 팝업으로 각각 열렸음)을 "등록"(`QuickAddTaskModal`) 팝업
  하나로 통합했다. 이 팝업으로 업무를 등록하면 이제 PEP 저장 성공 직후 Jira 연동이
  켜져 있을 때만 Jira 이슈·Confluence 문서 생성 팝업(`JiraProvisionModal`)으로 자동
  전환된다 — 만들지 않고 "나중에"를 누르면 PEP 에만 저장된 채로 끝난다(업무 관리
  게시판의 인라인 등록행이 쓰던 것과 같은 흐름). Frontend:
  `WeeklyStatusTimeline`(중복 버튼·모달 제거), `QuickAddTaskModal`(Jira 단계 체이닝).
- **업무 유형 재정리**: "유형"이 곧 "업무 유형"인데 선택지 안에 "업무"가 들어있던 순환을
  정리해, 새 업무 등록 시 고를 수 있는 유형을 **이슈 대응 · 회의 · 운영 대응 · 기타** 4종으로
  줄였다. 기존 "업무"는 "운영 대응"으로 라벨만 재정의(같은 내부 값 재사용, 데이터 이관
  불필요)했고, "교육"은 선택 목록에서만 제외했다(과거에 교육으로 등록된 항목은 배지·CSV
  라벨 그대로 유지, 신규 등록만 불가). 백엔드 스키마(`WorkItemType` Literal)는 하위 호환을
  위해 변경하지 않았다 — 프론트 표시 라벨과 CSV 내보내기 라벨만 맞췄다.
  Frontend: `workItemKanbanUtils.ts`(`WORK_ITEM_TYPE_CONFIG`/`WORK_ITEM_TYPE_ORDER`).
  Backend: `work_items.py`(CSV export `type_label_map`).

### Added
- **Batch Jobs — 실행 중지(Stop)**: 실행(수동/스케줄/일괄) 후 중지할 방법이 없던 문제를 해소 — 부하/오작동으로 지금 실행 중인 잡을 강제 중지할 수 있다. 수동(동기) 실행은 in-process `CancelToken` 이 SSH 채널/kubectl 프로세스를 직접 닫아 중단하고, 스케줄·일괄(Celery) 실행은 `celery_app.control.revoke(terminate=True)` 로 워커 프로세스를 강제 종료해 프로세스 경계를 넘어 중단한다. 어느 경로든 실제 강제종료 성공 여부와 무관하게 DB 상태(실행 이력·잡 상태)는 항상 `cancelled` 로 정확히 정리되어 "실행 중"에 화면이 갇히지 않는다. Backend: `POST /batch-jobs/{id}/stop`, `services/batch_jobs/base.py` 의 `CancelToken`, `services/active_runs.py`(in-process 레지스트리), `BatchJob.active_task_id`(Celery revoke 대상 추적). Frontend: 배치 잡 테이블 각 행과 슬라이드오버에 "중지" 버튼(위험 확인 다이얼로그 포함).
- **Batch Jobs — 행별 즉시 실행 아이콘**: 잡 상세를 열지 않고도 테이블 행에서 바로 실행할 수 있는 ▶ 아이콘 추가(저장된 자격증명 또는 non-SSH 잡에 한해 활성화) — hover 시 잡 이름·타입·호스트·최근 실행 정보를 툴팁으로 보여준다. 자격증명이 없는 SSH 잡은 비활성화되고 이유가 툴팁에 안내된다.
- **Batch Jobs — cron 상태 시각화**: cron 등록 여부가 실제로 스케줄대로 동작하는지 표에서 판독하기 어렵다는 피드백을 반영 — cron 셀을 색상 코드 배지(등록됨/대기 중/평가 오류/자격증명 없음/꺼짐)로 바꾸고, hover 시 cron 식·활성화 여부·저장 자격증명 상태·스케줄러 최근 평가 결과·최근 실행 시각을 툴팁으로 노출.

## [1.18.1] - 2026-07-30

### Fixed
- **K8S 자원 관리(`/k8s-allocation`) 정확성/안정성 감사 수정**: request/slack 집계가
  네이티브 사이드카(Istio/Linkerd 등 init `restartPolicy: Always`)·init 컨테이너·
  `RuntimeClass` overhead 를 누락해 메시 주입 클러스터에서 여유(slack)가 과대평가되던
  문제를 수정했다. 이 외에 apiserver 5xx/`_continue` 토큰 만료로 절단된 스냅샷이 24시간
  캐시로 확정 데이터처럼 서빙되던 문제(짧은 partial TTL 로 자동 재집계), 행업된 백그라운드
  집계가 새로고침으로도 복구되지 않던 문제(stuck timeout 재시작), 과할당 노드의 음수
  여유(slack)가 초록색 "여유 -8192Mi"로 표시되던 문제, 사용률 배지·%R 색상 판정 기준이
  반올림 vs 원시 비율로 서로 어긋나던 문제, 네임스페이스 비효율 랭킹 정렬이 데이터에
  따라 순서가 흔들리던 문제(비추이적 comparator), 실제 K8s pod-template-hash 알파벳과
  안 맞아 워크로드 개수가 부풀려지던 ReplicaSet 이름 매칭, 한글 클러스터명이 CSV 파일명에서
  전부 `-` 로 뭉개지던 문제, nanocores 서브밀리코어 usage 가 절삭으로 소실되던 문제를 고쳤다.
  Backend: `routers/k8s_allocation.py`(`_pod_effective_resources`, `_strip_hash`, ApiClient
  누수 정리), `services/snapshot_jobs.py`(partial/stuck TTL), `services/k8s_paging.py`(절단 로깅).
  Frontend: `pages/K8sAllocationPage.tsx`(단위 표기·임계값·정렬·CSV·새로고침 스피너/에러 표시).

## [1.18.0] - 2026-07-29

### Added
- **Comfort 테마**: 기존 기본/라이트/다크/시스템에 더해 크림 배경 + 딥그린 액센트 +
  화이트 카드 + 큰 라운딩(16px)의 부드러운 대시보드 톤 테마를 추가했다. 사이드바 하단
  테마 토글로 순환 선택(기본 → 컴포트 → 라이트 → 다크 → 시스템).
  Frontend: `index.css`(`html.comfort` 토큰 블록 + 소프트 카드 섀도), `stores/themeStore.ts`,
  `components/layout/Sidebar.tsx`.

### Changed
- **클러스터 아이콘 빌더 — 운영타입 밴드 라벨 제거**: 아이콘 2층(운영타입) 밴드에서 텍스트
  라벨을 뺐다. 운영 레벨은 밴드 색상만으로 이미 구분되므로, 라벨을 없애 아이콘 안 정보량을
  줄이고 가독성을 높였다(업무명·속성·지역 3개 밴드는 라벨 유지).
  Frontend: `lib/clusterIconBuilder.ts`(`opTypeLabel` 옵션·`suggestOpTypeLabel` 제거),
  `components/common/ClusterIconPicker.tsx`, `pages/SettingsPage.tsx`(일괄 생성).
### Added
- **Confluence 문서 가져오기/내보내기 + 문서 관리 대시보드** (`/documents`): Jira 연동과 같은
  dry-run 프리뷰 → 선택 커밋 방식으로 Confluence 페이지를 문서(WorkGuide)로 가져오고, PEP 에서
  작성/수정한 문서를 같은 페이지의 새 버전으로 게시한다. 문서 테이블(출처·동기화 상태 배지)과
  "AI 검색"(임베딩 시맨틱, 미기동 시 일반 검색 폴백)을 갖춘 대시보드가 사이드바 work 모드의
  신규 "문서 관리" 그룹으로 추가됐고, 기존 지식 화면들(`/work-guides` `/docs` `/ops-notes`
  `/mindmap` `/ontology` `/trends`)도 이 그룹으로 사이드바에 복귀.
  Backend: `routers/confluence.py`(`/confluence/docs/*`), storage-format ↔ 에디터 HTML 변환기
  `services/confluence_storage.py`(code/info/warning/expand 매크로 ↔ 코드블록/Callout/토글),
  `GET /work-guides/search` 시맨틱 검색 + HNSW 인덱스, 가져온 문서 임베딩 자동 계산(LLM 학습
  소스 편입). Frontend: `DocumentsPage` + `components/documents/`, 문서 읽기 화면 게시/재가져오기
  버튼. 가져오기 검색은 Jira 조건 조합처럼 **기여자(contributor)·라벨·최근 수정 기간**으로
  세부 필터링할 수 있고, 기본값은 "본인이 기여한 문서"(`contributor = currentUser()`)다.
- **업무 등록 시 Jira·Confluence 자동 생성 모달 — 전체 등록 경로로 확장**: 목록 하단 인라인
  추가에만 연결돼 있던 자동 생성 흐름을 우측 상단 "업무 등록" 버튼(팝업 등록)에도 연결했다.
  인라인 추가 행은 스크롤 없이 바로 쓸 수 있도록 표 맨 아래에서 **헤더 바로 아래(목록 최상단)로
  이동**.
- **Jira·Confluence 연계 생성 부분 실패 재시도**: 한쪽만 만들어졌을 때(예: Jira 성공,
  Confluence 실패) 이미 성공한 쪽은 건드리지 않고 실패한 쪽만 다시 시도할 수 있다. 결과
  화면이 "다시 시도" 버튼과 함께, 원인이 토큰/세션 문제로 보이면 연결 설정 카드를 그 자리에
  띄워 재연결 후 바로 재시도하게 한다. 업무 관리 게시판에서도 일부만 생성된 행은 Rocket
  아이콘이 노란색으로 남아 클릭 한 번으로 재반영할 수 있다. Backend: `work_items` 에
  `provision_status`/`provision_jira_error`/`provision_confluence_error` 추가해 마지막
  시도 결과를 영속화, `POST /jira/provision` 은 이미 연결된 쪽을 멱등하게 건너뛰고
  401(`auth_failed`)을 반환 신호로 명확히 구분.

- **업무 관리 게시판 필터 개인화 + 상태 필터**: 유형/담당자/우선순위/모듈/스프린트/기간
  필터에 **상태(칸반 상태) 필터**를 추가했고, 마지막으로 쓴 필터 조건을 사용자별로 기억해
  다음 방문 때 그대로 복원한다(`k8s:item-board:filters:{username}`).

### Fixed
- **업무 관리 게시판 필터 바 정렬**: 업무 분류 드롭다운이 별도 컨테이너(좌측 고정)에 있어
  나머지 필터(우측 정렬)와 줄바꿈 시 어긋나 보이던 문제 — 모든 필터를 하나의 `flex-wrap`
  행으로 통일. "업무 분류" 드롭다운과 이름이 겹쳐 혼동을 주던 자유 텍스트 "분류" 필터 제거.

### Changed
- **업무 관리 게시판 컬럼 정리**: "상태"와 "Jira 상태"가 같은 정보(Jira 연결 업무는 "상태" 셀이
  이미 Jira 원본 상태명을 보여줌)라 별도 "Jira 상태" 컬럼을 없애고 "상태" 하나로 병합.

### Added
- **Ontology RAG 확장**: AI 분석·챗봇의 근거 인용(RAG) 대상에 구성변경 영향분석 이력
  (`ontology_events` — `POST /ontology/impact` 로 생성되는, 특정 설정 변경이 온톨로지
  그래프 상에서 얼마나 넓게 영향을 미치는지 계산한 기록)을 추가했다. "과거 이런 구성
  변경이 이런 영향을 미쳤다"는 사내 이력이 이제 네 번째 근거 소스(work_guide/work_item/
  ops_note/ontology_event)로 검색·인용된다. Backend: `OntologyEvent.embedding`
  컬럼(pgvector) + `compute_ontology_event_embedding` Celery 태스크(영향분석 생성 커밋
  직후 큐잉) + `backfill_embeddings` 확장. Frontend: `RagCitation.sourceType` 에
  `ontology_event` 추가, `CitationList` 에 전용 아이콘/라벨(구성변경 영향분석) 표시.
- **K8s 이벤트(kubewatch) 직접 트리거 AI 자동분석**: 지금까지는 알람 파이프라인을
  거친 경우만 자동 분석됐는데, kubewatch 로 수신되는 K8s 이벤트도 알람과 동일한
  범위(scope) 규칙·디바운스·레이트 제한을 거쳐 전용 `llm` 큐로 직접 분석 요청할 수
  있다. Backend: `IncidentAnalysis`/`K8sEvent` 에 `k8s_event_id`/`analysis_id`·
  `analysis_status` 연결 컬럼 추가, 범위 매칭 로직을 `_MatchFields` 로 일반화해 알람/
  K8s 이벤트 양쪽에 공용 적용하고 규칙마다 `sources`(알람/K8s 이벤트 부분집합) 로
  적용 파이프라인을 고를 수 있게 함(레거시 규칙은 필드 없으면 둘 다 적용 — 하위 호환).
  같은 (클러스터,네임스페이스,리소스) 는 두 파이프라인이 공유하는 디바운스 키를 써서
  어느 쪽이 먼저 들어와도 중복 분석되지 않는다. `run_auto_incident_analysis_k8s_event`
  Celery 태스크 + `GET/POST /events/{id}/analysis`,`/analyze` 신설. Frontend: 알람
  인박스와 K8s 이벤트 화면이 공용 `IncidentAnalysisPanel` 컴포넌트를 공유하도록 리팩터링
  (`AlertAnalysisPanel`/`K8sEventAnalysisPanel` 은 얇은 래퍼), K8s 이벤트 목록의 펼침
  행에 AI 분석 패널을 부착. Settings → AI/LLM 의 자동 분석 범위 규칙 테이블에 소스
  선택(알람/K8s 이벤트) 체크박스 열 추가.
- **AI 챗봇 SSE 토큰 스트리밍**: `/agent/chat/stream` 신설 — 답변을 토큰 단위로
  실시간 전송해 챗봇 응답 체감 속도를 개선한다. 게이트웨이에 `chat_stream_for_purpose`
  추가(Ollama NDJSON / OpenAI-호환 SSE 델타 파싱, 마스킹·사용량 통계 재사용). fallback
  규칙: 델타가 아직 하나도 안 나간 상태에서 primary 가 실패하면 다음 프로필로 넘어가고,
  이미 일부를 보낸 뒤 끊기면 그 자리에서 종료한다(중간에 다른 LLM 으로 갈아타 앞뒤가
  안 맞는 답변이 되는 것을 방지). `AgentChat.tsx` 는 인증 fetch+reader 로 SSE 를 소비하고
  (PodLogStream.tsx 와 동일 패턴), 스트림 시작 자체가 실패하면 기존 비스트리밍
  `/agent/chat` 으로 자동 폴백한다. 대화 저장·RAG 인용·정보요청 파싱은 기존 로직 재사용.
- **무실행 보증 강화 + 배포/폐쇄망 반입 (Phase 4)**: LLM 파이프라인이 실행 경로(SSH/
  kubectl exec/플레이북/일괄 실행)와 구조적으로 격리돼 있음을 CI 회귀 테스트로 고정
  (`test_no_execution_guard.py` — AST import 그래프 + `AnalysisResult` 필드 계약).
  프롬프트로 나가는 로그/컨텍스트에서 Bearer 토큰·비밀번호·AWS 키·PEM·kubeconfig
  JWT 등을 게이트웨이 진입점에서 일괄 마스킹(`services/llm/masking.py`, 과잉 마스킹
  회귀 테스트 포함). 배포: Helm 차트에 Ollama Deployment/Service(+선택적 PVC)와
  LLM 전용 Celery 워커 템플릿 추가(이전엔 values 만 있고 실제 배포 안 됨), configmap/
  secret 에 `OLLAMA_*`/`LLM_API_BASE`/`LLM_API_KEY` 방출, 기본 모델을 pre-baked
  이미지와 일치하는 `qwen2.5-coder:7b` 로 수정. `deploy-airgap.sh` 가 Ollama 이미지도
  미러링(이전엔 backend/frontend 만 다뤄 수동 반입 필요했음). GPU 서빙(vLLM) 과 Ollama
  모델 영속화(PVC)는 opt-in kustomize component(`k8s/components/{vllm-gpu,ollama-pvc}`)
  로 제공 — base 오버레이는 무변경.
- **AI 근거 인용(RAG) + 정보요청 루프 + 대화 지속 챗봇 (Phase 3)**: AI 분석·챗봇
  답변에 사내 지식(작업 가이드·업무 이력·운영 노트) 근거를 pgvector 유사 검색으로
  인용한다 — 클릭 가능한 딥링크 + 유사도 표시, 근거 없는 내용은 '(추정)' 표기 지시.
  컨텍스트가 부족하면 AI 가 구조화된 정보요청(코드/이력/로그/설정)을 보내고,
  **운영자가 칩 UI 로 직접 제공** 한다(자율 실행 없음 — 무실행 보증 유지;
  트러블슈팅 이력은 `GET /llm/rag-search` 사내 검색 모달로 첨부). 챗봇은 한국어
  UI 로 전면 개편 — 마크다운 렌더, 서버 저장 멀티턴 대화(목록/이어가기/삭제),
  화면별 접근 제어 게이트 적용. Backend: `rag_service`, `ops_notes.embedding`
  (+`compute_ops_note_embedding`/`backfill_embeddings` — llm 큐), `response_parser`,
  `agent_conversations`/`agent_messages` 테이블(보존 180일), 분석 결과 `citations`.
  Frontend: `CitationList`, `InfoRequestChips`, `AgentChat` 개편.
- **알람 AI 자동 분석 — 범위 지정 점진 롤아웃 (Phase 2)**: 알람(`/alerts`) 수신 시
  운영자가 정의한 범위 규칙(클러스터/네임스페이스/알람명 패턴/최소 심각도, priority
  first-match)에 매칭되면 AI 장애 분석을 자동 실행하고 결과를 알람 행 확장에 표시한다
  (원인 분석·조치 가이드 — **실행 권한 없음, 사람이 수행**). 부하 제어: 전용 Celery
  `llm` 큐(워커 분리, concurrency 1)·Redis 디바운스·규칙별/전역 시간당 상한, 기본
  전부 꺼짐(운영자가 사용량 대시보드를 보며 점진 확대). 수동 분석/재분석 버튼(operator+),
  분석 백엔드·프로필(analyzed_by) 투명 표기. Backend: `incident_analyses` 테이블,
  `alert_events.analysis_id/analysis_status`, `analysis_hook`(scope 매칭)·
  `incident_context_builder`, `run_auto_incident_analysis` 태스크, retention/backup 등록.
  Frontend: `AlertAnalysisPanel`, Settings AI/LLM 탭에 분석 범위 규칙 편집기.
- **폐쇄망 LLM 이중 운용 — 프로필 × 용도 라우팅 게이트웨이 (Phase 1)**: 사내 OpenAI-호환
  LLM 서비스와 인클러스터 Ollama 를 동시에 등록하고, 기능별(챗봇/장애분석/점검리뷰/
  아키텍처문서/트렌드/임베딩)로 어느 LLM 을 쓸지 UI 에서 라우팅한다(primary 실패 시
  fallback 자동 전환). Settings 에 **AI / LLM 탭** 신설 — 프로필 CRUD·연결 테스트·용도별
  라우팅·분석기 백엔드 선택·API 키 암호화 저장(`llm_credentials`)·최근 24h 사용량
  (호출/오류/지연/토큰) 가시화. 시스템 프롬프트 한국어 기본화.
  Backend: `services/llm/` 게이트웨이 신설, 기존 5개 Ollama 하드코딩 호출부
  (`agent_service`/`local_llm_analyzer`/`embedding_service`/`trends summarizer`/
  `architecture_doc_service`) 이관, `ANALYZER_BACKEND` raw env → AppSetting
  `llm_settings` 로 이동(UI-First), `routers/llm_settings.py` 신설.
  Frontend: `LlmSettingsTab.tsx`, `useLlmSettings.ts`, `llmApi`.

## [1.17.1] - 2026-07-29

### Fixed
- **Deep check 실행이 여전히 500 (`ai_status` NotNullViolation, 심각)**: 스키마 점검이
  `missing_column`/`not_null_drift` 두 종류만 감지해 이 케이스를 놓쳤다 —
  `deep_check_results.ai_status` 는 **모델에 존재한 적조차 없는** 컬럼인데 운영 DB 에만
  NOT NULL + 기본값 없이 남아 있어, ORM 이 값을 채울 방법이 없어 그 테이블의 **모든 저장**이
  실패했다(기존 두 드리프트 종류는 "모델 → DB" 단방향 비교라 모델에 없는 DB 전용 컬럼은
  스캔 대상 자체가 아니었다). `orphan_not_null_column` 드리프트 종류를 신설해 모델에 없는
  DB 전용 컬럼 중 NOT NULL + 기본값 없음인 것을 별도 스캔하고, 부팅 자동 복구·Settings ▸
  스키마 점검 화면·수동 복구 API 모두에서 기존 NOT NULL 드리프트와 동일하게 처리한다
  (컬럼 자체는 삭제하지 않고 제약만 완화 — DROP COLUMN 은 여전히 하지 않는다).
- **점검 항목 삭제 실패 (심각)**: 항목을 지우면
  `null value in column "item_id" of relation "check_matrix_runs"` 로 실패했다.
  `CheckMatrixSchedule`/`Result`/`Run` 의 `item` 관계에 `passive_deletes=True` 가 빠져 있어,
  SQLAlchemy 가 DB 의 `ON DELETE CASCADE` 를 쓰지 않고 자식 행의 `item_id` 를 NULL 로
  UPDATE 하려 한 것이 원인(코드베이스가 `cluster` 쪽에는 이미 적용해 둔 패턴인데 `item`
  쪽만 누락). 세 관계 모두 수정 — 이제 자식 정리는 DB CASCADE 가 담당한다. 회귀 테스트 추가.
- **스키마 자동 복구가 조용히 실패하던 문제**: NOT NULL 완화 DDL 은 ACCESS EXCLUSIVE 락이
  필요한데, 운영 중에는 Celery 워커/API 가 같은 테이블을 쓰고 있어 락을 못 잡을 수 있다.
  기존에는 무제한 대기(부팅 정지 위험)하거나 실패해도 로그 한 줄만 남아 운영자가 알 수
  없었다. `lock_timeout` + 재시도를 걸고, **부팅 자동 복구 결과(감지 대상·완화 건수·실패
  사유)를 Settings ▸ 스키마 점검 화면 상단에 노출**한다 — "재시작하면 자동으로 고쳐진다"가
  실제로 지켜졌는지 로그 없이 확인할 수 있다.

### Added
- **업무 게시판 Jira 기준 레이아웃** (`/tasks-mgmt`): 가져온 이슈를 Jira 에서 보던 것과 같은
  축으로 표에 펼친다 — **Epic · 이슈 종류(Epic/Story/Task/Sub-task/Bug) · Jira 원본 상태 ·
  컴포넌트 · 라벨** 컬럼이 추가됐고(기본 숨김, 컬럼 설정에서 켠다), Jira 연결 업무의 상태
  셀은 칸반 5단계로 축약하지 않고 **Jira 상태명 그대로** 보여준다(점 색은 `statusCategory`
  기준이라 커스텀 워크플로에서도 의미가 유지된다). Epic 셀은 `DL-12 제목` 박스로 렌더되고
  키가 Jira 로 링크된다. 가져오기가 Jira component 를 업무 분류로 매핑해 주간보고 진척률의
  `category × Epic` 축도 제대로 잡힌다(이전에는 전부 "Jira" 로 들어갔다).
  Backend: `models/work_item.py`(jira_epic_key/epic_summary/issue_type/parent_key/
  parent_summary/status_category/components/labels), `services/jira_service.py`,
  `routers/jira.py`(`_jira_sync_values`). Frontend: `workItemColumns.ts`, `WorkItemTableRow.tsx`.
- **제목 옆 Confluence 문서 박스**: Jira 키 박스 옆에 문서 링크 박스(`DocLinkChip`)가 붙는다.
  링크가 없으면 점선 `＋문서` 버튼이 되고 클릭하면 그 자리에서 URL 을 입력·저장한다(상세
  화면까지 들어갈 필요 없음). Jira 가져오기는 이슈 본문에서 설정된 Confluence Base URL 로
  시작하는 링크를 찾아 자동으로 채우고(행 단위 재가져오기는 원격 링크도 조회), **사용자가
  직접 넣은 링크는 덮어쓰지 않는다**.
- **업무 등록 → Jira·Confluence 연계 생성 확장**: 생성 조건에 **Epic 키**와 **상위 이슈
  (Sub-task)** 가 추가돼 task = Epic, sub task = Epic 아래 이슈로 만들 수 있다. 프로젝트 ·
  이슈 종류 · 우선순위 · 라벨 · 컴포넌트 · Epic · 저장 위치는 **사용자별로 기억**되어 다음
  등록에서 자동으로 채워진다(모달에서 언제든 수정, 체크박스로 저장 해제 가능).
  Backend: `routers/jira.py`(`user_settings` 의 `jira_provision_preset`).
- **게시판 기본 필터 = 로그인 사용자**: 처음 들어오면 내 담당 업무만 보인다. 상단 "내 업무"
  토글로 전체 보기로 바꿀 수 있고 그 선택은 브라우저에 기억된다.

- **Jira 연결 복구 — 해제 · 변경 · 연결 점검**: Jira 에서 이슈를 직접 지웠거나 잘못된
  프로젝트에 만들었을 때, PEP 에 남는 죽은 링크를 화면에서 정리할 수 있다. 게시판 행의
  **Jira 연결 관리** 버튼에서 (1) 연결만 해제 (2) 다른 이슈로 연결 변경 (3) 연결 해제 +
  업무 삭제 를 고를 수 있고, 다시 가져오기가 "Jira 에 없음"으로 끝나면 이 창이 사유와 함께
  자동으로 열린다. 가져오기 팝업의 **연결 점검** 탭은 내 업무의 Jira 연결을 한 번에 확인해
  죽은 링크를 골라 일괄 정리한다.
  - 연결을 해제하면 `jira_issue_key` 가 비어 **Jira·Confluence 자동 생성이 다시 열린다** —
    잘못된 프로젝트에 만든 이슈를 지우고 올바른 곳에 재생성하는 흐름이 이걸로 완성된다.
  - 연결 변경은 **Jira 에서 실제로 조회해 존재를 확인한 뒤에만** 반영한다(또 다른 죽은 링크
    방지). 이미 다른 업무가 쓰는 키는 거절한다.
  - 이슈를 못 찾아도 **자동으로 정리하지 않는다** — 조회 권한이 없어도 Jira 는 똑같이 404 를
    주므로, 삭제인지 권한 문제인지는 사용자가 판단한다.
  Backend: `routers/jira.py` `POST /jira/{unlink,relink,verify-links}` ·
  `_clear_jira_link()`/`_parse_issue_key()` · `services/jira_service.py`(404 에 `missing` 플래그).
  Frontend: `components/work-items/JiraLinkDialog.tsx`, `JiraImportModal.tsx`.

### Fixed
- **Jira 링크를 수동으로 고쳐도 아무 일이 없던 문제**: 업무 수정 폼의 "Jira 링크"는 표시용
  URL 일 뿐이고 실제 연결은 `jira_issue_key`/`jira_issue_id` 가 쥐고 있어서, URL 만 바꿔도
  칩·재가져오기·중복 판정이 모두 예전 이슈를 계속 봤다. 연결된 업무는 이 입력을 읽기 전용으로
  바꾸고 연결 관리로 안내한다(실제 변경은 검증을 거치는 연결 변경으로만).
- **연결 해제 시 Jira 필드가 일부만 지워지던 문제**: `DELETE /jira/issue/{key}` 가 5개 필드만
  비워 Epic·컴포넌트·라벨 잔재가 남았다. `_clear_jira_link()` 로 모아 전부 정리한다.
- **업무 등록 팝업 레이아웃**: 시작일/완료일 입력 버튼이 옆 select/input 보다 커서 한 줄
  그리드가 어긋나던 문제 수정(`DateTimePicker` 에 `size="sm"` 추가, 지우기 버튼 자리를
  값 유무와 무관하게 유지해 폭이 밀리지 않게 함). 공통업무 체크박스 옆 긴 설명 문구는
  툴팁으로 옮겨 두 칸을 잡아먹지 않게 했다.
- **`work_items.confluence_url` 중복 선언 제거**: 같은 컬럼이 모델에 두 번 정의돼 있었다.

### Fixed
- **웹 터미널에서 Ctrl+C 복사 / Ctrl+V 붙여넣기가 되지 않던 문제** (노드 SSH 터미널 ·
  k9s 콘솔 · 파드 exec 터미널): xterm.js 는 `Ctrl+<문자>` 를 제어문자로 바꾼 뒤 브라우저
  기본 동작을 취소해, `Ctrl+C` 는 선택 영역을 복사하지 않고 SIGINT 만 보내고 `Ctrl+V` 는
  `^V`(`\x16`) 가 셸에 입력됐다. 이제 **드래그로 선택한 뒤 Ctrl+C 로 복사**(선택이 없으면
  기존대로 SIGINT — 복사 직후 선택은 해제되어 연속 Ctrl+C 로 중단 가능)하고 **Ctrl+V 로
  붙여넣기**할 수 있다. macOS 는 ⌘C/⌘V 를 쓰고 Ctrl+C 는 항상 SIGINT 로 남는다.
  터미널 헤더에 단축키 안내도 표시된다.
  구현: `lib/terminalClipboard.ts` — 브라우저 기본 복사/붙여넣기에 위임하므로
  `navigator.clipboard`(HTTPS 전용 API)가 없는 **HTTP(NodePort) 접속 환경에서도 동작**한다.

### Changed
- **etcdctl 콘솔 레이아웃을 mc 클라이언트와 통일** (`/etcdctl`): 실행 결과가 화면 **아래로**
  붙던 것을 **우측 컬럼으로** 옮겼다. 타겟(2) : 실행 구성(3) : 결과(5) 10-컬럼 그리드로,
  컨트롤과 로그를 한 화면에서 나란히 보며 인자를 고쳐가며 반복 실행할 수 있다. 결과 패널은
  실행 전에도 같은 자리에 플레이스홀더로 있어 레이아웃이 흔들리지 않고, 스크롤은 패널
  내부에서만 일어난다(상태 배지 헤더는 sticky). 좌측 `ClusterSidebar` 여백도 mc 와 동일하게
  flush 로 맞췄다.

### Fixed
- **클러스터 관리 목록 기능 버그 일괄 수정** (`/cluster-manage`, DESIGN.md D-041~D-044·D-048):
  ①표의 인라인 편집(지역/운영레벨/INTERNAL_IP/Pod·Svc CIDR)에서 값을 지워 저장하면 이제
  실제로 해제된다(빈 입력을 `null` 로 전송 — 이전엔 `undefined` 가 직렬화에서 사라져 30초 뒤
  옛 값이 되살아났음) ②인라인 편집·커스텀 컬럼 저장 실패가 토스트로 고지되고, 커스텀 컬럼은
  편집 진입 시점의 서버 값으로 초기화돼 낡은 값 덮어쓰기가 사라짐 ③목록 로딩/조회 실패를
  "등록된 클러스터가 없습니다" 로 위장하던 것을 skeleton·오류(사유+다시 시도)·빈 상태 3분기로
  분리 ④검색/필터 중 카드 드래그 시 가려진 클러스터의 순서가 오염되던 것을 전체 목록 기준
  재정렬로 수정 ⑤클러스터 삭제를 native `confirm` 대신 `ConfirmDialog`(연쇄 삭제 범위 명시)로
  게이팅하고, 노드 IP 일괄 수집에 실행 전 확인(대상 수·갱신 범위)+진행률(n/N)+중단 버튼+
  실패 구분 토스트를 추가. Frontend: `ClusterManagePage`, `ClusterTableRow`,
  `ClusterCustomCell`, `useCluster`/`api` 타입에 null 해제 반영.
- **클러스터 관리 목록 인터랙션 버그 수정** (`/cluster-manage`, DESIGN.md D-045~D-047):
  ①드래그 순서 변경을 수동 정렬 모드에서만 활성화(이름/상태순에서는 드롭이 즉시 재정렬돼
  되돌아간 것처럼 보였음)하고, **테이블 뷰에도 행 드래그를 추가**(수동 정렬 시 이름 셀
  좌측 그립) — 카드 뷰에서만 가능하던 수동 정렬 수단이 양쪽 뷰에서 동작 ②이름 표준화
  모달이 30초 자동 리페치마다 입력·완료 표시를 초기화하던 문제 수정(열려 있는 동안 편집
  보존) ③클러스터 정보 수집(auto-update)을 여러 클러스터에서 동시에 실행 가능 —
  클러스터별 스피너/중지가 독립 동작하고, 다른 클러스터의 늦은 응답이 열려 있는 변경
  미리보기를 덮어쓰지 않음(토스트 안내). Frontend: `ClusterManagePage`,
  `ClusterTableRow`(행 `useSortable`), `ClusterCard`, `StandardizeClusterNamesModal`.

### Changed
- **클러스터 관리 목록 디자인·접근성 정비** (`/cluster-manage`, DESIGN.md D-049~D-053):
  ①고정 팔레트 115곳을 테마 토큰으로 전환(상태색 `status-*`, 범주색 `chart-*`) — 특히
  bond0/bond1 IP 가 다크 테마에서, 상태 배지가 라이트 테마에서 저대비로 보이던 문제 해소
  ②검색/필터 패널·표 컨테이너를 `MacCard` 로 통일 ③**표 헤더 고정(sticky)** 과 셀 클리핑
  추가 — 13열 이상 표를 스크롤해도 헤더가 남고, 컬럼을 좁혀도 내용이 옆 칸으로 넘치지 않음.
  페이지 헤더는 좁은 폭에서 줄바꿈, 카드 그리드는 좁은 폭 가로 오버플로 제거
  ④인라인 편집·순서 변경 진입점이 키보드 포커스에서 보이고, 아이콘 버튼에 클러스터명이 담긴
  `aria-label` 부여, 그룹 헤더 이모지를 아이콘+텍스트로 교체 ⑤**검색/필터/정렬/그룹/뷰모드가
  URL 에 저장**돼 새로고침·공유·뒤로가기에서 유지되고, 빈 상태·조회 실패·검색 무결과가 공용
  `EmptyState` + 실행 버튼(클러스터 등록/다시 시도/필터 초기화)으로 통일. CIDR 겹침 판정의
  옥텟 검증(`999.x` 같은 잘못된 값 배제)과 배지 문구("겹침 클러스터 N개")도 정정.
  Frontend: `ClusterManagePage`, `cluster-manage/*`, `versions/NodeNicsCollectModal`,
  공용 `DoubleScrollX`(`bodyClassName` prop 추가).

## [1.17.0] - 2026-07-29

### Added
- **노드 SSH 터미널** (`/node-ssh`): 클러스터의 **개별 노드에 SSH 로 붙어 로그인 셸을 그대로**
  웹 터미널로 쓴다. 노드 목록(이름/IP 검색·Ready·master 배지)에서 클릭으로 대상을 고르고
  비밀번호 또는 Private Key 로 접속하며, 터미널을 열기 전 **연결 테스트**로 자격증명만 먼저
  확인할 수 있다. 접속 후 실행할 명령(`sudo -i` 등) 지정, 드래그·리사이즈 되는 플로팅 창,
  별도 브라우저 창으로 빼기를 지원한다. tty + resize 라 `journalctl`·`top`·`vi` 같은 인터랙티브
  명령도 동작한다. 클러스터 밖 서버도 수동 host 입력으로 접속 가능.
  Backend: 라우터 `node_ssh.py`(WS `/node-ssh/session` + REST `/node-ssh/test`), 감사 로그
  `node.ssh.open`/`node.ssh.close`, `PEP_NODE_SSH_ENABLED=false` 로 비활성화.
  Frontend: `NodeSshPage`/`NodeSshPopupPage`, 노드 목록은 mc·노드 일괄 실행과 같은
  `node-list` 엔드포인트 재사용.

### Changed
- **SSH 웹 터미널 공용화**: k9s 콘솔과 노드 SSH 터미널이 같은 base 툴을 쓰도록 정리했다 —
  백엔드 `services/ssh_pty.py`(WebSocket↔paramiko PTY 브리지·init 프레임·토큰 검증),
  프론트 `components/k8s/SshTerminalWindow.tsx`(xterm 창)·`lib/terminalPopout.ts`(창 간 handoff).
- **SSH 터미널에 터미널 Appearance 적용**: k9s·노드 SSH 터미널의 색상/글꼴이 Settings →
  터미널 Appearance 의 활성 프로파일(개발/운영)을 따른다(기존에는 고정 팔레트). 세션이 열린
  상태에서 프로파일을 바꿔도 즉시 반영된다.

## [1.16.4] - 2026-07-28

### Added
- **Observability 지표 대시보드** (`/observability`): 클러스터에 깔린 관측 스택의 개별 지표를
  **dense 리스트 테이블**로 한 화면에서 훑는다. `kube-prometheus-stack` 부터 지원하며
  Prometheus 서버·Alertmanager·exporter·operator·알람규칙 5개 카테고리 30여 개 지표가 기본
  등록된다. 지표 / 알람 규칙 / 스크레이프 타겟 / 발화중 알람 4개 뷰를 탭으로 전환한다.
  지표 목록·PromQL·임계값은 전부 DB 행이라 **운영자가 화면에서 직접 편집**할 수 있어,
  배포마다 다른 job 라벨도 코드 수정 없이 맞출 수 있다(`alert-forwarder`/`opensearch-stack`/
  `fluent-operator` 모듈도 지표를 추가하면 그대로 활성화된다). PEP 에서 클러스터 Prometheus 에
  닿지 않는 환경을 위해 **pull(직접 조회) / push(in-cluster 수집기 스냅샷)** 두 수집 모드를
  클러스터별로 고를 수 있고, 화면에 실시간/스냅샷 신선도를 표시한다.
  Backend: `routers/observability.py`, `services/alertmanager_service.py`,
  `services/observability/catalog_seed.py`, `models/observability.py`,
  `PrometheusService.{rules,active_alerts,targets,tsdb_status}`.
  Frontend: `pages/ObservabilityPage.tsx`, `components/observability/`.
- **인시던트 알람 PEP 수신 + 알람 인박스** (`/alerts`): 그동안 사내 메신저(cube)로만 가던
  인시던트 알람을 PEP 도 함께 받는다. **Alertmanager webhook 과 사내 alert-forwarder 를 모두
  수용**하며(표준 v4 포맷 우선, 임의 JSON 은 generic 파서가 정규화), 수신 엔드포인트는
  `ALERT_INGEST_TOKEN` Bearer 로 **fail-closed**(미설정 시 503)다. 같은 알람이 반복 수신되면
  행이 늘지 않고 반복 수(×N)만 올라가고, firing → resolved 상태 전이도 반영된다. 화면에서는
  심각도를 색 바·배경 그라데이션·글자 굵기로 구분하고, 확인(ack)·일괄 확인·원본 페이로드
  열람을 제공한다. 상단의 "알람 수신 설정 방법" 안내에서 Alertmanager receiver YAML 을 그대로
  복사해 붙여넣을 수 있다.
  Backend: `routers/observability.py`(`ingest_router`), `services/observability/alert_ingest.py`,
  `models/alert_event.py`. Frontend: `pages/AlertInboxPage.tsx`.
- **알림 라우팅 규칙 + 중복 억제** (`/alerts` → 알림 규칙): 알람을 **전체 브로드캐스트 /
  담당자 지정 / 알림 없이 인박스만** 중에서 고를 수 있고, 클러스터·알람명·네임스페이스·라벨·
  최소 심각도 매처로 규칙을 만들어 담당자를 매핑한다. **중복 억제**로 같은 알람이 창(기본 5분)
  안에서 쏟아져도 개인 알림은 1건만 생성되며, 요약 모드는 기존 알림 문구를 "최근 5분간 10회"로
  갱신한다. 규칙에서 심각도 재정의도 가능하다. 전역 기본값(알림 대상·최소 심각도·억제 창·
  보존일)은 Settings 없이 같은 화면에서 편집한다.
  Backend: `models/alert_notify_rule.py`, `services/observability/alert_router.py`.

### Fixed
- **전체 공지 알림이 아무에게도 보이지 않던 문제**: `recipient="all"` 공유 행으로 만든 알림을
  조회 쪽(`notifications._me_ids`)이 매칭하지 않아, critical K8s 이벤트 알림이 실제로는 누구의
  알림 종에도 뜨지 않았다. 이제 생성 시점에 **활성 사용자별 개인 행으로 팬아웃**한다
  (`services/user_notify.notify_broadcast`) — 읽음 처리도 개인별로 정확히 동작한다.
### Changed
- **Settings 서비스 설정 통합 — "서비스 카테고리" 탭 폐지, "관리 서비스"로 일원화**: 서로
  중복되던 두 탭을 하나로 합쳤다. 최상위 "서비스 카테고리" 탭이 사라지고, "관리 서비스" 탭이
  **PEP 서비스 / APP 서비스** 두 탭으로만 구성된다. 각 탭 안에서 해당 도메인의 카테고리와
  서비스 타입을 한 화면에서 관리하므로, 카테고리를 만들려고 다른 탭으로 이동할 필요가 없다.
  기존 "서비스 타입" / "서비스 카탈로그" 서브탭 구분도 제거했다. 레거시 딥링크
  (`?tab=service`, `?tab=service-categories`)는 `?tab=mgmt-service` 로 리다이렉트된다.
  Frontend: `ServiceCategoryManager`/`LakeServiceTypeManager` 가 `domain` prop 을 받도록 변경,
  각 컴포넌트 내부의 도메인 탭·도메인 select 제거.
- **서비스 카탈로그를 PEP 서비스로 머지**: 서비스 아이콘·색상 정의가 `ui_settings.serviceCatalog`
  와 PEP 서비스 타입 두 곳으로 갈라져 있던 것을 **PEP 서비스 한 곳**으로 합쳤다. `/services`
  지식 카탈로그와 업무/이슈의 서비스 태그가 이제 PEP 서비스의 아이콘·색상을 그대로 사용한다.
  이름이 겹치던 서비스(Kubernetes/Keycloak/Nexus/Prometheus/Grafana/Cilium)는 PEP 서비스 쪽
  정의로 통일하고 색상만 이어받으며, 카탈로그에만 있던 Jenkins/ArgoCD/etcd/Hubble/Ingress/
  Storage 는 PEP 서비스에 자동 추가된다. Backend: `lake_service_types.color` 컬럼 추가,
  부팅 시 1회성 머지(`_merge_service_catalog_into_pep_types`), `ui_settings.service_catalog`
  필드 폐지.

## [1.16.3] - 2026-07-28

### Added
- **주간보고 진척률 표**: 전체 요약 아래에 `category(component) × task(Epic)` 단위 진척률을
  추가했다 — 계획진도율(일정 경과 기준) · 실적진도율(완료 비율) · 달성률(실적/계획) · 완료/
  진행중/전체 Task 수. 표 위에 **Jira WBS 간트 차트 링크**(설정값)를 노출한다. Epic 수집을 위해
  `work_items.jira_epic` 컬럼과 관리자 설정 `jira_epic_field`(Epic Link 커스텀 필드 ID)를 추가.
- **업무 등록 시 Jira·Confluence 자동 생성**: 업무를 만들면 곧바로 Jira 이슈와 Confluence
  문서를 함께 생성할 수 있다(`GET /jira/provision/defaults`, `POST /jira/provision`).
  프로젝트/이슈종류/우선순위/컴포넌트/라벨과 Confluence 스페이스·상위 페이지·제목은 **사용자
  정보와 설정으로 기본값이 채워지고 모두 수정 가능**하며, 한쪽만 만들 수도 있다. 생성된
  Confluence 문서에는 담당자·일정·Jira 링크가 들어간 기본 골격이 들어간다. 미연결 업무는
  게시판 행에서도 바로 생성할 수 있고, 결과는 `work_items.confluence_url` 에 연결된다.
- **Jira 이슈 칩 표시**: 표에서 이슈를 평문 대신 **키(링크) · 제목 · 상태**가 한 덩어리인 칩으로
  보여준다(주간보고 상세/진척률 표 적용).

### Changed
- **주간보고 task/sub task 매핑 정정**: `task` = Jira **Epic**, `sub task` = 그 Epic 아래 이슈로
  바로잡았다(기존에는 업무 제목/조치 내용이 들어갔다).
- **가져오기 중복 정정**: `jira_issue_id` 로 못 찾으면 **이슈 키(DL-#) 기준**으로 기존 행을 찾아
  덮어쓴다 — Excel 등으로 먼저 들어와 ID 가 없던 잘못된 행이 중복 생성되지 않고 정정된다.

### Added
- **내 Jira 연결 카드** (`JiraConnectCard`): 개인 세션 쿠키·PAT 등록을 **가져오기 팝업에서 바로**
  할 수 있다. 자격증명은 원래 사용자별이지만 등록 UI 가 관리자 화면에만 있어 일반 사용자가
  찾지 못하던 문제를 해결한다. 저장 시 자동으로 연결 테스트까지 수행하고, 접이식 **연결 가이드**
  (F12 ▸ Network ▸ Cookie 헤더 전체 복사, `이름=값` 형식 경고, PAT 발급 안내)를 포함한다.
  Settings 의 수동 등록 영역도 같은 컴포넌트를 쓰도록 바꿔 동작이 갈리지 않는다.
- **가져오기 조건에 프로젝트 다중 지정**: 프로젝트도 쉼표로 여러 개 지정할 수 있어 프로젝트·
  컴포넌트·라벨을 **개별 또는 조합**으로 쓸 수 있다.
- **실행된 JQL 노출**: 가져오기 결과·미리보기에 실제로 Jira 에 보낸 JQL 을 표시해 조건이
  의도대로 적용됐는지 화면에서 바로 확인할 수 있다.
- **업무 게시판 행 단위 Jira 동기화**: 각 행에서 **Jira 에서 다시 가져오기**(`POST /jira/refresh/{item_id}`,
  변경 필드만 갱신하고 결과를 토스트로 안내)와 **수정 내용 Jira 로 보내기**를 바로 실행할 수 있다.
- **주간보고 화면 개편**: 표 3종을 세로 스크롤 대신 **탭**으로 분리하고, 필터바에 구분(component)·
  담당자·상태·검색을 추가했다(요약 숫자도 필터 결과 기준으로 재계산). 상세/담당자 표는 **컬럼
  헤더 클릭 정렬**을 지원한다.
- **Jira Excel·붙여넣기 가져오기를 가져오기 팝업에 통합**하고 사이드바 메뉴에서 제거했다
  (전용 페이지는 "전체 표로 자세히 보기" 링크로 유지).

### Changed
- **가져오기 완료 후 UI**: 확정 가져오기가 끝나면 입력 폼 대신 **결과 요약만** 보여주고
  `다시 가져오기` / `닫기` 버튼으로 전환한다.

### Added
- **주간보고 자동 생성 + Confluence 게시** (`/weekly-report`): 한 주(월~금)의 업무를 집계해
  ① 전체 요약(전체/진행중/완료/지연/비고) ② 구분별 상세(구분·task·sub task·시작일·종료
  예정일·종료일·상태·이슈·비고) ③ 담당자별(task·담당자·주요 추진업무·issue 요약) **3개 표**로
  보여주고, 그대로 Confluence 페이지로 게시한다. 저장 위치(스페이스·상위 페이지·제목)는 게시
  때마다 바꿀 수 있고, 같은 제목이면 새 버전으로 갱신된다. 관리자는 cron(기본 금 17:00)으로
  **자동 생성·게시**를 켤 수 있다. Backend: `services/weekly_report_service.py`,
  `POST /jira/weekly-report/{preview,publish}`, `GET/PUT /jira/weekly-report/settings`,
  Confluence `upsert_page()`, Celery `weekly-report-dispatcher`.
- **Jira 다중 조건 가져오기**: 프로젝트 키에 더해 **라벨 · 컴포넌트 · 상태 · 담당자 · 최근 N일
  변경분**을 조합해 가져올 수 있다(입력한 조건은 AND, 쉼표로 나열한 값은 OR). 가져오기 모달에
  "조건 조합" 범위가 추가됐다.
- **재가져오기 변경 확인**: 미리보기가 Jira 기준으로 **바뀌는 필드만 old → new 로** 보여주고,
  변경 없는 항목은 "변경없음"으로 구분한다. 체크박스로 **적용할 항목만 선택**해 반영할 수 있다.
- **PEP → Jira 신규 생성 / 삭제**: 업무를 Jira 이슈로 생성해 자동 연결하고(`POST /jira/create`),
  Jira 이슈를 삭제하면 PEP 업무는 보존한 채 연결만 해제한다(`DELETE /jira/issue/{key}`).

### Fixed
- **수동 등록 세션 쿠키로는 Confluence 가 인증되지 않던 문제**: Confluence 는 SSO 로그인이 따로
  캡처한 쿠키만 보고 있어, 세션 쿠키를 수동 등록한 사용자는 Confluence 테스트가 항상 실패했다.
  이제 Confluence 전용 세션이 없으면 **Jira 자격으로 폴백**하고(SiteMinder 류는 SMSESSION 이
  상위 도메인 공용), 통하면 Confluence 세션으로 승격 저장한다.

### Added
- **SSO 진단에 파드 출발지 IP 표시**: SSO/보안 에이전트가 클라이언트 IP 를 검사하는 구성인지
  판단하고 허용 목록에 등록할 IP 를 확인할 수 있도록, 진단 결과에 이 파드의 호스트명과
  대상 서버로 나갈 때의 출발지 IP 를 함께 보여준다(K8s 는 보통 노드 IP 로 NAT 되므로 노드가
  여러 대면 파드마다 달라질 수 있다는 점이 중요한 단서다).
- **CA SiteMinder 계열 SSO 지원**: `SMENC`/`SMLOCALE`/`TARGET`/`SMAUTHREASON` 필드를 쓰는
  SiteMinder(Layer7) 로그인 폼에서, 인증 후 목적지(`TARGET`)가 **로그인 페이지 자신**을
  가리키면 제품 URL 로 교정한다 — 교정 전에는 인증에 성공해도 로그인 화면으로 되돌아와
  "자격 오류"로 오판됐다.
- **로그인 직후 안내 페이지 통과**: "세션 유효기간 안내"처럼 로그인 뒤 끼어드는 페이지의
  `확인/계속` 버튼(hidden 없는 폼)과 링크를 자동으로 따라간다.
- **SSO 계정 필드명 지정** (공통 설정): 사번(empnum) 로그인처럼 IdP 로그인 폼의 계정 칸
  이름이 특수한 경우, 자동 추정 대신 필드명을 직접 지정할 수 있다. SSO 진단 표에도
  **계정 필드** 열이 추가되어 백엔드가 어느 칸에 아이디를 넣는지 확인할 수 있다.

### Fixed
- **비밀번호가 빈 값으로 전송되던 문제 (SiteMinder 계열)**: 로그인 폼이 화면 입력과 **별개로
  비어 있는 hidden 자격 필드**(`PASSWORD` 등)를 두고 브라우저 JS 가 그것을 채우는 구성이 있다.
  서버가 hidden 쪽을 읽으면 우리는 빈 비밀번호를 보낸 셈이 되어, 오류 문구 없이 로그인 폼만
  다시 표시됐다. 이제 값이 비어 있는 자격용 hidden 필드도 함께 채운다(값이 있는 상태 hidden 은
  그대로 보존).
- **보안 에이전트 설치 페이지로 새면서 로그인이 끊기던 문제**: 로그인 페이지가 에이전트
  미설치 시 설치 안내(`/tray/view/install.do` 등)로 보내는 스크립트를 함께 갖고 있으면
  그쪽을 따라가 흐름이 끝났다. 이제 설치/다운로드성 URL 은 건너뛰고 다음 후보를 쓴다.
- **인증에 성공했는데도 실패로 처리하던 문제**: 로그인 폼이 다시 보이면 즉시 거부로 단정했으나,
  이제 **세션을 먼저 확인**해 실제로 로그인됐으면 성공으로 처리한다.
- **`<select>`/`<textarea>` 필드를 제출에서 빠뜨리던 문제**: 폼 파서가 `<input>`/`<button>` 만
  수집해, 도메인 선택 같은 필수 값이 누락되면 IdP 가 흐름을 되감았다.
- **SSO 로그인 실패 사유에 로그인 페이지의 상시 안내문이 오류로 표시되던 문제**: "비밀번호
  5회 이상 입력 오류 시 계정이 잠깁니다" 같은 **정적 안내 문구**를 IdP 오류 메시지로 오인해
  보고했다. 이제 자격 제출 **직전 페이지와 비교해 새로 생긴 문구만** 오류로 판단하며, 새
  문구가 없으면 "같은 로그인 폼이 다시 표시됨(새 오류 문구 없음)"으로 구분해 안내한다.
  실패 메시지에 **계정을 채운 필드명**도 함께 표시해 필드 오선택을 바로 확인할 수 있다.
- **계정 칸 앞에 다른 텍스트 입력이 있으면 엉뚱한 칸에 아이디를 넣던 문제**: 알려진 계정
  필드명(사번 계열 `empnum`/`empno`/`sabun` 등 포함)을 우선 매칭하도록 보완.

## [1.16.2] - 2026-07-28

### Fixed
- **클러스터 삭제 시 점검 수행 로그(check_matrix_runs) 때문에 삭제가 실패하던 문제**:
  `CheckMatrixRun.cluster` 관계에 `passive_deletes=True` 가 빠져 있어, 클러스터를 삭제하면
  ORM 이 NOT NULL 인 `check_matrix_runs.cluster_id` 를 NULL 로 UPDATE 하려다 터졌다. 형제
  테이블(schedules/results)과 동일하게 DB 의 `ON DELETE CASCADE` 에 위임하도록 수정.
  회귀 가드(`test_cluster_backrefs_never_nullify_not_null_fk`)가 잡아낸 CI 실패 해소.

## [1.16.1] - 2026-07-28

### Fixed
- **등록된 클러스터 삭제 실패 (`NotNullViolation: cluster_id of relation
  check_matrix_results`)**: 연결이 안 된(pending) 클러스터를 포함해 클러스터 삭제가 500 으로
  실패하던 문제를 고쳤다. 원인은 두 가지 — ① 자식 모델의 `backref` 기본 cascade 에 delete 가
  없어 SQLAlchemy 가 부모 삭제 시 자식의 `cluster_id` 를 NULL 로 UPDATE(NOT NULL 컬럼이라
  위반), ② 삭제 라우터가 정리 대상 테이블을 손으로 나열해 모델이 추가될 때마다 누락. Backend:
  신규 `services/cluster_purge.py` 가 메타데이터에서 `cluster_id` 보유 테이블 32개를 전수
  탐색해 FK 의존성 순서대로 정리하고(업무·서비스 카탈로그·서버 스펙은 연결만 해제),
  Cluster 쪽 `backref` 7곳에 `passive_deletes=True` 를 적용해 nullify UPDATE 를 차단했다.
  삭제 실패 시 원인 테이블이 담긴 에러 메시지를 반환하고, kubeconfig 파일 삭제는 DB 커밋
  성공 후로 옮겨 실패 시 파일만 사라지는 문제도 없앴다. 다중 대상 업무의
  `cluster_ids`/`cluster_names` 에서도 삭제된 클러스터를 제거하고 대표를 승격한다.
  신규 회귀 테스트 `tests/test_cluster_deletion.py` 가 정리 정책 누락과 nullify 를 CI 에서 막는다.

### Added
- **점검 매트릭스 — 실행 방식 공개 + 수동 실행 3단위 + 수행 로그** (홈 ▸ 플랫폼 현황):
  - **실행 방식(런북)**: 셀을 클릭하면 그 점검이 **실제 운영 클러스터에서 수행하는 명령**을
    순서대로 볼 수 있다. kubectl 실행 / K8s API 호출 / HTTP 프로브 / SSH / PEP DB 조회를
    배지로 구분하고, 대상에 변경을 일으키는 명령에는 "변경" 배지가 붙는다. 이 클러스터에서
    해석된 실제 대상(점검 정의·애드온)과 적용되는 임계값·파라미터도 함께 표시된다.
  - **수동 실행 3단위**: 셀 1개(동기 실행, 결과 즉시), 클러스터 열 전체(K8s 단위),
    공통 점검 항목 행 전체(전 클러스터). 일괄 실행은 셀마다 독립 작업으로 큐잉돼 느린
    클러스터 하나가 나머지를 막지 않는다.
  - **수행 로그**: cron 자동 실행과 수동 실행(셀/클러스터/항목/수동 입력)이 모두 개별 기록으로
    남는다. 트리거·실행자·소요 시간, 실행 단계 타임라인, **실제로 나간 kubectl 명령과 종료
    코드·stdout/stderr**, 그 시점의 실행 계획까지 확인할 수 있다. 실행 대상이 없는 셀은 실패가
    아니라 "건너뜀"으로 남아 셀이 비어 있는 이유를 설명한다.
  - **사용 매뉴얼**: 화면 내 도움말(`?`)이 기본 사용법/실행하기/점검 방식/로그·보관 4탭으로
    확장돼 deep check·addon·수동 입력의 동작 방식과 사용법을 담는다. 상세판은
    `docs/CHECK_MATRIX_GUIDE.md`.
  - Backend: `models/check_matrix.py` 에 `CheckMatrixRun`(trigger/run_state/batch_id/
    triggered_by/details) 추가, 신규 `services/check_matrix_runbook.py`, `check_matrix.py` 라우터에
    `GET /cell/{item}/{cluster}/runbook`·`POST /cell/{item}/{cluster}/run`·
    `POST /clusters/{id}/run`·`POST /items/{id}/run`·`GET /runs`·`GET /runs/{id}`,
    Celery `run_check_matrix_run_one` 태스크, `DeepCheckerBase._kubectl` 의 실행 명령 계측.
    수행 로그는 값 이력과 같은 보관 일수로 매일 정리된다.
  - Frontend: `CheckMatrixCellDetailModal` 3탭화(추이·이력/실행 방식/수행 로그),
    신규 `CheckMatrixRunbookPanel`·`CheckMatrixRunLog`·`CheckMatrixRunLogPanel`,
    매트릭스 열/행 실행 버튼과 카드 헤더 "수행 로그" 진입점.
- **점검 매트릭스 — 셀 대표값 숫자 표시 + 기본 등록 항목 설정 편집**:
  - **셀에 대표값 숫자**: 인증서 만료가 "정상"이 아니라 **잔여일(예: 361일)** 로 표시된다.
    프로브류는 실패율(%), 이벤트류는 건수, 노드류는 이상 노드 수 — 전 deep check 타입에
    대표값 규칙(`deep_checkers/registry.py` `CELL_VALUE_SPECS`)을 정의했고 시드 시 항목
    단위도 함께 채워진다(구버전 DB 는 부팅 시 자동 보강).
  - **소스 설정 확인·수정**: 셀 상세 "실행 방식" 탭의 **설정 편집**으로 기본 등록 점검의
    임계값·파라미터(애드온이면 config)를 매트릭스에서 바로 고칠 수 있다. 값은 필드 타입으로
    강제되고 비우면 기본값으로 복귀하며, 글로벌 정의면 전 클러스터 적용 경고가 뜬다.
    Backend: `PUT /check-matrix/cell/{item}/{cluster}/source-config`, 런북에
    definition/addon 식별자·필드 명세 포함.
  - **시스템 항목도 표시 속성 수정 가능**: 잠긴 것은 실행 소스뿐 — 이름/설명/단위/표시
    여부는 다른 행과 똑같이 편집된다.

- **점검 매트릭스 — 영역 구분·행 색 커스텀·드래그 정렬**: 행마다 **영역(category)**
  (k8s/network/storage/os/app 또는 자유 입력)과 **배경 색**(8색 프리셋)을 지정할 수 있다 —
  행에 색 띠·배경 틴트와 영역 칩이 표시돼 어떤 영역 점검인지 한눈에 구분된다. 기본 등록
  항목은 체커 도메인에서 영역·기본 색이 자동으로 채워진다(구버전 DB 부팅 시 보강). 색은
  hex 가 아니라 테마 대응 차트 토큰 프리셋(`chart-1..8`)으로 저장돼 다크/라이트를 자동으로
  따른다. 행 순서는 위/아래 화살표 대신 **그립(⋮⋮) 드래그**로 바꾼다.
  Backend: `check_matrix_items.category/color` + 마이그레이션·시드·backfill,
  Frontend: `rowColors.ts` 프리셋 + 항목 폼 색 피커 + 매트릭스 DnD.

### Fixed
- **점검 매트릭스 대시보드 audit (디버그·UI)**:
  - 셀 동기 실행이 axios 기본 30초에 잘려 느린 점검(pod_to_pod·핵심 번들)이 성공하고도
    실패로 보이던 문제 — 셀 실행만 300초로 확대(백엔드 태스크 한도 280초에 정합).
  - 워커가 죽으면 수행이 "대기열/실행 중"에 영원히 갇히던 문제 — 매분 디스패처가 30분
    초과 수행을 실패로 마감하는 고아 수행 스위퍼 추가.
  - 일괄 실행 완료 후에도 3초 폴링이 계속되고 매트릭스 셀은 최대 60초 늦게 갱신되던 문제 —
    배치 종료 감지 시 폴링 중단 + 그리드 즉시 1회 갱신.
  - UI 규칙 위반 수정: `text-red-500`(고정 팔레트) → 상태 토큰, 버튼/입력 라운딩을
    디자인 시스템 규격(`rounded-xl`)으로 정리, 아이콘 전용 버튼(수정/삭제/설정)에
    `aria-label` 보강.
- **점검 매트릭스 수동 실행 500 (심각)**: 셀/클러스터/항목 실행과 수동 입력이 전부
  `AttributeError: 'User' object has no attribute 'full_name'` 으로 실패했다 — 실행자
  표시명 해석이 User 모델에 없는 `full_name` 을 참조. `display_name or username` 으로
  수정하고 회귀 테스트 추가.
- **실행 버튼 발견성**: 행의 전 클러스터 실행 ▶ 가 hover 에서만 보여 "버튼이 없다"고
  오인됐다 — 항상 노출로 변경. 행마다 실행 방식 배지(핵심/Deep/Addon/수동)를 붙이고,
  수동 입력 항목의 셀 상세에는 실행 버튼이 없는 이유(자동 실행 없음)와 자동 점검으로
  바꾸는 방법을 안내한다.
- **문서**: `docs/CHECK_MATRIX_GUIDE.md` 에 DB 구조(Schema Audit) 섹션 추가 —
  테이블 5종 관계도(ER)·인덱스/제약·enum 확장 절차·runs 테이블 용량 특성·이중 기록.
- **Deep check 실행 500 (심각)**: 매트릭스에서 deep check 를 실행하면 전부
  `null value in column "daily_check_log_id" violates not-null constraint` 로 실패했다.
  일일점검 회차 없이 도는 단독 실행(매트릭스 셀/"지금 점검")은 이 컬럼이 NULL 인데,
  초기 스키마의 NOT NULL 이 구버전 DB 에 남아 있었고 `create_all` 은 기존 컬럼 제약을
  바꾸지 않는다. 부팅 마이그레이션에 `DROP NOT NULL` 추가(재시작만으로 복구) + 회귀 테스트.
- **etcd 가 데몬(systemd)인 환경 지원**: `etcd_defrag` 점검이 `kube-system` 의 etcd 파드만
  찾아서, etcd 가 master 노드 systemd 유닛으로 뜨고 env 가 `/etc/etcd.env` 인 환경에서는
  항상 "etcd pod 를 찾지 못했습니다"로 끝났다. 실행 경로를 파라미터
  `source`(`auto`/`pod`/`snapshot`)로 노출하고, 데몬 환경은 `버전/설정 관리(/versions)`
  화면이 SSH 로 수집해 둔 `etcdctl_config` 스냅샷을 읽어 단편화율을 판정한다(`auto` 는
  파드 → 스냅샷 폴백, 스냅샷이 `snapshot_max_age_hours` 보다 낡으면 대기 처리).
  체커가 직접 SSH 하지 않으므로 자격증명이 저장되지 않는다.

- **스키마 드리프트로 인한 반복 500 (근본 대응)**: `daily_check_logs.ai_status`,
  `deep_check_results.status/.message`, `deep_check_results.daily_check_log_id` 의 레거시
  NOT NULL 처럼, 모델과 실제 DB 가 어긋나 **특정 기능에서만 500** 이 나는 문제가 반복됐다.
  Alembic 없이 `create_all` 로 운영하는 구조상 이미 존재하는 테이블의 컬럼·제약이 자동으로
  갱신되지 않기 때문이다. 한 컬럼씩 사후에 쫓아가는 대신 전체를 기계적으로 비교·복구한다:
  - 부팅 안전망에 `_relax_not_null_drift` 추가 — 모델이 nullable 인데 DB 에 NOT NULL 이 남은
    컬럼을 자동 완화(기존 `_sync_missing_model_columns` 의 누락 컬럼 보강과 짝).
  - Settings ▸ **스키마 점검** 탭 신설 — 드리프트(테이블/컬럼 누락, 레거시 NOT NULL)를 표로
    보여주고 **안전한 것만**(컬럼 추가는 항상 nullable, NOT NULL 해제) 복구한다. 컬럼 삭제·타입
    변경은 하지 않으며, `실행 계획 보기`로 실행될 SQL 을 먼저 확인할 수 있다.
    Backend: `GET /api/v1/schema-health`, `POST /api/v1/schema-health/repair`(admin).

### Changed
- **UI-First 원칙을 프로젝트 규약으로 명문화** (`CLAUDE.md` §UI-First 원칙): 환경마다
  달라지는 값(네임스페이스·라벨·경로·엔드포인트·실행 경로)은 코드에 하드코딩하지 않고
  `param_fields`/`threshold_fields`(또는 `Addon.config`)로 노출해 **운영자가 파이썬 파일을
  고치지 않고 화면에서 확인·수정**할 수 있어야 한다. 자격증명은 params 에 저장 금지(런북·
  실행 로그 노출) — 수집 화면이 남긴 스냅샷을 읽는 구조를 쓴다. `add-deep-checker` 스킬과
  `docs/CHECK_MATRIX_GUIDE.md` §환경 차이 대응에 절차 반영.

## [1.16.0] - 2026-07-28

### Added
- **Jira+Confluence SSO 통합 로그인 (K8s 파드 내, 브라우저 불필요)**: 관리자가 설정 ▸ 연동에
  Confluence Base URL 을 등록하면, SSO 자동 로그인(ID/PW 폼)이 **한 번의 IdP 로그인으로 Jira 와
  Confluence 세션을 동시에 캡처**해 저장한다. Confluence 연결 테스트 버튼과 세션 상태 배지도
  추가. Backend: `jira_sso_http.sso_login_products()`(다중 제품 SSO 체인, Chromium/Playwright
  불필요), 신규 `services/confluence_service.py`(fail-safe REST 클라이언트 — user/current·CQL
  검색·페이지 조회), `POST /jira/confluence/test`·`GET /jira/confluence/search`,
  `user_jira_credentials.confluence_cookie_encrypted`(암호화 저장·백업 마스킹 등록).
- **Jira/Confluence 세션 만료 시 자동 재로그인**: "로그인 정보 저장" 옵트인 사용자는 API 호출
  중 세션 만료(401)가 감지되면 저장된 SSO 로그인 정보로 **자동 재로그인 후 재시도**된다 —
  최초 1회 로그인 후에는 세션이 끊겨도 연결 테스트/가져오기/push 가 무중단으로 이어진다.
- **SSO 진단** (`POST /jira/sso/diagnose`): 로그인이 실패할 때 **백엔드 파드가 실제로 보는
  로그인 페이지**(최종 URL·HTTP 상태·폼/password 입력 개수·JS·meta 리다이렉트 대상·
  WWW-Authenticate)를 표로 보여준다. 폐쇄망 IdP 는 외부에서 열어볼 수 없어 원인 추정이
  어렵던 문제를 해결한다. 설정 ▸ 연동에 "SSO 진단" 버튼 추가.
- **IdP 로그인 URL 직접 지정** (공통 설정): 자동 탐색이 실패하는 SSO 구성을 위해 브라우저에서
  확인한 IdP 로그인 페이지 주소(예: `https://login.example.com/sso/am/jira/login.jsp`)를
  지정하면 SSO 로그인이 그 주소부터 진입한다.

### Fixed
- **SSO 자동 로그인이 "로그인 폼을 찾지 못했습니다"로 실패하던 문제**: 기존 구현은 Jira
  루트(`/`) 한 곳만 확인해, ① 익명 접근이 열려 루트가 대시보드를 주는 배포 ② IdP 중계가
  HTTP 302 가 아니라 `<meta refresh>`/`location.href` 같은 **클라이언트 리다이렉트**로
  이뤄지는 배포(사내 SSO 게이트웨이 hook)에서 IdP 로그인 페이지에 도달하지 못했다. 이제
  **여러 진입 경로**(루트·로그인 페이지·보호 자원)를 시도하고 **JS/meta 리다이렉트를
  추적**하며, IdP 에서 먼저 로그인하는 구성(OpenAM/SiteMinder 류)을 위해 로그인 후 제품
  재진입으로 토큰 교환까지 마친다. 폼 탐색이 모두 실패하면 **Jira REST 세션 로그인**
  (`/rest/auth/1/session`)과 **제품 자체 로그인 폼** POST 로 폴백한다. 비밀번호 오답은
  즉시 중단해 AD 계정 잠금을 방지한다. `<button type=submit>` 폼과 `Accept: text/html`
  요청 헤더도 함께 보완.
- **OpenAM 계열 SSO 에서 올바른 계정인데 "비밀번호가 올바르지 않습니다"로 실패하던 문제**:
  로그인 폼에 `encoded=true` hidden 필드가 있으면 브라우저 스크립트가 계정/비밀번호를
  **base64 로 인코딩해 제출**한다. 평문으로 보내면 IdP 가 로그인 폼을 다시 표시해 오답과
  구분되지 않았다. 이제 해당 폼은 자동으로 base64 인코딩해 제출한다. 함께 보완: 폼 제출 시
  `Referer`/`Origin` 헤더 전송(CSRF 방어로 흐름이 되감기던 배포 대응), `IDToken1` 을 계정
  필드로 인식, **다단계 로그인**(계정 화면 → 비밀번호 화면)을 폼 재표시로 오판하지 않도록
  폼 필드 구성 비교로 구분.
- **로그인 실패 사유가 항상 "아이디 또는 비밀번호가 올바르지 않습니다"로 뭉개지던 문제**:
  이제 IdP 가 화면에 표시한 오류 문구를 그대로 전달하고, 오류 문구가 없으면 "같은 로그인
  폼이 다시 표시됨 — 자격 오류이거나 추가 인증 단계 요구"로 구분해 안내한다. SSO 진단에도
  폼의 hidden 필드 목록을 노출해 `encoded=true` 같은 단서를 확인할 수 있다.
- **수동 세션 쿠키 등록 시 값만 붙여넣으면 인증되지 않던 문제**: `JSESSIONID=<값>` 이 아니라
  값만 넣으면 `Cookie` 헤더에 이름이 없어 서버가 익명으로 취급해 401 이 됐다. 이제 이름이
  없는 입력은 `JSESSIONID=` 를 자동으로 붙이고, 앞에 붙은 `Cookie:` 접두어도 제거한다.
  입력 안내 문구에도 형식 경고를 추가.

## [1.15.1] - 2026-07-28

### Added
- **화면별 노출 관리 (Settings → 접근 제어)**: admin 이 각 화면을 일반 사용자(operator·viewer)에게
  열지 말지 체크 하나로 결정한다. 기본값은 열림. 비활성화하면 **사이드바 메뉴 숨김 + Your Island
  화면추가 목록 제외 + 이미 담긴 Island 패널 접근 차단 + 직접 URL 접근 차단**이 동시에 적용된다
  (admin 은 항상 예외). 목록 UI는 Your Island 화면추가 피커와 그룹·검색 렌더링을 공유하는
  `ScreenCatalogList` 공용 컴포넌트를 재사용했다.
  Backend: 기존 `feature_access`(`/ui-settings/feature-access`)에 `enabled` 필드를 추가하고,
  키를 라우트 경로로 통일(레거시 `wbs` 키는 `/wbs` 로 자동 승격).
  Frontend: `canAccessFeature` 가 모든 라우트 경로에 범용 적용되도록 일반화(기존엔 `/wbs` 하나만
  하드코딩)했고, 전 라우트에 적용되는 `RouteAccessGate`(`App.tsx`)를 새로 추가해 메뉴에서 숨긴
  화면을 주소로 직접 열어도 막히게 했다(기존엔 WBS 만 라우트 가드가 있었다).

### Changed
- WBS(`/wbs`)의 전용 라우트 가드(`RequireFeature`)를 제거하고 위 범용 `RouteAccessGate` 로
  대체 — 동작은 동일하되 화면별 특수 처리가 사라졌다. Settings "접근 제어" 탭에는 기존 세부
  역할/사용자 제한(WBS 전용) 위에 새 "화면별 노출" 섹션이 추가돼, 하나의 저장 버튼으로 두
  설정을 함께 관리한다.

### Changed
- **Your Island 진입점 재배치**: 사이드바 최상단(로고 바로 아래)에 있던 버튼을 **푸터 개인 존**
  (테마 아래, 사용자 아이콘 위)으로 옮겼다. 개인 커스터마이즈 기능이 조직 공용 그룹 레일과
  같은 줄기로 읽히던 문제를 없애고, 사용자 메뉴·VOC·릴리즈 노트와 같은 성격끼리 묶었다.
  푸터는 발견성이 낮으므로 **홈 상단 KPI 필 그룹 맨 앞("내 할일" 바로 왼쪽)에 진입 필**을
  추가해 보완한다(마지막에 보던 아일랜드로 이동, 없으면 "만들기"). 아이콘은 `Sparkles` →
  `Palmtree` — 기본 테마의 테마 토글 아이콘이 `Sparkles` 라 푸터에서 나란히 놓이면
  구분되지 않았다.

### Added
- **Your Island 편집 기능 보강**: 관리 패널에서 **아일랜드 순서를 드래그로 변경**할 수 있고
  (1.15.0 에서 API 만 있고 UI 가 없던 부분), **설명(description)** 을 입력할 수 있다.
  탭·레일 항목의 연필 아이콘으로 **패널별 표시 이름과 아이콘을 개별 지정**할 수 있으며,
  비우면 사이드바 기본값으로 되돌아간다. 사이드바 "Your Island" flyout 에 **팀 공유 아일랜드
  섹션**이 추가되어 관리 패널을 열지 않고도 바로 이동할 수 있다.

### Fixed
- **아일랜드에서 튕겨나가던 클러스터 선택형 화면 (심각)**: 운영 점검 / K8S 상세 관리 /
  K8S 자원 관리 / 파드 로그를 아일랜드 패널로 열면, 이 화면들이 마운트 직후
  `/ops-checks/:clusterId` 같은 자기 라우트로 `navigate` 하면서 **앱 전체가 아일랜드 밖으로
  빠져나가** 패널이 열리지 않았다. 클러스터가 1개 이상 등록된 환경에서만 재현되던 버그.
  이제 `IslandEmbedContext` 로 임베드 여부를 알려주고, 공통 훅
  `useClusterRouteParam(basePath, clusters)` 이 임베드 상태에서는 URL 대신 로컬 state 로
  클러스터를 고른다 — 일반 라우트 동작은 그대로다.
- **패널 상한(20개) 안내**: 21개째 추가 시 서버가 422 로 거절하고 프론트는 이유 없는 "패널 저장
  실패" 토스트만 띄우던 문제. 이제 상한에 도달하면 피커 상단에 안내가 뜨고 "화면 추가" 버튼이
  비활성화된다. 상한값은 `panelRegistry.MAX_PANELS` 로 프론트에도 명시했다.

### Changed
- **island 라우터 테스트 추가** (`backend/tests/test_island.py`, 21 케이스): 소유자 외 수정·삭제
  403, 비공개 아일랜드 404, 공유 아일랜드 복제 시 소유권 이전 및 공유 해제, `_normalize_panels()`
  의 깨진 입력 방어, reorder 가 남의 아일랜드를 건드리지 않음을 회귀 검사한다.

## [1.15.0] - 2026-07-27

### Added
- **Your Island — 사용자 커스텀 화면 (`/island`)**: 자주 쓰는 PEP 화면을 하나에 모아
  **탭 또는 좌측 아이콘 레일**로 즉시 전환하는 개인 화면. 패널은 새 위젯이 아니라 **기존 페이지를
  그대로 임베드**하므로 담은 화면의 기능이 원본과 동일하다. 아일랜드를 여러 개 만들고 팀에
  읽기 전용으로 공유하거나 남의 아일랜드를 복제할 수 있다. 진입은 사이드바 최상단 "Your Island"
  버튼(아일랜드가 여러 개면 flyout 으로 선택).
  Backend: `islands` 테이블 + `island.py` 라우터(소유자만 쓰기, 공유는 읽기·복제만),
  패널 배열은 읽기·쓰기 양쪽에서 방어적 정규화.
  Frontend: `IslandPage` + `components/island/`(`panelRegistry.ts` 가 임베드 가능 화면 등록부,
  `/k9s`·admin 전용 화면은 denylist), `.island-embed` CSS 스코프가 페이지의 전체화면 셸을
  무력화해 페이지 파일 수정 없이 임베드된다. 패널 카탈로그는 사이드바와 같은 소스
  (`useNavCatalog`)를 써서 관리자가 바꾼 메뉴명·숨긴 기능이 그대로 반영된다.

### Fixed
- **Batch Job 슬라이드오버 빌드 실패**: `BatchJobSlideOver.tsx` 에 병합 사고로 남아 있던 중복
  import 2줄을 제거. `tsc --noEmit` / `npm run build` 가 레포 전체에서 실패하던 문제를 해결한다.
- **클러스터 정보 수정 — 미저장 변경 보호 · 저장 알림 · 탭 링크 (D-037·D-038)**: 22개 필드짜리
  장문 폼에서 입력 중 실수로 나가면 경고 없이 전부 사라지던 것을 막았다. 변경이 있는 상태로
  **취소·뒤로가기를 누르면 확인 창**이 뜨고, 새로고침·탭 닫기는 브라우저 경고로 막는다(앱 내
  사이드바 이동은 라우터 구조상 아직 차단되지 않는다). 저장에 성공하면 **알림 토스트**로 반영
  사실을 알린다. 아울러 활성 탭이 주소(`?tab=`)에 남아 **새로고침·공유·저장 실패 후에도 보던
  탭이 유지**된다(탭 전환은 히스토리에 쌓이지 않아 뒤로가기가 탭을 되짚지 않는다).

### Changed
- **클러스터 정보 수정 화면 정비 — 테마 정합·표준 컴포넌트·키보드 접근성 (D-034·D-035·D-036)**:
  N/W CIDR 탭의 세 네트워크 도메인(INTERNAL_IP·Pod·Service)과 Prometheus 섹션이 쓰던 고정
  팔레트(sky/emerald/violet/cyan)를 **테마별 categorical 토큰**으로 바꿔, 라이트·기본 테마에서
  섹션 라벨 대비가 떨어지던 문제를 해소했다(다크 전용 톤 사용분 포함). 손수 만든 카드 컨테이너를
  공용 `MacCard` 로, 취소/저장/재시도 버튼을 공용 `Button` 으로 교체하고 입력 모서리를 앱 표준으로
  맞춰 다른 화면과의 시각 차이를 없앴다. 3개 탭에는 표준 탭 접근성(스크린리더 인식, **←/→·Home/End
  키 이동**)을 적용했다.

### Fixed
- **클러스터 정보 수정 — 입력값을 지워서 저장할 수 없던 문제 (D-031)**: 클러스터 정보 수정
  화면에서 이미 입력된 CIDR·NIC·호스트명·설명 등을 비우고 저장해도, 화면만 비워질 뿐 실제로는
  이전 값이 그대로 남아 있던 문제를 수정했다. 빈 입력을 서버에 보내지 않아(`undefined` 직렬화
  누락) 백엔드가 "변경 없음"으로 처리하던 것이 원인으로, 이제 빈 입력을 `null` 로 전송해
  **값 해제가 정상 반영**된다(24개 필드). 잘못 입력한 네트워크 정보를 되돌릴 수 있다.
- **클러스터 정보 수정 — 로딩 중 입력이 사라지고 저장이 먹통이던 문제 (D-032)**: 클러스터 목록이
  도착하기 전에 빈 폼이 그대로 표시돼, 그 상태에서 입력하면 목록 수신 시 입력값이 서버값으로
  덮어써지고 저장 버튼은 아무 반응이 없던 문제를 수정했다(딥링크·느린 응답 시 재현). 이제
  데이터가 확정되기 전에는 **폼 대신 skeleton** 을 표시하고, 목록 조회에 실패하면 빈 폼 대신
  **오류 안내와 "다시 시도"** 버튼을 보여 준다.
- **클러스터 정보 수정 — 다른 클러스터의 값이 표시될 수 있던 문제 (D-039)**: 주소를 직접 바꾸거나
  브라우저 앞/뒤로 이동해 **다른 클러스터의 수정 화면으로 바로 넘어가면**, 폼이 이전 클러스터의
  값을 그대로 보여 주고 그 상태로 저장할 수 있던 문제를 수정했다. 이제 클러스터가 바뀌면 폼이
  새로 채워진다(편집 중 자동 갱신에 입력이 덮어써지지 않는 기존 동작은 그대로 유지).
- **클러스터 정보 수정 — 저장 실패 사유가 보이지 않던 문제 (D-033)**: 저장 실패 시 실제 서버
  오류를 버리고 "저장에 실패했습니다"라는 고정 문구만 보여 주던 것을 **실제 오류 메시지 노출**로
  바꾸고, CIDR·IPv4·MAC·AS Number **입력 형식 검증(15개 필드)** 을 추가했다. 형식이 틀린 필드는
  테두리 강조와 함께 사유가 바로 아래 표시되고, 다른 탭에 오류가 있으면 **해당 탭으로 자동
  전환**된다. 검증 규칙은 클러스터 관리 화면의 CIDR 겹침 검사와 같은 형식이라, 통과한 값은
  CIDR 계산기에서도 정상 인식된다.

### Fixed
- **Apple Silicon Vagrant 테스트 클러스터 — Mac 절전 후 복구 불능 문제**: Mac 이 절전에 들어가면
  VirtualBox 가 VM 을 `HostSuspend` 로 일시정지하는데 Apple Silicon 빌드는 resume 이
  `VM is paused due to host power management` 로 실패하고, 그 VM 을 붙잡은 VBoxSVC 가 교착에
  빠져 이후 `vagrant`/`VBoxManage` 명령이 전부 무한 대기했다(→ `192.168.10.100:6443` 도달 불가로
  PEP 클러스터 등록이 `pending` 에서 멈춤). `vagrant/up.sh` 에 자가진단·복구 단계(`vbox_doctor`)를
  추가해 교착된 VBoxSVC/클라이언트를 정리하고 `paused`/`aborted`/`saved` VM 을 poweroff 로
  내린 뒤 다시 부팅하도록 했다. macOS 에 없는 `timeout(1)` 대체 래퍼(`vbox_t`)로 진단 단계가
  스스로 멈추지 않게 했고, VM 잔존 폴더 정리 경로에 실제 그룹 경로(`VirtualBox VMs/Cilium-Lab/<vm>`)를
  추가했다.
- **Vagrant 워커 노드가 NAT IP(10.0.2.15)로 등록되던 문제**: `k8s-w.sh` 가 kubelet NodeIP 를
  고정하지 않아 워커가 default route 인 NAT eth0 주소로 노드 등록됐고, VirtualBox NAT 는 모든 VM 에
  같은 `10.0.2.15` 를 주므로 워커들의 InternalIP 가 중복됐다(→ `kubectl logs/exec` 오작동, Cilium
  native routing 의 `autoDirectNodeRoutes` 노드간 경로 실패, PEP 노드 메트릭 중복). `k8s-w.sh` /
  `k8s-ctr.sh` 가 host-only(eth1) 주소로 `--node-ip` 을 고정하도록 수정.
- **문서**: `vagrant/README.md` 에 "1분 진단" 3줄 + 증상별 트러블슈팅 표 + 절전 후 수동 복구 /
  NodeIP 수동 교정 절차를 추가하고, `docs/MAC_LOCAL_TEST_GUIDE.md` 트러블슈팅 표에 절전·NodeIP
  관련 행 5개를 보강했다.

## [1.14.0] - 2026-07-24

### Changed
- **Settings "관리 서비스" 탭 통합 (D-030 ③)**: 최상위 "서비스"(PEP 서비스) 탭을 없애고,
  서비스 카탈로그 편집기(`ServiceCatalogManager`, 업무/이슈 태그·통합지식 사이드바 출처)를
  "관리 서비스" 탭 안의 서브탭으로 옮김. 이제 "관리 서비스" 탭은 **서비스 타입**(헬스체크
  대상 LakeServiceType 카탈로그)과 **서비스 카탈로그**(ui_settings.serviceCatalog) 두 서브탭으로
  구성된다. 레거시 `?tab=service` 딥링크는 관리 서비스 탭으로 리다이렉트.

### Fixed
- **접근성·반응형 잔여분 마무리 (D-015·D-023·D-025·D-028)**: 점검 이력 히트맵에 색+라벨을
  병기한 상시 범례를 추가해 색맹·스크린리더 사용자도 상태를 판별할 수 있게 하고(D-015),
  K8s 상세관리 리소스 상세 드로어에 Escape·포커스 트랩·`role=dialog` 를 적용(D-023),
  K8s 자원관리 노드 카드 그리드를 `minmax(min(220px,100%),1fr)`+가로 스크롤로 좁은 폭에서도
  짓눌리지 않게 하고(D-025), 자원관리의 hover 전용 설명 툴팁(통계/배치 가능 노드)을
  `<button>`+`group-focus-within` 으로 바꿔 키보드·터치에서도 열리도록 접근화했다(D-028).
- **로딩 skeleton 구조화 (D-017)**: 플랫폼 상태 매트릭스의 "불러오는 중…" 텍스트를 실제
  매트릭스(항목 라벨 + 클러스터 셀)를 흉내낸 skeleton 으로, 업무 보드 칸반 로딩을 실제 5개
  컬럼(헤더+카드 스택) 구조 skeleton 으로 교체하고, 전체 헬스 히어로 skeleton 의 `rounded-2xl`
  을 카드와 같은 `rounded-md` 토큰으로 맞춰 로드 전환 시 레이아웃 시프트를 줄였다.
- **반응형·접근성 잔여분 (D-019)**: 홈 업무 모드에서 xl 미만일 때 패널이 짓눌려 발생하던
  이중 스크롤을, 높이 채움을 xl 이상에서만 적용하고 그 미만에서는 패널에 최소 높이를 주어
  바깥 컨테이너 하나만 스크롤하도록 정리했다. 운영점검 콘솔 목록 테이블을 `overflow-x-auto`
  로 감싸 좁은 폭에서 가로 스크롤되게 하고, WIP 한도 초과 배지의 ⚠ 이모지를 `AlertTriangle`
  아이콘(aria-label)으로 교체했다(칸반 WIP 배지의 고정 팔레트도 status 토큰으로 전환).
- **K8s 상세관리·일일점검 리뷰 로딩 skeleton (D-027)**: "불러오는 중…" 텍스트 로더를 실제
  콘텐츠 구조를 흉내낸 skeleton 으로 교체 — K8s 상세관리의 리소스/노드/파드/Helm/CRD 패널은
  헤더 그리드 아래 행 skeleton, 개요 패널은 3-스탯 카드 skeleton, 일일점검 리뷰의 AI 리뷰
  섹션은 텍스트 라인 skeleton 으로 바꿔 로드 전환 시 레이아웃 점프를 줄였다.
- **모달 접근성 전면 확산 (D-026)**: 앱 전역의 폼/다이얼로그형 전용 모달 20종에 공용
  `useModalA11y`(Escape 닫기·포커스 트랩·초점 이동/복원)를 적용하고 `role="dialog"`·`aria-modal`
  ·`aria-labelledby`(또는 aria-label)를 부여했다 — LAKE/서비스 등록, 프로젝트·스프린트·미완료
  이월, 사용자 생성·비밀번호 재설정, 인프라 노드 폼·삭제확인, 클러스터·관리서버 설정, 노드
  스펙 Host Facts, 마인드맵 노드 편집, 서비스 타입·카테고리 관리, 배치잡 위저드·슬라이드오버,
  클러스터 diff·이미지 배포·플레이북 로그, 그리고 공용 우측 슬라이드 패널(SidePane)까지. 기존의
  수동 Escape 리스너는 훅으로 통합해 중복을 제거했고, 남은 `fixed inset-0` 사용처는 모두
  드롭다운/팝오버·터미널·Dialog 프리미티브로 모달이 아니어서 포커스 트랩 대상에서 제외했다.

## [1.13.0] - 2026-07-24

### Added
- **K8s Job 정리 배치잡 (`k8s_job_cleanup`)**: 완료(Complete)/실패(Failed) 상태로 남아 리소스만 차지하는 K8s Job 을 정리하는 새 배치잡 타입. SSH 없이 클러스터에 등록된 kubeconfig 로 백엔드/워커에서 kubectl 을 직접 실행하는 **클러스터 스코프(non-SSH) 실행 모델**을 배치잡 프레임워크에 도입(`BatchJobExecutor.requires_ssh`) — 이 타입은 호스트/SSH 자격증명 없이 등록·cron 스케줄·일괄 실행이 모두 가능하다. dry_run 기본 활성(삭제 대상만 미리 확인), 실행 중(active) Job 보호, 종료 후 경과시간(`older_than_hours`)·네임스페이스 제외·라벨 셀렉터 필터 지원. Backend: `services/batch_jobs/k8s_job_cleanup.py` + 프레임워크/라우터/디스패처 non-SSH 분기. Frontend: 잡 등록 위저드·실행 폼·편집 폼이 non-SSH 타입에서 호스트/자격증명 입력을 자동 생략.
- **Batch Jobs — 클러스터 단위 그룹 뷰**: "전체" 모드에서 flat 테이블 대신 잡이 등록된 클러스터별 collapsible 섹션(클러스터명·등급·잡 통계 헤더 + 개별 테이블 + 미등록 타입 칩)으로 표시 — 클러스터가 늘어나도 어디에 무엇이 등록됐는지 한눈에 파악 가능. Frontend: `BatchJobClusterGroup` 신설.
- **Batch Jobs — mc 대시보드 스타일 로그 상세 카드**: 잡 상세 패널에 "최근 실행 로그"를 mc 클라이언트 콘솔과 동일한 형태(상태/트리거/실행자/호스트/exit/소요시간 sticky 헤더 + 실행 명령 + `ExecOutputTabs`)로 항상 노출 — 실행 이력을 펼치지 않아도 방금 실행이 어떻게 됐는지 바로 확인 가능. 실행 폼 결과와 실행 이력 상세도 같은 컴포넌트(`BatchJobLogDetail`)로 통일해 stdout/stderr 를 stack 하지 않고 탭으로 전환(CLAUDE.md 콘솔 표준 패턴 준수).
- **Batch Jobs — admin 실행 추적성**: "방금 실행이 정확히 어떤 방법으로 이뤄졌는지" 확인 불가능하던 문제를 해소 — `BatchJobRun` 에 실행자 스냅샷(`triggered_by_username`, 수동/일괄만 채워짐)과 그 실행에 실제로 사용된 merge 후 파라미터 스냅샷(`params_snapshot` — 예: k8s_job_cleanup 의 dry_run 여부)을 추가해 로그 상세 카드에서 확인 가능. 등록/수정/삭제/수동 실행/일괄 실행을 감사 로그(`audit_logs`, action=`batch_job.*`)에 기록해 Settings 의 감사 로그 조회(admin 전용)에서도 추적 가능.

### Changed
- **Batch Jobs 실행 이력 개선**: 슬라이드오버의 실행 이력이 15초 주기로 자동 갱신되어 스케줄/일괄(백그라운드) 실행 결과가 새로고침 없이 반영되고, 이력 항목에 실행 트리거 배지(수동/스케줄/일괄)가 표시된다. 일괄 실행은 이제 trigger="bulk" 로 구분 기록.

### Fixed
- **Batch Jobs 편집 폼에서 cron/설명/기본 호스트 해제 불가**: 값을 지우고 저장해도 빈 값이 "변경 없음"으로 직렬화되어 실제로는 해제되지 않던 문제 수정 — 빈 입력을 null 로 전송해 스케줄 해제(수동 전용 전환)가 정상 동작한다.
- **잡 등록 위저드의 cron 필수값 사전 검증 보강**: cron 을 설정했지만 기본 호스트가 비어 있으면 등록 시 백엔드 422 를 받고서야 알 수 있던 흐름을 마지막 단계에서 미리 차단·안내하고, "등록 후 추가하면 된다"는 실제 동작(등록 차단)과 모순된 자격증명 안내 문구를 바로잡음.

## [1.12.0] - 2026-07-24

### Added
- **서비스 아키텍처 자동 생성·현행화 (`/service-architecture`)**: Settings 에 등록된 서비스 모듈(cluster+namespace) 단위로 K8s 리소스를 자동 탐색해 **아키텍처 다이어그램과 서비스 플로우 도식을 영속 문서로 생성**하고, 수동 "동기화" 버튼 + Celery 주기 스케줄(cron 설정 가능)로 **현행화**한다. 사라진 리소스는 삭제 대신 stale(점선 ghost) 표시 + 드리프트(±변경) 배지로 보고하며, 수동 편집 — 외부 시스템 노드 추가, 노드 간 수동 연결(뷰/순서 지정), 노드별 주석, 드래그 배치(뷰별 영속 저장), 요약 직접 수정 — 은 현행화가 절대 덮어쓰지 않는다. LLM(Ollama) 이 연결돼 있으면 아키텍처 요약·컴포넌트 역할·플로우 스텝을 자동 서술(오프라인이어도 기능 전체 정상 동작). PNG/SVG 내보내기 지원. Backend: `architecture_docs` 라우터 + `architecture_doc_service`(기존 `collect_topology`/`build_traffic` 재사용, `TopologyAuditLog` 감사) + `service_arch_docs` 모델 3종 + Celery `arch-doc-sync-dispatcher`. Frontend: `ServiceArchitecturePage` + `components/serviceArch/` + `useArchDoc` 훅.

### Changed
- **업무 현황 화면 색상 디자인 토큰화(테마 정합)**: 홈 업무 위젯들이 쓰던 고정 팔레트(`text-red-500`·`bg-blue-500`·emerald/amber/slate/violet 등)를 semantic status(`--status-healthy/warning/critical/info/unknown`)·categorical chart(`--chart-N`) 토큰으로 교체 — light/dark/default 테마 전환 시 톤이 어긋나던 문제 해소(CLAUDE.md 디자인 규칙 준수). 대상: WorkCalendar·MemberTodayTodos·WorkAlarmBell·QuickAddTaskModal(우선순위/필수표시/경고) 및 DayScheduleBoard 담당자 아바타 팔레트. 담당자별 진행 현황의 '메모지' 종이 질감(warm paper)은 의도된 장식이라 유지.
- **당일 스케줄 — 완료 업무 유지(흐리게) & 지연 집계에서 backlog 제외**: 업무를 완료(done)하면 '당일 스케줄'에서 즉시 사라지던 것을, 완료일까지는 **흐림+취소선**으로 남겨 하루 회고가 가능하게 변경. 아울러 '담당자별 오늘 요약'의 **지연(overdue)** 집계에서 backlog('언젠가 할 일', 아직 착수 약정 아님)를 제외해 지연 뱃지 인플레이션을 줄였다(Backend `today/summary` + Frontend 공통 카드 동일 규칙).

### Fixed
- **'내 할일' KPI 와 오늘 할일 페이지 숫자 불일치 + 날짜 정합**: 홈 '내 할일' KPI 와 `/todo-today` 가 서로 다른 정의로 집계해 숫자가 어긋나던 문제 수정 — 공용 셀렉터(`lib/workItems.ts` 의 `isMyDueTodo`/`isAssignedTo`/`itemDateKey`)로 "내 담당 or 공통 + 미완료 + 시작일 오늘 이하" 정의를 일원화. 그 과정에서 `/todo-today` 의 날짜 버킷도 `.slice(0,10)`(UTC 앞자리) → KST 변환으로 교정(이른 아침 업무가 전날 버킷으로 새던 문제 해소), '오늘' 기준도 자정 자동 갱신(`useToday`).
- **주간 타임라인 막대 텍스트 가독성**: 막대 투명도를 낮추거나(라이트 테마) 상태색이 밝을 때 흰색 라벨이 배경에 묻히던 문제 완화 — 사용자가 고른 텍스트 색은 그대로 두고, 밝기에 따라 반대 색 그림자를 넣어 대비를 보강.
- **업무 현황(홈) '오늘' 상시 갱신 + 잔여 표기 버그**: 홈을 상시 띄워두면 마운트 시각에 '오늘' 이 고정돼 자정 이후 KPI·오늘 하이라이트·지연 판정·당일 스케줄 now 라인이 어긋나던 문제 수정 — 공용 `useToday()` 훅(자정 감지 자동 갱신)으로 HomePage·주간 타임라인·월간 달력·담당자 탭·당일 스케줄의 '오늘' 기준을 통일하고, 당일 스케줄 now 라인은 30초 주기로 갱신. 아울러 주간 타임라인에서 **같은 날 마일스톤이 여러 건이면 서로 겹쳐 그려지던 문제**를 요일 컬럼 안에 세로로 쌓도록 수정, 당일 스케줄 담당자 순환(◀▶)이 목록 밖 이름에서 첫 담당자를 건너뛰던 인덱스 버그도 수정.
- **업무 날짜 규약 KST 통일 (UTC 저장 + KST 표시)**: 정식 업무 폼(`WorkItemForm`)이 날짜/시간을 naive 로컬 문자열로 저장해, 리더가 UTC 로 간주하며 화면에 **+9시간 시프트**되던 문제와, 이른 아침(00:00~08:59 KST) 업무가 전날로 분류되던 문제를 근본 수정. 규약을 앱 canonical(UTC 저장 + KST 표시, QuickAdd·`utcnow` 자동 타임스탬프와 동일)로 일원화. Frontend: `WorkItemForm.toApiDatetime` 을 `toISOString()`(UTC) 직렬화로 변경, 공용 `toLocalDateKey()`(UTC→KST 날짜) 헬퍼로 홈 위젯의 `.slice(0,10)` 날짜 비교를 전부 교체(HomePage/WorkAlarmBell/WeeklyStatusTimeline/MemberTodayTodos). Backend: `today/summary` 의 '오늘' 경계를 KST 자정 기준(`_local_day_bounds_utc`)으로 계산. 기존 데이터 중 구 폼으로 저장된 항목은 편집 시 자동으로 UTC 로 정규화된다(대부분은 이미 정상).
- **업무 현황(홈) 위젯 데이터 100건 잘림 완화**: 홈 KPI·업무 알람 벨·당일 스케줄·주간/월간 뷰가 `GET /work-items` 기본 상한(100건, `started_at` 내림차순)을 그대로 받아, 업무가 100건을 넘으면 가장 오래된(=지연되기 쉬운) 건부터 조용히 잘려 미해결 이슈 KPI 과소집계·지연 알람 누락·과거 달/주 공백이 생기던 문제를 완화. Frontend: 홈 위젯 공용 `useHomeWorkItems()`(상한 500) 도입해 여러 위젯이 캐시를 공유하도록 통일(근본 해법인 화면별 기간 스코프 쿼리는 후속).
- **홈 KPI "미해결 이슈"/"다음 일정" 링크가 죽은 경로(`/items`)로 이동**: 존재하지 않는 라우트라 클릭 시 홈으로 되돌아오던 문제를 `/tasks-mgmt` 로 수정.
- **홈 "내 할일" KPI·업무 알람이 복수 담당자 업무를 누락**: 담당자 필드에 쉼표로 여러 명("A,B")이 들어간 업무를 정확 일치로만 판정해 KPI/알람에서 빠지던 문제 수정 — 공용 `assigneeNames()` 헬퍼로 분리 매칭. Frontend: `HomePage`, `WorkAlarmBell`, `DayScheduleBoard` 가 같은 헬퍼 사용.
- **정식 폼(PUT)으로 업무를 '완료'로 저장해도 완료일이 자동 세팅되지 않음**: `PATCH /status` 만 done 이동 시 `closed_at` 을 채워, 폼 수정으로 done 저장 시 `closed_at` 이 비어 미해결 이슈 KPI 에 완료 항목이 남거나 주간 막대가 무한 연장되던 문제 수정. 재오픈(done 이탈) 시에는 명시 입력이 없으면 완료일을 해제. Backend: `work_items.update_work_item`.
- **홈에서 업무 등록 후 담당자 탭 미갱신**: 업무 생성/수정/삭제/상태변경이 담당자·오늘 요약(`items/today`) 쿼리를 무효화하지 않아 최대 60초 지연되던 문제 수정. Frontend: 뮤테이션 성공 시 요약 쿼리도 함께 무효화.
- **홈 "다음 일정" KPI 부정확**: 지난 24시간 내 시작 업무까지 후보에 넣어 어제 업무가 "다음 일정"으로 표기되고, 회의/교육 유형 일정은 제외되던 문제 수정 — 미래 시작(작업/회의/교육/기타) 건만 대상으로 변경.
- **월간 달력(WorkCalendar) 표기 불일치**: 제목(`title`)을 무시하고 본문만 표기하던 것을 제목 우선으로 통일하고, 이슈를 작업과 다르게(UTC 앞자리) 버킷팅해 같은 날 등록분이 다른 칸에 놓이던 문제를 로컬 날짜 기준으로 일치시킴.

## [1.11.1] - 2026-07-23

### Added
- **콘솔 화면 stdout/stderr 탭 분리 (`ExecOutputTabs`)**: 노드 일괄 실행·mc 클라이언트·etcdctl 콘솔의 실행 결과에서 stdout 과 stderr 를 위아래로 쌓지 않고 **탭으로 전환**하도록 개선 — 세로 공간을 아끼고 스크롤을 줄인다. 탭 라벨에 **결과 유무 dot(초록=stdout/빨강=stderr)과 라인 수**가 표기되어 클릭 전에 어느 스트림에 내용이 있는지 보이고, 내용이 있는 쪽이 기본 활성 탭이 된다. Frontend: 공용 `ExecOutputTabs` 컴포넌트 신설 + 3개 화면 적용. Cilium BPF Trace 의 raw/직접명령 출력도 plain `<pre>` 에서 `LogViewer` 로 교체(Appearance·필터·복사 툴바 일괄 적용). 콘솔 화면 공통 규칙은 CLAUDE.md "콘솔 화면 표준 패턴" 섹션으로 명문화.

### Changed
- **터미널 Appearance 클러스터 운영등급 자동 적용 확대**: 선택 클러스터가 개발이면 개발 프로파일(기본 **Monokai**), 운영(prod/dr)이면 운영 프로파일이 로그 화면에 자동 적용되도록 개선. 기존에는 mc 클라이언트만 동작하던 것을 공용 훅(`useTerminalEnvSync`)으로 묶어 노드 일괄 실행(다중 선택은 하나라도 운영이면 운영)·etcdctl·Cilium BPF Trace·커널 파라미터에도 적용, 페이지 이탈 시 초기화. 신규 사용자 기본값도 개발=Monokai / 운영=기본(테마 색상)으로 변경(백엔드 `terminal_appearance` 기본값) — Settings → 터미널 Appearance 에서 프로파일별로 저장한 개인 설정이 있으면 그 값이 우선한다.
- **k9s 콘솔 — "연결" 터미널을 드래그 이동형 플로팅 창으로**: "연결" 로 생성되는 인라인 k9s 터미널이 페이지에 고정되지 않고, **헤더를 드래그해 원하는 위치로 옮기고 우하단 모서리로 크기를 조절할 수 있는 플로팅 창**으로 열린다("새 창으로 열기" 없이도 창 이동 가능). 페이지 본문에는 플로팅 창 사용 안내 카드가 남는다. Frontend: `K9sTerminal` 헤더 드래그 핸들(pointer capture) + CSS `resize`, `K9sPage` 세션 안내 카드.

### Fixed
- **k9s "새 창으로 열기" HTTP 접속에서 TypeError**: HTTP(NodePort 등 비보안 컨텍스트)로 접속하면 `crypto.randomUUID` 가 존재하지 않아 "새 창으로 열기" 가 `TypeError: randomUUID is not a function` 으로 실패하던 버그 수정 — 폴백(getRandomValues/Math.random) 있는 `generateUUID()` 를 사용하도록 변경. Frontend: `lib/k9sPopout.ts`.

## [1.11.0] - 2026-07-23

### Added
- **k9s 콘솔 — 별도 창(팝업) 열기**: k9s 콘솔(`/k9s`)에 "새 창으로 열기" 를 추가. 접속 폼의 버튼 또는 터미널 헤더의 pop-out 버튼으로 k9s 세션을 별도 브라우저 창(`/k9s/popup`, 사이드바/네비 없는 전체창)으로 띄워, 메인 화면에서는 다른 페이지로 전환하며 k9s 를 나란히 사용할 수 있다. 접속정보는 URL 이 아닌 `localStorage` 1회용 handoff(팝업이 읽는 즉시 삭제)로 넘긴다. Frontend: `K9sPopupPage` + `lib/k9sPopout.ts`, `K9sTerminal` 에 `onPopOut`/`fill` prop, `App.tsx` 에서 팝업 라우트를 `AppShell` 바깥으로 분기.
- **버그 픽스 로그 패널 (사이드바)**: 사이드바 하단 레일에 "버그 픽스 로그" 아이콘(벌레 아이콘)을 추가. 클릭하면 릴리즈 노트와 동일한 우측 SidePane 이 열리고, `CHANGELOG.md` 의 각 버전 `Fixed` 항목만 모아 버전·날짜별로 나열한다. "무슨 버그가 언제 고쳐졌는지"만 빠르게 훑는 용도. Frontend: `BugFixLogPanel`(release-notes API 재사용) + `Sidebar` 레일 아이콘/SidePane 배선.

### Changed
- **Cilium BPF Trace (`/cilium-trace`) 레이아웃 개편**: mc 클라이언트 콘솔처럼 3개 탭(BPF Inspector / Cilium Monitor / Hubble Flows) 모두 **좌(컨트롤 4) / 우(결과·로그 6)** 10컬럼 그리드로 배치. 조회 결과·스트림 로그 카드가 더 이상 컨트롤 아래로 흐르지 않고 항상 우측 같은 라인에 고정되며(실행 전엔 플레이스홀더), lg 이상에서 로그 영역 내부 스크롤 높이를 화면 높이에 맞춰 키워 세로 공간을 활용한다. Frontend: `CiliumTracePage` 탭 3곳 그리드 래핑 + Hubble 필터 그리드 반응형 조정.
- **노드 일괄 실행 (`/bulk-exec`) 레이아웃 개편**: mc 클라이언트 콘솔처럼 **[타겟 노드 | 명령 메뉴 | 실행 결과]** 를 한 로우(12컬럼 3:4:5 그리드)에 나란히 배치. 실행 결과가 더 이상 아래로 흐르지 않고 항상 우측 같은 자리에 고정되며(실행 전엔 플레이스홀더), 결과 패널 내부에서만 스크롤되어 세 컬럼이 한 화면 폭 안에 들어온다. 카드 padding·행 간격을 줄여 공간 효율을 높였다.

### Fixed
- **k9s 콘솔 — `e`(edit) 셸아웃 에디터 hang·커서 안 먹힘 수정**: k9s 의 `e`(edit)/`v`(view) 는 kubectl edit 처럼 `$KUBE_EDITOR`/`$EDITOR` 로 같은 터미널에 에디터를 셸아웃한다. (1) 에디터 변수가 없거나 서버에 에디터가 없어 **멈춘 것처럼** 보이던 문제 → 세션 시작 시 에디터 보장(운영자 지정 `KUBE_EDITOR`/`EDITOR` 존중, 없으면 종료법이 화면에 보이는 `nano` 우선·없으면 `vi`). (2) 에디터에서 **방향키/커서가 안 먹히던** 문제 → k9s 자체는 tcell 내장 terminfo 로 뜨지만 셸아웃 에디터는 시스템 terminfo(ncurses)를 쓰므로 서버에 `xterm-256color` terminfo 가 없으면(최소/폐쇄망 서버) 방향키 해석 실패. PTY·`TERM` 을 거의 모든 서버에 있는 **`xterm`** 으로 고정하고 k9s 색상은 `COLORTERM=truecolor` 로 유지. Backend: `k9s_ssh._build_k9s_command` prelude + `invoke_shell(term="xterm")`.
- **노드 이미지 배포 "성공했는데 실제 배포 안 됨" 수정 (K8s 1.34 / containerd)**: 배포(prepull) 시 대상 노드에서 pull 이 exit 0 이면 실제 적재 여부와 무관하게 "완료"로 표시되던 문제를 수정. 이제 pull 직후 **런타임에서 실제 존재를 검증**(crictl `inspecti` / nerdctl `image inspect` / ctr `images ls`)해 검증까지 통과해야 성공으로 보고한다. 기본 런타임도 K8s(containerd) 표준인 crictl 로 변경(ctr 폴백 시 namespace 불일치로 kubelet 에 안 보이는 문제 회피). 또한 비대화형 SSH 세션의 최소 PATH 로 `crictl`/`ctr`/`nerdctl` 를 못 찾던 문제를 **PATH 보강**(/usr/local/bin·RKE2/k3s 경로 등)으로 해소. 배포 성공 후 대상 클러스터 이미지 스냅샷을 무효화해 보유/미보유 배지를 갱신하고, K8s API `node.status.images` 는 kubelet 갱신 주기로 지연될 수 있음을 결과 화면에 안내. Backend: `node_images._build_pull_command` 재작성. Frontend: `ImageDistributeDialog` 캐시 무효화 + 안내.
- **로그 뷰어 Appearance(프로파일) 팝오버 잘림**: 로그 출력 툴바의 색상/글꼴(팔레트) 버튼을 누르면 드롭다운이 `LogViewer` 의 `overflow-hidden` 컨테이너(테이블 셀 등 좁은 곳)에 의해 잘려 보이던 버그 수정. Frontend: `LogThemeButton` 의 패널을 `createPortal` 로 `document.body` 에 fixed 앵커링(스크롤/리사이즈 추적)해 클리핑을 회피 — `SearchableSelect`(menuPortal)와 동일 패턴.

## [1.10.0] - 2026-07-21

### Added
- **k9s 콘솔 (`/k9s`)**: 클러스터 control-plane 서버에 내장된 `k9s` TUI 를 SSH 로 실행해 브라우저 웹 터미널로 그대로 스트리밍하는 화면 추가. 좌측 클러스터 사이드바에서 클러스터를 고르고 master 노드·SSH 자격증명(비밀번호/Private Key)을 입력하면 xterm.js 로 실제 k9s 를 조작할 수 있다. 네임스페이스 지정·읽기 전용(`--readonly`) 옵션 지원. Backend: 신규 WebSocket 라우터 `k9s_ssh`(paramiko PTY `invoke_shell` 브리지, admin/operator 만 허용, 세션 감사 로그, `PEP_K9S_SSH_ENABLED` 로 비활성화, 명령은 검증된 조각으로만 조립). Frontend: `K9sPage` + `K9sTerminal` 컴포넌트, `k8sStreamUrls.k9s`.

### Fixed
- **버전 필드 중복 해소**: 릴리스 병합 과정에서 `frontend/package.json` 과 `backend/app/main.py` 에 `version` 필드가 중복(1.9.0/1.8.2)으로 남아 백엔드가 `SyntaxError`(keyword argument repeated)로 기동 불가하던 문제 수정 — 최신 릴리스 값 1.9.0 으로 정리.
- **K8S 노드 이미지 배포 (다른 노드로 prepull)**: 노드 이미지 화면에서 특정 노드가 가진
  이미지를 골라, 아직 그 이미지가 없는 다른 노드로 배포하는 기능. `노드별(Table)` /
  `이미지별` 뷰의 각 이미지 행에 **배포** 버튼이 생기고, 대상 클러스터(출처와 동일 또는
  다른 클러스터)를 선택하면 노드 목록에 **보유/미보유** 배지가 표시되며 기본으로 미보유
  노드가 선택된다. 실행하면 대상 노드에 SSH 접속 후 컨테이너 런타임(crictl/nerdctl/ctr,
  auto 감지)으로 이미지를 레지스트리에서 pull 하고 노드별 결과(stdout/stderr/exit)를 표로
  보여준다. 대용량 tar 전송 없이 병렬로 동작한다(대상 노드가 레지스트리에 도달 가능해야 함).
  - Backend: `node_images` 라우터에 `POST /clusters/{id}/node-images/distribute` 추가 —
    이미지 참조 정규식 검증(shell 인젝션 차단) 후 `ssh_runner.run_bulk` 로 pull 명령
    일괄 실행, `require_operator` 권한 + 감사 로그(`node_image.distribute`). SSH 자격증명은
    요청에만 존재하고 저장되지 않는다.
  - Frontend: `ImageDistributeDialog`(대상 클러스터/노드 선택 · 보유 여부 배지 · 런타임/
    sudo/자격증명 · 결과 표), `nodeImagesApi.distribute`.

## [1.9.0] - 2026-07-21
1.8.2 이후 main 에 병합된 변경 (다음 릴리스 후보).

## [1.8.2] - 2026-07-21

### Added
- **전역 뒤로가기 버튼 (DESIGN.md D-029)**: 사이드바 로고 아래에 어느 화면에서나 이전
  화면으로 돌아가는 뒤로가기 버튼을 추가. 브라우저 히스토리 기반(`navigate(-1)`)으로
  동작하고, 딥링크로 바로 진입해 히스토리가 없을 땐 홈으로 이동하며, 홈 화면에선 숨겨진다.
  (그동안 앱이 사이드바 내비게이션만 있어 전역 뒤로가기 수단이 없던 문제 해소)
- **뒤로가기로 모달 닫기 (D-029 후속)**: `useModalA11y` 에 `historyClose` 옵션을 추가해
  브라우저/폰 뒤로가기 제스처가 열린 모달만 닫고 화면은 유지하도록 연동(운영 점검 상세,
  일일 점검 스냅샷 주기/추적 항목 모달). React Router 히스토리와 협조하는 방식이라 전역
  뒤로가기 버튼의 히스토리 추적과 충돌하지 않는다.
- **모달 접근성 일괄 개선 (D-029 확산)**: 전용 모달 32개(클러스터/애드온/메트릭 추가,
  노드 스펙·버전 수집, 업무 등록, 서비스·토폴로지·플레이북·Isilon 편집 등)에 공통
  접근성 훅을 적용해, 그동안 대다수 모달이 Escape 키로도 닫히지 않고 포커스가 배경으로
  새던 문제를 해소. 모든 모달이 Escape 로 닫히고 포커스가 모달 안에 갇히며(Tab 순환),
  `role="dialog"`/`aria-modal`/제목 라벨을 갖춰 스크린리더 지원이 개선됐다.

### Fixed
- **모달 접근성 공통화 (DESIGN.md R-4 D-026)**: 재사용 훅 `useModalA11y`(Escape 닫기·포커스
  트랩·열릴 때 초점 이동·닫힐 때 복원)를 신설하고, 앱 전역 확인 다이얼로그(`ConfirmDialog`)와
  운영 점검 상세·일일 점검(스냅샷 주기/추적 항목) 모달에 적용 — 키보드로 모달을 닫을 수 없고
  배경으로 포커스가 새어나가던 문제를 해소하고 `role="dialog"`/`aria-modal`/`aria-labelledby`
  를 부여. 남은 자체 모달은 이 훅으로 점진 확산 예정.

### Changed
- **Settings 탭 "LAKE 타입" → "관리 서비스" 개칭**: "LAKE" 는 PEP 서비스 전반에 일반적인
  용어가 아니라 특정 활용 관점에서 붙은 이름이라 탭 라벨/ID(`lake-types`→`mgmt-service`)를
  변경. 딥링크 안내 문구(서비스 인스턴스 등록 모달)와 `docs/SCREENS.md` 도 함께 갱신.
  내부 데이터 모델(`LakeServiceType`)과 백엔드 API 는 변경하지 않음.
- **PEP/APP 서비스 카탈로그 도메인 재편**: PEP 서비스는 DevOps 엔지니어가 운영하는 플랫폼
  인프라(K8s/Cilium/Linux/Keycloak/Nexus/CI-CD/Prometheus/Grafana/AIStor/Network 10종,
  카테고리 없는 평면 목록)로, APP 서비스는 K8s 내부에 배포되는 사용자 서비스(Runtime/
  Catalog/Workbench/AI Ready 카테고리)로 재정의. 그동안 domain='pep' 로 잘못 시드되던
  데이터 플랫폼 8종(Airflow/Spark/Trino/StarRocks/Iceberg/JupyterLab/Superset/Polaris)을
  domain='app' 으로 재배정하고 DataHub 를 추가. Backend: `_seed_default_service_categories`
  를 멱등 마이그레이션으로 재작성(domain='pep' 인 것만 1회 전환해 재시작 시 강제 되돌리던
  문제 제거) + 레거시 pep 카테고리 정리.

## [1.8.1] - 2026-07-21

### Added
- **K8S 자원 관리 요약에 Pod 용량/상태 카드 추가 (카드별 개별 새로고침 지원)**: 클러스터
  선택 시 `클러스터 요약` 아래에 ① **POD 용량 카드** — 스케줄 가능한 Pod 수(Ready·
  비cordon 노드의 allocatable 남은 슬롯) / 전체 Pod 수 / 전체 할당 가능 Pod 수(노드
  `allocatable.pods` 합계), ② **POD 상태 카드** — Running/Pending/Error(CrashLoop
  BackOff 등 포함)/Failed/Succeeded/Unknown 종류별 수치를 상태 색 토큰으로 표시. 각
  카드 헤더에 개별 새로고침 버튼을 둬 필요할 때만 재조회 가능. `클러스터 요약`의
  **파드 (활성)** 스탯도 `활성 / 전체 max-pods 합계`와 여유 스케줄 슬롯 수를 함께
  표기하도록 보강.
  - Backend: `k8s_resources` 라우터에 `GET /k8s/{id}/pods-summary`(노드+파드 병렬
    조회, 용량·상태 버킷 집계) 추가.
  - Frontend: `K8sAllocationPage`에 `PodCapacityStatusCards`(+카드별 `CardHeader`
    새로고침 버튼), `usePodsSummary`(`hooks/useK8sAllocation.ts`), `k8sResourcesApi.
    podsSummary`, `K8sPodsSummaryResponse` 타입.
- **K8S 자원 관리 CPU 할당효율/사용효율 툴팁에 관점 설명 보강**: CPU·MEM 할당효율은
  "쿠버네티스 스케줄러 기준(배치 여유)", CPU 사용효율은 "노드 실사용(모니터링) 기준"
  임을 물음표 툴팁 상단에 한 줄로 먼저 안내해 두 지표의 관점 차이를 바로 이해하도록 함.

### Fixed
- **클러스터 삭제 500 에러 (`deep_check_results` 컬럼 누락, `status`→`message` 순차 발견)**:
  일부 구버전 DB에서 `deep_check_results` 테이블이 모델 대비 `status`/`message`/`details`
  컬럼 없이 생성돼, 클러스터 삭제 시 ORM 이 연관 결과 행의 FK 를 정리하려 컬럼을
  조회하다 `UndefinedColumn` 500 에러가 발생하던 문제를 수정. 세 컬럼 모두
  `_run_migrations()` 에 `_safe_add_column` 으로 보강.
  - **재발 방지 (근본 대응)**: 테이블마다 "새로 생긴 컬럼"을 사람이 직접 나열해 챙기는
    기존 방식은 하나라도 빠지면 배포 후 조용히 있다가 그 컬럼을 건드리는 요청에서만
    500 으로 드러난다(이번 건도 `status` 를 고치고 나니 `message` 가 또 나옴). 앞으로
    같은 유형의 드리프트를 개별 대응하지 않도록, 부팅마다 `Base.metadata` 전체
    테이블/컬럼을 실제 DB 스키마와 비교해 모델에는 있지만 DB에는 없는 컬럼을
    자동으로(nullable 로) 보강하는 안전망 `_sync_missing_model_columns()` 을 추가하고
    startup 시퀀스(`migrations` 다음 단계)에 편입.
  - Backend: `main.py` `_run_migrations()`, `_sync_missing_model_columns()`(신규),
    `lifespan()` startup steps.

## [1.8.0] - 2026-07-21

### Added
- **Jira SSO 파드 내 자동 로그인 (브라우저 불필요) — K8s 배포에서도 원클릭**: 백엔드가
  K8s/컨테이너로 배포되면 파드에 화면이 없어 서버측 Playwright SSO 로그인이 동작할 수
  없던 문제를, **순수 ID/PW 폼 SSO(2차 인증 없음)** 에 한해 브라우저 없이 해결. 설정 ▸
  Jira 연동에서 사내 SSO 아이디/비밀번호를 입력하면 서버(파드)가 httpx 로 SSO 리다이렉트
  체인을 따라가 로그인 폼을 제출하고(Keycloak/CAS/ADFS forms·Jira 자체 login.jsp 대응),
  SAML/OIDC auto-submit 폼도 자동 제출한 뒤 세션 쿠키를 캡처해 `auth_type='sso'` 로
  저장한다 — **playwright·브라우저·이미지 변경 전혀 불필요**(기본 Alpine 이미지 그대로).
  "로그인 정보 저장"(옵트인)을 체크하면 로그인 정보를 암호화 저장해 세션 만료 시
  원클릭 재로그인이 된다. JS 필수 IdP·2차 인증 환경은 아래 로컬 도우미로 폴백.
  - Backend: `services/jira_sso_http.py`(폼 파싱 + 리다이렉트 체인 로그인, 전 예외
    fail-safe), `POST /jira/sso/login` 이 username/password·use_saved·save_login 지원,
    `UserJiraCredential.sso_login_encrypted` 컬럼(암호화, 백업 export 마스킹 대상) +
    마이그레이션, `GET /jira/credential` 에 `has_sso_login` 노출.
  - Frontend: `JiraIntegrationPanel` SSO 블록을 아이디/비밀번호 입력 + 저장 체크박스 +
    (저장 시) 원클릭 재로그인 버튼 중심으로 개편.
- **Jira SSO 로컬 로그인 도우미 (JS 기반 SSO·2차 인증 폴백)**: 파드 내 폼 로그인이
  통하지 않는 환경(JS 필수 IdP 등)을 위해, 참고 프로젝트(lake-task-manager)의 "사용자
  PC 에서 브라우저 실행" 패턴을 도우미 스크립트로 제공. 설정 ▸ Jira 연동에서
  `jira_sso_helper.py` 를 내려받아 본인 PC 에서 실행하면 — PEP 로그인 → 로컬 Chromium
  창에서 SSO 로그인 → 완료 자동 감지(`/rest/api/2/myself` 폴링) → 캡처한 세션 쿠키를
  PEP 자격증명 API 로 자동 등록 + 연결 테스트까지 진행된다. 표준 라이브러리 +
  playwright 만 사용.
  - Backend: `app/resources/jira_sso_helper.py`(도우미 스크립트, 이미지 동봉),
    `GET /jira/sso/helper`(다운로드), `PUT /jira/credential` 이 `auth_type='sso'` 허용.
  - Frontend: `JiraIntegrationPanel` 의 접이식 폴백 섹션에 도우미 다운로드 + 실행명령
    복사 + 안내, 화면 있는 소스 실행 배포용 서버측 브라우저 버튼 포함.

- **개성있는 웹폰트 옵션 (Outfit / Geist)**: 설정 → 화면 UI 설정 → 페이지별 화면 스타일에서
  폰트로 `Outfit`/`Geist` 를 선택할 수 있다. 두 폰트 모두 `@fontsource-variable/*` 로
  빌드 산출물에 직접 번들되어 CDN 요청 없이 동작(폐쇄망 배포 안전). 라틴 문자만
  포함하므로 한글은 자동으로 스택의 한글 폴백 폰트로 렌더링된다.
  - Frontend: `frontend/src/lib/pageStyles.ts`(`PAGE_FONT_OPTIONS`), `frontend/src/main.tsx`
    (폰트 CSS 전역 import).

### Fixed
- **`__default__` 전체 기본 화면 스타일이 항상 무시되던 문제**: API 응답의 camelCase 자동
  변환(`services/api.ts` `convertKeys`)이 `pageStyles` 맵의 센티널 키 `__default__` 를
  일반 필드명으로 오인해 `_Default__` 로 깨뜨려, "전체 기본(모든 페이지)" 로 저장한
  폰트/글자색/배경색 설정이 서버에는 정상 저장되지만 화면에는 절대 반영되지 않던 버그를
  수정. `__...__` 형태의 dunder 키는 camelCase/snake_case 변환에서 제외한다.
- **클러스터 대시보드(`/cluster-overview`) UX 감사 후속 정리 9건**:
  - 툴바에 "Metric" 추가 버튼이 operator/admin 로그인 시 중복 렌더되던 버그 수정
    (`Dashboard.tsx`).
  - 삭제 확인이 브라우저 네이티브 `confirm()`(스타일 불가, 접근성 열악)으로 처리되던
    4곳(점검 항목/애드온/메트릭 카드/플레이북 삭제)을 프로젝트 표준 `ConfirmDialog` 로
    전환.
  - "리포트 다운로드" 실패 시 콘솔 로그만 남고 사용자에게 아무 피드백이 없던 문제를
    토스트 에러로 노출.
  - `purple-500`/`amber-500` 등 테마 비인지 고정 Tailwind 팔레트 색상을 토큰으로 전환:
    새 `--brand-ai`(AI 기능 배지) 토큰 추가, 클러스터 provider 선택 색상은 기존
    `--chart-N` 카테고리 토큰으로, "임시 가등록" 경고 계열은 `--status-warning` 으로
    통일(`index.css`, `tailwind.config.js`, `Dashboard.tsx`, `ClusterItemCard.tsx`,
    `AddClusterModal.tsx`, `ConfirmDialog.tsx`).
  - 툴바 버튼 라운딩(`rounded-lg`/`rounded-xl` 혼용)과 차트 툴팁의 하드코딩
    `rgba(255,255,255,0.05)`(라이트 테마에서 사실상 안 보임)를 테마 토큰 기준으로 통일.
  - 애드온/현황 아이템 카드에 섞여 있던 장식용 이모지(👑📋⏱⚠)를 같은 카드에서 이미 쓰는
    lucide 아이콘으로 통일(사용자 지정 아이콘 데이터 필드는 유지).
  - 툴바 버튼 라벨과 일부 카드 empty-state 문구의 영어/한글 혼용을 한글로 통일.
  - "전체 현황" 클러스터 카드의 hover 모션(`shadow-md`)을 다른 카드와 동일한
    `-translate-y-0.5` 로 정렬(라이트/다크 테마의 "그림자 없음" 원칙과도 합치).

## [1.7.4] - 2026-07-20

### Fixed
- **CD 백엔드 이미지 빌드 실패 (playwright ↔ Alpine 비호환)**: PR #489 가 Jira SSO 자동
  로그인용 `playwright` 를 `requirements.txt` 에 추가하면서, 백엔드 기본 이미지
  (`backend/Dockerfile`, `python:3.11-alpine`)의 `pip install -r requirements.txt` 가
  매 커밋마다 100% 실패해 `main` 의 모든 배포가 막혀 있던 문제를 수정. `playwright` 는
  musllinux(Alpine) wheel 을 배포하지 않아 어떤 버전을 pin 해도 Alpine 위에서는 설치
  자체가 불가능하다(버전 문제가 아니라 근본적 비호환). 참고 프로젝트(lake-task-manager)도
  이 optional 의존성을 별도 파일로 분리하고 컨테이너가 아닌 소스 실행으로 배포하는
  것을 확인 — 동일 패턴으로 `playwright` 를 `requirements.txt` 에서 빼 신설
  `backend/requirements-sso.txt` 로 분리했다. 기본 배포 이미지는 이 파일을 설치하지
  않으며, `services/jira_sso_service.py` 가 이미 `ImportError` 를 fail-safe 로 처리하므로
  SSO 자동 로그인만 "Playwright 미설치" 에러로 비활성화되고 기존 PAT/수동 쿠키 등록
  경로와 앱 기동 자체는 영향받지 않는다.

### Fixed
- **Jira SSO 자동 로그인 — 다른 탭에서 로그인해도 세션 감지**: SSO 가 새 탭에서 완료되거나
  사용자가 초기 탭이 아닌 다른 탭에서 Jira 에 로그인하면, 초기 페이지 하나만 폴링하던 기존
  로직이 로그인을 감지하지 못해 세션이 저장되지 않던 문제 수정. 이제 브라우저 컨텍스트의
  **모든 탭**을 순회해 Jira 오리진 탭에서 in-page fetch 로 세션을 확인하고, 실패 시 진단
  메시지에 열린 탭 호스트 목록을 노출한다.
  - Backend: `jira_sso_service.capture_sso_session` 의 `_probe_page` → `_probe_pages`
    (context.pages 전체 순회), 진단값 `tab_hosts` 추가.

## [1.7.3] - 2026-07-20

### Fixed
- **main CI 회귀 수정 (#485/#486 머지 후)**: 두 PR 을 잇따라 병합하는 과정에서 발생한
  텍스트 레벨 자동 병합 오류를 바로잡음(브랜치 히스토리상 실제 충돌 마커는 없었지만
  같은 위치를 건드린 두 변경이 잘못 겹쳐써짐).
  - **프런트 lint 파싱 에러**: `OpsCheckConsolePage.tsx` 의 "마지막 실행 상태" 셀에
    `StatusDot`(구버전, import 없음)+`parseUTC` 블록과 `StatusBadge`(디자인 토큰
    수렴 결과)+`new Date` 블록이 태그가 안 닫힌 채 중복 삽입돼 있던 것을 정리 —
    `StatusBadge`(디자인 컨벤션) + `parseUTC`(KST 정확한 시각 표시) 로 통합.
  - **백엔드 테스트 실패**: 배치잡 cron 등록 시 `default_host` 를 요구하는 가드(H-9)를
    추가하면서, 자격증명만 검증하던 기존 `_require_cron_credentials` 단위 테스트 3건이
    `default_host` 를 넘기지 않아 422 로 실패하던 것을 테스트에 `default_host` 를
    포함하도록 갱신하고, `default_host` 누락 케이스를 검증하는 테스트를 추가.

### Fixed
- **최상단 시스템(설정) 아이콘 원클릭 진입**: 사이드바 푸터의 시스템 아이콘이 하위 경로가
  1개(`/settings`)뿐인데도 플라이아웃을 먼저 열어 한 번 더 클릭해야 이동되던 불필요한
  hop 을 제거 — 상단 그룹 레일과 동일하게 단일 경로면 바로 이동하도록 통일.
- **클러스터 삭제 500 에러 (`deep_check_results.check_type` 컬럼 누락)**: 구버전 DB 에서
  `deep_check_results` 테이블에 `check_type` 컬럼이 마이그레이션되지 않아, 클러스터 삭제 시
  SQLAlchemy 가 연관 로우를 조회하며 `UndefinedColumn` 500 을 던지던 문제 수정 — 마이그레이션에
  `check_type` 컬럼 보강(backfill 포함)을 추가하고, 클러스터 삭제 라우터가 `deep_check_results`
  를 명시적으로 먼저 삭제하도록 변경.
- **주요 화면 상태색 테마 정합·접근성·안정성 (DESIGN.md R-4 1차: 홈·대시보드·운영점검·업무)**:
  홈/대시보드/업무/운영점검 콘솔의 상태색 고정 팔레트(`-400/-500`)를 `--status-*` 토큰으로
  전환해 라이트/다크 테마에서 상태 대비가 일관되게 유지되도록 함. 홈 KPI·당일 일정·주간
  타임라인·운영점검 카탈로그에 **에러 상태 분기(재시도 버튼)** 를 추가해 API 실패가
  "0건/빈 목록"으로 위장되던 문제를 해소. 업무 게시판 인라인 편집 셀·담당자 칩을 **키보드로
  열 수 있도록**(role/tabindex/Enter·Space) 개선하고, 운영점검 "마지막 실행 상태"를 색 단독
  전달에서 아이콘+텍스트 배지로 교체. 점검 이력 히트맵의 날짜 버킷을 KST 기준으로 바로잡아
  심야 점검이 전날 칸으로 밀리던 오배치를 수정. 업무 삭제 확인 문구 정정.
- **운영 점검 실행 전 확인 다이얼로그**: 운영 점검 콘솔의 개별·선택 실행을 모두 운영 위험
  레벨로 간주해, 실행 전 대상 클러스터·항목 수와 소스별(SSH/Ansible/점검/애드온) 목록을
  요약한 확인 다이얼로그를 거치도록 변경 — 실서버로 원격 명령이 오클릭으로 나가던 위험 차단.
- **주요 화면 상태색 테마 정합·접근성·안정성 2차 (DESIGN.md R-4 2차: K8s 상세관리·K8s 자원관리·
  일일점검 리뷰·LAKE)**: 네 화면의 상태색 고정 팔레트를 `--status-*` 토큰으로 전환(라이트/다크
  대비 정합), K8s 상세관리 개요·K8s 자원관리 요약·일일점검 리뷰/추이에 **에러 상태 분기**를
  추가해 장애를 "빈 상태"로 위장하던 문제를 해소. K8s 상세관리의 scale/restart/delete/drain
  위험 동작을 브라우저 native 팝업에서 **테마·포커스가 확보된 확인 다이얼로그**(대상 리소스
  강조, scale 은 정수 입력)로 교체. K8s 자원관리 드릴다운 행·LAKE 서비스 카드를 키보드로 조작
  가능하게 하고, 노드 Ready/컨테이너 상태를 색 단독에서 아이콘+라벨 병행으로 개선. 점검 추이
  차트 라인을 토큰화하고 색 외에 실선/파선/점선으로 구분.

### Changed
- **주요 화면 반응형·정합 정리 2차 (R-4)**: K8s 상세관리의 다열 리소스 테이블에 가로 스크롤
  컨테이너를 적용하고, LAKE 서비스의 인라인 그리드 스타일·비표준 그림자·버튼 라운딩을 표준에
  맞춰 정리. LAKE HealthBadge 를 공용 StatusBadge 로 통합.

### Changed
- **Settings "서비스" 탭을 "PEP 서비스"로 이름 변경 + 사이드바 "PEP 서비스" 진입점을 서비스
  카탈로그로 재연결**: 사이드바 "PEP 서비스" 아이콘이 지금까지는 LakeService 기반 카탈로그
  (`/pep-services` — Runtime/Catalog/Workflow/JupyterLab 인스턴스 그리드)를 가리켰는데, 이는
  Settings "서비스" 탭(`ui_settings.serviceCatalog` — k8s/keycloak/nexus/jenkins/argocd 등
  devops 인프라 서비스 카탈로그)과는 무관한 별개 데이터였다. 이제 사이드바 "PEP 서비스"는
  서비스 카탈로그 / 통합지식(`/services` → `/services/:service`)으로 연결되어, 클릭 시 서비스별
  작업 계획서·업무 소개·이슈 대응·구축 작업 노트와 연관 업무를 바로 확인할 수 있다. 기존
  `/pep-services`(LakeService) 화면은 라우트/데이터 그대로 유지되나 사이드바 노출은 종료(`/docs`와
  동일하게 직접 URL 접근만 가능). Frontend: `pages/SettingsPage.tsx`,
  `components/layout/navConfig.ts`, `pages/ServicesCatalogPage.tsx`,
  `components/settings/ServiceCatalogManager.tsx`.

- **홈 "담당자별 진행 현황" 최상단 행/카드를 "전체"→"공통"으로 변경**: 지금까지 최상단
  행(`WeeklyStatusTimeline`)은 이번 주 모든 업무를 단순 병합해 보여줘 "전체 = 모든 업무
  목록"처럼 보였다. 이제 파트 전체 대상 업무(업무 등록 시 "공통업무" 체크,
  `allAttendees=true` — 예: 파트 회의)만 모아 "공통" 행/카드로 표시한다. `MemberTodayTodos`
  (담당자 탭)는 원래도 `allAttendees` 기준으로 동작했으나 라벨만 "전체"→"공통"으로 맞춤.
  Frontend: `components/dashboard/WeeklyStatusTimeline.tsx`,
  `components/dashboard/MemberTodayTodos.tsx`.

- **디자인 컨벤션 정리 2차 (DESIGN.md D-009·D-010)**: 수제 카드 페이지 9개
  (NodeLabels/KernelParams/McClient/TrendDigest/TodoToday/Versions/EtcdCtl/
  KnowledgeHub/JiraExcelImport)의 섹션 카드 28건을 MacCard 로 수렴하고, pages/
  전체 아이콘 전용 버튼에 `aria-label` 83건 병행(K8sManage 공용 IconBtn 은
  aria-label 기본 배선) — 보드/캔버스형 페이지는 구조 리스크로 보류 기록.
- **주요 화면 카드/레이아웃 표준화 (R-4)**: 업무 게시판의 수제 카드 3곳을 MacCard 로
  수렴하고, 클러스터 대시보드 컨테이너 행의 센터링/좌측 패딩을 제거해 보조 사이드바가
  메인 사이드바에 flush 되도록 정렬 표준을 맞춤.

### Fixed
- **상용 출시 전 보안/안정성 점검 후속 조치 (Low 5건)**: Blocker/High/Medium 조치에 이어
  잔여 Low 등급 항목을 마저 반영.
  - **SSH 호스트 키 무검증**: 배치잡/명령 실행이 `paramiko.AutoAddPolicy()` 로 첫 접속
    시 호스트 키를 무조건 신뢰하고 이후에도 검증 없이 재사용하던 것을, Redis 에
    최초 접속 시 키를 기록(TOFU, 90일 TTL)하고 이후 접속에서 paramiko 자체 검증으로
    불일치 시 접속을 거부하도록 전환(`ssh_host_keys.py` 신규). Redis 장애 시에는
    기존 동작으로 fail-open(재배포/Redis 재시작 시 기록된 키는 초기화됨 — 알려진
    한계).
  - **PromQL 카드 관리 권한 노출**: `/promql/cards` 생성/수정/삭제와 임의 PromQL 즉시
    실행 프로브(`test_query`)가 인증만으로 접근 가능해 viewer 도 내부 Prometheus 를
    정찰/수정할 수 있던 것을 operator 이상으로 제한(조회 계열 엔드포인트는 viewer
    유지). 프런트 Dashboard 도 operator 미만에게 카드 추가/편집/삭제 아이콘을 숨김.
  - **DB 커넥션 풀 크기 고정**: backend/celery worker/beat 가 동일 engine 코드를
    공유하면서 각각 기본 풀(10+20)을 쓰면 replica 합계가 Postgres 기본
    `max_connections`(100)를 쉽게 넘던 것을, `DB_POOL_SIZE`/`DB_MAX_OVERFLOW`
    환경변수로 설정 가능하게 하고 celery worker(3+5)/beat(2+3) 매니페스트에 더 작은
    값을 오버라이드.
  - **리치 텍스트 렌더링 방어 강화**: `RichContent` 의 DOMPurify sanitize 이후 단계에
    후처리 훅을 추가 — `target="_blank"` 링크에 `rel="noopener noreferrer"` 를 강제해
    reverse-tabnabbing 을 막고, `style` 속성을 색상/정렬 등 화이트리스트 속성만
    남기도록 필터링해 `position:fixed` 오버레이 등을 이용한 UI 위장(피싱 배너 흉내)을
    차단.
  - **감사 로그 기록 경로 점검**: 주요 변경 작업의 audit log 기록이 실패해도 본 요청이
    막히지 않는 fail-safe 패턴을 재확인(코드 변경 없음).

- **상용 출시 전 보안/안정성 점검 후속 조치 (Medium 8건)**: Blocker/High 조치에 이어
  Medium 등급 항목을 마저 반영.
  - **kubewatch ingest fail-closed**: `KUBEWATCH_TOKEN` 미설정 시 무인증으로 웹훅을
    수락하던 것을 deep_check ingest 와 동일하게 fail-closed(503)로 전환 +
    `secrets.compare_digest` 적용.
  - **로그인 무차별 대입 방어**: `/auth/login` 에 Redis 기반 rate limit 추가 — IP 단위
    (창 5분/20회) + 계정 단위(창 15분/5회) 이중 방어. Redis 불가 시 로그인 자체는
    막지 않는 fail-open(다른 외부 서비스와 동일 컨벤션).
  - **PromQL 카드 조회 성능**: `/promql/query/all` 이 카드를 직렬 실행하고 매 호출
    새 httpx 클라이언트를 만들던 것을 병렬 실행(`asyncio.gather`) + 클라이언트 재사용
    + 15초 TTL 캐시로 개선 — 대시보드 탭 여러 개가 동시에 폴링해도 Prometheus 부하가
    상수화된다.
  - **점검 이력 N+1 + CSV 무제한 export**: `history.py` 의 `log.cluster.name`/addon
    조회가 행마다 별도 쿼리를 날리던 것을 `joinedload` 로 묶고, CSV export 에 상한
    (기본 5000, 최대 20000행)을 추가.
  - **멀티 replica 마이그레이션 직렬화**: backend/celery 여러 replica 가 동시에 부팅
    시 스키마 마이그레이션이 카탈로그 레벨 race 로 드물게 스킵될 수 있던 것을 세션
    advisory lock 으로 부팅 시퀀스 전체를 직렬화하도록 수정(pgvector 확장 생성은 기존
    xact-lock 그대로 유지).
  - **배치잡 디스패처 중복 실행 방지**: cron 잡을 큐잉만 하고 워커가 늦게 시작하면
    다음 분 디스패처가 같은 잡을 또 큐잉하던 문제를, 큐잉 시점에 바로 anchor
    (`last_run_at`)를 전진시키도록 수정.
  - **저장 모달 에러 처리**: `AddMetricCardModal`/`AddAddonModal`/`ClusterItemModal`
    이 `mutate()` 를 fire-and-forget 으로 호출하고 결과와 무관하게 즉시 모달을 닫던
    것을, `mutateAsync` + 실패 시 모달 유지 + 에러 토스트로 통일.
  - **kubeconfig 저장 암호화**: `clusters.kubeconfig_content` 를 평문으로 저장하던
    것을 `secret_box` 로 투명 암호화하는 SQLAlchemy 컬럼 타입(`EncryptedText`)으로
    전환. 기존 평문 행은 복호화 실패 시 그대로 반환(lazy migration)해 별도 백필
    없이 다음 저장 시 자동으로 암호화된다.

- **상용 출시 전 보안/안정성 점검 후속 조치 (High 11건)**: Blocker 조치에 이어 High
  등급 항목을 마저 반영.
  - **인증/인가**: `ui-settings` 의 앱 설정/클러스터 링크/담당자/운영레벨 PUT 엔드포인트가
    인증만으로 접근 가능하던 것을 admin 전용으로 강제(feature-access 와 동일 패턴).
  - **클러스터 삭제 500 수정**: deep_check_results/batch_jobs(+runs)/ops_check_runs/
    os_param_changes/ansible_inventories 를 선삭제하지 않아 FK 위반으로 실패하던
    `DELETE /clusters/{id}` 를 수정 — deep check 가 한 번이라도 돈 클러스터는 삭제가
    불가능했다.
  - **멀티클러스터 점검 격리**: deep checker 가 `config.load_kube_config()`(프로세스
    전역 상태)를 사용해 동시 실행 시 한 클러스터의 kubeconfig 로 다른 클러스터를
    점검할 수 있던 race 를 `new_client_from_config()` 격리로 수정(daily_checker.py 와
    동일 패턴).
  - **배치잡 재시도 스톰 방지**: `default_host` 없이 cron 이 걸린 배치잡이 매분 실패
    → 재큐잉을 반복하던 문제를 저장 시점 검증(운영자) + 실패 시에도 `last_run_at`
    갱신(자가 치유)으로 이중 차단.
  - **K8s SDK 타임아웃/이벤트 루프 블로킹**: daily checker 의 K8s SDK 호출에 클라이언트
    타임아웃(`_request_timeout`)이 없어 무응답 클러스터가 디스패처를 무기한 붙잡던
    문제, 그리고 `POST /daily-check/run` 이 동기 SDK 호출로 FastAPI 이벤트 루프 자체를
    막던 문제(`asyncio.to_thread` 로 오프로드)를 수정.
  - **Celery 안정성**: Redis 브로커의 `allkeys-lru` eviction 정책이 예약 점검/배치잡
    큐 자체를 지울 수 있던 것을 `noeviction` + 메모리 여유로 수정, 결과를 아무도
    조회하지 않는 매분 디스패처류 태스크 10개에 `ignore_result=True` 적용.
  - **AI 리뷰 큐 부하 완화**: core_bundle 점검마다 무조건 Ollama 리뷰를 큐잉하던 것을
    상태 변화가 있거나 healthy 가 아닐 때만 큐잉하도록 게이팅 — 작은 워커 동시성이
    Ollama 대기로 계속 점유돼 배치잡/수동 점검이 밀리던 문제 완화.
  - **로그 테이블 리텐션**: `daily_check_logs`/`check_logs`/`k8s_events`/`audit_logs`/
    `user_notifications` 가 purge 대상이 아니어서 무기한 증가하던 것을 청크 삭제
    리텐션(각 21~365일)으로 정리, 관련 조회 인덱스도 보강.
  - **Pod exec/SSE 안정성**: nginx `proxy_read_timeout` 60s 로 대화형 터미널이 끊기던
    문제를 exec/스트림 경로 전용 location(3600s)으로 수정, 파드 로그·이벤트 SSE 응답에
    `X-Accel-Buffering: no` 를 추가해 nginx 버퍼링으로 실시간성이 사라지던 문제 수정.
    frontend nginx 설정에 CSP 등 보안 헤더도 추가(docker-compose/k8s 두 설정 동기화).
  - **시각 표시 오류**: `parseUTC` 유틸을 거치지 않고 `new Date()`로 API 타임스탬프를
    직접 파싱해 9시간(KST) 어긋나게 표시되던 지점 20여 곳(감사 로그, 점검 이력, VOC,
    트렌드, Lake 서비스, Isilon, 홈 "다음 마감" 등)을 일괄 수정.

## [1.7.1] - 2026-07-20

### Fixed
- **상용 출시 전 보안/안정성 점검 후속 조치 (Blocker 7건)**: 상세 코드 감사에서 발견된
  치명 결함을 수정.
  - **인증/인가**: 운영 배포(`DEBUG=false`)에서 `SECRET_KEY` 가 기본값이거나 32자
    미만이면 기동을 거부(fail-fast) — 방치 시 JWT 위조 + 저장된 Jira/Isilon 자격증명
    복호화로 이어질 수 있었다. `docker-compose.yml`/`.env.example` 은 로컬 개발 기본값을
    `DEBUG=true` 로 맞춰(dev/kind/airgap overlay 와 동일) 이 가드에 영향받지 않도록
    조정 — 운영 배포(prod overlay)는 그대로 `DEBUG=false` + `SECRET_KEY` 교체 필수.
    `GET /clusters/{id}/kubeconfig`(cluster-admin 자격증명
    원문 반환) 와 `batch-jobs`/`versions`(SSH 수집)/`mc/run`/`topology-trace`(tcpdump)/
    `node-specs`/`isilon-nfs` 의 실행·쓰기 엔드포인트에 누락돼 있던 operator 권한
    가드를 추가. `versions` 의 `systemctl show {unit}` 원격 명령에 유효하지 않은 unit
    이름을 통한 명령 인젝션 경로를 차단(패턴 검증).
  - **백업 복원 데이터 유실 방지**: 마스킹된(비민감 export) 백업을 merge import 하면
    실제 kubeconfig/비밀번호/토큰이 `NULL` 로 덮어써지던 문제를 센티널 값으로 구분해
    수정 — 마스킹된 컬럼은 이제 갱신 대상에서 제외돼 기존 값이 보존된다. import 를
    테이블 전체 SAVEPOINT 1개로 감싸던 구조를 행/테이블 단위 SAVEPOINT 로 바꿔, 한 행
    실패가 이미 처리된 다른 행까지 롤백시키면서도 성공한 것처럼 응답하던 문제를 수정.
    UUID 기본키 타입 불일치로 백업 미리보기(diff)가 항상 "전부 신규/전체 삭제후보"로
    잘못 표시되던 문제도 함께 수정.
  - **점검 매트릭스 디스패처 유실 방지**: 매분 디스패처가 due 한 모든 클러스터/셀
    점검을 태스크 하나 안에서 직렬 실행해 `task_time_limit`(5분) 초과 시 SIGKILL 당하고
    이후 클러스터 점검이 재시도 없이 유실되던 문제를 수정. 이제 디스패처는 cron 평가와
    큐잉만 하고(수 초 내 종료), 실제 실행은 클러스터/셀 단위 개별 Celery 태스크로
    fan-out 되어 독립된 time_limit 을 갖는다. 큐잉 시 랜덤 countdown(jitter) 을 줘 동일
    분에 due 한 여러 클러스터가 동시에 API 를 두드리는 thundering herd 도 완화.
  - **대형 클러스터 OOM 방지**: `pod_to_pod`/`image_pull`/`stuck_terminating`/
    `oom_events` deep checker 가 `list_pod_for_all_namespaces` 등을 페이지네이션 없이
    한 번에 호출해 5k+ pod 클러스터에서 워커가 OOMKill 될 수 있던 문제를 기존
    `k8s_paging.iter_all` 페이지 스트리밍으로 전환.
  - **오탐 healthy 판정 수정**: kubeconfig 인증 만료/RBAC 회수 등으로 노드·컴포넌트
    조회 자체가 실패해도(`total=0/ready=0`) 클러스터가 healthy 로 보고되던 문제를
    수정 — 조회 실패 시 최소 warning 으로 강등하고 에러 메시지를 노출한다.

## [1.7.0] - 2026-07-19

### Added
- **UX/UI 디자이너 운영 체계 + 차트 색 토큰**: 디자인 감사·백로그를 운영하는 `DESIGN.md`
  문서 체계(ux-ui-designer 에이전트/스킬)를 신설하고 1회차 감사 실행. Frontend: 테마
  추종 categorical 차트 토큰 `--chart-1~8`(3테마) 신설, 주요 차트(칸반 요약·클러스터
  추이·주간 타임라인·버전 그래프)를 hex → 토큰으로 이관해 다크/라이트 전환 시 차트
  대비가 테마를 따라가도록 개선.

- **Deep Checker 고도화 — UI 커스텀 점검 생성 + 정의별 실행 이력/개별 로그**: admin 이
  코드 없이 UI 에서 새 점검을 만드는 커스텀 체커 3종(`custom_http` HTTP/TCP 프로브,
  `custom_kubectl` 읽기전용 kubectl 명령 + 라인/숫자/정규식 파싱, `custom_promql`
  PromQL 임계 판정)을 추가하고, Deep Check 정의 관리 화면(`/daily-check/settings`)을
  admin 전용으로 재구성. 정의별 즉시 실행(이력 기록)·복제·검색/카테고리 필터·최근 실행
  상태 배지와, 실행 회차별 단계(step) 타임라인/상세 JSON 을 펼쳐보는 **실행 이력 패널**을
  신설. Backend: `GET /deep-check/definitions/{id}/results`, `POST …/run`(영속 실행),
  `POST …/duplicate`, `POST /deep-check/definitions/preview`(저장 전 ad-hoc 실행),
  `with_status` 목록 요약, CRUD admin·실행 operator 권한 가드, 미배선이던
  `DeepCheckDefinition.schedule_cron` 을 check-matrix 디스패처에 배선(정의별 단독 cron,
  최소 5분 간격, 글로벌 정의는 전 클러스터 실행).

### Fixed
- **Deep Check 정의 편집 폼 저장값 미표시 수정**: axios 응답 인터셉터가 thresholds/params
  의 snake_case 키를 camelCase 로 바꿔 편집 폼·클러스터 필터·결과 step 타임라인이 조용히
  깨지던 문제를 정규화 로직으로 수정 (definitions 목록 쿼리 파라미터 snake_case 변환,
  `details._steps`→`Steps` camelize fallback 포함).

## [1.6.1] - 2026-07-17

### Changed
- **디자인 컨벤션 정리 (DESIGN.md D-001~D-008)**: Settings/InfraTopology/NodeImages 의
  수제 카드를 MacCard 로 수렴, button `sm` 라운딩을 base(`rounded-xl`)로 통일, 잔존
  고정 팔레트(gray-*)를 status 토큰으로 치환, 아이콘 전용 버튼에 `aria-label` 병행
  표준 적용. CLAUDE.md UI 섹션·DESIGN_SYSTEM.md 헤더를 실제 테마 체계(default/light/
  dark 3종, radius 토큰)로 현행화.
- **3차 문서 감사: infra README·스킬·로드맵 문서**: `k8s/README.md` 의 실제 오류 정정 —
  kind/airgap 오버레이 네임스페이스 오기재(`k8s-monitor-dev/prod` → 실제 `k8s-monitor`),
  airgap 환경 표(레플리카 1·HPA 전체 삭제·`DEBUG=true`·TLS 없음) 정정, observability
  네임스페이스명(`network-observability`), superpod 네임스페이스(`k8s-monitor-agent`+
  `devops`)·배포 절차 정정, `base/secret.yaml`/`configmap.yaml` 이 kustomization 미참조
  고아 파일임을 명시. `.claude/skills/` 4개 스킬 정정: `add-deep-checker`(`STEP_PLANS`
  보강), `backend-feature`(Celery 비동기 브리지 실제 패턴으로 정정), `frontend-page`
  (`Sidebar.tsx` → 실제 `navConfig.ts`), `editor-docs`(폐기된 `whiteBg` → 실제 `defaultBg`
  컬러 프리셋 방식, `linkSearch`/`extraTemplates`/콜아웃·토글 블록 보강). `docs/
  AIRGAP_LLM_NEXUS.md`(사전 적재 이미지라 Nexus 수급 절차가 불필요한 경우 명시, `OLLAMA_MODEL`
  기본값 `llama3` 주의), `docs/openlens-architecture-roadmap.md`(P5 YAML 편집이 "보류"가
  아니라 이미 배포됐고 dry-run 등 안전장치만 미흡함을 정정, 가상화/edit 게이팅 완료 표시),
  `docs/PROJECT_PLAN.md`·`docs/README.md` 색인(최초 기획서 보관용 배너 추가),
  `docs/collab-tooling-borrow-report.md`(Top 7 중 이미 구현된 4.5개 항목을 완료로 갱신).
- **docs/ 가이드 본문 2차 현행화**: 1차(README/CLAUDE.md/CODE_MAP/색인/SCREENS)에 이어 실제
  운영 가이드 본문을 코드와 대조해 정정. `ADMIN_MANUAL.md`(제품명 PEP 전환, Deployment/라벨
  셀렉터 실명 오류 수정, 클러스터 등록 위치를 Settings 로 정정, 09/13/18 고정 스케줄 →
  check-matrix cron 디스패처로 재작성, 내장 백업/복구·사용자 관리/RBAC·감사 로그·VOC·배치잡
  등 누락 관리 기능 보강), `DEPLOY_GUIDE.md`(compose kind 네트워크 선행 생성 안내, airgap
  save 산출물 tar.gz 개수 정정, dev→kind overlay 정정, GitHub Actions 가 기본 CI/CD 임을
  명시), `BACKUP_RESTORE_GUIDE.md`(LOG_TABLES·SENSITIVE_COLUMNS 최신 컬럼 반영),
  `DEEP_CHECKER_GUIDE.md`/`K8S_OPS_CHECKLIST.md`(체커 카탈로그에 누락됐던 `isilon_nfs`·
  `node_health` 반영, in_cluster 배포 산출물 `k8s/superpod/` 명시), `SERVICE_TOPOLOGY_GUIDE.md`
  (`/cluster-graph` 엔드포인트 추가), `KNOWLEDGE_BASE_DESIGN.md`(미채택 설계안임을 명시하는
  구현 결과 노트 추가), `JIRA_기능정리.md`(시점 스냅샷 고지 + 실제 PEP↔Jira 연동 기능인
  Excel/붙여넣기 가져오기·v1.5.1 양방향 push 절 신설 — 기존 문서에 전혀 없던 내용).

### Added
- **Deep Check 참조 가이드 문서**: deep-check 서브시스템의 목적·아키텍처·실행 경로·API·
  체커 카탈로그·확장 방법을 정리한 `docs/DEEP_CHECKER_GUIDE.md` 추가(AI/개발자 참조용).
- **Deep Check 정의 관리 UX 개선**: 정의 목록 검색, 글로벌 정의를 선택 클러스터 전용으로
  복제하는 버튼, 비활성 텍스트 배지, 동적 폼의 boolean 체크박스·list textarea(줄바꿈/콤마)
  위젯을 추가. 운영 점검 콘솔 상세 모달에 실행 단계 타임라인을 노출하고, 실행 시작 실패 시
  toast 로 사유를 표면화.
  - Frontend: `DeepCheckDefinitionForm`/`DeepCheckDefinitionList`/`DeepCheckSettings`/
    `OpsCheckConsolePage` — 잘못된 숫자 입력(NaN)을 null 로 방어, 글로벌 비활성화 시 확인 대화상자.

- **문서-코드 동기화 자동 검사(docs guard)**: 기능 추가 시 문서 갱신이 누락되지 않도록
  `scripts/docs/check_docs_sync.py` 를 추가하고 CI 에 `docs-sync` job 을 신설. App.tsx
  라우트 ↔ `docs/SCREENS.md` 섹션, 라우터/페이지 파일 ↔ `CODE_MAP.md`, `docs/*.md` ↔
  `docs/README.md` 인덱스, frontend/backend 버전 일치를 기계 검사하며, feat/fix PR 이
  앱 코드를 바꾸면서 CHANGELOG/문서를 안 건드리면 실패한다(예외: PR 제목 `[skip-docs]`).
  `.claude/skills/docs-sync` 스킬(변경 유형 → 갱신 문서 매핑)과 PR 템플릿 docs 체크 항목,
  CLAUDE.md "문서 동기화 규칙" 절도 함께 추가.
- **폐쇄망 LLM 아키텍처 문서**: `docs/AIRGAP_LLM_ARCHITECTURE.md` 신설 — 내부 제공
  모델(GLM-5.2)의 vLLM(OpenAI-호환) 서빙 구성, K8s 로그 모니터링–에러 **자동 분석**(조치
  권한 없음, 분석 전용) 파이프라인, PEP 내부 문서(작업 가이드/Q&A/업무 이력) RAG 설계와
  단계별 구현 로드맵/운영 체크리스트를 상세화. `AIRGAP_LLM_NEXUS.md` 와 상호 링크.

### Changed
- **내부 문서 전면 현행화(v1.6.0 기준 감사)**: README(버전 배지 1.0.0→1.6.0, 핵심 기능표에
  VOC/Jira/스프린트/온톨로지/Isilon NFS/Deep Check/서비스 카탈로그/인프라 대장/알림 등
  누락 도메인 보강), CLAUDE.md(저장소 레이아웃·환경변수 표를 config.py 기준 재생성,
  Celery "3회/일" → check-matrix 디스패처 체계로 정정, API/DB 도메인 인덱스 추가),
  CODE_MAP.md(미기재 라우터 47개·페이지 48개 도메인 표 추가, `trends/` 패키지·
  `navConfig.ts` 등 낡은 경로 정정), docs/README.md(누락 색인 6건),
  docs/SCREENS.md(제거된 `/coroot` 섹션 정리, 검증 기준일 헤더 추가).

## [1.6.0] - 2026-07-17

### Added
- **사용자 VOC 게시판 추가**: 사이드바 하단 레일의 "릴리즈 노트" 아이콘 **바로 위**에 "사용자 VOC
  게시판" 아이콘을 추가하고, 클릭하면 릴리즈 노트와 동일한 우측 SidePane 으로 게시판이 열린다.
  사용자가 문의/개선/불만/제안을 남기면 관리자가 답변하고 상태(접수/검토중/완료)를 관리한다.
  전체 공개 board(모두 열람, 수정·삭제는 본인 글 또는 관리자), 👍 공감, 관리자 답변 시 작성자에게
  인앱 알림.
  - Backend: `VocPost` 모델 + `/api/v1/voc` 라우터(CRUD + `POST /{id}/reply` 관리자 답변/상태),
    `user_notify.notify_voc_reply`(작성자 알림), reactions `REACTION_TARGET_TYPES` 에 `voc_post` 추가
    (신규 테이블 자동 생성, 마이그레이션 불필요).
  - Frontend: `VocBoardPanel`(목록/작성/상세/답변 master-detail) + `Sidebar` 레일 아이콘·SidePane,
    `useVoc` 훅, `vocApi`, 타입. 상세에서 기존 `ReactionBar` 재사용(`voc_post`).
- **shadcn MCP 연결 + Base UI 기준 전환**: `frontend/.mcp.json`(shadcn MCP 등록)과
  `frontend/components.json`(shadcn CLI 설정, style `new-york`, Base UI 기본)을 추가해
  이후 컴포넌트 추가 시 레지스트리를 실제로 조회하도록 배선. `Button`/`Card`/`Badge`/
  `Tooltip`/`Dialog` 5종을 `frontend/src/components/ui/`에 도입(Tooltip·Dialog 는
  `@base-ui/react`, Button 은 기존 `@radix-ui/react-slot` 재사용 — 낡은 Radix 버전은
  그대로 두고 신규만 Base UI로 감).
  - 대량 교체 대신 어댑터 방식으로 점진 적용: 기존 `MacCard` 는 API 그대로 두고 내부만
    새 `Card` 위에 재구성(traffic-light dot 은 `variant="mac"` 옵션으로 보존). 대표
    사용처로 `JiraPushDialog`(커스텀 모달 → `Dialog`+`Button`)와 업무 표의 우선순위
    칩(`WorkItemTableRow` → `Badge` dot+텍스트)을 교체해 동작을 증명.
- **운영레벨 커스텀 색상 — 시드 hex → 톤 자동 생성**: 운영레벨 색상이 13개 고정
  프리셋뿐이었는데, 관리자가 임의의 hex 를 지정하면 bg/ring/band/text 4단계 톤을
  자동 산출(`lib/colorTone.ts`, HSL 근사)해 클러스터 아이콘(SVG)과 뱃지(인라인 style)에
  반영하도록 확장. `OperationLevelsManager` 에 커스텀 색상 피커 추가, customHex 미지정
  시 기존 동작 그대로 유지.
- **W3 Health Hero — Bento + Bullet Chart**: Dashboard 상단 4-col 통계 카드를 12-col
  Asymmetric Bento(`HealthHero`)로 교체. 좌측 큰 셀에 SVG Bullet Chart(`ui/BulletChart`,
  3-zone 배경 + 목표선 마커, `role="img"` a11y)로 전체 헬스 %를 표시하고 우측에
  위험/경고/정상/마지막 점검 KPI 4셀 배치.
- **Surface Container 5단계 토큰**: Material Theme Builder 의 surface-container 개념을
  차용해 그림자 대신 톤 차이로 깊이감을 주는 5단계 토큰(`bg-surface-container-lowest`
  ~ `-highest`) 추가 — 기존 "그림자 없는 flat 카드" 철학과 일치.
- **W5+ Sparkline / Heat Map**: PromQL 메트릭 카드 하단에 최근 1시간 추이 Sparkline
  (`ui/Sparkline`, 새 백엔드 range-query 엔드포인트 `/promql/query/{id}/sparkline`)을
  추가. Dashboard 하단에 "Recent Check History" Heat Map(`CheckHistoryHeatmap`,
  cluster×time, hover 시 Tooltip 상세)을 신설 — 이전에 빠져 있던(orphan) 히스토리
  섹션을 대체.
- **W4 접근성 패스**: 사이드바를 건너뛰고 바로 본문(`#main-content`)으로 이동하는
  skip link 추가(Tab 포커스 시 노출). `jsx-a11y/control-has-associated-label` 규칙으로
  전체 코드베이스를 스캔해 icon-only 버튼/빈 테이블 헤더/폼 컨트롤의 접근 가능한 이름
  누락 54건을 25개 파일에서 수정하고, 회귀 방지를 위해 규칙을 상시 활성화. 신규 차트
  컴포넌트(Sparkline)에 sr-only 데이터 표, BulletChart 에는 값이 속한 구간(위험/주의/정상)
  까지 포함한 상세 aria-label 을 추가.

### Fixed
- **Prometheus Insights 섹션이 항상 "Loading..." 에 멈추던 버그**: `/promql/query/all`
  라우트가 `/promql/query/{card_id}` 보다 뒤에 선언돼 있어 UUID 타입 검증이 먼저 실패해
  422 를 반환하고 폴백되지 않았다. 라우트 선언 순서를 바로잡아 해결.
- **`historyApi.getLogs` 의 `pageSize` 파라미터가 항상 무시되던 버그**: axios 요청
  인터셉터의 camelCase→snake_case 변환이 body 에만 적용되고 쿼리 파라미터(`params`)에는
  적용되지 않아, 백엔드가 기대하는 `page_size`/`cluster_id` 대신 `pageSize`/`clusterId`
  가 그대로 전송돼 항상 기본값(20건)만 조회됐다. 파라미터명을 백엔드에 맞게 수정.

### Changed
- **브랜드/상태 raw HEX → 토큰화**: Jira 브랜드색 `#0052CC` 를 `brand.jira` 토큰
  (`--brand-jira`)으로 옮기고 `WorkItemTableRow`/`JiraPushDialog`/`WorkItemDetailPage`
  에서 참조. `NodeDetailPanel` 의 사용률 게이지 raw hex 도 `status.*` CSS 변수로 교체.
- DESIGN_SYSTEM.md §6/§10, CLAUDE.md 의 styling 스택 설명을 "Base UI 기본·Radix 호환 +
  shadcn MCP" 로 갱신하고, W1 raw-HEX DoD 에 3D/canvas/recharts/컬러픽커 화이트리스트를
  명시.

### Added
- **Jira SSO 자동 로그인 — 세션 쿠키 자동 캡처 (수동 복사 제거)**: 참고 프로젝트
  (lake-task-manager)의 "Playwright SSO 세션 재사용"을 PEP 에 구현. 설정 ▸ Jira 연동의
  **"브라우저로 SSO 로그인"** 버튼을 누르면 백엔드가 브라우저를 띄우고, 사용자가 평소처럼
  사내 SSO 로그인만 마치면 세션 쿠키를 자동으로 캡처·저장한다(토큰/쿠키 직접 복사 불필요).
  캡처한 쿠키는 기존 `auth_type='sso'` REST 경로로 가져오기·되쓰기에 그대로 쓰인다. 기존
  PAT/수동 쿠키 등록은 "수동 등록" 대체 수단으로 유지.
  - Backend: `services/jira_sso_service.py`(`capture_sso_session` — Playwright 헤디드 로그인 +
    myself 폴링 + 호스트 범위 쿠키 헤더 빌드, 전 예외 fail-safe), `POST /jira/sso/login`
    (`asyncio.to_thread` 로 블로킹 로그인 실행 후 쿠키 검증·저장), `auth_type` 에 'sso' 추가,
    `requirements-sso.txt`(optional) 에 playwright 추가 — 기본 배포 이미지에는
    설치하지 않는다(아래 Fixed 참고).
  - Frontend: `JiraIntegrationPanel` 에 SSO 로그인(권장) 블록 + 수동 등록 접이식 섹션.
  - 배포 주의: 헤디드 브라우저라 백엔드 호스트에 표시 가능한 디스플레이 필요(헤드리스
    K8s 면 Xvfb/noVNC 등 원격 화면 계층이 추가로 필요).
- **Jira 양방향 반영 — 편집 내용 되쓰기(제목/설명/우선순위)**: 업무 상세의 "Jira 반영"이
  기존에는 칸반 상태 transition + 코멘트만 보냈는데, PEP 에서 편집한 **제목(summary)·
  설명(description)·우선순위(priority)** 도 연결된 Jira 이슈에 `PUT /rest/api/2/issue/{key}`
  로 되쓰도록 확장. 클릭 시 무엇이 반영되는지 보여주는 확인 다이얼로그(`JiraPushDialog`)와
  선택 코멘트를 추가하고, Jira 쪽이 더 최신이면 충돌 안내 후 강제 반영을 지원한다.
  담당자(assignee)는 이름 역매핑이 불안정해 반영에서 제외, 우선순위는 프로젝트별 스킴
  차이를 감안해 best-effort(실패 시 나머지는 정상 반영).
  - Backend: `JiraService.update_issue()`, `PEP_PRIORITY_TO_JIRA`/`strip_issue_key_prefix`
    헬퍼, `push_to_jira` 확장, `JiraPushRequest.push_fields`/`JiraPushResult.fields_updated`.
  - Frontend: `JiraPushDialog` 신설, `WorkItemDetailPage` 의 원클릭 push → 다이얼로그로 교체.
- **Jira 가져오기 — 세션 쿠키 인증 방식 추가**: PAT(Personal Access Token) 발급이 막힌 SSO
  환경을 위해, 사용자가 사내 브라우저로 Jira 에 로그인한 뒤 세션 쿠키를 복사해 등록하면 그
  쿠키로 이슈를 가져올 수 있게 했다. 설정 ▸ Jira 연동에서 "Personal Access Token"과
  "세션 쿠키(SSO)" 중 선택하고, 쿠키 얻는 방법(개발자 도구 ▸ Network ▸ Request Headers 의
  Cookie 복사) 안내를 함께 제공한다.
  - Backend: `UserJiraCredential.auth_type` 컬럼 추가(`_safe_add_column` 마이그레이션),
    `JiraService` 가 `auth_type='cookie'` 일 때 `Cookie` 헤더 + XSRF 회피용
    `X-Atlassian-Token: no-check` 로 REST 호출. 자격 저장/테스트/가져오기/push 경로 모두 반영.
  - Frontend: `JiraIntegrationPanel` 에 인증 방식 토글·쿠키 입력(textarea)·안내 추가,
    `types`/`api`/`useJira` 에 `authType` 전달.

## [1.5.1] - 2026-07-16

### Added
- **NFS 모니터링(Isilon) — NAS 서버 SSH 기반 신규 화면·점검 추가**: K8s 가 마운트해서 쓰는
  NFS 를 Isilon(OneFS) NAS **서버 쪽**에서 점검한다. 좌측에서 Isilon 서버를 선택하면 `isi`
  명령 수집 결과(Export/마운트, 쿼터·용량, 클라이언트/성능, 노드 health)와 K8s PV(`spec.nfs`)↔
  Isilon export 매칭(누락 감지)을 보여주는 전용 페이지(`/isilon-nfs`, 스토리지 그룹)를 추가.
  같은 수집 로직을 쓰는 `isilon_nfs` deep checker 를 등록해 운영 점검 콘솔·cron·알림에도 통합했다
  (기본 비활성, 권장 15~30분).
  - **NAS 무부하 설계**: 읽기전용 `isi` 명령만 허용(변경 동사·셸 메타문자·`--repeat` 등 거부),
    한 수집당 SSH 세션 1개로 직렬 실행, 서버별 60초 TTL 캐시(강제 재수집은 명시적 새로고침만).
  - **isi 명령 커스텀 등록**: 수집 명령을 DB(`isilon_commands`)로 관리 — 기본 명령도 시드되어
    OneFS 버전/환경에 맞게 편집·비활성·추가 가능(페이지의 "isi 명령 관리" 모달).
  - Backend: `IsilonServer`/`IsilonCommand` 모델(+`_run_migrations` 보강, 자격증명은 `secret_box`
    암호화 저장·백업 마스킹), `isilon_service`(검증·캐시·수집), `isilon_nfs` deep checker + registry,
    `/api/v1/isilon-nfs/*` 라우터(서버·명령 CRUD, 연결 테스트, `/overview`), builtin 명령 시드.
  - Frontend: `IsilonNfsPage` + 서버/명령 관리 모달, `useIsilonNfs` 훅, `isilonNfsApi`, 타입,
    사이드바 스토리지 그룹에 `NFS 모니터링` 등록.

### Fixed
- **Deep Check ingest 무인증 차단**: `SUPERPOD_INGEST_TOKEN` 미설정 시 `/deep-check/ingest`
  를 fail-closed(503)로 거부하고, 토큰 비교를 `secrets.compare_digest`(상수시간)로 변경해
  임의 결과 주입·타이밍 공격을 차단.
- **Deep Check 실행/정의 권한 강화**: 정의 생성/수정/삭제/Test, `POST /deep-check/run/{id}`,
  운영 점검 실행을 operator 이상으로 제한(컨트롤플레인 exec·파드 생성 유발 동작 보호).
- **Deep Check 부하/안정성**: `POST /deep-check/run/{id}` 를 Celery 백그라운드로 전환(504
  방지, worker 부재 시 동기 폴백), `deep_check_results` 리텐션 정리 태스크 추가(매일 03:10),
  `pod_to_pod` 임시 프로브 파드 명시 삭제로 누수 방지, 결과 자동연결을 최근 회차(6h)로 제한.
- **Deep Check 판정 정확성**: `cert_expiry` 가 연/주 단위 잔여기간(CA 인증서 등)을 놓치던
  정규식을 duration 파서로 교체, `etcd_defrag` 파싱 실패를 warning→pending 으로 정정,
  `pod_to_pod` 의 신뢰 불가한 밀리초 계측 제거. ingest 클라이언트 TLS 검증 옵션화.

## [1.5.0] - 2026-07-15

### Added
- **운영 노트(운영관리) — DL 링크 추가**: 운영 노트(`/ops-notes`)에 기존 Confluence
  링크와 나란히 "DL 링크"(Data Lake 등 참고 자료) 필드를 추가. 등록/수정 폼, 목록 테이블
  작업 컬럼, 카드 보기 푸터, 상세 읽기 화면에 모두 노출된다.
  - Backend: `OpsNote` 모델에 `dl_url` 컬럼 추가(`_safe_add_column`으로 마이그레이션),
    schema/router 반영.
  - Frontend: `OpsNoteForm.tsx` 에 `ConfluenceUrlInput` 재사용으로 DL 링크 입력 추가,
    `OpsNoteTable.tsx`/`OpsNoteReadView.tsx`/`OpsNotesPage.tsx`(카드 보기)에 링크 노출.

## [1.4.0] - 2026-07-14

### Added
- **담당자별 진행 현황(주간) 스윔레인 — 상태 막대 투명도 + 글자색 커스터마이즈**: 홈
  "담당자별 진행 현황" 주간 탭의 상태 막대(완료/진행중/검토/Todo/Backlog)를 Settings →
  "화면 UI 설정" → 홈 화면 설정에서 배경 투명도(0~100% 슬라이더)와 막대 안 글자색(색상
  피커, 기본값 흰색)으로 조절 가능. 사용자별 localStorage 저장, 범례 스와치도 동일하게
  반영.
  - Frontend: `stores/homeStore.ts`(`weeklyBarOpacity`/`weeklyBarTextColor`),
    `WeeklyStatusTimeline.tsx`(Tailwind 그라데이션 클래스 → hex 기반 `rgba()` inline
    style 로 전환), `SettingsPage.tsx` 슬라이더/색상 피커 UI.
- **업무관리 게시판 — Jira/Confluence 링크 컬럼 추가**: `WorkItem` 모델에는 이미
  `jiraUrl`/`confluenceUrl` 필드가 있어 업무 등록/수정 폼과 상세 보기에서는 편집·확인이
  가능했지만, 게시판 목록(테이블)에는 (Jira API 연동으로 채워지는) `jiraIssueKey` 뱃지
  외엔 노출 위치가 없었다 — 컬럼 관리에서 켤 수 있는 "Jira 링크"/"Confl. 링크" 컬럼을
  추가해 수동 입력/Jira Excel 미리보기 등 어떤 경로로 채워졌든 클릭 한 번으로 열 수 있게
  했다(기본은 숨김).
  - Frontend: `components/work-items/workItemColumns.ts`(`jiraLink`/`confluenceLink`
    컬럼 메타 추가), `WorkItemTableRow.tsx` 셀 렌더링 추가.
- **PEP 서비스 / APP 서비스 사이드바 아이콘 추가**: "지식/분석" 아이콘을 "PEP 서비스"로
  이름·개념 변경(Runtime/Catalog/Workflow/JupyterLab 등 상위 카테고리 → 하위 서비스
  2단 네비게이션)하고, 동일 구조의 "APP 서비스" 아이콘을 신규 추가(빈 카테고리로 시작,
  Settings 에서 직접 등록). 상위 카테고리는 Settings → "서비스 카테고리"에서 관리자가
  자유롭게 추가/편집/비활성화할 수 있다(PEP builtin 4개는 삭제 불가). 기존 LAKE 서비스
  시스템을 확장해 재사용 — 신규 필드로 도메인(pep/app)과 상위 카테고리를 부여했다.
  지식 허브(`/docs`)는 코드/데이터 그대로 유지되며 직접 URL 접근으로만 남는다.
  - Backend: 신규 `ServiceCategory` 모델 + `/api/v1/service-categories` CRUD 라우터.
    `LakeServiceType`/`LakeService` 에 `domain`/`category_id` 컬럼 추가(`_safe_add_column`),
    부팅 시 PEP builtin 카테고리 4개 자동 시드 + 기존 8개 builtin 타입 category_id 백필.
  - Frontend: `ServiceDomainCatalog`(카테고리 레일 + 서비스 카드), `/pep-services`,
    `/app-services` 라우트, Settings `ServiceCategoryManager`, `LakeServiceTypeManager` 에
    도메인/카테고리 필드 추가.
- **홈 "플랫폼 현황" 매트릭스 전면 개편**: `InfraHealthBar`/`DailyCheckReviewPanel`/
  `IncidentMiniPanel` 세로 스택 대신, 행(점검 항목) × 열(등록된 클러스터) 매트릭스로
  교체 — 셀 클릭 시 기간별 트렌드 차트 + 변경 이력 상세 모달. 점검 항목은 사용자가
  추가/삭제/재정렬 가능(기본값으로 기존 자동 점검 전부 시드), AiStor/NFS/N-W 스위치처럼
  자동 체커가 없는 항목은 수동 입력 타입으로 등록. 이력 보관 주기는 별도 설정(DB 용량
  고려) 후 자동 정리.
  - Backend: `models/check_matrix.py`(`CheckMatrixItem`/`Schedule`/`Result`/`ResultLog`),
    `routers/check_matrix.py`, `services/check_matrix_service.py`, `Cluster.check_cron_expr`.
  - Frontend: `components/platform-status/{PlatformStatusMatrix,CheckMatrixCellDetailModal,
    CheckMatrixItemFormModal,CheckMatrixSettingsModal}`, `hooks/useCheckMatrix.ts`.

### Changed
- **점검 스케줄 체계 완전 대체**: 하루 3회(09/13/18시) 하드코딩 + `CheckSchedule`
  온오프 플래그를 제거하고, "플랫폼 현황" 매트릭스에서 클러스터별/항목별 cron 을 직접
  관리하도록 변경. `Cluster.status` 산정에 쓰이는 핵심 점검(API 서버 응답시간)은
  기존 `DailyChecker.run_daily_check()` 를 그대로 재사용해 authority/AI 리뷰 파이프라인은
  무변경, 나머지 deep_check/addon 항목은 항목×클러스터 단위로 독립 스케줄(5분 미만
  간격 거부).
  - Backend: `celery_app.py`(`run_check_matrix_dispatch`/`run_check_matrix_log_purge` 가
    `run_scheduled_check`/`run_scheduled_single_check`/`run_deep_check_all` 대체).

### Removed
- **`CheckSchedule`(아침/점심/저녁 온오프) 모델 및 `GET/PUT /daily-check/schedule/{cluster_id}`
  API 제거** — 프론트에서 실제로 쓰이지 않던 기능(실제 시각은 항상 하드코딩값이었음).
  `check_schedules` 테이블 자체는 드롭하지 않음(비파괴 마이그레이션).

### Fixed
- **우측 슬라이드 패널(릴리즈 노트 / 계정 메뉴)이 오버레이 대신 메인 UI 안에 그대로
  노출되던 문제**: `SidePane` 의 `<aside>` 에 `fixed` 와 `relative` 클래스가 동시에
  들어가 있어 Tailwind 유틸리티 우선순위상 `relative` 가 이겨 실제 `position` 이
  `relative` 로 계산됐다 — `translate-x-full`(닫힘 상태) 오프셋이 뷰포트 기준이 아닌
  일반 문서 흐름 기준으로 적용되면서, 로그인 직후 두 패널이 항상 화면 중앙 부근에
  나란히 "튀어나온" 것처럼 보였다. 중복된 `relative` 클래스를 제거해 `fixed`(이미
  absolute 자손의 containing block 역할도 겸함) 하나만 남기는 것으로 해결.
  - Frontend: `components/common/SidePane.tsx`.
- **업무 등록/수정 폼에 "공통업무" 체크박스가 없던 문제**: `WorkItem.allAttendees` 필드는
  백엔드·타입·상세보기 배지·홈 "전체" 카드 필터까지 전부 연결돼 있었지만, 정작 등록/수정
  폼에 이 값을 켤 수 있는 UI 컨트롤이 없어 사용자가 지정할 방법이 없었다(state 는 있지만
  어떤 `onChange` 도 호출하지 않는 죽은 필드). `WorkItemForm.tsx` 에 체크박스를 추가해
  실제로 지정 가능하도록 수정. 표시 문구는 "전체 참석"(전원이 반드시 참석해야 하는 것처럼
  오해될 수 있음) 대신 실제 의미에 맞게 "공통업무"(특정 담당자 개인 업무가 아닌 파트 공통
  업무)로 표기(`👥 공통업무`, 필드명/데이터는 그대로 유지).

## [1.3.1] - 2026-07-13

### Changed
- **`ClusterSidebar` iconOnly 레일 — S/M/L 크기 토글을 드래그 리사이즈로 교체**: 1.3.0 의
  작게/보통/크게 3단계 토글 대신, 레일 우측 가장자리를 드래그해 폭을 자유롭게(48~120px)
  조절하는 방식으로 변경 — 아이콘이 레일 폭을 거의 그대로 채우도록(레일↔아이콘 여백을
  고정 6px 로 최소화) 만들어, 레일을 늘리면 아이콘도 그만큼 커 보이게 했다. 더블클릭으로
  기본값(64px) 복귀, 사용자별 localStorage 영속.
  - Frontend: `ClusterSidebar.tsx` `iconSizeFor()`(레일 폭→버튼/이미지/아이콘/도트 비율
    계산) + 기존 `ResizeHandle` 재사용. `stores/sidebarStore.ts` `clusterIconRailWidth`
    (기존 `clusterIconRailSize` 프리셋 대체).

### Removed
- **주간 타임라인 "색 반전" 토글 제거**: 상태 막대(박스) 배경/글씨 색을 반전하던
  기능을 제거 — 대신 주 이동 툴바(월/날짜범위)와 요일 헤더 글씨색을 테마와 무관하게
  고정 검정계열(`text-slate-700/800`)로 바꿔 반전 없이도 가독성을 확보.
  - Frontend: `WeeklyStatusTimeline.tsx`.

## [1.3.0] - 2026-07-13

### Added
- **클러스터 아이콘 빌더 — 업무명/운영타입/속성/지역 4개 밴드 구조로 개편**: 기존
  이니셜+환경색+지역 3요소 조합을 위→아래 4개 가로 밴드(1층 업무명, 2층 운영타입, 3층
  속성, 4층 지역)로 재구성. 속성(3층)은 `[업무명]-[운영타입]-[속성]` 표준 클러스터
  이름 규칙(클러스터 이름 표준화 도구와 동일 파싱)의 3번째 세그먼트(클러스터 기능 —
  예: computing/storage)를 자동 추출해 프리필. 4개 밴드는 운영등급 색 토큰 하나를
  명도만 달리해(운영타입 밴드가 가장 진한 강조색) 통일감 있게 표시.
  - Frontend: `lib/clusterIconBuilder.ts` `buildClusterIconSvg()` 재작성 +
    `suggestAttribute()`/`suggestOpTypeLabel()` 추가, 신규 `lib/clusterName.ts`
    (표준 이름 파싱 — `StandardizeClusterNamesModal` 과 공유), `ClusterIconPicker`
    빌더 탭 입력 폼 4개 필드로 확장.
- **`ClusterSidebar` iconOnly 레일 — 아이콘 크기 확대 + S/M/L 크기 조절**: 40px 버튼
  안에 24px 이미지만 차지해 여백이 커 보이던 문제 해결 — 기본 크기를 48px 버튼/34px
  이미지로 키우고, 레일 상단에 작게/보통/크게(S/M/L) 토글을 추가해 사용자가 취향껏
  조절 가능(사용자별 localStorage 저장). 아이콘 없는 클러스터의 status 아이콘(lucide)·
  이모지 아이콘도 같은 비율로 함께 커진다.
  - Frontend: `ClusterSidebar.tsx` — `ICON_RAIL_SIZE_PRESETS`, `IconRailButton` 픽셀
    기반 동적 크기. `stores/sidebarStore.ts` `clusterIconRailSize` 영속화.

### Fixed
- **인프라 토폴로지(`/infra-topology`) — 클러스터 선택이 표준 사이드바 대신 레거시
  가로 탭이었던 문제**: 클러스터를 클릭해도 다른 클러스터 페이지처럼 좌측 아이콘
  사이드바가 뜨지 않고 상단 버튼 탭만 있던 것을 `ClusterSidebar iconOnly` 표준
  패턴으로 마이그레이션.
  - Frontend: `InfraTopologyPage.tsx`.
- **릴리즈 노트 패널 — 요약 텍스트가 잘려 스크롤해야 보이던 문제**: 고정 480px 폭에서
  버전별 요약이 한 줄 말줄임(truncate)으로 잘려 전체 내용을 볼 수 없었다 → 기본 폭을
  640px 로 넓히고, 요약 텍스트를 말줄임 대신 줄바꿈(wrap)으로 바꿔 기본 상태에서도
  잘림 없이 표시. 왼쪽 가장자리를 드래그하면 420~1100px 범위로 추가 확장 가능(사용자별
  localStorage 영속).
  - Frontend: `SidePane.tsx` 에 범용 `resizable`/`widthStorageKey`/`minWidth`/`maxWidth`
    prop 추가(기존 `ResizeHandle` 재사용, 다른 SidePane 사용처는 옵트인이라 영향 없음),
    `ResizeHandle` 의 `side` 를 `'left'` 도 지원하도록 확장, `ReleaseNotesPanel.tsx`
    요약 미리보기 `truncate` → `break-words`, `Sidebar.tsx` 에서 활성화.

## [1.2.0] - 2026-07-09

### Added
- **홈 "담당자별 진행 현황" — "주간"(담당자 기준) 탭에도 접기/더보기 적용**: 담당자 탭에만
  있던 "인당 표시 5개 제한 + 더보기" 정책을 주간 탭의 담당자 기준 스윔레인 뷰에도 확장 —
  겹치는 업무가 많아 sub-lane 이 5개를 넘는 담당자는 처음 5개 lane 만 보이고 "+N건 더…"
  버튼으로 나머지를 펼치거나(클릭 시 "접기"로 되돌림) 다시 접을 수 있어, 특정 담당자의
  업무가 몰려도 패널 전체 높이가 과도하게 늘어나지 않는다.
  - Frontend: `WeeklyStatusTimeline.tsx` — `LANE_LIMIT`(5) + 담당자별 펼침 상태(`expandedAssignees`).
- **클러스터 아이콘 빌더**: 사이드바에서 클러스터를 한눈에 구분하기 어려운 문제 해결 —
  서비스 이니셜(이름에서 자동 추출) + 환경색(운영등급: 운영=빨강/스테이지=주황/개발=파랑,
  Settings 운영등급 색 설정 연동) + 하단 지역 약어 밴드(이천/용인/청주/우시 등) + k8s 휠
  워터마크를 조합한 SVG 아이콘을 생성. 아이콘 선택창에 "빌더" 탭 추가(실시간 미리보기,
  모든 값 편집 가능, 사각/원형), Settings ▸ 클러스터 탭에 **"아이콘 일괄 생성"** 버튼
  (아이콘이 비어있는 클러스터만 자동 생성 — 기존 아이콘은 유지). SVG data URL 로 기존
  icon 저장 형식을 그대로 사용해 백엔드 무변경, 모든 렌더 위치(사이드바/테이블/설정)
  즉시 반영.
  - Frontend: 신규 `lib/clusterIconBuilder.ts`, `ClusterIconPicker` 빌더 탭, `SettingsPage`.
- **`scripts/redeploy.sh` — Deployment 이름만으로도 재배포 가능**: `-t` 옵션과 함께 쓰는 target 을
  기존 `<deployment>:<container>` 뿐 아니라 `<deployment>` 이름만으로도 지정 가능(예:
  `backend frontend`) — 컨테이너가 정확히 1개인 Deployment 는 자동 판별하고, 여러 개면 자동 판별
  불가 사유와 함께 명시적으로 지정하라는 에러 메시지를 출력한다. v1.1.0 의 `-t` 옵션에 이어지는
  개선.
- **아이콘 picker — Airflow / Spark / JupyterHub / JupyterLab / StarRocks / CI-CD 아이콘 추가**:
  클러스터 · 서비스 카탈로그 아이콘 선택창(오픈소스 / CNCF 그룹 + 기본 그룹)에서 LAKE 계열
  OSS 로고와 일반 CI/CD 파이프라인 아이콘을 고를 수 있게 추가. 요청된 항목 중 Cilium/
  Keycloak/Nexus/Prometheus/Grafana/MinIO(AIStor)는 이미 등록되어 있어 그대로 재사용된다.
  Airflow/Spark 는 simple-icons 공식 로고, JupyterHub/JupyterLab 은 두 프로젝트가 공유하는
  동일한 Jupyter 로고. StarRocks 는 simple-icons 에 등록되어 있지 않아 공식 사이트
  (docs.starrocks.io) 의 원본 다색(골드+틸) 로고 SVG 를 직접 이식. CI/CD 는 특정 브랜드가
  아니라 lucide `Waypoints`(파이프라인 단계 형태) 아이콘을 범용으로 매핑.
  - Frontend: `lib/brandIcons.ts` — `BRAND_ICONS.Airflow/Spark/JupyterHub/JupyterLab/StarRocks`
    (+ 다색 SVG 전용 `brandMulti()` 헬퍼 신설), `lib/clusterIcons.ts` — `CLUSTER_ICON_OPTIONS['CI/CD']`.
- **Jira Excel 가져오기 — 복사·붙여넣기(TSV)로도 가져오기 가능**: 파일 업로드 없이 Jira
  이슈 목록/엑셀 표를 마우스로 드래그해 복사한 뒤 그대로 붙여넣어 가져올 수 있는 모드를
  추가. 파일 업로드와 동일한 헤더 자동 탐색·담당자 매칭 로직(`_extract_jira_rows`)을
  공유한다.
  - Frontend: `JiraExcelImportPage.tsx` — `ViewModeBar` 로 파일 업로드/붙여넣기 전환,
    `jiraApi.importPaste()`.
  - Backend: `POST /api/v1/jira/import/paste` (`JiraExcelPasteRequest`) — `routers/jira.py`.
- **홈 "담당자별 진행 현황 — 주간" 탭(WeeklyStatusTimeline) 밀도 개선 + 기본 탭 복귀**:
  담당자 기준 스윔레인 뷰에도 "담당자" 탭(MemberTodayTodos)과 동등한 표시 제한/펼치기를
  갖춰 기본 탭을 다시 '주간'으로 되돌렸다.
  - 담당자별 기본 5건만 표시 → "+N건 더보기"로 펼치고, 펼친 뒤에는 "접기"로 다시 접을 수
    있음.
  - 이번 주 전체 업무를 모은 "전체" 요약 행을 항상 목록 최상단(로그인 본인 행보다도 위)에
    강조 표시.
  - 화면당 표시할 담당자(행) 수를 툴바에서 조절 가능(기본 20명, 옵션 10/20/30/50 —
    사용자별 localStorage 저장), 라인 밀도(레인 높이 32→24px)와 글씨 크기를 줄여 스크롤
    없이 더 많은 담당자가 한 화면에 보이도록 개선.
  - Frontend: `WeeklyStatusTimeline.tsx`(`ASSIGNEE_ITEM_LIMIT`, `ROWS_LIMIT_OPTIONS`,
    `TEAM_ROW_NAME`), `HomePage.tsx`(`weeklyTab` 기본값 `'week'`로 변경).
- **Jira Excel 가져오기 — "업무 관리에 저장" 버튼**: 미리보기(파일 업로드/붙여넣기)가 성공하면
  헤더에 저장 버튼이 나타나고, 클릭하면 그 자리에서 다시 파일을 읽지 않고 미리보기 행을
  그대로 PEP 업무 관리 게시판(work_items)에 매핑 저장한다. 라이브 JQL 가져오기와 달리
  `jira_issue_id` 가 없어 `jira_issue_key` 로 dedup(재저장 시 갱신), `type`/카테고리는
  `jira_service.map_issue_type()` 재사용, 상태는 텍스트 매칭으로 kanban 상태 추정. 저장 후
  생성/갱신/스킵 건수 배너 + 업무 관리 게시판 바로가기 링크 노출.
  - Frontend: `JiraExcelImportPage.tsx` — 저장 버튼/결과 배너, `jiraApi.importSaveToBoard()`.
  - Backend: `POST /api/v1/jira/import/excel/save`(`JiraExcelSaveRequest`, `require_operator`)
    — `routers/jira.py` `import_excel_save()`, `_map_excel_status_to_kanban()`.

### Fixed
- **Jira Excel 가져오기 — `.xls` 업로드 시 "Expected BOF record" 오류**: Jira 의
  "엑셀(전체 필드)" 내보내기는 확장자만 `.xls` 일 뿐 실제 내용은 HTML 테이블(구버전 Excel
  호환용)이라, 진짜 OLE2 바이너리만 지원하는 xlrd 가 즉시 실패했다 → 업로드된 `.xls` 파일이
  HTML 인지 먼저 감지해 표준 라이브러리 `html.parser` 기반 테이블 추출기로 파싱(신규
  의존성 없음). 진짜 바이너리 `.xls` 는 기존 xlrd 경로 그대로 유지.
  - Backend: `routers/jira.py` `_looks_like_html()`/`_read_html_table_rows()`.
- **홈 "담당자별 진행 현황" — 인당 표시 개수 제한(기본 5개, 더보기)이 적용 안 되던 문제**:
  이 기능은 `MemberTodayTodos`(패널의 "담당자" 탭)에만 구현돼 있었는데, 패널의 기본 탭이
  "주간"(`WeeklyStatusTimeline` — 간트 스윔레인 뷰, 인당 표시 제한 없음)으로 설정돼 있어
  대부분의 사용자가 제한이 적용된 뷰를 아예 보지 못했다 → 기본 탭을 "담당자"로 변경.
- **Jira Excel 가져오기 — 헤더가 1행이 아니면 "필수 컬럼을 찾을 수 없습니다" 오류**: 제목행/빈
  행이 표 위에 끼어 있어 실제 `Key`/`Summary` 헤더가 2~4번째 행에 오는 엑셀은 무조건 실패했다
  → 첫 행만 보던 것을 최대 5행까지 순서대로 후보로 살펴 key/summary 를 모두 찾은 첫 행을
  헤더로 채택하도록 변경. 그래도 못 찾으면 에러 메시지에 스캔한 각 행의 헤더 후보를 함께 노출.
  - Backend: `routers/jira.py` `import_excel()` — `_EXCEL_HEADER_SCAN_ROWS`.
- **Jira Excel 가져오기 — HTML 기반 `.xls` 에서 표가 2개 이상이면 "최대 2행까지 확인" 오류
  (위 수정의 실제 근본 원인)**: `.xls` 확장자지만 실제로는 HTML 표인 Jira "엑셀(전체 필드)"
  내보내기 파서가 **문서의 첫 `<table>` 하나만** 읽도록 하드코딩돼 있었다. Jira 내보내기가
  요약/메타 정보를 담은 작은 표를 실제 이슈 목록 표보다 앞에 두거나(형제 표), 레이아웃용
  바깥 표 안에 실제 이슈 표를 중첩시키는 구조면, 작은 첫 표(예: 2행)만 읽고 진짜 데이터
  표는 통째로 무시된 채 "필수 컬럼을 찾을 수 없음" 이 났다 → 파서를 테이블 스택 기반으로
  다시 짜 문서 안의 모든 표(중첩 포함)를 각각 독립적으로 추출하도록 변경, 헤더 탐색도 표
  하나가 아니라 발견된 모든 표를 순서대로 확인해 Key/Summary 헤더를 가진 첫 표를 사용하도록
  확장. 파일 업로드/붙여넣기 공통 로직 `_extract_jira_rows()` 로 통합.
  - Backend: `routers/jira.py` `_JiraHtmlTableExtractor`(스택 기반 재작성) → `_read_html_tables()`,
    `_find_header_in_rows()`, `_extract_jira_rows()`.
- **로그인 시 홈 기본 화면이 이전 세션의 "플랫폼 현황" 상태를 물려받던 문제**: 로그인마다 홈
  모드를 항상 "업무 현황"으로 리셋하도록 변경(로그인 후 토글은 그대로 가능).
  - Frontend: `stores/authStore.ts` `setSession()`.
- **주간 타임라인 "색 반전" 토글 — 의도와 다르게 카드 전체 배경/텍스트가 반전되던 문제**:
  본래 의도는 상태 막대(업무 박스)의 배경색과 그 안의 글씨색을 반전하는 것인데, 카드
  surface 토큰(배경/테두리/보조색 등)을 통째로 어두운 팔레트로 덮어써 타임라인 전체
  분위기가 바뀌었다 → 카드 레벨 오버라이드를 제거하고, 각 상태 막대 버튼에만 Tailwind
  `invert`(filter: invert) 를 조건부로 적용해 그 막대의 배경 그라데이션과 글씨색만
  반전되도록 정정.
  - Frontend: `WeeklyStatusTimeline.tsx`(상태 막대 버튼 className), `index.css`(불필요해진
    `.timeline-color-invert` 규칙 제거).
- **Jira Excel 가져오기 — Description/Environment 셀에 이스케이프된 HTML 태그가 그대로
  노출**: Jira 의 HTML 기반 내보내기는 rich-text 필드를 이스케이프된 HTML(예:
  `&lt;p dir="auto"&gt;...&lt;/p&gt;`)로 담는 경우가 있는데, 파서가 엔티티를 복원하는
  과정에서 `<p dir="auto">...` 처럼 태그가 그대로 텍스트로 남아 화면에 보였다 → 태그를
  제거하고 순수 텍스트만 남기도록 정정. Created 필드도 시간까지 표시되던 것을 날짜만
  보이도록 변경(HTML 텍스트 날짜/네이티브 Excel 날짜 셀 모두 지원).
  - Backend: `routers/jira.py` `_strip_inline_html()`, `_excel_date_only()`/`_parse_excel_date()`.
- **아이콘 picker — 브랜드 로고가 실제 브랜드 색이 아니라 단색(currentColor)으로 표시되던
  문제**: Kubernetes/Prometheus/Cilium/Keycloak 등 simple-icons 기반 아이콘이 전부
  `fill: currentColor` 라 주변 텍스트 색을 그대로 물려받아 브랜드를 구분하기 어려웠다 →
  simple-icons 가 아이콘마다 제공하는 공식 브랜드 hex 컬러(`si.hex`)로 채우도록 변경, 항상
  실제 로고 색으로 표시된다(StarRocks 는 이미 다색 원본이라 영향 없음).
  - Frontend: `lib/brandIcons.ts` `brand()` — `fill: currentColor` → `fill: #${si.hex}`.

## [1.1.0] - 2026-07-09

### Added
- **당일 스케줄 — 담당자 순환 전환**: "나만" 버튼이 로그인 유저의 실명으로 표시되고, 양옆 화살표로
  다른 담당자를 순환 선택해 그 사람의 당일 일정만 볼 수 있다("전체" 토글은 그대로 유지). 선택 상태는
  사용자별 localStorage 에 저장(구버전 나만/전체 값과 하위호환).
  - Frontend: `DayScheduleBoard.tsx` — `useAssignees()` 로 전체 담당자 목록 조회.
- **업무 현황 홈 — 주간 타임라인 "업무 등록" 팝업화**: 홈페이지 "담당자별 진행 현황" 주간 탭의
  "업무 등록" 버튼이 별도 페이지로 이동하지 않고 팝업(`WorkItemFormModal`)으로 바로 뜬다(업무 관리
  페이지와 동일한 패턴).
  - Frontend: `WeeklyStatusTimeline.tsx`.
- **`scripts/redeploy.sh` — 태그만 지정하는 `-t` 옵션 추가**: 매번 전체 이미지 참조를 입력하지
  않아도, `-t <tag>` 로 태그만 주면 각 `<deployment>:<container>` 의 현재 배포 이미지에서
  저장소 경로(레지스트리+repo)를 그대로 읽어와 태그만 바꿔친다. 레지스트리 포트(`host:5000/...`)나
  다이제스트 고정(`@sha256:...`) 이미지도 안전하게 처리. 기존 전체 이미지 참조 방식도 그대로 유지.
- **Jira Excel 가져오기 — 레거시 `.xls` 지원**: 기존 `.xlsx`/`.xlsm` 뿐 아니라 Excel 97-2003
  바이너리 형식(`.xls`)도 업로드 가능. 신규 라이브러리 `xlrd` 를 확장자 기준으로 분기 사용하고,
  헤더 매칭·담당자 매칭 등 파싱 이후 로직은 `.xlsx` 경로와 완전히 공유(행을 동일한 값-튜플
  형태로 정규화).
  - Backend: `xlrd==2.0.1` 추가, `routers/jira.py` `_read_xls_rows()`(날짜 셀→`datetime` 변환
    포함) + `import_excel` 확장자 분기.
- **freelens 파리티 — 파드 로그 뷰어 고도화**: SSE 실시간 스트림은 유지하면서 컨테이너 드롭다운
  (init 포함, `kubectl.kubernetes.io/default-container` 어노테이션 존중), previous(재시작 전) 로그,
  타임스탬프·word-wrap 토글, 검색(정규식 옵션·prev/next·하이라이트), 다운로드(보이는 로그/전체),
  react-virtuoso 가상화(버퍼 5천→2만 줄) 추가. K8s 관리 콘솔 파드 목록의 "로그" 버튼에서
  `?namespace=&pod=` 딥링크로 자동 시작.
  - Backend: `analyze.py` 로그 스트림에 `timestamps`/`since_seconds` 파라미터, 신규
    `GET .../pods/{pod}/containers`·`GET .../logs/download`(10MB 상한).
  - Frontend: 신규 `PodLogStream` 컴포넌트, `LogViewer` 의 ANSI strip·토큰 컬러를 `logLine.tsx` 로
    추출해 공유.
- **freelens 파리티 — xterm.js TTY 터미널**: 파드 터미널을 라인 기반 입력에서 xterm.js 진짜 TTY 로
  교체 — vi/top 등 풀스크린 앱 동작, 창 크기 변경 시 K8s exec resize 채널로 반영, 멀티컨테이너
  드롭다운. 권한(admin/operator)·감사로그·세션 상한은 기존 그대로.
  - Backend: `k8s_exec.py` WS 인바운드를 JSON 프로토콜(`stdin`/`resize`)로 확장(비 JSON 프레임은
    stdin 취급 — 하위호환). Frontend: `PodTerminal` xterm 재작성(deps `@xterm/xterm`, `@xterm/addon-fit`).
- **freelens 파리티 — Pods 목록 컬럼 확장**: CPU/MEM 즉시 사용량(metrics-server, 없으면 `-`+안내),
  Warning 이벤트 아이콘(건수·최신 reason 툴팁), 로그 바로가기 버튼. Backend 는 파드 목록과
  메트릭·이벤트를 병렬 best-effort 조회.
- **freelens 파리티 — 상세 드로어 이벤트 탭**: 리소스 상세 슬라이드오버에 관련 이벤트(involvedObject
  기준, 15초 자동 갱신) 탭 추가, workload 요약에 Conditions 섹션 추가.
  - Backend: `GET /k8s/{cluster}/resources/{kind}/{ns}/{name}/events`.
- **freelens 파리티 — CRD 프린터 컬럼**: CR 목록이 CRD 의 `additionalPrinterColumns`(jsonPath)를
  평가해 kubectl 과 동일한 컬럼을 표시(priority>0 제외, date 형은 age 표기). CR 의 Age 미표시 버그 수정.
- **freelens 파리티 — 리소스 커버리지 확장(읽기 전용)**: Leases, EndpointSlices, RuntimeClasses,
  Mutating/ValidatingWebhookConfigurations, ValidatingAdmissionPolicies(+Bindings) 추가.
  kind-availability 프로브가 미지원 클러스터에서 자동 숨김.
- **K8s 테이블 컬럼 표시/숨김**: 리소스/Pods/Nodes 테이블에 컬럼 토글 드롭다운 추가, 선택은
  localStorage(`pep:k8s:cols:*`)에 영속화.
- **이벤트 스트림 배칭·가상화**: 이벤트 SSE 를 1초 버퍼로 coalesce(같은 오브젝트 uid 는 최신만)
  후 일괄 렌더 + Virtuoso 가상화(캡 1천→5천). freelens 의 watch 버퍼 패턴을 P2/P3 수용 기준으로
  `docs/openlens-architecture-roadmap.md` 에 문서화.
- **담당자별 진행 현황 — "전체" 카드 + 표시 개수 옵션**(홈 대시보드 `MemberTodayTodos`):
  전체 참석(`allAttendees=true`, 파트 회의 등) 업무를 담당자 그룹과 별개로 모아 "전체" 카드로
  0순위(맨 앞) 노출, 그다음 로그인 사용자 본인 카드가 1순위. 카드 그리드를 1열→2열
  (`lg:grid-cols-2`, "전체" 카드는 전체 폭)로 바꾸고 인당 표시 개수를 기본 5개(옵션: 3/5/8/10,
  localStorage 저장)로 조정 가능하게 해 스크롤 없이 더 많은 인원이 한 화면에 보이도록 개선.
- **업무 등록 — 팝업 모달**: 업무현황(`/tasks-mgmt`)의 "업무 등록"/"하위 업무 등록" 버튼이 별도
  페이지(`/tasks-mgmt/new`)로 이동하지 않고 팝업(`WorkItemFormModal`)으로 바로 뜬다. 목록/보드
  화면 컨텍스트를 잃지 않고 등록 가능.
- **서비스 모듈 관계도(`/architecture`)**: RAG 파이프라인 인포그래픽처럼 노드 사이를 점이 흐르는
  애니메이션 플로우 다이어그램. 탭 2개 — ① PEP 아키텍처(브라우저→Backend API→PostgreSQL/Redis/
  Celery Beat·Worker/Prometheus/Ollama/K8s 클러스터)와 ② 클러스터 토폴로지(선택한 클러스터의
  애드온을 hub-spoke 로 표시). 엣지·노드 색상과 흐름 속도가 실제 헬스체크 상태(정상/경고/위험)를
  반영하며, 라이브 상태 신호가 없는 구성요소(Redis/Celery)는 점선·회색으로 "구조만 표시" 처리해
  실제 상태인 것처럼 오인되지 않게 함. React Flow 등 신규 라이브러리 없이 SVG `animateMotion` 기반
  전용 컴포넌트(`FlowDiagram`)로 구현해 번들 크기 영향 없음.
  - Frontend: `components/architecture/*`(FlowDiagram, pepArchitecture 레이아웃), `hooks/useArchitecture.ts`
    (기존 `/health/summary`, `/health/addons`, `/agent/health`, `/promql/health` 재사용, 신규 백엔드 변경 없음),
    `pages/ArchitecturePage.tsx`, 사이드바 네트워크 그룹에 메뉴 추가.
- **K8s 클러스터 추이(Cluster Trends)** — 신규 메뉴 `/cluster-trends`. per-node CPU/Memory/Disk/DiskIO/Network/NetworkErr
  시계열을 시간창(30m/1h/6h/24h/7d)별로 조회. 300+ 노드 과수집 방지(노드 명시 선택 + 상한 기본 30,
  시간창별 step 자동조정, 지표당 range query 1회). 데이터 소스는 클러스터별 Prometheus URL(미설정/비활성 시 offline).
  - Backend: `PrometheusService.query_range()`(fail-safe), `Cluster.prometheus_url/prometheus_enabled` 컬럼,
    `cluster_trends` 라우터, config `PROMETHEUS_NODE_LABEL`(기본 instance)·`TRENDS_MAX_NODES`(기본 30).
- **K8s 자원 관리 — 사용률(R/L) 표시**: k9s util 스타일로 모든 탭에 `R=사용/요청`·`L=사용/제한` 노출
  (노드 카드/테이블, 네임스페이스, 워크로드/파드 드릴다운). CSV 에도 사용률 컬럼 추가.
- **K8s 자원 관리 — 노드 카드 "열 수" 선택**(자동/5/10/20) + **네임스페이스·비효율 랭킹 페이징**
  (`PageSizeSelect`/`Pager`/`paginate`). 노드/네임스페이스 **검색 필터** 추가.
- **지식 허브 통합**: 지식/분석 메뉴를 `/docs` 하나로 통합(지식베이스·Q&A·마인드맵·온톨로지·기술동향·작업가이드를
  허브 탭/목록에서 접근). 관리자 '기존 자료 가져오기'(SOP/운영노트 → 지식문서, 중복 skip, 비파괴).
- **오픈소스/CNCF 브랜드 아이콘** 50종(`simple-icons`) — 클러스터·서비스 아이콘 picker 에 추가.
- **업무 게시판**: 시작일/완료일 **시간 표시 옵션**(기본 off=날짜만), **이번주(월~일) 빠른 필터**.
- **지식 허브 필터**: "필터" 타이틀 라인을 제거해 공간을 확보하고, 이번 주/이번 달/이번 분기 및 스프린트
  필터 칩을 추가.
- **업무 상세 페이지 바로 수정**: 우측 상단 "수정" 버튼과 별도 수정 페이지(라우트)를 없애고, 제목 옆
  연필 버튼이나 본문 클릭으로 그 자리에서 바로 편집 모드(기존 폼)로 전환.
- **사용자 메뉴 개편**: 사이드바 사용자 아이콘 클릭 시 작은 팝업 대신 우측 슬라이드 SidePane 으로 전환,
  상단에 본인 담당자 정보(이메일/IP/좌석 위치/정·부 담당역할)를 바로 수정할 수 있는 셀프 서비스 폼 추가,
  하단에 비밀번호 변경 메뉴.
- **담당자 관리**: 좌석 위치(`seatLocation`) 필드 추가, Settings ▸ 담당자 탭에 CSV 내보내기와 마크다운
  표 클립보드 복사 버튼 추가.
- **K8s 노드 이미지 CSV 내보내기**: 노드 순서/용량 기준/라인 수 기준 정렬 옵션을 지원하는 CSV 다운로드
  추가 (`/clusters/{id}/node-images/export.csv`).
- **Jira Excel 가져오기**: Jira 에서 추출한 이슈 목록 `.xlsx` 를 업로드하면 Key/Summary/Issue Type/
  Status/Assignee/Created/Resolved/Due Date/Environment/Description 을 테이블로 미리보기(저장 없음).
  Assignee 셀("이름 회사")에서 이름을 추출해 등록된 담당자와 자동 매핑. 신규 페이지 `/jira-import`.
  - Backend: `POST /jira/import/excel` (openpyxl).
- **mc 클라이언트 레이아웃**: 타겟/프리셋/결과 카드를 2:3:5 비율로 한 행에 배치, 결과 카드는 항상 같은
  위치에 고정되고 세로 스크롤만 허용(가로 스크롤 없음).
- **`scripts/redeploy.sh`**: 이미지 태그만 교체하는 빠른 재배포 스크립트. kustomize/helm 전체 apply
  없이 `kubectl set image` + `rollout restart` 로 지정한 Deployment 컨테이너 이미지를 바꾸고 롤아웃
  완료까지 대기. `-n <namespace>`(생략 시 현재 kubectl context 네임스페이스) + 전체 이미지 참조 +
  `<deployment>:<container>` 목록을 직접 받는 단순한 인터페이스(이후 git remote 자동 추론 방식에서
  변경, 아래 Fixed 참고).
- **`docker/postgres-pgvector/`**: GHCR 프록시로만 이미지를 받는 폐쇄망 배포용 Postgres 15(Alpine)
  + pgvector 확장 이미지. `postgres:15-alpine` 베이스(musl libc)를 그대로 유지한 채 pgvector 를
  소스 빌드로 추가 — Docker Hub 공식 `pgvector/pgvector:pg15`(Debian/glibc)로 통째로 바꿀 때 생기는
  컬레이션 호환성 리스크를 피함. `.github/workflows/postgres-pgvector.yml` 이 앱 이미지와 동일한
  GHCR 네임스페이스(`ghcr.io/<owner>/<repo>/postgres-pgvector`)로 빌드/게시.
- **릴리즈 노트 패널**: 사이드바 하단 레일에 "릴리즈 노트" 아이콘 추가(감사 로그가 빠진 자리) —
  클릭 시 우측 슬라이드 SidePane 으로 버전별 변경 이력을 테이블(버전/날짜/요약)로 보여주고,
  행 클릭 시 섹션별(Added/Fixed/Changed 등) 상세 항목이 아래로 펼쳐짐. 수동 큐레이션 데이터
  사본이 아니라 `CHANGELOG.md` 를 직접 파싱해 항상 실제 릴리즈 내용과 정확히 일치.
  - Backend: `GET /api/v1/release-notes` (`release_notes` 라우터, `[Unreleased]` 섹션은 제외).
  - Frontend: `ReleaseNotesPanel`, `useReleaseNotes`.
  - Infra: `cd.yml`/`release.yml` 이 backend 이미지 빌드 직전 `CHANGELOG.md` 를 build context
    로 복사(release_notes 라우터가 이미지 안에서 읽을 수 있도록).
- **릴리즈 자동화(`auto-release.yml`)**: `feat:`/`fix:` 등 conventional commit prefix PR 이
  `main` 에 머지될 때마다 SemVer 버전을 자동으로 올리고(`feat:` → MINOR, 그 외 → PATCH)
  `CHANGELOG.md` 의 `[Unreleased]` 를 새 버전 섹션으로 확정, `chore(release)` PR 을 열어
  즉시 병합한 뒤 `vX.Y.Z` 태그를 push(→ 기존 `release.yml` 이 이어받아 GHCR 이미지 태깅 +
  GitHub Release 생성). 기존 수동 `/release` 절차(`docs/branch-tag-strategy.md`)는 hotfix/
  자동화 실패 시 fallback 으로 유지.
  - 버전 계산/CHANGELOG 확정 로직은 `scripts/release/bump_version.py` 로 분리해 로컬에서도
    검증 가능(`--dry-run`).

### Changed
- **업무 등록 폼 효율화**: 기본 설정 그리드를 정리해 한 줄로 보이도록 축소.
  - **서비스 선택 — 카테고리 기준 조건부 필수**: "Cluster 점검"/"Node 관리"/"Pod 배포" 등 서비스
    운영 카테고리만 서비스 선택을 강제하고, "회의참석"/"교육 / 학습"/"기획 / 검토"/"문서 작업"/
    사용자 정의 카테고리는 서비스 없이도 등록 가능("파트 회의"처럼 특정 서비스에 속하지 않는
    업무 등록 지원). 숨겨져 있던 "기타" 서비스 옵션도 드롭다운에 복원.
  - **업무 시작일 기본값 — 시간 미포함**: 신규 등록 시 시작일 기본값이 더 이상 현재 시각을 포함하지
    않고 날짜만 채워짐(날짜 선택기의 "시간 포함" 토글이 기본 꺼짐).
  - **우선순위 / 보드 상태 / 프로젝트 / 스프린트 필드 제거**: 등록 폼에서 제외(효율화). 우선순위·
    보드 상태는 업무 목록/칸반 보드에서 바로 편집 가능(기존 기능 유지), 프로젝트·스프린트는 기본값
    없이(미분류/미배정) 등록되며 별도 UI 는 제공하지 않음.
- **플랫폼 현황 메뉴 정리**: 사이드바·홈 퀵 액세스에서 "서비스/앱"(LAKE 서비스·애플리케이션 APM) 메뉴
  제거 (라우트/페이지 자체는 유지, 메뉴에서만 제거).
- **감사 로그 위치 이동**: 사이드바 하단 레일의 독립 아이콘(`/settings/audit-logs`)을 없애고
  Settings ▸ 감사 로그 탭으로 이동(`AuditLogManager`). 페이지/라우트 자체는 삭제, 접근 권한은
  `/settings` 라우트의 기존 admin 가드를 그대로 사용.

### Removed
- **OpenClaw AI 알림 에이전트 통합 제거**: K8s 이벤트를 감시해 Telegram/Slack 으로 알림을 보내던
  OpenClaw 연동을 전체 제거. Backend: `openclaw` 라우터(`/api/v1/openclaw/*`)·`OpenClawAlertService`
  삭제, `Settings.telegram_bot_token`/`telegram_chat_id` 제거(OpenClaw 전용, `slack_webhook_url` 은
  기존 알림 채널과 공유되어 유지). Infra: `k8s/base/openclaw/` 모듈과 `openclaw`/`dev-openclaw`/
  `airgap-openclaw` 오버레이, Helm `templates/openclaw.yaml` 및 `values.yaml` 의 `openclaw:` 블록 삭제.

### Fixed
- **업무 캘린더 날짜 클릭 등록 — 시작일 시간표시 기본값 오류**: 업무 관리 캘린더 뷰에서 날짜를 클릭해
  여는 등록 패널이 시작일에 `T09:00` 을 하드코딩해 "시간 포함" 토글이 항상 켜진 채로 떴던 문제 →
  날짜만 전달해 다른 등록 경로(팝업/전체 페이지)와 동일하게 날짜만 기본 표시.
  - Frontend: `WorkItemCalendar.tsx`.
- **업무 게시판 날짜 저장 오류**: 날짜 input 이 빈 값('')으로 전송되면 `started_at`/`closed_at` 가
  `Input should be a valid datetime` 422 로 거부되어 상태를 done 으로 바꾸거나 완료일을 비울 때 저장 실패하던 문제 →
  스키마 `field_validator` 로 빈 문자열/공백을 `None` 으로 강제(WorkItemBase·WorkItemUpdate).
- 컬럼 리사이즈 그립을 평소에도 옅게 노출(`ResizeGrip`) — 컬럼 너비 조정 기능 발견성 개선(모든 테이블 공통).
- **업무 수정 딥링크**: `/tasks-mgmt/:id/edit` 라우트 제거 후 남아있던 구 북마크/딥링크가 캐치올에 걸려
  홈으로 튕기던 문제 → 상세 페이지 편집 모드(`?edit=1`)로 리다이렉트.
- **노드 이미지 CSV 다운로드**: 클러스터명에 한글 등 non-ASCII 문자가 있으면 `Content-Disposition`
  헤더 인코딩 실패로 500 이 나던 문제 → ASCII fallback + RFC 5987 `filename*` 인코딩.
- **파일 업로드 API 인터셉터**: `FormData`/`Blob` 페이로드가 camelCase→snake_case 변환기를 거치며
  빈 객체로 뭉개지던 문제 → multipart 업로드(백업 가져오기 포함) 전반에 영향이 있어 함께 수정.
- **Jira Excel 가져오기 413 에러**: 프론트엔드 nginx 에 `client_max_body_size` 가 없어 기본값(1m)이
  적용돼 수 MB 짜리 xlsx 업로드가 백엔드에 도달하기도 전에 거부되던 문제 → k8s ingress 와 동일하게
  10m 으로 설정(docker-compose/프로덕션 nginx 컨테이너 경로에만 있던 문제, k8s 배포는 영향 없었음).
- **업무(Work to do)/work-items 500 에러**: pgvector 확장이 없는 환경에서 `embedding` 컬럼
  마이그레이션이 조용히 실패(fail-open)했는데도 `WorkItem`/`WorkGuide` ORM 모델이 해당 컬럼을
  무조건 SELECT 하도록 매핑돼 있어, 목록 조회를 포함한 모든 업무 쿼리가
  `column work_items.embedding does not exist` 로 500 되던 문제 → 두 모델의 `embedding` 컬럼을
  `deferred()` 로 지연 로딩해 기본 조회에서 제외(유사도 검색처럼 실제로 그 컬럼을 쓰는 기능만
  영향받도록 격리). `/work-items/{id}/similar` 도 컬럼이 없으면 500 대신 `embedding_available=false` 로
  안전하게 폴백.
- **`scripts/redeploy.sh` — 태그 미변경 시 재배포 안 되던 문제**: `kubectl set image` 는 이미지 문자열이
  이전과 동일하면(예: `latest` 를 연달아 배포) diff 가 없어 새 ReplicaSet 을 만들지 않아, 레지스트리에
  새 이미지가 올라가도 파드가 재시작/재-pull 되지 않던 문제 → `set image` 뒤에 항상
  `kubectl rollout restart` 를 함께 호출하도록 수정.
- **`scripts/redeploy.sh` — git remote 파싱 에러로 실행 자체가 실패하던 문제**: 이미지 레지스트리
  베이스(`ghcr.io/<owner>/<repo>`)를 `git remote` URL 파싱으로 추론하던 로직이 특정 환경(프록시로
  감싼 origin URL 등)에서 깨져 스크립트가 아예 실행되지 않던 문제 → git remote 추론/`dev|prod|kind`
  환경 이름→네임스페이스·리소스 프리픽스 매핑을 모두 제거하고, `-n <namespace>`(생략 시 현재
  kubectl context 네임스페이스) + 전체 이미지 참조 + `<deployment>:<container>` 목록을 직접 받는
  단순한 인터페이스로 재작성.
- **pgvector 확장 생성 시 `duplicate key value violates unique constraint "pg_extension_name_index"`**:
  backend/celery-worker/celery-beat 등 여러 replica 가 동시에 부팅하며 각자 `CREATE EXTENSION IF NOT
  EXISTS vector` 를 실행하면 존재 확인→생성이 원자적이지 않아 두 세션이 동시에 생성을 시도해 충돌하고,
  이 예외가 (실제로는 확장이 정상 설치돼 있어도) "Nexus 로 postgresql-pgvector 패키지 반입 필요" 라는
  오해 소지가 큰 메시지로 뭉뚱그려 로깅되던 문제 → `pg_advisory_xact_lock` 으로 이 구간을 직렬화해
  레이스 자체를 제거.
- **Jira Excel 가져오기 413/220 에러 — k8s 배포에서 재발**: PR #410 에서 `frontend/nginx.conf` 에
  `client_max_body_size 10m` 을 추가했지만, k8s Deployment 는 `k8s/base/frontend/nginx-configmap.yaml`
  ConfigMap 을 `/etc/nginx/conf.d/default.conf` 에 volumeMount 로 덮어써서 이미지에 빌드된
  `nginx.conf` 를 완전히 무시하고 있었다 — 이 ConfigMap 은 별도 파일이라 image 재배포만으로는
  절대 반영되지 않고 `kubectl apply` 로 직접 적용해야 한다는 점도 원인 중 하나였음. ConfigMap 에도
  동일하게 `client_max_body_size 10m` 추가, 두 파일 모두 서로를 참조하는 주석으로 향후 드리프트 방지.

## [1.0.0] - 2026-06-04 — 정식 오픈

플랫폼 엔지니어링 포털(PEP) 첫 정식 릴리스.

### 핵심 기능 (요약)
- **K8s 모니터링**: 일일 점검(3회/일 Celery Beat), 클러스터/노드/시스템 파드 헬스, addon 점검, AI 리뷰.
- **운영 점검(Ops Checks) 콘솔**: 점검 항목 리스트 → 선택 일괄/개별 실행(백그라운드 진행률) → 결과·로그.
  deep checker 다수(인증서/etcd/CNI/PVC/OOM/노드/CoreDNS/외부도달/Pod-to-Pod/**OS 파라미터 변경**/**MinIO health**).
- **이슈→자동 재점검**: alert webhook 수신 시 해당 클러스터 점검 자동 트리거(쿨다운).
- **딥 트러블슈팅**: Cilium/Hubble 라이브 트레이스, 패킷 흐름, AI 장애 분석, Pod 병목 진단.
- **자동화**: Ansible 플레이북/배치 작업(SSH), etcdctl/mc 콘솔, 노드 일괄 실행.
- **설정 변경 히스토리**: ClusterConfigSnapshot(해시 dedup) + diff + 감사 로그.
- **협업/지식**: 업무/이슈 보드(칸반/표/캘린더), 주간 타임라인(간트), WBS, 워크플로우, 마인드맵,
  운영 노트/가이드/서비스 허브.
- **문서 에디터(TipTap)**: 실무 템플릿 5종(작업계획서/이슈대응/운영런북/스터디/명령어표),
  **.md import**, **표 편집(엑셀형)**, **배경색 컬러 피커**, **붙여넣기 이미지 자동 경량화**.
- **OpenLens 차용(읽기전용)**: **파드 로그 스트리밍**(SSE follow), **리소스 탐색기**(11종 + YAML 읽기,
  Secret 마스킹) + **가상화(react-virtuoso)**.
- **운영**: kind/Helm/Kustomize/ArgoCD/Jenkins 배포, JSON 백업/복원(fault-tolerant), RBAC(viewer/operator/admin).

### 문서
- `docs/openlens-architecture-roadmap.md` — 범용 K8s 관리 + 300노드 실시간 로드맵(P0~P5).
- `docs/collab-tooling-borrow-report.md` — AFFiNE/AppFlowy 차용 분석.
- `docs/branch-tag-strategy.md` — 본 릴리스부터의 브랜치·태그 전략.
- `.claude/skills/` — 재사용 작업 플레이북(점검 추가/백엔드/프론트/에디터/릴리스).

### 알려진 보류(post-1.0 백로그)
- 도식(draw.io 벡터 임베드), 협업 Top7(슬래시 메뉴/댓글·이력/백링크/마인드맵 내보내기/커스텀 필드).
- OS 파라미터 변경 **가시화 UI**(이력 테이블은 적재 중).
- Storage Ceph/Isilon health, MinIO drive/capacity, 진짜 외부 vantage 도달성.
- OpenLens P1 확장(Discovery/CRD·Monaco), P2 실시간(WebSocket/Go 사이드카), P4 Runbook 파이프라인,
  P5 admin YAML 편집(설계상 보류).

[1.0.0]: https://github.com/riverjin839/devops_management/releases/tag/v1.0.0
