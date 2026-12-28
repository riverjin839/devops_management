// 차트 그리기 — vendor/chart-maker 렌더러(D3)가 컨테이너 안을 직접 그린다. 데이터가 바뀌면 지우고 다시 그린다.
import { useEffect, useRef } from 'react';
import type { ChartSpec } from '@/vendor/chart-maker/core/spec';
import { renderChart, type ChartHandle } from '@/vendor/chart-maker';
import { cn } from '@/lib/utils';

export function ChartCanvas({ spec, data, className }: { spec: ChartSpec; data: unknown; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    el.replaceChildren();
    const h = renderChart(el, spec, data as never) as ChartHandle<unknown>;
    return () => { h.destroy(); el.replaceChildren(); };
  }, [spec, data]);
  return <div ref={ref} className={cn('cm-host', className)} />;
}
