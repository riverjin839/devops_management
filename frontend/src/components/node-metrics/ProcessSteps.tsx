// 메트릭 1개의 과정 — 명령 → 원문 → 꺼낸 값 → 계산 → 판정. 서버가 실제 계산에 쓴 값을 그대로 보인다.
import type { ReactNode } from 'react';
import type { NodeMetricInput, NodeMetricProcess, NodeMetricRawItem } from '@/types';
import { cn, formatRelativeTime } from '@/lib/utils';
import { SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { LevelSr } from '@/components/manager/badges';
import { InfoHint } from '@/components/common';
import { fmtMetric, levelText } from './metricFormat';
import { RawText } from './RawText';

export function Step({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[56px_minmax(0,1fr)] gap-2 text-sm">
      <div className="pt-0.5 text-xs text-muted-foreground"><span>{label}</span>{hint && <InfoHint text={hint} />}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const plain = (v: number | null) => (v == null ? '—' : v.toLocaleString('ko-KR', { maximumFractionDigits: 6 }));

/** 결과 — 대상마다 값 또는 계산하지 못한 까닭. */
export function ResultList({ data, unit, inline }: { data: NodeMetricProcess; unit: string; inline?: boolean }) {
  return (
    <ul className={inline ? 'flex min-w-0 flex-wrap gap-x-4 gap-y-0.5' : 'space-y-0.5'}>
      {data.results.map((r) => (
        <li key={`${r.target}:${r.instance}`}>
          {data.results.length > 1 && <span className="mr-2 text-muted-foreground">{r.instance}</span>}
          {r.value == null ? <span className="text-status-warning">{r.error}</span>
            : <span className={cn('font-semibold tabular-nums', levelText(r.level))}>{fmtMetric(r.value, unit)}<LevelSr level={r.level ?? 'ok'} /></span>}
        </li>
      ))}
    </ul>
  );
}

/** 꺼낸 값·계산·판정 — 편집기는 저장 전 정의로, 현황은 저장된 정의로 부른다. */
export function CalcSteps({ data, metric }: { data: NodeMetricProcess; metric: Pick<NodeMetricInput, 'formula' | 'unit' | 'direction' | 'warn' | 'crit'> }) {
  const many = data.results.length > 1;
  const diff = data.seconds != null || data.results.some((r) => r.fields.some((f) => f.previous != null) && /rate|delta/.test(metric.formula));
  const sign = metric.direction === 'lte' ? '≤' : '≥';
  const limits = [metric.warn != null && `경고 ${sign} ${metric.warn}`, metric.crit != null && `위험 ${sign} ${metric.crit}`].filter(Boolean).join(' · ');
  return (
    <>
      <Step label="꺼낸 값" hint="줄 머리로 줄을 찾고 몇 번째 값인지로 꺼냅니다. 직전은 그 전 보고에서 꺼낸 값입니다.">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse whitespace-nowrap text-sm">
            <thead><tr>
              {many && <th className={SHEET_TH}>대상</th>}<th className={SHEET_TH}>값</th><th className={cn(SHEET_TH, 'text-right')}>지금</th>
              {diff && <th className={cn(SHEET_TH, 'text-right')}>직전</th>}
            </tr></thead>
            <tbody>
              {data.results.flatMap((r) => r.fields.map((f) => (
                <tr key={`${r.target}:${r.instance}:${f.name}`}>
                  {many && <td className={cn(SHEET_TD, 'text-muted-foreground')}>{r.instance}</td>}
                  <td className={cn(SHEET_TD, 'font-mono text-xs')}>{f.name}</td>
                  <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{plain(f.value)}</td>
                  {diff && <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{plain(f.previous)}</td>}
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </Step>
      <Step label="계산" hint="rate 는 초당 증가량, delta 는 직전 보고 뒤 증가량입니다.">
        <code className="break-words font-mono text-xs">{metric.formula}</code>
        {data.seconds != null && <span className="ml-2 text-xs text-muted-foreground">{Math.round(data.seconds)}초 간격</span>}
      </Step>
      <Step label="결과">
        <ResultList data={data} unit={metric.unit} />
        {limits && <span className="text-xs text-muted-foreground">{limits}</span>}
      </Step>
      {data.checks.length > 0 && (
        <Step label="확인" hint="노드 셸에서 같은 값을 꺼내는 명령입니다.">
          {data.checks.map((c) => <code key={c.name} className="block break-all font-mono text-xs text-muted-foreground">{c.command}</code>)}
        </Step>
      )}
    </>
  );
}

/** 줄마다 나뉜 결과를 원문 하나로 되돌린다. */
function rawItems({ results }: NodeMetricProcess, perLine: number | null): NodeMetricRawItem[] {
  if (!perLine) return results;
  const read = results.filter((r) => r.raw != null);
  return read.length ? [{ ...read[0], raw: read.map((r) => r.raw).join('\n') }] : results;
}

export function ProcessSteps({ data, metric }: { data: NodeMetricProcess; metric: NodeMetricInput }) {
  return (
    <div className="space-y-2.5">
      <Step label="명령"><code className="break-all font-mono text-xs">{data.command}</code></Step>
      {data.waiting ? <Step label="원문"><span className="text-muted-foreground">{data.waiting}</span></Step> : (
        <>
          <Step label="원문" hint={`노드가 보낸 그대로 · ${formatRelativeTime(data.receivedAt)}`}><RawText items={rawItems(data, metric.perLine)} fields={metric.fields} perLine={!!metric.perLine} /></Step>
          <CalcSteps data={data} metric={metric} />
        </>
      )}
    </div>
  );
}
