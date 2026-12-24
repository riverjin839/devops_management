// K8S 인스펙터 실행 이력 — 실행 표, 행을 누르면 그때의 항목별 결과(문제 먼저)를 펼친다. 실행·그룹·정기 실행 탭이 함께 쓴다.
import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useInspectorRun } from '@/hooks/useInspector';
import { cn, formatNumber } from '@/lib/utils';
import { LoadingState } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import type { InspectorItem, InspectorRun } from '@/types';
import {
  AREA_LABEL, JOB_LABEL, JOB_TEXT, ROW, STATUS_LABEL, STATUS_LEVEL, STATUS_RANK, TABLE, TRIGGER_LABEL, durationText, fmtTime,
} from './inspectorMeta';
import { GroupChips } from './InspectorCells';

function RunResults({ clusterId, runId, items }: { clusterId: string; runId: string; items: InspectorItem[] }) {
  const q = useInspectorRun(clusterId, runId);
  const [showOk, setShowOk] = useState(false);
  if (q.isLoading) return <LoadingState compact />;
  if (q.isError) return <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />;
  const results = [...(q.data?.results ?? [])].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);
  if (!results.length) return <EmptyState compact title="남은 결과 없음" />;
  const byKey = new Map(items.map((it) => [it.key, it]));
  const ok = results.filter((r) => r.status === 'pass' || r.status === 'na');
  const shown = showOk ? results : results.filter((r) => !ok.includes(r));
  return (
    <table className={cn(TABLE, 'table-fixed')}>
      <colgroup><col className="w-24" /><col className="w-28" /><col className="w-[32%]" /><col /></colgroup>
      <tbody>
        {shown.map((r) => {
          const it = byKey.get(r.key);
          return (
            <tr key={r.key}>
              <td className={cn(SHEET_TD, LEVEL_TEXT[STATUS_LEVEL[r.status]] || 'text-muted-foreground')}>{STATUS_LABEL[r.status]}</td>
              <td className={cn(SHEET_TD, 'text-muted-foreground')}>{it ? AREA_LABEL[it.area] : '—'}</td>
              <td className={cn(SHEET_TD, 'truncate')} title={r.key}>{it?.title ?? r.key}</td>
              <td className={cn(SHEET_TD, 'truncate')} title={[r.value, ...r.nodes.map((n) => `${n.name} ${n.value}`)].join('\n')}>{r.value}</td>
            </tr>
          );
        })}
        {ok.length > 0 && (
          <tr className={ROW}>
            <td colSpan={4} className={SHEET_TD}>
              <button type="button" className="flex h-6 w-full items-center gap-1 text-left text-muted-foreground" aria-expanded={showOk} onClick={() => setShowOk((v) => !v)}>
                {showOk ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}정상 {formatNumber(ok.length)}개
              </button>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

export function RunHistory({ clusterId, runs, items, names }: {
  clusterId: string; runs: InspectorRun[]; items: InspectorItem[]; /** 그룹 이름 — 한 그룹만 보일 때는 뺀다(그룹 열이 없어진다). */ names?: Record<string, string>;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <table className={TABLE}>
      <thead>
        <tr>
          <th className={cn(SHEET_TH, 'text-right')}>#</th><th className={SHEET_TH}>시각</th>
          <th className={SHEET_TH} title="실행이 제대로 끝났는지 — 점검이 찾은 경고·실패와 별개">JOB</th>
          <th className={cn(SHEET_TH, 'text-right')}>소요</th>{names && <th className={SHEET_TH}>그룹</th>}
          <th className={cn(SHEET_TH, 'text-right')}>항목</th><th className={cn(SHEET_TH, 'text-right')}>통과</th>
          <th className={cn(SHEET_TH, 'text-right')}>경고</th><th className={cn(SHEET_TH, 'text-right')}>실패</th>
          <th className={cn(SHEET_TH, 'text-right')}>수집 실패</th><th className={SHEET_TH}>실행 방식</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((h) => (
          <Fragment key={h.id}>
            <tr className={cn(ROW, 'cursor-pointer', open === h.id && 'bg-primary/5')} onClick={() => setOpen(open === h.id ? null : h.id)}>
              <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{h.seq}</td>
              <td className={cn(SHEET_TD, 'tabular-nums')}><button type="button" aria-expanded={open === h.id}>{fmtTime(h.startedAt)}</button></td>
              <td className={cn(SHEET_TD, JOB_TEXT[h.jobStatus])}>{JOB_LABEL[h.jobStatus]}
                {h.error && <span className="ml-1.5 inline-block max-w-64 truncate align-bottom text-muted-foreground" title={h.error}>{h.error}</span>}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{durationText(h)}</td>
              {names && <td className={SHEET_TD}>{h.groupKeys.length ? <GroupChips keys={h.groupKeys} names={names} /> : <span className="text-muted-foreground">선택 항목</span>}</td>}
              <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(h.itemCount)}{h.skippedSsh > 0 && <span className="ml-1 text-xs text-status-warning" title="SSH 접속 정보가 없어 뺀 항목">-{formatNumber(h.skippedSsh)}</span>}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber((h.summary.pass ?? 0) + (h.summary.na ?? 0))}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums', h.summary.warn ? 'text-status-warning' : 'text-muted-foreground')}>{formatNumber(h.summary.warn ?? 0)}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums', h.summary.fail ? 'text-status-critical' : 'text-muted-foreground')}>{formatNumber(h.summary.fail ?? 0)}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{formatNumber(h.summary.error ?? 0)}</td>
              <td className={SHEET_TD} title={h.requestedBy ?? undefined}>{TRIGGER_LABEL[h.trigger]}{h.trigger !== 'schedule' && <span className="ml-1.5 text-muted-foreground">{h.requestedBy}</span>}</td>
            </tr>
            {open === h.id && <tr><td colSpan={names ? 11 : 10} className="px-3 py-2"><RunResults clusterId={clusterId} runId={h.id} items={items} /></td></tr>}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}
