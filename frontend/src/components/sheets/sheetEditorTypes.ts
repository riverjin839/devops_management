import type { SheetCellValue } from '@/types';
import type { FindOpts } from './features';

export interface EditState { r: number; c: number; text: string; mode: 'enter' | 'edit'; fromBar: boolean }
export interface Menu { x: number; y: number; axis?: 'row' | 'col' }
export type Modal = 'format' | 'note' | 'cond' | 'check' | 'names' | 'pivot' | 'chart' | 'pep' | null;
export type CellVal = SheetCellValue | null;
export interface TabMenu { x: number; y: number; i: number }
export type FindState = { replace: boolean; opts: FindOpts | null; i: number };
export type MenuItemFn = (label: string, fn: () => void, shortcut?: string) => JSX.Element;
