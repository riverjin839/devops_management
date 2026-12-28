// DEVOPS AI ASSISTANT — 서버 상태(TanStack Query). 대화 스트림은 화면이 `streamChat` 으로 돌리고 끝나면 대화 키를 무효화한다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { agentApi, assistantApi } from '@/services/api';
import type { AssistantProjectInput, AssistantSkillInput } from '@/types';

export const assistantKeys = {
  all: ['assistant'] as const,
  tools: ['assistant', 'tools'] as const,
  skills: ['assistant', 'skills'] as const,
  skill: (id: string) => ['assistant', 'skill', id] as const,
  versions: (id: string) => ['assistant', 'versions', id] as const,
  projects: ['assistant', 'projects'] as const,
  project: (id: string) => ['assistant', 'project', id] as const,
  conversations: (projectId: string) => ['assistant', 'conversations', projectId] as const,
  messages: (id: string) => ['assistant', 'messages', id] as const,
};

export function useAssistantTools() {
  return useQuery({ queryKey: assistantKeys.tools, queryFn: async () => (await assistantApi.tools()).data.data, staleTime: 300_000 });
}

export function useAssistantSkills() {
  return useQuery({ queryKey: assistantKeys.skills, queryFn: async () => (await assistantApi.skills()).data });
}

export function useAssistantSkill(id: string | null) {
  return useQuery({
    queryKey: assistantKeys.skill(id ?? ''),
    queryFn: async () => (await assistantApi.skill(id as string)).data,
    enabled: !!id,
  });
}

export function useAssistantSkillVersions(id: string | null) {
  return useQuery({
    queryKey: assistantKeys.versions(id ?? ''),
    queryFn: async () => (await assistantApi.versions(id as string)).data.data,
    enabled: !!id,
  });
}

function useInvalidateSkills() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: assistantKeys.skills });
    qc.invalidateQueries({ queryKey: assistantKeys.tools });
  };
}

export function useSaveAssistantSkill() {
  const qc = useQueryClient();
  const inv = useInvalidateSkills();
  return useMutation({
    mutationFn: async (v: { id: string | null; data: AssistantSkillInput; baseVersion?: number }) =>
      (v.id
        ? await assistantApi.updateSkill(v.id, { ...v.data, baseVersion: v.baseVersion })
        : await assistantApi.createSkill(v.data)).data,
    onSuccess: (sk) => {
      inv();
      qc.setQueryData(assistantKeys.skill(sk.id), sk);
      qc.invalidateQueries({ queryKey: assistantKeys.versions(sk.id) });
    },
  });
}

export function useToggleAssistantSkill() {
  const inv = useInvalidateSkills();
  return useMutation({
    mutationFn: async (v: { id: string; enabled?: boolean; pinned?: boolean }) =>
      (await assistantApi.toggleSkill(v.id, { enabled: v.enabled, pinned: v.pinned })).data,
    onSuccess: inv,
  });
}

export function useCopyAssistantSkill() {
  const inv = useInvalidateSkills();
  return useMutation({ mutationFn: async (id: string) => (await assistantApi.copySkill(id)).data, onSuccess: inv });
}

export function useDeleteAssistantSkill() {
  const inv = useInvalidateSkills();
  return useMutation({ mutationFn: async (id: string) => (await assistantApi.deleteSkill(id)).data, onSuccess: inv });
}

export function useAssistantProjects() {
  return useQuery({ queryKey: assistantKeys.projects, queryFn: async () => (await assistantApi.projects()).data.data });
}

export function useSaveAssistantProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string | null; data: AssistantProjectInput }) =>
      (v.id ? await assistantApi.updateProject(v.id, v.data) : await assistantApi.createProject(v.data)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: assistantKeys.projects }),
  });
}

export function useDeleteAssistantProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await assistantApi.deleteProject(id)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: assistantKeys.projects });
      qc.invalidateQueries({ queryKey: assistantKeys.skills });
      qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
    },
  });
}

/** 대화 목록 — projectId 가 '' 이면 전체 */
export function useAssistantConversations(projectId = '') {
  return useQuery({
    queryKey: assistantKeys.conversations(projectId),
    queryFn: async () => (await agentApi.conversations({ projectId: projectId || undefined, limit: 50 })).data.data,
  });
}

export function useAssistantMessages(id: string | null) {
  return useQuery({
    queryKey: assistantKeys.messages(id ?? ''),
    queryFn: async () => (await agentApi.messages(id as string)).data.data,
    enabled: !!id,
  });
}

export function useRenameConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; title: string }) => (await agentApi.renameConversation(v.id, v.title)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] }),
  });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await agentApi.deleteConversation(id)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] }),
  });
}

/** 기능의 아쉬워요 답 목록 — 관리자·기능 작성자만(그 밖은 403). */
export function useAssistantSkillFeedback(id: string | null, days = 30) {
  return useQuery({
    queryKey: ['assistant', 'skill-feedback', id ?? '', days],
    queryFn: async () => (await assistantApi.skillFeedback(id as string, days)).data,
    enabled: !!id,
    retry: false,
  });
}
