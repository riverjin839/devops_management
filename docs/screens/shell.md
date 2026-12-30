# 앱 셸 — 레일·상단바·flyout·사용자 메뉴·즐겨찾기 (전 화면 공통)

> `docs/SCREENS.md` 머리말에서 옮겼다(2026-12-18). 화면별 명세는 [`docs/SCREENS.md`](../SCREENS.md) 색인에서 찾는다.


> **[2026-12-29] 상단바 「사용법」(D-359)** — 현재 라우트에 매뉴얼이 있으면 어시스턴트 왼쪽에 책 아이콘(`ManualLink`, 새 탭).

> **[2026-12-28] K8S 구축(D-345)** — 레일에서 K8S 점검 아래에 「K8S 구축」. 펼치면 구축에 등록한 클러스터가 나온다. `/build` 화면의 상단바 셀렉트는 `BuildClusterSelect`(등록한 클러스터만), 클러스터 화면의 전환은 `ModeTabs`(운영 · 점검 · 구축).

> **[2026-12-28] 화면 머리는 상단바(D-343)** — 1280px 이상이면 `PageHeader` 의 제목·하위 탭(`tabs`)·동작 버튼이 상단바 자리(`lib/topbar.ts` `TOPBAR_PAGE_SLOT_ID`, `hooks/useTopbarPageSlot.ts`)로 들어간다. 머리만 감싼 sticky 줄은 `[&:not(:has(header))]:hidden` 으로 숨긴다.

> **[2026-12-28] 상단 진행 줄(D-340)** — 조회가 0.3초를 넘으면 상단바 아래 2px 줄이 흐른다(`FetchLine`). 자동 갱신은 뺀다.

> **[2026-12-22] 레일 = K8S 운영 · K8S 점검 · CICD · NEXUS · KEYCLOAK · DOCUMENT(D-305)** — 펼친 레일은 K8S 두 줄 아래에 **지역** 이름(지역이 하나면 클러스터 이름)을 둔다.
> 접힌 레일은 아이콘에 마우스·포커스를 올리면 **이름 상자**(진한 회색 불투명 `bg-zinc-700` · 흰 글자 · 둥근 모서리, `RailTooltip`)가, 누르면 **하위 목록**(`ServiceRail` `RailMenu`)이 옆에 열린다 —
> 전체 지역 + 지역(→ 옆에 클러스터, 이상이면 「위험」「경고」), CICD 는 Jenkins·ArgoCD. 하위가 없는 NEXUS·KEYCLOAK·DOCUMENT 는 바로 이동. 키보드는 Enter 로 열고 방향키로 고르며, 터치는 지역을 누르면 그 지역 목록 화면으로 간다.
> K8S 점검의 「전체 지역」은 클러스터 목록(`/inspect?zone=all`)으로 간다 — `/inspect` 는 인스펙터를 바로 연다(D-313).
> 상단바 셀렉트는 목록 화면에서 「K8S 운영 | 지역 ▾」·「K8S 점검 | …」, 클러스터 화면에서 「K8S | 지역 / 클러스터 ▾」 + 상태 아이콘 · 문제 배지 · 「운영 | 점검」 전환이다(D-333). 목록은 지역별 묶음. 아래 K8S 하위 클러스터·로고 flyout(`K8sClusterFlyoutBody`, 삭제) 설명은 이력이다.

> **상단바 앱 제거(2026-12-14, 통합 문서 계획 1단계 — `docs/02-design/unified-docs/`)**: 전역 상단바(`AppTopBar`)에는 오른쪽 끝
> **어시스턴트(`Bot`, Ctrl/⌘+J) · 알람 벨 · 도움말/계정** 만 남는다 — 아래 설명 중 상단바의 설치 업무 앱 버튼 · 즐겨찾기 flyout ·
> 「+」 상단바 앱 추가 · 좁은 화면 「메뉴」 접기는 모두 없어졌다. `work` 도메인 화면(업무 · 지식·문서 그룹)의 진입로는
> 어시스턴트 사이드바(`/assistant`)의 그룹 묶음(펼침 상태는 브라우저에 기억)이고, 즐겨찾기 목록은 ⌘K 화면 검색 맨 위
> 「즐겨찾기」 섹션이다(별표 추가/해제는 사이드바 flyout 항목 그대로). `home_prefs.installedApps` 의 `work` 항목·`favorites` 는
> 저장 값만 남고 그려지지 않는다(Settings 「기본 앱 구성」은 2026-12-14 제거).

> **[2026-12-17] 레일의 등록 클러스터·Manager 상단 메뉴 제거** — 등록 클러스터 목록과 상단 메뉴(`ManagerMenuBar`)는 K8S MANAGER 화면 상단바 왼쪽
> 「K8S | <클러스터> ▾」 셀렉트(`ManagerClusterSelect`)로 합쳤다. 아래 2026-12-14 설명의 `ClusterRail`·`ManagerMenuBar` 는 이력이다.
> 펼친 레일(»)은 메뉴 트리 — `ServiceRail` 이 K8S 아래 등록 클러스터 이름(`useManagerOverview`, 문제 먼저·상태·버전은 hover·전환 가드), CICD 아래
> Jenkins·ArgoCD(기본 접힘, CICD 화면 안에서는 펼침)를 그리고 맨 아래 「공지사항」(`/notices`)을 둔다. 레일 이름은 `railTitle`(K8S), 홈 카드 제목은 그대로.
> **[2026-12-17 목업 Page 2]** 펼친 레일 홈은 큰 아이콘(h-11) + 「DEVOPS / MANAGER」 두 줄. K8S·CICD 하위는 둘 다 기본 접힘(이름 옆 ▸, 그 화면 안에서는 펼침).
> 「공지사항」은 레일에서 뺐다(DevOps 홈 롤링 공지 「전체」로 들어간다). `railTitle` 은 없앴다 — 홈 카드 제목도 「K8S」.

> **메인 레일 = 등록 클러스터 · Manager 메뉴는 상단바(2026-12-14)**: 좌측 레일의 설치 앱·「+」(사이드바에 앱 추가, `AddAppDialog` 삭제)·
> 설정 아이콘·로고 hover 클러스터 flyout 을 걷어냈다. 레일 = 로고(홈) + **등록 클러스터**(`ClusterRail` — `useManagerOverview`, 문제 먼저·
> 정상은 「정상 N」 아래로 접힘·지금 보는 클러스터는 늘 보임). 접힘(기본): 아이콘 + 상태 점, 이름·상태·버전은 hover / 펼침: 아이콘 + 이름·버전,
> 맨 아래 » « 로 바꾸고 브라우저에 기억(`pep:rail-expanded`). 클러스터를 누르면 클러스터 화면(클러스터 화면 안에서는 같은 뷰).
> **설정**은 상단바 사용자 메뉴의 로그아웃 위 — 관리자만. 「DevOps Manager」 제목 + 상단 메뉴(`ManagerMenuBar`)는 Manager 화면(`/`·`/manager/...`)에서만
> 상단바 왼쪽에 보인다. Settings 「기본 앱 구성」 화면과 카탈로그(`installableApps.ts`)도 지웠다. 아래 설명 중 사이드바 설치 앱·「+」 카탈로그·
> 로고 hover flyout·조직 기본 앱 구성은 이력이다(서버 `home_prefs.installed_apps`·`/ui-settings/home-prefs-defaults` 는 남아 있다).

**전역 레이아웃**: 각 그룹의 `domain` 이 배치를 결정한다 — `platform`(클러스터·서버·인프라·
네트워크·스토리지·DevOps)과 `system`(Settings)은 좌측 사이드바 레일, `work`(업무 관리·문서
관리)은 상단 `AppTopBar`(이름 옆). 예전엔 홈 모드(work/platform)가 이 배치 자체를 게이팅해
반대 도메인 그룹이 사이드바에서 통째로 사라졌지만(R-4 5차 D-054), 지금은 `domain` 이 배치만
결정한다.

**앱 카탈로그 — leaf 단위 opt-in 설치형(Main UI 간소화, 2026-09-17 + 후속 개편)**: 좌측
사이드바 레일과 상단바(이름 옆) 둘 다 더 이상 아무것도 항상 보여주지 않는다 — 사용자가
`components/layout/installableApps.ts` 의 카탈로그에서 **설치(opt-in)한 leaf(최하위) 페이지만**,
설치한 순서대로 나타난다. 설치 단위는 그룹 전체(예: "클러스터")가 아니라 그 그룹에 속한
개별 화면 하나하나다 — 그룹은 카탈로그 다이얼로그에서 섹션 헤더로만 쓰인다(카드를 그룹별로
스캔하기 쉽게). `domain` 이 `platform`/`system` 인 leaf + `back`(뒤로가기)은 사이드바 카탈로그
(`sidebarAppSections()`)에, `work` 인 leaf(업무 관리·문서 관리 그룹) + `favorites`(즐겨찾기)는
상단바 카탈로그(`topbarAppSections()`)에 들어간다 — 즐겨찾기도 leaf 페이지가 아닌 "개인" 섹션의 특수 항목으로
같은 opt-in 목록에 포함된다(예전엔 로그인만 하면 상시 노출이었다). 나의 아일랜드(`island`)는 2026-12-09 에 지웠다. 기본값은 **사이드바는 완전히 빈 레일 + "+" 버튼 하나**
(신규 계정), **상단바는 `/tasks-mgmt`("업무 관리") leaf 하나만 미리 설치 + "+" 버튼**이다 —
업무 관리 그룹의 나머지 leaf(멤버별 업무·워크플로우·WBS·주간보고·
Jira Excel 가져오기)·문서 관리 그룹 전체·즐겨찾기는 전부 개인이 `+` 로 직접
추가해야 보인다(사용자 요청: "업무 관리만 기본으로 나오게 하고 나머지는 개인별 add-on 방식으로").
`Sidebar.tsx`/`AppTopBar.tsx` 의 "+" 버튼이 공용 `AddAppDialog`
(`components/layout/AddAppDialog.tsx`, shadcn `Dialog`)를 각자의 섹션 목록으로 연다. 각 카드는
아이콘·라벨·짧은 설명 + 설치/설치됨 토글이고, `system` 도메인 leaf(`/settings`)는 admin 에게만
보인다. 설치 목록은 `HomePrefs.installedApps`(서버 저장, `GET/PUT /api/v1/me/home-prefs`,
`hooks/useHomePrefs.ts` — 기기·브라우저를 넘어 따라온다, 기본값 `["/tasks-mgmt"]`) 하나를
사이드바/상단바가 함께 쓰고, 각자 `installableAppById(id).domain` 으로 자기 몫만 걸러 그린다.
**설치는 접근 제어가 아니다** — 설치하지 않은 화면도 URL 로 직접 열리고, 권한은 Settings
"접근 제어"(`feature_access`)·역할·테넌트 바인딩이 정한다. 접근 제어로 막힌 화면은 카탈로그
(`filterSectionsByAccess`)와 레일·상단바(`featureAllowed`)에서 모두 빠지며, `AddAppDialog` 하단에
이 안내 문구가 있다(상세 `DESIGN_SYSTEM.md` "접근 제어가 아니다").
로고(홈 버튼 — 2026-12-20 부터 클레이 모양 `.home-clay`, [`home.md`](home.md))는 유일한 예외로 opt-in 대상이 아니다 — 사용자가 전부 제거해도 "/"(DevOps Manager) 로 돌아올
방법이 하나는 남아 있어야 하므로 항상 클릭 가능하다. 로고에 마우스를 올리면 클러스터 목록 flyout(`K8sClusterFlyoutBody`)이
열린다(2026-12-09 — 지운 레일 앱 「K8s 클러스터」에 있던 것). 앱을 직접 고른 적 없는 계정은 **조직 기본
앱 구성**(admin, Settings → 화면 UI 설정 → "기본 앱 구성", 내장 기본값은 빈 레일 — 2026-12-09 전엔 사이드바 `/k8s` 하나)을
따르고, 하나라도 추가·제거하면 그때의 목록으로 고정된다 — `AddAppDialog` 하단 "기본값으로 초기화"로
다시 기본값을 따른다. 토글은 목록 전체가 아니라 추가/제거 델타만 보내 서버가 행 잠금 아래에서
합친다(여러 기기·탭 동시 편집 안전). 옛 레이아웃으로 저장된 계정은 `backend/app/main.py`
`_migrate_home_prefs_layout()` 가 행 단위 `layout_version` 으로 한 번만 변환한다(전역 sentinel
없음 — 재실행돼도 사용자 목록을 바꾸지 않는다).

**사용자 메뉴(아바타 flyout)**: 위에서부터 「내 정보 변경」(우측 SidePane `SelfAssigneePanel` — 이메일·IP·좌석·담당 업무,
아래 「계정 보안 ▸ 비밀번호 변경」 버튼이 `/me/change-password` 로 이동) · 「테마」(Manager 클래식·다크·Navy Magenta — 테마는 이 셋, D-376) · 「SSH 계정 지우기」(세션에 보관된 계정이 있을 때만, D-304) · 「로그아웃」(확인). 개인 설정 내보내기/가져오기·네비게이션 스타일·언어는
메뉴에서 뺐다(개인 설정은 서버 `home_prefs`·`local_prefs` 동기화로 앱이 계정별로 관리). "앱 추가" 창 상단 "표시 순서"에서
설치 앱을 끌어 순서를 바꾼다(`InstalledAppOrder` — 2026-12-14 삭제, `installedAppsMove` 델타).

**flyout — 호버로 열림 + 클러스터 그룹 섹션 구분**: 좌측 사이드바에서 설치된 leaf 는 개별
직행 링크라 flyout 이 없고(설치 단위 자체가 이미 최하위 메뉴), 상단바에 설치된 `favorites` 특수 항목만 여전히 flyout(즐겨찾기 목록)을 연다. 이 항목과 상단바 오른쪽 끝의 도움말·지원/사용자 메뉴(예전 레일 하단 — 버튼 아래로 열린다), 좁은 화면의 "메뉴" 접기
전부 클릭뿐 아니라 마우스를 올리기만 해도(hover-intent, 150ms 오픈/200ms 닫기 지연) flyout 이
열린다(`RailIconButton`/`AppTopBar` 의 `onHoverOpen`/`onHoverClose`, `NavFlyout.FlyoutShell` 의
`onMouseEnter`/`onMouseLeave` 로 패널 위에서는 닫기 타이머가 취소됨). flyout 이 있는 아이콘은
hover 시 flyout 자체가 라벨을 보여주므로 이름만 뜨는 중복 툴팁은 띄우지 않는다(`hasFlyout`
이면 `RailIconButton` 이 툴팁을 생략) — flyout 이 없는 아이콘(테마 토글 등)은 기존처럼
툴팁만 뜬다. ⚠구현 유의: click-outside 캐처(`fixed inset-0`)가 `AppTopBar`처럼 이미 포지션이
있는 조상(`<header className="sticky z-30">`) **안의 자식**으로 렌더되면, 캐처가 같은 스태킹
컨텍스트 안에서 포지션 없는 형제(버튼들)보다 z-index 값과 무관하게 항상 위에 그려져 hover 로
연 flyout 이 열리자마자 캐처에 가려 `mouseleave` 로 판정되고 바로 닫혀버린다 — 버튼이 속한
행에 `relative z-10`, 캐처는 `z-0`으로 둬서 해결했다(`Sidebar.tsx`처럼 아이콘 레일 자체가
`<aside>` 로 최상위 포지션 요소인 경우는 캐처 z-index 를 그보다 한 단계 낮추는 것만으로
충분하다 — 두 경우의 스태킹 맥락이 다르므로 같은 처방을 그대로 복붙하면 안 됨). `/jira-import`
(Jira Excel 가져오기)는 마지막까지 고아 라우트였다가 `collab`(업무 관리, 구 협업) 그룹에
편입되어 R-4 5차 라운드(D-054~D-060)가 전 항목 완료됐다(D-057). **[2026-09-17] flyout 배경이
`bg-popover`/`text-popover-foreground` 유틸리티 클래스였는데 `tailwind.config.js` 에 `popover`
색상 토큰 매핑이 아예 없어(index.css 의 `--popover` 변수는 정의돼 있었으나 tailwind 색상
목록에 연결이 안 돼 있었음) 미인식 클래스로 조용히 무시되고 있었다 — 배경이 실제로는 완전
투명이라 뒤 콘텐츠가 비쳐 보이고 겹쳐 보이던 가독성 버그(사용자 리포트: "박스가 반투명처럼
나와서 겹쳐보임")의 원인이었다. `tailwind.config.js` 에 `popover`(DEFAULT/foreground) 매핑을
추가해 해결 — `NavFlyout.tsx`/`components/ui/tooltip.tsx`/`WorkItemCalendar.tsx` 3곳 모두 이제
실제 불투명 배경으로 렌더된다.

**즐겨찾기 / 최근 방문**: (2026-12-14 부터 목록은 ⌘K 화면 검색의 「즐겨찾기」·「최근 방문」 섹션 — 위 상단바 앱 제거 참고.) 그 전엔 상단바(이름 옆)의 opt-in 항목 하나("즐겨찾기")로만 존재했다
(예전엔 상단바 우측 ★ 과 좌측 사이드바 최상단 레일 아이콘, 두 진입점이 상시 노출이었다 —
사이드바 진입점은 이 개편으로 제거됨). `AppTopBar`·`Sidebar` 의 flyout(`NavFlyout.tsx` 의
`FlyoutLink`) 항목에 마우스를 올리면 별 아이콘이 나타나 즐겨찾기를 바로 토글할 수 있다.
즐겨찾기 경로는 서버 저장(`hooks/useFavorites.ts` → `hooks/useHomePrefs.ts` →
`GET/PUT /api/v1/me/home-prefs`, R-4 5차 D-060 잔여 해소)이라 기기를 넘어 따라오고, 최근 방문
5개(`stores/recentPathsStore.ts`, localStorage `pep:recentPaths`)는 기기 로컬이다 — `App.tsx`
의 `RouteAccessGate` 가 접근 가능한 라우트로 이동할 때마다 기록한다.
