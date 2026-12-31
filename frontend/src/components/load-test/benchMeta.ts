import { formatNumber } from '@/lib/utils';
import type { BenchClusterRow, BenchLevel, BenchOp, BenchOverview, BenchResultRow, BenchRunRow, BenchStatus } from '@/types';

export const LEVEL_NAME: Record<BenchLevel, string> = { light: '가벼움', standard: '표준', heavy: '강함' };
export const LEVELS = Object.keys(LEVEL_NAME) as BenchLevel[];
export const BENCH_STATUS: Record<BenchStatus, string> = { waiting: '차례 대기', queued: '대기', running: '실행 중', cancelling: '중지하는 중', done: '완료', failed: '실패', cancelled: '중지됨' };
export const OP_NAME: Record<BenchOp, string> = { '<=': '이하', '>=': '이상', '==': '같음' };

const num = (v: number) => (Number.isInteger(v) ? formatNumber(v) : v.toLocaleString('ko-KR', { maximumFractionDigits: 3 }));
export const valueText = (v: number | null, unit = '') => (v === null ? '—' : `${num(v)}${unit ? ` ${unit}` : ''}`);
export const limitText = (r: Pick<BenchResultRow, 'op' | 'limit' | 'unit'>) => (r.op && r.limit !== null ? `${valueText(r.limit, r.unit)}${r.op === '==' ? '' : ` ${OP_NAME[r.op]}`}` : '—');
/** 끝난 테스트는 판정, 아니면 상태. */
export const verdictText = (r: BenchRunRow) => (r.status !== 'done' ? BENCH_STATUS[r.status] : r.verdict === 'fail' ? '미달' : r.verdict === 'pass' ? '정상' : '기준 없음');
export const isBenchEnded = (s: BenchStatus) => s === 'done' || s === 'failed' || s === 'cancelled';
export const isBadBench = (r: BenchRunRow) => r.status === 'failed' || r.verdict === 'fail';
/** 이전 대비(%) — 비교할 값이 없으면 null. */
export const change = (r: BenchResultRow) => (r.value === null || !r.previous ? null : ((r.value - r.previous) / r.previous) * 100);

export const ADMIN_HINT = '운영 클러스터의 부하 테스트는 관리자만 할 수 있습니다(운영레벨이 비어 있어도 운영으로 봅니다)';
export const shortVersion = (v: string | null | undefined) => v?.replace(/^v/, '').replace(/\+.*$/, '') ?? '—';
/** 구축을 마친 뒤에 돌린 마지막 묶음. */
export const suiteAfter = (o: BenchOverview | undefined, builtAt: string | null) => (o?.lastSuite && (!builtAt || o.lastSuite.createdAt > builtAt) ? o.lastSuite : null);

/** 클러스터 한 줄 요약 — 미달·실패가 있으면 그 수. */
export function clusterBench(c: BenchClusterRow): { state: 'bad' | 'live' | 'none' | 'ok'; text: string } {
  const runs = c.tests.flatMap((t) => (t.last ? [t.last] : []));
  const bad = runs.filter(isBadBench).length;
  if (runs.length === 0) return { state: 'none', text: '안 함' };
  if (runs.some((r) => !isBenchEnded(r.status))) return { state: 'live', text: '테스트 중' };
  return bad ? { state: 'bad', text: `미달 ${formatNumber(bad)}` } : { state: 'ok', text: '미달 없음' };
}
