import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

const DURATION_MS = 600;

/**
 * 값이 바뀌면 이전 값에서 새 값까지 ease-out 으로 굴러간다(D-268). 처음 그릴 때는 굴리지 않는다 —
 * 화면을 열 때마다 0 부터 세면 값을 읽기까지 기다리게 된다. 소수 자릿수는 새 값을 따른다.
 */
export function CountUp({ value }: { value: number }) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(value);
  // 지금 화면에 보이는 값 — 굴러가는 도중 값이 또 바뀌면 여기서 다시 출발한다.
  const current = useRef(value);

  useEffect(() => {
    const start = current.current;
    if (reduced || start === value) {
      current.current = value;
      setShown(value);
      return;
    }
    const decimals = (String(value).split('.')[1] ?? '').length;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - t0) / DURATION_MS);
      const eased = 1 - (1 - p) ** 3;
      current.current = Number((start + (value - start) * eased).toFixed(decimals));
      setShown(current.current);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [value, reduced]);

  return <span className="tabular-nums">{shown.toLocaleString()}</span>;
}
