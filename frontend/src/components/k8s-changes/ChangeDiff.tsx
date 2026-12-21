import type { K8sChangeDiff } from '@/types';

const show = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));

/** 경로별 이전(−)·이후(+) 줄. 값이 없던 쪽은 줄을 그리지 않는다(추가·제거). */
export function ChangeDiff({ diff }: { diff: K8sChangeDiff[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border font-mono text-xs leading-relaxed">
      {diff.map((d) => (
        <div key={d.path} className="border-b border-border last:border-b-0">
          <div className="bg-secondary/60 px-3 py-0.5 text-muted-foreground">{d.path}</div>
          {d.old !== null && d.old !== undefined && (
            <div className="whitespace-pre bg-status-critical/10 px-3"><span aria-hidden="true">- </span><span className="sr-only">이전 </span>{show(d.old)}</div>
          )}
          {d.new !== null && d.new !== undefined && (
            <div className="whitespace-pre bg-status-healthy/10 px-3"><span aria-hidden="true">+ </span><span className="sr-only">이후 </span>{show(d.new)}</div>
          )}
        </div>
      ))}
    </div>
  );
}
