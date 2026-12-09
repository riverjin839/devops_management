// K8S 인스펙터 목업 데이터 — 노드 인스펙터를 넓힌 화면. 점검 종류 = Day 0~3, 각 Day 안에 대상 그룹(클러스터 · 노드).
// 클러스터 검사는 PEP DB 사실(`pep.*`)로, 노드 검사는 지금의 노드 인스펙터 사실(api·agent·sysctl·ssh)로 판정한다는 가정.
// 백엔드 연결 전 화면 검토용 — 실제 구현에서는 NodeInspectCheck 에 stage·target 을 더한 DB 행이 된다.
import { CHECKLIST, STAGES, STAGE_META, type CheckStatus, type Stage } from '@/components/manager/lifecycle/mockData';

export { STAGES, STAGE_META };
export type { CheckStatus, Stage };

export type Target = 'cluster' | 'node';
/** 노드 검사의 세부 모드 — 기존 노드 인스펙터 모드(prejoin·regular·preupgrade)에 Day 0 「설계 일치」·Day 3 「튜닝」을 더한다. */
export type NodeMode = 'design' | 'prejoin' | 'regular' | 'preupgrade' | 'tuning';

export const NODE_MODE_LABEL: Record<NodeMode, string> = {
  design: '설계 일치', prejoin: '노드 추가 전', regular: '정기 점검', preupgrade: '업그레이드 전', tuning: '성능 튜닝',
};
export const NODE_MODE_HINT: Record<NodeMode, string> = {
  design: '실제 노드가 설계와 같은지 — 스펙(CPU·메모리·디스크·NIC)·IP 대역·DC 인벤토리 등록.',
  prejoin: '기존 노드 인스펙터 「노드 추가 전」 — 이름 해석·시간 동기·swap·sysctl·버전 일치.',
  regular: '기존 노드 인스펙터 「정기 점검」 — 운영 중 노드의 기준 준수·노드 간 일관성.',
  preupgrade: '기존 노드 인스펙터 「업그레이드 전」 — 버전 차이(skew)·일관성.',
  tuning: '고도화 — 성능 sysctl 프로파일·CPU 거버너 등 튜닝 기준.',
};
export const STAGE_NODE_MODES: Record<Stage, NodeMode[]> = {
  day0: ['design'], day1: ['prejoin'], day2: ['regular', 'preupgrade'], day3: ['tuning'],
};

export interface InspectCheck {
  key: string;
  stage: Stage;
  target: Target;
  nodeMode?: NodeMode;
  title: string;
  hint: string;
  /** 사실 경로 — 클러스터는 `pep.*`, 노드는 `api.*`·`agent.*`·`sysctl:*`·`ssh.*`. */
  fact: string;
  required: boolean;
  manual?: boolean;
  /** 관리자 로그에 보일 실제 조회(명령 기록) — 노드 사실만. */
  cmd?: string;
  to?: string;
}

export interface InspectResult {
  status: CheckStatus;
  evidence: string;
  /** 노드 검사 — 위반 노드와 값. */
  nodes?: { name: string; value: string }[];
  confirmedBy?: string;
}

/** 클러스터 검사 — 라이프사이클 체크리스트 항목을 그대로 옮긴다(사실 = pep.*). */
// 「노드 사전 점검 통과」(prejoin)는 노드 그룹의 노드 추가 전 검사와 같은 것이라 클러스터 그룹에서 뺀다.
const CLUSTER_CHECKS: InspectCheck[] = CHECKLIST.filter((i) => i.key !== 'prejoin').map((i) => ({
  key: i.key, stage: i.stage, target: 'cluster', title: i.title, hint: i.hint, required: i.required,
  manual: i.mode === 'manual', fact: i.probe ? `pep.${i.probe}` : 'manual', to: i.to,
}));

const NODE_CHECKS: InspectCheck[] = [
  // Day 0 — 설계 일치
  { key: 'n.spec', stage: 'day0', target: 'node', nodeMode: 'design', title: '노드 스펙이 설계와 같음', required: true,
    fact: 'pep.node_server_specs', hint: '노드 서버 스펙(CPU·메모리·디스크) 설계값과 K8S 노드 용량 비교.' },
  { key: 'n.ip', stage: 'day0', target: 'node', nodeMode: 'design', title: '노드 IP 가 설계 대역 안', required: true,
    fact: 'api.address ∈ pep.dc_prefix', hint: '노드 InternalIP 가 DC 인벤토리의 노드 대역(Prefix) 안에 있는지.' },
  { key: 'n.dc', stage: 'day0', target: 'node', nodeMode: 'design', title: 'DC 인벤토리 장비 등록', required: false,
    fact: 'pep.dc_devices', hint: '노드가 DC 인벤토리 장비(랙 위치)와 연결돼 있는지.' },
  // Day 1 — 노드 추가 전(기존 prejoin)
  { key: 'n.time', stage: 'day1', target: 'node', nodeMode: 'prejoin', title: '시간 동기 오차 < 1s', required: true,
    fact: 'ssh.chrony.offset', cmd: 'chronyc tracking', hint: 'chrony 기준 시각과의 오차.' },
  { key: 'n.swap', stage: 'day1', target: 'node', nodeMode: 'prejoin', title: 'swap 꺼짐 · swappiness ≤ 10', required: true,
    fact: 'sysctl:vm.swappiness', cmd: 'sysctl -n vm.swappiness', hint: 'kubelet 기본 요구 — swap 사용 안 함.' },
  { key: 'n.dns', stage: 'day1', target: 'node', nodeMode: 'prejoin', title: '이름 해석(정·역방향) 일치', required: true,
    fact: 'ssh.dns', cmd: 'getent hosts $(hostname -f)', hint: '호스트 이름 ↔ IP 정·역방향 해석 결과가 같은지.' },
  { key: 'n.ver', stage: 'day1', target: 'node', nodeMode: 'prejoin', title: 'kubelet·containerd 버전 일치', required: true,
    fact: 'api.kubeletVersion', hint: '같은 역할 노드끼리 다수결과 같은 버전인지.' },
  // Day 2 — 정기 / 업그레이드 전
  { key: 'n.thp', stage: 'day2', target: 'node', nodeMode: 'regular', title: 'THP never', required: false,
    fact: 'ssh.thp', cmd: 'cat /sys/kernel/mm/transparent_hugepage/enabled', hint: 'Transparent Huge Pages 설정.' },
  { key: 'n.disk', stage: 'day2', target: 'node', nodeMode: 'regular', title: '디스크 사용률 < 80%', required: true,
    fact: 'agent.disk', hint: '/var/lib/containerd·/var/lib/kubelet 파티션 사용률.' },
  { key: 'n.agent', stage: 'day2', target: 'node', nodeMode: 'regular', title: '노드 에이전트 보고', required: false,
    fact: 'agent.last_seen', hint: '노드 파라미터 에이전트 마지막 보고가 10분 이내.' },
  { key: 'n.skew', stage: 'day2', target: 'node', nodeMode: 'preupgrade', title: '버전 차이(skew) 허용 범위', required: true,
    fact: 'api.kubeletVersion', hint: 'apiserver 대비 kubelet 마이너 차이 ≤ 2 — 업그레이드 전 확인.' },
  // Day 3 — 튜닝
  { key: 'n.tune', stage: 'day3', target: 'node', nodeMode: 'tuning', title: '성능 sysctl 프로파일 적용', required: false,
    fact: 'sysctl:net.core.somaxconn', cmd: 'sysctl -n net.core.somaxconn', hint: '고도화 기준 프로파일(somaxconn·rmem·wmem) 적용 여부.' },
];

export const CHECKS: InspectCheck[] = [...CLUSTER_CHECKS, ...NODE_CHECKS];

export const MOCK_NODES = ['cp-01', 'cp-02', 'cp-03', 'gpu-w01', 'gpu-w02', 'gpu-w03', 'gpu-w04', 'gpu-w05', 'gpu-w06'];

const P = (evidence: string): InspectResult => ({ status: 'pass', evidence });
const W = (evidence: string, nodes?: InspectResult['nodes']): InspectResult => ({ status: 'warn', evidence, nodes });
const F = (evidence: string, nodes?: InspectResult['nodes']): InspectResult => ({ status: 'fail', evidence, nodes });
const N = (evidence = '아직 평가 전'): InspectResult => ({ status: 'pending', evidence });

/** 목업 클러스터 하나(Day 1 구축 중)의 최근 실행 결과. */
export const MOCK_RESULTS: Record<string, InspectResult> = {
  // Day 0
  ipam: P('Prefix 3건 (10.40.0.0/16 · 10.96.0.0/12 · 172.20.8.0/22)'), arch: P('문서 2건'), rbac: P('테넌트 ai-platform 바인딩'),
  alarm: P('완료 요청 9건 · 점검 항목 18개'), runbook: P('가이드 3건'), dr: { status: 'pass', evidence: 'RPO 1h · RTO 4h 문서 확인', confirmedBy: '박설계' },
  'n.spec': W('9대 중 1대 메모리가 설계보다 작음', [{ name: 'gpu-w06', value: '메모리 512Gi (설계 1Ti)' }]),
  'n.ip': P('9대 모두 172.20.8.0/22 안'), 'n.dc': W('9대 중 2대 DC 미등록', [{ name: 'gpu-w05', value: '미등록' }, { name: 'gpu-w06', value: '미등록' }]),
  // Day 1
  svccfg: W('5/7 applied — cilium·kubelet 저장만 됨'), rbac_apply: P('Role 4 · Binding 6'),
  cicd: P('ARGOCD 연결'), app: N('등록된 앱 서비스 없음'), opscheck: P('위험 0 · 경고 1'),
  'n.time': F('9대 중 1대 오차 초과', [{ name: 'gpu-w03', value: '오차 2.4s' }]),
  'n.swap': F('9대 중 1대 위반', [{ name: 'gpu-w05', value: 'swappiness 60' }]),
  'n.dns': P('9대 모두 일치'), 'n.ver': P('kubelet v1.30.6 · containerd 1.7.20 (9대)'),
  // Day 2 이후 — 아직 이 단계가 아님
  schedule: N(), routing: N(), cert: N(), critical: N(), drift: N(), backup: N(),
  'n.thp': N(), 'n.disk': N(), 'n.agent': N(), 'n.skew': N(),
  eff: N(), ai: N(), daily: N(), gitops: N('기능 준비 중'), finops: N('기능 준비 중'), 'n.tune': N(),
};

export const MOCK_CURRENT_STAGE: Stage = 'day1';

export const MOCK_HISTORY: { seq: number; at: string; stage: Stage; scope: string; pass: number; warn: number; fail: number; by: string; kindLabel?: string }[] = [
  { seq: 14, at: '2026-12-09 09:12', stage: 'day1', scope: '클러스터 · 노드(노드 추가 전)', pass: 6, warn: 1, fail: 3, by: '이구축' },
  { seq: 13, at: '2026-12-08 17:40', stage: 'day1', scope: '노드(노드 추가 전)', pass: 2, warn: 0, fail: 2, by: '이구축' },
  { seq: 12, at: '2026-12-02 10:05', stage: 'day0', scope: '클러스터 · 노드(설계 일치)', pass: 7, warn: 2, fail: 0, by: '박설계' },
  { seq: 11, at: '2026-11-28 14:21', stage: 'day0', scope: '클러스터', pass: 5, warn: 0, fail: 1, by: '박설계' },
];

export const checksOf = (stage: Stage, target?: Target, nodeMode?: NodeMode) =>
  CHECKS.filter((c) => c.stage === stage && (!target || c.target === target) && (!nodeMode || c.nodeMode === nodeMode));

export const resultOf = (key: string): InspectResult => MOCK_RESULTS[key] ?? { status: 'pending', evidence: '아직 평가 전' };

export function gateOfStage(stage: Stage) {
  const rs = checksOf(stage).map((c) => ({ c, r: resultOf(c.key) }));
  return {
    total: rs.length,
    pass: rs.filter((x) => x.r.status === 'pass' || x.r.status === 'na').length,
    blockers: rs.filter((x) => x.c.required && (x.r.status === 'fail' || x.r.status === 'pending')),
    warns: rs.filter((x) => x.r.status === 'warn'),
  };
}

/** 점검 종류 — Day 0~3(생명주기, 기본 제공) + 사용자 정의(검사 묶음). 사용자 정의는 단계 전환 게이트와 무관하다. */
export interface InspectKind {
  id: string;
  label: string;
  name: string;
  hint: string;
  stage?: Stage;
  /** 사용자 정의 — 고른 검사 키. */
  checkKeys?: string[];
  custom?: boolean;
  createdBy?: string;
}

export const BUILTIN_KINDS: InspectKind[] = STAGES.map((s) => ({
  id: s, label: STAGE_META[s].label, name: STAGE_META[s].name, hint: STAGE_META[s].hint, stage: s,
}));

export const SEED_CUSTOM_KINDS: InspectKind[] = [
  {
    id: 'custom-sec', label: '보안', name: '보안 점검', custom: true, createdBy: '김보안',
    hint: '분기 보안 점검 — 권한·인증서·위험 알람·이름 해석·swap.',
    checkKeys: ['rbac_apply', 'cert', 'critical', 'n.dns', 'n.swap'],
  },
];

/** 실행 시뮬레이션 — 아직 평가 전인 자동 검사는 실행하면 통과로 판정한다(수동 항목은 담당자 확인 대기 그대로). */
export function simulateResult(c: InspectCheck): InspectResult {
  const r = resultOf(c.key);
  if (r.status !== 'pending') return r;
  if (c.manual) return { status: 'pending', evidence: '담당자 확인 대기' };
  return { status: 'pass', evidence: c.target === 'node' ? `${MOCK_NODES.length}대 모두 기준 충족` : '기준 충족' };
}
