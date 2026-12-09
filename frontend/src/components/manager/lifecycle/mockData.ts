// 라이프사이클(Day 0~3) 목업 데이터 — 백엔드(`/api/v1/lifecycle`) 연결 전 화면 검토용.
// 실제 구현에서는 체크리스트 템플릿이 DB 행(화면 편집)이고, 자동 항목은 기존 기능 데이터로 판정한다.

export type Stage = 'day0' | 'day1' | 'day2' | 'day3';
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'pending' | 'na';

export const STAGES: readonly Stage[] = ['day0', 'day1', 'day2', 'day3'];

export const STAGE_META: Record<Stage, { label: string; name: string; hint: string; tools: { label: string; to: string }[] }> = {
  day0: {
    label: 'Day 0', name: '설계',
    hint: '무엇을 어떻게 구축할지 정의하는 단계 — 아키텍처·네트워크 대역·권한·모니터링·DR 정책·운영 가이드.',
    tools: [
      { label: 'DC 인벤토리', to: '/dc-inventory' }, { label: '서비스 아키텍처', to: '/service-architecture' },
      { label: 'CIDR 계산', to: '/cidr' }, { label: '알람 등록 요청', to: '/alarm-requests' }, { label: '업무 가이드', to: '/work-guides' },
    ],
  },
  day1: {
    label: 'Day 1', name: '구축',
    hint: '설계한 것을 실제 환경에 구현하고 오픈하는 단계 — 노드 사전 점검·서비스 구성 적용·권한 적용·CI/CD 연결·최초 배포·오픈 전 검증.',
    tools: [
      { label: '클러스터 관리', to: '/cluster-manage' }, { label: '노드 일괄 실행', to: '/bulk-exec' },
      { label: 'Playbook', to: '/playbooks' }, { label: '공통 서비스', to: '/common-services' },
    ],
  },
  day2: {
    label: 'Day 2', name: '운영',
    hint: '오픈 이후의 지속 운영 — 장애 대응·모니터링·용량·패치·보안 점검·백업.',
    tools: [
      { label: '알람 인박스', to: '/alerts' }, { label: '점검 히트맵', to: '/check-heatmap' },
      { label: '점검 항목 관리', to: '/daily-check/settings' },
    ],
  },
  day3: {
    label: 'Day 3', name: '고도화',
    hint: '운영을 넘어 플랫폼을 진화·최적화하는 단계 — 자동화·AI 진단·FinOps·GitOps.',
    tools: [
      { label: 'AI 운영', to: '/manager?tab=ai' }, { label: '일일 리포트', to: '/daily-report' },
    ],
  },
};

export interface ChecklistItem {
  key: string;
  stage: Stage;
  title: string;
  hint: string;
  mode: 'auto' | 'manual';
  required: boolean;
  /** 판정 근거가 되는 기존 기능(자동 판정기 키). */
  probe?: string;
  /** 이 일을 하는 화면 — `{cid}` 는 클러스터 id 로 바뀐다. 비면 아직 기능 없음(갭). */
  to?: string;
}

export const CHECKLIST: ChecklistItem[] = [
  // Day 0 — 설계
  { key: 'ipam', stage: 'day0', title: '네트워크 대역 IPAM 등록', mode: 'auto', required: true, probe: 'dc_inventory.prefix', to: '/dc-inventory',
    hint: 'DC 인벤토리에 이 클러스터 구간과 Pod·Service·노드 대역(Prefix)이 등록돼 있으면 통과.' },
  { key: 'arch', stage: 'day0', title: '서비스 아키텍처 문서', mode: 'auto', required: true, probe: 'architecture_docs.exists', to: '/service-architecture',
    hint: '이 클러스터를 대상으로 한 서비스 아키텍처 문서가 1건 이상 있으면 통과.' },
  { key: 'rbac', stage: 'day0', title: '권한·테넌트 설계', mode: 'auto', required: true, probe: 'tenants.binding', to: '/manager/clusters/{cid}/rbac',
    hint: '테넌트 바인딩 또는 사용자별 클러스터 권한 지정이 있으면 통과.' },
  { key: 'alarm', stage: 'day0', title: '알람·점검 항목 설계', mode: 'auto', required: true, probe: 'alarm_requests.done', to: '/alarm-requests',
    hint: '완료된 알람 등록 요청이 1건 이상이고 점검 매트릭스 항목이 지정돼 있으면 통과.' },
  { key: 'runbook', stage: 'day0', title: '운영 가이드(런북)', mode: 'auto', required: false, probe: 'work_guide.tagged', to: '/work-guides',
    hint: '클러스터 태그가 달린 업무 가이드가 있으면 통과.' },
  { key: 'dr', stage: 'day0', title: 'DR·백업 정책 수립', mode: 'manual', required: true,
    hint: '아직 자동 판정할 기능이 없다(로드맵: etcd 스냅샷 정기화·Velero). 담당자가 확인 표시한다.' },

  // Day 1 — 구축
  { key: 'prejoin', stage: 'day1', title: '노드 사전 점검 통과', mode: 'auto', required: true, probe: 'node_inspector.prejoin', to: '/manager/clusters/{cid}/node-inspector',
    hint: '노드 인스펙터 사전 점검 게이트 — 실패 0, 경고는 확인 처리, 24시간 이내 실행.' },
  { key: 'svccfg', stage: 'day1', title: '서비스 구성 적용', mode: 'auto', required: true, probe: 'service_config.applied', to: '/manager/clusters/{cid}/services',
    hint: 'etcd·containerd·cilium·kubelet·컨트롤 플레인 설정 버전이 적용(applied) 상태면 통과.' },
  { key: 'rbac_apply', stage: 'day1', title: '권한 적용', mode: 'auto', required: true, probe: 'k8s_rbac.applied', to: '/manager/clusters/{cid}/rbac',
    hint: '설계한 Role·Binding 이 클러스터에 존재하면 통과.' },
  { key: 'cicd', stage: 'day1', title: 'CI/CD 연결(ARGOCD·JENKINS)', mode: 'auto', required: false, probe: 'common_services.link', to: '/common-services',
    hint: '공통 서비스 ARGOCD 또는 JENKINS 가 이 클러스터를 사용 클러스터로 연결하고 있으면 통과.' },
  { key: 'app', stage: 'day1', title: '최초 앱 서비스 등록', mode: 'auto', required: false, probe: 'manager.apps', to: '/manager',
    hint: 'DevOps Manager 에 앱 서비스가 1개 이상 등록돼 있고 정상이면 통과.' },
  { key: 'opscheck', stage: 'day1', title: '오픈 전 운영 점검', mode: 'auto', required: true, probe: 'ops_check.summary', to: '/manager/clusters/{cid}/checks',
    hint: '운영 점검 최근 결과에 위험(critical)이 없으면 통과, 경고는 확인 필요.' },

  // Day 2 — 운영
  { key: 'schedule', stage: 'day2', title: '정기 점검 스케줄', mode: 'auto', required: true, probe: 'check_matrix.cron', to: '/daily-check/settings',
    hint: '점검 매트릭스 cron 이 설정돼 있으면 통과.' },
  { key: 'routing', stage: 'day2', title: '알람 라우팅 규칙', mode: 'auto', required: true, probe: 'alert_notify_rule.exists', to: '/alerts',
    hint: '이 클러스터 알람을 받는 알림 규칙이 있으면 통과.' },
  { key: 'cert', stage: 'day2', title: '인증서 만료 여유(30일)', mode: 'auto', required: true, probe: 'checker.cert_expiry', to: '/manager/clusters/{cid}/checks',
    hint: '인증서 만료 체커 — 30일 미만이면 경고, 7일 미만이면 실패. 기준일은 화면에서 편집.' },
  { key: 'critical', stage: 'day2', title: '미확인 위험 알람 0건', mode: 'auto', required: true, probe: 'alert_event.firing', to: '/alerts',
    hint: '발생 중이고 확인되지 않은 위험(critical) 알람이 없으면 통과.' },
  { key: 'drift', stage: 'day2', title: '구성 드리프트 0', mode: 'auto', required: false, probe: 'service_config.drift', to: '/manager?tab=config',
    hint: '기준 설정과 다른 노드가 없으면 통과.' },
  { key: 'backup', stage: 'day2', title: '백업 수행 확인', mode: 'manual', required: true,
    hint: '아직 자동 판정할 기능이 없다(로드맵: 백업·복구). 담당자가 최근 백업·복구 훈련을 확인 표시한다.' },

  // Day 3 — 고도화
  { key: 'eff', stage: 'day3', title: '자원 효율화 자동화', mode: 'auto', required: false, probe: 'k8s_efficiency.policy', to: '/manager/clusters/{cid}/allocation',
    hint: '자동 rightsizing 또는 쿼터 탄력 조정을 켠 네임스페이스가 있으면 통과.' },
  { key: 'ai', stage: 'day3', title: 'AI 진단·운영 리포트', mode: 'auto', required: false, probe: 'llm_ops.settings', to: '/manager?tab=ai',
    hint: 'K8S LLM OPS 자동 진단과 운영 점검 리포트가 켜져 있으면 통과.' },
  { key: 'daily', stage: 'day3', title: '일일 리포트 공유', mode: 'auto', required: false, probe: 'daily_report.enabled', to: '/daily-report',
    hint: '일일 리포트 롤업이 최근 2일 안에 만들어졌으면 통과.' },
  { key: 'gitops', stage: 'day3', title: 'GitOps 동기화', mode: 'manual', required: false,
    hint: '로드맵 — ARGOCD 앱 sync 상태 수집 후 자동 판정으로 바뀐다.' },
  { key: 'finops', stage: 'day3', title: '비용 배부(FinOps)', mode: 'manual', required: false,
    hint: '로드맵 — NS 일일 롤업 × 단가로 비용 배부 후 자동 판정으로 바뀐다.' },
];

export interface CheckResult { status: CheckStatus; evidence: string; confirmedBy?: string }

export interface LifecycleCluster {
  id: string;
  name: string;
  operationLevel: string;
  stage: Stage;
  since: string;
  owner: string;
  checks: Record<string, CheckResult>;
}

const P = (evidence: string): CheckResult => ({ status: 'pass', evidence });
const W = (evidence: string): CheckResult => ({ status: 'warn', evidence });
const F = (evidence: string): CheckResult => ({ status: 'fail', evidence });
const N = (evidence = '아직 평가 전'): CheckResult => ({ status: 'pending', evidence });
const M = (by: string, evidence: string): CheckResult => ({ status: 'pass', evidence, confirmedBy: by });

const DAY0_DONE: Record<string, CheckResult> = {
  ipam: P('Prefix 3건 (10.40.0.0/16 · 10.96.0.0/12 · 172.20.8.0/22)'), arch: P('문서 2건'), rbac: P('테넌트 platform 바인딩'),
  alarm: P('완료 요청 14건 · 점검 항목 22개'), runbook: P('가이드 6건'), dr: M('김운영', 'RPO 1h · RTO 4h 문서 확인'),
};
const DAY1_DONE: Record<string, CheckResult> = {
  prejoin: P('#41 실패 0 · 경고 0 (3시간 전)'), svccfg: P('7/7 서비스 applied'), rbac_apply: P('Role 12 · Binding 18'),
  cicd: P('ARGOCD 연결'), app: P('앱 서비스 9개 정상'), opscheck: P('위험 0 · 경고 0'),
};

export const MOCK_CLUSTERS: LifecycleCluster[] = [
  {
    id: 'mock-dev-new-01', name: 'dev-new-01', operationLevel: 'dev', stage: 'day0', since: '2026-12-01', owner: '박설계',
    checks: {
      ipam: P('Prefix 2건 (10.50.0.0/16 · 10.97.0.0/12)'), arch: P('문서 1건'), rbac: F('테넌트 바인딩·사용자 권한 지정 없음'),
      alarm: W('완료 요청 0건 · 진행 중 3건'), runbook: N(), dr: N('담당자 확인 전'),
    },
  },
  {
    id: 'mock-stg-ai-02', name: 'stg-ai-02', operationLevel: 'staging', stage: 'day1', since: '2026-11-18', owner: '이구축',
    checks: {
      ...DAY0_DONE,
      prejoin: F('#12 실패 2 (gpu-w03 시간 동기 오차 2.4s · gpu-w05 swappiness 60)'), svccfg: W('5/7 applied — cilium·kubelet 저장만 됨'),
      rbac_apply: P('Role 4 · Binding 6'), cicd: P('ARGOCD 연결'), app: N('등록된 앱 서비스 없음'), opscheck: P('위험 0 · 경고 1'),
    },
  },
  {
    id: 'mock-prd-core-01', name: 'prd-core-01', operationLevel: 'production', stage: 'day2', since: '2026-06-03', owner: '김운영',
    checks: {
      ...DAY0_DONE, ...DAY1_DONE,
      schedule: P('*/30 * * * *'), routing: P('규칙 3건'), cert: W('apiserver 인증서 21일 남음'), critical: P('0건'),
      drift: P('기준과 다른 노드 0'), backup: M('김운영', '12-07 etcd 스냅샷 · 복구 훈련 11-20'),
      eff: P('NS 4개 자동 rightsizing'), ai: N(), daily: N(), gitops: N(), finops: N(),
    },
  },
  {
    id: 'mock-prd-lake-02', name: 'prd-lake-02', operationLevel: 'production', stage: 'day2', since: '2026-08-21', owner: '최데이터',
    checks: {
      ...DAY0_DONE, ...DAY1_DONE,
      schedule: P('0 */1 * * *'), routing: P('규칙 2건'), cert: P('최소 143일'), critical: F('미확인 위험 2건 (EtcdHighFsyncDuration · NodeNotReady)'),
      drift: W('kubelet 기준과 다른 노드 3'), backup: N('담당자 확인 전'),
      eff: N(), ai: N(), daily: N(), gitops: N(), finops: N(),
    },
  },
  {
    id: 'mock-prd-edge-03', name: 'prd-edge-03', operationLevel: 'production', stage: 'day3', since: '2026-10-02', owner: '정플랫폼',
    checks: {
      ...DAY0_DONE, ...DAY1_DONE,
      schedule: P('*/15 * * * *'), routing: P('규칙 4건'), cert: P('최소 210일'), critical: P('0건'), drift: P('0'), backup: M('정플랫폼', '12-08 스냅샷'),
      eff: P('NS 11개 자동 rightsizing · 쿼터 탄력 3'), ai: P('자동 진단 켜짐 · 리포트 07:30'), daily: P('어제 롤업 완료'),
      gitops: N('기능 준비 중'), finops: N('기능 준비 중'),
    },
  },
];

export const itemsOf = (stage: Stage) => CHECKLIST.filter((i) => i.stage === stage);
export const resultOf = (c: LifecycleCluster, key: string): CheckResult => c.checks[key] ?? { status: 'pending', evidence: '아직 평가 전' };
export const hrefOf = (item: ChecklistItem, clusterId: string) => item.to?.replace('{cid}', clusterId);
export const nextStage = (s: Stage): Stage | null => STAGES[STAGES.indexOf(s) + 1] ?? null;

/** 단계 전환 게이트 — 현재 단계 체크리스트 기준. 필수 fail·pending 은 차단, warn 은 확인 후 진행. */
export function gateOf(c: LifecycleCluster, stage: Stage = c.stage) {
  const items = itemsOf(stage);
  const rs = items.map((i) => ({ item: i, r: resultOf(c, i.key) }));
  const pass = rs.filter((x) => x.r.status === 'pass' || x.r.status === 'na').length;
  const blockers = rs.filter((x) => x.item.required && (x.r.status === 'fail' || x.r.status === 'pending'));
  const warns = rs.filter((x) => x.r.status === 'warn');
  return { total: items.length, pass, blockers, warns };
}
