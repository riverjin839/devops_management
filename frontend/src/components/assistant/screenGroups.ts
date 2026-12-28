import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { GROUPS, isHubAbsorbed, type NavGroup } from '@/components/layout/navConfig';
import { useNavCatalog } from '@/hooks/useNavCatalog';

export interface ScreenGroup {
  group: NavGroup;
  label: string;
  paths: string[];
}

/**
 * 업무 도메인 화면 묶음(navConfig `GROUPS` 중 domain `work` — 업무 · 지식·문서) — 접근 제어로 막힌 화면은 뺀다.
 * 2026-12-14 상단바 앱 제거로 이 화면들의 진입로가 어시스턴트 사이드바로 옮겨왔다(통합 문서 계획 1단계).
 */
export function useAssistantScreenGroups(): ScreenGroup[] {
  const { t } = useTranslation();
  const { navMap, featureAllowed } = useNavCatalog();
  return useMemo(
    () => GROUPS
      .filter((g) => g.domain === 'work')
      .map((g) => ({
        group: g,
        label: t(`nav.group.${g.labelKey}`),
        paths: g.paths.filter((p) => navMap[p] && featureAllowed(p) && !isHubAbsorbed(p)),
      }))
      .filter((g) => g.paths.length > 0),
    [t, navMap, featureAllowed],
  );
}
