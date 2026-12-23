# GitLab (`/manager/clusters/:clusterId/gitlab`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-23] 신설(D-321).** 노드 메트릭·점검 항목·그룹·정기 실행을 사내 GitLab 의 클러스터 브랜치와 맞춘다. 설계·안전장치는 [`02-design/gitlab-sync/README.md`](../02-design/gitlab-sync/README.md).

- **파일**: `frontend/src/pages/GitlabSyncPage.tsx` (+ `components/gitlab-sync/{ChangesTab,MergeRequestsTab,VersionsTab,ClustersTab,SettingsTab,DiffLines}.tsx`·`gitlabMeta.ts`, `hooks/useGitlabSync.ts`, api.ts `gitlabSyncApi`). 허브 ▸ 구성 ▸ GitLab(허브 뷰 `gitlab`, 접근 권한은 `/k8s-services`).
- **목적 / UX**: 클러스터 정의를 비교하고, MR 로 내보내고, 승인·병합된 것만 가져오고, 옛 버전으로 되돌린다. 승인·병합은 GitLab 에서 한다.
- **UI 구성** (`SegTabs` 5개, `?scope=`):
  - **변경**(기본): 좌 시트(이름 · 종류 · 방향 · 변경 · 수정자 · 시각, 방향 거르기) / 우 줄 단위 비교. 체크한 것으로 「MR 만들기」·「가져오기」. 고를 수 없는 행(충돌 · 읽을 수 없는 파일 · 이미 MR 에 있음 · 비밀값 포함 · 관리자 전용)은 체크가 꺼지고 사유가 hover 로 나온다.
    충돌은 비교 두 개(PEP · Git)를 보고 「PEP 유지」/「Git 적용」, 내보내기 행은 「Git 값으로」 되돌릴 수 있다.
  - **MR**: 이 클러스터 브랜치로 가는 MR — 방향(내보내기 · 롤백 · 긴급 적용 · 직접 수정)·상태·승인 수. 병합됐지만 PEP 에 넣지 않은 것은 「병합됨 · 적용 전」과 「가져오기」.
  - **버전**: 병합 1건 = 버전 1개, 적용 중·적용 전 표시 / 우 최신 버전을 고른 버전으로 되돌리면 바뀔 내용. 「롤백 MR」, 「긴급 적용」(관리자 — 승인 없이 먼저 적용하고 MR 을 함께 올림).
  - **전체 클러스터**: 클러스터별 브랜치 · 내보내기/가져오기/충돌 수 · 열린 MR · 동기화 · 마지막 확인. 「브랜치」 만들기와 연결 해제(관리자), 체크한 클러스터 「묶어 내보내기」(클러스터마다 MR 1개).
  - **설정**: 주소 · 프로젝트 · 토큰(저장 여부와 만료일만 보임) · 인증서 검증(끄려면 토큰을 다시 넣는다) · CA / 브랜치 이름 · 대상 · 필요한 승인 · 확인 주기 · 자동 가져오기. 고치기는 관리자.
  - 연결 전이면 「설정」으로, 브랜치가 없으면 「브랜치 만들기」로 이어진다.
- **URL 상태**: `?scope=`(changes|mr|versions|all|settings) · `dir`(out|in|both, MR 보기는 opened|waiting) · `path`(고른 파일 또는 버전).
- **Backend**: `routers/gitlab_sync.py`(`/gitlab-sync`) → `services/gitlab_sync/`(`files` YAML 변환·검증 · `apply` 저장 · `client` GitLab API · `settings` · `service` 비교·MR·가져오기·롤백). 조회는 GitLab 이 멈춰도 200 + `error`.
  beat `gitlab-sync-poll`(매분, 확인 주기가 지난 클러스터만). 모델 `gitlab_sync_states`·`gitlab_sync_requests`·`cluster_definition_overrides`. 설정 AppSetting `gitlab.sync`. 모든 동작은 감사 기록에 남는다.
- **핵심 기능**:
  - 가져오기는 전부 통과할 때만 한 번에 저장한다. 새 커밋이 병합된 MR 에서 왔는지, 승인 수(작성자·요청자 제외, 마지막 커밋 뒤)가 찼는지 PEP 가 확인한다.
  - Python 코드 항목과 메트릭 가져오기는 관리자만. 자동 가져오기는 충돌과 Python 코드를 남겨 둔다.
  - 브랜치에서 파일을 지우고 가져오면 그 클러스터에서만 빠진다 — 공통 정의와 다른 클러스터는 그대로다.
- **요청사항 (수정 요청)**:
  - _(여기에 적어주세요)_
