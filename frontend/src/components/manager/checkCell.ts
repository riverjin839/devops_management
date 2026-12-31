import { clusterHref } from '@/lib/clusterHref';
import type { ManagerCluster, ManagerLevel } from '@/types';
import { SERVICE_NAME, appHref, osHref, serviceHref } from './shared';

/** `none` = 판정할 결과가 없는 칸 — 행 레벨에는 들어가지 않는다. */
export interface CellVal { level: ManagerLevel | 'none'; text: string; title: string; to: string }

const more = (names: string[]) => (names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0] ?? '');

/** 점검 — 상태에 반영하는 정기 실행 그룹의 최근 결과(K8S 인스펙터). */
export function checkCell(c: ManagerCluster): CellVal {
  const { problems, status, level } = c.checks;
  const none = status === 'none';
  return {
    level: none ? 'none' : level, text: none ? '결과 없음' : more(problems.map((p) => p.name)),
    title: problems.map((p) => (p.message ? `${p.name}: ${p.message}` : p.name)).join('\n') || (none ? '점검 결과 없음' : '점검 정상'),
    to: clusterHref(c.id, 'inspector', '?scope=schedule'),
  };
}

export function k8sCell(c: ManagerCluster): CellVal {
  if (!c.hasKubeconfig) return { level: 'unknown', text: '미등록', title: c.problems.join('\n') || 'kubeconfig 미등록', to: '/cluster-manage' };
  const bad = c.k8s.services.filter((s) => s.level !== 'ok');
  return {
    level: c.k8s.level,
    text: more(bad.map((s) => SERVICE_NAME[s.key] ?? s.key)),
    title: bad.map((s) => `${s.key}: ${s.reasons.join(', ') || '상태 확인 필요'}`).join('\n') || `서비스 ${c.k8s.services.length}개 정상`,
    to: serviceHref(c.id, bad[0]?.key ?? c.k8s.services[0]?.key ?? ''),
  };
}

export function osCell(c: ManagerCluster): CellVal | null {
  if (!c.hasKubeconfig) return null;
  const reasons = [...c.os.reasons, ...c.os.services.flatMap((s) => s.reasons)];
  return { level: c.os.level, text: reasons[0] ?? '', title: [...new Set(reasons)].join('\n') || c.os.osLabel || '노드 OS', to: osHref(c.id) };
}

export function appCell(c: ManagerCluster): CellVal | null {
  const items = c.apps.items;
  if (!c.hasKubeconfig || !items.length) return null;
  const bad = items.filter((a) => a.level !== 'ok');
  return {
    level: c.apps.level,
    text: more(bad.map((a) => `${a.name} ${a.ready}/${a.total}`)),
    title: bad.map((a) => `${a.name} (${a.namespace}): ${a.reasons.join(', ') || '상태 확인 필요'}`).join('\n') || `앱 ${items.length}개 정상`,
    to: appHref((bad[0] ?? items[0]).id),
  };
}

/** 클러스터가 정상이 아닌 까닭 한 줄 — 클러스터 상태와 같은 레벨인 첫 영역. */
export function mainReason(c: ManagerCluster): string {
  if (c.level === 'ok') return '';
  const areas = [['K8S', k8sCell(c)], ['노드 OS', osCell(c)], ['앱', appCell(c)], ['점검', checkCell(c)]] as const;
  const hit = areas.find(([, v]) => v?.level === c.level);
  return hit ? `${hit[0]} ${hit[1]?.text || '확인 필요'}` : c.problems[0] ?? '확인 필요';
}
