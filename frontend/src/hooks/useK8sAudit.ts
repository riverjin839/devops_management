import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useToast } from '@/components/common/Toast';
import { k8sAuditApi, mcpApi } from '@/services/api';

const keys = {
  best: (clusterId: string) => ['k8s-audit', 'best', clusterId] as const,
  upgrade: (clusterId: string, target: string) => ['k8s-audit', 'upgrade', clusterId, target] as const,
  path: (clusterId: string, kind: string, ns: string, name: string) => ['k8s-audit', 'path', clusterId, kind, ns, name] as const,
  settings: ['k8s-audit', 'settings'] as const,
  mcpSettings: ['mcp', 'settings'] as const,
  mcpTokens: ['mcp', 'tokens'] as const,
};

/** 응답의 부분 실패(종류별 조회 실패)를 새 응답마다 토스트 한 번. 토스트 컨텍스트 값은 토스트가 뜰 때마다 바뀌므로 ref 로 든다. */
export function usePartialErrorsToast(errors: string[] | undefined) {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  useEffect(() => {
    if (errors?.length) toastRef.current.error('일부 리소스를 읽지 못했습니다', errors.join(' · '));
  }, [errors]);
}

export function useK8sBestPractices(clusterId: string) {
  return useQuery({
    queryKey: keys.best(clusterId),
    queryFn: async () => (await k8sAuditApi.bestPractices(clusterId)).data,
    enabled: !!clusterId,
    staleTime: 60_000,
  });
}

export function useK8sUpgradeImpact(clusterId: string, target: string) {
  return useQuery({
    queryKey: keys.upgrade(clusterId, target),
    queryFn: async () => (await k8sAuditApi.upgrade(clusterId, target)).data,
    enabled: !!clusterId,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}

export function useK8sServicePath(clusterId: string, kind: string, ns: string, name: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.path(clusterId, kind, ns, name),
    queryFn: async () => (await k8sAuditApi.path(clusterId, kind, ns, name)).data,
    enabled: enabled && !!clusterId,
    staleTime: 15_000,
  });
}

/** 상세 서랍 「조사」 — 운영자가 누를 때만 돈다(LLM 호출). 결과는 서랍이 닫힐 때까지 mutation 상태로 든다. */
export function useK8sInvestigate(clusterId: string, kind: string, ns: string, name: string) {
  return useMutation({
    mutationFn: async () => (await k8sAuditApi.investigate(clusterId, kind, ns, name)).data,
  });
}

export function useK8sAuditSettings() {
  return useQuery({ queryKey: keys.settings, queryFn: async () => (await k8sAuditApi.settings()).data });
}

export function useSaveK8sAuditSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { excludedNamespaces?: string[]; disabledRules?: string[] }) => (await k8sAuditApi.saveSettings(body)).data,
    onSuccess: (data) => {
      qc.setQueryData(keys.settings, data);
      void qc.invalidateQueries({ queryKey: ['k8s-audit', 'best'] });
    },
  });
}

export function useMcpSettings() {
  return useQuery({ queryKey: keys.mcpSettings, queryFn: async () => (await mcpApi.settings()).data });
}

export function useSaveMcpSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Parameters<typeof mcpApi.saveSettings>[0]) => (await mcpApi.saveSettings(body)).data,
    onSuccess: (data) => qc.setQueryData(keys.mcpSettings, data),
  });
}

export function useMcpTokens() {
  return useQuery({ queryKey: keys.mcpTokens, queryFn: async () => (await mcpApi.tokens()).data });
}

export function useCreateMcpToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Parameters<typeof mcpApi.createToken>[0]) => (await mcpApi.createToken(body)).data,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: keys.mcpTokens }); },
  });
}

export function useRevokeMcpToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await mcpApi.revokeToken(id)).data,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: keys.mcpTokens }); },
  });
}
