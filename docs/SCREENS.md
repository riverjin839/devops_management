# 화면 단위 명세서 (Screens Reference)

PEP(Platform Engineering Portal)의 모든 화면(라우트)을 화면 단위로 정리한 문서입니다.
소스 코드(`frontend/src/pages/`, `frontend/src/services/api.ts`, `backend/app/routers/`)를 직접 읽어 생성했습니다.

> 최종 검증: 2026-07-17 (v1.6.0 기준). CI 의 `docs-sync` 검사가 `App.tsx` 의 모든 라우트가
> 이 문서에 섹션으로 존재하는지 자동 확인한다 — 새 라우트 추가 시 섹션도 함께 추가할 것
> (헤딩에 `` `/route` `` 백틱 표기 필수).

## 사용법

- 이 문서는 **여러분이 직접 편집**하는 것을 전제로 합니다. 각 화면 섹션 맨 아래 **"요청사항 (수정 요청)"** 항목에
  개선/버그/기능 요청을 자유롭게 적어주세요.
- 이후 Claude Code 세션에서 "docs/SCREENS.md 의 `<화면명>` 요청사항 반영해줘" 처럼 이 문서를 가리켜 대화하면,
  화면별 현재 구조(Frontend/Backend/기능)를 이미 파악한 상태로 바로 작업을 시작할 수 있습니다.
- 화면 구조 자체가 코드 변경으로 달라지면 이 문서도 오래된 내용이 될 수 있습니다 — 구조가 크게 바뀐 화면은
  해당 섹션을 다시 조사해 갱신해달라고 요청하세요.
- CLAUDE.md 의 UI/아키텍처 컨벤션(ClusterSidebar iconOnly 패턴, MacCard, `_safe_*` 마이그레이션 헬퍼 등)이
  이 문서의 "표준" 판단 기준입니다.

## 목차

1. [홈 / 인증 / 시스템](#홈--인증--시스템)
2. [클러스터 — 모니터링 / 리소스 관리](#클러스터--모니터링--리소스-관리)
3. [클러스터 — 운영 점검 / 로그·분석 / 파드 병목](#클러스터--운영-점검--로그분석--파드-병목)
4. [클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM](#클러스터--관리--버전--실행-콘솔--lake--apm)
5. [서버·인프라 / 네트워크 / 스토리지](#서버인프라--네트워크--스토리지)
6. [DevOps — Playbook / Batch Job / 명령어](#devops--playbook--batch-job--명령어)
7. [업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우](#업무-관리-그룹--업무-관리-게시판--스프린트--워크플로우)
8. [관리 서비스 (서비스 타입/카테고리 관리)](#관리-서비스-서비스-타입카테고리-관리)
9. [지식 허브](#지식-허브)

이 문서의 장(章)은 작성 당시 `frontend/src/components/layout/navConfig.ts` 의 그룹 분류(클러스터/서버·인프라/
네트워크/스토리지/DevOps/업무 관리(구 협업)/문서 관리/시스템)를 기준으로 나눴습니다.
> **사이드바 그룹 재편(2026-10-14, D-133)**: 현재 사이드바 그룹은 작업 유형 한 축이다 — 관측 / 점검·진단 / 운영 조작 /
> 구성·자산 / 토폴로지 / 자동화·도구(이상 platform 레일) · 업무 / 지식·문서(어시스턴트 사이드바 — 2026-12-14 전엔 상단바) · 시스템. 화면 경로는 그대로라
> 이 문서의 장 구분은 바꾸지 않았다. 그룹별 소속은 `navConfig.ts` `GROUPS` 가 원천이다. 과거 있던
"PEP 서비스"/"APP 서비스" 그룹과 그 화면들(`/services`, `/pep-services`, `/app-services`)은
문서 관리 그룹과 기능이 중복되어 완전히 삭제되었다 — §8 참고.

> **상단바 앱 제거(2026-12-14, 통합 문서 계획 1단계 — `docs/02-design/unified-docs/`)**: 전역 상단바(`AppTopBar`)에는 오른쪽 끝
> **어시스턴트(`Bot`, Ctrl/⌘+J) · 알람 벨 · 도움말/계정** 만 남는다 — 아래 설명 중 상단바의 설치 업무 앱 버튼 · 즐겨찾기 flyout ·
> 「+」 상단바 앱 추가 · 좁은 화면 「메뉴」 접기는 모두 없어졌다. `work` 도메인 화면(업무 · 지식·문서 그룹)의 진입로는
> 어시스턴트 사이드바(`/assistant`)의 그룹 묶음(펼침 상태는 브라우저에 기억)이고, 즐겨찾기 목록은 ⌘K 화면 검색 맨 위
> 「즐겨찾기」 섹션이다(별표 추가/해제는 사이드바 flyout 항목 그대로). `home_prefs.installedApps` 의 `work` 항목·`favorites` 는
> 저장 값만 남고 그려지지 않는다(Settings 「기본 앱 구성」은 2026-12-14 제거).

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
업무 관리 그룹의 나머지 leaf(오늘 할 일·스프린트·멤버별 업무·워크플로우·WBS·주간보고·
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
로고(홈 버튼)는 유일한 예외로 opt-in 대상이 아니다 — 사용자가 전부 제거해도 "/"(DevOps Manager) 로 돌아올
방법이 하나는 남아 있어야 하므로 항상 클릭 가능하다. 로고에 마우스를 올리면 클러스터 목록 flyout(`K8sClusterFlyoutBody`)이
열린다(2026-12-09 — 지운 레일 앱 「K8s 클러스터」에 있던 것). 앱을 직접 고른 적 없는 계정은 **조직 기본
앱 구성**(admin, Settings → 화면 UI 설정 → "기본 앱 구성", 내장 기본값은 빈 레일 — 2026-12-09 전엔 사이드바 `/k8s` 하나)을
따르고, 하나라도 추가·제거하면 그때의 목록으로 고정된다 — `AddAppDialog` 하단 "기본값으로 초기화"로
다시 기본값을 따른다. 토글은 목록 전체가 아니라 추가/제거 델타만 보내 서버가 행 잠금 아래에서
합친다(여러 기기·탭 동시 편집 안전). 옛 레이아웃으로 저장된 계정은 `backend/app/main.py`
`_migrate_home_prefs_layout()` 가 행 단위 `layout_version` 으로 한 번만 변환한다(전역 sentinel
없음 — 재실행돼도 사용자 목록을 바꾸지 않는다).

**사용자 메뉴(아바타 flyout)**: 위에서부터 「내 정보 변경」(우측 SidePane `SelfAssigneePanel` — 이메일·IP·좌석·담당 업무,
아래 「계정 보안 ▸ 비밀번호 변경」 버튼이 `/me/change-password` 로 이동) · 「테마」(라이트·다크 2종만 — 그 밖의 바탕 테마·강조색은
Settings ▸ 화면 UI 설정 ▸ 테마 갤러리) · 「로그아웃」(확인). 개인 설정 내보내기/가져오기·강조색·네비게이션 스타일·언어는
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

---

## 홈 / 인증 / 시스템

### 예전 홈 대시보드 (라우트 없음 — `HomeDashboard`)

> **[2026-12-09] 첫 화면 = DevOps Manager** — `/` 는 이제 DevOps Manager(`ManagerPage`, 아래 「DevOps Manager — 첫 화면」 섹션)다.
> 빈 상태만 그리던 `pages/HomePage.tsx`(2026-11-26 「Main UI 일단 비우기」)는 지웠다.
> 아래 설명은 예전 홈(업무 현황/플랫폼 현황 탭)으로, 코드는 `frontend/src/pages/HomeDashboard.tsx`(`HomeDashboard`,
> 어느 라우트에도 연결 안 됨)에 남아 있다 — 다시 채울 때 참고. 배치잡은 `/batch-jobs` 가 `BatchJobsPage` 를 직접 연다.

- **파일**: `frontend/src/pages/HomeDashboard.tsx` (+ `components/dashboard/MemberTodayTodos.tsx`, `WorkCalendar.tsx`, `WeeklyStatusTimeline.tsx`, `DayScheduleBoard.tsx`, `components/platform-status/{PlatformStatusMatrix,CheckMatrixCellDetailModal,CheckMatrixItemFormModal,CheckMatrixSettingsModal,CheckMatrixHelpPanel,CheckMatrixRunbookPanel,CheckMatrixRunLog,CheckMatrixRunLogPanel}.tsx`, `pages/BatchJobsPage.tsx`(플랫폼 현황 탭의 배치잡 서브탭으로 임베드 — 아래 Batch Jobs 섹션 참고)). 사용자명/날짜/업무 도메인 네비/알람 종은 홈 전용이 아니라 전역 `components/layout/AppTopBar.tsx` 로 이동했다(아래 참고 — 알림 종은 §알림 `/notifications`).
- **목적 / UX**: 로그인 후 가장 먼저 보는 랜딩 화면. 라벨 있는 **세그먼트 탭**(`업무 현황`/`플랫폼 현황`)이 화면 최상단이고, 이걸로 홈 본문에서 뭘 볼지 고른다. 예전엔 이 선택이 "홈 모드"라는 이름으로 **사이드바 네비게이션 전체를 게이팅**했지만(R-4 5차 D-054 — work 모드에서 클러스터·서버·네트워크 등 36개 화면이 레일에서 통째로 사라짐), 지금은 순수 홈 화면 로컬 상태다 — 사이드바·상단바 노출 범위와 무관하다. **[2026-09-17, Main UI 간소화]** 탭 위에 있던 KPI 스트립(나의 아일랜드 진입 필 + 내 할일/미해결 이슈/위험 클러스터/점검 실패/다음 일정 5종 필)을 통째로 제거했다 — 사용자 요청("정보를 줄이고 중요한 부분을 부각"). 위험 신호는 `플랫폼 현황` 탭 라벨의 배지(아래) 하나로 압축됐고, 아일랜드 진입은 상단바 opt-in 항목("나의 아일랜드")으로만 남는다(§Your Island 참고). KPI 필이 제공하던 개별 카운트(내 할일/미해결 이슈 등)는 각 목적지 화면(`/todo-today`, `/tasks-mgmt`)에서 직접 확인한다.
- **UI 구성**:
  - 세그먼트 탭(`role="tablist"`, 좌우 화살표 키 이동, 화면 최상단): `[업무 현황]`(`ListTodo` 아이콘) / `[플랫폼 현황]`(`ServerCog` 아이콘, 위험 클러스터 + 점검 실패 합계 배지 — 0이면 숨김, `useCheckMatrixFailureCount()`+`useClusters()` 파생). 선택은 `useHomeStore().homeTab` 에 저장되고 localStorage(`pep:homeTab`)에 영속된다.
  - **내 업무 탭**: 좌측 `DayScheduleBoard`(당일 시간단위 스케줄), 우측 "담당자별 진행 현황" 카드 내부 탭 3종(주간=`WeeklyStatusTimeline`, 월간=`WorkCalendar`, 담당자=`MemberTodayTodos`, 기본 탭은 `week`). `WeeklyStatusTimeline`(주간, 담당자 기준 스윔레인)은 담당자별 기본 5건 표시 + "더보기/접기", 항상 최상단 "공통" 요약 행(본인 행보다 위 — 개별 담당자 업무 전체 병합이 아니라 파트 전체 대상 업무만, `allAttendees=true`), 화면당 표시 인원 수 제한(기본 20명, 옵션 10/20/30/50, localStorage 저장), 축소된 라인 밀도(24px 레인)를 지원. `MemberTodayTodos`(담당자 탭)도 동일하게 최상단 "공통" 카드(`allAttendees=true` 항목만)를 노출한다. **업무 등록 진입점은 `DayScheduleBoard` 헤더의 "등록"(`QuickAddTaskModal`) 하나뿐** — 예전엔 `WeeklyStatusTimeline`(주간 탭)에도 별도 "업무 등록"(`WorkItemFormModal`)이 동시에 떠 있어 같은 화면에 등록 버튼이 2개였다가 통합됨. `QuickAddTaskModal`은 PEP 저장 성공 직후 Jira 연동이 켜져 있으면(`useJiraConfig().enabled`) 곧바로 `JiraProvisionModal`(Jira 이슈·Confluence 문서 생성, 체크박스+"생성"/"나중에")로 전환된다 — "나중에"면 PEP 에만 저장. `WorkCalendar`(월간 탭)의 날짜별 "+" 버튼도 같은 `QuickAddTaskModal`을 재사용하므로 동일한 흐름을 탄다.
  - **권한 UX(D-082)**: 플랫폼 현황의 실행 ▶(클러스터/항목/셀)·항목 추가·수정·삭제·순서 변경·매트릭스 설정·cron 저장·수동 입력 저장·설정 편집은 `hooks/useCanOperate()` 로 viewer 에게 `disabled` + "operator 이상 권한이 필요합니다 (현재: viewer)" 사유(title/aria-label)를 붙인다 — 숨기지 않는다.
  - **플랫폼 현황 탭**: 안에 다시 서브탭 2개 — **점검 매트릭스**(기본, `LayoutGrid` 아이콘) / **배치잡**(`ListTree` 아이콘, `useNavCatalog().featureAllowed('/batch-jobs')` 가 꺼지면 서브탭 버튼 자체가 숨음). 로컬 state(`platformView`)만 쓰고 서버/localStorage 영속은 없다. 단 `/?tab=platform&view=batch` 처럼 쿼리로 들어오면 한 번 적용하고 쿼리를 지운다(`/batch-jobs` 리다이렉트가 이 형태, D-129). **점검 매트릭스** 서브탭(`PlatformStatusMatrix`, 2026-10 상용화 재검토로 재구성): 행(점검 항목) × 열(클러스터). 툴바(HomePage 탭 줄로 portal — `toolbarSlot` 이 `null` 이면 슬롯 준비 전이라 그리지 않아 첫 렌더 깜빡임 없음)에 「사용법」과 두 묶음 — 보기(「문제만」·표/목록·새로고침 + 마지막 갱신 시각·표시 설정) | 동작(「실행 로그」(대기/실행 중 건수 배지)·「항목 추가」(보조 버튼 스타일)). 이력 보관 일수 설정은 표시 설정 팝오버 안의 「이력 보관 설정」으로 합쳤다(예전 톱니바퀴). 툴바 「문제만」(경고·위험·최근 실행 실패 항목만, `pep:checkMatrixProblemsOnly`)·「표 / 목록」(`MatrixListView` — 영역 → 항목 → 클러스터 칩 1열 목록, 1024px 미만 기본, `pep:checkMatrixView`). 표 위 **범례 줄**(`MatrixLegend` — 정상/경고/위험/대기·결과 없음·실행 중·오래된 결과·최근 실행 실패·핵심 항목, 표시 설정에서 끔). 행은 **item.category 를 소문자로 묶은 영역 그룹**(K8s/네트워크/스토리지/OS/애플리케이션 순, 미분류 끝) — 그룹 머리글 첫 칸(sticky)에 영역명·항목 수·위험/경고 카운트(정상 수는 툴팁), 사용자가 고르지 않은 그룹은 "경고·위험 있으면 펼침"(펼친 그룹을 `pep:checkMatrixExpandedGroups` 에 저장). 비활성(`enabled=false`) 항목은 기본 숨김(표시 설정 "비활성 항목도 표시", 보이면 흐리게 + 「꺼짐」). 첫 열(sticky, 불투명 hover): 그립(드래그·↑↓ — **같은 영역 안에서만**, Firefox 대응 `dataTransfer.setData`, 낙관적 재정렬) + 항목명(→ `/checks/:itemId`) + 잠금·꺼짐·실행 중 표식 + **행 메뉴**(`RowActionsMenu` — 「모든 클러스터에서 실행」·「항목 수정」·「삭제」, 화면 아래쪽 행은 위로 열림). 실행기술 배지·중복 배지는 보통/넓게에서 둘째 줄, 좁게에서는 중복 배지만 남긴다. 클러스터 열 머리글: **상태 점**(`cluster.status`) + 이름(→ `/clusters/:id`) / **주기 배지**(`ClusterCronBadge` — 주기 없음(점선)·꺼짐·사람 말 주기(`describeCron`)·실행 중, 건강 상태와 분리; 클릭 시 `CronInput` 팝오버) + 「▶ 전체」. 셀(`CellButton`): 상태 점·모양 아이콘·대표값, **주기 최대 간격 2배(주기 없으면 7일) 넘긴 결과는 흐리게**, 최근 실행 실패/건너뜀이 결과보다 새로우면 왼쪽 아래 표식, `useCheckMatrixActiveRuns` 기준 대기/실행 중이면 스피너 + 테두리, 툴팁에 판정·마지막 점검 상대시각·메시지·최근 실행 실패 사유. hover ▶ = 이 셀만 실행(터치 기기는 상시 표시, 히트 영역 확대). 키보드: 표 전체가 탭 스톱 하나(roving tabindex) — 방향키로 셀 이동, R 키 = 이 셀 실행, Enter = 상세. 실행(셀/행/열)은 모두 `ConfirmDialog`(셀 = 일반 확인, 행·열 = danger + 확인 버튼에 영향 범위 "N건 실행"/"N곳에서 실행", 확인창 안 「실행하면 실행 로그 창 바로 열기」 체크박스 = 표시 설정과 같은 `autoOpen`) → 큐잉(`POST .../run` 즉시 반환) → `useRunFeedback`(토스트 + 표시 설정 "실행하면 실행 로그 창 자동으로 열기" `useCheckMatrixLogStore.autoOpen` 이 켜져 있으면 `CheckMatrixRunLogPanel` 자동 열림, 꺼져 있으면 토스트 "로그 보기"). 이미 대기/실행 중인 셀은 서버가 다시 큐잉하지 않는다(`deduplicated`/`skipped`). 활성 수행 수가 줄면 그리드를 즉시 재조회. 권한: 역할(`useCanOperate`) + 테넌트 바인딩(`useMyClusterAccess` — 열마다 operate 가 아니면 ▶·주기 배지 비활성 + 사유). 그리드 갱신 1회 실패는 툴바의 "최신화 실패" 안내로만(데이터 없을 때만 전체 오류 화면). 빈 클러스터 상태는 `/cluster-manage` 로 안내. **셀 상세**(`CheckMatrixCellDetailModal`): 헤더에 현재 판정·값·마지막 점검·「최근 실행 실패 — 원인 보기」, 우측 「지금 실행」(실행 중이면 "실행 중"). 탭 — 수동 항목은 **값 입력**(첫 탭, 한국어 판정·단위 표시) / **추이 · 이력** / **실행 주기**(`CronInput` + 자동 실행 스위치, core_bundle 은 열 머리글 안내) / **실행 계획**(`CheckMatrixRunbookPanel` — 필드 라벨·도움말 상시 표시, boolean "(기본값)", 비밀값 `********`) / **실행 기록**(좌 목록·우 `CheckMatrixRunDetailView` — 맨 위 **실행 로그**(`logLines`, 실행 중 2초 폴링) → 단계 → 실행된 명령 → 실행 계획 스냅샷 → 결과 상세). **실행 로그 패널**(`CheckMatrixRunLogPanel`, props 없음 — 스토어가 대상 결정): 단일 수행이면 그 상세를 바로, 배치면 진행 n/N·완료/실패 건수(진행 중이면 「남은 실행 모두 취소」, 실행 상세의 대기·실행 중 수행엔 「실행 취소」 — `POST /check-matrix/runs/{id}/cancel`·`/batches/{id}/cancel`, 상태 `cancelled`), 대상 없으면 전체(트리거 필터, 10초 갱신). **등록 마법사**(`CheckMatrixItemFormModal`): 점검 선택(실행기술별 그룹 검색 + 직접 만들기) → 설정(이름·값·"이 항목만 따로 설정"·접힌 고급) → 테스트·저장(선택, 미리 실행 로그 `LogViewer`) 3단계. 설정 톱니바퀴(`CheckMatrixSettingsModal`) = 이력·실행 기록 보관 일수(1~3650 검증). **배치잡** 서브탭: `BatchJobsPage` 를 그대로 임베드 — 화면 구성/기능은 아래 "Batch Jobs" 섹션 참고.
  - ClusterSidebar 미사용(홈은 특정 클러스터에 종속되지 않음).
- **Frontend**: `useHomeStore`(Zustand, `homeTab`/`scheduleBg`, localStorage 키 `pep:homeTab`/`pep:scheduleBg` — 구 `pep:homeMode` 키는 1회 마이그레이션) · `useClusterStore` + `useClusters()`(TanStack Query — 플랫폼 탭 배지의 위험 클러스터 수만 파생, KPI 스트립 제거 후에도 다른 화면과 clusterStore 를 공유하기 위해 호출은 유지) · 플랫폼 탭 배지의 `점검 실패` 는 `useCheckMatrixFailureCount()`(파생 전용, `select` 로 grid 를 critical 셀 개수로 변환) · 플랫폼 탭은 `hooks/useCheckMatrix.ts`(`useCheckMatrixGrid`/`useCheckMatrixItems`/`useReorderCheckMatrixItems`/`useDeleteCheckMatrixItem`/`usePutClusterCron`/`usePutSchedule`/`usePostManualEntry`/`useCheckMatrixCellHistory`/`useCheckMatrixSettings`/`useCheckMatrixRunbook`/`useRunCheckMatrixCell`/`useRunCheckMatrixCluster`/`useRunCheckMatrixItem`/`useCheckMatrixRuns`/`useCheckMatrixRun`) · **기본 홈 탭**은 `hooks/useHomePrefs.ts`(`useHomePrefs`/`useUpdateHomePrefs`) — 로그인 후 최초 1회 `homePrefs.defaultHomeTab` 을 `useHomeStore.setHomeTab()` 에 반영(`appliedServerDefault` ref 로 재적용 방지)하고, 이후 탭을 바꾸면 500ms 디바운스로 서버에 저장. 로컬 state: `weeklyTab`.
- **Backend**: `GET /api/v1/clusters`(`clusters.py`) · `GET /api/v1/work-items`(`work_items.py`) · `GET/PUT /api/v1/me/home-prefs`(`home_prefs.py` — `defaultHomeTab`/`pinnedPaths`, `user_settings` 테이블 재사용) · 플랫폼 탭은 `check_matrix.py` 라우터(prefix `/check-matrix`): `GET /items`, `POST/PUT/DELETE /items(/{id})`, `POST /items/reorder`, `GET /grid`, `GET /cell/{item_id}/{cluster_id}/history`, `POST /cell/{item_id}/{cluster_id}/manual-entry`, `PUT /schedule/{item_id}/{cluster_id}`, `PUT /clusters/{cluster_id}/cron`, `GET/PUT /settings`, `GET /exec-techs`(등록 마법사 카탈로그 + `creatable` 직접 만들기 선택지), `POST /items/preview`(저장 전 1회 실행 — 플레이북 본문 직접 실행 시 `check_mode` dry-run + `log` 반환), `GET/PUT /items/{item_id}/source-config`(행 단위 임계값·파라미터, `dedicated` 로 행 전용 정의 분리), `GET /cell/{item_id}/{cluster_id}/runbook`, `POST /cell/{item_id}/{cluster_id}/run`(큐잉 후 즉시 queued 수행 반환, 이미 실행 중이면 `deduplicated`), `POST /clusters/{cluster_id}/run`·`POST /items/{item_id}/run`(Celery fan-out → batch_id, 행 실행은 operate 권한 클러스터만, 실행 중 셀은 `skipped`), `GET /runs`·`GET /runs/{run_id}`(테넌트 범위 필터, 상세에 진행 로그 `log_lines`). 본문으로 클러스터가 오는 preview·new_playbook 은 핸들러가 operate 를 직접 검사하고, 변경·실행은 전부 감사 로그 `check_matrix.*`. 실행/집계는 `services/check_matrix_service.py`(`build_grid`/`get_cell_history`/`dispatch_due`/`purge_expired_logs`/`seed_default_items`/`create_run`/`execute_run`/`queue_cell_now`/`start_batch`/`run_cluster_now`/`run_item_now`/`list_runs`/`get_run`/`resolve_definition_for_item`/`create_dedicated_definition`/`create_playbook_card_targets`), 실행 계획(런북)은 `services/check_matrix_runbook.py`.
- **핵심 기능**:
  - 업무 현황/플랫폼 현황 세그먼트 탭 전환(localStorage 영속, **로그인해도 리셋되지 않음** — 예전엔 `authStore.setSession()` 이 로그인마다 강제로 `work` 로 되돌렸다, R-4 5차 D-056). 기본 홈 탭은 `SettingsPage`의 "화면 UI 설정" 탭에서 지정하면 다음 로그인부터 어느 기기에서든 해당 탭으로 열린다.
  - 담당자별 진행 현황을 주간/월간/담당자 3가지 뷰로 전환, 업무 탭 스케줄 배경색(흰색/크림) 커스터마이즈(`SettingsPage`의 화면 UI 설정 탭에서 변경).
  - 플랫폼 현황 탭: 클러스터 상태에 영향을 주는 핵심 점검(API 서버 응답시간, `is_system=true`, 삭제 불가)은 클러스터 열의 cron(`Cluster.check_cron_expr`)으로, 그 외 자동 점검(deep_check/addon 소스)과 수동 항목은 항목×클러스터별 cron(`CheckMatrixSchedule`, 5분 미만 간격 거부)으로 독립 스케줄. `Cluster.status`는 `DailyChecker.run_daily_check()`(무변경)가 여전히 유일한 authoritative 소스이며 `check-matrix-dispatch` Celery Beat(매분)가 due 한 클러스터에 대해 그대로 호출한다.
  - 셀 이력은 `CheckMatrixResultLog`에 append-only 저장되고, 설정한 보관 일수를 초과하면 `check-matrix-log-purge` Beat(매일 03:00 KST)가 청크 삭제로 정리한다.
  - **수행 로그**는 별도 `CheckMatrixRun`(trigger=cron|manual_cell|manual_cluster|manual_item|manual_entry, run_state=queued→running→success/failed/skipped, batch_id, triggered_by, details 에 `_steps`/`_commands`/`_runbook`)에 쌓인다 — 판정 없는 수행(대기열·건너뜀)이 추이 차트를 오염시키지 않도록 값 이력과 분리했다. cron 자동 실행도 같은 표에 남고, 보관 일수는 값 이력과 공유한다. 실제 나간 kubectl 명령은 `DeepCheckerBase._kubectl` 이 수집해 `_commands` 로 보존.
  - 운영 매뉴얼: `docs/CHECK_MATRIX_GUIDE.md` (화면 내 `CheckMatrixHelpPanel` 과 동일 내용의 상세판).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-10-12, 상용화 재검토 P2 후속]** 배치잡·플레이북·수동 항목 「클러스터 상태에 반영」(opt-in, `affects_cluster_status`), 플레이북 실행 제한 시간(`/playbooks`), 목록 보기·문제만 보기, 배치잡 런북 실행기 표기 정정.
  - **[2026-10-12, 상용화 재검토]** "다수 버그 + 직관성 부족으로 상용화 불가" 판정에 따른 전면 재검토 — 백엔드 테넌트 격리(행 실행·미리 실행·새 플레이북·수행 로그·항목 상세), 설정 편집 값 유실(camelCase), 스케줄러(즉시 발화·중복 발화·비활성 실행·재시작 재시드·stale 오인), 셀 실행 비동기화 + 실시간 실행 로그, 확인창 이중 실행, 그리드/모달/마법사 직관성(범례·신선도·상태/주기 분리·텍스트 실행 버튼·CronInput·3단계 마법사) 반영. 보고서: `docs/03-analysis/check-matrix-commercial-review.md`.
  - **[2026-09-08, D-061~D-065]** 이 화면(플랫폼 현황 탭)을 로그인 직후 첫 화면으로: 홈 기본 탭 `work`→`platform` 전환 + 네비게이션에 진입 경로 추가. 행의 소스 배지("핵심/Deep/Addon/수동")를 실행 기술(K8s API/kubectl/HTTP/PromQL/스냅샷/SSH bash·python/Ansible) × 컴포넌트(기존 category) 2축으로 재명명. 클러스터 열 헤더·행 이름에 드릴다운 링크 추가(`/clusters/:id`, `/checks/:itemId` 신설). 항목 추가를 "실행기술→종류→컴포넌트→값→테스트(필수)→적용" 마법사로 재구성. 설계안: [점검 체계 통합 설계안](https://claude.ai/code/artifact/9d204e4a-c106-48e8-91b8-4d0b37ebc250)
    - **[2026-09-09, 로드맵 1단계 완료분]** 홈 기본 탭 `work`→`platform` 전환 완료. 행 소스 배지를 `ExecTechBadge`(실행 기술: K8s API/kubectl/HTTP/PromQL/스냅샷/bash(SSH)/수동)로 교체 완료 — `CheckMatrixItem.execTech`(백엔드 `_resolve_exec_tech()` 가 `DeepCheckTypeSpec.exec_tech`/addon `EXEC_TECH`/core_bundle/manual 을 해석). 클러스터 열 헤더 이름을 클릭하면 당시엔 `/ops-checks/:clusterId` 로 이동했다. 당시 잔여(네비게이션 진입 경로·항목명 드릴다운 `/checks/:itemId`·등록 마법사)는 이후 모두 반영됐다 — 현재 클러스터명은 K8s 클러스터 허브 개요(`/manager/clusters/:clusterId/overview`, D-240), 항목명은 `/checks/:itemId` 로 간다.
    - **[2026-09-09, 로드맵 2단계 완료분]** "항목 추가"(`CheckMatrixItemFormModal`)가 신규 항목에 한해 **실행기술→종류→세부정보→값 설정→테스트→적용** 6단계 마법사(`RegisterItemWizard`)로 바뀌었다 — 종류 목록은 `GET /check-matrix/exec-techs` 카탈로그에서 오고(하드코딩 제거), "테스트" 단계에서 `POST /check-matrix/items/preview` 로 저장 없이 1회 실행해볼 수 있다(클러스터가 있으면 다음 단계로 가려면 최소 1회 테스트 필요). 커스텀 점검(예: 커스텀 HTTP/kubectl/PromQL)을 새로 등록하면 값 설정 단계에서 입력한 임계값/파라미터로 글로벌 점검 정의가 함께 생성돼 등록 즉시 실행 가능하다. 기존 항목 수정은 여전히 단일 폼(`EditItemForm`)이지만 애드온/점검 종류 드롭다운이 같은 카탈로그를 쓴다. 셀 상세의 "실행 방식" 탭에서 임계값을 편집하면 그 정의가 글로벌일 때 클러스터 전용 사본이 자동 생성된다(copy-on-write) — 예전처럼 전 클러스터에 실수로 적용되지 않는다. 당시 잔여(네비게이션 진입 경로·항목명 드릴다운·`/clusters/:id`·`/checks/:itemId` 신규 라우트·cron 3곳 분산 통합)는 이후 모두 반영됐다 — cron 편집은 `/checks/:itemId` "실행 주기" 탭으로 통합(D-065), 클러스터 상세는 허브 개요 뷰가 됐다(D-240).
    - **[2026-09-17]** 등록 마법사가 "정해진 카드"에 갇히지 않는다 — 종류 단계 아래 **직접 만들기** 구역(서버가 `GET /check-matrix/exec-techs` 의 `creatable` 로 알려주므로 프론트 하드코딩 없음)에서 ① **새 플레이북 만들어 등록**(Ansible): `플레이북 작성` 단계가 추가돼 이름·YAML(직접 작성 / `.yml` 파일 업로드 / 플레이북 라이브러리에서 불러오기)·태그·extra vars·실행할 클러스터(다중)를 지정하면 저장 시 `AnsiblePlaybookFile` + 클러스터별 `Playbook` + 매트릭스 행이 한 번에 만들어진다 ② **커스텀 점검(HTTP/kubectl/PromQL) 새 인스턴스**: 같은 점검 종류로 대상만 다른 카드를 여러 장 만들 수 있다. 값 설정 단계의 임계값/파라미터는 **기본 등록 종류에서도 더 이상 잠기지 않고**(예전엔 `seedDefault` 면 readonly), `이 항목 전용 설정으로 저장` 스위치로 행 전용 정의(`CheckMatrixItem.definitionId`)를 만들지 공유할지 고른다. 테스트 단계는 결과 아래 **로그 보기**(`LogViewer`) 로 상세 실행 로그를 펼쳐 주고, 새 플레이북은 기본 `ansible --check`(dry-run)로 돌린 뒤 체크박스를 꺼야 실제 실행된다. 항목 수정 폼(`EditItemForm`)에도 실행 설정 섹션이 생겨 기본 등록 카드의 임계값/파라미터를 바로 확인·수정하고 `이 항목 전용 설정으로 분리` 할 수 있다(`GET|PUT /check-matrix/items/{id}/source-config`).
    - **[2026-09-15, D-066 완료]** 실행기술 목록에 **SSH(bash/python)**·**Ansible** 이 추가됐다 —
      단, deep_check/addon 처럼 새 "타입"을 만드는 게 아니라 `/batch-jobs`·`/playbooks` 화면에
      이미 등록해 둔 배치잡/플레이북 **이름**을 골라 매트릭스 행으로 연결한다(값 설정 단계는
      비어 있고, "테스트" 단계는 운영 스크립트를 실제로 돌리지 않도록 안전을 위해 생략된다).
      셀 상세 "실행 방식" 탭의 "설정 편집" 버튼은 이 두 소스에는 뜨지 않는다(params/스크립트
      편집은 원래 화면 전용, 중복 UI 방지). 실행 결과는 매트릭스 수행 로그와
      `/batch-jobs`·`/playbooks` 화면의 자체 실행 이력(`BatchJobRun`/`PlaybookRun`) 양쪽에
      남는다.
  - **[2026-09-17, Main UI 간소화]** 사용자 요청("정보를 줄이고 중요한 부분을 부각")으로 KPI
    스트립(나의 아일랜드 진입 필 + 5종 KPI 필)을 제거 — 세그먼트 탭이 화면 최상단이 됐다. 같은
    요청의 사이드바 opt-in 개편, 그리고 후속 요청으로 확장된 상단바 opt-in + leaf 단위 설치
    전환은 §전역 레이아웃(문서 상단) 참고.

### 로그인 (route guard, `AuthGate`)

- **파일**: `frontend/src/pages/LoginPage.tsx` (+ `frontend/src/components/auth/AuthGate.tsx`)
- **목적 / UX**: 별도 라우트 경로 없이 앱 전체를 감싸는 `AuthGate`가 유효한 세션(token+user)이 없으면 자동으로 `LoginPage`를 렌더링하는 방식의 게이트. 사용자명/비밀번호로 로그인하면 세션이 저장되고 `AuthGate`가 재렌더링되어 원래 화면으로 자연 전환된다(수동 navigate 없음).
- **UI 구성**:
  - 중앙 정렬 단일 카드(`max-w-sm`): 로고+타이틀("PEP" / "Platform Engineering Portal" — D-069 로 구 제품명 표기 제거), 카드 하단 앱 버전 `v{__APP_VERSION__}`(vite `define`, `package.json` 원천), 사용자명·비밀번호 입력, 에러 메시지(`role="alert"`), 로그인 버튼(제출 중 스피너).
  - **계정 잠금(2026-11-30)**: 로컬 비밀번호 계정이 연속으로 틀리면 401 상세에 "n회 더 틀리면 계정이 잠깁니다", 잠기면 423(`detail.code = account_locked`, 가린 메일 `email_masked`) → 폼 자리에 `components/auth/AccountUnlockPanel.tsx`(잠금 안내 · "인증번호 메일로 받기" `POST /auth/unlock/request`(재발송 대기 초) · 6칸 입력(붙여넣기 지원) `POST /auth/unlock/verify` · 로그인으로 돌아가기). 해제되면 폼에 "잠금이 해제됐습니다" 안내 후 비밀번호로 다시 로그인. 등록 IP(담당자 표 IP)에서 온 요청은 잠그지 않는다. 판정 `backend/app/services/account_lockout.py`, 정책 Settings ▸ 접근 제어 ▸ 계정 잠금 정책.
  - **세션 만료 안내 배너**(D-079, `role="status"`): `authStore.logoutReason === 'expired'` 일 때 폼 위에 "세션이 만료되어 로그아웃되었습니다. 다시 로그인하면 보던 화면으로 돌아갑니다" 표시. 수동 로그아웃(`'manual'`)에는 없음.
- **Frontend**: 로컬 state만 사용(`username`, `password`, `error`, `submitting`) — TanStack Query/Zustand 쿼리 훅 없음. `useAuthStore((s) => s.setSession)`으로 세션 저장. 호출 함수: `authApi.login(username, password)`. `authStore.setSession()`은 홈 탭을 더 이상 강제로 리셋하지 않는다(R-4 5차 D-056) — 로그인 직후 홈 탭은 이전 localStorage 값 또는 서버에 저장된 `home_prefs.defaultHomeTab` 을 따른다.
- **Backend**: `POST /api/v1/auth/login` (`backend/app/routers/auth.py`) — `User` 모델(`backend/app/models/user.py`) 조회 후 `verify_password` 검증, 성공 시 `create_access_token`으로 JWT 발급 + `audit_logger.record(action="login.success"/"login.failure")` 감사 로그 기록. 실패 시 401 + 한글 상세 메시지.
- **핵심 기능**:
  - 사용자명/비밀번호 로그인, JWT + `AuthUser` 세션을 `localStorage`(`k8s:auth:token`, `k8s:auth:user`)에 저장.
  - **계정별 로컬 설정 분리**: 로그인 시 `lib/personalStorage.ts` `activateProfile` 이 브라우저에 깔린 개인 설정(테마·접힘·보기 모드 등)의 주인(`pep:profile-owner`)을 확인해, 다른 계정 것이면 `pep:profile:{id}` 로 보관하고 이 계정 것으로 바꿔 끼운 뒤 `/` 로 새로 고친다(공용 PC). 창·패널 폭 등 기기 설정과 로그인 토큰은 대상이 아니다. 로그아웃·세션 만료 시 탭에 기억된 플레이북 SSH 자격증명(sessionStorage)을 지운다.
  - **세션 만료 흐름(D-079)**: axios 401 → `expireAuthSession()`(보던 `pathname+search` 를 `returnTo` 로 기록 + 사유 `'expired'`) / `hooks/useSessionExpiryWatch`(AppShell 에서 JWT `exp` 를 읽어 만료 5분 전 경고 토스트, 만료 시각 지나면 401 을 기다리지 않고 같은 처리). 재로그인 성공 시 `consumeReturnTo()` 로 복귀 경로를 소비해 현재 URL 과 다르면 `navigate(returnTo)`.
  - 로그인 성공 시 홈 탭을 강제로 되돌리지 않는다 — 마지막으로 보던 탭(또는 Settings 에서 지정한 기본 홈 탭)이 로그인 후에도 유지된다.
  - 로그인 성공/실패 모두 감사 로그(`audit_logs`)에 기록.
  - 401 등 실패 응답의 `detail`을 그대로 폼 하단에 노출.
  - 이후 모든 API 호출은 axios 인터셉터가 저장된 token을 `Authorization: Bearer` 헤더로 첨부(`get_current_user`가 `OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")`로 검증).
  - **사내 SSO(OIDC, R-7)**: `GET /auth/oidc/config` 가 켜져 있으면 폼 아래 "또는" 구분선과 "{표시 이름}(으)로 로그인" 링크 버튼(`authApi.oidcLoginUrl(returnTo)` → 서버가 state·PKCE 를 만들어 IdP 로 302). 실패하면 서버가 `/login?error=<code>` 로 돌려보내고, 폼 위에 코드별 안내 배너(`role="alert"`)를 띄운다.
  - **가입 신청**: `GET /auth/signup/config` 가 켜져 있으면 카드 하단에 "계정이 없나요? 가입 신청" 링크. 누르면 같은 카드가 `components/auth/SignupForm.tsx` 로 바뀐다(라우트 아님 — AuthGate 가 어느 경로든 이 화면을 그린다). 아이디·이름·소속·이메일(허용 도메인 안내)·사유·비밀번호(실시간 조건 체크 `lib/signupPolicy.ts`)·확인 → `POST /auth/signup`(202). 접수 후 "로그인으로 돌아가기" 가 아이디를 채워 준다. 승인 전에 로그인하면 `/auth/login` 이 403 으로 승인 대기·거절(사유)·만료를 알려 준다(비밀번호 일치 시만).
  - **문구 i18n(R-6)**: 화면 문자열은 `login.*` 키(`frontend/src/i18n/resources/ko.ts`·`en.ts`). 로그인 전에는 서버 설정이 없으므로 localStorage `pep.locale` 를 따른다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### SSO 로그인 콜백 (`/auth/callback`)

- **파일**: `frontend/src/pages/OidcCallbackPage.tsx` (미로그인 상태에서는 `LoginPage` 가 이 경로를 보고 분기, 로그인 상태의 탭은 `App.tsx` 라우트)
- **목적 / UX**: 사내 IdP 로그인 후 서버(`/api/v1/auth/oidc/callback`)가 1회용 handoff code(60초)를 붙여 보내는 착지 화면. 스피너만 보이고 곧바로 세션을 시작해 로그인 전에 보던 화면(`return_to`, 내부 경로만)으로 이동한다. 실패하면 `/login?error=exchange_failed` 로 간다.
- **Frontend**: `authApi.oidcExchange(code)` → `setSession` → `navigate(returnTo)`. 개발 모드 이중 실행에서 code 를 두 번 쓰지 않도록 요청을 모듈 단위로 공유한다. 세션 토큰은 URL 에 실리지 않는다.
- **Backend**: `backend/app/routers/auth_oidc.py` — `/login`(state·nonce·PKCE 저장 10분 + 브라우저 바인딩 HttpOnly 쿠키 `pep_oidc_bind`) → IdP → `/callback`(code 교환, id_token RS*/ES* 서명·`iss`/`aud`/`azp`/`exp`/`nonce` 검증, 필요 시 userinfo, 허용 도메인·계정 매핑·자동 생성, 감사 `login.success` `method: oidc`) → `/exchange`. 설정은 AppSetting `auth.oidc`(`services/oidc_service.py`).
- **운영자 설정**: Settings ▸ 접근 제어 ▸ "사내 SSO 로그인 (OIDC)" 카드(`components/settings/OidcSettingsPanel.tsx`, admin) — Issuer·Client ID/Secret(암호화 저장, 조회 시 `has_secret` 만)·공개 주소·claim 매핑·자동 생성 역할(viewer/operator)·허용 도메인(+ IdP 검증 이메일만 허용 `require_email_verified`, 기본 켬 — 허용 도메인이 있으면 `email_verified=true` 가 없을 때 `email_unverified` 로 거부)·표시 여부. 표시되는 Redirect URI 를 IdP 에 등록하고 "연결 확인"(discovery·JWKS 조회, 실행 로그)으로 검증한다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 사용 매뉴얼 (`/manual`, `/manual/:topic`)

- **파일**: `frontend/src/pages/ManualPage.tsx` + `frontend/src/manual/manuals.ts`(내용 원천) + `components/common/ManualLink.tsx`
- **목적 / UX**: 화면 안에 설명 문장을 두지 않고, 각 화면 헤더의 「사용법」 링크(`PageHeader` `manual="<key>"` prop, 새 탭)로 연결하는 화면별 설명서. 터미널 세션·입력 중인 폼을 잃지 않도록 새 탭으로 연다.
- **UI 구성**: `PageShell density="doc"`. `/manual` 은 매뉴얼 목록, `/manual/:topic` 은 목차(앵커) + 섹션별 `MacCard`(절차·목록·참고/주의). `#section-id` 앵커로 특정 섹션을 바로 연다. 없는 topic 은 EmptyState.
- **Frontend**: 서버 호출 없음 — 정적 데이터(`MANUALS`). 새 매뉴얼은 `manuals.ts` 에 항목을 추가하고 해당 화면 `PageHeader` 에 `manual` 을 준다. 현재 `k9s`·`k8s-rbac`.
- **Backend**: 없음. 사이드바 메뉴에는 넣지 않는다(화면 헤더 링크로만 진입).
- **핵심 기능**: 화면 설명을 화면 밖으로 분리, 섹션 딥링크, 화면 → 매뉴얼 / 매뉴얼 → 화면 양방향 이동.

### 비밀번호 변경 (`/me/change-password`)

- **파일**: `frontend/src/pages/ChangePasswordPage.tsx`
- **목적 / UX**: 로그인한 사용자가 사용자 메뉴 「내 정보 변경」 패널의 「비밀번호 변경」 버튼으로 진입해 본인 비밀번호를 직접 변경하는 셀프서비스 화면. 성공 시 토스트 없이 화면 내 성공 메시지 표시 후 0.8초 뒤 이전 화면(`navigate(-1)`)으로 돌아간다.
- **UI 구성**:
  - 중앙 정렬 카드(`max-w-md`): 현재 비밀번호 / 새 비밀번호 / 새 비밀번호 확인 3개 입력, 에러(`role="alert"`)·성공(`role="status"`) 메시지, "비밀번호 변경"/"취소" 버튼.
- **Frontend**: 로컬 state만 사용(`currentPassword`, `newPassword`, `confirmPassword`, `error`, `success`, `submitting`). `useAuthStore`에서 `user`, `setUser` 사용. 프론트단 검증(4자 이상, 확인 일치, 현재 비밀번호와 동일하면 거부)을 먼저 수행 후 `authApi.changeMyPassword(currentPassword, newPassword)` 호출.
- **Backend**: `POST /api/v1/auth/me/password` (`backend/app/routers/auth.py`, `SelfPasswordChangeRequest` 스키마) — `get_current_user` 의존성으로 본인 확인, `verify_password`로 현재 비밀번호 검증 후 `hash_password`로 갱신, `must_change_password=False`로 리셋, `audit_logger.record(action="user.password.change")` 기록. 응답은 세션 갱신 이슈 방지를 위해 `UserOut`을 명시적으로 재구성해 반환.
- **핵심 기능**:
  - 현재/신규/확인 3중 검증 후 비밀번호 변경.
  - 변경 성공 시 `mustChangePassword: false`로 로컬 `AuthUser` 갱신(`setUser`) → 강제 변경 플로우 해제.
  - 실패 시(현재 비밀번호 불일치, 신규=기존과 동일 등) 서버 `detail` 메시지를 그대로 노출.
- **디렉터리·SSO 계정(R-7)**: `/auth/me` 의 `auth_source` 가 `ldap` 이면 "사내 디렉터리에서 변경", `external`(로컬 비밀번호 없는 SSO 계정)이면 "사내 IdP 에서 변경" 안내만 보여주고 폼을 그리지 않는다. 서버 `POST /auth/me/password` 도 400(`directory_account`/`no_local_password`).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 알림 (`/notifications`) + 상단 바 알림 종

- **파일**: `frontend/src/pages/NotificationsPage.tsx` (+ `components/notifications/{NotificationHistoryList,NotificationPrefsPanel,DeliverySettingsCard}.tsx`), 알림 종 `components/layout/WorkAlarmBell.tsx`(전역 `AppTopBar`), `components/ui/popover.tsx`(Base UI Popover 래퍼), 업무 상세 구독 버튼 `components/work-items/WatchButton.tsx`.
- **목적 / UX**: 업무 알람을 상용 수준으로 — 받는 사람을 사용자 ID 로 판정(동명이인 오배달 없음), 일정 알람은 서버가 마감일 기준으로 판정, 라인마다 지우기, 실시간 수신, 지난 알림 다시 보기, 알림 종류별 앱·메일·메신저 선택.
- **알림 종(상단 바)**: shadcn/Base UI `Popover`(포커스 가둠·Escape·포커스 복귀). 탭 **업무 / 운영**(`SegTabs mode="tabs"`, 탭에 건수).
  - 업무 탭: 일정 알람 **지연 · 오늘 마감 · 내일 마감**(`GET /work-items/my-alarms` — 기준일 = 마감일, 없으면 시작일(서비스 시간대). 완료·회의·교육 제외, 백로그는 마감일 있을 때만, 내일 마감은 마감일 명시 건만) + 업무 알림(배정·멘션·댓글·상태 변경·마감 알림·VOC 답변).
  - 일정 알람 라인 오른쪽 눈 아이콘 = **오늘 그만 보기**(`POST /work-items/my-alarms/{id}/dismiss`, 내일도 미완료면 다시 보임) · 하단 「숨긴 n건 다시 보기」(`DELETE /work-items/my-alarms/dismissals`). 알림 라인 체크 = 읽음 처리. 버튼은 상시 노출(키보드 접근) + `aria-label`.
  - 운영 탭: 알람 인박스 알림 규칙·critical K8S 이벤트 알림.
  - 배지 = 지연 + 오늘 마감 + 안 읽은 알림(내일 마감은 예고라 제외). 하단 「알림 전체 보기」 → `/notifications`, 「모두 읽음」은 현재 탭 종류만.
  - 실시간: `GET /notifications/my/stream`(SSE, 서버 5초 폴링·10분마다 재연결, `Content-Encoding: identity` 로 gzip 제외) — 새 알림이면 토스트(「열기」) + 배지 갱신. 끊기면 지수 백오프 재연결, 그동안은 2분 폴링.
- **화면 `/notifications`** (`PageShell doc`, 탭 URL `?tab=inbox|settings&category=`):
  - **받은 알림**: 읽은 알림 포함 전체 이력(`GET /notifications/my/history` — 종류 전체/업무/운영 · 안 읽은 알림만 · 제목·내용 검색 · 더 보기). 행: 안 읽음 점 · 제목 · 종류 · 상대 시각 · 외부 발송 상태(메일·메신저 발송됨/실패 사유). 라인별 읽음 ↔ 안 읽음 전환(`POST /my/{id}/read|unread`), 삭제(`DELETE /my/{id}`), 「모두 읽음」. 보관: 읽은 알림 90일, 안 읽은 알림 1년.
  - **알림 설정**(본인 설정 — viewer 도 저장): 알림 종류(업무 8 · 운영 2) × 앱(알림 종)/메일/메신저 체크 표(관리자가 채널을 지정하지 않았거나 내 메일이 없으면 「미설정」), 메일·메신저 발송 방식(바로 / 하루 한 번 요약 + 시각), 방해 금지 시간(외부 채널만 보류). `GET|PUT /notifications/my/prefs`(이벤트는 `{type,…}` 목록 — axios 키 camelCase 변환 회피).
  - **발송 채널**(operator 조회, admin 저장): 외부 발송 켜기 · 메일 채널(email 형 알림 채널의 SMTP 재사용, 받는 사람만 사용자 메일) · 메신저 채널(webhook 형 — 본문에 `recipient`·`employee_id`·`email`·`link`) · PEP 주소(링크 접두). `GET|PUT /notifications/delivery-settings`(AppSetting `user_notify.delivery`, 감사 `notifications.delivery.update`).
- **업무 상세 구독**: 헤더 「구독/구독 해제 n」(`POST|DELETE /work-items/{id}/watch`, `work_items.watchers`) — 담당자가 아니어도 댓글·상태 변경 알림.
- **Backend**: `routers/notifications.py`(개인 알림·스트림·설정·발송 채널 + 알림 채널 CRUD — 채널 조회 operator(비밀 값·비 admin 은 URL 도 `********`), 생성·수정·삭제·테스트 발송·발송 이력 admin, 웹훅 대상은 http(s)만·루프백/링크 로컬/메타데이터 거부, 가려진 값은 저장 시 기존 값 유지). `services/user_notify.py`(`EVENT_CATALOG`, `UserIndex`(username → 사번 → 유일한 이름), `create_notification`(설정 적용·`dedupe_key`), 업무 이벤트 알림), `services/work_alarms.py`(일정 알람 판정·아침 마감 알림), `services/user_notify_delivery.py`(외부 발송). Beat `work-item-due-reminder`(08:40) · `user-notify-delivery`(매분). 모델 `UserNotification`(+`recipient_user_id`·`read_at`·`dedupe_key`·`external_*`), `UserNotificationPref`, `WorkAlarmDismissal`(로그성 30일).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 시스템 설정 (`/settings`, admin)

> **2026-10-15 (D-136)**: Jira 연동 패널의 SSO 진단·로그인 3종이 실행 로그(`jira-sso`)를 남긴다. 연결 테스트는 인라인 결과(§12.9.1 예외).

> **2026-10-14 (D-130)**: 탭 15개를 좌측 세로 목록 4그룹(클러스터·서버 / 사용자·접근 / 연동 / 시스템)으로 재배치했다. 고른 탭은 `?tab=` 에
> `replace` 로 기록되고(새로고침·링크 유지), 모르는 값은 `cluster` 로 폴백한다. 숫자 배지는 클러스터·관리서버·시스템 담당자·디버그(0 이면 숨김)만,
> "추후 지원" 토글은 제거. 라벨: 디버그·AI·LLM·Jira 연동·ServiceNow 연동. 본문 폭은 `PageShell hub`.

- **파일**: `frontend/src/pages/SettingsPage.tsx` (+ `components/settings/BackupRestorePanel.tsx`, `FeatureAccessManager.tsx`, `JiraIntegrationPanel.tsx`, `ServiceNowIntegrationPanel.tsx`, `OperationLevelsManager.tsx`, `ServiceCategoryManager.tsx`, `LakeServiceTypeManager.tsx`, `NavMenuManager.tsx`, `PageStyleManager.tsx`, `ThemeGallery.tsx`, `DensitySettings.tsx`, `CornerSettings.tsx`, `TerminalAppearanceSettings.tsx`, `AssigneeManager.tsx`, `AuditLogManager.tsx`, `SchemaHealthPanel.tsx`, `LlmSettingsTab.tsx`, `components/dashboard`의 `AddClusterModal`/`KubeconfigEditModal`, `components/common`의 `ClusterIconPicker`)
- **목적 / UX**: 클러스터·시스템 담당자·운영레벨·관리 서비스·화면 UI·접근제어·Jira 연동·ServiceNow 연동·Debug·백업/복구·감사로그·스키마 점검·테넌트까지 플랫폼 전역 설정을 15개 탭으로 모아둔 관리자 콘솔 (AI/LLM 탭 포함). 구 사이드바 독립 "사용자 관리"(`/settings/users`, 로그인 계정 CRUD) 페이지와 "담당자 명부"/"로그인 계정" 서브탭 2개로 나뉘어 있던 구성은 모두 **시스템 담당자 탭 하나(서브탭 없음)로 통합**됐다 — `users` 테이블 자체가 담당자 명부 겸 로그인 계정이라(`backend/app/models/user.py` docstring) 두 화면으로 나눌 이유가 없어졌다. 구 라우트 `/settings/users` 는 `/settings?tab=assignee` 로 리다이렉트된다(`App.tsx`).
- **UI 구성**:
  - 탭 바(`TabId`): `클러스터`/`관리서버`/`시스템 담당자`/`운영레벨`/`관리 서비스`/`화면 UI 설정`/`접근 제어`/`테넌트`/`연동 (Jira)`/`연동 (ServiceNow)`/`AI / LLM`/`Debug`/`백업 / 복구`/`감사 로그`/`서버 오류`/`시스템 진단`/`스키마 점검`, 각 탭 배지에 카운트 표시. **관리 서비스** 탭은 내부 서브탭 2개(`PEP 서비스`/`APP 서비스` — 도메인 구분)로 구성되고, 각 서브탭 본문은 `ServiceCategoryManager`(해당 도메인 카테고리) + `LakeServiceTypeManager`(해당 도메인 서비스 타입) 두 섹션을 세로로 렌더한다. 구 최상위 "서비스 카테고리" 탭과 구 "서비스 타입"/"서비스 카탈로그" 서브탭이 전부 여기로 통합됐다 — 레거시 `?tab=service`·`?tab=service-categories` 딥링크는 `mgmt-service` 로 리다이렉트.
  - `연동 (ServiceNow)` 탭(`ServiceNowIntegrationPanel`): Base URL·테이블명·필드 매핑/우선순위 매핑(JSON, 실제 인스턴스 스펙 확인 전까지 표준 Table API 가정값을 코드 수정 없이 조정)·연동 활성화·TLS 검증 + 연결 테스트. 1차 구현은 전용 인증 UI가 없어 현재 로그인 사용자의 Jira/SSO 세션을 그대로 재사용한다는 안내만 표시한다(전용 인증은 추후 개선). 업무 목록/상세의 "ServiceNow ITSM 등록" 버튼(`ServiceNowRegisterDialog.tsx`, Jira 연동 업무만 대상)이 이 설정을 사용한다.
  - `클러스터` 탭: 상태 요약 카드 4개(전체/Healthy/Warning/Critical) + 클러스터 리스트(아이콘 picker, 연결확인/Kubeconfig 보기/수정/삭제 버튼) + `AddClusterModal`/`EditClusterModal`(페이지 내부 정의)/`KubeconfigEditModal`.
  - `관리서버` 탭: Jump Host/Bastion/관리서버 목록 + ping/수정/삭제 + `ManagementServerModal`(페이지 내부 정의).
  - `시스템 담당자` 탭(`AssigneeManager`, 서브탭 없음, 2026-11-30 한 화면 표): 7열 고정 비율(가로 스크롤 없음, 긴 값은 말줄임 + title) — 사번/아이디(사번 없는 로그인 전용 계정은 아이디를 보조 줄) · 이름·좌석(좌석은 보조 줄) · 이메일 · IP · 담당 업무 · 역할(select, 로그인 없으면 "로그인 없음") · 동작(수정·비밀번호 재설정·**잠금 해제**·삭제). 카드 설명은 제목 옆 `InfoHint` hover 로만 보인다(본문 안내 배너 없음). 잠금 상태는 배지 없이 잠금 아이콘 색(잠김=빨강)과 hover 툴팁(정상 / 연속 실패 n/N회 / 잠긴 시각·요청 IP)으로 보이고, 잠긴 행은 옅은 빨간 배경. 잠금 해제는 `ConfirmDialog`(잠긴 시각·요청 IP·등록 IP·연속 실패, "해제 후 비밀번호도 재설정") → `POST /auth/users/{id}/unlock`, 실행 로그(`RunLogPanel`, `settings-assignee`). 헤더 버튼은 `.md 복사`·`CSV`·**계정 추가**(예전 "관리자 계정 추가"·"담당자 추가"를 합친 모달 — 사번·이름·이메일·IP·좌석·담당 업무·역할, 사번이 있으면 명부 PUT 으로 계정 발급 후 운영이 아닌 역할이면 `PUT /auth/users/{id}/role`). 본인 행은 역할 변경·삭제 버튼이 비활성화된다(자기 강등·자기 삭제 이중 차단).
  - `화면 UI 설정` 탭: **모서리**(`CornerSettings`, 2026-12-04 D-258 — 각진(기본)/둥근, `<html data-corners>`, localStorage `k8s:corners` 기기 간 동기화) · **실행 로그 표시**(`LogDisplaySetting`, 2026-11-23 — 새 창(우측 상단, 기본)/화면 안, localStorage `pep.runlog.displayMode`, DESIGN_SYSTEM §12.9.1), 홈 화면 설정(좌측 상단 홈 아이콘 picker, **기본 홈 탭**(업무 현황/플랫폼 현황 — `home_prefs.defaultHomeTab`, 로그인 기기와 무관하게 서버에 저장), 스케줄 배경색 흰색/크림), **테마 갤러리**(`ThemeGallery`, D-072 — 10종을 카드로 나열해 미리보기(배경/보조/강조 색 미니 칩) + 클릭 즉시 적용, 사이드바 사용자 메뉴의 테마(라이트·다크)와 같은 `useThemeStore` 선택을 공유 — 고른 테마·강조색은 서버 `home_prefs.theme`/`accent` 에 저장돼 다른 PC·브라우저에서도 따라온다, `hooks/useThemeSync`), **화면 밀도**(`DensitySettings`, 2026-11-04 — 촘촘하게 12/14px · **기본 13/14.5px** · 크게 14/16px. `<html data-density>` 가 `text-xs`/`text-sm` 전체를 바꾸고, 선택값은 localStorage `k8s:density` 로 저장돼 `local_prefs` 동기화로 다른 기기에도 따라온다), `NavMenuManager`, `PageStyleManager`(조직 기본 앱 구성 `DefaultAppsManager` 는 2026-12-14 제거 — 레일이 등록 클러스터로 바뀌어 쓸 곳이 없다), `TerminalAppearanceSettings`.
  - `스키마 점검` 탭: `SchemaHealthPanel` — 모델(`Base.metadata`)과 실제 DB 를 비교해 드리프트(missing_table / missing_column / not_null_drift / orphan_not_null_column — 모델에 없는 DB 전용 컬럼이 NOT NULL+기본값 없음이라 모든 저장이 실패하는 경우)를 표로 보여주고, **안전한 것만**(컬럼 추가 nullable · 레거시 NOT NULL 해제) 복구한다. `실행 계획 보기`(dry-run)로 실행될 SQL 을 먼저 확인할 수 있다. Alembic 없이 `create_all` 로 운영하는 구조상 오래된 DB 가 모델과 어긋나 특정 기능만 500 이 나는 문제를 서버 로그 없이 화면에서 진단·복구하기 위한 탭.
  - `접근 제어` 탭(`FeatureAccessManager`): **화면별 노출**(단순 on/off) + **세부 역할 제한(고급, WBS 전용)** 두 섹션, 단일 저장 버튼(같은 draft 를 공유해 서로 덮어쓰지 않음). "화면별 노출"은 `ScreenCatalogList`(공용 — Your Island 화면추가 피커와 그룹/검색 렌더링을 공유)로 NAV_MAP 전체 화면(자기 자신·admin 전용 화면 제외)을 그룹별로 나열하고, 각 줄 체크박스로 `feature_access[path].enabled=false` 를 토글한다. admin 은 항상 접근 가능하고 기본값은 열림. 하나를 끄면 **사이드바 메뉴 숨김 + Your Island 화면추가 목록 제외 + 이미 담긴 Island 패널 접근 차단(잠금 안내) + 직접 URL 접근 차단(홈으로 리다이렉트)** 이 동시에 적용된다 — `useNavCatalog` 의 `featureAllowed`, `IslandPanelHost`, `App.tsx` 의 `RouteAccessGate` 가 전부 같은 `canAccessFeature(feature_access, path, user)` 판정을 공유하기 때문. `feature_access` 맵의 키는 라우트 경로 자체(예: `/wbs`)라 화면별 개별 매핑이 필요 없다. 서버도 같은 규칙을 강제한다 — `backend/app/auth/feature_access.py` 의 `FEATURE_API_PATTERNS` 에 등록된 **화면 전용 API** 는 인증 라우터 공통 의존성(`enforce_feature_access`)이 403 으로 막는다(여러 화면이 공유하는 API 는 등록하지 않는다). 새 화면 전용 API 를 만들면 이 표에도 추가한다.
  - `접근 제어` 탭 하단 `ClusterViewerMaskSetting`(MacCard "클러스터 네트워크 정보 (viewer)"): 켜면 viewer(및 admin·operator 외 역할)의 `/clusters` 목록·상세 응답에서 IP·CIDR·bond IP/MAC·호스트명·AS 번호·API 엔드포인트·Prometheus/Alertmanager 주소·`node_ips`·`kubeconfig_path`·`cilium_config` 를 비우고 `network_masked=true` 를 붙이며, `GET /clusters/{id}/cilium-config` 는 kubectl 없이 `source: "masked"` 를 준다. 기본 off. `GET/PUT /api/v1/ui-settings/cluster-viewer-mask`(PUT admin 전용, 값이 바뀌면 감사 `settings.cluster_viewer_mask.update`) — 판정 `backend/app/services/cluster_network_mask.py`. 다른 화면(인프라 노드·토폴로지)의 IP 는 "화면별 노출"로 막는다.
  - `접근 제어` 탭 하단 `ClusterEndpointAllowlistSetting`(MacCard "클러스터 API 엔드포인트 허용 대역"): 한 줄에 하나씩 CIDR 또는 호스트명(`*.k8s.local` 와일드카드). 비어 있으면 제한 없음(기본). 채우면 클러스터 생성(연결 검증 생략 시에도)·`api_endpoint` 변경, 그리고 kubeconfig 등록·교체·경로 변경 시 kubeconfig 의 `server` 가 대역 밖이면 422 로 거절되고, 연결 검증(`/verify`·`/verify/stream`)은 그 주소로 요청을 보내지 않는다(api_endpoint 가 밖이면 api_server 실패 + 나머지 건너뜀, kubeconfig server 만 밖이면 인증 단계만 건너뜀). 호스트명 엔드포인트는 **호스트명 항목으로만** 허용되고 DNS 로 풀어 CIDR 과 비교하지 않는다(DNS rebinding 우회 방지). `GET/PUT /api/v1/ui-settings/cluster-endpoint-allowlist`(PUT admin, 잘못된 항목 422, 변경 시 감사 `settings.cluster_endpoint_allowlist.update`) — 판정 `backend/app/services/cluster_endpoint_policy.py`.
  - `가입 신청` 탭(사용자·접근 그룹) `components/settings/SignupRequestsPanel.tsx`: MacCard "가입 신청 창구"(켜기·허용 이메일 도메인·안내 문구·비밀번호 최소 길이·대기 기한·보관 일수·대기 상한, LDAP/SSO 가 켜져 있으면 아이디 겹침 경고 — `GET/PUT /auth/signup/settings`) + "가입 신청"(상태별 `SegTabs` 건수, 대기는 오래된 순, 승인=역할 viewer/operator 선택·메모 / 거절=신청자에게 보이는 사유, `ConfirmDialog` + `RunLogPanel` 실행 로그 `settings-signup`). 신청 접수 시 admin 알림 종(`signup_request`, 링크 `/settings?tab=signup`).
  - `접근 제어` 탭 `AccountLockoutSettings`(MacCard "계정 잠금 정책", 설명은 제목 옆 `InfoHint`): 계정 잠금 사용 · 등록 IP 예외 · 잠금까지 연속 실패(3~20) · 인증번호 유효(1~60분) · 재발송 간격(10~600초) · 인증번호 입력 허용(1~10회), 메일 채널이 없으면 "관리자만 풀 수 있습니다" 경고 — AppSetting `auth.lockout`, `GET/PUT /api/v1/auth/lockout/settings`(admin, 변경 시 감사 `settings.auth_lockout.update`).
  - `접근 제어` 탭 하단 `OidcSettingsPanel`(MacCard "사내 SSO 로그인 (OIDC)", R-7): 사내 IdP 로그인 설정 — AppSetting `auth.oidc`. 상세는 [SSO 로그인 콜백](#sso-로그인-콜백-authcallback) 절. `GET/PUT /api/v1/auth/oidc/settings`·`POST /settings/test`(admin, "연결 확인"은 `runLogged` 실행 로그).
  - `접근 제어` 탭 하단 `LdapSettingsPanel`(MacCard "사내 디렉터리 로그인 (LDAP/AD)", R-7): AppSetting `auth.ldap` — 서버 URL(여러 개 순서대로)·StartTLS·인증서 검증·사설 CA PEM·타임아웃, 바인드 방식(직접 바인드 템플릿 `{username}@도메인` / 서비스 계정 검색 후 재바인드), 표시 이름·이메일·그룹 속성, 허용 그룹, 자동 생성(viewer/operator), 우선순위(`local_first`/`ldap_first`), 로컬 admin 보호(기본 켬). "연결 확인"은 저장 전 입력값으로 연결 → 서비스 바인드 → (테스트 사용자명) 검색을 `runLogged` 실행 로그로 보여준다. 서버·TLS·서비스 계정 DN 을 바꿔 확인할 때는 저장된 비밀번호를 쓰지 않으므로 비밀번호를 다시 입력해야 한다(감사 `settings.ldap.test`). `GET/PUT /api/v1/auth/ldap/settings`·`POST /settings/test`(admin). 로그인은 기존 `/auth/login` 하나 — 디렉터리 미도달·모듈 없음만 있으면 503(비밀번호 오류와 구분).
  - 나머지 탭은 각각 전용 매니저 컴포넌트를 그대로 렌더(운영레벨/서비스/LAKE타입/시스템 담당자/Jira/백업/감사로그).
  - `시스템 진단` 탭(`SystemDiagnosticsPanel`, admin): `GET /api/v1/system-diagnostics`(`system_diagnostics.py`) 를 30초마다(끌 수 있음) 모아 맨 위에 문제 목록, 아래 섹션 카드 — **backend 파드**(Redis heartbeat 로 살아 있는 전 파드·버전·기동·부팅 소요·메모리, 버전 섞임·화면/백엔드 버전 불일치 경고), **부팅 마이그레이션**(응답한 파드의 실패 단계·오래 걸린 단계·직렬화 lock 결과·미룬 DDL), **Celery**(브로커·워커별 실행/예약·큐 길이), **데이터베이스**(연결 사용률·풀, lock 대기 세션과 막는 pid, 오래 열린 트랜잭션 — 쿼리 리터럴은 가림), **점검 수행**(대기·실행·오래 대기/실행), **최근 서버 오류**(1h/24h·많이 난 경로·최근 5건 → 서버 오류 탭 링크). 섹션은 정상이면 중립색, 수집 실패는 "수집 실패"+사유.
  - `서버 오류` 탭(`SystemErrorManager`, admin): 처리 안 된 예외·5xx 응답을 요청 ID·경로로 찾는다(`GET /api/v1/system-errors`, `system_errors.py`). 행을 펼치면 스택(`LogViewer`)·파드·버전, 요청 ID 로 찾으면 같은 요청의 감사 기록도 함께. 오류 토스트의 "원인 보기"가 `?tab=server-errors&rid=` 로 연다(한 건이면 자동 펼침).
  - `운영레벨` 탭(`OperationLevelsManager`): 레벨마다 **보호** 체크(`guarded` — 기본 production·dr). 보호 레벨 클러스터의 k9s·노드 SSH 는 연결 전 확인 창, k9s 는 읽기 전용 기본. `GET/PUT /api/v1/ui-settings/operation-levels` 응답은 항상 bool(값이 없으면 value 가 production·dr 이면 true).
  - `테넌트` 탭(`TenantManager`, 멀티테넌시 1단계): 좌측 테넌트 목록(추가) + 우측 정보(이름/설명·삭제) · 멤버(operator/viewer 체크) · 클러스터 바인딩(클러스터별 `바인딩 없음`/`read`/`operate`) 카드, 카드별 저장. 바인딩이 있는 클러스터는 바인딩된 테넌트 멤버에게만 보이고(클러스터 목록·사이드바·대시보드·점검 매트릭스·이력·이벤트·알람에서 제외, 조회 API 403), 실행·변경은 `operate` 멤버만 가능 — 서버 판정 `services/cluster_access.py`, API `GET/POST/PUT/DELETE /api/v1/tenants`, `PUT /tenants/{id}/members`·`/bindings`, `GET /tenants/my-cluster-access`(`routers/tenants.py`, 관리 API 는 admin 전용·감사 로그 `tenant.*`). 상세 하단 **LLM 라우팅 (테넌트 전용)** 카드(`TenantLlmRoutingCard`, 멀티테넌시 4단계): 용도별 primary/fallback 프로필(임베딩 제외)을 지정하면 이 테넌트 멤버의 Agent 채팅이 전역 라우팅 대신 그 프로필을 쓴다(`PUT /tenants/{id}/llm-routing`, 판정 `services/llm/service.py` `effective_route`). 테넌트 목록 항목에 최근 24h LLM 호출 수(`GET /tenants/llm-usage`)가 붙는다. 정보 카드의 **동시 실행 상한**(멀티테넌시 5단계, `tenants.max_concurrent_runs`, 비우면 제한 없음)을 지정하면 이 테넌트 소유 클러스터(operate 바인딩 우선)에 대한 배치잡·운영 점검·점검 매트릭스 일괄 수행·심층 점검·효율화 적용이 그 수만큼만 동시에 돌고, 나머지는 15초 간격 재시도로 대기한다(`services/tenant_concurrency.py`). 상세의 **실행 슬롯** 카드(`TenantRunSlotsCard`, `GET /tenants/run-slots` 5초 폴링)에 실행 중·대기 중 목록이, 목록 항목에 `실행 n/상한 (대기 m)` 이 붙는다.
  - `클러스터 권한` 탭(`ClusterAccessManager`, `?tab=cluster-access`): 상단 「사용자별 / 역할별」 탭(`SegTabs`) + 적용 순서 ⓘ. **사용자별** — admin 이 **사용자 한 명 단위로** 등록된 클러스터마다 `기본`(직접 지정 없음)/`숨김`/`읽기`/`편집` 을 지정한다. 좌측 사용자 목록(검색, 직접 지정 개수) + 우측 클러스터 표(세그먼트 · 실제 적용 · 근거 — 직접 지정/테넌트 이름/지정 없음(제한된 클러스터)/제한 없음/admin), 「변경된 항목만」·되돌리기·일괄 저장. 규칙: 직접 지정이 테넌트보다 우선, 읽기·편집 지정이 하나라도 있는 클러스터는 지정·바인딩 없는 사용자에게 숨김, `숨김` 지정만으로는 다른 사용자에게 영향 없음, 「편집」도 viewer 역할이면 「읽기(역할 제한)」. 표에 「역할 지정」 열(그 사용자 역할에 지정된 값), 근거에 `역할 <role>`. **역할별** — 클러스터 × 역할(operator·viewer, 열 머리에 사용자 수) 한 표에서 역할마다 `기본`/`숨김`/`읽기`/`편집` 을 지정하고 일괄 저장, 제한된 클러스터는 「제한」 태그(hover 사유). 적용 순서: admin → 사용자 직접 지정 → 역할 지정 → 테넌트 → 기본 규칙. 역할 지정은 클러스터를 제한하지 않는다(다른 역할 영향 없음), 읽기·편집은 제한된 클러스터도 연다. 선택지·카드 설명은 전부 hover. API `GET /cluster-access/roles` · `PUT /cluster-access/role-grants/bulk`(감사 로그 `cluster_access.role_grant`) · `GET /cluster-access/summary` · `GET /cluster-access/users/{user_id}` · `PUT /cluster-access/grants/bulk`(`routers/cluster_access_grants.py`, 감사 로그 `cluster_access.grant`), 판정 `services/cluster_access.py` `cluster_access_with_source`. Hook `hooks/useClusterAccessGrants.ts`.
  - 테넌트는 업무·지식 데이터의 **공유 범위** 단위이기도 하다(멀티테넌시 3단계): 업무 항목·프로젝트·업무 가이드·운영 노트·마인드맵 폼의 `TenantScopeSelect`(선택지 `GET /tenants/mine`)로 테넌트를 고르면 그 멤버·admin 만 본다(`services/tenant_scope.py`). 데이터가 남은 테넌트는 삭제 시 409 로 테이블별 건수를 알려준다.
  - `감사 로그` 탭(`AuditLogManager`): 액션·사용자·상태 필터 + 테넌트가 있으면 **테넌트** 필터(전체/귀속 없음/테넌트별)와 테넌트 열(멀티테넌시 5단계 — `audit_logs.tenant_id`/`tenant_name`, 대상 테넌트 → 클러스터 바인딩 → 행위자 단일 소속 순으로 `services/audit_logger.py` 가 추정, 이름은 기록 시점 스냅샷). API `GET /api/v1/audit-logs?tenant_id=<id|none>`.
  - `백업 / 복구` 탭(`BackupRestorePanel`)은 admin 전용 — 서버가 `/backup/meta`·`/export`·`/import*` 전부 `require_admin` 이고 export 는 감사 로그(`backup.export`)에 남는다. admin 이 아니면 API 를 호출하지 않고 "관리자 전용" 안내만 렌더한다.
  - `AI / LLM` 탭(`LlmSettingsTab`): 폐쇄망 LLM 이중 운용 설정 — ① LLM 엔드포인트 프로필 목록(사내 OpenAI-호환 서비스 / 인클러스터 Ollama, 상태 pill(모델 미준비 / 자동 해석 표시)·연결 테스트·**연결 진단 실행**(설정 원천(실제 호출 URL·HTTP 옵션)→DNS→포트→프록시 경로→서버→모델→모델 정보→응답 단계 SSE 실행 로그 + 응답 코드·`server` 헤더 기반 조치 힌트(HTTPRoute hostnames/URLRewrite·TLS CA·프록시·인증 헤더), `RunLogPanel` "로그 보기", 모델 목록은 `/v1/models`→`/models`→`/model_group/info`→`/model/info` 순 시도(경로별 HTTP 코드 로그), 기본 모델이 비면 용도별 라우팅 모델로 응답 시험, 그것도 없으면 서버 모델로 시험 후 자동 해석된 모델명 저장 버튼)·편집/삭제, `ProfileEditModal` 에서 provider(OpenAI 호환 — LiteLLM·vLLM 권장 / Ollama)/URL/기본 모델(선택 — LiteLLM 이면 비움, 엔드포인트 목록 조회는 저장 전 편집 값으로 `POST /llm/probe-models` — 실패 사유 표시)/API 키 참조(credential·env)/타임아웃/동시성 + **HTTPRoute·게이트웨이로 직접 연결** 체크 시에만 보이는 고급 옵션(API 경로·Host 헤더·TLS 검증·CA 번들 경로·환경 프록시 사용·인증 헤더 이름/스킴·추가 헤더) 편집) ② 용도별 라우팅 테이블(챗봇/장애분석/점검리뷰/아키텍처문서/트렌드/AI 진단/운영 점검 리포트/위키 작성/질문 재작성/검색 재순위/임베딩 × primary/fallback, 각 칸은 프로필 + 용도별 모델(`RouteModelInput` — 그 프로필의 모델 목록 datalist, 비우면 프로필 기본 모델, 둘 다 비면 경고) — LiteLLM 프로필 하나로 용도마다 다른 모델, 임베딩은 모델 칸 없음) ③ 분석기 백엔드(rule_based/local_llm/claude)·응답 언어(ko/en)·임베딩 모델(변경 시 재계산 경고)·근거 검색 방식(하이브리드/벡터만/키워드만)·이어지는 질문 재작성·검색 결과 재순위·긴 대화 요약 기억(AppSetting `llm_settings.rag`·`chat_memory`, 라우팅 표·일반 설정 카드 아래 저장 버튼 + 「저장하지 않은 변경」 표시) ④ API 키 등록(암호화 저장 `llm_credentials`, 원문 재표시 없음) ⑤ **알람 자동 분석 범위**(전역 on/off + 디바운스/전역 시간당 상한 + 규칙 테이블: 클러스터/네임스페이스·알람명 패턴/최소 심각도/시간당 상한/로그 포함/완료 알림 — priority first-match, 저장 시 llm 큐 워커 부재 경고) ⑥ 최근 24h 사용량(프로필×용도 호출/오류/지연/토큰 — 분석 범위 확대 전 부하 확인용). Backend: `GET/PUT /api/v1/llm/settings`, `GET /llm/health`, `GET /llm/profiles/{name}/models`, `POST /llm/probe-models`, `POST /llm/test`, `POST /llm/diagnose`(SSE), `GET /llm/usage`, `GET/PUT /llm/analysis-scope`, `GET/POST/DELETE /llm/credentials`(`llm_settings.py` — AppSetting `llm_settings`/`llm_analysis_scope` + `services/llm/` 게이트웨이). Frontend hooks: `useLlmSettings.ts`.
  - `스키마 점검` 탭: `SchemaHealthPanel` — 모델(`Base.metadata`)과 실제 DB 를 비교해 드리프트(missing_table / missing_column / not_null_drift)를 표로 보여주고, **안전한 것만**(컬럼 추가 nullable · 레거시 NOT NULL 해제) 복구한다. `실행 계획 보기`(dry-run)로 실행될 SQL 을 먼저 확인할 수 있다. Alembic 없이 `create_all` 로 운영하는 구조상 오래된 DB 가 모델과 어긋나 특정 기능만 500 이 나는 문제를 서버 로그 없이 화면에서 진단·복구하기 위한 탭.
  - 나머지 탭은 각각 전용 매니저 컴포넌트를 그대로 렌더(운영레벨/시스템 담당자/접근제어/Jira/백업/감사로그).
  - ClusterSidebar 미사용(전역 설정 화면이라 클러스터 단위 필터 없음).
- **Frontend**: `useClusters()`+`useClusterStore`, `useUpdateCluster()`, `useDeleteCluster()`(`hooks/useCluster.ts`) · `useAssignees()`(담당자 카운트) · `useUiSettings()`/`useUpdateUiSettings()`(`hooks/useUiSettings.ts`) · `useOperationLevels()`(`hooks/useOperationLevels.ts`) · `useHomeStore`(`scheduleBg`) · `useDebugStore`(Debug 탭 토글, localStorage) · `useQuery(['management-servers'], managementServersApi.getAll)` + `useMutation`(`managementServersApi.delete`). 직접 호출 api 함수: `clustersApi.verify`, `managementServersApi.ping/create/update/delete`, `updateClusterMut.mutateAsync`(아이콘 저장 포함).
- **Backend**: `GET/PUT/DELETE /api/v1/clusters`, `POST /api/v1/clusters/{id}/verify`(`clusters.py`) · `GET/POST/PUT/DELETE /api/v1/management-servers`, ping 엔드포인트(`management_servers.py`) · `GET/PATCH /api/v1/ui-settings`(홈 아이콘 등, `ui_settings.py`, `AppSetting` 모델 기반 key-value 저장: `UI_SETTINGS_KEY`/`OPERATION_LEVELS_KEY`/`FEATURE_ACCESS_KEY`) · `GET/PUT /api/v1/me/home-prefs`(기본 홈 탭, `home_prefs.py` — 사용자별 `user_settings` 행) · **시스템 담당자**(명부+계정 통합): `GET/PUT /api/v1/ui-settings/assignees`(admin 전체 목록 upsert, `users` 테이블 직접 조회/갱신 — 삭제는 없음), `PUT /api/v1/ui-settings/assignees/me`(본인 행 부분 수정, 로그인 사용자 누구나) — `ui_settings.py`. 계정 역할 변경/비밀번호 재설정/삭제/명부 무관 계정 생성은 `GET/POST /api/v1/auth/users` · `PUT /api/v1/auth/users/{id}/role` · `POST /api/v1/auth/users/{id}/password` · `DELETE /api/v1/auth/users/{id}`(`auth.py`, `Depends(require_admin)`, `User` 모델 role: `admin`/`operator`/`viewer`. 자기 자신 대상 삭제/역할변경은 400 거부, 모든 변경은 `audit_logger.record(action="user.create"/"user.delete"/"user.role.update")`) · 운영레벨/서비스카탈로그/Jira/백업/감사로그는 각 하위 매니저 컴포넌트가 별도 라우터(`work_item_custom_fields.py`, `jira.py`, `backup.py`, `audit_logs.py` 등) 호출 · 스키마 점검은 `GET /api/v1/schema-health`, `POST /api/v1/schema-health/repair?dry_run=`(`schema_health.py` + `services/schema_health.py`, admin 전용). 부팅 시에도 `main.py` 의 `_sync_missing_model_columns`(누락 컬럼 보강)와 `_relax_not_null_drift`(레거시 NOT NULL 완화)가 자동 실행된다.
- **핵심 기능**:
  - 클러스터 등록/수정/삭제/연결확인(Verify)/Kubeconfig 조회·수정/아이콘 설정(클러스터별 picker — 일괄 생성 버튼은 삭제됨).
  - 관리서버(Jump Host/Bastion 등) 등록/수정/삭제/Ping 상태 확인.
  - 홈 화면 아이콘(업무/플랫폼 모드별) 및 업무 스케줄 배경색 커스터마이즈.
  - 시스템 담당자(명부+로그인 계정 통합 CRUD/역할변경/비밀번호 재설정, 본인 자기강등·자기삭제 이중 차단)/운영레벨/관리 서비스(PEP·APP 카테고리+서비스 타입)/접근 제어/Jira·Confluence 연동(SSO 자동 로그인 — Confluence URL 설정 시 한 번의 로그인으로 두 세션 동시 캡처, 만료 시 자동 재로그인)/Debug 로그/백업·복구/감사 로그 등 전역 운영 설정을 탭 단위로 통합 관리.
  - Debug 탭은 페이지별 API 호출 로그 패널 토글(localStorage 저장, 서버 상태 아님).
- **URL 상태(D-029)**: `?tab=` · 관리 서비스 하위 탭 `domain`(pep|app) — 탭 전환이 다른 쿼리를 지우지 않는다. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

## 클러스터 — 모니터링 / 리소스 관리

### DevOps Manager — 첫 화면 (`/`, `/manager`)

> **[2026-12-09] 로그인 첫 화면 · 레일 앱 제거** — DevOps Manager 가 `/` 가 됐다(로그인하면 여기로 온다, 레일 로고 = 이 화면).
> 옛 `/manager` 는 쿼리(`?tab=ai&report=`)를 지닌 채 `/` 로 넘긴다(`App.tsx` `RedirectManagerHome`). 사이드 레일의 앱
> 「DevOps Manager」(`/manager`)·「K8s 클러스터」(`/k8s`)는 지웠다 — 클러스터 목록 flyout(`K8sClusterFlyoutBody`)은 레일 로고에
> 마우스를 올리면 열린다. 저장된 설치 목록·즐겨찾기의 두 경로는 서버가 읽을 때 버린다(`services/home_prefs.py` `RETIRED_PATHS`,
> 신규 계정 기본 레일은 빈 목록). 클러스터 화면은 아래 「Manager 클러스터 화면」 섹션.
> 상단 메뉴의 노드·진단·차트 항목은 클러스터 화면 뷰다 — 첫 화면에서는 문제 먼저 정렬한 첫 클러스터, 클러스터 화면에서는 그 클러스터로
> 가고 메뉴 머리에 「<클러스터> 기준」이 보인다(관리 ▸ 서비스 구성도 같다).

> **[2026-12-09] 상태 그리드 고정 · 실시간 추이 · Grafana 공유 패널** — 상태 탭 오른쪽 위에 **상태 그리드**(`ManagerStatusGrid`)가 늘 보인다
> (「서비스 매트릭스」 토글·`ManagerMatrix` 삭제). 열 = 클러스터(위험·경고 칸 많은 순) + 「이상」 수, 행 = **서비스**(K8S 서비스 7개·노드 OS·앱 서비스(정상/전체)·알람)
> + **점검**(운영 점검 + 점검 매트릭스 영역 K8S·네트워크·스토리지·OS·앱 — 영역은 가장 나쁜 상태, ▸ 로 항목별 펼침, 펼침 상태는 localStorage `mgr:status-grid:expanded`).
> 정상 칸은 회색, 경고·위험만 상태색 · 상태형 실패 빗금 · 판정 보류 점선 · 결과 없음 테두리 · 최근 실행 실패 점(`heatmapModel` 재사용). 칸 hover = 사유 툴팁 + 왼쪽 목록 행과 열 강조(서로),
> 칸 클릭 = 서비스·노드 OS·앱·점검·알람 화면. 범례는 카드 ⓘ. 왼쪽 목록의 걸러 보기·검색 줄은 지웠다.
> 그 아래 **추이**(`ManagerCharts`) — 접기(localStorage `mgr:charts:open`) · 고른 범위 안에서 **실시간 갱신**(30분 10초·1시간 15초·6시간 30초·1일 1분·7일 5분마다,
> 서버 점 간격 15초·15초·1분·5분·30분) · 「실시간 · N초마다 · M초 뒤 갱신」 · 일시정지 · 탭이 숨겨지면 멈춤. 관리자 「+ 차트 추가」(`ManagerChartAddPane`, 오른쪽 패널) —
> **PromQL** 또는 **Grafana 공유**(패널 공유 「링크」/「임베드」 코드 붙여넣기 → 「읽기」: 호스트(허용 목록)·대시보드·패널·조직·변수·시간 + 패널 분석(종류·데이터소스·쿼리·단위·직접 그리기 가능 여부)
> → 변수 매핑(클러스터마다 `$cluster` | 고정) · 제목·단위·최대 · 화면 시간 범위 따르기 · 표시 방식 **실시간 — PEP 가 그림(기본)** | **Grafana 임베드(예비, 히트맵·표·변환·수식 패널은 자동 전환)**).
> 같은 패널에 「Grafana 연결」(허용 호스트·서비스 계정 토큰(암호화 저장, 화면엔 있음/없음만)·TLS 검증). Grafana 차트 카드에 「Grafana 에서 열기」.
> 임베드는 Grafana `allow_embedding`·사용자 로그인(또는 익명)과 PEP nginx CSP `frame-src` 에 Grafana 주소가 필요하다(실시간 모드는 필요 없음).

> **[2026-12-14] 색 정리** — 색은 상태(어디가 문제인가)와 운영 레벨(어느 환경인가) 두 가지만. 목록 그룹 머리 = 운영 레벨 색(`levelSectionClasses`),
> 그리드 열 아래 운영 레벨 띠, 위험·경고 클러스터 머리 줄 옅은 상태색, 그리드 이상 수 글자색 = 행의 가장 나쁜 칸, 이상 없는 행 이름은 흐리게.

- **파일**: `frontend/src/pages/ManagerPage.tsx` + `frontend/src/components/manager/{ManagerClusterList,ManagerStatusGrid,ManagerCharts,ManagerChartAddPane,ManagerChartSettingsDialog,ManagerIssues,badges}.tsx`·`shared.ts`, 훅 `hooks/useManager.ts`, API `managerApi`(`services/api.ts`). Backend `routers/manager.py` + `services/manager_overview.py` + `services/manager_grafana.py`.
> **[2026-12-11] 알람 표시 위치 개선** — 알람을 숫자만이 아니라 **이름**으로, 늘 **맨 위**에.
> 클러스터를 펼치면 첫 줄이 「열린 알람」(`ManagerAlarmList` — 위험 먼저·최근 순 상위 3건: 심각도 · 알람 이름(→ 그 이름으로 거른 인박스) · 대상(리소스·네임스페이스) · 귀속 칩(서비스·앱 화면) + 「그 밖 N건」).
> 상태 그리드는 맨 위 「알람」 묶음의 「열린 알람」 행(툴팁 = 상위 알람 이름). 클러스터 화면 상태 탭은 맨 위 한 줄 = 「지금 문제」(알람 외) | 「열린 알람」(상위 20건 전부, 귀속 안 되는 알람 포함).
> 서비스 줄 알람 배지 색 = 알람 심각도(전에는 서비스 상태). 「모든 문제」 탭은 알람 한 건 = 한 줄이고, 알람만으로 생긴 서비스·앱 문제 줄은 빼서 중복 집계를 없앴다.
> 앱 서비스 배지·앱 상세는 `/alerts?cluster=&q=<네임스페이스>`, DevOps 관리 서비스 상세는 `/alerts?q=<인스턴스>` 로 거른 인박스를 연다.
> Backend: 개요 `alarms.items`(`_alarms` — `ALARM_ITEMS_LIMIT` 20, 귀속 `owner` = 서비스 구성 감시 `labels.service`·노드 파라미터 에이전트(LINUX)·앱 리소스 일치) · 서비스 행 `alert_counts`.

> **[2026-12-11] 브라우저 탭 이름 고정** — `/` 와 `/manager/*` 하위 화면 전부 탭 이름이 「DevOps Manager」(`hooks/usePageTitle.ts` `DEVOPS_MANAGER_TITLE` — 라벨 오버라이드·로케일·앱 제목과 무관).

> **[2026-12-14] 색 정리** — 색은 상태(어디가 문제인가)와 운영 레벨(어느 환경인가) 두 가지만. 목록 그룹 머리 = 운영 레벨 색(`levelSectionClasses`),
> 그리드 열 아래 운영 레벨 띠, 위험·경고 클러스터 머리 줄 옅은 상태색, 그리드 이상 수 글자색 = 행의 가장 나쁜 칸, 이상 없는 행 이름은 흐리게.

- **파일**: `frontend/src/pages/ManagerPage.tsx` + `frontend/src/components/manager/{ManagerClusterList,ManagerAlarmList,ManagerStatusGrid,ManagerCharts,ManagerChartAddPane,ManagerChartSettingsDialog,ManagerIssues,badges}.tsx`·`shared.ts`, 훅 `hooks/useManager.ts`, API `managerApi`(`services/api.ts`). Backend `routers/manager.py` + `services/manager_overview.py` + `services/manager_grafana.py`.
- **목적 / UX**: (2026-12-04) 여러 클러스터를 한 화면에서 보는 홈 — Cloudera Manager 홈처럼 「클러스터 ▸ 서비스」 상태를 한눈에. 홈(`/`)과 별개 화면이고 사이드바 「K8s 클러스터」 그룹에 있다. 클러스터 10개 이상을 가정해 **클러스터 한 줄 요약 + 문제 먼저**로 그린다.
- **UI 구성**:
  - 헤더 actions: 다시 읽기. 탭: **상태 / 모든 문제(개수) / 구성(개수)**.
  - 상태 탭 좌측 — 클러스터 목록(`ManagerClusterList`): **운영 레벨**(클러스터 `operation_level`, Settings 의 운영 레벨 목록 순서)별 묶음, 문제 있는 클러스터가 위. 한 줄 = 펼치기 ▸ · 상태 아이콘 · 이름(→ 허브 노드) · K8S 버전 · 노드 수 · 알람·구성 문제 배지. 문제 있는 클러스터는 처음부터 펼쳐지고 **K8S** 그룹(문제 서비스만, 정상은 「정상 N개」 한 줄 — 누르면 전부) · **열린 알람** · **점검** 문제 · **노드 OS**(LINUX·NIC 서비스 구성 + 최근 노드 인스펙터 판정 → 노드 인스펙터) 줄. kubeconfig 미등록 클러스터는 「미등록」 + 「등록」(→ `/cluster-manage`) 한 줄만.
  - 상태 탭 우측 — 상태 그리드(위 2026-12-09 참고) + 추이 차트(`ManagerCharts` — 시간 범위 30분~7일, 클러스터가 4개를 넘으면 마지막 값 상위 3개만 `--chart-1~3` 색, 나머지는 옅은 회색 선 + 범례 「나머지 N개」 hover). Prometheus 연동 꺼진 클러스터는 ⓘ 로 알리고, 전부 꺼졌으면 빈 상태 하나.
  - 관리자 — 차트 편집 대화상자(제목·단위·최대값·PromQL, `$cluster`·`$w` 치환, 기본값 되돌리기).
- **Backend**: `GET /api/v1/manager/overview`(클러스터별 K8S 서비스 7개 = `service_config.status.service_status`, 노드 OS = LINUX·NIC + 최근 `NodeInspectRun`, 점검 = `OpsCheckService.summarize`, 알람 = firing·미확인 `alert_events`. 볼 수 있는 클러스터만, 클러스터별 20초 캐시, 한 서비스 실패는 그 칸만 `unknown`) · `GET /manager/charts?range=`(클러스터별 Prometheus 범위 질의 병렬, 20초 예산, 범위·클러스터 집합별 8초 캐시 — 여러 화면의 실시간 조회가 겹쳐도 한 번만 질의. Grafana live 차트는 `/api/ds/query` 로 클러스터마다) · `GET|PUT /manager/settings`(AppSetting `manager.charts`, PUT 은 admin + 감사, Grafana 차트는 홈 범위·허용 호스트만) · `GET|PUT /manager/grafana/settings`(admin, AppSetting `manager.grafana` — 허용 호스트·토큰 `secret_box` 암호화, 감사 `manager.grafana.update`) · `POST /manager/grafana/inspect`(admin — 공유 주소 읽기 + `/api/dashboards/uid/{uid}` 패널 분석(접힌 행 포함, `${ds}` 변수 해석) + 임베드 허용(X-Frame-Options) 확인, 실패는 `error` 로).
- **세 묶음(2026-12-04)**: 클러스터를 펼치면 같은 단계에 **K8S · 앱 서비스 · 노드 OS**. 앱 서비스 묶음 머리의 「+」(operator·클러스터 편집 권한, 아니면 비활성 + 사유)로 `ManagerAppDialog` 등록 — 클러스터 · 네임스페이스(K8S 목록) · 서비스 이름 · 대상 리소스(**라벨 셀렉터**: 입력하는 동안 네임스페이스 리소스의 일치 여부 표시, 워크로드 라벨에서 추천 셀렉터 칩 / **직접 고르기**: 체크) · 정상 기준(모든 레플리카 Ready | 최소 50%) · 담당자 · 설명. 앱 줄 = 상태 · 이름 · 네임스페이스 칩 · 알람 배지(→ `/manager/apps/:appId`), 정상 앱은 「정상 N개」로 접힘. 노드 OS 줄 = 상태 · OS·커널 요약(→ `/manager/os/:clusterId`). 클러스터 행에 앱 서비스 수, 상태 그리드에 「앱 서비스」 행(정상/전체), 「모든 문제」 탭에 앱·노드 OS 문제 포함.
- **Backend 추가**: 개요가 앱 서비스(`manager_apps.apps_status_bulk` — (클러스터, 네임스페이스)마다 K8S 목록 한 번, 병렬, 12초 예산)와 노드 목록(`os_nodes_bulk` — 기준·다수결 불일치·NotReady·에이전트 무응답)을 캐시에 없는 클러스터만 먼저 읽는다. 차트 정의는 범위 3개(cluster·app·os) — AppSetting `manager.charts` 의 `charts`·`app_charts`·`os_charts`, 차트 편집 대화상자에 범위 탭.
- **AI 운영 탭(2026-12-07, K8S LLM OPS)**: 탭 **상태 / 모든 문제 / 구성 / AI 운영(열린 AI 이슈 수)**, `?tab=ai`(`&report=<id>`)로 URL 동기화. 왼쪽 「클러스터별 AI 이슈」(`components/manager/ManagerAiTab.tsx` — 심각·경고 수·상위 이슈 제목, 누르면 허브 `/manager/clusters/:id/ai-diagnose`, 아래 줄에 자동 분석·리포트 cron 설정 요약) · 오른쪽 「운영 점검 리포트」(날짜 목록 + `ReportView` — 요약·권장 조치는 LLM, 집계 표는 코드 집계, LLM 장애 시 「집계만」 표시, MD 내보내기) · 「지금 생성」(admin, `POST /llm-ops/reports/generate/stream` SSE → `RunLogPanel` + `useLogPref('llm-ops-report')`, 중지는 로그 따라가기만 멈춤). 상태 탭 클러스터 행에 `AiBadge`(열린 AI 이슈). Backend `routers/llm_ops.py` `/overview` · `/reports*`, `services/llm_ops/report.py`.
- **라이프사이클 탭(2026-12-09 목업 · 12-10 시트 · 12-11 실제 데이터)**: `?tab=lifecycle` — `GET /api/v1/lifecycle/overview`(저장된 최신 판정만 읽음, 판정 없음). 「라이프사이클」 시트(행 = 클러스터, 문제 먼저·정상은 「정상 N개」로 접기 / 열 = 상태 · 클러스터 · 운영 레벨 · 단계(미지정이면 「Day 2 운영 미지정」) · Day 0~3 · 문제(필수 미통과·경고 수)). Day 칸 = 지난 단계 「완료」 · 현재 단계 `통과/전체`(문제면 상태 아이콘) · 다음 단계 「–」, 개수 사유는 칸 hover. 아래 「<클러스터>」 시트(행 = Day — 상태 · 진행 · 통과 · 현재 단계 문제 항목 · 「점검」 → K8S 인스펙터 `?groups=dayN`). 단계별 수·문제는 K8S 인스펙터 DAY 그룹 결과로 센다. `components/manager/lifecycle/{LifecycleTab.tsx,meta.ts}` · `useLifecycleOverview`. 백엔드 `routers/lifecycle.py` 는 이 개요 하나만 둔다.

- **상단 메뉴(2026-12-04 · 12-14 상단바로 이동)**: 전역 상단바 왼쪽 「DevOps Manager」 + `ManagerMenuBar`(Manager 화면에서만, 본문 제목줄은 화면 읽기용 `h1` 만 남기고 다시 읽기 버튼은 탭 행 오른쪽, 감사·설정은 관리자만) — **클러스터**(상태 순 목록 → 허브 노드, 클러스터 관리) · **노드**(전체 노드·노드 인스펙터·OS 파라미터 감시·노드 라벨·서버 사양) · **진단**(파드 병목·Cilium BPF 추적·Cilium 데이터패스·패킷 흐름·AI 장애 분석) · **감사**(→ Settings 감사 로그 탭) · **차트**(클러스터 추이·관측 지표·실시간 이벤트) · **관리**(클러스터 관리·알람·알람 등록 요청·공통 서비스·버전·설정). Radix DropdownMenu, 이미 있는 화면으로 바로 간다.
- **DevOps 관리 서비스(2026-12-04)**: 클러스터 목록 아래 `ManagerDevopsList` — 종류별 묶음 **Jenkins · ArgoCD · Keycloak · Isilon NAS · Nexus Private Registry**(머리 = 가장 나쁜 상태·개수·「+」 등록), 문제 인스턴스만 보이고 정상은 「정상 N개」. 줄 = 상태 · 이름 · 버전 칩 · 알람 배지(→ `/manager/devops/:kind/:id`). 섹션 머리 「+」 등록 · 관리자 임계치(Isilon 쿼터 경고·위험 %, AppSetting `manager.devops`). 등록 대화상자 `ManagerDevopsDialog` — 종류 · 이름 · 호스팅(K8S: 클러스터·네임스페이스·워크로드 | Podman: SSH 호스트·컨테이너·SSH 계정 | 외부) · 주소 · 접속 정보(쓰기 전용, 암호화 저장) · 사용 클러스터 · 변경 감지 · 담당자 · 설명. Jenkins·ArgoCD·Keycloak·Nexus 는 공통 서비스 인스턴스, Isilon 은 Isilon 서버로 저장된다. 「모든 문제」 탭에 위치 「DevOps」 로 함께 모인다.
- **Backend 추가**: `GET /manager/devops`(공통 서비스 상태·버전(앱 API meta.version → 이미지 태그)·24시간 변경 수·열린 `common-service` 알람, Isilon 은 연결 상태 + 마지막 수집 캐시의 쿼터 판정) · `POST|PUT|DELETE /manager/devops/{kind}[/{id}]`(operator, 호스팅 클러스터 operate, 감사 `manager.devops.*`) · `PUT /manager/devops/settings`(admin) — `services/manager_devops.py`, 메타(담당자·Isilon 사용 클러스터) `manager_devops_meta`.

### DevOps 관리 서비스 상세 (`/manager/devops/:kind/:id`)

- **파일**: `frontend/src/pages/ManagerDevopsPage.tsx` · `components/manager/{ManagerDevopsList,ManagerDevopsDialog,ManagerMenuBar}.tsx`·`devopsIcons.ts`, 훅 `useManagerDevops`·`useManagerDevopsDetail`·`useSaveManagerDevops`·`useDeleteManagerDevops`·`useSaveManagerDevopsSettings`. Backend `routers/manager.py` `/manager/devops*` + `services/manager_devops.py`, 모델 `ManagerDevopsMeta`.
- **목적 / UX**: (2026-12-04) 여러 클러스터가 함께 쓰는 CI·배포·인증·저장소 서비스 하나. 위치 표시(DevOps Manager › DevOps 관리 서비스 › 종류) · 제목 옆 상태 · 종류·버전 칩 · 호스팅·담당. 문제면 사유 띠(수집 실패·연속 실패·쿼터 초과·열린 알람 → 알람 인박스).
- **UI 구성**: 공통 서비스(Jenkins·ArgoCD·Keycloak·Nexus) — 수집한 설정(컴포넌트 선택 + 키·값 찾기, 24시간 안 변경 표시) · 변경 이력(최근 30건). Isilon — 쿼터 표(경로·한도·사용·사용률 막대, 임계치 판정) · NFS 내보내기 · 명령 결과. 오른쪽 — 연결(주소·호스팅·접속 정보 저장 여부·사용 클러스터 링크·마지막 수집·변경 감지) · 수집 이력. actions: **지금 수집**(`POST /manager/devops/{kind}/{id}/collect/stream` SSE — 공통 서비스 수집(실행 이력·변경 감지·알람) | Isilon 읽기 전용 isi 명령을 명령마다 로그, 결과는 Isilon NFS 화면과 같은 캐시, `RunLogPanel` + `useLogPref('manager-devops-run')`, 관리자는 실행 명령 줄) · 공통 서비스 / Isilon NFS 화면 · 편집 · 삭제(danger 확인 — 등록·이력·접속 정보만).

### 앱 서비스 상세 (`/manager/apps/:appId`)

- **파일**: `frontend/src/pages/ManagerAppPage.tsx`(+ 같은 파일의 `ScaleDialog`) · `components/manager/{ManagerAppDialog,ManagerCharts(ChartPanel),LevelFigure}.tsx`, 훅 `useManagerApp`·`useManagerAppCharts`·`useDeleteManagerApp`. Backend `routers/manager.py` `/manager/apps*` + `services/manager_apps.py`, 모델 `models/manager_service.py` `ManagerAppService`.
- **목적 / UX**: (2026-12-04) DevOps Manager 에 등록한 네임스페이스 단위 주요 앱 하나. 위치 표시(DevOps Manager › 클러스터 › 앱 서비스) · 제목 옆 상태 아이콘 · 네임스페이스 칩 · 담당·등록일. 문제면 사유 띠(Ready 부족·CronJob 최근 실패·열린 알람).
- **UI 구성**: 왼쪽 — 리소스 표(종류·이름·상태(Ready n/m·스케줄)·재시작(+마지막 종료 사유 OOMKilled 등)·이미지, 머리에 셀렉터·정상 기준) · 열린 알람(네임스페이스 + 리소스 이름 앞부분 일치) · 최근 이벤트(앱 리소스·파드). 오른쪽 — 상태 일러스트(`LevelFigure` kind `app` — hairline 등각 선화, 레벨에 따라 반응 세기·자동 재생) · 차트(`ChartPanel` scope `app`, `$ns`·`$pods`). 헤더 actions: **재시작**(danger 확인 → `POST /manager/apps/{id}/restart/stream` SSE — 대상 확인 · rollout restart · Ready 대기 단계, `RunLogPanel` + `useLogPref('manager-app-run')`, 관리자는 `kubectl rollout restart …` 동등 명령 줄) · **스케일**(워크로드·레플리카 대화상자, 0 은 경고 → `/scale/stream`) · 로그(→ 허브 파드 로그 `?namespace=`) · 편집(`ManagerAppDialog`) · 등록 해제(danger 확인 — 클러스터 리소스는 그대로). 실행·편집은 operator + 클러스터 편집 권한(`useCanOperate`).
- **Backend**: `GET /manager/apps/{id}`(K8S 를 조회 때 읽어 판정 — 저장 상태 없음, kubeconfig 없거나 K8S 실패면 `unknown` + 사유) · `GET /manager/apps/{id}/charts?range=` · `POST|PUT|DELETE /manager/apps[/{id}]`(감사 `manager.app.*`) · 재시작·스케일 SSE(감사 `manager.app.restart|scale`).

### 노드 OS 서비스 (옛 `/manager/os/:clusterId` — 상태 탭 카드로 흡수)

> **[2026-12-09] 클러스터 화면 상태 탭으로 흡수** — 별도 화면(`ManagerOsPage`)을 지우고 `components/manager/ManagerOsCard.tsx` 를
> 클러스터 화면 ▸ 상태 탭(`/manager/clusters/:clusterId/status#os`)의 카드로 옮겼다. 옛 주소는 `App.tsx` `RedirectManagerOs` 가 넘기고,
> 첫 화면의 「노드 OS」 링크(`shared.osHref`)도 이 카드로 간다. 차트(scope `os`)는 카드에서 뺐다 — 범위 「노드 OS」 차트 정의는 그대로 남는다.

- **파일**: `frontend/src/components/manager/ManagerOsCard.tsx`(+ 같은 파일의 `OsSettingsDialog`), 훅 `useManagerOs`·`useSaveManagerOs`. Backend `GET|PUT /manager/clusters/{cid}/os` + `services/manager_apps.py` `os_detail`, 모델 `ManagerOsService`(클러스터당 1행).
- **UI 구성**: 카드 머리 = 상태 · 기준 요약(OS · 커널 · containerd, ⓘ 에 기준 출처 = 설정 | 노드 다수결) · 담당, actions = 인스펙터·OS 파라미터(기존 화면으로 — 실행·실시간 로그는 그 화면) · **기준 편집 / 서비스 등록**(기준 OS·커널·런타임(앞부분 일치, 비우면 다수결)·담당자·설명, operator·클러스터 편집 권한, 감사 `manager.os.update`). 본문 = 문제 사유 · 기준 벗어난 노드 표 · 「전체 노드 N」 펼침(노드·역할·OS·커널·containerd·파라미터 위반·인스펙터·에이전트) · 문제 있는 서비스 구성(OS 커널 파라미터·NIC) · 최근 OS 파라미터 변경 5건.

### Manager 클러스터 화면 (`/manager/clusters/:clusterId/:view?`, 옛 `/k8s`)

> **[2026-12-09] DevOps Manager 로 이관** — 사이드 레일 앱 「K8s 클러스터」(옛 K8s 클러스터 허브 `/manager/clusters/:clusterId/:view`)를
> DevOps Manager 안으로 옮겼다. 페이지는 `pages/ManagerClusterPage.tsx`(옛 `K8sHubPage`), 주소는 `lib/clusterHref.ts`
> (`CLUSTER_BASE`·`clusterHref`) 한 곳에서 만든다. 머리 = 「← DevOps Manager」 + 클러스터 이름 + 상태 아이콘 · 문제 배지 ·
> 「클러스터 전환」(Manager 상단 메뉴는 2026-12-14 부터 전역 상단바 — 지금 클러스터는 주소에서 읽는다). 탭·숨은 뷰·단축키·SSH 세션 유지는 그대로.
> 옛 `/k8s`(→ `/`)·`/k8s/:clusterId/:view`(→ 같은 뷰, 쿼리 보존)는 `App.tsx` `RedirectLegacyK8s` 가 넘기고, 흡수된 옛 화면
> (`/k8s-manage` 등)은 `RedirectToHub` 가 이 주소로 보낸다. 접근 제어는 뷰별 `HubView.navKey` 판정 그대로이고, 클러스터 화면
> 주소 자체는 NAV_MAP 키가 없어 `RouteAccessGate` 가 막지 않는다. 흡수 경로는 접근 제어 목록에서 「클러스터 화면」 그룹으로 묶인다.

> **상태 탭 — 기본 탭(2026-12-09)**: 탭 맨 앞에 **상태**(`/manager/clusters/:clusterId/status`, `pages/ManagerClusterStatusPage.tsx`, navKey `/` — 끌 수 없음)를 더하고
> `DEFAULT_HUB_VIEW` 를 `status` 로 바꿨다(뷰 없는 주소·로고 클러스터 목록·첫 화면 클러스터 이름·상단 메뉴 「클러스터」 → 상태부터, 「클러스터 전환」은 지금 뷰 유지,
> 옛 `overview` → 상태). 새 API 없이 첫 화면 집계(`useManagerOverview`)를 이 클러스터로 거른다. 왼쪽 = **지금 문제**(첫 화면 「모든 문제」와 같은
> `collectIssues`, 행마다 「열기」) · **K8S 서비스**·**앱 서비스**(문제만, 정상은 「정상 N개」로 접힘 — 첫 화면 행 펼침의 `ServiceLine`·`AppLine`·`OkFold`,
> 앱 「+ 등록」 = `ManagerAppDialog`) · **노드 OS 카드**(`ManagerOsCard`, `#os` — 옛 `/manager/os/:id`). 오른쪽 = 차트(`ChartPanel` scope `cluster`,
> `GET /manager/charts?cluster_id=` 로 이 클러스터 선만) · 열린 알람(위험·경고 수, 알람 있는 K8S 서비스, → `/alerts?cluster=`) · 점검(문제 항목, → 점검 항목 탭).
> 조회만 하는 화면이라 실행 로그 패널이 없다. kubeconfig 가 없으면 지금 문제와 안내만.

> **AI 진단 뷰(2026-12-07, K8S LLM OPS)**: 점검▾ 하위에 **AI 진단**(`/manager/clusters/:clusterId/ai-diagnose`, `pages/AiDiagnosePage.tsx`, navKey `/daily-check/review`)이 생겼고 옛 「결과 리뷰」(`review`)는 메뉴에서 빠진 링크 전용 뷰가 됐다. 콘솔 패턴(§12.6.1): 왼쪽 분석 범위(입력 소스 점검 매트릭스·심층 점검·알람·노드 인스펙터 · 기간 · 최소 심각도 · 위키 근거 사용 · 마지막 분석) + 하단 「지금 분석」/중지(operator·클러스터 편집 권한, 아니면 비활성 + 사유) / 오른쪽 실행 로그(`RunLogPanel fill`, `useLogPref('llm-ops-analyze')` — 단계 수집·근거 검색·LLM·저장, LLM 호출 줄) + 이슈(`FindingCard` — 심각도·원인·조치 가이드 「확인/변경」 단계(변경은 서버가 명령을 재분류, 실행 버튼 없음 — 복사·콘솔 이동만)·근거·인용(LLM 위키 링크)·상태 열림/확인함/해결됨/무시·피드백). 탭 배지 = 열린 AI 이슈 수. Backend `POST /llm-ops/analyze/{cid}/stream` · `GET|PATCH /llm-ops/findings`, `services/llm_ops/{collector,analyzer}.py`. LLM 이 없거나 응답이 깨지면 규칙 기반 이슈(런북 확인 명령)로 남는다.

> **탭 개편(2026-12-04)**: 리소스 탭을 풀어 **노드 · 상세 관리 · 자원 · 점검▾ · 구성▾ · 콘솔▾** 한 줄 내비게이션으로 바꿨다(`HubTabs`). 하위 화면이 있는 탭은 **마우스를 올리면 바로** 하위 메뉴가 열려 한 번에 고르고(터치는 첫 탭이 메뉴를 연다, ↓·Esc 키보드), 상위 탭을 누르면 그 카테고리에서 마지막으로 연 화면(sessionStorage)으로 간다. 선택된 탭은 밑줄이고 하위 화면이 있으면 탭 이름이 그 화면 이름이다. 관측·로그·진단 탭은 뺐다 — 뷰는 그대로 두고(`isTabCategory`) 다른 화면 링크(K8s 상세 관리의 파드 로그 열기 등)로 열면 탭 끝에 임시 탭으로 보인다. **탭 배지**(`useHubBadges`, CM 「All Health Issues [4]」 형) — 점검 항목 = 점검 요약 위험·경고, 노드 인스펙터 = 최근 실행 실패·(경고+수집 실패), OS 파라미터 감시 = 기준값 위반·영구 설정 불일치, 서비스 구성 = 서비스별 수준. 상위 탭은 합계, 0 이면 배지 없음, 색은 더 나쁜 쪽. **제목·설명 제거** — 허브 안 `PageHeader` 는 제목을 화면 읽기용(sr-only)으로만 남기고 부제·`titleExtra` 를 그리지 않으며 `actions`·`manual` 을 탭 행 오른쪽(`toolbarSlot`)으로 포털한다. 허브 헤더의 「K8s 클러스터 · 뷰」 부제도 지웠다. **클러스터 문제 배지** — 클러스터 이름 옆 `⚠ N`(`HubClusterProblems`, 노드 개요 `k8sError`), 올리거나 누르면 문제·바로 가는 버튼(kubeconfig 미등록 → 「등록」 `/cluster-manage`). 노드 화면 가운데 띠는 허브 안에서 그리지 않는다. 노드 표 행 끝 `⋯` 메뉴(`NodeRowMenu`) — 노드 인스펙터·SSH·노드 라벨·유지보수 시작·cordon · drain(K8s 상세 관리). 아래 본문의 1행/2행 세그먼트·「리소스 ▸」 서술은 이력이다.

> **개요 탭 제거(2026-12-02)**: 1행 카테고리에서 「개요」(뷰 `overview` = 클러스터 상세 `ClusterDetailPage`)를 지웠다. 기본 뷰(`DEFAULT_HUB_VIEW`)는 **리소스 ▸ 노드**(`nodes`)다. 옛 `/manager/clusters/:id/overview` 는 `RETIRED_HUB_VIEWS` 로 노드 뷰로, `/clusters(/:id)` 는 `RedirectToHub view="nodes"` 로 간다. 홈 매트릭스 클러스터명·커맨드 팔레트는 `/k8s/<id>`(기본 뷰)로 직행. 클러스터 전체 점검은 홈 상태 매트릭스의 클러스터 「전체」 실행을 쓴다. 아래 본문의 「개요」 서술은 이력이다.

> **클러스터 상태 아이콘 = 점검 탭 결과(2026-11-24)**: 클러스터 옆 「위험」「경고」 같은 글자 라벨을 모두 없애고 아이콘(정상 무채색 체크 · 경고 삼각형 · 실패 X · 결과 없음 빈 원)으로만 구분한다. 원천은 `cluster.status` 가 아니라 **점검 ▸ 점검 항목 탭의 마지막 결과**다 — `GET /api/v1/ops-checks/summary`(볼 수 있는 클러스터별 가장 나쁜 판정 + 문제 항목, `OpsCheckService.summarize`) → `useClusterCheckSummaries`(공유 쿼리, 60초 갱신, 점검 실행이 끝나면 무효화) → `components/common/ClusterCheckIcon.tsx`. 아이콘을 누르면 `/manager/clusters/:clusterId/checks?filter=problem` 으로 가서 경고·실패 항목만 보이고(「문제만」 칩으로 해제), 툴팁·스크린리더 이름에 문제 항목 이름이 들어간다. 적용: 허브 헤더, 사이드바 K8s 클러스터 flyout, `ClusterSidebar` 레일 표식, 클러스터 관리 표·카드, 점검 탭 상태 칸(`StatusIcon`). 개요의 「N개 신호 종합」 옆 배지는 허브 안에서는 그리지 않는다(헤더와 중복).

> **개요 = 상태, 점검 = 실행(2026-11-23, D-242)**: Cloudera Manager(클러스터 Status ↔ Actions 의 Command 진행 창)·Ambari(Dashboard ↔ Alerts·Background Operations)처럼 개요는 상태만 보여 주고 점검 카탈로그는 **점검 ▸ 점검 항목**(`checks`)으로 옮겼다. 진단 카테고리는 문제 발생 후 깊이 파는 조사 도구(병목·BPF·패킷)만 둔다. 개요에는 클러스터 전체를 한 번에 돌리는 「전체 점검」만 남는다.

> **레일 클러스터 목록(2026-11-23)**: 사이드바 레일의 K8s 클러스터 아이콘에 마우스를 올리거나 클릭하면 바로 이동하지 않고 오른쪽 flyout 에 **접근 권한이 있는 클러스터 목록**이 뜬다(`components/layout/K8sClusterFlyoutBody.tsx`, `Sidebar.tsx` 의 `k8sFlyoutAnchor`). 목록은 `useClusters()`(서버 `ClusterScope` 로 이미 거른 `GET /clusters`) — 운영 수준(`operationLevel`)별 색 섹션(머리글 = Settings 운영레벨 약칭 + 개수, `levelSectionClasses` → `--chart-*`, 섹션 순서 = 운영레벨 목록 순서, 미지정은 맨 뒤 "기타")으로 묶고, 행은 본문 글꼴 14px 이름 + 리전 · 버전 · 노드 수, 상태는 `ClusterCheckIcon`, 사용자 지정 읽기 권한(`useMyClusterAccess` = `read`)은 "읽기" 배지, 7개 이상이면 검색창. 폭 320px(`FlyoutShell wide`). 항목은 `/k8s/{id}/{현재 뷰}` 로 이동(허브 밖이면 기본 뷰), 하단에 "전체 클러스터 보기"(`/k8s`). (2026-11-26 — 「비정상 N개만 보기」 토글·「클러스터 등록」 항목 제거.)

> **클러스터 레일 제거 · 터미널·노드 라벨 흡수(2026-11-23, D-243)**: 사이드바 레일 "K8s 클러스터" flyout 에 클러스터 목록이 생기면서 허브 안 클러스터 레일(`ClusterSidebar`)과 목록이 두 군데 보이던 것을 정리했다 — 허브 레일을 없애고 h1 옆 **「클러스터 전환」**(`HubClusterSwitcher`, 같은 `K8sClusterFlyoutBody` 를 버튼 아래로 연다)을 두었다. 레일에만 있던 "비정상 N개만 보기"는 목록 상단 토글(`menuitemcheckbox`)로 옮겼다가 2026-11-26 에 걷어냈고 ↑/↓ 이동은 flyout 메뉴 키보드가 대신한다. 콘솔 ▸ "터미널" 실행 카드(`HubTerminalsView`, 삭제)는 **k9s**·**노드 SSH** 두 뷰가 됐다(터미널은 화면 위에 뜨는 창이라 탭 안에서 동작, 옛 `terminals` 뷰 URL 은 `k9s` 로). 노드 라벨의 "전체 클러스터" 모드는 허브 뷰의 범위 토글(`?scope=all`)로 옮겼다. 그래서 `/node-labels`·`/k9s(/:id)`·`/node-ssh(/:id)` 도 허브 뷰로 redirect 되고 메뉴·팔레트·즐겨찾기에서 빠진다(`HUB_ABSORBED_PATHS`·`RETIRED_PATH_ALIASES`). 새 창(`/k9s/popup`·`/node-ssh/popup`)만 단독. 허브 안에서 클러스터를 바꾸면 뷰가 다시 마운트돼 터미널 세션이 닫히므로, k9s·노드 SSH 뷰는 세션이 살아 있으면(연결 중 포함) 「클러스터 전환」·사이드바 flyout 에서 다른 클러스터를 고를 때 「세션 끊고 전환」 확인 창을 먼저 띄운다(D-244 — 화면이 `stores/clusterSwitchGuardStore.ts` `useClusterSwitchGuard` 로 가드를 등록하고 `K8sClusterFlyoutBody` 링크가 이동 전에 부른다). 허브 탭 이동(클릭·`[` `]` 단축키 — `HubTabs` `go`)도 같은 가드를 거쳐 「화면 이동 · 세션 끊고 이동」 확인을 띄운다(D-246, 가드는 `{clusterId, path}` 를 받는다). 브라우저 뒤로가기·주소 직접 입력은 대상이 아니다. 단축키 판정은 닫힌 `SidePane`(aria-hidden) 을 열린 대화상자로 세지 않는다.
> **클러스터 레일 제거 · 터미널·노드 라벨 흡수(2026-11-23, D-243)**: 사이드바 레일 "K8s 클러스터" flyout 에 클러스터 목록이 생기면서 허브 안 클러스터 레일(`ClusterSidebar`)과 목록이 두 군데 보이던 것을 정리했다 — 허브 레일을 없애고 h1 옆 **「클러스터 전환」**(`HubClusterSwitcher`, 같은 `K8sClusterFlyoutBody` 를 버튼 아래로 연다)을 두었다. 레일에만 있던 "비정상 N개만 보기"는 목록 상단 토글(`menuitemcheckbox`)로 옮겼고 ↑/↓ 이동은 flyout 메뉴 키보드가 대신한다. 콘솔 ▸ "터미널" 실행 카드(`HubTerminalsView`, 삭제)는 **k9s**·**노드 SSH**(2026-11-24 이름 **SSH**) 두 뷰가 됐다(터미널은 화면 위에 뜨는 창이라 탭 안에서 동작, 옛 `terminals` 뷰 URL 은 `k9s` 로). 노드 라벨의 "전체 클러스터" 모드는 허브 뷰의 범위 토글(`?scope=all`)로 옮겼다. 그래서 `/node-labels`·`/k9s(/:id)`·`/node-ssh(/:id)` 도 허브 뷰로 redirect 되고 메뉴·팔레트·즐겨찾기에서 빠진다(`HUB_ABSORBED_PATHS`·`RETIRED_PATH_ALIASES`). 새 창(`/k9s/popup`·`/node-ssh/popup`)만 단독. 허브 안에서 클러스터를 바꾸면 뷰가 다시 마운트돼 터미널 세션이 닫히므로, k9s·노드 SSH 뷰는 세션이 살아 있으면(연결 중 포함) 「클러스터 전환」·사이드바 flyout 에서 다른 클러스터를 고를 때 「세션 끊고 전환」 확인 창을 먼저 띄운다(D-244 — 화면이 `stores/clusterSwitchGuardStore.ts` `useClusterSwitchGuard` 로 가드를 등록하고 `K8sClusterFlyoutBody` 링크가 이동 전에 부른다). 허브 탭 이동(클릭·`[` `]` 단축키 — `HubTabs` `go`)도 같은 가드를 거쳐 「화면 이동 · 세션 끊고 이동」 확인을 띄운다(D-246, 가드는 `{clusterId, path}` 를 받는다). 브라우저 뒤로가기·주소 직접 입력은 대상이 아니다. **SSH 뷰는 예외**(2026-11-24) — 클러스터를 바꿔도 다시 마운트하지 않아(`keepAcrossClusters`) 세션이 유지되므로 클러스터 전환은 확인 없이 바로 바뀌고, 탭 이동만 「화면 이동 · 열린 세션 끊고 이동」 확인을 띄운다. 단축키 판정은 닫힌 `SidePane`(aria-hidden) 을 열린 대화상자로 세지 않는다.

> **단축키(2026-11-04)**: `[` 이전 / `]` 다음 화면 — `useHubTabShortcuts`. 입력 요소 포커스·모달 열림·수정키 조합에서는 무시, 양 끝에서 순환하지 않는다.

- **파일**: `frontend/src/pages/ManagerClusterPage.tsx` + `frontend/src/components/k8s-hub/{hubViews.ts,HubTabs.tsx,HubClusterSwitcher.tsx}`, 임베드 컨텍스트 `frontend/src/lib/k8sHub.ts`, 공용 탭 `components/common/SegTabs.tsx`(K8s 자원 관리에서 승격).
- **목적 / UX**: (2026-10-22, D-240) 클러스터 하나를 고르고 보는 K8s 화면 9개(클러스터 상세·K8s 상세 관리·K8s 자원 관리·클러스터 추이·관측 지표·실시간 이벤트·파드 로그·AI 장애 분석·점검 결과 리뷰)가 사이드바 4그룹에 흩어져 있어 화면마다 클러스터를 다시 고르던 것을, **클러스터 레일 하나 + 카테고리 탭** 한 화면으로 모았다. 클러스터는 URL(`:clusterId`)이 들고 있어 뷰를 바꿔도 유지되고, 레일에서 클러스터를 바꾸면 뷰·쿼리는 그대로 클러스터만 바뀐다. 2단계(2026-10-23)로 구성(K8s 접근 권한·노드 라벨·노드 이미지·서비스 구성)·콘솔(etcdctl·커널 파라미터(2026-11-24 삭제 — 서비스 구성 LINUX(OS)로 대체)·터미널 실행 카드)을, 3단계로 진단(파드 병목·Cilium BPF 추적·패킷 흐름)을 더하고 메뉴에 남아 있던 옛 화면을 정리했다 — 사이드바·커맨드 팔레트·즐겨찾기에는 이제 허브 하나만 보인다.
- **UI 구성**:
  - `PageHeader`(h1 = 클러스터명 + `StatusBadge` + 「클러스터 전환」, 설명 = "K8s 클러스터 · 뷰 이름"). 클러스터 레일은 없다(D-243) — 클러스터는 사이드바 "K8s 클러스터" flyout 또는 「클러스터 전환」으로 고른다. 클러스터 목록 조회 실패는 본문 `ErrorState`(다시 시도).
  - **상태 분기**: 클러스터 목록 조회 실패(`useClusters` 오류) → 본문 `ErrorState`(서버 사유 + 다시 시도, 탭 숨김). 목록 로딩이 끝났는데 URL 의 클러스터가 없으면(삭제·권한 없음) 「클러스터를 찾을 수 없습니다」 `EmptyState`(탭 숨김). 로딩 중에는 서브뷰를 막지 않는다. 「클러스터 전환」 버튼은 높이 30px, `[` `]` 단축키 안내는 모든 폭에서 보이고(좁은 폭은 `이동`) `aria-keyshortcuts` + 숨은 설명을 갖는다.
  - `HubTabs` — 1행 카테고리(리소스 / 자원 / 관측 / 로그 / 점검 / 진단 / 구성 / 콘솔, `SegTabs mode="tabs"`), 2행은 그 카테고리에 뷰가 둘 이상일 때만(관측: 추이·지표·이벤트, 로그: 파드 로그·AI 분석, 점검: 점검 항목·결과 리뷰·OS 파라미터 감시, 진단: 파드 병목·Cilium·Cilium 데이터패스·패킷 흐름, 구성: 접근 권한·노드 라벨·노드 이미지·서비스 구성, 콘솔: etcdctl·k9s·SSH). 뷰 전환은 **path** 이동(`/manager/clusters/:clusterId/<view>`)이라 뒤로가기가 이전 뷰로 돌아온다. 쿼리는 넘기지 않는다(뷰마다 `?tab=`·`?view=` 같은 자기 키를 쓴다). 허브 헤더·탭바는 sticky 가 아니다(K8s 상세 관리의 2차 사이드바·자원 관리의 sticky 탭바와 겹치지 않게).
  - 서브뷰는 **기존 페이지 컴포넌트를 그대로 마운트**한다(`.island-embed` 래퍼 + `K8sHubContext.Provider`). 컨텍스트가 있으면 페이지 쪽 `ClusterSidebar` 는 null, `PageShell` 은 `div`·패딩 없음, `PageHeader` 는 h2·`back` 숨김, `useClusterRouteParam` 은 허브의 clusterId/selectCluster 를 돌려준다 — 그래서 흡수된 화면의 코드는 거의 그대로다(지식 허브 `/docs`·홈 배치잡 서브탭과 같은 "페이지를 탭 안에 마운트" 패턴). 옛 `LogViewTabs`(파드 로그 ↔ AI 분석 전환)는 2행 탭이 대체해 3단계에서 지웠다.
  - 뷰 id: `nodes`(기본) · `checks`(점검 항목 — 2026-11-23 개요에서 이동, D-242) · `manage` · `allocation` · `trends` · `metrics` · `events` · `logs` · `incident` · `review` · `rbac` · `node-labels` · `node-images` · `etcdctl` · `k9s` · `node-ssh`(D-243, 옛 `terminals` → `k9s`) · `bottleneck` · `cilium` · `packet-flow`. 모르는 view → 기본 뷰(`nodes`)로 replace. 클러스터 미지정(`/k8s`) → 첫 클러스터로 replace, 클러스터가 없으면 `SelectClusterEmptyState`.
  - **콘솔 ▸ k9s · SSH**(D-243) — 단독 화면이던 `K9sPage`·`NodeSshPage` 를 그대로 마운트한다(클러스터는 `useClusterRouteParam` 으로 허브 값). k9s 터미널은 화면 위 창(`SshTerminalWindow`), SSH 는 화면 안 분할 칸(`embedded`, 2026-11-24). 접근 제어는 뷰별 navKey(`/k9s`·`/node-ssh`). **허브 툴바 자리**: `HubTabs` 2행 세그먼트 옆 `slotRef` → `K8sHubEmbed.toolbarSlot` — 뷰가 포털로 컨트롤을 꽂는다(SSH 대상 노드 선택). **`HubView.keepAcrossClusters`**: 참이면 클러스터를 바꿔도 뷰를 다시 마운트하지 않는다(SSH).
  - **노드 라벨 범위 토글**(D-243) — 허브 노드 라벨 뷰 툴바의 「이 클러스터 / 전체 클러스터 N」(`SegTabs`, `?scope=all`). 옛 단독 화면 `/node-labels` 는 이 뷰로 redirect.
  - **접근 제어**: 허브 URL 은 `RouteAccessGate` 의 longest-prefix 가 `/k8s` 만 보므로, 뷰마다 흡수한 옛 경로(`HubView.navKey`, 예 `/k8s-manage`)로 `featureAllowed` 를 직접 판정한다 — 꺼진 뷰는 탭에서 빠지고 직접 URL 은 Lock `EmptyState`(아일랜드 패널 호스트와 같은 안내).
- **Frontend**: `useClusters`, `useNavCatalog`(`featureAllowed`·`getLabel`), `useParams`/`useNavigate`/`useLocation`. 서브뷰의 훅·API 는 각 화면 섹션 참고(허브 전용 API 없음).
- **Backend**: 없음(프론트 전용 통합).
- **핵심 기능**:
  - 옛 URL 은 전부 허브 뷰로 redirect(`App.tsx` `RedirectToHub` — `:clusterId` 와 쿼리 보존, 경로에 클러스터가 없고 쿼리에 `cluster=` 가 있으면 그 클러스터로 보내고 그 키는 뺀다, 그 외 bare URL 은 첫 클러스터). 예외는 터미널 새 창(`/k9s/popup`·`/node-ssh/popup`)·`/versions/:clusterId/graph`(전체 높이 캔버스 — 뒤로가기 링크는 허브 버전 뷰로)·`/pod-bottleneck/:id`(실행 상세 — 목록 링크는 그 실행 클러스터의 허브 병목 뷰로). 앱 안의 링크(클러스터 상세의 "결과 리뷰", 파드 → 로그, 패킷 흐름 → 병목 진단 prefill)는 허브 경로로 직행한다. 홈 매트릭스 클러스터명·커맨드 팔레트는 `/k8s/<id>`(기본 뷰)로 직행.
  - **버전 / 설정 화면 삭제(2026-11-23)**: 옛 `/versions` 뷰와 3D 관계 그래프(`/versions/:clusterId/graph`)는 지웠다 — 수집·현재 값은 **서비스 구성**이 대체한다. 옛 URL·`/manager/clusters/:id/versions` 는 서비스 구성 뷰(`services`)로 간다(앞의 둘은 `RedirectToHub`, 허브 경로는 `hubViews.ts` `RETIRED_HUB_VIEWS` — 옛 `terminals` → `k9s`, `kernel-params` → `services` 도 같은 표). 수집 API(`routers/versions.py` `collect-*`)와 수집 모달(`components/versions/`)은 서비스 구성·점검 런북·클러스터 관리가 계속 쓴다.
  - **사이드바·팔레트·즐겨찾기(3단계 잔존 정리)**: 플랫폼 그룹 **"K8s 클러스터"**(`navConfig.ts` `k8s`)에는 `/k8s` 하나만 있다. 흡수된 옛 화면 25개(`HUB_ABSORBED_PATHS` — 1·2·3단계 + 레거시 `/ops-checks` + `/os-param-watch`·`/k8s-services`·`/cilium-datapath`·`/node-inspector` + D-243 `/node-labels`·`/k9s`·`/node-ssh`)는 앱 카탈로그·커맨드 팔레트·즐겨찾기·최근 방문에서 숨긴다. 이미 레일에 설치했거나 즐겨찾기에 고정한 옛 경로는 서버가 읽을 때 `/k8s` 로 접는다(`services/home_prefs.py` `RETIRED_PATH_ALIASES`). NAV_MAP 항목은 남는다 — Settings ▸ 접근 제어에서 허브 탭을 하나씩 켜고 끄는 키이고(목록에선 "K8s 클러스터" 그룹 아래), 아일랜드 패널에 화면 하나를 담는 용도로도 쓴다. `/k8s` 자체는 아일랜드 패널 불가(`ISLAND_DENYLIST`).
  - 새 뷰 추가: `HUB_VIEWS` 에 항목을 더하고, 옛 라우트를 `RedirectToHub` 로, 옛 경로를 `HUB_ABSORBED_PATHS`·`RETIRED_PATH_ALIASES` 두 목록에 같이 더한다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### K8s 상세 관리 (`/k8s-manage`, `/k8s-manage/:clusterId`)

> **2026-11-04 (NS 선택 기억)**: NS 가 천 개 단위여도 고르는 시간을 줄이도록 선택을 **계정·클러스터별로 서버에 기억**한다(`GET/PUT /me/ns-prefs`, `useNsSelection`). ① 목록·NS 대시보드·이벤트 등 내부 탭과 허브 탭(파드 로그)이 같은 선택을 공유해 탭을 옮겨도 다시 고르지 않는다 ② 다른 화면으로 갔다 오거나 재로그인해도 마지막 선택이 기본값 ③ NS 선택 버튼 옆 **최근 선택 NS 칩(기본 3개)** 을 누르면 그 NS 하나로 바로 선택된다. 저장된 선택을 읽어 오기 전에는 NS 의존 패널을 그리지 않아 "전체 NS" 조회가 먼저 나가지 않는다. NS 대시보드는 선택이 정확히 1개일 때만 그 NS 를 쓴다(여러 개면 비워 둠).

- **파일**: `frontend/src/pages/K8sManagePage.tsx` (단일 파일 — `ResourceTablePanel`/`NodesPanel`/`PodsPanel`/`OverviewPanel`/`HelmPanel`/`CrdPanel`/`DetailDrawer`를 내부 정의하고 `ResourceTablePanel`/`PodsPanel`은 `NamespaceDashboardPanel`이 재사용할 수 있게 `export`), `frontend/src/components/k8s-manage/NamespaceDashboardPanel.tsx`(네임스페이스 대시보드) + `NsExtraPanels.tsx`(대시보드 전용 CR 오브젝트·바인딩 표). `HelmPanel` 도 `namespace?` prop 으로 대시보드가 재사용하게 `export`, + `components/k8s/{PodTerminal,EventsStream,NamespaceMultiSelect,ColumnToggle}`, `components/common/LogViewer`, `components/auth/RoleGate`.
> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/manage` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/K8sManagePage.tsx` (단일 파일 — `ResourceTablePanel`/`NodesPanel`/`PodsPanel`/`OverviewPanel`/`HelmPanel`/`CrdPanel`/`DetailDrawer`를 내부 정의하고 `ResourceTablePanel`/`PodsPanel`은 `NamespaceDashboardPanel`이 재사용할 수 있게 `export`), `frontend/src/components/k8s-manage/NamespaceDashboardPanel.tsx`(네임스페이스 대시보드) + `NsExtraPanels.tsx`(대시보드 전용 CR 오브젝트·ClusterRoleBinding 표). `HelmPanel` 도 `namespace?` prop 으로 대시보드가 재사용하게 `export`, + `components/k8s/{PodTerminal,EventsStream,NamespaceMultiSelect,ColumnToggle}`, `components/common/LogViewer`, `components/auth/RoleGate`.
- **목적 / UX**: Lens/OpenLens 스타일의 K8s 리소스 탐색기. 좌측 카테고리 내비(Cluster/Nodes/Namespaces/Workloads/Config/Network/Storage/Events/Helm/AccessControl/CRD 순 — Namespaces 는 Nodes 바로 아래)로 리소스 종류를 전환하며 목록 조회, YAML 상세/편집, scale/restart/delete/cordon/drain 같은 쓰기 작업, Pod 터미널·이벤트 확인까지 한 화면에서 처리. **Namespaces 카테고리는 "목록"(기존 Namespace 오브젝트 나열)과 "대시보드"(종류가 아니라 네임스페이스를 먼저 골라 그 안의 workload/config/network/storage 전체를 한 화면에서 보는 뷰) 두 리프로 나뉜다.**
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택(`allowAll` 없음), URL 파라미터(`:clusterId`) 동기화.
  - 두 번째 sticky 사이드바 — Lens 식 카테고리 내비(`NAV` 상수, `kindAvailability` 응답으로 존재하는 kind만 노출). `LeafMode`(`kind|overview|events|helm|crd|nsdash`)로 분기. **리프가 2개 이상인 대분류는 헤더를 눌러 접기/펼치기** 가능 — 상태는 `localStorage`(`pep:k8s:navCollapsed`)에 저장돼 다음 방문에도 유지되고, 현재 선택된 리프가 속한 대분류는 저장된 상태와 무관하게 항상 펼쳐 보인다.
  - 리소스별 패널: `NodesPanel`(cordon/drain 포함 노드 전용 컬럼), `PodsPanel`(터미널 진입), 그 외 kind는 공통 `ResourceTablePanel`(Virtuoso 가상 스크롤, 네임스페이스 멀티셀렉트, 컬럼 토글, 검색). 두 컴포넌트 모두 `hideNsSelector?` prop 지원 — 네임스페이스가 상위(대시보드)에서 이미 고정된 곳에 임베드할 때 내장 NS 선택기를 숨긴다.
  - `NamespaceDashboardPanel`(**대시보드** 리프) — `NamespaceMultiSelect`(`singleSelect` 모드, 종류별 탐색 화면과 동일한 "전체 네임스페이스" 버튼 + 검색 드롭다운)로 네임스페이스 1개 선택 → 툴바의 **네임스페이스 상세·YAML**(같은 `DetailDrawer`, 라벨·어노테이션 확인) + 엑셀 스타일 **리소스 인벤토리** 표(종류/구분(Workload·Config·Network·Storage·Access Control·Custom Resources·Helm 색 점)/개수/정상/경고/위험/비고, `caps[kind].namespaced` + `avail[kind].available`(API 미지원만 숨김 — 클러스터 전체 기준 `present` 는 쓰지 않아 0개 종류도 표시)로 표시 대상 필터, 종류별 `k8sResourcesApi.list`/`richPods` 병렬 조회로 개수·상태 산출 — 상태 개념이 없는 종류(ConfigMap 등)는 `—`) → 행 클릭 시 상세 목록으로 바로 이동(**탭 드릴인형**: 카테고리 탭 + 종류 필 로우 + 선택한 종류 패널이 먼저 나오고 인벤토리 표는 그 아래 / **전체 나열형**: 인벤토리 표가 위, 4개 카테고리 전부를 세로로 펼쳐 종류별 패널을 다 쌓은 목록이 아래, 상단 토글로 두 레이아웃 전환). 실제 리소스 테이블은 두 모드 다 같은 `ResourceTablePanel`/`PodsPanel` 인스턴스(`KindPanel` 래퍼로 NS 고정)를 쓰므로 스케일/재시작/삭제/YAML 편집·Pod 터미널이 종류별 탐색과 동일하게 동작. PV/StorageClass 등 cluster-scoped 종류는 제외. 고정 종류 외 카테고리: **Access Control** 은 ServiceAccount·Role·RoleBinding + 이 NS 를 subject 로 묶는 ClusterRoleBinding · 다른 NS 의 RoleBinding(두 표 모두 행 앞 화살표로 참조 Role/ClusterRole 권한 규칙 표를 펼침 — `RoleRulesView`, `*` 강조·유효 범위 안내·"권한 모두 펼치기") (둘 다 `NsBindingsPanel` `scope=cluster|external`, 쿼리 정의 `nsBindingQueries.ts` — subject 판정은 `namespace` 가 이 NS 이거나 그룹 `system:serviceaccounts:<ns>`), **Custom Resources** 는 이 NS 에 오브젝트가 있는 namespaced CRD 종류별 표(`NsCrdObjectsPanel`, 확인 못 한 CRD 수 안내), **Helm** 은 이 NS 릴리스(`HelmPanel namespace`), **Events** 는 `EventsStream fixedNamespace`(서버에서 이 NS 만 watch — 탭 드릴인형은 Events 탭을 열 때만 연결). 전체 나열형은 0개 종류의 빈 패널을 쌓지 않는다.
  - **Namespaces → 목록 Quota 열(2026-11-26)** — 공통 `ResourceTablePanel` 이 `kind === 'namespaces'` 일 때 `GET /k8s/{id}/namespace-quotas`(전 NS ResourceQuota 1회 LIST → NS 별 요약, 목록 캐시 경유, 쿼리 키 `k8s-mng-ns-quotas`)를 함께 불러 CPU 요청·메모리 요청·CPU 한도·메모리 한도·Pods 열(`quota:<자원>` 키, `ColumnToggle` 로 숨김)을 붙인다. 셀은 `NsQuotaCell`(사용 / 한도 + 사용률 막대 `role="meter"`, 80%↑ 경고·100%↑ 위험, 정상 중립색, 툴팁에 quota 이름). 같은 자원을 여러 quota 가 걸면 사용률 최대인 것. 카드 툴바 「사용률 높은 순」 토글, 새로고침은 quota 도 캐시 건너뜀. quota 조회 실패는 푸터에 사유만 — 목록은 그대로.
  - `OverviewPanel`(노드/네임스페이스 통계), `HelmPanel`(릴리스 목록 + values 보기), `CrdPanel`(CRD 목록 → 오브젝트 드릴다운), `EventsStream`(events 탭 — SSE `event: end` 는 종료 사유 `role="status"`, `event: error`·429 사유는 `role="alert"` 로 표시하고 `: ping` 은 무시).
  - `DetailDrawer` — 우측 슬라이드 패널(요약/YAML/이벤트 탭 — 이벤트 탭은 열려 있고 브라우저 탭이 보일 때만 30s 갱신), `RoleGate(['admin','operator'])`로 편집·쓰기 UI 게이팅, viewer는 읽기 전용 배지. 대시보드에서도 페이지 최상단의 같은 `DetailDrawer`/`PodTerminal`/`ConfirmDialog`를 콜백으로 그대로 재사용.
  - `PodTerminal` 모달(WebSocket exec).
- **Frontend**: 별도 커스텀 hook 없이 TanStack `useQuery`/`useQueries` 직접 사용(`k8s-mng-list`/`k8s-mng-nodes`/`k8s-mng-helm`/`k8s-mng-crds`/`k8s-mng-yaml`/`k8s-caps`/`k8s-avail` 등 쿼리키), `useColumnPrefs`(컬럼 표시/숨김 로컬 저장). `useClusters`. `NamespaceDashboardPanel`은 네임스페이스 목록을 `NamespaceMultiSelect`(내부적으로 `k8sResourcesApi.list(clusterId, 'namespaces')`, 쿼리 키 `['k8s-mng-list', id, 'namespaces', 'all']` 로 목록 화면과 캐시 공유, 드롭다운은 Virtuoso 가상 스크롤 + `useDeferredValue` 검색 — 1만 NS 대응) 경유로 얻는다. api.ts: `k8sResourcesApi.{list,yaml,resourceEvents,capabilities,kindAvailability,richNodes,richPods,scale,restart,remove,apply,cordon,drain,crds,crdObjects,crdObjectYaml,nsCustomResources,nsClusterRoleBindings,nsExternalRoleBindings}`, `k8sHelmApi.{releases,values}`.
- **Backend**: 라우터 `backend/app/routers/k8s_resources.py`(prefix `/k8s`) — `GET /k8s/{id}/resources/{kind}`(`namespace` 쿼리 파라미터 기지원 — 대시보드도 이 엔드포인트를 그대로 재사용, 백엔드 변경 없음), `GET .../yaml`, `GET .../events`, `POST .../scale`, `POST .../restart`, `DELETE .../{kind}/{ns}/{name}`, `PUT .../yaml`, `POST /k8s/{id}/nodes/{name}/cordon`, `POST /k8s/{id}/nodes/{name}/drain`, `GET /k8s/{id}/crds(...)`, `GET /k8s/{id}/resources-capabilities`, `GET /k8s/{id}/nodes`, `GET /k8s/{id}/pods`, `GET /k8s/{id}/kind-availability`, NS 대시보드 보강 `GET /k8s/{id}/namespaces/{ns}/custom-resources`(namespaced CRD 마다 이 NS 에서 `limit=1` LIST 병렬 프로브 — `remainingItemCount` 로 개수, 예산 15초 초과분은 `unknown`·403 등은 `errors` 로 집계, 목록 캐시 거침) · `GET /k8s/{id}/namespaces/{ns}/cluster-role-bindings`(watch cache 로 읽어 subject namespace 가 이 NS 인 바인딩만 — 행마다 참조 ClusterRole 규칙 `rules`) · `GET /k8s/{id}/namespaces/{ns}/external-role-bindings`(전 NS RoleBinding 을 watch cache 로 읽어 다른 NS 에 있으면서 이 NS 를 subject 로 묶는 것만 — 행마다 참조 Role(바인딩 NS)/ClusterRole 의 규칙 `rules` 를 붙이며, 같은 참조는 1회만 읽고 15초 예산·참조 200개 상한, 못 읽으면 `rules_error` 사유); `backend/app/routers/k8s_helm.py`(`/k8s/{id}/helm/releases(...)`); Pod 터미널은 `backend/app/routers/k8s_exec.py`(`WS /k8s/{id}/exec`). kubernetes SDK 직접 호출(DB 캐시 없음) — 단 목록 3종(`resources/{kind}` · `nodes` · `pods`)과 상세 drawer 이벤트(`.../events`)는 **서버 목록 캐시**(`services/k8s_list_cache.py`, fresh 5s / stale 30s SWR + single-flight, apiserver 단위 그룹 — 탐색기뿐 아니라 효율화 적용·노드 라벨·RBAC·배치잡 kubectl 삭제 등 PEP 의 모든 쓰기가 모든 replica 의 캐시를 자동 무효화)를 거치고 응답을 원본 JSON 으로 파싱(`services/k8s_raw.py`, 모델 역직렬화 생략)한다. 응답에 `cache`(hit/stale/miss)·`cache_age_seconds` 포함. 패널의 **새로고침 버튼만** `refresh=true` 로 캐시를 건너뛴다. 파드 패널은 **200건 페이지 + 무한 스크롤**(`GET /k8s/{id}/pods?limit=200&continue=<토큰>`, 응답 `continue_token`/`remaining_count`, 토큰 만료는 410 → 새로고침으로 처음부터) — 검색은 불러온 파드 기준이며 푸터에 불러온 수/전체 추정치와 "다음 200개 불러오기" 버튼이 있다(네임스페이스 대시보드 임베드는 기존처럼 NS 전량 조회). 노드·네임스페이스 등 작은 cluster-scoped 목록은 `resource_version=0`(watch cache)으로 읽는다. 대상 apiserver 동시 호출 상한 대기 초과는 503 으로 사유를 표시한다. `kind-availability` 는 종류당 `limit=1` 프로브 + 5분 캐시.
- **핵심 기능**:
  - 20여 종 K8s 리소스 종류별 목록/검색/네임스페이스 필터/컬럼 커스터마이즈.
  - YAML 보기·편집(apply), scale/restart/delete/cordon/drain 등 쓰기 액션(operator/admin만).
  - CRD 자동 탐색 + 오브젝트 목록/YAML(additionalPrinterColumns 파리티).
  - Helm 릴리스 목록 및 values 조회(읽기 전용).
  - Pod exec 터미널, 리소스별 관련 이벤트 탭, 실시간 이벤트 스트림.
  - **네임스페이스 대시보드** — 네임스페이스 하나를 기준으로 workload/config/network/storage 전체를 한 화면에서 모니터링·운영·수정.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### K8s 자원 관리 (`/k8s-allocation`, `/k8s-allocation/:clusterId`)

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/allocation` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/K8sAllocationPage.tsx`(페이지 셸 — 요약 스트립/진행 슬롯/sticky 탭/자동갱신/상세 다이얼로그 상태) + `frontend/src/components/k8s-allocation/`(`SummaryStrip`(압축 요약), `SummarySection`, `PodScheduleCalc`, `PodCapacityStatusCards`, `NodesView`, `NamespacesView`, `NsRankingView`, **`AllocDetailDialog`**(노드/NS 상세), 공용 `drilldown.tsx`(`WorkloadTable`/`WorkloadsDrill`/`PodsDrill`/`PodAllocTable`/`NodeWorkloadsDrill`)·`podGroup.ts`·`format.ts`/`primitives.tsx`/`tableSort.ts`), + `components/common/{EmptyState,Skeleton,SnapshotProgressCard,SnapshotProgressBar,ExportMenu}`.
  - **수치 표기 토글 / 문제 파드 팝업**: 헤더의 「사용량 · 사용률」 토글(localStorage `pep.k8s-allocation.metricMode`, 기본 사용량)이 `MetricModeContext` 로 요약 스트립·요약 카드·노드 게이지/미터·NS·워크로드 표의 수치를 코어·Gi ↔ % 로 전환한다. 「사용 초과/적정/request 과대」 판정 문구는 두지 않는다. 요약 스트립의 파드 오류·파드 대기·request 미설정 칩은 `ProblemPodsDialog` 를 열어 `GET /k8s/{id}/allocation/problem-pods` 목록을 보여준다.
- **목적 / UX**: 노드/네임스페이스/워크로드별 request 대비 실사용량(slack)을 진단해 과할당(낭비) · 과사용(위험) 파드를 찾는 용량 계획 화면. "얼마나 더 스케줄할 수 있는가", "어디서 자원이 낭비되고 있는가"를 시각화.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택.
  - 진행/안내 슬롯 — 집계 중엔 `SnapshotProgressBar`, 아니면 partial/stale 안내(표시할 게 없으면 높이를 차지하지 않는다).
  - **헤더 "다시 집계"** — 강제 재집계. `RunLogPanel`(`useRunLog` + `useLogPref('k8s-allocation')`)에 요청 → 집계 단계·Pod 처리 수(`pollIntoRunLog`, `fetchAllocNamespaces` 3초) → 완료 요약·실패 NS 를 한 줄씩 남긴다(줄 생성 `effUtils.allocRunLines`). 카드의 "다시 읽기" 는 저장된 결과만 다시 불러온다(재집계 아님). 자동 다시 집계 타이머는 로그를 남기지 않는다.
  - **`SummaryStrip`(기본, MacCard)** — **위험 칩(있을 때만, 맨 앞, 아이콘+글자)**: CPU/MEM 과할당(>100%)·사용 초과(>105%) → 노드 탭 "문제 노드만", 파드 오류/대기 → 요약 상세 펼침, request 미설정 → 네임스페이스 탭. 그 뒤 노드/NS/파드/배치 여유/CPU·MEM 할당·사용/낭비 칩은 **전부 중립색**(할당률이 낮은 여유·낭비는 비용 정보라 경고색을 쓰지 않는다). 큰 요약 카드가 세로를 다 먹어 정작 봐야 할 자원 탭이 접히는 선 아래로 밀리던 문제를 없앤 것.
  - `요약 상세` 토글(localStorage `pep.k8s-allocation.summaryDetail`, **기본 접힘**) — 켜면 기존 `클러스터 요약` MacCard(할당·사용효율 스탯 + 물음표 툴팁, `PodScheduleCalc`, 할당 가용/추정 낭비 라인)와 `PodCapacityStatusCards`(**POD 용량** / **POD 상태**)가 스트립 아래로 펼쳐진다.
  - 4-탭 전환(**URL 쿼리 `?tab=`** — `useUrlParams`, 기본 `nodes` 는 쿼리에서 생략. **sticky**, `SegTabs mode="tabs"` = `tablist`/`aria-selected`/←→): `NodesView`(표/카드 보기 토글 + **정렬 선택기**(기본 "위험 높은 순" = `format.nodeRisk`, 카드 뷰에서도 정렬 가능) — 둘 다 localStorage `pep.k8s-allocation.nodeView`/`nodeSort` 기억, **"문제 노드만"**(`?problems=1`, `format.isProblemNode` = 여유 음수·request 105% 초과·limit 90% 이상·cordon), 검색·CSV. 요청/사용 막대는 `--chart-1`/`--chart-2`(과할당만 critical). **48노드 초과 시 `react-virtuoso` 가상 스크롤**(카드 `VirtuosoGrid`, 테이블 `TableVirtuoso`, 뷰포트 64vh)), `NamespacesView`(네임스페이스 → 워크로드 → Pod 인라인 드릴다운, 페이징. 펼치기는 첫 칸 버튼(`aria-expanded`) — 행 클릭은 마우스 편의. 효율 배지는 **CPU·MEM 중 더 나쁜 쪽**(`format.worstEfficiency`)), `NsRankingView`(request vs 실사용 막대 랭킹 차트 — 막대·축 라벨은 마우스 전용이라 같은 목록을 포커스 시 보이는 버튼 목록으로 함께 둔다), **`EfficiencyTab`(효율화)**. 탭·값 토글은 공용 `primitives.SegTabs` 하나로 그린다.
  - **`AllocDetailDialog`(기준 정보 클릭 → 리소스 상세)** — 세 탭이 공유하는 단일 다이얼로그. `NodesView` 의 노드명(카드/테이블), `NamespacesView` 의 NS 명, `NsRankingView` 의 막대·Y축 라벨을 클릭하면 열린다. 노드 스코프는 헤더에 CPU/MEM `MeterBar`(alloc 대비 req·use) + 워크로드/파드/NS/역할 스탯, 본문은 `NodeWorkloadsDrill`(그 노드에 뜬 파드를 Deployment/STS/DS/Pod 로 묶어 req·limit·usage 합산 → 펼치면 파드·컨테이너별 `PodAllocTable`). NS 스코프는 NS 스탯(파드/워크로드/CPU·MEM req·use·limit/req미설정) + `WorkloadTable` → `PodsDrill`. 양쪽 다 검색·CSV·개별 새로고침 제공.
  - **효율화 탭**(`components/k8s-allocation/EfficiencyTab.tsx`): 툴바(수집 cron/마지막 수집/자동 적용 켜짐·꺼짐/사용률 소스/절감 가능 합계 + **지금 수집** · **추천 재생성** · **정책 설정** 버튼 — viewer 는 숨기지 않고 `useCanOperate` 비활성 + 사유) → `RecommendationTable`(컨테이너별 request 축소 추천, 다중 선택 → `ApplyDialog`(**열 때만 마운트 — 드라이런은 매번 켜진 채 시작**, 대상 워크로드·Pod 수·절감 합계 요약, before/after, "실행 후 실시간 로그 보기"). **드라이런 후 선택 유지**(같은 대상으로 다시 열면 "결과 확인 후 실제 적용" 안내), 실제 적용 후에만 선택 해제. 무시는 한 건 또는 **선택 무시**(확인 창). 오퍼레이터(CR) 관리 워크로드는 "오퍼레이터 관리 — CR로 조정" 중립 배지 + 적용 불가) → `NsTrendChart`(NS 별 request/실사용/Quota 한도 시계열 24h/7d/30d, CPU/MEM) + `LowEfficiencyRankingChart`(사용효율 낮은 NS 상위 8 추이 + 추세 화살표, 클릭 시 추이 차트 연동) → `EfficiencyRunPanel`(실행 이력, 행 펼치면 `EfficiencyRunLog`). **모든 실행 버튼은 run 을 만들고 `EfficiencyRunLog`(`ExecutionStepsTimeline` + `LogViewer`, 1.5초 폴링)를 즉시 띄운다 — "로그 보기" 토글(localStorage 기억)로 접을 수 있다.** 롤백 버튼은 비 dry-run 성공/부분 성공 run 에만, **누르면 위험 확인 창**(`targets[i]` ↔ `before[i]` 로 대상별 현재 → 되돌릴 값 목록). `PolicyDialog`(`useModalA11y`, 탭은 `SegTabs mode="tabs"`. 저장 버튼은 숨기지 않고 비활성 + 사유 — NS 정책은 `useCanOperate`, 전역·스케줄은 admin. **정책 삭제·자동 적용 켜기는 확인 창**(켜기 확인 창에 허용 시간대·최대 감소폭·쿨다운·run 당 최대 대상 표시)): 네임스페이스 정책(auto right-size/Quota 탄력 opt-in, Quota min/max — "라이브 Quota 불러오기" 프리필, 오버라이드, **오퍼레이터 CR 어댑터**(group/version/plural/name/jsonpath/min/max — 예: StarRocks CN `spec.starRocksCnSpec.replicas`)) / 전역 기본값(admin — 자동 적용 마스터 스위치·허용 시간대 cron·백분위/여유율/하한/임계/최소 절감/쿨다운/최대 감소폭/시스템 NS/opt-out annotation/Quota 임계) / 수집 스케줄(admin — 기본 cron + 클러스터 오버라이드).
  - 자동갱신 셀렉트(끔/15초~5분), `ExportMenu`(화면 캡처/내보내기 — 가상 스크롤 상태에선 뷰포트에 보이는 행만 캡처되고 CSV 는 전량).
  - **모든 카드는 프레임(MacCard)을 항상 렌더하고 내부만 로딩/실패/집계중/데이터로 교체**한다(early return 으로 통째 교체 금지 — 폴링마다 높이가 달라져 화면이 흔들린다). 집계 중에는 표 정렬을 동결(`useTableSort frozen`)해 부분 결과가 들어와도 행이 자리를 바꾸지 않는다.
- **Frontend(효율화)**: `hooks/useK8sEfficiency.ts` — `useEffRecommendations`/`useEffNsSeries`/`useEffRanking`/`useEffSummary`/`useEffQuotas`/`useEffPolicies`/`useEffPolicyDefaults`/`useEffSchedule`/`useEffRuns`/`useEffRun`(queued·running 동안 1.5s 폴링)/`useEffMutations`(collect·generate·apply·dismiss·rollback·quotaAdjust·customScale·savePolicy·deletePolicy·saveDefaults·saveSchedule). api.ts: `k8sEfficiencyApi`.
- **Backend(효율화)**: 라우터 `backend/app/routers/k8s_efficiency.py`(prefix `/k8s`) — 전역 `GET/PUT /k8s/efficiency/schedule`(PUT admin), `GET/PUT /k8s/efficiency/policy-defaults`(PUT admin), `GET /k8s/efficiency/runs/{run_id}`(폴링), `POST .../runs/{run_id}/rollback`(operator); 클러스터별 `POST /k8s/{id}/efficiency/collect`(operator → Celery), `GET .../history/namespaces?namespace&range`, `GET .../history/ranking?range&metric&top`, `GET .../history/summary`, `GET .../history/workloads`, `GET .../quotas`(라이브), `GET .../recommendations?status&namespace`, `POST .../recommendations/generate`, `POST .../recommendations/{id}/dismiss`, `POST .../apply`(`recommend_only` 포함 시 422), `POST .../quota/adjust`, `POST .../custom-targets/scale`, `GET/PUT/DELETE .../policies[/{namespace}]`, `GET .../runs`. 수집은 `services/k8s_efficiency/collector.py` 가 `k8s_allocation._build_overview` 를 재사용(같은 Pod 순회의 `on_pod` 훅으로 워크로드 집계, Redis 스냅샷 워밍). 추천 `engine.py`(p95: Prometheus `quantile_over_time` → DB `percentile_cont` → 데이터 부족), 적용/롤백 `apply.py`(strategic-merge patch, before 캡처, `dry_run="All"`), 쿼터 `quota.py`, 자동화 `automation.py`(전역 스위치·NS opt-in·쿨다운·최대 감소폭·허용 시간대). 설계 문서: `docs/02-design/k8s-efficiency-automation.md`.
- **Frontend**: `useAllocNodes`/`useAllocNamespaces`/`useAllocProgress`(페이지 루트 전용 — `select` 로 진행 메타만 구독)/`useAllocWorkloads`/`useAllocPods`/**`useAllocNodePods`**(노드 상세 lazy)/`useRefreshAllocNode`/`useRefreshAllocNamespace`/`useForceAllocRefresh`/`usePodsSummary` (`hooks/useK8sAllocation.ts`, 스냅샷 계열은 `HOLD_OPTS` — `keepPreviousData` + 자동 재페치 억제 + computing 시 1.5s 폴링, 드릴다운 계열은 `staleTime 30s` + 열렸을 때만 `enabled`). api.ts: `k8sAllocationApi.{nodes,node,nodePods,namespaces,namespace,workloads,pods,podsSummary}`. `services/api.ts` 응답 인터셉터가 **GET 의 502/503/504·네트워크 오류를 0.5s→1.5s 백오프로 2회 재시도**한다(멱등 요청만, `__noRetry` 로 opt-out).
- **Backend**: 라우터 `backend/app/routers/k8s_allocation.py`(prefix `/k8s`) — `GET /k8s/{id}/allocation/nodes`, `GET .../nodes/{node}`(노드 1건 metrics 단건 GET), `GET /k8s/{id}/allocation/namespaces`, `GET .../namespaces/{ns}`, `GET .../namespaces/{ns}/workloads`, `GET .../workloads/{kind}/{name}/pods`, **`GET .../nodes/{node}/pods`**(노드에 스케줄된 파드 전량 + 컨테이너 req/lim/usage + 상위 워크로드 귀속 — `spec.nodeName` field-selector 로 그 노드 파드만 받고, 노드에 걸린 NS 마다 metrics·ReplicaSet 을 **NS 단위로 병렬 조회**(8 workers, 캐시는 NS 드릴다운과 공유). NS 가 `K8S_ALLOC_NODE_DRILL_NS_MAX`(기본 64) 를 넘는 극단적인 노드만 cluster-wide metrics 1회 + 이름 기반 근사로 떨어지고 응답 `owner_approx` 로 화면에 안내), **`GET /k8s/{id}/allocation/pods-summary`**(개요 스냅샷에서 파생 — 요청 스레드가 apiserver 를 치지 않음). `refresh=true` 쿼리로 강제 재집계, 미완료 시 `status: "computing"` + `processed/total/progress` 로 부분 결과 스트리밍(폴링 기반). 스냅샷은 `services/snapshot_jobs.SnapshotManager` 가 **Redis 에 공유**(`K8S_ALLOC_SNAPSHOT_BACKEND=auto`, 클러스터당 빌더 1개 락, Redis 불가 시 프로세스 메모리 폴백)하므로 HPA 다중 replica 에서도 모든 파드가 같은 진행률/결과를 준다. 집계 중인 replica 는 heartbeat 를 뛰어, 그 파드가 죽으면 `K8S_ALLOC_HEARTBEAT_TIMEOUT`(기본 90초) 뒤 다른 replica 가 인계한다(30분 멈춤 방지). 전수 순회는 모델 역직렬화 없이 원본 JSON 으로 읽고(`K8S_ALLOC_RAW_LIST`), 응답의 `phase`(`nodes` → `pods:<n>` → `pod_metrics`, namespace 모드는 `ns:<완료>/<전체>`)로 진행 카드가 현재 단계를 보여준다. 노드가 `K8S_ALLOC_NS_MODE_MIN_NODES`(기본 50) 이상이면 **NS 단위 수집**(`K8S_ALLOC_COLLECT_MODE=auto`) — NS 마다 Pod 목록 + NS Pod metrics 를 병렬로 받아 대형 클러스터에서도 실사용량이 나오고, 실패·절단된 NS 는 `failed_namespaces` 로 페이지 상단에 안내되며, 완료한 NS 는 Redis 에 남아 집계 파드 인계 시 이어서 쓴다. **NS 롤링 갱신**(Celery `k8s-alloc-rolling-dispatcher` → `services/k8s_alloc_rolling.py`, `K8S_ALLOC_ROLLING`=viewed 기본)이 화면을 연 대형 클러스터의 NS 를 오래된 순으로 매분 재수집해 개요 스냅샷을 게시하고, 응답의 `rolling`·`ns_oldest_at` 으로 페이지가 1분 주기 비강제 재조회 + 데이터 나이를 표시한다. 구 `GET /k8s/{id}/pods-summary`(`k8s_resources.py`)는 호환용(페이지 스트리밍으로 교체, deprecated).
- **핵심 기능**:
  - 노드별 allocatable vs request vs 실사용(메트릭 서버 있으면) 게이지/미터 바.
  - 클러스터 CPU/MEM 할당효율·사용효율 계산 및 경고 임계치(30%/50%/90%/105%).
  - "얼마나 더 스케줄 가능한가" 계산기(노드별 CPU/MEM/max-pods 제약 반영) + 크기 무관 스케줄 가능/전체/할당 가능 Pod 수 카드.
  - Pod 상태별(running/pending/error 등) 카운트 카드 — 같은 스냅샷 순회에서 계산(별도 전수 Pod 조회 없음).
  - 네임스페이스별 비효율(req−use) 랭킹 차트, 네임스페이스→워크로드→파드 드릴다운.
  - **기준 정보(노드/네임스페이스) 클릭 → 대상이 실제로 안고 있는 리소스(Deployment/StatefulSet/DaemonSet/Pod)의 자원 할당(request·limit) vs 실제 사용(usage) 상세** — 노드별 자원·네임스페이스별 자원·비효율 랭킹 세 탭이 같은 다이얼로그를 연다.
  - 개별 노드/네임스페이스 단위 즉시 재계산, CSV 내보내기, 화면 캡처 내보내기.
  - **자원 효율화**: 점유(request) 대비 사용률이 낮은 컨테이너의 request 축소 추천(p95 + 여유율) · 드라이런/적용/롤백 · NS 별 자동 적용 opt-in(쿨다운·최대 감소폭) · NS 자원 추이(request/실사용/Quota) 및 저효율 NS 추이 랭킹 · ResourceQuota 탄력(부족 시 확장, 지속 미사용 시 회수) · 오퍼레이터 CR 어댑터(StarRocks CN 등) · 실행 로그/감사.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-09-22] 노드/네임스페이스 클릭 → 실제 리소스 할당 vs 사용 상세** — 요청: 노드별 자원·네임스페이스별 자원·네임스페이스 비효율 랭킹 탭에서 기준 정보(노드/네임스페이스)를 클릭하면 대상의 실제 리소스(POD·STS 등)가 자원 할당(설정)과 실제 사용 상세로 보이게. 반영: 세 탭이 공유하는 `AllocDetailDialog` — 노드명(카드/테이블)·NS 명·랭킹 막대/Y축 라벨 클릭으로 열림. 노드 상세는 CPU/MEM 미터(allocatable 대비 req·use) + 워크로드(Deployment/STS/DS/Pod) → 파드 → 컨테이너별 req/limit/use·QoS·상태, NS 상세는 NS 스탯 + 같은 드릴다운. 노드 상세용 `GET .../nodes/{node}/pods` 신설. ([PR #709](https://github.com/riverjin839/devops_management/pull/709) · [목업](https://claude.ai/artifact/DXzm4mjy3jBXr17rHMpBqD))
  - **[2026-09-22] 요약 영역 압축 — 자원 탭을 화면 중앙으로, 스크롤 최소화** — 요청: 클러스터 요약 카드가 커서 노드별/네임스페이스별 자원 탭이 너무 밑에 나오고 잘려 보임. 카드 축소·공간 효율화, POD 용량/상태 카드는 없애거나 1/10 크기로. 반영: 기본 화면을 칩 한 줄 `SummaryStrip`(노드/NS/파드/배치여유/할당·사용효율/여유·낭비/Run·Pend·Err/req미설정)으로 대체 — POD 용량·상태는 칩으로 흡수. 기존 큰 카드(`SummarySection`+`PodCapacityStatusCards`, 스케줄 계산기 포함)는 `요약 상세` 토글(기본 접힘, localStorage 유지)로만 펼침. 탭 바 sticky. ([PR #709](https://github.com/riverjin839/devops_management/pull/709))
  - **[2026-09-23] 노드 상세 정확도 — NS 가 많은 운영 노드에서 사용량이 비던 문제** — 첫 반영에서는 노드에 걸린 NS 가 12개를 넘으면 cluster-wide metrics 1회로 떨어졌는데, 운영 워커는 DaemonSet 만으로도 NS 가 10개를 쉽게 넘고 대형 클러스터에서 cluster-wide metrics 는 타임아웃으로 빈 결과가 되기 쉬워 **노드 상세의 사용량 열이 통째로 비고** Deployment 귀속도 이름 추정으로 떨어졌다. NS 별 metrics·ReplicaSet 조회를 순차 → **병렬**(8 workers)로 바꾸고 상한을 64 로 올렸다. 상한을 넘는 극단적인 노드는 여전히 근사로 떨어지지만 이제 화면에 그 사실을 표시한다(`owner_approx`). 테스트 `tests/test_allocation_node_pods.py` 추가.
  - **[2026-09-28] 대형 클러스터(376노드·3만 Pod)에서 "자원 집계 중 · 0 Pod 처리됨"에 멈춤** — 요청: 작은 클러스터는 정상인데 가장 큰 클러스터만 집계가 끝나지 않는다. NS 등 단위로 쪼개 누적 연산하면 규모와 무관하게 준실시간이 되지 않나. → 검토 결과 이미 페이지(500 Pod) 단위 누적 구조였고, 병목은 ① Pod 마다 kubernetes 모델 역직렬화(3만 Pod 약 150초 CPU) ② 집계 파드가 죽으면 30분간 인계 불가. **P0 반영**: 원본 JSON 순회(약 70배, `K8S_ALLOC_RAW_LIST`) + heartbeat 인계(`K8S_ALLOC_HEARTBEAT_TIMEOUT`) + 진행 카드 단계 표시. **P1 반영(2026-09-29)**: NS 단위 수집 — NS 단위 metrics 로 대형 클러스터 실사용량, NS 실패 격리(`failed_namespaces` 페이지 안내), 완료 NS Redis 저장 → 인계 시 이어하기, 진행 `ns:<완료>/<전체>`. **P2 반영(2026-09-30)**: Celery NS 롤링 갱신(`K8S_ALLOC_ROLLING`, 기본 viewed) — 오래된 NS 부터 매분 예산(40초)만큼 재수집, 전 NS 가 모이면 개요 스냅샷 게시, 화면은 1분마다 비강제 재조회 + "가장 오래된 NS 데이터 n분 전" 표시, 새로고침은 5분 내 NS 재사용.
  - 잔여(코드 반영은 완료, 운영 환경 확인만 남음): 실 클러스터 확인 — ① metrics-server 없는 클러스터에서 "사용량 미가용" 폴백 ② NS 수십 개 노드에서 상세 응답 시간(병렬 8 workers 기준).

### 일일 자원 리포트 (`/daily-report`) — 로그인 불필요(공개)

- **파일**: `frontend/src/pages/DailyReportPage.tsx` + `frontend/src/components/daily-report/`(`DailyReportTable`(NS 비효율 랭킹 표), `DailyReportSettingsDialog`(admin 설정), `format.ts`) · `hooks/useDailyReport.ts`. 라우팅은 `App.tsx` 의 `PublicOrAuthed` 가 **AuthGate 바깥**에서 분기한다(사이드바·셸 없음, `PUBLIC_ROUTES`). 헤더 우측 `PublicPageLinks` 로 외부 서비스 화면과 오간다.
- **목적 / UX**: K8S 자원 관리의 NS 자원(request·limit·사용량)을 **하루 단위**로 정리해 로그인 없이 공유하는 리포트. 클러스터·날짜·랭킹 기준이 URL 쿼리(`c`·`d`·`r`)에 담겨 링크 그대로 공유된다. K8s 자원 관리 화면 헤더의 **일일 리포트** 링크(새 창)로도 연다.
- **UI 구성**:
  - `PageHeader` + 클러스터 칩 행(공개 대상 클러스터만) + 날짜 이동(전날/날짜 입력/다음날/오늘, `min`=오늘−보관 일수, `max`=오늘) + 다시 불러오기.
  - 요약 `MacCard` — NS 수·평균 파드·CPU/메모리 request·limit·평균 사용(사용률). 오늘은 "실시간 집계(진행 중)", 지난 날짜는 "일 단위 롤업".
  - **네임스페이스 비효율 TOP N** `MacCard` — 랭킹 기준 칩(CPU 사용률·메모리 사용률 = 사용량÷request 낮은 순 / CPU 유휴량·메모리 유휴량 = request−평균 사용 큰 순). 표: 순위·NS·평균 파드 · CPU·메모리 각각 Request/Limit/평균·최소·최대 사용/평균 사용률/사용률 범위/유휴량 · **GPU Request/Limit(예정 — 항상 "—")**. 사용률 30% 미만은 `status-warning` 강조.
  - **검색(본인 업무 모듈 찾기)** — 네임스페이스·워크로드·파드 이름 부분 일치(2자 이상, URL `q`). TOP N 밖 NS 까지 당일 전체에서 찾고, 결과 표에 현재 랭킹 기준 순위(대상 아니면 "—")와 걸린 워크로드/파드 이름을 NS 아래 표시. 파드 매치는 `k8s_workload_samples`(보존 8일) 기준이라 그보다 오래된 날짜는 NS 이름으로만 찾힌다.
  - **기간 토글 일/주/월**(URL `p`) — 주(7일)·월(30일)이면 선택 날짜까지의 `PeriodTrendChart`(일자별 CPU·메모리 사용률, `--chart-1/2`) + **기간 평균 비효율 TOP N**(같은 `DailyReportTable` — request·평균 사용은 일 평균의 평균, 최소·최대는 기간 전체, `days`=데이터 있던 일수). 만성 낭비 NS 를 하루 변동과 구분해 본다.
  - **NS 담당자** — 표의 NS 아래 `OwnerLine`(담당·연락처, 출처 규칙/NS 라벨 툴팁). 검색이 담당자 이름도 찾는다.
  - 공개 방식이 "공유 링크만"이면 토큰 없이 열 때 `Lock` 빈 상태(필요/무효/만료/범위 사유), 링크로 열면 "공유 링크로 열람 중 — 만료 시각" 안내. 화면 간 링크(`PublicPageLinks`)는 `t` 를 유지한다.
  - admin 으로 로그인한 상태면 헤더에 **담당자**(`NsOwnersDialog` — 규칙 NS 패턴→담당자·연락처·클러스터, 위에서부터 첫 일치 + 라벨 키 + 연락처 공개 여부 + **라벨 다시 읽기**(SSE 실시간 로그·로그 보기)) · **공유 링크**(`ShareLinksDialog` — 이름·화면 범위·유효 일수·클러스터 제한으로 발급, 토큰은 발급 직후 한 번만 보임, 목록·폐기) · **설정** 버튼 → `DailyReportSettingsDialog`(공개 여부·**공개 방식(누구나/공유 링크만)**·보관/조회 일수·랭킹 개수·최소 request 컷·시스템 NS 제외·공개 클러스터 allowlist).
- **Backend**: `routers/daily_report.py` — `public_router`(**비인증**, `GET /public/daily-report/clusters` · `GET /public/daily-report/report?cluster_id&date&rank_by` · `GET /public/daily-report/search?cluster_id&date&q&rank_by` · `GET /public/daily-report/period?cluster_id&end&period=week|month&rank_by` — 모두 공개 방식 link 면 `t` 필요) + JWT `GET|PUT /daily-report/owners` · `POST /daily-report/owners/refresh/stream`(admin, SSE) + `router`(JWT, `GET|PUT /daily-report/settings`, 변경은 require_admin+감사). 서비스 `services/k8s_efficiency/daily_report.py` — `k8s_ns_samples` 를 현지 자정 경계(`BATCH_JOBS_TIMEZONE`)로 묶어 `k8s_ns_daily_reports`(`K8sNsDailyReport`)에 NS 일 1행 롤업. 오늘은 저장 없이 실시간 집계, 지난 날짜는 롤업(없으면 조회 시 계산·저장). Celery Beat `daily-report-rollup`(00:20, 어제·그제 재계산 + 보관 일수 밖 롤업 삭제). 설정은 AppSetting `daily_report.settings`.
- **노출 범위**: 공개 API 는 테넌트 바인딩이 없는 클러스터(또는 설정 allowlist)만, 응답은 클러스터 id/이름과 NS 자원 수치뿐(엔드포인트·자격증명 없음). `public_enabled=false` 면 404.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-10-20] 일단위 리포트 신설** — 별도 페이지 + 해당 페이지만 로그인 없이 접근, K8S 자원 관리 리포트, 날짜 이동(과거 누적은 보관 일수로 조절), NS 비효율 랭킹 TOP10(NS별 당일 CPU·메모리·GPU(예정) request·limit, 당일 평균·최소·최대 사용량/사용률). 반영 완료.
  - **[2026-10-20] 본인 업무 모듈 단위 namespace·pod 검색 필터** — 반영 완료(검색 카드).
  - **[2026-10-21] 주간·월간 추이 · NS 담당자 · 만료 공유 링크** — 반영 완료(일/주/월 토글, 담당자 규칙·라벨, 공개 방식·공유 링크).

### 외부 서비스 — 도메인·IP:Port (`/external-services`) — 로그인 불필요(공개)

- **파일**: `frontend/src/pages/ExternalServicesPage.tsx` + `frontend/src/components/external-services/`(`ExternalServicesTable`, `CollectPanel`(지금 수집 + SSE 실행 로그), `ExternalServicesSettingsDialog`(admin), `format.ts`) + `components/public-pages/PublicPageLinks`(공개 화면 간 링크) · `hooks/useExternalServices.ts`. `App.tsx` `PUBLIC_ROUTES` 가 AuthGate 바깥에서 렌더.
- **목적 / UX**: 개발자·고객 확인용으로 클러스터가 밖으로 노출한 **도메인 · IP:Port** 목록을 로그인 없이 보여준다. 클러스터·유형·검색어가 URL 쿼리(`c`·`k`·`q`)에 담겨 링크로 공유된다.
- **UI 구성**:
  - `PageHeader`(우측 `PublicPageLinks` — 일일 자원 리포트 ↔ 외부 서비스, 로그인 시 포털 링크) + 클러스터 칩 + 검색(도메인·IP·포트·NS·이름·경로) + 다시 불러오기.
  - 목록 `MacCard` — 유형 칩(전체/Ingress/LoadBalancer/ExternalIP/NodePort, 건수) + CSV 내보내기. 표: 도메인(Ingress 는 `scheme://host` 새 창 링크, 아래 줄에 역조회 이름) · 주소(IP:Port + HTTP/HTTPS/TCP) · 유형 · NS/이름 · 대상(Ingress 경로 → 서비스:포트 / targetPort) · 도메인 출처(Ingress 선언 / LB 호스트명 / nslookup(노드) / PTR(backend)) · **정방향 검증**(일치 / 불일치 → 실제 A 레코드 IP / 조회 안 됨) · **응답**(HTTP 상태코드·지연 / 열림·지연 / 시간 초과·연결 거부) · **인증서**(`D-N (만료일)` / 만료됨 / `· 호스트 불일치`, 셀 툴팁에 주체·발급자·SAN — 남은 일수는 조회 시점 기준). 비정상만 상태색(불일치·조회 안 됨·5xx·인증서 경고/호스트 불일치=warning, 응답 없음·인증서 위험/만료=critical). 도메인 확인된 행이 먼저, 이름 미확인은 뒤. 유형 칩 옆 **문제 있음 N** 칩(URL `i=1`)은 정방향 불일치·조회 안 됨·응답 없음·인증서 임박/만료/호스트 불일치만 남긴다.
  - NodePort 가 있으면 "NodePort 접근 노드 주소" 접이식 목록.
  - **노출 변경 이력** `ChangesCard`(접이식, 7/30/90일) — 수집마다 직전 수집과 비교해 새로 열림(warning)·사라짐을 감지 시각·주소·유형·NS/이름·수집 종류로. 최근 `new_badge_days`(기본 7일) 안에 새로 열린 엔드포인트는 표 도메인 앞에 **신규** 배지.
  - NS 아래 `OwnerLine`(담당자), 검색이 담당자도 찾는다. 공개 방식 "공유 링크만"일 때의 잠금/안내는 일일 리포트와 같다.
  - **로그인한 경우에만** `CollectPanel` — **지금 수집**(operator 이상 + 클러스터 operate, viewer 는 disabled+사유) → 역조회 방식(노드에서 nslookup(권장)/backend/안 함) + `MasterHostPicker` 노드·SSH 사용자/포트/비밀번호·개인키(저장 안 함) + 이번 수집의 점검 선택(도메인 정방향 검증·응답 확인·TLS 인증서 만료일) 다이얼로그 → SSE 실시간 로그 `RunLogPanel`(단계 칩 + "로그 보기" 토글, `useLogPref('external-services-collect')`). admin 은 **담당자**·**공유 링크**·**설정** 버튼(일일 리포트와 같은 다이얼로그).
- **Backend**: `routers/external_services.py` — `public_router`(**비인증**, `GET /public/external-services/clusters` · `GET /public/external-services/{cluster_id}` — 저장 스냅샷만, K8s 직접 조회 없음 · `GET /public/external-services/{cluster_id}/changes?days=` — 노출 변경 이력(`external_service_changes`, 수집 시 기록·`change_retention_days` 밖 정리)) + `router`(JWT, `POST /external-services/{cluster_id}/collect/stream`(SSE, require_operator) · `GET|PUT /external-services/settings`(변경 admin)). 서비스 `services/external_services.py` — Service(LB ingress·externalIPs·NodePort)·Ingress(host×LB 주소×80/443) 추출, 외부 IP 역조회(SSH 로 노드에서 `ptr_command`(기본 `nslookup {ip} || host {ip} || getent hosts {ip}`) → 못 찾은 IP 는 backend `gethostbyaddr`), 결과를 `external_service_snapshots`(`ExternalServiceSnapshot`, 클러스터당 1행) `ptr_cache` 에 병합 — 노드에서 찾은 이름은 정기 수집이 덮지 않는다. 이어서 `services/external_checks.py` 가 **도메인 정방향 검증**(Ingress host·역조회 이름 → `fwd_command`(기본 `getent ahosts {domain} || nslookup {domain}`) 또는 backend `getaddrinfo` → `fwd_cache`)과 **응답 확인**(IP:Port TCP 연결, Ingress 는 `--resolve` 로 Host 헤더를 실은 HTTP GET / — 노드 `probe_tcp_command`/`probe_http_command` 또는 backend 소켓·`http.client` → `probe_results`)을 돈다. **TLS 인증서**는 `services/external_tls.py` 가 https Ingress(SNI=선언 도메인)와 `tls_ports`(기본 443·8443) 엔드포인트의 인증서를 받아(노드 `tls_command` = `openssl s_client | openssl x509 -enddate -subject -issuer -text`, 또는 backend TLS 핸드셰이크 + `cryptography`) 만료일·주체·발급자·SAN 을 `tls_results` 에 저장하고, 조회 시 `tls_warn_days`(기본 30)·`tls_critical_days`(기본 7)로 등급과 호스트 일치를 판정한다. 체인 신뢰는 보지 않는다. 실행 위치는 설정 `check_source`(auto=SSH 를 준 수동 수집이면 노드, 아니면 backend). 셸로 넘기는 도메인·IP·포트는 형식 검증을 통과한 것만 쓴다. Celery Beat `external-services-dispatcher`(매분, 설정 cron 기본 매시 평가 → `collect_external_services_one`, backend 역조회). 설정 AppSetting `external_services.settings`(공개 여부·공개 클러스터·정기 수집 cron·NodePort 포함·제외 NS·backend 역조회/타임아웃·노드 역조회 명령·점검 실행 위치·정방향 검증/명령·응답 확인/HTTP/타임아웃/최대 건수/TCP·HTTP 명령·TLS 확인/포트/경고·위험 일수/인증서 명령).
- **노출 범위**: 일일 리포트와 같은 규칙(`services/public_pages.py` — 테넌트 바인딩 없는 클러스터 또는 allowlist). 응답에 수집자 이름·자격증명은 싣지 않는다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-10-20] 외부 서비스 도메인·IP:Port 공개 페이지 신설** — K8s 에서 외부로 노출한 IP·Port 를 수집하고, 외부 IP 를 마스터/워커에서 nslookup 해 도메인을 얻는 아이디어. 반영 완료.
  - **[2026-10-20] 도메인 정방향 검증 + 응답 확인** — 반영 완료(정방향 검증·응답 열, 문제 있음 필터).
  - **[2026-10-21] 노출 변경 이력 · NS 담당자 · 만료 공유 링크** — 반영 완료(변경 이력 카드·신규 배지, 담당자 표시, 공개 방식·공유 링크).
  - **[2026-10-21] TLS 인증서 만료일** — 반영 완료(인증서 열, 경고·위험 일수 설정, 문제 있음 필터 포함).

### k9s 콘솔 (`/k9s`, `/k9s/:clusterId`)

> **허브 뷰로(2026-11-23, D-243)**: K8s 클러스터 허브 ▸ 콘솔 ▸ **k9s**(`/manager/clusters/:clusterId/k9s`)로 마운트된다. `/k9s(/:clusterId)` 는 그 뷰로 redirect, 클러스터는 `useClusterRouteParam('/k9s')`(허브 값). 새 창(`/k9s/popup`)은 단독. 아래 `ClusterSidebar` 설명은 허브 밖(아일랜드) 렌더 기준 — 허브 안에서는 그리지 않는다.

- **파일**: `frontend/src/pages/K9sPage.tsx` + `frontend/src/components/k8s/K9sTerminal.tsx`(xterm.js 터미널) + `components/common/{ClusterSidebar,EmptyState}`, `components/ui/MacCard`.
- **목적 / UX**: 각 클러스터의 control-plane(master) 서버에 **SSH 로 접속해 서버에 내장된 `k9s` TUI 를 그대로 웹 터미널로 스트리밍**한다. 별도 재구현이 아니라 실제 k9s 를 브라우저에서 조작(파드/노드/디플로이 탐색, 로그, describe 등)한다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택. 클러스터를 고르면 `/k9s/:clusterId` 로 이동.
  - **접속 폼**(연결 전): `타겟` MacCard(master 노드 후보 드롭다운 — etcdctl master-candidates 재사용 · 수동 host override · 사용자 · 포트), `인증·실행` MacCard(비밀번호/Private Key 토글 · 네임스페이스(선택) · `--readonly` 토글 · 연결 버튼).
  - **터미널**(연결 후): `K9sTerminal` — xterm.js 풀스크린 TUI(재연결/**새 창으로 빼기**/전체화면/종료 헤더). 기본 모드는 **드래그로 이동 가능한 플로팅 창**(헤더가 드래그 핸들, CSS `resize` 우하단 핸들로 크기 조절 — ResizeObserver 가 xterm 자동 리핏). 페이지 본문에는 플로팅 창 사용 안내 카드가 남는다. WebSocket `onopen` 직후 SSH 자격증명을 **init 프레임**(JSON)으로 전달(비밀번호가 URL/로그에 남지 않도록), 이후 stdin/resize 프레임 전송.
  - **별도 창(팝업)**: 폼의 「별도 창으로 연결」 또는 터미널 헤더의 pop-out 버튼으로 `window.open('/k9s/popup')` 별도 브라우저 창에서 k9s 를 전체창으로 실행 → 메인 화면은 다른 페이지로 이동하며 함께 사용. 접속정보는 URL 대신 저장소 없는 `postMessage` 왕복 handoff(`lib/k9sPopout.ts` → `lib/terminalPopout.ts`, 자격증명은 어디에도 저장되지 않는다)로 전달. 팝업 라우트 `/k9s/popup` 은 `App.tsx` 에서 `AppShell` 바깥(사이드바/네비 없음)으로 분기, `K9sPopupPage` 렌더.
- **Frontend**: `useClusters`, `etcdctlApi.masters`(master 후보), `k8sStreamUrls.k9s(clusterId, token)`(WS URL), `lib/k9sPopout.ts`(창 간 handoff — HTTP 접속 호환을 위해 `generateUUID` 폴백 사용). 자격증명은 서버에 저장하지 않고 세션에서만 사용.
- **Backend**: 라우터 `backend/app/routers/k9s_ssh.py`(prefix `/k8s`) — WebSocket `GET /k8s/{cluster_id}/k9s`. 전역 `_auth` 미적용, 핸들러가 query token 을 직접 검증(admin/operator 만) 후 accept. init 프레임의 host/자격증명으로 `ssh_runner.connect_client` → paramiko `invoke_shell`(PTY) → `exec k9s [-n ns] [--readonly]` 실행, stdout/stdin/resize 브리지. 세션 open/close 감사 로그(`k9s.ssh.open`/`k9s.ssh.close`). `PEP_K9S_SSH_ENABLED=false` 로 비활성화. 명령은 서버가 검증된 조각(네임스페이스 정규식·화이트리스트 플래그)으로만 조립.
- **핵심 기능**:
  - control-plane 서버 내장 k9s 를 웹에서 실시간 조작(풀스크린 TUI, tty+resize).
  - master 노드 후보 자동 조회 + 수동 host override, 비밀번호/Private Key 인증.
  - 네임스페이스 지정·읽기 전용(`--readonly`) 옵션, 1시간 세션 상한.
- **13차 감사(2026-10-20)**: 보호 운영레벨 클러스터는 `--readonly` 가 기본으로 켜지고 끌 때 danger 확인. 열린 세션을 끊거나 클러스터를 바꿀 때 확인, 새로고침·탭 닫기 `beforeunload`, 1시간 상한 남은 시간 표시 + 5분 전 경고(연장 없음). 새 창 handoff 는 저장소 없는 `postMessage` 왕복(실패 시 "다시 열기"). 연결 거부 안내: 4401 세션 만료 / 4402 권한 없음 / 4413 테넌트. **보호 운영레벨**(Settings ▸ 운영레벨 "보호", 기본 운영·DR) 클러스터는 연결 전 확인 창(대상·계정·인증·읽기 전용 여부). 최상단 `useTerminalEnvSync`(팝업 포함).
- **UX 비평 반영(2026-11-04)**: 헤더에 클러스터명·운영레벨 배지(보호 레벨만 경고색) 상시 표시, 연결 시도마다 **실행 로그 패널**(RunLogPanel — 웹소켓 시도·열림·첫 응답·종료 코드, 첫 응답 전 종료는 접속 실패로 기록, 「로그 보기」는 `useLogPref('k9s-connect')` 로 기억). 읽기 전용은 상태 문구가 있는 안전 행. 접속 폼은 `<form>`(Enter 로 연결), 호스트·계정·포트·인증 방식·네임스페이스를 클러스터별로 localStorage(`k9s:last:<id>`)에 기억(비밀번호·개인키 제외), 「별도 창으로 연결」은 보조 버튼, 세션 중에는 대상·읽기 전용 요약 카드. 포트 1–65535 검증, 직접 입력 호스트 우선 안내, root 경고, 연결 버튼 연타 잠금. `SshTerminalWindow` 는 `onEvent` 로 연결 이벤트(첫 응답 `ready`·첫 응답 전 종료 `failed`)를 알린다. 재비평 반영: 운영레벨 미지정·로딩 중은 보호 레벨로 취급(fail-closed), 로그 핸들은 세션 동안 유지(끊김·만료 기록)·「중단」·15초 지연 경고, 웹소켓 열림 후 첫 응답 전에는 「SSH 접속 중…」, 접속 실패는 창을 닫고 폼으로 복귀(사유 배너·값 유지, 성공 시에만 클러스터별 기억), 포트·네임스페이스는 「고급」 접이식.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### SSH — 멀티 분할 터미널 (`/node-ssh`, `/node-ssh/:clusterId`)

> **허브 뷰로(2026-11-23, D-243)**: K8s 클러스터 허브 ▸ 콘솔 ▸ **SSH**(`/manager/clusters/:clusterId/node-ssh`)로 마운트된다. `/node-ssh(/:clusterId)` 는 그 뷰로 redirect, 클러스터는 `useClusterRouteParam('/node-ssh')`(허브 값). 새 창(`/node-ssh/popup`)은 단독.
>
> **멀티 분할·화면 안 콘솔(2026-11-24)**: 이름을 "노드 SSH 터미널" → **SSH** 로 줄였다. 연결하면 플로팅 창이 아니라 **화면 안 분할 칸**에 터미널이 열리고, 여러 노드(다른 K8S 클러스터 노드 포함)를 한 번에 연결한다. 칸은 **Ⅰ → Ⅳ → Ⅱ → Ⅲ 사분면**(수학 사분면: Ⅰ 우상·Ⅱ 좌상·Ⅲ 좌하·Ⅳ 우하) 순서로 채우고 4개가 넘으면 다음 쪽(최대 16세션 · 4쪽). 허브에서 클러스터를 바꿔도 뷰를 다시 마운트하지 않아(`HubView.keepAcrossClusters`) 세션이 유지된다.

- **파일**: `frontend/src/pages/NodeSshPage.tsx` + `components/node-ssh/{NodeMultiSelect,SshFavoritesMenu,SshFavoritesDialog,quadrants,sshTarget,favoriteDanger}` + `components/k8s/{NodeSshTerminal,SshTerminalWindow}.tsx`(`embedded` 모드) + `hooks/useSshFavorites.ts` + `frontend/src/pages/NodeSshPopupPage.tsx`(별도 창).
- **목적 / UX**: 노드 여러 대에 SSH 로그인 셸을 열어 한 화면에서 나란히 쓴다(tty + resize — `journalctl`·`top`·`vi` 동작). 자주 쓰는 명령은 터미널 창의 **즐겨찾기**로 누른다. 같은 명령을 여러 노드에 비대화형으로 돌려 결과를 비교하려면 `/bulk-exec`.
- **UI 구성**:
  - **허브 2행 「SSH」 탭 바로 옆 툴바**(허브 `toolbarSlot` 에 포털 — 허브 밖(아일랜드)에선 화면 위에 그대로): `대상 노드` 리스트박스(`NodeMultiSelect` — 클러스터별 묶음·검색·「전체 클러스터 / 현재 클러스터만」, 펼친 클러스터만 `bulkExecApi.nodeList` 조회, 컨트롤 플레인·준비 안 됨 표시, 열린 세션은 칸 번호 표시, 실행 권한 없는 클러스터 노드는 비활성, **호스트 직접 입력** 추가) · 사용자 · 비밀번호 · 「인증·포트·접속 후 실행」 팝오버(비밀번호/개인키, 포트, 접속 후 실행, **연결 테스트** — 첫 대상) · **연결 (N개 새로)**(고른 노드 중 아직 안 열린 노드마다 칸을 연다).
  - **세션 바**: `세션 N/16 · 연결됨 M`, 동시 보내기 켜짐 배지, 쪽 넘김(‹ 1 / 2 ›), 보기 `4분할 / 1칸`. 아래 `RunLogPanel`(「로그 보기」 토글 `useLogPref('node-ssh-connect')`) — 노드별 연결 단계·종료 사유·재연결·즐겨찾기 보내기가 `[노드 연결]` 태그로 쌓인다.
  - **분할 칸**(2×2 격자): 세션 1개면 칸 전체, 2개부터 4분할 고정(빈 칸은 「Ⅱ 비어 있음」). 다른 쪽 세션은 마운트한 채 숨겨 연결을 유지한다. 칸 헤더(`SshTerminalWindow embedded`)에 칸 표기(`Ⅰ`/`2쪽 Ⅳ`) · 클러스터 칩 · user@host · 상태 · 남은 시간 · **★ 즐겨찾기 ▾** · 재연결 · 새 창으로 빼기 · 이 칸만 크게(⤢) · 종료, 그 아래 즐겨찾기 칩 바(앞 5개). 누른 칸이 입력 대상(강조 테두리).
  - **즐겨찾기**: 클릭 = 명령마다 저장된 동작(입력만 / 입력 후 실행), Ctrl/⌘+클릭 = 입력만. 변경 명령(셸 allowlist 밖 — 손대지 않은 기본 명령은 조회로 봄)을 바로 실행하면 danger 확인. 메뉴의 「지금 보이는 모든 분할 창에 동시에 보내기」를 켜면 보이는 열린 창 전부에 보낸다. 「추가·편집…」 → `SshFavoritesDialog`(왼쪽 목록 순서 ↑/↓ · 기본/기본·수정됨/내 명령 표시, 오른쪽 이름·설명·명령·누르면(입력만/바로 실행) · 조회/변경 배지, 삭제·변경 취소·저장, 「기본값 복원」).
  - **별도 창(팝업)**: 칸 헤더의 새 창으로 빼기 → `/node-ssh/popup`(`NodeSshPopupPage`, 저장소 없는 `postMessage` handoff — `lib/nodeSshPopout.ts`). 옮기면 그 칸은 닫힌다.
- **Frontend**: `useClusters`, `useQueries(['bulk-exec','nodes',id])`(펼친 클러스터), `nodeSshApi.test`, `k8sStreamUrls.nodeSsh(token, clusterId)`(노드의 클러스터로 감사), `useSshFavorites`/`useSshFavoriteMutations`(`sshFavoritesApi`), `useCanOperate(null)` + `useMyClusterAccess`(클러스터별 operate), `useOperationLevels`(보호 레벨 확인), `useTerminalEnvSync`, `useRunLog`. 자격증명은 세션 메모리에만(재연결용) — 저장하지 않는다.
- **Backend**: 라우터 `backend/app/routers/node_ssh.py`(prefix `/node-ssh`) — WebSocket `GET /node-ssh/session`(핸들러가 query token 직접 검증 — admin/operator, 접속 host 소속 클러스터 operate), REST `POST /node-ssh/test`(`require_operator`). 세션은 `services/ssh_pty.bridge_pty`(k9s 와 같은 경로). 감사 `node.ssh.open`/`node.ssh.close`. `PEP_NODE_SSH_ENABLED=false` 로 비활성화. 즐겨찾기는 `backend/app/routers/ssh_favorites.py`(prefix `/ssh-favorites` — `GET` 목록(처음이면 기본 명령 시드) · `POST` · `PUT /{id}` · `DELETE /{id}`(기본 명령은 숨김) · `PUT /order` · `POST /reset`, 본인 것만) + `models/ssh_favorite.py`(`SshFavoriteCommand`, 테이블 `ssh_favorite_commands`) + `services/ssh_favorites.py`(`PRESETS` = 옛 커널 파라미터 콘솔 조회 프리셋 11개).
- **핵심 기능**:
  - 여러 노드(여러 클러스터·직접 입력 호스트) 동시 연결, 화면 안 4분할(Ⅰ→Ⅳ→Ⅱ→Ⅲ) + 쪽 넘김, 칸 크게 보기.
  - 서버에 저장되는 즐겨찾기 명령(추가·편집·삭제·순서·기본값 복원), 입력만/바로 실행, 여러 칸 동시 보내기.
  - 연결 테스트, 접속 후 실행 명령, 별도 창으로 빼기, 1시간 세션 상한, 노드별 실시간 연결 로그.
- **13차 감사(2026-10-20)**: 열린 세션을 끊거나 재연결할 때 확인, 새로고침·탭 닫기 `beforeunload`, 1시간 상한 남은 시간 표시 + 5분 전 경고(연장 없음). 연결 거부 안내: 4401 세션 만료 / 4402 권한 없음 / 4413 테넌트. **보호 운영레벨** 클러스터 노드가 섞여 있으면 연결 전 확인 창(대상·계정 목록).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 클러스터 추이 (`/cluster-trends`, `/cluster-trends/:clusterId`)

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/trends` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/ClusterTrendsPage.tsx` (+ `components/k8s/NodeMultiSelect.tsx`, `components/common/EmptyState.tsx`(`EmptyState`·`ErrorState`), `lib/chartTokens.ts`(`CHART_TOOLTIP_PROPS`·`chartAxisTick`), Recharts `LineChart`).
- **목적 / UX**: 선택한 노드×지표(CPU·메모리·디스크·디스크 I/O·네트워크·네트워크 오류) 조합의 Prometheus 시계열을 (노드 × 지표) 카드 그리드로 나란히 비교해 시간대별 추이를 훑는 화면. 노드/지표를 최소 1개씩 선택해야 조회(과수집 방지).
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택, URL 파라미터 동기화.
  - 컨트롤 바 MacCard — 시간창(30m/1h/6h/24h/7d) 토글(`aria-pressed`), 지표 토글 버튼, `NodeMultiSelect`(상한 = 응답 `max_nodes`, listbox + 방향키·Esc, `key={clusterId}` 로 클러스터마다 재마운트), 이름/최신값 정렬, 카드 열 수(1/5/10/20 — 정적 `grid-cols-*` 맵), **새로고침** 버튼, **자동 갱신** 토글(30m·1h 창은 60초 기본 켬, 6h 이상 끔, 탭이 숨겨지면 멈춤 — D-184 ⑤).
  - 시간창·지표·열 수는 URL(`useUrlParams` — `range`·`metrics`·`cols`)에 남는다. 노드 선택은 **클러스터별로 따로** 기억한다(`nodesByCluster` — 클러스터를 바꿔도 이전 클러스터 노드로 질의하지 않음).
  - 상태: 조회 실패 → `ErrorState`(다시 시도), offline·데이터 없음 → `EmptyState`(서버 `hint` + 클러스터 정보 수정 링크 `/cluster-manage/:id/edit`), dropped(상한 초과 노드 제외) 안내.
  - 차트 그리드 — 셀 = `{node}__{metric}`, 각 셀에 최신값(`text-foreground`, 선 색만 `--chart-*`) + `LineChart`(recharts, `connectNulls`, 툴팁은 팝오버 토큰). 지표별 실패는 셀에 "조회 실패 — 사유"(값 없음과 구분), 셀마다 sr-only 요약(노드·지표·최신값·구간 최소/최대). 빈 값은 `—`.
- **Frontend**: `useClusterTrends` (`hooks/useClusterTrends.ts` — `placeholderData` 는 **같은 클러스터일 때만** 이전 결과, `enabled: nodes>0 && metrics>0`, `autoMs` 주기 갱신 + `refetchIntervalInBackground: false`). `useClusters`. api.ts: `clusterTrendsApi.get(clusterId, {range, metrics, nodes})`(timeout 35초).
- **Backend**: `GET /api/v1/k8s/{clusterId}/trends` — 라우터 `backend/app/routers/cluster_trends.py`(prefix `/k8s`, `_cluster_scoped` read). 클러스터별 Prometheus(`Cluster.prometheus_url`/`prometheus_enabled`, 없으면 전역 `PROMETHEUS_URL` fallback)로 PromQL 질의 — 지표 6종을 **병렬**로, 전체 예산 25초(`_TRENDS_BUDGET_SECONDS`). 응답 `{range, step, status, error, hint, dropped, max_nodes, node_label, metrics: {<m>: {unit, error, series}}}`. 노드 라벨은 클러스터 컬럼 `trend_node_label`(클러스터 정보 수정 "추이 노드 라벨 (선택)"), 비었거나 `auto` 면 `node` → `kubernetes_node` → `instance` 순으로 시리즈가 나오는 첫 라벨을 자동 탐지(10분 캐시) — env `PROMETHEUS_NODE_LABEL` 은 표준 후보 밖 이름일 때 자동 탐지 첫 후보로 쓰는 배포 전역 fallback(D-185). 노드 상한은 `settings.trends_max_nodes` → 응답 `max_nodes`.
- **핵심 기능**:
  - 노드×지표 매트릭스 시계열 카드 그리드, 컬럼 수/정렬 커스터마이즈.
  - 시간창 5종, 지표 6종 토글 조합, 수동 새로고침 + 시간창별 자동 갱신.
  - 조회 실패·부분 실패·연동 꺼짐·라벨 불일치를 "데이터 없음"과 구분해 원인과 고칠 위치(`hint`)를 보여준다.
  - `%`/`B/s` 단위 자동 포맷팅 및 값 없음(`null` → `—`) 처리.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### K8s 실시간 이벤트 (`/k8s-events`)

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/events` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/K8sEventsPage.tsx`.
- **목적 / UX**: kubewatch 웹훅으로 수집된 K8s 이벤트(Pod/Node/Deployment/PVC 등)를 심각도(critical/warning/info)별로 필터링해 확인하고 필요 시 삭제하는 이벤트 로그 화면. 클러스터별 필터 또는 전체 클러스터 통합 조회 지원.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + `allowAll`(`allLabel="전체 클러스터"`) 단일 선택.
  - 심각도 필터 탭(전체/Critical/Warning/Info) + 새로고침 버튼.
  - 요약 카운터(critical/warning/info 건수) — 심각도 필터·페이지와 무관한 서버 집계(`GET /events/stats`, D-111). 표시 건수/총 건수.
  - 이벤트 테이블(시각/심각도/Kind/이름/네임스페이스/Reason/메시지) — 이름 셀 버튼(키보드·`aria-expanded`)이나 행 클릭으로 raw JSON(`LogViewer`) 펼침, 행별 삭제 버튼. 목록 아래 "N / 총 M건" + **더 보기**(100건 단위, D-111).
  - 조회 실패는 "이벤트 없음" 대신 오류+다시 시도, 30초 갱신만 실패하면 목록 위 경고 한 줄(D-104).
- **Frontend**: `useK8sEventsPaged({clusterId, severity})`(`useInfiniteQuery`, 30초 `refetchInterval`), `useK8sEventStats(clusterId)`, `useDeleteK8sEvent`(`hooks/useK8sEvents.ts`). `useClusters`. api.ts: `k8sEventsApi.{list,stats,delete}`.
- **Backend**: `GET /api/v1/events/` (`response_model=K8sEventListResponse`, `has_more`·`next_cursor` — "더 보기"는 키셋 `cursor`, `services/list_cursor.py`), `GET /api/v1/events/stats`(심각도별 건수, `/{id}` 보다 먼저 선언), `DELETE /api/v1/events/{id}`(operator + 클러스터 operate, 안 보이는 이벤트는 404 — D-102) — 라우터 `backend/app/routers/k8s_events.py`(조회용 `router`, prefix `/events`; 별도 `ingest_router`가 kubewatch 웹훅 수신 담당, `/api/v1` 최상위 마운트로 인증 미들웨어 제외). 모델: `models/k8s_event.py`(`K8sEvent` — `event_type`, `resource_kind`, `resource_name`, `namespace`, `reason`, `message`, `severity`, `raw` JSONB, `received_at`).
- **핵심 기능**:
  - 클러스터별/전체 이벤트 조회, 심각도 필터.
  - 30초 주기 자동 새로고침 + 수동 새로고침.
  - 이벤트 상세(raw JSON) 인라인 펼침.
  - 이벤트 개별 삭제(확인 창, viewer 는 사유와 함께 비활성, 실패 토스트).
  - **클러스터 귀속(D-101)**: kubewatch 페이로드엔 클러스터가 없어 웹훅 URL 에 `?cluster=<이름|id>` 를 붙여 귀속한다(못 찾으면 미지정 저장+`warning`). 미지정 이벤트는 "전체 클러스터"에만 보이고, 클러스터를 골랐는데 비어 있으면 설정 방법을 안내한다. critical 알림은 그 클러스터를 볼 수 있는 사용자에게만.
- **URL 상태(D-029)**: `?cluster=` · `sev`. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### Observability 지표 대시보드 (`/observability`, `/observability/:clusterId`)

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/metrics` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/ObservabilityPage.tsx` (+ `components/observability/{MetricsTable,RulesTable,TargetsTable,ActiveAlertsTable,MetricEditModal,DisabledMetricsSection,ObservabilitySettingsDialog,shared}`).
- **목적 / UX**: 클러스터에 깔린 관측 스택(`kube-prometheus-stack`, 이후 `alert-forwarder`/`opensearch-stack`/`fluent-operator`)의 **개별 지표를 dense 리스트 테이블**로 한 화면에서 훑는다. 하단의 PromQL 카드(`MetricCardsPanel`)와 달리 수십 개 지표를 스캔하는 용도.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택(클러스터별 Prometheus 를 봐야 하므로 `allowAll` 없음).
  - 상단 `PageHeader` "관측 지표"(2026-10-14, D-117) — 예전 "Observability 모듈" 카드 제목을 페이지 제목으로 올렸다.
  - 모듈 탭(카드 래퍼 없는 pill 줄, `aria-pressed`) — 지표가 없는 "준비 중" 모듈도 선택할 수 있고, 본문 `EmptyState` 에서 첫 지표를 추가하면 활성화된다(D-186 ③).
  - 뷰 탭(`role=tablist/tab`) — **지표 / 알람 규칙 / 스크레이프 대상 / 발화 중 알람** (kube-prometheus-stack 에서만 4종 전부). 뷰·규칙 상태·대상 상태·모듈·검색어는 URL(`useUrlParams` — `view`·`state`·`health`·`module`·`q`)에 남는다.
  - 툴바 — `SourceBadge`(실시간 vs 스냅샷 n분 전, 오래됨 표시, 갱신이 실패하면 "갱신 실패 · 마지막 성공 n분 전"), 지표 추가, 새로고침, 설정(톱니 — `ObservabilitySettingsDialog`, push 스냅샷 "오래됨" 기준 분, admin 만 저장). 쓰기 버튼은 viewer 에게 숨기지 않고 `useCanOperate` 로 비활성 + 사유.
  - 상태 분기 — 클러스터 미선택 → 로딩 → 조회 실패 `ErrorState`(다시 시도) → `offline` `OfflineState`(서버 사유 + 연동 꺼짐이면 클러스터 정보 수정 링크) → 빈 배열. 일부 소스 실패(`errors[]`)·오래된 스냅샷(`stale`)·`source=partial` 은 표 위 `ObservabilityNotice` 로 "목록이 불완전" 안내(빈 문구 대신 사유).
  - 지표 테이블 — 상태 dot(색 + 라벨) · 지표 · 카테고리 · 현재값 · 임계 · 대상(라벨) · PromQL · 편집. 행 첫 셀 `ExpandButton`(`aria-expanded`, 키보드)으로 설명/전체 라벨/PromQL/참고문서 펼침(알람 규칙·스크레이프 대상·발화 중 알람 표도 같음). 상단에 정상·경고·심각·수집 불가 요약 pill. 표 아래 **사용 안 함 N개** 접힘 섹션(`DisabledMetricsSection`) — 꺼 둔 지표를 편집·다시 켬.
  - 지표 편집 모달(`MetricEditModal`) — **미리 조회** 버튼으로 저장 전 PromQL 을 선택 클러스터에서 시험 조회(샘플 최대 20개, 인라인 결과 — 실행 로그 대상 아님), 지표 삭제는 `ConfirmDialog`(danger), 지표 정의 로딩 중엔 편집 버튼 비활성(사유 표시). 서버에는 단건 조회 `GET /metrics/{id}` 도 있다.
  - 표기 — 상태값 라벨 맵(발화·대기·비활성·기록 규칙 / 정상·중단·알 수 없음 / 심각·경고·정보, 원문은 `title`), 빈 값 `—`.
  - 하단 MacCard "PromQL 카드"(`components/dashboard/MetricCardsPanel.tsx`, 2026-10-22 구 `/cluster-overview` 에서 이관) — `metric_cards` 전역 카드(클러스터 선택과 무관, `PROMETHEUS_URL` 기준) 조회·추가·편집·삭제. 추가/편집 `AddMetricCardModal`(공유 범위 `TenantScopeSelect` 포함), 삭제 `ConfirmDialog`. 쓰기는 `useCanOperate` 비활성 + 사유. 훅 `useMetricCards`/`useMetricResults`/`useDeleteMetricCard`, 백엔드 `routers/promql.py`.
- **Frontend**: `useObservabilityModules`, `useObservabilityMetrics`(`include_disabled=true`), `useMetricValues`, `usePromRules`, `usePromTargets`, `usePromActiveAlerts`(`hooks/useObservability.ts`, 30초 `refetchInterval`), `useCreateMetric`/`useUpdateMetric`/`useDeleteMetric`, `usePreviewMetric`, `useObservabilitySettings`/`useUpdateObservabilitySettings`, `useCanOperate`. `useClusterRouteParam('/observability')`, `useUrlParams`. api.ts: `observabilityApi.*`(`previewMetric`·`settings`·`updateSettings` 포함).
- **Backend**: 라우터 `backend/app/routers/observability.py`.
  - 조회: `GET /api/v1/observability/{modules,metrics,metrics/values,metrics/{id}}`(`?include_disabled`), `GET /observability/prometheus/{rules,targets,active-alerts}`. 조회 4종(`metrics/values`·`rules`·`targets`·`active-alerts`)은 **캐시를 보기 전에** `_visible_cluster` 로 클러스터 read 권한을 확인한다 — `cluster_id` 생략(전역 Prometheus)은 admin 만, 그 외 422(D-181). 응답에 `errors[]`(소스별 실패 사유)·`stale`·`snapshot_age_sec`, 발화 중 알람은 `source=partial` 가능(D-183).
  - 카탈로그(`require_operator`, 감사 `observability.module.*`·`observability.metric.*` — id·이름만): 모듈 `POST`·`PUT`·`DELETE /observability/modules`, 지표 `POST`·`PUT`·`DELETE /observability/metrics`, `POST /observability/metrics/preview`(`{cluster_id, query}` → 샘플 `[{labels:[{k,v}], value}]` 최대 20, fail-safe).
  - 설정: `GET /observability/settings` · `PUT`(admin) — AppSetting `observability.settings.stale_minutes`(기본 15, 1~1440), 서비스 `services/observability/view_settings.py`.
  - 모델: `models/observability.py`(`ObservabilityModule`/`ObservabilityMetric`/`ObservabilitySnapshot`). 서비스: `services/prometheus_service.py`(rules/targets/status 확장) · `services/alertmanager_service.py`.
- **핵심 기능**:
  - 지표 카탈로그가 **DB 행**이라 PromQL·임계값·표시형식을 화면에서 편집(CLAUDE.md §UI-First) — 저장 전 미리 조회, 삭제 확인, 사용 안 함 지표 재활성. 새 모듈도 지표 행 추가만으로 활성화.
  - 수집 경로 2종 — `pull`(PEP 가 직접 조회) / `push`(in-cluster 수집기 스냅샷). 클러스터의 `observability_mode` 로 결정하고 응답의 `source`/`collectedAt`/`stale` 로 신선도 표시("오래됨" 기준은 화면 설정).
  - Prometheus/Alertmanager 미도달 시 500 이 아니라 `offline` + 안내 문구(fail-safe 계약) — 화면은 미도달·조회 실패·부분 실패를 "없음"과 구분해 보여준다.
  - 테넌트 격리 — 다른 테넌트 클러스터의 지표·규칙·대상·알람은 캐시가 데워져 있어도 403.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 알람 인박스 (`/alerts`)

- **파일**: `frontend/src/pages/AlertInboxPage.tsx` (+ `components/observability/{AlertReceiverGuide,AlertNotifyRulesPanel,AlertAnalysisPanel}`).
- **목적 / UX**: 사내 메신저(cube)로만 가던 인시던트 알람을 PEP 에서도 받아 쌓아두는 인박스. Alertmanager webhook 과 사내 alert-forwarder 를 모두 수용하고, 같은 알람이 반복되면 행을 늘리지 않고 반복 수(×N)만 올린다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + `allowAll`(`allLabel="전체 클러스터"`).
  - 접이식 "알람 수신 설정 방법" 안내 — Alertmanager `webhook_configs` YAML + curl 테스트 스니펫 복사 버튼(토큰 값은 마스킹).
  - 메인 탭 — **알람 인박스 / 알림 규칙**.
  - 필터 — 심각도(전체/Critical/Warning/Info) + 상태(발생중/해소/전체) + 검색(300ms debounce) + 일괄 확인 + 새로고침. 요약 pill 은 "최근 24시간 · 해소 포함 · 필터 미적용" 기준을 명시한다. 목록 아래 "총 N건 중 M건" + **더 보기**(100건 단위, D-111).
  - 목록·규칙·전역 설정·요약이 실패하면 오류+다시 시도, 갱신만 실패하면 경고 한 줄(D-104). 삭제·규칙 편집·설정 저장은 viewer 에게 숨기지 않고 사유와 함께 비활성(`useCanOperate`, D-105).
  - 알람 테이블 — 좌측 심각도 색 바 + 행 배경 그라데이션 + 글자 굵기로 심각도 구분(Info 는 정상 범주라 무채색 — K8s 이벤트와 같은 표현, §12.12-3). 수신 · 상태 · 심각도 · 클러스터 · 알람 · 대상 · 요약 · 반복(×N, 억제 n) · 확인. 행 클릭 시 라벨/어노테이션/generatorURL/원본 페이로드 펼침 + **AI 분석 패널**(`AlertAnalysisPanel`) — 자동 분석 상태 배지(대기/분석 중/완료/실패/건너뜀), 원인 분석·조치 가이드(실행 없음 — 사람이 수행), analyzed_by(규칙 기반/LLM 프로필) 투명 표기, 수동 'AI 분석 실행/재분석' 버튼(operator+, `POST /observability/alerts/{id}/analyze` → 전용 llm Celery 큐). 자동 분석 범위는 Settings → AI/LLM 의 '알람 자동 분석 범위'(AppSetting `llm_analysis_scope`)에서 규칙(클러스터/네임스페이스/알람명/심각도, 시간당 상한·디바운스)으로 관리.
  - 알림 규칙 탭 — 전역 기본값(알림 대상/최소 심각도/중복 억제 창·모드/기본 담당자/보존일) + 규칙 목록·편집기. 규칙 편집기에서 매처(클러스터·**모듈/서비스 패턴**·알람명·네임스페이스·라벨·최소 심각도), 알림 대상/담당자, 심각도 재정의, 중복 억제 창·모드, **재전파 채널**(기존 `NotificationChannel` 다중 선택)을 모두 편집한다.
- **Frontend**: `useAlertsPaged`(`useInfiniteQuery`), `useAlertStats`, `useAckAlert`, `useAckAllAlerts`, `useDeleteAlert`, `useAlertRules`, `useAlertSettings` 등(`hooks/useAlertInbox.ts`, 30초 `refetchInterval`). api.ts: `observabilityApi.{alerts,alertStats,ackAlert,ackAllAlerts,alertRules,alertSettings,…}`.
- **Backend**: 수신 `POST /api/v1/observability/alerts/ingest`(JWT 없음 — `ALERT_INGEST_TOKEN` Bearer 자체 검증, **미설정 시 503 fail-closed**), 조회 `GET /observability/alerts`·`/alerts/stats`·`/alerts/{id}`, `POST /alerts/{id}/ack`·`/alerts/ack-all`, 규칙/설정 CRUD(`require_operator`). 라우터 `backend/app/routers/observability.py`(`ingest_router` + `router`). 모델: `models/alert_event.py`, `models/alert_notify_rule.py`. 서비스: `services/observability/alert_ingest.py`(포맷 2종 파싱), `alert_router.py`(규칙 매칭·중복 억제·알림 생성).
- **핵심 기능**:
  - **수신 포맷 2종** — Alertmanager webhook v4 우선, 아니면 generic fallback(사내 forwarder 의 임의 JSON 을 최선노력 정규화).
  - **중복 억제** — 같은 fingerprint 가 창(기본 5분) 안에서 반복되면 개인 알림은 1건. `summarize` 모드는 기존 알림 문구를 "최근 5분간 10회"로 갱신, `first_only` 는 억제 카운트만 올린다.
  - **알림 라우팅** — 규칙(클러스터/알람명/네임스페이스/라벨/최소 심각도 매처)별로 전체 브로드캐스트 / 담당자 지정 / 알림 없음(인박스만)을 고르고 심각도 재정의도 가능.
  - firing → resolved 상태 전이, 확인(ack)·일괄 확인, 보존기간 자동 정리(`log_retention_service`). 일괄 확인은 화면 조건(클러스터·심각도·상태·검색어)과 같은 미확인 알람만, 조건 요약 확인 창 후 실행(D-103).
  - **테넌트 범위(D-103)**: 단건 확인·분석 조회는 보이는 알람만(404), 삭제·분석 실행은 operator + 클러스터 operate. `all` 알림 팬아웃도 그 클러스터를 볼 수 있는 사용자로 한정.
- **URL 상태(D-029)**: `?tab=`(inbox|rules) · `cluster` · `sev` · `status`(기본 firing) · `q`. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **15차 감사(2026-10-22, D-238 — D-190 잔여)**: 알림 규칙 탭(`AlertNotifyRulesPanel`)의 필드 오류·"저장하지 않은 변경"·도움말 글자를 표 밖 `text-[11px]` 에서 `text-xs` 로 맞췄다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 알람 등록 요청 (`/alarm-requests`)

- **파일**: `frontend/src/pages/AlarmRequestsPage.tsx` (+ `components/alarm-requests/{AlarmRequestForm,AlarmRequestDetail,ThresholdTable,AlarmCatalogDialog,RuleApplyPanel,RulePreviewDialog,ApplySettingsDialog}`).
- **목적 / UX**: 서비스 담당자(로그인 사용자 누구나)가 운영 알람 추가·임계치 변경을 양식으로 등록한다. 승인 절차는 없다 — 등록하면 「진행」이고, 처리 담당(operator 이상)이 상태 항목 하나(진행 / 완료 / 반려)를 바꾼다. 사이드바 「관측」 그룹.
- **UI 구성**:
  - `PageShell hub` + `PageHeader`(액션: 적용 설정 · 알람 카탈로그 · 새 요청). 본문 2열 — 좌 요청 목록 / 우 요청서(새 요청·수정) 또는 선택한 요청 상세. 선택은 `?id=` (알림 링크가 이 주소로 연다).
  - 요청 목록 — 상태 `SegTabs`(전체/진행/완료/반려) · 서비스 · 내 요청만 · 검색. 열: 번호(AR-0001) · 상태 · 서비스 · 알람 항목(+의미) · 임계치 변경(신규 알람 / N개 심각도 변경 / 기본값 유지) · 적용 클러스터 · 요청자 · 요청일.
  - 요청서 — 요청자(로그인 사용자 고정) · 서비스 명 · metric 명(알람 항목 — 카탈로그 datalist, 고르면 의미·기본 임계치 채움, 새 이름이면 신규 알람) · 알람 의미 · **임계치 표**(심각도별 행, 열 `기본 임계치 [expr | for]` · `수정 임계치 [expr | for]`, 기본과 다른 수정 칸 강조, 기존 알람의 기본 칸은 읽기 전용) · 적용 클러스터(칩 다중 선택 + 검색·전체 선택·선택 해제) · 비고.
  - 상세 — 요청서 읽기 보기 + 처리 메모 + 처리 이력 + **상태** 항목(진행/완료/반려 라디오 그룹 + 처리 메모 + 「「상태」(으)로 저장」, 반려는 메모 필수, 완료로 바꾸면 카탈로그 갱신 안내). 요청자: 「진행」 동안 수정·요청 취소(확인), 반려되면 「복사해서 다시 요청」. viewer 에게는 상태 항목·저장 버튼을 숨기지 않고 비활성 + 사유(`useCanOperate`). 예전 승인 절차 이력(`approved` 등)은 「승인(이전 절차)」처럼 보인다.
  - **PrometheusRule 적용**(`RuleApplyPanel`, 반려가 아닐 때·적용 기록이 있을 때) — 「규칙 미리보기」(클러스터별 YAML, 클러스터에 아무것도 보내지 않음) · 「클러스터에 적용」(danger 확인 — 대상 클러스터→네임스페이스 목록) → `RunLogPanel` 실시간 로그(로그 보기 on/off `useLogPref('alarm-request-rule-apply')`, 관리자에게 실제 K8S API 호출 CMD 줄) · 최근 적용 결과 표(클러스터·`ns/name`·생성/갱신/실패 사유) · 지난 실행 로그(`LogViewer`).
  - 적용 설정 다이얼로그(`ApplySettingsDialog`, operator 이상 편집) — 네임스페이스 · 리소스 이름 접두사 · PrometheusRule 라벨(ruleSelector, `key=value` 줄) · 모든 규칙에 붙일 알람 라벨 · 성공 시 「진행」→「완료」 전환 여부 · 클러스터별 재정의(네임스페이스·라벨).
  - 알람 카탈로그 다이얼로그 — 서비스별 알람 항목·의미·기본 임계치·사용 여부 편집(operator 이상, viewer 는 보기만).
- **Frontend**: `hooks/useAlarmRequests.ts`(`useAlarmApplySettings`·`useSaveAlarmApplySettings`·`useAlarmRulePreview`·`useAlarmRequestMeta`·`useAlarmRequests`(60초 refetch, 필터는 화면에서)·`useAlarmCatalog`·`useSaveAlarmRequest`·`useCancelAlarmRequest`·`useSetAlarmRequestStatus`·`useSaveAlarmCatalogItem`·`useDeleteAlarmCatalogItem`), `services/api.ts` `alarmRequestsApi`, 클러스터 목록은 `useClusters`.
- **Backend**: `routers/alarm_requests.py` — `GET /alarm-requests/meta`, `GET|POST /alarm-requests`, `GET|PUT|DELETE /alarm-requests/{id}`(수정·취소는 본인 또는 운영자, `in_progress` 에서만 — 그 외 409), `POST /alarm-requests/{id}/status`(`require_operator`, `in_progress`/`done`/`rejected`, 같은 상태로는 409, 반려는 사유 필수), `GET|POST /alarm-requests/catalog`, `PUT|DELETE /alarm-requests/catalog/{id}`(`require_operator`), `GET|PUT /alarm-requests/apply-settings`(PUT `require_operator`, AppSetting `alarm_requests.apply`, 라벨은 `[{key,value}]` 목록), `GET /alarm-requests/{id}/rule-preview`, `POST /alarm-requests/{id}/apply-rules/stream`(SSE, `require_operator` + 적용 클러스터 전부 operate 권한, 반려가 아닐 때). 적용 서비스 `services/alarm_rule_apply.py`. 서비스 `services/alarm_requests.py`(상태 변경 `set_status`·카탈로그 시드·직렬화·알림), 모델 `models/alarm_request.py`(`alarm_requests`, `alarm_catalog_items`).
- **핵심 기능**:
  - 상태는 `in_progress`(진행, 등록 시 기본) / `done`(완료) / `rejected`(반려) 세 가지 — 어느 상태로든 다시 바꿀 수 있다. 예전 승인 흐름 값(requested/reviewing/approved → 진행, applied → 완료)은 부팅 마이그레이션(`_safe_exec`)이 바꾼다.
  - 「클러스터에 적용」— 적용 클러스터마다 `monitoring.coreos.com/v1 PrometheusRule` 1개(이름 `<접두사>-<서비스>-<알람 항목>`, 심각도별 rule, 수정 값이 비면 기본 값)를 GET → 없으면 POST, PEP 가 만든 것(`app.kubernetes.io/managed-by=pep`)이면 resourceVersion 을 실어 PUT, 다른 도구가 만든 같은 이름은 덮어쓰지 않고 실패. 각 호출은 `command_trace.record("k8s-api", …)` 로 남는다. 실행 기록(클러스터별 결과 + 로그 줄, 최근 10건)은 `alarm_requests.apply_runs` — cmd 줄은 조회 때 관리자가 아니면 뺀다. 전 클러스터 성공 + 설정이 켜져 있으면 「진행」 요청은 자동으로 「완료」(카탈로그 갱신·요청자 알림), 완료된 요청을 다시 적용하면 상태는 그대로 카탈로그만 맞춘다. 일부 실패면 「진행」으로 남아 다시 적용할 수 있다.
  - 상태를 「완료」로 바꾸는 것은 처리 기록만 남긴다 — 클러스터에 명령을 보내지 않는다. 완료된 수정 임계치(비면 기본값)가 카탈로그 기본 임계치가 되고, 카탈로그에 없던 알람은 새 항목으로 추가된다.
  - 적용 클러스터는 id + 이름 스냅샷으로 저장(클러스터가 지워져도 읽힘). 등록 때 볼 수 없는 클러스터가 섞이면 403, 목록에서는 볼 수 없는 클러스터 이름을 가린다.
  - 알림 — 새 요청은 admin·operator 에게(`alarm_request`), 처리 결과는 요청자에게(`alarm_request_status`). 감사 로그 `alarm_request.*`·`alarm_catalog.*`.

### 파드 로그 (`/k8s-logs`, `/k8s-logs/:clusterId`)

> **2026-11-04 (NS 선택 기억)**: 딥링크(`?namespace=`)가 없으면 마지막으로 고른 NS(하나일 때)가 기본 선택되고, 여기서 고른 NS 도 기억된다. NS 선택 아래에 최근 선택 NS 칩(기본 3개)을 보인다 — `K8s 상세 관리` 섹션 참고.

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/logs` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/K8sLogsPage.tsx` (+ `components/common/{NamespaceSingleSelect,PodSingleSelect,SearchableSelect}`, `components/k8s/PodLogStream.tsx`).
- **목적 / UX**: 특정 클러스터의 특정 네임스페이스/파드 로그를 실시간 스트리밍으로 확인하는 화면(OpenLens 파리티). 메뉴·페이지 제목은 "파드 로그"(화면 안 탭 이름만 "실시간 로그" — D-191). K8s 관리 콘솔의 파드 목록 "로그" 버튼에서 `?namespace=&pod=&container=` 쿼리로 딥링크 진입 시 자동으로 스트림이 시작된다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택, URL 파라미터 동기화. 클러스터 목록 조회 실패는 `ErrorState`(다시 시도) — "파드를 고르세요" 빈 상태로 보이지 않는다(D-188).
  - 로그 화면 종류 전환(파드 로그 ↔ AI 분석)은 허브 "로그" 카테고리의 2행 탭이 한다(옛 `LogViewTabs` 는 3단계에서 삭제).
  - `로그 스트림` MacCard — `<label htmlFor>` 로 연결된 `NamespaceSingleSelect` + `PodSingleSelect`(목록 실패 시 공용 `SearchableSelect` 의 `error`·`onRetry` 로 `ErrorState compact`, combobox 의미) 대상 선택 → `PodLogStream`(네임스페이스+파드 선택 시에만 렌더, `key`로 재마운트).
  - `PodLogStream` 컨트롤 — 컨테이너 선택(바꾸면 스트림 재시작), **마지막 N줄**, **따라가기**(follow — D-191 권장 "계속 받기" 대신 채택), previous/timestamps, 검색, 다운로드. 로그 영역 **밖** 상태 줄: 종료(`role="status"` — 사유: 끝까지 읽음·최대 스트림 시간 초과·전송 한도 10MB 잘림) / 오류(`role="alert"`, 429 동시 한도 사유 포함) + **처음부터 다시**(화면 비우고 재시작) · **이어 받기**(줄 유지, 마지막 수신 시각 기준 `since_seconds` + 타임스탬프 중복 제거). 다운로드가 잘리면(`X-Log-Truncated: 1`) 안내.
- **Frontend**: 페이지는 `useClusters` + `useTerminalEnvSync(clusters, clusterId)`(로그 색 프로파일을 이 화면 클러스터 등급으로); 네임스페이스/파드 목록은 `NamespaceSingleSelect`/`PodSingleSelect` 내부에서 처리. 로그 스트림은 `PodLogStream` 이 SSE(`fetch` + `ReadableStream`, `k8sStreamUrls.logsStream` — `sinceSeconds` 옵션)로 소비하며 이름 있는 이벤트(`end`·`error`)와 `: ping` 주석을 구분한다. 수신 줄은 2만 줄 링 버퍼(`LineRing`, 넘치면 오래된 줄부터 덮어씀) + 100ms 묶음 반영, react-virtuoso 가상화. 중지·언마운트·대상 변경 시 `AbortController` 로 abort. 로컬 state: `namespace`, `pod`(쿼리 파라미터로 초기화, 클러스터 변경 시 리셋).
- **Backend**: 스트리밍은 `GET /api/v1/analyze/clusters/{clusterId}/namespaces/{ns}/pods/{pod}/logs/stream`(SSE, `since_seconds`), 다운로드는 `.../logs/download`(10MB 상한, 잘리면 `X-Log-Truncated: 1`) — 라우터 `backend/app/routers/analyze.py`(prefix `/analyze`, `_cluster_scoped` read). SSE 계약: 로그 `data:` · 종료 `event: end` `{"reason": "eof"|"max_duration"|"truncated"}` · 오류 `event: error` `{"message"}` · 15초 `: ping` 하트비트. 30초 읽기 타임아웃으로 깨어나 끊김을 감지하고 이어 읽으며, 최대 `LOG_STREAM_MAX_DURATION_SECONDS`(30분) 뒤 `end`(max_duration). 동시 스트림은 사용자당 3·전체 `LOG_STREAM_MAX_CONCURRENT`(20, 프로세스당) — 초과는 한국어 `detail` 429, 슬롯은 `finally` 에서 반납(D-182). 클러스터 이벤트 SSE(`/analyze/clusters/{id}/events/stream`, `/k8s-manage` 이벤트 탭의 `EventsStream`)도 같은 계약. 네임스페이스/파드 목록은 같은 라우터의 `GET /analyze/clusters/{id}/namespaces`, `GET /analyze/clusters/{id}/namespaces/{ns}/pods`.
- **핵심 기능**:
  - 네임스페이스/파드 선택 후 실시간 로그 스트림(따라가기) 시작/중지, 종료·오류를 로그 줄과 분리해 표시.
  - 이어 받기(끊긴 지점부터) / 처음부터 다시.
  - 딥링크(`namespace`/`pod`/`container` 쿼리 파라미터)로 자동 스트림 시작.
  - 컨테이너 선택(멀티 컨테이너 파드 — 변경 시 재시작), previous/timestamps 옵션(`PodLogStream` 내부).
  - 로그 전체 다운로드(non-follow, 잘림 안내).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

## 클러스터 — 운영 점검 / 로그·분석 / 파드 병목

### 운영 점검 콘솔 (`/ops-checks`, `/ops-checks/:clusterId`)

> **허브로 통합(2026-10-23, D-240 3단계)**: 레거시 콘솔 — 옛 URL 은 같은 점검 카탈로그를 종합 상태와 함께 보여 주는 K8s 클러스터 허브 개요 뷰(`/manager/clusters/:clusterId/overview`)로 redirect 된다. 페이지 컴포넌트는 아일랜드 패널 호환으로만 남는다.

> **점검 ▸ 점검 항목 뷰(2026-11-23, D-242)**: 이 페이지가 K8s 클러스터 허브 `/manager/clusters/:clusterId/checks` 로 마운트된다(허브 안에서는 h1·레일을 허브가 그리고 「클러스터 상세」·「결과 리뷰」 링크는 탭이 대신해 숨긴다). 옛 `/ops-checks(/:clusterId)` 는 이 뷰로 redirect(아래 개요 redirect 기록은 이력). `?run=<id>` 쿼리가 있으면 그 실행 묶음의 진행 카드를 연다(개요 「전체 점검」의 「점검 항목에서 보기」). 실행 진행 카드·항목 상세 모달은 `components/ops-check/OpsRunProgressCard.tsx`·`OpsRunItemDetailModal.tsx` 로 분리돼 개요와 공유하고, 표의 실행 버튼은 `useCanOperate` 로 viewer 비활성 + 사유.

> **레거시(2026-10-13, D-129)** — 사이드바 「클러스터 · 점검」그룹에서 제외됐다. 같은 패널을 종합 상태까지 포함해 보여주는 클러스터 상세가 정본이다(지금은 K8s 클러스터 허브 개요 `/manager/clusters/:clusterId/overview`). 이 라우트는 2026-10-23(D-240 3단계)부터 허브 개요로 redirect 되고, 페이지 컴포넌트는 아일랜드 패널 호환으로만 남는다.

- **파일**: `frontend/src/pages/OpsCheckConsolePage.tsx` (+ `components/common/ClusterSidebar`, `components/common/LogViewer`, `components/common/StatusBadge`)
- **목적 / UX**: 클러스터 하나를 골라 `deep_check`/`addon`/`batch_job(SSH)`/`playbook(Ansible)` 등 소스가 다른 점검 항목을 하나의 카탈로그 테이블에 모아 놓고, 카테고리(OS/K8s/Storage/Network/앱서비스)·이름 검색으로 필터링해 개별 실행 또는 체크박스 다중 선택 후 일괄 실행할 수 있게 한다. 실행 중 진행 상황을 실시간(폴링)으로 보여주고, 완료된 항목은 모달로 상세 로그(JSON)를 연다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + 단일 선택(`selectedId`/`onSelect`), `allowAll` 없음(반드시 특정 클러스터 URL로 리다이렉트).
  - MacCard "점검 항목" — 카테고리 필터 pill 바 + 검색창 + 전체선택 체크박스 + 선택 실행 버튼 + 카탈로그 테이블(이름/분류/실행기술(`ExecTechBadge`, D-062)/상태/작업).
  - MacCard "실행 진행" — 활성 run 이 있을 때만 표시, 항목별 상태(대기/실행중/완료/실패/취소)와 총계(정상/경고/위험/실패) 라이브 업데이트. 헤더에 「로그 보기」(`useLogPref('ops-check-run')` — 항목별 시각·판정·사유를 시간순 `LogViewer` 로, 2초 폴링)·실행 중 「취소」(`POST /api/v1/ops-checks/runs/{id}/cancel` — 남은 항목 건너뜀, 실행 중 항목은 끝까지).
  - 항목 상세 모달 — `LogViewer` 로 `details` JSON 렌더.
  - 헤더에 `/daily-check/review/:clusterId`, `/daily-check/settings` 로의 바로가기 링크.
- **Frontend**: `useClusters`(cluster 목록), `useOpsCheckCatalog(clusterId)`, `useStartOpsRun()`, `useOpsRun(activeRunId)`(2초 폴링, 완료 시 정지), `useOpsRunItems(runId, isRunning)`(실행 중일 때만 2초 폴링). 로컬 state: `selected`(Set), `category`, `search`, `activeRunId`, `detail`. api.ts: `opsCheckApi.catalog`, `opsCheckApi.run`, `opsCheckApi.getRun`, `opsCheckApi.getRunItems`.
- **Backend**: `GET /api/v1/ops-checks/catalog/{cluster_id}`, `POST /api/v1/ops-checks/run`, `GET /api/v1/ops-checks/runs/{run_id}`, `GET /api/v1/ops-checks/runs/{run_id}/items` — `backend/app/routers/ops_check.py`. 서비스는 `backend/app/services/ops_check_service.py`(`OpsCheckService.build_catalog`/`create_run`/`execute_run`). 실행은 `POST /run` 에서 Celery(`run_ops_check_batch.delay`) 로 enqueue 하고 브로커 부재 시 동기 폴백. 모델: `OpsCheckRun`/`OpsCheckRunItem` (`backend/app/models/ops_check.py`).
- **핵심 기능**:
  - 소스가 다른 4가지 점검(deep_check/addon/batch_job/playbook)을 단일 카탈로그로 통합 표시.
  - 개별 실행(`runOne`)과 다중 선택 일괄 실행(`runSelected`) 모두 동일한 `OpsCheckRun` 묶음으로 생성.
  - 실행 중 폴링 기반 진행률 표시(`ok/warn/crit/error` 카운트).
  - `enabled === false`(비활성 — cron 미실행) 항목도 카탈로그에 노출하되 뱃지로 구분, 수동 실행은 허용.
  - 항목별 상세 로그(JSON details) 모달.
  - 카탈로그 항목에 `view`(허브 보기 id)가 있으면 작업 칸에 「결과 보기」 링크(`/manager/clusters/:id/<view>`) — 지금은 `node_inspector` 심층 점검 → 노드 인스펙터 탭. 이 행의 마지막 상태는 인스펙터 탭에서 직접 돌린 가장 최근 완료 실행(정기·업그레이드 전)과 비교해 더 최근 것을 쓴다(클러스터 상태 아이콘에도 반영).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-09-08, D-063·D-066]** 이 화면을 `/clusters/:id` 클러스터 상세로 승격: 헤더에 종합 상태+원인 카드 추가, 카탈로그에 core_bundle(기본 점검) 행 포함, 카탈로그 소스에 배치잡(SSH)·플레이북(Ansible) 편입(`ops_check_service.py` 의 "단계 1 이후" 미구현 어댑터), 행별 설정 편집 딥링크. 설계안: [점검 체계 통합 설계안](https://claude.ai/code/artifact/9d204e4a-c106-48e8-91b8-4d0b37ebc250) §1·§5
    - **[2026-09-09, 로드맵 3단계 완료분]** "승격"은 기존 화면을 고치는 대신 카탈로그·실행·로그 UI 를
      `components/ops-check/ClusterOpsCheckPanel.tsx` 로 추출해 신규 `/clusters/:id`(아래 섹션)와
      공유하는 방식으로 구현했다 — `/ops-checks/:clusterId` 는 당시 레거시 링크·북마크·아일랜드 패널
      호환을 위해 남겨 뒀다(내용은 동일한 패널 — 2026-10-23 D-240 3단계부터 허브 개요로 redirect). 종합 상태+원인 카드, core_bundle 행 포함은
      `/clusters/:id` 쪽에만 추가됐다.
    - **[2026-09-15, D-066 완료]** 배치잡(SSH)·플레이북(Ansible) 카탈로그 편입 처리 —
      `OpsCheckService._catalog_batch_jobs`/`_catalog_playbooks` 가 그 클러스터의 등록된
      `BatchJob`/`Playbook` 행을 카탈로그에 추가하고, `_run_batch_job`/`_run_playbook` 이 개별·일괄
      실행을 지원한다. 자격증명은 배치잡에 저장된 스케줄용 자격증명만 쓰며(무인 실행), 없으면
      그 사유가 결과 메시지에 남는다. `SOURCE_LABEL`/`OpsCheckSource` 는 이번 작업 전부터 이미
      4-way 로 준비돼 있었다(프론트가 백엔드보다 먼저 만들어져 있던 상태).
    - **[2026-09-15, D-062 배지 통일]** "소스" 컬럼이 `SOURCE_LABEL`(점검/애드온/SSH/Ansible)
      대신 매트릭스와 같은 `ExecTechBadge` 를 쓰도록 교체 — `OpsCheckService.build_catalog()` 가
      항목마다 `exec_tech`(K8s API/kubectl/HTTP/PromQL/SSH bash/SSH python/Ansible 등)를 계산해
      `CatalogItem.execTech` 로 내려준다. `SOURCE_LABEL` 자체는 exec_tech 를 못 구하는 예외
      상황의 폴백으로만 남아 있다.

### 클러스터 상세 (`/clusters`, `/clusters/:clusterId`)

> **전체 점검 · 점검 항목 이동(2026-11-23, D-242)**: 헤더 주 버튼이 **「전체 점검」**이다 — `useOpsCheckCatalog` 의 활성(`enabled !== false`) 항목 전부를 `useStartOpsRun` 실행 묶음 1건으로 돌린다. 실행 전 `ConfirmDialog danger`(대상 건수 + 소스별 개수 칩 + 항목 목록), 진행은 상태 근거 바로 아래 `OpsRunProgressCard`(총계·항목별 상태·「로그 보기」 `useLogPref('ops-check-run')`·취소·항목 상세, actions 에 「점검 항목에서 보기」 → `/manager/clusters/:id/checks?run=<id>`). 묶음이 끝나면 상태 근거를 즉시 재조회. 활성 항목 0건·viewer 는 비활성 + 사유. 예전 「점검 실행」(애드온 헬스 `POST /health/check/{id}`)은 「더 보기 ▸ 애드온 헬스만 점검」으로 옮겼고(로그는 그대로 `RunLogPanel`), 「더 보기」에 「점검 항목」 링크가 늘었다. **아래 설명의 `ClusterOpsCheckPanel`(카탈로그 표)은 개요에서 빠지고 허브 점검 ▸ 점검 항목으로 갔다.**

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/overview` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/ClusterDetailPage.tsx` (+ `components/ops-check/ClusterOpsCheckPanel.tsx` — 카탈로그/실행/로그를 `/ops-checks` 와 공유, `components/common/{ClusterSidebar,StatusBadge,RunLogPanel}`, `components/dashboard/{AddonGrid,AddAddonModal,ClusterItemsGrid,ClusterItemModal,KubeconfigEditModal,CheckHistoryHeatmap}`, `components/playbooks/{PlaybookCard,AddPlaybookModal,RunCredsModal}`)
- **목적 / UX**: 매트릭스 재편 로드맵 3단계(F3) — 점검 매트릭스의 클러스터명 클릭이 도착하는 클러스터 상세 화면. 이 클러스터의 **종합 상태(정상/경고/위험)와 그 원인**을 한눈에 보여주고, 바로 아래에 점검 카탈로그(등록된 모든 실행 기술 — deep_check/addon/배치잡(SSH)/플레이북(Ansible), D-066 로 전부 편입 완료)로 이어진다. "왜 이 클러스터가 warning 인가"를 카드 하나로 답하는 게 목적 — 예전엔 애드온 그리드만 봐서는 심층 점검이 원인이어도 보이지 않았다(D-067).
- **UI 구성**:
  - `ClusterSidebar` `iconOnly` — 다른 per-cluster 화면과 동일 패턴.
  - 헤더 제목 아래 **상태 한 줄**(2026-11-04) — `StatusBadge`(healthy/warning/critical) + "N개 신호 종합" + "마지막 점검 <상대시각>"(원인 중 가장 최근 `checkedAt`).
  - MacCard "상태 근거" — 원인 목록(source 배지 "핵심 점검 번들"/"애드온"/"심층 점검" + 이름 + 메시지 + 마지막 확인 시각)을 severity(critical→warning→pending/unknown→healthy) 순으로 정렬하고 **정상 항목은 접어 둔다**("정상 N개 보기"/"정상 항목 접기"). 경고·위험이 없으면 "경고·위험 신호가 없습니다", 결과가 없으면 「점검 실행」 안내, 로드 실패는 "다시 시도" 버튼.
  - 그 아래 `ClusterOpsCheckPanel` — 카탈로그 테이블 + 일괄/개별 실행 + 실행 진행 + 결과 상세 모달(`/ops-checks` 섹션과 동일 컴포넌트, 위 참고).
  - 헤더 액션은 3개 — **점검 실행**(주 버튼, 애드온 헬스 체크 `POST /health/check/{id}`) + 「내보내기」 메뉴(일일 리포트 마크다운/CSV, `healthApi.exportReport`, 이 클러스터) + 「더 보기」 메뉴("결과 리뷰" = 허브 점검 결과 리뷰 뷰 `/manager/clusters/:clusterId/review`, "점검 항목 관리" = `/daily-check/settings`, "접속 정보(kubeconfig)" = `KubeconfigEditModal`, operator 이상).
  - `RunLogPanel`(+ 로그 보기 토글, `useLogPref('dashboard-health-check')`) — 점검 실행·애드온 ▶·현황 아이템 ▶·플레이북 실행이 공유. 점검 실행은 시작 줄 → 5초 응답 대기 하트비트 → 애드온별 상태·응답 ms·메시지 줄 → 요약 줄.
  - MacCard "애드온" — `AddonGrid`(애드온별 헬스 카드, 단건 ▶·편집·삭제) + "점검 항목" 추가(`AddAddonModal`) + 기본 애드온(etcd Leader/Node Status/Control Plane/CoreDNS) 일괄 추가(실행 로그에 항목별 성공/실패 기록, 아이콘은 DB 에 저장하지 않고 `AddonCard` 가 lucide 로 그림). 미연결(pending)이면 안내 배너 + 카드 영역 `opacity-70` + `inert`(포인터·키보드 모두 차단).
  - MacCard "현황 아이템" — `ClusterItemsGrid`/`ClusterItemModal`(사용자 정의 카드 실행/리사이즈/삭제).
  - (카탈로그 아래) MacCard "플레이북 점검" — `/playbooks` 에서 "클러스터 상세에 표시"로 지정한 이 클러스터 플레이북(`useDashboardPlaybooks`, 백엔드 `show_on_dashboard`) 실행(SSH 자격증명 세션 캐시 + 실행 전 확인)·수정·삭제.
  - MacCard "최근 점검 이력" — `CheckHistoryHeatmap`(이 클러스터 로그만).
  - 2026-10-22: 구 `/cluster-overview`("클러스터 현황")의 클러스터 단위 기능을 이 화면으로 합쳤다. `/cluster-overview` 는 `/clusters` 로 redirect(그 뒤 허브 개요로), 전 클러스터 한눈 보기는 홈 `PlatformStatusMatrix`, 업무 현황 차트는 `/tasks-mgmt` 가 대신한다. 저장된 사이드바 설치 목록·고정 경로의 `/cluster-overview` 는 읽을 때 `/k8s` 로 치환한다(`services/home_prefs.py` `RETIRED_PATH_ALIASES` — 처음엔 `/clusters`, D-240 3단계부터 허브).
- **Frontend**: `useClusters`, `useClusterStatusBreakdown(clusterId)`(신규 — `clustersApi.getStatusBreakdown`, 30초 폴링, 호출마다 서버가 재집계), `useClusterRouteParam('/clusters', clusters)`(아일랜드 임베드 호환), `useAddons`/`useHealthCheck`/`useCreateAddon`/`useDeleteAddon`/`useAddonHealthCheck`/`useCheckHistoryHeatmap`(`hooks/useCluster.ts`), `useClusterItems`/`useRunClusterItem`/`useUpdateClusterItem`/`useDeleteClusterItem`, `useDashboardPlaybooks`/`useRunPlaybook`/`useDeletePlaybook`/`useToggleDashboard`/`useUpdatePlaybook`, `useRunLog`/`useLogPref`, `useCanOperate`. 카탈로그/실행 훅은 `ClusterOpsCheckPanel` 내부에서 `/ops-checks` 섹션과 동일하게 사용.
- **Backend**: 애드온·점검 실행·리포트는 `routers/health.py`(`GET /health/addons/{id}`, `POST /health/check/{id}`, `POST /health/check/{id}/addons/{addonId}`, `POST/PUT/DELETE /health/addons...`, `GET /health/report`), 현황 아이템은 `routers/cluster_items.py`, 플레이북은 `routers/playbooks.py`. `GET /api/v1/clusters/{cluster_id}/status-breakdown` — `backend/app/routers/clusters.py`, `services/cluster_status_service.py::recompute()` 를 그대로 다시 실행해 최신 원인 목록을 돌려준다(멱등이라 조회만으로 재계산해도 부작용 없음). 카탈로그/실행 API 는 `/ops-checks` 섹션과 동일.
- **핵심 기능**:
  - 클러스터 종합 상태의 **단일 롤업**(`cluster_status_service.recompute()`) — 예전엔 `DailyChecker`(core_bundle)·`HealthChecker`(addon)가 각자 `Cluster.status` 를 직접 덮어써(마지막 실행이 이김) 서로의 판정을 지웠고, 애드온 단일 실행(`run_single_addon_check`)은 핵심 번들의 연결 확인 없이 애드온 결과만으로 클러스터 전체 상태를 다시 계산하는 비대칭이 있었다(D-067). 지금은 `DailyChecker`/`HealthChecker`/`DeepCheckService` 세 곳 모두 자기 도메인 결과를 커밋(flush)한 뒤 `recompute()` 하나만 호출한다.
  - 심층 점검은 **opt-in**(`DeepCheckDefinition.affects_cluster_status`, 기본 `false`) — 정의 편집 폼(`/daily-check/settings`)에서 "클러스터 상태에 반영" 토글로 켠다. 애드온은 기존처럼 항상 반영(클러스터별 인스턴스라 opt-in 개념 없음).
  - 우선순위 critical > warning > healthy, 단 핵심 번들이 미연결(pending)이면 다른 신호와 무관하게 전체가 pending(다른 신호는 "연결이 안 되니 의미 없음"으로 무시). 애드온의 개별 pending(연결 실패)은 warning 으로 승격되지만, 심층 점검의 개별 pending(미판정)은 원인 목록에서 제외된다(집계 노이즈 방지).
  - 점검 매트릭스 그리드(`GET /check-matrix/grid`)의 `clusters[].status` 도 같은 롤업 값을 읽는다 — 매트릭스 열 헤더 cron 배지(`ClusterCronBadge`)가 예전 `coreHealth`(core_bundle 셀 상태만) 대신 이 값으로 색을 정한다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 항목 상세 (`/checks/:itemId`) — R-4 6차 라운드 4단계

- **파일**: `frontend/src/pages/CheckItemDetailPage.tsx` (+ `components/daily-check/DeepCheckDefinitionForm`, `components/platform-status/{ExecTechBadge,CheckMatrixRunbookPanel,CheckMatrixRunLog,CheckMatrixHistoryPanel}`)
- **목적 / UX**: 점검 매트릭스 행(`CheckMatrixItem`) 하나를 클릭하면 오는 상세 화면 — 그 항목의 **정의·테스트·적용·실행방식·로그·히스토리** 여섯 단계를 탭 하나에 모은다. 예전엔 정의 편집(`/daily-check/settings`), cron 설정(셀 상세/클러스터 열 배지), 실행 로그(수행 로그 카드)가 서로 다른 화면·모달에 흩어져 있어 "이 점검 하나"를 온전히 관리하려면 여러 화면을 오가야 했다(D-062·D-063·D-065). `ClusterSidebar` 미사용 — 이 항목은 여러 클러스터에 걸친 행이라 전역 라이브러리 화면과 같은 패턴(`/scripts`·`/commands`).
- **UI 구성**:
  - 헤더 — "대시보드"로 돌아가기, 항목명 + `ExecTechBadge` + 카테고리 칩 + 설명 + 소스 정보(`sourceType`/`sourceRef`).
  - 탭 6개(`role="tablist"`, 화살표 키 이동): **정의** / **테스트** / **실행 주기**(구 적용) / **실행 계획**(구 실행방식) / **실행 기록**(구 로그) / **추이·이력**(구 히스토리) — 셀 상세 모달과 같은 어휘. 페이지에 `CheckMatrixRunLogPanel` 이 함께 마운트돼 ▶·「전체 실행」 이 실시간 실행 로그로 이어진다(`useRunFeedback`).
  - **정의** 탭 — `deep_check` 항목만: "기본값(모든 클러스터)" 카드(`DeepCheckDefinitionForm`, `hideScheduleCron` — cron 은 "적용" 탭이 단일 창구) + "클러스터별 오버라이드" 목록(클러스터마다 "글로벌 상속" 또는 "전용" 배지, 전용이면 편집/글로벌로 복귀, 상속이면 "전용으로 분리"). 그 외 소스 타입은 안내 카드만(addon → 실행방식 탭 설정 편집, batch_job/playbook → 해당 화면 링크, core_bundle/manual → 안내).
  - **테스트** 탭 — 클러스터 선택(라벨 있는 공용 `ClusterSelect`) + "미리 실행"(`POST /check-matrix/items/preview` 에 `itemId` 를 실어 그 행의 실효 정의 값으로, 저장 없음) → 상태/소요시간/메시지 + 미리 실행 로그(`LogViewer`). core_bundle·수동·기존 배치잡/플레이북은 안내문으로 대체.
  - **적용** 탭 — 전 클러스터 표(클러스터/최근 상태/cron 입력/활성화 체크박스/마지막 확인/저장+지금 실행 버튼) + 상단 "전체 실행". core_bundle 은 `Cluster.check_cron_expr`, 그 외는 `CheckMatrixSchedule` 에 저장 — 이전에 셀 상세·클러스터 열 배지 두 곳에 나뉘어 있던 cron 편집이 여기 한 표로 모였다(D-065).
  - **실행방식** 탭 — 클러스터 선택 + `CheckMatrixRunbookPanel`(셀 상세 모달과 동일 컴포넌트 재사용 — 설정 편집 딥링크 포함).
  - **로그** 탭 — `CheckMatrixRunList`(itemId 만 필터, 클러스터 무관 전체) + 선택 시 `CheckMatrixRunDetailView`.
  - **히스토리** 탭 — 클러스터 선택 + `CheckMatrixHistoryPanel`(추이 차트 + 변경 이력 — 셀 상세 모달에서 이번에 추출해 공유하는 컴포넌트).
- **Frontend**: `useCheckMatrixItemDetail(itemId)`(신규), `useClusters`, `useDeepCheckDefinitionsByType(checkType)`(신규 — `check_type` 필터로 글로벌+전 클러스터 정의 한 번에 조회), `useCreateDefinition`/`useUpdateDefinition`/`useDeleteDefinition`(기존 재사용), `usePreviewCheckMatrixItem`, `usePutSchedule`/`usePutClusterCron`/`useRunCheckMatrixCell`/`useRunCheckMatrixItem`, `useCheckMatrixRunbook`/`useCheckMatrixRuns`/`useCheckMatrixRun`. api.ts: `checkMatrixApi.getItemDetail`, `deepCheckDefinitionsApi.list({checkType})`.
- **Backend**: `GET /api/v1/check-matrix/items/{item_id}/detail`(신규 — `check_matrix_service.item_detail()`, 클러스터별 cron/최근 결과), `GET /api/v1/deep-check/definitions?check_type=`(신규 필터 파라미터 — `cluster_id` 없이 이 check_type 의 글로벌+전 클러스터 정의를 한 번에). 나머지(정의 CRUD, preview, schedule/cluster-cron PUT, cell/item run, runbook, runs, cell history)는 기존 엔드포인트를 그대로 재사용 — 이 화면 전용의 새 쓰기 경로는 없다.
- **핵심 기능**:
  - 매트릭스 행 이름 클릭 → 이 화면으로 드릴다운(D-063, `PlatformStatusMatrix.tsx` 의 항목명이 이전엔 plain span 이었다).
  - deep_check 정의의 클러스터별 오버라이드를 "분리/복귀"로 관리 — "전용으로 분리"는 글로벌 값을 복제해 새 클러스터 전용 정의를 만드는 기존 `DeepCheckSettings` 의 `duplicateToCluster` 와 동일한 copy-on-write 패턴, "글로벌로 복귀"는 그 전용 정의를 삭제해 다시 글로벌 상속으로 되돌린다.
  - cron 편집 진입점을 "적용" 탭 하나로 통합(D-065) — 다만 저장소 자체는 그대로다(core_bundle=`Cluster.check_cron_expr`, 그 외=`CheckMatrixSchedule`). `DeepCheckDefinitionForm` 의 "스케줄 cron" 필드(정의별 단독 cron, 세 번째 저장소)는 이 화면에서 `hideScheduleCron` 로 숨겨 이중 편집을 막되, 기존에 설정된 값은 전송 바디에 그대로 포함돼 저장 시 사라지지 않는다 — `/daily-check/settings` 에는 이 필드가 그대로 남아 있다.
  - "로그" 탭은 클러스터 필터 없이 이 항목의 전 클러스터 수행 이력을 한 목록에서 본다(`CheckMatrixRunList` 의 `showCell` 로 클러스터명 표시).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-10-12, 상용화 재검토]** 탭 이름 통일, 실행 주기 행마다 `CronInput`(즉시 검증·다음 실행) + 행별 저장 상태, 초안을 `cells` 에서 파생(새 클러스터 행 크래시 수정), 클러스터별 `useCanOperate(clusterId)`, 최근 실행 실패 칩, "글로벌로 복귀" `ConfirmDialog danger`, 배치잡 링크 `/batch-jobs` 수정.

### K8s 로그 — AI 장애 분석 (`/incident-analysis`, `/incident-analysis/:clusterId`)

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/incident` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/IncidentAnalysisPage.tsx` (+ `components/common/SearchableSelect`)
- **목적 / UX**: 클러스터 → namespace → pod 를 드릴다운으로 선택하고, `kubectl logs`/`events`/`describe` 를 자동 수집(또는 직접 붙여넣기)한 뒤 LLM(또는 rule-based) 분석기에 보내 근본 원인·신뢰도·조치 방안을 받는다. 실시간 로그 스트리밍(폴링), 로그 라인 필터도 제공한다.
- **UI 구성**:
  - 좌측 `ClusterSidebar iconOnly`(K8s 로그 화면과 같은 console 밀도 레이아웃) + 드릴다운 카드의 `SearchableSelect`(namespace/pod) 2열로 대상 선택. 선택은 URL 에 담긴다 — `/incident-analysis/:clusterId?namespace=&pod=`(딥링크·공유 가능, 클러스터를 바꾸면 namespace/pod 초기화). (D-113)
  - "대상 선택" 패널 — "이슈 있는 항목만 보기(느림)" 토글, glob 패턴(`nsPattern`/`podPattern`)으로 스캔 범위 축소, "자동 채우기" 버튼.
  - 컨테이너 선택기(`analyzeApi.podContainers`, init 구분, 기본 "서버 추천") — 자동 채우기·실시간 로그가 같은 컨테이너를 쓴다.
  - 이벤트 테이블(최대 20건, `kubectl get events` 헤더를 인식하는 붙여넣기 파서), 로그/Describe textarea 3개(현재 로그/이전 로그/describe) + 로그 라인 필터(필터 결과는 `LogViewer`).
  - "실시간 로그" 카드 — `PodLogStream`(SSE, `logs/stream`) 으로 선택 Pod 를 따라 본다(예전 LIVE 폴링 대체, D-112).
  - 대상(cluster/ns/pod/container)이 바뀌면 입력·결과를 비우고, 다른 대상의 입력이면 분석 시작을 막는다(D-110). 분석 중 "중지"(150초 타임아웃, D-109).
  - 결과 패널(`ResultPanel`) — 분석 대상·시각, severity 배지, 근본 원인, confidence bar, 조치 방안 순번 리스트, 관련 런북, RAG 근거 목록. 분석기 실패 대체 결과(`degraded`)는 경고 배너(D-115). 실패는 결과 영역에 오류로 표시.
  - 파드 로그 화면과의 전환은 허브 "로그" 카테고리의 2행 탭이 한다 — 탭을 바꿔도 선택한 클러스터를 이어 간다.
- **Frontend**: `useAnalyzerHealth()`, `useAnalyzeIncident()`(mutation), `useAnalyzeNamespaces(clusterId, onlyWithIssues, withCounts, nsPattern, podPattern)`(300ms 디바운스), `useAnalyzePods(clusterId, namespace, onlyWithIssues)`, `useFetchIncidentContext()`(mutation, 자동채우기/스트리밍 공용). `useClusters()`, `useClusterRouteParam('/incident-analysis', clusters)`(클러스터), `useSearchParams`(namespace/pod). 로컬 state 다수(`onlyIssues`/로그 텍스트/`streaming`/`logFilter` 등). api.ts: `analyzeApi.health`, `analyzeApi.analyze`, `analyzeApi.listNamespaces`, `analyzeApi.listPods`, `analyzeApi.fetchContext`.
- **Backend**: `POST /api/v1/analyze/incident`, `GET /api/v1/analyze/health`, `GET /api/v1/analyze/clusters/{cluster_id}/namespaces`, `GET /api/v1/analyze/clusters/{cluster_id}/namespaces/{namespace}/pods`, `GET /api/v1/analyze/clusters/{cluster_id}/namespaces/{namespace}/pods/{podName}/context` — `backend/app/routers/analyze.py`. `kubernetes` SDK(`CoreV1Api`)로 실시간 조회, `app/services/analyzers.py`(`get_analyzer()` — `ANALYZER_BACKEND` env 로 Claude/Local LLM/Rule-based 선택).
- **핵심 기능**:
  - 대용량 클러스터 대응 fast/slow path 분리(`onlyIssues`/`withCounts` 미지정 시 이름만 빠르게 조회, 큰 클러스터에서 axios 타임아웃 최대 150s).
  - "자동 채우기" 로 logs/previous logs/events/describe 한 번에 수집.
  - 실시간 로그는 SSE 스트림(`PodLogStream`) — 분석 입력은 자동 채우기·붙여넣기로만 채운다.
  - 분석 요청에 `clusterId` — 서버가 클러스터 read 접근을 확인하고 테넌트 LLM 라우팅·감사 로그(`incident.analyze`)·입력 길이 제한을 적용한다(D-114).
  - severity(critical/warning/info)별 색상 결과 패널 + confidence bar + 조치 방안/런북.
  - 로그 라인 필터(클라이언트 사이드 텍스트 매칭).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 일일 점검 리뷰 (`/daily-check/review`, `/daily-check/review/:clusterId`)

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/review` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

> **2026-10-14 (D-128)**: 기본 점검 실행은 API 서버·컴포넌트·노드 Ready·kube-system 파드·경고/오류 줄을, 심층 점검 실행은 큐잉 후 결과를
> 폴링해 정의별 결과 줄 + 요약을 실행 로그에 남긴다(실패 시 아무 표시가 없던 문제 해소). 리소스 추이 "지금 스냅샷" 도 수집 완료를 폴링해 기록한다.

- **파일**: `frontend/src/pages/DailyCheckReview.tsx` (+ `components/daily-check/{AiSummaryCard,TrendChart,DiffPanel,DeepCheckGrid,NotificationSettingsPanel,ResourceTrendChecklist}`)
- **목적 / UX**: 클러스터별 daily check 회차(점검 회차 선택 드롭다운)를 고르면, 그 회차의 AI 요약/원격조치 제안, deep-check 항목별 결과 그리드, 이전 회차와의 diff, 최근 7일 트렌드 차트를 한 화면에서 확인한다. 상단 버튼으로 기본 헬스체크와 등록된 심층 점검 정의 실행을 각각 트리거할 수 있다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + 단일 선택(`allowAll` 없음), URL 파라미터로 클러스터 지정, 없으면 첫 클러스터로 자동 리다이렉트.
  - 헤더 — "기본 점검 실행"/"심층 점검 실행" 버튼(**[2026-09-15, D-062]** 이전엔 "Daily Check 실행"/"Deep Check 실행"으로 구현 용어가 그대로 버튼 문구였다), "체크 정의"(→`/daily-check/settings`) 링크.
  - MacCard "점검 회차 선택" — 최근 20개 로그 드롭다운(상태 이모지 마커 + 스케줄 타입 한글 라벨).
  - `ResourceTrendChecklist` — 리소스 추세 체크리스트(클러스터 단위, 별도 hook).
  - 로그 미선택 시 안내 카드, 선택 시 `AiSummaryCard` / `DeepCheckGrid` / `DiffPanel` / `TrendChart` / `NotificationSettingsPanel` 순서로 렌더.
- **Frontend**: `useClusters`, `useLatestDailyCheckLog(clusterId)`(404 시 null), `useDeepCheckReview(dailyCheckLogId)`, `useDailyCheckTrend(clusterId, 7)`, `useRunDeepCheckNow()`, `useRunDailyCheckNow()`(성공 시 daily/deep 캐시 동시 무효화), `useDailyCheckLogs(clusterId, 20)`. URL `?log=` 쿼리 파라미터로 회차 선택 상태 관리. api.ts: `dailyCheckApi.latestLog/listLogs/runNow`, `deepCheckApi.review/trend/runNow`.
- **Backend**: `GET /api/v1/daily-check/results/{cluster_id}/latest`, `GET /api/v1/daily-check/results/{cluster_id}`, `POST /api/v1/daily-check/run/{cluster_id}` — `backend/app/routers/core_bundle_router.py`. `GET /api/v1/deep-check/review/{daily_check_log_id}`, `GET /api/v1/deep-check/trend/{cluster_id}`, `POST /api/v1/deep-check/run/{cluster_id}` — `backend/app/routers/check_results_router.py` (`DeepCheckService`, `ReviewService`). 모델: `DailyCheckLog`(`core_bundle_snapshot.py`), `DeepCheckResult`(`check_definitions.py`, `ai_summary`/`ai_diff`/`ai_trend` 필드는 `DailyCheckLog` 레벨).
- **핵심 기능**:
  - 회차(daily_check_log) 단위로 AI 요약(`ai_summary`)·원격조치(`ai_remediation`)·이전 회차 대비 diff(`ai_diff`) 노출.
  - Deep Check 실행은 최신 daily 회차에 결과를 묶어(`daily_check_log_id`) 저장 — Daily Check 실행(기본 헬스체크)과는 별개 파이프라인.
  - 회차 선택 드롭다운에서 상태 마커(🟢/🟡/🔴/⚪)와 스케줄 타입(아침/점심/저녁/수동) 함께 표시.
  - 7일 트렌드 차트(`GET /deep-check/trend/{cluster_id}`).
  - 알림 채널 설정 패널(`NotificationSettingsPanel`)을 리뷰 화면에도 노출.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 점검 히트맵 (`/check-heatmap`)

- **파일**: `frontend/src/pages/CheckHeatmapPage.tsx` (+ `components/check-heatmap/{CheckHeatmapGrid,CheckHeatmapSettingsPane,heatmapModel}`, `stores/checkHeatmapStore.ts`)
- **목적 / UX**: 점검 매트릭스와 같은 결과를 **클러스터(X) × 점검 항목(Y)** 정사각형 셀 히트맵으로 한눈에 본다. 데스크톱 전용(마우스·Ctrl+휠 조작).
- **UI 구성**:
  - `PageHeader` — 제목·마지막 점검 시각(그리드 셀 `checkedAt` 최댓값)·「설정」 버튼. 그 아래 `MacCard` 하나에 히트맵.
  - 히트맵 — 열 머리글(클러스터명 세로, → `/clusters/:id`) / 영역(category) 그룹 제목 줄 / 행(항목명 → `/checks/:itemId` + 단위 또는 「상태」) / 오른쪽 끝 「이상」 건수. 비활성 항목은 뺀다. 머리글·항목명 열은 sticky.
  - 셀 색 — 정상(초록)·경고(주황, 지표형)·위험(빨강, 지표형)·비정상(빨강+빗금, 상태형 = 단위·값 없는 항목)·판정 보류(muted+점선 테두리, 수동 입력 `pending`)·결과 없음(muted). 기본은 테마 상태 토큰 `--status-*`.
  - 최근 실행 표식 — 표시 값보다 새로운 실행이 실패/건너뜀이면 셀 오른쪽 위에 점(결과 색은 유지, 툴팁에 「최근 실행 실패 — 표시 값은 이전 결과」). 판정은 점검 매트릭스와 같다(`heatmapModel.lastRunProblem`). 「이상」 건수 = 경고·위험·비정상 + 최근 실행 실패.
  - 60초 자동 갱신이 실패하면 카드 위에 「새로고침 실패 — 표시 중인 결과는 … 기준」 한 줄을 띄운다(캐시된 히트맵은 그대로).
  - 셀 크기(항상 정사각형) — 기본은 가로·세로 모두 스크롤 없이 한 화면에 들어오는 가장 큰 크기(창 크기 변경 시 재계산). 셀 범위를 드래그하면 그 범위가 꽉 차게 확대(최대 120px)·그 위치로 스크롤, 더블클릭 = 기본 크기, Ctrl(⌘)+휠 = 확대/축소(축소 하한 = 기본 크기). 셀 크기·행 높이·색은 컨테이너 CSS 변수(`--hm-*`)로만 바꾼다(인라인 style 없음).
  - 셀 hover = 툴팁(클러스터·항목·값·메시지·판정·마지막 점검 상대시각) + 같은 행·열 강조, 클릭 = 점검 매트릭스와 같은 `CheckMatrixCellDetailModal`(더블클릭과 겹치지 않게 250ms 늦게 연다).
  - 「설정」 = 우측 `SidePane` — 상태 색 4종 color picker(개인·이 브라우저 localStorage `pep:checkHeatmapColors`, 「기본값 복원」) + 지표형 항목 목록(임계치는 점검 정의에 저장되므로 `/checks/:itemId` 로 이동해 편집).
- **Frontend**: `useCheckMatrixGrid()`(점검 매트릭스와 같은 쿼리키 — 캐시 공유, 60초 갱신), `useCheckHeatmapStore`.
- **Backend**: 새 API 없음 — `GET /api/v1/check-matrix/grid`(`check_matrix.py`) 재사용.
- **요청사항 (수정 요청)**:

### Deep Check 정의 관리 (`/daily-check/settings`) — admin 전용

- **파일**: `frontend/src/pages/DeepCheckSettings.tsx` (+ `components/daily-check/{DeepCheckDefinitionForm,DeepCheckDefinitionList,DeepCheckRunHistory,NotificationSettingsPanel}`)
- **목적 / UX**: 인증서 만료, OS 파라미터, 스토리지/네트워크 등 deep-check 항목의 "정의"(check_type, 임계값, cron, params)를 admin 이 CRUD 하는 화면. 클러스터별 전용 정의와 전체 클러스터 공용(글로벌, `cluster_id=NULL`) 정의를 함께 관리하고, **커스텀 체커 3종(`custom_http`/`custom_kubectl`/`custom_promql`)으로 코드 없이 새 점검을 직접 만들 수 있다**. 정의별 실행 이력(개별 로그)도 이 화면에서 확인한다. 라우트는 `RequireAdmin` 가드로 보호.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + `allowAll`(`allLabel="글로벌 + 전체"`) + 단일 선택. 선택된 클러스터로 정의 목록을 필터링(글로벌 정의는 항상 포함). 글로벌 정의의 "즉시 실행" 대상 클러스터로도 사용.
  - 검색 입력 + 카테고리 필터 칩(전체/K8s/OS/스토리지/네트워크/앱 — check-types 의 `category` 기준).
  - 헤더 "정의 추가" 토글 버튼 → MacCard "새 정의"(`DeepCheckDefinitionForm`). Check Type 셀렉트는 "커스텀 (UI 에서 직접 정의)" / "내장 체커" optgroup 으로 구분(`seed_default` 플래그).
  - 행 편집 버튼 → MacCard "편집 — {name}"(같은 폼 재사용, `initial` prop). 폼은 boolean 체크박스 / list 줄바꿈 textarea / 라벨 `(a|b)` 패턴 자동 select / cron 프리셋 + 직접 입력을 지원하고, **"미리 실행"**(저장 전 폼 값 그대로 ad-hoc 실행)과 "Test now"(저장된 값 실행) 버튼이 있다. 결과는 `ExecutionStepsTimeline` + 상세 JSON 으로 표시. "활성" 옆에 **"클러스터 종합 상태에 반영"** 토글(`affectsClusterStatus`, 기본 꺼짐) — 켜면 이 정의의 최신 결과가 클러스터 카드/대시보드 종합 상태 판정에 들어간다(`/clusters/:id` 섹션 참고).
  - `DeepCheckDefinitionList` — sortOrder → name 순 정렬. 행마다 최근 실행 상태 dot(`with_status` 요약)·최근 실행 시각/소요·즉시 실행(이력 기록)·실행 이력·복제·편집·삭제·활성 토글 버튼.
  - `DeepCheckRunHistory` — 실행 이력 버튼으로 여는 MacCard 패널: 상태 필터 칩 + 페이지네이션 목록(상태/시각/클러스터/메시지/소요), 행 펼치면 step 타임라인(`details._steps`)과 상세 JSON. "지금 실행" 버튼 포함.
  - `NotificationSettingsPanel` 하단 배치.
- **Frontend**: `useClusters`, `useCheckTypes`, `useDeepCheckDefinitions(clusterId, includeGlobal, withStatus=true)`, `useCreateDefinition`/`useUpdateDefinition`/`useDeleteDefinition`/`useDuplicateDefinition`/`useRunDefinition`/`useTestDefinition`/`usePreviewCheck`, `useDefinitionResults(definitionId)`. 로컬 state: `selectedClusterId`, `editing`, `adding`, `historyOf`, `search`, `category`. api.ts: `deepCheckDefinitionsApi.list(withStatus)/create/update/remove/duplicate/test/run/preview/results` — 쿼리 파라미터는 수동 snake_case, thresholds/params 는 응답 camelize 를 폼에서 필드명(snake)으로 재정규화.
- **Backend**: `backend/app/routers/check_definitions_router.py` — `GET/POST /api/v1/deep-check/definitions`(`with_status` 시 정의별 최신 결과 요약 포함), `PUT/DELETE /definitions/{id}`(admin, 삭제 시 이력은 `definition_id=NULL` 로 보존), `POST /definitions/{id}/duplicate`(admin, 비활성 복제), `POST /definitions/{id}/test`(operator, 무기록), `POST /definitions/{id}/run`(operator, `DeepCheckResult` 영속), `GET /definitions/{id}/results`(이력 페이지네이션 + status 필터), `POST /definitions/preview`(operator, 저장 전 ad-hoc), `GET /check-types`. `check_type` 은 `app/services/registered_checks/REGISTRY` 화이트리스트 검증, `schedule_cron` 은 `validate_cron_min_interval`(5분 미만 거부). 모델: `DeepCheckDefinition`(+`last_run_at`), `DeepCheckResult`.
- **핵심 기능**:
  - `cluster_id=None` 정의는 모든 클러스터에 적용되는 글로벌 정의로 취급.
  - **커스텀 점검 생성**: `custom_http`(URL/host:port 프로브 — 기대 status/본문 정규식/지연 임계), `custom_kubectl`(읽기전용 verb 화이트리스트 kubectl + lines/number/regex_count 파싱, gte/lte 임계), `custom_promql`(instant 쿼리 + max/min/sum/avg/count 집계). `seed_default=False` 라 자동 시드/체크매트릭스에서 제외되고 admin 이 인스턴스를 직접 만든다.
  - **정의별 개별 로그**: 모든 실행(자동/수동)이 `DeepCheckResult` 로 남고 `details._steps` 에 단계별 로그 저장 → 실행 이력 패널에서 회차별 확인.
  - **`schedule_cron` 배선됨**: 값을 주면 매분 check-matrix 디스패처가 이 정의만 due 평가해 자동 실행(글로벌 정의는 전 클러스터). 비우면 기존처럼 홈 "플랫폼 현황" 매트릭스의 `CheckMatrixSchedule` cron 만 적용(내장 체커의 기본 경로). 둘 다 최소 5분 간격.
  - `sort_order` 로 UI 표시 순서 제어.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-09-08, D-063·D-064·D-065]** 이 화면을 `/checks/:itemId` 항목 상세로 흡수: 탭을 라이프사이클(정의·테스트·적용·실행방식·로그·히스토리) 순으로 재구성, 클러스터별 오버라이드 표(글로벌 값 vs 클러스터 값)를 추가하고 편집 시 클러스터 전용 정의를 copy-on-write 로 자동 생성(요청 당시엔 클러스터 전용 정의가 없으면 글로벌 정의를 직접 수정했다 — 이후 셀 상세 "실행 방식" 탭의 자동 사본과 `/checks/:itemId` 의 "전용으로 분리"·"글로벌로 복귀"로 반영 완료. 이 화면은 전 항목 검색·일괄 관리용으로 유지). "미리 실행" 버튼을 매트릭스 항목 등록 마법사의 테스트 단계로도 재사용. 설계안: [점검 체계 통합 설계안](https://claude.ai/code/artifact/9d204e4a-c106-48e8-91b8-4d0b37ebc250) §1·§3·§8

### 파드 병목 진단 (`/pod-bottleneck`)

> **허브로 통합(2026-10-23, D-240 3단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/bottleneck`(진단 카테고리)의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(`?cluster=` 는 경로로, `?ns=&src=&dst=&svc=` prefill 은 보존). 허브 안에서는 허브가 고른 클러스터로만 실행·목록을 보인다("전체 클러스터" 목록은 아일랜드 패널 임베드에서만).

- **파일**: `frontend/src/pages/PodBottleneckPage.tsx` (+ `components/common/{NamespaceSingleSelect,PodSingleSelect}`)
- **목적 / UX**: 두 pod 사이의 네트워크 병목을 4개 축(TCP 상태/TCP 성능/DNS 지연/K8s endpoints)으로 진단하는 폼과 최근 진단 이력 목록을 제공한다. `PacketFlowPage` 등 다른 화면에서 `?cluster=&ns=&src=&dst=&svc=` 쿼리로 넘어와 폼을 prefill 할 수 있다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + `allowAll`(`allLabel="전체 클러스터"`) + 단일 선택.
  - MacCard "진단 폼" — Namespace/출발 파드/도착 파드 (`NamespaceSingleSelect`/`PodSingleSelect`) + Dest Service(옵션, endpoints probe용) + "지금 진단" 버튼.
  - MacCard "최근 진단 결과" — `overallStatus` 별 좌측 색상 바 + namespace/src→dst pod + 시각 + 소요시간(ms) 리스트, 행 클릭 시 상세 페이지 이동.
- **Frontend**: `useClusters`, `useBottleneckRunsPaged({clusterId})`(offset 페이지 무한 조회 — "더 보기"), `useRunBottleneckAnalysis()`(mutation, 성공 시 `['bottleneckRuns']` 무효화). 로컬 state: `selectedClusterId`/`namespace`/`sourcePod`/`destPod`/`destService`/`submitError`(URL prefill 은 초기 state 로만 — 클러스터 변경 시 namespace·pod 선택 초기화). api.ts: `podBottleneckApi.listRuns`, `podBottleneckApi.runAnalysis`.
- **Backend**: `GET /api/v1/pod-bottleneck/runs`, `POST /api/v1/pod-bottleneck/run` — `backend/app/routers/bottleneck.py`. `POST /run` 은 `require_operator` 권한 필요, `app/services/bottleneck_probes.py`(`BOTTLENECK_PROBE_REGISTRY`)의 4개 probe 를 `asyncio.gather` 로 병렬 실행 후 `worst_status()` 로 종합 상태 산출, `audit_logger.record` 로 감사 로그 기록. 모델: `BottleneckRun`(`backend/app/models/bottleneck_run.py`, `probes` JSONB 1컬럼에 4 probe 결과 통합 저장).
- **핵심 기능**:
  - "지금 진단"은 SSE(`POST /pod-bottleneck/run/stream`)로 probe 가 끝나는 순서대로 단계 칩·상세 로그를 `RunLogPanel` 에 실시간 표시한다(D-089). "로그 보기"(화면별 기억)를 켜 두면 완료 후 "결과 상세 보기" 버튼으로 이동하고, 꺼 두면 예전처럼 완료 즉시 `/pod-bottleneck/:id` 로 이동한다.
  - namespace 변경 시 source/dest pod 선택 초기화(선택 일관성 보장). 클러스터를 바꾸면 namespace·pod 까지 초기화(D-094).
  - 진단 이력은 50건씩 "더 보기"로 이어 받고(`n / 총건` 표시), "전체 클러스터" 보기에서는 행마다 클러스터명 배지를 붙인다(D-094).
  - 다른 화면(PacketFlowPage)에서 cross-link 로 폼 prefill.
  - `overallStatus`(healthy/warning/critical/pending) 별 시각 구분(border+text 색상 맵).
  - 진단 이력은 `cluster_id`(선택 시) 필터, `namespace`+`source_pod`+`dest_pod` 페어 단위 인덱스로 조회 가능(백엔드).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 파드 병목 진단 상세 (`/pod-bottleneck/:id`)

> **허브로 통합(2026-10-23, D-240 3단계)**: 단독 화면 유지(실행 1건 상세). "목록"·삭제 후 이동은 그 실행 클러스터의 허브 병목 뷰(`/manager/clusters/:clusterId/bottleneck`)로 돌아간다.

- **파일**: `frontend/src/pages/PodBottleneckDetailPage.tsx` (+ `components/pod-bottleneck/ProbeResultCard`, `components/common/ConfirmDialog`)
- **목적 / UX**: 특정 진단 run 1건의 4개 probe(`tcp_state`/`tcp_perf`/`dns_latency`/`endpoints`) 결과를 카드 그리드로 상세히 보여주고, 필요 시 해당 진단 결과를 삭제할 수 있다.
- **UI 구성**:
  - 별도 `ClusterSidebar` 없음(단일 run 상세 화면) — 상단에 목록으로 돌아가기 링크, `namespace/src→dst(svc)` 제목, 전체 상태 배지, 삭제 버튼.
  - 4-probe 고정 순서(`tcp_state`, `tcp_perf`, `dns_latency`, `endpoints`) grid — 결과 없는 probe 는 "실행되지 않음" 안내 MacCard, 있으면 `ProbeResultCard`(probe별 label/axis/result).
  - 삭제 확인은 `ConfirmDialog`(danger 스타일).
- **Frontend**: `useBottleneckRun(id)`, `useBottleneckProbes()`(probe 메타 카탈로그, 10분 staleTime), `useDeleteBottleneckRun()`(성공 시 `/pod-bottleneck` 로 navigate). 로컬 state: `confirmDelete`. api.ts: `podBottleneckApi.getRun`, `podBottleneckApi.listProbes`, `podBottleneckApi.deleteRun`.
- **Backend**: `GET /api/v1/pod-bottleneck/runs/{run_id}`, `GET /api/v1/pod-bottleneck/probes`, `DELETE /api/v1/pod-bottleneck/runs/{run_id}` — `backend/app/routers/bottleneck.py`. 삭제는 `require_operator` 권한 + `audit_logger.record(action="bottleneck.delete")`. 모델: `BottleneckRun.probes`(JSONB, 각 probe 는 `status`/`message`/`details`/`manual_fallback`/`recommendation` 구조).
- **핵심 기능**:
  - 상단에 비정상 probe 를 심각도 순으로 모은 "원인 후보" 칩 요약(D-099).
  - `probeMetaMap`(probeKey→메타)으로 카탈로그 label/axis 를 실제 결과와 매핑.
  - probe 4축을 항상 고정 순서로 표시(존재하지 않아도 placeholder 카드).
  - 삭제 시 확인 다이얼로그 후 목록으로 리다이렉트.
  - `triggeredByUser`/`durationMs` 등 메타 정보 헤더에 노출.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

## 클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM

### 노드 (`/manager/clusters/:clusterId/nodes`, `/nodes`)

> **[2026-12-02] 신설(KM 패턴 1차).** 노드 정보(K8S 상태·알람·노드 에이전트·DC 위치)를 노드 한 행/한 칸으로 모으고 **유지보수 모드**를 얹었다.
> K8s 허브 ▸ 리소스 ▸ **노드** 뷰이고 `/nodes` 는 허브로 redirect 된다(D-243 방향, `HUB_ABSORBED_PATHS`).
> 목업: [노드 메뉴 목업](https://claude.ai/artifact/MgrSMH4HwSxafWLS8mSnQ2) (A안 표 + B안 랙 지도 — 둘 다 보기 전환으로 구현).
> 설계 근거: `.claude/skills/km-patterns/modules/04-maintenance-mode.md`(구현), `02`·`06`·`07`(다음 단계).

- **파일**: `frontend/src/pages/NodesPage.tsx` (+ `components/node-hub/{NodeTable,NodeRowMenu,NodeRackMap,NodeDetailPanel,MaintenanceDialog,MaintenanceListCard}.tsx`, `nodeHubShared.ts`, `hooks/useNodeHub.ts`)
- **목적 / UX**: 300+ 노드를 한 화면에서 상태별로 거르고(표), 장애가 한 랙·홀에 몰렸는지 보고(랙 지도), 노드를 고르면 판정 근거·알람·에이전트·위치·유지보수를 오른쪽에서 본다.
  노드 작업 전에 **유지보수**를 걸면 그 동안 알림이 멈춘다(상태 판정은 계속). 실행 버튼이 없는 조회·설정 화면 — cordon·drain·SSH·라벨은 기존 화면으로 연결한다.
- **UI 구성**:
  - `ClusterSidebar` `iconOnly`(허브 안에서는 허브 레일) + `PageHeader`(노드 · 「다시 읽기」= K8S 목록 캐시 건너뛰기) + 요약 한 줄(노드 수 · 비정상 · 경고 · 알 수 없음 · 유지보수 중 · cordon · 에이전트 무응답 · K8S 목록 나이 — KPI 타일 없음).
  - K8S 조회 실패 시 경고 한 줄 — DB 가 아는 노드(에이전트 · DC 장비)만 「알 수 없음」으로 보인다. 허브 안에서는 이 띠 대신 허브 헤더 클러스터 문제 배지(`⚠ N`)가 같은 내용을 보여 준다(2026-12-04).
  - 필터: 검색(노드명·IP·역할, `*`·`?`·`[]` 가 있으면 glob) · 역할 `SegTabs`(전체/컨트롤 플레인/워커/GPU, 건수) · 칩(비정상·경고 / 유지보수 중 / cordon / 에이전트 무응답·없음) · 보기 `SegTabs`(표 / 랙 지도 (위치 연결 수/전체)).
  - **표**: 노드(IP) · 역할 · 상태(정상은 중립 배지, 유지보수·cordon 표시) · 판정 근거 · 알람(critical/warning) · 에이전트 보고(무응답·늦음은 경고색) · kubelet · 위치 · `⋯`(`NodeRowMenu` — 노드 인스펙터 · SSH · 노드 라벨 · 유지보수 시작 · cordon · drain, 메뉴는 표 스크롤에 잘리지 않게 화면 고정 위치). 노드 이름 → 상세 패널.
  - **랙 지도**: DC 사이트·홀 → 랙(이름 순) → U(위가 높은 U). 칸 색 = 상태(정상은 중립), 파란 테두리 = 유지보수, 점선 = 알 수 없음, 점 = cordon. 랙 이름은 가장 나쁜 상태 색. 위치 미연결 노드는 아래에 따로 + DC 인벤토리 링크.
  - **상세 패널**(`MacCard` 「선택한 노드」): 상태 배지 · 판정 근거 · 역할 · IP · kubelet · CPU/메모리(사용/용량) · 조건 · 테인트 수 · 위치 · 에이전트(+OS 파라미터 위반·불일치 수) · 열린 알람(→ `/alerts?cluster=&q=노드`) · 진행 중 유지보수(종료) · 「유지보수 시작…」(이 노드로 채움) · SSH / 라벨 / cordon·drain(K8s 상세 관리) 링크.
  - **유지보수** 카드: 진행 중 · 예정 · 최근 7일 종료 표(상태 · 대상 · 사유 · 기간 · 효과 · 등록/종료자 · 종료 버튼) + 「유지보수 시작…」.
  - **유지보수 시작** 대화상자(`components/ui/dialog`): 범위(노드 / 클러스터 전체) · 대상 glob(쉼표, 일치 노드 미리보기) · 종료 시각(`datetime-local`, 필수, 최대 기간 초과·과거 즉시 경고) · 사유(필수) · 효과(알림 억제 · 일괄 작업 기본 제외).
  - 권한: 시작·종료 버튼은 viewer 에게 숨기지 않고 `useCanOperate` + `withHint` 로 비활성. 종료는 `ConfirmDialog`.
- **URL 상태**: `?view=`(table|rack) · `role` · `q` · `flags`(쉼표) · `node`(선택 노드). 새로고침·공유에서 유지.
- **Frontend**: `useNodeOverview`(30초 refetch, `keepPreviousData`) · `useRefreshNodeOverview`(`?refresh=true` 결과를 같은 캐시 키에) · `useMaintenanceWindows`(60초) · `useStartMaintenance` · `useEndMaintenance`(둘 다 overview·목록 무효화). api.ts `nodeHubApi`.
- **Backend**: `GET /api/v1/clusters/{id}/node-overview`(`routers/node_hub.py` → `services/node_hub.py` — K8S 노드 목록은 `k8s_resources` 목록 캐시 공유 · `NodeParamAgent` 상태(`node_param_watch` 설정의 무응답 기준) · firing `AlertEvent` 를 라벨 키(`node`·`kubernetes_node`·`nodename`·`hostname`·`instance`(포트 제거))와 `resource` 로 노드에 연결 · `DcDevice.k8s_node_name` → 랙·열·홀·사이트 · 활성 유지보수 창). 상태 판정: NotReady·critical 알람 = 비정상, *Pressure·warning 알람·에이전트 무응답 = 경고, K8S 상태 없음 = 알 수 없음.
  `GET|POST /clusters/{id}/maintenance`, `POST /clusters/{id}/maintenance/{wid}/end`(operator + 클러스터 operate — `_cluster_scoped`, 감사 `maintenance.start`·`maintenance.end`). 모델 `maintenance_windows`. 설정 AppSetting `maintenance.settings`(`max_hours`, 기본 72).
  알림 억제: `alert_router.apply_notification` 이 `services/maintenance.suppressing_window` 로 판정해 `skipped_maintenance` 반환 + `suppressed_count` 증가(알람 행은 그대로 저장).
- **핵심 기능**:
  - 흩어진 노드 정보를 노드 한 행 / 한 칸으로 집계, 외부(K8S) 실패에도 화면 유지(fail-safe)
  - 유지보수 모드 — 판정은 계속, 알림만 억제. 종료 시각 필수, 일찍 끝내기 가능, 감사 로그
- **다음 단계(미구현)**: 일괄 작업 화면이 `exclude_bulk` 를 읽어 대상 기본 제외(`/bulk-exec`·서비스 구성 적용) · 알람 인박스 「유지보수 중 억제」 배지 · 재시작 필요(설정 파일 수정 시각 vs 프로세스 시작 시각) · 실행 순서 그래프 일괄 재시작 · 자동 복구 예산.
- **요청사항 (수정 요청)**:
  - _(기본 보기(표/랙 지도), 기존 노드 메뉴(라벨·이미지·SSH·일괄 실행)를 이 화면 탭으로 흡수할지 여부를 여기에 적어주세요)_

### K8S 노드 라벨 (`/node-labels`)

> **허브 뷰로(2026-11-23, D-243)**: `/node-labels` 는 허브 구성 ▸ 노드 라벨 뷰로 redirect 된다. "전체 클러스터" 모드는 그 뷰 툴바의 범위 토글(「이 클러스터 / 전체 클러스터 N」, `?scope=all`)로 옮겼다. 아래 단독 화면 설명(`ClusterSidebar allowAll`)은 아일랜드 패널 렌더에만 해당한다.

> **허브로 통합(2026-10-23, D-240 2단계)**: K8s 클러스터 허브 `/manager/clusters/:clusterId/node-labels`(구성 카테고리)에도 같은 화면이 뷰로 들어 있다 — 허브에서는 고른 클러스터 하나만 보인다. 이 단독 화면은 redirect 하지 않고 "전체 클러스터" 모드(여러 클러스터의 노드를 한 표로)를 위해 그대로 둔다.

- **파일**: `frontend/src/pages/NodeLabelsPage.tsx` (+ `components/node-labels/NodeLabelEditorModal.tsx`, `NodeLabelsTable.tsx`, `nodeLabelsShared.ts`, `components/common/ExportMenu`)
- **목적 / UX**: 클러스터(또는 전체 클러스터)의 모든 노드에 붙은 K8s 라벨을 노드 기준 / 레이블 기준 두 뷰로 조회하고, 특정 노드를 골라 라벨을 추가·삭제(patch)한다. 여러 클러스터를 한 화면에서 취합해 라벨 표준화 여부를 점검하는 용도.
- **UI 구성**:
  - `ClusterSidebar` — `allowAll` + `allLabel="전체 클러스터"` + `iconOnly` (단일 선택 + 전체 옵션 패턴)
  - 검색창(클러스터/노드명/라벨 key·value), 노드 기준 ↔ 레이블 기준 뷰 토글
  - 우측 툴바: 화면 캡처(`ExportMenu`), CSV 내보내기, 수동 새로고침, 자동새로고침(60초) on/off
  - 일부 클러스터 조회 실패 시 경고 배너(부분 실패 허용) + 노드 라벨 편집 모달(`NodeLabelEditorModal`)
- **Frontend**: `useClusters()` (클러스터 목록), `useClustersNodes(targetClusters, {autoRefresh})` — 클러스터별 독립 `useQueries`로 병렬 조회 후 취합(부분 실패 허용, `keepPreviousData`), `usePatchNodeLabels()` mutation. 로컬 state: `selectedClusterId`(undefined=미선택→첫 클러스터, null=전체), `viewMode`, `searchQuery`, `autoRefresh`. 호출 함수: `nodeLabelsApi.getNodes`, `nodeLabelsApi.patchNodeLabels`.
- **Backend**: `GET /api/v1/clusters/{cluster_id}/nodes` (raw kubectl/K8s SDK 노드 목록+라벨), `PATCH /api/v1/clusters/{cluster_id}/nodes/{node_name}/labels` (add/remove 라벨) — `backend/app/routers/node_labels.py`, 서비스는 `app/services/k8s_node_label_service.py`(`NodeLabelService`, `map_k8s_error`), `kubernetes` Python SDK 직접 사용. DB 모델 관여 없음(순수 K8s API 프록시).
- **핵심 기능**:
  - 다중 클러스터 병렬 취합 + 부분 실패 시 나머지 표시
  - 노드 기준 / 레이블 기준(태그별로 노드 그룹핑) 뷰 전환
  - 라벨 add/remove patch (`NodeLabelEditorModal`)
  - 현재 뷰·검색 결과 CSV 내보내기, 화면 캡처 내보내기
  - 60초 자동 새로고침 토글
- **권한·감사(2026-10-20, D-155)**: 라벨 변경 `PATCH /clusters/{id}/nodes/{node}/labels` 는 operator 이상(viewer 403) + 감사 `node.labels.patch`(노드·추가·삭제 키, 실패 사유). 편집 버튼은 행 단위 `useCanOperate(clusterId)`, 적용 전 `ConfirmDialog` danger(`+키=값`/`-키`), 실행 로그(`useLogPref('node-labels')`). 클러스터·노드 조회 실패는 `ErrorState`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### K8S 접근 권한 (`/k8s-rbac`)

> **허브로 통합(2026-10-23, D-240 2단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/rbac` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(`?cluster=` 는 경로로 옮기고 `?tab=` 등은 보존). 허브 안에서는 허브가 고른 클러스터를 쓰고(`useK8sHub`), 레일·h1·`PageShell` 은 허브가 그린다.

- **파일**: `frontend/src/pages/K8sRbacPage.tsx` (+ `components/k8s-rbac/ProvisionWizard.tsx`, `ProvisionConsole.tsx`, `RuleEditor.tsx`, `ServiceAccountPanel.tsx`, `RolePanel.tsx`, `BindingPanel.tsx`, `AccessReviewPanel.tsx`, `CredentialResult.tsx`, `IssuedCredentialCard.tsx`, `GrantRiskDialog.tsx`, `PresetList.tsx`, `RbacTags.tsx`, `rbacShared.ts`, 스토어 `stores/rbacCredentialStore.ts`)
- **목적 / UX**: 개발자가 **자기 LOCAL 의 kubectl 로** 클러스터에 붙어 배포하고 로그를 보는 데 필요한 ServiceAccount · (Cluster)Role · Binding · kubeconfig 한 세트를 화면에서 만들고 편집·회수한다. 배포는 보통 자기 네임스페이스 기준이지만 다른 네임스페이스도 권한이 필요할 수 있어, 발급 마법사가 주 네임스페이스 + 추가 네임스페이스를 함께 받아 한 번에 붙인다.
- **UI 구성**:
  - 허브 안에서는 제목 대신 `네임스페이스 N개` + 설명서 링크 한 줄만 둔다(단독 화면일 때만 `ClusterSidebar` `iconOnly` + `PageHeader`). 현재 탭·필터·"시스템 포함"(`?sys=1`)은 주소에 남는다
  - 네임스페이스·롤·ServiceAccount 선택은 검색 가능한 `SearchableSelect`
  - 권한 프리셋은 한 줄 목록(`PresetList`, 라디오 그룹): 이름·요약·범위(네임스페이스/클러스터 전체)·위험(보통·높음만 표시). 고른 행만 펼쳐 원본 프리셋 규칙의 쓰기/읽기/진입 대상을 보여 준다
  - **"로그 보기"** 스위치(`SwitchToggle`)는 실행 로그 카드(`ProvisionConsole`) 우상단 `actions` 슬롯에 둔다(실행 전·중·후 같은 자리) — 실행 로그는 항상 수집하고 펼침 여부만 사용자가 정한다. 나머지 탭의 쓰기 동작은 각 패널의 표준 실행 로그를 쓴다.
  - 탭 5개: **권한 발급**(마법사) / **ServiceAccount** / **롤** / **바인딩** / **권한 점검** — 마법사·롤 편집은 탭을 옮겨도 마운트를 유지해 입력이 남는다
  - 탭 위 **발급된 kubeconfig** 카드(`IssuedCredentialCard`) — 마법사 발급·SA 재발급 공용. 값은 메모리 스토어(`rbacCredentialStore`)에 있어 탭·허브 뷰·클러스터를 옮겨도 닫기 전까지 남고, 토큰은 기본으로 가려(끝 4자, "토큰 보기") 보인다(복사·저장은 원문). 카드가 떠 있는 동안 새로고침·창 닫기는 브라우저 이탈 확인
  - 권한 발급 탭은 좌(컨트롤) / 우(결과) 2열 — 좌측은 프리셋 → 대상 → 권한 규칙 + 접힌 **고급 설정**(바인딩 방식·토큰 유효기간(만료 없음 포함 단일 select)·kubeconfig/검증 스위치) 이고, 하단 sticky 바가 범위·동작(읽기/쓰기)·토큰 만료·만들 오브젝트·확인 필요 건수를 입력과 함께 실시간(`aria-live`)으로 보여준다. 실행은 `권한 발급 실행`(위험 사유가 있으면 이름 재입력 확인) + 보조 `모의 실행` 버튼. 우측은 단계 칩 + 실시간 로그 + 발급 결과 카드(권한 점검·회수 바로가기: `?tab=review&reviewSa=ns/name`, `?tab=sa&saQ=&saNs=`)
  - 위험 발급 확인(`GrantRiskDialog`)은 **적용 클러스터를 보여주고 `클러스터/이름` 전체를 재입력**받는다(마법사·바인딩 생성·롤 저장 공용). 하단 바에도 클러스터명을 표시. 권한 규칙 카드는 접어 두고(`규칙 N개 · 쓰기 포함` 요약), 토큰 유효기간에 4시간 옵션, 막힌 사유는 전부 나열, Ctrl/⌘+Enter 로 발급. 프리셋·바인딩 방식은 화살표 키로 이동하는 라디오 그룹.
  - ServiceAccount 탭은 행을 펼치면 바인딩 → 롤 규칙 요약(쓰기 동사 강조)과 "권한 점검" 바로가기를 같은 자리에서 보여준다(롤을 목록에서 못 찾으면 이유를 알림).
- **Frontend**: `useRbacPresets` / `useRbacNamespaces` / `useRbacServiceAccounts` / `useRbacRoles` / `useRbacClusterRoles` / `useRbacBindings` (TanStack Query), `useCreateServiceAccount` · `useDeleteServiceAccount` · `useUpsertRole` · `useDeleteRole` · `useDeleteBinding` · `useAccessReview` · `useIssueKubeconfig` (mutation), 그리고 실행 전용 `useProvisionStream` — SSE 를 fetch+reader 로 소비해 `logs` / `steps` / `result` 로 풀어준다(`hooks/useK8sRbac.ts`). 호출 레이어는 `k8sRbacApi` · `k8sRbacStreamUrl`(`services/api.ts`). 쓰기 버튼은 `useCanOperate(clusterId)` 로 viewer·테넌트 비멤버에게 `disabled` + 사유를 붙인다.
- **Backend**: `backend/app/routers/k8s_rbac.py` — `/api/v1/clusters/{cluster_id}/rbac/*`. 조회(`GET presets|namespaces|service-accounts|roles|cluster-roles|bindings`)는 인증만, 쓰기(`POST service-accounts`, `PUT roles/{ns}/{name}`, `PUT cluster-roles/{name}`, `DELETE …`, `POST kubeconfig`, `POST provision`, `POST provision/stream`)는 `require_operator` + 감사 로그. 서비스는 `services/k8s_rbac_service.py`(`RbacService` — 클러스터별 격리 `Configuration`, TokenRequest·장기 Secret 토큰, kubeconfig 조립, SubjectAccessReview, 단계별 로그를 yield 하는 `provision()`)와 `services/k8s_rbac_presets.py`(프리셋·바인딩 방식 카탈로그). DB 모델 관여 없음(순수 K8s API 프록시 + 감사 로그).
- **핵심 기능**:
  - 액세스 일괄 발급 — SA + 권한 + 바인딩 + kubeconfig 를 한 번에, SSE 로 단계별 실시간 로그
  - 다중 네임스페이스 — 기본은 ClusterRole 1개 + 네임스페이스별 RoleBinding(정의가 갈라지지 않는다), 필요 시 Role per NS / ClusterRoleBinding 전역
  - 권한 프리셋 5종(배포+로그 / 조회 전용 / 디버깅 / NS 관리자 / 클러스터 조회)을 편집 가능한 규칙 표로 펼침 (UI-First)
  - 발급 직후 SubjectAccessReview 로 "정말 배포·로그 조회가 되는지" 를 API 서버에 직접 확인
  - 넓은 권한 확인(`GrantRiskDialog`) — ClusterRoleBinding·와일드카드·Secret 조회·Pod exec/attach/port-forward·권한 상승(impersonate/escalate/bind, 롤·바인딩 쓰기)·만료 없는 토큰·위험도 높음 프리셋이면 사유와 영향 범위를 보여주고 이름 재입력으로 확인(`grantRiskReasons`). **발급 마법사·바인딩 생성·롤 저장(새로 생기는 위험만, 규칙 비교 `ruleDiff`)·kubeconfig 재발급(만료 없는 토큰)** 이 같은 판정을 쓴다. 모의 실행은 예외
  - 권한 회수 — 이 SA 에만 묶인 바인딩 → PEP 가 만든(다른 바인딩이 안 쓰는) 롤 → SA 를 한 번에 삭제, 공유 바인딩은 남김(`buildRevokePlan`)
  - 기존 SA 의 kubeconfig 재발급(토큰 방식·유효기간 선택, 결과 카드는 마법사와 공용 `CredentialResult`, 탭 이동에도 유지), Role/ClusterRole 규칙 편집(영향 받는 바인딩 수 표시), 바인딩 삭제
  - 가드레일 — `system:*` / `cluster-admin`·`admin`·`edit`·`view` / 네임스페이스 `default` SA 는 조회 전용
- **URL 상태(D-029)**: `?cluster=` · `tab` · SA 탭 `saQ`·`saNs`·`saPep` · 롤 탭 `roleQ`·`role`(선택한 롤) · 권한 점검 `reviewSa`. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### NS 마이그레이션 (`/ns-migration`)

- **파일**: `frontend/src/pages/NsMigrationPage.tsx` (+ `components/ns-migration/NsMigrationRunPanel.tsx`, `RuleEditor.tsx`)
- **목적 / UX**: 개발 클러스터의 네임스페이스 리소스를 운영 클러스터로 옮긴다. 손으로 `kubectl get -o yaml` → 정리 → apply 하던 일을 소스·타깃 선택 → 종류 선택 → 치환 규칙 → 미리보기(diff·서버 dry-run) → 적용(또는 YAML 다운로드) 한 화면으로 묶는다.
- **UI 구성**:
  - 두 클러스터를 고르는 화면이라 `ClusterSidebar` 대신 좌측 "소스 → 타깃" 카드(DESIGN_SYSTEM §12.5 예외), `PageShell density="console" sidebar={false}`
  - 좌(컨트롤): 프로필(불러오기·저장·삭제) / 소스 → 타깃(클러스터·NS, 타깃 NS 기본 = 소스) / 리소스 종류(기본·워크로드 체크, Secret 별도 + 안내, nodePort 유지·force 옵션) / 치환 규칙 편집기 / 버튼 **미리보기 · YAML 다운로드 · 운영 적용**
  - 우(결과): 실행 결과 카드 — 상태·단계 타임라인·요약(생성/갱신/동일/실패/제외), **"로그 보기"** 토글(`useLogPref('ns-migration')`)로 실시간 로그, 리소스 표(행 펼침 → 치환 내역·diff·실패 사유) / 실행 이력 목록
  - 운영 적용은 `ConfirmDialog`(danger) 에서 타깃 클러스터 이름을 입력해야 진행
- **Frontend**: `useNsMigKinds` · `useNsMigNamespaces` · `useNsMigRuns` · `useNsMigRun`(활성 시 1.5초 폴링) · `useNsMigProfiles` · `useNsMigMutations`(`hooks/useNsMigration.ts`), 호출 레이어 `nsMigrationApi`(`services/api.ts`). 쓰기 버튼은 `useCanOperate(targetId)` 로 viewer·타깃 operate 권한 없음에 `disabled` + 사유.
- **Backend**: `backend/app/routers/ns_migration.py` — `/api/v1/ns-migration/*`. `GET kinds`, `GET clusters/{cluster_id}/namespaces`(fail-safe), `POST export`(YAML 번들), `POST runs`(plan|apply → Celery `run_ns_migration`), `GET runs`, `GET runs/{id}`, 프로필 CRUD `profiles`. 쓰기는 `require_operator` + 소스 read · 타깃 operate 테넌트 권한 직접 검사 + 감사(`k8s.ns_migration.export|apply`). 서비스 `services/ns_migration/transform.py`(정리·치환·마스킹·diff) · `engine.py`(DynamicClient 수집·비교·server-side apply, 리소스 단위 실패 격리 → partial). 모델 `NsMigrationProfile` · `NsMigrationRun`.
- **핵심 기능**:
  - 소스 정리 — uid·resourceVersion·status·managedFields·할당 clusterIP·nodePort(옵션)·PVC volumeName·pod-template-hash 제거, 컨트롤러가 만든 객체(ownerReferences)·기본 SA·`kube-root-ca.crt` 제외
  - NS 이름 변경 시 metadata.namespace · RoleBinding subject · 내부 DNS(`.ns.svc`) 자동 반영 + 사용자 치환 규칙(레지스트리·문자열·replicas·라벨, 종류·이름 범위 지정)
  - 미리보기 — 타깃 현재 상태를 원하는 필드로 투영해 diff(서버 기본값 잡음 없음), 서버 dry-run 으로 admission·quota 오류 사전 검출
  - 적용 순서 보장(NS → 쿼터 → SA → RBAC → 설정 → PVC → Service → 워크로드 → 노출·정책), 타깃 전용 리소스는 삭제하지 않음(prune 없음)
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### K8S 노드 이미지 (`/node-images`)

> **허브로 통합(2026-10-23, D-240 2단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/node-images` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect. 허브 안에서는 허브가 고른 클러스터를 쓴다(`useK8sHub`).

- **파일**: `frontend/src/pages/NodeImagesPage.tsx` (+ `components/node-images/NodeImagesTable.tsx`, `NodeLabelGroupView.tsx`, `ImageCentricView.tsx`, `NodeImagesCsvExportMenu.tsx`, `ImageDistributeDialog.tsx`, `components/common/SnapshotProgressCard`)
- **목적 / UX**: 선택한 클러스터의 모든 노드에 캐시된 컨테이너 이미지를 노드별/라벨그룹별/이미지별 3가지 시각으로 확인해, 불필요한 이미지·중복 적재·용량을 파악한다. 또한 특정 노드의 이미지를 아직 없는 다른 노드(동일/타 클러스터)로 배포(prepull)할 수 있다.
- **UI 구성**:
  - `ClusterSidebar` — 단일 선택(`iconOnly`, `allowAll` 없음)
  - 통계 요약 타일 4개(노드 수/총 이미지 슬롯/고유 이미지/총 용량)
  - 검색창 + 탭(`노드별(Table)` / `라벨 그룹(Card)` / `이미지별`)
  - 각 이미지 행의 **배포** 버튼 → `ImageDistributeDialog`(대상 클러스터/노드 선택 · 보유/미보유 배지 · 런타임/sudo/SSH 자격증명 · 노드별 결과 표)
  - 백그라운드 집계 중이면 `SnapshotProgressCard` 진행률 표시, CSV 내보내기(`NodeImagesCsvExportMenu`) + 화면 캡처(`ExportMenu`)
- **Frontend**: `useClusters()`, `useNodeImageList(activeClusterId)` — `status: 'computing'|'ready'`인 백그라운드 스냅샷 envelope을 폴링(computing 중 1.5s, 완료 후 60s). 로컬 state: `selectedClusterId`, `searchQuery`, `view`, `distributeImage`. 호출 함수: `nodeImagesApi.getNodeImages`, `nodeImagesApi.exportCsv`, `nodeImagesApi.distribute`. 배포 다이얼로그는 대상 클러스터의 `bulkExecApi.nodeList` + `useNodeImageList`(보유 여부 계산)를 사용.
- **Backend**: `GET /api/v1/clusters/{cluster_id}/node-images` (백그라운드 집계 결과 or 진행 상태), `GET /api/v1/clusters/{cluster_id}/node-images/export.csv?sort=`, `POST /api/v1/clusters/{cluster_id}/node-images/distribute` (이미지 참조 검증 후 `ssh_runner.run_bulk` 로 대상 노드에 pull 명령 일괄 실행, `require_operator` + 감사 로그) — `backend/app/routers/node_images.py`. K8s 노드/이미지 목록을 `kubectl`/SDK로 수집해 노드당 imageCount/totalSizeBytes/images[]로 집계(스냅샷 캐시, computing/ready/stale 상태 포함).
- **핵심 기능**:
  - 노드별/라벨그룹별/이미지별 3-way 뷰
  - 이미지 배포(prepull) — 특정 이미지를 미보유 노드(동일/타 클러스터)로 SSH pull, 보유/미보유 자동 선별, 노드별 실행 결과 표시
  - 백그라운드 집계 진행률 표시(대형 클러스터 대응)
  - 정렬 옵션이 있는 CSV 내보내기(`sort=default|size|lines`)
  - 검색(노드명/이미지명), 고유 이미지 dedup 카운트
- **이미지 배포(prepull) 사용법**:
  1. **뷰 선택** — `노드별(Table)` 뷰에서 소스 노드 행을 펼치거나, `이미지별` 뷰를 연다. 각 이미지 행 우측에 **배포** 버튼(종이비행기 아이콘)이 있다.
  2. **배포** 버튼 클릭 → `이미지 배포` 다이얼로그가 열린다(상단에 배포할 이미지 참조 표시).
  3. **대상 클러스터 선택** — 기본값은 출처(현재) 클러스터. 드롭다운에서 **다른 클러스터**로도 바꿀 수 있다. 대상 클러스터의 노드 목록과 이미지 스냅샷을 불러와 각 노드에 **보유/미보유** 배지를 표시한다(스냅샷 수집 중이면 잠시 후 반영).
  4. **대상 노드 선택** — **미보유 노드가 자동 선택**된다. `미보유만` / `모두` / `해제` 버튼으로 조정하거나 개별 체크. NotReady·master 노드는 배지로 구분된다.
  5. **런타임/옵션** — `auto`(crictl→nerdctl→ctr 자동 감지) 권장. 비 root 계정이면 `sudo` 체크. nerdctl/ctr 사용 시 containerd namespace(기본 `k8s.io`) 지정. `parallelism`(동시 pull 수)·`timeout`(노드당 초) 조정 가능.
  6. **SSH 자격증명** — `비밀번호` 또는 `개인키(PEM)` 입력. **요청에만 사용되고 저장되지 않는다**(operator 이상 권한 필요, 감사 로그에 `node_image.distribute` 기록).
  7. **배포 실행** — 선택 노드에 병렬로 pull 실행. 완료 후 노드별 결과 표(상태·exit code·소요시간)가 뜨고, 행을 펼치면 stdout/stderr 전체를 확인할 수 있다. 실행 중 **중지**로 취소 가능.
  - ⚠️ 대상 노드가 이미지 **레지스트리에 도달 가능**해야 pull 이 성공한다(레지스트리 재-pull 방식 — 대용량 tar 전송 없음). 폐쇄망에서 레지스트리 접근이 없는 노드는 별도 방식이 필요하다.
- **12차 감사(2026-10-20)**: 이미지 배포는 실행 전 별도 `ConfirmDialog`(이미지·대상 클러스터·런타임·노드), 노드별 결과는 `ExecOutputTabs`, 출처·대상 클러스터 모두 `useCanOperate`. 클러스터·노드 조회 실패는 `ErrorState`, 행 펼침 버튼(`aria-expanded`), master → "컨트롤 플레인".
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 노드 일괄 실행 (SSH/SCP) (`/bulk-exec`)

- **파일**: `frontend/src/pages/BulkExecPage.tsx` (+ `components/common/{ConfirmDialog,LogViewer,DebugLogPanel,ResizeGrip,DoubleScrollX}`, `components/bulk-exec/{SavedScriptPanel,SavedScriptEditorModal}`)
- **목적 / UX**: 여러 클러스터의 여러 노드를 한 번에 선택해 SSH 명령 실행 또는 SCP 파일 업로드를 병렬/순차로 수행하고, 결과를 요약/상세 뷰로 확인·필터링·내보내기(CSV/TXT/클립보드)한다. 운영자가 대규모 노드에 동일 작업을 배포할 때 쓰는 실행 콘솔.
- **UI 구성**: **로그 중심 실행 화면(DESIGN_SYSTEM §12.6.1)**. 상단 `명령 실행 (SSH)` / `파일 업로드 (SCP)` 탭(role=tablist·방향키) 아래 `[320px 제어 | 실행 로그(3) + 결과(2)]` 2열을 뷰포트 높이에 고정한다. 결과는 탭별로 보관.
  - `ClusterSidebar` — `multiSelect` + `iconOnly` (다중 선택 패턴, `selectedIds`/`onMultiSelectChange`)
  - 좌 제어: 접이식 **대상·인증**(요약 한 줄 `root@노드 N개:22 · 비밀번호` — 클러스터별 노드 체크박스 `ClusterNodeGroup`(목록만 제한 높이 스크롤) + 사용자/포트/인증 방식/보이는 라벨의 자격증명) → 명령(bash/python, `SavedScriptPanel`, 입력 중 `조회 명령`/`변경 명령` 배지) 또는 SCP 원격 경로·내용(파일/다른 노드에서 불러오기·로컬 저장) → 접이식 **고급 설정**(병렬/순차·동시성·제한 시간·묶음) → 하단 고정 실행 바(실행↔중지, `role="alert"` 오류 한 곳, `Ctrl/⌘+Enter`).
  - 우: `RunLogPanel fill`(실행 전에도 대기 상태로 표시, "로그 보기" 토글) + 결과 카드(실행 전 `EmptyState`; 요약 `SummaryResultsTable` ↔ 상세 테이블, 공통 필터, CSV/TXT/클립보드 — 스크롤은 카드 내부 한 겹, 상세 행 `ExecOutputTabs` 는 `max-h-none`).
  - 확인: bash 조회 명령(`judgeCommand(…, 'shell')`)은 확인 없이 바로 실행, 그 밖의 bash·python 스크립트·SCP 업로드만 `ConfirmDialog danger`(사유 1줄). 오류는 실행 로그 + 실행 바 alert, 토스트는 403 만. `useTerminalEnvSync` 로 선택 클러스터 운영등급 → 터미널 Appearance(개발/운영) 자동 적용(다중 선택은 하나라도 운영이면 ops).
- **Frontend**: `useClusters()`, `useQueries`로 선택된 클러스터별 노드 목록 병렬 조회(`bulkExecApi.nodeList`), `useAbortableMutation`으로 `bulkExecApi.run`. 저장 스크립트는 `useSavedScripts`/`useCreateSavedScript`/`useUpdateSavedScript`/`useDeleteSavedScript`(TanStack Query, `savedScriptsApi`). 로컬 state: `clusterIds`(다중), `selected`(Set, `clusterId::nodeName` 키), `language`(bash/python), 실행 옵션 다수. 호출 함수: `bulkExecApi.nodeList`, `bulkExecApi.run`.
- **Backend**: `GET /api/v1/clusters/{cluster_id}/node-list`, `POST /api/v1/bulk-exec/run` — `backend/app/routers/bulk_exec.py`. `require_operator` 권한 필요, `app/services/ssh_runner.py`(`SSHTarget`, `run_bulk`)로 paramiko 기반 SSH/SCP 실행(병렬/청크 단위), `app/services/audit_logger`로 감사 로그 기록. `language="python"` 이면 `app/services/script_wrap.py`(순수 함수)가 스크립트 본문을 `python3 - <<'DELIM' ... DELIM` heredoc 으로 감싸 원격 실행 — 실행 자체는 여전히 DB 모델 없이 휘발성. 저장 스크립트 CRUD 는 `GET/POST /api/v1/saved-scripts`, `GET/PUT/DELETE /api/v1/saved-scripts/{id}` — `backend/app/routers/saved_scripts.py` + `SavedScript` 모델(사용자별, `username` 소유권 검사). SCP 업로드 내용을 다른 노드에서 읽어오는 `POST /api/v1/bulk-exec/fetch-file`(`require_operator`) 는 `ssh_runner.fetch_remote_file`(SFTP pull, UTF-8 텍스트·2MB 상한)을 씀 — 결과는 응답으로만 반환(비저장), 감사 로그에 `bulk_exec.fetch_file` 로 기록.
- **핵심 기능**:
  - 다중 클러스터 × 다중 노드 선택 (클러스터별 그룹 UI)
  - SSH 명령 실행 / SCP 파일 업로드, 병렬(동시성 조절)·순차 모드, 청크 단위 실행(대규모 완화)
  - 비밀번호/Private Key 인증(저장하지 않음), 실행 중 중지(abort)
  - 결과 요약/상세 뷰, 공통 필터, CSV/TXT/클립보드 내보내기
  - **사용자별 저장 스크립트**(`SavedScriptPanel`+`SavedScriptEditorModal`, DB 백엔드): bash/python 스크립트를 이름·설명과 함께 저장·수정·삭제·재사용. python 은 서버가 원격 `python3` 로 감싸 실행(스크립트 본문은 그대로 노출, 인증정보는 저장하지 않음)
  - **SCP 업로드 내용 — 다른 노드에서 불러오기**: 로컬 파일 선택과 나란히, 현재 화면에 로드된 임의 노드 하나를 골라 원격 경로의 텍스트 파일 내용을 그대로 가져와 업로드 입력창을 채운다(가져온 뒤 수정 후 다른 노드들에 재배포 가능). 업로드 대상(targets) 인증 정보를 그대로 재사용, 별도 저장 없음. 옆의 **"로컬에 저장"** 버튼으로 현재 업로드 내용(어디서 채웠든)을 브라우저 다운로드로 내 컴퓨터에 파일로 저장 가능(파일명은 원격 경로의 마지막 세그먼트 재사용, BOM 없이 저장해 셔뱅 등 스크립트 실행에 영향 없음)
- **12차 감사(2026-10-20)**: 실행 버튼은 선택 노드의 클러스터 operate 권한을 확인해 불가 클러스터 이름을 사유로 표시. SCP 업로드 확인은 danger(원격 경로·덮어쓰기 경고). 저장 스크립트 삭제는 `ConfirmDialog`, 저장·수정·삭제 실패 토스트, 설명 비우기(`null`). 클러스터·노드 조회 실패는 `ErrorState`. 콘솔 패턴(§12.6) 유지.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### etcdctl 콘솔 (`/etcdctl`)

> **허브로 통합(2026-10-23, D-240 2단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/etcdctl`(콘솔 카테고리)의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect. 허브에서 클러스터를 바꾸면 뷰가 다시 마운트돼 이전 결과·마스터 선택이 비워진다(단독 화면의 레일 전환과 같은 효과).

- **파일**: `frontend/src/pages/EtcdCtlPage.tsx` (+ `components/common/{ConfirmDialog,LogViewer,SavedCommands}`)
- **목적 / UX**: control-plane(master) 노드에 SSH로 접속해 `etcdctl` 명령을 실행(endpoint health, member list, snapshot 등)하거나 `etcd.service`의 systemd 로그(journalctl)를 조회한다. defrag/compact/snapshot 등 위험 명령은 확인 모달에서 경고 표시.
- **UI 구성**:
  - `ClusterSidebar` 단일 선택(`iconOnly`)
  - 탭: `etcdctl 실행` / `etcd 서비스 로그` (방향키 이동, `tabpanel`)
  - **로그 중심 레이아웃(2026-11-05, `DESIGN_SYSTEM.md` §12.6.1)**: 좌(320px) 제어 카드 — 접히는 `대상·인증`(요약 한 줄) + 프리셋/인자(`SavedCommands`)/입력 중 위험 배지/고급 설정(env·경로·timeout) (로그 탭이면 unit/tail/since/grep) + **하단 고정 실행 바**(실행 ↔ 중지, `Ctrl+Enter`). 우: 상단 **실행 로그**(`RunLogPanel fill`, flex 3 — 실행 전에도 대기 상태로 존재, 새 줄 따라가기, "로그 보기" 토글), 하단 **결과**(`ResultPanel`, flex 2 — 상태 배지·exit·소요 + executed command + `ExecOutputTabs`). 스크롤은 카드 내부 한 겹.
  - **조회 명령·로그 조회는 확인 없이 바로 실행**, 허용 목록 밖 변경 명령만 `ConfirmDialog` danger. 결과는 탭별로 보관(클러스터 전환 시에만 초기화). 오류는 실행 로그 + 실행 바 `role="alert"` 한 곳(토스트는 403 만). `useTerminalEnvSync` 로 운영등급 → Appearance 자동 적용.
- **Frontend**: `useClusters()`, `useQuery(['etcdctl','masters',clusterId])`(`etcdctlApi.masters`), `useQuery(['etcdctl','presets',clusterId])`(`etcdctlApi.presets`), `useAbortableMutation`으로 `etcdctlApi.run` / `etcdctlApi.logs`. 호출 함수: `etcdctlApi.{presets,masters,run,logs}`.
- **Backend**: `GET /api/v1/clusters/{cluster_id}/etcdctl/presets`, `GET .../etcdctl/master-candidates`, `POST .../etcdctl/run`, `POST .../etcdctl/logs` — `backend/app/routers/etcdctl.py`. master 후보는 control-plane 라벨 노드를 K8s SDK로 조회, 실행은 SSH 러너(bulk_exec와 유사한 SSH 실행 계층)로 `etcdctl` 바이너리/env file을 원격 실행, 로그는 `journalctl -u {unit}` 실행.
- **핵심 기능**:
  - control-plane 노드 자동 탐지(라벨 기반) + 수동 host override
  - env file(`/etc/etcd.env`) source 옵션 + etcdctl 경로/timeout 커스터마이즈
  - 프리셋 명령(endpoint health 등) + 저장된 명령(`SavedCommands`)
  - 위험 명령(defrag/compact/snapshot/member add·remove 등) 실행 전 위험 경고 확인
  - etcd systemd 서비스 로그(journalctl) 조회 + grep 필터
- **13차 감사(2026-10-20)**: 읽기 전용 allowlist(`lib/dangerCommand.ts` — get·endpoint health/status/hashkv·member/alarm/user/role/lease 조회·version·auth status) 밖 명령(`del`·`put`·`defrag`·`check perf` 등)은 danger 확인(사유·마스킹된 명령). 클러스터를 바꾸면 입력한 host·비밀번호·키를 비운다. 프리셋 라벨 한국어. 실행 감사는 실행 후 실제 결과(성공·실패·종료 코드·호스트)로 남고 명령의 비밀번호·키는 `****` 로 가려진다(`services/command_mask.py`). 접속 host 가 속한 클러스터의 테넌트 operate 권한까지 확인한다. 실행 버튼은 `useCanOperate(clusterId)` 비활성 + 사유.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 클러스터 콘솔 ▸ Ansible (`/manager/clusters/:clusterId/ansible`)

> **2026-12-15 (2·3단계)**: 「실행 조건」 머리에 **플레이북 | 모듈** 전환을 더했다. 모듈 = ansible 모듈 1개 실행(ad-hoc, 프리셋), 변경 확인은 보호 등급 클러스터면 **클러스터 이름 입력**까지(플레이북 변경 실행도 같다).

- **파일**: `frontend/src/pages/AnsibleConsolePage.tsx`(허브 뷰 `ansible`, 콘솔 카테고리 — 단독 라우트 없음, 접근 권한 키 `/playbooks`) · `components/ansible-console/{AnsibleRunResult,AnsiblePresetDialog}.tsx` · `lib/ansibleDanger.ts`
- **목적 / UX**: 이 클러스터에서 Ansible 플레이북(대상 `--limit`·태그·점검 모드 `--check`) 또는 모듈 1개(ad-hoc)를 실행하고 호스트별 결과를 본다. 플레이북 등록·편집·여러 클러스터 실행은 `/playbooks` 가 맡고(「관리」 링크), 이 화면은 이 클러스터 실행 전용이다.
- **UI 구성**(§12.6.1 — 좌 제어 320px / 우 결과, 실행 로그 화면 없음):
  - 좌 「실행 조건」(머리 오른쪽 SegTabs **플레이북 | 모듈**): 접히는 **접속**(요약 한 줄 `root:22 · 키|비밀번호|인벤토리 · sudo` — 사용자·포트·개인키|비밀번호·권한 상승·sudo 비밀번호, 저장 안 함, 비우면 인벤토리 값) · **대상**(limit 패턴, 비우면 전체 — 두 모드 공용) · 하단 고정 배지(「점검 실행|조회 실행|변경 실행」) + 「실행」(viewer 는 비활성 + 사유).
    - 플레이북: **플레이북** 라디오 목록(이름순, 비정상 상태만 `LevelIcon`, 설명은 hover) · **태그**(비우면 플레이북 기본 태그) · **점검 모드**(기본 켜짐).
    - 모듈: **프리셋** 칩(변경 명령은 빨간 점, 누르면 모듈·인자·sudo 채움, 「편집」 → `AnsiblePresetDialog`) · **모듈**(datalist 제안, 이름 패턴 검사) · **인자**(command·shell 은 명령, 그 밖은 `k=v`/json) — 아래에 위험 사유 즉시 표시 · 변경 모듈일 때만 **점검 모드**(기본 꺼짐).
  - 판정(`lib/ansibleDanger.ts`): command·shell·raw 는 인자를 셸 조회 allowlist(`lib/dangerCommand.ts` `judgeCommand`)로, 설정의 **조회 모듈**(ping·setup·stat·service_facts…)은 조회, 그 밖은 변경. 조회·점검 모드는 확인 없이 바로, 변경은 `ConfirmDialog danger`(클러스터·대상·`ansible-playbook …`/`ansible <대상> -m … -a … -b` 미리보기·사유) — **보호 등급**(Settings 운영레벨 `guarded`) 클러스터는 이름을 입력해야 「실행」이 켜진다.
  - 프리셋 편집(`AnsiblePresetDialog`, operator): 시트(행 = 프리셋, 이름·모듈·인자·sudo·삭제, 변경 프리셋은 「변경」 배지) + 「추가」. **조회 모듈**·**제한 시간(초)** 은 관리자만 편집(그 외엔 비활성 + hover 사유).
  - 우 결과 카드(제목 = 플레이북 / `모듈 인자`): 머리 = 상태·시각·소요·실행자(실행 중엔 회전 + 지금 태스크), 오른쪽 「중지」(실행 중) / 「실패만 다시」(실패·접속 불가 호스트를 limit 로). 보기 SegTabs **호스트**(행 = 호스트, 열 ok·changed·failed·unreachable·skipped, 문제 먼저·「정상 N개」 접기) · **원문**(`ExecOutputTabs`) · **이력**(플레이북 = `PlaybookRun`, 모듈 = 모듈 실행 기록 + 「명령」 열 — 시각을 누르면 그 실행을 결과로).
    - 플레이북: 실패 호스트를 누르면 아래 실패 태스크 표를 그 호스트로 거름.
    - 모듈: 호스트를 누르면 아래 그 호스트의 **출력**(rc + `ExecOutputTabs` stdout/stderr — 출력 없는 모듈은 결과 json, 실패 사유는 stderr). command·shell·raw 는 늘 changed 라 changed 를 정상으로 본다.
  - 오류(시작 실패·409 이미 실행 중·403, 실행 중 error/warn 줄)는 토스트로만.
- **Frontend**: 플레이북 `usePlaybooks(clusterId)`·`useRunPlaybook`(백그라운드 실행 + 1초 진행 폴링)·`useCancelPlaybookRun`·`usePlaybookRuns`·`usePlaybookStore`(`runningIds`·`activeRuns`) / 모듈 `hooks/useAnsibleConsole.ts`(`useAnsibleConsoleSettings`·`useSaveAnsiblePresets`·`useSaveAnsibleConsoleSettings`·`useRunAdhoc`·`useCancelAdhocRun`·`useAdhocRuns`) / 공통 `useRunLog`/`runLogged`, `useCanOperate`, `useOperationLevels`(`isGuardedLevel`), `useTerminalEnvSync`.
- **Backend**:
  - 플레이북: `/playbooks` 와 같은 `POST /api/v1/playbooks/{id}/runs` · `GET /playbooks/runs/{run_id}` · `POST /playbooks/runs/{run_id}/cancel` · `GET /playbooks/{id}/runs`. 실행 본문에 `limit`·`tags`·`check_mode`(이번 실행에만 — `schemas/playbook.py` 패턴 검사로 `-` 시작·공백 거부). 셋 중 하나라도 쓴 **부분 실행**은 `Playbook.status`·`last_result` 를 바꾸지 않고 `PlaybookRun` 이력에만 남는다. 감사 `playbook.run`.
  - 모듈(`routers/ansible_console.py`): `POST /api/v1/ansible-console/clusters/{id}/adhoc`(202 + run_id, 같은 클러스터 실행 중이면 409) · `GET /ansible-console/adhoc/{run_id}?since=N` · `POST /ansible-console/adhoc/{run_id}/cancel` · `GET /ansible-console/clusters/{id}/adhoc`(기록). `services/ansible_adhoc.py` 가 모듈 1개짜리 플레이북(json)을 만들어 `playbook_executor.run_playbook(capture_output=True)` 로 돌린다 — 인벤토리 = 클러스터 기본 인벤토리, 없으면 노드 InternalIP. 기록 `ansible_adhoc_runs`(로그성 365일, 인자는 비밀값을 가려 저장 — 실제 인자·자격증명은 실행 스레드에만). 감사 `ansible.adhoc.run`·`ansible.adhoc.cancel`.
  - 설정: `GET /ansible-console/settings` · `PUT /ansible-console/settings/presets`(operator) · `PUT /ansible-console/settings`(관리자 — 조회 모듈·제한 시간). AppSetting `ansible_console.settings`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 클러스터 관리 (`/cluster-manage`)

> **2026-12-15 (목업 개선안 반영)**: **카드 뷰 삭제**(`ClusterCard`·`ViewModeBar`·`?view=` 제거 — 표 하나). 필터 패널을 없애고 **한 줄 툴바**(검색 · 「문제만」 · 운영레벨 · 그룹 · 「초기화」 | 「네트워크 숨김」 · 「등록」(관리자, → Settings 클러스터 탭) · 일괄 재수집 진행 · `⋯` 도구)로 합쳤다. **기본 정렬 = 상태**(문제 먼저), 상태 정렬·검색 없음일 때 그룹마다 정상(Manager 정상 + CIDR 겹침 없음) 클러스터는 「정상 N개」 한 줄로 접힘(누르면 펼침). 그룹 머리글에 위험·경고 수. 머리글 설명 아이콘(ⓘ)을 없애고 **머리글 글자 hover = 설명**, 누르면 정렬. 행 **한 줄**(`py-1.5`) — 이름 = 수정 링크(hostname·갱신 시각은 hover), 수정 버튼은 `⋯` 메뉴 첫 항목, 「노드 IP」 열은 **「노드」 요약**(N대 · 공인 IP · 다중 IP · NIC 미수집, 노드별 IP 는 hover). 문제 행은 상태색 옅은 배경.

> **2026-12-15**: 상태 칸을 DevOps Manager 패턴으로 바꿨다(`components/cluster-manage/ClusterLevelCell` — `LevelIcon` 상태 원 · `AlarmBadge` 열린 알람(→ 알람 인박스) · `ConfigBadge` 구성 문제, kubeconfig 없으면 「미등록」). 판정 원천은 점검 탭 결과(`ClusterCheckIcon`)에서 Manager 집계(`useManagerClusterMap` ← `useManagerOverview`)로 옮겼다. 위험·경고 행은 옅은 상태색(`levelRowTint`), 원 hover = 문제 사유, 원 클릭 = 클러스터 상태. 「문제만」 = Manager 판정 ≠ 정상 또는 CIDR 겹침, 상태 정렬 = 위험 → 알 수 없음 → 경고 → 정상. 아래 2026-11-24 서술은 이력이다.

> **2026-11-24**: 상태 칸·카드의 「정상/경고/위험」 글자 배지를 `ClusterCheckIcon`(점검 탭 결과 원천, 누르면 점검 탭 문제 항목)으로 바꿨다. 「문제만」·상태 정렬도 같은 기준(+ CIDR 겹침).

> **2026-10-15 (D-135)**: 자체 실행 로그(`appendLog`·LogViewer 카드·수동 SSE 파서)를 표준 실행 로그(`cluster-manage`)로 대체했다. 검증은 `components/cluster-manage/verifyLogged.ts`(`/verify/stream` → 단계 칩, 설정 화면과 공유), 재수집·IP 수집·일괄 수집(클러스터별 칩)·적용은 `runLogged`, 실패 재시도는 패널 버튼.

- **파일**: `frontend/src/pages/ClusterManagePage.tsx` (+ `components/cluster-manage/{CiliumConfigModal,ClusterLevelCell,ClusterTableRow,ClusterUpdateDiffDialog,ClusterCustomFieldsManager,StandardizeClusterNamesModal}`, `components/versions/NodeNicsCollectModal`)
>
> **2026-10-22 (디자인 검토 반영)**: 툴바 「문제만」(`?problems=1` — 상태 ≠ 정상 또는 CIDR 겹침) · 이름/상태/운영레벨 **머리글 클릭 정렬**(다시 누르면 수동). 쓰기 동사를 **재수집**으로 통일 — 편집 칸 ↻ = 재수집(미리보기), 노드 IP 칸 = 재수집(바로 반영, 확인), 툴바 = **일괄 재수집**(확인 다이얼로그에서 범위 선택: 노드 IP 빈 클러스터 / 지금 화면 목록). 적용 시 미리보기 값과 반영값을 대조해 다른 필드를 실행 로그·토스트로 표시(`diffFormat.ts` 공용 라벨·값 표기). 삭제는 이름 재입력(`ConfirmDialog confirmDisabled`) + 실행 로그, 이름 표준화는 "바뀐 N개 모두 적용" + 실행 로그(모달 안 `RunLogPanel`). 행·카드 실행 버튼은 `useCanOperate(cluster.id)` 로 테넌트 바인딩을 판정해 비활성 + 사유(역할 미달은 기존대로 숨김·"조회 전용"). 인라인 편집은 성공 시에만 닫힌다. 편집 칸 기본 폭 184px. 카드 뷰는 KPI 타일·중첩 박스 제거, 탭 `role="tablist"`, Cilium 설정 보기 버튼.
- **목적 / UX**: 등록된 전체 클러스터를 테이블/카드 뷰로 관리 — 검색/필터/정렬/그룹화(지역·운영레벨), CIDR 겹침 감지, kubeconfig 기반 자동 정보 수집(diff 미리보기 후 적용), 커스텀 컬럼 추가, 드래그 정렬. `/cluster-manage/:id/edit`으로 이동해 상세 메타를 편집한다.
- **UI 구성**:
  - 이 페이지 자체는 **ClusterSidebar를 사용하지 않음** — 전체 클러스터를 관리하는 목록/테이블 화면이라 별도 좌측 사이드바 없이 본문 전체가 테이블/카드
  - 헤더: 테이블/카드 뷰 토글(`ViewModeBar`), 검색, 「문제만」, 필터 · 정렬(정렬 select 와 머리글 클릭은 같은 상태), 도구(일괄 재수집 · 이름 표준화 · 컬럼 관리(커스텀 필드) · 너비 리셋 · 표시 컬럼 — 일괄 재수집 실행 중에만 툴바에 「재수집 중 n/N — 중단」 버튼 노출). 개수(`x / N`)는 pill 없는 중립 텍스트. 액션이 많아 좁은 폭에서는 줄바꿈(`flex-wrap`)
  - 검색/필터 패널과 표 컨테이너는 `MacCard`(표는 `bodyPadding="p-0"`), 표 본문은 `DoubleScrollX bodyClassName="max-h-…"` 안에서 세로 스크롤되며 **`thead` 가 sticky 로 고정**된다. 셀은 `overflow-hidden`+`truncate`(툴팁 병행)이라 컬럼을 좁혀도 이웃 열로 넘치지 않는다
  - 색은 전부 테마 토큰 — 상태 `status-*`, 범주(BGP·bond0/1·버전·CIDR 겹침 그룹) categorical `chart-*` (고정 팔레트 0건)
  - 상태 표시는 3분기: 로딩=표 skeleton / 조회 실패=`EmptyState`+사유+다시 시도 / 0건·검색 무결과=`EmptyState`+CTA(Settings 등록·필터 초기화)
  - **검색/필터/정렬/그룹/뷰모드/「문제만」은 URL 쿼리(`?q=&level=&sort=&group=&view=&problems=`)에 영속화**(기본값 생략, `replace: true` 로 히스토리 미적재) — 새로고침·공유·뒤로가기에서 유지
  - 테이블 뷰: 리사이즈 가능한 다열 테이블(이름/상태/지역/운영레벨/BGP/CIDR/bond0·1/Pod·Svc CIDR/Max Pods/K8s·Cilium 버전/노드 IP + 커스텀 필드), 지역/운영레벨 그룹 헤더 행. **수동 정렬 모드에서 행 드래그 지원**(이름 셀 좌측 그립, `DndContext`+그룹별 `SortableContext`)
  - 카드 뷰: `dnd-kit` 드래그 정렬 가능한 `ClusterCard` 그리드(그룹 내에서만 순서 변경)
  - 드래그 정렬(테이블/카드 공통)은 **정렬이 `수동(드래그)` 일 때만 활성** — 이름/상태/운영레벨순에서는 핸들이 노출되지 않음(D-045). 정보 수집(auto-update)은 클러스터별로 동시 실행·개별 중지 가능(D-047)
  - 행/카드 액션: **연결 검증**(`POST /clusters/{id}/verify/stream` SSE — API server·kubeconfig 인증·kubectl 단계 진행·결과를 실행 로그에 실시간으로 남기고 `cluster.status` 갱신, 진행 중 다시 누르면 중지(상태 유지·감사 `aborted`), operator 이상에게만 노출), 재수집(auto-update dry-run → `ClusterUpdateDiffDialog`), 수정(`/cluster-manage/:id/edit`)은 아이콘으로 상시 노출하고, **NIC 수집·삭제는 「더보기」(`…`, Radix DropdownMenu) 메뉴**로 분리(삭제 오클릭 방지, 테이블 행·카드 동일). Cilium 설정 보기(`CiliumConfigModal`)
- **Frontend**: `useClusters()`(`isLoading`/`isError`/`refetch` 사용 — 목록이 비어 있을 때 로딩 skeleton / 조회 실패(사유+다시 시도) / 진짜 0건 3분기, 로딩·실패를 "클러스터 없음" 으로 위장하지 않음) + `useClusterStore()`(Zustand, 클러스터 목록 캐시), `useOperationLevels()`, `useClusterCustomFields()`. 로컬 state: 검색/필터/정렬/그룹, 다수의 진행중 ID(`deletingId`,`autoUpdatingId` 등)와 확인 다이얼로그 대상(`deleteTarget`,`bulkConfirmOpen`,`bulkProgress`). 호출 함수: `clustersApi.{delete,autoUpdate,reorder,update(via edit page)}`, `clusterCustomFieldsApi`(via `ClusterCustomFieldsManager`). 표의 인라인 편집(지역/운영레벨/INTERNAL_IP/Pod·Svc CIDR)은 빈 입력을 **`null` 로 전송**해 값 해제가 저장되고(D-041), 저장 실패는 토스트로 고지(D-042).
- **Backend**: `GET /api/v1/clusters`, `POST /api/v1/clusters/reorder`, `POST /api/v1/clusters/{id}/verify`(동기) · `POST /api/v1/clusters/{id}/verify/stream`(SSE), `DELETE /api/v1/clusters/{id}`, `POST /api/v1/clusters/{id}/auto-update?dry_run=`, `GET /api/v1/clusters/{id}/cilium-config` — `backend/app/routers/clusters.py`. 목록·상세·Cilium 설정은 viewer 네트워크 정보 숨김 정책(Settings → 접근 제어, `services/cluster_network_mask.py`)을 따른다 — 숨김 응답(`networkMasked`)이 하나라도 있으면 목록 위에 안내 카드를 띄운다. 커스텀 컬럼은 `GET/POST/PUT/DELETE /api/v1/cluster-custom-fields`, `PUT /api/v1/clusters/{id}/custom-values` — `backend/app/routers/cluster_custom_fields.py`, 모델 `ClusterCustomField`(`backend/app/models/cluster_custom_field.py`) + `Cluster.custom_values`(JSONB). `Cluster` 모델(`backend/app/models/cluster.py`)의 `seq`(드래그 정렬), `cidr/pod_cidr/svc_cidr`, `bond0_ip/bond1_ip`, `node_ips` 등이 테이블 컬럼 데이터 소스.
- **핵심 기능**:
  - kubeconfig 기반 auto-update(dry-run diff 미리보기 → 적용) — K8s 버전, node IP, CIDR, Max Pods 등 자동 갱신
  - CIDR 겹침(internal/pod/svc) 자동 탐지 + 경고 배지
  - 지역/운영레벨 그룹화, 드래그 앤 드롭 수동 정렬(`clustersApi.reorder`) — 전송 순서는 화면(필터된) 목록이 아니라 **전체 클러스터 기준**으로 재구성해 검색/필터 중 드래그해도 가려진 클러스터의 순서가 오염되지 않음(D-044)
  - 클러스터별 커스텀 컬럼 CRUD(`ClusterCustomFieldsManager`) + 값 편집 — 편집 진입 시점의 서버 값으로 초기화(stale draft 방지), 저장 실패 시 토스트+편집 유지
  - 이름 일괄 표준화(`StandardizeClusterNamesModal`), 노드 IP 일괄 수집 — 일괄 수집은 실행 전 `ConfirmDialog`(대상 수·이름 미리보기·hostname/CIDR/버전까지 갱신됨을 명시) → 진행률 `n/N` 버튼 표기 → 재클릭으로 중단, 결과는 완료/중단/부분 실패/전건 실패 구분 토스트(D-048)
  - 클러스터 삭제는 `ConfirmDialog`(danger) — Addon·Playbook·점검 이력 연쇄 삭제 범위를 명시(D-048)
- **URL 상태(D-029)**: `?q=` · `level` · `sort`(기본 status) · `group` · `problems` (D-053, 공용 훅으로 이전). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 클러스터 정보 수정 (`/cluster-manage/:id/edit`)

- **파일**: `frontend/src/pages/ClusterMetaFormPage.tsx`
- **목적 / UX**: 단일 클러스터의 수동 메타데이터(노드 스펙/NIC, N/W CIDR, BGP, Cilium 설정, Prometheus 연동 등)를 탭 폼으로 편집·저장한다. `ClusterManagePage`의 자동수집으로 채워지지 않는 값(설명 등)을 사람이 직접 입력하는 용도.
- **UI 구성**: **ClusterSidebar 미사용** — 단일 클러스터 편집 폼 페이지(뒤로가기 헤더 + `클러스터명` 표시). 본문은 `MacCard`(`bodyPadding="p-0"`) 안에 상단 공통 필드(지역/운영레벨/호스트명) + 3개 탭(`노드 스펙/NIC`, `N/W CIDR`, `기타`) + 하단 취소/저장 푸터. 탭은 WAI-ARIA tabs 패턴(`role=tablist/tab/tabpanel`, roving tabindex, ←/→·Home/End 이동)이며 활성 탭은 **`?tab=node|network|extra`** 쿼리로 영속화된다(`replace: true` — 탭 전환이 히스토리에 쌓이지 않음, 알 수 없는 값은 `node` 폴백). N/W CIDR 탭의 3개 도메인 섹션(INTERNAL_IP/Pod/Service)과 Prometheus 섹션은 categorical `--chart-1~4` 토큰으로 색 구분.
- **Frontend**: `useClusters()`(`isLoading`/`isError`/`refetch` 사용) + `useClusterStore()`(Zustand)로 `id` 매칭 클러스터 조회, `useOperationLevels()`. **데이터 확정 전에는 폼 대신 skeleton**, 조회 실패 시 재시도 안내를 렌더한다(빈 폼 렌더 금지 — 입력 유실 방지). 폼 필드는 모두 `useState`로 개별 관리 후 `hydrated` 플래그로 최초 1회 동기화. 저장 시 **빈 입력은 `null` 로 전송**(값 해제 반영 — `undefined` 는 `exclude_unset=True` 백엔드에서 무시됨). 호출 함수: `clustersApi.update(cluster.id, payload)`.
- **Backend**: `PUT /api/v1/clusters/{cluster_id}` — `backend/app/routers/clusters.py` (391행). `Cluster` 모델(`backend/app/models/cluster.py`)의 `region/operation_level/node_count/max_pod/hostname/cidr/internal_ips/first_host/last_host/pod_cidr/pod_first_host/pod_last_host/svc_cidr/svc_first_host/svc_last_host/bond0_ip/bond0_mac/bond1_ip/bond1_mac/cilium_config/description/bgp_enabled/as_number/prometheus_url/prometheus_enabled/trend_node_label` 컬럼을 갱신(전부 `nullable=True` — `null` 로 해제 가능). `ClusterUpdate` 스키마는 `model_dump(exclude_unset=True)` 로 적용되므로 **미전송 필드는 기존 값 유지**.
- **핵심 기능**:
  - 노드 수/Max Pod, bond0·bond1 NIC(IP/MAC) 수동 입력
  - BGP 사용 여부 + AS Number
  - INTERNAL_IP 정규식 리스트(자동수집 우선순위: nodeIps > 수동 IP 리스트 > fallback CIDR) / 파드 CIDR / Service CIDR
  - Cilium 주요 설정 텍스트, 클러스터 설명
  - Cluster Trends Prometheus 연동(사용 토글 + URL 오버라이드) + **추이 노드 라벨 (선택)**(`trendNodeLabel` → 컬럼 `trend_node_label`, `기타` 탭) — node-exporter 시리즈에서 노드 이름이 든 라벨. 비우거나 `auto` 면 `node` → `kubernetes_node` → `instance` 자동 탐지, 형식은 Prometheus 라벨 이름(서버 `TREND_NODE_LABEL_PATTERN` 과 같은 정규식 검사). env `PROMETHEUS_NODE_LABEL` 은 배포 전역 fallback(D-185)
  - **입력 형식 검증 16필드**(CIDR 3 / IPv4 6 / IP\|CIDR 2 / MAC 2 / AS Number / 추이 노드 라벨) — 값이 있을 때만 검사하고, 실패 필드는 `aria-invalid`+인라인 사유 표시 후 해당 탭으로 자동 전환. 규칙은 `ClusterManagePage` 의 `parseCidrRange`(CIDR 겹침 검사)와 동일 형식
  - 저장 실패 시 `formatApiError` 로 백엔드 오류 사유를 그대로 노출(`role="alert"`)
  - **미저장 변경 보호** — 기준 스냅샷 대비 dirty 추적 → 취소·뒤로가기 시 `ConfirmDialog`, 새로고침·탭 닫기 시 `beforeunload` 경고. 저장 성공 시 `toast.success`. (앱 내 링크 이동은 선언형 `BrowserRouter` 라 `useBlocker` 불가 — 미차단)
  - 클러스터 전환 시 재하이드레이션 — `hydratedId` 로 `cluster.id` 변경을 감지(같은 id 의 30초 자동 리페치에서는 편집 중 입력을 덮어쓰지 않음)
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 공통 서비스 (`/common-services`)

- **파일**: `frontend/src/pages/CommonServicesPage.tsx` (+ `components/common-services/{InstanceDialog,WatchSettingsDialog,InstanceViews,labels}`, 레일은 `components/service-config/ServiceConfigRail` 재사용)
- **목적 / UX**: 여러 K8S 클러스터가 함께 쓰는 서비스(LDAP AD · KEYCLOAK · JENKINS · ARGOCD · NEXUS)를 인스턴스로 등록하고, **설정값을 가져와 보고(배포 수준 + 앱 설정), 바뀌면 감지(변경 이력·알람)하고, 수집 실행 로그를 남긴다.** 1단계는 읽기 전용 — 버전 관리·편집·적용은 없다. 서비스는 등록 클러스터 안 워크로드(**K8S 에서 가져오기**), 일반 노드의 Podman 컨테이너(SSH), 클러스터 밖 외부 시스템(AD 등)일 수 있다.
- **UI 구성**: `PageShell density="hub"` + `PageHeader`(우측 **감시 설정**). 테두리 컨테이너 안 좌측 서비스 레일(상태 점 — 수집 실패 critical·일부 실패 warning) + 우측:
  - 서비스 이름(ⓘ 설명) · 인스턴스 `SegTabs` · **+ 등록**(operator). 인스턴스가 없으면 `EmptyState`.
  - 인스턴스 헤더: 상태 배지(정상은 중립색) · 호스팅 위치(K8S 클러스터·NS/워크로드 / Podman 호스트·컨테이너 / 외부) · 엔드포인트 · 사용 클러스터 배지 · 마지막 수집 · 마지막 오류. 버튼 **접속 테스트**(저장 없이 같은 단계 실행) · **지금 수집** · 편집 · 삭제(danger 확인) — 모두 `useCanOperate`(K8S 호스팅이면 그 클러스터 operate) 비활성 + 사유.
  - 실행하면 그 자리에 `RunLogPanel`(SSE 실시간 log·step, **로그 보기 토글 `useLogPref('common-services-collect')`**), 끝나면 토스트 1회(변경 N건) + 화면 무효화.
  - `SegTabs mode="tabs"` **설정**(검색 · 컴포넌트별 `MacCard` 표 키·값, 24시간 안 바뀐 키는 "N분 전 변경 · 전 → 후") / **변경 이력**(감지 시각·컴포넌트·키·전 → 후·경로(주기/수동)) / **수집 로그**(실행 목록 → 단계 배지 + 저장된 실행 로그 `LogViewer`).
  - `InstanceDialog`: 이름·설명 → 호스팅 위치 `SegTabs`(서비스가 지원하는 것만) → K8S: 클러스터·NS·워크로드 종류·이름 + **K8S 에서 가져오기**(카탈로그 이미지·이름 패턴으로 후보 워크로드 + 같은 셀렉터 Service 주소) / Podman: SSH 호스트·포트·컨테이너 → 엔드포인트·TLS 검증 → 서비스별 설정(카탈로그 `param_fields`, label·ⓘ help) → 접속 정보(목적별 fieldset, 쓰기 전용 — "저장됨, 비우면 유지", 삭제 토글) → 사용 클러스터 칩 → 주기 수집 토글.
  - `WatchSettingsDialog`(admin 편집, 그 외 읽기): 주기 수집 켜기·주기(분)·설정 변경 알람·수집 실패 알람(연속 N회, 복구 시 닫힘)·심각도.
  - URL `?service=&instance=&tab=config|changes|runs`.
- **Frontend**: `hooks/useCommonServices.ts`(`useCommonServiceCatalog`·`useCommonServiceStatus`·`useCommonServiceInstances`·`useCommonServiceConfig`·`useCommonServiceChanges`·`useCommonServiceRuns`·`useCommonServiceRun`·`useSaveCommonService`·`useDeleteCommonService`·`useDiscoverCommonServices`·watch-settings 훅 — 60초 다시 읽기), api.ts `commonServicesApi`, SSE 는 `streamLogged` + `commonServicesApi.runStreamUrl`. `params` 는 `[{key, value}]` 목록으로 주고받는다(응답 camelCase 변환이 `auth_realm` 같은 키를 바꾸지 않게).
- **Backend**: 라우터 `backend/app/routers/common_services.py`(`/api/v1/common-services`, `_auth`, feature `/common-services`):
  - `GET /catalog` · `GET /status` · `GET|POST /instances` · `GET|PUT|DELETE /instances/{id}`(쓰기 operator + 호스팅 클러스터 operate, 감사 `common_service.create|update|delete` — 자격증명은 변경 여부만) · `POST /discover`(operator + 클러스터 read).
  - `POST /instances/{id}/run/stream?kind=collect|test`(operator, SSE — 첫 이벤트 `{type:"run", run_id}`, 같은 인스턴스 실행 중이면 409, 감사 `common_service.collect|test`) · `GET /instances/{id}/config|changes|runs|runs/{run_id}` · `GET|PUT /watch-settings`(PUT admin, AppSetting `common_services.watch`).
  - 숨김 클러스터(`hidden_cluster_ids`)에 호스팅된 인스턴스는 목록·조회에서 빠진다.
  - 서비스 `services/common_services/`: `catalog`(서비스·호스팅·param/자격증명 필드 — UI-First) · `flatten`(평탄화 — 이름 있는 객체 목록은 이름 경로, 비밀처럼 보이는 키는 `(숨김 · 해시)`로 값 대신 저장해 변경만 감지, 해시·diff, 순수 함수) · `collectors`(배포: K8S 워크로드 spec·env(Secret 참조는 이름만)·마운트 ConfigMap / Podman `podman inspect`. 앱: Keycloak Admin API realm·클라이언트·IdP / Jenkins `/api/json`·플러그인·JCasC ConfigMap / ArgoCD `argocd-cm`류 ConfigMap + 토큰 있으면 클러스터·저장소 / Nexus 저장소·blob store·보안 realm·익명 + Podman 이면 `nexus.properties` / LDAP AD rootDSE·도메인 정책 속성(`ldap3` 읽기 전용 바인드) — 단계 실패는 다음 단계로(fail-safe)) · `service`(CRUD·실행 로그 `RunLog`(단계마다 커밋 + SSE)·스냅샷(해시가 바뀔 때만)·변경 이력·알람(`CommonServiceConfigChanged`, `CommonServiceUnreachable` — 세이브포인트로 격리)·주기 판정·후보 찾기).
  - 모델 `models/common_service.py`: `CommonServiceInstance` · `CommonServiceCredential`(`secret` EncryptedText, 백업 기본 마스킹) · `CommonServiceLink` · `CommonServiceSnapshot`(로그성 400일) · `CommonServiceChange`(400일) · `CommonServiceRun`(365일).
  - Celery Beat `common-services-watch-dispatcher`(매분) → `collect_common_service_one`(주기가 지난 `watch_enabled` 인스턴스).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### LAKE 서비스 (`/lake-services`)

> **2026-10-14 (D-128)**: 목록 카드·상세의 "지금 점검" 이 실행 로그(상태·응답 ms·메시지·details 키·점검 시각, 비활성 409 는 경고)를 띄운다 — 공용 `components/lake-services/runLakeCheckLogged.ts`.

- **파일**: `frontend/src/pages/LakeServicesPage.tsx` (+ `components/lake-services/{LakeServiceCard,AddLakeServiceModal}`)
- **목적 / UX**: K8s 위에 올라간 LAKE 도메인 OSS(airflow/spark/iceberg/trino/starrocks/jupyterlab/superset/polaris) 인스턴스를 클러스터·카테고리(카탈로그/런타임/분석)별로 목록 조회하고, 카드에서 바로 헬스체크를 실행하거나 상세로 진입한다.
- **UI 구성**:
  - `ClusterSidebar` — `allowAll` + `allLabel="전체 클러스터"` + `iconOnly` (`sticky top-4`로 고정)
  - 헤더 + "서비스 등록" 버튼(`AddLakeServiceModal`)
  - 카테고리 필터 칩(전체/카탈로그/런타임/분석, 카운트 표시)
  - 서비스 카드 그리드(`LakeServiceCard` — 클릭 시 상세 이동, "지금 점검" 버튼)
- **Frontend**: `useLakeServiceTypes()`(카탈로그 타입 라벨 매핑), `useLakeServices({clusterId, category, limit:200})`, `useRunLakeServiceCheck()` mutation. 로컬 state: `selectedClusterId`, `category`, `addOpen`. 호출 함수: `lakeServicesApi.{listTypes,list,runCheck}` (via `hooks/useLakeServices.ts`).
- **Backend**: `GET /api/v1/lake-services/types`, `GET /api/v1/lake-services`(필터: clusterId/serviceType/category/enabled), `POST /api/v1/lake-services/{id}/check` — `backend/app/routers/lake_services.py`. 모델 `LakeService`/`LakeServiceCheck`(`backend/app/models/lake_service.py`) — `service_type`은 코드 catalog(정적 enum), `category`는 catalog/runtime/analytics, cluster FK로 cascade 삭제. 서비스 타입 카탈로그 자체의 CRUD는 별도 라우터 `backend/app/routers/lake_service_types.py`(`/lake-service-types`, `LakeServiceType` 모델)로 관리.
- **핵심 기능**:
  - 클러스터(전체 포함)/카테고리 필터로 LAKE 서비스 조회
  - 카드에서 즉시 헬스체크 실행("지금 점검", 실행 중 로딩 표시)
  - 서비스 등록 모달(`AddLakeServiceModal` — 클러스터/타입/엔드포인트 입력)
  - 상세 페이지(`/lake-services/:id`)로 드릴다운
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### LAKE 서비스 상세 (`/lake-services/:id`)

- **파일**: `frontend/src/pages/LakeServiceDetailPage.tsx` (+ `components/lake-services/{HealthBadge,ServiceTypeIcon}`, `components/ui/MacCard`)
- **목적 / UX**: 단일 LAKE 서비스 인스턴스의 현재 상태와 점검 이력을 확인하고 즉시 재점검하거나 인스턴스를 삭제한다.
- **UI 구성**: **ClusterSidebar 미사용**(단일 리소스 상세 페이지). `MacCard` 2장 — "현재 상태"(최근 점검 시각/메시지/details JSON 펼치기), "점검 이력"(`LakeServiceCheck` 최신순 타임라인). 헤더에 "지금 점검"/"삭제" 버튼 + 삭제 확인 `ConfirmDialog`.
- **Frontend**: `useLakeService(id)`, `useLakeServiceTypes()`, `useLakeServiceChecks(id, {limit:50})`, `useRunLakeServiceCheck()`, `useDeleteLakeService()` (모두 `hooks/useLakeServices.ts`). 호출 함수: `lakeServicesApi.{get,listChecks,runCheck,remove}`.
- **Backend**: `GET /api/v1/lake-services/{service_id}`, `GET .../checks`, `POST .../check`, `DELETE /api/v1/lake-services/{service_id}` — `backend/app/routers/lake_services.py`.
- **핵심 기능**:
  - 최근 점검 상태 + details JSON 원시 데이터 확인
  - 점검 기록(`LakeServiceCheck`)을 시간순 타임라인으로 확인
  - 즉시 재점검 실행, 인스턴스 삭제(연관 체크 이력 cascade 삭제)
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

> ℹ️ **제거된 기능 — 트러블슈팅 가이드 / 서비스 지식 연동**: 이 화면이 `ServiceEntry`(서비스별
> 가이드/히스토리) 를 함께 보여주던 카드는 PEP/APP 서비스 삭제와 함께 제거되었다.

> ℹ️ **제거된 화면 — 애플리케이션 APM (Coroot) (`/coroot` 였음)**: COROOT APM 통합은 전체
> 제거되어 라우트/페이지/백엔드 라우터가 더 이상 존재하지 않는다
> (`navConfig.ts` 주석 참고 — 재추가하지 않음). 과거 명세는 git 히스토리에서 확인.

---

## 서버·인프라 / 네트워크 / 스토리지

### DC 인벤토리 (`/dc-inventory`)

> **토폴로지 편집(2026-11)**: 첫 탭이 **토폴로지** — 도형을 끌어다 놓아 구간·랙·FA 코어 → super-spine → spine → leaf·서버를 만들고, 손잡이를 끌어 잇고, 속성 패널에서 바로 고친다. 그 뒤로 장비 목록(읽기) · 일괄 등록 · 기존 데이터 연결. 42U 정밀 배치도·장비 상세(인터페이스·케이블·IP)·경로 추적은 다음 단계 — 설계·결정은 `docs/dc-inventory/DESIGN.md`.

- **파일**: `frontend/src/pages/DcInventoryPage.tsx` (+ `components/dc-inventory/DcDeviceTable.tsx`, `DcImportPanel.tsx`, `DcLinkPanel.tsx`, `shared.ts`)
- **목적 / UX**: Excel 로 관리하던 데이터센터 물리 구간(랙·서버·ToR 스위치·패치패널·케이블·서브넷·ASN)을 한 곳에서 관리한다. 여기 등록한 장비가 서버 신원·물리 위치의 **단일 원본**이고 노드 서버스펙·인프라 토폴로지가 같은 값을 본다. 스위치·K8s 로 나가는 동작은 없다(기록만 다룬다).
- **UI 구성**:
  - 클러스터 단위 화면이 아니므로 `ClusterSidebar` 없음. `PageShell`(hub) + `PageHeader`(건수 한 줄 — 랙·장비·케이블·Prefix·랙 미배정·연결 안 된 기존 서버) + `SegTabs`(tabs) 3개.
  - **토폴로지**(`DcTopologyBoard`): draw.io 처럼 쓰는 편집기. 왼쪽 **도형 팔레트**(`topology/Palette` — FA 코어·super-spine·spine·leaf·랙·서버·구간, 캔버스로 끌어다 놓으면 자동 이름으로 바로 생성: 랙은 구간 상자 안, 서버·leaf 는 랙 위의 빈 U, 누르면 기본 위치/선택한 랙에) · 가운데 **캔버스**(`topology/Canvas` — 계층 색 띠, 구간 상자 + 클러스터 칩, 접힌 랙 카드(ToR·서버 수·U 막대, 펼치면 U 순서 장비 목록), 랙 위 leaf 칩, 상위 장비는 하위 장비 가운데 자동 정렬, 연결선 — 케이블 실선·화면에서 그은 연결 점선) · 오른쪽 **속성 패널**(`DcTopologyInspector` — 이름·역할·상태·랙/U·클러스터 즉시 저장, 구간 번호·이름·설명·클러스터 연결, 관계 목록, 자세히(`DcEntityDialog`)·삭제). 선택한 장비의 파란 손잡이를 끌거나 도구줄 **연결 모드**로 두 장비를 차례로 누르면 연결(이을 수 없는 장비는 흐려짐). 빈 곳 끌기 = 이동, 휠 = 확대/축소, 처음 열 때 화면 맞춤, 미니맵. 더블클릭/Enter = 이름 고치기, Delete = 삭제(`ConfirmDialog`), ←/→ = 상위 장비 이동(위치 저장), Esc = 해제, 우클릭 = 보조 메뉴. viewer 는 읽기 전용(사유 표시).
  - **서버 일괄 등록**(`DcServerImportPanel`): 입력 방식 토글(엑셀에서 붙여넣기 / 파일 올리기) + 양식 받기 · 붙여넣으면 바로 표(머리글마다 "→ 읽는 항목" 또는 "무시") · 미리보기(함께 만들어질 DC·구간·랙, 경고, 행별 추가·변경·오류 — 오류 맨 위) · 실행 로그(`RunLogPanel`, "로그 보기") · 확정 바(viewer 는 disabled+사유). 열: 서버구성 · 서버환경 · 호스트명 · 서버용도 · OS버전 · NW설정 · 이중화 · DC 위치 · RACK 열 · 랙 No. · 하단 위치(+ 선택 높이(U)).
  - **장비**: 호스트명·시리얼 검색, 역할 토글, "랙 미배정만", 표(호스트명·역할·장비 종류·랙·U·시리얼·클러스터·상태 — 정상 상태는 표시하지 않음).
  - **일괄 등록**: 단계 표시(파일 올리기 → 미리보기·검증 → 확정), 양식 받기·현재 데이터 내보내기, 파일 카드(건수 요약), 시트 탭(오류 건수 표시) + 판정 필터(오류·변경·추가) + 행 표(행 번호·키·판정·내용), 실행 로그(`RunLogPanel`), 확정 바.
  - **기존 데이터 연결**: 분류 탭(값이 다름 · 장비 생성 후 연결 · 바로 연결 · 호스트명 중복) + 선택 표 + 값이 다른 행의 "기존 값 사용 / 장비 값 사용" 토글 + 실행 로그.
- **Frontend**: `useDcOverview`·`useDcDevices`·`useDcLinkPreview`(`hooks/useDcInventory.ts`, 검색은 `useDebouncedValue`+`keepPreviousData`), `dcApi`(`services/api.ts`), 탭은 `?tab=`(`useUrlParam`). 확정·연결은 `postSse`(일괄 등록은 `FormData{file, sha256}`) → `applyRunEvent` 로 실행 로그에 반영, "로그 보기" 는 `useLogPref('dc-inventory-import'|'dc-inventory-link')`.
- **Backend**: `backend/app/routers/dc_inventory.py` — `GET /api/v1/dc/overview`·`/changes`·`/devices/lookup`·`/devices/{id}/detail`, 토폴로지 `GET /dc/topology`·`PUT|DELETE /dc/topology/positions` + 리소스 `zone-clusters`·`links`, 서버 일괄 등록 `GET /dc/import/servers/template.xlsx`·`POST /dc/import/servers/preview`(multipart `file` 또는 `rows_json`)·`/apply/stream`, 리소스 CRUD `/dc/{sites|halls|rack-rows|racks|device-types|devices|interfaces|cables|vrfs|prefixes|ip-addresses|asns}`, 일괄 작업 `POST /dc/devices/bulk`·`/interfaces/bulk-update`·`/cables/bulk`·`/ip-addresses/bulk`, 일괄 등록 `GET /dc/import/template.xlsx`·`POST /dc/import/preview`·`/import/apply`(+`/stream`)·`GET /dc/export.xlsx`, 연결 `GET /dc/devices/link/preview`·`POST /dc/devices/link/apply`(+`/stream`). 서비스 `services/dc_inventory/`, 모델 `models/dc_inventory.py`. **권한**: 조회·미리보기·내보내기 = 로그인 사용자, 쓰기·확정 = operator 이상, 장비 삭제·기존 데이터 연결 = admin. 화면 접근 제어 키 `/dc-inventory`(`^/dc`).
- **핵심 기능**:
  - 제약 위반은 저장 전에 사유와 함께 거부: 같은 랙 U 겹침(전체 깊이는 앞·뒤 무관, 반깊이는 같은 면만), 랙 높이 초과, 인터페이스당 케이블 1개, Prefix 밖·중복 IP, 같은 VRF 의 Prefix 겹침, 이름·호스트명·시리얼·케이블 라벨·ASN 번호 중복.
  - 일괄 등록은 upsert(키 열로 찾아 바뀐 열만 수정, 없는 행 추가, 파일에 없는 행은 그대로). 빈 칸은 값 지우기, 빼 놓은 열·시트는 건드리지 않음. 오류가 하나라도 있으면 확정 불가이고 서버도 전부 되돌린다. 확정은 미리보기한 파일과 같은 파일(sha256)이어야 한다.
  - 미리보기는 DB 를 바꾸지 않는다. 오류 행이 맨 위에 오고 시트·판정별 300행까지만 싣는다(건수는 전체).
  - 실행 로그: 미리보기는 시트별 건수와 오류 행을 줄로 남기고, 확정·연결은 서버 SSE 로 단계·시트별 진행이 실시간으로 쌓인다.
  - viewer 는 확정 버튼이 `disabled` + 사유(`useCanOperate`), 연결 적용은 admin 이 아니면 `disabled` + 사유.
  - 변경 이력(`dc_change_logs`): 생성·수정·삭제마다 이전 → 이후 값과 실행자, 일괄 작업은 같은 `batch_id`.
- **URL 상태**: `?tab=topology|devices|servers|import|link`(기본 topology). 기존 "일괄 등록" 탭은 "전체 양식 등록" 으로 이름만 바뀌었다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 노드 서버스펙 관리 대장 (`/node-specs`)

> **2026-10-15 (D-135)**: Host Facts 수집은 자체 결과 LogViewer 대신 표준 실행 로그(호스트별 줄), 클러스터 임포트는 `errors[]` 를 줄별로 남긴다.

- **파일**: `frontend/src/pages/NodeSpecPage.tsx` (+ `components/node-specs/NodeSpecEditModal.tsx`, `NodeSpecCsvUploadModal.tsx`, `NodeSpecPasteModal.tsx`, `columns.tsx`)
- **목적 / UX**: 물리 서버(호스트명, CPU/RAM/Disk, bond0/bond1 IP, OS/커널, SSD/VM 여부, 랙 위치, 현재 용도)를 자산 대장 형태로 등록·조회한다. kubeconfig 기반 클러스터 임포트, CSV 업로드/붙여넣기(엑셀), SSH Host Facts 수집(bond IP·디스크·SSD 자동판별)으로 대량 입력 부담을 줄이는 것이 핵심 목적.
- **UI 구성**:
  - `ClusterSidebar`는 `allowAll`(`allLabel="전체 (등록 + 미배정)"`) + `iconOnly` 단일선택 패턴.
  - 상단 상태별 pill(전체/운영중/예비/점검/폐기, 클릭 시 필터), 검색/역할 필터, 전체 CPU(vCPU)·메모리 합계 배지.
  - 커스텀 그리드 테이블(`useGridSelection`으로 블록 선택 + Ctrl+C TSV 복사), 셀 인라인 편집(`InlineTextCell`, SSD/VM 클릭 토글), 컬럼 리사이즈(`useColumnWidths`).
  - CSV 내보내기/템플릿 다운로드/업로드 모달, 엑셀 붙여넣기 모달(`Ctrl+V` 전역 캡처), Host Facts 수집 모달(SSH user/password/key + 노드 다중선택), 신규등록/수정 모달, 삭제 `ConfirmDialog`.
- **Frontend**: `useClusters`(사이드바), `useQuery(['node-specs', clusterId, statusFilter, roleFilter, search])` → `nodeSpecsApi.list`; `useAbortableMutation`으로 `nodeSpecsApi.importFromCluster`; `nodeSpecsApi.update/delete/collectHostFacts`; `useGridSelection`, `useColumnWidths`, `useAbortableMutation` 훅.
- **Backend**: `GET/POST /api/v1/node-specs`, `GET/PUT/DELETE /api/v1/node-specs/{id}`, `POST /api/v1/node-specs/import/{cluster_id}`, `POST /api/v1/node-specs/collect-host-facts/{cluster_id}`, `POST /api/v1/node-specs/csv/preview`·`/csv/apply` — 라우터 `backend/app/routers/node_server_specs.py`, 모델 `backend/app/models/node_server_spec.py` (`NodeServerSpec`).
- **핵심 기능**:
  - kubeconfig 임포트 시 자동수집 필드만 upsert(벤더/자산태그/랙 등 수기 필드는 보존).
  - **DC 인벤토리 연결**: 저장하면 같은 호스트명의 DC 인벤토리 장비(`device_id`)에 연결되고(없으면 랙 미배정 장비로 생성) 호스트명·시리얼·상태·클러스터·랙·U 가 그 장비와 같은 값이 된다. DC 인벤토리에 등록된 랙으로 옮길 때 U 가 겹치면 409 로 사유를 알린다. 등록되지 않은 랙 이름은 예전처럼 자유 입력으로 남는다. 같은 호스트명이 다른 클러스터 장비로 이미 있으면 자동 연결하지 않는다(`/dc-inventory` ▸ 기존 데이터 연결).
  - SSH 기반 Host Facts 수집으로 bond0/bond1 IP, lsblk 기반 SSD/디스크 종류 자동판별.
  - CSV 템플릿/업로드/미리보기(preview→apply 2단계) 및 엑셀 클립보드 붙여넣기 지원.
  - 그리드 블록 선택 + TSV 복사, 컬럼 너비 드래그 리사이즈(localStorage 영속화).
  - 상태(운영중/예비/점검/폐기)별 pill 필터 + 역할(control-plane/worker/etcd/storage/spare) 필터.
- **URL 상태(D-029)**: `?status=` · `role` · `q` · `cluster`. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 서비스 구성 (`/k8s-services`)

> **수집 단일화 · 수집 이력 · 노드 탭(2026-11-30, D-247)**: 탭 = **설정 / 노드**(CILIUM 은 **적용**) **/ 수집 이력 /**(NIC 상태 /) **버전 / 요약**. 툴바의 수집 버튼은 **「수집」 하나**(+ 마지막 수집 시각) — 서비스의 `collectKinds` 로 갈라 K8S API(`versions`·`static-pods`)는 화면 안 실행 로그로 바로, SSH 종류는 기존 수집 모달을 연다(ETCD 는 둘 다). "현재 값으로 V1 만들기" 카드·대화상자는 없앴다 — 화면 조회(`GET …/{service}`)가 기준 버전이 없고 수집 값이 있으면 V1(가져옴, 작성자 `자동 (첫 수집)`, 감사 `service_config.import` auto)을 만든다(`history.ensure_baseline`, advisory lock). 값이 없으면 `EmptyState` + 「수집」. **적용 버튼은 노드 탭에만** — 미적용 카드는 「노드 탭에서 적용」으로 이동(드리프트 배너의 '다시 적용…' 은 그대로 대화상자). 적용·재시작 실행 패널(`ApplyRunPanel`)은 모든 탭 위에 뜬다.
> - **노드 탭** `NodesView`(`GET …/{service}/nodes` — `services/service_config/nodes.py`, 30초 다시 읽기): 노드 표(체크 · 노드 · 그룹 · 적용된 버전(마지막 성공 적용) · 상태(`설정 대기 — 재시작 필요` / `드리프트 N`(키는 hover) / `마지막 적용·재시작 실패` / 최신) · 현재 값 출처·시각 · 마지막 재시작). 액션: 재시작 필요 노드 선택 · **선택 N대에 Vn 적용…** / 선택이 없으면 **{그룹} 그룹 N대에 Vn 적용…**(`ApplyDialog`, 지금 보는 그룹 범위 — 다른 그룹 노드를 고르면 비활성 + 그 그룹으로 범위 바꾸기) · CONTAINERD·KUBELET·CILIUM 은 **선택 노드 재시작…**·**롤링 재시작…**(`RestartDialog` — 한 번에 N대·배치 사이 대기·Ready 대기·실패 시 중단·cordon·drain, SSH 저장 안 함 / CILIUM 은 DaemonSet 롤아웃 제한 시간). CILIUM 은 행 하나(클러스터)와 적용·롤링 재시작 버튼. `ApplyDialog` 의 CONTAINERD·KUBELET 에 **적용 후 바로 재시작**(끄면 파일만 기록 → 노드 결과 `restart_pending` → '설정 대기 — 재시작 필요'), CILIUM 은 기존 DaemonSet 재시작 체크가 같은 역할.
> - **수집 이력 탭** `CollectHistoryView`(`GET …/history?tz_offset_min=` · `GET …/history/diff?day=` · `POST …/history/restore` — `services/service_config/history.py`): 좌 날짜별 수집(값이 바뀐 스냅샷을 브라우저 시간대 날짜로 묶음, 최근 90일 — 출처·노드 수·지금과 다른 키 수) / 우 그날 끝 시점 노드 값 ↔ 지금 노드 값 표(키 · 노드(같은 전후 값은 묶음) · 그날 값 · 지금 값 · 바뀜/그 뒤 생김/그 뒤 사라짐 — 행 색, 「바뀐 것 N / 전체」) + **이 날짜 값으로 원복…**(확인 → 바뀐 키를 그날 값(노드 간 다르면 다수 값)으로 되돌린 새 버전 저장 → 노드 탭으로. 최신 버전이 이미 그 값이면 새 버전 없이 노드 탭 다시 적용 안내). 노드 그룹 막대가 위에 보여 그룹 범위로 본다.
> - **버전 이름 = 날짜(2026-12-09)**: 보이는 버전 이름은 저장 시각 `YYYYMMDD-HH:MM`(같은 범위·같은 분이면 `.2` …, 적용 설정 `version_tz` 기본 Asia/Seoul — `services/service_config/version_label.py`, 화면 `versionName.ts`). 내부 키는 순번 `version_no` 그대로(저장 충돌 409·API 경로·실행 이력·노드 백업 `.pep-bak-v{n}`), `?version=` 은 날짜 이름(옛 순번도 받음 — `view.find_version`). 적용 실행 로그 시작 줄에 `기준 <이름> — 노드 백업 접미사 .pep-bak-v{n}` 대응을 남긴다. 아래 본문의 `V{n}` 표기는 이력이다.
> - 재시작 실행: `POST …/{service}/restart/stream`(operator, SSE) — 실행 이력 `ServiceConfigApplyRun` 에 `options.action = restart`, 버전 상태는 바꾸지 않음. CONTAINERD·KUBELET = cordon(옵션)·drain(옵션) → 재시작 명령 → `systemctl is-active` → 노드 Ready → uncordon(CONTAINERD 는 `config dump` 로 스냅샷 갱신), CILIUM = DaemonSet `restartedAt` 롤아웃(`apply._cilium_rollout`). 감사 `service_config.restart.start|finish`, `service_config.version.restore`.

> K8S 클러스터 허브 `/manager/clusters/:clusterId/services?service=<etcd|containerd|cilium|linux|kube-apiserver|kube-controller-manager|kube-scheduler|kubelet|nic>&group=<그룹 id>&version=<날짜 이름>`(**구성** 카테고리)의 서브뷰로만 마운트된다. 옛 형식 URL `/k8s-services` 는 그 뷰로 redirect. 아일랜드 패널로도 임베드(그때는 자체 `ClusterSidebar iconOnly`).

- **파일**: `frontend/src/pages/ServiceConfigPage.tsx` (+ `components/service-config/{ServiceConfigRail,ServiceConfigSections,SaveVersionDialog,VersionCompareDialog,GroupDialog,ApplyDialog,ApplyRunPanel,ApplyHistoryDialog,ApplySettingsDialog,CatalogDialog,NicStatusView,NicSettingsDialog,RegistryHostsPanel}.tsx`, `runStatus.ts`, `versionIssue.ts`, `matchNodes.ts`(그룹 패턴 미리보기), `afterModalClose.ts`, CONTAINERD certs.d 초안·렌더 `useRegistryDraft.ts`·`registryToml.ts`, 수집 모달 `components/versions/{ContainerdConfigCollectModal,EtcdSystemdModal,KernelParamsCollectModal}.tsx`)
- **목적 / UX**: 클러스터 서비스(ETCD·CONTAINERD·CILIUM·LINUX(OS)·KUBE-APISERVER·KUBE-CONTROLLER-MANAGER·KUBE-SCHEDULER·KUBELET)별 **관리 대상 설정**을 노드에서 수집된 **현재 값**과 함께 보고, **편집 → 의존 변경 즉시 표시 → 저장 전 확인 → 새 설정 버전(저장됨·미적용)** 으로 관리한다. 버전 비교·되돌리기, 일부 노드만 다른 값을 주는 **노드 그룹 재정의**, 그리고 **적용**(8개 서비스 전부 — 버전을 노드·클러스터에 실제로 반영, 실시간 실행 로그·노드별 결과·중지·적용 이력). 저장·되돌리기·그룹 변경은 DB 만 바꾸고 노드는 적용할 때만 바뀐다.
- **UI 구성**:
  - 카드 하나 안에 좌측 **서비스 레일**(아이콘+이름) + 우측 서비스 화면. 상단: 서비스 이름 · 대표 버전 칩(`VersionChip`, 여러 가지면 경고색) · `SegTabs`(설정 / 버전 / 요약, NIC 는 설정 / 상태 / 버전 / 요약, CONTAINERD 는 설정 / 레지스트리 / 버전 / 요약) · 버전 선택(`20261209-14:32 · 저장됨·미적용` …, 이전 버전을 고르면 편집 잠금) · **비교** · **적용…**(주 행동, 채움 버튼) · **현재 값 수집 ▾**(`CollectMenu` — 방식이 하나면 바로 실행, 둘 이상이면 메뉴, 항목마다 "읽기만 한다" 설명) · **⋯**(`MoreMenu` — 적용 설정·항목 관리, 수정은 admin) — (수집 방식: ETCD = K8S API + SSH(systemd), CONTAINERD = SSH, CILIUM = K8S API, LINUX = SSH, KUBE-APISERVER·CONTROLLER-MANAGER·SCHEDULER = K8S API 정적 파드 노드별(`POST /service-config/clusters/{id}/collect-static-pods`), KUBELET = SSH(`KubeletConfigCollectModal`) — 노드 설정은 바꾸지 않음, K8S API 수집·적용 로그는 헤더 아래 **통합 실행 로그 패널**(`ExecLogPanel` — 둘 다 내용이 있을 때만 수집/적용 탭, 새 실행이 시작되면 해당 탭으로 이동, 로그 보기 토글 하나 `useLogPref('service-config-run')`), SSH 수집은 아직 수집 모달 안의 실행 로그). 본문 카드는 `MacCard`, 표시 범위 줄의 집계는 비정상 수치(노드 간 다름·버전과 다름 > 0)만 경고색.
  - **컴포넌트 버전별 키**(`services/service_config/version_rules.py`): 항목마다 버전 규칙(`versions` — 이 버전부터 있음·이 버전부터 없음·대체 키·메모·버전별 값 위치)을 두고, 실행 버전은 헤더 버전 칩·「버전」 탭과 같은 감지(`component_versions` — 이미 수집된 스냅샷)에서 서비스별 구성 요소(etcd 정적 파드+systemd, kubelet, containerd 런타임, 커널, cilium agent)를 골라 판정한다(NIC 는 판정 안 함). 표 키 칸 아래 버전 규칙 줄(`1.14 이상` 등, 실행 버전에 없는 키가 설정돼 있거나 일부 노드에만 없으면 경고색 — '확인 필요'에 포함), 값이 없는 이유가 버전이면 상태 **이 버전에 없음**(중립색, 집계에도 따로). 버전별 값 위치가 있으면 그 버전 위치로 현재 값을 읽고 적용한다. 적용 계획(`version_check`)은 대상 노드 버전에 없는 키를 빼고(적용 대화상자·실행 로그에 "건너뜀 — 키 …"), 일부 노드에만 없으면 주의로 보인다. 초안 평가는 버전에 없는 키를 바꾸면 권장(`rule_type=version_range`, 저장은 막지 않음). 버전을 모르면 판정하지 않는다(숨기지 않음).
    **항목 관리**(헤더 「⋯」 메뉴 ▸ 항목 관리, `CatalogDialog` — admin 편집, 나머지는 읽기 전용): 왼쪽 항목 목록(키·버전 규칙, 끈 항목은 취소선) / 오른쪽 버전 규칙·버전별 값 위치(JSON)·기본 값 위치(서비스별 필드 — etcd 플래그·환경변수, containerd 경로 목록, kubelet 경로 …)·섹션·설명·기본값·도움말·관리 대상 켜기. 「＋」로 새 버전에 생긴 키를 추가(값 형식·선택지, 반영 방식은 서비스로 정해짐). API `GET|POST /service-config/catalog/{service}`, `PUT /service-config/catalog/items/{id}`(수정·추가 admin + 감사 로그). 시드 규칙(`catalog_seed.VERSION_RULES` — cilium `tunnel`→`routing-mode`·`tunnel-protocol`(1.14/1.15), kubelet `maxParallelImagePulls`·`containerRuntimeEndpoint`(1.27) 등)은 행의 versions 가 비었을 때만 채우고, 화면에서 지운 규칙(`{}`)은 되살리지 않는다.
  - **CONTAINERD ▸ 레지스트리 탭**(`SegTabs` 설정 / 레지스트리 / 요약, `RegistryHostsPanel`): `config_path`(보통 `/etc/containerd/certs.d`) 아래 레지스트리별 `hosts.toml`·인증서.
    좌 `MacCard` 레지스트리 목록(`_default` 맨 위, 노드 수, 상태 칩 — 인증서 D-N·버전과 다름·노드 간 다름·편집됨·삭제 예정, 정상은 중립색) + 아래 새 레지스트리 이름 입력·추가.
    우: 호스트 설정 폼(server · 호스트(미러) 반복 — 주소·capabilities pull/resolve/push·CA 경로·override_path·skip_verify(켜면 위험 칩) · 레지스트리 삭제 / 그룹 화면은 「상속」으로 재정의 해제) · hosts.toml 미리보기(저장될 내용 — 폼으로 고치면 원문 주석은 빠짐) ·
    노드 현재 값(같은 hosts.toml 끼리 묶어 「같음/다름」, 다른 묶음은 버전 대비 줄 단위 차이 펼침, 레지스트리가 없는 노드·certs.d 미수집 노드) · 파일 표(종류·크기·권한·인증서 주체·만료 D-N·노드 간 일치·버전 일치, 개인 키는 「내용 가져오지 않음」).
    편집은 설정 탭과 같은 초안·하단 저장 바(변경 N건 = 설정 값 + certs.d, 입력 오류가 있으면 저장 잠금)로 새 버전 `files` 에 담긴다(`POST …/versions` 의 `files` — 없으면 직전 버전 파일 이어받음). 노드 그룹은 레지스트리 단위로 통째 재정의.
    수집은 「SSH 로 수집」 모달의 「certs.d 함께 수집」(디렉터리 비우면 config.toml `registry.config_path` → `/etc/containerd/certs.d`, 호스트별 레지스트리·파일·만료 임박 수). 적용 대화상자: config.toml 값이 기준과 같으면 「certs.d 파일만 쓰고 cordon·재시작 안 함」, 버전에서 지운 레지스트리는 `.pep-bak-v{n}` 로 옮김, config_path 가 적용 설정 `containerd_certs_dir` 와 다른 노드 경고. 요약 탭에 「인증서 만료 임박」 표(적용 설정 `certs_expiry_warn_days`, 기본 30일).
  - **노드 그룹**(cilium 은 클러스터 값 하나라 없음): `SegTabs` 기본(나머지 노드 수) | 그룹들(노드 수) + **+ 그룹** · 그룹 편집 · 그룹 삭제(danger 확인). `GroupDialog`: 이름·노드 패턴(glob, 쉼표)·설명, 입력하면 일치 노드 미리보기. 노드는 위쪽 그룹부터 처음 일치한 그룹 하나에만, 어느 그룹에도 없으면 기본 그룹.
  - 버전이 없으면 `MacCard` "설정 버전이 아직 없습니다" + **현재 값으로 V1 만들기**. 최신이 미적용 저장본이면 `MacCard` "저장됨 · 미적용 N건"(버전·작성자·메모) + 변경 보기(비교) + 적용….
  - 검색 · `SegTabs` 표시 범위 **전체 N · 확인 필요 N · 편집 항목 N**(명사형 + 건수, 뜻은 탭 hover 툴팁. 확인 필요 = 버전과 다름·노드 간 다름·의존 규칙 결과가 붙은 항목 — '값 없음'만인 항목은 빼고 오른쪽 집계에만) · 집계.
    섹션별 `MacCard`(접기) 표 — 열 **키 · VALUE · 반영 방식 · 상태**:
    - 키: 키 이름 + 짧은 이름(label). 항목 도움말은 키 옆 ⓘ(`InfoHint`). 아래에 **의존 규칙 결과**(권장(제안값 + "제안 적용")·필수(저장 막힘 / 기존 위반 경고)·영향).
    - VALUE: 편집 입력(형식별 — bool/enum 선택, 숫자, 텍스트. 그룹 화면은 **재정의 값**, 비우면 "상속: 기본값") + ⓘ(노드 현재 값 요약·기본 그룹 값·커널·제품 기본값) + 바뀌면 강조·"이전 → 새"·행 되돌리기.
      **수치형(int·size)** 이고 설정 값이나 노드 값이 숫자면 아래에 `NumericBars` — 설정(편집, 끌기·←/→·PgUp/PgDn·Home/End, `role="slider"`)·노드(값별 줄, 다르면 경고색)·기본 막대를 위아래로, 수치는 오른쪽 가로, 눈금 0~값의 약 2배(끝까지 끌면 늘어남, 항목 `min_value`/`max_value` 가 있으면 그 범위). size 는 GiB/MiB 표시·MiB 단위. 막대 폭은 SVG.
      그 밖의 형식은 아래 줄에 노드 현재 값이 **입력 값과 다를 때만**: 모두 같은 다른 값이면 "노드 0 · 3개"(경고색), 노드마다 다르면 "노드 N가지 값" 펼침(값별 노드), 수집 값이 없으면 "노드 값 없음". 편집 중엔 초안 값과 비교한다.
  - 상시 설명 문장은 전부 ⓘ 툴팁(서비스 이름 옆 서비스 설명 · 노드 그룹 규칙 · V1 없음 카드 · 미적용/드리프트 배너 설명 · 하단 '저장' 안내 · 요약 탭 카드 설명). 본문은 값·건수·상태·결과만(DESIGN_SYSTEM §12.12-10).
  - 하단 고정 바: 변경 N건 · 의존 제안/필수 위반 수 · 변경 취소 · **저장…**(operator). 초안은 300ms 디바운스로 `POST /service-config/evaluate` 를 불러 행에 결과를 붙인다. 서비스·그룹·버전·클러스터를 바꿀 때 편집 중이면 "저장하지 않은 변경을 버릴까요?" 확인.
  - **저장 전 확인** `SaveVersionDialog`: 직접 바꾼 값 · 같이 바꾸기를 권하는 값(이 화면에서 고칠 수 있는 권장·필수, 체크해서 포함) · 지켜야 저장되는 조건(남은 위반이 있으면 저장 잠금, 다른 서비스에서 고칠 위반은 경고) · 적용할 때 일어나는 일(영향) · 변경 메모 → "V{n} 로 저장 (적용은 따로)". 409(그사이 다른 저장)면 안내 후 새로 읽기.
  - **버전 비교** `VersionCompareDialog`: 두 버전 선택 → 변경/추가/삭제 표 + "V{n} 값으로 되돌리기 (새 버전)"(확인 후 새 버전 저장).
  - **적용…**(헤더·미적용 배너·드리프트 배너의 다시 적용, operator, 편집 중이면 비활성) → `ApplyDialog`: 변경(기준 버전 대비) / 대상(LINUX·ETCD·CONTAINERD: 범위 노드(ETCD 는 멤버) 전체 또는 선택 — 선택이면 버전은 '저장됨·미적용' 으로 남음, 접속 주소 표시 / CILIUM: 클러스터 하나) / 방식(LINUX: 롤링 N대씩·배치 사이 대기·실패 시 중단·영구 파일 기록·감시 기준값 갱신 / ETCD: 한 대씩·실패 시 중단 고정, 멤버 사이 대기·정상 기동 대기·자동 복원 / CONTAINERD: 롤링·대기·실패 시 중단·cordon·drain(+제한)·Ready 대기·자동 복원 / CILIUM: DaemonSet 롤링 재시작·롤아웃 제한 시간 — 대기 기본값은 적용 설정) / 영향 / **명령**(접이식 "실행될 명령 N개" — 계획 응답 `commands`, 비밀값 없음) / SSH(LINUX·ETCD·CONTAINERD — 사용자·포트·비밀번호|개인 키·sudo, 저장하지 않음) / "실행 로그 바로 열기" → 위험 색 "N개 노드(멤버)에 적용 시작".
  - **적용 실행 화면**(§12.6.1 로그 중심, 설정 표 위): 좌 `MacCard` 제어(대상·진행 바·처리 노드 수·상태·**중지**) / 우 상단 실시간 실행 로그(SSE — 위 통합 `ExecLogPanel` 의 적용 탭, `ApplyRunPanel hideLog`, 노드별 단계 칩) / 우 하단 노드별 결과(전→후·소요·오류 — 실행 이력 행을 2초마다 다시 읽음). 끝나면 토스트 1회(한국어 상태) + 화면 무효화.
  - **변경 감지(8개 서비스)**: LINUX 는 노드 파라미터 에이전트(커널 파라미터), 나머지는 `services/service_config/watch.py` —
    CILIUM·정적 파드(ETCD·APISERVER·CONTROLLER·SCHEDULER)는 Celery Beat `service-config-watch-dispatcher` 가 감시 주기(기본 5분)마다 K8S API 로 수집(설정 버전이 있는 클러스터만),
    CONTAINERD·KUBELET 은 노드 파라미터 에이전트(1.1.0+)가 `config.toml`·`config.yaml`(적용 설정 경로)을 읽어 보고(해시가 바뀐 때만 내용), ETCD systemd 는 SSH 수동 수집 때.
    스냅샷이 바뀌면 `ServiceConfigChange` 이력 + 변경 알람 `ServiceConfigChanged`(PEP 적용은 제외), 기준 버전과 다른 값은 드리프트 알람 `ServiceConfigDrift`((서비스·노드·키) 지문, 맞아지면 닫힘).
    감시 설정(`GET|PUT /service-config/watch-settings`, admin — 켜기·주기·변경/드리프트 알람·심각도)은 설정 대화상자 '변경 감지' 구역. 요약 탭의 열린 알람·최근 변경(감지 경로 열)과 행 배지가 8개 서비스 모두에서 동작.
  - **서비스 상태**(`GET …/{service}/status`, 60초마다 다시 읽음 — 노드 파라미터 에이전트 보고 주기):
    - **레일 상태 점**(`GET /service-config/clusters/{id}/status`): 서비스 아이콘에 critical/warning 점, 사유는 `title`·`aria-label`. 정상이면 점 없음.
    - **드리프트 배너** `DriftBanner`(설정 탭, 미적용 배너 위): 이 범위 노드 값이 마지막 기준 버전(가져옴·적용됨)과 다르면 "노드 값이 V{n}(적용됨) 와(과) 다름 — 노드 N · 키 M" + 요약에서 보기 + **다시 적용…**(기준 버전·그 범위로 `ApplyDialog` 를 열고 다른 노드만 미리 고름 — `initialNodes`). 미적용 저장본은 드리프트가 아니다.
    - **행 배지** `KeySignal`(상태 칸, LINUX): 그 키의 열린 노드 파라미터 알람(심각도별 수, 확인된 알람 제외) + 24시간 안 마지막 변경("3분 전 변경 · 노드 전 → 후") → OS 파라미터 감시 변경 이력(`?tab=changes&param=<키>`).
    - **요약 탭** `ServiceSummary`: 상태(사유 문장·기준 버전·미적용·마지막 적용·마지막 수집·에이전트 무응답) / 기준 버전과 다른 노드 값(그룹별 표 + 그룹별 다시 적용) / 열린 알람(LINUX → 알람 인박스 `?cluster=&q=`) / 최근 변경 24시간(LINUX) / 최근 적용 5건(→ 적용 이력). KPI 타일 없이 문장·표.
    - 편집 중이 아니면 설정 화면 현재 값도 60초마다 다시 읽는다(편집 중엔 멈춤).
  - **버전 탭** `ComponentVersionsView`(`GET /service-config/clusters/{id}/{service}/component-versions`, 60초마다 다시 읽음 — 수집 스냅샷에서 파생, 노드에는 아무것도 안 함): 버전 차이 카드(노드 간 혼재 + Kubernetes 버전 차이 정책 — kubelet 은 API 서버보다 높을 수 없고 3 minor 까지, controller-manager·scheduler 1 minor, HA API 서버 1 minor, 기준은 가장 높은 정적 파드 API 서버 또는 `/version`) → 구성 요소별 `MacCard` 표(노드 · 버전 · 출처 · 기록 시각, 모두 같으면 접힘). 출처: 정적 파드 서비스 = `static_pod:{service}:{node}` 이미지 태그(없으면 대표 파드) · ETCD systemd = `etcd --version` · KUBELET·CONTAINERD·LINUX = Node.status.nodeInfo · CILIUM = `cilium_agent:{node}`·operator·cilium-config · NIC = `ethtool -i` 드라이버·펌웨어. 「버전 수집」(operator)은 정적 파드 서비스면 정적 파드 수집, NIC 는 SSH 수집 모달, 그 외는 K8S API 버전 수집(화면 안 `RunLogPanel`). 혼재·위반은 레일 상태 점 사유(`GET …/component-versions`)에 합치고 요약 탭 상태에 "버전:" 한 줄.
  - **적용 이력** `ApplyHistoryDialog`(요약 탭 「최근 적용 ▸ 적용 이력」): 실행 목록 → 상세(노드별 결과 + 저장된 실행 로그 `LogViewer`). **적용 설정**(헤더 「⋯」 메뉴 ▸ 적용 설정, admin 편집) `ApplySettingsDialog`: **지금 보고 있는 서비스의 구역만** 보인다(변경 감지는 서비스 공통이라 함께) — LINUX 관리 sysctl 파일(기본 `/etc/sysctl.d/99-zz-pep.conf`) · CILIUM 네임스페이스·ConfigMap·DaemonSet · 롤아웃 기본 제한 시간 · ETCD 실행 방식(auto|정적 파드|systemd)·매니페스트·env 파일·유닛·백업 디렉터리(매니페스트 디렉터리 밖이어야 함)·health 명령·정상 판정 문자열·대기 시간 · CONTAINERD 설정 파일·유닛·재시작 명령·노드 Ready 대기 시간(명령은 한 줄·제어문자 금지 검증).
  - **NIC**(9번째 서비스, `?service=nic`) — 탭 **설정 / 상태 / 요약**. 설정·요약은 다른 서비스와 같은 화면(설정 버전·비교·되돌리기·노드 그룹·드리프트 배너·변경 이력·알람). **적용…**(operator, 9개 서비스 공통 `ApplyDialog` 의 NIC 구역 — 동시 노드 수 최대 20·하위 사이 대기·재합류 대기·원복 타이머·NetworkManager 기록, SSH 저장 안 함) → 로그 중심 실행 화면. 노드마다 `services/service_config/apply_nic.py`: 현재 값 다시 읽기(SSH 수집 스크립트) → 계획(`max` 풀기·최대값 초과는 실패·`[fixed]`·미지원·값 같음 건너뜀·이중화 없는 인터페이스는 ring·채널·offload 건너뜀) → 원복 스크립트 `/run/pep/nic-rollback.sh` + `systemd-run` 데드맨 타이머 → 본딩 sysfs(해시·miimon·lacp_rate — 거부되면 영구 기록만) → 하위 하나씩 `ethtool -G/-L/-K` + `/proc/net/bonding` 재합류 대기 → 새 세션으로 다시 읽어 확인·타이머 해제 → `nmcli connection modify`(속성 확인, 재활성화 안 함). 실패하면 즉시 원복. 결과 표는 키별 `현재/최대` 전→후와 메모(NM 미관리·lacp 재기동 후 반영). 성공하면 `nic:{node}` 스냅샷을 source `apply` 로 갱신(변경 알람 없음)·버전 `applied`. 설계 `docs/02-design/nic-apply.md`.
    설정 키: `ring.rx`·`ring.tx`·`channels.combined`(값 형식 `int_or_max` — 숫자 또는 `max`, 입력 칸에 `max` 제안) · `offload.*` 6개(on/off) · `bond.xmit_hash_policy`·`bond.lacp_rate`·`bond.miimon`. 반영 방식 `하위 인터페이스 큐 재설정 (1개씩)`/`즉시 반영`.
    노드 현재 값은 `nic:{node}` 스냅샷(대상 = 본딩과 그 하위, NIC 설정에서 glob 으로 바꿀 수 있음): ring·채널은 `현재/최대`, 인터페이스마다 다르면 `ens1f0=… ens1f1=…`. 기대 값 `max` 는 `현재 = 최대` 면 일치(백엔드 `current.same_value`, 화면 `ServiceConfigSections.sameValue` 같은 규칙). V1 가져오기는 `현재/최대` 의 현재 값을 쓴다.
    현재 값 수집: 툴바 **SSH 로 수집** → `NicCollectModal`(대상 노드·동시 실행 수 기본 20·SSH 자격증명(저장 안 함) — 노드에서 조회 명령만: sysfs·`/proc/net/bonding`·`ethtool -g -l -k -i -S`, 실행 로그 `RunLogPanel` + 로그 보기 토글 `useLogPref('service-config-collect')`, 호스트별 결과·원본 출력) → `POST /clusters/{id}/collect-nic/stream`(SSE). 결과는 에이전트 보고와 같은 `node_nic_states`(source `ssh` — 보고 끊김 판정 제외) + `nic:{node}` 스냅샷. 노드 파라미터 에이전트(Rust 2.1.0 이상이면 채널 수 포함)가 있으면 1분마다 같은 경로로 들어온다(채널 수를 보고하지 않는 출처는 이전 값을 유지).
    **상태** 탭 = `NicStatusView embedded`: 노드 파라미터 에이전트·SSH 수집이 보낸 인터페이스 상태.
    헤더(노드 수·마지막 보고 · **NIC 설정**) / NIC 를 보고하지 않는 노드(구버전 에이전트 등 사유) / **경고** `MacCard`(위험·확인 필요·참고 건수, '참고 포함' 토글 — 수준 배지 · 노드·인터페이스 · 제목 · 상세 · 조치 힌트) /
    **인터페이스** 표(검색(이름 일부 또는 glob)·종류·경고만 필터와 페이지(100행)는 **서버에서** — 노드 수백 대 클러스터용 · 인터페이스(종류·상위 본딩·드라이버) · 상태 · 속도 · MTU · 본딩/LACP(모드·해시·rate·Aggregator, 하위는 Aggregator·상대 MAC) · Ring(현재/최대) · 드롭/분 · CRC·끊김 · 주요 offload · 판정).
    행을 펼치면 그때 상세를 따로 읽어(`GET …/nodes/{node}/interfaces/{iface}`) 그 행의 경고 + 드라이버·펌웨어·autoneg·본딩 하위 상태 표 + 전체 offload(ethtool -k 이름, fixed 표시) + 전체 카운터(`drv:` = ethtool -S). 판정 수준이 있으면 레일 NIC 아이콘에 상태 점.
    판정: 본딩(모드·해시 정책·LACP rate 기대 값, 링크 감시 꺼짐, 하위 다운·속도·MTU 차이, LACP 집계 실패(활성 Aggregator 밖 하위 — 하위 행에도 표시)·상대 MAC 0(협상 안 됨)·하위마다 상대 다름(MLAG 안내)) · 링크(다운, half duplex, 최소 속도, 플래핑) · VLAN MTU > 부모 · 창(기본 15분) 동안 증가한 NIC 드롭(큐별·합계 카운터 중 최대 증가분, xdp 제외 — ring 여유가 있으면 `ethtool -G` 제안)·CRC · offload 기대 값(기본 LRO off) · 노드 간 같은 이름 인터페이스의 MTU·속도·본딩 설정·offload·펌웨어 차이(다수 값 기준) · 보고 끊김.
    `NicSettingsDialog`(admin) — **「이 클러스터」/「공통 기준」 두 탭**. 공통 기준은 모든 클러스터의 기본값, 이 클러스터 탭은 항목마다 "공통 값 · 재정의/공통 따름 · 공통으로 되돌리기"를 보이고 바꾼 항목만 재정의로 저장한다(나머지는 공통을 따라 공통 기준을 바꾸면 따라간다). "관측 값으로 채우기" = 보고된 구성(본딩 모드·해시·LACP 최빈값, 최소 속도, 본딩 없으면 본딩 기준 비움)을 제안(저장 전 확인). 인터페이스 이름은 입력 불필요 — 종류로 자동 수집. 공통 탭 하단에 재정의한 클러스터 목록. 항목: 수집 켜기·인터페이스 종류·포함/제외 이름(glob — 에이전트 다음 보고부터) · 본딩/LACP 기대 값(비우면 검사 안 함) · 최소 속도·증가율 창·드롭/CRC/끊김 임계치·보고 끊김 · 노드 간 비교 · offload 기대 값 목록. · 설정 값 대상(본딩과 그 하위 | 이름 glob — 서비스 구성 NIC 설정 탭이 값을 읽는 인터페이스, 재정의 가능).
    Frontend `useNicWatch(clusterId, {q, kind, onlyFlagged, offset, limit})`(60초 다시 읽기, 이전 페이지 유지)·`useNicWatchSummary`(레일 상태 점 — `limit=0`, 요약만)·`useNicInterfaceDetail`·`useNicWatchSettings`·`useUpdateNicWatchSettings`·클러스터 재정의 훅(`hooks/useNicWatch.ts`), api.ts `nicWatchApi`. 이름이 키인 값(카운터·offload·본딩 하위)은 응답 camelCase 변환에 깨지지 않게 목록으로 받는다.
    Backend `GET /nic-watch/clusters/{id}?q=&kind=&only_flagged=&offset=&limit=`(`_cluster_scoped` — 요약·경고 앞 300건·가벼운 행, 노드 목록은 보내지 않음, 판정은 클러스터별 20초 캐시 — 설정·재정의를 바꾸면 비움) · `GET /nic-watch/clusters/{id}/nodes/{node}/interfaces/{iface}`(행 상세) · `GET|PUT /nic-watch/settings`(PUT admin, AppSetting `nic_watch.settings`, 감사 `nic_watch.settings.update`) · 클러스터별 재정의 `GET|PUT|DELETE /nic-watch/clusters/{id}/settings`(PUT·DELETE admin, AppSetting `nic_watch.cluster_overrides`, 감사 `nic_watch.cluster_settings.update|clear`, 에이전트 보고 응답의 수집 대상과 판정이 모두 실효 기준=공통+재정의) · `GET /nic-watch/clusters/{id}/observed`(기준 제안) · `GET /nic-watch/overrides` — `routers/nic_watch.py`, 수신은 `POST /node-params/agent/report` 의 `nic`(실패해도 파라미터 보고는 성공, 응답 `nic` 에 수집 대상), 저장 `services/nic_watch/service.py`(`NodeNicState`, 5분 간격 카운터 표본 — 카운터 말고 바뀐 게 없으면 5분 동안은 받은 시각만 갱신), 판정 `analyze.py`(조회 때마다 실효 기준 = 공통 + 클러스터 재정의 + NIC 설정 버전 값으로 다시 계산), 제안 `learn.py`, 에이전트 `agent-rs/src/nic.rs`(Python `node_param_agent/nic.py` 와 같은 보고 계약).
  - 모달을 닫으며 URL 쿼리를 바꾸는 동작(그룹 만들기·삭제, 버리고 이동)은 `afterModalClose` 로 모달 history 기록이 회수된 뒤에 한다(`common/modalHistory.ts` 의 `history.back()` 이 바꾼 쿼리를 되돌리던 문제).
- **Frontend**: `useServiceConfigServices`, `useServiceConfigView(clusterId, service, version, groupId)`, `useServiceConfigEvaluate`(디바운스 초안), `useSaveServiceConfigVersion`, `useServiceConfigCompare`, `useRevertServiceConfig`, `useSaveServiceConfigGroup`·`useDeleteServiceConfigGroup`, `useImportServiceConfig`, `useInvalidateServiceConfig`(`hooks/useServiceConfig.ts`), `useUrlParams({service, version, group})`, `useDebouncedValue`. api.ts `serviceConfigApi.*` — 설정 값은 `[{key, value}]` 목록으로 보낸다(요청 인터셉터가 객체 키를 snake_case 로 바꿔 `SystemdCgroup` 같은 키가 망가지므로).
- **Backend**: 라우터 `backend/app/routers/service_config.py`(`_cluster_scoped`):
  - `GET /api/v1/service-config/services` · `GET /service-config/clusters/{id}/{service}?version=&group_id=` · `POST …/{service}/import`(operator, 409/422).
  - `POST /service-config/evaluate`(본문 `{cluster_id, service, group_id, values:[{key,value}]}` — 읽기라 경로가 아니라 본문으로 클러스터를 받고 핸들러가 read 판정, viewer 가능).
  - `POST …/{service}/versions`(`{base_version_no, group_id, values, note}` — 낙관적 잠금 409, 필수 위반 422 `{message, violations}`, 바뀐 것 없음 422, 이전 미적용 저장본은 `superseded`) · `GET …/{service}/versions/compare?a=&b=&group_id=` · `POST …/{service}/versions/{n}/revert?group_id=` · `POST|PUT|DELETE …/{service}/groups[/{group_id}]`(DELETE 는 그룹 버전도 함께). 쓰기는 operator + 감사 `service_config.version.save|revert`·`service_config.group.*`.
  - 적용: `GET …/{service}/apply/plan?version=&group_id=`(미리보기) · `POST …/{service}/apply/stream`(operator, SSE — 시작 전 검증은 일반 HTTP 오류: 409 실행 중·422 SSH 자격증명 없음(LINUX·ETCD·CONTAINERD)/대상 없음. ETCD 는 서버가 1대씩·실패 시 중단으로 고정. 첫 이벤트 `{type:"run", run_id}`) · `GET …/{service}/apply-runs`·`…/apply-runs/{run_id}` · `POST …/apply-runs/{run_id}/stop`(operator) · `GET|PUT /service-config/settings`(PUT admin, AppSetting `service_config.settings`) · 상태 `GET /service-config/clusters/{id}/status`(서비스별 수준·사유) · `GET …/{service}/status`(드리프트 행·열린 알람·키별 신호·최근 변경·최근 적용 — 읽기, viewer 가능, 알람·변경 조회 실패는 `errors` 로 fail-safe). 감사 `service_config.apply.start|finish|stop`·`service_config.settings.update`(자격증명 제외).
  - 적용 동작(`services/service_config/apply.py`): 요청 안 SSE 실행(자격증명이 Celery 브로커·DB 에 남지 않게) — 클라이언트가 끊겨도 끝까지 돌고 배치마다 `ServiceConfigApplyRun` 에 커밋. LINUX = 노드마다 SSH 로 적용 전 값 읽기 → 관리 파일 백업(`<file>.pep-bak-v<기준>`) → 관리 파일 통째 기록(키·값 문자 검증, heredoc) → `sysctl -p`(영구 기록 끄면 `sysctl -w`) → 다시 읽어 확인, 배치·대기·실패 시 중단·중지(배치 사이에서 확인), 범위 전체 성공이면 OS 파라미터 감시 규칙을 적용 값(`eq`, `created_by="service-config"`)으로 갱신(기본 범위는 그룹이 재정의한 키 건너뜀). CILIUM = K8S API 로 cilium-config 바뀐 키만 patch → DaemonSet `restartedAt` 롤링 재시작 + 롤아웃 대기(제한 시간) → 다시 읽어 확인 → `cilium_config` 스냅샷 갱신. ETCD·CONTAINERD = `apply_nodes.py`: ETCD 는 대상(정적 파드면 K8S API `component=etcd` 파드의 노드·hostIP, 아니면 수집 호스트) 전 멤버 health 사전 점검(하나라도 비정상이면 시작 안 함) → 한 대씩 방식 판별 → 백업(설정 백업 디렉터리) → 매니페스트 `- --flag=값` 줄 / env 파일 `ETCD_*` 줄 단위 편집(YAML·env 재해석 확인, systemd 는 ExecStart 에 같은 플래그가 있으면 거부) → kubelet 재기동 / `systemctl restart` → 실행 중 프로세스 플래그·환경변수 + health 확인, 실패 시 백업 복원 후 나머지 건너뜀. CONTAINERD 는 노드마다 config.toml 읽기 → 줄 단위 TOML 편집(경로는 노드에 있는 후보 → 파일 version 2/3 에 맞는 후보, tomllib 재해석 확인) → cordon(·drain: DaemonSet·미러 파드 제외 eviction) → 백업·기록 → 재시작 명령 → `systemctl is-active` → `containerd config dump` 로 값 확인 → 노드 Ready 대기 → uncordon, 실패 시 복원·재시작(복원이 안 되면 cordon 유지), 성공 노드는 `containerd_config:{host}` 스냅샷 갱신. K8S API 를 못 쓰면 cordon·Ready 대기 없이 SSH 만으로 진행. 범위 전체 성공이면 버전 `applied`. KUBE-APISERVER·CONTROLLER-MANAGER·SCHEDULER = ETCD 정적 파드 경로와 같은 흐름(대상 = `component=<서비스>` 파드의 노드·hostIP, 전 노드 health 사전 점검 → 한 대씩 `<매니페스트 디렉터리>/<서비스>.yaml` 플래그 줄 편집 → 실행 중 프로세스 플래그(`pgrep -f`) + health(`/livez`·`:10257/healthz`·`:10259/healthz`) 확인 → 실패 시 복원·중단). KUBELET = 노드마다 KubeletConfiguration YAML 편집(중간 맵 생성, 재해석 확인 — 주석은 사라짐) → 백업·기록 → 재시작 명령 → `systemctl is-active` → 노드 Ready 대기 → `/api/v1/nodes/<노드>/proxy/configz` 로 실효 값 확인(못 읽으면 파일) → 실패 시 복원·재시작, 성공 노드는 `kubelet_config:{host}` 스냅샷 갱신(cordon 없음).
  - 서비스 `services/service_config/`(`catalog_seed` 설정·의존 규칙 시드 · `current` 스냅샷 → 노드별 현재 값 · `rules` 의존 규칙 평가(순수 함수, rule_type 고정 집합) · `view` 화면 조립·V1·평가·저장·비교·되돌리기·그룹 · `apply` 적용 계획·실행 명령 목록·LINUX/CILIUM 실행·설정 · `apply_nodes` ETCD/CONTAINERD/컨트롤 플레인 정적 파드/KUBELET 실행 + 순수 편집 함수 · `collect` 정적 파드 노드별 수집 · `status` 서비스 상태 — 드리프트(기준 버전 = 기본 가져옴·적용 버전 + 그룹 마지막 적용 재정의)·에이전트 알람/변경 신호·수준 판정(critical 알람 > 드리프트·warning 알람·마지막 적용 실패/일부·에이전트 무응답)). 모델 `models/service_config.py`(`ServiceConfigItem`·`ServiceConfigRule`·`ServiceConfigGroup`·`ServiceConfigVersion` — 그룹 버전은 재정의 값만 · `ServiceConfigApplyRun` 적용 실행 이력, 로그성 365일).
  - 현재 값 출처: ETCD `static_pod:etcd:{node}`(노드별, 있으면 우선) · `etcd`(대표 파드) + `etcd_systemd:{host}`, KUBE-APISERVER 등 `static_pod:{서비스}:{node}` 우선 → 버전 수집 대표 파드 1개(`kube_apiserver` 등), KUBELET `kubelet_config:{host}`(`config_content` YAML 평탄화), CILIUM `cilium_config`, LINUX `node_params:{node}` 우선 → `kernel_params:{host}`, CONTAINERD `containerd_config:{host}`(`versions.py` `collect-containerd-config`). 컴포넌트별 최신 스냅샷만.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### K8S 인스펙터 (`/manager/clusters/:id/inspector`)

- **보기 전환**(2026-12-15 재설계): 머리 오른쪽 SegTabs 「실행 | 항목 | 그룹 | 실행기 | 노드」(`?scope=run|items|groups|exec|node`, 기본 run). 보기를 바꾸면 다른 보기 쿼리를 지운다(`BLANK_PARAMS`). **노드** = 옛 노드 인스펙터 검사(`NodeInspectorView`, 아래 「노드 인스펙터」 절 그대로 — 노드 보기에서만 머리에 「노드 추가 전」·「검사 관리」). 옛 허브 뷰 `node-inspector` 는 `inspector?scope=node` 로 redirect. 허브 탭 배지는 최근 인스펙터 실행 요약(실패 / 경고+수집 실패).
- **파일**: `frontend/src/pages/K8sInspectorPage.tsx`(셸) · `components/k8s-inspector/{RunTab,ItemsTab,ItemEditor,GroupsTab,GroupDialog,ExecutorsTab,InspectorCells,NodeInspectorView}.tsx`·`inspectorMeta.ts`·`nodePanel.ts` · `hooks/useInspector.ts` · api.ts `inspectorApi.*`(허브 뷰 `inspector`, 접근 권한은 `/node-inspector`).
- **목적 / UX**: 클러스터의 **LINUX OS · K8S · OS HW · 코어 서비스 · 운영 체계**를 4가지 실행기로 점검하는 검사기. 실행기 = **Bash**(노드 SSH 묶음 스크립트) · **Ansible**(PEP 워커 → 노드, 조회 모듈만) · **Python**(PEP 워커 격리 하위 프로세스, 내장 판정기 또는 `check(ctx)` 코드) · **K8S API**(api-server GET 만). 점검 항목 = 명령 + 통과 조건(출력 해석 → 연산자 → 기준값, 노드 간 같음 포함). 항목은 여러 **그룹**에 속하고 그룹 단위로 실행한다 — 기본 그룹 DAY0~3(단계 게이트) · 노드 추가 전 · 정기 점검 + 사용자 그룹. 실행은 전부 조회만 한다.
- **UI 구성**(§12.6.1):
  - **실행**(`RunTab`): 좌 실행 조건 — 그룹 체크 표(기본 = 현재 단계, `?groups=`, 행에 문제 수·통과 n/m·「현재」) · 영역·실행기 거르기 · SSH 접속(계정·포트·비밀번호|개인 키·sudo — Bash·Ansible 항목이 있을 때만, 저장 안 함, 없으면 해당 항목은 수집 실패) · DAY 전환 게이트(실패 목록·경고 확인 체크) · 하단 고정 「실행 · N개」/「중지」·「DAYn 전환」(operator). 우 머리 SegTabs 결과|이력(`?view=`) — 결과: **진행 단계 레일**(실행기 순서 K8S API → Python → Bash → Ansible, 단계 점 대기 회색 · 진행 중 회전 · 완료 초록 · 문제 빨강, 단계 아래 n/m, 전체 진행 막대 + 실패·경고·수집 실패 합계) + 결과 시트(문제 먼저, 「정상 N개」 접기, 행 = 상태·항목·영역·실행기·대상·결과·통과 조건·그룹, 펼치면 노드별 값·조치) / 이력: 실행 표(#·시각·그룹·요약·실행자). 실행 중 오류 줄은 끝에 토스트 한 번(항목 판정은 표에 보이므로 토스트 안 함).
  - **항목**(`ItemsTab` + `ItemEditor`): 좌 시트(검색·영역·실행기·그룹 거르기 `?item=&area=&ex=&group=`, 열 = 항목·영역·실행기·**명령**·**통과 조건**·그룹, 여러 개 골라 「그룹에 넣기」, JSON 내보내기·가져오기(검증 → 적용 대기 줄 → 적용, 전부 아니면 무)) / 우 편집기 — 이름·영역·대상(노드 glob)·그룹 칩·실행기 SegTabs · 실행기별 입력(Bash 명령 / Ansible 작업 YAML / Python 내장 판정기 또는 코드(관리자) / K8S API 경로·쿼리·이름 경로) + **파일 가져오기**(실행기별 확장자, 끌어 놓기, 가져오면 서버 검증) · 통과 조건(해석·연산자·기준값 + 미리보기 문장)·심각도·조치 · 「시험」(저장 안 함, 노드 표본 값) · 저장·삭제(기본 항목은 삭제 대신 끔).
  - **그룹**(`GroupsTab` + `GroupDialog`): 그룹 시트(항목 수·통과·실행기별 수·전환 관문) · 고치기(이름·설명·항목 체크) · 「실행」(실행 보기로 그 그룹 선택). DAY 그룹은 삭제 불가.
  - **실행기**(`ExecutorsTab`): 실행기 시트(실행 위치·연결·항목 수·켜짐) + 고른 실행기 설정 폼(Bash 접속 주소·동시 접속·제한 시간 / Ansible 바이너리·forks / Python 인터프리터 / K8S API 제한 시간, 저장은 admin).
- **Backend**: `backend/app/routers/inspector.py`(`_cluster_scoped`) — `GET /inspector/meta` · `GET /inspector/items`(항목+그룹) · `POST /inspector/items/validate` · `POST|PUT|DELETE /inspector/items[/{key}]`(operator, Python 코드 작성·변경은 admin) · `POST /inspector/items/import`(전부 검증 뒤 적용) · `POST|PUT|DELETE /inspector/groups[/{key}]`(DAY 그룹 삭제 409) · `GET|PUT /inspector/executors`(PUT admin, AppSetting `inspector.executors`) · `GET /inspector/clusters/{id}`(단계·결과·그룹 통계·마지막 실행) · `POST …/runs`(operator, SSE log·step·item·result — 본문 groups·item_keys·ssh(SecretStr, 저장·감사 제외)) · `POST …/test`(저장 안 함) · `GET …/runs`·`/runs/{run_id}`(cmd 줄은 관리자만) · `POST …/advance`(게이트 — 실패 또는 미확인 경고면 409). 서비스 `services/inspector/`(`catalog` 기본 항목·그룹 시드, `evaluate` 해석·판정 순수 함수, `executors` 4 실행기 + 검증(쓰기 명령·모듈·import·경로 차단), `settings`, `service` 실행·게이트). 모델 `inspector_items`·`inspector_groups`·`inspector_results`·`inspector_runs`(로그성 — 백업 LOG_TABLES·보존 365일). 단계 상태는 `lifecycle_cluster_states` 를 같이 쓰고 DevOps Manager 생명주기 개요는 인스펙터 DAY 그룹 결과로 센다. 감사 `inspector.run`·`.advance`·`.item.{create|update|import|delete}`·`.group.*`·`.executors.update`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 노드 인스펙터 (`/node-inspector`)

> **K8S 인스펙터로 옮겨 합쳤다(2026-12-12)** — 별도 허브 탭은 없고 K8S 인스펙터 `/manager/clusters/:clusterId/inspector?scope=node`(「노드」 보기)로 연다. `/node-inspector` 와 옛 허브 뷰 `…/node-inspector` 는 그리로 redirect(NAV_MAP 키 `/node-inspector` 는 K8S 인스펙터 접근 제어용, 표시 이름 「K8S 인스펙터」). 아래는 노드 보기의 구성이다.

- **파일**: `frontend/src/components/k8s-inspector/NodeInspectorView.tsx`(셸·머리 버튼은 `pages/K8sInspectorPage.tsx`) (+ `components/node-inspector/{ValidationsTable,ValidationStatusIcon,NodesTab,VersionMatrixTab,HistoryTab,SshAccessFields,ChecksManager,CheckEditor,CheckTestPanel,PrejoinWizard}.tsx`·`sshAccess.ts`·`checkForm.ts`, 공용 `components/common/StepRail.tsx`)
- **목적 / UX**: 한 번 실행으로 클러스터 노드 전체의 **OS 기준 준수·노드 간 일관성**(kubelet·컨테이너 런타임·kube-proxy·PEP 에이전트 버전, 커널·OS 일치, sysctl 기준 + SSH 를 켜면 이름 해석·시간 동기·시계 차이·시간대·스왑·THP·nofile·디스크·inode·필수 명령)을 CM Inspect Hosts 처럼 「상태 | 결과」 표로 본다. 노드를 바꾸지 않는 조회형이라 확인 모달 없이 실행한다. 조치 명령은 보여 주고 복사만 한다(실행하지 않음).
- **UI 구성**(실행 → 결과 패턴 §12.6.1): 좌 **실행 조건**(320px — 모드 `정기 점검|업그레이드 전` · 검사 그룹 칩(비우면 전부, 켜진 검사 수) · 대상 노드 glob · 유지보수 중 노드 포함 · **SSH 수집**(`SshAccessFields` — 켜면 계정·포트·비밀번호|개인 키·sudo, 고른 검사 중 SSH 검사 수. 접속 정보는 요청에만 싣고 저장 안 함, 클러스터를 바꾸면 지움, 켰는데 비밀번호·키가 없으면 실행 비활성 + 사유. 끄면 SSH 검사는 「해당 없음」) + 하단 고정 「인스펙터 실행」/「중지」) / 우 **실행 단계** 레일(`StepRail` — 대상 확인 → 사실 읽기 → SSH 수집 → 판정 → 결과, 단계 아래 값 1줄, 서버 `step` 이벤트만 봄) + **검사 결과** 카드. 실행 로그 화면은 없다 — 실행 실패와 실행 중 오류 줄은 오류 토스트(사유 한 줄) 한 번(`useRunLog`), 관리자 CMD 줄은 실행 기록에만 남는다(2026-12-15).
  - 검사 결과 카드: 제목 옆 `#실행번호 · 직전 #N 대비 새로 x · 해소 y · 확인자`, 우측 「경고 N건 확인」(실패 0·경고 있음·미확인일 때만) · 다시 판정(저장된 사실을 현재 정의로) · 텍스트 보고서 · JSON 내보내기. `SegTabs mode="tabs"` 4개(URL `?tab=results|nodes|versions|history`) + 결과 탭의 「문제만 보기」(`?filter=problem`). 이력에서 연 실행은 `?run=<id>`.
  - **검사 결과**: 모든 검사 행(통과 포함), 실패 → 수집 실패 → 경고 → 통과 → 해당 없음 순(서버 정렬). 상태 아이콘 SVG 5종(통과·해당 없음은 중립색). 결과 = 서버가 만든 문장, 검사 ID·제목은 문장 hover. 경고·실패 행은 배경 강조 + 해당 노드 + 인라인 조치 명령 1줄(복사) + 「새로 N」 배지 + 「자세히 보기」(기준 · 판정 노드 수 · 노드별 값·판정 · 조치/영구 명령 복사).
  - **노드 추가 전**(`?mode=prejoin`, 헤더 「노드 추가 전」 ↔ 「실행 화면」, `PrejoinWizard`): 같은 실행 → 결과 배치 — 좌 마법사 단계 레일(`StepRail` — 노드 지정 → 접속 정보 → 검사 → 노드 그룹, 끝난 단계로 돌아가기) + 단계별 입력 + 하단 게이트·실행 바 / 우 단계 결과(확인·검사 실패는 오류 토스트). ① 호스트 패턴(`wk-[09-12].dc1…`, IP 범위, 최대 200대)·SSH 포트 → 「확인」(SSE — 이름 해석·포트 응답·이미 클러스터 노드인지, 노드에 로그인 안 함) 표에서 사용할 호스트 고름 ② `SshAccessFields`(항상 켬, 저장 안 함) ③ 「검사 실행」(SSE, mode prejoin — K8S·에이전트 검사는 해당 없음, SSH 검사만, 이름 해석은 기존 노드도 상대) → `ValidationsTable` ④ 서비스 구성 노드 그룹(서비스별 처음 일치 그룹)과 새 호스트 일치 표 → 「완료」(결정·확인자 기록). **게이트(D10)**: 실패가 있거나 새 호스트를 한 대도 못 읽으면 「계속」 불가(`role="alert"` 사유), 경고·수집 실패만 있으면 「경고·수집 실패 N건 확인」 체크(=ack, 확인자 기록) 뒤 계속.
  - **업그레이드 전 게이트**: 보고 있는 실행이 업그레이드 전이면 결과 탭 위에 「업그레이드 준비 — 됨/안 됨 · 사유」 1줄(실패 0 · 경고·수집 실패 확인 · 설정 `gate_max_age_hours`(기본 24) 안). 「경고 N건 확인」 = 경고 + 수집 실패 수, 다시 판정으로 늘면 다시 확인할 수 있다.
  - **검사 관리**(`?panel=checks`, 헤더 「검사 관리」 ↔ 「실행 화면」): 3열 — 좌 **검사 목록**(검색·`전체|기본|직접 추가|재정의|꺼짐`·그룹별, 출처 배지) / 중 **편집기**(`CheckEditor` — 무엇을 읽나(사실 경로·SSH 조회 명령·출력 해석) · 판정(연산자·기준값·실패 기준·params JSON·심각도) · 대상(노드 glob·모드·켜기) · 결과 문장 · 조치, 기본 검사는 사실·명령·해석·범위·연산자·그룹 잠김. 입력 중 400ms 서버 검증 — 쓰기 명령은 「쓰기 명령 포함 — 저장 불가」. 하단 저장 범위 `이 클러스터(재정의·전용) | 공통(관리자)`, 삭제·재정의 해제·기본값으로는 확인 모달) / 우 **시험 실행**(`CheckTestPanel` — 노드 1대(노드 간 검사는 전부)에 저장 전 편집 내용으로 돌려 판정·노드별 값·원래 출력을 보여 줌, 저장 안 함. 오류는 토스트, SSH 검사는 `SshAccessFields`). SSH 명령 원문은 관리자만 보고 고친다.
  - **노드별**: 노드 · 비교 묶음 · 실패/경고/수집 실패 수 · 걸린 검사 · 사실 출처, 유지보수 제외 노드는 사유. **버전**: 구성 요소 × 버전 × 노드 수 · 노드(소수 값만 경고색). **이력**: 실행 번호 · 모드 · 시작 · 결과 · 직전 대비 · 요청자.
- **Frontend**: `useNodeInspectChecks`, `useNodeInspectRuns`, `useLatestNodeInspectRun`, `useNodeInspectRun`, `useReevaluateNodeInspectRun`, `useAckNodeInspectRun`, `useSaveNodeInspectCheck`·`useDeleteNodeInspectCheck`·`useResetNodeInspectCheck`, `useNodeInspectGate`·`usePrejoinGroups`·`usePrejoinComplete`(`hooks/useNodeInspector.ts`, 성공·실행 뒤 `['node-inspector']` 무효화). api.ts `nodeInspectorApi.*`. 실행은 `streamLogged`(+`onEvent` 로 단계 레일 갱신) + `nodeInspectorApi.runStreamUrl`. 허브 안에서는 `useK8sHub()` 의 clusterId.
- **Backend**: `backend/app/routers/node_inspector.py`(`_cluster_scoped`) — `GET /node-inspector/clusters/{id}/checks` · `POST …/runs/stream`(operator, SSE log·step·result, 본문 `ssh`{username·port·password|private_key(SecretStr)·use_sudo} 는 options·감사에서 빠지고 실행 기록에는 `_ssh`{used·port·sudo·auth·ok·total} 만. SSH 수집 = 노드당 접속 1번: `date +%s%N`(시계 차이) + `sudo -n bash -s` 로 묶음 스크립트(`script.build`, 조회 전용 검사 `validate_command`) — 관리자 로그에는 구간 명령 1번·노드별 접속 줄) · `GET …/runs`·`/runs/latest`·`/runs/{run_id}` · `GET …/runs/{run_id}/report.txt`·`/report.json`(공유용 — 실행 로그·사실 원본 제외) · `POST …/runs/{run_id}/re-evaluate`·`/ack`(operator, 실패 있으면 409) · 게이트 `GET …/clusters/{id}/gate?mode=preupgrade|prejoin&run_id=`(read — `state` none·blocked·needs_ack·stale·ready, `services/node_inspector/prejoin.gate`) · 노드 추가 전 `POST …/prejoin/resolve`(operator, SSE — 패턴 전개·getaddrinfo·TCP 포트, cmd 줄) · `POST …/prejoin/stream`(operator, SSE — 본문 hosts[{name,address}]·ssh 필수, Run `source=prejoin`·`options._prejoin.hosts`) · `GET …/prejoin/groups?hosts=` · `POST …/runs/{run_id}/prejoin/complete`(operator, 게이트 통과일 때만 — `_prejoin.decision`{by·at·group_ids}). `runs/latest` 는 노드 추가 전 실행을 빼고 고른다. 쌍 검사(이름 해석 `{peers}`)는 대상이 `ssh_peer_max`+1 대 이하면 모든 쌍, 넘으면 이름순 고리 이웃 `pair_sample` 대(결정적, `cross.pair_sample`) · 검사 정의: `POST /node-inspector/checks/validate`(입력 중 검증 — `errors`·`command_reasons`) · `POST|PUT|DELETE /node-inspector/checks[/{check_id}]`·`POST …/{check_id}/reset`(공통, admin — 기본 검사는 삭제 409·잠긴 필드 422) · `POST|PUT|DELETE /node-inspector/clusters/{id}/checks[/{check_id}]`(operator — 클러스터 재정의·전용 검사) · `POST …/clusters/{id}/checks/{check_id}/test`(operator, SSE — 저장 안 함, 본문 `node`·`draft`·`ssh`). 쓰기 명령이 든 정의는 저장 422, 비관리자가 명령을 바꾸면 403, `checks` 응답의 `command` 는 관리자에게만(`has_command`·`locked_fields`) · `GET|PUT /node-inspector/settings`(PUT admin). 판정은 `services/node_inspector/`(`evaluate` 순수 함수). 감사 `node_inspector.run`·`.reevaluate`·`.ack`·`.settings.update`·`.check.{create|update|override|delete|reset|test}`(바뀐 필드 이름만)·`.prejoin.{resolve|run|complete}`.
- **연동**: 심층 점검 `node_inspector`(`registered_checks/node_inspector_checker.py`)가 같은 엔진을 SSH 없이 돌린다 — 점검 매트릭스 cron·점검 항목 실행·점검 결과 리뷰(`DeepCheckResult`)에 자동 포함되고, 실행마다 이 화면 이력에 `source=matrix`(요청 「점검 매트릭스」)로 남는다. 점검 항목 행의 「결과 보기」가 이 탭으로 온다. 파라미터 mode·groups·node_glob·include_maintenance, 임계 error_status(수집 실패만 있을 때 상태).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### OS 파라미터 감시 (`/os-param-watch`)

> K8s 클러스터 허브 `/manager/clusters/:clusterId/os-param-watch`(**점검** 카테고리)의 서브뷰로만 마운트된다. 옛 형식 URL `/os-param-watch` 는 그 뷰로 redirect. 아일랜드 패널(`panelRegistry`)로도 임베드된다(그때는 자체 `ClusterSidebar iconOnly`).

- **파일**: `frontend/src/pages/NodeParamWatchPage.tsx` (+ `components/node-param-watch/{NodeParamNodesCard,NodeParamChangesCard,NodeParamRulesCard,NodeParamRuleDialog,NodeParamInstallCard}.tsx`)
- **목적 / UX**: 노드마다 떠 있는 **노드 파라미터 에이전트(DaemonSet)** 가 보고한 커널 파라미터(sysctl)를 보고, 값 변경·기준값 위반·런타임↔영구 설정(`/etc/sysctl.d` 등) 불일치·에이전트 무응답을 확인한다. 알람 자체는 백엔드가 **알람 인박스**(`/alerts`, source `node-param-agent`)로 보낸다 — 이 화면은 상태·이력·규칙·설치 화면이고 **실행 버튼이 없다**(수집은 에이전트가 한다). SSH 로 읽는 서비스 구성 LINUX(OS) 「현재 값 수집」과 달리 자격증명이 필요 없다.
- **에이전트 1.1.0**: 커널 파라미터에 더해 서비스 구성 변경 감지용 설정 파일(containerd `config.toml`·kubelet `config.yaml` — 보고 응답 `files` 로 경로를 받음)을 읽어 보고한다. 설치 매니페스트(`GET …/manifest`)는 그 디렉터리(`/etc/containerd`·`/var/lib/kubelet`, 적용 설정 경로 기준)를 읽기 전용으로 추가 마운트한다 — 이미 설치한 에이전트는 재배포해야 한다.
- **UI 구성**: `PageHeader`(우측 "알람 인박스" 링크) + `SegTabs mode="tabs"` 4개. 탭·키 필터는 URL 쿼리(`?tab=nodes|changes|rules|install&param=<키>` — 서비스 구성 행 배지·요약에서 바로 연결).
  - **노드 상태**: `MacCard` 표 — 노드(IP) · 에이전트(보고 중/보고 지연/무응답/보고 없음 + 마지막 보고 상대시각·버전·읽기 오류) · 기준 위반 · 영구 설정 불일치 · 마지막 변경 · 목록에서 지우기(operator, danger 확인). 행을 펼치면 파라미터별 현재 값 · 영구 설정(값을 정한 `파일:줄`) · 기준 · 판정. 검색·"문제 있는 노드만". 보고한 노드가 없으면 `EmptyState` → 에이전트 설치 탭. 정상은 중립색, 비정상만 상태색. 탭 라벨에 문제 노드 수.
  - **변경 이력**: 감지 시각 · 노드 · 파라미터 · 이전→새 값(생김/사라짐) · **변경 구간**(마지막으로 같은 값을 본 시각 이후) · 출처(에이전트/SSH 수집 — `kernel_param_drift` 점검이 남긴 이력도 함께).
  - **감시 규칙**: 파라미터 · 범위(공통/이 클러스터, 클러스터 규칙에 가려진 공통 규칙 표시) · 적용 노드 glob · 기준(변경만 추적/=/≠/≥/≤/다음 중 하나) · 심각도 · 알람 종류 · 사용. 추가·편집 `NodeParamRuleDialog`(shadcn Dialog), 삭제 `ConfirmDialog`(danger). 쓰기는 `useCanOperate` 비활성 + 사유, 공통 규칙은 admin 만(사유 표시).
  - **에이전트 설치**: 이 클러스터 UUID·PEP 주소·이미지를 채운 **설치 매니페스트**(Namespace+Secret+DaemonSet, 토큰은 자리표시자) 복사·내려받기 + 토큰 설정 여부 배지 + 권한 설명. 아래 **에이전트 설정**(admin) — 보고 주기(초)·무응답 알람(분)·에이전트 이미지·네임스페이스·PEP API 주소·TLS 검증.
- **Frontend**: `useNodeParamNodes`/`useNodeParamChanges`(30초 폴링), `useNodeParamRules`, `useNodeParamManifest`, `useNodeParamSettings`, `useSaveNodeParamRule`/`useDeleteNodeParamRule`/`useDeleteNodeParamAgent`/`useUpdateNodeParamSettings`(`hooks/useNodeParamWatch.ts`, 성공 시 `['node-params']` 전체 무효화). api.ts: `nodeParamWatchApi.*`. 허브 안에서는 `useK8sHub()` 의 clusterId.
- **Backend**: 라우터 `backend/app/routers/node_param_watch.py`.
  - 수신(`ingest_router`, **JWT 없음**): `POST /api/v1/node-params/agent/report` — Bearer `NODE_PARAM_INGEST_TOKEN`(**미설정 시 503 fail-closed**, 불일치 401, 클러스터 없음 404). 응답 `{interval_sec, params[], changes, violations, mismatches, alerts_opened, alerts_resolved}` — 에이전트는 응답의 감시 목록·주기로 다음 보고를 한다(대상 편집 = 이 화면).
  - JWT(`_cluster_scoped`): `GET /node-params/clusters/{id}/nodes` · `/changes` · `/manifest`, `DELETE /node-params/clusters/{id}/agents/{agent_id}`(operator), `GET/POST /node-params/rules` · `PUT/DELETE /node-params/rules/{id}`(operator, 공통 규칙은 admin, 클러스터 규칙은 그 클러스터 operate), `GET/PUT /node-params/settings`(PUT admin). 감사 `node_params.rule.*`·`node_params.agent.delete`·`node_params.settings.update`.
  - 서비스 `services/node_param_watch/`(`rules` 순수 판정 · `service` 보고 처리·상태·워치독·기본 규칙 시드 · `settings` AppSetting `node_param_watch.settings` · `manifest`). 모델 `models/node_param_watch.py`(`NodeParamWatchRule`·`NodeParamAgent`), 값 이력은 `cluster_config_snapshots`(component `node_params:{node}`, 값이 바뀔 때만 새 행) + `os_param_changes`(`extra.source="agent"`).
  - 알람(`alert_router.route_and_notify` 재사용): `NodeParamChanged`(변경 1회=1건) · `NodeParamBaselineViolation` · `NodeParamNotPersisted`(상태 전이 때만 열고 해소되면 resolved) · `NodeParamAgentOffline`(Celery Beat `node-param-agent-watchdog` 5분).
  - 에이전트: 전용 Rust 이미지 `…/node-agent`(`agent-rs/`, 정적 바이너리 — 노드 500대 기준 상주 메모리·이미지 크기 최소화). `agent_image` 가 backend 이미지면 Python 에이전트(`python -m app.node_param_agent`)로 렌더(하위 호환). 배포 번들 `deploy/k8s/node-param-agent/`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 인프라 토폴로지 (`/infra-topology`)

- **파일**: `frontend/src/pages/InfraTopologyPage.tsx` (+ `components/infra/NodeVerifyModal.tsx`)
- **목적 / UX**: 클러스터의 물리 노드를 스위치→랙→노드 계층으로 시각화해 물리 배치를 파악하고, 노드 CRUD·K8s 자동 동기화·신규노드 SSH/API 검증·Pod/Service→Switch 경로 추적(Trace)까지 한 화면에서 처리한다.
- **UI 구성**:
  - `ClusterSidebar`는 `iconOnly` 단일선택(`allowAll` 없음) — 기존 상단 가로 버튼 탭에서 CLAUDE.md 표준 패턴으로 마이그레이션.
  - role별(Master/Worker/Storage/Infra) 요약 통계 카드, "K8s 동기화" / "노드 추가" 버튼.
  - Pod/Service → Switch Trace 패널(namespace/target type/name 입력 → hop 리스트 + 병목 의심 홉 하이라이트).
  - 스위치 헤더 → 랙 카드 → `NodeCard`(role 배지, CPU/RAM/Disk, 스위치명, OS, auto-synced 배지) 계층 렌더링.
  - 노드 추가/수정 모달, 삭제 확인 모달, `NodeVerifyModal`(검증 결과).
- **Frontend**: `useClusters`; `useInfraNodes/useCreateInfraNode/useUpdateInfraNode/useDeleteInfraNode/useSyncInfraNodes/useVerifyInfraNode`(`frontend/src/hooks/useInfraNodes.ts` — 조회·CRUD 는 `infraNodesApi`, 동기화·검증은 `infraNodeStream` SSE 를 `postSse` 로 소비); Trace는 `topologyTraceApi.trace`를 페이지에서 직접 호출(전용 훅 없음).
- **Backend**: `GET/POST /api/v1/infra-nodes`, `GET/PUT/DELETE /api/v1/infra-nodes/{id}`, `POST /api/v1/infra-nodes/{id}/verify`(+SSE `/verify/stream`), `POST /api/v1/infra-nodes/sync/{cluster_id}`(+SSE `/stream`) — 라우터 `backend/app/routers/infra_nodes.py`, 모델 `backend/app/models/infra_node.py`(`InfraNode`). Trace는 `POST /api/v1/topology-trace` — 라우터 `backend/app/routers/topology_trace.py`. **권한(D-087)**: 변경(`POST`/`PUT`/`DELETE`/`verify`/`sync`)은 `require_operator` + 레거시 `X-API-Scopes` 헤더 스코프(클라이언트 자기 신고라 보조 수단일 뿐) 를 함께 요구하고, `node_id` 경로(`PUT`/`DELETE`/`verify`)와 본문 `cluster_id`(`POST`)는 핸들러가 `require_cluster_access(…, "operate")` 로 테넌트 바인딩을 직접 판정한다. 프론트는 `useCanOperate(activeClusterId)` 로 동기화·노드 추가·검증·편집·삭제 버튼을 viewer 에게 `disabled`+사유로 보인다.
- **핵심 기능**:
  - Trace 패널은 기본 접힘(D-099). 병목 의심 홉은 지연·오류 근거가 있을 때만 표시하고 hop 0개면 "경로를 찾지 못했다" 안내. 랙은 줄바꿈 그리드.
  - 실행 로그(D-089): K8s 동기화·노드 검증은 서버 SSE 로 **실시간** 단계·로그를 받는다 — 동기화는 kubeconfig 확인 → kubectl get nodes(시도별 결과·재시도 대기) → 노드별 신규/갱신 반영 → 신규 노드 자동 검증(체커 단계까지 `[host]` 접두사) 순으로, 노드 검증은 체커 단계(Ready·Pressure·CNI…)가 진행되는 대로 단계 칩과 로그가 쌓인다. 노드 검증 로그는 모달이 헤더 패널을 가리므로 `NodeVerifyModal` 안에 함께 보인다. Trace 는 요청·hop 목록·소요 시간을 응답 단위로 기록. 모두 헤더 아래 `RunLogPanel`, "로그 보기" 로 펼침 여부를 정한다. kubeconfig 는 `resolve_kubeconfig` 로 해석(DB 에만 저장된 kubeconfig 도 동작)하고, 경로가 등록됐는데 해석이 안 되면 기본 컨텍스트로 다른 클러스터를 읽지 않도록 중단한다.
  - 노드 값 지우기(D-100): 편집에서 CPU/RAM/Disk·랙·스위치 등을 비우면 `null` 로 보내 실제로 지워진다. 서버 스키마도 공백 문자열을 `NULL` 로 정규화하고(부팅 마이그레이션이 기존 `''` 값도 정리), `hostname`/`role` 에 온 `null` 은 무시한다. 클러스터 관리정보(first_host·description) 자동입력은 **첫 노드에만** 적용한다(두 번째 노드부터 hostname 중복 409·메모 복제 방지). hostname 중복 409 는 한국어 사유로 응답.
  - 클러스터를 바꾸면 이전 클러스터의 동기화·Trace 결과를 지우고, 바꾸기 전에 보낸 요청의 늦은 응답은 버린다(D-094).
  - 스위치/랙 기반 계층형 물리 토폴로지 시각화(role 우선순위 정렬).
  - **DC 인벤토리 연결**: 노드 추가·수정·K8s 동기화 시 같은 호스트명의 DC 인벤토리 장비(`device_id`)에 연결된다(없으면 생성). 랙 이름은 장비와 같은 값으로 맞춰지고, 장비에 케이블이 등록돼 있으면 스위치 이름이 연결된 leaf 호스트명으로 채워진다.
  - K8s 동기화 시 신규 노드 자동 검증 결과를 배너로 요약 노출.
  - 실패는 삼키지 않는다(D-086/D-088): 동기화 결과(생성·갱신·실패·오류 목록·재시도·검증 절단)를 요약 배너로, 삭제 실패는 확인 모달 안에 사유와 함께 유지, 노드 목록 조회 실패는 빈 상태가 아니라 오류 상태+"다시 시도", 낙관적 락 충돌(409)은 안내 문구("다른 사용자가 먼저 수정했습니다")로 표시.
  - 노드별 수동 "추가 검증"(SSH/API) 및 실패 시 사유 표시.
  - namespace + service/pod 기준 스위치까지의 hop 추적, latency/error 기반 병목 홉 강조.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요 — 예: `ClusterSidebar iconOnly` 표준 패턴으로 마이그레이션 필요)_

### Cilium BPF Trace (`/cilium-trace`)

> **허브로 통합(2026-10-23, D-240 3단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/cilium`(진단 카테고리)의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect. 허브에서 클러스터를 바꾸면 뷰가 다시 마운트돼 열려 있던 스트림·결과가 정리된다.

- **파일**: `frontend/src/pages/CiliumTracePage.tsx`
- **목적 / UX**: Cilium/Hubble 기반 네트워크 디버깅 콘솔. BPF 맵(엔드포인트/LB/NAT/conntrack/tunnel 등)을 조회하고, `cilium monitor`·Hubble flow를 SSE로 실시간 스트리밍해 드롭/트레이스 이벤트를 분석한다.
- **UI 구성**:
  - `ClusterSidebar`는 `allowAll={false}` + `iconOnly` 단일선택.
  - 상태 스트립(Cilium 설치여부/버전, Agent Pod 수, Hubble Relay 여부, Trace 가용성).
  - 4-tab 구조: **BPF 맵 조회**(맵 선택 + endpoint ID → JSON 표/raw, 내보내기), **직접 명령**(`cilium-dbg` 하위 명령 + 입력 중 `조회 명령`/`변경 명령` 배지 + 프리셋 선택·저장 — BPF 조회와 에이전트 선택 공유), **Cilium 모니터**(유형 필터 팝오버, related-to), **Hubble 흐름**(from/to pod·namespace·protocol·verdict 라벨 입력 + datalist 자동완성). 한 번 연 탭은 마운트를 유지해 모드별 결과·진행 중 스트림이 탭 전환으로 사라지지 않는다.
  - **로그 중심 실행 화면(DESIGN_SYSTEM §12.6.1, 2026-11-05)**: 좌 320px 제어(접히는 `대상 에이전트` 섹션 + 요약 한 줄, 하단 고정 실행 바 — 실행 ↔ 중지, 스트림은 일시정지·비우기) / 우 상단 `RunLogPanel fill`(전 탭 공유, 스트림도 시작·첫 이벤트·서버 종료·오류·중지를 기록) + 하단 결과(실행 전 플레이스홀더, 카드 내부 스크롤 한 겹). 조회는 확인 없이 실행, 읽기 전용 목록 밖 직접 명령만 danger 확인. 오류는 실행 로그 + 실행 바 `role="alert"` 한 곳(403 만 토스트). BPF raw/직접 명령 출력은 `LogViewer`, `useTerminalEnvSync` 로 운영등급 → Appearance 자동 전환.
- **Frontend**: `useClusters`/`useClusterStore`; 로컬 `ciliumApi`(`api.get/post` 래퍼, `/cilium/{clusterId}/status|agents|bpf-inspect|bpf-inspect/download|exec-command`) + 자체 `startSseStream`(fetch 기반, Authorization 헤더 포함 SSE 파서, `/cilium/{clusterId}/monitor/stream`·`/hubble/stream`); `useCommands`/`useCreateCommand`(category=`cilium` 프리셋); `useAnalyzeNamespaces`/`useAnalyzePods`(Hubble 자동완성용, `analyzeApi`).
- **Backend**: `GET /api/v1/cilium/{cluster_id}/status`, `GET .../agents`, `POST .../bpf-inspect`(JSON 으로 파싱되면 원본은 응답에서 빼고 `raw_omitted`/`raw_size` 만), `POST .../bpf-inspect/download`(원본 파일 스트리밍 — 내보내기 버튼, 워커 메모리에 모으지 않음), `POST .../exec-command`, `GET .../monitor/stream`(SSE), `GET .../hubble/stream`(SSE) — 라우터 `backend/app/routers/cilium_trace.py`. 프리셋은 `commands.py`(`CommandEntry` 모델) 재사용. 전용 영속 모델 없음(라이브 조회/스트림).
- **핵심 기능**:
  - BPF 맵 10종 인스펙터(JSON 결과는 자동 테이블 렌더, raw 텍스트 다운로드).
  - `cilium-dbg` ad-hoc 명령 실행(operator 권한 제한, 감사 로그 기록 명시) + 프리셋 저장.
  - `cilium monitor` 실시간 스트림(type 필터: drop/trace/capture/debug/recorder/agent/l7), 80ms throttle 버퍼링.
  - Hubble flow 실시간 관측(FORWARDED/DROPPED/AUDIT verdict 카운트, drop reason 표시).
- **13차 감사(2026-10-20)**: cilium-dbg 직접 명령은 서버 읽기 전용 allowlist(`GET /cilium/{id}/exec-command/allowlist`, 실패 시 로컬 `lib/ciliumCommand.ts`) 밖이면 danger 확인 + admin 만 실행(서버 403). Enter 는 즉시 실행 대신 확인. 직접 명령 카드는 `RoleGate` 숨김 → 비활성 + 사유. 모니터·Hubble 일시정지 동작, 서버가 스트림을 닫으면 "실행 중" 해제. Hubble 상태 조회 실패·hubble-relay 확인 실패(`hubble_relay_error` — RBAC 거부 등)는 "미설치"가 아니라 오류/"확인 실패"로 표시.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### Cilium 데이터패스 (`/cilium-datapath`)

> K8s 클러스터 허브 `/manager/clusters/:clusterId/cilium-datapath`(**진단** 카테고리, `Cilium BPF 추적` 옆)의 서브뷰로만 마운트된다. 옛 형식 URL `/cilium-datapath` 는 그 뷰로 redirect. 아일랜드 패널(`panelRegistry`)로도 임베드된다(그때는 자체 `ClusterSidebar iconOnly`).

- **파일**: `frontend/src/pages/CiliumDatapathPage.tsx` (+ `components/cilium-datapath/{CiliumMapPressureView,CiliumAgentsView,CiliumInstallCard}.tsx`)
- **목적 / UX**: 노드마다 뜨는 **Rust 에이전트 `pep-bpf-agent`**(`agents/pep-bpf-agent/`)가 Cilium 이 고정(pin)한 BPF 맵을 **읽기 전용**(`BPF_F_RDONLY`)으로 열어 센 항목 수·최대치를 보고 → 맵 용량 부족(CT·NAT·LB·정책·ipcache 등)을 장애 전에 본다. 원본 키·값은 노드 밖으로 나오지 않는다. `/cilium-trace`(kubectl exec 로 그때그때 조회)와 달리 상시 감시이고 임계치를 넘으면 알람 인박스(`CiliumBpfMapPressure`)로 간다.
- **UI 구성**: `PageHeader`(우측 "알람 인박스" 링크 · 실행 중이면 「중지」 · **「지금 수집」**(operator, 보고 중인 에이전트가 없으면 비활성 + 사유)) + 요약 한 줄(보고 중 에이전트 수 · 주기·예산 · 판정 기준 · 마지막 「지금 수집」) + `RunLogPanel`(노드별 단계 칩 + 실시간 로그, "로그 보기" 는 사용자 선택 — `useLogPref('cilium-datapath-collect')`) + `SegTabs mode="tabs"` 3개(URL `?tab=maps|agents|install`).
  - **맵 용량**: `MacCard` 노드 × 맵 그룹 히트맵 — 칸 = 사용률(%), 정상은 중립색·주의/위험만 상태색, 시간 예산 초과로 일부만 센 값은 `≥` + 기울임(하한). 엔드포인트별 맵(`cilium_policy_v2_*`)은 그룹으로 묶어 가장 찬 맵만. 카탈로그 밖 맵이 있으면 "주요 맵/전체" 토글. 칸을 누르면 우측 상세(맵 이름·유형·키/값 크기·항목/최대·사용률 막대·집계 시간·그룹 크기·메모 + **설정 추천**(cilium-config 키 ×2 검토 문구 → 서비스 구성 링크)). 기본 선택 = 가장 찬 칸.
  - **프로그램·에이전트**: 노드 에이전트 표(상태 보고 중/무응답/보고 없음 · 커널 · CAP_BPF · CAP_SYS_ADMIN · drop reason 지원(5.17+) · bpf_stats · 맵 수 · 수집 ms · 오류 · 목록에서 지우기(operator, danger 확인)) → 행을 고르면 아래에 그 노드의 **BPF 프로그램 목록**(이름별 묶음 — 유형·개수·tag·마지막 로드·평균 실행 시간·**기준 대비** 같음/바뀜/새로 붙음/사라짐) + 「현재를 기준으로」(operator — Cilium 설정 적용 직전에 누르면 전후 비교). 프로그램 목록은 CAP_SYS_ADMIN 이 있어야 해서 꺼져 있으면 `EmptyState` 로 안내.
  - **에이전트 설치**: 이 클러스터 UUID·PEP 주소·이미지를 채운 매니페스트(Namespace+Secret+DaemonSet, 토큰 자리표시자) 복사·내려받기 + 토큰 설정 여부 배지 + 권한 설명. 아래 **에이전트 설정**(admin) — 주의/위험 임계치 · 보고 주기 · 맵당/전체 시간 예산 · 「지금 수집」 대기 · 무응답 표시 · 고정 경로 · 맵/프로그램 이름 접두어 · 이미지·네임스페이스·API 주소 · 사용률 알람 · CAP_SYS_ADMIN 부여 · TLS 검증.
- **Frontend**: `useCiliumDatapath`(30초 폴링), `useCiliumDatapathManifest`, `useCiliumDatapathSettings`, `useUpdateCiliumDatapathSettings`/`useSetCiliumProgramBaseline`/`useDeleteCiliumBpfAgent`(`hooks/useCiliumDatapath.ts`, 성공 시 `['cilium-datapath']` 무효화). api.ts: `ciliumDatapathApi.*`. 「지금 수집」 은 `streamLogged` + `ciliumDatapathApi.collectStreamUrl`. 허브 안에서는 `useK8sHub()` 의 clusterId.
- **Backend**: 라우터 `backend/app/routers/cilium_datapath.py`.
  - 수신(`ingest_router`, **JWT 없음**, Bearer `CILIUM_BPF_AGENT_TOKEN` — **미설정 시 503 fail-closed**, 불일치 401, 클러스터 없음 404): `POST /cilium-datapath/agent/report`(응답 `config` = 다음 주기 수집 설정 — 화면 설정이 내려간다) · `GET /cilium-datapath/agent/tasks?cluster&node&wait`(long-poll, 최대 30초) · `POST /cilium-datapath/agent/runs/{run_id}/log`.
  - JWT(`_cluster_scoped`): `GET /cilium-datapath/clusters/{id}`(에이전트별 맵 + 판정·라벨·추천, 열 목록, 요약, 마지막 실행) · `GET …/runs` · `POST …/collect`(operator, **SSE** — 실행 생성 → 에이전트가 long-poll 로 받아 로그를 흘림 → 노드 보고 시 완료, 제한 시간 뒤 partial/failed. 작업을 넘길 때 그 노드가 실제로 하는 일(`pep-bpf-agent collect` 인자 + bpf(2) 호출 순서)을 `cmd` 줄로 남겨 관리자만 본다 — `command_trace`, 에이전트가 보낸 줄은 `cmd` 를 쓸 수 없음) · `POST …/agents/{id}/baseline` · `DELETE …/agents/{id}`(operator) · `GET …/manifest` · `GET/PUT /cilium-datapath/settings`(PUT admin). 감사 `cilium_datapath.collect`·`.baseline`·`.agent.delete`·`.settings.update`.
  - 서비스 `services/cilium_datapath/`(`settings` AppSetting `cilium_datapath.settings` · `catalog` 맵 그룹 → 라벨·cilium-config 키 · `service` 보고 처리·알람·화면 모델 · `runs` 실행 전달·로그·완료 · `manifest`). 모델 `models/cilium_datapath.py`(`CiliumBpfAgent` 노드당 1행 · `CiliumDatapathRun` 실행 1회=1행, 로그성 90일).
  - 에이전트(Rust, `agents/pep-bpf-agent/`): libbpf 없이 `bpf(2)` 직접 호출(`OBJ_GET`·`MAP_GET_NEXT_KEY`·`OBJ_GET_INFO_BY_FD`, 쓰기 명령 없음), 맵당·전체 시간 예산, 배열류 제외, 숫자 꼬리 그룹 축약. 배포 번들 `deploy/k8s/cilium-bpf-agent/`(CAP_BPF 만, `/sys/fs/bpf` 읽기 전용).
- **다음 단계(미구현)**: 데이터패스 일관성(LB 맵 ↔ Service/EndpointSlice · ipcache 노드 간 · 정책 맵 ↔ 선언 정책) · 드롭 사유(`cilium_metrics` 맵 + 커널 `skb:kfree_skb`) — Cilium 버전별 맵 레이아웃 디코드가 필요해 별도 단계로 둔다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 서비스 토폴로지 (`/service-topology`)

- **파일**: `frontend/src/pages/ServiceTopologyPage.tsx` (+ `components/topology/{TopologyCanvas,Topology3D,TopologyTable,NodeDetailPanel,ManualLinkDialog,AddExternalNodeDialog}.tsx`)
- **목적 / UX**: 네임스페이스 단위 또는 클러스터 전체 범위에서 Service/Pod/ConfigMap/Secret/PVC 등 리소스 간 연계와 실시간 트래픽을 2D/3D 그래프로 시각화하고, 자동 탐지되지 않는 연계(외부 시스템 등)를 수동으로 추가할 수 있다.
- **UI 구성**:
  - `ClusterSidebar`는 `iconOnly` 단일선택(`allowAll` 없음).
  - 컨트롤 바: scope 토글(네임스페이스/전체 클러스터), 네임스페이스 선택(`NamespaceSingleSelect`, namespace scope) 또는 요약/상세 토글(cluster scope), 2D/3D/표 보기 토글, Pod표시/미참조설정/실트래픽 pill 토글, 외부노드 추가, 링크 편집 모드.
  - 캔버스: `TopologyCanvas`(2D) / `Topology3D`(3D) / `TopologyTable`(표 — 노드·연결·실트래픽, D-092 대체 뷰), 클러스터 전체 집계 중이면 `SnapshotProgressCard`(polling), 선택 노드 `NodeDetailPanel`, 범례.
  - 편집 모드에서 노드 2개 클릭 → `ManualLinkDialog`로 수동 링크 추가/삭제, `AddExternalNodeDialog`로 외부 노드 등록.
- **Frontend**: `useClusters`; `useServiceTopologyGraph`(namespace 그래프)/`useClusterTopologyGraph`(computing 시 1.5s 폴링)/`useServiceTopologyTraffic`(수동 트리거)/`useCreateTopologyLink`/`useDeleteTopologyLink`/`useCreateExternalNode`/`useDeleteExternalNode`(`frontend/src/hooks/useServiceTopology.ts`, `serviceTopologyApi` 래핑); `analyzeApi.listNamespaces`.
- **Backend**: `GET /api/v1/service-topology/{cluster_id}/graph`, `GET .../cluster-graph`, `GET .../traffic`, `GET/POST .../links`, `PATCH/DELETE /api/v1/service-topology/links/{id}`, `POST /api/v1/service-topology/{cluster_id}/external-nodes`, `DELETE /api/v1/service-topology/external-nodes/{id}` — 라우터 `backend/app/routers/service_topology.py`, 모델 `backend/app/models/service_topology.py`(`ServiceTopologyLink`, `ServiceTopologyExternalNode`). **권한(D-090)**: 링크·외부 노드 생성/수정/삭제 5개 엔드포인트는 `require_operator`, `link_id`/`node_id` 경로(`PATCH`/`DELETE`)는 소유 클러스터를 조회해 `require_cluster_access(…, "operate")` 로 테넌트 바인딩을 판정한다(경로에 `cluster_id` 가 없어 `enforce_cluster_access` 가 못 보던 구멍). 프론트는 `useCanOperate(clusterId)` 로 외부 노드·링크 편집·삭제 버튼을 `disabled`+사유 처리. **삭제·조작 UX(D-091/D-092)**: 링크·외부 노드 삭제는 `ConfirmDialog` 확인 후에만 실행, 2D 캔버스는 5px 미만 이동을 클릭으로 취급(드래그 직후 click 무시), 노드는 `role=button`+Tab/Enter/Space·Esc, 줌은 HTML `<button aria-label>`. **표 대체 뷰·3D 접근성(D-092 잔여)**: "표" 보기는 노드·연결·실트래픽을 표로 보여주고 노드 이름 버튼으로 선택/해제·링크 편집 출발·도착을 고른다(검색 시 일치 노드와 그 연결만). 3D 는 그룹 라벨(노드·연결 수)+조작법 `sr-only` 설명, "표로 보기"·"화면 맞춤" 버튼을 둔다. **상태 정합(D-094)**: 클러스터를 바꾸면 선택·링크 편집·namespace 를 초기화하고, 그래프를 다시 받아도 사용자가 옮긴 노드 배치는 노드 id 기준으로 유지(사라진 노드만 버림). 새로고침은 실트래픽도 함께 refetch 하며 상태 줄에 그래프 조회 시각을 표시. **실행 로그(D-089)**: "실트래픽"을 켜거나 새로고침할 때마다 수집 요청·결과(소스·엣지 수·drop)·flow 상위 10개 엣지를 컨트롤 카드 안 `RunLogPanel` 에 남긴다. **접근성·테마(D-095~D-098)**: 상태 점에 글자 병행, 범례는 실제 선 패턴(`edgeStyleToken`, 3D 는 hex `edgeStyle` 유지), "동작 줄이기" 시 트래픽 애니메이션·3D 파티클 정지(`usePrefersReducedMotion`), 토글 `aria-pressed`. **탐색(D-099)**: 노드 검색(일치 개수·비일치 흐림·Enter 선택), 경고 펼침 목록, 오류 "다시 시도", 링크 편집은 2D·표에서 가능(3D 토글만 비활성).
- **핵심 기능**:
  - 자동 탐지 그래프(routes/exposes/uses_config/uses_secret/mounts_pvc) + 수동 링크/외부노드 병합.
  - 클러스터 전체 스캔은 백그라운드 집계(`status==='computing'`) 진행률 폴링.
  - Hubble→conntrack 기반 실트래픽 엣지 오버레이(온디맨드).
  - Prometheus 오프라인 시 requests/limits만 표시하는 경고 배지, 노드 상한 초과(truncated) 경고.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 서비스 아키텍처 (`/service-architecture`, `/service-architecture/:clusterId`)

> **2026-10-15 (D-136)**: 동기화·정리 동기화·AI 재생성이 실행 로그(`arch-doc-sync`)를 남긴다 — partial 은 경고, 첫 동기화 뒤 LLM 생성 진행을 폴링해 이어 쓴다. AI 재생성 failed 는 오류로 표시.

- **파일**: `frontend/src/pages/ServiceArchitecturePage.tsx` (+ `components/serviceArch/{ArchDocCanvas,ArchDocListView,ArchScheduleDialog,ManualNodeDialog,ManualEdgeDialog,NodeDetailPanel,LlmSummaryPanel,exportDiagram}.tsx`)
- **목적 / UX**: Settings 에 등록된 서비스 모듈(`LakeService` — cluster+namespace) 단위로 K8s 리소스를 자동 탐색해 **아키텍처 다이어그램/서비스 플로우 도식을 영속 문서로 생성·현행화**하고, 자동화가 부족한 부분(외부 DB/API 연계, 주석, 배치)은 사용자가 수동 편집한다. LLM(Ollama) 이 있으면 아키텍처 요약·컴포넌트 역할·플로우 스텝을 자동 서술한다(없어도 완전 동작).
- **UI 구성**:
  - `ClusterSidebar`(`iconOnly` 단일선택, 선택은 경로 `/service-architecture/:clusterId` — `useClusterRouteParam`) + 좌측 "서비스 모듈" 목록 패널(sync 상태 dot + 드리프트 Δ 배지). 모듈·뷰는 URL `?module=`·`?view=`.
  - 툴바: [아키텍처|서비스 플로우] 뷰 탭, 캔버스/"목록 보기" 토글(선택은 localStorage), 마지막 현행화 시각/드리프트 배지, 편집 모드, 수동 노드 추가, PNG/SVG 내보내기, 정리 동기화(prune — 제거 예정 stale 노드 수 확인 창), 동기화, "현행화 주기"(`ArchScheduleDialog` — 조회는 누구나, 편집은 admin).
  - 캔버스: `ArchDocCanvas`(커스텀 SVG, pan/zoom/드래그, 줌 컨트롤은 HTML 버튼, 휠은 non-passive 리스너) — 노드 배치는 뷰별로 **DB 영속**(800ms 디바운스 bulk PATCH, 대기분은 서비스별로 보관해 모듈 전환·언마운트 때 flush), stale(사라진) 노드는 점선 ghost("사라진 노드"), 수동 노드는 오렌지 점선. 플로우 뷰는 실트래픽 엣지 + LLM flow_steps 순번 뱃지.
  - 목록 보기: `ArchDocListView` — 노드·연결 표(키보드로 노드 선택 → 주석·수동 연결).
  - 선택 노드 `NodeDetailPanel`(AI 역할, 주석 편집 — 저장 안 한 주석은 노드 전환 전 확인, 수동 연결 목록, 수동 노드 수정/삭제 — 삭제는 `ConfirmDialog`("연결 n개도 함께 삭제")), 하단 `LlmSummaryPanel`(요약 — 사용자 수정본 우선(중립색 배지), 재생성 버튼, 오프라인/호출 실패 사유 `llm_error` 표시).
  - 편집 모드에서 노드 2개 클릭 → `ManualEdgeDialog` 로 수동 연결(유형/뷰/순서/라벨).
- **Frontend**: `useArchDocs`(`enabled: !!clusterId`)/`useArchDoc`/`useSyncArchDoc`/`useRegenerateLlm`/`usePatchArchDoc`/`useUpdateArchLayout`(서비스별 디바운스 배치 저장 + flush, 실패 토스트)/수동 노드·엣지 mutations/`useArchDocSchedule`·`useSetArchDocSchedule` (`frontend/src/hooks/useArchDoc.ts`, `architectureDocsApi` 래핑); `useClusters`, `useClusterRouteParam`, `useUrlParam('module'|'view')`. 쓰기 버튼(동기화·정리·재생성·수동 노드/엣지·주석)은 `useCanOperate(clusterId)` 비활성 + 사유, 모듈·문서 조회 실패는 `ErrorState`.
- **Backend**: `GET /api/v1/architecture-docs?cluster_id=`(모듈별 요약 — `cluster_id` 생략은 admin 만, 그 외 422), `GET/PATCH /api/v1/architecture-docs/{service_id}`(GET 은 문서 행을 만들지 않는다 — 없으면 `has_doc=false` 빈 응답), `POST .../sync?prune=`, `POST .../llm-regenerate`, `PATCH .../layout`(문서 노드가 아닌 id 는 버림), `POST/PATCH/DELETE .../manual-nodes|manual-edges`, `GET .../audit`, `GET/PUT /api/v1/architecture-docs/schedule`(PUT 은 admin + 감사 `arch_doc.schedule.update`) — 권한은 `_visible_service`(서비스의 클러스터 기준: 조회 read, 쓰기 operator + operate). LLM 호출(수동·Celery `generate_arch_doc_llm`)은 클러스터 소유 테넌트 라우팅 컨텍스트에서 돈다. `llm_status` = none·pending·ok·offline·error(사유 `llm_error`)·failed(노드 없음), 10분 넘은 pending 은 조회 시 error 로 복구. 테스트 `test_architecture_docs_round15.py`. 라우터 `backend/app/routers/architecture_docs.py`, 서비스 `backend/app/services/architecture_doc_service.py`(기존 `collect_topology`/`build_traffic` 재사용), 모델 `backend/app/models/service_arch_doc.py`(`ServiceArchDoc`, `ServiceArchManualNode`, `ServiceArchManualEdge`).
- **핵심 기능**:
  - 자동 탐색 그래프를 아키텍처 수준으로 단순화(pods collapse, ConfigMap/Secret 제거) 후 문서로 영속화 — 요청마다 재계산하지 않음.
  - **현행화(sync)**: 수동 "동기화" + Celery 주기(cron 은 `GET/PUT .../schedule`, beat `arch-doc-sync-dispatcher`) — 수동 편집(노드/엣지/배치/주석/요약)은 절대 덮어쓰지 않고, 사라진 리소스는 stale 마킹 후 drift 로 보고, `TopologyAuditLog`(entity_type=arch_doc) 에 이력 기록.
  - LLM enrichment 는 fail-safe — Ollama 오프라인이나 호출 실패면 상태·사유만 표기하고 기존 콘텐츠 보존.
- **15차 감사(2026-10-22, D-194·D-203~D-207·D-213~D-215)**: 라우터 전체에 테넌트·역할 판정이 들어갔다. 배치 대기분 유실·다른 모듈 기록을 막았다. 삭제·정리는 확인을 거친다. LLM 실패 사유를 구분한다. "목록 보기"·URL 상태를 넣고 한국어 라벨로 바꿨다. 탭을 닫을 때 배치 대기분을 보내는 `keepalive` 전송은 아직 없다(후속).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 서비스 모듈 관계도 (`/architecture`)

- **파일**: `frontend/src/pages/ArchitecturePage.tsx` (+ `components/architecture/{FlowDiagram,pepArchitecture}.tsx`)
- **목적 / UX**: PEP 자체 서비스 모듈(Frontend/Backend/PostgreSQL/Redis/Celery Beat·Worker/K8s/Ollama/Prometheus)의 관계와 실시간 헬스를 흐름도로 보여주거나(PEP 탭), 선택 클러스터의 애드온 hub-spoke 관계도(클러스터 탭)를 보여준다.
- **UI 구성**:
  - 탭(PEP 아키텍처 / 클러스터 토폴로지). `ClusterSidebar`(`iconOnly` 단일선택)는 **클러스터 토폴로지 탭일 때만 조건부 렌더**.
  - `MacCard` 안에 `FlowDiagram`(SVG 노드/엣지) + 상태 범례(정상/경고/위험/라이브 상태 미지원).
- **Frontend**: `usePepArchitectureGraph`(`frontend/src/hooks/useArchitecture.ts`) — `useSummary`(클러스터 요약), `agentApi.health`, `promqlApi.health`를 조합해 정적 레이아웃(`PEP_NODES/PEP_EDGES`)에 상태를 매핑; `useClusterAddonGraph` — `useAddons(clusterId)`로 hub(클러스터)-spoke(애드온) 그래프 생성.
- **Backend**: **전용 아키텍처 라우터 없음** — 기존 엔드포인트 조합: `GET /api/v1/health/summary`(또는 clusters summary), `GET /api/v1/agent/health`, `GET /api/v1/promql/health`, `GET /api/v1/clusters/{id}/addons`. Redis/Celery Beat/Worker 노드는 라이브 상태 API가 없어 `neutral`(구조만 표시) 고정.
- **핵심 기능**:
  - PEP 내부 모듈 상태를 기존 헬스 엔드포인트 3종 조합으로 실시간 매핑(백엔드=DB 신호 공유).
  - 클러스터 애드온(Nexus/Keycloak 등)을 hub-spoke 그래프로 상태와 함께 표시.
  - 라이브 신호가 없는 컴포넌트(Redis/Celery)는 회색 처리로 명확히 구분.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 패킷 흐름 분석 (`/packet-flow`)

> **허브로 통합(2026-10-23, D-240 3단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/packet-flow`(진단 카테고리)의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect. "병목 진단으로" 이동은 같은 클러스터의 허브 병목 뷰(`/manager/clusters/:clusterId/bottleneck?ns=…`)로 간다.

- **파일**: `frontend/src/pages/PacketFlowPage.tsx` (+ `components/packet-flow/{FlowGraph3D,HopDetailPanel,HubbleTimeline,TcpdumpPanel}.tsx`)
- **목적 / UX**: North-South(외부→Ingress→Service→Pod) 또는 East-West(Pod↔Pod) 패킷 경로를 hop 단위로 추적해 각 hop의 정책/Identity/latency/error를 진단한다. Hubble flow 타임라인과 원격 tcpdump 캡처도 같은 화면에서 이어서 확인.
- **UI 구성**:
  - `ClusterSidebar`는 `iconOnly` 단일선택.
  - Target 구성 바(N-S/E-W 방향 토글, source/destination, protocol, port, path), 3-tab(경로 그래프/Hubble 플로우/원격 tcpdump).
  - `HopBreadcrumb`(hop 아이콘+verdict 색상) → `FlowGraph3D` + 선택 hop `HopDetailPanel`.
  - E-W 방향에서 pod-pair 패턴 인식 시 `/pod-bottleneck` 페이지로 prefill 이동하는 "병목 진단" 버튼(cross-link).
- **Frontend**: `useClusters`; `useAbortableMutation` → `topologyTraceApi.packetFlowV2`; 하위 탭은 각각 자체 훅으로 `topologyTraceApi.hubbleFlows`/`tcpdumpRun`/`tcpdumpInterfaces` 호출(컴포넌트 내부, 페이지에서는 직접 호출 안 함).
- **Backend**: `POST /api/v1/topology-trace/packet-flow-v2`(+구버전 `/packet-flow`), `POST /api/v1/topology-trace/hubble-flows`, `POST /api/v1/topology-trace/tcpdump`, `POST /api/v1/topology-trace/tcpdump/interfaces` — 라우터 `backend/app/routers/topology_trace.py`. 전용 영속 모델 없음(온디맨드 라이브 트레이스).
- **핵심 기능**:
  - N-S/E-W 두 방향의 hop 기반 경로 추적 + 3D 그래프 시각화.
  - hop별 verdict(allow/deny/warn) 색상 구분, latency+errorCount 기반 병목 홉 자동 계산.
  - source/destination 패턴에서 Hubble 필터를 자동 프리필.
  - pod-bottleneck-analyzer 페이지로의 컨텍스트 전달(cross-link, query param prefill).
- **13차 감사(2026-10-20)**: 경로 추적·Hubble 조회는 viewer 허용(서버 본문 `cluster_id` read 판정), tcpdump 캡처·인터페이스 조회는 operator + host 소속 클러스터 operate(`?cluster_id=`). 최상단 `useTerminalEnvSync`, 조회 실패 `ErrorState`, 탭 키보드 조작·라벨 한국어.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### CIDR Calculator (`/cidr`)

- **파일**: `frontend/src/pages/CidrCalculatorPage.tsx`
- **목적 / UX**: CIDR 표기 입력만으로 네트워크/브로드캐스트/호스트 범위/서브넷마스크를 계산하고, 서브넷 균등 분할, 다중 CIDR 충돌 검사, 등록된 클러스터 CIDR과의 겹침 경고, 계산 결과를 클러스터 메타정보에 저장하는 것까지 지원하는 네트워크 유틸리티.
- **UI 구성**:
  - **`ClusterSidebar` 미사용** — 클러스터 개념이 아닌 순수 계산 도구이므로 페이지 전체가 `max-w` 중앙 정렬 단일 컬럼.
  - HERO 입력(CIDR 텍스트 입력 + 사설/공인/루프백 배지 + 주소 공간 슬라이더), 네트워크 상세(4개 stat tile + 이진 마스크 시각화 + 클러스터 겹침 경고 — "보이는 클러스터 N개 기준", 노드·파드·서비스 대역 3종 비교, 해석 못 한 값은 "검사하지 못한 값 N개"), 좌 컬럼(서브넷 분할 — "N개 요청 → 2^k개(/p)" 표기 / 멀티 CIDR 비교 테이블 — 충돌 그룹 색상 매핑), 우 컬럼(클러스터에 적용 — 대상 클러스터와 대상 필드(노드·파드·서비스 CIDR)를 폼 필드 `<select>` 로 고른다(DESIGN_SYSTEM §12.5 예외 — per-cluster 화면 선택기가 아님), Quick Reference prefix 표).
- **Frontend**: 순수 클라이언트 계산 함수(`parseCidr`, `divideSubnets`, `computeOverlap`, `cidrsOverlap` 등, 상태 없는 비트연산 — 쉼표 목록은 나눠 각각 비교)로 구성되며 서버 데이터 의존 없음. `useClusters`는 등록 클러스터의 CIDR과 충돌 검사 및 "적용" 대상 목록 조회용(조회 실패는 겹침 영역 `ErrorState`). 적용은 `useUpdateCluster`(클러스터 캐시 무효화) + `useCanOperate(applyClusterId)` 비활성 + 사유, 실패 사유는 해제 전까지 유지(`role="alert"`), 기존 값과 다르거나 겹침이 있으면 `ConfirmDialog`("현재 x → y, 겹침 N건"). 입력 CIDR 은 `useUrlParams({ cidr })` 로 URL 과 동기화. 복사는 `navigator.clipboard?.` + 실패 토스트(HTTPS 필요). `useColumnWidths`(비교 테이블 컬럼 리사이즈).
- **Backend**: **계산 로직 자체는 백엔드 호출 없음**(완전 클라이언트 유틸). 유일한 서버 호출은 "클러스터에 적용" 버튼 → `PUT /api/v1/clusters/{id}`(`useUpdateCluster`, body: 대상 필드에 따라 `cidr/first_host/last_host` · `pod_cidr/pod_first_host/pod_last_host` · `svc_cidr/…`, `require_operator` + 클러스터 operate) — 라우터 `backend/app/routers/clusters.py`, 모델 `backend/app/models/cluster.py`(`Cluster`).
- **핵심 기능**:
  - CIDR 파싱/네트워크·브로드캐스트·마스크·와일드카드·호스트범위 계산, 사설(RFC1918)·루프백(127/8)·공인 판정.
  - 서브넷 N등분(2~256), 다중 CIDR 겹침 검사(그래프 탐색으로 충돌 그룹 색상 클러스터링).
  - 등록 클러스터 CIDR과의 실시간 충돌 경고(현재 입력/적용 예정 값 기준 양방향).
  - Quick Reference로 prefix 클릭 시 현재 입력에 즉시 적용.
- **15차 감사(2026-10-22, D-229·D-230·D-232·D-235)**: 적용 권한·실패 사유·덮어쓰기 확인을 넣었다. 겹침 검사를 3종 대역으로 넓혔다. 분할·범위 오류 문구를 바로잡았고, 숫자 입력은 blur 때 보정한다. 라벨은 한국어(사설·공인·클래스·주소·네트워크 비트·마스크·사용 가능·형식 오류 등)이고, 행 삭제·복사 버튼에 `title`+`aria-label` 을 달았다. 본문 숫자는 `text-xl`, 빈 상태는 `EmptyState compact` 다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 클러스터 주요 링크 (`/links`)

- **파일**: `frontend/src/pages/ClusterLinksPage.tsx`
- **헤더(2026-10-14, D-117/D-118)**: 헤더를 감싸던 MacCard 와 아이콘 타일을 걷어내고 `PageHeader`(보기 전환은 `actions`) + 공용 `StatTileRow` 3칸으로 바꿨다.
- **목적 / UX**: 클러스터별 대시보드/모니터링/관리 콘솔 URL과, 모든 클러스터에 공통되는 링크(예: Jira, Wiki)를 한곳에 모아 빠르게 접근할 수 있게 하는 즐겨찾기 허브.
- **UI 구성**:
  - **`ClusterSidebar` 미사용** — 모든 클러스터의 링크를 동시에 비교/열람하는 것이 목적이라 사이드바 대신 표/카드 매트릭스 레이아웃 사용.
  - `ViewModeBar`(표/종/횡 3가지 레이아웃), 검색, 통계 타일(전체 링크/클러스터 수/공통 링크).
  - **표 모드**: 클러스터별 열 + 공통 링크 열의 CSS Grid 매트릭스(컬럼 드래그 리사이즈, 인라인 추가/편집 폼).
  - **카드 모드**(종/횡): `dnd-kit`로 클러스터 그룹 드래그 정렬(손잡이 버튼 + `KeyboardSensor`, 순서는 서버에 저장), `LinkCard` 그리드.
  - 삭제된 클러스터에 남은 "고아 그룹" 링크는 admin 에게만, 클러스터·링크 두 조회가 모두 로드된 뒤 읽기 전용으로 별도 표시.
  - 편집(추가·수정·삭제·공통 링크·정렬)은 **admin 전용** — 다른 사용자는 버튼 비활성 + 사유("관리자만 링크를 편집할 수 있습니다"). 조회 전·조회 실패 중에는 편집을 막고 `ErrorState`. 삭제는 `ConfirmDialog`.
- **Frontend**: `useClusters`/`useClusterStore`; `useClusterLinks`/`useUpdateClusterLinks`(`frontend/src/hooks/useUiSettings.ts`, `uiSettingsApi` 래핑 — 저장 성공 뒤에 화면에 반영, 실패는 `formatApiError` 토스트, 409 는 "다른 곳에서 바뀌었습니다" + 새로고침); `useTableViewStore`(표 스타일: 폰트크기/밀도/줄무늬/헤더테마, 로컬 Zustand).
- **Backend**: `GET/PUT /api/v1/ui-settings/cluster-links` — 라우터 `backend/app/routers/ui_settings.py`, `AppSetting`(`backend/app/models/app_setting.py`) JSON 값에 `clusterGroups`+`commonLinks` 로 저장. GET 은 누구나(응답 `version` = 저장 시각) — 클러스터 그룹은 사용자의 클러스터 가시 범위로 거르고 고아 그룹은 admin 에게만. PUT 은 `require_admin` — 보낸 `version` 이 현재와 다르면 409("다른 곳에서 링크가 바뀌었습니다…"), 요청자가 볼 수 없는 그룹은 저장값에 다시 합치며, 배열 순서를 그대로 저장, URL 은 http(s) 절대 주소만(그 외 422). 테스트 `test_cluster_links_round15.py`.
- **핵심 기능**:
  - 클러스터별 링크 + 공통 링크 이중 구조, 3가지 뷰(표/종형카드/횡형카드) 전환.
  - 드래그 정렬(클러스터 그룹 순서 — 서버 저장), 컬럼 너비 드래그 리사이즈(localStorage 영속화).
  - 라벨/설명/URL 통합 검색.
  - 클러스터 삭제 후에도 남은 링크를 "고아 그룹"으로 보존 표시(admin).
- **15차 감사(2026-10-22, D-195·D-196·D-203·D-209)**: 화면은 서버의 admin 전용 저장과 맞췄다. 문서 `version` 409 로 통째 덮어쓰기를 막는다. 다른 테넌트 그룹은 노출하지 않는다. 링크 폼 입력에 라벨을 달았다. 헤더 `StatTileRow` 3칸(§12.12-2 KPI 타일 행)은 남아 있다(후속).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### mc 클라이언트 콘솔 (`/mc`)

- **파일**: `frontend/src/pages/McClientPage.tsx` (+ `components/mc/McPresetManager.tsx`)
- **목적 / UX**: MinIO `mc` CLI가 설치된 노드에 SSH로 접속해 `mc admin info`, `mc ls`, `mc mirror`, `mc policy set` 등 명령을 실행하는 스토리지 운영 콘솔. alias는 사전에 `mc alias set`으로 구성되어 있어야 하며, `{alias}` 플레이스홀더로 프리셋에서 치환.
- **UI 구성**:
  - `ClusterSidebar`는 `iconOnly` 단일선택.
  - **로그 중심 실행 화면(DESIGN_SYSTEM §12.6.1, 2026-11-05)**: 좌 320px `제어` 카드 = 접이식 `대상·인증`(노드 select + host 직접 입력, user/port, 비밀번호|개인키 — 보이는 라벨, 접으면 `root@host:22 · 비밀번호` 요약) + `McPresetManager` + 인자(`Ctrl/⌘+Enter` 실행, `SavedCommands`) + 접이식 `고급 설정`(alias·mc 경로·제한 시간) + 하단 고정 실행 바(실행↔중지, `role="alert"` 오류 1개). 우 = 실행 로그 `RunLogPanel fill`(flex 3, 실행 전 대기 표시, "로그 보기" `useLogPref('mc-client-run')`) + 결과(flex 2, 실행 전 플레이스홀더, `ExecOutputTabs max-h-none` — 스크롤 1겹). 뷰포트 고정 높이.
  - `judgeCommand(…,'mc')` 조회 명령은 확인 없이 바로 실행, 변경 명령만 `ConfirmDialog danger`. 입력 중 `조회 명령`/`변경 명령` 배지(`aria-live`). 오류는 실행 로그 + alert, 토스트는 403 만.
  - 선택 클러스터의 `operationLevel`에 따라 터미널 테마가 자동 전환(`useTerminalEnvSync` 공용 훅).
- **Frontend**: `useClusters`; `useQuery(['bulk-exec','nodes',clusterId])` → `bulkExecApi.nodeList`(노드목록 재사용); `useMutation` → `mcApi.run`; `useAuthStore`(admin 여부로 프리셋 공유 편집 권한), `useTerminalEnvSync`.
- **Backend**: `POST /api/v1/clusters/{cluster_id}/mc/run`, `GET /api/v1/clusters/{cluster_id}/mc/presets`, `GET/PUT /api/v1/mc/presets/personal`, `GET/PUT /api/v1/mc/presets/shared` — 라우터 `backend/app/routers/mc_client.py`. 노드 목록은 `GET /api/v1/clusters/{cluster_id}/node-list`(`bulk_exec.py` 재사용). 전용 실행결과 영속 모델 없음(온디맨드 SSH 실행).
- **핵심 기능**:
  - SSH 기반 원격 `mc` 명령 실행(비밀번호/PEM 키 인증 선택).
  - 개인/공유 프리셋 관리(`McPresetManager`) + `{alias}` 자동 치환.
  - 위험 명령(rm/mirror/policy/admin service 등) 정규식 기반 사전 경고 및 `danger` 확인 다이얼로그.
  - 클러스터 운영등급에 연동된 터미널 외관 자동 전환.
- **13차 감사(2026-10-20)**: 조회 allowlist(ls·stat·cat·du·tree·diff·admin info 등) 밖(`rm`·`mv`·`anonymous set`·`admin update` 등)은 danger 확인. 명령·결과·저장 명령의 access/secret key 마스킹, 비밀값 든 명령은 저장 차단. 개인·공유 프리셋 저장 실패 토스트. 실행 감사는 실행 후 실제 결과(성공·실패·종료 코드·호스트)로 남고 명령의 비밀번호·키는 `****` 로 가려진다(`services/command_mask.py`). 접속 host 가 속한 클러스터의 테넌트 operate 권한까지 확인한다. 실행 버튼은 `useCanOperate(clusterId)` 비활성 + 사유.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

### NFS 모니터링 (Isilon) (`/isilon-nfs`)

- **파일**: `frontend/src/pages/IsilonNfsPage.tsx` (+ `components/isilon/IsilonServerModal.tsx`, `components/isilon/IsilonCommandManager.tsx`, `components/isilon/IsilonCommandSelector.tsx`)
- **목적 / UX**: K8s 가 마운트해서 쓰는 NFS 를 Isilon(OneFS) NAS **서버 쪽**에서 점검. SSH 로 `isi` 명령을 실행해 Export/마운트 가용성·쿼터/용량·클라이언트/성능·노드 health 를 수집하고, K8s PV(`spec.nfs`) ↔ Isilon export 매칭(누락 감지)을 보여준다. **NAS 무부하**가 최우선 — 읽기전용 명령만·SSH 세션 1개 직렬 실행·자동 일괄 수집 없음(mc 클라이언트 콘솔 패턴 — 등록된 명령 중 사용자가 선택한 것만 온디맨드 실행, 캐시 미사용).
- **UI 구성** (로그 중심 실행 화면 §12.6.1 — 좌: 서버 레일, 중(320px): 명령 선택 + 하단 고정 실행 바, 우: 실행 로그(flex 3) + 결과(flex 2)):
  - 좌측 서버 레일(Isilon 서버 목록, status dot + 기본 배지) + "서버 추가" 버튼. 클러스터가 아닌 **서버 스코프**라 `ClusterSidebar` 대신 전용 서버 레일 사용. 본문 상단은 대상 요약 한 줄(서버명·편집·`user@host:port`·마지막 실행·접속 배지).
  - 명령 선택(중): 등록된(글로벌+서버 오버라이드 병합, `enabled` 만) 읽기전용 `isi` 명령 체크박스(페이지 안에서 렌더 — `IsilonCommandSelector` 는 페이지 미사용), 전체 선택/선택 해제, "명령 관리"(`IsilonCommandManager`). allowlist 라 확인 모달·조회/변경 배지 없음. 하단 실행 바: "선택 실행(N)" ↔ 실행 중 "중지"(실행 API 가 signal 을 받지 않아 결과 대기만 끊음) + `Ctrl/⌘+Enter`. 오류는 실행 로그 + 바 위 `role="alert"` 한 곳.
  - 우: `RunLogPanel fill`(실행 전에도 대기 상태, "로그 보기" 토글 `useLogPref`) 아래 결과 카드 — 실행 전 플레이스홀더, 실행 후 "K8s 가 사용하는 NFS(PV↔export)" 매칭 + 명령별 결과 블록(`StatusBadge` + 명령 + duration + `LogViewer`)을 카드 내부 한 겹 스크롤로 표시.
  - `IsilonServerModal`: host/port/user/비밀번호|PEM 키 + 연결 테스트. 자격증명은 암호화 저장, 응답엔 `hasPassword`/`hasPrivateKey` 플래그만.
  - `IsilonCommandManager`: `isi` 명령 등록/편집/삭제(글로벌 기본 + 서버 전용). 변경 동사·셸 메타문자·`--repeat` 등은 저장이 422 로 거부됨(부하 보호). builtin 은 비활성만(삭제 불가).
- **Frontend**: `useIsilonServers`/`useIsilonCommands` + 선택 실행은 페이지의 `useAbortableMutation`(`isilonNfsApi.runCommands`) + CRUD/test 뮤테이션(`hooks/useIsilonNfs.ts`), `isilonNfsApi`(`services/api.ts`), 타입은 `types/index.ts`(`IsilonServer`/`IsilonCommand`/`IsilonRunResponse` 등). 페이지 최상단에서 `useTerminalEnvSync` 호출(서버 스코프라 클러스터 tie 없이 전역 기본 프로파일).
- **Backend**: `GET/POST/PUT/DELETE /api/v1/isilon-nfs/servers` (+ `/servers/{id}/test`), `GET/POST/PUT/DELETE /api/v1/isilon-nfs/commands`, `GET /api/v1/isilon-nfs/overview`(레거시 일괄 수집, 페이지 미사용·캐시 유지), `POST /api/v1/isilon-nfs/servers/{id}/run`(선택 키만 캐시 없이 온디맨드 실행) — 라우터 `backend/app/routers/isilon_nfs.py`. 수집·검증·캐시는 `services/isilon_service.py`(`collect_nfs_snapshot` / `run_selected_commands`), 모델 `models/isilon_server.py`(`IsilonServer`/`IsilonCommand`, 자격증명 `secret_box` 암호화 + 백업 마스킹). 같은 수집을 쓰는 `isilon_nfs` deep checker(`services/registered_checks/isilon_nfs_checker.py`, registry 등록, `collect_nfs_snapshot` 재사용)가 운영 점검 콘솔/cron 에도 노출(기본 비활성).
- **핵심 기능**:
  - SSH 기반 `isi` 명령 선택 실행(비밀번호/PEM 키), 읽기전용·무부하 보장.
  - K8s NFS PV ↔ Isilon export 매칭으로 "실제 K8s 가 쓰는 NFS" 가용성 가시화.
  - `isi` 명령 커스텀 등록(DB 관리, OneFS 버전별 편집) + deep checker 통합(쿼터/가용성/health 판정).
- **11차 감사 반영(2026-10-20)**: 서버 편집 모달에 "서버 삭제"(ConfirmDialog danger — 서버 전용 명령 cascade 표시)·"저장된 비밀번호/개인키 지우기". 서버·명령 목록 조회 실패는 `ErrorState`, 선택 서버가 사라지면 기본 서버 재선택. PV 표는 미실행 / PV 없음 / K8s 조회 실패(`k8s_nfs_pvs_error` — `/overview`·`/servers/{id}/run` 응답 필드) 3분기, 접속 실패는 오류 배지. 쓰기·실행 버튼은 operator 미만에게 비활성 + 사유("명령 관리" 는 열람 허용).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

## DevOps — Playbook / Batch Job / 명령어

### Ansible Playbooks (`/playbooks`)

> **2026-10-15 (D-135)**: 단건 실행(카드·행·자격증명 모달)과 전체 실행(플레이북별 칩, allSettled)이 페이지 실행 로그(`playbooks-run`)에 상태·호스트 통계·실패 태스크를 남긴다(이전엔 실패 무표시).

- **파일**: `frontend/src/pages/PlaybooksPage.tsx` (+ `components/playbooks/PlaybookCard.tsx`, `PlaybookListRow.tsx`, `AddPlaybookModal.tsx`, `RunCredsModal.tsx`, `PlaybookLogDialog.tsx`, 공통 `components/common/ClusterSidebar.tsx`)
- **목적 / UX**: 클러스터별로 등록된 Ansible playbook을 조회·실행하고 실행 결과(OK/Changed/FAILED)를 확인한다. 운영자가 여러 클러스터에 걸쳐 동일 계열의 점검/조치 playbook을 한 화면에서 일괄(Run All) 또는 개별 실행하고, 결과를 Markdown 리포트로 export 할 수 있다.
- **UI 구성**:
  - 좌측 `ClusterSidebar` — **multiSelect** 모드(`iconOnly` + `allowAll` + `multiSelect`), 빈 배열은 "전체 클러스터"를 의미 (CLAUDE.md에서 multiSelect 패턴의 기준 예시로 명시된 페이지).
  - 헤더: 상태 카운트 배지(OK/Changed/Failed), List/Card 뷰 토글, 정렬(이름/상태/최근 실행순) 컨트롤, `Export .md`, `Run All`(RoleGate: admin/operator), `Register Playbook`(RoleGate: admin/operator) 버튼.
  - 본문: List 뷰(`PlaybookListRow`, `dnd-kit` 드래그 정렬) 또는 Card 뷰(`SortableCardCell` → `PlaybookCard`) — `useLocalOrder` 훅으로 클러스터 선택 조합별 순서를 localStorage에 보존.
  - 모달: `AddPlaybookModal`(등록/수정, DB 관리형 playbook file/inventory 또는 구형 path 방식 선택), `RunCredsModal`(단일 실행 시 SSH 자격증명 입력, sessionStorage에 세션 캐시), `PlaybookLogDialog`(실행 로그 상세 — **[2026-09-15, D-066]** `runHistory.length > 1` 이면 "Raw output" 위에 이전 실행 이력 테이블(시각/상태/트리거/실행자/소요시간/메시지) 추가 노출).
- **Frontend**: `usePlaybooks`, `useCreatePlaybook`, `useUpdatePlaybook`, `useDeletePlaybook`, `useRunPlaybook`(백그라운드 실행 + 진행 폴링, R1), `useCancelPlaybookRun`(R2), `useToggleDashboard`, `usePlaybookRuns(playbookId, enabled)`(**[2026-09-15, D-066]** 신규 — `GET /playbooks/{id}/runs` 조회, `PlaybookLogDialog` 에서 사용)(모두 `hooks/usePlaybook.ts`, TanStack Query) + `usePlaybookStore`(Zustand: `playbooks`, `runningIds`) + `useClusterStore`/`useClusters`(전체 클러스터 목록) + `useLocalOrder`(드래그 순서 로컬 보존). 로컬 state로 `selectedClusterIds`(다중 선택), `sortKey/sortDir`, `viewMode`, `credsTarget`, `logTarget` 관리. 호출 함수: `playbooksApi.exportReport`(직접 호출, blob 다운로드) 외 CRUD/실행은 훅을 통해 `playbooksApi.getAll/create/update/delete/run/toggleDashboard/getRuns`.
- **Backend**: `GET /api/v1/playbooks`(목록, cluster_id 옵션), `POST /api/v1/playbooks`(등록, `require_operator`), `PUT /api/v1/playbooks/{id}`(수정), `DELETE /api/v1/playbooks/{id}`, `PATCH /api/v1/playbooks/{id}/dashboard`(대시보드 토글), `GET /api/v1/playbooks/dashboard/{cluster_id}`, `POST /api/v1/playbooks/{id}/run`(동기 실행, SSH 자격증명은 DB 저장 없이 extra_vars로만 전달), `GET /api/v1/playbooks/report`(Markdown export), `GET /api/v1/playbooks/{id}/runs`(**[2026-09-15, D-066]** 신규 — append-only 실행 이력, `last_result` 최신 스냅샷과 별개) — 모두 `backend/app/routers/playbooks.py`. 실행은 `backend/app/services/playbook_service.py`(`execute_playbook_run` — inventory 해석 + SSH 자격증명 병합 후 `playbook_executor.run_playbook` 호출, `Playbook.last_result`(compat) 와 신규 `PlaybookRun` 행을 함께 커밋)를 거치며, `backend/app/services/playbook_executor.py`(`run_playbook`, local/ssh 모드, ansible JSON callback 파싱)가 실제 subprocess 실행을 담당한다. inventory가 없으면 `playbook_service.cluster_node_hosts()`로 K8s 노드 IP 동적 inventory 생성. 모델: `backend/app/models/playbook.py`(`Playbook`, FK `cluster_id`/`playbook_file_id`/`inventory_id`; **`PlaybookRun`(2026-09-15 신규)** — 실행 1회 = 1행, `trigger`/`triggered_by_username`/`status`/`raw_output`/`duration_ms` 등, `BatchJobRun` 과 동일한 append-only 이력 패턴), `AnsiblePlaybookFile`/`AnsibleInventory`(DB 관리형 자산, `ansible_assets.py` 라우터 — `/playbook-files`, `/playbook-inventories`)도 함께 참조. 실행 시 `audit_logger.record()`로 감사 로그 기록.
- **핵심 기능**:
  - 다중 클러스터 선택 필터링(클라이언트 사이드) + 클러스터 라벨 표시(2개 이상 선택 시)
  - List/Card 뷰 전환 및 드래그 앤 드롭 순서 변경(선택 조합별 별도 순서 키)
  - 단일 실행 시 세션 캐시된 SSH 자격증명 재사용, 없으면 모달로 입력받음; Run All은 캐시된 자격증명으로 일괄 실행
  - 실행 상태 실시간 표시(healthy/warning/critical/running, `runningIds` Zustand 세트)
  - Dashboard 노출 토글(`show_on_dashboard`) — 메인 Dashboard 화면에 카드로 표시
  - 클러스터 단일 선택 시 해당 클러스터 한정 Markdown 리포트 export, 다중/전체 선택 시 전체 export
  - **[2026-09-15, D-066]** 실행 이력이 `Playbook.last_result`(최신 1건만 덮어씀) 와 별개로 `PlaybookRun` 테이블에 append-only 로 전부 보존 — 로그 다이얼로그에서 과거 실행들을 함께 확인 가능. 이 화면 밖에서도 점검 매트릭스/운영 점검 콘솔이 **이름**으로 이 Playbook 을 카탈로그 항목으로 연결해 실행할 수 있다(아래 "요청사항" 및 "운영 점검 콘솔"/"홈" 섹션 참고) — 그 실행도 동일하게 `PlaybookRun` 에 쌓인다.
- **URL 상태(D-029)**: `?cluster=`(쉼표 구분 다중) · `sort`(`manual`|`name`|`status`|`lastRunAt`)/`dir` · `view`. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-10-12]** 등록·수정 모달(`AddPlaybookModal`)에 **실행 제한 시간(초, 10~1800)** 입력 — `playbooks.timeout_seconds`, 비우면 기본 30초. 점검 매트릭스·스케줄 실행에 그대로 적용되고 매트릭스 셀 태스크 한도도 +60초로 늘어난다.
  - **[2026-10-21] 화면 점검 반영(F1~F4·S1·D1~D4)** — 정렬에 **사용자 지정 순서**(`?sort=manual`) 추가: 다른 정렬 중에 드래그하면 보이는 순서를 저장하고 manual 로 전환(예전엔 정렬이 드래그를 덮었고, `useLocalOrder` 가 첫 로딩 때 저장 순서를 지워 새로고침마다 초기화). 카드 보기에 실행 로그 버튼·클러스터 이름(`PlaybookCard` `onViewLog`/`clusterName`/`dragHandle`, MacCard 슬롯). 전체 실행은 `useMyClusterAccess` 로 operate 권한 없는 클러스터 플레이북을 제외하고 확인 창에 제외 건수 표시, 대상 0개면 확인 창 자동 닫힘(`busy` 오용 제거). `RunCredsModal` "기억하기" 기본 꺼짐(이전에 켠 세션이면 유지, 끄고 실행하면 저장값 삭제). 버튼·입력 `rounded-xl`, 정렬 방향 아이콘, 리포트 파일명 `playbook-report-<날짜>.md`, 목록 행은 `Card` 프리미티브.
  - **[2026-10-21] 실시간 로그(R1)·실행 취소(R2)** — 실행 버튼이 `POST /playbooks/{id}/runs` 로 백그라운드 실행을 시작하고(자격증명은 그 backend 프로세스의 실행 스레드에만, 저장·브로커 전달 없음) `GET /playbooks/runs/{run_id}?since=N` 을 1초마다 읽어 PLAY·TASK·호스트별 결과 줄을 실행 로그 패널에 실시간으로 쌓는다(`useRunPlaybook`). 패널 헤더 **실행 취소**(`CancelPlaybookRunsButton`, 여러 건이면 "실행 N건 취소") → `POST /playbooks/runs/{run_id}/cancel` → 실행 스레드가 1초 안에 ansible 프로세스 그룹을 끊고 `cancelled` 로 마감(플레이북 상태·최신 결과는 그대로). 같은 플레이북 중복 실행은 409. 진행 줄은 `PlaybookRun.log_lines`(상한 2000줄), 서버 재시작으로 끊긴 실행은 조회 시 실패로 마감(`reap_if_stale`). 진행·결과는 콜백 플러그인 `services/ansible_callbacks/pep_events.py` 가 만든다 — 이미지의 ansible-core 2.16 에 `json` stdout 콜백이 없어 실행이 "Invalid callback for stdout specified: json" 으로 실패하던 문제도 함께 해결(원문 출력은 기본 콜백의 사람이 읽는 출력). 로그 다이얼로그가 camelCase 응답 키를 못 읽어 원문 출력·실패 태스크가 비어 보이던 문제 수정, 이력의 `실행 중`/`취소됨` 배지. 대시보드 플레이북 카드 실행도 같은 경로.

### Batch Jobs (홈 `/` → **플랫폼 현황** 탭의 **배치잡** 서브탭, 구 독립 라우트 `/batch-jobs`)

> **2026-10-14 (D-128)**: "선택 N개 실행" 이 잡별 큐잉/스킵(사유) 줄을 남긴 뒤 각 잡의 bulk run 을 폴링해 상태 변화·exit·오류를 실행 로그와 단계 칩으로 보여준다.

> **화면 병합(2026-08)**: 독립 사이드바 메뉴였던 Batch Jobs 를 삭제하고 홈의 "플랫폼 현황" 탭
> 안 서브탭으로 접었다 — 둘 다 클러스터 단위 운영 화면이라 화면 수를 줄인 것뿐, 데이터
> 모델/백엔드는 무변경이다(배치잡은 상태를 바꾸는 "액션", 점검 매트릭스는 읽기 전용
> "상태 조회"라 매트릭스 셀 자체로 흡수하지는 않았다 — `HomePage.tsx` 안에서 컴포넌트를
> 그대로 재사용). 진입: 홈 → `플랫폼 현황` 탭 → `배치잡` 서브탭(Settings 접근 제어에서
> `/batch-jobs` 를 끄면 이 서브탭 버튼 자체가 안 보임 — `useNavCatalog().featureAllowed`).
> 사이드바 `DevOps` 그룹 메뉴에서는 빠졌다. 구 URL `/batch-jobs` 는 `/` 로 리다이렉트되고,
> `panelRegistry.ts` 의 Island 패널 등록(`BatchJobsPage` 직접 임베드)은 라우트와 무관해
> 그대로 유지된다. `BatchJobsPage` 는 원래 독립 라우트 페이지라 전체화면 셸을 두르는데,
> `HomePage.tsx` 가 `.island-embed` 래퍼(Your Island 임베드와 동일 패턴, `index.css`
> `.island-embed :is(.min-h-screen,...)` 규칙)로 그 셸을 무력화해 서브탭 안에 자연스럽게
> 앉힌다.

- **파일**: `frontend/src/pages/BatchJobsPage.tsx`(현재 `HomePage.tsx` 가 임베드) (+ `components/batch-jobs/BatchJobTable.tsx`, `BatchJobRow.tsx`, `BatchJobClusterGroup.tsx`, `CronBadge.tsx`, `BatchJobFilters.tsx`, `BatchJobSlideOver.tsx`(+`.EditForm`/`.RunForm`/`.RunHistory`/`.SavedCreds`), `BatchJobLogDetail.tsx`, `CreateBatchJobWizard.tsx`(+`.StepType`/`.StepHost`/`.StepSchedule`), `UnregisteredTypeChips.tsx`, `StatusPill.tsx`, 공통 `ClusterSidebar`/`ConfirmDialog`/`ExecOutputTabs`/`useToast`/`ui/tooltip`)
- **목적 / UX**: etcd defrag, snapshot 저장, K8s 완료/실패 Job 정리 등 클러스터별 반복적 운영 작업(batch job)을 등록하고 수동/일괄/스케줄(cron) 실행하며 실행 이력을 확인한다. SSH 잡은 대상 호스트·자격증명을 잡에 저장해두고 재사용하며, non-SSH(클러스터 스코프) 잡은 클러스터 kubeconfig 로 백엔드에서 직접 실행된다.
- **UI 구성**:
  - 좌측 `ClusterSidebar` — **단일 선택 + 전체** 모드(`iconOnly` + `allowAll` + `allLabel="전체"`, `selectedId`/`onSelect`).
  - 헤더: 잡 개수/실패/실행 중 요약, "새 잡" 버튼(클러스터 미선택 시 빈 wizard, 선택 시 prefilled).
  - `MacCard "배치 잡"`: `BatchJobFilters`(상태 필터 + 검색), 체크박스 다중 선택 시 일괄 실행 바(저장된 자격증명으로 `bulkRun`). **전체 모드**에서는 잡이 등록된 클러스터별로 `BatchJobClusterGroup` collapsible 섹션(클러스터명·region·운영등급·잡/실패/실행중 통계 헤더 + 섹션별 `BatchJobTable` + `UnregisteredTypeChips`)으로 그룹핑되고, **단일 클러스터 선택**시에는 기존처럼 flat `BatchJobTable` + `UnregisteredTypeChips`. 그룹 섹션 테두리+상태 dot 는 cron 건강 상태(`filters.ts` `aggregateCronHealth`)로 착색 — 정상 초록/비정상 레드/중지 회색/실행 중 블루, 접힌 상태에서도 판독 가능.
  - `BatchJobTable` 각 행(`BatchJobRow`): 좌측 보더가 cron 건강 상태(`cronHealth`) 색으로 tint(선택 시 primary), cron 컬럼은 `CronBadge`(색상 코드 배지 — 등록됨/대기 중/평가 오류/자격증명 없음/꺼짐 + hover 툴팁으로 cron 식·활성화·저장 자격증명·스케줄러 최근 평가·최근 실행 노출), 우측 "실행" 컬럼에 상태에 따라 ▶(즉시 실행, hover 로 잡 상세 툴팁) 또는 ■(중지, 실행 중일 때만) 아이콘.
  - 우측 `BatchJobSlideOver` — 행 클릭 시 잡 상세(수정/실행/이력/자격증명), 뷰포트 <1280px에서는 overlay 모드. 실행 이력 위에 **"최근 실행 로그"**(`BatchJobLogDetail` — mc 클라이언트 콘솔과 동일한 상태/트리거/실행자/호스트/exit/시간 sticky 헤더 + **실행 단계 타임라인**(`ExecutionStepsTimeline` 재사용, 타입 descriptor 의 `stepPlan`+run 의 `steps`) + **실측 명령 trace**(`CommandTraceList` — kind 배지/exit/duration/펼침 출력) + `ExecOutputTabs`)가 펼치지 않아도 항상 노출. 실행 중인 잡은 액션 바의 "지금 실행" 버튼이 "지금 중지"로 바뀐다.
  - `CreateBatchJobWizard`(3단계: 타입 → 호스트 → 스케줄) — 1단계에 **실행 방식** 토글(시스템 제공/스크립트 선택, Phase 2): "스크립트 선택" 시 `/scripts` 라이브러리의 shell/ansible_playbook kind 스크립트만 고를 수 있고(python 은 Phase 2 K8s Job 실행기 대기 — 목록에서 제외), 버전 고정(항상 최신/특정 버전) 선택 가능. 등록 후에는 job_type(및 스크립트 연결)이 불변이라 EditForm/슬라이드오버 헤더는 잡 타입 대신 스크립트 이름을 표시. 삭제/중지 시 `ConfirmDialog`(위험 확인).
- **Frontend**: `useBatchJobTypes`, `useBatchJobs`, `useDeleteBatchJob`(+ 컴포넌트 내부에서 `useCreateBatchJob`/`useUpdateBatchJob`/`useRunBatchJob`/`useStopBatchJob`/`useTestBatchJobConnection`/`useBatchJobRuns`(15초 폴링), 모두 `hooks/useBatchJobs.ts`), `useClusters`. 순수 로컬 state(Zustand 스토어 없음)로 `selectedClusterId`, `statusFilter`, `search`, `sort`, `selectedJob`, `wizardCtx`, `selectedIds`(일괄 실행용), `collapsedClusterIds`(그룹 접기), `overlayMode`(matchMedia) 관리. 일괄 실행은 훅이 아닌 `batchJobsApi.bulkRun()` 직접 호출 + `useToast`로 결과 알림. cron 배지/즉시 실행·중지 아이콘의 hover 는 shadcn `Tooltip`(Base UI, `components/ui/tooltip.tsx`) — `BatchJobTable` 루트를 `TooltipProvider` 로 감싼다.
- **Backend**: `GET /api/v1/batch-jobs/types`(등록된 job_type 목록, `requires_ssh` 포함), `GET/POST /api/v1/batch-jobs`, `PUT/DELETE /api/v1/batch-jobs/{id}`, `POST /api/v1/batch-jobs/{id}/run`(동기, timeout 600s), `POST /api/v1/batch-jobs/{id}/stop`(실행 중지 — 아래 참고), `POST /api/v1/batch-jobs/bulk-run`(Celery `run_batch_job.delay()`로 비동기 큐잉, 저장된 자격증명 없으면 스킵), `GET /api/v1/batch-jobs/{id}/runs`, `GET /api/v1/batch-jobs/runs/{id}`, `POST /api/v1/batch-jobs/{id}/test-connection`(SSH 잡은 SSH 연결 검증, non-SSH 잡은 K8s 사전 점검 `_k8s_preflight` — kubeconfig 해석→kubectl 바이너리→인증 /healthz→RBAC can-i 를 `mode:"k8s"`+`checks[]` 로 반환) — 전부 `backend/app/routers/batch_jobs.py`. create/update/delete/run/bulk-run/stop 은 `audit_logger.record()`(action=`batch_job.*`)로 감사 로그도 남긴다(admin 이 Settings 감사 로그 조회에서 누가/언제/무엇을 했는지 추적). 서비스: `app/services/batch_job_service.py`(`execute_job`, `get_job_or_404` — 수동/일괄 실행 시 요청 사용자를 `triggered_by_user_id`/`triggered_by_username` 로 전달; `_run_and_record` 가 실행 *전*에 BatchJobRun 을 status="running" 으로 먼저 만들어 중지 대상이 항상 존재하게 함), `app/services/batch_jobs/`(`@register_executor` 패턴으로 job_type별 executor 등록, `list_executors`/`get_executor`; SSH executor `etcdctl_defrag`/`shell_command` + non-SSH(`requires_ssh=False`) executor `k8s_job_cleanup` — 클러스터 kubeconfig 로 kubectl 직접 실행, dry_run 기본; `script_executor.py`(`job_type="script"`, Phase 2) — `BatchJob.execution_mode="script"` 인 잡 전용, 실제 shell/ansible 내용은 `execute_job()` 이 `script_id`/`script_version_id`(null=항상 최신)로 `ExecutableScript(Version)` 을 로드해 `ExecutionContext.script_kind/script_content/script_inventory_content` 에 주입하고 `BatchJobRun.script_version_id` 로 실제 실행된 버전을 스냅샷; `base.py` 의 `CancelToken` 이 SSH client/kubectl Popen 을 attach 해 중지 요청 시 강제 종료), `app/services/active_runs.py`(수동 실행용 in-process 취소 레지스트리), `app/services/ssh_runner.py`(paramiko 기반 `test_connection`, `_exec_ssh`/`run_bulk` 가 `cancel_token` 을 받아 SSH client 를 attach), `app/services/secret_box.py`(자격증명 암/복호화). 모델: `backend/app/models/batch_job.py`(`BatchJob` — cron·`encrypted_password`/`encrypted_private_key`·`last_schedule_check_at`/`last_schedule_note`·`active_task_id`(Celery revoke 대상 추적)·**`execution_mode`(system/script)·`script_id`/`script_version_id`(Phase 2 — FK, null 버전=항상 최신)**; `BatchJobRun` — `triggered_by_user_id`/`triggered_by_username`(실행자 스냅샷)·`params_snapshot`(그 실행에 실제로 쓰인 merge 후 파라미터, admin 감사용)·**`steps`/`commands`(JSONB — 단계별 실행 trace + 실측 명령 기록, deep check `ExecutionStep` 과 동일 shape, 예외 경로 포함 영속)**·**`script_version_id`(스크립트 기반 잡이 이 실행에서 실제로 사용한 버전 스냅샷)**, status 에 `cancelled` 추가). 실행기 계측: `services/batch_jobs/base.py` 의 `_step()`/`_record_command()`/`step_plan`(타입별 정적 단계 계획, descriptor 로 노출), kubectl 실패는 `services/k8s_diagnose.py` `classify_kubectl_failure` 로 connect_error/auth_error/error 분류, kubeconfig 실패 사유는 `services/kubeconfig.py` `resolve_kubeconfig` 가 생성.
- **핵심 기능**:
  - 클러스터 단일 선택/전체 보기(전체는 클러스터별 그룹 섹션), 상태 필터(전체/실패/실행중 등) + 텍스트 검색
  - 체크박스 다중 선택 후 저장된 자격증명으로 여러 클러스터 잡을 Celery 백그라운드 일괄 실행(`bulk-run`), 큐잉/스킵 결과를 토스트로 안내
  - 잡별 슬라이드오버에서 수정/수동 실행(요청 시 자격증명 override 가능)/최근 실행 로그(`BatchJobLogDetail`)/실행 이력(`BatchJobSlideOver.RunHistory`)/저장된 자격증명 관리(`.SavedCreds`)
  - cron 스케줄 등록 시 자격증명·기본 호스트 저장이 필수(422로 강제, `_require_cron_credentials`) — 백엔드가 매분 silent skip 되는 상황을 사전 차단. non-SSH 타입(`requires_ssh=False`)은 이 검증에서 제외(호스트/자격증명 불필요)
  - **K8s Job 정리(`k8s_job_cleanup`)**: 완료/실패 Job 을 kubeconfig 로 조회·삭제하는 non-SSH 잡 — dry_run 기본, active Job 보호, `older_than_hours`/네임스페이스 제외/라벨 셀렉터 필터. 위저드/실행 폼이 호스트·자격증명 입력을 자동 생략
  - 연결 테스트(`test-connection`): SSH 잡은 SSH 자격증명/네트워크 검증, non-SSH 잡은 "사전 점검" — kubeconfig/kubectl/인증 healthz/RBAC 단계별 결과를 실행 폼에 행으로 표시
  - **단계별 실행 추적**: 실행 결과·이력 카드에 실행 단계 타임라인 + 실측 명령 trace 표시 — 어느 단계에서 실패했는지, 실제 어떤 명령이 나갔는지(exit/출력 발췌) 판독. kubectl 실패는 연결/인증/기타로 분류돼 상태 pill 에 반영
  - 실행 이력 15초 자동 갱신 + 트리거 배지(수동/스케줄/일괄), 일괄 실행은 trigger="bulk" 로 기록
  - **admin 실행 추적성**: 실행자(수동/일괄만, 스케줄은 시스템)와 그 실행에 실제로 쓰인 파라미터 스냅샷(dry_run 여부 등)이 로그 상세 카드에 노출되고, 등록/수정/삭제/실행/중지는 감사 로그에도 기록
  - **실행 중지**: 테이블 행 또는 슬라이드오버에서 실행 중인 잡을 즉시 중지 — 수동 실행은 SSH 채널/kubectl 프로세스를 직접 닫아, 스케줄/일괄은 Celery revoke(terminate)로 중단. 실제 강제종료 성공 여부와 무관하게 DB 상태는 항상 `cancelled` 로 정정됨
  - **행별 즉시 실행**: 잡을 열지 않고 테이블에서 바로 실행하는 ▶ 아이콘(저장 자격증명/non-SSH 필요, 없으면 비활성화+안내). **`enabled=false`(비활성화)면 스케줄뿐 아니라 이 ▶ 버튼과 슬라이드오버 "실행" 폼도 함께 막힌다**(서버 `POST /{id}/run` 도 400 으로 동일하게 거부 — 이전엔 스케줄 디스패처/일괄 실행만 `enabled` 를 지켰고 이 즉시 실행 경로만 검사가 빠져 있었다). 꺼진 잡은 이름 아래 `PowerOff` 아이콘 + "사용 안 함" 배지로 표시되고, ▶ 버튼/실행 폼 모두 비활성화 사유(꺼짐 vs 자격증명 없음)를 구분해 툴팁으로 안내한다. "꺼짐"의 의미는 **앞으로의 새 실행(스케줄+수동)만 막는 것**이고 이미 클러스터에 떠 있는 K8s 리소스는 건드리지 않는다(`k8s_job_cleanup` 은 애초에 영속 Job/CronJob 리소스를 만들지 않고 `kubectl get/delete jobs` 만 수행하므로 "꺼도 남아있는 리소스"가 존재하지 않는다).
  - 미등록 job_type을 클러스터별로 안내하는 `UnregisteredTypeChips` → wizard로 바로 등록 유도
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-09-15, D-066]** 이 화면 자체는 무변경 — 다만 점검 매트릭스/운영 점검 콘솔이 여기 등록된
    잡을 **이름**으로 카탈로그에 연결해 실행할 수 있게 됐다(`BatchJob.name` 이 논리 키, 기존
    `BatchJobRun` 이력에 그대로 쌓임). 무인 실행(매트릭스 cron/일괄)은 이 화면의 "저장된 자격증명"만
    사용하고, 없으면 결과 메시지에 사유가 남는다. 자세한 내용은 "운영 점검 콘솔"/"홈" 섹션 참고.

### 주요 명령어 모음 목록 (`/commands`)

- **파일**: `frontend/src/pages/CommandsPage.tsx` (+ `components/commands/CommandsTable.tsx`, `components/common/ConfirmDialog`)
- **목적 / UX**: 자주 쓰는 kubectl/helm/docker/ansible 등 CLI 한 줄을 의미·주의사항·중요도(정보~치명)와 함께 기록해두는 운영 레퍼런스 라이브러리. 파괴적 명령(critical)은 시각적으로 강조되어 실수 방지에 도움을 준다. 클러스터 종속 화면이 아니라 전역 지식 목록이다.
- **UI 구성**:
  - `ClusterSidebar` 미사용 — 클러스터와 무관한 전역 목록 화면.
  - 헤더 + "새 명령어" 버튼(`/commands/new`로 이동).
  - `MacCard`(필터 바): 검색창(명령어/의미/주의사항/태그), 카테고리 드롭다운(등록된 항목에서 동적 추출), 중요도 드롭다운, 총 건수 표시.
  - `MacCard`(리스트, `bodyPadding="p-0"`): `CommandsTable` — 인라인 수정/생성/삭제/pin 토글 지원, 행 클릭 시 `/commands/{id}/edit`으로 이동해 상세 폼 오픈.
  - 삭제 시 `ConfirmDialog`.
- **Frontend**: `useCommands(queryParams)`, `useDeleteCommand`, `useUpdateCommand`, `useCreateCommand`(모두 `hooks/useCommands.ts`, TanStack Query). 로컬 state: `search`, `filterCategory`, `filterImportance`, `confirmDelete`. `queryParams`를 `useMemo`로 구성해 `commandsApi.list({q, category, importance})` 호출(테이블 인라인 편집은 `updateInline.mutate`/`createInline.mutate`로 즉시 반영).
- **Backend**: `GET /api/v1/commands`(검색/카테고리/중요도 필터, `q`는 command/description/caution/tags/category ILIKE), `POST /api/v1/commands`(`require_operator`), `PUT /api/v1/commands/{id}`(`require_operator`), `DELETE /api/v1/commands/{id}`(`require_operator`) — `backend/app/routers/commands.py`. 목록은 pinned → importance(critical 우선) → sort_order → updated_at 순으로 파이썬에서 재정렬(`_IMPORTANCE_RANK`). 모델: `backend/app/models/command_entry.py`(`CommandEntry`, PK는 UUID 문자열, `importance`/`pinned`/`sort_order`/`confluence_url` 필드 포함).
- **핵심 기능**:
  - 텍스트 검색 + 카테고리/중요도 필터 조합
  - 중요도별 색상 구분(info/low/medium/high/critical), critical은 경고 아이콘과 함께 강조
  - 상단 고정(pinned) 토글로 자주 쓰는 명령을 목록 최상단에 유지
  - 테이블에서 바로 인라인 수정/신규 추가 가능(폼 페이지 이동 없이)
  - Confluence 문서 링크 연결(`confluenceUrl`)로 상세 문서 참조
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 스크립트 라이브러리 (`/scripts`)

- **파일**: `frontend/src/pages/ScriptsPage.tsx` (+ `components/scripts/{ScriptListPanel,ScriptCreateForm,ScriptDetailPanel}.tsx`, `components/common/{ConfirmDialog,CommandTraceList}`, `components/daily-check/ExecutionStepsTimeline`)
- **목적 / UX**: Batch Jobs·점검 매트릭스의 실행 로직을 파이썬 파일 하드코딩이 아니라 **DB 저장·버전관리되는 스크립트**(Python/Ansible Playbook/Shell)로 관리하는 신규 화면 — `docs/02-design/features/batch-jobs-execution-redesign.design.md` Phase 1. 클러스터 종속 화면이 아닌 전역 라이브러리라 `ClusterSidebar` 미사용. Phase 1 시점에는 아직 어떤 Batch Job/점검 항목도 스크립트를 참조하지 않는다(연결은 Phase 2).
- **UI 구성**:
  - 좌측 `MacCard`: "새 스크립트" 버튼 + 이름 검색 + kind 필터 칩(전체/Python/Ansible/Shell) + 스크립트 목록(kind 배지·태그·시스템 스크립트 표시).
  - 우측 `MacCard`: 선택 상태에 따라 3가지 뷰 — 생성 폼(`ScriptCreateForm`) / 상세(`ScriptDetailPanel`) / 빈 상태 안내.
  - 상세 패널 탭 4종: **편집**(textarea 에디터 + 변경 메모 입력 + "저장(새 버전)", ansible_playbook 은 인벤토리 textarea 추가 노출) / **버전 이력**(버전별 메모·작성자·시각, 현재 버전이 아니면 "롤백" 버튼) / **테스트 실행**(대상 호스트/포트/사용자/인증방식(비밀번호·개인키) 입력 폼 → 실행 → `ExecutionStepsTimeline` + `CommandTraceList` 로 결과 표시, python kind 는 안내 배너로 Phase 2 예정임을 명시) / **어디서 쓰이나**(참조하는 Batch Job/점검 항목 수 — Phase 1 은 항상 0).
  - 헤더 우측 연필(이름/설명/태그 인라인 수정) + 휴지통(삭제, `ConfirmDialog`, 시스템 스크립트는 버튼 자체가 숨음) 아이콘.
- **Frontend**: `hooks/useScripts.ts` — `useScripts(filter)`, `useScript(id)`, `useScriptVersions(id)`, `useCreateScript`, `useUpdateScript`, `useDeleteScript`, `useCreateScriptVersion`, `useSetCurrentScriptVersion`, `useTestRunScript`(결과 영속화 없음 — mutate 결과만 로컬 state 로 표시). `services/api.ts` `scriptsApi`.
- **Backend**: `backend/app/routers/scripts.py` — CRUD(`GET/POST /scripts`, `GET/PUT/DELETE /scripts/{id}`), 버전(`GET/POST /scripts/{id}/versions`, `GET /scripts/{id}/versions/{version}`, `PUT /scripts/{id}/current-version`), 테스트 실행(`POST /scripts/{id}/test-run` — `shell`→SSH(`services/ssh_runner.py` 재사용), `ansible_playbook`→`services/playbook_executor.run_playbook` 재사용, `python`→501 안내(Phase 2 K8s Job 실행기 예정)), 접근 토글(`GET/PUT /scripts/access-settings`). 권한은 `require_operator` 기본 + `AppSetting(script_library_admin_only)` 토글이 켜지면 `require_admin` 으로 승격(§4.5). 모델: `backend/app/models/executable_script.py`(`ExecutableScript`/`ExecutableScriptVersion` — 버전은 append-only, `current_version_id` 는 순환 FK라 `use_alter=True`로 생성).
- **핵심 기능**:
  - 새 버전 저장은 자동으로 "현재 버전"이 되고, 이전 버전은 불변으로 남아 롤백 가능(포인터만 이동, 새 버전 생성 없음)
  - 테스트 실행은 저장 전 편집 중인 초안 그대로 실행 가능 — 결과/자격증명 모두 영속화하지 않음
  - is_system 스크립트(향후 Phase 2 에서 기존 executor 이관분)는 삭제 불가
- **11차 감사 반영(2026-10-20)**:
  - 목록이 403 이면 2단 레이아웃 대신 권한 안내(`ErrorState`), 상세는 로딩·404("목록으로")·오류(다시 시도)를 구분한다. 쓰기 버튼은 `useCanEditScripts`(operator + 관리자 전용 설정) 로 비활성 + 사유.
  - 저장·롤백: `usedByCount > 0` 이면 확인 창 — "항상 최신으로 참조하는 배치잡 N건이 다음 실행부터 vN 을 씁니다" + 잡 목록(고정 잡은 영향 없음으로 별도 표시). 응답 `used_by[]`(`job_id`·`name`·`cluster_id`·`cluster_name`·`pinned`·`pinned_version`·`enabled`·`cron`).
  - "어디서 쓰이나" 탭은 잡·클러스터·버전 참조·스케줄 표. 미저장 편집본이 있으면 다른 스크립트·새 스크립트로 넘어가기 전에 확인. Python 은 테스트 실행 미지원이라 버튼 비활성 + 사유.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 명령어 등록 / 수정 (`/commands/new`, `/commands/:id/edit`)

- **파일**: `frontend/src/pages/CommandFormPage.tsx` (내부 `CommandForm` 컴포넌트, `components/common/ConfluenceUrlInput`)
- **목적 / UX**: `/commands` 목록에서 진입해 명령어 항목을 상세 입력 폼으로 신규 등록하거나 수정한다. 카테고리·중요도·명령어 본문·의미·주의사항·예시·태그·Confluence 링크까지 구조화된 필드로 입력받는다.
- **UI 구성**:
  - `ClusterSidebar` 미사용.
  - sticky 상단 바: 뒤로가기(`/commands`) + "명령어 수정"/"새 명령어" 라벨.
  - 카드 폼: 카테고리/중요도/상단고정 3열, 명령어(필수, textarea, monospace), 의미, 주의사항, 예시(선택, monospace), 태그(쉼표 구분), `ConfluenceUrlInput`, 하단 취소/저장 버튼.
  - 수정 모드는 단건 fetch 엔드포인트 대신 `/commands` 목록 쿼리 캐시에서 `id`로 항목을 찾아 초기값 구성(전용 detail fetch 없음).
- **Frontend**: `useCommands()`(목록 캐시 재활용, edit 모드에서 `listData.data.find(id)`로 initial 값 도출), `useCreateCommand`, `useUpdateCommand`(`hooks/useCommands.ts`). `useToast`로 저장 성공/실패 알림, `formatApiError`로 에러 메시지 정규화. 로컬 state로 각 폼 필드(`category`, `command`, `description`, `caution`, `examples`, `tags`, `importance`, `pinned`, `confluenceUrl`) 및 `error` 관리.
- **Backend**: 신규 등록 시 `POST /api/v1/commands`, 수정 시 `PUT /api/v1/commands/{id}`(둘 다 `require_operator`) — `backend/app/routers/commands.py`. 별도의 `GET /api/v1/commands/{id}` 단건 조회 엔드포인트가 존재하지만 이 화면에서는 사용하지 않고 목록 쿼리 캐시를 재사용한다. 모델은 `CommandsPage`와 동일한 `backend/app/models/command_entry.py`(`CommandEntry`).
- **핵심 기능**:
  - 필수 필드(`command`) 미입력 시 클라이언트 사이드 유효성 검사 후 저장 차단
  - 저장 성공 시 토스트 알림 후 `/commands` 목록으로 자동 복귀
  - 수정 모드에서 목록 로딩 중/대상 없음 상태를 각각 별도 안내 문구로 표시
  - 신규/수정 공통 폼 컴포넌트(`CommandForm`) 재사용으로 로직 중복 최소화
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

## 업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우

### 업무 관리 게시판 (`/tasks-mgmt`)

> **2026-10-15 (D-136)**: 행 메뉴 Jira 새로고침·보내기·Confluence 반영이 보드 실행 로그(`work-items-integration`)에 필드별 결과를 남긴다(보내기 `fieldErrors` 포함). Jira 가져오기·Confluence 연결 모달과 Jira 보내기·연결·발급·ServiceNow 등록 대화상자도 각자 실행 로그를 쓴다.

- **파일**: `frontend/src/pages/WorkItemBoardPage.tsx` (+ `components/work-items/WorkItemKanban.tsx`, `WorkItemCalendar.tsx`, `WorkItemTableRow.tsx`, `WorkItemEpicView.tsx`, `WorkItemActionsMenu.tsx`, `ColumnSettingsMenu.tsx`, `WorkItemBoardSettingsModal.tsx`, `JiraImportModal.tsx`, `JiraProvisionModal.tsx`, `JiraLinkDialog.tsx`, `ServiceNowRegisterDialog.tsx`, `JiraIssueChip.tsx`, `DocLinkChip.tsx`, `ConfluenceLinkCell.tsx`, `components/dashboard/QuickAddTaskModal.tsx`)
- **목적 / UX**: 전사 업무(유형: 이슈 대응/회의/운영 대응/기타 — 내부 저장값은 `issue`/`meeting`/`task`/`etc`, 레거시 `training` 도 조회는 계속 됨)를 표(목록)/달력/칸반/에픽뷰 4가지 뷰로 조회·필터링·정렬하고, 등록·수정·삭제·CSV 추출·Jira 가져오기까지 처리하는 업무 관리의 메인 허브.
- **공유 범위(멀티테넌시 3단계)**: 폼의 `공유 범위`(`TenantScopeSelect`)로 항목을 테넌트 전용으로 둘 수 있다. 목록·CSV·오늘 요약·상세·댓글·활동·시간 블록 모두 항목 자체와 **소속 프로젝트**의 테넌트를 따라 걸러진다(`services/tenant_scope.py` `work_item_visibility`) — 비공개 프로젝트 안의 항목은 프로젝트 멤버에게만 보인다.
- **UI 구성**:
  - 헤더: 제목 옆 **Settings 아이콘**(`WorkItemBoardSettingsModal`, admin 전용 — 일반 사용자는 아이콘 자체가 안 보임)을 클릭하면 (1) 보여주기 뷰(목록/달력/칸반/에픽뷰) 노출 여부 + 기본 뷰, (2) 헤더 배지(전체/WIP/Done/지연) 노출 여부를 전 사용자 공통으로 설정할 수 있다 — 기본값은 에픽뷰+목록만 노출(기본 뷰=에픽뷰, 달력·칸반은 숨김), 배지 4개는 전부 숨김. 전체/WIP/Done/지연 카운트 배지는 이 설정에 따라 조건부 노출되고, 뷰 전환(`ViewModeBar`)도 노출 설정된 뷰만 탭으로 뜬다. "JIRA" 버튼(Jira 가져오기, `jiraConfig.enabled`일 때만) · "Confluence" 버튼(Confluence 연동, `jiraConfig.confluenceBaseUrl` 설정 시만) · "CSV" 버튼(CSV 추출) — 셋 다 버튼 라벨은 짧게 줄이고 전체 설명은 `title` 툴팁으로 옮겼다 · 업무 등록 버튼
  - 필터 바 — `components/work-items/WorkItemFilterBar.tsx`. 선택형 필터(분류·상태·우선순위·등록 타입·모듈·스프린트)는 모두 `FilterSelect`(Base UI Select, "라벨 + 값" 버튼, 값이 걸리면 강조색)이고 입력·토글은 34px `rounded-xl` 로 통일. 헤더의 JIRA·Confluence·업무 추가 버튼은 viewer 에게 `disabled` + 사유(`useCanOperate`), CSV 는 조회라 항상 활성. 아래는 필터 항목 설명 — **업무 분류 드롭다운**(4개 유형) · **상태 드롭다운**(칸반 상태) · 제목 검색 · **내 업무 토글** · 담당자·우선순위·**등록 타입**·모듈·스프린트·기간(**이번주→2주→이번달→해제 4단 순환** 버튼, from~to)까지 **전부 한 줄에 인라인으로** 노출한다("필터 더보기" 팝오버로 묶지 않음). 우측(`ml-auto`)엔 컬럼 설정 메뉴만 남음(시간표시 토글·사용자 정의 필드 관리 버튼은 제거됨). **기본 필터링은 항상 아무 조건도 없는 상태로 시작** — "필터 저장" 버튼을 눌러야 지금 조합이 사용자별로 저장돼 다음 방문에 복원된다(값이 바뀔 때마다 자동 저장되던 이전 동작 폐지). **등록 타입 필터**(`jiraIssueType`, `GET /work-items` `jira_issue_type` 쿼리파라미터 — ILIKE 정확 일치)는 Jira 이슈 종류가 프로젝트마다 달라 고정 enum 이 아니라, 지금까지 어떤 조회로든 걸려든 값을 계속 누적해(`seenJiraTypes`) `<select>` 옵션으로 쓴다(값이 하나도 없으면 셀렉트 자체를 숨김) — 등록 타입으로 좁혀 걸었을 때 그 값 하나만 남아 다른 선택지가 사라지는 걸 막기 위함
  - 목록 뷰: dnd-kit 기반 컬럼 드래그 정렬 + 행 드래그 정렬(로컬 순서, `useLocalOrder`), 컬럼 리사이즈(`useColumnWidths`)·표시여부(`useColumnLayout`) — **컬럼 폭/순서/표시여부도 필터와 동일하게 계정별 localStorage 키(`item-board-table-v4:{username}`)로 분리 저장**. 기본 컬럼 순서는 상태·담당자·등록 타입·DL#·WIKI·작업제목·시작일·마감일·변경·업무 분류(그 외는 기본 숨김 — **상위업무 포함**, 컬럼 설정에서 켬). **컬럼 폭은 하드코딩 기본값이 아니라 실제 셀 내용 기준 자동맞춤**(표를 잠시 auto 레이아웃·max-content 로 바꿔 재는 `measure: 'intrinsic'` — 기본폭보다 좁게도 맞춘다. **「작업 제목」은 자동맞춤에서 빠지고 남는 폭을 전부 가져간다** — 저장 폭은 최소 폭) — 데이터가 처음 로드된 직후, 아직 아무도 손대지 않은(드래그/자동맞춤 이력 없는) 컬럼만 내용 기준 폭으로 맞춰 그대로 고정·저장한다(`useColumnWidths.autoFitMissing`). 리사이즈 그립을 더블클릭하면 그 컬럼만 지금 렌더된 내용 기준으로 다시 재고 고정한다(`autoFit`, 예전엔 하드코딩 기본값으로 되돌리기만 했음). **컬럼 설정 박스**(`ColumnSettingsMenu`)에 "현재 설정을 기본값으로 저장"(디바운스 우회 즉시 저장 + 토스트 확인) 버튼이 있고, "기본값으로 복원"은 순서·표시여부·폭을 모두 함께 초기화한다(예전엔 폭이 복원 대상에서 빠져 있었음). 등록은 헤더의 "업무 등록" 버튼(`QuickAddTaskModal`) 하나로 통일
  - **"변경" 컬럼**(구 "관리"): 전체 수정·Jira/Confluence 생성·재가져오기·보내기·연결 관리·동기화·하위 업무 추가·삭제까지 최대 8개였던 개별 아이콘을 대표 아이콘(`Settings2`) 하나로 접었다 — hover(또는 클릭)하면 아이콘·색상·라벨을 갖춘 드롭다운 목록이 열린다(항목별 조건부 노출은 기존과 동일: Jira 미연결이면 자동 생성만, 연결됐으면 재가져오기/보내기/연결 관리, `provisionStatus==='partial'`이면 트리거에 경고 점 + 재시도 항목이 노란색). 트리거+드롭다운 로직은 `WorkItemActionsMenu`(목록 뷰·에픽뷰 공유)로 분리돼 있다. 표가 가로 스크롤 + 모서리 라운딩용 `overflow-hidden` 컨테이너 안에 있어 드롭다운을 inline `absolute` 로 열면 잘리므로, `SearchableSelect`의 `menuPortal` 과 동일하게 `document.body` 로 portal + `getBoundingClientRect()` 기반 `position: fixed` 앵커링을 쓴다. 바깥 클릭 닫기는 전체화면 오버레이 대신 `mousedown` 전역 리스너로 처리한다 — 오버레이 방식은 트리거 버튼 위에 얹혀 hover 이벤트를 가로채면서 열림→닫힘이 반복되는 깜빡임 버그가 있었다
  - **"작업 제목" 셀**: 제목 텍스트만 표시(Jira 이슈 키가 섞여 들어가지 않음 — 가져오기 시 요약문만 저장). Jira 키 박스·Confluence 문서 박스는 **"DL#"/"WIKI" 독립 컬럼**으로 분리됨(기본 노출)
  - **DL# 컬럼**: Jira 이슈 키 칩(`jiraIssueKey`, 클릭 시 Jira 새창)
  - **WIKI 컬럼**: Confluence 문서 링크 — `ConfluenceLinkCell`(목록 뷰·에픽뷰 공유) 이 `DocLinkChip`(대표 링크가 없으면 점선 `＋문서` 버튼, 클릭하면 그 자리에서 URL 입력·저장)을 감싸고, Jira 원격 링크에서 찾은 Confluence 페이지가 2개 이상이면 "N" 배지 + 클릭 시 전체 목록 드롭다운(제목·새창 열기)도 함께 보여준다. DL#/WIKI/등록 타입 세 컬럼은 칩 하나만 들어가는 좁은 컬럼이라 오른쪽 패딩을 줄이고(`tightRight` 메타) 폭 자체도 내용 기준 자동맞춤(위 목록 뷰 UI 구성 참고)이라 오른쪽에 여백이 남지 않는다
  - **마감일** 컬럼(기본 노출): Jira 연동 업무는 `duedate` 동기화, 미연동 업무는 직접 편집(인라인 date input). 마감 지났고 미완료(`kanbanStatus !== 'done'`)면 빨간색 강조
  - **담당자 컬럼**(구 "담당자(정/부)"): 정/부 두 명을 함께 편집하던 구조에서 **실제 담당자 한 명만 지정하는 단일 편집 셀**로 단순화됐다(`primaryAssignee`/`assignee` 동시 갱신, 클릭 → 인라인 텍스트 입력). `secondaryAssignee` 필드 자체는 남아 있고 칸반/에픽뷰/멤버보드 등 다른 화면은 여전히 참조한다 — 이 컬럼에서만 편집 UI 가 빠졌다
  - Jira 원본 축 컬럼: **상위업무**(구 "Epic", **기본 숨김** — Epic→Task 체인이 필요하면 에픽뷰를 쓰거나 컬럼 설정에서 켠다) · 등록 타입(구 "이슈 종류", 기본 노출) · 컴포넌트 · 라벨(둘 다 기본 숨김). **"상위업무" 는 Epic→Task 체인을 함께 보여준다** — Epic 과 상위(Task) 가 둘 다 있고 서로 다르면 `JiraIssueChip` 2개를 화살표로 이어 표시(Epic → Task), 하나만 있으면 그 칩만(`jiraEpicKey`/`jiraParentKey` 동시 참조). **"상태" 컬럼이 Jira 상태를 겸한다** — Jira 연결 업무면 칸반 라벨 대신 **Jira 원본 상태명**을 보여주고 점 색은 `statusCategory` 기준(별도 "Jira 상태" 컬럼 없음 — 중복이라 병합)
  - 칸반 뷰: `WorkItemKanban` (상태별 컬럼)
  - 달력 뷰: `WorkItemCalendar`
  - **에픽뷰**: `WorkItemEpicView` — Epic → Task → Sub-task 순으로 정렬한 표. Epic 은 **진짜 Epic Link 값**(`jiraEpicKey`, 없으면 레거시 합본 문자열 `jiraEpic`)으로만 묶는다 — Sub-task 의 상위(parent) Task 를 Epic 대용으로 쓰지 않는다(Jira Server/DC 는 team-managed 프로젝트가 없어 `parent` 는 항상 "상위 Task" 관계일 뿐 Epic 이 아니다; 예전엔 Epic Link 값이 없으면 상위 Task 를 그대로 Epic 으로 취급해 실제로는 Epic 이 아닌 일반 Task 가 그룹 헤더로 잘못 노출되는 버그가 있었다 — `extract_epic_parts`/`jira_service.py`). Task/Sub-task 는 `parentId`(PEP 자체 상하위) 또는 `jiraParentKey`→`jiraIssueKey`(Jira Task→Sub-task) 체인으로 재귀 구성한다 — 상위가 현재 필터 결과에 없으면(다른 조건으로 빠졌거나 안 가져온 경우) 그 항목을 최상위로 취급한다("상위업무" 컬럼의 fallback 표시와 동일 원칙). Epic 없는 업무는 실제 Jira 구조 그대로 맨 뒤 "에픽 없음" 그룹으로 모아 목록에서 빠지지 않는다. Epic 그룹·각 노드 모두 기본 펼침이고 개별 접기/펼치기가 가능(로컬 state, 새로고침 시 초기화 — 개인화 저장 없음). 목록 뷰와 달리 컬럼 커스터마이즈·드래그 정렬은 없는 고정 컬럼(작업/DL/WIKI/상태/담당자/우선순위/마감일/변경) — 구조 자체가 정렬 기준이라 칸반/달력처럼 별도의 읽기 중심 뷰로 둔다. WIKI 셀은 목록 뷰와 동일한 `ConfluenceLinkCell` 을 재사용한다(예전엔 이 뷰에 WIKI 컬럼 자체가 없어 목록 뷰에서 WIKI 를 켜도 에픽뷰엔 반영되지 않았다). "변경" 열은 `WorkItemActionsMenu`(대표 아이콘 + hover 드롭다운)를 목록 뷰와 공유 재사용한다.
  - 모달: `QuickAddTaskModal`(신규 등록 **및 하위 업무 등록** — 상위 업무 등록과 동일한 컴팩트 팝업을 재사용, 하위 업무 등록 시 상위 업무를 읽기전용 칩으로 표시), `JiraImportModal`, `JiraProvisionModal`(Jira 이슈 + Confluence 문서 동시 생성 — `QuickAddTaskModal` 저장 성공 후 연동이 켜져 있으면 자동으로 이어짐, 하위 업무도 대상), 삭제 `ConfirmDialog`. 업무 사용자 정의 필드 관리(`WorkItemCustomFieldsManager`)는 이 페이지에서 진입할 방법이 없음(값 표시/편집은 `WorkItemForm`/`WorkItemReadView` 에서 계속 됨 — 필드 정의 추가/삭제만 접근 경로가 없어진 상태)
- **Frontend**: `useWorkItems(filters)`, `useCreateWorkItem`, `useDeleteWorkItem`(hooks/useWorkItems.ts, TanStack Query), `useClusters`/`useClusterStore`(Zustand), `useProjects`, `useSprints`, `useJiraConfig`(hooks/useJira.ts). 로컬 state로 뷰모드·필터·정렬·only-mine 관리(더 이상 show-time 없음). 기본 조회는 담당자 필터가 비어 있으면 전체 담당자 — "내 업무" 토글을 켜야 로그인 사용자(`useAuthStore` 의 displayName/username)로 좁혀진다. `workItemsApi.exportCsv`(axios blob) 직접 호출. **필터 개인화**: 유형/담당자/우선순위/상태/모듈/스프린트/제목검색/기간/내 업무 여부를 사용자별 localStorage 키(`k8s:item-board:filters:{username}`)에 저장하되, **"필터 저장" 버튼을 눌렀을 때만** 갱신된다(계정별로 분리 — 같은 브라우저를 여러 계정이 써도 섞이지 않음). 스프린트 딥링크(`?sprint=`)는 저장된 값보다 우선하고, 진행중 스프린트 자동 선택 effect 는 제거됨(기본 필터링 없음 원칙과 상충).
- **Backend**: `GET /api/v1/work-items`(목록, 필터 쿼리파라미터 snake_case 변환 — `jira_issue_type`(등록 타입, ILIKE 정확 일치)도 포함), `POST /api/v1/work-items`, `DELETE /api/v1/work-items/{id}`, `GET /api/v1/work-items/export/csv` — `backend/app/routers/work_items.py`. 게시판 공통 설정은 `GET/PUT /api/v1/ui-settings/work-item-board`(`ui_settings.py`, `AppSetting` key `work_item_board_settings` — GET 은 인증만, PUT 은 `require_admin`). 값은 `view_visibility`(뷰별 bool 4개) · `default_view` · `badge_visibility`(배지별 bool 4개)이고, 전부 숨김이면 기본값으로 폴백, `default_view` 가 숨겨진 뷰를 가리키면 우선순위(에픽뷰→목록→칸반→달력)로 폴백한다(`_normalize_board_settings`). 프로젝트명/스프린트명 매핑을 위해 `GET /api/v1/projects`(`projects.py`), `GET /api/v1/sprints`(`sprint.py`)도 호출. Jira 가져오기 가능 여부는 `GET /api/v1/jira/config`(`jira.py`). 행 단위 동기화는 `POST /api/v1/jira/refresh/{id}` · `POST /api/v1/jira/push/{id}`, 연계 생성은 `GET /api/v1/jira/provision/defaults` · `POST /api/v1/jira/provision`. Confluence 상위 페이지 탐색은 `GET /api/v1/jira/confluence/page-info`(제목 조회) · `GET /api/v1/jira/confluence/children`(하위 페이지 목록). 연결 복구는 `POST /api/v1/jira/unlink/{id}` · `POST /api/v1/jira/relink/{id}` · `POST /api/v1/jira/verify-links`. 모델: `backend/app/models/work_item.py` (WorkItem), `backend/app/models/user_jira_credential.py`(`jira_username` — 담당자 매핑용 원본 Jira 로그인 계정). **Jira 가져오기 제목**: `map_jira_issue`(`services/jira_service.py`)와 엑셀 저장(`import_excel_save`) 모두 `title` 을 요약문만 저장한다(구 `"{키} {요약}"` 접두어 형식 제거 — 이슈 키는 화면에서 DL# 컬럼이 별도로 보여줌). Jira 로 되돌려 보낼 때 접두어를 떼는 `strip_issue_key_prefix` 는 과거 데이터 호환용으로 유지.
- **핵심 기능**:
  - 표/달력/칸반/에픽뷰 4뷰 전환 및 유형·상태·제목·담당자·우선순위·등록 타입·모듈·스프린트·시작일 범위 복합 필터(전부 한 줄 인라인 노출)
  - 컬럼 순서/폭/표시여부 + 필터 조건 모두 계정별 개인화(localStorage) + 헤더 드래그 정렬, 행 드래그(dnd-kit) 순서 저장. 필터는 "필터 저장" 버튼을 눌러야 영속화(기본은 항상 무필터)
  - 팝업 등록(담당자 기본값 = 로그인 본인)/하위 등록(`QuickAddTaskModal`), 상세 페이지 편집 딥링크(`?edit=1`)
  - CSV 추출, Jira 이슈 가져오기(JiraImportModal)
  - **Jira 동기화 확장** — 가져오기/재가져오기/재연결 시마다 `backend/app/routers/jira.py` 가 최신값으로 반영:
    - **담당자**: 이제 title/content 와 동일하게 Jira 가 무조건 소유(매 동기화마다 PEP 담당자명으로 갱신 — 이전엔 비어있을 때만 채움). Jira displayName↔PEP 담당자명 매핑은 이메일 우선, 실패 시 첫 토큰 매칭
    - **마감일**(`due_date`): Jira `duedate` 동기화
    - **스프린트**: Jira Sprint 커스텀필드(설정 `jira_sprint_field`, Epic Link 필드와 같은 방식) 이름을 PEP `Sprint.name` 과 대소문자 무시로 매칭 — 매칭 실패 시 자동 생성 없이 스킵
    - **상위업무 체인**: Sub-task 자신에게 Epic Link 값이 없으면 상위(Task) 를 1회 추가 조회해 그 Epic 값을 가져온다(형제 Sub-task 가 같은 상위를 공유하면 배치당 1회만 조회)
    - **Confluence 링크 전체 목록**: `confluence_base_url` 설정 시 이슈당 원격 링크(remote link) 조회를 추가해(옵트인, N+1 비용 수용) 찾은 모든 Confluence 페이지를 `confluence_links` 에 저장(대표 링크 `confluence_url` 은 기존처럼 1개)
  - 행 단위 Jira 재가져오기 / Jira 로 보내기 / Jira·Confluence 연계 생성(Epic·Sub-task 상위 이슈 지정, 기준 조건은 사용자별로 기억). **담당자**: 기본은 로그인 사용자 자신(본인 Jira 계정이 연동돼 있을 때만 채워짐)이고, 화면에서 본인 Jira 계정을 연동한 다른 PEP 사용자로 바꿀 수 있다(`UserJiraCredential.jira_username` — 표시명이 아닌 원본 로그인 계정으로 매핑, 검증되지 않은 이름 매칭은 하지 않는다). **Confluence 상위 페이지 ID**: mouseover 하면 그 페이지 제목을 툴팁으로 보여주고(디바운스 조회), "가져오기" 버튼으로 하위 페이지 목록을 조회해 그중 하나를 새 상위로 선택할 수 있다(선택한 페이지 밑에 문서 생성)
  - **일부만 생성됨 재시도**: Jira·Confluence 연계 생성이 한쪽만 성공하면(`provision_status='partial'`) Rocket 아이콘이 노란색으로 바뀌어 해당 행에 남는다 — 클릭하면 이미 만들어진 쪽은 건드리지 않고 실패한 쪽만 다시 시도하도록 모달이 미리 채워진다. 모달의 재시도 결과 화면은 실패 사유가 토큰/세션 문제로 보이면 `JiraConnectCard` 를 그 자리에서 띄워 재연결 후 바로 재시도할 수 있게 한다
  - **Jira 연결 관리**(`JiraLinkDialog`): 연결 해제 · 다른 이슈로 변경(서버가 존재 확인) · 연결 해제+업무 삭제. 재가져오기가 `missing` 이면 사유와 함께 자동으로 열린다. 해제하면 자동 생성(Rocket)이 다시 열려 다른 프로젝트로 재생성할 수 있다. "연결 해제하고 이 업무도 삭제" 확인 팝업(`ConfirmDialog`)은 이 다이얼로그(shadcn `Dialog`, z-50) 위에 겹쳐 뜨는데, 둘 다 z-index 가 같으면 DOM 순서상 뒤로 가려 클릭이 먹지 않아 `ConfirmDialog` 를 z-[60] 으로 올려 항상 위에 그려지게 고쳤다(공용 컴포넌트라 다른 곳의 같은 중첩 패턴에도 적용됨)
  - **ServiceNow ITSM 등록**(`ServiceNowRegisterDialog`, "변경" 메뉴 또는 상세 페이지 버튼, `jiraIssueKey` 있는 업무에서만 노출): Jira 연동 정보를 그대로 사용해 사내 ServiceNow 에 티켓을 수동 생성하고 결과(티켓 번호/링크)를 업무에 연결한다. 등록은 짧은 다단계 서버 호출이라 SSH 콘솔이 아니라, 응답에 담긴 단계별 로그(`steps`)를 "로그 보기" 토글로 펼쳐 `LogViewer` 에 보여준다(CLAUDE.md 의 "모든 실행 버튼은 상세 로그 + 로그 보기 옵션" 규칙 준수 — `NodeSpecPage.tsx` Host Facts 수집 버튼과 동일 패턴). 인증 세션이 없으면(`authIssue`) Settings → 연동(Jira) 안내 배너를 띄운다.
  - 가져오기 팝업의 **연결 점검** 탭: 내 업무의 Jira 연결 생사를 확인해 죽은 링크를 골라 일괄 해제/삭제
  - 완료일(`closed_at`) 자동 관리: done 전이 시 자동 set, done 에서 벗어나면(재오픈) 자동으로 채웠던 완료일을 해제 — 정식 폼 저장(PUT)과 칸반 드래그(PATCH `/status`) 두 경로 모두 동일하게 동작
  - 삭제 시 403(본인 등록/담당만 삭제 가능) 등 서버 에러 메시지를 토스트로 구체 노출
  - **Settings(admin 전용)**: 보여주기 뷰(목록/달력/칸반/에픽뷰)와 기본 뷰, 헤더 배지(전체/WIP/Done/지연) 노출 여부를 전 사용자 공통으로 설정. 최소 1개 뷰는 항상 켜져 있어야 하고, 기본 뷰가 꺼지면 자동으로 다른 켜진 뷰로 넘어간다
- **URL 상태(D-029)**: `?view=` · `type` · `cluster` · `assignee` · `priority` · `from`/`to` · `module` · `status` · `jiraType` · `q` · `sprint` · `sort`/`dir` · `mine` — URL 에 필터가 있으면 저장 필터보다 우선, 없으면 저장 필터로 시작해 URL 에 기록. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 업무 등록 (`/tasks-mgmt/new`)

- **파일**: `frontend/src/pages/WorkItemFormPage.tsx` (+ `components/work-items/WorkItemForm.tsx`)
- **목적 / UX**: 신규 업무 또는 특정 업무의 하위 업무를 등록하는 전용 페이지. 업무 수정은 이 페이지를 쓰지 않고 상세 페이지(`/tasks-mgmt/:id?edit=1`) 내 인라인 편집으로만 처리한다 — 별도 edit 라우트 없음.
- **UI 구성**:
  - sticky 상단바: 목록으로 가기, 페이지 타이틀("업무 등록" / "하위 업무 등록"), 상위 업무 요약(하위 등록 시)
  - 본문: `WorkItemForm`을 `embedded` 모드로 카드에 감싸 렌더링
- **Frontend**: `useWorkItems()`(hooks/useWorkItems.ts, 목록에서 `parentId`로 상위 항목 조회) — 별도 단건 GET을 쓰지 않고 이미 캐시된 목록에서 find. `useSearchParams`로 `parentId`/`type`/`startedAt` 쿼리 읽어 기본값 지정. 실제 저장 mutation은 `WorkItemForm` 내부에서 처리(`useCreateWorkItem`).
- **Backend**: 저장 시 `POST /api/v1/work-items` (`backend/app/routers/work_items.py`). 목록 조회는 `GET /api/v1/work-items`. 모델: `WorkItem` (parent_id 자기참조 FK로 하위 업무 구현).
- **핵심 기능**:
  - `type` 쿼리파라미터로 유형 사전 지정, 유효하지 않으면 `task`(라벨 "운영 대응") 기본값. 선택 가능한 4종은 `issue`(이슈 대응)/`meeting`(회의)/`task`(운영 대응)/`etc`(기타) — `training`(교육)은 과거 데이터 호환을 위해 백엔드 스키마에는 남아있지만 신규 등록 UI 에서는 더 이상 선택하지 않는다
  - `parentId` 쿼리파라미터로 하위 업무 등록 모드 전환 + 상위 업무 제목 미리보기(HTML 스트립, 60자 절삭)
  - `startedAt` 쿼리파라미터로 캘린더/보드에서 날짜 지정 진입 지원
  - 취소/저장 완료 시 `/tasks-mgmt`로 복귀
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 업무 상세 (`/tasks-mgmt/:id`)

- **파일**: `frontend/src/pages/WorkItemDetailPage.tsx` (+ `components/work-items/WorkItemForm.tsx`, `WorkItemReadView.tsx`, `CommentThread.tsx`, `ActivityTimeline.tsx`)
- **목적 / UX**: 업무 1건의 상세 조회/인라인 편집, Jira 반영, 하위 업무 등록, 삭제를 한 화면에서 처리. `?edit=1` 쿼리로 진입하면 바로 편집 모드(칸반 카드/테이블 행의 연필 아이콘이 여기로 딥링크).
- **UI 구성**:
  - sticky 상단바: 목록으로, Jira 반영 버튼(`jiraIssueKey` 있을 때만), 하위 등록, 삭제(읽기 모드에서만 노출)
  - 읽기 모드: `WorkItemReadView`(본문 카드) — `ActivityTimeline`(변경 이력), `CommentThread`(댓글 + `ReactionBar`로 댓글 리액션) 포함
  - 편집 모드: `WorkItemForm` embedded
  - 삭제 확인 / Jira 강제 반영(conflict) `ConfirmDialog` 2종
- **Frontend**: `useWorkItems()`로 id 매칭(단건 GET 없이 목록 캐시 재사용), `useDeleteWorkItem`, `useJiraPush`(hooks/useJira.ts). `isEditing` 로컬 state(초기값 `searchParams.get('edit')==='1'`). 댓글/이력은 `useWorkItemComments`, `useAddWorkItemComment`, `useDeleteWorkItemComment`, `useWorkItemActivities`(hooks/useWorkItems.ts) — `WorkItemReadView`/`CommentThread`/`ActivityTimeline` 내부에서 호출.
- **Backend**: `DELETE /api/v1/work-items/{id}`, `PUT /api/v1/work-items/{id}`(편집 저장), `POST /api/v1/jira/push/{item_id}`(Jira 반영, `force` 파라미터로 충돌 강제 덮어쓰기) — `work_items.py`, `jira.py`. 댓글: `GET/POST /api/v1/work-items/{id}/comments`, `DELETE /api/v1/work-items/comments/{comment_id}`. 이력: `GET /api/v1/work-items/{id}/activities`. 댓글 리액션: `GET /api/v1/reactions`, `POST /api/v1/reactions/toggle`(`reactions.py`, `target_type="work_item_comment"`).
- **핵심 기능**:
  - 읽기/편집 모드 토글(라우트 분리 없음), 상세 URL에 `?edit=1`로 바로 편집 진입
  - Jira 반영(현재 상태 push) 및 Jira 쪽이 더 최신일 때 충돌 감지 → 강제 반영 확인 다이얼로그
  - 하위 업무 등록 딥링크(`/tasks-mgmt/new?parentId=...`)
  - 댓글 스레드(리액션 포함) + 활동 타임라인으로 변경 이력 추적
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### Work To Do — 오늘의 할일 (`/todo-today`)

- **파일**: `frontend/src/pages/TodoTodayPage.tsx`
- **목적 / UX**: 로그인한 "나"의 담당 업무만 모아 스프린트 진행상황, 하루 일정, 카드/리스트 형태로 확인하고 빠르게 완료 처리·스프린트 배정을 할 수 있는 개인 대시보드. 다른 사람 업무는 노출하지 않는다.
- **UI 구성**:
  - 헤더: `{이름}님의 Work To Do`, 뷰 전환(`ViewModeBar`: 스프린트/일정/카드/리스트), 업무 게시판 바로가기, 업무 추가, 새로고침
  - 요약 통계 4칸: 지연/오늘/진행중/예정 카운트
  - 스프린트 뷰: 현재 진행 스프린트 헤더(기간, D-day, 목표, 진행률바) + 진행중/할일/완료 섹션 + "스프린트에 추가" 후보 목록(미배정·미완료 내 업무). 스프린트가 없으면 "2주 스프린트 시작" 또는 "기간 직접 설정"(→`/sprints`) 안내
  - 일정 뷰: 날짜 네비게이션(이전/다음/오늘로) + 해당일 시간표(시간순 테이블)
  - 카드/리스트 뷰: 지연·오늘·예정·최근완료 섹션(접기/펼치기)
- **Frontend**: `useWorkItems({assignee: myName})` + `useWorkItems({allAttendees: true})`(전체 참석 항목 병합, hooks/useWorkItems.ts), `useCurrentSprint`/`useCreateSprint`(hooks/useSprints.ts), `useUpdateWorkItem`, `usePatchWorkItemStatus`. `useAuthStore`(Zustand, 로그인 사용자명). 담당자 필드(정/부/legacy, 콤마 분리) 매칭 로직으로 "내 업무" 산출.
- **Backend**: `GET /api/v1/work-items?assignee=...`, `GET /api/v1/work-items?all_attendees=true`, `PATCH /api/v1/work-items/{id}/status`, `PUT /api/v1/work-items/{id}`(스프린트 배정) — `work_items.py`. `GET /api/v1/sprints/current`, `POST /api/v1/sprints`(2주 스프린트 즉시 생성) — `sprint.py`.
- **핵심 기능**:
  - 담당자(정/부/legacy) 이름 매칭으로 "내 업무"만 집계 + 전체 참석 항목(회의 등) 병합
  - 완료 토글(원클릭 상태 변경), 스프린트에 추가/후보 관리
  - 일정 뷰에서 날짜별 시간표(하루 단위) 탐색
  - 진행 스프린트 없을 때 원클릭 2주 스프린트 생성
- **12차 감사(2026-10-20)**: 지연·오늘 구역은 홈 KPI 와 같은 `isMyDueTodo` 기준(일정 없는 미완료는 오늘 끝에 "일정 미정"). 조회·현재 스프린트·공통업무 실패는 `ErrorState`, 스프린트 시작은 조회 성공 + 스프린트 없음일 때만. 완료 토글·스프린트 추가·업무 추가는 viewer 비활성 + 사유. 카드·행은 제목 버튼으로 키보드 조작.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 스프린트 (`/sprints`)

- **파일**: `frontend/src/pages/SprintsPage.tsx`
- **목적 / UX**: 반복(iteration) 단위로 업무를 계획·추적하는 스프린트를 생성/수정/삭제하고, 미완료 항목을 다른 스프린트로 이월하거나 종료 처리하는 화면.
- **UI 구성**:
  - 헤더 + "새 스프린트" 버튼
  - 진행중/예정/완료 3개 그룹으로 스프린트 카드 그리드 렌더 (`SprintCard`: 상태 배지, 기간·D-day, 목표, 진행률바, 완료/전체/미완료/공수(h)/참여인원 요약, "게시판에서 보기"/이월/종료 액션)
  - `SprintModal`(생성/수정 — 이름, 목표, JIRA NO, Confluence 링크, 1~4주 프리셋 또는 직접 기간, 상태), `CarryOverModal`(미완료 항목을 다른 스프린트로 이월), 삭제 `ConfirmDialog`
- **Frontend**: `useSprints`, `useCreateSprint`, `useUpdateSprint`, `useDeleteSprint`, `useCarryOverSprint`(hooks/useSprints.ts, 모두 TanStack Query mutation 후 `sprints`+`workItems` 쿼리 invalidate). "게시판에서 보기"는 `navigate('/tasks-mgmt?sprint=' + id)` 딥링크.
- **Backend**: `GET /api/v1/sprints`, `POST /api/v1/sprints`, `PUT /api/v1/sprints/{id}`, `DELETE /api/v1/sprints/{id}`, `POST /api/v1/sprints/{id}/carry-over?to={targetId}` — `backend/app/routers/sprint.py`. 모델: `backend/app/models/sprint.py` (Sprint — `achievement_rate`/`total_items`/`done_items`/`total_effort_hours`/`assignees` 등 응답에 포함되는 집계 필드).
- **핵심 기능**:
  - 1~4주 기간 프리셋 버튼 + 시작일 기준 종료일 자동 계산, 직접 지정도 가능
  - 진행률(%)·공수·참여인원 자동 집계 표시
  - 미완료 항목 이월(carry-over) — 자기 자신/완료된 스프린트는 대상에서 제외
  - 스프린트 종료(status→completed) 원클릭 처리
  - 삭제 시 업무 자체는 유지, 스프린트 배정만 해제됨을 안내
- **권한(2026-10-20, D-145)**: 생성·수정·삭제·이월은 operator 이상(`routers/sprint.py` `require_operator`, 업무 항목과 동일). 화면 버튼과 `/todo-today` "2주 스프린트 시작" 은 viewer 에게 비활성 + 사유. 수정 시 비운 목표·Jira·Confluence 는 `null` 로 보내 실제로 비워진다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 멤버별 업무 (`/members`)

- **파일**: `frontend/src/pages/MemberBoardPage.tsx`
- **목적 / UX**: 등록된 담당자(Assignee)별로 작업/이슈를 묶어 한눈에 보고, 특정 주(이번주/지난주)에 진행·완료된 업무만 필터링해 팀 업무 현황을 텍스트로 복사·공유할 수 있는 화면.
- **UI 구성**:
  - 헤더: 멤버 수/전체 수, 진행중 합계 배지
  - 필터 바: 보기범위(나만/전체 — localStorage 영속), 검색(이름/사번/이메일/담당 업무), 멤버 필터(전체/업무있음/미완료있음), 기간 필터(전체/이번주/지난주), 텍스트 복사, 부담당자 포함 체크박스
  - 멤버별 `MemberSection` 카드: 아바타(이니셜)+사번/이메일/역할, 작업 배지(진행/완료), 이슈 배지(미조치/완료), 펼치면 좌(작업)·우(이슈) 2단 리스트(각 최대 10건 + 더보기)
- **Frontend**: `useAssignees`(hooks/useAssignees.ts), `useWorkItems()`(전체 목록, 클라이언트에서 담당자별로 buckets 구성), `useAuthStore`(Zustand, 본인 식별 및 정렬 최상단 배치). 서버 mutation 없음 — 순수 조회/집계/클립보드 복사(`navigator.clipboard.writeText`).
- **Backend**: `GET /api/v1/work-items`(전체) — `work_items.py`. 담당자 마스터 데이터는 별도 assignees 엔드포인트(`useAssignees` 훅, 담당자 관리 라우터) 사용. 모델: `WorkItem`(primary/secondary assignee 콤마 구분 문자열 파싱).
- **핵심 기능**:
  - 담당자 필드(정/부, 콤마 다중값) 분리 파싱으로 멤버별 작업·이슈 집계
  - "나만/전체" 보기 범위 토글(사용자별 localStorage 저장)
  - 이번주/지난주 기간 필터 — 해당 주에 시작~완료(또는 진행중~오늘) 구간이 겹치는 항목만
  - 필터링 결과를 사람이 읽기 좋은 텍스트로 클립보드 복사
  - 항목 클릭 시 업무 상세 편집 모드로 딥링크(`/tasks-mgmt/{id}?edit=1`)
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 워크플로 보드 (`/workflow`)

- **파일**: `frontend/src/pages/WorkflowBoardPage.tsx` (단일 대형 파일, 1160줄 — 별도 하위 컴포넌트 분리 없이 캔버스/카드/사이드패널을 인라인으로 구현)
- **목적 / UX**: 운영 프로세스(장애 대응, 배포 절차 등)를 트리거→액션→조건→대기→알림 단계로 이루어진 노드-엣지 다이어그램으로 시각 설계하는 "기획용" 워크플로우 보드. 실행 엔진이 아니라 절차를 문서화·추적(할일/진행중/막힘/완료/제외 상태)하는 용도.
- **UI 구성**:
  - 좌측: 워크플로우 목록(생성/이름 인라인 편집/삭제), 선택 시 상태별(할일/진행중/막힘/완료/제외) 카운트
  - 캔버스: SVG 기반 노드-엣지 에디터 — 단계 카드(드래그 이동, 포트 드래그로 엣지 연결), 자동 배치(`handleAutoLayout`, BFS 깊이 기반), ctrl+wheel 줌(0.25~2.0), 단계 유형별 색상(trigger/action/condition/wait/notification)
  - 단계 카드 편집: 제목/설명, 참조 타입(클러스터/플레이북/이슈/작업/작업가이드/메트릭카드) + 참조 ID 선택 드롭다운, 상태/유형 드롭다운
- **Frontend**: `useQuery(['workflows'], workflowsApi.getAll)` 직접 TanStack Query 사용(전용 hooks 파일 없음), `useMutation`으로 `createWorkflow`/`updateWorkflow`/`deleteWorkflow`/`addStep`/`updateStep`/`deleteStep`/`createEdge`/`deleteEdge` 각각 정의 후 `workflows` 쿼리 invalidate. 참조 선택용으로 `useClusters`, `useWorkItems`, `usePlaybooks`, `useWorkGuides`, `useMetricCards` 호출.
- **Backend**: `GET/POST /api/v1/workflows`, `PUT/DELETE /api/v1/workflows/{id}`, `POST/PUT/DELETE /api/v1/workflows/{id}/steps[/{step_id}]`, `POST/DELETE /api/v1/workflows/{id}/edges[/{edge_id}]` — `backend/app/routers/workflows.py`. 모델: `backend/app/models/workflow.py` (`Workflow`, `WorkflowStep`, `WorkflowEdge`).
- **핵심 기능**:
  - 노드 드래그 배치 + 포트 드래그로 엣지(화살표) 연결, Escape로 연결 취소
  - 자동 배치(위상정렬 기반 depth 계산) — 다건 위치 갱신을 `Promise.all`로 병렬 처리 후 한 번만 invalidate
  - 레거시 상태값(idle/running/success/failed) → 신규 어휘(todo/in-progress/blocked/done/skipped) 자동 정규화(`normalizeStatus`)
  - 단계에 클러스터/플레이북/이슈/작업/작업가이드/메트릭카드 참조 연결
  - 줌/팬 가능한 대형 캔버스(3200×2000)
- **12차 감사(2026-10-20)**: 화면 용어는 "워크플로". viewer 는 읽기 전용(`useCanOperate` — 쓰기 버튼 비활성 + 사유, 드래그·연결·인라인 편집 차단, 툴바 안내). 쓰기 8종 실패는 토스트, 카드 위치 저장 실패 시 서버 위치로 원복. 워크플로·단계 삭제는 `ConfirmDialog`(함께 지워지는 단계·연결 수). 비운 값은 `null`, 단계 설명은 HTML 을 벗겨 120자.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### WBS / 간트 (`/wbs`) — Settings "접근 제어" 게이트

- **파일**: `frontend/src/pages/WbsFlowPage.tsx` (1048줄) (+ `components/wbs/ProjectHeader.tsx`, `ProjectFormModal.tsx`)
- **목적 / UX**: 프로젝트/작업/이슈를 기간(주/2주/월) 기준 간트 형태로 시각화해 일정 진척을 파악하는 화면. 접근 제어는 다른 모든 화면과 동일하게 `App.tsx` 의 `RouteAccessGate`(NAV_MAP 전체에 범용 적용)가 처리 — WBS 전용 라우트 가드는 더 이상 없다. Settings "접근 제어" 탭의 "세부 역할 제한(고급)" 섹션에서 특정 역할/사용자에게만 열어줄 수 있다(기존 유일한 사용례).
- **UI 구성**:
  - `pageView` 3모드: `project`(프로젝트별 헤더+진척 — `ProjectHeader`), `grid`(담당자×날짜 그리드, 셀 클릭 시 상세 `SidePane`), `personal`(개인별 간트 — `PersonalGanttView`, 부모/자식 작업 들여쓰기 표시)
  - 상단: 기간 뷰 전환(주/2주/월, `ViewModeBar`), 날짜 네비게이션(이전/오늘/다음), 담당자 필터, "진행중만" 토글
  - 요약바(`SummaryBar`): 작업 총계/완료·진행·대기, 작업 진행률(%), 이슈 총계/해결·미해결, 이슈 해결률(%) — 4개 통계 카드
  - `ProjectFormModal`(신규 프로젝트 생성), `DetailModal`(그리드 셀 클릭 시 `SidePane`으로 작업/이슈 상세)
- **Frontend**: `useProjects`(hooks/useProjects.ts), `useQuery(['wbs-work-items'], workItemsApi.getAll)`(전용 hook 없이 직접 TanStack Query) — task/issue로 클라이언트 분할 후 날짜별 그룹핑. 서버 mutation은 프로젝트 생성/수정(`useCreateProject`/`useUpdateProject`, `ProjectFormModal` 내부)만 사용.
- **Backend**: `GET /api/v1/projects`, `POST /api/v1/projects` — `backend/app/routers/projects.py` (모델: `backend/app/models/project.py`). `GET /api/v1/work-items` — `work_items.py`. 접근 제어는 `GET/PUT /api/v1/ui-settings/feature-access`(`ui_settings.py`, 키는 `/wbs` — 구버전의 `wbs` 키는 `_normalize_feature_access` 가 자동 승격).
- **핵심 기능**:
  - 주/2주/월 단위 간트 그리드, 오늘 열 하이라이트, 주말 음영
  - 담당자별/프로젝트별/개인별 3가지 보기 모드 전환
  - 부모-자식(하위 업무) 계층을 간트 행에 들여쓰기로 표현
  - 작업 진행률·이슈 해결률 자동 집계 요약바
  - 셀 클릭 시 사이드패널로 작업/이슈 상세(시작일/완료일/상태) 확인
- **12차 감사(2026-10-20)**: 날짜는 `toLocalDateKey`(KST) 기준, 간트 막대는 `<button>`. 프로젝트 조회·업무 조회 실패를 빈 상태와 구분. 프로젝트 삭제는 `ConfirmDialog`(미분류로 옮겨지는 항목 수) + 실패 토스트, 수정 시 비운 설명·목표·기간은 `null`(필수 `null` 422), 종료일 < 시작일 저장 차단. "TODAY" → "오늘", 우선순위 색은 `chart-*`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 주간보고 (`/weekly-report`)

> **2026-10-15 (D-136)**: "다시 생성"(버튼 클릭만, 화면 진입 자동 로딩 제외)과 Confluence 게시가 실행 로그(`weekly-report`)를 남기고, 게시 후 페이지 링크를 보여준다.

- **파일**: `frontend/src/pages/WeeklyReportPage.tsx`
- **목적 / UX**: 한 주(월~금)의 업무를 자동 집계해 **정해진 3개 표**로 보여주고, 그대로 Confluence 에 게시하는 화면. 게시 위치(스페이스/상위 페이지/제목)를 매번 바꿀 수 있고, 관리자는 cron 으로 자동 생성·게시를 켤 수 있다.
- **UI 구성**:
  - 헤더: 기간 표시 + 주차 선택(`<input type="date">` — 그 날짜가 속한 주) + "다시 생성".
  - `MacCard` 3개 = 요청 사양의 표 3종. ① 전체 요약(전체 task 수/진행중/완료/지연/비고) ② 구분별 상세(구분·task·sub task·시작일·종료 예정일·종료일·상태·이슈·비고, task 는 Jira 링크) ③ 담당자별(task·담당자·주요 추진업무·issue 요약). 상태는 완료=emerald / 지연=red / 진행=blue.
  - `Confluence 게시` 카드: 스페이스 키·상위 페이지 ID·문서 제목 입력 + "Confluence 에 게시"(같은 제목이면 새 버전으로 갱신).
  - `자동 생성 설정` 카드(admin 전용): 기본 스페이스/상위 페이지/제목 형식(`{start}`·`{end}` 치환)/cron/사용 여부.
  - ClusterSidebar 미사용(클러스터 단위 화면 아님).
- **Frontend**: `useWeeklyReportPreview()` / `useWeeklyReportPublish()` / `useWeeklyReportSettings()` / `useUpdateWeeklyReportSettings()` (`hooks/useJira.ts`) · 표 상태는 로컬 `useState`.
- **Backend**: `POST /api/v1/jira/weekly-report/preview` · `POST /api/v1/jira/weekly-report/publish` · `POST /api/v1/jira/weekly-report/publish/stream`(SSE — 단계 `build`·`target`·`session`·`render`·`upsert`·`audit`, 마지막 `result` 는 동기 응답과 같은 본문, 스페이스 미지정·제목 형식 오류는 스트림 전 422) · `GET/PUT /api/v1/jira/weekly-report/settings` (`routers/jira.py`) — 집계는 `services/weekly_report_service.py`(`build_report()` 순수 집계 + `render_storage_html()` Confluence storage format), 게시는 `services/confluence_service.py` `upsert_page()`(제목 일치 시 버전 up, 없으면 생성). 자동 생성은 Celery `dispatch_weekly_report`(매분 cron 평가, Confluence 세션이 저장된 사용자 권한으로 게시).
- **핵심 기능**:
  - 월~금 기간 자동 산출(주차 선택 가능), 주와 겹치는 업무 집계(미완료 + 해당 주 완료분)
  - 상태 판정: 완료 우선 → 기한 초과 시 지연 → 나머지 진행
  - 3개 표를 화면과 Confluence 문서에 동일 구성으로 렌더(HTML 이스케이프로 주입 방지)
  - 같은 제목 페이지 갱신 / 신규 생성 자동 판별, 저장 위치 매 게시마다 변경 가능
  - cron 기반 자동 생성·게시(기본 금 17:00)
- **게시 실행 로그(2026-10-20)**: "Confluence 에 게시"는 `streamLogged`(`jiraApi.weeklyPublishStreamUrl`)로 서버 단계 칩·로그를 `RunLogPanel` 에 실시간으로 쌓고 "중지"로 끊을 수 있다. 버튼은 `useCanOperate` 로 viewer 에게 사유와 함께 비활성.
- **주차 정합(2026-10-20, D-157)**: 주차를 바꾸면 미리보기를 무효로 하고(표 자리 "다시 생성" 안내) 다시 생성할 때까지 게시 버튼을 비활성 + 사유로 둔다. 게시 전 `ConfirmDialog` 에 주차·제목·스페이스·상위 페이지, 직접 입력한 제목에 주 시작일이 없으면 덮어쓰기 경고. 게시 요청은 미리보기 `periodStart` 로 고정, 제목은 직접 고치기 전까지 미리보기 주차를 따른다. 서버는 형식이 틀린 `week_of` 를 422.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

### Jira Excel 가져오기 (`/jira-import`)

- **파일**: `frontend/src/pages/JiraExcelImportPage.tsx`
- **목적 / UX**: Jira에서 내보낸 이슈 목록 Excel(.xlsx/.xls)을 업로드하거나, 표를 그대로 복사해 붙여넣어 테이블로 미리보고, 담당자(Assignee, "이름 회사" 형식)를 PEP에 등록된 담당자와 자동 매칭해 확인한 뒤 **"업무 관리에 저장"** 버튼으로 PEP 업무 관리 게시판(work_items)에 실제로 매핑 저장하는 화면. 저장 전까지는 미리보기(서버에 남지 않음).
- **UI 구성**:
  - 헤더 우측 `ViewModeBar`로 "파일 업로드" ↔ "붙여넣기" 모드 전환. 미리보기가 성공(`status: 'ok'`, 1건 이상)하면 그 옆에 **"업무 관리에 저장"** 버튼이 나타난다(`require_operator` — viewer 는 `useCanOperate` 로 비활성 + 사유).
  - **2단계 저장**: "업무 관리에 저장" → 먼저 dry-run 결과 표(행별 생성/갱신/건너뜀/오류 + 바뀌는 필드 전·후, 체크박스로 적용 대상 선택) → `ConfirmDialog`("기존 업무 N건의 필드를 바꿉니다") → 체크한 키만 적용(`onlyKeys`). 표 위에 **공유 범위** 선택(`TenantScopeSelect` — 소속 테넌트가 여러 개면 선택 필수).
  - 저장 결과 배너: 생성/갱신/스킵 건수와 "업무 관리 게시판에서 보기"(`/tasks-mgmt`) 링크. 오류가 있으면 `status-warning` "일부 실패 N건" 배너, 중복 키·행 잘림(`truncated`)도 표시한다. 오류·저장 실패 배너는 `role="alert"`.
  - 파일 업로드 모드: 파일 선택 버튼(.xlsx/.xlsm/.xls — 입력은 `sr-only` 라 Tab 으로 도달, 라벨에 포커스 링), 로딩 스피너, 파일명, 결과 요약 배지(총 건수/담당자 매칭/미매칭, 중복 키·2000행 잘림 안내), 초기화 버튼, 에러 메시지.
  - 붙여넣기 모드: 사용법 안내(Ctrl+C/Ctrl+V/Ctrl+Enter) + `<textarea>`(TSV 붙여넣기) + "가져오기" 버튼, 나머지 요약 배지/초기화/에러는 파일 모드와 공유(`ImportSummaryBadges`).
  - 결과 테이블: 키(Jira 링크)/요약/유형/상태/담당자(매칭 여부 아이콘)/생성일(날짜만)/해결일/마감일/환경/설명 — 원문 헤더는 `title`, 빈 셀은 `—`.
- **Frontend**: 전용 TanStack Query hook 없이 `jiraApi.importExcel(file)` / `jiraApi.importPaste(text)` / `jiraApi.importExcelSave({ rows, dryRun, onlyKeys, tenantId })`(구 `importSaveToBoard(rows, tenantId)` 는 업무 화면 `JiraImportModal` 엑셀 탭이 사용 — 같은 공유 범위 선택)를 로컬 `useState`(mode/loading/error/result/saving/saveError/saveResult)와 함께 직접 호출(파일은 FormData multipart, 붙여넣기·저장은 JSON body, 모두 timeout 2분). 저장은 파일을 다시 읽지 않고 이미 미리보기로 받아둔 `result.rows`(`JiraExcelRow[]`)를 그대로 되돌려 보낸다.
- **Backend**: `POST /api/v1/jira/import/excel`(파일), `POST /api/v1/jira/import/paste`(붙여넣은 TSV 텍스트, `JiraExcelPasteRequest{text}`) — 둘 다 `backend/app/routers/jira.py`의 공용 헬퍼 `_extract_jira_rows(tables, db)`로 수렴(표 목록에서 헤더를 찾아 `assigneeRaw`→이름 추출, PEP 담당자 마스터와 매칭해 `assigneeMatched`/`assigneeName` 계산, `environment`/`description`은 `_strip_inline_html()`로 HTML 태그 제거). 응답 타입은 둘 다 `JiraExcelImportResult`(`total`, `matched`, `rows: JiraExcelRow[]`). **저장**은 `POST /api/v1/jira/import/excel/save`(`JiraExcelSaveRequest{rows, dry_run, only_keys, tenant_id}`, `require_operator`) — 라이브 JQL 가져오기(`POST /jira/import`)와 달리 `jira_issue_id`가 없으므로 **`jira_issue_key`로 dedup**해 기존 work_item을 갱신하거나 새로 생성(`type`은 `jira_service.map_issue_type()` 재사용, `kanban_status`는 상태명 텍스트 매칭 `_map_excel_status_to_kanban()`, `category="Jira"` 고정, `jira_watchers`에 저장한 사용자 추가). 응답은 `JiraExcelSaveResult`(`JiraImportResult` 필드 + `dry_run`·`truncated`·`warnings`·`tenant_id`, `items[]` 행별 `action`·`changes[{field,label,before,after}]`·`error`, 상한 200). 규칙:
  - **테넌트 범위**: 사용자에게 보이지 않는 기존 항목(`work_item_visible`)은 갱신하지 않고 행 오류("다른 공유 범위의 항목과 키가 겹칩니다"). 새 항목은 `tenant_id`(`ensure_assignable`) → 비우면 소속 테넌트 1개일 때 그 테넌트, 0개면 전체 공유, 여러 개면 422. 라이브 `POST /jira/import` 도 범위를 지키되, 다중 테넌트 사용자가 `tenant_id` 를 보내지 않으면 아직 전체 공유로 만든다(라이브 화면에 범위 선택이 없음 — 후속).
  - **덮어쓰기**: 빈 셀은 기존 값 유지, 본문(`content`)·칸반 상태는 기존 값이 비었을 때만 채운다. `jira_url` 은 요청 값을 무시하고 서버 `base_url` + `/browse/{key}` 로 다시 만든다(키 형식 정규식 — 어긋나면 행 오류).
  - **원자성·상한**: 행마다 savepoint(실패 행만 롤백), 요청 안 중복 키는 첫 행만(나머지 경고). 파일 10MB·붙여넣기 2MB·2000행 초과는 413, 미리보기 응답에 `truncated`·`duplicates`. 세 핸들러는 동기 `def`(스레드풀). 감사 `details.keys`(앞 200). 테스트 `test_jira_excel_round15.py`.
- **핵심 기능**:
  - .xlsx/.xlsm/.xls 업로드 또는 표 복사·붙여넣기(TSV) → 서버 파싱 → 테이블 미리보기
  - **"업무 관리에 저장"** — 미리보기 행을 실제 work_items로 upsert(`jira_issue_key` dedup), 결과 배너 + 업무 관리 게시판 바로가기
  - 헤더 행이 1행이 아니어도(제목행/빈 행이 위에 끼어 있어도) 표마다 최대 5행까지 순서대로 `Key`/`Summary` 헤더 후보를 탐색해 자동 인식(`_EXCEL_HEADER_SCAN_ROWS`)
  - Jira의 HTML 기반 "가짜 .xls" 내보내기는 문서 안에 여러 `<table>`(요약 표 + 실제 이슈 표, 또는 레이아웃용 표에 중첩된 이슈 표)이 있을 수 있어 **모든 표를 스택 기반으로 분리 추출**한 뒤 순서대로 Key/Summary 헤더를 가진 첫 표를 사용 — 어떤 표에서도 못 찾으면 표별로 스캔한 행 후보를 에러 메시지에 그대로 노출
  - Description/Environment 셀에 이스케이프된 HTML(`&lt;p dir="auto"&gt;...`)이 그대로 텍스트로 노출되던 문제 — 태그를 제거하고 순수 텍스트만 표시(`_strip_inline_html()`)
  - Created 는 시간 없이 날짜만 표시(`_excel_date_only()` — HTML 텍스트 날짜/네이티브 Excel 날짜 셀 모두 파싱)
  - 담당자 이름 자동 추출 + PEP 등록 담당자와 매칭(매칭 성공/실패 아이콘 구분, 실패 시 원본 텍스트 tooltip)
  - Jira Key에 원본 이슈 링크(`jiraUrl`) 제공(있는 경우)
  - 총 건수 대비 매칭/미매칭 건수 요약 배지
- **15차 감사(2026-10-22, D-217·D-218·D-220~D-223·D-234)**: 테넌트 범위 우회·확인 없는 덮어쓰기·부분 실패 오보·이벤트 루프 차단·`javascript:` 링크·viewer 게이팅을 고쳤다. `<kbd>` 는 `text-xs`, 표 폭은 클래스(`table-fixed`)다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

## 관리 서비스 (서비스 타입/카테고리 관리)

> 과거 사이드바 "PEP 서비스"/"APP 서비스" 그룹과 이들이 가리키던 `/services`(서비스 카탈로그·
> 허브)·`/pep-services`·`/app-services` 화면은 문서 관리 그룹(`/docs`·`/work-guides`·
> `/ops-notes`)과 기능이 중복되어 완전히 삭제되었다. 아래 Settings 관리 화면은 LAKE 서비스
> (`/lake-services`)와 업무 관리 화면의 서비스 아이콘/색상이 참조하는 타입·카테고리 레지스트리로
> 계속 쓰이므로 남아 있다.

백엔드 데이터는 LAKE 서비스 시스템(`LakeService`/`LakeServiceType`)을 확장해 재사용한다
(`domain`: pep/app, `category_id`: 상위 카테고리 FK).

### Settings — 관리 서비스 (`/settings?tab=mgmt-service`)

- **파일**: `frontend/src/components/settings/ServiceCategoryManager.tsx` + `LakeServiceTypeManager.tsx` (Settings 탭 `mgmt-service`, 둘 다 `domain: 'pep' | 'app'` prop 을 받음)
- **목적 / UX**: PEP/APP 서비스의 상위 카테고리와 서비스 타입을 도메인별로 한 화면에서 관리. 상단 서브탭(`PEP 서비스`/`APP 서비스`)이 도메인을 결정하고, 그 아래 **카테고리 섹션**(아이콘/key/label/builtin 여부/활성/정렬 테이블 + 추가·편집 모달)과 **서비스 타입 섹션**(아이콘/slug/label/카테고리/default_path/유형/활성/정렬 테이블 + 추가·편집 모달)이 세로로 놓인다. 두 컴포넌트 모두 도메인 선택 UI 를 자체적으로 갖지 않는다(상위 서브탭이 단일 출처).
  - APP builtin 카테고리 4개(Runtime/Catalog/Workbench/AI Ready)는 key/domain 변경·삭제 불가, label/icon/정렬/활성만 편집 가능. PEP 는 builtin 카테고리 없이 평면 목록이 기본이지만 필요하면 직접 추가할 수 있다.
  - 서비스 타입의 `icon`/`color` 는 `useServiceCatalog()` 를 통해 지식 허브·사이드바 등 전역에서 참조하는 아이콘 정의의 단일 출처다(구 `ui_settings.serviceCatalog` 를 대체). 업무/이슈의 서비스 태그 기능은 PEP/APP 서비스 삭제와 함께 제거되었다.
- **Backend**: `GET/POST /api/v1/service-categories`, `PUT/DELETE /api/v1/service-categories/{id}` (`service_categories.py`, 모델 `ServiceCategory`) · `GET/POST /api/v1/lake-service-types`, `PUT/PATCH/DELETE /api/v1/lake-service-types/{id}` (`lake_service_types.py`, 모델 `LakeServiceType` — `color` 컬럼 포함).
- **마이그레이션**: 부팅 시 `_merge_service_catalog_into_pep_types()`(`main.py`)가 구 서비스 카탈로그를 1회성으로 흡수 — 이름이 겹치는 PEP 타입에 color 백필, 카탈로그에만 있던 jenkins/argocd/etcd/hubble/ingress/storage 를 PEP custom 타입으로 추가.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

---

## 지식 허브

> 아래 화면들은 사이드바 "문서 관리" 그룹(`/documents`·`/work-guides`·`/docs`·`/ops-notes`·
> `/mindmap`·`/ontology`·`/trends`, `navConfig.ts`)의 진입점으로 노출된다.

### 지식 허브 (`/docs`)

- **파일**: `frontend/src/pages/KnowledgeHubPage.tsx` (+ 하위 임베드: `OpsNotesPage`, `MindMapPage`, `OntologyPage`, `TrendDigestPage`, 공통 `ServiceSidebar`)
- **목적 / UX**: 업무·노트·명령어·가이드·이슈·워크플로우 5종 지식 항목을 하나의 통합 표로 모아 검색·필터링하고, 상단 탭으로 Q&A/마인드맵/온톨로지/기술동향 같은 개별 분석 도구를 페이지 이동 없이 그대로 임베드해서 보여주는 허브 화면이다. CLAUDE.md 정책대로 `/ops-notes`·`/mindmap`·`/ontology`·`/trends`는 좌측 메뉴에서 제거되고 이 허브의 탭(`qa`/`mindmap`/`ontology`/`trends`)으로만 진입하는 것이 기본 동선이었으나, 2026-07 기준 지식 허브 자신도 좌측 메뉴에서 제거되어 모든 하위 화면이 직접 URL 접근으로만 남아 있다. `work-guides`는 탭에는 없고 지식 목록 표의 `guide` 종류 행 클릭으로 `/work-guides/:id`로 이동한다.
- **UI 구성**:
  - 상단 탭바: 지식 목록 / Q&A 노트 / 마인드맵 / 온톨로지 / 기술동향
  - `지식 목록` 탭: 좌측 `ServiceSidebar`(서비스별 필터) + 종류(업무/노트/명령어/가이드/이슈/워크플로우) chip 필터 + 미해결 이슈 빠른 필터 + 기간(주/월/분기) 필터 + 스프린트 select + 검색 + 정렬 가능한 테이블
  - 나머지 탭은 각 페이지 컴포넌트를 그대로 렌더(자체 레이아웃 유지)
- **Frontend**: `useQuery`로 `opsNotesApi.getAll`, `commandsApi.list`, `workGuidesApi.getAll`, `workItemsApi.getAll({limit:500})`, `workflowsApi.getAll`를 병렬 조회해 `HubItem[]`으로 정규화. `useServiceCatalog()`, `useSprints()` 훅 사용. 로컬 state로 검색어/서비스·종류·기간·스프린트 필터/정렬(key,dir)/탭을 관리.
- **Backend**: `GET /api/v1/ops-notes`(`ops_note.py`), `GET /api/v1/commands`(commands 라우터), `GET /api/v1/work-guides`(`work_guide.py`), `GET /api/v1/work-items`(work_items 라우터), `GET /api/v1/workflows`(workflows 라우터) — 5개 리소스를 조회 전용으로 묶어서 사용.
- **핵심 기능**:
  - 5종 지식 자산을 단일 테이블로 통합해 종류/제목/카테고리/상태/업데이트 정렬
  - 서비스·기간(이번 주/달/분기)·스프린트·미해결 이슈 교차 필터
  - 행 클릭 시 각 원본 화면(`/ops-notes/:id`, `/work-guides/:id`, `/tasks-mgmt/:id`, `/workflow`)으로 이동
  - 탭 전환으로 Q&A/마인드맵/온톨로지/기술동향 도구를 별도 라우팅 없이 인라인 임베드
- **URL 상태(D-029)**: `?tab=` · `q` · `service` · `kind` · `open` · `period` · `sprint` · `sort`/`dir` (탭 안 하위 화면은 로컬 상태). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### LLM 위키 (`/llm-wiki`)

- **파일**: `frontend/src/pages/LlmWikiPage.tsx`, 훅 `hooks/useLlmOps.ts`(`useLlmWiki*`), API `llmWikiApi`(`services/api.ts`), 공용 `components/llm-ops/Markdown.tsx`. Backend `routers/llm_wiki.py` + `services/llm_wiki/{sources,chunker,sync,compiler}.py`, 모델 `models/llm_ops.py`(`LlmWikiSource`·`LlmWikiDocument`·`LlmWikiChunk`·`LlmWikiPage`·`LlmWikiProposal`).
- **목적 / UX**: (2026-12-07, K8S LLM OPS) 사내 DevOps MD 문서를 RAG 근거로 쓰는 지식층. 원문 MD 를 헤딩 경로 단위 청크로 잘라 임베딩하고(AI 진단·챗봇·장애 분석이 인용), LLM 이 여러 문서를 합친 주제 요약 「위키 페이지」를 관리자 승인으로 유지한다. 사이드바 「지식·문서」 그룹.
- **UI 구성**(탭 `?tab=`): **위키 페이지**(목록 + 본문 Markdown · 근거 원문 · 이력, 페이지 만들기·「초안 만들기」 SSE(`/pages/{id}/draft/stream` — 결과는 변경 제안)·삭제, `?page=`) · **원문 문서**(소스·경로 필터 + 줄 번호 원문 + 청크 목록, `?doc=&line=` 딥링크 — RAG 인용이 여기로 온다) · **소스**(Git(HTTPS, 토큰은 `credential:<이름>`/`env:<변수>` 참조만)·서버 경로·업로드·**Confluence**(스페이스 키·상위 페이지 ID·라벨 또는 CQL·최대 페이지 수·세션 사용자, 「범위 확인」 으로 대상 페이지 미리 보기 — `POST /sources/confluence/preview`. 동기화는 페이지 버전이 같으면 본문을 받지 않고, storage → Markdown 변환. 인증은 Jira·Confluence SSO 세션 — 수동은 실행자, 주기는 세션 사용자(비우면 만든 사람). 원문 문서 머리에 「원문」 링크), include/exclude glob, 주기 cron, 「동기화」 SSE·「업로드」(.zip 전체 교체 / .md 하나 추가) SSE — 인라인 폼, 모달 없음) · **변경 제안**(현재/제안 본문 나란히, 관리자는 고쳐서 승인·거절) · **검색**(의미 검색, 임베딩 없으면 키워드). 쓰기 버튼은 admin, 아니면 비활성 + 사유. 동기화·초안은 `RunLogPanel`(`useLogPref('llm-wiki-run')`) — 관리자는 git clone 명령 줄(토큰 마스킹)까지 본다.
- **Backend**: `GET|POST|PUT|DELETE /llm-wiki/sources` · `POST /sources/{id}/sync/stream` · `POST /sources/{id}/upload/stream` · `GET /documents[/{id}]` · `GET /chunks?ids=` · `GET /search?q=` · `GET|POST|DELETE /pages` · `POST /pages/{id}/draft/stream` · `GET /proposals` · `POST /proposals/{id}/decide` · `GET /runs[/{id}]`. `POST /sources/confluence/preview`. 동기화는 sha(Confluence 는 페이지 버전)로 바뀐 파일만 다시 자르고, 임베딩 모델이 없으면 청크만 저장(`partial`)하고 다음 동기화에서 다시 임베딩. 주기 동기화는 Celery beat `llm-wiki-sync-dispatcher`.
- **요청사항 (수정 요청)**:

### DEVOPS AI ASSISTANT (`/assistant/*`)

- **파일**: `frontend/src/pages/AssistantPage.tsx`(하위 라우트) + `components/assistant/`(`AssistantSidebar` · `AssistantChat` · `InvestigationSteps` · `SkillsView` · `SkillEditor` · `ProjectsView` · `shared.ts`), 훅 `hooks/useAssistant.ts`, 스토어 `stores/assistantUiStore.ts`(사이드바 접힘), API `assistantApi`·`agentApi`(`services/api.ts`), 스트림 `components/agent/agentStream.ts`(떠 있는 챗봇과 공용). Backend `routers/assistant.py` + `services/assistant/{tools,skills,projects,context,executors,runner}.py`, 모델 `models/assistant.py`(`AssistantSkill`·`AssistantSkillVersion`·`AssistantProject`) · `agent_conversations.project_id`. 설계·목업 `docs/02-design/devops-ai-assistant/`.
- **진입**: 상단바 우측 `Bot` 아이콘(hover 「DEVOPS AI ASSISTANT (Ctrl/⌘+J)」, 예전 화면 검색 버튼 자리) · Ctrl/⌘+J. 2026-12-14 상단바 앱 제거 뒤 **메인 UI 의 첫 진입점**(상단바에 남은 앱 기능은 이것뿐). 이 화면 안에서는 떠 있는 챗봇(`AgentChat`)을 띄우지 않는다.
- **목적 / UX**: 읽기 전용 운영 어시스턴트 — K8S 는 조회만(get·describe·logs·top 상당), 조치는 실행 없이 제안 + 해당 PEP 화면 링크. 로그 분석·정리, 위키·업무·운영 노트 근거 인용. 실행 로그 패널은 두지 않는다(사용자 결정 — 설계 §4.4).
- **UI 구성**: 좌 보조 사이드바(240px, 접으면 48px 아이콘 레일 — 브라우저에 기억) **새 대화 · 기능 센터 · 프로젝트 · 화면 묶음 · 채팅**(오늘/7일/이전 묶음, hover 로 이름 바꾸기·삭제).
  - **화면 묶음**(2026-12-14, `AssistantScreenGroups`): navConfig `GROUPS` 중 `work` 도메인 — 「업무」(업무 관리·오늘 할 일·스프린트·멤버별 업무·워크플로우·WBS·주간보고·Jira 가져오기) · 「지식·문서」(문서 관리·작업 가이드·지식 허브·운영 노트·LLM 위키·마인드맵·온톨로지·기술 동향). 머리글(화면 수) 클릭으로 펼침/접기(브라우저에 기억, `assistantUiStore.openGroups` — 처음엔 「업무」만 펼침), 링크는 기존 화면으로 이동, 접근 제어로 막힌 화면은 빠진다. 접힌 레일에서는 묶음 아이콘 → 사이드바를 펴고 그 묶음을 연다.
  - **새 대화 / 채팅**(`/assistant`, `/assistant/c/:id`, `?project=&skill=`): 빈 대화는 화면 가운데에 로봇 아이콘·「Devops Assistant」 → 「무엇을 도와드릴까요?」 → 고정 기능 힌트 버튼 줄(둥근 모서리, hover 시 강조색)(누르면 기능 선택) → 큰 입력창 순으로 놓고, 대화가 시작되면 입력창이 아래로 내려간다. 입력창은 한 상자 — 위에 고른 기능·첨부 칩, 가운데 질문, 아래 줄 좌측 **@**(등록한 기능 목록 팝오버 + 기능 센터 링크, 입력창에 `@호출`/`/호출` 도 자동완성) · **클립**(글자 파일 첨부 — 로그·YAML·JSON·MD 등, 파일당 512KB·최대 5개, 서버 저장 없이 `context.extra` 로 보내 조사 계획과 답의 근거가 됨), 우측 프로젝트(새 대화에서만) · 클러스터 · 네임스페이스 · 읽기 전용(ⓘ) · 보내기(답하는 중엔 **중지** — 연결을 끊고 이 턴은 저장하지 않음. 중지하면 「중지됨」 줄(저장 안 됨은 hover), 진행 중이던 조사 걸음은 실패가 아닌 회색 「중단됨」, 빈 답엔 복사 버튼 없음. 다른 대화·새 대화로 옮기거나 화면을 떠나면 끊지 않고 뒤에서 끝까지 받아 기록에 남긴다. 사용자당 동시에 진행 중인 답은 AppSetting `assistant.limits` 상한(기본 3), 넘치면 안내). 답 위에 **조사 과정** 시트(#·도구·대상·결과·시간, 관리자에게만 명령 열 — 조사 중엔 펼침, 끝나면 「N단계 · 시간 · 실패 N」 한 줄로 접힘), 도구가 실패한 걸음이 있으면 답 위에 「확인 못 함」 줄(서버 데이터 — 그 항목은 짐작 금지). 답은 스트림, 문장 끝 근거 번호(조사 과정 걸음 번호 — hover 로 걸음 요약, 누르면 조사 과정의 그 행 강조, 없는·실패한 걸음 번호는 지움), 근거 인용·정보 요청 칩, 복사·다시 생성·좋아요/아쉬워요(아쉬워요는 사유 칩 필수 + 메모, 다시 누르면 취소 — 대화 주인만).
  - **기능 센터**(`/assistant/skills`): 탭 기능 | 도구. 기능 시트(기능·호출·분류·도구 수·effort·범위·버전·사용·평가(최근 30일 좋아요·아쉬워요, 아쉬워요 수 hover = 주된 사유)·켜짐 스위치·고정·복사). 아쉬워요 수를 누르면 아래에 그 기능의 아쉬워요 시트(시각·사용자·질문·사유·메모·실패 걸음, 행을 펼치면 답·조사 과정, 내 대화면 「대화 열기」 — 관리자·기능 작성자만), 검색·분류 필터, 「가져오기」(SKILL.md → 편집기 초안, 없는 도구는 제외 알림) · 「추가」. 도구 시트(도구·그룹·접근(전부 읽기)·대상·쓰는 기능 수).
  - **기능 편집기**(`/assistant/skills/new`, `/:skillId`): 기본(이름·호출·설명·분류·effort·범위 나만/프로젝트/전체·켜짐·고정) · 지침(변수 `{{cluster}}` 등 삽입, 쓰기 동사 즉시 표시) · 도구 체크 시트 · 출력 틀 · 참고 자료 시트 · 예시 질문. 우측 SKILL.md 실시간 미리보기 · 버전 시트(되돌리기 = 편집기 채움, 저장하면 새 버전). 「AI 초안」(한 문장 → 채우기, LLM 없으면 사유) · 「내보내기」 · 「삭제」 · 「저장」(검증 실패·호출 중복·동시 저장 충돌은 한 줄 오류).
  - **프로젝트**(`/assistant/projects`, `/:projectId`): 목록 시트(프로젝트·범위·기본 기능·지식·대화·공유·최근). 상세 — 지침 · 설정(키=값) · 지식 시트 · 대화 시트, 「편집」(모달)·「삭제」(대화는 남김)·「새 대화」(`?project=` — 범위·기본 기능 채움).
- **권한**: 기능 저장 — 나만=본인, 프로젝트=operator 이상, 전체=admin. 못 고치는 행은 스위치·버튼 비활성 + 사유(hover). 누구나 「복사」로 내 기능을 만든다.
- **Backend**: `GET /assistant/tools` · `GET|POST /assistant/skills` · `GET|PUT|PATCH|DELETE /assistant/skills/{id}`(PUT 은 `base_version` 충돌 409, PATCH 는 켜짐·고정만 — 버전 그대로) · `POST /skills/{id}/copy` · `GET /skills/{id}/versions` · `GET /skills/{id}/export`(text/markdown) · `POST /skills/parse|render|draft` · `GET|POST /assistant/projects` · `GET|PUT|DELETE /assistant/projects/{id}`. 대화는 `POST /agent/chat[/stream]` 에 `assistant: true`·`skill`·`project_id`·`scope` 를 실어 읽기 전용 규칙·프로젝트 지침·기능 본문을 앞에 붙이고, `GET /agent/conversations?project_id=` · `PATCH /agent/conversations/{id}`(이름). 스트림(`/agent/chat/stream`, `investigate` 기본 켬)은 먼저 읽기 도구 조사 루프(`services/assistant/runner.py` — 모델이 JSON 한 줄로 도구를 고름, 허용 도구 = 기능의 `tools`, 걸음 상한 effort low 3·medium 6·high 10, 같은 호출 반복·허용 밖 도구 차단)를 돌려 `data: {"step": …}` 를 보내고, 관찰을 답 프롬프트에 넣는다. 도구 실행기(`executors.py`)는 K8S get/list/read/logs·metrics 만(Secret 거부·ConfigMap 키만), 사용자 클러스터 read 권한, 실제 명령은 `command_trace.record` + 걸음의 `cmd`(조회 때 관리자만). 조사 과정은 `agent_messages.steps` 에 저장. 비스트림 `/agent/chat` 폴백은 조사 없이 답한다. 기본 기능 10개는 시드(지운 시드는 되살리지 않음 — AppSetting `assistant.seeded`). 도구 레지스트리는 import 시 읽기 전용을 검사한다. 저장·삭제는 감사 로그.
- **요청사항 (수정 요청)**:

### DevOps Q&A / 업무 메모 (`/ops-notes`)

- **파일**: `frontend/src/pages/OpsNotesPage.tsx` (+ `frontend/src/components/ops-notes/OpsNoteTable.tsx`, `RichContent` 에디터 렌더)
- **목적 / UX**: 운영 중 마주친 질문과 해결책을 서비스별(k8s/keycloak/cilium/jenkins/argocd/nexus/기타) 포스트잇 형태 Q&A로 기록·검색하는 화면. 기본은 리스트(테이블) 뷰이며 카드 뷰(질문/답변/히스토리 탭이 있는 포스트잇 카드)로 전환 가능.
- **UI 구성**:
  - 헤더 + 뷰 모드 토글(리스트/카드) + "새 Q&A" 버튼
  - 통계 스트립(전체 Q&A, 고정 수, 답변 보유율, 작성자 수)
  - 서비스 chip 필터 + 검색창
  - 테이블 뷰: `OpsNoteTable`(정렬·인라인 셀 편집)
  - 카드 뷰: 고정 Q&A 섹션 + 최근 Q&A 그리드, 각 카드는 답변/히스토리 탭과 Confluence 링크 chip 포함
- **Frontend**: `useQuery(['ops-notes'], opsNotesApi.getAll)`. 로컬 state로 서비스 필터/검색/정렬/뷰모드/삭제중 id 관리. `opsNotesApi.update`(고정 토글, 인라인 수정), `opsNotesApi.delete` 호출 후 `queryClient.invalidateQueries(['ops-notes'])`.
- **Backend**: `GET/POST /api/v1/ops-notes`, `PUT/DELETE /api/v1/ops-notes/{id}` — `backend/app/routers/ops_note.py`. 모델은 `backend/app/models/ops_note.py`의 `OpsNote`(`service`, `title`, `content`, `back_content`, `color`, `author`, `pinned`, `confluence_url`). 쓰기(create/update/delete)는 `require_operator` 인증 필요.
- **핵심 기능**:
  - 서비스별 필터 + 전문(질문/답변/작성자) 검색
  - 고정(pin)/해제, 카드에서 바로 인라인 수정·삭제
  - 테이블 인라인 셀 편집(서비스/제목/작성자)으로 모달 없이 즉시 저장
  - 답변 보유율 등 요약 통계 표시
- **URL 상태(D-029)**: `?q=` · `view` · `sort`/`dir` · `svc` (지식 허브 탭 안에서는 로컬 상태). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### Q&A 상세 / 수정 (`/ops-notes/:id`, `/ops-notes/:id/edit`)

- **파일**: `frontend/src/pages/OpsNoteDetailPage.tsx` (+ `frontend/src/components/ops-notes` 의 `OpsNoteForm`, `OpsNoteReadView`)
- **목적 / UX**: 단일 Q&A 항목을 읽기 전용으로 상세 조회하거나(`/ops-notes/:id`), 같은 라우트의 `/edit` 서브패스에서 수정 폼으로 전환하는 화면. URL(`location.pathname.endsWith('/edit')`)로 읽기/수정 모드를 판정한다.
- **UI 구성**:
  - 상단 sticky 바: 뒤로가기, "Q&A 상세"/"Q&A 수정" 라벨, (읽기 모드일 때만) 수정/삭제 버튼
  - 본문 카드: 읽기 모드는 `OpsNoteReadView`, 수정 모드는 `OpsNoteForm`
- **Frontend**: `useQuery(['ops-notes'], opsNotesApi.getAll)`로 전체 목록을 가져와 `id`로 `find`(전용 단건 조회 API를 쓰지 않음). 삭제 시 `opsNotesApi.delete` → `invalidateQueries(['ops-notes'])` 후 `/ops-notes`로 이동.
- **Backend**: 목록은 `GET /api/v1/ops-notes`, 삭제는 `DELETE /api/v1/ops-notes/{note_id}`, 저장(폼 내부)은 `PUT /api/v1/ops-notes/{note_id}` — 모두 `ops_note.py`. `GET /api/v1/ops-notes/{note_id}` 단건 엔드포인트가 라우터에 존재하지만 이 페이지는 사용하지 않고 목록에서 찾는 방식.
- **핵심 기능**:
  - 존재하지 않는 id 접근 시 안내 화면 + 목록으로 이동 버튼
  - 수정 완료/취소 시 상세 화면으로 복귀하는 내비게이션 흐름
  - 삭제 확인 다이얼로그(`confirm`) 후 목록으로 이동
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### Q&A 새로 만들기 (`/ops-notes/new`)

- **파일**: `frontend/src/pages/OpsNoteFormPage.tsx` (+ `frontend/src/components/ops-notes/OpsNoteForm.tsx`)
- **목적 / UX**: 새 Q&A(서비스, 질문 제목, 답변, 히스토리)를 작성하는 전용 화면. `?service=` 쿼리 파라미터로 목록 화면에서 필터 중이던 서비스를 기본값으로 미리 채워준다.
- **UI 구성**: sticky 상단 바(뒤로가기) + 헤더 + `OpsNoteForm` 카드(서비스 선택, 제목, 리치텍스트 답변/히스토리 입력).
- **Frontend**: `useSearchParams()`로 `defaultService` 읽기. 실제 생성 API 호출은 `OpsNoteForm` 내부(`opsNotesApi.create`)에서 이뤄지며, 저장 성공 시 `onSaved(savedId)` 콜백으로 `/ops-notes/:id` 또는 `/ops-notes`로 이동.
- **Backend**: `POST /api/v1/ops-notes` — `ops_note.py`의 `create_ops_note`, `require_operator` 인증 필요. 저장 대상 모델은 `OpsNote`.
- **핵심 기능**:
  - 목록에서 선택 중이던 서비스 필터를 새 글 기본값으로 승계
  - 저장 성공 시 상세 화면으로 바로 이동해 결과 확인
  - 취소 시 목록으로 복귀
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 마인드맵 (`/mindmap`)

- **파일**: `frontend/src/pages/MindMapPage.tsx` (SVG 캔버스를 자체 구현, 별도 하위 컴포넌트 없이 페이지 내부에 `MindMapCanvas`/`MindMapOutline`/`NodeEditor`/`TextInputDialog` 정의)
- **목적 / UX**: 여러 개의 마인드맵을 만들고 각 맵 안에서 루트/자식 노드를 자유롭게 추가·배치해 개념 간 관계를 시각적으로 정리하는 화면. 마인드맵/트리/조직도 3가지 레이아웃, 노드 도형·색상·테두리 커스터마이즈, PNG/SVG 내보내기를 지원한다.
- **UI 구성**:
  - 좌측 사이드바: 마인드맵 목록(행은 `<button>`, 행 동작은 hover·키보드 포커스(`group-focus-within`)에서 보임 — 생성/이름변경/Confluence 링크(비우면 제거)/삭제). 이름 변경·링크 입력은 `TextInputDialog`, 삭제는 `ConfirmDialog`(native `prompt`/`confirm` 없음). 조회는 `isLoading → ErrorState → 빈 상태` 순서.
  - 우측 캔버스: 줌/팬/자동배치 툴바, 레이아웃 전환(마인드맵/트리/조직도), 커넥터 스타일(베지어/직선/꺾은선), PNG/SVG 내보내기, 키보드 단축키 도움말 패널, **"목록 보기"** 토글(개요 트리 `MindMapOutline` — `role="tree"`, 방향키 탐색·선택·편집, 선택은 localStorage). 휠 줌은 non-passive 리스너라 페이지가 함께 스크롤되지 않는다.
  - 노드 편집 모달(`NodeEditor`): 이름, 메모, 색상, 모양(8종 — 사각형·둥근 사각형·알약·원·마름모·육각형·평행사변형·구름), 테두리(실선·파선·점선), 크기(작게·보통·크게). 저장이 성공해야 닫히고, 비운 메모·색은 `null` 로 보내 해제한다.
- **Frontend**: `frontend/src/hooks/useMindMap.ts`의 `useMindMaps`, `useMindMap(id)`(탭이 보일 때 30초 refetch), `useCreateMindMap`, `useUpdateMindMap`, `useDeleteMindMap`, `useCreateNode`, `useUpdateNode`, `useDeleteNode`, `useBulkUpdatePositions` — 모두 TanStack Query 뮤테이션으로 `mindmapApi` 래핑, 실패는 `formatApiError` 토스트. 드래그로 노드 이동 시 800ms 디바운스 후 **움직인 노드만** `bulkUpdatePositions` 로 보내고, 언마운트·맵 전환 때 대기분을 flush 한다(캔버스·개요 `key={currentMap.id}`). 부모 추적(`getBranchColor`)은 방문 집합으로 순환을 끊는다.
- **Backend**: `GET/POST /api/v1/mindmaps/`, `GET/PUT/DELETE /api/v1/mindmaps/{map_id}`, `POST/PUT/DELETE /api/v1/mindmaps/{map_id}/nodes[/{node_id}]`, `PATCH /api/v1/mindmaps/{map_id}/nodes/positions` — `backend/app/routers/mindmap.py`. 수정은 보낸 필드만 반영하고 명시적 `null` 은 해제(`model_fields_set`), `title` 최소 1자. `parent_id` 는 같은 맵의 노드여야 하고 자기 자신·자손이면 422. 삭제는 감사 `mindmap.delete`·`mindmap.node.delete`. 쓰기 권한은 인증 + 테넌트 범위(12차 정책 유지). 테스트 `test_mindmap_round15.py`. 모델은 `backend/app/models/mindmap.py`의 `MindMap`/`MindMapNode`(`parent_id`로 트리, `x`/`y`로 좌표, `extra` JSONB에 모양/테두리/크기 저장).
- **핵심 기능**:
  - Insert·Ctrl+Enter(자식 추가)/Enter(형제 추가)/Delete·Backspace(삭제)/F2(수정)/방향키(인접 이동) 키보드 단축키 — **캔버스에 포커스가 있을 때만** 동작한다(모달·사이드바 입력은 가로채지 않음, Tab 은 가로채지 않음)
  - 노드 삭제는 자식 유무와 관계없이 항상 `ConfirmDialog` 를 거치고, 하위 트리 전체를 재귀적으로 함께 삭제(백엔드에서도 descendant 재귀 삭제)
  - 노드 드래그 위치를 디바운스 벌크 저장으로 서버에 영속화
  - PNG(2x 래스터)/SVG 내보내기(선택 핸들 제외하고 캡처)
- **15차 감사(2026-10-22, D-197·D-202·D-203·D-204·D-207·D-211·D-213·D-215·D-216)**: 단축키 범위를 캔버스로 좁혔다. 쓰기 실패를 알리고, 지운 값을 저장할 수 있게 했다. 조회 상태 3단, 움직인 노드만 저장, 개요 트리 대안, 순환 방지, 한국어 라벨, 생성 폼 라벨을 넣었다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 시트 목록 (`/sheets`)

- **파일**: `frontend/src/pages/SheetsPage.tsx` · `components/sheets/SheetImportDialog.tsx`
- **목적 / UX**: Excel 과 같은 모양·동작의 시트 문서를 모아 보는 목록. xlsx/csv 를 가져와 바로 편집하고 다시 xlsx 로 내보낸다. 설계·목업은 `docs/02-design/spreadsheet/PLAN.md`.
- **UI 구성**: `PageShell`(허브) + `PageHeader`(가져오기 · 새 시트) → 검색(제목·파일 이름) + 「내 문서」·「호환 경고」 칩 → 표(제목·시트 수·셀 수·호환 경고 수·출처·수정자·수정일, 행 끝 xlsx 내보내기·삭제). 빈 상태는 `EmptyState`, 삭제는 `ConfirmDialog`(operator 이상 — `useCanOperate`).
- **가져오기 대화상자**: 파일 선택 → 미리 읽기(dry run) 보고서(시트별 셀·수식·병합 수 + 버려지는 기능 목록: 차트·그림·피벗·조건부 서식·데이터 유효성·메모 등) → 가져오기. `.xls`(옛 형식)는 415 로 「xlsx 로 저장해 다시 올리기」 사유 토스트.
- **Frontend**: `hooks/useSheets.ts` `useSheetList`·`useCreateSheet`·`useDeleteSheet` → `sheetsApi`.
- **Backend**: `GET/POST /api/v1/sheets`, `DELETE /api/v1/sheets/{id}`, `POST /api/v1/sheets/import`(multipart, `dry_run`), `GET /api/v1/sheets/{id}/export?format=xlsx|csv` — `routers/sheets.py` + `services/spreadsheet/xlsx_io.py`(openpyxl). 테넌트 공유 범위는 `sheet_docs.tenant_id`(`TENANT_SCOPED_TABLES`).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 시트 편집 (`/sheets/:id`)

- **파일**: `frontend/src/pages/SheetEditorPage.tsx` · `components/sheets/`(`SheetEditor` 도구 모음·이름 상자·수식 입력줄·시트 탭·상태 표시줄·상황 메뉴 / `SheetGrid` 가상 스크롤 격자 / `store.ts` 통합 문서 상태·실행 취소 / `engine.ts` 수식 재계산 / `addr.ts` A1 참조·수식 참조 이동 / `clipboard.ts` Excel ↔ PEP 복사·붙여넣기 / `SheetVersionsDialog`)
- **목적 / UX**: Excel 배치 그대로 — 도구 모음(실행 취소·글자 크기·굵게·기울임·밑줄·취소선·글자색·채우기·정렬·줄 바꿈·병합·표시 형식·소수 자릿수·테두리·정렬·틀 고정·Σ·지우기) → 이름 상자 + `fx` 수식 입력줄 → 격자(열 A·B·C / 행 1·2·3, 열 너비·행 높이 끌기·두 번 눌러 맞춤) → 시트 탭(추가·이름 바꾸기·숨기기·순서·삭제) + 상태 표시줄(평균·개수·합계, 순환 참조 경고).
- **편집 동작**: 방향키·Tab·Enter·Shift 범위·Ctrl+방향키 끝 이동·Ctrl+A·F2·Delete·Ctrl+Z/Y·Ctrl+B/I/U·Ctrl+D/R 채우기, 행·열 삽입/삭제 시 수식 참조 자동 조정, 시트 이름 변경 시 다른 시트 수식 참조도 함께 바뀜. 클립보드는 TSV + HTML 표(서식 포함)로 Excel 과 주고받는다.
- **수식**: `fast-formula-parser`(MIT, 280여 함수) + SUMIFS·COUNTIFS·AVERAGEIFS·MAXIFS·MINIFS·XLOOKUP·SWITCH·TEXTJOIN 보강. 통합 문서 전체 재계산(시트 간 참조·순환 감지). 지원하지 않는 함수는 파일에 저장돼 있던 마지막 값을 보이고 hover 로 사유.
- **셀 바탕**: 테마를 따른다(다크·유화 테마에서 흰 종이로 바꾸지 않음). 사용자가 지정한 글자색·채우기는 xlsx 데이터라 그대로 보존·표시.
- **2·3단계**: 채우기 핸들·자동 필터·셀 서식(Ctrl+1)·행/열 숨기기·값만 붙여넣기·조건부 서식·데이터 유효성(목록)·메모·찾기/바꾸기·이름 관리자(이름 상자)·인쇄 영역/인쇄·차트(Recharts 층 — `SheetPanels`)·피벗(새 시트)·PEP 데이터(`GET /sheets/sources/{kind}`)·`=PEP.PROM`(`POST /sheets/prom`, `promCache`)·범위 링크 `?sheet=&range=`. 모달은 `SheetDialogs.tsx`, 비모달 층은 `SheetPanels.tsx`. 함께 편집 `collab.ts` — WebSocket `/sheets/{id}/collab`(Yjs 중계), 다른 사람 커서, 각자 자기 변경만 저장(연결 중 409 는 현재 버전 위에 재저장). 「버전」 → 「비교」 = `GET /sheets/{id}/versions/{v}/diff`.
- **저장**: 편집 1.5초 뒤 자동 저장(`PUT /sheets/{id}/content`, `base_version`). 다른 사람이 먼저 저장했으면 409 → 「새로 불러오기」 + 수정자 이름 토스트(한 사람 저장 + 충돌 알림). 저장마다 버전 스냅샷(최근 50개) — 「버전」 대화상자에서 복원.
- **Frontend**: `hooks/useSheets.ts` `useSheetDoc`(staleTime ∞ — 편집 중 다시 받지 않음)·`useRenameSheet` → `sheetsApi.get/save/update/versions/restore/importFile(target_id)/exportFile`.
- **Backend**: `GET/PATCH /api/v1/sheets/{id}`, `PUT /api/v1/sheets/{id}/content`, `GET /api/v1/sheets/{id}/versions`, `POST /api/v1/sheets/{id}/versions/{v}/restore`, `POST /api/v1/sheets/import`(`target_id` = 이 문서에 덮어 가져오기) — `routers/sheets.py`, 검증 `services/spreadsheet/model.py`(시트 50개·시트당 셀 100만·업로드 20MB). 모델 `models/sheet.py` `SheetDoc`/`SheetTab`/`SheetVersion`. 테스트 `tests/test_sheets.py`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 차트메이커 목록 (`/chart-maker`)

- **파일**: `frontend/src/pages/ChartMakerPage.tsx`
- **목적 / UX**: Grafana 에 없는 차트 9종(간트·캔들스틱·이중 축·잔차·호라이즌·덴드로그램·아크·코드·카토그램)을 K8S 클러스터 데이터와 지식 허브 문서로 만들어 저장해 두는 목록. 원본 프로젝트는 저장소의 `chart-maker/`.
- **UI 구성**: `PageShell`(허브) + `PageHeader`(새 차트) → 검색(제목·클러스터) + 유형 선택 + 「내 차트」 칩 → 표(제목·유형(hover = 답하는 질문)·클러스터(문서 차트는 「문서」)·버전·수정자·수정일, 행 끝 삭제). 삭제는 `ConfirmDialog`(operator 이상 — `useCanOperate`).
- **Frontend**: `hooks/useChartMaker.ts` `useChartMakerList`·`useDeleteChartMakerChart` → `chartMakerApi`.
- **Backend**: `GET /api/v1/chart-maker/charts?q=`(클러스터 접근 범위 `ClusterScope` 로 거름, 문서 차트는 모두에게), `DELETE /api/v1/chart-maker/charts/{id}`(operator) — `routers/chart_maker.py`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 차트메이커 편집 (`/chart-maker/new`, `/chart-maker/:id`)

- **파일**: `frontend/src/pages/ChartMakerEditorPage.tsx` · `components/chart-maker/`(`ChartSpecForm` 스펙 양식 / `ChartCanvas` 렌더러 마운트 / `ChartVersionsDialog`) · `lib/chartMaker.ts`(데이터 원천 어댑터) · `vendor/chart-maker/`(원본 `chart-maker/src` 사본 — `scripts/chart-maker/sync_vendor.py` 로만 갱신, CI 가 `--check`)
- **목적 / UX**: 좌 스펙 양식(유형 9종 · 제목 · 클러스터 · 네임스페이스 · 기간 · 유형별 데이터/필드 매핑/표시 옵션) / 우 미리보기. 「그리기」를 눌러야 실데이터를 조회한다(쿼리 비용). PromQL 필드의 「라벨 확인」은 결과 라벨을 칩으로 보여 줘 매핑 필드(계열·출발·도착·region 라벨)를 고르게 한다. 설명은 필드 옆 `InfoHint`(라벨에 괄호 설명 없음). 우측 카드는 「미리보기」 + 조회 시각, 안 그린 상태는 `EmptyState`「아직 안 그림」. 버튼·칩 모양은 `components/chart-maker/styles.ts`.
- **검증**: 스펙 zod 스키마(`vendor/chart-maker/core/spec.ts`)로 입력할 때마다 검증 — 오류는 그 필드 아래, 필드에 안 붙는 오류는 양식 위.
- **데이터**: 변환·그리기는 브라우저(`resolveChart` + D3 렌더러), 원천은 PEP 백엔드 읽기 전용 — Prometheus `query`/`query_range`(클러스터별 `prometheus_url`, 꺼져 있으면 409), K8S 목록 8종(필요한 필드만 추린 Pod·ReplicaSet·Job·노드·노드 Event·Argo CD Application·VPA·NetworkPolicy), 문서 원천 `pep`(지식 허브 표준 작업 가이드 — 분류 = 범위, 가이드 간 링크 = 참조). 전부 여는 사람의 클러스터 접근 권한(`require_cluster_access` read)으로 조회.
- **색·글자·모서리**: 차트 색 변수 `--cm-*` 를 `index.css` `.cm-host .cm-root` 가 `--chart-*`·`--status-*`·`--card` 토큰으로 덮고, 글자 크기는 `--fs-*`(밀도), 버튼·툴팁 모서리는 `--corner` 를 따른다. 차트 안 상태 표시는 문자(⚠ ✕) 대신 선 아이콘(`iconSvg` — 경고·실패), 메모의 설명은 hover(`cm-hint`).
- **저장**: `POST /chart-maker/charts`(새 차트 · 「사본 저장」) · `PUT /chart-maker/charts/{id}`(`base_version`, 다른 사람이 먼저 저장했으면 409 + 사유 토스트). 저장마다 버전(차트당 최근 100개, 저장 메모) — 「버전」 대화상자에서 불러와 저장하면 새 버전.
- **Backend**: `GET /api/v1/chart-maker/meta`(쓸 수 있는 클러스터·Prometheus/kubeconfig 여부), `POST /chart-maker/clusters/{id}/prom/query|query_range`, `GET /chart-maker/clusters/{id}/k8s/{kind}`, `GET /chart-maker/docs?source=pep&scope=`, `GET/PUT /chart-maker/charts/{id}`, `GET /chart-maker/charts/{id}/versions/{v}` — `routers/chart_maker.py` + `services/chart_maker.py`. 응답은 키 변환 없이(`JSONResponse`) 보내고 프론트도 문자열로 받아 파싱한다(스펙 키·Prometheus 라벨 보존). 모델 `models/chart_maker.py` `ChartMakerChart`/`ChartMakerVersion`. 테스트 `tests/test_chart_maker.py`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 온톨로지 그래프 (`/ontology`, `/ontology/:clusterId`)

- **파일**: `frontend/src/pages/OntologyPage.tsx` (3D 그래프는 `react-force-graph-3d` + `three` 직접 사용, 별도 하위 컴포넌트 없이 `NodeDetailPanel`/`ImpactPanel`을 페이지 내부에 정의)
- **목적 / UX**: 클러스터 내 인프라 구성요소(노드/하드웨어/OS/커널 파라미터/네트워크/K8s·Cilium 컴포넌트/워크로드/서비스/설정 항목)와 그 관계를 3D 그래프로 시각화하고, 설정 변경(config_item/kernel_param)이 다른 엔티티에 미치는 파급 범위(blast radius)를 분석하는 화면.
- **UI 구성**:
  - 좌측 `ClusterSidebar iconOnly` 레일로 클러스터 선택(`/ontology/:clusterId`, 지식 허브 탭 안에서는 URL 대신 로컬 선택 — `embedded` prop) (D-113)
  - 상단 툴바: 노드 검색, 노드/관계 수 통계, 범례 토글, 필터 초기화, 새로고침, **"목록 보기"** 토글(엔티티 표 — 행에서 상세·영향 분석), **"엔티티 추가"**(`CreateEntityDialog`) — 쓰기 버튼은 `useCanOperate(clusterId)` 비활성 + 사유
  - 엔티티 타입별 chip 필터 바(10종, 색상 구분 — `--chart-*` 8토큰 + 같은 계열 명도 변형 2종, `lib/chartTokens.ts` `cssVarColor`, 배경·링크도 테마 토큰)
  - 중앙 3D 포스 그래프(구체 크기=연결 수, 파티클=관계 방향, 링크 굵기=가중치)
  - 좌상단 범례 패널, 우상단 노드 상세 패널(속성 + "변경 영향 분석" 버튼 + **"관계 추가"**(`CreateRelationDialog`)), 좌하단 영향 분석 결과 패널(영향 반경 점수, 영향 엔티티, 영향 경로). 엔티티 타입 라벨은 한국어(노드·하드웨어·OS·커널 파라미터·네트워크·K8s 구성요소·Cilium·워크로드·서비스·설정 항목).
  - 툴팁(`nodeLabel`·`linkLabel`)은 사용자 저장 값을 `lib/html.ts` `escapeHtml` 로 이스케이프한다(float-tooltip 은 문자열을 HTML 로 넣음).
- **Frontend**: `useClusters()`(클러스터 목록), `frontend/src/hooks/useOntology.ts`의 `useOntologyGraph(clusterId)`(`useQuery`), `useAnalyzeImpact()`(`useMutation` — 그래프를 invalidate 하지 않음, 응답이 올 때 클러스터·엔티티가 바뀌었으면 결과를 버림), `useCreateOntologyEntity()`/`useCreateOntologyRelationship()`(성공 시 그래프 invalidate). 조회 실패는 `ErrorState`, 클러스터가 없으면 `SelectClusterEmptyState`.
- **Backend**: `GET /api/v1/ontology/graph/{cluster_id}`, `POST /api/v1/ontology/impact`(클러스터 read), `POST /api/v1/ontology/entities`·`/relationships`(operator + 클러스터 operate, 감사 `ontology.entity.create`·`ontology.relationship.create`, 엔티티 이름의 `<`·`>`·제어문자는 422) — `backend/app/routers/ontology.py`. 모델은 `backend/app/models/ontology.py`의 `OntologyEntity`/`OntologyRelationship`/`OntologyEvent`. 영향 분석 알고리즘은 `backend/app/services/ontology_service.py`의 `calculate_blast_radius`(그래프 탐색으로 blast score·경로 계산), 분석 결과는 `OntologyEvent`(`category="impact_simulation"`, `severity="info"`)로 기록되고 RAG 근거 검색에서 제외된다(RAG 의 온톨로지 이벤트는 사용자 클러스터 범위로 거름 — Agent 채팅·`/llm-settings/rag-search` 가 범위를 넘김). 테스트 `test_ontology_round15.py`.
- **핵심 기능**:
  - 엔티티 타입별 표시 on/off, 이름 검색 필터
  - 노드 클릭 시 카메라 포커스 이동 + 상세 속성 패널
  - config_item/kernel_param 노드에서 "변경 영향 분석" 실행 → blast radius score, 영향받는 엔티티, 영향 경로(최대 4단계 depth) 표시
  - 데이터 없는 클러스터에는 원인 + 다음 행동 빈 상태("엔티티 추가" 안내 — API 경로는 노출하지 않음)
- **15차 감사(2026-10-22, D-192·D-193·D-203·D-207·D-208·D-212·D-215)**: 쓰기·분석 권한 판정과 툴팁 XSS 를 고쳤다. 화면 생산 경로(엔티티·관계 추가)와 목록 대안을 넣었다. 영향 분석을 시뮬레이션으로 분리하고, 오래된 분석 결과를 버린다. 메뉴는 숨기지 않았다(정책 결정). 이전에 `config_change` 로 저장된 분석 행은 재분류하지 않았다(후속).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 기술 동향 다이제스트 (`/trends`)

- **파일**: `frontend/src/pages/TrendDigestPage.tsx` (하위 컴포넌트 없이 페이지 내부에 `DigestPanel`/`TrendItemCard`/`SourcesPanel`/`SourceRow`/`AddSourceForm`/`TrendSettingsDialog` 정의)
- **목적 / UX**: Kubernetes/Cilium/Linux/CNCF 관련 릴리즈·블로그·뉴스를 RSS/GitHub Releases 소스에서 자동 수집하고 AI로 한국어 요약해 날짜별 다이제스트로 제공하는 화면. 수집 소스 등록/편집/활성화 관리도 같은 화면에서 수행한다.
- **UI 구성**:
  - 좌측: lookback 기간 select(백필용 — 자동·기본 수집은 소스별 마지막 성공 이후분) + "지금 수집" 버튼(`useCanOperate` 비활성 + 사유) + 실행 로그(`RunLogPanel` — 소스별 "이름 · 신규 n · 실패 사유", 요약 진행 n/N, 합계 줄, 중지), 날짜별 다이제스트 목록(상태 아이콘: 대기/수집중/요약중/완료/일부 실패/실패 — 진행 중이면 5초 폴링), 하단 "소스 관리" 탭 토글
  - 우측(다이제스트 탭): 상태 + 종합 AI 요약(일부 실패 안내), 카테고리 칩(소스 카테고리에서 동적 생성, `aria-pressed`)/타입(릴리즈/블로그/뉴스) 필터, 접이식 아이템 카드(`aria-expanded` — 개별 AI 요약 또는 "요약 실패 — 사유"/"요약 대기" + 원문 링크)
  - 우측(소스 관리 탭): 카테고리별로 그룹핑된 소스 목록, 소스별 활성 스위치(`role="switch"` + `aria-checked`, "{이름} 수집 사용")/수정/비활성화(하드 삭제는 admin — 둘 다 `ConfirmDialog`), 새 소스 추가 폼(GitHub Releases owner/repo 또는 RSS URL + 항목 종류 `item_type` 선택, 입력 라벨), "수집 설정"(`TrendSettingsDialog` — GitHub API 주소·허용 호스트·토큰(쓰기 전용), 저장은 admin)
  - 조회 3종(다이제스트·항목·소스) 실패는 각각 `ErrorState`(다시 시도)
- **Frontend**: `frontend/src/hooks/useTrends.ts`의 `useTrendDigests(30)`(진행 중 다이제스트가 있으면 5초 `refetchInterval`), `useTrendItems(date, category, itemType, live)`, `useTrendSources`, `useTriggerCollect`(구 동기 엔드포인트 폴백), `useInvalidateTrends`, `useToggleSource`, `useCreateSource`, `useUpdateSource`, `useDeleteSource`(`hard`), `useTrendSettings`/`useUpdateTrendSettings` — 모두 TanStack Query. "지금 수집"은 `streamLogged`(SSE `trendsApi.collectStreamUrl`)로 실행하고, 서버가 스트림 엔드포인트를 모르면(404/405) 기존 `POST /trends/collect` 로 폴백한다.
- **Backend**: `POST /api/v1/trends/collect/stream`(SSE — 소스·요약 진행 줄 + 최종 다이제스트), `POST /api/v1/trends/collect`(`target_date`, `lookback_days` — 구 동기 경로, 폴백용), `GET /api/v1/trends/digests`, `GET /api/v1/trends/digests/{date}`, `GET /api/v1/trends/items/{date}`, `GET/POST/PUT/PATCH/DELETE /api/v1/trends/sources[/{id}]`(DELETE 는 비활성화, `?hard=true` 는 admin), `GET/PUT /api/v1/trends/settings`(PUT 은 admin) — `backend/app/routers/trends.py`. 수집·소스 쓰기는 operator + 감사(`trends.collect`·`trends.source.*`·`trends.settings.update`). 서비스는 `backend/app/services/trends/`:
  - `trend_service.py`(`TrendService`): 증분 수집(소스 `last_success_at` 이후), URL 전역 중복 제거, 항목 요약 재시도 ≤3(실패는 `summary_ko=None` + `summary_status=failed`·`summary_error`), 다이제스트 `partial`(일부 소스·요약 실패), 오래 멈춘 `collecting`/`summarizing` 복구.
  - `collect_lock.py`: 다이제스트 날짜 단위 Redis 락 — 수동·beat 공통, 진행 중이면 409 "이미 수집 중입니다".
  - `url_guard.py`: SSRF 가드 — http(s)만, 공인 IP 만, redirect 최종 주소 재검사, AppSetting `allowed_hosts`(호스트·`*.도메인`·IP·CIDR) 예외. GitHub slug 정규식 검증.
  - `trend_settings.py`: AppSetting `trends.settings`(`github_api_url`·`allowed_hosts`·`github_token_encrypted` — 응답에 싣지 않고 백업 `SENSITIVE_JSON_KEYS` 로 마스킹). 비면 env `TRENDS_GITHUB_API_URL`/`TRENDS_GITHUB_TOKEN` 폴백.
  - 수집기(`rss_collector`·`github_collector`)는 실패를 사유가 담긴 예외로 올린다(빈 결과와 구분).
  모델은 `backend/app/models/trend.py`(`TrendSource` — `item_type`·`last_success_at`·`last_status`/`last_message`/`last_item_count`, `TrendDigest`, `TrendItem` — `summary_status`·`summary_error`·`summary_attempts`, URL 전역 unique `uq_trend_items_url`). 테스트 `test_trends_round15.py`.
- **핵심 기능**:
  - 수동 "지금 수집"(SSE 실시간 로그 + 중지, lookback 7~365일은 백필용) — 다이제스트는 "그날 새로 발견된 항목"
  - 다이제스트 상태 실시간 표시(대기/수집중/요약중/완료/일부 실패/실패) 및 실패 사유 노출
  - 카테고리/타입 교차 필터로 아이템 탐색, 항목별 한국어 AI 요약 펼쳐보기
  - 소스 CRUD + 활성/비활성 토글, 소스별 마지막 수집 결과(성공/빈 결과/실패 + 사유) 상태 배지
- **15차 감사(2026-10-22, D-198~D-201·D-203·D-210·D-215·D-216)**: 역할 판정·SSRF 가드를 넣었다. 수집·요약 실패를 "없음"과 구분한다. 수집은 SSE 실행 로그와 중복 방지 락으로 돈다. URL 전역 중복 제거(**마이그레이션이 기존 URL 중복 행을 1회 삭제** — 가장 먼저 수집된 행 유지)와 증분 수집을 넣었다. GitHub API 주소·허용 호스트·토큰은 화면에서 설정한다(UI-First). 동적 카테고리, 스위치 접근성도 고쳤다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 문서 관리 (`/documents`)

> **2026-10-15 (D-136)**: Confluence 가져오기(페이지별 결과·경고 전부)·게시·다시 가져오기(경고 표시)가 실행 로그를 남긴다.

> **2026-12-11**: 덮어쓰기 보호 — 「재게시 필요」 문서의 다시 가져오기는 `ConfluencePullConfirm`(먼저 게시 / 덮어쓰기 / 취소) 확인을 거치고, 게시 대화상자는 열 때 `GET /confluence/docs/remote/{id}` 로 원격 버전을 조회해 앞서 있으면 경고 + 「덮어쓰고 게시」. 서버는 두 경로 모두 `force` 없이는 `conflict`. viewer 는 가져오기·게시·다시 가져오기 비활성 + 사유(`useCanOperate`).

- **파일**: `frontend/src/pages/DocumentsPage.tsx` (+ `frontend/src/components/documents/` 의 `ConfluenceImportModal`, `ConfluenceExportDialog`, `ConfluenceDocsSettingsDialog`, `ConfluencePullConfirm`, `SyncStatusBadge` · 다시 가져오기 흐름 `hooks/useGuardedPull.ts`) · 시트 행은 `hooks/useSheets.ts` `useSheetList`(종류 필터 `?kind=doc|sheet` — 시트는 분류·상태·출처·AI 검색 필터를 쓰면 빠짐)
- **목적 / UX**: 파트 문서(WorkGuide)를 한 화면의 테이블로 관리하고 Confluence 가져오기/게시/재동기화를 실행하는 대시보드. 사이드바 work 모드의 신규 "문서 관리" 그룹 진입점이며, 같은 그룹에 2026-07 개편 때 고아가 됐던 지식 화면들(`/work-guides` `/docs` `/ops-notes` `/mindmap` `/ontology` `/trends`)이 복귀했다. 문서 편집 자체는 기존 `/work-guides/:id` 화면을 그대로 쓴다.
- **UI 구성**:
  - 「동기화 필요 N건」 알림 줄 — 재게시 필요·동기화 오류 문서가 있을 때만(정상이면 없음). 「보기」= 출처 필터 동기화 필요, 「재게시 N건」= 확인 뒤 재게시 필요 문서를 차례로 게시(Confluence 가 앞선 문서는 건너뜀, 실행 로그에 문서별 결과). (2026-12-11, 요약 타일 4개 대체)
  - 검색창 + "AI 검색" 토글(임베딩 시맨틱 검색, Ollama 미기동 시 ILIKE 폴백 안내) + 분류/상태/출처 필터
  - 문서 테이블: 제목(링크 — 키보드로 열림)·분류·상태(초안/활성/보관, `guideStatusCfg`)·작성자·출처(PEP/Confluence 배지)·동기화(`SyncStatusBadge` — synced/modified/error + 버전)·수정일, 행 동작(게시/다시 가져오기/편집), 행 클릭 → `/work-guides/:id`. 정렬은 동기화 필요 문서 먼저, 그 안에서 최근 수정 순
  - 툴바: 새 문서(`/work-guides/new`), Confluence 가져오기(위저드 모달), 동기화 설정(admin)
  - 가져오기 위저드: 간편(스페이스/상위 페이지 ID/기여자/라벨/기간/문서 제목/검색어)/CQL 검색 → dry-run 미리보기(추가/갱신/변경 없음 배지 + 「로컬 수정 덮어씀」 배지·기본 해제 + changes/경고 펼침, 행 선택) → 커밋 결과(추가/갱신/건너뜀/경고). 기여자 기본값은 본인(수정 가능), 기간 기본값은 이번주(월요일부터, Jira 가져오기와 동일 패턴)
- **Backend**: `backend/app/routers/confluence.py` (`/confluence/docs/{search,import,export,pull,remote,settings}` — export·pull 은 `force` 없이는 덮어쓰기 대신 `conflict`) — 세션은 `routers/jira.py` 의 `_confluence_service_verified` 재사용(SSO 자동 재로그인 포함), storage-format ↔ 에디터 HTML 변환은 `services/confluence_storage.py`, 시맨틱 검색은 `GET /work-guides/search` (`services/knowledge_search.py`). 가져오기 커밋 시 문서별 임베딩 재계산(Celery `compute_work_guide_embedding`)이 큐잉된다.
- **핵심 기능**:
  - Confluence 페이지 → WorkGuide 가져오기 (dry-run 프리뷰, `confluence_page_id` 기준 upsert, 버전 동일 시 unchanged 스킵, 매크로 변환 경고 노출)
  - PEP 문서 → Confluence 게시 (연결 문서는 같은 페이지 새 버전, base64 이미지는 첨부 업로드 후 `ri:attachment` 치환)
  - 동기화 상태 추적: PEP 에서 수정 시 `modified`(재게시 필요) 전이, 실패 시 `error`+사유
  - 가져온 문서는 임베딩 계산 후 AI 검색·내부 LLM 학습(RAG) 소스로 편입
- **URL 상태(D-029)**: `?q=` · `category` · `status` · `src` (AI 검색 모드는 로컬 — 공유 링크로 서버 검색이 자동 실행되지 않게). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

### 작업 가이드 (`/work-guides`, `/work-guides/new`, `/work-guides/:id`, `/work-guides/:id/edit`)

- **파일**: `frontend/src/pages/WorkGuidePage.tsx` (+ `frontend/src/components/work-guides` 의 `GuideForm`, `GuidePageView`; 리치텍스트는 TipTap `RichTextEditor`/`RichContent` 사용)
- **목적 / UX**: 운영 절차·배포 가이드·트러블슈팅 등 팀 지식을 Notion 스타일 계층형 페이지 트리로 관리하는 화면. 하나의 라우트 트리(`/work-guides`, `/new`, `/:id`, `/:id/edit`)를 URL 패턴으로 판정해 목록/작성/읽기/수정 4가지 모드를 같은 레이아웃 안에서 전환한다.
- **UI 구성**:
  - 좌측 사이드바: 페이지 트리(부모-자식, 폴더/파일 아이콘, 상태 배지, 인라인 이름변경·하위 페이지 추가), "새 페이지" 버튼
  - 우측 본문: 모드별로 `GuideForm`(작성/수정) 또는 `GuidePageView`(읽기, 수정/하위추가/워크플로 추가/삭제 액션 포함) 또는 빈 상태 안내
  - 읽기 헤더에 Confluence 동기화 배지(`SyncStatusBadge`) + "게시" 버튼(`ConfluenceExportDialog`) + 연결 문서면 "다시 가져오기"(pull) 버튼 — `/documents` 화면 명세 참조
  - "워크플로에 노드로 추가" 모달(`AddToWorkflowModal`, `SidePane`) — 가이드를 기존 워크플로 스텝으로 연결
- **Frontend**: `useQuery(['work-guides'], workGuidesApi.getAll)`로 전체 트리 로드 후 `parentId` 기준 클라이언트 필터링. 워크플로 연결 시 `workflowsApi.getAll` + `workflowsApi.createStep`. 이름변경/삭제/자식생성은 `workGuidesApi.update`/`delete`/`create` 직접 호출 후 `invalidateQueries(['work-guides'])`.
- **Backend**: `GET/POST /api/v1/work-guides`, `GET/PUT/DELETE /api/v1/work-guides/{guide_id}` — `backend/app/routers/work_guide.py`. 모델은 `backend/app/models/work_guide.py`의 `WorkGuide`(`parent_id`로 계층, `status` draft/active/archived, `embedding` — pgvector 컬럼으로 유사 문서 검색용, 제목/본문 변경 시 `compute_work_guide_embedding` Celery 태스크로 비동기 재계산). 워크플로 스텝 연결은 workflows 라우터의 `createStep` 사용.
- **핵심 기능**:
  - 트리에서 더블클릭/연필 아이콘으로 인라인 이름 변경, +버튼으로 즉시 자식 페이지 생성 후 편집 진입
  - draft/active/archived 상태 배지
  - 가이드를 기존 워크플로의 액션 스텝으로 연결(`referenceType='work_guide'`)
  - 제목/본문 저장 시 백그라운드로 임베딩 재계산 큐잉(유사 가이드 추천 등에 사용될 것으로 추정)
- **12차 감사(2026-10-20)**: 하위 페이지가 있는 가이드는 삭제할 수 없다 — `DELETE /work-guides/{id}` 409(하위 N개 사유), 화면은 삭제 버튼 비활성 + 사유, 삭제는 `ConfirmDialog` danger. 부모가 목록에 없는 페이지는 루트로 표시. 수정 시 비운 본문·카테고리·태그·작성자·Confluence 는 `null` 로 비워진다(필수 필드 `null` 은 422). 트리·목록은 버튼(`aria-expanded`)으로 키보드 조작, 조회 실패는 `ErrorState`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

