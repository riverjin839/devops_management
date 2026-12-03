// 노드 인스펙터 — 서버 상태(TanStack Query). 실행(SSE)은 화면이 `streamLogged` 로 돌리고 끝나면 여기 키를 무효화한다.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { nodeInspectorApi } from '@/services/api';
import type { NodeInspectCheckInput } from '@/types';

export const nodeInspectorKeys = {
  all: ['node-inspector'] as const,
  checks: (clusterId: string) => ['node-inspector', 'checks', clusterId] as const,
  runs: (clusterId: string) => ['node-inspector', 'runs', clusterId] as const,
  latest: (clusterId: string) => ['node-inspector', 'latest', clusterId] as const,
  run: (clusterId: string, runId: string) => ['node-inspector', 'run', clusterId, runId] as const,
};

export function useNodeInspectChecks(clusterId: string) {
  return useQuery({
    queryKey: nodeInspectorKeys.checks(clusterId),
    queryFn: async () => (await nodeInspectorApi.checks(clusterId)).data.items,
    enabled: !!clusterId,
    staleTime: 60_000,
  });
}

export function useNodeInspectRuns(clusterId: string) {
  return useQuery({
    queryKey: nodeInspectorKeys.runs(clusterId),
    queryFn: async () => (await nodeInspectorApi.runs(clusterId)).data.items,
    enabled: !!clusterId,
    placeholderData: keepPreviousData,
  });
}

export function useLatestNodeInspectRun(clusterId: string) {
  return useQuery({
    queryKey: nodeInspectorKeys.latest(clusterId),
    queryFn: async () => (await nodeInspectorApi.latest(clusterId)).data.run,
    enabled: !!clusterId,
  });
}

/** 이력에서 고른 실행 1건(상세 — 판정·노드·버전 표·로그). */
export function useNodeInspectRun(clusterId: string, runId: string | null) {
  return useQuery({
    queryKey: nodeInspectorKeys.run(clusterId, runId ?? ''),
    queryFn: async () => (await nodeInspectorApi.run(clusterId, runId as string)).data.run,
    enabled: !!clusterId && !!runId,
  });
}

export function useInvalidateNodeInspector() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: nodeInspectorKeys.all });
}

export function useReevaluateNodeInspectRun(clusterId: string) {
  const invalidate = useInvalidateNodeInspector();
  return useMutation({
    mutationFn: async (runId: string) => (await nodeInspectorApi.reevaluate(clusterId, runId)).data.run,
    onSuccess: invalidate,
  });
}

export function useAckNodeInspectRun(clusterId: string) {
  const invalidate = useInvalidateNodeInspector();
  return useMutation({
    mutationFn: async ({ runId, note }: { runId: string; note?: string }) =>
      (await nodeInspectorApi.ack(clusterId, runId, note)).data.run,
    onSuccess: invalidate,
  });
}

/** 검사 저장 — `mode` create(직접 추가) | update(공통 수정·클러스터 재정의). `clusterId` 없으면 공통(admin). */
export function useSaveNodeInspectCheck() {
  const invalidate = useInvalidateNodeInspector();
  return useMutation({
    mutationFn: async ({ mode, checkId, body, clusterId }: {
      mode: 'create' | 'update'; checkId: string; body: NodeInspectCheckInput; clusterId: string | null;
    }) => (mode === 'create'
      ? (await nodeInspectorApi.createCheck(body, clusterId)).data.check
      : (await nodeInspectorApi.updateCheck(checkId, body, clusterId)).data.check),
    onSuccess: invalidate,
  });
}

export function useDeleteNodeInspectCheck() {
  const invalidate = useInvalidateNodeInspector();
  return useMutation({
    mutationFn: async ({ checkId, clusterId }: { checkId: string; clusterId: string | null }) =>
      (await nodeInspectorApi.deleteCheck(checkId, clusterId)).data,
    onSuccess: invalidate,
  });
}

export function useResetNodeInspectCheck() {
  const invalidate = useInvalidateNodeInspector();
  return useMutation({
    mutationFn: async (checkId: string) => (await nodeInspectorApi.resetCheck(checkId)).data.check,
    onSuccess: invalidate,
  });
}
