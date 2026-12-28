import { cn } from '@/lib/utils';
import { levelColor, levelLabel, levelSectionClasses, levelSectionStyle, useOperationLevels } from '@/hooks/useOperationLevels';

/** 클러스터 시트의 운영 레벨 묶음 머리 줄 — 색은 관리자가 고른 운영 레벨 색. `level` 이 비면 미지정. */
export function LevelHeadRow({ level, count, cols }: { level: string; count: number; cols: number }) {
  const { data: levels } = useOperationLevels();
  const sec = levelSectionClasses(level ? levelColor(levels, level) : 'muted');
  return (
    <tr>
      <th scope="colgroup" colSpan={cols} className={cn('px-3 py-1 text-left text-xs font-semibold', sec.header)} style={level ? levelSectionStyle(levels, level)?.header : undefined}>
        <span className="inline-flex items-center gap-1.5">
          <span className={cn('h-2 w-2 rounded', sec.dot)} aria-hidden="true" />
          {level ? levelLabel(levels, level).replace(/\s*\(.*\)\s*$/, '') : '운영 레벨 미지정'}
          <span className="font-normal tabular-nums">{count}</span>
        </span>
      </th>
    </tr>
  );
}
