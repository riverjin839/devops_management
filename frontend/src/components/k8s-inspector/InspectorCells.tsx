// K8S 인스펙터 공용 셀 — 그룹 칩·명령·통과 조건·결과 상세.
import type { InspectorItem, InspectorNodeHit, InspectorOwn, InspectorResult } from '@/types';
import { SHEET_TD } from '@/components/manager/shared';
import { cn } from '@/lib/utils';
import { CHIP, SEVERITY_LABEL, STATUS_LABEL, fmtTime } from './inspectorMeta';

export function GroupChips({ keys, names }: { keys: string[]; names: Record<string, string> }) {
  return <span className="flex gap-1">{keys.map((g) => <span key={g} className={CHIP}>{names[g] ?? g}</span>)}</span>;
}

/** 이 클러스터만 다른 항목·그룹 표시. */
export function OwnMark({ own }: { own?: InspectorOwn | null }) {
  if (!own) return null;
  return own.removed
    ? <span className="ml-1.5 text-xs" title="이 클러스터에서는 쓰지 않습니다">제외</span>
    : <span className="ml-1.5 text-xs font-medium text-primary" title={`이 클러스터만 다른 값 — ${own.fields.join(', ')}`}>전용</span>;
}

export function CmdCell({ item }: { item: InspectorItem }) {
  return (
    <td className={cn(SHEET_TD, 'max-w-[240px]')}>
      <span className="block truncate font-mono text-xs text-muted-foreground" title={item.command}>{item.command}</span>
    </td>
  );
}

export function PassCell({ item }: { item: InspectorItem }) {
  return (
    <td className={cn(SHEET_TD, 'truncate')} title={`${item.condition} 이면 통과 · 아니면 ${SEVERITY_LABEL[item.severity]}`}>
      <span className="font-mono text-xs">{item.condition}</span>
    </td>
  );
}

function NodeHits({ nodes }: { nodes: InspectorNodeHit[] }) {
  return (
    <ul className="flex flex-wrap gap-1" aria-label="해당 노드">
      {nodes.slice(0, 60).map((n) => (
        <li key={n.name} title={`${STATUS_LABEL[n.status] ?? n.status} — ${n.value}`} className="rounded border border-border px-1.5 text-xs text-foreground">
          {n.name} <span className="text-muted-foreground">{n.value}</span>
        </li>
      ))}
      {nodes.length > 60 && <li className="text-xs text-muted-foreground">외 {nodes.length - 60}</li>}
    </ul>
  );
}

/** 결과 행을 펼쳤을 때 — 상태·시각·명령·노드별 값·조치. */
export function ResultDetail({ item, result }: { item: InspectorItem; result: InspectorResult }) {
  return (
    <div className="space-y-1.5 py-1 text-xs">
      <p className="text-muted-foreground">{STATUS_LABEL[result.status]}{result.checkedAt ? ` · ${fmtTime(result.checkedAt)}` : ''} · <span className="font-mono">{item.command}</span></p>
      {result.nodes.length > 0 && <NodeHits nodes={result.nodes} />}
      {item.remediation && (result.status === 'fail' || result.status === 'warn') && (
        <p><span className="text-muted-foreground">조치 </span><code className="select-all rounded bg-secondary px-1 font-mono">{item.remediation}</code></p>
      )}
    </div>
  );
}
