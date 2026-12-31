// K8S 구축 ▸ 클러스터 ▸ 테스트 — 테스트 종류마다 마지막 결과와 「실행」, 아래는 이력. `?bench=` 이면 테스트, `?suite=` 이면 묶음의 결과를 연다.
// `?ask=suite` 는 「한 번에 테스트」 창을 연 채로 시작한다(구축을 마친 화면의 버튼).
import { useState } from 'react';
import { ListChecks, Play, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { duration } from '@/components/cluster-build/buildMeta';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useBenchOverview, useBenchRuns } from '@/hooks/useLoadTest';
import { afterModalClose } from '@/components/service-config/afterModalClose';
import { buildHref } from '@/lib/clusterHref';
import { cn, formatDateTime, formatNumber, formatRelativeTime } from '@/lib/utils';
import type { BenchKind, BenchRunRow } from '@/types';
import { BenchResult } from './BenchResult';
import { LevelPicker } from './LevelPicker';
import { RunDialog } from './RunDialog';
import { SuiteDialog } from './SuiteDialog';
import { SuiteResult } from './SuiteResult';
import { ADMIN_HINT, LEVEL_NAME, isBadBench, valueText, verdictText } from './benchMeta';

const headline = (r: BenchRunRow | null) => (r?.headline ? `${r.headline.label} ${valueText(r.headline.value, r.headline.unit)}` : '—');

type View = { bench?: string | null; suite?: string | null; ask?: string | null };

export function LoadTestTab({ clusterId, view, onView }: { clusterId: string; view: { bench: string; suite: string; ask: string }; onView: (v: View) => void }) {
  const q = useBenchOverview(clusterId);
  const runs = useBenchRuns(clusterId, !!q.data?.liveRunId);
  const { canOperate, withHint } = useCanOperate(clusterId);
  const [asking, setAsking] = useState<BenchKind | null>(null);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const o = q.data;
  const canRun = canOperate && o.canRun;
  const why = o.liveRunId ? '다른 테스트가 실행 중입니다' : canOperate && !o.canRun ? ADMIN_HINT : withHint('대상과 강도를 고릅니다');
  const kind = o.kinds.find((k) => k.kind === asking);
  const open = (v: View) => onView({ bench: null, suite: null, ask: null, ...v });
  const href = (id: string) => buildHref(clusterId, `?tab=bench&bench=${id}`);
  const blocked = !canRun || !!o.liveRunId;
  return (
    <>
      {view.bench ? <BenchResult key={view.bench} clusterId={clusterId} runId={view.bench} canRun={canRun} onBack={(suite) => open({ suite })} onAgain={setAsking} />
        : view.suite ? <SuiteResult key={view.suite} clusterId={clusterId} suiteId={view.suite} canRun={canRun} onBack={() => open({})} /> : (
        <>
          {!o.operationLevel && <LevelPicker clusterId={clusterId} />}
          <MacCard title="테스트" bodyPadding="p-0" actions={(
            <>
              <Link className={BTN} to="/build?tab=bench&view=criteria"><SlidersHorizontal className="h-4 w-4" aria-hidden />합격 기준</Link>
              {o.lastSuite && <button type="button" className={BTN} onClick={() => open({ suite: o.lastSuite!.id })}>지난 묶음</button>}
              <button type="button" className={BTN_PRIMARY} disabled={blocked} title={blocked ? why : '여러 테스트를 차례로 돌리고 결과를 한 보고서로 봅니다'} onClick={() => open({ ask: 'suite' })}><ListChecks className="h-4 w-4" aria-hidden />한 번에 테스트</button>
            </>
          )}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead><tr>{['테스트', '도구', '대상', '마지막 결과', '판정'].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}
                  <th scope="col" className={cn(SHEET_TH, 'text-right')}>시각</th><th scope="col" className={SHEET_TH}><span className="sr-only">동작</span></th></tr></thead>
                <tbody>{o.kinds.map((k) => (
                  <tr key={k.kind}>
                    <td className={SHEET_TD}>{k.last ? <Link className="font-semibold text-primary hover:underline" to={href(k.last.id)}>{k.title}</Link> : <span className="font-semibold">{k.title}</span>}</td>
                    <td className={SHEET_TD}>{k.tool}</td><td className={SHEET_TD}>{k.last?.target ?? '—'}</td><td className={SHEET_TD}>{headline(k.last)}</td>
                    <td className={cn(SHEET_TD, k.last && isBadBench(k.last) && 'font-semibold text-status-critical')} title={k.last?.error ?? undefined}>{k.last ? verdictText(k.last) : '—'}</td>
                    <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{k.last ? formatRelativeTime(k.last.finishedAt ?? k.last.createdAt) : '—'}</td>
                    <td className={cn(SHEET_TD, 'text-right')}><button type="button" className={BTN} aria-label={`${k.title} 실행`} disabled={blocked} title={why} onClick={() => setAsking(k.kind)}><Play className="h-4 w-4" aria-hidden />실행</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </MacCard>
          <MacCard title="이력" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(runs.data?.length ?? 0)}</span>} bodyPadding="p-0">
            {runs.isError ? <ErrorState error={runs.error} onRetry={() => void runs.refetch()} /> : !runs.data ? <LoadingState /> : runs.data.length === 0 ? <EmptyState compact title="테스트 없음" /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead><tr>{['테스트', '대상', '강도', '결과', '판정', '실행'].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}
                    <th scope="col" className={cn(SHEET_TH, 'text-right')}>걸린 시간</th><th scope="col" className={cn(SHEET_TH, 'text-right')}>시각</th></tr></thead>
                  <tbody>{runs.data.map((r) => (
                    <tr key={r.id} className="relative">
                      <td className={SHEET_TD}><Link className="font-semibold text-primary after:absolute after:inset-0 hover:underline" to={href(r.id)}>{r.title} #{r.seq}</Link></td>
                      <td className={SHEET_TD}>{r.target}</td><td className={SHEET_TD}>{LEVEL_NAME[r.level]}</td><td className={SHEET_TD}>{headline(r)}</td>
                      <td className={cn(SHEET_TD, isBadBench(r) && 'font-semibold text-status-critical')} title={r.error ?? undefined}>{verdictText(r)}</td><td className={SHEET_TD}>{r.requestedBy}</td>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{r.seconds === null ? '—' : duration(r.seconds)}</td>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{formatDateTime(r.finishedAt ?? r.createdAt)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </MacCard>
        </>
      )}
      {kind && <RunDialog clusterId={clusterId} name={o.name} kind={kind} onClose={() => setAsking(null)} onStarted={(r) => { setAsking(null); afterModalClose(() => open({ bench: r.id })); }} />}
      {view.ask === 'suite' && !blocked && <SuiteDialog clusterId={clusterId} name={o.name} onClose={() => onView({ ask: null })} onStarted={(s) => { onView({ ask: null }); afterModalClose(() => open({ suite: s.id })); }} />}
    </>
  );
}
