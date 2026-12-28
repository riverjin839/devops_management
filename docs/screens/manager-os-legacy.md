# 노드 OS 서비스 (옛 `/manager/os/:clusterId` — 상태 탭 카드로 흡수)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-09] 클러스터 화면 상태 탭으로 흡수** — 별도 화면(`ManagerOsPage`)을 지우고 `components/manager/ManagerOsCard.tsx` 를
> 클러스터 화면 ▸ 상태 탭(`/manager/clusters/:clusterId/status#os`)의 카드로 옮겼다. 옛 주소는 `App.tsx` `RedirectManagerOs` 가 넘기고,
> 첫 화면의 「노드 OS」 링크(`shared.osHref`)도 이 카드로 간다. 차트(scope `os`)는 카드에서 뺐다 — 범위 「노드 OS」 차트 정의는 그대로 남는다.

- **파일**: `frontend/src/components/manager/ManagerOsCard.tsx`(+ 같은 파일의 `OsSettingsDialog`), 훅 `useManagerOs`·`useSaveManagerOs`. Backend `GET|PUT /manager/clusters/{cid}/os` + `services/manager_apps.py` `os_detail`, 모델 `ManagerOsService`(클러스터당 1행).
- **UI 구성**: 카드 머리 = 상태 · 기준 요약(OS · 커널 · containerd, ⓘ 에 기준 출처 = 설정 | 노드 다수결) · 담당, actions = 인스펙터·OS 파라미터(기존 화면으로 — 실행·실시간 로그는 그 화면) · **기준 편집 / 서비스 등록**(기준 OS·커널·런타임(앞부분 일치, 비우면 다수결)·담당자·설명, operator·클러스터 편집 권한, 감사 `manager.os.update`). 본문 = 문제 사유 · 기준 벗어난 노드 표 · 「전체 노드 N」 펼침(노드·역할·OS·커널·containerd·파라미터 위반·인스펙터·에이전트) · 문제 있는 서비스 구성(OS 커널 파라미터·NIC) · 최근 OS 파라미터 변경 5건.
