import { format as d3format, nice as d3nice, ticks as d3ticks } from 'd3';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

/** 세 자리마다 쉼표, 소수 자릿수 고정. */
const fixed = (v: number, digits: number) => v.toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** 단위를 알면 사람이 읽기 좋은 형태로. 모르면 SI 접두어. */
export function formatValue(v: number | null | undefined, unit = ''): string {
  if (v == null || !Number.isFinite(v)) return '—';
  switch (unit) {
    case 'bytes': {
      const a = Math.abs(v);
      if (a >= GiB) return `${fixed(v / GiB, 2)} GiB`;
      if (a >= MiB) return `${fixed(v / MiB, 0)} MiB`;
      return `${fixed(v / 1024, 0)} KiB`;
    }
    case 'cores':
      return `${fixed(v, 2)} cores`;
    case 'ms':
      return `${fixed(v, 0)} ms`;
    case 'percent':
      return `${v.toFixed(1)}%`;
    case 'rps':
      return `${fixed(v, 0)} rps`;
    case '':
      return d3format('~s')(v);
    default:
      return `${d3format('~s')(v)} ${unit}`;
  }
}

/** 축 눈금용 — 단위 없이 짧게 */
export function axisFormatter(unit = ''): (v: number) => string {
  if (unit === 'bytes') return (v) => (v === 0 ? '0' : Math.abs(v) >= GiB ? `${(+(v / GiB).toFixed(2)).toLocaleString('ko-KR')}G` : `${fixed(v / MiB, 0)}M`);
  if (unit === 'cores') return (v) => fixed(v, 1);
  if (unit === 'percent') return (v) => `${v}%`;
  return d3format('~s');
}

const dtf = new Intl.DateTimeFormat('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const tf = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

export const fmtDateTime = (t: number) => dtf.format(t);
export const fmtTime = (t: number) => tf.format(t);

export function fmtDuration(msec: number): string {
  const m = Math.round(msec / 60000);
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}시간 ${m % 60}분` : `${h}시간`;
}

/** 바이트는 GiB/MiB 단위로 반올림된 눈금이 읽기 쉽다 (954M 대신 1G) */
const byteStep = (lo: number, hi: number) => (Math.max(Math.abs(lo), Math.abs(hi)) >= GiB ? GiB : MiB);

export function niceDomain(lo: number, hi: number, count: number, unit = ''): [number, number] {
  const s = unit === 'bytes' ? byteStep(lo, hi) : 1;
  const [a, b] = d3nice(lo / s, hi / s, count);
  return [a * s, b * s];
}

export function ticksFor(lo: number, hi: number, count: number, unit = ''): number[] {
  const s = unit === 'bytes' ? byteStep(lo, hi) : 1;
  return d3ticks(lo / s, hi / s, count).map((t) => t * s);
}
