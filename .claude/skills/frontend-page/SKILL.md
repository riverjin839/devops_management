---
name: frontend-page
description: 새 React 페이지(특히 클러스터 선택형 운영 페이지)를 추가할 때 사용. 표준 레이아웃(ClusterSidebar iconOnly + MacCard), api.ts/hooks 패턴, 라우팅·사이드바 메뉴 등록, lint/tsc/build 게이트까지 컨벤션대로 만든다.
---

# 새 프론트엔드 페이지

스택: React 18 + TS + Vite + Tailwind + shadcn/Radix + Zustand(클라 상태) + TanStack Query(서버 상태).
**ESLint max-warnings 0** — 경고 0 이어야 CI 통과.

**화면을 그리기 전에 `pep-ui-design` 스킬을 먼저 읽는다** — 모양·문구·표 규칙과 자가 점검표는 거기 있고, 이 스킬은 파일·라우팅·데이터 연결을 다룬다.

## 레이아웃 표준 (클러스터 선택형)
```
<div className="app-min-h-screen bg-background">
  <PageShell density="console" className="flex gap-3">
    <div className="sticky top-4 self-start">
      <ClusterSidebar clusters={clusters} selectedId={...} onSelect={...} iconOnly />
    </div>
    <div className="flex-1 min-w-0 space-y-4"> ...본문(MacCard)... </div>
  </PageShell>
```
- 본문 컨테이너는 `PageShell`(`console`｜`hub`｜`doc`, DESIGN_SYSTEM.md §12.12-5) — 루트에 `max-w-[NNNNpx]`·`mx-auto`·임의 패딩을 직접 주지 않는다.
- `ClusterSidebar` 는 **항상 `iconOnly`**(폭 56px 아이콘 레일). 다중 선택은 `multiSelect`+`selectedIds`+`onMultiSelectChange`.
- 기본 모양은 `DESIGN_SYSTEM.md` §12.0(D-311): 회색 바탕 · 흰 `MacCard` · 표는 `SHEET_TH`/`SHEET_TD`(`components/ui/sheet.ts`) · 격자 목록 머리글 `SHEET_HEAD` · 행 hover `hover:bg-row-hover`.
- 모서리·그림자는 자동이다(`DESIGN_SYSTEM.md` §12.17, D-312) — `shadow-*` 를 적지 않고, 카드 밖이나 여백 있는 카드 안의 표는 `overflow-x-auto` 로 감싼다.
- 섹션은 `MacCard`. 카드 제목을 본문에서 `<h2>` 로 중복 금지.
- 상태 표시는 `StatusBadge`/`StatusDot`(+ `statusToVariant`). 필터칩은 LakeServicesPage 의 FilterChip 패턴.
- 직접 카드 div 금지. 모서리는 카드 `rounded-lg`(MacCard 내장)·버튼 `rounded-xl`, 인라인 스타일 금지.
- 참고 스켈레톤: `pages/DailyCheckReview.tsx`, `pages/OpsCheckConsolePage.tsx`.

## 데이터 (api + hooks)
- `src/services/api.ts` 에 `export const xApi = { ... }` 추가. axios 인터셉터가 **camel↔snake 자동 변환**하므로
  프론트는 camelCase, 백엔드는 snake_case 그대로 둔다.
- `src/hooks/useX.ts` 에 TanStack Query 훅(`useQuery`/`useMutation`, `queryKey` 상수, `invalidateQueries`).
  진행률 폴링은 `refetchInterval`(완료 시 false 반환)로.
- 공유 타입은 `src/types/index.ts` 에.

## 라우팅·메뉴
- `src/App.tsx` 에 `<Route path="/x(/:id)" element={<XPage />} />`. 레거시 경로는 redirect 로 호환 유지.
- `src/components/layout/navConfig.ts`: `NAV_MAP` 에 라벨/아이콘, `GROUPS` 의 적절한 그룹
  `paths` 에 경로 추가 (`Sidebar.tsx` 는 이 값을 import 해서 렌더만 함 — 직접 수정 금지).
  메뉴 라벨은 `uiSettings.navLabels` 로 사용자 커스터마이즈 가능.

## 검증 (커밋 전 필수)
```
cd frontend && npm run lint && npx tsc --noEmit && npm run build
python3 ../scripts/ui/check_page_pattern.py && python3 ../scripts/ui/check_sheets.py && python3 ../scripts/ui/check_dialogs.py
python3 ../scripts/docs/check_docs_sync.py
```
