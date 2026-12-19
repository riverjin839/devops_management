import { AlertTriangle } from 'lucide-react';
import { DoubleScrollX, ResizeGrip } from '@/components/common';
import { useColumnWidths } from '@/hooks/useColumnWidths';
import type { BulkExecResultItem } from '@/services/api';
import { STATUS_META } from './bulkExecStyles';
import { filteredText } from './resultExport';

/** Admin 요약 뷰 — 모든 노드를 한 행씩, 필터 적용된 결과만 압축해서 표시.
 *  상태 별 색 · 매칭 라인 수 badge · 대표 출력 1~3줄. */
export function SummaryResultsTable({
  results, globalFilter,
}: { results: BulkExecResultItem[]; globalFilter: string }) {
  const maxPreviewLines = 3;
  const colW = useColumnWidths('bulk-exec-summary-table', {
    defaults: { node: 200, status: 130, exit: 130, output: 600 },
    min: 60, max: 1600,
  });

  return (
    <DoubleScrollX>
      <table className="text-sm" style={{ tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }}>
        <colgroup>
          {(['node', 'status', 'exit', 'output'] as const).map((k) => (
            <col key={k} style={{ width: `${colW.getWidth(k)}px` }} />
          ))}
        </colgroup>
        <thead className="bg-muted/30 sticky top-0">
          <tr className="text-left border-b border-border">
            <th className="relative px-3 py-2 text-xs font-semibold text-muted-foreground">실행 노드
              <ResizeGrip onMouseDown={(e) => colW.beginResize('node', e)} onDoubleClick={() => colW.autoFit('node')} />
            </th>
            <th className="relative px-3 py-2 text-xs font-semibold text-muted-foreground">수행 결과
              <ResizeGrip onMouseDown={(e) => colW.beginResize('status', e)} onDoubleClick={() => colW.autoFit('status')} />
            </th>
            <th className="relative px-3 py-2 text-xs font-semibold text-muted-foreground">exit · 소요
              <ResizeGrip onMouseDown={(e) => colW.beginResize('exit', e)} onDoubleClick={() => colW.autoFit('exit')} />
            </th>
            <th className="relative px-3 py-2 text-xs font-semibold text-muted-foreground">
              결과 {globalFilter.trim() ? `(필터: "${globalFilter.length > 20 ? globalFilter.slice(0, 20) + '…' : globalFilter}")` : ''}
              <ResizeGrip onMouseDown={(e) => colW.beginResize('output', e)} onDoubleClick={() => colW.autoFit('output')} />
            </th>
          </tr>
        </thead>
        <tbody>
          {results.map((r, idx) => {
            const meta = STATUS_META[r.status];
            const Icon = meta.icon;
            const filteredOut = filteredText(r.stdout, globalFilter);
            const filteredErr = filteredText(r.stderr, globalFilter);
            const outLines = filteredOut.split('\n').filter((l) => l.trim());
            const errLines = filteredErr.split('\n').filter((l) => l.trim());
            const preview = (outLines.length > 0 ? outLines : errLines).slice(0, maxPreviewLines);
            const moreCount = Math.max(0, outLines.length + errLines.length - preview.length);
            const matchBadge = globalFilter.trim()
              ? (outLines.length + errLines.length)
              : null;
            // 다중 클러스터에서 같은 host(IP) 가 중복 가능 — 안전한 키 = clusterId + host + idx
            const rowKey = `${r.clusterId ?? ''}|${r.host}|${idx}`;
            const primary = r.name || r.host;
            const subHost = r.name && r.name !== r.host ? r.host : null;

            return (
              <tr key={rowKey}
                className={`border-b border-border hover:bg-muted/20 align-top ${
                  r.status !== 'ok' ? 'bg-status-critical/[0.02]' : ''
                }`}>
                <td className="px-3 py-2 align-top whitespace-nowrap">
                  <p className="font-mono text-sm font-medium">{primary}</p>
                  {subHost && <p className="font-mono text-xs text-muted-foreground">{subHost}</p>}
                  {r.clusterName && (
                    <p className="text-xs text-muted-foreground">{r.clusterName}</p>
                  )}
                </td>
                <td className="px-3 py-2 align-top whitespace-nowrap">
                  <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded border font-medium ${meta.cls}`}>
                    <Icon className="w-3 h-3" />
                    {meta.label}
                  </span>
                  {matchBadge !== null && (
                    <span className={`ml-1 text-xs px-1.5 py-0.5 rounded border ${
                      matchBadge > 0
                        ? 'bg-status-info/10 text-status-info border-status-info/30'
                        : 'bg-status-unknown/10 text-status-unknown border-status-unknown/30'
                    }`}>
                      매칭 {matchBadge}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 align-top whitespace-nowrap font-mono text-xs text-muted-foreground">
                  {r.exitCode ?? '—'} · {r.durationMs}ms
                </td>
                <td className="px-3 py-2 align-top">
                  {r.error && (
                    <p className="text-xs text-status-critical font-medium mb-0.5 flex items-start gap-1"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />{r.error}</p>
                  )}
                  {preview.length > 0 ? (
                    <div className="font-mono text-xs space-y-0.5">
                      {preview.map((line, i) => (
                        <p key={i} className={errLines.includes(line) ? 'text-status-critical/90' : 'text-foreground/90'}
                          title={line}>
                          {line.length > 160 ? line.slice(0, 160) + '…' : line}
                        </p>
                      ))}
                      {moreCount > 0 && (
                        <p className="text-xs text-muted-foreground">+{moreCount} 라인 더</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {globalFilter.trim() ? '(필터 매칭 없음)' : '(출력 없음)'}
                    </p>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </DoubleScrollX>
  );
}
