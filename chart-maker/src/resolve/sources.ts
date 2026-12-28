/**
 * 데이터 원천 인터페이스와 순수 보조 함수 — 브라우저에서도 쓸 수 있게 Node 전용 모듈(fs, @kubernetes/client-node)을
 * 가져오지 않는다. 서버 커넥터(server/connectors/*)와 PEP 화면의 원천 어댑터가 모두 이 인터페이스를 구현한다.
 */
import type { Sample } from '../transforms/ohlc';
import type { ArgoAppLike, EventLike, JobLike } from '../transforms/intervals';
import type { OwnedLike, PodLike } from '../transforms/tree';
import type { NetworkPolicyLike } from '../transforms/flows';
import type { NodeLike } from '../transforms/regions';
import type { ParsedDoc } from '../transforms/docs';

/* ───────── Prometheus ───────── */

export interface PromSeries {
  metric: Record<string, string>;
  values: Sample[];
}
export interface PromVector {
  metric: Record<string, string>;
  value: number;
}

export interface MetricsSource {
  queryRange(expr: string, startMs: number, endMs: number, stepSec: number): Promise<PromSeries[]>;
  instant(expr: string, timeMs?: number): Promise<PromVector[]>;
}

/** Prometheus 가 한 시계열에 돌려주는 최대 포인트 수 */
export const MAX_POINTS_PER_SERIES = 11000;

export class PrometheusError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** 여러 시계열을 시각별로 합산 (단일 계열이 필요한 차트용) */
export function sumSeries(series: PromSeries[]): Sample[] {
  const acc = new Map<number, number>();
  for (const s of series) for (const [t, val] of s.values) if (Number.isFinite(val)) acc.set(t, (acc.get(t) ?? 0) + val);
  return [...acc.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * PromQL 안의 $namespace 를 허용된 네임스페이스 정규식으로 치환.
 * 권한이 제한된 사용자인데 쿼리에 $namespace 가 없으면 다른 팀 데이터가 섞일 수 있어 거부한다.
 * (운영 환경에서는 prom-label-proxy 로 강제하는 것을 함께 권장)
 */
export function scopeQuery(expr: string, namespaces: string[] | 'all'): string {
  if (namespaces === 'all') return expr.split('$namespace').join('.+');
  if (!expr.includes('$namespace')) {
    throw new PrometheusError('네임스페이스 권한이 제한된 사용자는 쿼리에 namespace=~"$namespace" 를 넣어야 합니다', 403);
  }
  if (namespaces.length === 0) throw new PrometheusError('조회 가능한 네임스페이스가 없습니다', 403);
  // PromQL 문자열 리터럴 안의 정규식 → 역슬래시 이중 이스케이프
  const re = namespaces.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&')).join('|');
  return expr.split('$namespace').join(re);
}

/* ───────── kube-apiserver ───────── */

export interface VpaLike {
  metadata?: { name?: string; namespace?: string };
  spec?: { targetRef?: { kind?: string; name?: string } };
  status?: { recommendation?: { containerRecommendations?: { containerName?: string; target?: Record<string, string> }[] } };
}

export interface ClusterSource {
  /** 'all' = 클러스터 전체 조회 권한 있음 */
  allowedNamespaces(requested: string[]): Promise<string[] | 'all'>;
  listJobs(namespaces: string[] | 'all', labelSelector?: string): Promise<JobLike[]>;
  listNodeEvents(): Promise<EventLike[]>;
  listArgoApps(): Promise<ArgoAppLike[]>;
  listVpas(namespaces: string[] | 'all'): Promise<VpaLike[]>;
  listPods(namespaces: string[] | 'all'): Promise<PodLike[]>;
  listReplicaSets(namespaces: string[] | 'all'): Promise<OwnedLike[]>;
  listNetworkPolicies(namespaces: string[] | 'all'): Promise<NetworkPolicyLike[]>;
  /** 클러스터 범위 자원 — 호출 전에 allowedNamespaces 가 'all' 인지 확인할 것 */
  listNodes(): Promise<NodeLike[]>;
  /** 토큰의 K8s 사용자 이름 (SelfSubjectReview, K8s 1.28+). 알 수 없으면 null */
  whoami?(): Promise<string | null>;
}

/** K8s quantity → 숫자 (memory=bytes, cpu=cores) */
export function parseQuantity(q: string): number {
  const m = /^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/.exec(q.trim());
  if (!m) throw new Error(`잘못된 quantity: ${q}`);
  const n = Number(m[1]);
  const mult: Record<string, number> = {
    '': 1, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18,
    Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50, Ei: 2 ** 60,
  };
  const k = mult[m[2]!];
  if (k === undefined) throw new Error(`알 수 없는 단위: ${q}`);
  return n * k;
}

/* ───────── 문서 ───────── */

export interface DocumentSource {
  load(scope?: string): Promise<ParsedDoc[]>;
}

export class DocSourceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

