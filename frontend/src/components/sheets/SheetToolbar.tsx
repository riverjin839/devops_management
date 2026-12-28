import type { Dispatch, SetStateAction } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownAZ, ArrowUpAZ, BarChart3, Bold, Database, Eraser, Filter, Grid2x2, Highlighter, Italic,
  ListChecks, Merge, PaintBucket, Pin, Printer, Redo2, Search, Sigma, Square, BoxSelect, Strikethrough, Table2, Tag, Type,
  Underline, Undo2, WrapText,
} from 'lucide-react';
import type { SheetCheck, SheetStyle } from '@/types';
import { cn } from '@/lib/utils';
import type { Range } from '@/components/sheets/addr';
import { XL_BLACK, XL_WHITE } from '@/components/sheets/excelColors';
import type { WorkbookStore } from '@/components/sheets/store';
import type { WorkTab } from '@/components/sheets/model';
import { FORMATS, SIZES, TB_BTN, TB_ON, TB_SELECT } from '@/components/sheets/sheetEditorConstants';
import type { FindState, Modal } from '@/components/sheets/sheetEditorTypes';

export function SheetToolbar({
  store, tab, anchor, range, activeStyle, fmtValue, knownFmt, ex, activeCheck, find, select, style, toggle, fmtAndSort, toggleFreeze, autoSum, toggleFilter, printSheet, setModal, setFind,
}: {
  store: WorkbookStore;
  tab: WorkTab;
  anchor: { r: number; c: number };
  range: Range;
  activeStyle: SheetStyle;
  fmtValue: string;
  knownFmt: boolean;
  ex: WorkTab['extras'];
  activeCheck: SheetCheck | undefined;
  find: FindState | null;
  select: (r: number, c: number, extend?: boolean) => void;
  style: (patch: Partial<SheetStyle> | null) => void;
  toggle: (k: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap') => void;
  fmtAndSort: (asc: boolean) => void;
  toggleFreeze: () => void;
  autoSum: () => void;
  toggleFilter: () => void;
  printSheet: () => void;
  setModal: (m: Modal) => void;
  setFind: Dispatch<SetStateAction<FindState | null>>;
}) {
  return (
    <div role="toolbar" aria-label="서식 도구" className="flex flex-wrap items-center gap-0.5 border-b border-border bg-card px-2 py-1">
      <button type="button" className={TB_BTN} title="실행 취소 (Ctrl+Z)" aria-label="실행 취소" disabled={!store.canUndo}
        onClick={() => { const p = store.undo(); if (p) select(p.r, p.c); }}><Undo2 className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="다시 실행 (Ctrl+Y)" aria-label="다시 실행" disabled={!store.canRedo}
        onClick={() => { const p = store.redo(); if (p) select(p.r, p.c); }}><Redo2 className="h-4 w-4" /></button>
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <select aria-label="글꼴 크기" title="글꼴 크기" className={TB_SELECT} value={activeStyle.size ?? 11}
        onChange={(e) => style({ size: Number(e.target.value) === 11 ? undefined : Number(e.target.value) })}>
        {SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <button type="button" className={cn(TB_BTN, activeStyle.bold && TB_ON)} title="굵게 (Ctrl+B)" aria-label="굵게" aria-pressed={!!activeStyle.bold} onClick={() => toggle('bold')}><Bold className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, activeStyle.italic && TB_ON)} title="기울임꼴 (Ctrl+I)" aria-label="기울임꼴" aria-pressed={!!activeStyle.italic} onClick={() => toggle('italic')}><Italic className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, activeStyle.underline && TB_ON)} title="밑줄 (Ctrl+U)" aria-label="밑줄" aria-pressed={!!activeStyle.underline} onClick={() => toggle('underline')}><Underline className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, activeStyle.strike && TB_ON)} title="취소선 (Ctrl+5)" aria-label="취소선" aria-pressed={!!activeStyle.strike} onClick={() => toggle('strike')}><Strikethrough className="h-4 w-4" /></button>
      <label className={cn(TB_BTN, 'relative cursor-pointer focus-within:ring-2 focus-within:ring-ring')} title="글꼴 색">
        <Type className="h-4 w-4" aria-hidden />
        <input type="color" aria-label="글꼴 색" className="absolute inset-0 cursor-pointer opacity-0" value={activeStyle.color ?? XL_BLACK}
          onChange={(e) => style({ color: e.target.value.toUpperCase() })} />
      </label>
      <label className={cn(TB_BTN, 'relative cursor-pointer focus-within:ring-2 focus-within:ring-ring')} title="채우기 색">
        <PaintBucket className="h-4 w-4" aria-hidden />
        <input type="color" aria-label="채우기 색" className="absolute inset-0 cursor-pointer opacity-0" value={activeStyle.fill ?? XL_WHITE}
          onChange={(e) => style({ fill: e.target.value.toUpperCase() })} />
      </label>
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <button type="button" className={cn(TB_BTN, activeStyle.h === 'left' && TB_ON)} title="왼쪽 맞춤" aria-label="왼쪽 맞춤" onClick={() => style({ h: activeStyle.h === 'left' ? undefined : 'left' })}><AlignLeft className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, activeStyle.h === 'center' && TB_ON)} title="가운데 맞춤" aria-label="가운데 맞춤" onClick={() => style({ h: activeStyle.h === 'center' ? undefined : 'center' })}><AlignCenter className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, activeStyle.h === 'right' && TB_ON)} title="오른쪽 맞춤" aria-label="오른쪽 맞춤" onClick={() => style({ h: activeStyle.h === 'right' ? undefined : 'right' })}><AlignRight className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, activeStyle.wrap && TB_ON)} title="텍스트 줄 바꿈" aria-label="텍스트 줄 바꿈" aria-pressed={!!activeStyle.wrap} onClick={() => toggle('wrap')}><WrapText className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, tab.merges.some((m) => m.r === anchor.r && m.c === anchor.c) && TB_ON)} title="병합하고 가운데 맞춤" aria-label="병합" onClick={() => { store.toggleMerge(range); }}><Merge className="h-4 w-4" /></button>
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <select aria-label="표시 형식" title="표시 형식" className={cn(TB_SELECT, 'w-28')} value={fmtValue}
        onChange={(e) => style({ fmt: e.target.value || undefined })}>
        {FORMATS.map(([label, f]) => <option key={label} value={f}>{label}</option>)}
        {!knownFmt && <option value={fmtValue}>사용자 지정 · {fmtValue}</option>}
      </select>
      <button type="button" className={cn(TB_BTN, 'w-auto px-1.5 text-xs')} title="소수 자릿수 늘림" aria-label="소수 자릿수 늘림"
        onClick={() => style({ fmt: /\.0*/.test(fmtValue) ? fmtValue.replace(/\.(0*)/, '.$10') : `${fmtValue && fmtValue !== '@' ? fmtValue.replace(/(0)([^0]*)$/, '$1.0$2') : '0.0'}` })}>.0+</button>
      <button type="button" className={cn(TB_BTN, 'w-auto px-1.5 text-xs')} title="소수 자릿수 줄임" aria-label="소수 자릿수 줄임"
        onClick={() => style({ fmt: fmtValue.replace(/\.0(0*)/, (_m, rest: string) => (rest ? `.${rest}` : '')) || undefined })}>.0−</button>
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <button type="button" className={TB_BTN} title="모든 테두리" aria-label="모든 테두리" onClick={() => store.applyBorder(range, 'all')}><Grid2x2 className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="바깥쪽 테두리" aria-label="바깥쪽 테두리" onClick={() => store.applyBorder(range, 'outer')}><Square className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="테두리 없음" aria-label="테두리 없음" onClick={() => store.applyBorder(range, 'none')}><BoxSelect className="h-4 w-4" /></button>
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <button type="button" className={TB_BTN} title="오름차순 정렬" aria-label="오름차순 정렬" onClick={() => fmtAndSort(true)}><ArrowDownAZ className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="내림차순 정렬" aria-label="내림차순 정렬" onClick={() => fmtAndSort(false)}><ArrowUpAZ className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, (tab.freeze.rows || tab.freeze.cols) ? TB_ON : '')} title={tab.freeze.rows || tab.freeze.cols ? '틀 고정 취소' : '틀 고정 — 선택한 칸 위·왼쪽을 고정'} aria-label="틀 고정" onClick={toggleFreeze}><Pin className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="자동 합계 (Alt+=)" aria-label="자동 합계" onClick={autoSum}><Sigma className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="서식 지우기" aria-label="서식 지우기" onClick={() => style(null)}><Eraser className="h-4 w-4" /></button>
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <button type="button" className={cn(TB_BTN, ex.filter && TB_ON)} title={ex.filter ? '필터 해제' : '필터 — 머리글 행에 ▼'} aria-label="필터" aria-pressed={!!ex.filter} onClick={toggleFilter}><Filter className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, (ex.conds?.length ?? 0) > 0 && TB_ON)} title="조건부 서식" aria-label="조건부 서식" onClick={() => setModal('cond')}><Highlighter className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, activeCheck && TB_ON)} title="데이터 유효성(목록)" aria-label="데이터 유효성" onClick={() => setModal('check')}><ListChecks className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="차트 삽입" aria-label="차트 삽입" onClick={() => setModal('chart')}><BarChart3 className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="피벗 테이블 — 새 시트" aria-label="피벗 테이블" onClick={() => setModal('pivot')}><Table2 className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title="PEP 데이터 — 클러스터·노드 목록을 새 시트로" aria-label="PEP 데이터" onClick={() => setModal('pep')}><Database className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, store.names.length > 0 && TB_ON)} title="이름 관리자" aria-label="이름 관리자" onClick={() => setModal('names')}><Tag className="h-4 w-4" /></button>
      <button type="button" className={cn(TB_BTN, find && TB_ON)} title="찾기 (Ctrl+F) · 바꾸기 (Ctrl+H)" aria-label="찾기" onClick={() => setFind((f) => (f ? null : { replace: false, opts: null, i: -1 }))}><Search className="h-4 w-4" /></button>
      <button type="button" className={TB_BTN} title={ex.print ? `인쇄 (Ctrl+P) — 인쇄 영역 ${ex.print}` : '인쇄 (Ctrl+P) — PDF 로 저장 가능'} aria-label="인쇄" onClick={printSheet}><Printer className="h-4 w-4" /></button>
    </div>
  );
}
