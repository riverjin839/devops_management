import type { ClusterDefOff, NodeMetricClusterDefinitions } from '@/types';

/** 메트릭·명령 탭이 함께 쓰는 정의 범위 — 공통이거나 이 클러스터의 값(D-321). */
export interface MetricScope {
  common: boolean;
  off: NodeMetricClusterDefinitions['off'] | undefined;
  onChange: (defs: 'common' | null) => void;
  onRestore: (kind: 'metrics' | 'sources', row: ClusterDefOff) => void;
}
