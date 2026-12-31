# 채팅 출력 개선 — 가이드 · 목업

대상: DEVOPS AI ASSISTANT(`/assistant`)와 떠 있는 챗봇(`AgentChat`). 목업: [`mockup.html`](mockup.html) (좌 현재 · 우 개선, 같은 답을 동시에 재생).
상태: 적용 순서 **1~3단계 적용**(`common/ChatMarkdown` · `hooks/useSmoothText` · `hooks/useChatScroll`). 4단계(답 형식 규칙)는 적용 전. 아래 「현재 원인」은 적용 전 기준.

## 현재 원인 (코드 확인)

| 원인 | 위치 |
|---|---|
| `prose` 클래스를 쓰지만 `@tailwindcss/typography` 가 없다(`plugins: []`) → 제목·목록·표·코드가 구분 없이 붙는다 | `frontend/tailwind.config.js`, `AssistantChat.tsx`, `AgentChat.tsx`, `SkillFeedbackList.tsx`, `llm-ops/Markdown.tsx` |
| 생성 중엔 원문(`**`·`\|`)을 그대로 보이고 끝나면 마크다운으로 통째 교체 | `AssistantChat.tsx`, `AgentChat.tsx` |
| 메시지가 바뀔 때마다 `scrollIntoView` — 위를 읽는 중에도 끌려 내려간다 | 두 파일의 `endRef` 효과 |
| 조각이 올 때마다 그대로 `setState` — 글자가 덩어리로 튄다 | `streamChat` 의 `onDelta` |
| 답 형식 지시가 없어 모델·질문마다 모양이 다르다 | `services/assistant/context.py` `READ_ONLY_RULE` |

## 가이드

### 1. 렌더

1. 마크다운 렌더는 공용 컴포넌트 하나(`ChatMarkdown`)로 — 네 곳이 같이 쓴다. 표는 `SHEET_TH`·`SHEET_TD`, 코드는 언어·복사 머리 줄.
2. 생성 중에도 마크다운으로 그린다. `marked.lexer`(이미 의존성)로 블록을 나눠 블록별 `memo` — 끝난 블록은 다시 그리지 않는다.
3. 마지막 블록의 덜 닫힌 기호는 `remend` 로 닫는다.
4. 생성 중인 코드 블록의 복사는 끈다.

`streamdown`(2.8)은 2·3을 묶어 주지만 의존성이 많고 자체 Tailwind 클래스를 들고 온다. 이 저장소(Tailwind 3 · 시트 상수)에는
`remend` + 자체 컴포넌트가 작다 — 권고. `streamdown` 의 Tailwind 3 동작은 시험하지 않았다.

### 2. 흐름

- 받은 글자는 버퍼에 두고 `requestAnimationFrame` 마다 밀린 양에 비례해 내보낸다(대략 0.2초 안에 따라잡음).
- 보낸 질문을 화면 상단에 고정하고 답은 아래로 자란다. 자동으로 따라 내려가지 않고, 넘치면 「↓ 최신」.
- 조사 중은 한 줄(`조사 중 · 도구`), 끝나면 「조사 N단계 · 시간」 접힘. 표는 누를 때만.
- 중지·실패·건너뜀 표시는 지금 동작 유지.

### 3. 모양

- 질문은 우측 말풍선, 답은 말풍선 없이 전체 폭(최대 720px), 줄 간격 1.7, 한글 `word-break: keep-all`.
- 답 아래 동작 버튼은 항상 보인다(hover 전용 금지).

### 4. 답 형식 (프롬프트)

읽기 전용 규칙 옆에 출력 규칙을 붙인다. 운영자가 화면에서 고칠 수 있게 설정값으로 둔다(UI-First).

- 첫 문장은 결론. 인사·질문 반복 없음.
- 대상이 셋 이상이고 속성이 둘 이상이면 표.
- 명령은 언어 표시한 코드 블록.
- 제목은 긴 답에만 `###` 한 단계, 이모지 없음.

## 적용 순서 제안

| 단계 | 내용 | 효과 |
|---|---|---|
| 1 | `ChatMarkdown` 스타일 | 가장 큼 — 새 의존성 없음 |
| 2 | 생성 중 서식 + `remend` | 끝날 때 화면 교체 제거 |
| 3 | 스크롤 · 출력 속도 · 조사 한 줄 | 흔들림 제거 |
| 4 | 출력 형식 규칙 | 답 모양 통일 |

## 참고

커뮤니티 관행이며 단일 표준은 없다.

- [Streamdown](https://context7.com/vercel/streamdown) — 블록 분리·미완성 구문 처리
- [AI SDK — 마크다운 메모이제이션](https://ai-sdk.dev/cookbook/next/markdown-chatbot-with-memoization.md)
- [Smashing Magazine — 스트리밍 화면 안정화](https://smashingmagazine.com/2026/05/designing-stable-interfaces-streaming-content/)
