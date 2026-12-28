import { useLayoutEffect, useRef } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

/**
 * 정렬 이동(D-268): 순서가 바뀌면 `[data-flip-key]` 항목이 옛 자리에서 새 자리로 미끄러진다(FLIP).
 * `orderKey` 는 지금 순서의 id 목록(예: `rows.map(r => r.id).join()`) — 이 값이 바뀔 때만 잰다.
 * 위치는 offsetTop/Left 로 재서 스크롤과 무관하다. key 는 index 가 아니라 항목 id 여야 한다.
 */
export function useFlip<T extends HTMLElement>(orderKey: string) {
  const ref = useRef<T>(null);
  const prev = useRef(new Map<string, { x: number; y: number }>());
  const reduced = usePrefersReducedMotion();

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const next = new Map<string, { x: number; y: number }>();
    root.querySelectorAll<HTMLElement>('[data-flip-key]').forEach((el) => {
      const key = el.dataset.flipKey!;
      const at = { x: el.offsetLeft, y: el.offsetTop };
      next.set(key, at);
      const was = prev.current.get(key);
      if (reduced || !was || (was.x === at.x && was.y === at.y)) return;
      el.animate(
        [{ translate: `${was.x - at.x}px ${was.y - at.y}px` }, { translate: '0 0' }],
        { duration: 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    });
    prev.current = next;
  }, [orderKey, reduced]);

  return ref;
}
