// 다중 클러스터 모드에서 같은 노드명이 여러 클러스터에 존재할 수 있어
// (예: 모든 클러스터에 master-1 이 있음) 클러스터로 한정한 키로 식별한다.
export const SEP = '::';
export const makeKey = (clusterId: string, nodeName: string) => `${clusterId}${SEP}${nodeName}`;
export const splitKey = (k: string): { clusterId: string; nodeName: string } => {
  const i = k.indexOf(SEP);
  return i < 0 ? { clusterId: '', nodeName: k } : { clusterId: k.slice(0, i), nodeName: k.slice(i + SEP.length) };
};
