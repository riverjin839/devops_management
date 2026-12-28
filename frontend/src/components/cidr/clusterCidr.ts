import type { Cluster, ClusterManageUpdate } from '@/types';
import { parseCidr, type CidrInfo } from './cidrMath';

// ── 등록 클러스터 대역 (노드·파드·서비스) ─────────────────────────────────────

export type ClusterCidrField = 'cidr' | 'podCidr' | 'svcCidr';

export const CLUSTER_CIDR_FIELDS: ReadonlyArray<{ key: ClusterCidrField; label: string; band: string }> = [
  { key: 'cidr', label: '노드 CIDR', band: '노드 대역' },
  { key: 'podCidr', label: '파드 CIDR', band: '파드 대역' },
  { key: 'svcCidr', label: '서비스 CIDR', band: '서비스 대역' },
];

export interface ClusterRange {
  clusterId: string;
  clusterName: string;
  field: ClusterCidrField;
  band: string;
  cidr: string;
}

export interface UnparsedValue {
  clusterName: string;
  band: string;
  value: string;
}

/** 쉼표·공백으로 구분된 CIDR 목록을 나눈다(듀얼스택 `10.0.0.0/16,fd00::/108` 등). */
export function splitCidrList(value: string | null | undefined): string[] {
  if (!value) return [];
  return value.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
}

/** 보이는 클러스터의 노드·파드·서비스 CIDR 을 비교 단위로 펼친다. 해석 못 한 값(IPv6 등)은 따로 모은다. */
export function collectClusterRanges(clusters: Cluster[]): { ranges: ClusterRange[]; unparsed: UnparsedValue[] } {
  const ranges: ClusterRange[] = [];
  const unparsed: UnparsedValue[] = [];
  for (const c of clusters) {
    for (const f of CLUSTER_CIDR_FIELDS) {
      for (const value of splitCidrList(c[f.key])) {
        if (parseCidr(value)) {
          ranges.push({ clusterId: c.id, clusterName: c.name, field: f.key, band: f.band, cidr: value });
        } else {
          unparsed.push({ clusterName: c.name, band: f.band, value });
        }
      }
    }
  }
  return { ranges, unparsed };
}

export function buildClusterCidrUpdate(field: ClusterCidrField, info: CidrInfo): ClusterManageUpdate {
  const cidr = `${info.network}/${info.prefix}`;
  switch (field) {
    case 'podCidr':
      return { podCidr: cidr, podFirstHost: info.firstHost, podLastHost: info.lastHost };
    case 'svcCidr':
      return { svcCidr: cidr, svcFirstHost: info.firstHost, svcLastHost: info.lastHost };
    default:
      return { cidr, firstHost: info.firstHost, lastHost: info.lastHost };
  }
}
