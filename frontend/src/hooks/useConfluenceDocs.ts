import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { confluenceDocsApi, workGuidesApi } from '@/services/api';
import { workGuideKeys } from '@/hooks/useWorkGuide';
import type {
  ConfluenceDocExportRequest,
  ConfluenceDocImportRequest,
  ConfluenceDocSearchRequest,
  ConfluenceDocsSettings,
} from '@/types';

export const confluenceDocsKeys = {
  settings: ['confluence-docs', 'settings'] as const,
  guideSearch: (q: string) => ['work-guides', 'search', q] as const,
  remote: (guideId: string) => ['confluence-docs', 'remote', guideId] as const,
};

/** Confluence 페이지 검색 (가져오기 위저드 1단계) */
export function useConfluenceDocSearch() {
  return useMutation({
    mutationFn: async (data: ConfluenceDocSearchRequest) =>
      (await confluenceDocsApi.search(data)).data,
  });
}

// 문서 허브 색인(/documents 표)도 문서 동기화 상태를 담으므로 같이 새로 읽는다.
function invalidateGuides(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: workGuideKeys.all });
  qc.invalidateQueries({ queryKey: ['doc-index'] });
}

/** 가져오기 — dryRun 프리뷰와 커밋 모두 이 훅으로 호출한다 */
export function useConfluenceDocImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: ConfluenceDocImportRequest) =>
      (await confluenceDocsApi.import(data)).data,
    onSuccess: (result) => {
      if (!result.dryRun) invalidateGuides(qc);
    },
  });
}

/** 문서 → Confluence 게시 (신규 생성 또는 같은 페이지 새 버전) */
export function useConfluenceDocExport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ guideId, data }: { guideId: string; data?: ConfluenceDocExportRequest }) =>
      (await confluenceDocsApi.export(guideId, data)).data,
    onSuccess: () => invalidateGuides(qc),
  });
}

/** 연결된 Confluence 페이지 내용으로 다시 가져오기 (로컬 덮어쓰기).
 *  게시 안 한 PEP 수정본이 있으면 force 없이는 status `conflict` 로 돌아온다. */
export function useConfluenceDocPull() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ guideId, force = false }: { guideId: string; force?: boolean }) =>
      (await confluenceDocsApi.pull(guideId, force)).data,
    onSuccess: () => invalidateGuides(qc),
  });
}

/** 연결된 페이지의 지금 원격 버전·수정자 — 게시·덮어쓰기 확인 화면이 열릴 때만 조회 */
export function useConfluenceDocRemote(guideId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: confluenceDocsKeys.remote(guideId ?? ''),
    queryFn: async () => (await confluenceDocsApi.remote(guideId as string)).data,
    enabled: enabled && Boolean(guideId),
    staleTime: 0,
    gcTime: 0,
  });
}

export function useConfluenceDocsSettings() {
  return useQuery({
    queryKey: confluenceDocsKeys.settings,
    queryFn: async () => (await confluenceDocsApi.settings()).data,
    staleTime: 1000 * 60,
  });
}

export function useUpdateConfluenceDocsSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: ConfluenceDocsSettings) =>
      (await confluenceDocsApi.updateSettings(data)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: confluenceDocsKeys.settings }),
  });
}

/** 문서 시맨틱 검색 (AI 검색 토글 on 일 때만 enabled) */
export function useGuideSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: confluenceDocsKeys.guideSearch(q),
    queryFn: async () => (await workGuidesApi.search(q)).data,
    enabled: enabled && q.trim().length > 0,
    staleTime: 1000 * 30,
  });
}
