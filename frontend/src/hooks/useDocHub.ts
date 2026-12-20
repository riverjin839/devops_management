import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { docHubApi } from '@/services/api';
import type {
  DocHubSettings, DocProposalApprove, DocTemplateInput, ProposalKind, ProposalStatus, WorkRecordType,
} from '@/types';

export const docHubKeys = {
  settings: ['doc-hub', 'settings'] as const,
  templates: ['doc-hub', 'templates'] as const,
  versions: (guideId: string) => ['doc-hub', 'versions', guideId] as const,
  version: (guideId: string, versionId: string) => ['doc-hub', 'versions', guideId, versionId] as const,
  comments: (guideId: string) => ['doc-hub', 'comments', guideId] as const,
  work: (type: WorkRecordType, service?: string) => ['doc-hub', 'work', type, service ?? ''] as const,
  proposals: (status?: ProposalStatus) => ['doc-hub', 'proposals', status ?? 'all'] as const,
};

export function useDocHubSettings() {
  return useQuery({
    queryKey: docHubKeys.settings,
    queryFn: () => docHubApi.settings().then((r) => r.data),
    staleTime: 5 * 60_000,
  });
}

export function useSaveDocHubSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: DocHubSettings) => docHubApi.saveSettings(data).then((r) => r.data),
    onSuccess: (data) => qc.setQueryData(docHubKeys.settings, data),
  });
}

// ── 템플릿(D-284) ─────────────────────────────────────────────
export function useDocTemplates(enabled = true) {
  return useQuery({
    queryKey: docHubKeys.templates,
    queryFn: () => docHubApi.templates().then((r) => r.data),
    staleTime: 60_000,
    enabled,
  });
}

export function useSaveDocTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id?: string; data: DocTemplateInput }) =>
      (id ? docHubApi.updateTemplate(id, data) : docHubApi.createTemplate(data)).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: docHubKeys.templates }),
  });
}

export function useDeleteDocTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => docHubApi.deleteTemplate(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: docHubKeys.templates }),
  });
}

// ── 버전·댓글(D-285) ──────────────────────────────────────────
export function useGuideVersions(guideId: string | undefined) {
  return useQuery({
    queryKey: docHubKeys.versions(guideId ?? ''),
    queryFn: () => docHubApi.versions(guideId!).then((r) => r.data),
    enabled: !!guideId,
  });
}

export function useGuideVersion(guideId: string | undefined, versionId: string | null) {
  return useQuery({
    queryKey: docHubKeys.version(guideId ?? '', versionId ?? ''),
    queryFn: () => docHubApi.version(guideId!, versionId!).then((r) => r.data),
    enabled: !!guideId && !!versionId,
  });
}

export function useRestoreVersion(guideId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (versionId: string) => docHubApi.restoreVersion(guideId, versionId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: docHubKeys.versions(guideId) });
      qc.invalidateQueries({ queryKey: ['work-guides'] });
      qc.invalidateQueries({ queryKey: ['doc-index'] });
    },
  });
}

export function useGuideComments(guideId: string | undefined) {
  return useQuery({
    queryKey: docHubKeys.comments(guideId ?? ''),
    queryFn: () => docHubApi.comments(guideId!).then((r) => r.data),
    enabled: !!guideId,
  });
}

export function useAddComment(guideId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => docHubApi.addComment(guideId, body).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: docHubKeys.comments(guideId) }),
  });
}

export function useDeleteComment(guideId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string) => docHubApi.deleteComment(commentId),
    onSuccess: () => qc.invalidateQueries({ queryKey: docHubKeys.comments(guideId) }),
  });
}

// ── 작업·장애 기록(D-286) ─────────────────────────────────────
export function useWorkRecords(type: WorkRecordType, service?: string) {
  return useQuery({
    queryKey: docHubKeys.work(type, service),
    queryFn: () => docHubApi.work({ type, service: service || undefined }).then((r) => r.data),
  });
}

export function useWorkToGuide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => docHubApi.workToGuide(itemId).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['doc-hub', 'work'] });
      qc.invalidateQueries({ queryKey: ['work-guides'] });
      qc.invalidateQueries({ queryKey: ['doc-index'] });
    },
  });
}

// ── AI 정리 제안(D-287) ───────────────────────────────────────
export function useDocProposals(status?: ProposalStatus) {
  return useQuery({
    queryKey: docHubKeys.proposals(status),
    queryFn: () => docHubApi.proposals(status).then((r) => r.data),
  });
}

export function useCreateProposal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { kind: ProposalKind; title: string; sourceIds: string[] }) =>
      docHubApi.createProposal(data).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['doc-hub', 'proposals'] }),
  });
}

export function useReviewProposal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, approve }: { id: string; approve?: DocProposalApprove }) =>
      (approve ? docHubApi.approveProposal(id, approve) : docHubApi.rejectProposal(id)).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['doc-hub', 'proposals'] });
      qc.invalidateQueries({ queryKey: ['work-guides'] });
      qc.invalidateQueries({ queryKey: ['doc-index'] });
    },
  });
}

// ── 연동(D-288) ───────────────────────────────────────────────
export function useImportDocs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, parentId }: { file: File; parentId?: string | null }) =>
      docHubApi.importZip(file, parentId).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['work-guides'] });
      qc.invalidateQueries({ queryKey: ['doc-index'] });
    },
  });
}
