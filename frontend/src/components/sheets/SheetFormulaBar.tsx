import type { RefObject } from 'react';
import type { SheetCell, SheetStyle } from '@/types';
import { editText } from '@/components/sheets/model';
import type { EditState } from '@/components/sheets/sheetEditorTypes';

export function SheetFormulaBar({
  nameBoxText, setNameBox, gotoName, gridRef, edit, setEdit, activeCell, activeStyle, startEdit, onEditorKey, pointMode, finishEdit,
}: {
  nameBoxText: string;
  setNameBox: (v: string | null) => void;
  gotoName: () => void;
  gridRef: RefObject<HTMLDivElement | null>;
  edit: EditState | null;
  setEdit: (e: EditState | null) => void;
  activeCell: SheetCell | undefined;
  activeStyle: SheetStyle;
  startEdit: (text: string | null, mode: EditState['mode'], fromBar?: boolean) => void;
  onEditorKey: (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => void;
  pointMode: boolean;
  finishEdit: (move: [number, number] | null) => void;
}) {
  return (
    <div className="flex items-stretch border-b border-border bg-card">
      <input
        aria-label="이름 상자"
        title="이름 상자 — 셀 주소·정의된 이름으로 이동, 새 이름을 치면 선택 범위에 이름 정의"
        className="w-28 border-r border-border bg-transparent px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        value={nameBoxText}
        onChange={(e) => setNameBox(e.target.value)}
        onFocus={(e) => { setNameBox(nameBoxText); e.currentTarget.select(); }}
        onBlur={() => setNameBox(null)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); gotoName(); } if (e.key === 'Escape') { setNameBox(null); gridRef.current?.focus(); } }}
      />
      <span aria-hidden className="flex items-center px-2 text-xs italic text-muted-foreground">fx</span>
      <input
        data-sheet-formula
        aria-label="수식 입력줄"
        className="min-w-0 flex-1 bg-transparent px-2 py-1 text-sm text-foreground focus-visible:outline-none"
        value={edit ? edit.text : editText(activeCell, activeStyle)}
        onFocus={() => { if (!edit) startEdit(null, 'edit', true); else setEdit({ ...edit, fromBar: true }); }}
        onChange={(e) => setEdit(edit ? { ...edit, text: e.target.value, fromBar: true } : null)}
        onKeyDown={onEditorKey}
        onBlur={() => { if (edit?.fromBar && !pointMode) finishEdit(null); }}
      />
    </div>
  );
}
