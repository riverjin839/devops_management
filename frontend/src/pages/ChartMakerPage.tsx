// 차트메이커 목록 — 시트형 표(행 = 저장한 차트). 새 차트·삭제.
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CandlestickChart, Plus, Search, Trash2 } from 'lucide-react';
import type { ChartMakerChartSummary } from '@/types';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, PageShell, useToast } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { useChartMakerList, useDeleteChartMakerChart } from '@/hooks/useChartMaker';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useAuthStore } from '@/stores/authStore';
import { cn, formatApiError, formatRelativeTime } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';
import { CHARTS, chartInfo } from '@/vendor/chart-maker/editor/fields';

const BTN = 'inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const ICON_BTN = 'rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

const chartName = (c: string) => CHARTS.find((x) => x.chart === c)?.name ?? c;

export function ChartMakerPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const me = useAuthStore((s) => s.user?.username);
  const { canOperate, withHint } = useCanOperate();
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [kind, setKind] = useState('');
  const [confirmDel, setConfirmDel] = useState<ChartMakerChartSummary | null>(null);
  const list = useChartMakerList();
  const del = useDeleteChartMakerChart();

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list.data ?? []).filter((d) =>
      (!needle || d.title.toLowerCase().includes(needle) || (d.clusterName ?? '').toLowerCase().includes(needle))
      && (!mine || d.createdBy === me || d.updatedBy === me)
      && (!kind || d.chart === kind));
  }, [list.data, q, mine, kind, me]);

  const onDelete = async () => {
    if (!confirmDel) return;
    try {
      await del.mutateAsync(confirmDel.id);
      toast.success('삭제했습니다', confirmDel.title);
      setConfirmDel(null);
    } catch (e) {
      toast.error('삭제하지 못했습니다', `${confirmDel.title} — ${formatApiError(e)}`);
    }
  };

  const chip = (on: boolean) => cn(
    'h-8 rounded-xl border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:text-foreground',
  );

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="hub" className="space-y-4">
        <PageHeader
          title="차트메이커"
          actions={(
            <button type="button" className={cn(BTN, 'border-primary bg-primary text-primary-foreground hover:bg-primary/90')} onClick={() => navigate('/chart-maker/new')}>
              <Plus className="h-4 w-4" aria-hidden /> 새 차트
            </button>
          )}
        />

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">검색</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input className={cn(fieldClass, 'h-8 w-64 pl-8')} placeholder="제목·클러스터" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select aria-label="차트 유형" className={cn(fieldClass, 'h-8 w-40')} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">전체 유형</option>
            {CHARTS.map((c) => <option key={c.chart} value={c.chart}>{c.name}</option>)}
          </select>
          <button type="button" className={chip(mine)} aria-pressed={mine} onClick={() => setMine((v) => !v)}>내 차트</button>
        </div>

        {list.isLoading ? <LoadingState /> : list.isError ? (
          <ErrorState error={list.error} onRetry={() => { void list.refetch(); }} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CandlestickChart}
            title={list.data?.length ? '조건에 맞는 차트 없음' : '차트 없음'}
            action={list.data?.length ? undefined : { label: '새 차트', onClick: () => navigate('/chart-maker/new') }}
          />
        ) : (
          <div className="overflow-x-auto rounded-md border border-border bg-card">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2.5 font-medium">제목</th>
                  <th className="px-3 py-2.5 font-medium">유형</th>
                  <th className="px-3 py-2.5 font-medium">클러스터</th>
                  <th className="px-3 py-2.5 text-right font-medium">버전</th>
                  <th className="px-3 py-2.5 font-medium">수정자</th>
                  <th className="px-3 py-2.5 font-medium">수정일</th>
                  <th className="px-3 py-2.5" aria-label="행 동작" />
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="border-b border-border last:border-b-0 hover:bg-secondary/50">
                    <td className="px-4 py-2">
                      <Link to={`/chart-maker/${d.id}`} className="text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{d.title}</Link>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground" title={CHARTS.some((x) => x.chart === d.chart) ? chartInfo(d.chart as never).question : undefined}>{chartName(d.chart)}</td>
                    <td className="px-3 py-2">{d.clusterName ?? <span className="text-muted-foreground">문서</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">v{d.version}</td>
                    <td className="px-3 py-2">{d.updatedBy ?? d.createdBy ?? '—'}</td>
                    <td className="px-3 py-2 text-muted-foreground">{d.updatedAt ? formatRelativeTime(d.updatedAt) : '—'}</td>
                    <td className="px-3 py-2">
                      <span className="flex justify-end">
                        <button type="button" className={ICON_BTN} title={withHint('삭제')} aria-label={`${d.title} 삭제`} disabled={!canOperate} onClick={() => setConfirmDel(d)}>
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageShell>

      <ConfirmDialog
        open={!!confirmDel}
        title="차트 삭제"
        description={confirmDel ? `'${confirmDel.title}' 과 버전 기록이 지워집니다.` : undefined}
        confirmLabel="삭제"
        danger
        busy={del.isPending}
        onConfirm={() => { void onDelete(); }}
        onCancel={() => setConfirmDel(null)}
      />
    </div>
  );
}
