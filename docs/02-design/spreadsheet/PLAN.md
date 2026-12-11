# 시트(Excel 호환 문서) — 계획 초안

> 상태: **계획·목업 단계 (구현 전, 결정 대기)** · 작성 2026-12-11
> 목업: `mockup.html` (스크린샷 `mockup-a-list.png` · `mockup-b-editor.png` · `mockup-c-import.png`)

## 1. 목표

- PEP 안에서 **Excel 과 같은 모양·같은 조작**으로 표 문서를 만들고 고친다.
- **xlsx 왕복 호환** — Excel 에서 만든 파일을 가져와 고치고, 다시 xlsx 로 내보내 Excel 에서 열었을 때 값·수식·서식이 그대로.
- PEP 가 표현하지 못하는 것(차트·매크로 등)은 **버리지 않고 원본 보관 → 내보낼 때 복원**, 가져올 때 호환 보고서로 알린다.
- 기존 문서 체계(지식·문서 그룹, 테넌트 공유, 백업, 감사 로그, AI 검색)에 그대로 들어간다.

## 2. 화면 (목업)

| 화면 | 경로 | 구성 |
|---|---|---|
| A. 시트 목록 | `/sheets` | 시트형 표(행 = 문서): 제목·시트 수·셀 수·호환 경고·출처(PEP/xlsx)·수정자·수정일·내보내기. 위 한 줄 필터(검색·내 문서·호환 경고) |
| B. 시트 편집 | `/sheets/:id` | Excel 배치 그대로: 도구 모음(실행 취소·글꼴·굵게·색·테두리·정렬·병합·표시 형식·필터·틀 고정·Σ) → 이름 상자 + `fx` 수식 입력줄 → 격자(열 A·B·C / 행 1·2·3) → 시트 탭 + 상태 표시줄(평균·개수·합계·확대) |
| C. 가져오기 | 목록·편집기의 「가져오기」 | 좌 제어(파일·대상·수식 처리·공유) / 우 **실행 로그(로그 보기: 상세·요약·끔)** + 호환 보고서 시트 — §12.6.1 로그 중심 패턴 |

- 메뉴: 사이드바 「지식·문서」 그룹에 `/sheets` 추가. `/documents` 표에도 종류 「시트」로 함께 노출(2단계).
- 편집기 화면은 Excel 과의 **일치가 우선**이라 PEP 조합 규칙 중 일부를 예외로 둔다(§7).

## 3. Excel 과 맞출 기능 범위

### 1단계 — 일상 편집 + xlsx 왕복 (MVP)
- **셀**: 값(문자·숫자·날짜·불리언), 수식(상대/절대 참조 `$A$1`, 시트 간 참조 `요약!B3`, 범위), 오류값(`#DIV/0!`·`#REF!`·`#NAME?` 등 Excel 과 같은 표기)
- **함수**: 자주 쓰는 ~150개(SUM·AVERAGE·COUNT(IF/IFS)·SUMIF(S)·IF·IFS·IFERROR·VLOOKUP·HLOOKUP·XLOOKUP·INDEX·MATCH·ROUND·TEXT·DATE·TODAY·LEFT/RIGHT/MID·CONCAT·TEXTJOIN 등). 미지원 함수는 Excel 이 저장해 둔 마지막 값 표시 + `#NAME?` 대신 회색 표시·hover 사유
- **서식**: 글꼴·크기·굵게/기울임/밑줄/취소선·글자 색·채우기·테두리(선 종류 포함)·가로/세로 맞춤·줄 바꿈·들여쓰기, **표시 형식**(일반·숫자·통화·회계·백분율·날짜·시간·사용자 지정 `#,##0.00` 등 Excel 형식 문자열 그대로)
- **구조**: 여러 시트(추가·이름 변경·순서·삭제·숨기기), 행/열 삽입·삭제·숨기기, 열 너비·행 높이(더블클릭 자동 맞춤), 병합, 틀 고정, 자동 필터·정렬
- **조작(단축키 Excel 동일)**: 방향키·Ctrl+방향키·Shift 선택·Ctrl+A·F2 편집·Enter/Tab 이동·Esc 취소·Ctrl+Z/Y·Ctrl+B/I/U·Ctrl+1 셀 서식·Ctrl+;(오늘)·Alt+= 자동 합계·Delete·채우기 핸들 드래그(연속값·수식 복제)·우클릭 메뉴
- **클립보드**: Excel ↔ PEP 복사·붙여넣기 시 **서식 유지**(text/html + TSV 둘 다 읽고 쓴다), 값만 붙여넣기
- **상태 표시줄**: 선택 범위 평균·개수·합계
- **xlsx 가져오기/내보내기**, CSV 가져오기/내보내기

### 2단계 — 업무용 확장
- 조건부 서식(셀 값·색조·데이터 막대), 데이터 유효성(목록 드롭다운), 메모, 찾기/바꾸기(Ctrl+F/H), 이름 정의, 인쇄 영역·PDF
- 버전 비교(셀 단위 diff), 셀 범위 링크 공유(`/sheets/:id?sheet=요약&range=A1:F20`)
- PEP 데이터 연결: 「노드·클러스터 목록을 시트로 내보내기」, 시트 셀에서 PromQL 값 참조(읽기 전용 함수 `=PEP.PROM(...)` 등) — 별도 설계

### 3단계 — 협업·시각화
- 동시 편집(Yjs CRDT — CLAUDE.md 참고 프로젝트 AFFiNE 방식), 다른 사람 커서·선택 표시
- 차트(막대·선·원 — 보관 중인 원본 차트 표시부터), 피벗(검토)

### 안 하는 것
- **VBA 매크로 실행** — 보관·복원만(보안). xlsm 은 가져오되 매크로는 실행 안 함 표시
- 외부 통합 문서 링크, Power Query, 데이터 모델

## 4. 기술 구성 (권장안)

```
[브라우저]                                   [백엔드]
 SheetGrid (직접 구현, 가상 스크롤 DOM)         routers/spreadsheets.py
   ├─ 수식 엔진: fast-formula-parser(MIT)       services/spreadsheet/
   │    + 의존 그래프(재계산 범위 최소화)          ├─ xlsx_import.py  (openpyxl — 이미 의존성)
   ├─ 표시 형식: SSF(Excel 형식 문자열 렌더)       ├─ xlsx_export.py  (openpyxl, 수식 + 계산값 함께 기록)
   └─ 클립보드: text/html ↔ 셀 서식 변환           ├─ compat.py       (호환 보고서·원본 파트 보관)
                                                └─ model.py        (셀 JSON 스키마·검증)
```

**왜 이렇게 나눴나**
- **xlsx 읽기/쓰기를 백엔드(openpyxl)** 에 둔다 — 이미 설치돼 있고(폐쇄망 추가 반입 없음), 큰 파일을 서버에서 검증·크기 제한하고, 실행 로그를 SSE 로 흘리기 쉽고, 원본 파트(차트·VBA) 보관도 서버가 맡는다.
- **수식 계산은 브라우저**에서 한다 — 입력 즉시 재계산이 Excel 조작감의 핵심. 내보낼 때는 브라우저가 계산한 값을 함께 보내 xlsx 의 캐시 값으로 넣는다(Excel 이 열자마자 값이 보이도록).
- **격자는 직접 구현** — 오픈소스 스프레드시트 위젯은 자체 CSS/캔버스를 가져와 PEP 토큰·테마 17종과 충돌한다. 가상 스크롤(보이는 행·열만 렌더)로 10만 행까지.

**라이브러리 검토 (결정 필요 — §8 Q1)**

| 후보 | 라이선스 | 판단 |
|---|---|---|
| 직접 구현 격자 + fast-formula-parser + SSF | MIT / Apache-2.0 | **권장.** 토큰·테마 준수, 번들 작음. 대신 구현량 큼(1단계 약 4~6주) |
| Univer | Apache-2.0 | Excel 동등 기능 가장 많음(협업·조건부 서식 포함). 번들 크고 자체 디자인 시스템 — PEP 테마 입히기 어려움 |
| Fortune-sheet | MIT | React, 기능 충분. 캔버스 렌더·자체 CSS, 유지보수 활발도 낮음 |
| HyperFormula(수식) | GPLv3 / 상용 | 수식 호환성 최고지만 **GPL** — 사내 배포 정책 확인 필요, 기본 제외 |
| Handsontable | 비상업 무료 / 상용 | 라이선스 때문에 제외 |
| SheetJS CE(브라우저 xlsx) | Apache-2.0 | npm 판이 오래됨(최신은 자체 CDN — 폐쇄망 반입 번거로움). 서식 쓰기 제한 → 백엔드 openpyxl 로 대체 |

## 5. 데이터 모델 (초안)

| 테이블 | 핵심 컬럼 | 비고 |
|---|---|---|
| `sheet_docs` | id, title, tenant_id(NULL=전체), owner, source(pep/xlsx), version, compat_warnings, created/updated | 업무·지식 5개 테이블과 같은 `tenant_scope` 공유 판정 |
| `sheet_tabs` | id, doc_id, name, order, hidden, `cells` JSONB(희소: `{"E12":{"v":3904,"f":"SUM(E3:E11)","s":7}}`), `styles` JSONB(스타일 표 — 셀은 번호만), col_widths, row_heights, merges, freeze, filter, cond_formats | 셀을 행 단위 테이블로 쪼개지 않는다 — 문서 단위 저장이 Excel 의미와 맞고 백업이 단순 |
| `sheet_versions` | doc_id, version, snapshot JSONB(gzip), author, created_at | 저장마다 스냅샷 → 「버전」에서 되돌리기. `LOG_TABLES` 아님(문서 본문), 보관 개수는 AppSetting |
| `sheet_original_parts` | doc_id, part_path, content bytea | 차트·VBA 등 PEP 미지원 원본 파트 — 내보낼 때 다시 끼워 넣음. 백업 기본 제외(용량) |
| `sheet_runs` | 가져오기/내보내기 실행 1회 = 1행, steps·log_lines | 로그성(`LOG_TABLES`, 90일) |

- 저장: 편집기는 변경분(patch: 셀 범위 + 서식)을 모아 1~2초 디바운스 저장, `version` 낙관적 잠금 — 다른 사람이 먼저 저장하면 409 → 「새 버전 있음」 표시. (동시 편집은 3단계)
- 크기 상한(AppSetting `sheets.limits`): 파일 20MB, 시트당 셀 100만, 문서당 시트 50 — UI-First 원칙대로 화면에서 조정.
- 마이그레이션 `_safe_*` 헬퍼, 백업 per-table 패턴, `SENSITIVE_COLUMNS` 해당 없음.

## 6. API (초안)

| 메서드 | 경로 | 내용 |
|---|---|---|
| GET/POST | `/sheets` | 목록(검색·필터)·새 문서 |
| GET/PATCH/DELETE | `/sheets/{id}` | 문서 전체 / 제목·공유 / 삭제(operator 이상) |
| PATCH | `/sheets/{id}/tabs/{tab_id}/cells` | 변경분 저장(base_version 필수) |
| POST/PATCH/DELETE | `/sheets/{id}/tabs…` | 시트 추가·이름·순서·삭제 |
| POST | `/sheets/import` (SSE) | xlsx/csv 업로드 → 단계 로그 스트림 + 호환 보고서. `dry_run=true` = 미리보기 |
| POST | `/sheets/{id}/export` (SSE→파일) | xlsx/csv 생성 로그 후 다운로드 |
| GET/POST | `/sheets/{id}/versions[/{v}/restore]` | 버전 목록·되돌리기 |

- 「실행」 성격(가져오기·내보내기·되돌리기)은 전부 `RunLogPanel` + `useLogPref`(로그 보기 옵션)로 실시간 로그. 노드·클러스터로 나가는 명령이 없어 `command_trace` 기록 대상은 아니다.
- 감사 로그: 생성·삭제·가져오기·내보내기·되돌리기.

## 7. 디자인 규칙과의 충돌 정리 (확인 필요)

| PEP 규칙 | 시트 편집기에서 | 처리안 |
|---|---|---|
| 토큰만, raw hex 금지 | 셀 글자색·채우기는 **사용자 데이터**(xlsx 의 색) | 앱 크롬(도구 모음·머리글·선택 테두리)은 토큰, 셀 서식 색만 데이터로 렌더 — 다크 테마에선 "자동" 색만 반전 |
| 인라인 스타일 금지 | 셀마다 다른 서식 | 스타일 표 → 문서 로드 시 `.xs-<n>` 클래스 `<style>` 1개 생성(셀은 className 만). 열 너비·가상 스크롤 위치만 CSS 변수 |
| 설명은 hover, 핵심 단어만 | Excel 도 아이콘 + 툴팁 | 그대로 일치 — 도구 모음은 아이콘 전용 + `title`/`aria-label`(단축키 포함) |
| 이모지·문자 아이콘 금지 | 목업의 ↶·Σ 등은 자리 표시 | 구현은 lucide 아이콘 |
| 카드 말고 시트 | 그 자체가 시트 | 해당 없음 |
| 테마 17종 | 격자선·머리글 | 머리글 `bg-secondary`, 격자선 `border` 토큰, 선택 `primary`. 셀 기본 바탕은 「Excel 처럼 항상 흰색」 vs 「테마 따라감」 — §8 Q3 |
| 각진 모서리 | 격자는 원래 각짐 | 해당 없음 |

## 8. 결정이 필요한 것

1. **구현 방식** — (권장) 격자 직접 구현 + MIT 수식 엔진 / Univer 도입(빠르지만 테마 일치 포기) / 기타
2. **1단계 범위** — 위 §3 1단계로 충분한지, 조건부 서식·데이터 유효성을 1단계로 당길지
3. **다크·유화 테마에서 셀 바탕** — Excel 처럼 항상 흰 종이 / 테마 따라감(사용자 지정 색은 그대로)
4. **위치** — 새 화면 `/sheets` 단독 / 기존 `/documents` 문서 관리에 「시트」 종류로 통합 (목업은 단독 + 2단계에 문서 관리 표에 함께 노출)
5. **동시 편집 필요 시점** — 1단계는 「한 사람 저장 + 충돌 알림」으로 충분한지

## 9. 일정 (1단계 기준, 대략)

| 주차 | 내용 |
|---|---|
| 1 | 모델·마이그레이션·CRUD API·백업 등록, 목록 화면 |
| 2 | 격자(가상 스크롤·선택·편집·키보드·시트 탭·상태 표시줄) |
| 3 | 수식 엔진 연결·의존 그래프·표시 형식·서식 도구 모음 |
| 4 | xlsx 가져오기/내보내기(openpyxl)·호환 보고서·원본 파트 보관·실행 로그 |
| 5 | 클립보드(Excel ↔ PEP 서식 유지)·채우기 핸들·필터/정렬·틀 고정·병합 |
| 6 | 호환 테스트(샘플 xlsx 왕복 골든 테스트)·문서 동기화(SCREENS·CODE_MAP·CHANGELOG)·게이트 |

**호환 검증 방법**: 실제 운영 xlsx 샘플 10여 개를 `backend/tests/fixtures/sheets/` 에 두고 가져오기 → 내보내기 → openpyxl 로 다시 읽어 값·수식·서식·병합·열 너비를 비교하는 왕복 테스트. 수식 엔진은 Excel 계산값(파일의 캐시 값)과 비교.
