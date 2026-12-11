/**
 * 클러스터 화면 주소 — DevOps Manager 안의 클러스터 화면(`/manager/clusters/:clusterId/:view`).
 * 2026-12-09 사이드 레일의 "K8s 클러스터" 앱(`/manager/clusters/:clusterId/:view`)을 Manager 로 옮기면서 주소를 만드는 곳을
 * 여기 하나로 모았다. 옛 `/k8s/...` 주소는 App.tsx 가 이 주소로 넘긴다.
 */
export const CLUSTER_BASE = '/manager/clusters';

/** `/manager/clusters/:id[/:view][?search]` — `search` 는 `?` 포함 문자열 그대로 붙인다. */
export function clusterHref(clusterId: string, view?: string, search = ''): string {
  return `${CLUSTER_BASE}/${clusterId}${view ? `/${view}` : ''}${search}`;
}
