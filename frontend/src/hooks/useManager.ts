// DevOps Manager — 서버 상태(TanStack Query). 집계는 60초, 차트는 시간창마다 따로 캐시한다.
// 앱 서비스·노드 OS 상세는 K8S 를 직접 읽으므로 30초마다만 다시 읽는다.
import { useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { managerApi } from '@/services/api';
import type { ManagerAppInput, ManagerChartDef, ManagerDevopsInput, ManagerDevopsKind, ManagerOsSettings } from '@/types';

const keys = {
  overview: ['manager', 'overview'] as const,
  charts: (range: string, cid = '') => ['manager', 'charts', range, cid] as const,
  settings: ['manager', 'settings'] as const,
  app: (id: string) => ['manager', 'app', id] as const,
  appCharts: (id: string, range: string) => ['manager', 'app-charts', id, range] as const,
  namespaces: (cid: string) => ['manager', 'namespaces', cid] as const,
  candidates: (cid: string, ns: string, sel: string) => ['manager', 'candidates', cid, ns, sel] as const,
  os: (cid: string) => ['manager', 'os', cid] as const,
  osCharts: (cid: string, range: string) => ['manager', 'os-charts', cid, range] as const,
};

export function useManagerOverview() {
  return useQuery({
    queryKey: keys.overview,
    queryFn: async () => (await managerApi.overview()).data,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** 클러스터 id → Manager 판정(상태·알람·구성 문제). 다른 화면이 Manager 와 같은 기준으로 상태를 그릴 때 쓴다. */
export function useManagerClusterMap() {
  const { data } = useManagerOverview();
  return useMemo(() => new Map((data?.clusters ?? []).map((c) => [c.id, c])), [data?.clusters]);
}

/** 홈 차트 실시간 갱신 주기(ms) — 범위가 짧을수록 촘촘하게. 서버 점 간격은 30분·1시간 15초, 6시간 1분, 1일 5분, 7일 30분. */
export const LIVE_REFRESH_MS: Record<string, number> = { '30m': 10_000, '1h': 15_000, '6h': 30_000, '24h': 60_000, '7d': 300_000 };

/** `clusterId` 를 주면 그 클러스터 선만(클러스터 화면 상태 탭).
 *  ``live`` 면 범위별 주기로 다시 읽는다(탭이 숨겨지면 TanStack 이 멈춘다), 아니면 60초. ``paused`` 면 멈춘다. */
export function useManagerCharts(range: string, enabled = true, clusterId?: string, opts: { live?: boolean; paused?: boolean } = {}) {
  const every = opts.live ? (LIVE_REFRESH_MS[range] ?? 60_000) : 60_000;
  return useQuery({
    queryKey: keys.charts(range, clusterId),
    queryFn: async () => (await managerApi.charts(range, clusterId)).data,
    enabled,
    refetchInterval: opts.paused ? false : every,
    placeholderData: keepPreviousData,
  });
}

export function useManagerGrafanaSettings(enabled = true) {
  return useQuery({
    queryKey: ['manager', 'grafana-settings'] as const,
    queryFn: async () => (await managerApi.grafanaSettings()).data,
    enabled,
  });
}

export function useSaveManagerGrafanaSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { hosts: string[]; token?: string; verifyTls: boolean }) => (await managerApi.saveGrafanaSettings(body)).data,
    onSuccess: (data) => {
      qc.setQueryData(['manager', 'grafana-settings'], data);
      void qc.invalidateQueries({ queryKey: ['manager', 'charts'] });
    },
  });
}

export function useInspectGrafana() {
  return useMutation({ mutationFn: async (url: string) => (await managerApi.inspectGrafana(url)).data });
}

export function useManagerSettings(enabled = true) {
  return useQuery({ queryKey: keys.settings, queryFn: async () => (await managerApi.settings()).data, enabled });
}

export function useSaveManagerSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Partial<Record<'charts' | 'appCharts' | 'osCharts', ManagerChartDef[]>>) =>
      (await managerApi.saveSettings(body)).data,
    onSuccess: (data) => {
      qc.setQueryData(keys.settings, data);
      for (const k of ['charts', 'app-charts', 'os-charts']) void qc.invalidateQueries({ queryKey: ['manager', k] });
    },
  });
}

// ── 앱 서비스 ──
export function useManagerApp(id: string | undefined) {
  return useQuery({
    queryKey: keys.app(id ?? ''),
    queryFn: async () => (await managerApi.app(id!)).data,
    enabled: !!id,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useManagerAppCharts(id: string | undefined, range: string) {
  return useQuery({
    queryKey: keys.appCharts(id ?? '', range),
    queryFn: async () => (await managerApi.appCharts(id!, range)).data,
    enabled: !!id,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useManagerNamespaces(clusterId: string, enabled = true) {
  return useQuery({
    queryKey: keys.namespaces(clusterId),
    queryFn: async () => (await managerApi.namespaces(clusterId)).data.items,
    enabled: enabled && !!clusterId,
    staleTime: 60_000,
    retry: false,
  });
}

export function useManagerAppCandidates(clusterId: string, namespace: string, selector: string, enabled = true) {
  return useQuery({
    queryKey: keys.candidates(clusterId, namespace, selector),
    queryFn: async () => (await managerApi.candidates(clusterId, namespace, selector || null)).data,
    enabled: enabled && !!clusterId && !!namespace,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: false,
  });
}

function useInvalidateManager() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ['manager'] });
}

export function useSaveManagerApp() {
  const done = useInvalidateManager();
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: ManagerAppInput }) =>
      (await (id ? managerApi.updateApp(id, body) : managerApi.createApp(body))).data,
    onSuccess: done,
  });
}

export function useDeleteManagerApp() {
  const done = useInvalidateManager();
  return useMutation({ mutationFn: async (id: string) => { await managerApi.deleteApp(id); }, onSuccess: done });
}

// ── 노드 OS ──
export function useManagerOs(clusterId: string | undefined) {
  return useQuery({
    queryKey: keys.os(clusterId ?? ''),
    queryFn: async () => (await managerApi.os(clusterId!)).data,
    enabled: !!clusterId,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useManagerOsCharts(clusterId: string | undefined, range: string) {
  return useQuery({
    queryKey: keys.osCharts(clusterId ?? '', range),
    queryFn: async () => (await managerApi.osCharts(clusterId!, range)).data,
    enabled: !!clusterId,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useSaveManagerOs(clusterId: string) {
  const done = useInvalidateManager();
  return useMutation({
    mutationFn: async (body: Partial<ManagerOsSettings>) => (await managerApi.saveOs(clusterId, body)).data,
    onSuccess: done,
  });
}

// ── DevOps 관리 서비스 ──
export function useManagerDevops() {
  return useQuery({
    queryKey: ['manager', 'devops'],
    queryFn: async () => (await managerApi.devops()).data,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useManagerDevopsDetail(kind: string | undefined, id: string | undefined) {
  return useQuery({
    queryKey: ['manager', 'devops', kind ?? '', id ?? ''],
    queryFn: async () => (await managerApi.devopsDetail(kind!, id!)).data,
    enabled: !!kind && !!id,
    refetchInterval: 60_000,
  });
}

export function useSaveManagerDevops() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ kind, id, body }: { kind: ManagerDevopsKind; id?: string; body: ManagerDevopsInput }) =>
      (await (id ? managerApi.updateDevops(kind, id, body) : managerApi.createDevops(kind, body))).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['manager', 'devops'] }),
  });
}

export function useDeleteManagerDevops() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ kind, id }: { kind: ManagerDevopsKind; id: string }) => (await managerApi.deleteDevops(kind, id)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['manager', 'devops'] }),
  });
}

export function useSaveManagerDevopsSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { quota_warn: number; quota_crit: number }) => (await managerApi.saveDevopsSettings(body)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['manager', 'devops'] }),
  });
}
