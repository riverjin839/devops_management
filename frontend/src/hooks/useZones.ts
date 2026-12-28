import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { uiSettingsApi } from '@/services/api';
import { ALL_ZONES, groupByZone } from '@/lib/zones';

const KEY = ['ui-settings', 'cluster-regions'] as const;
const NONE: string[] = [];

/** 지역 목록(설정 ▸ 지역) — 배열 순서가 화면 순서다. */
export function useClusterRegions() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => (await uiSettingsApi.getClusterRegions()).data.regions,
    staleTime: 60_000,
  });
}

export function useUpdateClusterRegions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (regions: string[]) => uiSettingsApi.updateClusterRegions(regions),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/**
 * 지역별 묶음과 주소(`?zone=`)가 고른 지역.
 * - `step`: 지역 목록을 먼저 보여 줄 차례(지역이 둘 이상이고 아직 고르지 않음).
 * - `scoped`: 고른 지역의 클러스터. 고르지 않았으면 전체.
 */
export function useZones<T extends { region?: string | null }>(clusters: T[]) {
  const { data: order = NONE } = useClusterRegions();
  const param = useSearchParams()[0].get('zone');
  const groups = useMemo(() => groupByZone(clusters, order), [clusters, order]);
  const picked = groups.find(([z]) => z === param);
  const multi = groups.length > 1;
  return {
    groups,
    multi,
    zone: picked ? picked[0] : null,
    all: param === ALL_ZONES,
    step: multi && !picked && param !== ALL_ZONES,
    scoped: picked ? picked[1] : clusters,
  };
}
