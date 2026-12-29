import { formatNumber } from '@/lib/utils';
import type { BenchLevel, BenchOp, BenchResultRow, BenchRunRow, BenchStatus } from '@/types';

export const LEVEL_NAME: Record<BenchLevel, string> = { light: '가벼움', standard: '표준', heavy: '강함' };
export const LEVELS = Object.keys(LEVEL_NAME) as BenchLevel[];
export const BENCH_STATUS: Record<BenchStatus, string> = { waiting: '차례 대기', queued: '대기', running: '실행 중', cancelling: '중지하는 중', done: '완료', failed: '실패', cancelled: '중지됨' };
export const OP_NAME: Record<BenchOp, string> = { '<=': '이하', '>=': '이상', '==': '같음' };

const num = (v: number) => (Number.isInteger(v) ? formatNumber(v) : v.toLocaleString('ko-KR', { maximumFractionDigits: 3 }));
export const valueText = (v: number | null, unit = '') => (v === null ? '—' : `${num(v)}${unit ? ` ${unit}` : ''}`);
export const limitText = (r: Pick<BenchResultRow, 'op' | 'limit' | 'unit'>) => (r.op && r.limit !== null ? `${valueText(r.limit, r.unit)}${r.op === '==' ? '' : ` ${OP_NAME[r.op]}`}` : '—');
/** 끝난 시험은 판정, 아니면 상태. */
export const verdictText = (r: BenchRunRow) => (r.status !== 'done' ? BENCH_STATUS[r.status] : r.verdict === 'fail' ? '미달' : r.verdict === 'pass' ? '정상' : '기준 없음');
export const isBenchEnded = (s: BenchStatus) => s === 'done' || s === 'failed' || s === 'cancelled';
export const isBadBench = (r: BenchRunRow) => r.status === 'failed' || r.verdict === 'fail';
/** 이전 대비(%) — 비교할 값이 없으면 null. */
export const change = (r: BenchResultRow) => (r.value === null || !r.previous ? null : ((r.value - r.previous) / r.previous) * 100);
