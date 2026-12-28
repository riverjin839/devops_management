// K8S 자원 관리 화면 공용 포맷/판정 헬퍼 — 페이지·뷰 컴포넌트가 함께 쓴다.
import { formatNumber } from '@/lib/utils';
import type { AllocNodeRow } from '@/types';

// 분모(whole)가 0/음수면(allocatable 미상 등) 비율을 알 수 없다 — 0%(정상처럼 보임)로
// 위장하지 않고 null 로 구분해 호출부가 "—" 를 표시하게 한다.
export const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);
export const pctText = (part: number, whole: number): string => {
  const r = ratio(part, whole);
  return r == null ? '—' : `${Math.round(r * 100)}%`;
};
// 코어/밀리코어 단위를 스스로 표기(호출부가 "코어"를 따로 덧붙이면 "500m 코어"처럼 겹친다).
// 음수(과할당 slack)도 부호를 보존해 그대로 표시한다.
export const fmtCores = (m: number): string => {
  const sign = m < 0 ? '-' : '';
  const abs = Math.abs(m);
  return abs >= 1000 ? `${sign}${formatNumber(abs / 1000, 1)}코어` : `${sign}${abs}m`;
};
export const fmtGi = (b: number): string => {
  const sign = b < 0 ? '-' : '';
  const abs = Math.abs(b);
  const gi = abs / 1024 ** 3;
  if (gi >= 1) return `${sign}${formatNumber(gi, 1)}Gi`;
  const mi = abs / 1024 ** 2;
  return `${sign}${formatNumber(mi, 0)}Mi`;
};
/** CSV 셀용 — 화면 표기에서 천 단위 쉼표를 뺀다(D-334). */
export const csvQty = (s: string | null) => (s ?? '').replace(/,/g, '');
export const fmtN = (n: number) => n.toLocaleString();
// 과할당 노드는 slack(alloc-req) 이 음수가 될 수 있다 — 초록 "여유"로 표시하면 실제로는
// 부족한 노드가 정상처럼 보인다. 부호에 따라 라벨/색을 함께 바꾼다.
export const slackLabel = (m: number) => (m < 0 ? '부족' : '여유');
export const slackCls = (m: number) => (m < 0 ? 'text-status-critical' : 'text-foreground');

/** 효율 판정: 사용량/request 비율 → 배지. usage 없으면 null.
 * 임계값(30%/105%)은 UtilPct 와 반드시 동일해야 한다 — 한쪽은 반올림 정수, 한쪽은 원시
 * 비율로 비교하면 같은 값에서 배지 색과 R% 색이 어긋난다(예: r=1.052 일 때 배지=위험,
 * R%=105%=정상으로 보이는 문제). 둘 다 반올림 전 비율로 비교하도록 통일한다. */
export type EffKind = 'over' | 'ok' | 'under' | null;
export function efficiency(reqM: number, usageM: number | null): EffKind {
  if (usageM == null || reqM <= 0) return null;
  const r = usageM / reqM;
  if (r < 0.3) return 'over';       // request 과대(낭비)
  if (r > 1.05) return 'under';     // 실사용이 request 초과(위험)
  return 'ok';
}
const EFF_RANK: Record<Exclude<EffKind, null>, number> = { under: 2, over: 1, ok: 0 };
/** CPU·MEM 각각 판정해 더 나쁜 쪽(사용 초과 > request 과대 > 적정). 둘이 다르면 해당 자원 이름(res)을 함께 준다 —
 *  CPU 만 보면 메모리 사용 초과(OOM 위험)가 "적정" 으로 가려진다. */
export function worstEfficiency(cpuReqM: number, cpuUseM: number | null, memReqB: number, memUseB: number | null):
  { kind: EffKind; res: 'CPU' | 'MEM' | null } {
  const cpu = efficiency(cpuReqM, cpuUseM);
  const mem = efficiency(memReqB, memUseB);
  if (!cpu && !mem) return { kind: null, res: null };
  if (!mem || (cpu && EFF_RANK[cpu] >= EFF_RANK[mem])) return { kind: cpu, res: cpu === mem ? null : 'CPU' };
  return { kind: mem, res: 'MEM' };
}
export const EFF_BADGE: Record<Exclude<EffKind, null>, { label: string; cls: string }> = {
  // 낭비는 비용 문제이지 장애 위험이 아니다 — 주황을 쓰지 않고 글자(라벨)와 진한 테두리로 구분한다.
  over: { label: 'request 과대', cls: 'bg-secondary text-foreground border-foreground/30' },
  ok: { label: '적정', cls: 'bg-secondary text-muted-foreground border-border' },
  under: { label: '사용 초과', cls: 'bg-status-critical/10 text-status-critical border-status-critical/30' },
};

// 사용률(util): k9s 의 %R / %L. 분류는 표시용 반올림 %가 아니라 원시 비율로 판정한다.
export const utilRatio = (usage: number | null, base: number): number | null =>
  usage == null || base <= 0 ? null : usage / base;
// 표시/CSV 용 반올림 % — 색상 분류는 utilRatio(원시 비율)로 하고, 이건 오직 보여주기용.
export const utilPct = (usage: number | null, base: number): number | null => {
  const r = utilRatio(usage, base);
  return r == null ? null : Math.round(r * 100);
};

// ── 노드 위험도 — 장애 대응 시 "먼저 볼 노드" 를 위로 올리는 기준 ─────────────────
// 할당 가능량 대비 request·실사용 중 가장 빡빡한 비율. 1 을 넘으면 과할당/과사용.
export function nodeRisk(n: AllocNodeRow): number {
  const rs = [ratio(n.cpuReqM, n.cpuAllocM), ratio(n.memReqB, n.memAllocB),
    n.cpuUsageM == null ? null : ratio(n.cpuUsageM, n.cpuAllocM), n.memUsageB == null ? null : ratio(n.memUsageB, n.memAllocB)];
  return Math.max(0, ...rs.filter((r): r is number => r != null));
}
/** "문제 노드" — 과할당(여유 음수) · 실사용이 request 의 105% 초과 · limit 의 90% 이상 · cordon. 배지와 같은 임계를 쓴다. */
export function isProblemNode(n: AllocNodeRow): boolean {
  if (n.cpuSlackM < 0 || n.memSlackB < 0 || n.unschedulable) return true;
  const hot = (u: number | null, req: number, lim: number) => {
    const r = utilRatio(u, req); const l = utilRatio(u, lim);
    return (r != null && r > 1.05) || (l != null && l >= 0.9);
  };
  return hot(n.cpuUsageM, n.cpuReqM, n.cpuLimM) || hot(n.memUsageB, n.memReqB, n.memLimB);
}

export function csvCluster(name: string | undefined): string {
  // 파일명에 안전한 문자만 남긴다. `\w` 는 ASCII 전용이라 한글 클러스터명이 전부 "-" 로
  // 무너져 파일명이 "k8s-alloc-nodes---2026-07-30.csv" 처럼 뭉개졌다 — 유니코드 문자/숫자는
  // 보존하고 구분자/특수문자만 치환한다.
  return (name || 'cluster').trim().replace(/[^\p{L}\p{N}._-]+/gu, '-') || 'cluster';
}
// 로컬(KST 등) 날짜 — UTC 기준(toISOString)이면 자정 이전 내보내기가 하루 밀려 찍힌다.
export const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** 노드 수에 따라 한 행에 표시할 컬럼 수를 동적으로 계산 */
export function calcGridCols(count: number): number {
  if (count <= 1) return 1;
  if (count <= 2) return 2;
  if (count <= 4) return 2;
  if (count <= 6) return 3;
  if (count <= 9) return 3;
  if (count <= 12) return 4;
  if (count <= 16) return 4;
  if (count <= 20) return 5;
  return 6;
}
