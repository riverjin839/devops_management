// 신규 구축 초안 — 고른 노드와 고친 원문. 화면을 떠나도 남도록 브라우저에 둔다(접속 정보는 담지 않는다).
import { useCallback, useState } from 'react';
import type { BuildApiMode, BuildHost, BuildPlanCheck } from '@/types';

export interface PickedNode { name: string; address: string; rack: string | null; cpu: number | null; memoryGb: number | null; cp: boolean }
export interface Draft {
  /** 등록까지 끝났으면 그 클러스터. 이름·버전·실행 클러스터는 더 바꾸지 않는다. */
  clusterId?: string;
  name: string;
  /** 설정의 GitLab 그룹에서 고른 프로젝트. 비우면 설정의 프로젝트. */
  project: string;
  kubespray: string;
  k8s: string;
  cni: string;
  /** 고정한 컴포넌트 버전 — 비우면 Kubespray 기본값. */
  pins: { name: string; version: string }[];
  /** null 이면 설정의 우선 선택. */
  runner: string | null;
  nodes: PickedNode[];
  /** 서버 목록에 없어 붙여넣은 서버. */
  added: PickedNode[];
  /** 직접 고른 방식과 주소. 비어 있으면 추천을 쓴다. */
  api: { mode: BuildApiMode | null; vip: string; lb: string };
  source: { inventory: string; extraVars: string } | null;
  /** `source` 를 만든 입력. 달라지면 다시 만든다. */
  madeFrom: string;
  step: number;
}

const EMPTY: Draft = { name: '', project: '', kubespray: '', k8s: '', cni: 'calico', pins: [], runner: null, nodes: [], added: [], api: { mode: null, vip: '', lb: '' }, source: null, madeFrom: '', step: 0 };
const key = (clusterId: string | null) => `pep:build-draft:${clusterId ?? 'new'}`;

export function useDraft(clusterId: string | null, initial: Partial<Draft>) {
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const saved = localStorage.getItem(key(clusterId));
      if (saved) return { ...EMPTY, ...JSON.parse(saved), ...initial };
    } catch { /* 읽을 수 없는 초안은 버린다 */ }
    return { ...EMPTY, ...initial };
  });
  const patch = useCallback((p: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => setDraft((d) => {
    const next = { ...d, ...(typeof p === 'function' ? p(d) : p) };
    try { localStorage.setItem(key(clusterId), JSON.stringify(next)); } catch { /* 저장 공간이 없어도 화면은 쓴다 */ }
    return next;
  }), [clusterId]);
  const clear = useCallback(() => localStorage.removeItem(key(clusterId)), [clusterId]);
  return { draft, patch, clear };
}

export const cpsOf = (d: Pick<Draft, 'nodes'>) => d.nodes.filter((n) => n.cp);
export const workersOf = (d: Pick<Draft, 'nodes'>) => d.nodes.filter((n) => !n.cp);
export const toHosts = (nodes: PickedNode[]): BuildHost[] => nodes.map(({ name, address }) => ({ name, address }));
export const signature = (d: Draft, api: { mode: BuildApiMode; address: string } | null) =>
  JSON.stringify([d.kubespray, d.k8s, d.cni, d.pins, api, d.nodes.map((n) => [n.name, n.address, n.cp]).sort()]);

/** 고친 인벤토리를 고른 노드에 되돌려 적는다 — 앞 단계로 가도 같은 노드가 보인다. */
export function nodesFrom(result: BuildPlanCheck['nodes'], d: Draft): Pick<Draft, 'nodes' | 'added'> {
  const known = new Map([...d.added, ...d.nodes].map((n) => [n.name, n]));
  const nodes = result.map((n) => ({
    ...(known.get(n.name) ?? { rack: null, cpu: null, memoryGb: null }), name: n.name, address: n.address, cp: n.roles.includes('kube_control_plane'),
  }));
  const fresh = nodes.filter((n) => !known.has(n.name));
  return { nodes, added: fresh.length ? [...d.added, ...fresh] : d.added };
}

const NAME = /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/;
const IP = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const isIp = (s: string) => IP.exec(s)?.slice(1).every((x) => Number(x) < 256) ?? false;
export const isApiAddress = (s: string) => isIp(s.split(':')[0]) && /^[^:]+(:\d{1,5})?$/.test(s);
const node = (name: string, address: string, rack: string | null, cp: boolean): PickedNode => ({ name, address, rack, cpu: null, memoryGb: null, cp });

/** 엑셀에서 붙여넣은 줄 — 이름 · IP · 역할 · 랙(뒤 둘은 없어도 된다). */
export function parsePaste(text: string): { nodes: PickedNode[]; bad: string | null } {
  const nodes: PickedNode[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const [name, address = '', ...rest] = line.split(/[\s,]+/);
    const role = rest.find((x) => /^(cp|master|control|컨트롤|worker|node|워커)/i.test(x));
    if (!NAME.test(name) || !isIp(address)) return { nodes, bad: line };
    nodes.push(node(name, address, rest.find((x) => x !== role) ?? null, !!role && /^(cp|master|control|컨트롤)/i.test(role)));
  }
  return { nodes, bad: null };
}

/** `gpu-b01-[01-40]` 과 시작 IP 로 서버를 만든다. */
export function expandRange(pattern: string, first: string): { nodes: PickedNode[]; bad: string | null } {
  const m = /^(.*)\[(\d+)-(\d+)\](.*)$/.exec(pattern.trim());
  const from = Number(m?.[2]);
  const n = Number(m?.[3]) - from + 1;
  if (!m || !isIp(first) || n < 1 || n > 1000) return { nodes: [], bad: '이름은 gpu-b01-[01-40], IP 는 첫 서버의 IP 를 넣으세요' };
  const base = first.split('.').reduce((a, x) => a * 256 + Number(x), 0);
  const nodes = Array.from({ length: n }, (_, i) => {
    const ip = base + i;
    return node(`${m[1]}${String(from + i).padStart(m[2].length, '0')}${m[4]}`, [24, 16, 8, 0].map((s) => Math.floor(ip / 2 ** s) % 256).join('.'), null, false);
  });
  const bad = nodes.find((x) => !NAME.test(x.name) || !isIp(x.address));
  return { nodes: bad ? [] : nodes, bad: bad ? `${bad.name} — 이름에 쓸 수 없는 글자` : null };
}
