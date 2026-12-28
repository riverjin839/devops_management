// TCPDUMP 설정 — 마법사가 채우고 화면이 「다시 실행」에 다시 쓴다. 개인키는 메모리에만 있고 프리셋에 들어가지 않는다.
import type { useSshLogin } from '@/hooks/useSshLogin';
import type { NodeSummary } from '@/services/api';
import type { TcpdumpCandidate, TcpdumpMultiSpec, TcpdumpPoint, TcpdumpRole, TcpdumpSshAuth, TcpdumpTestSpec } from '@/types';

export const MAX_POINTS = 12;
export const ROLE_LABEL: Record<TcpdumpRole, string> = { src: '출발지', hop: '노드', pod: '파드' };
export const LABEL = 'block text-xs font-semibold text-foreground';

export interface TcpdumpSetup {
  spec: TcpdumpMultiSpec;
  /** 테스트를 보내는 노드 — 이름은 `spec.test.sender` */
  senderHost: string;
  maxNodes: number;
  sshPort: number;
  authMode: 'password' | 'key';
  privateKey: string;
}

export type SshLogin = ReturnType<typeof useSshLogin>;

export const EMPTY_SETUP: TcpdumpSetup = {
  spec: {
    points: [],
    test: { method: 'nc', sender: '', target: '', count: 5, gap: 1, sport: 40000 },
    options: { proto: 'tcp', extraFilter: '', duration: 120, packets: 2000, snaplen: 128 },
  },
  senderHost: '', maxNodes: 50, sshPort: 22, authMode: 'password', privateKey: '',
};

export const authOf = (s: TcpdumpSetup, login: SshLogin): TcpdumpSshAuth => ({
  port: s.sshPort, username: login.username,
  ...(s.authMode === 'password' ? { password: login.password } : { privateKey: s.privateKey }),
});

/** 호출마다 최대 5초 + 간격 — 캡처가 호출보다 먼저 끝나지 않게(서버 검사와 같은 식). */
export const minDuration = (t: TcpdumpTestSpec) => Math.ceil(t.count * (5 + t.gap) + 2);

/** 쓴 출발 포트는 TIME_WAIT(약 60초) 동안 다시 못 쓴다 — 다음 실행은 다음 구간에서 시작한다. */
export const nextSport = (t: TcpdumpTestSpec, used: number) => (t.sport + used + t.count > 65000 ? 40000 : t.sport + used);

/** 화면용 도착지 — nc 의 `주소 포트` 는 `주소:포트` 로. */
export const targetLabel = (t: TcpdumpTestSpec) => (t.method === 'nc' ? t.target.trim().replace(/\s+/, ':') : t.target.trim());

export const nodeIp = (n: NodeSummary) => n.internalIp || n.externalIp || n.name;

export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  let i = 2;
  while (taken.includes(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

export const pointOf = ({ role, name, host, ip, port, iface, podIp, podNamespace, podName, backend }: TcpdumpCandidate): TcpdumpPoint =>
  ({ role, name, host, ip, port, iface, podIp, podNamespace, podName, backend });

/** 추천 없이 고를 때의 후보 — 테스트 실행 노드(추천) + K8S 노드 전부. */
export function manualCandidates(nodes: NodeSummary[], sender: string, senderHost: string): TcpdumpCandidate[] {
  const base = { port: null, iface: 'any', packets: 0 };
  const src: TcpdumpCandidate = {
    ...base, role: 'src', name: sender, host: senderHost, ip: senderHost, recommended: true, reason: '테스트 실행 노드',
    k8s: nodes.some((n) => nodeIp(n) === senderHost),
  };
  return [src, ...nodes.filter((n) => nodeIp(n) !== senderHost).map((n): TcpdumpCandidate => ({
    ...base, role: 'hop', name: n.name, host: nodeIp(n), ip: nodeIp(n), recommended: false, reason: '', k8s: true,
  }))];
}
