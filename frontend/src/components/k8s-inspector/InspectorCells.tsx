// K8S 인스펙터 공용 셀 — 그룹 칩·명령·통과 조건.
import type { InspectorItem } from '@/types';
import { SHEET_TD } from '@/components/manager/shared';
import { cn } from '@/lib/utils';
import { CHIP, SEVERITY_LABEL } from './inspectorMeta';

export function GroupChips({ keys, names }: { keys: string[]; names: Record<string, string> }) {
  return <span className="flex gap-1">{keys.map((g) => <span key={g} className={CHIP}>{names[g] ?? g}</span>)}</span>;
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
    <td className={cn(SHEET_TD, 'whitespace-nowrap')} title={`${item.condition} 이면 통과 · 아니면 ${SEVERITY_LABEL[item.severity]}`}>
      <span className="font-mono text-xs">{item.condition}</span>
    </td>
  );
}
