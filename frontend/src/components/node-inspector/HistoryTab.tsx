// 이력 — 이 클러스터의 실행 목록(최근 순). 행을 고르면 그 실행의 결과를 연다(`?run=<id>`).
import { SHEET_TH } from '@/components/ui/sheet';
import { EmptyState } from '@/components/common';
import { formatRelativeTime, cn, formatNumber } from '@/lib/utils';
import type { NodeInspectRun } from '@/types';

const MODE: Record<string, string> = { regular: '정기 점검', preupgrade: '업그레이드 전' };
const STATUS: Record<NodeInspectRun['status'], string> = {
  running: '실행 중', done: '완료', failed: '실패', cancelled: '중지',
};

export function HistoryTab({ runs, selectedId, onOpen }: {
  runs: NodeInspectRun[];
  selectedId: string | null;
  onOpen: (id: string) => void;
}) {
  if (runs.length === 0) return <EmptyState compact title="실행 이력 없음"
    description="「인스펙터 실행」이나 K8S 인스펙터의 「노드 검사」 항목이 돌면 여기에 쌓입니다." />;
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-card">
          <tr>
            <th className={SHEET_TH}>실행</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>모드</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>시작</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>결과</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>직전 대비</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>요청</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
            const s = r.summary ?? {};
            const on = r.id === selectedId;
            return (
              <tr key={r.id} className={`border-t border-border ${on ? 'bg-secondary' : 'hover:bg-row-hover'}`}>
                <td className="py-1.5 pl-3 pr-3">
                  <button type="button" onClick={() => onOpen(r.id)} aria-pressed={on}
                    className="font-mono text-primary hover:underline">#{r.seq}</button>
                </td>
                <td className="py-1.5 pr-3 text-muted-foreground">{MODE[r.mode] ?? r.mode}</td>
                <td className="py-1.5 pr-3 text-muted-foreground" title={r.startedAt ?? ''}>
                  {r.startedAt ? formatRelativeTime(r.startedAt) : '—'}
                </td>
                <td className="py-1.5 pr-3">
                  {r.status !== 'done' ? (
                    <span className={r.status === 'failed' ? 'text-status-critical' : 'text-muted-foreground'} title={r.error ?? undefined}>{STATUS[r.status]}</span>
                  ) : (
                    <span className="tabular-nums">
                      <span className={s.fail ? 'text-status-critical' : 'text-muted-foreground'}>실패 {formatNumber(s.fail ?? 0)}</span>
                      <span className="text-muted-foreground"> · </span>
                      <span className={s.warn ? 'text-status-warning' : 'text-muted-foreground'}>경고 {formatNumber(s.warn ?? 0)}</span>
                      {s.error ? <span className="text-status-info"> · 수집 실패 {formatNumber(s.error)}</span> : null}
                      {r.ack ? <span className="text-muted-foreground" title={`${r.ack.by} 확인`}> · 확인됨</span> : null}
                    </span>
                  )}
                </td>
                <td className="py-1.5 pr-3 text-xs text-muted-foreground tabular-nums">
                  {s.previousSeq ? `새로 ${s.new ?? 0} · 해소 ${s.resolved ?? 0}` : '—'}
                </td>
                <td className="py-1.5 pr-3 text-xs text-muted-foreground">{r.requestedBy ?? 'system'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
