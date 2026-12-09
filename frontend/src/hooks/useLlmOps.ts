// K8S LLM OPS · LLM 위키 — 서버 상태(TanStack Query). 실행(SSE)은 화면이 `streamLogged` 로 돌리고 끝나면 키를 무효화한다.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { llmOpsApi, llmWikiApi } from '@/services/api';
import type { LlmOpsFindingState, LlmOpsSettings, LlmWikiSourceInput } from '@/types';

export const llmOpsKeys = {
  all: ['llm-ops'] as const,
  overview: ['llm-ops', 'overview'] as const,
  findings: (clusterId: string, state: string) => ['llm-ops', 'findings', clusterId, state] as const,
  runs: (clusterId: string, kind: string) => ['llm-ops', 'runs', clusterId, kind] as const,
  run: (id: string) => ['llm-ops', 'run', id] as const,
  reports: (scope: string) => ['llm-ops', 'reports', scope] as const,
  report: (id: string) => ['llm-ops', 'report', id] as const,
  settings: ['llm-ops', 'settings'] as const,
};

export const llmWikiKeys = {
  all: ['llm-wiki'] as const,
  sources: ['llm-wiki', 'sources'] as const,
  documents: (sourceId: string, q: string) => ['llm-wiki', 'documents', sourceId, q] as const,
  document: (id: string) => ['llm-wiki', 'document', id] as const,
  pages: ['llm-wiki', 'pages'] as const,
  page: (id: string) => ['llm-wiki', 'page', id] as const,
  proposals: (state: string) => ['llm-wiki', 'proposals', state] as const,
  search: (q: string) => ['llm-wiki', 'search', q] as const,
  chunks: (ids: string) => ['llm-wiki', 'chunks', ids] as const,
};

export function useLlmOpsOverview(enabled = true) {
  return useQuery({
    queryKey: llmOpsKeys.overview,
    queryFn: async () => (await llmOpsApi.overview()).data,
    enabled,
    refetchInterval: 60_000,
  });
}

export function useLlmOpsFindings(clusterId: string, state = 'active') {
  return useQuery({
    queryKey: llmOpsKeys.findings(clusterId, state),
    queryFn: async () => (await llmOpsApi.findings({ clusterId: clusterId || undefined, state })).data.items,
    placeholderData: keepPreviousData,
  });
}

export function useLlmOpsRuns(clusterId: string, kind: string) {
  return useQuery({
    queryKey: llmOpsKeys.runs(clusterId, kind),
    queryFn: async () => (await llmOpsApi.runs({ clusterId: clusterId || undefined, kind, limit: 20 })).data.items,
  });
}

export function useLlmOpsRun(id: string | null) {
  return useQuery({
    queryKey: llmOpsKeys.run(id ?? ''),
    queryFn: async () => (await llmOpsApi.run(id as string)).data,
    enabled: !!id,
  });
}

export function useLlmOpsReports(scope: { clusterId?: string; scopeKey?: string }) {
  return useQuery({
    queryKey: llmOpsKeys.reports(scope.clusterId ?? scope.scopeKey ?? 'all'),
    queryFn: async () => (await llmOpsApi.reports({ ...scope, limit: 60 })).data.items,
  });
}

export function useLlmOpsReport(id: string | null) {
  return useQuery({
    queryKey: llmOpsKeys.report(id ?? ''),
    queryFn: async () => (await llmOpsApi.report(id as string)).data,
    enabled: !!id,
  });
}

export function usePatchLlmOpsFinding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; state?: LlmOpsFindingState; feedback?: 'up' | 'down' | 'none' }) =>
      (await llmOpsApi.patchFinding(v.id, { state: v.state, feedback: v.feedback })).data,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: llmOpsKeys.all }); },
  });
}

export function useLlmOpsSettings() {
  return useQuery({ queryKey: llmOpsKeys.settings, queryFn: async () => (await llmOpsApi.settings()).data });
}

export function useSaveLlmOpsSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Partial<LlmOpsSettings>) => (await llmOpsApi.saveSettings(body)).data,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: llmOpsKeys.all }); },
  });
}

export function useInvalidateLlmOps() {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: llmOpsKeys.all }),
    qc.invalidateQueries({ queryKey: llmWikiKeys.all }),
  ]);
}

// ── 위키 ─────────────────────────────────────────────────────────────────────

export function useLlmWikiSources() {
  return useQuery({ queryKey: llmWikiKeys.sources, queryFn: async () => (await llmWikiApi.sources()).data.items });
}

export function useSaveLlmWikiSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id?: string; body: LlmWikiSourceInput }) =>
      (v.id ? await llmWikiApi.updateSource(v.id, v.body) : await llmWikiApi.createSource(v.body)).data,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: llmWikiKeys.all }); },
  });
}

/** Confluence 소스 범위 확인 — 저장 전 CQL·첫 쪽 페이지(누른 사람 세션). */
export function usePreviewConfluenceSource() {
  return useMutation({
    mutationFn: async (config: LlmWikiSourceInput['config']) => (await llmWikiApi.previewConfluence(config)).data,
  });
}

export function useDeleteLlmWikiSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => { await llmWikiApi.deleteSource(id); },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: llmWikiKeys.all }); },
  });
}

export function useLlmWikiDocuments(sourceId: string, q: string) {
  return useQuery({
    queryKey: llmWikiKeys.documents(sourceId, q),
    queryFn: async () => (await llmWikiApi.documents({ sourceId: sourceId || undefined, q: q || undefined })).data.items,
    placeholderData: keepPreviousData,
  });
}

export function useLlmWikiDocument(id: string | null) {
  return useQuery({
    queryKey: llmWikiKeys.document(id ?? ''),
    queryFn: async () => (await llmWikiApi.document(id as string)).data,
    enabled: !!id,
  });
}

export function useLlmWikiPages() {
  return useQuery({ queryKey: llmWikiKeys.pages, queryFn: async () => (await llmWikiApi.pages()).data.items });
}

export function useLlmWikiPage(id: string | null) {
  return useQuery({
    queryKey: llmWikiKeys.page(id ?? ''),
    queryFn: async () => (await llmWikiApi.page(id as string)).data,
    enabled: !!id,
  });
}

export function useCreateLlmWikiPage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { title: string; topic?: string; bodyMd?: string }) => (await llmWikiApi.createPage(body)).data,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: llmWikiKeys.all }); },
  });
}

export function useDeleteLlmWikiPage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => { await llmWikiApi.deletePage(id); },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: llmWikiKeys.all }); },
  });
}

export function useLlmWikiProposals(state = 'open') {
  return useQuery({
    queryKey: llmWikiKeys.proposals(state),
    queryFn: async () => (await llmWikiApi.proposals({ state })).data.items,
  });
}

export function useDecideLlmWikiProposal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; decision: 'approve' | 'reject'; bodyMd?: string }) =>
      (await llmWikiApi.decide(v.id, { decision: v.decision, bodyMd: v.bodyMd })).data,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: llmWikiKeys.all }); },
  });
}

export function useLlmWikiSearch(q: string) {
  return useQuery({
    queryKey: llmWikiKeys.search(q),
    queryFn: async () => (await llmWikiApi.search(q)).data,
    enabled: q.trim().length >= 2,
  });
}

export function useLlmWikiChunks(ids: string[]) {
  const key = ids.join(',');
  return useQuery({
    queryKey: llmWikiKeys.chunks(key),
    queryFn: async () => (await llmWikiApi.chunks(ids)).data.items,
    enabled: ids.length > 0,
  });
}
