# NIC 상태 — 본딩(bond0/bond1) 필터 설계 메모

> 상태: **목업만** (앱 코드 변경 없음). 미리보기 `preview/mockups.html` — 브라우저로 바로 연다.
> 대상 화면: `/k8s/:clusterId/services?service=nic` ▸ **상태** 탭 ▸ **인터페이스** 표 (`NicStatusView`).

## 왜

노드마다 본딩이 2개(예: bond0 = 서비스망, bond1 = 스토리지망)인 클러스터에서 "bond1 쪽 하위 인터페이스의
드롭·CRC·ring 만 보기"를 하려면 지금은 검색 칸에 `ens2f?` 같은 glob 을 직접 쳐야 한다. 하위 인터페이스 이름은
장비·드라이버마다 달라 운영자가 외우기 어렵다. 본딩 이름으로 한 번에 좁히는 필터를 둔다.

## 필터 규칙

- 선택지 = **보고된 `kind = bond` 인터페이스 이름**(클러스터 전체 기준). bond0/bond1 을 코드에 적지 않는다(UI-First).
  본딩이 하나도 없으면 필터를 그리지 않는다.
- 본딩 `B` 를 고르면 남는 행: `name == B` · `master == B`(하위) · `B ∈ lowers`(그 본딩 위 VLAN).
- 검색·종류·경고만 필터와 **AND**. 칩 옆 숫자는 다른 필터를 적용한 뒤의 행 수.
- 본딩을 고른 동안 표는 노드 → 본딩 → 하위 → VLAN 순으로 묶고 하위·VLAN 을 들여쓴다. 표 위 한 줄에
  "bond1 만 보는 중 — 본딩 N · 하위 N · VLAN N · 하위 드롭 합계 · 경고 행 수 · 전체 보기".
- 선택은 URL `?bond=<이름>` 로 남긴다(링크 공유·새로고침 유지, 없는 이름이면 전체).

## 표현 안

| 안 | 모양 | 판단 |
|---|---|---|
| **A (권장)** | 카드 actions 맨 앞 segmented control `전체 · bond0 · bond1` + 행 수 | 본딩이 2~4개인 일반 구성에서 한 번에 보이고 한 번에 바뀐다. `role="radiogroup"` + ←/→ |
| B | 종류 select 옆 `본딩` select | 본딩이 많을 때(5개 이상) 폭을 덜 쓴다. 구현 시 개수로 A/B 자동 전환도 가능 |

## 실제 구현 시 바뀌는 곳 (이번 PR 범위 밖)

- Backend `services/nic_watch/service.py` `cluster_view(..., bond="")` — `kind`/`only_flagged` 필터와 같은 자리에서
  위 규칙으로 거른다. 응답에 `bonds: [{name, count}]`(칩용 — 페이지와 무관한 전체 기준, 검색·종류·경고만 적용 뒤 수).
  `routers/nic_watch.py` `cluster_nic` 에 `bond: str = Query("", max_length=32)`. 20초 판정 캐시는 그대로 쓴다(필터는 캐시 뒤).
- Frontend `hooks/useNicWatch.ts` 옵션에 `bond`, `NicStatusView` actions 에 segmented control,
  `useUrlParams({ bond })`, 필터가 바뀌면 페이지 0 으로(기존 `useEffect` 에 `bond` 추가). `types/index.ts` 응답 타입에 `bonds`.
- 테스트: `backend/tests` 의 nic_watch `cluster_view` 테스트에 bond 필터·VLAN 포함·없는 이름 케이스.

## 이후 확장 후보

경고 카드도 같은 본딩으로 좁히기 · 설정 탭 노드 현재 값(`ens1f0=… ens1f1=…`)을 본딩별로 나눠 보기 · 본딩별 요약 행
(하위 up/전체, 드롭 합계, 최악 판정).
