// 서비스 구성 — 서버 상태(TanStack Query). 현재 값은 수집 스냅샷에서 오므로 수집 모달이 끝나면 무효화한다.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { serviceConfigApi } from '@/services/api';

export function useServiceConfigServices() {
  return useQuery({
    queryKey: ['service-config', 'services'],
    queryFn: async () => (await serviceConfigApi.services()).data.items,
    staleTime: 5 * 60_000,
  });
}

/** 노드 파라미터 에이전트 보고 주기(기본 60초)에 맞춘 다시 읽기 간격. */
const STATUS_REFETCH_MS = 60_000;

/** ``live`` 면 60초마다 다시 읽는다 — 편집 중에는 끈다(초안이 흔들리지 않게). */
export function useServiceConfigView(clusterId: string, service: string, version?: number | string, groupId?: string | null, live = false) {
  return useQuery({
    queryKey: ['service-config', 'view', clusterId, service, version ?? 'latest', groupId ?? 'default'],
    queryFn: async () => (await serviceConfigApi.view(clusterId, service, version, groupId ?? undefined)).data,
    enabled: !!clusterId && !!service,
    placeholderData: keepPreviousData,
    refetchInterval: live ? STATUS_REFETCH_MS : false,
  });
}

/** 서비스별 수준·사유 — 레일 상태 점. */
export function useServiceConfigStatusAll(clusterId: string) {
  return useQuery({
    queryKey: ['service-config', 'status-all', clusterId],
    queryFn: async () => (await serviceConfigApi.statusAll(clusterId)).data,
    enabled: !!clusterId,
    refetchInterval: STATUS_REFETCH_MS,
  });
}

/** 한 서비스 상태 — 드리프트 배너·행 배지·요약 탭. */
export function useServiceConfigStatus(clusterId: string, service: string) {
  return useQuery({
    queryKey: ['service-config', 'status', clusterId, service],
    queryFn: async () => (await serviceConfigApi.status(clusterId, service)).data,
    enabled: !!clusterId && !!service,
    placeholderData: keepPreviousData,
    refetchInterval: STATUS_REFETCH_MS,
  });
}

/** 서비스별 대표 버전·버전 차이 수준 — 레일 사유. */
export function useComponentVersionsAll(clusterId: string) {
  return useQuery({
    queryKey: ['service-config', 'component-versions-all', clusterId],
    queryFn: async () => (await serviceConfigApi.componentVersionsAll(clusterId)).data,
    enabled: !!clusterId,
    refetchInterval: STATUS_REFETCH_MS,
  });
}

/** 한 서비스의 구성 요소 버전 — 헤더 버전 칩·버전 탭·요약 탭. */
export function useComponentVersions(clusterId: string, service: string) {
  return useQuery({
    queryKey: ['service-config', 'component-versions', clusterId, service],
    queryFn: async () => (await serviceConfigApi.componentVersions(clusterId, service)).data,
    enabled: !!clusterId && !!service,
    placeholderData: keepPreviousData,
    refetchInterval: STATUS_REFETCH_MS,
  });
}

/** 수집·가져오기 뒤 이 화면의 서버 상태를 다시 읽는다. */
export function useInvalidateServiceConfig() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['service-config'] });
}

export function useImportServiceConfig(clusterId: string, service: string) {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async () => (await serviceConfigApi.importCurrent(clusterId, service)).data,
    onSuccess: invalidate,
  });
}

/** 편집 중 초안의 의존 규칙 결과 — 호출부가 초안을 디바운스해서 넘긴다. 바뀐 값이 없으면 부르지 않는다. */
export function useServiceConfigEvaluate(
  clusterId: string, service: string, groupId: string | null, values: Record<string, string | null>, enabled: boolean,
) {
  return useQuery({
    queryKey: ['service-config', 'evaluate', clusterId, service, groupId ?? 'default', values],
    queryFn: async () => (await serviceConfigApi.evaluate(clusterId, service, groupId, values)).data,
    enabled: enabled && !!clusterId,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useSaveServiceConfigVersion(clusterId: string, service: string) {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async (body: { baseVersionNo: number; groupId: string | null; values: Record<string, string | null>; note?: string;
      files?: { path: string; content: string }[] | null }) =>
      (await serviceConfigApi.saveVersion(clusterId, service, body)).data,
    onSuccess: invalidate,
  });
}

export function useServiceConfigCompare(
  clusterId: string, service: string, a: number | null, b: number | null, groupId: string | null, enabled: boolean,
) {
  return useQuery({
    queryKey: ['service-config', 'compare', clusterId, service, groupId ?? 'default', a, b],
    queryFn: async () => (await serviceConfigApi.compare(clusterId, service, a as number, b as number, groupId)).data,
    enabled: enabled && !!clusterId && a != null && b != null,
  });
}

export function useRevertServiceConfig(clusterId: string, service: string) {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async ({ versionNo, groupId }: { versionNo: number; groupId: string | null }) =>
      (await serviceConfigApi.revert(clusterId, service, versionNo, groupId)).data,
    onSuccess: invalidate,
  });
}

export function useSaveServiceConfigGroup(clusterId: string, service: string) {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: { name: string; nodePattern: string; description?: string | null } }) =>
      (id ? await serviceConfigApi.updateGroup(clusterId, service, id, body)
        : await serviceConfigApi.createGroup(clusterId, service, body)).data as { id: string; name: string },
    onSuccess: invalidate,
  });
}

export function useDeleteServiceConfigGroup(clusterId: string, service: string) {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async (groupId: string) => { await serviceConfigApi.deleteGroup(clusterId, service, groupId); },
    onSuccess: invalidate,
  });
}

export function useServiceConfigApplyPlan(clusterId: string, service: string, version: number | null, groupId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['service-config', 'apply-plan', clusterId, service, version, groupId ?? 'default'],
    queryFn: async () => (await serviceConfigApi.applyPlan(clusterId, service, version, groupId)).data,
    enabled: enabled && !!clusterId,
  });
}

export function useServiceConfigApplyRuns(clusterId: string, service: string, enabled: boolean) {
  return useQuery({
    queryKey: ['service-config', 'apply-runs', clusterId, service],
    queryFn: async () => (await serviceConfigApi.applyRuns(clusterId, service)).data.items,
    enabled: enabled && !!clusterId,
  });
}

/** 실행 상세 — 진행 중이면 2초마다 다시 읽어 노드별 결과를 채운다. */
export function useServiceConfigApplyRun(clusterId: string, service: string, runId: string | null) {
  return useQuery({
    queryKey: ['service-config', 'apply-run', clusterId, service, runId],
    queryFn: async () => (await serviceConfigApi.applyRun(clusterId, service, runId as string)).data,
    enabled: !!clusterId && !!runId,
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 2000 : false),
  });
}

export function useStopServiceConfigApply(clusterId: string, service: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (runId: string) => { await serviceConfigApi.stopApplyRun(clusterId, service, runId); },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['service-config', 'apply-run'] }),
  });
}

export function useServiceConfigSettings(enabled: boolean) {
  return useQuery({
    queryKey: ['service-config', 'settings'],
    queryFn: async () => (await serviceConfigApi.settings()).data,
    enabled,
  });
}

export function useServiceConfigWatchSettings(enabled: boolean) {
  return useQuery({
    queryKey: ['service-config', 'watch-settings'],
    queryFn: async () => (await serviceConfigApi.watchSettings()).data,
    enabled,
  });
}

export function useUpdateServiceConfigWatchSettings() {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async (body: Partial<import('@/types').ServiceConfigWatchSettings>) => (await serviceConfigApi.updateWatchSettings(body)).data,
    onSuccess: invalidate,
  });
}

export function useUpdateServiceConfigSettings() {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async (body: Partial<import('@/types').ServiceConfigApplySettings>) => (await serviceConfigApi.updateSettings(body)).data,
    onSuccess: invalidate,
  });
}

/** 노드 탭 — 실행이 끝나면 invalidate 로 다시 읽고, 진행 중 확인용으로 30초마다. */
export function useServiceConfigNodes(clusterId: string, service: string, enabled: boolean) {
  return useQuery({
    queryKey: ['service-config', 'nodes', clusterId, service],
    queryFn: async () => (await serviceConfigApi.nodes(clusterId, service)).data,
    enabled: enabled && !!clusterId && !!service,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
}

/** 화면 시간대(분) — 수집 이력의 날짜 경계. */
export const TZ_OFFSET_MIN = -new Date().getTimezoneOffset();

export function useServiceConfigHistory(clusterId: string, service: string, groupId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['service-config', 'history', clusterId, service, groupId ?? 'default'],
    queryFn: async () => (await serviceConfigApi.history(clusterId, service, groupId, TZ_OFFSET_MIN)).data,
    enabled: enabled && !!clusterId && !!service,
  });
}

export function useServiceConfigHistoryDiff(clusterId: string, service: string, day: string | null, groupId: string | null) {
  return useQuery({
    queryKey: ['service-config', 'history-diff', clusterId, service, groupId ?? 'default', day],
    queryFn: async () => (await serviceConfigApi.historyDiff(clusterId, service, day as string, groupId, TZ_OFFSET_MIN)).data,
    enabled: !!clusterId && !!service && !!day,
  });
}

export function useRestoreServiceConfigDay(clusterId: string, service: string) {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async ({ day, groupId }: { day: string; groupId: string | null }) =>
      (await serviceConfigApi.historyRestore(clusterId, service, day, groupId, TZ_OFFSET_MIN)).data,
    onSuccess: invalidate,
  });
}

/** 항목 카탈로그(관리자 편집용) — 대화상자가 열릴 때만 읽는다. */
export function useServiceConfigCatalog(service: string, enabled: boolean) {
  return useQuery({
    queryKey: ['service-config', 'catalog', service],
    queryFn: async () => (await serviceConfigApi.catalog(service)).data.items,
    enabled: enabled && !!service,
  });
}

/** 항목 수정·추가 — 화면 데이터(상태·버전 판정)도 바뀌므로 서비스 구성 전체를 무효화한다. */
export function useSaveServiceConfigCatalogItem(service: string) {
  const invalidate = useInvalidateServiceConfig();
  return useMutation({
    mutationFn: async (arg: { id: string; body: import('@/types').ServiceConfigCatalogUpdate }
      | { id: null; body: import('@/types').ServiceConfigCatalogCreate }) =>
      (arg.id !== null ? await serviceConfigApi.updateCatalogItem(arg.id, arg.body)
        : await serviceConfigApi.createCatalogItem(service, arg.body)).data,
    onSuccess: invalidate,
  });
}
