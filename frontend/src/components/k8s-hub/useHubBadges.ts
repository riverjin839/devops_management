import { useMemo } from 'react';
import { useInspectorCluster } from '@/hooks/useInspector';
import { useServiceConfigStatusAll } from '@/hooks/useServiceConfig';
import { useLlmOpsFindings } from '@/hooks/useLlmOps';

/** 탭·하위 메뉴 배지 한 칸 — 실패(빨강)·경고(노랑) 개수. 둘 다 0 이면 배지를 그리지 않는다. */
export interface HubBadge {
  fail: number;
  warn: number;
}

export type HubBadges = Readonly<Record<string, HubBadge>>;

/**
 * 허브 탭 배지(CM 「All Health Issues [4]」 처럼 — 탭을 열지 않아도 어느 화면에 손볼 것이 있는지).
 * 이미 있는 조회만 쓴다(새 수집 없음): K8S 인스펙터 = 최근 실행 판정, 서비스 구성 = 서비스별 상태 수준.
 * 조회가 실패하거나 아직 없으면 그 칸은 비운다(배지가 없을 뿐 탭은 그대로).
 */
export function useHubBadges(clusterId: string): HubBadges {
  const inspector = useInspectorCluster(clusterId);
  const services = useServiceConfigStatusAll(clusterId);
  const aiFindings = useLlmOpsFindings(clusterId, 'active');

  return useMemo(() => {
    const out: Record<string, HubBadge> = {};
    const run = inspector.data?.cluster.id === clusterId ? inspector.data.lastRun : null;
    if (run && run.status === 'done' && run.summary) {
      out.inspector = { fail: run.summary.fail ?? 0, warn: (run.summary.warn ?? 0) + (run.summary.error ?? 0) };
    }

    const svc = services.data?.services;
    if (svc) {
      const levels = Object.values(svc).map((x) => x.level);
      out.services = { fail: levels.filter((l) => l === 'critical').length, warn: levels.filter((l) => l === 'warning').length };
    }
    const ai = aiFindings.data;
    if (ai && ai.length) {
      out['ai-diagnose'] = { fail: ai.filter((f) => f.severity === 'critical').length, warn: ai.filter((f) => f.severity !== 'critical').length };
    }
    return out;
  }, [clusterId, inspector.data, services.data, aiFindings.data]);
}

/** 여러 화면 배지의 합 — 상위 탭 배지. */
export function sumBadges(badges: HubBadges, ids: readonly string[]): HubBadge {
  return ids.reduce<HubBadge>((a, id) => {
    const b = badges[id];
    return b ? { fail: a.fail + b.fail, warn: a.warn + b.warn } : a;
  }, { fail: 0, warn: 0 });
}
