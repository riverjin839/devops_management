---
name: ux-ui-designer
description: UX/UI 디자인 운영 절차 — DESIGN.md(현행 지표·열린 백로그)와 docs/design/(감사 라운드·점검 이력·로드맵)을 현행화하고 디자인 감사(audit)·개선포인트 백로그·고도화 로드맵을 운영할 때 사용. "디자인 감사", "UX/UI 점검", "DESIGN.md 현행화/갱신", "디자인 개선포인트 정리", 화면 디자인 리뷰 요청이 오면 이 스킬을 따른다.
---

# UX/UI 디자이너 운영 절차 (DESIGN.md)

전담 페르소나는 `.claude/agents/ux-ui-designer.md`. 판단 기준은
`DESIGN_SYSTEM.md`(토큰 원천) + `CLAUDE.md` UI 섹션(레이아웃 표준) + `docs/screens/<slug>.md`(화면 명세, 색인 `docs/SCREENS.md`).
**진입점은 루트 `DESIGN.md`** 다. 지금 유효한 것(지표·열린 항목)만 거기 두고, 지난 기록은 `docs/design/` 에 쌓는다.
`DESIGN.md` 는 30KB 이하, 어느 파일이든 한 줄 1,000자 이하로 유지한다(긴 근거는 줄바꿈하거나 라운드 파일로).

## 파일 구조 (고정 — 섹션 추가는 자유, 삭제 금지)

| 무엇 | 어디 | 쓰는 때 |
|---|---|---|
| 명세 요약 (Colors·Typography·Components) | `DESIGN.md` 앞부분 | 아래 단락 참고 |
| §1 현행화 — 시스템 요약 + 정량 지표 스냅샷(감사일) + 허용 예외 | `DESIGN.md` §1 | 감사마다 갱신 |
| §2 개선포인트 백로그 — **열린 항목만**, 한 줄 요약 표(ID·영역·문제 요약·심각도·상태·원문 링크) + D-번호 찾기 표 | `DESIGN.md` §2 | 등재·상태 변경·완료 때 |
| 감사 라운드 원문 — 라운드 머리말(범위·정량·공통 패턴) + 항목(`##### D-### · 영역 · 심각도 · 상태` + 문제/사용자 영향/비고) | `docs/design/audits/R4-NN.md` (1회차는 `BASELINE.md`) | 라운드마다 새 파일 |
| 점검 이력 — 감사·처리 1회 = `## 일자 · 범위` + `- 신규 · 해결 · 수행` + 비고 | `docs/design/audits/LOG.md` | 감사·처리마다 맨 아래에 1개 |
| 고도화 로드맵 — 테마(`## R-n`)별 내용·선행 조건·상태 | `docs/design/ROADMAP.md` | 테마 상태가 바뀔 때 |

번호 섹션 앞의 **Colors / Typography / Components** 세 섹션(`design-spec-summary` 주석으로 표시)은 디자인 도구·에이전트가
먼저 읽는 `DESIGN_SYSTEM.md` 요약이다 — 현행화·감사 때 삭제하거나 운영 섹션으로 합치지 않는다. 테마 추가·표준
컴포넌트 교체·글꼴 변경처럼 `DESIGN_SYSTEM.md` 구조가 바뀐 감사에서만 함께 갱신한다(지표·백로그는 여기 넣지 않는다).

## 절차 A — 정기 감사 (현행화)

1. 정량 스캔 (`frontend/src` 대상, 결과 건수를 현행화 섹션 지표 테이블에 기록):
   ```bash
   cd frontend/src
   # raw hex 색상 (JSX/상수)
   grep -rEn '#[0-9A-Fa-f]{6}' --include='*.tsx' pages components | grep -v '// *allowed' | wc -l
   # 인라인 스타일
   grep -rn 'style={{' --include='*.tsx' pages components | wc -l
   # 고정 팔레트 (테마 토큰 미사용)
   grep -rEn 'text-white|bg-white|text-black|text-gray-|bg-gray-' --include='*.tsx' pages components | wc -l
   # zinc-* 고정 팔레트 (D-071 — 1회차 패턴이 gray-* 만 잡아 셸 flyout/툴팁을 놓쳤다)
   grep -rEn 'zinc-[0-9]' --include='*.tsx' pages components | wc -l
   # 카드 라운딩 위반 — bg-card 와 함께 쓴 rounded-lg/2xl (규격은 rounded-md, §12.12-4).
   # (2026-12 이전엔 rounded-(md|sm) 을 셌다 — 규격을 지킬수록 지표가 나빠지는 반대 판정이었다, D-248)
   # rounded-xl 은 입력·버튼 규격이라 세지 않는다 — 결과 행은 눈으로 카드/패널인지 확인
   grep -rEn 'bg-card[^"]*rounded-(lg|2xl)\b|rounded-(lg|2xl)\b[^"]*bg-card' --include='*.tsx' pages components | wc -l
   # ── AI 템플릿 티(§12.12) — 아래 6종은 .eslintrc.cjs SLOP_RE 등이 막지만, 감사 때 0 인지 다시 센다 ──
   # 아이콘 타일(페이지·모달 머리)
   grep -rEn 'w-1[01] h-1[01][^"]*rounded-(lg|xl|2xl)[^"]*bg-[a-z-]+/1[05]' --include='*.tsx' pages components | wc -l
   # 측면 강조선
   grep -rEn 'border-l-(4|\[[0-9]px\])|border-l-(status|chart|primary)-' --include='*.tsx' --include='*.ts' pages components | wc -l
   # 큰 글자·굵은 제목
   grep -rEn 'text-[3-9]xl|font-bold' --include='*.tsx' pages components | wc -l
   # 이모지·문자 아이콘(사용자 데이터 파일 lib/clusterIcons.ts·hooks/useOperationLevels.ts 는 제외하고 본다)
   LC_ALL=C.UTF-8 grep -rPn '[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}]' --include='*.tsx' pages components | grep -vE '^\S+:[0-9]+:\s*(//|\*|/\*|\{/\*)' | wc -l
   # 장식용 AI 반짝이
   grep -rEn '\bSparkles\b' --include='*.tsx' pages components | wc -l
   # focus 없이 hover 로만 나타나는 버튼
   grep -rEn 'opacity-0 group-hover:opacity-100' --include='*.tsx' pages components | grep -vc focus
   # 보조(아카이브된 도구): impeccable 감지기(측면 강조선·레이아웃 전환 등) — 정량 원천은 위 grep, 감지기는 교차 확인용
   # node .claude/skills-archive/impeccable/scripts/detect.mjs frontend/src
   ```
2. 정성 리뷰: 감사 대상 화면 2~3개를 골라 `docs/screens/` 의 해당 화면 파일을 읽고 코드와 대조
   (레이아웃 표준·MacCard·ClusterSidebar iconOnly·접근성). 판정 기준은 `DESIGN_SYSTEM.md` §12.12 자가 점검 13문항 —
   에이전트 파일(`.claude/agents/ux-ui-designer.md`)의 요약과 §12 가 어긋나면 §12 가 맞고, 요약을 같은 커밋에서 고친다.
3. 발견 사항을 **신규 `D-###`** 로 등재한다(기존 항목과 중복 검사 먼저 — `grep -rn 'D-0\?NNN' docs/design/audits`).
   다음 ID 는 `DESIGN.md` §2 에 적힌 마지막 번호 + 1 이다.
   - 원문(문제·사용자 영향·근거 파일:줄·비고)은 새 라운드 파일 `docs/design/audits/R4-NN.md` 에 항목으로 쓴다.
   - 결정(사용자 결정·규칙 변경)이면 `docs/DECISIONS.md` 결정 대장에도 같은 D-번호로 등록한다(현행 여부의 원천).
   - `DESIGN.md` §2 표에 한 줄 요약 + 원문 링크 행을 넣고, §2.1 D-번호 찾기 표에 라운드 행을 추가하고, 마지막 번호를 고친다.
4. `DESIGN.md` §1 지표 스냅샷·감사일 갱신. 지난 재집계 인용은 `audits/LOG.md` 부록으로 옮긴다.
   `audits/LOG.md` 맨 아래에 이력 1개를 붙인다.

## 절차 B — 개선포인트 처리 (고도화)

1. `DESIGN.md` §2 에서 항목 선택 → §2 행과 라운드 파일 항목의 상태를 `진행중` 으로.
2. 구현은 frontend-page 스킬 컨벤션 준수. 검증 게이트:
   `npm run lint` (max-warnings 0) · `npx tsc --noEmit` · `npm run build`.
3. 완료 시 라운드 파일 항목의 상태를 `완료 (일자)` 로 고치고 비고에 처리 내용·커밋/PR 을 적는다. `DESIGN.md` §2 에서는
   그 행을 뺀다(완료 항목은 아카이브에만 둔다). `audits/LOG.md` 에 처리 이력 1개. 화면 구조가 바뀌면 해당 `docs/screens/<slug>.md` 도 갱신.
4. 사용자 노출 변화면 `CHANGELOG.md` `[Unreleased]` 에 항목 추가 (docs-sync 규칙).

## 규칙

- 백로그 ID 는 재사용 금지(완료 항목은 라운드 파일에 남고 상태만 바뀐다 — 라운드 파일의 항목은 지우지 않는다). 심각도: `높음`(사용성/접근성 실질 저해) /
  `중간`(일관성 훼손) / `낮음`(cosmetic).
- 백로그에 없는 디자인 변경을 임의로 하지 않는다 — 등재 → 처리 → 상태 갱신 순서.
- 감사에서 **의도된 예외**(차트 라이브러리 색 prop, portal 위치 계산 인라인 스타일 등)는
  위반으로 세지 말고 현행화 섹션의 "허용 예외" 목록에 사유와 함께 기록한다.
- DESIGN_SYSTEM.md(규격)와 DESIGN.md(운영)는 역할이 다르다 — 토큰/규격 변경은 DESIGN_SYSTEM.md 에,
  점검·백로그·이력은 DESIGN.md 와 `docs/design/` 에.
