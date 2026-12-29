import { MODE_HOME, type ClusterMode } from './clusterHref';

/** 지역(ZONE) = `Cluster.region`. 값이 없는 클러스터는 한 묶음으로 모은다. */
export const NO_ZONE = '미지정';
/** `?zone=all` — 지역을 나누지 않고 전체 클러스터. */
export const ALL_ZONES = 'all';

type Zoned = { region?: string | null };

export const zoneOf = (c: Zoned): string => c.region?.trim() || NO_ZONE;

/** 지역별 묶음 — 설정 목록 순서, 목록에 없는 지역은 이름순으로 그 뒤, 미지정은 맨 끝. */
export function groupByZone<T extends Zoned>(clusters: T[], order: string[]): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const c of clusters) map.set(zoneOf(c), [...(map.get(zoneOf(c)) ?? []), c]);
  const rank = (z: string) => (z === NO_ZONE ? order.length + 1 : order.includes(z) ? order.indexOf(z) : order.length);
  return [...map.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

export const zoneHref = (mode: ClusterMode, zone: string) => `${MODE_HOME[mode]}?zone=${encodeURIComponent(zone)}`;
