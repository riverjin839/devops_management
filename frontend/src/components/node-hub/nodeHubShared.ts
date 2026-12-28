// 노드 허브 공용 — 상태 라벨·필터·시간 표기. 상태 색은 비정상에만 쓴다(정상은 중립, DESIGN_SYSTEM §12.12-3).
import type { NodeHubRow, NodeHubStatus } from '@/types';

export const STATUS_LABEL: Record<NodeHubStatus, string> = {
  critical: '비정상',
  warning: '경고',
  unknown: '알 수 없음',
  healthy: '정상',
};

export type RoleFilter = 'all' | 'control-plane' | 'worker' | 'gpu';
export type FlagFilter = 'problem' | 'maintenance' | 'cordoned' | 'agent';

export function roleOf(n: NodeHubRow): Exclude<RoleFilter, 'all'> {
  if (n.roles.includes('control-plane')) return 'control-plane';
  if (n.roles.some((r) => r.toLowerCase().includes('gpu'))) return 'gpu';
  return 'worker';
}

export function roleLabel(n: NodeHubRow): string {
  const r = roleOf(n);
  if (r === 'control-plane') return '컨트롤 플레인';
  if (r === 'gpu') return 'GPU';
  const extra = n.roles.filter((x) => x !== 'worker');
  return extra.length ? `워커 · ${extra.join(', ')}` : '워커';
}

/** 검색: 노드명·IP·역할. `*`·`?` 가 있으면 glob 로 본다(유지보수 대상 입력과 같은 문법). */
export function matchesQuery(n: NodeHubRow, q: string): boolean {
  const s = q.trim();
  if (!s) return true;
  if (/[*?[]/.test(s)) {
    try {
      const re = new RegExp(`^${s.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
      return re.test(n.name);
    } catch {
      return false;
    }
  }
  const lower = s.toLowerCase();
  return n.name.toLowerCase().includes(lower) || (n.ip ?? '').includes(lower) || n.roles.some((r) => r.includes(lower));
}

export function matchesFlag(n: NodeHubRow, f: FlagFilter): boolean {
  switch (f) {
    case 'problem': return n.status !== 'healthy';
    case 'maintenance': return n.inMaintenance;
    case 'cordoned': return n.unschedulable;
    case 'agent': return n.agent === null || n.agent.state === 'offline';
  }
}

export function agentLabel(n: NodeHubRow): { text: string; tone: 'muted' | 'warn' } {
  const a = n.agent;
  if (!a) return { text: '에이전트 없음', tone: 'muted' };
  if (a.state === 'offline') return { text: `무응답 ${ago(a.lastSeenAgeSec)}`, tone: 'warn' };
  if (a.state === 'late') return { text: `늦음 ${ago(a.lastSeenAgeSec)}`, tone: 'warn' };
  if (a.state === 'unknown') return { text: '보고 없음', tone: 'muted' };
  return { text: `${ago(a.lastSeenAgeSec)} 전`, tone: 'muted' };
}

export function ago(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return '—';
  if (sec < 60) return `${sec}초`;
  if (sec < 3600) return `${Math.floor(sec / 60)}분`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}시간`;
  return `${Math.floor(sec / 86400)}일`;
}

export function locationLabel(n: NodeHubRow): string {
  const l = n.location;
  if (!l) return '—';
  return [l.site, l.hall, l.rack, l.u !== null && l.u !== undefined ? `U${l.u}` : null].filter(Boolean).join(' · ');
}

/** 로컬 시각 `MM/DD HH:mm`. */
export function shortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
