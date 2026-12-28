// 노드 메트릭 표시 — 단위에 맞춘 값 글자와 이상일 때만 쓰는 글자색.
import type { NodeMetricLevel, NodeMetricValue } from '@/types';
import { LEVEL_TEXT } from '@/components/manager/shared';

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];

const short = (v: number) => {
  const digits = Number.isInteger(v) || Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : 3;
  return v.toLocaleString('ko-KR', { maximumFractionDigits: digits });
};

export function fmtMetric(v: number | null | undefined, unit: string): string {
  if (v == null) return '—';
  if (unit.startsWith('bytes')) {
    let n = v;
    let i = 0;
    while (Math.abs(n) >= 1024 && i < BYTE_UNITS.length - 1) { n /= 1024; i += 1; }
    return `${short(n)} ${BYTE_UNITS[i]}${unit.slice(5)}`;
  }
  if (unit === '초' && v >= 60) {
    const d = Math.floor(v / 86400);
    const h = Math.floor((v % 86400) / 3600);
    return d ? `${d}일 ${h}시간` : h ? `${h}시간 ${Math.floor((v % 3600) / 60)}분` : `${Math.floor(v / 60)}분`;
  }
  return unit === '%' ? `${v.toFixed(1)}%` : unit ? `${short(v)} ${unit}` : short(v);
}

export const levelText = (l: NodeMetricLevel | null) => (l ? LEVEL_TEXT[l] : 'text-muted-foreground');

export const valueTitle = (v: NodeMetricValue) => v.error ?? (v.instance || undefined);
