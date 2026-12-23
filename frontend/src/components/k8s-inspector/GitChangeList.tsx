import { SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { cn } from '@/lib/utils';
import type { InspectorGitChange } from '@/types';
import { changeText, KIND_LABEL } from './gitMeta';
import { TABLE } from './inspectorMeta';

/** 대화상자에서 확인하는 바뀔 것 목록. */
export function GitChangeList({ rows }: { rows: InspectorGitChange[] }) {
  return (
    <div className="max-h-[40vh] overflow-auto rounded-xl border border-border">
      <table className={TABLE}>
        <thead><tr>{['종류', '이름', '변경'].map((h) => <th key={h} className={cn(SHEET_TH, 'sticky top-0')}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((e) => (
          <tr key={e.path}><td className={cn(SHEET_TD, 'text-muted-foreground')}>{KIND_LABEL[e.kind]}</td><td className={SHEET_TD} title={e.path}>{e.name}</td>
            <td className={SHEET_TD}>{changeText(e)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}
