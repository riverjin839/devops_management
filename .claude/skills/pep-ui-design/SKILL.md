---
name: pep-ui-design
description: PEP 화면(새 페이지·탭·목업·화면 재구성)을 그리기 전에 반드시 쓰는 디자인 원칙 스킬 — 카드 대신 엑셀 시트형 표, 핵심 단어와 버튼만(용어·설명은 hover), 같은 영역 기존 화면 패턴 재사용. "화면 만들어줘", "목업", "UI 구성", "디자인 맞춰줘", "카드 말고 표로", "심플하게", "AI 스럽지 않게" 요청뿐 아니라 "디자인 개선", "화면 다듬기", "UI 점검", "디자인 리뷰", "보기 좋게", "UX 개선", "레이아웃 정리", "폴리시(polish)", "그리드·위계·여백·타이포 원칙 검토", "스위스 디자인"처럼 대상이 모호한 화면·디자인 요청에서도 PEP 디자인 작업의 유일한 진입점으로 이 스킬을 먼저 읽는다(감사·DESIGN.md 운영은 이후 ux-ui-designer). 코드를 쓰기 전에 읽는다.
---

# PEP UI 디자인 — 시트 우선 · 핵심 단어만 · 영역 패턴 먼저

이 스킬은 사용자가 정한 화면 원칙 8가지를 작업 절차로 묶은 것이다. 불변 규칙의 원천은
`DESIGN_SYSTEM.md` §12(특히 §12.0 기본 화면 패턴 · §12.12 조합 규칙 · §12.12.1 설명은 hover · §12.12.3 영역 패턴 · §12.12.4 시트 우선 · §12.17 박스 입체감)이고,
이 문서는 "그리기 전에 무엇을 확인하고 어떤 모양을 고르나"를 다룬다.

## 기본 모양 (D-311 — 모든 화면 공통, `DESIGN_SYSTEM.md` §12.0)

회색 바탕(`bg-background`) → 흰 카드(`MacCard`, 그림자 내장) → 진한 회색 머리 줄(`MacCard` 헤더·`bg-surface-container-high`) →
굵은 항목명 — 값과 같은 쪽 정렬(D-331, `SHEET_TH`, 격자 목록은 `SHEET_HEAD`) → 흰 행 + 연한 바이올렛 hover(시트 자동, 격자·누르는 줄은 `hover:bg-row-hover`).
색을 화면에서 따로 정하지 않는다. 확인: `python3 scripts/ui/check_page_pattern.py`.

## 원칙 8가지

### 1. 카드 말고 시트 (엑셀처럼)
여러 대상(클러스터·노드·서비스·검사·이력…)을 보여 주면 **행 = 대상, 열 = 속성인 표**로 그린다.

- **금지**: 대상 하나당 카드 1장(카드 그리드·카드 목록), 카드 안 카드, 대상별 진행 막대·큰 숫자 타일, Day/상태별 칸반 열에 카드 쌓기.
- **허용되는 카드**: 화면 영역을 나누는 틀(`MacCard`) — 한 영역에 1장, 그 안은 시트. 상세 화면의 "키 = 값" 정보 블록.
- **시트 규격**(D-267 — `components/ui/sheet.ts` 를 import, 지역 `const TH/TD` 금지·`scripts/ui/check_sheets.py` 가 검사):
  ```ts
  import { SHEET_TH as TH, SHEET_TD as TD } from '@/components/ui/sheet'; // 게시판형(여러 줄 칸)은 SHEET_TD_TOP
  // <table className="w-full"> · 숫자 열 tabular-nums text-right, 수량은 formatNumber(세 자리 쉼표, D-334 — 포트·버전·ID 는 그대로)
  // 행 사이 3px 공백·행 바탕·hover 는 index.css 가 sheet-cell 표식으로 입힌다(D-295) — 표·행에 border-collapse·hover 클래스를 적지 않는다
  ```
  엑셀형·게시판형 구분은 `DESIGN_SYSTEM.md` §12.12.4.
- **D-266(2026-12-19)**: 상태 열·상태 원을 두지 않는다 — 첫 열은 식별자(링크 색 `text-primary`), 이상 값만 상태색 글자. 라벨은 `font-semibold text-foreground`, 시트 머리글은 `SHEET_TH`/`SHEET_HEAD` 그대로(굵기는 상수에, 정렬은 값과 같은 쪽 — D-331·원칙 8), 모서리는 둥근 기본(버튼·입력 6px, 섹션 8px).
- 머리글은 길면 `sticky top-0`, 열이 많으면 가로 스크롤(`overflow-x-auto`) — 줄바꿈으로 행을 키우지 않는다.
- 정렬·필터가 필요하면 머리글 클릭 정렬 + 시트 위 한 줄 필터(검색·상태 토글). 별도 필터 패널 금지.
- 비교가 목적이면 **매트릭스 시트**(행 = 대상, 열 = 항목, 칸 = 상태, 정상은 회색·상태색은 이상에만, 사유는 칸 hover) — `components/manager/ManagerClusterSheet.tsx`(칸 = 상태 + 짧은 사유).
  단계·항목 수가 적으면 칸에 `n/m` 을 쓰는 표형 매트릭스.
- 진행률은 막대 대신 `n/m` 숫자 열. 막대는 한 화면의 주 진행(실행 중 1개)에만.

### 2. 핵심 단어와 버튼만 (휴대폰 앱처럼)
- 라벨·머리글·탭·버튼 = **명사 1~2단어 또는 동사 1개**. 문장형 라벨·버튼 금지.
- 용어 설명·판정 기준·단계 의미·"무엇/어떻게" 문장은 **전부 hover** — **머리글·라벨·제목 자체의 hover**(`title`/`Tooltip`, D-266 — ⓘ 아이콘 금지) 또는 값 자체 `Tooltip`.
  행마다 같은 설명이 반복되면 머리글 hover 하나로 모은다.
- 보조 정보(담당·시작일·출처·설명)는 열로 만들 가치가 없으면 행 hover(`title`/`Tooltip`)나 상세로 내린다.
- 같은 뜻 중복 표시 금지(아이콘 + 같은 뜻 글자, 배지 + 같은 숫자 문장).
- **숨기지 않는 것**: 값·상태·결과, 오류·검증 실패(한 줄), 위험 경고, 빈 상태(`EmptyState`). 실행 로그는 옵션(기본 꺼짐, 결과를 가리지 않게)이고 실행 오류는 토스트로 띄운다(D-375).

### 3. 영역 패턴 먼저
- 그리기 전에 **같은 영역 기존 화면 2~3개**를 읽고 공용 컴포넌트·상수를 찾는다(`DESIGN_SYSTEM.md` §12.12.3 표).
  - 공통: 시트 칸 `components/ui/sheet.ts`(`SHEET_TH`·`SHEET_TD`·`SHEET_TD_TOP`·`SHEET_HEAD`, D-267).
  - K8S MANAGER: `components/manager/shared.ts`(`BTN`·`BTN_PRIMARY`·`BTN_ICON`·`LEVEL_RANK`·`LEVEL_TEXT`) · `badges.tsx`(`LevelSr`·`CountBadge`) · `ManagerLines.tsx`(`OkFold`) — 문제 먼저 정렬, 정상은 「정상 N개」로 접기.
  - 클러스터 화면 실행형: §12.6.1 실행 → 결과 패턴(`components/k8s-inspector/NodeInspectorView.tsx`).
- 같은 클래스를 새로 적지 않는다 — 상수가 있으면 import, 없으면 영역 `shared.ts` 에 올린다.

### 4. 바뀌는 순간은 움직여서 보여 준다 (D-268)
모션은 장식이 아니라 "눌렸다·바뀌었다·열렸다"를 알려 주는 반응이다. 디자인은 그대로 두고 움직임만 더한다. 토큰·규칙 원천은 `DESIGN_SYSTEM.md` §7.

- **공용 클래스를 쓴다** — 버튼은 `ui/button` 또는 Manager `BTN`/`BTN_PRIMARY`(눌림 스프링 `.mi-press` 포함), 분절 탭은 `SegTabs`(표시자 슬라이드),
  요약 숫자는 한 줄 `StatLine`(D-336, 카드가 꼭 필요하면 `StatTile`), 표·범례의 실시간 수치는 `MorphText`(바뀐 자리만 밀림, D-328 — 표에 `CountUp` 금지), 팝업은 `ui/popover`·`ui/tooltip`·`ui/dialog`(트리거 쪽에서 자라남), 타일 강조는 `.mi-neon`(네온 테두리 Border Glow),
  아이콘 전환은 `MorphChevron`(선 모양이 바뀜, 아이콘을 바꿔 끼우거나 돌리지 않음), 「+」는 `ExpandButton`, 마법사는 `StepSlide`, 정렬 표는 `useFlip`, 삭제는 `useUndoableDelete`. transition 을 화면에서 새로 적지 않는다.
- **중단 가능** — keyframe 대신 transition. 여는 도중 닫으면 바로 되돌아가야 한다.
- **빠르게 들어오고 더 빨리 나간다** — 진입 200ms 안팎, 퇴장은 진입보다 짧게, 숫자 카운트만 600ms.
- **transform/opacity 만** — 진행 막대는 `w-full origin-left` + `scaleX`, width·height 애니메이션 금지.
- **손을 따라가는 것엔 transition 금지** — 드래그·슬라이더 채움은 즉시.
- **hover 는 기다리게 하지 않는다** — 툴팁은 앱 루트 `TooltipProvider` 한 그룹(첫 툴팁만 지연, 이어지는 툴팁은 즉시). 화면에서 `TooltipProvider` 를 새로 감싸지 않는다.
- **읽는 중엔 사라지지 않는다** — 토스트는 hover·포커스 동안 멈춘다(`useToast` 를 쓰면 자동).

### 5. 누르기 쉽게 놓는다 (D-276, 피츠의 법칙)
규칙 원천은 `DESIGN_SYSTEM.md` §12.16. 그릴 때 확인할 것만 적는다.

- 누를 수 있는 대상은 24px 이상, 버튼·입력은 32px(공용 `BTN`·`ui/button` 그대로), 시트 행 안 아이콘 버튼만 28px.
- 시트에서 행이 곧 대상이면 행 전체를 누를 수 있게 한다. 체크박스·스위치는 라벨까지 눌린다.
- 동작 버튼은 대상 옆(시트 머리 행 오른쪽·행 끝·입력 옆), 대화상자 확인·취소는 오른쪽 아래에 붙인다.
- 가장자리에 붙은 대상(레일·상단바 끝)은 가장자리까지 눌리게 한다.
- 같은 묶음 버튼은 붙이고, 삭제·초기화는 자주 누르는 버튼과 뗀다.

### 6. 상자는 약간 둥글고 살짝 뜬다 (D-312)
글 상자·시트·버튼·입력은 모두 모서리가 약간 둥글고(버튼·입력 6px, 카드·시트 8px) 그림자 1~2단계다. 새 화면의 기본 모양이며 규칙 원천은 `DESIGN_SYSTEM.md` §12.17.

- 공용 부품(`MacCard`·`Button`·`fieldClass`)과 모서리 클래스만 쓰면 `index.css` 가 그림자를 입힌다 — `shadow-*` 를 새로 적지 않는다.
- 카드 밖이나 여백 있는 카드 안의 시트는 `overflow-x-auto` 로 감싼다 — 감싼 상자가 둥글어지고 뜬다.
- 목업(HTML)도 같은 값으로 그린다: 버튼·입력 `0 1px 2px rgb(0 0 0 / .1)`, 카드·시트 `0 1px 2px rgb(0 0 0 / .1), 0 1px 4px rgb(0 0 0 / .06)`.

### 7. 글자·버튼·모달·상세는 공통 규칙 그대로 (D-322)
화면을 새로 만들거나 고칠 때 `DESIGN_SYSTEM.md` §12.18 표를 따른다. `index.css` 가 전 화면에 입히므로 화면에서 값을 다시 적지 않는다.

- 글자는 검정, 보조는 `text-muted-foreground`. `text-primary` 는 링크(파랑)에만 쓴다.
- 액션 보라 `#5c51d6` 는 면·테두리(`bg-primary`·`border-primary`)에 쓰고, 글자에는 hover 때만 나온다.
- 버튼은 `Button`·`BTN`·`BTN_PRIMARY`, 모달은 `ui/dialog`·`ConfirmDialog` — 테두리·hover 가 따라오고, 모달 **안 버튼**만 4px 모서리가 된다(모달 자체는 8px, 원칙 6).
- 대상 하나의 키=값은 `<dl className="detail-section">` + `dt`·`dd`.

### 8. 스위스 디자인 7원칙으로 검토한다 (2026-12-27)
그리드 · 비대칭 · 시각적 위계 · 여백 · 리듬과 대비 · 가독성 · 체계적 타이포그래피. 화면을 그린 뒤, 그리고 "원칙 지키는지 검토" 요청에 이 순서로 본다.
원칙별 PEP 기준·재는 법·전후 목업 만드는 법은 [`references/swiss-principles.md`](references/swiss-principles.md).

- **머리글은 값과 같은 쪽**(D-331) — 글자 왼쪽, 숫자 오른쪽(`cn(SHEET_TH, 'text-right')`), 묶음 머리글만 가운데.
- **왼쪽 끝선 하나** — 제목·탭·카드가 같은 x 에서 시작한다.
- **제목 > 카드 제목 > 본문** — 제목이 카드 제목보다 약하면 안 된다(D-332). 보라로 채운 것은 주 동작 하나.

## 절차

1. **영역 확인** — 새 화면이 어느 영역인지 정하고 위 원천 파일을 읽는다. 화면 명세는 `docs/screens/<slug>.md`(색인 `docs/SCREENS.md`).
2. **모양 고르기** — 보여 줄 것이 "여러 대상"이면 시트, "대상 × 항목 비교"면 매트릭스 시트, "대상 하나의 속성"이면 키=값 블록, "실행"이면 §12.6.1.
   카드 그리드가 떠오르면 시트로 바꿀 수 없는 이유를 먼저 적는다(대개 없다).
3. **글자 깎기** — 화면 글자를 전부 적고, 문장(~합니다/~됩니다)·용어 설명·보조 정보를 hover 로 옮긴다. 라벨은 1~2단어.
4. **비교 스크린샷** — Playwright 로 새 화면과 같은 영역 기존 화면을 나란히 찍어(`deviceScaleFactor: 2`) 행 높이·머리글·버튼·아이콘이 같은지 본다.
   다르게 간 곳이 있으면 사용자에게 먼저 말한다. 스크린샷은 정지 화면만 보여 주므로, 버튼 누르기·툴팁 훑기·토스트·진행 막대는 직접 조작해 원칙 4 를 확인한다.
5. **게이트** — `npm run lint`(SLOP_RE 포함) · `npx tsc --noEmit` · `npm run build` · `python3 scripts/ui/check_dialogs.py` · `python3 scripts/ui/check_sheets.py` · `python3 scripts/ui/check_page_pattern.py` · `python3 scripts/docs/check_docs_sync.py`.

## 자가 점검 (하나라도 예면 고친다)

- [ ] 대상마다 카드가 하나씩 있다 / 카드가 격자로 깔려 있다
- [ ] 마우스를 올리지 않아도 읽히는 설명 문장이 있다(오류·경고·빈 상태 제외)
- [ ] 버튼·라벨이 3단어 이상이거나 문장이다
- [ ] 정상 대상이 문제 대상과 같은 무게로 섞여 있다(문제 먼저·정상 접기 안 함)
- [ ] 같은 영역 공용 상수(`BTN`·`TH`·`TD`·`LEVEL_TEXT`)를 두고 클래스를 새로 적었다
- [ ] 행 높이·머리글 색이 옆 화면과 다르다
- [ ] 상태가 바뀌는데 공용 모션(원칙 4)을 안 썼다 / 화면에서 transition·keyframe 을 새로 적었다 / width·height 를 애니메이션한다 / 장식 효과(hover-lift·그라데이션·자석·마우스 조명)를 넣었다
- [ ] hover·클릭 뒤 무언가 손보다 늦게 따라온다(툴팁 지연 반복, 느린 전환, 드래그 지연)
- [ ] 24px 보다 작게 눌리는 대상이 있다 / 행의 식별자 글자만 눌린다 / 실행 버튼이 대상과 멀다 / 삭제가 저장 바로 옆이다(D-276)
- [ ] 링크가 아닌 글자에 `text-primary` 를 썼다 / 키=값을 `detail-section` 없이 그렸다(D-322)
- [ ] 머리글과 값의 정렬이 다르다(D-331) / 제목·탭·카드의 왼쪽 끝선이 다르다 / 보라로 채운 것이 둘 이상이다
- [ ] 각지거나 납작한 상자가 있다 / 화면에서 `shadow-*` 를 직접 적었다(D-312)
