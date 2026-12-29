// K8S 부하 시험 — 시험·합격 기준·설정(TanStack Query). 도는 시험만 짧게 다시 읽는다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { loadTestApi } from '@/services/api';
import type { BenchCriterionInput, BenchPlanInput, BenchSettings, BenchStatus } from '@/types';

const ROOT = ['load-test'] as const;
export const isBenchLive = (s: BenchStatus | undefined) => s === 'queued' || s === 'running' || s === 'cancelling';

export const useBenchOverview = (id: string) => useQuery({
  queryKey: [...ROOT, id, 'overview'], queryFn: async () => (await loadTestApi.overview(id)).data, retry: false,
  refetchInterval: (q) => (q.state.data?.liveRunId ? 5000 : false),
});
export const useBenchOptions = (id: string) => useQuery({ queryKey: [...ROOT, id, 'options'], queryFn: async () => (await loadTestApi.options(id)).data, retry: false, staleTime: 60_000 });
export const useBenchPreview = (id: string, plan: BenchPlanInput | null) => useQuery({
  queryKey: [...ROOT, id, 'preview', plan], queryFn: async () => (await loadTestApi.preview(id, plan!)).data, enabled: !!plan, retry: false, placeholderData: (prev) => prev,
});
export const useBenchRuns = (id: string, live: boolean) => useQuery({
  queryKey: [...ROOT, id, 'runs'], queryFn: async () => (await loadTestApi.runs(id)).data.items, refetchInterval: live ? 5000 : false,
});
export const useBenchRun = (id: string, runId: string) => useQuery({
  queryKey: [...ROOT, id, 'run', runId], queryFn: async () => (await loadTestApi.run(id, runId)).data, retry: false,
  refetchInterval: (q) => (isBenchLive(q.state.data?.status) ? 2500 : false),
});
export const useBenchLog = (id: string, runId: string, step: number) => useQuery({
  queryKey: [...ROOT, id, 'log', runId, step], queryFn: async () => (await loadTestApi.log(id, runId, step)).data.text, staleTime: Infinity,
});
export const useBenchCriteria = () => useQuery({ queryKey: [...ROOT, 'criteria'], queryFn: async () => (await loadTestApi.criteria()).data });
export const useBenchSettings = () => useQuery({ queryKey: [...ROOT, 'settings'], queryFn: async () => (await loadTestApi.settings()).data });

function useAct<V, R>(mutationFn: (v: V) => Promise<{ data: R }>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (v: V) => (await mutationFn(v)).data, onSettled: () => { void qc.invalidateQueries({ queryKey: ROOT }); } });
}
export const useStartBench = (id: string) => useAct((body: BenchPlanInput & { confirm: string }) => loadTestApi.start(id, body));
export const useStopBench = (id: string) => useAct((runId: string) => loadTestApi.stop(id, runId));
export const useSaveCriterion = () => useAct(({ id, body }: { id: string | null; body: BenchCriterionInput }) => loadTestApi.saveCriterion(id, body));
export const useDeleteCriterion = () => useAct((id: string) => loadTestApi.deleteCriterion(id));
export const useRestoreCriteria = () => useAct((_: void) => loadTestApi.restoreCriteria());
export const useSaveBenchSettings = () => useAct((body: BenchSettings) => loadTestApi.saveSettings(body));
