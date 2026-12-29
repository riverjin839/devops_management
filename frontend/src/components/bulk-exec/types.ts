import type { UseQueryResult } from '@tanstack/react-query';
import type { NodeSummary } from '@/services/api';

export type Action = 'ssh' | 'scp';

/** 실행 대상 노드 — 결과를 노드 이름으로 표시하기 위해 클러스터 메타를 함께 들고 다닌다. */
export interface SelectedHost {
  name: string;
  host: string;
  clusterId: string;
  clusterName: string;
  inMaintenance: boolean;
}

/** SCP "다른 노드에서 불러오기" 원본 후보 */
export interface KnownNode {
  key: string;
  label: string;
  host: string;
}

/** 선택된 클러스터별 노드 묶음 — 화면 렌더 + 페이로드 빌드 양쪽에서 재사용 */
export interface ClusterSection {
  clusterId: string;
  clusterName: string;
  query?: Pick<UseQueryResult<unknown>, 'isLoading' | 'isError' | 'error' | 'refetch'>;
  nodes: NodeSummary[];
}
