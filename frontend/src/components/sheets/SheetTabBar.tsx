import { Plus } from 'lucide-react';
import type { useToast } from '@/components/common';
import { cn } from '@/lib/utils';
import type { WorkbookStore } from '@/components/sheets/store';
import type { WorkTab } from '@/components/sheets/model';
import { TB_BTN } from '@/components/sheets/sheetEditorConstants';
import type { EditState, TabMenu } from '@/components/sheets/sheetEditorTypes';

const fmtNum = (x: number) => Number(x.toPrecision(12)).toLocaleString('ko-KR', { maximumFractionDigits: 10 });

export function SheetTabBar({
  store, visibleTabs, renaming, setRenaming, toast, ti, edit, finishEdit, setTabMenu, calc, stats,
}: {
  store: WorkbookStore;
  visibleTabs: { t: WorkTab; i: number }[];
  renaming: { i: number; text: string } | null;
  setRenaming: (v: { i: number; text: string } | null) => void;
  toast: ReturnType<typeof useToast>;
  ti: number;
  edit: EditState | null;
  finishEdit: (move: [number, number] | null) => void;
  setTabMenu: (m: TabMenu | null) => void;
  calc: ReturnType<WorkbookStore['computed']>;
  stats: { count: number; n: number; sum: number } | null;
}) {
  return (
    <div className="flex items-center gap-2 border-t border-border bg-card px-2 py-1 text-xs">
      <button type="button" className={TB_BTN} title="새 시트" aria-label="새 시트" onClick={() => store.addTab()}><Plus className="h-4 w-4" /></button>
      <div role="tablist" aria-label="시트" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {visibleTabs.map(({ t, i }) => (renaming?.i === i ? (
          <input
            key={`r${i}`}
            aria-label="시트 이름"
            className="h-7 w-28 rounded-xl border border-primary bg-background px-2 text-xs text-foreground focus-visible:outline-none"
            value={renaming.text}
            autoFocus
            onChange={(e) => setRenaming({ i, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const err = store.renameTab(i, renaming.text);
                if (err) toast.error('시트 이름을 바꾸지 못했습니다', err); else setRenaming(null);
              }
              if (e.key === 'Escape') setRenaming(null);
            }}
            onBlur={() => {
              const err = store.renameTab(i, renaming.text);
              if (err) toast.error('시트 이름을 바꾸지 못했습니다', err);
              setRenaming(null);
            }}
          />
        ) : (
          <button
            key={`t${i}`}
            type="button"
            role="tab"
            aria-selected={i === ti}
            title="두 번 눌러 이름 바꾸기 · 오른쪽 클릭 메뉴"
            className={cn(
              'h-7 shrink-0 rounded-xl px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              i === ti ? 'bg-background text-primary font-semibold border border-border' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
            )}
            onClick={() => { if (edit) finishEdit(null); store.setActive(i); }}
            onDoubleClick={() => setRenaming({ i, text: t.name })}
            onContextMenu={(e) => { e.preventDefault(); setTabMenu({ x: e.clientX, y: e.clientY, i }); }}
          >
            {t.name}
          </button>
        )))}
      </div>
      <div className="flex shrink-0 items-center gap-3 text-muted-foreground">
        {calc.circular.length > 0 && (
          <span className="text-status-critical" title={calc.circular.join(', ')}>순환 참조: {calc.circular[0]}{calc.circular.length > 1 ? ` 외 ${calc.circular.length - 1}` : ''}</span>
        )}
        {stats && stats.n > 0 && <span>평균: {fmtNum(stats.sum / stats.n)}</span>}
        {stats && stats.count > 0 && <span>개수: {stats.count.toLocaleString()}</span>}
        {stats && stats.n > 0 && <span>합계: {fmtNum(stats.sum)}</span>}
      </div>
    </div>
  );
}
