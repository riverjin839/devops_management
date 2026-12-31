import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { workItemsApi, WorkItemFilters } from '@/services/api';
import { projectKeys } from '@/hooks/useProjects';
import { WorkItemCreate, WorkItemUpdate, KanbanStatus } from '@/types';

export const workItemKeys = {
  all: ['workItems'] as const,
  filtered: (params: object) => ['workItems', params] as const,
  detail: (id: string) => ['workItems', 'detail', id] as const,
};

export function useWorkItems(filters?: WorkItemFilters) {
  return useQuery({
    queryKey: filters ? workItemKeys.filtered(filters) : workItemKeys.all,
    queryFn: async () => {
      const { data } = await workItemsApi.getAll(filters);
      return data;
    },
    staleTime: 1000 * 30,
  });
}

/** 업무 상세 단건 조회 — 목록(useWorkItems)은 정렬/상한이 걸려 있어 그 범위 밖의(오래된)
 *  업무는 목록에서 찾지 못해 "업무를 찾을 수 없습니다"로 오탐한다(홈 위젯처럼 더 넓은
 *  범위로 조회한 화면에서 딥링크로 들어올 때 특히). 상세 화면은 항상 단건 API 로 직접 조회. */
export function useWorkItem(id?: string) {
  return useQuery({
    queryKey: workItemKeys.detail(id ?? ''),
    queryFn: async () => (await workItemsApi.getById(id!)).data,
    enabled: !!id,
    staleTime: 1000 * 30,
  });
}

// 홈(업무 현황) 대시보드 위젯 전용 상한. 기본 GET /work-items 는 started_at desc +
// limit=100 이라, 업무가 100건을 넘으면 가장 오래된(=지연되기 쉬운) 건부터 조용히 잘려
// KPI/알람/달력이 부분 데이터 기준이 된다. 홈 위젯은 넉넉한 상한으로 조회해 이를 완화한다.
// (근본 해법은 화면별 기간 스코프 쿼리 — 데이터가 계속 늘면 상한도 결국 부족해진다.)
export const HOME_WORK_ITEMS_LIMIT = 500;

/** 홈 위젯이 공유하는 work item 조회 — 동일 인자로 캐시를 공유한다. */
export function useHomeWorkItems() {
  return useWorkItems({ limit: HOME_WORK_ITEMS_LIMIT });
}

/** work item 변경 후 무효화할 쿼리 — 목록(workItems)과 담당자/오늘 요약(items/today)을 함께.
 *  today/summary 는 별도 키 prefix(`['items','today']`)라 workItemKeys.all 무효화에 안 걸린다. */
function invalidateWorkItemQueries(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: workItemKeys.all });
  queryClient.invalidateQueries({ queryKey: ['items', 'today'] });
  // WBS — 프로젝트에 넣거나 뺀 업무와 진척 수가 바로 맞게.
  queryClient.invalidateQueries({ queryKey: ['wbs-work-items'] });
  queryClient.invalidateQueries({ queryKey: projectKeys.all });
  // 업무 일정 알람(알림 종) — 완료·마감일 변경이 바로 반영되게.
  queryClient.invalidateQueries({ queryKey: ['myWorkAlarms'] });
}

export function useCreateWorkItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: WorkItemCreate) => workItemsApi.create(data),
    onSuccess: () => invalidateWorkItemQueries(queryClient),
  });
}

export function useUpdateWorkItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: WorkItemUpdate }) =>
      workItemsApi.update(id, data),
    onSuccess: () => invalidateWorkItemQueries(queryClient),
  });
}

export function useDeleteWorkItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => workItemsApi.delete(id),
    onSuccess: () => invalidateWorkItemQueries(queryClient),
  });
}

export function useWorkItemComments(itemId?: string) {
  return useQuery({
    queryKey: ['workItemComments', itemId],
    queryFn: async () => (await workItemsApi.listComments(itemId!)).data,
    enabled: !!itemId,
  });
}

export function useAddWorkItemComment(itemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => workItemsApi.addComment(itemId, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workItemComments', itemId] }),
  });
}

export function useDeleteWorkItemComment(itemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string) => workItemsApi.deleteComment(commentId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workItemComments', itemId] }),
  });
}

export function useWorkItemActivities(itemId?: string) {
  return useQuery({
    queryKey: ['workItemActivities', itemId],
    queryFn: async () => (await workItemsApi.listActivities(itemId!)).data,
    enabled: !!itemId,
  });
}

export function usePatchWorkItemStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, kanbanStatus }: { id: string; kanbanStatus: KanbanStatus }) =>
      workItemsApi.patchStatus(id, kanbanStatus),
    onSuccess: () => invalidateWorkItemQueries(queryClient),
  });
}

// ── 날짜별 시간 블록 (time blocks) ──────────────────────────────────────────────
export const timeBlockKeys = {
  range: (start: string, end: string) => ['workItemTimeBlocks', 'range', start, end] as const,
};

/** 기간 내 모든 업무의 시간 블록 — 당일 스케줄 보드용. */
export function useTimeBlocksRange(start: string, end: string, enabled = true) {
  return useQuery({
    queryKey: timeBlockKeys.range(start, end),
    queryFn: async () => (await workItemsApi.listTimeBlocksRange(start, end)).data,
    enabled,
    staleTime: 1000 * 15,
  });
}

function useInvalidateTimeBlocks() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['workItemTimeBlocks'] });
    qc.invalidateQueries({ queryKey: workItemKeys.all });
  };
}

export function useCreateTimeBlock() {
  const invalidate = useInvalidateTimeBlocks();
  return useMutation({
    mutationFn: ({ itemId, data }: {
      itemId: string;
      data: { blockDate: string; startMinute: number; endMinute: number; note?: string | null };
    }) => workItemsApi.createTimeBlock(itemId, data),
    onSuccess: invalidate,
  });
}

export function useUpdateTimeBlock() {
  const invalidate = useInvalidateTimeBlocks();
  return useMutation({
    mutationFn: ({ blockId, data }: {
      blockId: string;
      data: { blockDate?: string; startMinute?: number; endMinute?: number; note?: string | null };
    }) => workItemsApi.updateTimeBlock(blockId, data),
    onSuccess: invalidate,
  });
}

export function useDeleteTimeBlock() {
  const invalidate = useInvalidateTimeBlocks();
  return useMutation({
    mutationFn: (blockId: string) => workItemsApi.deleteTimeBlock(blockId),
    onSuccess: invalidate,
  });
}

/** 업무 구독(watch) 켜기/끄기 — 담당자가 아니어도 댓글·상태 변경 알림을 받는다. */
export function useToggleWatchWorkItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, watch }: { id: string; watch: boolean }) =>
      (watch ? workItemsApi.watch(id) : workItemsApi.unwatch(id)).then((r) => r.data),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: workItemKeys.detail(id) });
    },
  });
}
