import type { SheetStyle } from '@/types';
import type { useToast } from '@/components/common';
import { rangeA1, type Range } from '@/components/sheets/addr';
import type { WorkbookStore } from '@/components/sheets/store';
import type { WorkTab } from '@/components/sheets/model';
import type { Menu, MenuItemFn, Modal, TabMenu } from '@/components/sheets/sheetEditorTypes';
import { formatNumber } from '@/lib/utils';

export function SheetCellMenu({
  menu, menuItem, store, tab, ex, anchor, range, ranges, insertAt, style, fillRange, linesOf, unhideLines, toast, setModal, noteText, saveNote, dataRange, copyLink,
}: {
  menu: Menu;
  menuItem: MenuItemFn;
  store: WorkbookStore;
  tab: WorkTab;
  ex: WorkTab['extras'];
  anchor: { r: number; c: number };
  range: Range;
  ranges: Range[];
  insertAt: (axis: 'row' | 'col', remove: boolean) => void;
  style: (patch: Partial<SheetStyle> | null) => void;
  fillRange: (dir: 'down' | 'right') => void;
  linesOf: (axis: 'row' | 'col') => number[];
  unhideLines: (axis: 'row' | 'col') => void;
  toast: ReturnType<typeof useToast>;
  setModal: (m: Modal) => void;
  noteText: string | undefined;
  saveNote: (text: string) => void;
  dataRange: () => Range;
  copyLink: () => void;
}) {
  return (
    <div
      data-sheet-menu
      role="menu"
      aria-label="셀 메뉴"
      className="fixed z-50 max-h-[80vh] min-w-[200px] overflow-auto rounded-xl border border-border bg-card p-1 shadow-lg"
      style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.max(8, Math.min(menu.y, window.innerHeight - (menu.axis ? 300 : 560))) }}
    >
      {menu.axis !== 'col' && menuItem(range.r1 > range.r0 ? `위에 ${formatNumber(range.r1 - range.r0 + 1)}행 삽입` : '위에 행 삽입', () => insertAt('row', false))}
      {menu.axis !== 'col' && menuItem('행 삭제', () => insertAt('row', true))}
      {menu.axis !== 'row' && menuItem(range.c1 > range.c0 ? `왼쪽에 ${formatNumber(range.c1 - range.c0 + 1)}열 삽입` : '왼쪽에 열 삽입', () => insertAt('col', false))}
      {menu.axis !== 'row' && menuItem('열 삭제', () => insertAt('col', true))}
      <div aria-hidden className="my-1 h-px bg-border" />
      {menuItem('내용 지우기', () => store.clearContents(ranges), 'Delete')}
      {menuItem('서식 지우기', () => style(null))}
      {menuItem('아래로 채우기', () => fillRange('down'), 'Ctrl+D')}
      {menuItem('오른쪽으로 채우기', () => fillRange('right'), 'Ctrl+R')}
      {menuItem(tab.merges.some((m) => m.r === anchor.r && m.c === anchor.c) ? '병합 해제' : '셀 병합', () => store.toggleMerge(range))}
      {menu.axis === 'row' && menuItem('행 숨기기', () => store.setHiddenLines('row', linesOf('row'), true))}
      {menu.axis === 'row' && (ex.hrows?.length ?? 0) > 0 && menuItem('행 숨기기 취소', () => unhideLines('row'))}
      {menu.axis === 'col' && menuItem('열 숨기기', () => store.setHiddenLines('col', linesOf('col'), true))}
      {menu.axis === 'col' && (ex.hcols?.length ?? 0) > 0 && menuItem('열 숨기기 취소', () => unhideLines('col'))}
      {!menu.axis && (
        <>
          <div aria-hidden className="my-1 h-px bg-border" />
          {menuItem('값만 붙여넣기', () => toast.info('값만 붙여넣기', 'Ctrl+Shift+V 를 누르세요 — 브라우저는 메뉴에서 클립보드를 읽지 못합니다'), 'Ctrl+Shift+V')}
          {menuItem('셀 서식', () => setModal('format'), 'Ctrl+1')}
          {menuItem(noteText ? '메모 편집' : '메모 삽입', () => setModal('note'), 'Shift+F2')}
          {noteText && menuItem('메모 삭제', () => saveNote(''))}
          {menuItem('데이터 유효성', () => setModal('check'))}
          {menuItem('조건부 서식', () => setModal('cond'))}
          {menuItem('이름 정의', () => setModal('names'))}
          {menuItem('인쇄 영역 설정', () => store.setExtras({ print: rangeA1(dataRange()) }))}
          {ex.print && menuItem(`인쇄 영역 해제 (${ex.print})`, () => store.setExtras({ print: null }))}
          {menuItem('범위 링크 복사', copyLink)}
        </>
      )}
    </div>
  );
}

export function SheetTabMenu({
  tabMenu, menuItem, store, setRenaming, hiddenTabs, toast,
}: {
  tabMenu: TabMenu;
  menuItem: MenuItemFn;
  store: WorkbookStore;
  setRenaming: (v: { i: number; text: string } | null) => void;
  hiddenTabs: { t: WorkTab; i: number }[];
  toast: ReturnType<typeof useToast>;
}) {
  return (
    <div
      data-sheet-menu
      role="menu"
      aria-label="시트 메뉴"
      className="fixed z-50 min-w-[180px] rounded-xl border border-border bg-card p-1 shadow-lg"
      style={{ left: Math.min(tabMenu.x, window.innerWidth - 200), top: Math.max(8, tabMenu.y - 260) }}
    >
      {menuItem('이름 바꾸기', () => setRenaming({ i: tabMenu.i, text: store.tabs[tabMenu.i].name }))}
      {menuItem('왼쪽으로 이동', () => store.moveTab(tabMenu.i, -1))}
      {menuItem('오른쪽으로 이동', () => store.moveTab(tabMenu.i, 1))}
      {menuItem('숨기기', () => { const err = store.setHidden(tabMenu.i, true); if (err) toast.error('숨기지 못했습니다', err); })}
      {hiddenTabs.map(({ t, i }) => menuItem(`숨기기 취소 · ${t.name}`, () => { store.setHidden(i, false); }))}
      <div aria-hidden className="my-1 h-px bg-border" />
      {menuItem('삭제', () => { const err = store.deleteTab(tabMenu.i); if (err) toast.error('시트를 지우지 못했습니다', err); })}
    </div>
  );
}
