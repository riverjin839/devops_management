// 묶음 결과 — 함께 돌린 시험의 판정을 한 표로. 행을 누르면 그 시험의 결과로 간다.
import { useState } from 'react';
import { ArrowLeft, Square } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConfirmDialog, ErrorState, LoadingState, useToast } from '@/components/common';
import { duration } from '@/components/cluster-build/buildMeta';
import { BTN } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useBenchSuite, useStopBench } from '@/hooks/useLoadTest';
import { buildHref } from '@/lib/clusterHref';
import { cn, formatApiError, formatDateTime, formatNumber } from '@/lib/utils';
import { AnalysisCard, AnalyzeButton } from './Analysis';
import { ReportMenu } from './ReportMenu';
import { LEVEL_NAME, isBadBench, isBenchEnded, valueText, verdictText } from './benchMeta';

export function SuiteResult({ clusterId, suiteId, canRun, onBack }: { clusterId: string; suiteId: string; canRun: boolean; onBack: () => void }) {
  const q = useBenchSuite(clusterId, suiteId);
  const stop = useStopBench(clusterId);
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const s = q.data;
  const bad = s.runs.filter(isBadBench).length;
  const done = s.runs.filter((r) => isBenchEnded(r.status)).length;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BTN} onClick={onBack}><ArrowLeft className="h-4 w-4" aria-hidden />시험</button>
        <h2 className="text-lg font-semibold">한 번에 시험</h2>
        <span className={cn('text-sm font-semibold tabular-nums', bad > 0 && 'text-status-critical')} aria-live="polite">{s.liveRunId ? `${formatNumber(done)}/${formatNumber(s.runs.length)}` : bad ? `미달·실패 ${formatNumber(bad)}` : '미달 없음'}</span>
        <div className="ml-auto flex gap-2">
          {s.liveRunId ? <button type="button" className={BTN} disabled={!canRun || stop.isPending} onClick={() => setAsking(true)}><Square className="h-4 w-4" aria-hidden />중지</button> : (
            <>
              <AnalyzeButton clusterId={clusterId} subject="suites" subjectId={s.id} analysis={s.analysis} />
              <ReportMenu clusterId={clusterId} subject="suites" subjectId={s.id} name={s.runs[0].createdAt.slice(0, 10)} />
            </>
          )}
        </div>
      </div>
      <MacCard title="결과" titleExtra={<span className="text-xs text-muted-foreground">{s.requestedBy} · {formatDateTime(s.createdAt)}</span>} bodyPadding="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr>{['시험', '도구', '대상', '강도', '결과', '판정'].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}<th scope="col" className={cn(SHEET_TH, 'text-right')}>걸린 시간</th></tr></thead>
            <tbody>{s.runs.map((r) => (
              <tr key={r.id} className="relative">
                <td className={SHEET_TD}><Link className="font-semibold text-primary after:absolute after:inset-0 hover:underline" to={buildHref(clusterId, `?tab=bench&bench=${r.id}`)}>{r.title}</Link></td>
                <td className={SHEET_TD}>{r.tool}</td><td className={SHEET_TD}>{r.target}</td><td className={SHEET_TD}>{LEVEL_NAME[r.level]}</td>
                <td className={SHEET_TD}>{r.error ?? (r.headline ? `${r.headline.label} ${valueText(r.headline.value, r.headline.unit)}` : '—')}</td>
                <td className={cn(SHEET_TD, isBadBench(r) && 'font-semibold text-status-critical')}>{verdictText(r)}</td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{r.seconds === null ? '—' : duration(r.seconds)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </MacCard>
      <AnalysisCard analysis={s.analysis} />
      <ConfirmDialog open={asking} title="시험 중지" description="도는 시험이 만든 것을 지우고, 남은 시험도 하지 않습니다" confirmLabel="중지" danger busy={stop.isPending} onCancel={() => setAsking(false)}
        onConfirm={() => stop.mutate(s.liveRunId!, { onSettled: () => setAsking(false), onError: (e) => toast.error('중지 실패', formatApiError(e)) })} />
    </>
  );
}
