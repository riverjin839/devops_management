import type { CheckMatrixCell, CheckMatrixGrid, CheckMatrixItem } from '@/types';
import type { HeatmapColorKey } from '@/stores/checkHeatmapStore';

/** 셀 상태 — 상태형(값 없음) 항목의 위험은 `fail`(비정상), 지표형 항목은 `warn`/`crit`. 결과 없음은 `none`. */
export type HeatmapState = HeatmapColorKey | 'none';

export const STATE_LABEL: Record<HeatmapState, string> = {
  ok: '정상',
  warn: '경고',
  crit: '위험',
  fail: '비정상',
  none: '결과 없음',
};

/** 색 설정 화면의 설명 — 어떤 항목에 쓰이는 색인지. */
export const COLOR_HINT: Record<HeatmapColorKey, string> = {
  ok: '모든 항목',
  warn: '지표형 항목 — 경고 임계치 초과',
  crit: '지표형 항목 — 위험 임계치 초과',
  fail: '상태형 항목 — 실패',
};

/** 사용자 지정 색이 없을 때 쓰는 테마 토큰. */
export const DEFAULT_COLOR_VAR: Record<HeatmapColorKey, string> = {
  ok: 'hsl(var(--status-healthy))',
  warn: 'hsl(var(--status-warning))',
  crit: 'hsl(var(--status-critical))',
  fail: 'hsl(var(--status-critical))',
};

/** 단위나 값이 있으면 지표형(임계치로 경고·위험 판정), 아니면 상태형(정상·비정상). */
export function isMetricItem(item: CheckMatrixItem, cell?: CheckMatrixCell): boolean {
  return Boolean(item.unit) || (cell?.value ?? null) !== null;
}

export function cellState(item: CheckMatrixItem, cell: CheckMatrixCell | undefined): HeatmapState {
  if (!cell || !cell.hasResult || !cell.status || cell.status === 'pending') return 'none';
  if (cell.status === 'healthy') return 'ok';
  if (cell.status === 'warning') return 'warn';
  return isMetricItem(item, cell) ? 'crit' : 'fail';
}

const CATEGORY_ORDER = ['k8s', 'network', 'storage', 'os', 'app'];
const CATEGORY_LABEL: Record<string, string> = {
  k8s: 'K8S', network: '네트워크', storage: '스토리지', os: 'OS', app: '애플리케이션',
};
const UNCATEGORIZED = '__none__';

export interface HeatmapGroup {
  key: string;
  label: string;
  items: CheckMatrixItem[];
}

/** 점검 매트릭스와 같은 기준으로 영역(category) 그룹을 만든다 — 비활성 항목은 뺀다. */
export function groupItems(items: CheckMatrixItem[]): HeatmapGroup[] {
  const map = new Map<string, HeatmapGroup>();
  for (const item of [...items].filter((i) => i.enabled).sort((a, b) => a.sortOrder - b.sortOrder)) {
    const raw = item.category?.trim() ?? '';
    const key = raw ? raw.toLowerCase() : UNCATEGORIZED;
    if (!map.has(key)) {
      map.set(key, { key, label: key === UNCATEGORIZED ? '미분류' : (CATEGORY_LABEL[key] ?? raw), items: [] });
    }
    map.get(key)!.items.push(item);
  }
  const rank = (k: string) => {
    if (k === UNCATEGORIZED) return Number.MAX_SAFE_INTEGER;
    const i = CATEGORY_ORDER.indexOf(k);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  return [...map.values()].sort((a, b) => rank(a.key) - rank(b.key) || a.label.localeCompare(b.label));
}

/** 그리드에서 가장 최근 점검 시각(ISO) — 결과가 하나도 없으면 null. */
export function lastCheckedAt(grid: CheckMatrixGrid): string | null {
  let latest: string | null = null;
  for (const row of Object.values(grid.cells)) {
    for (const cell of Object.values(row)) {
      if (cell.checkedAt && (!latest || cell.checkedAt > latest)) latest = cell.checkedAt;
    }
  }
  return latest;
}

/** 그리드 치수(px) — 계산과 마크업이 같은 값을 쓴다. */
export const HM = {
  head: 118,
  group: 22,
  gap: 4,
  count: 44,
  pad: 12,
  min: 8,
  max: 120,
} as const;
