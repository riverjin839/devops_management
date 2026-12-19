/**
 * 화면 회귀(visual regression)용 고정 API 응답. 값은 실제 형태를 따르되 시각만 고정하면 된다 —
 * 여기 없는 엔드포인트는 mock.ts 가 404 로 답한다(화면은 그 영역만 오류/빈 상태로 그린다).
 */
import type {
  AllocNamespacesResponse, AllocNodesResponse, Cluster, ClusterCheckSummary, DocIndexResponse, DocIndexRow,
  DocIndexSummary, HomePrefs, K8sPodsSummaryResponse,
  ManagementServerListResponse, ManagerCharts, ManagerCluster, ManagerDevopsList, ManagerOverview, MetricCard,
  MetricQueryResult, MyAssigneeResponse, Notice, ObservabilityMetric, ObservabilityMetricValuesResponse,
  ObservabilityModule, OperationLevelItem, OpsCheckCatalogItem, ProjectListResponse, SavedScript, SheetDocSummary,
  UiSettings, WeeklyReport, WeeklyReportSettings, WorkGuideListResponse, WorkItem, WorkItemListResponse,
} from '../../src/types';
import type { NodeSummary } from '../../src/services/api';
import type { AuthUser } from '../../src/stores/authStore';

export const NOW = '2026-12-18T10:00:00+09:00';
const T = '2026-12-18T00:30:00Z';
export const PROD = '11111111-1111-4111-8111-111111111111';
const DEV = '22222222-2222-4222-8222-222222222222';
const STG = '33333333-3333-4333-8333-333333333333';

export const USER: AuthUser = {
  id: 'u-admin', username: 'admin', role: 'admin', displayName: '관리자', isActive: true,
  mustChangePassword: false, createdAt: '2026-01-01T00:00:00Z', authSource: 'local',
};

export const homePrefs = (theme: string): HomePrefs => ({
  defaultHomeTab: 'platform', pinnedPaths: [], locale: 'ko', theme, accent: 'blue', installedApps: [],
});

const uiSettings: UiSettings = { appTitle: 'PEP', navLabels: {} };
const operationLevels: { levels: OperationLevelItem[] } = {
  levels: [
    { value: 'prod', label: '운영', color: 'critical' },
    { value: 'stage', label: '스테이징', color: 'warning' },
    { value: 'dev', label: '개발', color: 'healthy' },
  ],
};
const myAssignee: MyAssigneeResponse = {
  data: { name: '관리자', username: 'admin', email: 'admin@example.local', ip: '10.0.0.10', seatLocation: '3F' },
  profileComplete: true, requiredFields: [],
};

const cluster = (id: string, name: string, seq: number, status: Cluster['status'], level: string, nodes: number): Cluster => ({
  id, name, seq, status, operationLevel: level, nodeCount: nodes, apiEndpoint: `https://${name}.example.local:6443`,
  kubeconfigPath: '', k8sVersion: 'v1.30.4', ciliumVersion: '1.16.3', prometheusEnabled: true, createdAt: T, updatedAt: T,
});
const clusters: Cluster[] = [
  cluster(PROD, 'prod-a', 1, 'warning', 'prod', 24),
  cluster(STG, 'stage-a', 2, 'healthy', 'stage', 8),
  cluster(DEV, 'dev-a', 3, 'critical', 'dev', 5),
];

const svc = (key: string, label: string, level: ManagerCluster['level'] = 'ok', reasons: string[] = []) =>
  ({ key, label, level, reasons, driftNodes: 0, offlineNodes: level === 'ok' ? 0 : 1 });
const mgrCluster = (c: Cluster, level: ManagerCluster['level'], problems: string[]): ManagerCluster => ({
  id: c.id, name: c.name, operationLevel: c.operationLevel ?? null, k8sVersion: c.k8sVersion ?? null,
  ciliumVersion: c.ciliumVersion ?? null, nodeCount: c.nodeCount ?? null, hasKubeconfig: true, prometheusEnabled: true,
  level, problems,
  k8s: { level, services: [svc('apiserver', 'API 서버'), svc('etcd', 'etcd'), svc('cilium', 'Cilium', level, problems.slice(0, 1))] },
  os: { level: 'ok', reasons: [], services: [svc('kubelet', 'kubelet'), svc('containerd', 'containerd')], inspector: null, osLabel: 'Rocky 9.4', registered: true },
  apps: {
    level: 'ok',
    items: [
      { id: `${c.id}-gw`, name: 'api-gateway', namespace: 'platform', owner: '플랫폼팀', healthPolicy: 'all', level: 'ok', reasons: [], workloads: 3, ready: 3, total: 3 },
      { id: `${c.id}-auth`, name: 'auth', namespace: 'platform', owner: '플랫폼팀', healthPolicy: 'half', level: 'ok', reasons: [], workloads: 2, ready: 2, total: 2 },
    ],
  },
  checks: {
    level, status: level === 'ok' ? 'healthy' : level, critical: level === 'critical' ? 1 : 0, warning: level === 'warning' ? 2 : 0, total: 18,
    problems: problems.map((p) => ({ name: p, status: level, lastRunAt: T })),
  },
  configIssues: 0,
});
const managerOverview: ManagerOverview = {
  generatedAt: T,
  clusters: [
    mgrCluster(clusters[0], 'warning', ['Cilium 에이전트 재시작 3회', '인증서 만료 21일 전']),
    mgrCluster(clusters[1], 'ok', []),
    mgrCluster(clusters[2], 'critical', ['노드 dev-a-w3 NotReady']),
  ],
};
const managerDevops = { kinds: [], items: [], settings: {} } as unknown as ManagerDevopsList;
const managerCharts: ManagerCharts = { range: '1h', step: '60s', charts: [], offline: [] };

const opsSummary: ClusterCheckSummary[] = [
  { clusterId: PROD, status: 'warning', counts: { healthy: 16, warning: 2, critical: 0, none: 0 }, total: 18, problems: [] },
  { clusterId: STG, status: 'healthy', counts: { healthy: 18, warning: 0, critical: 0, none: 0 }, total: 18, problems: [] },
  { clusterId: DEV, status: 'critical', counts: { healthy: 15, warning: 2, critical: 1, none: 0 }, total: 18, problems: [] },
];
const catalogItem = (id: string, name: string, category: string, execTech: string, lastStatus: string): OpsCheckCatalogItem => ({
  source: 'deep_check', itemRefId: id, name, checkType: id, category, execTech, requiresCredentials: false, enabled: true, lastStatus, lastRunAt: T,
});
const opsCatalog: OpsCheckCatalogItem[] = [
  catalogItem('cert_expiry', '인증서 만료', 'k8s', 'kubectl', 'warning'),
  catalogItem('etcd_health', 'etcd 상태', 'k8s', 'kubectl', 'healthy'),
  catalogItem('node_ready', '노드 Ready', 'k8s', 'kubectl', 'healthy'),
  catalogItem('cilium_status', 'Cilium 상태', 'network', 'kubectl', 'warning'),
  catalogItem('ntp_sync', '시간 동기', 'os', 'ssh', 'healthy'),
  catalogItem('disk_usage', '디스크 사용률', 'os', 'ssh', 'healthy'),
  catalogItem('minio_health', 'MinIO 상태', 'storage', 'http', 'healthy'),
];

const GiB = 1024 ** 3;
const node = (name: string, roles: string[], cpuReq: number, memReq: number, pods: number) => ({
  name, roles, unschedulable: false, podCount: pods, podsAllocatable: 110,
  cpuAllocM: 32000, memAllocB: 128 * GiB, cpuCapacityM: 32000, memCapacityB: 128 * GiB,
  cpuUsageM: Math.round(cpuReq * 0.6), memUsageB: Math.round(memReq * 0.7) * GiB,
  cpuReqM: cpuReq, memReqB: memReq * GiB, cpuLimM: cpuReq * 2, memLimB: memReq * 2 * GiB,
  cpuSlackM: 32000 - cpuReq, memSlackB: (128 - memReq) * GiB,
  cpuAllocDisplay: '32', memAllocDisplay: '128Gi', cpuUsageDisplay: `${(cpuReq * 0.6 / 1000).toFixed(1)}`,
  memUsageDisplay: `${Math.round(memReq * 0.7)}Gi`, cpuReqDisplay: `${cpuReq / 1000}`, memReqDisplay: `${memReq}Gi`,
  cpuLimDisplay: `${cpuReq * 2 / 1000}`, memLimDisplay: `${memReq * 2}Gi`,
});
const allocNodes: AllocNodesResponse = {
  status: 'ready', count: 5, metricsAvailable: true,
  items: [
    node('prod-a-m1', ['control-plane'], 4200, 12, 18),
    node('prod-a-m2', ['control-plane'], 3900, 11, 17),
    node('prod-a-w1', ['worker'], 24500, 96, 74),
    node('prod-a-w2', ['worker'], 18000, 70, 61),
    node('prod-a-w3', ['worker'], 29800, 118, 102),
  ],
};
const ns = (namespace: string, pods: number, cpu: number, mem: number, noReq = 0) => ({
  namespace, podCount: pods, workloadCount: Math.ceil(pods / 2), noRequestPods: noReq,
  cpuReqM: cpu, memReqB: mem * GiB, cpuLimM: cpu * 2, memLimB: mem * 2 * GiB,
  cpuUsageM: Math.round(cpu * 0.5), memUsageB: Math.round(mem * 0.6) * GiB,
  cpuReqDisplay: `${cpu / 1000}`, memReqDisplay: `${mem}Gi`, cpuUsageDisplay: `${(cpu * 0.5 / 1000).toFixed(1)}`, memUsageDisplay: `${Math.round(mem * 0.6)}Gi`,
});
const allocNamespaces: AllocNamespacesResponse = {
  status: 'ready', count: 6, metricsAvailable: true, podUsageSkipped: false, collectMode: 'cluster',
  items: [ns('platform', 42, 18000, 64), ns('data', 66, 31000, 140, 3), ns('monitoring', 28, 9000, 48), ns('kube-system', 54, 6400, 22), ns('batch', 31, 12000, 40, 5), ns('ingress', 6, 2000, 4)],
  summary: {
    nodeCount: 5, namespaceCount: 6, podCount: 227, cpuAllocM: 160000, memAllocB: 640 * GiB, cpuReqM: 78400, memReqB: 318 * GiB,
    cpuLimM: 156800, memLimB: 636 * GiB, cpuUsageM: 39200, memUsageB: 190 * GiB, noRequestPods: 8,
  },
};
const podsSummary: K8sPodsSummaryResponse = {
  status: 'ready', totalPods: 227, statusCounts: { Running: 219, Pending: 3, Failed: 1, Succeeded: 4 },
  capacity: { allocatablePods: 550, schedulableAllocatablePods: 550, schedulableFreeSlots: 323, nodesTotal: 5, nodesSchedulable: 5 },
};

const obsModules: ObservabilityModule[] = [
  { id: 'm1', key: 'kube-prometheus-stack', label: 'K8S 기본', status: 'active', enabled: true, sortOrder: 1, metricCount: 4 },
];
const metric = (key: string, label: string, category: string, unit: string, sortOrder: number): ObservabilityMetric => ({
  id: `mt-${key}`, moduleKey: 'kube-prometheus-stack', key, label, category, promql: `${key}_metric`, unit, displayType: 'value',
  thresholds: 'warning:70,critical:90', invert: false, sortOrder, enabled: true,
});
const obsMetrics: ObservabilityMetric[] = [
  metric('cpu', 'CPU 사용률', '노드', '%', 1), metric('mem', '메모리 사용률', '노드', '%', 2),
  metric('pods', '실행 중 파드', '워크로드', '', 3), metric('restarts', '재시작(1h)', '워크로드', '', 4),
];
const obsValues: ObservabilityMetricValuesResponse = {
  module: 'kube-prometheus-stack', clusterId: PROD, source: 'live', collectedAt: T,
  data: obsMetrics.map((m, i) => ({
    metricId: m.id, key: m.key, label: m.label, category: m.category, unit: m.unit, displayType: m.displayType,
    thresholds: m.thresholds, invert: false, promql: m.promql, state: i === 1 ? 'warning' : 'ok',
    value: [42.5, 76.1, 219, 3][i], labels: [], seriesCount: 1, status: 'ok',
  })) as ObservabilityMetricValuesResponse['data'],
};
const promqlCards: { data: MetricCard[] } = { data: [] };
const promqlAll: MetricQueryResult[] = [];

const work = (id: string, title: string, kanbanStatus: WorkItem['kanbanStatus'], priority: WorkItem['priority'], assignee: string, dueDate: string): WorkItem => ({
  id, type: 'task', assignee, primaryAssignee: assignee, title, category: '운영', content: title, startedAt: '2026-12-10',
  dueDate, priority, kanbanStatus, clusterId: PROD, clusterName: 'prod-a', createdAt: T, updatedAt: T,
});
const workItems: WorkItemListResponse = {
  total: 6,
  data: [
    work('w1', 'prod-a 인증서 갱신', 'in_progress', 'high', '김운영', '2026-12-20'),
    work('w2', 'Cilium 1.16 업그레이드 사전 점검', 'todo', 'medium', '이플랫폼', '2026-12-24'),
    work('w3', '모니터링 대시보드 정리', 'review_test', 'low', '박관측', '2026-12-19'),
    work('w4', 'etcd 백업 주기 변경', 'done', 'medium', '김운영', '2026-12-15'),
    work('w5', '배치 NS 쿼터 조정', 'backlog', 'low', '최자원', '2026-12-31'),
    work('w6', 'dev-a 노드 NotReady 원인 분석', 'in_progress', 'high', '이플랫폼', '2026-12-18'),
  ],
};
const projects: ProjectListResponse = { data: [], total: 0 };

const weeklySettings: WeeklyReportSettings = {
  ganttUrl: '', spaceKey: 'OPS', parentPageId: '', titleTemplate: '주간보고 {start}~{end}', autoEnabled: false, autoCron: '0 17 * * 5', projectFilter: '',
};
const weeklyReport: WeeklyReport = {
  periodStart: '2026-12-14', periodEnd: '2026-12-18', title: '주간보고 2026-12-14~2026-12-18',
  summary: { total: 12, inProgress: 5, done: 6, delayed: 1, note: '' },
  progress: [
    { category: '운영', epic: '인증서 자동 갱신', plannedRate: 80, actualRate: 75, achievementRate: 94, doneCount: 3, inProgressCount: 1, totalCount: 4 },
    { category: '플랫폼', epic: 'Cilium 업그레이드', plannedRate: 50, actualRate: 40, achievementRate: 80, doneCount: 2, inProgressCount: 2, totalCount: 5 },
    { category: '관측', epic: '대시보드 정비', plannedRate: 100, actualRate: 100, achievementRate: 100, doneCount: 1, inProgressCount: 0, totalCount: 1 },
  ],
  details: [
    { component: '인증서', task: 'prod-a 인증서 갱신', subTask: 'API 서버 인증서', start: '2026-12-10', due: '2026-12-20', closed: '', status: '진행', issue: '', note: '', jiraKey: 'OPS-101', jiraUrl: '' },
    { component: '네트워크', task: 'Cilium 업그레이드', subTask: '사전 점검', start: '2026-12-12', due: '2026-12-24', closed: '', status: '진행', issue: '', note: '', jiraKey: 'OPS-102', jiraUrl: '' },
    { component: '백업', task: 'etcd 백업 주기 변경', subTask: '6시간 → 3시간', start: '2026-12-08', due: '2026-12-15', closed: '2026-12-15', status: '완료', issue: '', note: '', jiraKey: 'OPS-097', jiraUrl: '' },
  ],
  owners: [
    { task: '인증서 갱신', assignee: '김운영', mainWork: 'prod-a 인증서 교체', issueSummary: '' },
    { task: 'Cilium 업그레이드', assignee: '이플랫폼', mainWork: '호환성 점검', issueSummary: 'dev-a 노드 재부팅 필요' },
  ],
};

const notices: Notice[] = [
  { id: 'n1', kind: '점검', title: '12/20(토) 02:00 prod-a 인증서 교체', pinned: true, author: '김운영', createdAt: T, updatedAt: T },
  { id: 'n2', kind: '안내', title: 'PEP v1.166 배포 완료', pinned: false, author: '관리자', createdAt: T, updatedAt: T },
];
const sheets: SheetDocSummary[] = [
  { id: 's1', title: '노드 자산 대장', tenantId: null, source: 'pep', sourceFilename: null, owner: 'admin', updatedBy: 'admin', version: 3, compatWarnings: [], createdAt: T, updatedAt: T, tabCount: 2, cellCount: 480 },
];
const guide = (id: string, title: string, category: string, sortOrder: number, parentId: string | null = null) => ({
  id, parentId, title, category, priority: 'medium', status: 'published', author: '김운영', sortOrder,
  content: `<h2>${title}</h2><p>절차와 확인 항목을 정리한다.</p>`, createdAt: T, updatedAt: T,
});
const workGuides: WorkGuideListResponse = {
  data: [
    guide('g1', '클러스터 운영', '운영', 1), guide('g2', '인증서 교체 절차', '운영', 1, 'g1'), guide('g3', 'etcd 백업·복구', '운영', 2, 'g1'),
    guide('g4', '장애 대응', '장애', 2), guide('g5', '노드 NotReady 대응', '장애', 1, 'g4'),
  ],
};
// 문서 허브(`/documents`) — 문제 행이 먼저 오고 정상 행은 접힌다(서버 `services/doc_index.py` 정렬과 같다).
const docRow = (kind: DocIndexRow['kind'], id: string, title: string, rest: Partial<DocIndexRow> = {}): DocIndexRow => ({
  kind, id, title, category: null, status: null, author: '김운영', source: 'pep', problem: null, updatedAt: T,
  openUrl: `/documents/${kind}/${id}`, originUrl: `/documents/${kind}/${id}`, ...rest,
});
const docRows: DocIndexRow[] = [
  docRow('wiki_page', 'w1', 'etcd 운영 위키', { category: '운영', status: 'v2', author: null, problem: '승인 대기 1건' }),
  docRow('arch_doc', 'a1', 'Ingress 아키텍처', { category: 'ingress-nginx', status: 'failed', author: null, problem: '현행화 실패 — 레지스트리 응답 없음' }),
  ...workGuides.data.map((g) => docRow('guide', g.id, g.title, { category: g.category, status: g.status, author: g.author })),
  docRow('sheet', 's1', '노드 자산 대장', { author: 'admin', openUrl: '/sheets/s1', originUrl: '/sheets/s1' }),
];
const docIndex: DocIndexResponse = { items: docRows, total: docRows.length, problems: 2 };
const docIndexSummary: DocIndexSummary = {
  kinds: [
    { kind: 'guide', total: 5, problems: 0 }, { kind: 'sheet', total: 1, problems: 0 },
    { kind: 'wiki_page', total: 1, problems: 1 }, { kind: 'arch_doc', total: 1, problems: 1 },
  ],
  generatedAt: T,
};
const savedScripts: SavedScript[] = [
  { id: 'sc1', name: '디스크 사용률', language: 'bash', content: 'df -h', createdAt: T, updatedAt: T },
  { id: 'sc2', name: '커널 버전', language: 'bash', content: 'uname -r', createdAt: T, updatedAt: T },
] as SavedScript[];
const nodeList: { clusterId: string; clusterName: string; nodes: NodeSummary[] } = {
  clusterId: PROD, clusterName: 'prod-a',
  nodes: allocNodes.items.map((n, i) => ({
    name: n.name, internalIp: `10.10.0.${11 + i}`, roles: n.roles, ready: true, os: 'Rocky Linux 9.4', kubeletVersion: 'v1.30.4',
  })),
};
const mgmtServers: ManagementServerListResponse = { data: [] };

/** `METHOD 경로`(쿼리 제외) → 응답. 경로의 `:id` 같은 변수 없이 실제 경로를 적는다. */
export const FIXTURES: Record<string, unknown> = {
  'GET /api/v1/auth/me': USER,
  'GET /api/v1/ui-settings': uiSettings,
  'GET /api/v1/ui-settings/feature-access': { data: {} },
  'GET /api/v1/ui-settings/operation-levels': operationLevels,
  'GET /api/v1/ui-settings/assignees': { data: [myAssignee.data, { name: '김운영' }, { name: '이플랫폼' }, { name: '박관측' }, { name: '최자원' }] },
  'GET /api/v1/ui-settings/assignees/me': myAssignee,
  'GET /api/v1/notifications/my': { data: [], unread: 0, unreadWork: 0, unreadOps: 0 },
  'GET /api/v1/work-items/my-alarms': { today: '2026-12-18', overdue: [], dueToday: [], dueTomorrow: [], dismissed: 0 },
  'GET /api/v1/notices': notices,
  'GET /api/v1/clusters': { data: clusters },
  'GET /api/v1/manager/overview': managerOverview,
  'GET /api/v1/manager/devops': managerDevops,
  'GET /api/v1/manager/charts': managerCharts,
  'GET /api/v1/ops-checks/summary': opsSummary,
  [`GET /api/v1/ops-checks/catalog/${PROD}`]: opsCatalog,
  [`GET /api/v1/k8s/${PROD}/allocation/nodes`]: allocNodes,
  [`GET /api/v1/k8s/${PROD}/allocation/namespaces`]: allocNamespaces,
  [`GET /api/v1/k8s/${PROD}/allocation/pods-summary`]: podsSummary,
  'GET /api/v1/observability/modules': obsModules,
  'GET /api/v1/observability/metrics': obsMetrics,
  'GET /api/v1/observability/metrics/values': obsValues,
  'GET /api/v1/promql/cards': promqlCards,
  'GET /api/v1/promql/query/all': promqlAll,
  'GET /api/v1/work-items': workItems,
  'GET /api/v1/projects': projects,
  'GET /api/v1/sprints': { data: [], total: 0 },
  'GET /api/v1/jira/weekly-report/settings': weeklySettings,
  'POST /api/v1/jira/weekly-report/preview': weeklyReport,
  'GET /api/v1/sheets': sheets,
  'GET /api/v1/work-guides': workGuides,
  'GET /api/v1/docs/index': docIndex,
  'GET /api/v1/docs/index/summary': docIndexSummary,
  'GET /api/v1/saved-scripts': savedScripts,
  'GET /api/v1/management-servers': mgmtServers,
  [`GET /api/v1/clusters/${PROD}/node-list`]: nodeList,
};
