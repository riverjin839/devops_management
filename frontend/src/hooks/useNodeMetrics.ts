// 노드 메트릭 — 정의(읽기 명령·메트릭·설정)와 노드별 값·원문·계산 과정(TanStack Query).
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { nodeMetricsApi } from '@/services/api';
import type { NodeAgentDefaults, NodeAlertSettings, NodeMetricInput, NodeMetricSettings, NodeMetricSourceInput } from '@/types';

const ROOT = ['node-metrics'] as const;
const LIVE_MS = 15_000; // 에이전트 보고 주기(최소 15초)에 맞춘다

export function useNodeMetricDefinitions() {
  return useQuery({ queryKey: [...ROOT, 'definitions'], queryFn: async () => (await nodeMetricsApi.definitions()).data });
}

/** 이 클러스터가 쓰는 메트릭·명령 — 공통 정의에 이 클러스터의 차이를 합친 값. */
export function useNodeMetricClusterDefs(clusterId: string) {
  return useQuery({
    queryKey: [...ROOT, 'definitions', clusterId],
    queryFn: async () => (await nodeMetricsApi.clusterDefs(clusterId)).data,
    enabled: !!clusterId,
  });
}

export function useNodeMetricOverview(clusterId: string) {
  return useQuery({
    queryKey: [...ROOT, 'overview', clusterId],
    queryFn: async () => (await nodeMetricsApi.overview(clusterId)).data,
    enabled: !!clusterId,
    refetchInterval: LIVE_MS,
  });
}

export function useNodeMetricDetail(clusterId: string, node: string) {
  return useQuery({
    queryKey: [...ROOT, 'node', clusterId, node],
    queryFn: async () => (await nodeMetricsApi.node(clusterId, node)).data,
    refetchInterval: LIVE_MS,
  });
}

// 이력·과정은 따로 폴링하지 않고 보고 시각(`at`)이 바뀔 때 다시 읽는다 — 목록 값과 과정 값이 서로 다른 보고를 가리키지 않게.

export function useNodeMetricHistory(clusterId: string, node: string, metric: string, minutes: number, at: string) {
  return useQuery({
    queryKey: [...ROOT, 'history', clusterId, node, metric, minutes, at],
    queryFn: async () => (await nodeMetricsApi.history(clusterId, node, metric, minutes)).data.points,
    placeholderData: keepPreviousData,
  });
}

export function useNodeMetricRaw(clusterId: string, node: string, source: string) {
  return useQuery({
    queryKey: [...ROOT, 'raw', clusterId, node, source],
    queryFn: async () => (await nodeMetricsApi.raw(clusterId, node, source)).data,
    enabled: !!clusterId && !!node && !!source,
    refetchInterval: LIVE_MS,
  });
}

/** `draft` 를 주면 저장하지 않은 정의로 계산한다(관리자). */
export function useNodeMetricProcess(clusterId: string, node: string, key: string, at: string, draft?: NodeMetricInput) {
  return useQuery({
    queryKey: [...ROOT, 'process', clusterId, node, key, at, draft ?? null],
    queryFn: async () => (draft ? await nodeMetricsApi.tryProcess(clusterId, node, draft) : await nodeMetricsApi.process(clusterId, node, key)).data,
    enabled: !!clusterId && !!node && !!at && (!!draft || !!key),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useNodeHealth(clusterId: string, hours: number) {
  return useQuery({
    queryKey: [...ROOT, 'health', clusterId, hours],
    queryFn: async () => (await nodeMetricsApi.health(clusterId, hours)).data,
    placeholderData: keepPreviousData,
    refetchInterval: LIVE_MS,
  });
}

export function useNodeHealthEvents(clusterId: string, node: string) {
  return useInfiniteQuery({
    queryKey: [...ROOT, 'health-events', clusterId, node],
    queryFn: async ({ pageParam }) => (await nodeMetricsApi.healthEvents(clusterId, node, pageParam)).data,
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (last.more ? last.items[last.items.length - 1].id : undefined),
    refetchInterval: LIVE_MS,
  });
}

export function useNodeAlertSettings() {
  return useQuery({ queryKey: [...ROOT, 'alerts'], queryFn: async () => (await nodeMetricsApi.alerts()).data });
}

export function useNodeAgentDefaults() {
  return useQuery({ queryKey: [...ROOT, 'agent-defaults'], queryFn: async () => (await nodeMetricsApi.agentDefaults()).data });
}

export function useNodeAgentManifest(clusterId: string) {
  return useQuery({ queryKey: [...ROOT, 'manifest', clusterId], queryFn: async () => (await nodeMetricsApi.manifest(clusterId)).data.yaml });
}

type SaveVars = { key: string; create: boolean; /** 이 클러스터에서만 바꾼다. */ clusterId?: string }
  & ({ kind: 'metrics'; body: NodeMetricInput } | { kind: 'sources'; body: NodeMetricSourceInput });
type DefRef = Pick<SaveVars, 'kind' | 'key' | 'clusterId'>;

function useWrite<V>(mutationFn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => qc.invalidateQueries({ queryKey: ROOT }) });
}

export const useSaveNodeMetric = () => useWrite((v: SaveVars) => (
  v.clusterId ? nodeMetricsApi.saveCluster(v.clusterId, v.kind, v.key, v.body) : nodeMetricsApi.save(v.kind, v.key, v.body, v.create)));
export const useResetNodeMetric = () => useWrite((v: DefRef) => (
  v.clusterId ? nodeMetricsApi.resetCluster(v.clusterId, v.kind, v.key) : nodeMetricsApi.reset(v.kind, v.key)));
export const useDeleteNodeMetric = () => useWrite((v: DefRef) => nodeMetricsApi.remove(v.kind, v.key));
export const useSaveNodeAlertSettings = () => useWrite((body: NodeAlertSettings) => nodeMetricsApi.saveAlerts(body));
export const useSaveNodeMetricSettings = () => useWrite((body: Partial<NodeMetricSettings>) => nodeMetricsApi.saveSettings(body));
export const useSaveNodeAgentDefaults = () => useWrite((body: NodeAgentDefaults) => nodeMetricsApi.saveAgentDefaults(body));
