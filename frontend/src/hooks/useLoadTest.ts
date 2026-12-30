// K8S 부하 테스트 — 테스트·합격 기준·설정(TanStack Query). 도는 테스트만 짧게 다시 읽는다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isBenchEnded } from '@/components/load-test/benchMeta';
import { loadTestApi } from '@/services/api';
import type { BenchCriterionInput, BenchLevel, BenchPlanInput, BenchSettings, BenchStatus, BenchSubject } from '@/types';

const ROOT = ['load-test'] as const;
export const isBenchLive = (s: BenchStatus | undefined) => !!s && !isBenchEnded(s);

export const useBenchClusters = () => useQuery({
  queryKey: [...ROOT, 'clusters'], queryFn: async () => (await loadTestApi.clusters()).data,
  refetchInterval: (q) => (q.state.data?.items.some((c) => c.tests.some((t) => t.last && !isBenchEnded(t.last.status))) ? 10_000 : false),
});
export const useBenchOverview = (id: string, enabled = true) => useQuery({
  queryKey: [...ROOT, id, 'overview'], queryFn: async () => (await loadTestApi.overview(id)).data, retry: false, enabled,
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
  refetchInterval: (q) => (isBenchLive(q.state.data?.status) || q.state.data?.analysis?.status === 'pending' ? 2500 : false),
});
export const useBenchSuite = (id: string, suiteId: string) => useQuery({
  queryKey: [...ROOT, id, 'suite', suiteId], queryFn: async () => (await loadTestApi.suite(id, suiteId)).data, retry: false,
  refetchInterval: (q) => (q.state.data?.liveRunId || q.state.data?.analysis?.status === 'pending' ? 3000 : false),
});
export const useSuitePreview = (id: string, plan: { level: BenchLevel; storageClass?: string }) => useQuery({
  queryKey: [...ROOT, id, 'suite-preview', plan], queryFn: async () => (await loadTestApi.previewSuite(id, plan)).data, retry: false, placeholderData: (prev) => prev,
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
/** 운영레벨처럼 다른 화면의 값이 바뀌었을 때. */
export function useRefreshBench() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ROOT });
}
export const useStartBench = (id: string) => useAct((body: BenchPlanInput & { confirm: string }) => loadTestApi.start(id, body));
export const useStartSuite = (id: string) => useAct((body: { level: BenchLevel; storageClass?: string; kinds: string[]; confirm: string }) => loadTestApi.startSuite(id, body));
export const useAnalyzeBench = (id: string) => useAct(({ subject, subjectId }: { subject: BenchSubject; subjectId: string }) => loadTestApi.analyze(id, subject, subjectId));
export const useStopBench = (id: string) => useAct((runId: string) => loadTestApi.stop(id, runId));
export const useSaveCriterion = () => useAct(({ id, body }: { id: string | null; body: BenchCriterionInput }) => loadTestApi.saveCriterion(id, body));
export const useDeleteCriterion = () => useAct((id: string) => loadTestApi.deleteCriterion(id));
export const useRestoreCriteria = () => useAct((_: void) => loadTestApi.restoreCriteria());
export const useSaveBenchSettings = () => useAct((body: BenchSettings) => loadTestApi.saveSettings(body));
