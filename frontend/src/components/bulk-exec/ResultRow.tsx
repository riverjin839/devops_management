import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { ExecOutputTabs } from '@/components/common';
import type { BulkExecResultItem } from '@/services/api';
import { STATUS_META } from './bulkExecStyles';
import { formatNumber } from '@/lib/utils';

export function ResultRow({ result, globalFilter }: { result: BulkExecResultItem; globalFilter: string }) {
  const [expanded, setExpanded] = useState(result.status !== 'ok');
  const meta = STATUS_META[result.status];
  const Icon = meta.icon;
  // 노드 이름이 있으면 그것을 주 식별자로, 호스트(IP)는 서브로 표기.
  // 사용자가 선택한 노드를 그대로 보여주는 것이 핵심 — 더 이상 IP 만 노출되지 않음.
  const primary = result.name || result.host;
  const subHost = result.name && result.name !== result.host ? result.host : null;

  return (
    <>
      <tr className="border-b border-border hover:bg-row-hover transition-colors">
        <td className="px-3 py-2 w-7">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="p-0.5 rounded-xl text-muted-foreground hover:text-foreground"
            aria-expanded={expanded}
            aria-label={`${primary} 출력 ${expanded ? '접기' : '펼치기'}`}
          >
            {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </td>
        <td className="px-3 py-2 font-mono text-sm">
          <div className="flex flex-col">
            <span>{primary}</span>
            {subHost && <span className="text-xs text-muted-foreground">{subHost}</span>}
            {result.clusterName && (
              <span className="text-xs text-muted-foreground">{result.clusterName}</span>
            )}
          </div>
        </td>
        <td className="px-3 py-2">
          <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded border font-medium ${meta.cls}`}>
            <Icon className="w-3 h-3" />
            {meta.label}
          </span>
        </td>
        <td className="px-3 py-2 text-sm font-mono text-muted-foreground">
          {result.exitCode === null || result.exitCode === undefined ? '—' : result.exitCode}
        </td>
        <td className="px-3 py-2 text-sm font-mono text-muted-foreground">{formatNumber(result.durationMs)}ms</td>
        <td className="px-3 py-2 text-sm text-muted-foreground max-w-[320px] truncate" title={result.error ?? ''}>
          {result.error ?? (result.stdout.split('\n')[0].slice(0, 80) || '—')}
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-border bg-muted/10">
          <td colSpan={6} className="px-5 py-3">
            <ExecOutputTabs
              stdout={result.stdout}
              stderr={result.stderr}
              maxHeight="max-h-none"
              filterOverride={globalFilter || undefined}
              hideToolbar={!!globalFilter.trim()}
            />
            {result.error && (
              <p className="text-sm text-status-critical mt-2 flex items-start gap-1"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />{result.error}</p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
