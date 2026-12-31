import { useEffect, useRef, useState } from 'react';

/** 덩어리로 도착하는 스트림 글자를 프레임마다 고르게 내보낸다 — 밀린 양에 비례해 약 0.2초 안에 따라잡는다. */
export function useSmoothText(target: string, active: boolean): string {
  const [length, setLength] = useState(() => (active ? 0 : target.length));
  const targetRef = useRef(target);
  targetRef.current = target;
  useEffect(() => {
    if (!active) return;
    let prev = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const dt = Math.min(now - prev, 50);
      prev = now;
      setLength((n) => {
        const backlog = targetRef.current.length - n;
        return backlog > 0 ? n + Math.ceil((backlog * dt) / 200) : n;
      });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return active ? target.slice(0, length) : target;
}
