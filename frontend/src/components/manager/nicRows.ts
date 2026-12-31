// NIC 행(`NicInventoryRow`) 공용 표시·정렬 — NIC 시트(ManagerNicTab)와 튜닝 창(NicNodeSheet)이 함께 쓴다.
import { formatNumber } from '@/lib/utils';
import type { NicInventoryRow, NicLevel } from '@/types';

export const pair = (a: number | null, b: number | null) => (a == null && b == null ? '—' : `${formatNumber(a)} / ${formatNumber(b)}`);
export const isDown = (r: NicInventoryRow) => !!r.operstate && r.operstate !== 'up';

export const NIC_LEVEL_RANK: Record<NicLevel, number> = { critical: 0, warning: 1, info: 2, ok: 3 };
export const NIC_LEVEL_TEXT: Record<NicLevel, string> = {
  critical: 'text-status-critical', warning: 'text-status-warning', info: 'text-status-info', ok: '',
};
export const blank = (v: unknown): v is null | '' => v == null || v === '';

export function compare(a: string | number, b: string | number): number {
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'ko', { numeric: true });
}

/** 노드 → bond0, bond1 … → 본딩 없는 NIC → Iface 순. */
export function byPlace(a: NicInventoryRow, b: NicInventoryRow): number {
  return compare(a.node, b.node)
    || (blank(a.bond) ? 1 : 0) - (blank(b.bond) ? 1 : 0)
    || compare(a.bond ?? '', b.bond ?? '')
    || compare(a.iface, b.iface);
}

/** 셀 강조 — 행 판정 코드가 가리키는 칸만 상태색. */
export function flagLevel(r: NicInventoryRow, ...codes: string[]): NicLevel | null {
  const hit = r.flags.filter((f) => codes.includes(f.code));
  return hit.length ? hit.reduce((m, f) => (NIC_LEVEL_RANK[f.level] < NIC_LEVEL_RANK[m] ? f.level : m), 'ok' as NicLevel) : null;
}
