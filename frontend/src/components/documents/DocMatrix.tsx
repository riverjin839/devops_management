import { useMemo } from 'react';
import { SHEET_TD as TD, SHEET_TH as TH } from '@/components/ui/sheet';
import { cn, formatNumber } from '@/lib/utils';
import type { DocType, WorkGuideTreeNode } from '@/types';
import { DOC_TYPE_LABEL, DOC_TYPES, serviceLabel } from './docAxes';

interface DocMatrixProps {
  nodes: WorkGuideTreeNode[];
  service: string;
  docType: string;
  onPick: (service: string, docType: string) => void;
}

const NONE = '_none';

/** 서비스 × 유형 매트릭스(D-287) — 칸 = 문서 수, 누르면 아래 시트를 그 칸으로 거른다. 같은 칸을 다시 누르면 해제. */
export function DocMatrix({ nodes, service, docType, onPick }: DocMatrixProps) {
  const { services, counts, untyped } = useMemo(() => {
    const c = new Map<string, number>();
    const svc = new Map<string, number>();
    let noType = 0;
    for (const n of nodes) {
      const s = n.serviceKey || NONE;
      svc.set(s, (svc.get(s) ?? 0) + 1);
      if (!n.docType) { noType += 1; continue; }
      c.set(`${s}|${n.docType}`, (c.get(`${s}|${n.docType}`) ?? 0) + 1);
    }
    const order = [...svc.entries()].sort((a, b) => (a[0] === NONE ? 1 : b[0] === NONE ? -1 : b[1] - a[1]));
    return { services: order, counts: c, untyped: noType };
  }, [nodes]);

  if (nodes.length === 0) return null;

  const cell = (s: string, t: DocType) => {
    const n = counts.get(`${s}|${t}`) ?? 0;
    const active = service === s && docType === t;
    return (
      <td key={t} className={cn(TD, 'p-0 text-center tabular-nums')}>
        <button
          type="button"
          disabled={n === 0}
          aria-pressed={active}
          onClick={() => (active ? onPick('', '') : onPick(s, t))}
          title={`${s === NONE ? '서비스 없음' : serviceLabel(s)} · ${DOC_TYPE_LABEL[t]} ${formatNumber(n)}건`}
          className={cn(
            'h-8 w-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
            n === 0 ? 'text-faint' : 'hover:bg-secondary/60',
            active && 'bg-primary/10 font-semibold text-primary',
          )}
        >
          {n ? formatNumber(n) : '–'}
        </button>
      </td>
    );
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={TH}>서비스</th>
            {DOC_TYPES.map((t) => <th key={t} className={cn(TH, 'text-center')}>{DOC_TYPE_LABEL[t]}</th>)}
            <th className={cn(TH, 'text-right')} title="유형을 정하지 않은 문서 포함">계</th>
          </tr>
        </thead>
        <tbody>
          {services.map(([s, total]) => (
            <tr key={s} className="hover:bg-row-hover">
              <td className={TD}>
                <button
                  type="button"
                  onClick={() => (service === s && !docType ? onPick('', '') : onPick(s, ''))}
                  aria-pressed={service === s && !docType}
                  className={cn('text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded',
                    s === NONE && 'text-muted-foreground')}
                >
                  {s === NONE ? '서비스 없음' : serviceLabel(s)}
                </button>
              </td>
              {DOC_TYPES.map((t) => cell(s, t))}
              <td className={cn(TD, 'text-right tabular-nums')}>{formatNumber(total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {untyped > 0 && (
        <p className="px-3 py-1.5 text-xs text-muted-foreground" title="문서 편집에서 유형을 고르면 매트릭스 칸에 들어갑니다">
          유형 없음 <span className="tabular-nums">{formatNumber(untyped)}</span>
        </p>
      )}
    </div>
  );
}

export const MATRIX_NO_SERVICE = NONE;
