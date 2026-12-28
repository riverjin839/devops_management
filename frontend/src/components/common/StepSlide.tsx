import { useRef, type ReactNode } from 'react';

/**
 * 마법사 단계 내용 — 다음 단계는 오른쪽에서, 이전 단계는 왼쪽에서 들어온다(D-268 넘김 방향).
 * 단계가 바뀌면 key 로 새로 그려 `@starting-style` 진입 전환을 다시 태운다.
 */
export function StepSlide({ step, children }: { step: number; children: ReactNode }) {
  const prev = useRef(step);
  const dir = useRef<'next' | 'prev'>('next');
  if (prev.current !== step) {
    dir.current = step > prev.current ? 'next' : 'prev';
    prev.current = step;
  }
  return <div key={step} className={dir.current === 'next' ? 'mi-step-next' : 'mi-step-prev'}>{children}</div>;
}
