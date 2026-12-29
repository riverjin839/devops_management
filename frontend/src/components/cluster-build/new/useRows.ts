import { useLayoutEffect, useRef, useState } from 'react';

/** 표 한 줄의 높이 — 칸 36px(h-9) + 줄 사이 3px(index.css 「시트 행 간격」). */
export const ROW = 39;

/** 보이는 줄만 그린다 — 수백 대를 한꺼번에 그리면 체크 한 번이 느려진다. */
export function useRows(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setView({ top: Math.floor(el.scrollTop / ROW) * ROW, height: el.clientHeight });
    read();
    el.addEventListener('scroll', read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => { el.removeEventListener('scroll', read); ro.disconnect(); };
  }, []);
  const from = Math.min(Math.max(0, Math.floor(view.top / ROW) - 8), count);
  const to = Math.min(count, from + Math.ceil(view.height / ROW) + 16);
  return { ref, from, to, before: from * ROW, after: (count - to) * ROW };
}
