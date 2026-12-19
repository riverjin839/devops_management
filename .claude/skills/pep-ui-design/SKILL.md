---
name: pep-ui-design
description: PEP 화면(새 페이지·탭·목업·화면 재구성)을 그리기 전에 반드시 쓰는 디자인 원칙 스킬 — 카드 대신 엑셀 시트형 표, 핵심 단어와 버튼만(용어·설명은 hover), 같은 영역 기존 화면 패턴 재사용. "화면 만들어줘", "목업", "UI 구성", "디자인 맞춰줘", "카드 말고 표로", "심플하게", "AI 스럽지 않게" 요청뿐 아니라 "디자인 개선", "화면 다듬기", "UI 점검", "디자인 리뷰", "보기 좋게", "UX 개선", "레이아웃 정리", "폴리시(polish)"처럼 대상이 모호한 화면·디자인 요청에서도 PEP 디자인 작업의 유일한 진입점으로 이 스킬을 먼저 읽는다(감사·DESIGN.md 운영은 이후 ux-ui-designer). 코드를 쓰기 전에 읽는다.
---

# PEP UI 디자인 — 시트 우선 · 핵심 단어만 · 영역 패턴 먼저

이 스킬은 **사용자 결정(2026-12-09)** 세 가지를 화면 작업 절차로 묶은 것이다. 불변 규칙의 원천은
`DESIGN_SYSTEM.md` §12(특히 §12.12 조합 규칙 · §12.12.1 설명은 hover · §12.12.3 영역 패턴 · §12.12.4 시트 우선)이고,
이 문서는 "그리기 전에 무엇을 확인하고 어떤 모양을 고르나"를 다룬다.

## 원칙 3가지

### 1. 카드 말고 시트 (엑셀처럼)
여러 대상(클러스터·노드·서비스·검사·이력…)을 보여 주면 **행 = 대상, 열 = 속성인 표**로 그린다.

- **금지**: 대상 하나당 카드 1장(카드 그리드·카드 목록), 카드 안 카드, 대상별 진행 막대·큰 숫자 타일, Day/상태별 칸반 열에 카드 쌓기.
- **허용되는 카드**: 화면 영역을 나누는 틀(`MacCard`) — 한 영역에 1장, 그 안은 시트. 상세 화면의 "키 = 값" 정보 블록.
- **시트 규격**(Manager 화면 기준 — Manager 영역은 `components/manager/shared.ts` 의 `SHEET_TH`·`SHEET_TD` 를 import):
  ```ts
  const TH = 'whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground';
  const TD = 'border-b border-border px-3 py-1.5 align-middle';
  // <table className="w-full border-collapse text-sm"> · 행 hover:bg-secondary/40 · 숫자 열 tabular-nums text-right
  ```
- **D-263(2026-12-19)**: 상태 열·상태 원을 두지 않는다 — 첫 열은 식별자(링크 색 `text-primary`), 이상 값만 상태색 글자. 머리글·라벨은 `font-semibold text-foreground`, 모서리는 둥근 기본(버튼·입력 6px, 섹션 8px).
  (기존 화면의 `LevelIcon` 첫 열은 전환 전 코드다 — 새 화면에 따라 그리지 않는다.)
- 머리글은 길면 `sticky top-0`, 열이 많으면 가로 스크롤(`overflow-x-auto`) — 줄바꿈으로 행을 키우지 않는다.
- 정렬·필터가 필요하면 머리글 클릭 정렬 + 시트 위 한 줄 필터(검색·상태 토글). 별도 필터 패널 금지.
- 비교가 목적이면 **매트릭스 시트**(행 = 대상, 열 = 항목, 칸 = 상태, 정상은 회색·상태색은 이상에만, 사유는 칸 hover) — `components/manager/ManagerClusterSheet.tsx`(칸 = 상태 + 짧은 사유).
  단계·항목 수가 적으면 칸에 `n/m` 을 쓰는 표형 매트릭스 — `components/manager/lifecycle/LifecycleTab.tsx`.
- 진행률은 막대 대신 `n/m` 숫자 열. 막대는 한 화면의 주 진행(실행 중 1개)에만.

### 2. 핵심 단어와 버튼만 (휴대폰 앱처럼)
- 라벨·머리글·탭·버튼 = **명사 1~2단어 또는 동사 1개**. 문장형 라벨·버튼 금지.
- 용어 설명·판정 기준·단계 의미·"무엇/어떻게" 문장은 **전부 hover** — **머리글·라벨·제목 자체의 hover**(`title`/`Tooltip`, D-263 — ⓘ 아이콘 금지) 또는 값 자체 `Tooltip`.
  행마다 같은 설명이 반복되면 머리글 hover 하나로 모은다.
- 보조 정보(담당·시작일·출처·설명)는 열로 만들 가치가 없으면 행 hover(`title`/`Tooltip`)나 상세로 내린다.
- 같은 뜻 중복 표시 금지(아이콘 + 같은 뜻 글자, 배지 + 같은 숫자 문장).
- **숨기지 않는 것**: 값·상태·결과, 오류·검증 실패(한 줄), 위험 경고, 빈 상태(`EmptyState`), 실행 로그.

### 3. 영역 패턴 먼저
- 그리기 전에 **같은 영역 기존 화면 2~3개**를 읽고 공용 컴포넌트·상수를 찾는다(`DESIGN_SYSTEM.md` §12.12.3 표).
  - DevOps Manager: `components/manager/{shared.ts(BTN·BTN_PRIMARY·SHEET_TH·SHEET_TD·LEVEL_RANK),badges.tsx(LevelIcon·AlarmBadge),ManagerLines.tsx(OkFold)}` — 문제 먼저 정렬, 정상은 「정상 N개」로 접기.
  - 클러스터 화면 실행형: §12.6.1 로그 중심 패턴(`components/k8s-inspector/NodeInspectorView.tsx`).
- 같은 클래스를 새로 적지 않는다 — 상수가 있으면 import, 없으면 영역 `shared.ts` 에 올린다.

## 절차

1. **영역 확인** — 새 화면이 어느 영역인지 정하고 위 원천 파일을 읽는다. `docs/SCREENS.md` 는 해당 섹션만 grep 으로.
2. **모양 고르기** — 보여 줄 것이 "여러 대상"이면 시트, "대상 × 항목 비교"면 매트릭스 시트, "대상 하나의 속성"이면 키=값 블록, "실행"이면 §12.6.1.
   카드 그리드가 떠오르면 시트로 바꿀 수 없는 이유를 먼저 적는다(대개 없다).
3. **글자 깎기** — 화면 글자를 전부 적고, 문장(~합니다/~됩니다)·용어 설명·보조 정보를 hover 로 옮긴다. 라벨은 1~2단어.
4. **비교 스크린샷** — Playwright 로 새 화면과 같은 영역 기존 화면을 나란히 찍어(`deviceScaleFactor: 2`) 행 높이·머리글·버튼·아이콘이 같은지 본다.
   다르게 간 곳이 있으면 사용자에게 먼저 말한다.
5. **게이트** — `npm run lint`(SLOP_RE 포함) · `npx tsc --noEmit` · `npm run build` · `python3 scripts/ui/check_dialogs.py` · `python3 scripts/docs/check_docs_sync.py`.

## 자가 점검 (하나라도 예면 고친다)

- [ ] 대상마다 카드가 하나씩 있다 / 카드가 격자로 깔려 있다
- [ ] 마우스를 올리지 않아도 읽히는 설명 문장이 있다(오류·경고·빈 상태 제외)
- [ ] 버튼·라벨이 3단어 이상이거나 문장이다
- [ ] 정상 대상이 문제 대상과 같은 무게로 섞여 있다(문제 먼저·정상 접기 안 함)
- [ ] 같은 영역 공용 상수(`BTN`·`TH`·`TD`·`LevelIcon`)를 두고 클래스를 새로 적었다
- [ ] 행 높이·머리글 색이 옆 화면과 다르다
