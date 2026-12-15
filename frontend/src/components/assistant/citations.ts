// DEVOPS AI ASSISTANT 답 근거 — 서버 `services/assistant/runner.py` 의 CITABLE·gaps·sanitize_citations 와 같은 규칙.
import type { AssistantStep } from '@/types';

// 근거로 인용할 수 있는 걸음 — 서버 `runner.CITABLE` 과 같다(결과가 있거나 비었음이 확인된 걸음).
const CITABLE = new Set<AssistantStep['status']>(['ok', 'empty']);
const CITE_RE = /\[(\d{1,2})\](?!\()/g;

/** 데이터를 못 가져온 걸음(도구 실패) — 서버 `runner.gaps` 와 같다. 계획 실수(skipped)는 뺀다. */
export function stepGaps(steps: AssistantStep[] | undefined): AssistantStep[] {
  return (steps ?? []).filter((s) => s.status === 'error');
}

/**
 * 답 본문의 근거 번호 [n] 을 「#cite-n」 링크로 바꾼다 — 인용할 수 없는 걸음 번호는 지운다(서버 `sanitize_citations` 와 같은 규칙).
 * 코드 블록·인라인 코드·이미 링크인 `[n](…)` 은 건드리지 않는다.
 */
export function linkCitations(text: string, steps: AssistantStep[] | undefined): string {
  if (!steps?.length) return text;
  const ok = new Set(steps.filter((s) => CITABLE.has(s.status)).map((s) => s.i));
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, k) => (k % 2 ? part : part.replace(CITE_RE, (_m, n: string) => (ok.has(Number(n)) ? `[${n}](#cite-${n})` : ''))))
    .join('');
}
