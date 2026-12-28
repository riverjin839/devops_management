# 디자인 고도화 로드맵 (Roadmap)

> `DESIGN.md` §3 에서 옮겼다(2026-12-18). 테마 단위 중장기 과제와 진행 상태. 표의 한 행을 `##` 항목 한 개로 풀었다.
> 상태가 바뀌면 이 파일의 해당 항목을 고치고, `DESIGN.md` §1 지표가 바뀌면 거기도 같이 고친다.

## R-1 토큰 정합 완결

- **내용**: DESIGN_SYSTEM.md W1 마무리 — raw hex 전수 치환(화이트리스트 외 0건)
- **선행 조건**: 백로그의 hex 관련 항목 처리
- **상태**: **완료(2026-10-20)** — 화이트리스트 외 0, hex lint 고정(§1.2·§1.3)

## R-2 shadcn/ui 확산

- **내용**: W2 — Button/Card/Badge/Tooltip/Dialog 5종 우선 도입, 기존 자체 컴포넌트 어댑터화
- **선행 조건**: R-1
- **상태**: **완료(2026-10-20)** — 종료 기준을 정의하고 고정했다(DESIGN_SYSTEM W2 행): 5종 설치(MCP) + 어댑터(카드 `MacCard`=shadcn `Card` 래퍼, 모달 `ui/dialog` 또는 `useModalA11y`, 확인 `ConfirmDialog`) + **`aria-modal` 은 어댑터로만** — `scripts/ui/check_dialogs.py` 가 CI frontend job 에서 강제(도입 시 위반 7곳 — 에이전트 정보 요청 모달 2·LLM 설정 모달 2·업무 캘린더 패널·대시보드 캘린더 팝오버 — 수정 후 0). 동작이 같은 자체 오버레이를 shadcn 으로 다시 쓰는 일은 하지 않는다(회귀 위험만 있음)

## R-3 접근성 상시화

- **내용**: W4 성과(jsx-a11y 룰 상시화) 위에 sr-only 데이터 표·Lighthouse 정량 측정 추가
- **선행 조건**: -
- **상태**: **진행 — 정량 측정 도입(2026-10-20)**: `scripts/a11y/axe_scan.py`(axe-core 4.11.4, WCAG 2.1 A/AA, 20 라우트 × 테마) 기준선 light 363 / dark 56 → 공용 수정 3건(토큰 대비·SidePane `inert`·select 라벨) 반영 후 light 15 / dark 7, D-152(글자 전용 chart 토큰) 후 **light 0 / dark 0**. **16테마 전체 측정(2026-10-20)**: 나머지 14테마에서 umber-light·harlequin·ozenfant 의 Jira 상태 글자(`text-chart-1`)
  6건만 걸려 → 글자에 쓰인 `text-chart-N` 45곳을 글자 전용 `text-chart-N-text` 로 일괄 치환(차트 면·선은 그대로). **CI 편입(2026-10-20)**: 수동 실행 워크플로 `.github/workflows/a11y.yml`(Postgres·Redis·백엔드·vite 기동 → 테마·fail-on 입력, job summary·아티팩트 — PR 게이트 아님). **재측정(2026-10-21, 14차 수정 후)**: 앱 첫 로딩 화면 테마 부트스트랩(`index.html` — 독립 테마 바탕)·로딩 실패 안내 대비 수정,
  `axe_scan.py` 가 앱 마운트를 기다린 뒤 측정하고 측정 못 한 화면이 있으면 실패하도록 보강 → 로컬 스캔 **light 0 / dark 0**. 원격 `a11y.yml` 디스패치는 이 세션의 GitHub 앱 권한으로 막혀(403) **사용자가 Actions 탭에서 수동 실행**한다. 남은 것: 키보드/스크린리더 수동 점검

## R-4 화면 단위 UX 리뷰

- **내용**: docs/SCREENS.md 기준 주요 화면 순회 정성 리뷰
- **선행 조건**: 감사 1회차 완료 ✅
- **상태**: **화면 순회 완료(2026-10-22, 15차까지)** — 1차(홈·대시보드·운영점검·업무, D-011~D-019) 전 항목 완료(D-018 은 2026-09-15 재조사로 완료(재확인) 처리 — 원 a11y 버그는 D-026 라운드에서 이미 해소, shadcn Dialog 전환은 R-2 로 이관), 2차(K8s상세/자원관리·일일점검·LAKE, D-020~D-028) 완료. 3차(클러스터 정보 수정, D-031~D-040) 완료. 4차(클러스터 관리 목록 `/cluster-manage`, D-041~D-053) 전 항목 완료 — 화면 백로그 소진(기능 버그 8건 + 토큰/MacCard/레이아웃/a11y/잔여 5건). 5차(홈 모드·전역 IA, D-054~D-060) 전 항목 완료 —
  화면 백로그 소진. **6차(점검 체계 IA — 매트릭스 중심 재편, D-061~D-068) 등재 — 로드맵 4~5단계까지 진행, 전 항목 완료(D-062 는 2026-09-29 `target_key` 스키마 신설로 대상 중복 표시까지 마무리), 화면 백로그 소진.** **8차(인프라 토폴로지·서비스 토폴로지·Pod 병목, D-086~D-100) 2026-09-29 등재 → 2026-10-08 전 항목 완료(D-089 서버 SSE·D-092 표 대체 뷰·3D 접근성까지), 화면 백로그 소진.** **9차(관측·장애 대응 — `/alerts`·`/k8s-events`·`/incident-analysis`, D-101~D-116)
  2026-10-08 등재 → 2026-10-16 전 항목 완료(높음 10건 포함), 화면 백로그 소진.** 10차(AI 개발티 조합 감사, D-117~D-136)는 R-8 로 추적 — 전 항목 완료. **11차(미리뷰 11화면 — `/scripts`·배치잡·`/playbooks`·`/isilon-nfs`·`/node-specs`·`/ops-notes`·`/commands`·`/sprints`·`/members`·`/k8s-rbac`·`/documents`, D-137~D-151) 2026-10-20 등재 — 코드 변경 없음, 높음 7건 포함 → 같은 날 전 항목 완료(공용 `ErrorState` 선행, D-152 대비 잔여까지), 화면 백로그 소진.** **12차(미리뷰 10화면 —
  `/work-guides`·`/versions`·`/node-labels`·`/node-images`·`/bulk-exec`·`/settings?tab=assignee`(구 `/settings/users`)·`/weekly-report`·`/wbs`·`/workflow`·`/todo-today`, D-153~D-168) 2026-10-20 등재 — 코드 변경 없음, 높음 7건(데이터 손실·통제 밖 변경 4건 D-155·D-156·D-157·D-158 포함) → 같은 날 전 항목 완료(정책 결정 9건 반영), 화면 백로그 소진.
  11차 공용 `ErrorState`·`useCanOperate`·`ConfirmDialog` 를 그대로 쓰면 되므로 선행 공용 작업 없음.** **13차(실행형 콘솔·PTY 7화면 — `/etcdctl`·`/kernel-params`·`/mc`·`/cilium-trace`·`/packet-flow`·`/k9s`·`/node-ssh`, D-169~D-180) 2026-10-20 등재 — 코드 변경 없음, 높음 3건(host 기반 테넌트 판정 우회 D-169·실행 감사 공백과 비밀값 평문 D-170·위험 명령 판정 누락 D-171)·중간 6·낮음 3. → 같은 날 전 항목 완료(정책 결정 10건 반영), 화면 백로그 소진. 실행 로그 규칙은 6화면 모든 실행 버튼이 준수,
  결함은 서버 권한·감사·위험 판정과 `useCanOperate`·`ErrorState` 미적용에 몰렸다. 선행 공용 작업 2건 권장 — 서버 `services/command_mask.py`(D-170·D-176), 프론트 `lib/dangerCommand.ts`(D-171).** **14차(관측 3화면 — `/observability`·`/cluster-trends`·`/k8s-logs`, D-181~D-191) 2026-10-21 등재 — 코드 변경 없음, 높음 3건(관측 조회 테넌트 판정 누락 D-181·로그 스트림 스레드·슬롯 고착 D-182·관측 스택 장애가 "알람 없음"으로 보이는 D-183)·중간 5·낮음 3. 실행 로그 규칙은 대상 버튼이 없어 위반 없음,
  결함은 fail-safe 응답을 화면이 빈 상태로 바꾸는 지점과 스트림·폴링 수명 관리에 몰렸다. 정책 결정 8건(권장 기본값 등재). 선행 공용 작업 없음 — 11차 `ErrorState`·`useCanOperate`·`ConfirmDialog` 재사용, 공용 변경은 `SearchableSelect` 오류 상태(D-188) 1건. → 2026-10-21 전 항목 완료(정책 8건 권장 기본값 채택, 단 D-185 컬럼명은 `trend_node_label`, D-191 follow 표기는 "따라가기"로 결정), 화면 백로그 소진. 공용 산출물: SSE `end`·`error`·`: ping` 계약(`analyze.py`),
  `SearchableSelect` `error`·`onRetry`·`ariaLabel`, `lib/chartTokens.ts` `CHART_TOOLTIP_PROPS`.** **15차(지식·기타 9화면 — `/mindmap`·`/ontology`·`/trends`·`/service-architecture`·`/links`·`/jira-import`·`/cidr`·`/island`·`/versions/:clusterId/graph` + `/alerts` 잔여, D-192~D-238) 2026-10-22 등재 → 같은 날 전 항목 완료.** 47건(높음 11 — 테넌트·역할 판정 밖 진입점 D-192·D-194·D-198·D-217, 저장형 XSS D-193·D-219,
  데이터 손실·덮어쓰기 D-195·D-196·D-197·D-218, fail-safe 실패의 "없음" 위장 D-199)·중간 22·낮음 14. 정책 결정 22건(A 10 + B 12)은 권장 기본값 채택, 단 온톨로지 메뉴 opt-in 숨김은 채택하지 않고(빈 상태만 수정 + 화면 "엔티티 추가"·"관계 추가"), 라이브 Jira 가져오기는 다중 테넌트 + `tenant_id` 없음이어도 전체 공유로 생성(라이브 화면이 범위를 보내지 않음). 공용 산출물: `lib/html.ts` `escapeHtml`(3D 툴팁 4곳), `services/trends/{url_guard,collect_lock,trend_settings}.py`, `PageHeader` 아일랜드 임베드 기본 h2,
  DESIGN_SYSTEM §12.5 폼 필드 `<select>` 예외. **이로써 `docs/SCREENS.md` 의 전 라우트가 화면 단위 리뷰를 한 번 이상 거쳤다 — 미리뷰 화면 0, 다음 라운드 후보 없음.** 남은 후속 5건 중 4건 완료(2026-10-29 — 영향 분석 행 재분류·`/links` KPI 행 제거·아키텍처 배치 `keepalive`·`jira.py` item_id 엔드포인트 가시성 판정), 남은 1건(라이브 Jira 가져오기 공유 범위 선택)도 2026-11-03 완료. 같은 날 콘솔 보안 정책 2건(접속 IP 고정·격리 환경의 미해석 호스트 차단)도 반영. 이후 R-4 는 신규·대폭 변경 화면 단위로 재감사한다

## R-6 국제화(i18n)

- **내용**: 셸(사이드바·상단바·홈·로그인)부터 문자열 키 추출 → react-i18next 도입, ko/en 2개 로케일. NAV_MAP 라벨 통일(D-074) 이 1단계
- **선행 조건**: D-074 1단계 완료
- **상태**: **진행 — 2단계(셸·홈·로그인) 완료(2026-10-20)**: `react-i18next` + `src/i18n/`(ko 원천·en, 키 일치 tsc 강제), 사용자 메뉴 ▸ 언어, 서버 `home_prefs.locale` 저장. 규칙은 DESIGN_SYSTEM §12.14. **3단계(셸 주변 공용 UI) 완료(2026-10-20)**: 앱 추가 다이얼로그·커맨드 팔레트·ConfirmDialog 기본 버튼·로딩/빈/오류 상태 기본 문구·테마 갤러리(`common.*`·`apps.*`·`palette.*`·`theme.*`), `useNavCatalog().getLabel` → `useNavLabel` 통일. **4단계(셸 밖 공용 편집기·오류 문구) 완료(2026-10-20)**:
  Settings 기본 앱 구성(`DefaultAppsManager` — `useInstallableAppText()`)·메뉴 이름 편집(`NavMenuManager` — `useNavLabel`, 관리자 커스텀 이름은 번역하지 않고 기본 이름과 같으면 오버라이드로 남기지 않음)·화면 카탈로그 그룹 헤딩(`nav.group.*`)·`InlineEdit` 저장/취소·`formatApiError` 기본 문구(`common.error.*`, i18n 인스턴스 `t`). 업데이트 페이로드 타입이 `null` 을 허용해 호출부 캐스트 제거. 잔여: 화면 본문(페이지별 문자열)은 화면을 고칠 때 점진적으로 옮긴다

## R-7 상용 세션/SSO

- **내용**: 만료 안내·returnTo·refresh 토큰(프론트+백엔드), OIDC/LDAP 로그인 진입점(D-079). 백엔드 과제라 DESIGN.md 는 UX 진입점만 추적
- **선행 조건**: D-079 프론트 부분
- **상태**: **세션 부분 완료(2026-10-20)** — 슬라이딩 재발급·절대 상한·탭 동기화·비밀번호 변경 시 세션 종료. **OIDC 로그인 진입점 완료(2026-10-20)** — Authorization Code + PKCE, 로그인 화면 SSO 버튼·`/auth/callback`, Settings ▸ 접근 제어 설정 카드. **LDAP/AD 로그인 완료(2026-10-20)** — 기존 `/auth/login` 하나로 우선순위(`local_first`/`ldap_first`) 시도, 직접 바인드·검색 후 재바인드, 허용 그룹, 자동 생성, 로컬 admin 보호, 인젝션 escape, Settings ▸ 접근 제어 LDAP 카드(연결 확인 실행 로그),
  LDAP/SSO 계정 비밀번호 변경 안내. **R-7 완료**

## R-8 조합 수준 일관성(AI 티 제거)

- **내용**: 공용 `PageHeader`/`StatTile`/`EmptyState` 전면 적용 → 정상 중립화·장식 제거(라운딩·그림자·hover·글래스·이모지) → 밀도 클래스 3종·폭 정규화 → 용어 사전 sweep → lint 장식 팔레트 확장. 근거 `docs/03-analysis/ai-look-audit-2026-10.md`, 규칙 DESIGN_SYSTEM §12.12
- **선행 조건**: D-117~D-134 등재 ✅
- **상태**: **완료(2026-10-15)** — D-117~D-134 전 항목 `완료`(Phase 1 2026-10-13~14: D-129·D-117·D-118·D-124·D-127 / Phase 2 2026-10-14: D-119·D-121·D-125·D-126·D-132 / Phase 3 2026-10-14: D-122·D-123·D-128·D-130·D-131·D-133·D-134 / D-120 장식 팔레트 allowlist 0 2026-10-15). 후속 실행 로그 잔여 D-135·D-136 도 2026-10-15 완료. 2026-10-20 현행화(R-4 11차) — 미리뷰 화면에서 나온 조합 규칙 잔여는 D-149·D-150 으로 별도 추적
