/**
 * 카토그램용 리전 변환.
 * 주요 클라우드 리전의 대략적 좌표(리전이 있는 도시)를 내장하고, 없는 리전은 스펙의 coordinates 로 받는다.
 */
import { forceCollide, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3';
import type { RegionDatum } from '../core/spec';

/** [경도, 위도, 표시 이름] */
export const REGION_COORDS: Record<string, [number, number, string]> = {
  // AWS
  'us-east-1': [-77.46, 38.95, 'N. Virginia'],
  'us-east-2': [-83.0, 40.0, 'Ohio'],
  'us-west-1': [-121.9, 37.4, 'N. California'],
  'us-west-2': [-119.7, 45.8, 'Oregon'],
  'ca-central-1': [-73.6, 45.5, 'Montreal'],
  'sa-east-1': [-46.6, -23.5, 'São Paulo'],
  'eu-west-1': [-6.3, 53.3, 'Ireland'],
  'eu-west-2': [-0.1, 51.5, 'London'],
  'eu-west-3': [2.35, 48.86, 'Paris'],
  'eu-central-1': [8.68, 50.11, 'Frankfurt'],
  'eu-north-1': [18.07, 59.33, 'Stockholm'],
  'eu-south-1': [9.19, 45.46, 'Milan'],
  'ap-northeast-1': [139.69, 35.69, 'Tokyo'],
  'ap-northeast-2': [126.98, 37.57, 'Seoul'],
  'ap-northeast-3': [135.5, 34.69, 'Osaka'],
  'ap-southeast-1': [103.82, 1.35, 'Singapore'],
  'ap-southeast-2': [151.21, -33.87, 'Sydney'],
  'ap-south-1': [72.88, 19.08, 'Mumbai'],
  'ap-east-1': [114.17, 22.32, 'Hong Kong'],
  'me-south-1': [50.58, 26.07, 'Bahrain'],
  'af-south-1': [18.42, -33.92, 'Cape Town'],
  // Google Cloud
  'us-central1': [-95.86, 41.26, 'Iowa'],
  'us-east1': [-80.0, 33.2, 'S. Carolina'],
  'us-east4': [-77.5, 39.0, 'N. Virginia'],
  'us-west1': [-121.2, 45.6, 'Oregon'],
  'europe-west1': [3.8, 50.45, 'Belgium'],
  'europe-west2': [-0.1, 51.5, 'London'],
  'europe-west3': [8.68, 50.11, 'Frankfurt'],
  'europe-west4': [6.8, 53.4, 'Netherlands'],
  'asia-northeast1': [139.69, 35.69, 'Tokyo'],
  'asia-northeast2': [135.5, 34.69, 'Osaka'],
  'asia-northeast3': [126.98, 37.57, 'Seoul'],
  'asia-east1': [120.5, 24.05, 'Taiwan'],
  'asia-southeast1': [103.82, 1.35, 'Singapore'],
  'asia-south1': [72.88, 19.08, 'Mumbai'],
  'australia-southeast1': [151.21, -33.87, 'Sydney'],
  'southamerica-east1': [-46.6, -23.5, 'São Paulo'],
  // Azure
  koreacentral: [126.98, 37.57, 'Seoul'],
  koreasouth: [129.08, 35.18, 'Busan'],
  japaneast: [139.69, 35.69, 'Tokyo'],
  japanwest: [135.5, 34.69, 'Osaka'],
  eastus: [-78.4, 37.4, 'Virginia'],
  westus2: [-119.85, 47.23, 'Washington'],
  westeurope: [4.9, 52.37, 'Netherlands'],
  northeurope: [-6.3, 53.3, 'Ireland'],
  southeastasia: [103.82, 1.35, 'Singapore'],
  eastasia: [114.17, 22.32, 'Hong Kong'],
  centralindia: [73.86, 18.52, 'Pune'],
  australiaeast: [151.21, -33.87, 'Sydney'],
};

export function lookupRegion(id: string, overrides: Record<string, [number, number]>): { lon: number; lat: number; label: string } | null {
  const o = overrides[id];
  if (o) return { lon: o[0], lat: o[1], label: id };
  const b = REGION_COORDS[id];
  return b ? { lon: b[0], lat: b[1], label: b[2] } : null;
}

/** 리전별 값 → RegionDatum (좌표 모르는 리전은 unclassified) */
export function toRegions(
  sizes: Map<string, number>,
  colors: Map<string, number>,
  overrides: Record<string, [number, number]>,
  details?: Map<string, string>,
): { regions: RegionDatum[]; unclassified: { id: string; size: number }[] } {
  const regions: RegionDatum[] = [];
  const unclassified: { id: string; size: number }[] = [];
  for (const [id, size] of sizes) {
    if (size <= 0) continue;
    const c = lookupRegion(id, overrides);
    if (!c) unclassified.push({ id, size });
    else regions.push({ id, label: c.label, lon: c.lon, lat: c.lat, size, color: colors.get(id) ?? null, detail: details?.get(id) });
  }
  regions.sort((a, b) => b.size - a.size);
  unclassified.sort((a, b) => b.size - a.size);
  return { regions, unclassified };
}

export const UNLABELED = '(region 라벨 없음)';

export interface NodeLike {
  metadata?: { name?: string; labels?: Record<string, string> };
  spec?: { unschedulable?: boolean };
}
export interface PlacedPodLike {
  spec?: { nodeName?: string };
}

/** 노드 region 라벨 + Pod 배치 → 리전별 Pod 수·노드 수 */
export function aggregateNodes(
  nodes: readonly NodeLike[],
  pods: readonly PlacedPodLike[],
  regionLabel: string,
): { pods: Map<string, number>; nodes: Map<string, number>; regionOfNode: Map<string, string> } {
  const regionOfNode = new Map<string, string>();
  const nodeCount = new Map<string, number>();
  for (const n of nodes) {
    const r = n.metadata?.labels?.[regionLabel] ?? UNLABELED;
    if (n.metadata?.name) regionOfNode.set(n.metadata.name, r);
    nodeCount.set(r, (nodeCount.get(r) ?? 0) + 1);
  }
  const podCount = new Map<string, number>();
  for (const p of pods) {
    const node = p.spec?.nodeName;
    if (!node) continue; // 아직 배치 안 된 Pod
    const r = regionOfNode.get(node) ?? UNLABELED;
    podCount.set(r, (podCount.get(r) ?? 0) + 1);
  }
  return { pods: podCount, nodes: nodeCount, regionOfNode };
}

/** 노드 단위 값 → 리전 평균 */
export function averageByRegion(values: { node: string; value: number }[], regionOfNode: Map<string, string>): Map<string, number> {
  const acc = new Map<string, [number, number]>();
  for (const { node, value } of values) {
    const r = regionOfNode.get(node);
    if (!r || !Number.isFinite(value)) continue;
    const a = acc.get(r) ?? [0, 0];
    acc.set(r, [a[0] + value, a[1] + 1]);
  }
  return new Map([...acc].map(([r, [s, n]]) => [r, s / n]));
}

/**
 * Dorling 배치: 원을 원래 위치로 끌어당기면서 겹치지 않게 민다.
 * d3-force 의 기본 난수원은 결정적이라 같은 입력이면 같은 배치가 나온다.
 */
export function dorling<T extends { x0: number; y0: number; r: number }>(items: T[], bounds: { w: number; h: number }, ticks = 300): (T & { x: number; y: number })[] {
  type N = T & SimulationNodeDatum & { x: number; y: number };
  const nodes = items.map((d) => ({ ...d, x: d.x0, y: d.y0 })) as N[];
  const sim = forceSimulation<N>(nodes)
    .force('x', forceX<N>((d) => d.x0).strength(0.08))
    .force('y', forceY<N>((d) => d.y0).strength(0.08))
    .force('collide', forceCollide<N>((d) => d.r + 2).strength(0.9).iterations(3))
    .stop();
  for (let i = 0; i < ticks; i++) {
    sim.tick();
    for (const n of nodes) {
      n.x = Math.max(n.r + 2, Math.min(bounds.w - n.r - 2, n.x));
      n.y = Math.max(n.r + 2, Math.min(bounds.h - n.r - 2, n.y));
    }
  }
  return nodes;
}
