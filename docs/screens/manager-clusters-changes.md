# 클러스터 변경 (`/manager/clusters/:clusterId/changes`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/K8sChangesPage.tsx`(허브 뷰 `changes`, 탭 「변경」 — 상세 관리 다음, 접근 권한은 `/k8s-manage`) · `components/k8s-changes/`(`ChangeDiff`·`ChangeSettingsPanel` 등) · `hooks/useK8sChanges.ts`.
- **목적 / UX**: 「무엇이 언제 어떻게 바뀌었나」. 감시 종류의 변경(필드 경로별 이전·이후 값, 변경 주체)과 경고 이벤트를 한 시간축에 보여 준다. 조회만 하는 화면이라 실행 로그가 없고, 오류는 토스트(수집·설정 저장)·목록 위 경고 한 줄(경고 이벤트 조회 실패)로만 보인다.
- **UI 구성**: 좌(240px) 거르기 — 기간 `SegTabs`(1시간·24시간·7일·30일, `?h=`) · 네임스페이스(`NamespaceMultiSelect`, 계정·클러스터별 기억 `useNsSelection` — 다른 허브 탭과 공유) · 종류 칩(설정의 감시 종류, `?kind=`) · 이름 검색(`?q=`) · 경고 이벤트 스위치(`?ev=`) · 마지막 수집 시각(ⓘ 주기·보관) · 「수집」(operator, 큐에 넣기만) · 「설정」(admin — `ChangeSettingsPanel`: 기록 켜기·주기·감시 종류·제외 NS·대상 클러스터 지정·보관 일수·종류당 상한). 우 `MacCard` 「변경 N」 — 시트(경고 이벤트만 상태 점, 시각·대상(종류+이름, NS 는 hover)·변경 요약(주체는 hover)) + 고른 행(`?sel=`)의 diff(`ChangeDiff` — 경로 줄 아래 −이전·+이후) 또는 이벤트 메시지.
- **빈 상태**: 기록이 꺼져 있거나 대상 밖이면 「변경 기록이 꺼져 있습니다」, 첫 수집 전이면 「첫 수집은 기준점만 만듭니다」.
- **Backend**: `backend/app/routers/k8s_changes.py` — `GET /k8s/{id}/changes`(hours·namespace·kind·q·events, 최대 500행) · `GET /k8s/{id}/changes/{kind}/{ns}/{name}` · `POST /k8s/{id}/changes/collect`(operator, Celery `collect_k8s_changes_one`) · `GET|PUT /k8s-changes/settings`(PUT admin). 수집 `services/k8s_changes/collect.py`(Beat `k8s-changes-dispatcher`) — 감시 종류 전 네임스페이스 LIST(원본 JSON·페이지)·`normalize` 로 잡음 제거·해시 비교, 첫 수집은 기준점만, 상한 초과 시 삭제 판정 생략. 모델 `K8sResourceState`·`K8sResourceChange`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
