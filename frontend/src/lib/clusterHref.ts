/**
 * 클러스터 화면 주소를 만드는 곳. 운영은 `/manager/clusters/:id/:view`, 점검은 `/inspect/clusters/:id/:view`(D-305).
 * 어느 쪽인지는 뷰가 정한다 — 화면을 그리는 `ManagerClusterPage` 가 어긋난 주소를 맞는 쪽으로 넘긴다.
 */
export const CLUSTER_BASE = '/manager/clusters';
export const INSPECT_BASE = '/inspect/clusters';

export type ClusterMode = 'ops' | 'check';
export const MODE_HOME: Record<ClusterMode, string> = { ops: '/manager', check: '/inspect' };
/** 클러스터 목록 — `/inspect` 는 바로 인스펙터를 열어서(D-313) 목록은 `?zone=` 로 연다. */
export const MODE_LIST: Record<ClusterMode, string> = { ops: '/manager', check: '/inspect?zone=all' };
export const MODE_LABEL: Record<ClusterMode, string> = { ops: 'K8S 운영', check: 'K8S 점검' };
export const MODE_DEFAULT_VIEW: Record<ClusterMode, string> = { ops: 'status', check: 'inspector' };

/** 점검에 속하는 뷰 — 지운 뷰(`checks`·`node-inspector`)도 옛 링크가 바로 점검 주소로 가게 넣는다. */
const CHECK_VIEWS: ReadonlySet<string> = new Set(['inspector', 'ai-diagnose', 'incident', 'tcpdump', 'checks', 'node-inspector']);

export function viewMode(view: string): ClusterMode {
  return CHECK_VIEWS.has(view) ? 'check' : 'ops';
}

/** `search` 는 `?` 포함 문자열 그대로 붙인다. */
export function clusterHref(clusterId: string, view?: string, search = ''): string {
  const base = view && viewMode(view) === 'check' ? INSPECT_BASE : CLUSTER_BASE;
  return `${base}/${clusterId}${view ? `/${view}` : ''}${search}`;
}

export function pathMode(pathname: string): ClusterMode {
  return pathname === MODE_HOME.check || pathname.startsWith(`${MODE_HOME.check}/`) ? 'check' : 'ops';
}

/** 클러스터 화면 주소에서 클러스터·뷰를 읽는다. 다른 화면이면 둘 다 undefined. */
export function parseClusterPath(pathname: string): { clusterId?: string; view?: string } {
  const m = /^\/(?:manager|inspect)\/clusters\/([^/?#]+)(?:\/([^/?#]+))?/.exec(pathname);
  return m ? { clusterId: m[1], view: m[2] } : {};
}

/** K8S 구축 — 클러스터 화면의 탭(진행·업그레이드 영향·구성·이력)은 `?tab=`, 지난 작업은 `?run=`. */
export const BUILD_HOME = '/build';
export const BUILD_NEW = '/build/new';
export const BUILD_BASE = '/build/clusters';
export const buildHref = (clusterId: string, search = '') => `${BUILD_BASE}/${clusterId}${search}`;
