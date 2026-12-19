// Status types
export type Status = 'healthy' | 'warning' | 'critical' | 'pending';

/** 아이콘 빌더 레시피 — 클러스터 아이콘을 뷰어의 현재 UI 테마로 다시 렌더하기 위한 입력값.
 *  `colorMode: 'theme'` 면 뷰어의 활성 테마(색상 패턴과 일치하면 그 팔레트, 아니면 운영타입
 *  색상)를 매번 따라간다. `colorMode: 'custom'` 이면 `customHex` 가 테마와 무관하게 항상
 *  우선한다(사용자가 배색 패턴 스와치를 직접 골랐을 때). `lib/clusterIconTheme.ts` 참고. */
export interface ClusterIconConfig {
  workName: string;
  attribute: string;
  regionAbbr: string;
  shape: 'square' | 'circle';
  watermark: boolean;
  /** 운영타입 value — 색상 폴백(colorMode 무관하게 colorToken 소스) + 향후 재편집 시 복원용. */
  level: string;
  colorMode: 'theme' | 'custom';
  /** colorMode === 'custom' 일 때만 의미 있음. */
  customHex?: string | null;
}

// Cluster
export interface Cluster {
  id: string;
  name: string;
  /** 사용자 지정 정렬 순번 (작을수록 위). 기본 1000, 10 간격 권장. */
  seq: number;
  apiEndpoint: string;
  kubeconfigPath: string;
  status: Status;
  // 클러스터 관리 메타데이터
  region?: string;
  operationLevel?: string;
  maxPod?: number;
  ciliumConfig?: string;
  // INTERNAL_IP — 우선순위: 자동수집 nodeIps > 수동입력 internalIps(IP 리스트 정규식) > fallback supernet cidr.
  // cidr 은 CIDR Calculator 의 클러스터 겹침 검사에도 계속 사용됨.
  cidr?: string;
  /** IP 리스트 정규식 (예: "10.0.1.[5-7,10]\n10.0.2.[1-3]") — nodeIps 미수집 시 표시용 */
  internalIps?: string;
  firstHost?: string;
  lastHost?: string;
  // Pod CIDR
  podCidr?: string;
  podFirstHost?: string;
  podLastHost?: string;
  // Service CIDR
  svcCidr?: string;
  svcFirstHost?: string;
  svcLastHost?: string;
  // NIC (bond0, bond1)
  bond0Ip?: string;
  bond0Mac?: string;
  bond1Ip?: string;
  bond1Mac?: string;
  description?: string;
  nodeCount?: number;
  hostname?: string;
  bgpEnabled?: boolean;
  asNumber?: string;
  // 자동 수집 확장
  k8sVersion?: string;
  ciliumVersion?: string;
  nodeIps?: string;   // JSON 문자열: [{name, ip, master}]
  /** viewer 네트워크 정보 숨김 정책으로 IP·CIDR·MAC·호스트명·API 엔드포인트가 비워진 응답이면 true. */
  networkMasked?: boolean;
  // 사용자 정의 컬럼 값 (ClusterCustomField.key → value)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  customValues?: Record<string, any> | null;
  // 사이드바 표시용 사용자 지정 아이콘 — lucide-react 컴포넌트 이름 (예: "Server") 또는 emoji 1자
  // 또는 (아이콘 빌더로 만든 경우) 렌더된 SVG data URL 스냅샷. null/empty 면 status 기반
  // 기본 아이콘으로 fallback. icon_config 가 있으면 프론트가 이 값 대신 매번 다시 렌더한다.
  icon?: string | null;
  // 아이콘 빌더 레시피 — 있으면 뷰어의 현재 UI 테마로 아이콘을 다시 렌더한다(테마 동기화).
  // useClusterIconSrc() 참고.
  iconConfig?: ClusterIconConfig | null;
  // Cluster Trends — per-cluster Prometheus URL 오버라이드 / 토글.
  prometheusUrl?: string | null;
  prometheusEnabled?: boolean;
  // 추이 노드 매칭 라벨 (서버 trend_node_label) — null/'auto' 면 node→kubernetes_node→instance 자동 탐지.
  trendNodeLabel?: string | null;
  // Observability 대시보드 — Alertmanager URL + 수집 모드(pull=직접조회 / push=수집기 스냅샷).
  alertmanagerUrl?: string | null;
  observabilityMode?: 'pull' | 'push' | null;
  observabilityEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
}

// ── Cluster 커스텀 컬럼 (Confluence 스타일 table customization) ─────────
export type ClusterCustomFieldType = 'text' | 'number' | 'date' | 'checkbox' | 'select';

export interface ClusterCustomField {
  id: string;
  key: string;
  label: string;
  dataType: ClusterCustomFieldType;
  options?: string[] | null;
  description?: string | null;
  sortOrder: number;
  width?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClusterCustomFieldCreate {
  key: string;
  label: string;
  dataType?: ClusterCustomFieldType;
  options?: string[];
  description?: string;
  sortOrder?: number;
  width?: number;
}

export type ClusterCustomFieldUpdate = Partial<Omit<ClusterCustomFieldCreate, 'key'>>;

export type WorkItemCustomFieldType = 'text' | 'number' | 'date' | 'checkbox' | 'select';
export interface WorkItemCustomField {
  id: string;
  key: string;
  label: string;
  dataType: WorkItemCustomFieldType;
  options?: string[] | null;
  description?: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

// 값 해제(빈 입력)를 서버에 반영하려면 `undefined` 가 아니라 `null` 을 보내야 한다 —
// `undefined` 키는 JSON 직렬화에서 사라지고, 백엔드가 `model_dump(exclude_unset=True)`
// 로 갱신하므로 "미전송 = 기존 값 유지"가 되어 영영 지워지지 않는다. (DESIGN.md D-031)
export interface ClusterManageUpdate {
  region?: string | null;
  operationLevel?: string | null;
  maxPod?: number | null;
  ciliumConfig?: string | null;
  cidr?: string | null;
  internalIps?: string | null;
  firstHost?: string | null;
  lastHost?: string | null;
  podCidr?: string | null;
  podFirstHost?: string | null;
  podLastHost?: string | null;
  svcCidr?: string | null;
  svcFirstHost?: string | null;
  svcLastHost?: string | null;
  bond0Ip?: string | null;
  bond0Mac?: string | null;
  bond1Ip?: string | null;
  bond1Mac?: string | null;
  description?: string | null;
  nodeCount?: number | null;
  hostname?: string | null;
  bgpEnabled?: boolean;
  asNumber?: string | null;
  icon?: string | null;
  iconConfig?: ClusterIconConfig | null;
  prometheusUrl?: string | null;
  prometheusEnabled?: boolean;
  trendNodeLabel?: string | null;
  alertmanagerUrl?: string | null;
  observabilityMode?: 'pull' | 'push' | null;
  observabilityEnabled?: boolean;
}

// ── Cluster Trends (per-node 메트릭 추이) ──────────────────────────────
export type TrendMetricKey = 'cpu' | 'memory' | 'disk' | 'diskio' | 'network' | 'networkerr';
export type TrendRange = '30m' | '1h' | '6h' | '24h' | '7d';

// NOTE: 이름 충돌 회피 — daily-check 추이용 `TrendPoint`(checkedAt/status/...) 가
// 이 파일 하단에 이미 존재한다. 같은 이름의 interface 두 개는 TS 선언 병합으로
// 엉뚱하게 합쳐지므로, per-node 메트릭 포인트는 `TrendDataPoint` 로 둔다.
export interface TrendDataPoint {
  t: number;            // UNIX epoch seconds
  v: number | null;
}
export interface TrendSeries {
  node: string;
  points: TrendDataPoint[];
}
export interface TrendMetricBlock {
  unit: string;
  series: TrendSeries[];
  /** 이 지표 질의 실패 사유(D-184). 있으면 셀에 "조회 실패 — 사유"(값 없음과 구분). */
  error?: string | null;
}
export interface ClusterTrendsResponse {
  range: TrendRange;
  step: string;
  status: 'ok' | 'error' | 'offline';
  error?: string | null;
  dropped: string[];    // 상한 초과로 제외된 노드명
  metrics: Partial<Record<TrendMetricKey, TrendMetricBlock>>;
  /** 데이터가 없을 때 원인 안내(D-185) — 토글 이름·노드 라벨 불일치 등. 구버전 서버는 없음. */
  hint?: string | null;
  /** 노드 선택 상한(서버 `trends_max_nodes`) — 프론트 상수 대신 이 값을 쓴다(D-185 ③). */
  maxNodes?: number;
  /** 노드 매칭에 쓴 Prometheus 라벨(클러스터 `trend_node_label` 또는 auto 탐지 결과). */
  nodeLabel?: string | null;
}

// Addon
export interface Addon {
  id: string;
  clusterId: string;
  name: string;
  type: string;
  icon: string;
  description: string;
  status: Status;
  responseTime?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details?: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config?: Record<string, any>;
  lastCheck: string;
}

// K8s 실시간 이벤트 (kubewatch 웹훅 수신)
export type K8sEventSeverity = 'info' | 'warning' | 'critical';

export interface K8sEvent {
  id: string;
  clusterId?: string | null;
  eventType: string;
  resourceKind: string;
  resourceName: string;
  namespace?: string | null;
  reason?: string | null;
  message?: string | null;
  severity: K8sEventSeverity;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw?: Record<string, any> | null;
  receivedAt: string;
  analysisId?: string | null;
  analysisStatus?: 'queued' | 'running' | 'done' | 'failed' | 'skipped' | null;
}

export interface K8sEventListResponse {
  data: K8sEvent[];
  total: number;
  /** 이 페이지 뒤에 더 있는지(offset 페이지네이션, D-111). */
  hasMore?: boolean;
  /** 다음 페이지 키셋 커서 — 페이지 사이 행이 빠져도 누락 없이 이어 읽는다. */
  nextCursor?: string | null;
}

/** GET /events/stats — 심각도 필터와 무관한 클러스터 범위 집계(D-111). */
export interface K8sEventStats {
  total: number;
  bySeverity: { critical: number; warning: number; info: number };
}

// Check Log
export interface CheckLog {
  id: string;
  clusterId: string;
  clusterName: string;
  addonId?: string;
  addonName?: string;
  status: Status;
  message: string;
  checkedAt: string;
}

// Summary Stats
export interface SummaryStats {
  totalClusters: number;
  healthy: number;
  warning: number;
  critical: number;
}

// API Response types
export interface ApiResponse<T> {
  data: T;
  message?: string;
}

/** POST /health/check/{id} 응답 — 애드온별 요약은 실행 로그 줄의 원천(D-128). */
export interface HealthCheckAddonSummary {
  id: string;
  name: string;
  type: string;
  status: string;
  responseTime: number | null;
  message: string | null;
  lastCheck: string | null;
}
/** POST /health/check/{id}/addons/{addonId} 응답 — 애드온 단건 점검(D-135 실행 로그 원천). */
export interface AddonCheckRunResult {
  message: string;
  clusterId: string;
  addonId: string;
  status: string;
  responseTime: number | null;
  log: string | null;
  details: Record<string, unknown>;
}
export interface HealthCheckRunResult {
  message: string;
  clusterId: string;
  addonsUpdated: number;
  addons: HealthCheckAddonSummary[];
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

// Addon Config (for easy add/remove)
// Playbook
export interface Playbook {
  id: string;
  clusterId: string;
  name: string;
  description?: string;
  // 신: DB 에 저장된 Playbook 파일 / Inventory 참조
  playbookFileId?: string | null;
  inventoryId?: string | null;
  playbookFileName?: string | null;
  inventoryName?: string | null;
  // 구: 호스트 경로 직접 지정 (호환 유지)
  playbookPath?: string | null;
  inventoryPath?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extraVars?: Record<string, any>;
  tags?: string;
  /** ansible-playbook 실행 제한 시간(초, 10~1800). 비우면 전역 기본(30초). */
  timeoutSeconds?: number | null;
  status: string;  // healthy | warning | critical | unknown | running
  showOnDashboard: boolean;
  lastRunAt?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  lastResult?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

/**
 * 플레이북 수정 페이로드(`playbooksApi.update`) — 설명·태그는 `null` 로 지운다(D-144). 서버 `PlaybookUpdate` 는
 * `exclude_unset` 이라 생략한 필드는 유지하고, `null`(또는 빈 문자열)을 보내면 컬럼을 비운다.
 */
export type PlaybookUpdatePayload = Omit<Partial<Playbook>, 'description' | 'tags'> & {
  description?: string | null;
  tags?: string | null;
};

/** D-066 — playbook_runs 이력 1건. `Playbook.lastResult`(최신 스냅샷 덮어쓰기)와 달리
 *  append-only 로 전부 보존된다(수동 실행 + 점검 매트릭스 셀 실행 모두 여기 쌓인다). */
export interface PlaybookRunHistoryEntry {
  id: string;
  playbookId: string;
  status: string; // healthy | warning | critical
  trigger: string; // manual | check_matrix | schedule
  triggeredByUsername?: string | null;
  message?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stats?: Record<string, any> | null;
  rawOutput?: string | null;
  durationMs: number;
  startedAt: string;
  finishedAt?: string | null;
}

export interface AnsiblePlaybookFile {
  id: string;
  name: string;
  description?: string | null;
  content: string;
  tags?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnsibleInventory {
  id: string;
  clusterId: string;
  name: string;
  description?: string | null;
  content: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PlaybookRunResult {
  id: string;
  status: string;
  message: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stats?: Record<string, any>;
  durationMs: number;
}

/** R1 — 백그라운드 실행 시작(`POST /playbooks/{id}/runs`). 진행은 `PlaybookRunProgress` 로 읽는다. */
export interface PlaybookRunStart {
  runId: string;
  playbookId: string;
  status: string;
}

/** R1·R2 — 실행 1건의 진행(`GET /playbooks/runs/{runId}?since=N`). `logLines` 는 since 이후 줄만,
 *  `next` 는 다음 since. 줄은 `[ISO 시각, level, message]`. */
export interface PlaybookRunProgress {
  runId: string;
  playbookId: string;
  /** running | healthy | warning | critical | cancelled */
  status: string;
  finished: boolean;
  message?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stats?: Record<string, any> | null;
  durationMs: number;
  startedAt: string;
  finishedAt?: string | null;
  cancelRequested: boolean;
  cancelledBy?: string | null;
  logLines: [string, string, string][];
  next: number;
}

/** Playbook 실행 시 휘발성으로 전달되는 SSH 자격증명 — 서버에 저장되지 않음. */
export interface PlaybookSshCreds {
  ssh_username?: string;
  ssh_password?: string;
  ssh_private_key?: string;
  ssh_port?: number;
  become?: boolean;
  become_password?: string;
}

/** 이번 실행에만 쓰는 덮어쓰기(클러스터 콘솔 ▸ Ansible) — 하나라도 주면 플레이북 상태를 바꾸지 않는 부분 실행. */
export interface PlaybookRunOptions extends PlaybookSshCreds {
  limit?: string;
  tags?: string;
  check_mode?: boolean;
}

/** 클러스터 콘솔 ▸ Ansible ▸ 모듈 실행 요청. 접속 정보는 저장되지 않는다. */
export interface AnsibleAdhocRunOptions extends PlaybookSshCreds {
  module: string;
  args?: string;
  limit?: string;
  check_mode?: boolean;
}

/** 모듈 실행 1건(`/ansible-console/...`). `stats` 는 플레이북 실행과 같은 모양 + 호스트별 `outputs`. */
export interface AnsibleAdhocRun {
  id: string;
  clusterId: string;
  module: string;
  args?: string | null;
  target?: string | null;
  become: boolean;
  checkMode: boolean;
  inventoryName?: string | null;
  status: string;
  triggeredByUsername?: string | null;
  message?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stats?: Record<string, any> | null;
  rawOutput?: string | null;
  durationMs: number;
  startedAt: string;
  finishedAt?: string | null;
}

export interface AnsibleAdhocRunProgress extends AnsibleAdhocRun {
  finished: boolean;
  cancelRequested: boolean;
  cancelledBy?: string | null;
  logLines: [string, string, string][];
  next: number;
}

export interface AnsiblePreset {
  id: string;
  name: string;
  module: string;
  args: string;
  become: boolean;
}

/** AppSetting `ansible_console.settings` — 프리셋(operator 편집)·조회 모듈·제한 시간(관리자 편집). */
export interface AnsibleConsoleSettings {
  readModules: string[];
  presets: AnsiblePreset[];
  timeoutSeconds: number;
}

// AI Agent
export interface AgentChatRequest {
  query: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  context?: Record<string, any>;
  /** DEVOPS AI ASSISTANT 화면 질문 — 읽기 전용 규칙·기능·프로젝트 지침을 붙인다 */
  assistant?: boolean;
  skill?: string | null;
  projectId?: string | null;
  scope?: Record<string, unknown>;
}

export interface AgentChatResponse {
  status: 'ok' | 'offline';
  answer: string;
  model: string;
  conversationId?: string | null;
  citations?: RagCitation[];
  requests?: AgentInfoRequest[];
  retrieval?: AgentRetrievalInfo;
}

/** RAG 근거 인용 — 백엔드 rag_service.Citation */
export interface RagCitation {
  title: string;
  sourceType: 'work_guide' | 'work_item' | 'ops_note' | 'ontology_event' | 'wiki_page' | 'wiki_chunk';
  refId: string;
  route: string;
  snippet: string;
  similarity: number;
  /** 하이브리드 검색에서 어느 쪽이 찾았나 — vector | keyword | both */
  match?: 'vector' | 'keyword' | 'both';
  /** 원문 링크(Confluence 등 외부 소스) */
  url?: string;
}

/** 챗봇 한 턴의 근거 검색 정보 */
export interface AgentRetrievalInfo {
  searchQuery: string;
  rewritten: boolean;
  mode: string;
  reranked: boolean;
  vector: number;
  keyword: number;
}

/** AI 의 추가 정보 요청 (운영자가 제공 — 자율 실행 아님) */
export interface AgentInfoRequest {
  kind: 'github_code' | 'troubleshooting_history' | 'logs' | 'config';
  detail: string;
}

export interface AgentConversationSummary {
  id: string;
  title: string;
  /** DEVOPS AI ASSISTANT 프로젝트에 묶인 대화면 그 id */
  projectId?: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── DEVOPS AI ASSISTANT (/assistant) ─────────────────────────────────
export type AssistantSkillScope = 'me' | 'project' | 'all';
export type AssistantEffort = 'low' | 'medium' | 'high';

/** 도구 레지스트리 항목 — 전부 읽기 전용 */
export interface AssistantTool {
  name: string;
  group: string;
  target: string;
  description: string;
  access: 'read';
  skills: number;
}

export interface AssistantRef {
  kind: string;
  title: string;
  ref?: string | null;
}

/** 기능(스킬) 저장 본문 */
export interface AssistantSkillInput {
  slug: string;
  label: string;
  description: string;
  category: string;
  scope: AssistantSkillScope;
  projectId: string | null;
  effort: AssistantEffort;
  body: string;
  tools: string[];
  outputTemplate: string;
  refs: AssistantRef[];
  examples: string;
  enabled: boolean;
  pinned: boolean;
}

export interface AssistantSkill extends AssistantSkillInput {
  id: string;
  owner: string | null;
  isSeed: boolean;
  version: number;
  useCount: number;
  updatedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  canEdit: boolean;
  editHint: string | null;
  feedback?: AssistantSkillFeedback;
}

export interface AssistantSkillMeta {
  feedbackDays?: number;
  feedbackReasons?: AssistantFeedbackReason[];
  categories: string[];
  scopes: AssistantSkillScope[];
  efforts: AssistantEffort[];
  canSaveAll: boolean;
  canSaveProject: boolean;
}

export interface AssistantSkillVersion {
  version: number;
  savedBy: string | null;
  savedAt: string | null;
  snapshot: AssistantSkillInput;
}

export interface AssistantProject {
  id: string;
  name: string;
  instructions: string;
  clusterId: string | null;
  clusterName: string | null;
  namespace: string | null;
  defaultSkill: string | null;
  sources: AssistantRef[];
  owner: string | null;
  shared: boolean;
  tenantId: string | null;
  conversations: number;
  createdAt: string | null;
  updatedAt: string | null;
  canEdit: boolean;
  editHint: string | null;
}

export interface AssistantProjectInput {
  name: string;
  instructions: string;
  clusterId: string | null;
  namespace: string | null;
  defaultSkill: string | null;
  sources: AssistantRef[];
  shared: boolean;
}

export interface AgentMessageOut {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: RagCitation[];
  requests: AgentInfoRequest[];
  /** DEVOPS AI ASSISTANT 조사 과정 — cmd 는 관리자에게만 온다 */
  steps?: AssistantStep[];
  model: string | null;
  /** 대화 주인의 답 평가 */
  feedback?: AssistantFeedbackRating | null;
  feedbackReason?: string | null;
  feedbackNote?: string | null;
  createdAt: string;
}

export type AssistantFeedbackRating = 'up' | 'down';

/** 아쉬워요 사유 — 서버 목록(key·label) 순서 = 화면 순서 */
export interface AssistantFeedbackReason {
  key: string;
  label: string;
}

/** 기능별 답 평가 집계(최근 N일) */
export interface AssistantSkillFeedback {
  up: number;
  down: number;
  topReason: string | null;
  topReasonCount: number;
}

/** 기능의 아쉬워요 답 1건 — 남의 대화는 열 수 없어 답·조사 과정을 함께 준다 */
export interface AssistantFeedbackItem {
  messageId: string;
  conversationId: string;
  username: string;
  question: string;
  reason: string | null;
  note: string | null;
  failedSteps: number;
  answer: string;
  steps: AssistantStep[];
  mine: boolean;
  model: string | null;
  at: string | null;
}

/** 어시스턴트 조사 과정 1걸음(읽기 도구 호출) */
export interface AssistantStep {
  i: number;
  tool: string;
  target: string;
  /** skipped = 계획 실수(허용 밖 도구·반복 호출) — 데이터 실패가 아니다 */
  status: 'running' | 'ok' | 'empty' | 'error' | 'skipped' | 'stopped';
  summary: string;
  ms: number;
  cmd?: string;
  /** 문서 인용(docs_search) — 열람 화면 `/documents/:kind/:id` 로 연다 */
  docs?: AssistantDocCitation[];
}

export interface AssistantDocCitation {
  kind: DocKind;
  id: string;
  title: string;
  heading: string | null;
  /** 내부 MD 문서 절의 줄 범위 [시작, 끝] */
  lineRange: [number, number] | null;
  snippet: string;
}

export interface AgentHealthResponse {
  status: 'online' | 'offline';
  detail?: string;
}

// PromQL Metric Card
export interface MetricCard {
  id: string;
  title: string;
  description?: string;
  icon: string;
  promql: string;
  unit: string;
  displayType: 'value' | 'gauge' | 'list';
  category: string;
  thresholds?: string;  // "warning:70,critical:90"
  grafanaPanelUrl?: string;
  sortOrder: number;
  enabled: boolean;
  /** 멀티테넌시 4단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 대시보드에만 보인다. */
  tenantId?: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Projects ──────────────────────────────────────────────────────────────────
export type ProjectStatus = 'active' | 'completed' | 'paused';

export interface Project {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  id: string;
  name: string;
  description?: string;
  goal?: string;
  color: string;
  startDate?: string;
  endDate?: string;
  status: ProjectStatus;
  totalItems: number;
  doneItems: number;
  achievementRate: number;
  assignees: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectCreate {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  name: string;
  description?: string;
  goal?: string;
  color?: string;
  startDate?: string;
  endDate?: string;
  status?: ProjectStatus;
}

/** 수정 — 선택 필드에 `null` 을 보내면 서버가 값을 비운다(키 생략은 기존 값 유지, D-162). */
export interface ProjectUpdate extends Omit<Partial<ProjectCreate>, 'description' | 'goal' | 'startDate' | 'endDate'> {
  description?: string | null;
  goal?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}

export interface ProjectListResponse {
  data: Project[];
  total: number;
}

// ── Sprint (반복/iteration) ────────────────────────────────────────────────
export type SprintStatus = 'planning' | 'active' | 'completed';

export interface Sprint {
  id: string;
  name: string;
  goal?: string;
  jiraNo?: string;
  confluenceLink?: string;
  startDate: string;
  endDate: string;
  status: SprintStatus;
  totalItems: number;
  doneItems: number;
  achievementRate: number;
  totalEffortHours: number;
  assignees: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SprintCreate {
  name: string;
  goal?: string;
  jiraNo?: string;
  confluenceLink?: string;
  startDate: string;
  endDate: string;
  status?: SprintStatus;
}

/** 수정 payload — 비운 선택 필드(목표·JIRA NO·Confluence)는 `null` 로 보내야 서버(`exclude_unset`)가 컬럼을 비운다(D-144). */
export interface SprintUpdate extends Partial<Omit<SprintCreate, 'goal' | 'jiraNo' | 'confluenceLink'>> {
  goal?: string | null;
  jiraNo?: string | null;
  confluenceLink?: string | null;
}

export interface SprintListResponse {
  data: Sprint[];
  total: number;
}

// Work Item Board — 업무 통합 모델. 선택 가능한 유형(라벨)은 이슈 대응(issue)/회의(meeting)/
// 운영 대응(task)/기타(etc) 4종 — 값은 하위 호환을 위해 유지, 라벨만 workItemKanbanUtils.ts
// WORK_ITEM_TYPE_CONFIG 에서 재정의했다. training(구 "교육")은 과거 데이터 호환용으로만 남음.
export type WorkItemType = 'task' | 'issue' | 'meeting' | 'training' | 'etc' | 'build_response';
export type KanbanStatus = 'backlog' | 'todo' | 'in_progress' | 'review_test' | 'done';
export type WorkItemModule = 'k8s' | 'keycloak' | 'nexus' | 'cilium' | 'argocd' | 'jenkins' | 'backend' | 'frontend' | 'monitoring' | 'infra';
export type WorkItemTypeLabel = 'feature' | 'bug' | 'chore' | 'docs' | 'security';

export interface WorkItem {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  id: string;
  /** 업무 유형 디스크리미네이터 (task/issue/meeting/training/etc). 생성 시 결정, 변경 불가. */
  type: WorkItemType;
  assignee: string;
  primaryAssignee: string;
  secondaryAssignee?: string;
  clusterId?: string;
  clusterName?: string;
  /** 다중 대상 클러스터 — 같은 업무를 여러 클러스터에서 수행할 때. clusterId 는 대표(첫 번째). */
  clusterIds?: string[];
  clusterNames?: string[];
  /** 소속 프로젝트 ID (nullable). */
  projectId?: string;
  /** 소속 스프린트 ID (nullable). */
  sprintId?: string;
  /** 짧은 제목 (선택). 미설정 시 content 텍스트를 제목으로 표시. */
  title?: string;
  /** 분류/도메인 라벨. issue 의 issue_area / task 의 task_category 통합. */
  category: string;
  /** 본문 (rich HTML). issue 의 issue_content / task 의 task_content 통합. */
  content: string;
  /** 조치 내용 / 작업 결과. issue 의 action_content / task 의 result_content 통합. */
  resolution?: string;
  /** Issue 전용 상세 설명. task 에서는 보통 미사용. */
  detailContent?: string;
  /** 시작/발생/예정 일시. issue 의 occurred_at / task 의 scheduled_at 통합. */
  startedAt: string;
  /** 종료/해결/완료 일시. issue 의 resolved_at / task 의 completed_at 통합. */
  closedAt?: string;
  /** 마감일 — Jira 연동 업무는 duedate 동기화(가져올 때마다 갱신), 미연동 업무는 직접 편집. */
  dueDate?: string | null;
  remarks?: string;
  /** 통합지식 service tag — PEP 서비스 타입(LakeServiceType domain='pep') 의 slug 와 매칭. */
  service?: string;
  /** Phase B — service 하위 component (예: k8s→api-server). serviceCatalog.ts 의
   *  COMPONENT_BY_SERVICE 추천 enum + 직접 입력 escape hatch. service 없을 때 null. */
  component?: string;
  /** Confluence 문서 링크 (운영 페이지) */
  confluenceUrl?: string;
  /** 연결된 Confluence 페이지 ID — 프로비저닝/연동으로만 세팅되는 읽기 전용(동기화 대상 식별용). */
  confluencePageId?: string | null;
  /** 마지막으로 PEP → Confluence 반영(동기화)한 시각. */
  confluenceSyncedAt?: string | null;
  /** Jira 이슈의 원격 링크에서 찾은 Confluence 페이지 전체 목록(복수) — confluenceUrl(단일,
   *  대표)과 별개. Jira 동기화로만 채워지는 읽기 전용. */
  confluenceLinks?: { url: string; title?: string }[] | null;
  priority: 'high' | 'medium' | 'low';
  kanbanStatus: KanbanStatus;
  module?: WorkItemModule;
  typeLabel?: WorkItemTypeLabel;
  effortHours?: number;
  doneCondition?: string;
  parentId?: string;
  /** 연결된 다른 work item (예: bug 작업이 참조하는 issue) — 기존 task.issue_id 의 후속. */
  relatedWorkItemId?: string;
  subtasks?: WorkItem[];
  /** 등록자(생성자) username — 담당자가 아니어도 본인이 등록한 항목은 수정/삭제 가능. 구버전 데이터는 null. */
  createdBy?: string;
  /** 사용자 정의 필드 값 {fieldKey: value} */
  customValues?: Record<string, unknown> | null;
  /** 공통업무(파트 회의 등, 특정 개인 담당자 업무가 아님) — true 면 모든 사용자의 개인 일정(Work To Do)에 표시. */
  allAttendees?: boolean;
  /** Jira 연동 — 가져온 이슈 linkage (없으면 일반 work item). */
  jiraIssueKey?: string | null;
  jiraUrl?: string | null;
  jiraStatus?: string | null;
  jiraSyncedAt?: string | null;
  jiraWatchers?: string[] | null;
  /** 구독자 username — 담당자가 아니어도 댓글·상태 변경 알림을 받는다. */
  watchers?: string[] | null;
  /** Jira 원본 항목 — 게시판 표를 Jira 와 같은 축으로 보여주기 위한 읽기 전용 필드.
   *  task = Epic, sub task = Epic 아래 이슈 매핑 기준. */
  jiraIssueType?: string | null;
  /** status.statusCategory.key — new | indeterminate | done (상태 배지 색 기준). */
  jiraStatusCategory?: string | null;
  jiraEpic?: string | null;
  jiraEpicKey?: string | null;
  jiraEpicSummary?: string | null;
  jiraParentKey?: string | null;
  jiraParentSummary?: string | null;
  jiraComponents?: string[] | null;
  jiraLabels?: string[] | null;
  /** 프로비저닝(Jira+Confluence 동시 생성) 마지막 시도 결과 — null 이면 시도한 적
   *  없음(가져오기/수동 등록 등). 'partial' 이면 한쪽만 생성돼 재시도가 필요하다. */
  provisionStatus?: 'ok' | 'partial' | 'error' | null;
  provisionJiraError?: string | null;
  provisionConfluenceError?: string | null;
  /** ServiceNow ITSM 연동 — Jira 연동 업무를 수동으로 등록한 결과(없으면 미등록). */
  servicenowSysId?: string | null;
  servicenowNumber?: string | null;
  servicenowUrl?: string | null;
  servicenowStatus?: string | null;
  servicenowSyncedAt?: string | null;
  servicenowRegisterError?: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── ServiceNow ITSM 연동 (Jira 연동 업무 대상, 수동 등록) ───────────────────────
export interface ServiceNowConfig {
  baseUrl: string;
  enabled: boolean;
  verifyTls: boolean;
  /** 실제 인스턴스 스펙 확인 전까지 ServiceNow 표준 Table API 를 가정한 기본값 —
   *  다르면 코드 수정 없이 여기서(관리자 설정) 조정한다. */
  tableName: string;
  /** ServiceNow 필드명 → PEP WorkItem 필드명. */
  fieldMapping: Record<string, string>;
  /** PEP priority(high/medium/low) → ServiceNow urgency/impact 값. */
  priorityMap: Record<string, string>;
}

export interface ServiceNowConfigUpdate {
  baseUrl?: string;
  enabled?: boolean;
  verifyTls?: boolean;
  tableName?: string;
  fieldMapping?: Record<string, string>;
  priorityMap?: Record<string, string>;
}

export interface ServiceNowTestResult {
  ok: boolean;
  detail: string;
  displayName?: string | null;
}

export interface ServiceNowRegisterStep {
  step: string;
  status: 'ok' | 'error';
  message: string;
}

export interface ServiceNowRegisterResult {
  status: 'ok' | 'error';
  ticketNumber?: string | null;
  ticketUrl?: string | null;
  detail: string;
  authIssue: boolean;
  steps: ServiceNowRegisterStep[];
  syncedAt?: string | null;
}

// ── Jira 연동 ──────────────────────────────────────────────────────────────────
export interface JiraConfig {
  baseUrl: string;
  enabled: boolean;
  verifyTls: boolean;
  defaultProjectKey?: string | null;
  /** 같은 IdP 로 SSO 연동되는 Confluence Base URL — 설정 시 SSO 로그인이 두 세션을 한 번에 캡처. */
  confluenceBaseUrl?: string;
  /** IdP 로그인 페이지 URL (선택) — 자동 탐색 실패 시 SSO 로그인의 진입점으로 사용. */
  ssoLoginUrl?: string;
  /** IdP 로그인 폼의 계정 필드명 (선택) — 자동 추정이 빗나갈 때 지정 (예: empnum). */
  ssoUsernameField?: string;
  /** Jira Epic Link 커스텀 필드 ID (예: customfield_10008) — 진척률의 Epic 축. */
  jiraEpicField?: string;
  /** Jira "Epic Name" 커스텀 필드 ID (예: customfield_10011) — Epic Link 와 별개로,
   *  Server/DC classic 프로젝트가 Epic 이슈 생성 시 필수로 요구하는 짧은 이름 필드. */
  jiraEpicNameField?: string;
}

/** SSO 진단 — 백엔드(파드)가 각 진입 경로에서 실제로 본 페이지 요약. */
export interface SsoDiagnoseEntry {
  product: string;
  url: string;
  finalUrl: string;
  httpStatus?: number | null;
  contentType: string;
  title: string;
  forms: number;
  passwordInputs: number;
  /** 이 페이지에서 계정을 채울 필드명. */
  usernameField?: string;
  /** 자격을 base64 로 보내야 하는 폼인지 (OpenAM `encoded=true`). */
  wantsBase64?: boolean;
  /** 로그인 폼 action / 전체 필드(name:type) / 로드 스크립트 / 클라이언트 암호화 흔적. */
  loginFormAction?: string;
  loginFields?: string[];
  scripts?: string[];
  cryptoHints?: string[];
  inputNames: string[];
  /** 폼의 hidden 상태값 (예: OpenAM `encoded=true`). */
  hiddenFields?: Record<string, string>;
  clientRedirect: string;
  wwwAuthenticate: string;
  error: string;
}

export interface SsoDiagnoseResult {
  ok: boolean;
  detail: string;
  entries: SsoDiagnoseEntry[];
  /** 이 파드가 대상으로 나갈 때의 출발지 IP/호스트명 (SSO 가 클라이언트 IP 를 검사할 때 필요). */
  podHostname?: string;
  podSourceIp?: string;
}

// 인증 방식: 'pat'(PAT → Bearer) | 'cookie'(수동 붙여넣은 세션 쿠키) | 'sso'(SSO 자동 캡처 쿠키).
export type JiraAuthType = 'pat' | 'cookie' | 'sso';

export interface JiraSsoLoginResult {
  ok: boolean;
  detail: string;
  jiraAccount?: string | null;
  displayName?: string | null;
  /** Confluence 동시 로그인 결과 — null/undefined 면 Confluence 미설정(시도 안 함). */
  confluenceOk?: boolean | null;
  confluenceDetail?: string;
}

export interface JiraCredentialStatus {
  configured: boolean;
  authType: JiraAuthType;
  jiraAccount?: string | null;
  lastVerifiedAt?: string | null;
  /** 파드 내 SSO 폼 자동 로그인용 로그인 정보 저장 여부 (원클릭 재로그인 가능). */
  hasSsoLogin?: boolean;
  /** SSO 로그인이 캡처한 Confluence 세션 저장 여부. */
  hasConfluence?: boolean;
}

/** 파드 내 SSO 폼 자동 로그인 요청 — 생략 시 서버측 브라우저(헤디드) 경로. */
export interface JiraSsoLoginRequest {
  username?: string;
  password?: string;
  saveLogin?: boolean;
  useSaved?: boolean;
}

export interface JiraTestResult {
  ok: boolean;
  detail: string;
  displayName?: string | null;
}

export interface JiraImportRequest {
  scope: 'me' | 'project' | 'jql' | 'filter';
  projectKey?: string;
  jql?: string;
  /** scope='filter' 조건 — 비운 항목은 무시되고 나머지가 AND 로 묶인다. */
  labels?: string[];
  components?: string[];
  statuses?: string[];
  assignee?: string;
  updatedSinceDays?: number | null;
  /** 미리보기에서 고른 Jira 키만 반영 (비우면 전체). */
  onlyKeys?: string[];
  dryRun?: boolean;
  /** 새 업무의 공유 범위. 비우면 소속 1개 → 그 테넌트, 0개 → 전체 공유, 여럿 → 실제 가져오기는 422. */
  tenantId?: string | null;
}

export interface JiraFieldChange {
  field: string;
  label: string;
  old: string;
  new: string;
}

export interface JiraImportItemPreview {
  jiraKey: string;
  title: string;
  kanbanStatus: string;
  action: 'create' | 'update' | 'unchanged';
  /** 재가져오기 시 바뀌는 필드 목록 (확인 팝업용). */
  changes?: JiraFieldChange[];
}

// ── 연결 복구 (해제 / 갈아끼우기 / 고아 점검) ──────────────────────────────────
// Jira 이슈를 직접 지웠거나 잘못된 프로젝트에 만들었을 때, PEP 에 남은 죽은 링크를
// 화면에서 정리하기 위한 타입들. Jira 쪽은 건드리지 않는다.
export interface JiraUnlinkRequest {
  /** true 면 업무 행 자체도 삭제 (권한은 업무 삭제와 동일 규칙). */
  deleteWorkItem?: boolean;
}

export interface JiraUnlinkResult {
  status: 'ok' | 'error';
  detail: string;
  workItemId?: string | null;
  workItemDeleted: boolean;
}

export interface JiraRelinkRequest {
  /** 이슈 키(DL-42) 또는 브라우저 URL(.../browse/DL-42). */
  keyOrUrl: string;
}

export interface JiraRelinkResult {
  status: 'ok' | 'error' | 'offline' | 'missing';
  detail: string;
  jiraKey?: string | null;
  jiraUrl?: string | null;
}

export interface JiraMissingLink {
  workItemId: string;
  jiraKey: string;
  title: string;
  detail: string;
}

export interface JiraVerifyLinksResult {
  status: 'ok' | 'error' | 'offline';
  detail: string;
  checked: number;
  missing: JiraMissingLink[];
  truncated: boolean;
}

// ── 주간보고 ──────────────────────────────────────────────────────────────────
export interface WeeklySummary {
  total: number;
  inProgress: number;
  done: number;
  delayed: number;
  note: string;
}

export interface WeeklyDetailRow {
  component: string;
  /** task = Jira Epic, subTask = 그 Epic 아래 이슈(현재 행). */
  task: string;
  epicKey?: string;
  epicName?: string;
  epicUrl?: string;
  subTask: string;
  start: string;
  due: string;
  closed: string;
  status: string;
  issue: string;
  note: string;
  jiraKey: string;
  jiraUrl: string;
}

export interface WeeklyOwnerRow {
  task: string;
  assignee: string;
  mainWork: string;
  issueSummary: string;
}

export interface WeeklyProgressRow {
  category: string;
  epic: string;
  epicKey?: string;
  epicName?: string;
  epicUrl?: string;
  plannedRate: number;
  actualRate: number;
  achievementRate: number;
  doneCount: number;
  inProgressCount: number;
  totalCount: number;
}

export interface WeeklyReport {
  periodStart: string;
  periodEnd: string;
  title: string;
  summary: WeeklySummary;
  progress: WeeklyProgressRow[];
  details: WeeklyDetailRow[];
  owners: WeeklyOwnerRow[];
}

export interface WeeklyReportRequest {
  weekOf?: string;
  projectFilter?: string;
}

export interface WeeklyPublishResult {
  status: 'ok' | 'error' | 'offline';
  detail: string;
  action: string;
  pageUrl?: string | null;
  pageId?: string | null;
}

export interface WeeklyReportSettings {
  /** Jira WBS/간트 차트 링크 — 진척률 표 위에 노출. */
  ganttUrl: string;
  spaceKey: string;
  parentPageId: string;
  titleTemplate: string;
  autoEnabled: boolean;
  autoCron: string;
  projectFilter: string;
}

export interface JiraImportResult {
  /** missing — 연결된 이슈를 Jira 에서 찾을 수 없음(삭제됐거나 권한 없음). 자동 정리하지
   *  않고 화면에서 연결 해제/변경을 고르게 한다. */
  status: 'ok' | 'offline' | 'error' | 'missing';
  /** 실제로 Jira 에 보낸 JQL — 조건 반영 여부를 화면에서 확인. */
  appliedJql?: string;
  imported: number;
  updated: number;
  skipped: number;
  total: number;
  truncated: boolean;
  dryRun: boolean;
  detail: string;
  errors: string[];
  items: JiraImportItemPreview[];
}

// Jira 에서 추출한 Excel(.xlsx) 가져오기 — 미리보기(저장 없음) + "저장" 시 업무 관리
// 게시판(work_items)에 매핑 저장(jiraApi.importSaveToBoard, 응답은 JiraImportResult 재사용).
export interface JiraExcelRow {
  key: string;
  jiraUrl?: string | null;
  summary: string;
  issueType: string;
  status: string;
  assigneeRaw: string;
  assigneeName?: string | null;
  assigneeMatched: boolean;
  created: string;
  resolved: string;
  dueDate: string;
  environment: string;
  description: string;
}

export interface JiraExcelImportResult {
  status: 'ok' | 'error';
  detail: string;
  total: number;
  matched: number;
  rows: JiraExcelRow[];
  /** 행 상한(2000)을 넘어 앞부분만 담았는지. 구버전 서버 응답에는 없다. */
  truncated?: boolean;
  /** 표 안에서 두 번 이상 나온 키(첫 행만 저장). 구버전 서버 응답에는 없다. */
  duplicates?: string[] | number;
}

/** 엑셀 저장 요청 — dryRun 으로 변경 내역을 먼저 받고, onlyKeys 로 고른 행만 적용한다. */
export interface JiraExcelSaveRequest {
  rows: JiraExcelRow[];
  dryRun?: boolean;
  /** 적용할 Jira 키(비우면 전체). */
  onlyKeys?: string[];
  /** 새 업무의 공유 범위 — null 이면 전체 공유. 소속 테넌트가 여럿이면 서버가 필수로 요구(422). */
  tenantId?: string | null;
}

/** 엑셀 저장 행의 필드 변경 — 신규 서버는 before/after, 라이브 가져오기 형식은 old/new. */
export interface JiraExcelFieldChange {
  field: string;
  label?: string;
  before?: string | number | null;
  after?: string | number | null;
  old?: string;
  new?: string;
}

export interface JiraExcelSaveItem {
  jiraKey?: string;
  key?: string;
  title?: string;
  kanbanStatus?: string;
  action: 'create' | 'update' | 'skip' | 'error' | 'unchanged';
  changes?: JiraExcelFieldChange[];
  error?: string | null;
}

/** 엑셀 저장 응답 — `items` 는 앞 200행까지(`truncated`). */
export interface JiraExcelSaveResult {
  status: 'ok' | 'offline' | 'error' | 'missing';
  imported: number;
  updated: number;
  skipped: number;
  total: number;
  truncated?: boolean;
  dryRun?: boolean;
  detail: string;
  errors: string[];
  items: JiraExcelSaveItem[];
}

export interface JiraPushRequest {
  comment?: string;
  force?: boolean;
  pushFields?: boolean;   // 제목/설명/우선순위 반영 여부 (기본 true)
}

export interface JiraPushResult {
  status: 'ok' | 'conflict' | 'error' | 'offline' | 'not_linked';
  detail: string;
  transitioned: boolean;
  commentAdded: boolean;
  fieldsUpdated: string[];   // 실제 반영된 필드명 (summary/description/priority)
  fieldErrors: string[];     // 반영 실패 사유
  jiraStatus?: string | null;
  availableTransitions: string[];
}

// ── Confluence 연동 (업무 관리 게시판, "Jira 가져오기"와 동일한 검색→선택→반영 패턴) ──────
export interface ConfluenceSearchItem {
  id: string;
  title: string;
  type?: string;
  spaceKey?: string;
  url: string;
  updated?: string;
}

export interface ConfluenceSearchResult {
  status: 'ok' | 'offline' | 'error';
  detail: string;
  total: number;
  items: ConfluenceSearchItem[];
}

export interface ConfluenceLinkRequest {
  pageId: string;
  title: string;
  url: string;
}

export interface ConfluenceSyncResult {
  status: 'ok' | 'error' | 'offline' | 'not_linked';
  detail: string;
  confluenceUrl?: string | null;
  syncedAt?: string | null;
}

export interface WorkItemComment {
  id: string;
  workItemId: string;
  author?: string;
  authorName?: string;
  body: string;
  createdAt: string;
}

export interface WorkItemActivity {
  id: string;
  action: string;
  actor: string;
  // 백엔드 details(JSONB) — 응답 인터셉터가 camelCase 로 변환(changedFields, from, to 등)
  details?: Record<string, unknown> | null;
  createdAt: string;
}

export type NotificationCategory = 'work' | 'ops';

export interface UserNotification {
  id: string;
  type: string;
  /** 알림 종류 표시명(예: '멘션', '알람') — 서버 EVENT_CATALOG. */
  typeLabel?: string;
  /** work = 업무 탭, ops = 운영 탭 */
  category: NotificationCategory;
  title: string;
  body?: string | null;
  link?: string | null;
  workItemId?: string | null;
  isRead: boolean;
  readAt?: string | null;
  /** 외부 채널(메일·메신저) 발송 상태 — null 이면 외부 발송 대상 아님. */
  externalStatus?: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | null;
  externalChannels?: Array<'email' | 'webhook'>;
  externalError?: string | null;
  createdAt: string;
}

export interface UnreadCounts {
  unread: number;
  unreadWork: number;
  unreadOps: number;
}

export interface MyNotificationsResponse extends UnreadCounts {
  data: UserNotification[];
}

export interface NotificationHistoryResponse extends UnreadCounts {
  data: UserNotification[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface NotificationEventChannels {
  inapp: boolean;
  email: boolean;
  webhook: boolean;
}

export interface NotificationCatalogEntry {
  type: string;
  label: string;
  category: NotificationCategory;
  help: string;
  defaults: NotificationEventChannels;
}

export interface NotificationEventPref extends NotificationEventChannels {
  /** 알림 종류(snake_case 값 — 키가 아니라 값이라 인터셉터가 바꾸지 않는다). */
  type: string;
}

export interface NotificationPrefs {
  events: NotificationEventPref[];
  digestMode: 'immediate' | 'daily';
  digestHour: string;
  quietStart?: string | null;
  quietEnd?: string | null;
  catalog: NotificationCatalogEntry[];
  available: { email: boolean; webhook: boolean };
  myEmail?: string | null;
}

export type NotificationPrefsInput = Pick<NotificationPrefs, 'events' | 'digestMode' | 'digestHour' | 'quietStart' | 'quietEnd'>;

export interface NotificationDeliverySettings {
  enabled: boolean;
  emailChannelId: string | null;
  webhookChannelId: string | null;
  appBaseUrl: string;
}

export type WorkAlarmKind = 'overdue' | 'due_today' | 'due_tomorrow';

export interface WorkAlarm {
  id: string;
  title?: string | null;
  content?: string | null;
  category: string;
  type: string;
  priority: string;
  kanbanStatus: string;
  kind: WorkAlarmKind;
  /** 기준일(YYYY-MM-DD) — 마감일, 없으면 시작일. */
  dueDate: string | null;
  basis: 'due_date' | 'started_at';
  overdueDays: number;
}

export interface MyWorkAlarms {
  today: string;
  overdue: WorkAlarm[];
  dueToday: WorkAlarm[];
  dueTomorrow: WorkAlarm[];
  /** 오늘 숨긴(오늘 그만 보기) 라인 수 */
  dismissed: number;
}

export interface WorkItemListResponse {
  data: WorkItem[];
  total: number;
}

export interface WorkItemStatusResponse {
  data: WorkItem;
  wipWarning: boolean;
}

export interface WorkItemCreate {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  type: WorkItemType;
  assignee: string;
  primaryAssignee: string;
  secondaryAssignee?: string;
  clusterId?: string;
  clusterName?: string;
  clusterIds?: string[];
  customValues?: Record<string, unknown> | null;
  projectId?: string;
  sprintId?: string | null;
  title?: string;
  category: string;
  content: string;
  resolution?: string;
  detailContent?: string;
  startedAt: string;
  closedAt?: string | null;
  dueDate?: string | null;
  remarks?: string;
  service?: string;
  component?: string;
  /** null 을 명시적으로 보내면 링크 해제 (백엔드는 exclude_unset 이라 undefined 는 무변경). */
  confluenceUrl?: string | null;
  jiraUrl?: string;
  priority?: string;
  kanbanStatus?: KanbanStatus;
  module?: WorkItemModule;
  typeLabel?: WorkItemTypeLabel;
  effortHours?: number;
  doneCondition?: string;
  parentId?: string;
  relatedWorkItemId?: string;
  /** 공통업무(파트 회의 등, 특정 개인 담당자 업무가 아님) — true 면 모든 사용자의 개인 일정(Work To Do)에 표시. */
  allAttendees?: boolean;
}

export interface WorkItemUpdate extends Partial<Omit<WorkItemCreate, 'type'>> {}

/** 업무의 날짜별 시간 블록 — startedAt~closedAt 기간 안의 실제 작업 시간대. */
export interface WorkItemTimeBlock {
  id: string;
  workItemId: string;
  blockDate: string;     // YYYY-MM-DD (로컬 날짜)
  startMinute: number;   // 자정 기준 분 (0..1439)
  endMinute: number;     // 자정 기준 분 (> startMinute, ..1440)
  note?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MetricQueryResult {
  cardId: string;
  status: 'ok' | 'error' | 'offline';
  value?: number | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  labels?: Record<string, any> | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  results?: Array<Record<string, any>> | null;
  error?: string | null;
}

export interface MetricSparklinePoint {
  ts: number;
  value: number;
}

export interface MetricSparklineResult {
  cardId: string;
  status: 'ok' | 'error' | 'offline';
  points: MetricSparklinePoint[];
  error?: string | null;
}

// ── Cluster Items (현황 관리 대시보드 '아이템' 카드) ─────────────────────
export type ClusterItemSource = 'manual' | 'auto' | 'ai';
export type ClusterItemCardSize = 'sm' | 'md' | 'lg';

export interface ClusterItem {
  id: string;
  clusterId: string;
  itemType: string;            // 'node_count' | (확장)
  title: string;
  icon?: string | null;
  description?: string | null;
  tier: 'basic' | 'advanced';
  isBuiltin: boolean;
  sourceMode: ClusterItemSource;
  autoEnabled: boolean;
  scheduleHour: number;
  scheduleMinute: number;
  cardSize: ClusterItemCardSize;
  unit?: string | null;
  sortOrder: number;
  enabled: boolean;
  currentValue?: number | null;
  currentText?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resultDetail?: Record<string, any> | null;
  resultStatus?: 'healthy' | 'warning' | 'critical' | 'info' | null;
  lastStatus?: 'ok' | 'error' | 'pending' | null;
  lastError?: string | null;
  lastCheckedAt?: string | null;
  lastSource?: ClusterItemSource | null;
  previousValue?: number | null;
  previousText?: string | null;
  lastChangedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

// '아이템 추가' 선택지 메타데이터 (GET /cluster-item-types)
export interface ClusterItemType {
  itemType: string;
  label: string;
  icon: string;
  unit: string;
  description: string;
  valueKind: 'number' | 'text';
  defaultSource: ClusterItemSource;
  defaultScheduleHour: number;
  builtin: boolean;
  supportedSources: ClusterItemSource[];
}

export interface UiSettings {
  appTitle: string;
  navLabels: Record<string, string>;
  /** 홈(좌상단) 버튼 아이콘 커스터마이즈 (모드별). 값 형식은 cluster icon 과 동일
   *  (lucide 이름 / 이모지 / base64 data URL). null/undefined 면 기본값(업무=ListTodo, 플랫폼=☸). */
  homeIcons?: HomeIcons;
  /** 페이지(라우트)별 화면 스타일 오버라이드. 키 '__default__' 는 전 페이지 공통 기본값,
   *  그 외는 라우트 경로('/path'). 설정된 필드만 적용되고 나머지는 default→테마 폴백. */
  pageStyles?: Record<string, PageStyle>;
}

/** 페이지별 화면 스타일 오버라이드 — 모든 필드 optional. */
export interface PageStyle {
  /** 본문 영역 확대 배율 (0.8~1.5). 1/미지정이면 기본 크기. */
  fontScale?: number;
  /** 글자색 hex (#RRGGBB). */
  textColor?: string;
  /** 배경색 hex (#RRGGBB). */
  bgColor?: string;
}

export interface HomeIcons {
  work?: string | null;
  platform?: string | null;
}

export interface OperationLevelItem {
  value: string;
  label: string;
  /** 클러스터 패널 그룹 머리글처럼 좁은 자리의 약칭(예: PROD). 비어 있으면 label 을 쓴다. */
  shortLabel?: string | null;
  /** tailwind 컬러 키 — red/amber/emerald/sky/slate/purple/blue/yellow/pink/cyan/violet/orange/muted.
   *  customHex 가 있으면 fallback 으로만 쓰인다. */
  color: string;
  /** 클러스터 카드/행 앞에 표시될 이모지 1자. 비어있으면 EMOJI_OPTIONS 의 fallback 사용. */
  icon?: string;
  /** 프리셋 13색 대신 임의의 hex(#RRGGBB) 를 시드로 bg/ring/band/text 톤을 자동 산출할 때 지정. */
  customHex?: string | null;
  /** 보호 레벨 — PTY 콘솔(k9s·노드 SSH) 접속 전 확인 + k9s 읽기 전용 기본.
   *  서버 응답은 항상 bool. 생략하면 value 가 production·dr 일 때 true 로 해석한다. */
  guarded?: boolean;
}

// Workflow Board — 큰 작업을 단계별로 시각화하는 기획 게시판.
// (실행엔진이 아니라 진행 추적용. 상태는 todo/in-progress/blocked/done/skipped.)
export type WorkflowStepType = 'trigger' | 'action' | 'condition' | 'wait' | 'notification';
export type WorkflowStepStatus = 'todo' | 'in-progress' | 'blocked' | 'done' | 'skipped';

export interface WorkflowStep {
  id: string;
  workflowId: string;
  title: string;
  description?: string;
  completed: boolean;
  stepType: WorkflowStepType;
  status: WorkflowStepStatus;
  posX: number;
  posY: number;
  orderIndex: number;
  referenceType?: string;  // cluster / playbook / issue / task / work_guide / metric_card
  referenceId?: string;    // 참조 항목의 UUID
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowEdge {
  id: string;
  workflowId: string;
  sourceStepId: string;
  targetStepId: string;
  createdAt: string;
}

export interface Workflow {
  id: string;
  title: string;
  description?: string;
  /** 관련 Confluence 문서 링크 (선택) */
  confluenceUrl?: string;
  steps: WorkflowStep[];
  edges: WorkflowEdge[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowCreate {
  title: string;
  description?: string;
  confluenceUrl?: string;
}

export interface WorkflowUpdate {
  title?: string;
  /** null = 비우기(D-162) — undefined 는 JSON 에서 빠져 기존 값이 유지된다. */
  description?: string | null;
  confluenceUrl?: string | null;
}

export interface WorkflowStepCreate {
  title: string;
  description?: string;
  completed?: boolean;
  stepType?: WorkflowStepType;
  status?: WorkflowStepStatus;
  posX?: number;
  posY?: number;
  orderIndex?: number;
  referenceType?: string;
  referenceId?: string;
}

export interface WorkflowStepUpdate {
  title?: string;
  completed?: boolean;
  stepType?: WorkflowStepType;
  status?: WorkflowStepStatus;
  posX?: number;
  posY?: number;
  orderIndex?: number;
  /** null = 비우기(D-162) — 연결한 참조를 해제한다. */
  description?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
}

export interface WorkflowEdgeCreate {
  sourceStepId: string;
  targetStepId: string;
}

// Work Guide Board (Confluence-style)
export interface WorkGuide {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  id: string;
  parentId?: string | null;
  title: string;
  content?: string;
  category?: string;   // 배포 / 트러블슈팅 / 모니터링 / 보안 / 기타
  priority: string;    // high / medium / low
  tags?: string;       // 쉼표 구분
  status: string;      // draft / active / archived
  author?: string;
  sortOrder: number;
  /** Confluence 문서 링크 */
  confluenceUrl?: string;
  /** 최초 생성 출처 — pep | confluence */
  source?: string;
  /** 연결된 Confluence 페이지 ID (import/export 매칭 키) */
  confluencePageId?: string | null;
  confluenceSpaceKey?: string | null;
  /** 마지막 동기화 시점의 Confluence 페이지 버전 */
  confluenceVersion?: number | null;
  confluenceSyncedAt?: string | null;
  /** synced(동일) / modified(PEP 수정 후 미게시) / error(동기화 실패) — 미연결이면 null */
  confluenceSyncStatus?: 'synced' | 'modified' | 'error' | null;
  confluenceSyncError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkGuideCreate {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  title: string;
  content?: string;
  category?: string;
  priority?: string;
  tags?: string;
  status?: string;
  author?: string;
  parentId?: string | null;
  sortOrder?: number;
  confluenceUrl?: string;
}

/** 수정에서 null = 비우기(D-162) — undefined 는 JSON 에서 빠져 기존 값이 유지된다. */
export interface WorkGuideUpdate
  extends Partial<Omit<WorkGuideCreate, 'content' | 'category' | 'tags' | 'author' | 'confluenceUrl'>> {
  content?: string | null;
  category?: string | null;
  tags?: string | null;
  author?: string | null;
  confluenceUrl?: string | null;
}

export interface WorkGuideListResponse {
  data: WorkGuide[];
}

// ── Confluence 문서 가져오기/내보내기 (routers/confluence.py) ──
export interface ConfluenceDocSearchRequest {
  cql?: string;
  spaceKey?: string;
  text?: string;
  /** 문서 제목만 좁혀 검색 — text(제목+본문 통합 검색)와 별개 축. */
  title?: string;
  /** 상위 페이지 ID(Confluence ancestor) — 특정 트리 하위만 검색 범위로 좁힌다. */
  ancestorId?: string;
  /** 기여자 조건 — me: 본인(기본값) · user: contributor 값 사용(콤마로 여러 명) · any: 조건 없음 */
  contributorMode?: 'me' | 'user' | 'any';
  contributor?: string;
  labels?: string[];
  updatedSinceDays?: number;
  limit?: number;
}

export interface ConfluenceDocSearchItem {
  id: string;
  title: string;
  spaceKey: string;
  url: string;
  updated: string;
  /** 이미 work_guides 에 연결된 페이지인지 */
  linked: boolean;
  linkedGuideId?: string | null;
}

export interface ConfluenceDocSearchResult {
  status: string;
  detail: string;
  total: number;
  items: ConfluenceDocSearchItem[];
}

export interface ConfluenceDocImportRequest {
  pageIds: string[];
  dryRun?: boolean;
  onlyPageIds?: string[];
  parentGuideId?: string | null;
  category?: string;
  guideStatus?: string;
  inlineImages?: boolean;
}

export interface ConfluenceDocFieldChange {
  field: string;
  old?: string | null;
  new?: string | null;
}

export interface ConfluenceDocImportPreview {
  pageId: string;
  title: string;
  spaceKey: string;
  version?: number | null;
  action: 'create' | 'update' | 'unchanged' | 'error';
  detail: string;
  warnings: string[];
  changes: ConfluenceDocFieldChange[];
  /** update 인데 게시 안 한 PEP 수정본이 덮인다 — 기본 해제 */
  overwritesLocal?: boolean;
}

export interface ConfluenceDocImportResult {
  status: string;
  detail: string;
  dryRun: boolean;
  imported: number;
  updated: number;
  skipped: number;
  errors: string[];
  warnings: string[];
  items: ConfluenceDocImportPreview[];
}

export interface ConfluenceDocExportRequest {
  spaceKey?: string;
  parentPageId?: string;
  title?: string;
  /** Confluence 쪽이 앞서 있어도 덮어써 게시 — false 면 status `conflict` 로 돌아온다 */
  force?: boolean;
}

export interface ConfluenceDocExportResult {
  status: string;
  detail: string;
  action: string;
  pageId?: string | null;
  pageUrl?: string | null;
  version?: number | null;
  warnings: string[];
  /** status `conflict` — 앞서 있는 Confluence 버전 */
  remoteVersion?: number | null;
  remoteUpdatedAt?: string | null;
  remoteUpdatedBy?: string | null;
}

export interface ConfluenceDocPullResult {
  status: string;
  detail: string;
  guideId?: string | null;
  version?: number | null;
  warnings: string[];
}

/** 연결된 페이지의 지금 원격 버전 (`GET /confluence/docs/remote/{id}`) */
export interface ConfluenceDocRemoteInfo {
  status: string;
  detail: string;
  /** PEP 가 마지막으로 동기화한 버전 */
  baseVersion?: number | null;
  version?: number | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
  url?: string | null;
  remoteAhead: boolean;
  localModified: boolean;
}

export interface ConfluenceDocsSettings {
  spaceKey: string;
  parentPageId: string;
  defaultCategory: string;
  titlePrefix: string;
}

export interface GuideSearchItem {
  id: string;
  title: string;
  category?: string | null;
  status: string;
  author?: string | null;
  source: string;
  confluenceUrl?: string | null;
  updatedAt: string;
  /** 시맨틱 검색일 때만 존재 (0~1) */
  similarity?: number | null;
  snippet: string;
}

export interface GuideSearchResult {
  items: GuideSearchItem[];
  /** false = 시맨틱 미준비(Ollama/pgvector) — ILIKE 폴백 결과 */
  embeddingAvailable: boolean;
}

export interface ClusterLink {
  id: string;
  label: string;
  url: string;
  description?: string;
}

export interface ClusterLinkGroup {
  clusterId: string;
  clusterName: string;
  links: ClusterLink[];
}

export interface ClusterLinksPayload {
  commonLinks: ClusterLink[];
  /** 배열 순서 = 화면의 클러스터 그룹 순서(드래그 정렬이 이 순서로 저장된다). */
  clusterGroups: ClusterLinkGroup[];
  /**
   * 문서 버전(낙관적 잠금). GET 이 돌려준 값을 PUT 에 그대로 실어 보내면 그 사이 다른 관리자가 저장했을 때
   * 서버가 409 로 거절한다. 구버전 서버는 내려주지 않는다(없으면 생략해 보낸다).
   */
  version?: string | null;
}

// Ops Notes (업무 게시판)
export type OpsNoteColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';

export interface OpsNote {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  id: string;
  service: string;
  title: string;
  content?: string;
  backContent?: string;
  color: OpsNoteColor;
  author?: string;
  pinned: boolean;
  /** Confluence 문서 링크 */
  confluenceUrl?: string;
  /** DL(Data Lake 등) 참고 링크 */
  dlUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpsNoteCreate {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  service: string;
  title: string;
  content?: string;
  backContent?: string;
  color: OpsNoteColor;
  author?: string;
  pinned?: boolean;
  confluenceUrl?: string;
  dlUrl?: string;
}

/** 수정 payload — 비운 선택 필드는 `null` 로 보내야 서버(`exclude_unset`)가 컬럼을 비운다(D-144). */
export interface OpsNoteUpdate
  extends Partial<Omit<OpsNoteCreate, 'content' | 'backContent' | 'author' | 'confluenceUrl' | 'dlUrl'>> {
  content?: string | null;
  backContent?: string | null;
  author?: string | null;
  confluenceUrl?: string | null;
  dlUrl?: string | null;
}

export interface OpsNoteListResponse {
  data: OpsNote[];
  total: number;
}

// ── 사용자 VOC 게시판 ────────────────────────────────────────────────────────
export type VocCategory = '문의' | '개선' | '불만' | '제안';
export type VocStatus = '접수' | '검토중' | '완료';

export interface VocPost {
  id: string;
  title: string;
  content?: string;
  category: VocCategory;
  status: VocStatus;
  author?: string;
  createdBy?: string;
  adminReply?: string | null;
  adminReplyBy?: string | null;
  adminReplyAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VocCreate {
  title: string;
  content?: string;
  category: VocCategory;
}

export interface VocUpdate {
  title?: string;
  content?: string;
  category?: VocCategory;
}

export interface VocReply {
  adminReply?: string;
  status?: VocStatus;
}

export interface VocListResponse {
  data: VocPost[];
  total: number;
}

// 공지사항 — DevOps 홈 롤링 공지·`/notices`
export type NoticeKind = '안내' | '점검' | '장애';
export interface Notice {
  id: string;
  kind: NoticeKind;
  title: string;
  content?: string | null;
  target?: string | null;
  pinned: boolean;
  author?: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface NoticeInput {
  kind: NoticeKind;
  title: string;
  content?: string | null;
  target?: string | null;
  pinned: boolean;
}

// Mind Map
export interface MindMapNode {
  id: string;
  mindmapId: string;
  parentId?: string | null;
  label: string;
  note?: string | null;
  color?: string | null;
  x?: number;
  y?: number;
  collapsed: boolean;
  sortOrder: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extra?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface MindMap {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  id: string;
  title: string;
  description?: string | null;
  /** 관련 Confluence 문서 링크 (선택) */
  confluenceUrl?: string | null;
  nodes: MindMapNode[];
  createdAt: string;
  updatedAt: string;
}

export interface MindMapListItem {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  id: string;
  title: string;
  description?: string | null;
  confluenceUrl?: string | null;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MindMapCreate {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  title: string;
  description?: string;
  confluenceUrl?: string;
}

export interface MindMapUpdate {
  /** 멀티테넌시 3단계 — null/미지정 = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다. */
  tenantId?: string | null;
  /** 빈 제목은 서버가 422 로 거절한다. */
  title?: string;
  /** `null` = 값 해제, 미전송(undefined) = 기존 값 유지. */
  description?: string | null;
  /** `null` = 링크 제거, 미전송(undefined) = 기존 값 유지. */
  confluenceUrl?: string | null;
}

export interface MindMapNodeCreate {
  mindmapId: string;
  parentId?: string | null;
  label: string;
  note?: string;
  color?: string;
  x?: number;
  y?: number;
  collapsed?: boolean;
  sortOrder?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extra?: Record<string, any>;
}

// 기능별 접근 제어 — { "<라우트 경로>": { roles, users, enabled? } }
export interface FeatureAccessRule {
  roles: string[];
  users: string[];   // username 또는 display_name
  /** false 면 admin 외 전체 차단(roles/users 무관, 최우선). 미설정/true = 기본 열림. */
  enabled?: boolean;
}
export type FeatureAccessMap = Record<string, FeatureAccessRule>;

// 업무 관리 게시판 공통 설정 — 뷰(목록/달력/칸반/에픽뷰) 노출 여부 + 기본 뷰,
// 헤더 배지(전체/WIP/Done/지연) 노출 여부. 전 사용자 공통 적용, admin 만 수정 가능.
export type WorkItemBoardViewKey = 'epic' | 'table' | 'calendar' | 'kanban';
export type WorkItemBoardBadgeKey = 'total' | 'wip' | 'done' | 'overdue';
export interface WorkItemBoardSettings {
  viewVisibility: Record<WorkItemBoardViewKey, boolean>;
  defaultView: WorkItemBoardViewKey;
  badgeVisibility: Record<WorkItemBoardBadgeKey, boolean>;
}

// Assignee (담당자)
export interface Assignee {
  // 담당자 명부 필드 (users 테이블 자체가 명부다 — 로그인 계정과 분리된 저장소가 아니다).
  name: string;
  employeeId?: string;
  email?: string;
  ip?: string;
  seatLocation?: string;
  /** 담당 업무 — 예전 정/부 담당역할 두 칸을 하나로 합친 필드. */
  duty?: string;
  // 로그인 계정 필드 — admin 으로 조회할 때만 채워진다(비-admin 응답에는 없음).
  id?: string;
  username?: string;
  accountRole?: 'admin' | 'operator' | 'viewer';
  isActive?: boolean;
  hasLogin?: boolean;
  createdAt?: string;
  /** 연속 비밀번호 실패 횟수(등록 IP 에서 온 실패는 세지 않음). */
  failedLoginCount?: number;
  /** 잠긴 시각(ISO) — 없으면 잠기지 않음. */
  lockedAt?: string | null;
  /** 잠금을 일으킨 요청 IP. */
  lockedIp?: string | null;
}

/** 본인이 직접 수정할 수 있는 담당자 필드 (이름/사번은 admin 전용이라 제외). */
export type SelfAssigneePatch = Pick<Assignee, 'email' | 'ip' | 'seatLocation' | 'duty'>;

/** GET /ui-settings/assignees/me — 본인 행 + 필수 항목(이메일/IP/좌석) 등록 여부. */
export interface MyAssigneeResponse {
  data: Assignee;
  profileComplete: boolean;
  requiredFields: ('email' | 'ip' | 'seatLocation')[];
}

// Management Server
export interface ManagementServer {
  id: string;
  name: string;
  host: string;
  port: number;
  username?: string;
  serverType: string;  // jump_host / admin / monitoring / cicd / bastion
  description?: string;
  status: string;      // online / offline / unknown
  region?: string;
  tags?: string;
  osInfo?: string;
  lastChecked?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManagementServerCreate {
  name: string;
  host: string;
  port?: number;
  username?: string;
  serverType?: string;
  description?: string;
  region?: string;
  tags?: string;
  osInfo?: string;
}

export interface ManagementServerUpdate extends Partial<ManagementServerCreate> {}

export interface ManagementServerListResponse {
  data: ManagementServer[];
}

// ── Isilon NFS 모니터링 ──────────────────────────────────────────────────────
export interface IsilonServer {
  id: string;
  name: string;
  host: string;
  port: number;
  username?: string;
  description?: string;
  status?: string;        // online / offline / unknown
  isDefault: boolean;
  hasPassword: boolean;
  hasPrivateKey: boolean;
  lastChecked?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface IsilonServerCreate {
  name: string;
  host: string;
  port?: number;
  username?: string;
  description?: string;
  isDefault?: boolean;
  savedPassword?: string;
  savedPrivateKey?: string;
}

export interface IsilonServerUpdate extends Partial<IsilonServerCreate> {
  clearSavedPassword?: boolean;
  clearSavedPrivateKey?: boolean;
}

export type IsilonCommandSection =
  | 'exports' | 'nfs_settings' | 'quotas' | 'clients' | 'node_health' | 'custom';

export interface IsilonCommand {
  id: string;
  serverId?: string | null;   // null = 글로벌 기본
  key: string;
  label: string;
  section: IsilonCommandSection;
  command: string;
  parseMode: 'json' | 'text';
  timeoutSeconds: number;
  enabled: boolean;
  showOnOverview: boolean;
  sortOrder: number;
  isBuiltin: boolean;
}

export interface IsilonCommandCreate {
  serverId?: string | null;
  key: string;
  label: string;
  section?: IsilonCommandSection;
  command: string;
  parseMode?: 'json' | 'text';
  timeoutSeconds?: number;
  enabled?: boolean;
  showOnOverview?: boolean;
  sortOrder?: number;
}

export interface IsilonCommandUpdate {
  label?: string;
  section?: IsilonCommandSection;
  command?: string;
  parseMode?: 'json' | 'text';
  timeoutSeconds?: number;
  enabled?: boolean;
  showOnOverview?: boolean;
  sortOrder?: number;
}

export interface IsilonCommandResult {
  key: string;
  label: string;
  section: IsilonCommandSection;
  command: string;
  parseMode: 'json' | 'text';
  showOnOverview: boolean;
  ok: boolean;
  exitCode?: number | null;
  parsed?: unknown;
  raw?: string;
  error?: string | null;
  durationMs: number;
}

export interface IsilonK8sNfsPv {
  pv: string;
  server?: string | null;
  path: string;
  pvc?: string | null;
  phase?: string | null;
}

/** mc 클라이언트 패턴 — 등록된 isi 명령 중 선택한 것만 온디맨드 실행한 결과(캐시 미사용). */
export interface IsilonRunResponse {
  server?: { id: string; name: string; host: string };
  executedAt?: string;
  connectionOk?: boolean;
  connectionError?: string | null;
  results?: IsilonCommandResult[];
  /** 등록/활성화되지 않아 실행에서 제외된 요청 키 */
  skippedKeys?: string[];
  k8sNfsPvs?: IsilonK8sNfsPv[];
  /** K8s NFS PV 조회 오류(D-147, 백엔드 `k8s_nfs_pvs_error`). 성공이면 null. */
  k8sNfsPvsError?: string | null;
}

export interface IsilonTestResult {
  ok: boolean;
  status: string;
  detail: string;
  durationMs: number;
}

// Infrastructure Nodes (물리 서버 노드)
export type InfraNodeRole = 'master' | 'worker' | 'storage' | 'infra';

export interface InfraNode {
  id: string;
  clusterId: string;
  hostname: string;
  rackName?: string;
  ipAddress?: string;
  role: InfraNodeRole;
  cpuCores?: number;
  ramGb?: number;
  diskGb?: number;
  osInfo?: string;
  switchName?: string;
  notes?: string;
  autoSynced: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface InfraNodeCreate {
  clusterId: string;
  hostname: string;
  // null = 값 없음(수정 시 기존 값 지우기). undefined 는 JSON 에서 빠져 서버가 기존 값을 유지한다.
  rackName?: string | null;
  ipAddress?: string | null;
  role?: InfraNodeRole;
  cpuCores?: number | null;
  ramGb?: number | null;
  diskGb?: number | null;
  osInfo?: string | null;
  switchName?: string | null;
  notes?: string | null;
}

export interface InfraNodeUpdate extends Partial<Omit<InfraNodeCreate, 'clusterId'>> {
  version: number;
}

export interface InfraNodeListResponse {
  data: InfraNode[];
  total: number;
}

/** 노드 추가 검증(node_health) — 노드별 체크리스트 1건. (백엔드 details.nodes[i], camelCase) */
export interface NodeHealthEntry {
  node: string;
  ready: boolean;
  pressure: string[];
  taints: string[];
  allocatableOk: boolean;
  allocatable: { cpu?: string | null; memory?: string | null };
  networking: {
    cni: boolean;
    cniFamily: string | null;
    kubeProxy: boolean;
    present: string[];
    missing: string[];
  };
  ok: boolean;
}

/** 노드 추가 검증 결과 (per-node 검증 / sync 직후 자동검증 공용). */
export interface NodeVerifyResult {
  hostname: string;
  status: 'healthy' | 'warning' | 'critical' | 'pending' | 'error';
  message: string;
  ok: boolean;
  nodeId?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details: { nodes?: NodeHealthEntry[]; found?: boolean; scope?: string } & Record<string, any>;
  steps?: DeepCheckExecStep[];
  stepPlan?: DeepCheckStepPlanItem[];
  durationMs?: number;
}

export interface InfraSyncResult {
  success: boolean;
  created: number;
  updated: number;
  failed: number;
  retryCount: number;
  partialFailure: boolean;
  errors: string[];
  total: number;
  verifications?: NodeVerifyResult[];
  verifiedTruncated?: boolean;
}

export type TopologyTargetType = 'service' | 'pod';

export interface TopologyTraceRequest {
  clusterId: string;
  namespace: string;
  targetType: TopologyTargetType;
  targetName: string;
}

export interface TopologyTraceHop {
  entityType: string;
  entityId: string;
  name: string;
  interface?: string;
  latencyMs?: number;
  errorCount?: number;
}

export interface TopologyTraceResponse {
  clusterId: string;
  namespace: string;
  targetType: TopologyTargetType;
  targetName: string;
  hops: TopologyTraceHop[];
}

// ── Packet Flow v2 (정책 해석 + E-W 지원) ────────────────────────────────
export type PacketDirection = 'north-south' | 'east-west';
export type HopVerdict = 'allow' | 'deny' | 'warn' | 'info';

export interface HopPolicy {
  kind: string;             // "CiliumNetworkPolicy" | "CiliumClusterwideNetworkPolicy" | "NetworkPolicy"
  name: string;
  direction: 'ingress' | 'egress';
  summary: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  selectorLabels?: Record<string, any>;
}

export interface HopRef {
  kind: string;
  name: string;
  link?: string;
}

export interface TopologyTraceHopV2 {
  entityType: string;
  entityId: string;
  name: string;
  interface?: string | null;
  latencyMs?: number | null;
  errorCount?: number | null;
  verdict: HopVerdict;
  notes: string[];
  policies: HopPolicy[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  identity?: Record<string, any> | null;
  refs: HopRef[];
}

export interface PacketFlowRequestV2 {
  clusterId: string;
  direction: PacketDirection;
  source: string;
  destination: string;
  protocol?: 'tcp' | 'udp' | 'http' | 'https' | 'grpc';
  port?: number;
  path?: string;
}

export interface PacketFlowResponseV2 {
  clusterId: string;
  direction: PacketDirection;
  source: string;
  destination: string;
  protocol: string;
  port?: number | null;
  path: string;
  hops: TopologyTraceHopV2[];
}

// ── Hubble flows ────────────────────────────────────────────────────────
export interface HubbleFlowsRequest {
  clusterId: string;
  fromPod?: string;
  toPod?: string;
  fromNamespace?: string;
  toNamespace?: string;
  toService?: string;
  protocol?: string;
  verdict?: string;
  sinceSeconds?: number;
  limit?: number;
  hubbleNamespace?: string;
  hubbleService?: string;
  hubblePort?: number;
}

export interface HubbleFlow {
  time?: string | null;
  verdict?: string | null;
  dropReason?: string | null;
  source: { namespace?: string | null; podName?: string | null; identity?: number | null; labels?: string[]; ip?: string | null };
  destination: { namespace?: string | null; podName?: string | null; identity?: number | null; labels?: string[]; ip?: string | null };
  l4: { protocol?: string; sourcePort?: number; destinationPort?: number; flags?: Record<string, unknown> };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  l7?: Record<string, any> | null;
  trafficDirection: string;
  summary: string;
}

export interface HubbleFlowsResponse {
  clusterId: string;
  flows: HubbleFlow[];
  count: number;
  error?: string | null;
  executed?: string | null;
}

// ── etcd systemd 수집 ──────────────────────────────────────────────────
export interface EtcdSystemdCollectRequest {
  hosts: string[];
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  useSudo?: boolean;
  connectTimeout?: number;
  /** systemd unit 이름 (기본 etcd) — 백엔드가 systemctl show {unit} 에 사용 */
  unit?: string;
  envFiles?: string[];
  parallelism?: number;
  chunkSize?: number;
  chunkPauseMs?: number;
}

export interface EtcdSystemdPerHost {
  host: string;
  status: string;
  version?: string | null;
  activeState?: string | null;
  mainPid?: number | null;
  fragmentPath?: string | null;
  execStart?: string | null;
  endpointHealth?: string | null;
  error?: string | null;
  raw?: Record<string, string> | null;
  /** 실행-로그 규칙 — per-host 원본 stdout/stderr/exit code (axios 인터셉터가 camelCase 로 변환해 도착) */
  rawStdout?: string | null;
  rawStderr?: string | null;
  exitCode?: number | null;
}

export interface EtcdSystemdCollectResponse {
  clusterId: string;
  stored: boolean;
  changed: number;
  hosts: EtcdSystemdPerHost[];
  componentKey?: string;
  errors: string[];
}

// ── kubeadm 인증서 만료 수집 (Ops Checks cert_expiry 의 snapshot 경로용) ────────
export interface KubeadmCertsCollectRequest {
  hosts: string[];
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  useSudo?: boolean;
  connectTimeout?: number;
}

export interface KubeadmCertsPerHost {
  host: string;
  stored?: boolean;
  error?: string | null;
  /** 실행-로그 규칙 — per-host 원본 stdout/stderr/exit code (axios 인터셉터가 camelCase 로 변환해 도착) */
  rawStdout?: string | null;
  rawStderr?: string | null;
  exitCode?: number | null;
}

export interface KubeadmCertsCollectResponse {
  clusterId: string;
  changed: number;
  hosts: KubeadmCertsPerHost[];
  errors: string[];
}

// ── kernel params / etcdctl config 수집 ─────────────────────────────
export interface KernelParamsCollectRequest {
  hosts: string[];
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  useSudo?: boolean;
  connectTimeout?: number;
  params?: string[];
  defaultPrefixes?: string[];
  parallelism?: number;
  chunkSize?: number;
  chunkPauseMs?: number;
}

export interface KernelParamsPerHost {
  host: string;
  status: string;
  paramCount?: number;
  stored?: boolean;
  error?: string | null;
  /** 실행-로그 규칙 — per-host 원본 stdout/stderr/exit code (axios 인터셉터가 camelCase 로 변환해 도착) */
  rawStdout?: string | null;
  rawStderr?: string | null;
  exitCode?: number | null;
}

export interface KernelParamsCollectResponse {
  clusterId: string;
  changed: number;
  hosts: KernelParamsPerHost[];
  errors: string[];
}

// ── NIC 수집 (SSH, 서비스 구성 ▸ NIC 현재 값) ──────────────────────────────

export interface NicCollectRequest {
  hosts: string[];
  /** host(IP) → 쿠버네티스 노드 이름. NIC 상태·스냅샷은 노드 이름으로 저장된다. */
  hostNames?: Record<string, string>;
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  useSudo?: boolean;
  connectTimeout?: number;
  parallelism?: number;
  chunkSize?: number;
  chunkPauseMs?: number;
}

export interface NicCollectPerHost {
  host: string;
  node?: string;
  status: string;
  interfaceCount?: number;
  warnings?: string[];
  stored?: boolean;
  error?: string;
  rawStdout?: string;
  rawStderr?: string;
  exitCode?: number | null;
}

export interface NicCollectResponse {
  clusterId: string;
  changed: number;
  hosts: NicCollectPerHost[];
  errors: string[];
}

// ── kubelet config 수집 (SSH) ────────────────────────────────────────────

export interface KubeletConfigCollectRequest {
  hosts: string[];
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  useSudo?: boolean;
  connectTimeout?: number;
  fallbackPaths?: string[];
  maxContentBytes?: number;
  parallelism?: number;
  chunkSize?: number;
  chunkPauseMs?: number;
}

export interface KubeletConfigPerHost {
  host: string;
  status: string;
  configFile?: string | null;
  configContent?: string | null;
  psCmdline?: string | null;
  kubeconfig?: string | null;
  containerRuntimeEndpoint?: string | null;
  nodeIp?: string | null;
  cgroupDriver?: string | null;
  /** 각 필드의 출처 (`ps -ef:--config`, `fallback path probe`, `file:/path`) */
  sources?: Record<string, string> | null;
  stored?: boolean;
  error?: string | null;
  /** 실행-로그 규칙 — per-host 원본 stdout/stderr/exit code (axios 인터셉터가 camelCase 로 변환해 도착) */
  rawStdout?: string | null;
  rawStderr?: string | null;
  exitCode?: number | null;
}

export interface KubeletConfigCollectResponse {
  clusterId: string;
  changed: number;
  hosts: KubeletConfigPerHost[];
  componentKey: string;
  errors: string[];
}

// ── 노드 NIC 수집 (bond0/bond1 + public/private IP) ────────────────────
export interface NodeNicsCollectRequest {
  hosts: string[];
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  useSudo?: boolean;
  connectTimeout?: number;
  skipIfacePatterns?: string[];
  parallelism?: number;
  chunkSize?: number;
  chunkPauseMs?: number;
}

export interface NicAddrInfo {
  ip: string;
  prefixlen?: number | null;
  scope?: string | null;
}

export interface NicInterface {
  name: string;
  mac?: string | null;
  mtu?: number | null;
  operstate?: string | null;
  addrs: NicAddrInfo[];
  linkKind?: string | null;
}

export interface NicAllIp {
  iface: string;
  ip: string;
  prefix?: number | null;
  mac?: string | null;
  mtu?: number | null;
  operstate?: string | null;
  scope: 'public' | 'private' | 'linklocal' | 'unknown';
}

export interface NodeNicsPerHost {
  host: string;
  status: string;
  interfaces?: NicInterface[];
  allIps?: NicAllIp[];
  error?: string | null;
  // 진단·실행 로그용 — 백엔드는 snake_case(raw_stdout)로 보내지만 axios 응답 인터셉터가
  // 모든 키를 camelCase 로 바꾸므로 여기 키도 camelCase 여야 실제 값이 잡힌다.
  // (이전 snake_case 선언은 런타임에 항상 undefined 였던 버그)
  rawStdout?: string | null;
  rawStderr?: string | null;
  exitCode?: number | null;
}

export interface NodeNicsCollectResponse {
  clusterId: string;
  changed: number;
  hosts: NodeNicsPerHost[];
  errors: string[];
}

// ── 주요 명령어 / 파라미터 모음 (지식 허브 작업 기준) ───────────────────────
export type CommandImportance = 'info' | 'low' | 'medium' | 'high' | 'critical';

export interface CommandEntry {
  id: string;
  category?: string | null;
  command: string;
  description?: string | null;
  caution?: string | null;
  importance: CommandImportance;
  examples?: string | null;
  tags?: string | null;
  pinned: boolean;
  sortOrder: number;
  author?: string | null;
  /** 관련 Confluence 문서 링크 (선택) */
  confluenceUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommandEntryCreate {
  category?: string;
  command: string;
  description?: string;
  caution?: string;
  importance?: CommandImportance;
  examples?: string;
  tags?: string;
  pinned?: boolean;
  sortOrder?: number;
  author?: string;
  confluenceUrl?: string;
}

/** 수정 payload — 비운 선택 필드는 `null` 로 보내야 서버(`exclude_unset`)가 컬럼을 비운다(D-144). */
export interface CommandEntryUpdate {
  category?: string | null;
  command?: string;
  description?: string | null;
  caution?: string | null;
  importance?: CommandImportance;
  examples?: string | null;
  tags?: string | null;
  pinned?: boolean;
  sortOrder?: number;
  author?: string | null;
  confluenceUrl?: string | null;
}

// ── 노드 일괄 실행(bulk-exec) 재사용 — 사용자별 저장 스크립트 ──────────────
export type ScriptLanguage = 'bash' | 'python';

export interface SavedScript {
  id: string;
  name: string;
  language: ScriptLanguage;
  content: string;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedScriptCreate {
  name: string;
  language: ScriptLanguage;
  content: string;
  description?: string;
}

export interface SavedScriptUpdate {
  name?: string;
  language?: ScriptLanguage;
  content?: string;
  /** null = 설명 비우기(D-162). 키 생략 = 유지. */
  description?: string | null;
}

// ── 스크립트 라이브러리 — DB 저장·버전관리되는 실행 스크립트 (Phase 1) ─────────
// 설계: docs/02-design/features/batch-jobs-execution-redesign.design.md
export type ScriptKind = 'python' | 'ansible_playbook' | 'shell';

export interface ExecutableScriptVersion {
  id: string;
  scriptId: string;
  version: number;
  content: string;
  inventoryContent?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  paramSchema?: Record<string, any>[] | null;
  changelog?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface ExecutableScript {
  id: string;
  name: string;
  description?: string | null;
  kind: ScriptKind;
  tags?: string[] | null;
  isSystem: boolean;
  currentVersionId?: string | null;
  currentVersion?: ExecutableScriptVersion | null;
  usedByCount: number;
  /** 참조 배치잡 목록(D-146) — 저장·롤백 확인 문구와 "어디서 쓰이나" 표. 구버전 백엔드는 없을 수 있다. */
  usedBy?: ScriptUsageRef[];
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutableScriptCreate {
  name: string;
  description?: string;
  kind: ScriptKind;
  tags?: string[];
  content: string;
  inventoryContent?: string;
  changelog?: string;
}

export interface ExecutableScriptUpdate {
  name?: string;
  /** null = 설명 비우기(D-144). 생략하면 기존 값 유지. */
  description?: string | null;
  tags?: string[];
}

/** 스크립트를 참조하는 배치잡 1건(D-146). `pinned=false` 면 "항상 최신" — 저장·롤백이 다음 실행부터 반영된다. */
export interface ScriptUsageRef {
  jobId: string;
  name: string;
  clusterId: string;
  clusterName?: string | null;
  pinned: boolean;
  pinnedVersion?: number | null;
  enabled: boolean;
  cron?: string | null;
}

export interface ExecutableScriptVersionCreate {
  content: string;
  inventoryContent?: string;
  changelog?: string;
}

export interface ScriptTestRunTarget {
  kind: 'ssh' | 'cluster';
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  clusterId?: string;
}

export interface ScriptTestRunRequest {
  content: string;
  inventoryContent?: string;
  target: ScriptTestRunTarget;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: Record<string, any>;
}

// DeepCheckExecStep 과 동일 shape — ExecutionStepsTimeline(components/daily-check/) 재사용.
export interface ScriptExecutionStep {
  id: string;
  label: string;
  status: 'running' | 'success' | 'failed' | 'skipped';
  detail?: string;
  startedMs?: number;
  durationMs?: number;
}

// BatchJobCommandTrace 와 동일 shape — CommandTraceList(components/common/) 재사용.
export interface ScriptExecutedCommand {
  kind: string;
  command: string;
  exitCode?: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
}

export interface ScriptTestRunResponse {
  status: string;
  steps: ScriptExecutionStep[];
  commands: ScriptExecutedCommand[];
  stdout: string;
  stderr: string;
  exitCode?: number | null;
  durationMs: number;
  error?: string | null;
}

// ── 노드 서버스펙 관리 대장 ────────────────────────────────────────────
export type NodeSpecStatus = 'active' | 'spare' | 'maintenance' | 'decommission';

export interface NodeServerSpec {
  id: string;
  clusterId?: string | null;
  clusterName?: string | null;
  hostname: string;
  nodeName?: string | null;
  role?: string | null;
  status: NodeSpecStatus | string;
  // 네트워크
  internalIp?: string | null;
  externalIp?: string | null;
  bmcIp?: string | null;
  bond0Ip?: string | null;
  bond0Mac?: string | null;
  bond0Speed?: string | null;
  bond1Ip?: string | null;
  bond1Mac?: string | null;
  bond1Speed?: string | null;
  // 하드웨어
  vendor?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  cpuModel?: string | null;
  cpuSockets?: number | null;
  cpuCores?: number | null;
  cpuThreads?: number | null;
  memoryGb?: number | null;
  memoryModules?: string | null;
  diskTotalGb?: number | null;
  nonOsDiskGb?: number | null;
  diskType?: string | null;
  diskCount?: number | null;
  raidConfig?: string | null;
  gpuModel?: string | null;
  gpuCount?: number | null;
  isSsd?: boolean | null;
  isVm?: boolean | null;
  // 위치
  datacenter?: string | null;
  room?: string | null;
  rack?: string | null;
  rackUnit?: string | null;
  // 소프트웨어
  osImage?: string | null;
  kernelVersion?: string | null;
  kubeletVersion?: string | null;
  containerRuntime?: string | null;
  // 자산/계약
  assetTag?: string | null;
  purchaseDate?: string | null;
  warrantyEnd?: string | null;
  owner?: string | null;
  currentUsage?: string | null;
  purchasePurpose?: string | null;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
}

// CSV 업로드 — 한 행 (hostname 만 필수, 나머지는 optional)
export type NodeSpecCsvRow = Partial<Omit<NodeServerSpec, 'id' | 'createdAt' | 'updatedAt' | 'clusterName'>> & {
  hostname: string;
};

export interface NodeSpecCsvUploadRequest {
  rows: NodeSpecCsvRow[];
  dryRun?: boolean;
  matchClusterScope?: boolean;
  ignoreEmptyOnUpdate?: boolean;
}

export interface NodeSpecCsvDiff {
  rowIndex: number;
  hostname: string;
  action: 'insert' | 'update' | 'skip' | 'error';
  existingId?: string | null;
  changes: Record<string, { old: unknown; new: unknown }>;
  error?: string | null;
}

export interface NodeSpecCsvPreviewResponse {
  dryRun: boolean;
  insertCount: number;
  updateCount: number;
  skipCount: number;
  errorCount: number;
  diffs: NodeSpecCsvDiff[];
}

export interface NodeSpecCsvApplyResponse {
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
  items: NodeServerSpec[];
}

export type NodeServerSpecCreate = Omit<NodeServerSpec, 'id' | 'createdAt' | 'updatedAt' | 'clusterName'>;
export type NodeServerSpecUpdate = Partial<NodeServerSpecCreate>;

export interface NodeServerSpecListResponse {
  data: NodeServerSpec[];
  total: number;
}

export interface NodeSpecImportRequest {
  upsert?: boolean;
  overwriteUserFields?: boolean;
}

export interface NodeSpecImportResult {
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
  items: NodeServerSpec[];
}

export interface NodeSpecHostFactsCollectRequest {
  hosts: string[];
  username?: string;
  password?: string;
  privateKey?: string;
  port?: number;
  useSudo?: boolean;
  connectTimeout?: number;
  execTimeout?: number;
  parallelism?: number;
  chunkSize?: number;
  chunkPauseMs?: number;
  upsert?: boolean;
}

export interface NodeSpecHostFactsItem {
  host: string;
  status: string;
  message?: string | null;
  specId?: string | null;
  hostname?: string | null;
  bond0Ip?: string | null;
  bond1Ip?: string | null;
  diskCount?: number | null;
  diskTotalGb?: number | null;
  nonOsDiskGb?: number | null;
  diskType?: string | null;
  isSsd?: boolean | null;
  isVm?: boolean | null;
}

export interface NodeSpecHostFactsCollectResponse {
  clusterId: string;
  updated: number;
  inserted: number;
  skipped: number;
  errors: string[];
  items: NodeSpecHostFactsItem[];
}

// ── tcpdump ────────────────────────────────────────────────────────────
export interface TcpdumpCaptureRequest {
  clusterId?: string;
  host: string;
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  interface: string;
  bpfFilter?: string;
  durationSec?: number;
  packetCount?: number;
  useSudo?: boolean;
  connectTimeout?: number;
}

export interface TcpdumpPacketRow {
  timestamp: string;
  src?: string | null;
  dst?: string | null;
  proto?: string | null;
  flags?: string | null;
  length?: number | null;
  summary: string;
}

export interface TcpdumpCaptureResponse {
  host: string;
  status: string;
  executed: string;
  exitCode?: number | null;
  durationMs: number;
  packets: TcpdumpPacketRow[];
  stderr: string;
  raw: string;
  error?: string | null;
}

export interface TcpdumpInterfacesRequest {
  host: string;
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  connectTimeout?: number;
}

export interface TcpdumpInterfacesResponse {
  host: string;
  interfaces: string[];
}

// Ontology Graph
export type OntologyEntityType =
  | 'node' | 'hardware' | 'os' | 'kernel_param' | 'network'
  | 'k8s_component' | 'cilium_component' | 'workload' | 'service' | 'config_item';

export interface OntologyEntity {
  id: string;
  clusterId: string;
  entityType: OntologyEntityType;
  name: string;
  externalId?: string;
  version?: string;
  properties: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface OntologyRelationship {
  id: string;
  clusterId: string;
  sourceEntityId: string;
  relationType: string;
  targetEntityId: string;
  weight: number;
  relationMetadata: Record<string, unknown>;
  createdAt: string;
}

export interface OntologyEntityCreate {
  clusterId: string;
  entityType: OntologyEntityType;
  name: string;
  externalId?: string;
  version?: string;
  properties?: Record<string, unknown>;
}

export interface OntologyRelationshipCreate {
  clusterId: string;
  sourceEntityId: string;
  relationType: string;
  targetEntityId: string;
  weight?: number;
  relationMetadata?: Record<string, unknown>;
}

export interface OntologyGraph {
  clusterId: string;
  entities: OntologyEntity[];
  relationships: OntologyRelationship[];
}

export interface ImpactPath {
  path: string[];
  pathNames: string[];
  pathRelations: string[];
  score: number;
}

export interface OntologyImpactRequest {
  clusterId: string;
  configEntityId: string;
  category: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  description?: string;
  evidence?: Record<string, unknown>;
  maxDepth?: number;
}

export interface OntologyImpactResponse {
  eventId: string;
  blastRadiusScore: number;
  impactedEntities: OntologyEntity[];
  impactPaths: ImpactPath[];
}

// Incident Analysis
export interface KubeEvent {
  reason: string;
  message: string;
  count: number;
  firstTime: string;
  lastTime: string;
  type?: string;
}

export interface IncidentAnalysisRequest {
  /** 분석 대상 클러스터 — 접근 권한·테넌트 LLM 라우팅·감사 기준(D-114). */
  clusterId?: string;
  podName: string;
  namespace: string;
  timestamp: string;
  events: KubeEvent[];
  currentLogs: string;
  previousLogs?: string;
  describeOutput: string;
  relatedWorkload?: {
    kind: string;
    name: string;
    status: string;
  };
  argocdStatus?: {
    app: string;
    syncStatus: string;
    lastSyncAt: string;
  };
}

export interface IncidentAnalysisResult {
  severity: 'critical' | 'warning' | 'info';
  rootCause: string;
  suggestedActions: string[];
  relatedRunbooks: string[];
  /** 0~1 (서버가 clamp). */
  confidence: number;
  /** 'claude' | 'rule_based' | 'local_llm:<profile>:<model>' — 접두사로 판정한다. */
  analyzedBy: string;
  analyzedAt: string;
  /** 분석기 실패·응답 파싱 실패로 만든 대체 결과 — 성공 결과처럼 보이면 안 된다(D-115). */
  degraded?: boolean;
  degradedReason?: string | null;
  /** RAG 근거 — 본문 [n] 인용의 출처. */
  citations?: RagCitation[];
}

export interface IncidentAnalysisResponse {
  status: 'ok' | 'error';
  result?: IncidentAnalysisResult;
  error?: string;
}

export interface AnalyzerHealthResponse {
  backend: string;
  available: boolean;
}

// Cluster → Namespace → Pod 드릴다운 (장애 분석용)
export interface AnalyzeNamespaceItem {
  name: string;
  podCount?: number | null;
  hasUnhealthy: boolean;
}

// ── Service Topology ────────────────────────────────────────────────────────
export interface TopoNodeMetricAxis {
  usage?: number | null;
  request?: number | null;
  limit?: number | null;
}
export interface TopoNodeMetrics {
  cpu: TopoNodeMetricAxis;
  mem: TopoNodeMetricAxis;
}
export interface TopoNode {
  id: string;
  kind: string;
  name: string;
  namespace: string;
  status: string;        // healthy | warning | critical
  podCount: number;
  readyCount: number;
  restartCount: number;
  ghost: boolean;
  ageSeconds?: number | null;
  detail?: string | null;
  nodeType?: string | null;  // external 노드용 (database|api|queue|other)
  externalId?: string | null;  // external 노드의 DB id (삭제용)
  metrics: TopoNodeMetrics;
}
export type TopoEdgeType =
  | 'owns' | 'routes' | 'exposes' | 'uses_config' | 'uses_secret'
  | 'mounts_pvc' | 'manual' | 'traffic';
export interface TopoEdge {
  id: string;
  source: string;
  target: string;
  type: TopoEdgeType | string;
  label: string;
  detail: string;
  manualId?: string | null;
}
export interface TopologyGraphResponse {
  clusterId: string;
  namespace: string;
  nodes: TopoNode[];
  edges: TopoEdge[];
  metricsStatus: string;  // ok | offline | unknown
  truncated: boolean;
  warnings: string[];
  generatedAt: string;
}
/** 전 네임스페이스 클러스터 토폴로지(요약/상세) + 백그라운드 진행 메타. */
export interface ClusterTopologyResponse extends AllocSnapshotMeta {
  clusterId: string;
  mode: 'summary' | 'detail';
  nodes: TopoNode[];          // 요약은 kind="Namespace"
  edges: TopoEdge[];
  metricsStatus: string;
  truncated: boolean;
  summaryRecommended: boolean;
  namespaceCount: number;
  warnings: string[];
  generatedAt: string;
}
export interface TopologyTrafficEdge {
  source: string;
  target: string;
  flowCount: number;
  droppedCount: number;
  protocols: string[];
  ports: number[];
}
export interface TopologyTrafficResponse {
  clusterId: string;
  namespace: string;
  status: 'ok' | 'unavailable' | 'error';
  source?: string | null;   // hubble | conntrack
  reason?: string | null;
  edges: TopologyTrafficEdge[];
  generatedAt: string;
}
export interface ServiceTopologyLink {
  id: string;
  clusterId: string;
  namespace: string;
  sourceKind: string;
  sourceName: string;
  targetKind: string;
  targetName: string;
  linkType: string;   // depends_on | calls | reads | writes | custom
  label?: string | null;
  note?: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface ServiceTopologyExternalNode {
  id: string;
  clusterId: string;
  namespace: string;
  name: string;
  nodeType: string;   // database | api | queue | other
  note?: string | null;
  createdAt: string;
}

// ── Service Architecture Docs (서비스 모듈별 아키텍처/플로우 문서) ───────────
export type ArchViewType = 'architecture' | 'flow';

export interface ArchGraphNode {
  id: string;
  kind: string;
  name: string;
  namespace?: string | null;
  status: string;              // healthy | warning | critical
  detail?: string | null;
  stale: boolean;              // 클러스터에서 사라진 노드 (ghost 렌더)
  staleSince?: string | null;
}
export interface ArchGraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;                // routes | exposes | owns | mounts_pvc ...
  label: string;
}
export interface ArchGraph {
  nodes: ArchGraphNode[];
  edges: ArchGraphEdge[];
  warnings: string[];
  truncated: boolean;
}
export interface ArchTrafficEdge {
  source: string;
  target: string;
  flowCount: number;
  droppedCount: number;
  protocols: string[];
  ports: number[];
}
export interface ArchManualNode {
  id: string;
  nodeId: string;              // "manual:{uuid}" — 그래프 identity
  label: string;
  kind: string;                // external | database | queue | api | user | custom
  description?: string | null;
  style?: Record<string, unknown> | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface ArchManualEdge {
  id: string;
  sourceId: string;
  targetId: string;
  edgeType: string;            // flow | depends | calls | custom
  label?: string | null;
  description?: string | null;
  view: ArchViewType | 'both';
  sortOrder: number;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface ArchLlmComponent {
  nodeId: string;
  role: string;
}
export interface ArchLlmFlowStep {
  order: number;
  source: string;
  target: string;
  description: string;
}
export interface ArchLlmContent {
  summary: string;
  components: ArchLlmComponent[];
  flowSteps: ArchLlmFlowStep[];
  model?: string;
  generatedAt?: string;
  rawFallback?: boolean;
}
export interface ArchDrift {
  added?: string[];
  removed?: string[];
  changed?: string[];
  detectedAt?: string;
}
export interface ArchDoc {
  /** 문서가 아직 없으면(조회만 한 모듈 — 서버는 행을 만들지 않고 빈 문서를 돌려준다) null. */
  id: string | null;
  /** false = 빈 문서(아직 동기화 전). 구버전 서버는 보내지 않는다. */
  hasDoc?: boolean;
  serviceId: string;
  clusterId: string;
  namespace: string;
  autoGraph?: ArchGraph | null;
  trafficEdges: ArchTrafficEdge[];
  llmContent?: ArchLlmContent | null;
  // 뷰별 노드 배치 — node_id 키는 대문자/구분자를 포함하지만 언더스코어가 없어
  // axios 키 변환(snake→camel)의 영향을 받지 않는다.
  layout: Partial<Record<ArchViewType, Record<string, { x: number; y: number }>>>;
  annotations: Record<string, string>;   // node_id → 메모 ("__doc__" = 문서 메모)
  summaryOverride?: string | null;
  sourceHash?: string | null;
  drift?: ArchDrift | null;
  lastSyncedAt?: string | null;
  lastSyncStatus: 'pending' | 'ok' | 'partial' | 'failed';
  syncError?: string | null;
  autoSyncEnabled: boolean;
  /**
   * none(미생성) · pending(생성 중 — 10분 넘게 멈추면 서버가 error 로 복구) · ok ·
   * offline(LLM 미연결) · error(LLM 호출 실패 — 사유는 `llmError`) · failed(다이어그램 노드가 없어 생성 불가).
   */
  llmStatus: 'none' | 'pending' | 'ok' | 'offline' | 'error' | 'failed';
  /** LLM 실패 사유(타임아웃·429·프로필 오류·테넌트 라우팅 거부 등). 구버전 서버는 보내지 않는다. */
  llmError?: string | null;
  manualNodes: ArchManualNode[];
  manualEdges: ArchManualEdge[];
  updatedAt: string | null;
}
export interface ArchDocSummary {
  serviceId: string;
  serviceName: string;
  serviceType: string;
  clusterId: string;
  namespace?: string | null;
  hasDoc: boolean;
  lastSyncedAt?: string | null;
  lastSyncStatus: string;
  llmStatus: string;
  autoSyncEnabled: boolean;
  driftCounts?: Record<string, number> | null;
}
export interface ArchDocSchedule {
  enabled: boolean;
  cron: string;
  lastRunAt?: string | null;
}

export interface AnalyzeNamespacesResponse {
  clusterId: string;
  clusterName: string;
  namespaces: AnalyzeNamespaceItem[];
}

export interface AnalyzePodItem {
  name: string;
  namespace: string;
  phase: string;
  ready: string;
  restartCount: number;
  node?: string | null;
  ageSeconds?: number | null;
  hasIssue: boolean;
  issueReason?: string | null;
}

export interface AnalyzePodsResponse {
  clusterId: string;
  clusterName: string;
  namespace: string;
  pods: AnalyzePodItem[];
}

export interface AnalyzeIncidentContext {
  clusterId: string;
  clusterName: string;
  podName: string;
  namespace: string;
  timestamp: string;
  events: KubeEvent[];
  currentLogs: string;
  previousLogs?: string | null;
  describeOutput: string;
  /** 서버가 실제로 로그를 읽은 컨테이너(쿼리 미지정 시 서버 추천, D-115). */
  container?: string | null;
}

// Trend Digest
export type TrendCategory = 'k8s' | 'cilium' | 'linux' | 'cncf' | string;
export type TrendItemType = 'release' | 'blog' | 'news';

export interface TrendSource {
  id: string;
  name: string;
  sourceType: 'github_release' | 'rss';
  url: string;
  category: TrendCategory;
  enabled: boolean;
  /** RSS 항목의 종류(기본 `blog`). 구 서버 응답에는 없다. */
  itemType?: TrendItemType | null;
  /** `error` 면 `lastMessage` 가 실패 사유다. */
  lastStatus?: 'ok' | 'error' | 'empty' | null;
  lastMessage?: string | null;
  lastItemCount?: number;
  lastCollectedAt?: string | null;
}

export interface TrendSourceCreate {
  name: string;
  sourceType: 'github_release' | 'rss';
  url: string;
  category: string;
  itemType?: TrendItemType;
  enabled?: boolean;
}

/** 항목 요약 상태 — 실패면 `summaryKo` 는 비고 `summaryError` 에 사유가 있다(다음 수집 때 재시도). */
export type TrendSummaryStatus = 'ok' | 'failed' | 'pending';

export interface TrendItem {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  summaryKo?: string | null;
  /** 구 서버 응답에는 없다 — 그때는 `summaryKo` 유무로 판단한다. */
  summaryStatus?: TrendSummaryStatus | null;
  summaryError?: string | null;
  version?: string;
  itemType: TrendItemType;
  sourceName: string;
  category: TrendCategory;
}

export interface TrendDigest {
  id: string;
  digestDate: string;
  overallSummaryKo?: string | null;
  itemCount: number;
  /** `partial` = 일부 소스 수집 또는 항목 요약이 실패했다. */
  status: 'pending' | 'collecting' | 'summarizing' | 'done' | 'partial' | 'failed';
  errorMessage?: string | null;
}

/** `GET /trends/settings` — 토큰 값은 돌려주지 않고 설정 여부만 준다. */
export interface TrendSettings {
  githubApiUrl: string;
  allowedHosts: string[];
  tokenSet: boolean;
}

/** `PUT /trends/settings`(admin). `githubToken` 은 쓰기 전용 — 생략하면 기존 토큰 유지. */
export interface TrendSettingsUpdate {
  githubApiUrl: string;
  allowedHosts: string[];
  githubToken?: string;
}

export interface MindMapNodeUpdate {
  label?: string;
  /** `null` = 메모 해제, 미전송(undefined) = 기존 값 유지. */
  note?: string | null;
  /** `null` = 기본 색으로 되돌림, 미전송(undefined) = 기존 값 유지. */
  color?: string | null;
  x?: number;
  y?: number;
  collapsed?: boolean;
  sortOrder?: number;
  /** 같은 맵의 노드가 아니거나 자기 자신·자손이면 서버가 422 로 거절한다. */
  parentId?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extra?: Record<string, any>;
}

// ─── Deep Check / Super Pod / 알림 ─────────────────────────────────────

export type DeepCheckType =
  | 'cert_expiry'
  | 'etcd_defrag'
  | 'cni_flow'
  | 'pvc_health'
  | 'image_pull'
  | 'audit_rbac'
  | string;

export interface DeepCheckFieldSpec {
  name: string;
  type: 'int' | 'float' | 'string' | 'boolean' | 'list' | string;
  label: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  default: any;
  help?: string | null;
}

export interface DeepCheckTypeSchema {
  checkType: DeepCheckType;
  displayName: string;
  description: string;
  category?: string;
  /** 실행 기술 (k8s_api | kubectl | http | promql | snapshot | ssh_bash | 자유 문자열) */
  execTech?: string | null;
  thresholdFields: DeepCheckFieldSpec[];
  paramFields: DeepCheckFieldSpec[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  defaultThresholds: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  defaultParams: Record<string, any>;
  /** false = admin 이 인스턴스를 직접 만드는 커스텀(템플릿형) 타입 */
  seedDefault?: boolean;
}

export interface DeepCheckDefinition {
  id: string;
  clusterId?: string | null;
  checkType: DeepCheckType;
  name: string;
  description?: string | null;
  enabled: boolean;
  /** opt-in — true 면 이 정의의 최신 결과가 클러스터 종합 상태 집계에 들어간다. 기본 false. */
  affectsClusterStatus: boolean;
  scheduleCron?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  thresholds?: Record<string, any> | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: Record<string, any> | null;
  sortOrder: number;
  lastRunAt?: string | null;
  createdAt: string;
  updatedAt: string;
  // with_status=true 조회 시에만 채워지는 최근 실행 요약
  lastStatus?: Status | null;
  lastCheckedAt?: string | null;
  lastMessage?: string | null;
  lastDurationMs?: number | null;
}

export type DeepCheckDefinitionInput = Omit<
  DeepCheckDefinition,
  | 'id' | 'createdAt' | 'updatedAt' | 'lastRunAt'
  | 'lastStatus' | 'lastCheckedAt' | 'lastMessage' | 'lastDurationMs'
>;

export interface DeepCheckDefinitionResults {
  total: number;
  results: DeepCheckResult[];
}

export interface DeepCheckPreviewInput {
  checkType: DeepCheckType;
  clusterId?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  thresholds?: Record<string, any> | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: Record<string, any> | null;
}

export interface DeepCheckResult {
  id: string;
  clusterId: string;
  dailyCheckLogId?: string | null;
  definitionId?: string | null;
  checkType: DeepCheckType;
  status: Status;
  message?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details?: Record<string, any> | null;
  durationMs: number;
  checkedAt: string;
}

// Deep check 실행 단계(로그 + 2D 애니메이션)
export interface DeepCheckExecStep {
  id: string;
  label: string;
  status: 'running' | 'success' | 'failed' | 'skipped';
  detail?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  metrics?: Record<string, any>;
  startedMs?: number;
  durationMs?: number;
}
export interface DeepCheckStepPlanItem { id: string; label: string }

export interface DeepCheckTestResult {
  definitionId?: string;
  checkType: DeepCheckType;
  status: Status;
  message: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details?: Record<string, any> | null;
  durationMs: number;
  persistedResultId?: string;
  steps?: DeepCheckExecStep[];
  stepPlan?: DeepCheckStepPlanItem[];
}

export interface DiffSummary {
  available: boolean;
  previousLogId?: string;
  previousCheckedAt?: string | null;
  errorsAdded?: string[];
  errorsRemoved?: string[];
  warningsAdded?: string[];
  warningsRemoved?: string[];
  statusChanged?: boolean;
  previousStatus?: string | null;
  currentStatus?: string | null;
  readyNodesDelta?: number;
}

export interface TrendPoint {
  checkedAt: string | null;
  status: string;
  errors: number;
  warnings: number;
  readyNodes: number;
  totalNodes: number;
}

export interface TrendSummary {
  days: number;
  available: boolean;
  totals?: Record<string, number>;
  points: TrendPoint[];
}

export interface DailyCheckTrend {
  clusterId: string;
  days: number;
  points: Array<{
    id: string;
    checkedAt: string | null;
    overallStatus: string;
    scheduleType?: string | null;
    readyNodes: number;
    totalNodes: number;
    errors: number;
    warnings: number;
  }>;
  totals: Record<string, number>;
}

export interface DeepCheckReview {
  dailyCheckLogId: string;
  clusterId: string;
  overallStatus: Status;
  aiSummary?: string | null;
  aiRemediation?: string | null;
  aiDiff?: DiffSummary | null;
  aiTrend?: TrendSummary | null;
  aiStatus?: string | null;
  aiGeneratedAt?: string | null;
  deepResults: DeepCheckResult[];
}

export type NotificationChannelType = 'slack' | 'email' | 'webhook' | 'k8s_event';

export interface NotificationChannel {
  id: string;
  name: string;
  channelType: NotificationChannelType;
  enabled: boolean;
  clusterId?: string | null;
  minSeverity: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config?: Record<string, any> | null;
  createdAt: string;
  updatedAt: string;
}

export type NotificationChannelInput = Omit<
  NotificationChannel,
  'id' | 'createdAt' | 'updatedAt'
>;

export interface NotificationLogEntry {
  id: string;
  channelId?: string | null;
  dailyCheckLogId?: string | null;
  status: string;
  subject?: string | null;
  body?: string | null;
  error?: string | null;
  sentAt: string;
}

// ── Auth & RBAC ────────────────────────────────────────────────────────────

export type UserRole = 'admin' | 'operator' | 'viewer';

/** GET /system-diagnostics — 섹션별 상태. 수집 실패 섹션은 status='offline' + error 만 있을 수 있다. */
export type DiagStatus = 'ok' | 'warning' | 'critical' | 'offline';

interface DiagSectionBase {
  status: DiagStatus;
  error?: string;
  problems?: string[];
  collectedMs?: number;
}

export interface DiagPodHeartbeat {
  pod: string;
  version: string | null;
  processStartedAt: string | null;
  bootFinishedAt: string | null;
  bootDurationMs: number | null;
  failedSteps: string[];
  pendingDdl: string[];
  rssMb: number | null;
  ts: string;
}

export interface DiagBootStep { name: string; ok: boolean; error: string | null; durationMs: number }

export interface SystemDiagnostics {
  generatedAt: string;
  overall: DiagStatus;
  thresholds: Record<string, number>;
  respondingPod: DiagSectionBase & {
    pod?: string; version?: string | null; processStartedAt?: string; uptimeSeconds?: number; rssMb?: number | null;
  };
  pods: DiagSectionBase & { pods?: DiagPodHeartbeat[]; versions?: string[] };
  boot: DiagSectionBase & {
    startedAt?: string | null; finishedAt?: string | null; durationMs?: number | null;
    advisoryLock?: string | null; stepCount?: number; failedSteps?: DiagBootStep[]; slowSteps?: DiagBootStep[];
    pendingDdl?: string[];
  };
  celery: DiagSectionBase & {
    brokerOk?: boolean; workers?: { name: string; active: number; reserved: number }[]; queues?: Record<string, number>;
  };
  database: DiagSectionBase & {
    connections?: { total: number; max: number; usage: number };
    pool?: { size: number | null; checkedOut: number | null; overflow: number | null };
    longTransactions?: { pid: number; state: string | null; ageSeconds: number; application: string | null; client: string | null; query: string | null }[];
    lockWaits?: { pid: number; waitSeconds: number | null; waitEvent: string | null; blockedBy: number[]; query: string | null }[];
  };
  runs: DiagSectionBase & { queued?: number; running?: number; staleQueued?: number; staleRunning?: number };
  errors: DiagSectionBase & {
    last1h?: number; last24h?: number; topPaths?: { path: string | null; count: number }[];
    latest?: { requestId: string | null; method: string | null; path: string | null; statusCode: number; errorType: string | null; createdAt: string }[];
  };
}

/** GET /system-errors — 서버 오류(처리 안 된 예외·5xx) 1건. 화면 오류 토스트의 요청 ID 로 찾는다. */
export interface SystemErrorLog {
  id: string;
  requestId: string | null;
  method: string | null;
  path: string | null;
  statusCode: number;
  username: string | null;
  pod: string | null;
  appVersion: string | null;
  errorType: string | null;
  message: string | null;
  traceback: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface SystemErrorRelatedAudit {
  id: string;
  action: string;
  status: string;
  actorUsername: string;
  targetType: string | null;
  targetId: string | null;
  createdAt: string;
}

export interface SystemErrorListResponse {
  total: number;
  page: number;
  pageSize: number;
  items: SystemErrorLog[];
  relatedAudit: SystemErrorRelatedAudit[];
}

export interface AuditLog {
  id: string;
  actorUserId?: string | null;
  actorUsername: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  status: 'success' | 'failure' | string;
  ip?: string | null;
  userAgent?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details?: Record<string, any> | null;
  // 멀티테넌시 5단계 — 귀속 테넌트 (이름은 기록 시점 스냅샷)
  tenantId?: string | null;
  tenantName?: string | null;
  createdAt: string;
}

export interface AuditLogListResponse {
  items: AuditLog[];
  total: number;
  page: number;
  pageSize: number;
}

// ─── 릴리즈 노트 (CHANGELOG.md 파싱, backend/app/routers/release_notes.py) ──────
export interface ReleaseNoteItem {
  summary: string;
  detail: string;
}

export interface ReleaseNoteSection {
  name: string;
  items: ReleaseNoteItem[];
}

export interface ReleaseNoteEntry {
  version: string;
  date: string;
  summary: string;
  itemCount: number;
  sections: ReleaseNoteSection[];
}

export interface ReleaseNotesResponse {
  entries: ReleaseNoteEntry[];
}

// ─── LAKE Service Monitoring (lake-service-monitoring PDCA) ──────
export type LakeServiceType =
  | 'airflow' | 'spark' | 'iceberg' | 'trino'
  | 'starrocks' | 'jupyterlab' | 'superset' | 'polaris';
export type LakeStatus = 'healthy' | 'warning' | 'critical' | 'pending';

export interface LakeServiceTypeInfo {
  serviceType: string;
  label: string;
  category: string;
  defaultPath: string;
  description?: string;
}

// lake-service-type-management PDCA — DB-driven type 카탈로그 (CRUD)
export interface LakeServiceTypeRow {
  id: string;
  serviceType: string;
  label: string;
  category: string;
  defaultPath: string;
  description?: string | null;
  icon?: string | null;
  /** 카드/뱃지 색상 토큰 (예: 'sky', 'emerald'). 비어있으면 slate. */
  color?: string | null;
  isBuiltin: boolean;
  enabled: boolean;
  sortOrder: number;
  /** PEP 서비스 / APP 서비스 사이드바 2단 네비게이션용 — 도메인 + 상위 카테고리 FK */
  domain: string;
  categoryId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LakeServiceTypeInput {
  serviceType: string;
  label: string;
  category?: string;
  defaultPath?: string;
  description?: string | null;
  icon?: string | null;
  color?: string | null;
  enabled?: boolean;
  sortOrder?: number;
  domain?: string;
  categoryId?: string | null;
}

export interface LakeServiceTypeUpdate {
  label?: string;
  category?: string;
  defaultPath?: string;
  description?: string | null;
  icon?: string | null;
  color?: string | null;
  enabled?: boolean;
  sortOrder?: number;
  domain?: string;
  categoryId?: string | null;
}

// ─── PEP/APP 서비스 상위 카테고리 (service-category-catalog) ──────
export type ServiceDomain = 'pep' | 'app';

export interface ServiceCategory {
  id: string;
  domain: ServiceDomain;
  key: string;
  label: string;
  icon?: string | null;
  isBuiltin: boolean;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceCategoryInput {
  domain: ServiceDomain;
  key: string;
  label: string;
  icon?: string | null;
  enabled?: boolean;
  sortOrder?: number;
}

export interface ServiceCategoryUpdate {
  label?: string;
  icon?: string | null;
  enabled?: boolean;
  sortOrder?: number;
}

export interface ServiceCategoryListResponse {
  data: ServiceCategory[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface LakeServiceTypeListResponseRows {
  data: LakeServiceTypeRow[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface LakeService {
  id: string;
  clusterId: string;
  serviceType: string;
  name: string;
  category: string;
  domain: ServiceDomain;
  endpointUrl: string;
  namespace?: string | null;
  enabled: boolean;
  tlsVerify: boolean;
  status: LakeStatus;
  lastCheckedAt?: string | null;
  lastMessage?: string | null;
  meta?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface LakeServiceInput {
  clusterId: string;
  /** builtin(8종) + 운영자가 등록한 custom slug 모두 허용 — 실제 검증은 서버가 DB 조회로 수행. */
  serviceType: string;
  name: string;
  endpointUrl: string;
  namespace?: string | null;
  enabled?: boolean;
  tlsVerify?: boolean;
  meta?: Record<string, unknown> | null;
}

export interface LakeServiceListResponse {
  data: LakeService[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface LakeServiceCheck {
  id: string;
  serviceId: string;
  status: LakeStatus;
  responseTimeMs?: number | null;
  message?: string | null;
  details?: Record<string, unknown> | null;
  triggeredBy: string;
  triggeredByUser?: string | null;
  checkedAt: string;
}

export interface LakeServiceCheckListResponse {
  data: LakeServiceCheck[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

// ─── Pod-to-Pod Bottleneck Analyzer (pod-bottleneck-analyzer PDCA) ──
export type BottleneckProbeKey = 'tcp_state' | 'tcp_perf' | 'dns_latency' | 'endpoints';
export type BottleneckStatus = 'healthy' | 'warning' | 'critical' | 'pending';

export interface ProbeManualFallback {
  command: string;
  reason: string;
}

export interface ProbeResultOut {
  status: BottleneckStatus;
  message: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details: Record<string, any>;
  manualFallback?: ProbeManualFallback | null;
  recommendation?: string | null;
}

export interface BottleneckRun {
  id: string;
  clusterId: string;
  namespace: string;
  sourcePod: string;
  destPod: string;
  destService?: string | null;
  overallStatus: BottleneckStatus;
  // 4 Probe 결과 통합 dict. probes[probeKey] = ProbeResultOut
  probes: Partial<Record<BottleneckProbeKey, ProbeResultOut>>;
  triggeredByUser?: string | null;
  durationMs?: number | null;
  createdAt: string;
}

export interface BottleneckRunListResponse {
  data: BottleneckRun[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface BottleneckProbeCatalogEntry {
  probeKey: string;
  label: string;
  axis: string;
  needsExec: boolean;
  fallbackCmd?: string | null;
  description?: string | null;
}

// ── 운영 점검(Ops Checks) 통합 콘솔 ──────────────────────────────────────────
/** 점검 소스 — deep_check / addon / batch_job / playbook */
export type OpsCheckSource = 'deep_check' | 'addon' | 'batch_job' | 'playbook';
/** 도메인 카테고리 — 콘솔 그룹핑/필터용 */
export type OpsCheckCategory = 'os' | 'k8s' | 'storage' | 'network' | 'app';

export interface OpsCheckCatalogItem {
  source: OpsCheckSource;
  itemRefId: string;
  name?: string | null;
  checkType?: string | null;
  category: OpsCheckCategory | string;
  /** 매트릭스의 ExecTechBadge 와 같은 배지를 쓰기 위한 실행 기술(D-062). */
  execTech?: string | null;
  requiresCredentials: boolean;
  /** false = 등록만 되고 비활성(cron 미실행) — 콘솔에서 수동 실행은 가능 */
  enabled?: boolean;
  lastStatus?: string | null;
  lastRunAt?: string | null;
  /** 자세한 결과를 보는 허브 보기 id(예 'inspector?scope=node') — 있으면 행에 「결과 보기」 링크 */
  view?: string | null;
}

export interface OpsCheckRunItem {
  id: string;
  source: OpsCheckSource;
  itemRefId: string;
  checkType?: string | null;
  name?: string | null;
  /** 실행 진행 상태 */
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  /** 점검 판정 결과 */
  resultStatus?: 'healthy' | 'warning' | 'critical' | 'pending' | null;
  message?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details?: Record<string, any> | null;
  durationMs: number;
  startedAt?: string | null;
  finishedAt?: string | null;
}

export interface OpsCheckRun {
  id: string;
  clusterId: string;
  status: 'pending' | 'running' | 'done' | 'cancelled';
  trigger: string;
  triggeredBy?: string | null;
  total: number;
  okCount: number;
  warnCount: number;
  critCount: number;
  errorCount: number;
  createdAt: string;
  finishedAt?: string | null;
}

export interface OpsCheckRunRequestItem {
  source: OpsCheckSource;
  itemRefId: string;
  checkType?: string | null;
  name?: string | null;
}

// ── K8s 읽기전용 리소스 탐색기 (OpenLens P1) ────────────────────────────────
export interface K8sResourceRow {
  name: string;
  namespace?: string | null;
  summary: string;
  cols?: Record<string, string>;
  ageSeconds?: number | null;
}
export interface K8sColumnDef { key: string; label: string }
/** Namespaces 목록의 ResourceQuota 사용/한도 — `GET /k8s/{id}/namespace-quotas`. */
export interface K8sQuotaUsageCell {
  used: string;
  hard: string;
  /** used / hard (0~1+). hard 가 0 이면 null */
  ratio: number | null;
  /** 이 값을 정한 ResourceQuota 이름(같은 자원을 여러 quota 가 걸면 사용률이 가장 높은 것) */
  quota: string;
}
export interface K8sNamespaceQuotaRow {
  namespace: string;
  quotaCount: number;
  cells: Record<string, K8sQuotaUsageCell>;
  maxRatio: number | null;
}
export interface K8sNamespaceQuotaResponse {
  resources: K8sColumnDef[];
  items: K8sNamespaceQuotaRow[];
  truncated: boolean;
  cache?: string | null;
  cacheAgeSeconds?: number | null;
}
export interface K8sResourceListResponse {
  kind: string;
  columns?: K8sColumnDef[];
  count: number;
  truncated: boolean;
  items: K8sResourceRow[];
  /** 서버 목록 캐시 상태 — hit(신선) | stale(즉시 응답 후 백그라운드 갱신) | miss(방금 조회) */
  cache?: K8sListCacheState | null;
  cacheAgeSeconds?: number | null;
}

export type K8sListCacheState = 'hit' | 'stale' | 'miss';
export interface K8sResourceYaml {
  kind: string;
  namespace: string;
  name: string;
  yaml: string;
}

// ── K8s 상세 관리 (Lens 식) — 쓰기 액션 / CRD / Helm ─────────────────────────
export interface K8sResourceCapability {
  scalable: boolean;
  restartable: boolean;
  deletable: boolean;
  editable: boolean;
  namespaced: boolean;
}
export interface K8sCapabilitiesResponse {
  capabilities: Record<string, K8sResourceCapability>;
}
export interface K8sWriteResult {
  ok: boolean;
  kind?: string;
  namespace?: string;
  name?: string;
  replicas?: number;
  restartedAt?: string;
}
export interface K8sDrainResult {
  ok: boolean;
  node: string;
  evicted: string[];
  skipped: { pod: string; reason: string }[];
  errors: { pod: string; error: string }[];
}
export interface K8sCrdPrinterColumn {
  name: string;
  jsonPath: string;
  type?: string | null;     // string | integer | date | ...
  priority?: number | null; // >0 은 wide 전용 → 목록에서 숨김
}
export interface K8sCrdInfo {
  name: string;
  group: string;
  kind: string;
  plural: string;
  scope: string; // Namespaced | Cluster
  versions: string[];
  version: string;
  ageSeconds?: number | null;
  printerColumns?: K8sCrdPrinterColumn[];
}
export interface K8sCrdListResponse {
  count: number;
  items: K8sCrdInfo[];
}
/** Role/ClusterRole 규칙 1개(PolicyRule). */
export interface K8sRoleRule {
  apiGroups: string[];
  resources: string[];
  resourceNames: string[];
  nonResourceUrls: string[];
  verbs: string[];
}
/** 바인딩 행 + 참조하는 Role/ClusterRole 규칙(못 읽으면 rules=null, rulesError 에 사유). */
export interface K8sBindingRow extends K8sResourceRow {
  roleKind?: string | null;
  roleName?: string | null;
  rules?: K8sRoleRule[] | null;
  rulesError?: string | null;
}
export interface K8sBindingListResponse extends K8sResourceListResponse {
  items: K8sBindingRow[];
}
/** NS 대시보드 — 이 네임스페이스에 오브젝트가 있는 namespaced CRD (count: remainingItemCount 기반, 모르면 null). */
export interface K8sNsCustomResource extends K8sCrdInfo {
  count: number | null;
}
export interface K8sNsCustomResourcesResponse {
  namespace: string;
  /** 프로브한 namespaced CRD 수 */
  checked: number;
  /** 권한 없음(403) 등으로 확인 못 한 CRD 수 */
  errors: number;
  /** 응답 예산 초과로 확인 못 한 CRD 수 */
  unknown: number;
  count: number;
  items: K8sNsCustomResource[];
  cache?: K8sListCacheState | null;
  cacheAgeSeconds?: number | null;
}
export interface HelmRelease {
  name: string;
  namespace: string;
  revision: number;
  status: string;
  chart: string;
  appVersion?: string;
  updated?: string;
  description?: string;
}
export interface HelmManifestDiff {
  key: string;
  action: 'created' | 'updated' | 'deleted';
  diff: string;
  truncated: boolean;
}
export interface HelmReleaseDiff {
  from: HelmRelease;
  to: HelmRelease;
  values: K8sChangeDiff[];
  manifests: HelmManifestDiff[];
}
export interface HelmRollbackResult {
  ok: boolean;
  from: number;
  to: number;
  output: string;
}
export interface K8sCompareItem {
  clusterId: string;
  clusterName: string;
  state: 'same' | 'different' | 'missing' | 'error';
  diff: K8sChangeDiff[];
  error?: string;
}
export interface K8sCompareResponse {
  supported: boolean;
  items: K8sCompareItem[];
  truncated?: boolean;
  ignored: string;
}
export interface HelmReleaseListResponse {
  count: number;
  items: HelmRelease[];
}

// 구조화 상세(요약 탭) — 백엔드가 생성
export interface ResourceDetailKVItem { k: string; v: string }
export interface ResourceDetailSection {
  title: string;
  type: 'kv' | 'list' | 'text';
  items?: ResourceDetailKVItem[] | string[];
  text?: string;
}
// K8sResourceYaml 응답에 sections 가 함께 옴(선택)
export interface K8sResourceDetail {
  kind: string;
  namespace: string;
  name: string;
  yaml: string;
  sections?: ResourceDetailSection[];
}

// Nodes (rich)
export interface K8sNodeRichRow {
  name: string;
  roles: string[];
  version?: string | null;
  taints: number;
  conditions: string[];
  cpuCapacity?: string | null;
  memCapacity?: string | null;
  cpuUsage?: string | null;
  memUsage?: string | null;
  unschedulable: boolean;
  ageSeconds?: number | null;
}
export interface K8sNodesResponse {
  count: number;
  items: K8sNodeRichRow[];
  metricsAvailable: boolean;
  cache?: K8sListCacheState | null;
  cacheAgeSeconds?: number | null;
}

// 종류 가용성 (nav 동적 숨김)
export interface KindAvailabilityInfo { available: boolean; present: boolean; count: number | null; truncated: boolean }
export interface KindAvailabilityResponse { kinds: Record<string, KindAvailabilityInfo> }

// Pods (rich) — Lens 식 컬럼
export type K8sCellColor = 'green' | 'amber' | 'red' | 'gray';
export interface K8sPodContainerCell { name: string; color: K8sCellColor; state: string; reason?: string | null }
export interface K8sPodRichRow {
  name: string;
  namespace?: string | null;
  containers: K8sPodContainerCell[];
  ready: string;
  restarts: number;
  controlledBy?: string | null;
  node?: string | null;
  qos?: string | null;
  phase: string;
  statusColor: K8sCellColor;
  ageSeconds?: number | null;
  cpuUsage?: string | null;      // metrics-server 즉시값 (없으면 null)
  memUsage?: string | null;
  warningCount?: number;         // 최근 Warning 이벤트 수
  warningReason?: string | null; // 최신 Warning reason
}
export interface K8sPodsResponse {
  count: number;
  truncated: boolean;
  items: K8sPodRichRow[];
  metricsAvailable?: boolean;
  cache?: K8sListCacheState | null;
  cacheAgeSeconds?: number | null;
  /** 페이지 조회 시 다음 페이지 토큰(없으면 마지막 페이지) */
  continueToken?: string | null;
  /** apiserver 가 알려준 남은 파드 수(추정치, 없을 수 있음) */
  remainingCount?: number | null;
}

// Pods 요약 (K8s 상세 관리 개요 카드 — 용량/상태별 카운트)
export interface K8sPodsSummaryCapacity {
  allocatablePods: number;            // 전체 노드 allocatable.pods 합계
  schedulableAllocatablePods: number; // Ready & !unschedulable 노드 합계
  schedulableFreeSlots: number;       // 스케줄 가능 노드의 남은 슬롯
  nodesTotal: number;
  nodesSchedulable: number;
}
export interface K8sPodsSummaryResponse extends AllocSnapshotMeta {
  totalPods: number;
  statusCounts: Record<string, number>; // running/pending/error/succeeded/failed/unknown
  capacity: K8sPodsSummaryCapacity;
  /** false 면 종료(Succeeded/Failed) 파드가 카운트에서 제외됨(K8S_ALLOC_COUNT_TERMINAL_PODS=0). */
  terminalCounted?: boolean;
}

// 파드 컨테이너 목록 (로그/터미널 셀렉터)
export interface K8sPodContainerInfo {
  name: string;
  init: boolean;
  state?: string | null; // running | waiting | terminated
  restartCount: number;
}
export interface K8sPodContainersResponse {
  containers: K8sPodContainerInfo[];
  defaultContainer?: string | null;
}

// 리소스 관련 이벤트 (상세 드로어 이벤트 탭)
export interface K8sRelatedEvent {
  type?: string | null;   // Normal | Warning
  reason?: string | null;
  message?: string | null;
  count?: number | null;
  source?: string | null;
  firstTimestamp?: string | null;
  lastTimestamp?: string | null;
}
export interface K8sRelatedEventsResponse {
  count: number;
  items: K8sRelatedEvent[];
  cache?: K8sListCacheState | null;
  cacheAgeSeconds?: number | null;
}

// ── K8S 리소스 변경 이력 · 관계 (routers/k8s_changes.py) ─────────────────────
export interface K8sChangeDiff { path: string; old: unknown; new: unknown }
export type K8sChangeAction = 'created' | 'updated' | 'deleted';
export interface K8sChange {
  id: string;
  kind: string;
  namespace: string;
  name: string;
  action: K8sChangeAction;
  summary: string | null;
  manager: string | null;
  detectedAt: string;
  diffCount: number;
  diff: K8sChangeDiff[];
}
export interface K8sWarningEvent {
  kind: string;
  namespace: string;
  name: string;
  reason: string;
  message: string;
  count: number;
  at: string;
}
export interface K8sChangesResponse {
  items: K8sChange[];
  truncated: boolean;
  lastCollectedAt: string | null;
  watching: boolean;
  events?: K8sWarningEvent[];
  eventsError?: string | null;
}
export interface K8sResourceChangesResponse { items: K8sChange[]; watched: boolean }
export type K8sRelationLevel = 'ok' | 'warn' | 'crit';
export interface K8sRelationItem {
  kind: string;
  namespace: string;
  name: string;
  status: string;
  level: K8sRelationLevel;
  note: string;
}
export interface K8sRelationGroup { key: string; label: string; items: K8sRelationItem[] }
export interface K8sRelationsResponse { groups: K8sRelationGroup[]; supported: boolean }
export interface K8sChangeSettings {
  enabled: boolean;
  intervalMin: number;
  kinds: string[];
  excludeNamespaces: string[];
  clusterIds: string[];
  maxObjectsPerKind: number;
  retentionDays: number;
  availableKinds: string[];
}

// ── K8s 자원 관리 (allocation: request vs 사용량 slack) ───────────────────────
// CPU 는 millicores(int), MEM 은 bytes(int). *Display 는 사람이 읽는 문자열.
export interface AllocNodeRow {
  name: string;
  roles: string[];
  unschedulable: boolean;
  podCount: number;
  podsAllocatable: number;   // 노드 max-pods(allocatable pods, 보통 110). 0=미상
  cpuAllocM: number;
  memAllocB: number;
  cpuCapacityM: number;
  memCapacityB: number;
  cpuUsageM: number | null;
  memUsageB: number | null;
  cpuReqM: number;
  memReqB: number;
  cpuLimM: number;
  memLimB: number;
  cpuSlackM: number;
  memSlackB: number;
  cpuAllocDisplay: string;
  memAllocDisplay: string;
  cpuUsageDisplay: string | null;
  memUsageDisplay: string | null;
  cpuReqDisplay: string;
  memReqDisplay: string;
  cpuLimDisplay: string;
  memLimDisplay: string;
}
/** 백그라운드 전수 집계 진행 메타 — 큰 클러스터에서 폴링/진행률 표시용. */
export interface AllocSnapshotMeta {
  status?: 'computing' | 'ready' | 'error';
  progress?: number | null;   // 0..1, null = 불확정
  processed?: number;
  total?: number | null;
  stale?: boolean;
  partial?: boolean;          // 부분(누적) 결과 여부
  /** 현재 단계 — nodes | pods:<n>(n번째 Pod 페이지) | pod_metrics | ''(대기·완료) */
  phase?: string;
}
export interface AllocNodesResponse extends AllocSnapshotMeta { count: number; items: AllocNodeRow[]; metricsAvailable: boolean; partial?: boolean }
/** 단일 노드 즉시 재계산(개별 REFRESH) 응답. */
export interface AllocNodeRefreshResponse { item: AllocNodeRow; metricsAvailable: boolean }
/** 단일 네임스페이스 즉시 재계산(개별 REFRESH) 응답. */
export interface AllocNamespaceRefreshResponse { item: AllocNamespaceRow; metricsAvailable: boolean }

export interface AllocSummary {
  nodeCount: number;
  namespaceCount: number;
  podCount: number;
  cpuAllocM: number;
  memAllocB: number;
  cpuReqM: number;
  memReqB: number;
  cpuLimM: number;
  memLimB: number;
  cpuUsageM: number | null;
  memUsageB: number | null;
  noRequestPods: number;
}

export interface AllocNamespaceRow {
  namespace: string;
  podCount: number;
  workloadCount: number;
  noRequestPods: number;
  cpuReqM: number;
  memReqB: number;
  cpuLimM: number;
  memLimB: number;
  cpuUsageM: number | null;
  memUsageB: number | null;
  cpuReqDisplay: string;
  memReqDisplay: string;
  cpuUsageDisplay: string | null;
  memUsageDisplay: string | null;
}
export interface AllocNamespacesResponse extends AllocSnapshotMeta {
  count: number;
  items: AllocNamespaceRow[];
  summary: AllocSummary;
  metricsAvailable: boolean;
  podUsageSkipped: boolean;
  partial?: boolean;
  /** 수집 방식 — namespace 면 NS 단위 수집(대형 클러스터: NS 단위 실사용량·실패 격리·이어하기) */
  collectMode?: 'cluster' | 'namespace';
  /** namespace 모드에서 목록/metrics 가 실패·절단된 NS — 그 NS 의 값은 빠져 있다 */
  failedNamespaces?: string[];
  /** NS 롤링 갱신 중(Celery 가 오래된 NS 부터 다시 모아 스냅샷 게시) — 화면은 주기적으로 읽기만 한다 */
  rolling?: boolean;
  /** 결과에 포함된 NS 중 가장 오래된 수집 시각(epoch 초) — NS 마다 수집 시점이 다르다 */
  nsOldestAt?: number | null;
}

// ── K8S 자원 효율화 (/k8s-allocation 효율화 탭) ───────────────────────────────
export interface EffScheduleCluster { enabled: boolean; cron: string | null; lastRunAt?: string | null; effectiveCron?: string; nextRun?: string | null }
export interface EffSchedule { enabled: boolean; defaultCron: string; clusters: Record<string, EffScheduleCluster>; nextRun?: string | null }
export interface EffQuotaDefaults {
  upThreshold: number; lowThreshold: number; sustainHours: number; lowerFactor: number; stepPct: number; cooldownMinutes: number;
}
export interface EffPolicyDefaults {
  automationEnabled: boolean;
  usageSource: 'auto' | 'prometheus' | 'metrics';
  percentile: number; windowDays: number; headroomPct: number;
  floorCpuM: number; floorMemB: number; thresholdRatio: number;
  minSavingsCpuM: number; minSavingsMemB: number; minSamples: number; minCoverageHours: number;
  systemNamespaces: string[]; optoutAnnotation: string;
  includeDaemonsets: boolean; keepGuaranteed: boolean;
  cooldownMinutes: number; maxStepPct: number; maxTargetsPerRun: number;
  maintenanceCron: string | null;
  quota: EffQuotaDefaults;
}
/** 오퍼레이터 CR 어댑터(예: StarRocks CN) — jsonpath 로 replicas 를 min/max 안에서 조정. */
export interface EffCustomTarget {
  label?: string | null; enabled?: boolean;
  group: string; version: string; plural: string; name: string; jsonpath: string;
  min: number; max: number; current?: number | null;
}
export interface EffNamespacePolicy {
  id: string; clusterId: string; namespace: string;
  autoRightsize: boolean; quotaElastic: boolean; quotaName: string | null;
  quotaCpuMinM: number | null; quotaCpuMaxM: number | null; quotaMemMinB: number | null; quotaMemMaxB: number | null;
  rightsizeParams: Record<string, number | boolean | null>;
  quotaParams: Record<string, number | null>;
  customTargets: EffCustomTarget[];
  lastAutoApplyAt: string | null; lastQuotaAdjustAt: string | null;
  updatedBy: string | null; updatedAt: string | null;
}
export interface EffNamespacePolicyBody {
  autoRightsize: boolean; quotaElastic: boolean; quotaName?: string | null;
  quotaCpuMinM?: number | null; quotaCpuMaxM?: number | null; quotaMemMinB?: number | null; quotaMemMaxB?: number | null;
  rightsizeParams?: Record<string, number | boolean | null> | null;
  quotaParams?: Record<string, number | null> | null;
  customTargets?: EffCustomTarget[] | null;
}
export interface EffRecommendation {
  id: string; namespace: string; kind: string; name: string; container: string;
  resource: 'cpu' | 'memory'; podCount: number;
  currentReq: number; targetReq: number; currentReqDisplay: string; targetReqDisplay: string;
  currentLim: number | null; targetLim: number | null;
  p95Use: number | null; usageSource: string; samples: number; windowDays: number;
  savings: number; savingsDisplay: string;
  reason: Record<string, number | string> | null;
  managedBy: { apiVersion?: string; kind?: string; name?: string } | null;
  recommendOnly: boolean; hint: string | null;
  status: 'open' | 'applied' | 'dismissed' | 'superseded';
  appliedRunId: string | null; createdAt: string | null;
}
export interface EffRecommendationsResponse {
  count: number; items: EffRecommendation[];
  totals: { cpuM: number; memB: number; applicable: number; recommendOnly: number };
  computedAt: string | null;
}
export interface EffRunStep {
  id: string; label: string; status: 'pending' | 'running' | 'success' | 'failed' | 'skipped';
  detail?: string; startedMs?: number; durationMs?: number;
}
export type EffRunState = 'queued' | 'running' | 'succeeded' | 'failed' | 'partial' | 'skipped';
export interface EffRun {
  id: string; clusterId: string;
  runType: 'collect' | 'recommend' | 'rightsize_apply' | 'quota_adjust' | 'custom_scale';
  trigger: 'manual' | 'auto' | 'rollback' | 'schedule'; triggeredBy: string | null;
  runState: EffRunState; dryRun: boolean;
  targets: Record<string, unknown>[];
  before: Record<string, unknown> | null; after: Record<string, unknown> | null;
  steps: EffRunStep[]; logLines: string;
  summary: Record<string, unknown> | null; error: string | null; rollbackOf: string | null;
  queuedAt: string | null; startedAt: string | null; finishedAt: string | null; durationMs: number;
}
export interface EffNsSeriesPoint {
  t: number; cpuReq: number | null; cpuUse: number | null; cpuQuota: number | null; cpuQuotaUsed: number | null;
  memReq: number | null; memUse: number | null; memQuota: number | null; memQuotaUsed: number | null;
  pods: number | null; n: number;
}
export interface EffNsSeries { namespace: string; range: string; step: number; points: EffNsSeriesPoint[] }
export interface EffRankingItem {
  namespace: string; avgEfficiency: number | null; avgReq: number; avgUse: number; avgSlack: number;
  trend: 'up' | 'down' | 'flat' | null; points: { t: number; eff: number | null }[];
}
export interface EffRanking { range: string; metric: 'cpu' | 'mem'; step: number; items: EffRankingItem[]; total: number }
export interface EffNsSummaryItem {
  namespace: string; sampledAt: string; podCount: number; workloadCount: number;
  cpuReqM: number; memReqB: number; cpuUseM: number | null; memUseB: number | null; usageSource: string;
  quotaName: string | null; quotaHardCpuM: number | null; quotaHardMemB: number | null;
  quotaUsedCpuM: number | null; quotaUsedMemB: number | null;
}
export interface EffQuotaItem {
  namespace: string; name: string; hardCpuM: number | null; hardMemB: number | null; usedCpuM: number | null; usedMemB: number | null;
}

export interface AllocWorkloadRow {
  namespace: string;
  kind: string;
  name: string;
  podCount: number;
  noRequestPods: number;
  cpuReqM: number;
  memReqB: number;
  cpuLimM: number;
  memLimB: number;
  cpuUsageM: number | null;
  memUsageB: number | null;
}
export interface AllocWorkloadsResponse { count: number; items: AllocWorkloadRow[]; metricsAvailable: boolean }

export interface AllocContainerCell {
  name: string;
  cpuReqM: number;
  memReqB: number;
  cpuLimM: number;
  memLimB: number;
  cpuUsageM: number | null;
  memUsageB: number | null;
  hasRequests: boolean;
}
export interface AllocPodRow {
  name: string;
  namespace: string;
  node: string | null;
  qos: string | null;
  phase: string;
  containers: AllocContainerCell[];
  cpuReqM: number;
  memReqB: number;
  cpuLimM: number;
  memLimB: number;
  cpuUsageM: number | null;
  memUsageB: number | null;
  /** 상위 워크로드 귀속 — 노드 드릴다운(여러 NS 혼재)에서 Deployment/STS/DS 단위 묶기용. */
  ownerKind?: string | null;
  ownerName?: string | null;
}
export interface AllocPodsResponse { count: number; items: AllocPodRow[]; metricsAvailable: boolean }
/** 노드에 스케줄된 파드 전체(여러 NS 혼재) — 노드 클릭 드릴다운. */
export interface AllocNodePodsResponse {
  node: string;
  count: number;
  namespaceCount: number;
  items: AllocPodRow[];
  metricsAvailable: boolean;
  /** true 면 NS 가 너무 많아 ReplicaSet 조회를 생략하고 Deployment 귀속을 파드 이름으로 추정한 결과. */
  ownerApprox?: boolean;
}

// ── 일일점검 리뷰: 리소스 수 추세 체크리스트 ──────────────────────────────────
export type MetricTrendDir = 'up' | 'down' | 'flat';
export interface MetricTrendRow {
  itemKey: string;
  label: string;
  resourceKind: string;
  today: number | null;
  yesterday: number | null;
  d7: number | null;
  d14: number | null;
  d28: number | null;
  delta: number | null;
  trend: MetricTrendDir;
  truncated: boolean;
  isChecked: boolean;
  checkedBy?: string | null;
  checkedAt?: string | null;
  note?: string | null;
}
export interface MetricTrendResponse {
  clusterId: string;
  date: string;
  latestCollectedAt: string | null;
  latestSnapshotId: string | null;
  items: MetricTrendRow[];
}
export interface MetricChecklistItemT {
  id: string;
  clusterId: string | null;
  itemKey: string;
  label: string;
  resourceKind: string;
  enabled: boolean;
  sortOrder: number;
  params: Record<string, unknown>;
}

// ── 이모지 공감(리액션) — ops_note / work_item_comment / work_guide 공통 ──────────
export type ReactionTargetType = 'ops_note' | 'work_item_comment' | 'work_guide' | 'work_item' | 'voc_post';

// 백엔드 REACTION_EMOJIS 와 동일 순서로 유지.
export const REACTION_EMOJIS = ['👍', '❤️', '🎉', '✅', '👀', '🙏', '🔥', '😄'] as const;

export interface ReactionGroup {
  emoji: string;
  count: number;
  reacted: boolean;   // 현재 사용자가 눌렀는지
  users: string[];    // 누른 사람 표시이름(툴팁용)
}

export interface ReactionSummary {
  targetType: ReactionTargetType;
  targetId: string;
  total: number;
  groups: ReactionGroup[];
}

// ── mc client presets (personal custom + admin shared) ──────────────────────
export interface McPresetItem {
  key: string;
  label: string;
  args: string;
}

export type McPresetSource = 'builtin' | 'shared' | 'personal';

export interface McEffectivePreset extends McPresetItem {
  source: McPresetSource;
  customized: boolean;
}

export interface McPersonalPresets {
  custom: McPresetItem[];
  overrides: Record<string, McPresetItem>;
  hidden: string[];
}

// ── terminal / log Appearance ───────────────────────────────────────────────
export interface TerminalPalette {
  bg: string;
  fg: string;
  red: string;
  green: string;
  amber: string;
  sky: string;
  purple: string;
  cyan: string;
  muted: string;
}

export interface TerminalTemplate {
  id: string;
  name: string;
  group: string;
  palette: TerminalPalette;
}

export interface TerminalProfile {
  templateId: string;
  fontSize: number;
  fontFamily: string;
  colors: Partial<TerminalPalette>;
}

export type TerminalMode = 'auto' | 'dev' | 'ops';
export type TerminalEnv = 'dev' | 'ops';

export interface TerminalAppearance {
  mode: TerminalMode;
  profiles: Record<TerminalEnv, TerminalProfile>;
  customTemplates: TerminalTemplate[];
}

export interface TerminalAppearanceResponse {
  appearance: TerminalAppearance;
  shared: TerminalTemplate[];
}

// ── 점검 매트릭스 (플랫폼 현황 — 행: 점검 항목, 열: 클러스터) ──────────────
// batch_job/playbook — D-066: 등록된 BatchJob(SSH)/Playbook(Ansible)을 매트릭스 행으로 편입.
export type CheckMatrixSourceType = 'core_bundle' | 'deep_check' | 'addon' | 'batch_job' | 'playbook' | 'manual';

export interface CheckMatrixItem {
  id: string;
  name: string;
  description?: string | null;
  unit?: string | null;
  sourceType: CheckMatrixSourceType;
  sourceRef?: string | null;
  /** 영역 구분 (k8s | network | storage | os | app | 자유 문자열) */
  category?: string | null;
  /** 실행 기술 (k8s_api | kubectl | http | promql | snapshot | ssh_bash | manual | 자유 문자열) */
  execTech?: string | null;
  /** 실제 점검 대상 식별자(예: "etcd") — D-062 "대상 중복 표시". category 와 같은 자유 문자열. */
  targetKey?: string | null;
  /** targetKey 를 공유하면서 exec_tech 가 서로 다른 동료 행 수(자기 자신 제외). 0 = 중복 아님. */
  targetDuplicateCount?: number;
  /** 그 동료 행 목록(툴팁용) — targetDuplicateCount 가 0 이면 항상 빈 배열. */
  targetPeers?: { itemId: string; name: string; execTech?: string | null }[];
  /** 행 배경 색 — 차트 토큰 프리셋 키('chart-1'..'chart-8'), null = 무색 */
  color?: string | null;
  /** 이 행 전용 deep_check 정의 id — 값이 있으면 같은 점검 종류의 다른 행과 설정을 공유하지 않는다(커스텀 카드). */
  definitionId?: string | null;
  /** true = 시스템 항목(core_bundle) — 삭제 불가, Cluster.status 산정에 사용 */
  isSystem: boolean;
  /** false = 그리드에서 숨김 + 자동(cron)·일괄 실행에서도 제외 */
  enabled: boolean;
  /** 배치잡·플레이북·수동 입력 행 — 결과를 클러스터 종합 상태에 반영(opt-in, 기본 false). */
  affectsClusterStatus?: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** 필드명을 값 자리에 둔 설정값 1건 — 응답 키 camelCase 변환에 이름이 깨지지 않게(서버 `named_values`). */
export interface CheckMatrixNamedValue {
  name: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  value: any;
}

/** 등록 마법사에서 그 자리에 만들어 등록하는 Ansible 플레이북 (커스텀 카드). */
export interface CheckMatrixNewPlaybookInput {
  name: string;
  content: string;
  description?: string | null;
  tags?: string | null;
  /** ansible extra vars — 사용자가 정한 이름이 요청 인터셉터의 키 변환에 망가지지 않도록
   *  키가 아니라 `name` 값 자리에 둔다(런북 inputs 와 같은 패턴). */
  extraVars?: { name: string; value: string }[] | null;
  /** 이 플레이북을 실행할 클러스터들 — 열마다 같은 이름의 Playbook 실행 단위가 생긴다. */
  clusterIds: string[];
  /** 클러스터별 인벤토리 지정(선택) — 비우면 클러스터 기본 인벤토리, 그것도 없으면 K8s 노드 목록. */
  inventories?: { clusterId: string; inventoryId: string }[] | null;
  /** 라이브러리에 이미 있는 플레이북 파일을 그대로 쓸 때(본문 재작성 없음). */
  playbookFileId?: string | null;
  /** 같은 이름의 라이브러리 파일이 있을 때 덮어쓰기(기본 false = 409). */
  overwrite?: boolean;
}

export type CheckMatrixItemInput = Omit<
  CheckMatrixItem,
  'id' | 'isSystem' | 'sortOrder' | 'createdAt' | 'updatedAt' | 'definitionId'
> & {
  /** 등록 마법사 전용 — deep_check 항목의 임계값/파라미터 초기값.
   *  dedicatedDefinition 이 false 면 글로벌 정의가 없을 때만 쓰인다(= 설정 공유). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  thresholds?: Record<string, any> | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: Record<string, any> | null;
  /** true = 이 행 전용 정의를 새로 만들어 물린다(같은 종류로 카드 여러 장). */
  dedicatedDefinition?: boolean;
  /** 있으면 이 플레이북을 먼저 등록하고 그 이름으로 행을 만든다. */
  newPlaybook?: CheckMatrixNewPlaybookInput | null;
};

/** `GET /check-matrix/items/{id}/source-config` — 행 단위 임계값/파라미터 편집 폼. */
export interface CheckMatrixItemSourceConfig {
  itemId: string;
  sourceType: CheckMatrixSourceType;
  sourceRef?: string | null;
  /** false 면 이 실행 방식은 행 화면에서 편집할 설정이 없다(애드온/배치잡/플레이북/수동). */
  editable: boolean;
  /** true = 이 행 전용 정의를 이미 쓰고 있다. */
  dedicated: boolean;
  definitionId?: string | null;
  definitionName?: string | null;
  thresholdFields: DeepCheckFieldSpec[];
  paramFields: DeepCheckFieldSpec[];
  /** 필드명은 응답 변환에서 camelCase 로 바뀌므로 화면은 아래 `*Values` 리스트를 읽는다. */
  thresholdValues: CheckMatrixNamedValue[];
  paramValues: CheckMatrixNamedValue[];
  /** true = 같은 점검 종류의 다른 항목·전 클러스터와 공유하는 정의(수정 시 전파, admin 만 직접 수정). */
  shared?: boolean;
  note?: string | null;
}

/** 등록 마법사 카탈로그의 점검 종류 1건 — deep_check/addon/manual 을 한 목록으로. */
export interface CheckMatrixCatalogItem {
  sourceType: CheckMatrixSourceType;
  sourceRef?: string | null;
  displayName: string;
  description?: string | null;
  category?: string | null;
  execTech?: string | null;
  thresholdFields: DeepCheckFieldSpec[];
  paramFields: DeepCheckFieldSpec[];
  defaultThresholdValues?: CheckMatrixNamedValue[];
  defaultParamValues?: CheckMatrixNamedValue[];
  seedDefault: boolean;
  /** true = 행 전용 정의를 붙일 수 있는 종류(deep_check) — 같은 종류로 카드 여러 장 가능. */
  supportsDedicated?: boolean;
}

/** 카탈로그의 "새로 만들기" 선택지 — 정해진 종류 목록 밖으로 나가는 길. */
export interface CheckMatrixCreatableOption {
  execTech: string;
  /** 'new_playbook' = 플레이북 작성 후 등록 / 'custom_check' = 템플릿형 점검 인스턴스 추가 */
  kind: 'new_playbook' | 'custom_check';
  sourceType?: CheckMatrixSourceType;
  sourceRef?: string | null;
  label: string;
  description?: string | null;
}

/** `GET /check-matrix/exec-techs` — 실행기술 선택 → 종류 선택 2단계를 그리는 데 필요한 전부. */
export interface CheckMatrixCatalog {
  execTechs: string[];
  items: CheckMatrixCatalogItem[];
  /** 실행 기술별 "새로 만들기" 선택지 (프론트 하드코딩 없이 서버가 알려준다). */
  creatable?: CheckMatrixCreatableOption[];
}

/** 저장 전 미리 실행(등록 마법사의 "테스트" 단계) 요청. */
export interface CheckMatrixItemPreviewInput {
  sourceType: CheckMatrixSourceType;
  sourceRef?: string | null;
  clusterId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  thresholds?: Record<string, any> | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: Record<string, any> | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config?: Record<string, any> | null;
  /** 아직 저장 전인 플레이북 본문을 그대로 시험 실행(sourceType='playbook', sourceRef 없음). */
  playbookContent?: string | null;
  inventoryId?: string | null;
  /** 키 변환 회피 — 이름을 값 자리에 둔다(CheckMatrixNewPlaybookInput.extraVars 와 동일). */
  extraVars?: { name: string; value: string }[] | null;
  tags?: string | null;
  /** 기본 true = ansible --check(dry-run). false 면 실제로 변경이 나간다(admin 만). */
  checkMode?: boolean;
  /** 저장된 항목을 "지금 설정으로" 시험할 때 — 그 행의 실효 정의 값이 기본으로 깔린다. */
  itemId?: string | null;
}

/** 미리 실행 결과 — deep_check 는 DeepCheckResult 형태, addon 은 CheckResult 형태라 필드가
 *  약간 다르므로 공통 부분만 엄격히 두고 나머지는 열어둔다. */
export interface CheckMatrixItemPreviewResult {
  status: Status;
  message?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details?: Record<string, any> | null;
  durationMs?: number | null;
  /** 실행 상세 로그(단계/명령 출력) — 화면의 "로그 보기"가 펼쳐 보여준다. */
  log?: string | null;
  /** true = 안전상 실제로 실행하지 않았다(기존 배치잡/플레이북) — status 는 pending. */
  skipped?: boolean;
}

/** 셀의 가장 최근 수행 — 결과 값과 별개로 "최근 실행이 실패/건너뜀" 을 보이게 한다. */
export interface CheckMatrixLastRun {
  lastRunState?: CheckMatrixRunState | null;
  lastRunAt?: string | null;
  lastRunMessage?: string | null;
  lastRunId?: string | null;
}

export interface CheckMatrixCell extends CheckMatrixLastRun {
  status: Status | null;
  value: number | null;
  message?: string | null;
  checkedAt: string | null;
  cronExpr: string | null;
  scheduleEnabled: boolean;
  hasResult: boolean;
}

export interface CheckMatrixGridCluster {
  id: string;
  name: string;
  checkCronExpr: string | null;
  /** 저장된 cron 을 지우지 않고 켜고 끄는 스위치 — false 면 cron 이 있어도 실행되지 않는다. */
  checkCronEnabled: boolean;
  /** cluster_status_service.recompute() 가 기록한 종합 상태(핵심 번들+애드온+opt-in 심층
   *  점검 롤업). 원인 목록은 `GET /clusters/{id}/status-breakdown`. */
  status?: Status | null;
}

/** 항목 상세(`/checks/:itemId`) 의 클러스터별 한 행 — `GET /check-matrix/items/{itemId}/detail`. */
export interface CheckMatrixItemDetailCell extends CheckMatrixLastRun {
  clusterId: string;
  clusterName: string;
  status: Status | null;
  value: number | null;
  message?: string | null;
  checkedAt: string | null;
  cronExpr: string | null;
  scheduleEnabled: boolean;
}

/** `GET /check-matrix/items/{itemId}/detail` — 항목 상세 페이지(R-4 6차 라운드 4단계)의 진입 데이터. */
export interface CheckMatrixItemDetail {
  item: CheckMatrixItem;
  cells: CheckMatrixItemDetailCell[];
}

/** 클러스터 종합 상태 원인 1건 — `cluster_status_service.recompute()` 의 contributor. */
export interface ClusterStatusContributor {
  /** check_matrix = 클러스터 상태 반영을 켠 배치잡·플레이북·수동 입력 행(editId = 항목 id) */
  sourceType: 'core_bundle' | 'addon' | 'deep_check' | 'check_matrix';
  sourceRef?: string | null;
  name: string;
  status: Status;
  message?: string | null;
  checkedAt?: string | null;
  /** addon → Addon.id, deep_check → DeepCheckDefinition.id, core_bundle → null */
  editId?: string | null;
}

/** `GET /clusters/{id}/status-breakdown` 응답. */
export interface ClusterStatusBreakdown {
  clusterId: string;
  status: Status | null;
  contributors: ClusterStatusContributor[];
}

export interface CheckMatrixGrid {
  items: CheckMatrixItem[];
  clusters: CheckMatrixGridCluster[];
  /** cells[itemId][clusterId] */
  cells: Record<string, Record<string, CheckMatrixCell>>;
  /** cron 을 해석하는 기준 시간대(디스패처와 동일, 예: Asia/Seoul) */
  timezone?: string;
}

export interface CheckMatrixHistoryPoint {
  checkedAt: string;
  status: Status;
  value: number | null;
}

export interface CheckMatrixHistoryChange {
  checkedAt: string;
  status: Status;
  message?: string | null;
}

export interface CheckMatrixHistory {
  points: CheckMatrixHistoryPoint[];
  changes: CheckMatrixHistoryChange[];
}

export interface CheckMatrixSettings {
  retentionDays: number;
}

/** 런북 명령 1건 — 실제로 대상 클러스터에 나가는 호출. */
export interface CheckMatrixRunbookCommand {
  /** kubectl = 서브프로세스 · k8s_api = python SDK · http = 직접 호출 · ssh = SSH(batch_job 포함) ·
   *  ansible = ansible-playbook 서브프로세스 · db = PEP DB 전용 */
  kind: 'kubectl' | 'k8s_api' | 'http' | 'ssh' | 'ansible' | 'db';
  command: string;
  description: string;
  /** false = 대상에 변경을 일으킬 수 있는 명령 */
  readonly: boolean;
}

/**
 * 런북에 표시할 설정값 1건.
 *
 * dict 가 아니라 `{name, value}` 리스트인 이유 — api.ts 응답 인터셉터가 모든 JSON **키**를
 * camelCase 로 바꾸기 때문이다. 파라미터 이름(`label_selector` 등)은 운영자가 Ops Checks
 * 화면에서 그대로 입력해야 하는 값이라 변환되면 안 되므로, 백엔드가 이름을 값 자리에 담아 보낸다.
 */
export interface CheckMatrixRunbookInput {
  group: string;
  name: string;
  value: string;
}

/** 소스 설정 편집 폼용 필드 명세 — deep check spec 의 threshold/param 필드. */
export interface CheckMatrixFieldSpec {
  group: 'thresholds' | 'params';
  name: string;
  type: 'int' | 'float' | 'string' | 'boolean' | 'list';
  label: string;
  help?: string | null;
}

/** 소스 설정 저장 요청 1건 — 값은 문자열로 보내고 서버가 타입을 강제한다(빈 값 = 기본값 복귀). */
export interface CheckMatrixSourceConfigEntry {
  group: string;
  name: string;
  value: string;
}

/** 셀(항목 × 클러스터)의 실행 계획 — "이 점검이 내 클러스터에서 무슨 일을 하는가". */
export interface CheckMatrixRunbook {
  itemId: string;
  itemName: string;
  clusterId: string;
  clusterName: string;
  sourceType: CheckMatrixSourceType;
  sourceRef?: string | null;
  /** 이 클러스터에서 해석된 실제 실행 대상(정의/애드온). 없으면 null */
  target?: string | null;
  runnable: boolean;
  blockedReason?: string | null;
  /** deep_check: 해석된 점검 정의 id — 소스 설정 편집 대상 */
  definitionId?: string | null;
  /** 'global' = 같은 점검 종류의 모든 행/클러스터가 공유 (UI 경고 필요)
   *  'item'   = 이 행 전용 정의 — 다른 행은 영향받지 않는다 (커스텀 카드)
   *  'cluster'= 이 클러스터 전용 오버라이드 */
  definitionScope?: 'cluster' | 'global' | 'item' | null;
  /** addon: 해석된 애드온 인스턴스 id */
  addonId?: string | null;
  /** 이 화면에서 params/thresholds(또는 addon config) 수정 가능 여부 */
  configEditable: boolean;
  /** 편집 폼 라벨/타입/도움말 (deep_check 만) */
  fieldSpecs: CheckMatrixFieldSpec[];
  steps: DeepCheckStepPlanItem[];
  commands: CheckMatrixRunbookCommand[];
  inputs: CheckMatrixRunbookInput[];
  notes: string[];
  kubectlPrefix?: string | null;
}

export type CheckMatrixTrigger =
  | 'cron' | 'manual_cell' | 'manual_cluster' | 'manual_item' | 'manual_entry';
export type CheckMatrixRunState = 'queued' | 'running' | 'success' | 'failed' | 'skipped' | 'cancelled';

/** POST /check-matrix/runs/{id}/cancel · /batches/{id}/cancel */
export interface CheckMatrixCancelResult {
  cancelled: number;
  wasRunning: number;
  runIds: string[];
  revokeErrors: string[];
}

/** 실제로 실행된 명령 1건 — 런북(설계)과 대조하는 실측값. */
export interface CheckMatrixExecutedCommand {
  kind: string;
  command: string;
  exitCode?: number | null;
  durationMs?: number;
  stdout?: string;
  stderr?: string;
  truncated?: boolean;
}

/** 수행 로그 1건. 목록 응답에는 상세(steps/commands/runbook)가 빠져 있다. */
export interface CheckMatrixRun {
  id: string;
  batchId?: string | null;
  itemId: string;
  clusterId: string;
  itemName?: string | null;
  clusterName?: string | null;
  trigger: CheckMatrixTrigger;
  triggeredBy?: string | null;
  runState: CheckMatrixRunState;
  status?: Status | null;
  value?: number | null;
  message?: string | null;
  error?: string | null;
  durationMs?: number | null;
  queuedAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  /** 셀 실행 응답 전용 — true 면 이미 대기/실행 중이던 수행을 돌려받은 것(새로 만들지 않음). */
  deduplicated?: boolean;
}

export interface CheckMatrixRunDetail extends CheckMatrixRun {
  steps: DeepCheckExecStep[];
  stepPlan: DeepCheckStepPlanItem[];
  commands: CheckMatrixExecutedCommand[];
  runbook?: CheckMatrixRunbook | null;
  /** 실행 진행 로그 — 대기열 등록·실행 시작·대상 해석·단계·마감이 시각과 함께 실시간으로 쌓인다. */
  logLines?: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  details: Record<string, any>;
}

export interface CheckMatrixRunList {
  total: number;
  limit: number;
  offset: number;
  runs: CheckMatrixRun[];
}

/** 일괄 수행(클러스터 열 / 항목 행) 큐잉 결과. */
export interface CheckMatrixBatchResult {
  batchId: string;
  total: number;
  queued: number;
  /** 이미 대기/실행 중이라 새로 큐잉하지 않은 셀 수 */
  skipped?: number;
  errors: string[];
  runIds: string[];
  activeRunIds?: string[];
  /** 항목(행) 실행 — 실행 권한이 있어 대상이 된 클러스터 수 */
  clusterCount?: number;
}

// ── 스키마 점검 (모델 vs 실제 DB 드리프트) ──────────────────────────────────
/** 드리프트 1건. repairable=false 면 자동 복구 대상이 아니라 사람이 판단해야 한다. */
export interface SchemaDriftIssue {
  /** missing_table = 테이블 없음 · missing_column = 컬럼 없음 · not_null_drift = 레거시 NOT NULL ·
   *  orphan_not_null_column = 모델에 없는 DB 전용 컬럼이 NOT NULL+기본값 없음(모든 저장 실패) */
  kind: 'missing_table' | 'missing_column' | 'not_null_drift' | 'orphan_not_null_column' | 'inspect_failed';
  table: string;
  column?: string | null;
  detail: string;
  repairable: boolean;
}

/** 부팅 시 자동 복구(NOT NULL 완화)가 실제로 돌았는지 — 로그 없이 확인하기 위한 것. */
export interface SchemaBootRepair {
  ran: boolean;
  /** 감지된 대상 ("table.column") */
  detected?: string[];
  /** 실제로 완화된 건수 */
  relaxed?: number;
  /** 락 경합 등으로 실패한 항목 */
  failures?: { target: string; error: string }[];
}

export interface SchemaHealthReport {
  healthy: boolean;
  checkedTables: number;
  checkedColumns: number;
  issueCount: number;
  issues: SchemaDriftIssue[];
  bootRepair?: SchemaBootRepair;
}

export interface SchemaRepairAction extends SchemaDriftIssue {
  sql?: string;
  executed?: boolean;
  reason?: string;
  error?: string;
}

export interface SchemaRepairResult {
  dryRun: boolean;
  detected: number;
  applied: SchemaRepairAction[];
  skipped: SchemaRepairAction[];
  errors: SchemaRepairAction[];
  /** 복구 후 남은 드리프트 수. dryRun 이면 null. */
  remaining: number | null;
}

// ── 업무 등록 시 Jira + Confluence 동시 생성 (프로비저닝) ────────────────────────
export interface JiraIssueLookupItem {
  key: string;
  summary: string;
}

export interface JiraIssueLookupResult {
  status: 'ok' | 'offline' | 'error';
  detail: string;
  items: JiraIssueLookupItem[];
}

/** 담당자 선택 드롭다운 후보 — 본인 Jira 계정을 연동해 매핑 가능한 PEP 사용자만 나온다. */
export interface AssignableUser {
  username: string;
  displayName: string;
  isSelf: boolean;
}

export interface ProvisionDefaults {
  jiraEnabled: boolean;
  confluenceEnabled: boolean;
  projectKey: string;
  issueType: string;
  priority: string;
  labels: string[];
  components: string[];
  summary: string;
  description: string;
  spaceKey: string;
  parentPageId: string;
  pageTitle: string;
  reporter: string;
  detail: string;
  /** Jira 계층 — epicKey = Epic Link, parentKey = Sub-task 의 상위 이슈. */
  epicKey: string;
  parentKey: string;
  /** issueType='Epic' 생성 시 쓸 "Epic Name" 커스텀 필드 기본값(업무 제목으로 채움). */
  epicName: string;
  /** Confluence 문서 기여자(Contributor) 기본값 — 로그인 사용자 자신. */
  contributor: string;
  /** 담당자(assignee) 기본값 — 로그인 사용자 자신(본인 Jira 계정이 연동돼 있을 때만
   *  채워짐). assignableUsers 중에서 다른 PEP 사용자로 바꿀 수 있다. */
  assigneeUsername: string;
  assignableUsers: AssignableUser[];
  /** 기본값 출처 — 'user' 면 지난번 내가 쓴 조건을 불러온 것. */
  presetSource: 'none' | 'settings' | 'user';
}

export interface ProvisionRequest {
  workItemId: string;
  createJira?: boolean;
  createConfluence?: boolean;
  projectKey?: string;
  issueType?: string;
  priority?: string;
  labels?: string[];
  components?: string[];
  summary?: string;
  description?: string;
  epicKey?: string;
  parentKey?: string;
  /** issueType='Epic' 일 때만 쓰인다 — "Epic Name" 커스텀 필드 값. 미지정 시 summary 로 채운다. */
  epicName?: string;
  /** 담당자로 지정할 PEP 사용자명 — 미지정 시 로그인 사용자 자신. */
  assigneeUsername?: string;
  spaceKey?: string;
  /** 제목 검색 없이 기존 문서를 직접 지정 — 지정하면 이 문서를 그대로 갱신한다. */
  pageId?: string;
  parentPageId?: string;
  pageTitle?: string;
  pageBody?: string;
  /** Confluence 문서에 붙일 라벨 — Jira 쪽 labels 와 별개(문서 전용). */
  confluenceLabels?: string[];
  /** 문서 기여자 표시명 — 비우면 로그인 사용자 자신으로 채워진다. */
  contributor?: string;
  /** 이번에 쓴 기준 조건을 내 기본값으로 저장할지 (다음 등록에서 자동 채움). */
  rememberPreset?: boolean;
}

/** 페이지 ID → 제목 — 상위 페이지 ID 입력칸 mouseover 툴팁용 가벼운 단건 조회. */
export interface ConfluencePageInfo {
  status: 'ok' | 'offline' | 'error';
  detail: string;
  id: string;
  title: string;
  url: string;
}

export interface ConfluenceChildPage {
  id: string;
  title: string;
  url: string;
}

export interface ConfluenceChildPagesResult {
  status: 'ok' | 'offline' | 'error';
  detail: string;
  items: ConfluenceChildPage[];
}

export interface ProvisionResult {
  status: 'ok' | 'partial' | 'error' | 'offline';
  detail: string;
  jiraKey?: string | null;
  jiraUrl?: string | null;
  jiraDetail: string;
  confluencePageId?: string | null;
  confluenceUrl?: string | null;
  confluenceDetail: string;
  /** 실패 원인이 내 인증(토큰/세션) 문제인지 — true 면 재시도 전에 연결 설정을
   *  고칠 수 있는 카드를 보여준다(빈 필드 같은 입력값 문제와 구분). */
  jiraAuthIssue: boolean;
  confluenceAuthIssue: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Observability (관측 스택 지표 대시보드)
// ─────────────────────────────────────────────────────────────────────────────

/** 라벨 1쌍. 백엔드가 dict 대신 배열로 주는 이유는 axios 인터셉터의
 *  snake_case→camelCase 변환이 Prometheus 라벨명(`job_name` 등)을 훼손하기 때문이다. */
export interface LabelPair {
  k: string;
  v: string;
}

export type ObservabilityModuleStatus = 'active' | 'planned';
export type MetricState = 'ok' | 'warning' | 'critical' | 'unknown';
export type FetchStatus = 'ok' | 'error' | 'offline';
/** `partial` = 일부 소스(예: Prometheus)만 실패하고 나머지(Alertmanager) 결과는 있는 상태(D-183). */
export type DataSource = 'live' | 'snapshot' | 'offline' | 'partial';

/** 관측 조회 응답의 소스별 실패 사유(D-183) — 구버전 서버는 보내지 않는다. */
export interface ObservabilitySourceError {
  source: 'prometheus' | 'alertmanager' | 'push' | string;
  message: string;
}

/** 관측 조회 응답 공통 신선도 필드(D-183). 전부 optional — 구버전 서버 호환. */
export interface ObservabilityFreshness {
  errors?: ObservabilitySourceError[];
  /** push 스냅샷이 "오래됨" 기준(`stale_minutes`)보다 오래됐으면 true. */
  stale?: boolean;
  snapshotAgeSec?: number | null;
}

/** `GET/PUT /observability/settings` (PUT 은 admin). */
export interface ObservabilitySettings {
  staleMinutes: number;
}

/** 미리 조회 표본 — 라벨은 `{k,v}` 배열(권장) 또는 dict(키가 camelCase 로 바뀔 수 있음). */
export interface ObservabilityPreviewSample {
  labels: LabelPair[] | Record<string, string>;
  value: number | string | null;
}

/** `POST /observability/metrics/preview` 응답(D-186). */
export interface ObservabilityPreviewResult {
  ok: boolean;
  resultType?: string | null;
  samples: ObservabilityPreviewSample[];
  /** 잘리기 전 전체 시리즈 수(서버는 표본을 최대 20개만 돌려준다). */
  seriesCount?: number | null;
  error?: string | null;
  durationMs?: number | null;
}

export interface ObservabilityModule {
  id: string;
  key: string;
  label: string;
  description?: string | null;
  icon?: string | null;
  status: ObservabilityModuleStatus;
  enabled: boolean;
  sortOrder: number;
  metricCount: number;
}

export interface ObservabilityMetric {
  id: string;
  moduleKey: string;
  key: string;
  label: string;
  category: string;
  promql: string;
  unit: string;
  displayType: string;
  thresholds?: string | null;
  invert: boolean;
  help?: string | null;
  docUrl?: string | null;
  sortOrder: number;
  enabled: boolean;
}

export interface ObservabilityMetricInput {
  moduleKey: string;
  key: string;
  label: string;
  category: string;
  promql: string;
  unit: string;
  displayType: string;
  thresholds?: string | null;
  invert: boolean;
  help?: string | null;
  docUrl?: string | null;
  sortOrder: number;
  enabled: boolean;
}

export interface ObservabilityMetricValue {
  metricId: string;
  key: string;
  label: string;
  category: string;
  unit: string;
  displayType: string;
  thresholds?: string | null;
  invert: boolean;
  help?: string | null;
  docUrl?: string | null;
  promql: string;
  state: MetricState;
  value?: number | null;
  labels: LabelPair[];
  seriesCount: number;
  status: FetchStatus;
  error?: string | null;
}

export interface ObservabilityMetricValuesResponse extends ObservabilityFreshness {
  module: string;
  clusterId?: string | null;
  source: DataSource;
  collectedAt?: string | null;
  detail?: string | null;
  data: ObservabilityMetricValue[];
}

export interface PromRule {
  group: string;
  file?: string | null;
  name: string;
  type: string;
  state?: string | null;
  severity?: string | null;
  duration?: number | null;
  query: string;
  health?: string | null;
  lastError?: string | null;
  evaluationTime?: number | null;
  lastEvaluation?: string | null;
  activeAlerts: number;
  labels: LabelPair[];
  annotations: LabelPair[];
}

export interface PromTarget {
  job: string;
  instance: string;
  health: string;
  scrapePool?: string | null;
  scrapeUrl?: string | null;
  lastScrape?: string | null;
  lastScrapeDuration?: number | null;
  lastError?: string | null;
  labels: LabelPair[];
}

export interface PromActiveAlert {
  alertname: string;
  state: string;
  severity?: string | null;
  namespace?: string | null;
  resource?: string | null;
  summary?: string | null;
  activeAt?: string | null;
  value?: string | null;
  origin: string;
  labels: LabelPair[];
  annotations: LabelPair[];
}

export interface PromViewResponse extends ObservabilityFreshness {
  clusterId?: string | null;
  source: DataSource;
  collectedAt?: string | null;
  detail?: string | null;
  rules: PromRule[];
  targets: PromTarget[];
  alerts: PromActiveAlert[];
}


// ── LLM 게이트웨이 설정 (Settings → AI/LLM) ───────────────────────────
// 주의: axios 인터셉터가 응답 키를 snake→camel 로 변환하므로 여기 타입은 camelCase.
// routing 의 purpose 키도 응답에서는 camelCase 가 된다 (요청 시 자동 역변환).

export type LlmProviderType = 'ollama' | 'openai_compat';

export interface LlmProfile {
  name: string;
  provider: LlmProviderType;
  baseUrl: string;
  model: string;
  /** "credential:<name>" | "env:<VAR>" | "" — 키 원문은 절대 오가지 않는다 */
  apiKeyRef: string;
  timeoutSeconds: number;
  maxConcurrency: number;
  enabled: boolean;
  // ── 게이트웨이(HTTPRoute/Ingress) 뒤 모델 서버용 고급 옵션 — 생략 시 서버 기본값 ──
  /** OpenAI 호환 API 접두사(기본 "/v1", "" = 게이트웨이가 이미 붙임) */
  apiPath?: string;
  tlsVerify?: boolean;
  /** 파드 안 CA 번들 경로(사내 CA) */
  caBundle?: string;
  /** HTTP(S)_PROXY / NO_PROXY 환경변수 사용 */
  useEnvProxy?: boolean;
  /** Host 헤더 덮어쓰기 — IP 로 붙되 HTTPRoute hostnames 로 매칭 */
  hostHeader?: string;
  authHeader?: string;
  /** "" 이면 키 원문만 보낸다 */
  authScheme?: string;
  /** 비밀 아닌 추가 헤더(HTTPRoute 헤더 매칭 등) */
  extraHeaders?: LlmExtraHeader[];
}

export interface LlmExtraHeader {
  name: string;
  value: string;
}

export interface LlmProfileModels {
  data: string[];
  /** 목록 조회 실패 사유(HTTP 코드·TLS·프록시 등) */
  error?: string | null;
}

export interface LlmRoute {
  primary: string;
  fallback: string | null;
  /** 용도별 모델 — LiteLLM 처럼 한 프로필에 여러 모델이 있을 때. 비우면 프로필 기본 모델 */
  primaryModel?: string;
  fallbackModel?: string;
}

export interface LlmSettings {
  language: 'ko' | 'en';
  analyzerBackend: 'claude' | 'local_llm' | 'rule_based';
  embeddingModel: string;
  profiles: LlmProfile[];
  routing: Record<string, LlmRoute>;
  /** 근거 검색(RAG) — 서버 기본: hybrid · 재작성 켬 · 재순위 끔 */
  rag?: LlmRagSettings;
  chatMemory?: { summarize: boolean };
}

export type LlmRagMode = 'hybrid' | 'vector' | 'keyword';

export interface LlmRagSettings {
  mode: LlmRagMode;
  queryRewrite: boolean;
  rerank: boolean;
}

export interface LlmHealthEntry {
  profile: string;
  provider: LlmProviderType;
  enabled: boolean;
  baseUrl: string;
  status: 'online' | 'offline';
  model: string;
  detail: string;
  latencyMs: number;
  /** Ollama 전용 — 설정 모델이 서버에 있는지(자동 해석 포함). */
  modelReady?: boolean;
  /** 설정 모델명이 정확히 없어 서버 모델로 자동 해석된 이름. */
  resolvedModel?: string;
  availableModels?: string[];
  hint?: string;
}

/** `POST /llm/diagnose` (SSE) 의 단계 결과 한 행. */
export interface LlmDiagnoseCheck {
  name: string;
  label: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
  hint: string;
  elapsedMs: number | null;
}

export interface LlmDiagnoseResult {
  profile: string;
  provider: LlmProviderType;
  baseUrl: string;
  model: string;
  resolvedModel: string | null;
  availableModels: string[];
  ok: boolean;
  checks: LlmDiagnoseCheck[];
}

export interface LlmTestResult {
  status: string;
  latencyMs: number;
  model: string;
  answerPreview: string;
  error: string | null;
}

export interface LlmCredentialSummary {
  name: string;
  hint: string;
  createdAt: string | null;
}

export interface LlmUsageBucket {
  profile: string;
  purpose: string;
  bucket: string; // YYYYMMDDHH (UTC)
  count: number;
  errors: number;
  avgLatencyMs: number;
  promptTokens: number;
  completionTokens: number;
}

// ── K8S 이벤트 AI 자동 분석 (Phase 2) ───────────────────────────────────────

export interface LlmAnalysisScopeRule {
  id: string;
  priority: number;
  enabled: boolean;
  sources: Array<'k8s_event'>;
  clusterId: string | null;
  namespacePattern: string;
  alertnamePattern: string;
  severityMin: 'info' | 'warning' | 'critical';
  maxPerHour: number;
  notifyAnalysis: boolean;
  includeLogs: boolean;
}

export interface LlmAnalysisScope {
  enabled: boolean;
  debounceSeconds: number;
  globalMaxPerHour: number;
  rules: LlmAnalysisScopeRule[];
}

export interface AlertIncidentAnalysis {
  id: string;
  alertEventId: string | null;
  k8sEventId: string | null;
  clusterId: string | null;
  namespace: string | null;
  resource: string | null;
  trigger: 'alert' | 'k8s_event' | 'manual';
  status: 'queued' | 'running' | 'done' | 'failed' | 'skipped';
  severity: string | null;
  rootCause: string | null;
  suggestedActions: string[];
  relatedRunbooks: string[];
  confidence: number | null;
  /** 대체 결과 여부(서버 판정). null·없음 = 컬럼 도입 전 레코드 — 화면이 confidence 0 으로 보조 판정한다. */
  degraded?: boolean | null;
  citations: RagCitation[];
  analyzedBy: string | null;
  matchedRuleId: string | null;
  durationMs: number | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

// ── 홈/네비게이션 개인화 (user_settings 의 home_prefs 키) ─────────────────────
export interface HomePrefs {
  defaultHomeTab?: 'work' | 'platform' | null;
  pinnedPaths: string[];
  /** R-6 i18n 2단계 — 표시 언어(서버 저장, 기기/브라우저를 넘어 따라온다). */
  locale?: 'ko' | 'en' | null;
  /** 바탕 테마·강조색 — 서버 원천(기기를 넘어 따라옴). null = 아직 저장 안 됨. hooks/useThemeSync 가 맞춘다. */
  theme?: string | null;
  accent?: 'blue' | 'teal' | 'green' | 'amber' | 'coral' | 'violet' | null;
  /** 사이드바/상단바 "SaaS 앱" 실효 목록 — leaf 경로 + "back"/"favorites", 설치 순서 = 표시 순서.
   *  installedAppsCustomized 가 false 면 조직 기본값(Settings 에서 admin 편집)을 그대로 보여준 것이다. */
  installedApps: string[];
  /** true = 사용자가 직접 고른 목록, false = 조직 기본값을 따름. */
  readonly installedAppsCustomized?: boolean;
  /** 서버 관리 레이아웃 버전(읽기 전용) — 부팅 이관 대상 판정용. 0 = 이관 전 행. */
  readonly layoutVersion?: number;
}

export type HomePrefsUpdate = Partial<Omit<HomePrefs, 'layoutVersion' | 'installedAppsCustomized'>> & {
  /** 원자적 델타 연산 — 서버가 행 잠금 아래에서 현재 목록에 적용한다(동시 편집에도 유실 없음). */
  installedAppsAdd?: string[];
  installedAppsRemove?: string[];
  /** true = 사용자 지정 목록을 버리고 조직 기본값을 따름. */
  installedAppsReset?: boolean;
  /** 순서 변경 — id 를 before 앞으로(before 없으면 맨 끝). 한 항목만 옮기는 원자적 연산. */
  installedAppsMove?: { id: string; before?: string | null };
};

// ── K8S 접근 권한 (RBAC) — /k8s-rbac ────────────────────────────────────────
// 개발자가 자기 LOCAL kubectl 로 클러스터에 붙어 배포·로그 조회를 하려면
// ServiceAccount + (Cluster)Role + Binding + kubeconfig 가 한 세트로 필요하다.

export interface RbacPolicyRule {
  apiGroups: string[];
  resources: string[];
  verbs: string[];
  resourceNames: string[];
  nonResourceUrls: string[];
}

export interface RbacNamespace {
  name: string;
  status: string;
  labels: Record<string, string>;
  createdAt: string | null;
}

export interface RbacBindingSummary {
  kind: string;
  name: string;
  namespace: string | null;
  roleKind: string;
  roleName: string;
}

export interface RbacServiceAccount {
  name: string;
  namespace: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  secrets: string[];
  createdAt: string | null;
  bindings: RbacBindingSummary[];
  managedByPep: boolean;
}

export interface RbacRole {
  name: string;
  namespace: string | null;
  scope: 'namespace' | 'cluster';
  rules: RbacPolicyRule[];
  ruleCount: number;
  labels: Record<string, string>;
  createdAt: string | null;
  builtin: boolean;
}

export interface RbacSubject {
  kind: 'ServiceAccount' | 'User' | 'Group';
  name: string;
  namespace: string | null;
  apiGroup: string | null;
}

export interface RbacBinding {
  kind: 'RoleBinding' | 'ClusterRoleBinding';
  name: string;
  namespace: string | null;
  roleKind: string;
  roleName: string;
  subjects: RbacSubject[];
  labels: Record<string, string>;
  createdAt: string | null;
  builtin: boolean;
}

export type RbacBindingMode =
  | 'clusterrole-rolebinding'
  | 'role-per-namespace'
  | 'clusterrole-clusterrolebinding';

export interface RbacPreset {
  key: string;
  name: string;
  summary: string;
  description: string;
  recommendedBindingMode: RbacBindingMode;
  risk: 'low' | 'medium' | 'high';
  rules: RbacPolicyRule[];
}

export interface RbacBindingModeInfo {
  key: RbacBindingMode;
  name: string;
  description: string;
}

export interface RbacPresetCatalog {
  presets: RbacPreset[];
  bindingModes: RbacBindingModeInfo[];
}

export interface RbacAccessReviewEntry {
  label: string;
  namespace: string | null;
  verb: string | null;
  resource: string | null;
  subresource: string | null;
  allowed: boolean;
  reason: string | null;
}

export interface RbacCreatedObject {
  kind: string;
  name: string;
  namespace: string | null;
}

export interface RbacProvisionRequest {
  namespace: string;
  serviceAccount: string;
  extraNamespaces: string[];
  bindingMode: RbacBindingMode;
  rules: RbacPolicyRule[];
  roleName?: string | null;
  bindingName?: string | null;
  presetKey?: string | null;
  createNamespace: boolean;
  verify: boolean;
  issueKubeconfig: boolean;
  longLivedToken: boolean;
  tokenTtlSeconds: number;
  dryRun: boolean;
}

export interface RbacKubeconfigResult {
  kubeconfig: string;
  expiresAt: string | null;
  mode: string;
  server: string;
  namespace: string;
  serviceAccount: string;
}

// ── 멀티테넌시 1단계: 테넌트 · 멤버 · 클러스터 바인딩 (Settings ▸ 테넌트) ──────────
export type ClusterAccessLevel = 'read' | 'operate';

// 사용자별 클러스터 권한 직접 지정 (Settings ▸ 클러스터 권한, routers/cluster_access_grants.py)
// 'none' = 숨김. 직접 지정이 테넌트 판정보다 우선한다.
export type ClusterGrantLevel = 'none' | ClusterAccessLevel;

export interface ClusterAccessRow {
  clusterId: string;
  clusterName: string;
  /** 직접 지정 값 — null 이면 지정 없음(테넌트·기본 규칙에 따름) */
  grant: ClusterGrantLevel | null;
  /** 실제 적용 — null 이면 숨김 */
  effective: ClusterAccessLevel | null;
  /** 그 사용자 역할에 지정된 값(역할별 지정) — null 이면 없음 */
  roleGrant: ClusterGrantLevel | null;
  /** 'admin' | 'grant' | 'role:<역할>' | 'tenant:<이름>' | 'restricted' | 'open' */
  source: string;
  /** 전역 역할이 viewer 라 편집 범위여도 실행할 수 없음 */
  roleLimited: boolean;
}

export interface UserClusterAccess {
  userId: string;
  username: string | null;
  displayName: string | null;
  role: string;
  clusters: ClusterAccessRow[];
}

export interface ClusterGrantSummary {
  userId: string;
  grants: number;
}

export interface ClusterGrantChange {
  userId: string;
  clusterId: string;
  /** null = 지정 해제 */
  access: ClusterGrantLevel | null;
}

// 역할별 클러스터 권한 지정 (Settings ▸ 클러스터 권한 ▸ 역할별). admin 은 대상이 아니다.
// 판정 순서: 사용자 직접 지정 → 역할 지정 → 테넌트·기본 규칙.
export type ClusterGrantRole = 'operator' | 'viewer';

export interface RoleGrantClusterRow {
  clusterId: string;
  clusterName: string;
  /** 역할 → 지정 값. 지정 없는 역할은 키가 없다. */
  grants: Partial<Record<ClusterGrantRole, ClusterGrantLevel>>;
  /** 제한된 클러스터(테넌트 바인딩 또는 사용자 읽기·편집 지정) — 역할 「기본」이면 숨김 */
  restricted: boolean;
}

export interface RoleGrantRoleSummary {
  role: ClusterGrantRole;
  users: number;
  grants: number;
}

export interface ClusterRoleGrants {
  roles: RoleGrantRoleSummary[];
  clusters: RoleGrantClusterRow[];
}

export interface ClusterRoleGrantChange {
  role: ClusterGrantRole;
  clusterId: string;
  /** null = 지정 해제 */
  access: ClusterGrantLevel | null;
}

export interface TenantMember {
  userId: string;
  username?: string | null;
  displayName?: string | null;
  role?: string | null;
}

export interface TenantClusterBinding {
  clusterId: string;
  access: ClusterAccessLevel;
  clusterName?: string | null;
}

export interface TenantBrief {
  id: string;
  name: string;
}

/** 테넌트 LLM 라우팅 오버라이드 — purpose(camelCase) → 프로필 이름 (멀티테넌시 4단계). */
export type TenantLlmRouting = Record<string, { primary?: string | null; fallback?: string | null }>;

export interface TenantLlmUsage {
  tenantId: string;
  tenantName?: string | null;
  count: number;
  errors: number;
  promptTokens: number;
  completionTokens: number;
}

export interface Tenant {
  id: string;
  name: string;
  description?: string | null;
  members: TenantMember[];
  bindings: TenantClusterBinding[];
  llmRouting?: TenantLlmRouting;
  /** 멀티테넌시 5단계 — 백그라운드 실행 동시성 상한 (null = 제한 없음) */
  maxConcurrentRuns?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** 테넌트 실행 슬롯 한 칸 — 실행 중 또는 대기 중인 백그라운드 실행 */
export interface TenantRunSlotEntry {
  kind?: string | null;
  ref?: string | null;
  label?: string | null;
  clusterId?: string | null;
  clusterName?: string | null;
  since?: string | null;
}

export interface TenantRunSlots {
  tenantId: string;
  tenantName: string;
  limit?: number | null;
  /** false 면 Redis 미가용 — 상한이 적용되지 않는 상태 */
  available: boolean;
  running: TenantRunSlotEntry[];
  waiting: TenantRunSlotEntry[];
}

/** Settings → 접근 제어 — viewer 의 /clusters 응답에서 망 구성 정보를 숨길지 (admin 전용 편집). */
export interface ClusterViewerMaskSetting {
  enabled: boolean;
}

/** Settings → 접근 제어 — 클러스터 API 엔드포인트 허용 대역(CIDR·호스트명). 비어 있으면 제한 없음. */
export interface ClusterEndpointAllowlist {
  entries: string[];
}

// ── 일일 리포트 (공개 페이지 `/daily-report`) ──────────────────────────────────
export type DailyReportRankBy = 'cpu_rate' | 'mem_rate' | 'cpu_slack' | 'mem_slack';

/** NS 담당자 — 규칙(rule) 또는 NS 라벨(label:<키>) 에서 온다. */
export interface NsOwner {
  owner: string;
  contact: string | null;
  source: string;
}

export interface DailyReportClusters {
  clusters: { id: string; name: string }[];
  accessMode?: 'open' | 'link';
  linkExpiresAt?: string | null;
  today: string;
  minDate: string;
  retentionDays: number;
  topN: number;
  timezone: string;
}

/** 자원 하나(CPU=millicores, MEM=bytes)의 당일 집계. rate* 는 사용량/request 비율(0~). */
export interface DailyReportResource {
  req: number;
  lim: number;
  useAvg: number | null;
  useMin: number | null;
  useMax: number | null;
  rateAvg: number | null;
  rateMin: number | null;
  rateMax: number | null;
  slack: number | null;
}

export interface DailyReportItem {
  rank: number;
  namespace: string;
  samples: number;
  usageSamples: number;
  pods: number | null;
  cpu: DailyReportResource;
  mem: DailyReportResource;
  /** 예정 — GPU 수집 경로가 붙기 전까지 항상 null */
  gpu: { req: number | null; lim: number | null };
  owner?: NsOwner | null;
  /** 기간 리포트에서만 — 기간 중 데이터가 있던 일수 */
  days?: number;
}

export interface DailyReportPeriod {
  cluster: { id: string; name: string };
  period: 'week' | 'month';
  start: string;
  end: string;
  daysWithData: number;
  rankBy: DailyReportRankBy;
  topN: number;
  rankedTotal: number;
  series: {
    date: string;
    namespaces: number;
    cpuReq: number;
    cpuUse: number | null;
    cpuRate: number | null;
    memReq: number;
    memUse: number | null;
    memRate: number | null;
  }[];
  items: DailyReportItem[];
}

export interface NsOwnersSettings {
  rules: { pattern: string; owner: string; contact?: string | null; clusterId?: string | null }[];
  labelKeys: string[];
  showContact: boolean;
  labelCache?: Record<string, { updatedAt: string | null; count: number }>;
}

export type PublicSharePage = 'all' | 'daily_report' | 'external_services';

export interface PublicShareLink {
  id: string;
  label: string;
  page: PublicSharePage;
  clusterIds: string[];
  tokenPrefix: string;
  expiresAt: string;
  createdBy: string | null;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  useCount: number;
  state: 'active' | 'expired' | 'revoked';
  /** 발급 응답에서만 — 원문 토큰(이후 다시 볼 수 없다) */
  token?: string;
}

export interface DailyReport {
  cluster: { id: string; name: string };
  date: string;
  timezone: string;
  isToday: boolean;
  source: 'live' | 'rollup' | 'backfill' | 'none';
  computedAt: string | null;
  minDate: string;
  maxDate: string;
  rankBy: DailyReportRankBy;
  topN: number;
  rankedTotal: number;
  noUsageNamespaces: number;
  thresholds: { minCpuReqM: number; minMemReqB: number; excludeSystemNamespaces: boolean };
  summary: {
    namespaces: number;
    pods: number;
    samples: number;
    cpu: { req: number; lim: number; useAvg: number | null; rateAvg: number | null };
    mem: { req: number; lim: number; useAvg: number | null; rateAvg: number | null };
  };
  items: DailyReportItem[];
}

/** 검색 결과 행 — rank 는 비효율 랭킹 순위(랭킹 대상 아니면 null), match 는 무엇이 걸렸는지. */
export interface DailyReportSearchItem extends Omit<DailyReportItem, 'rank'> {
  rank: number | null;
  match: {
    namespace: boolean;
    owner?: boolean;
    workloadMatches: number;
    workloads: { kind: string; name: string; pods: string[]; podMatches: number }[];
  };
}

export interface DailyReportSearch {
  q: string;
  date: string;
  rankBy: DailyReportRankBy;
  source: DailyReport['source'];
  total: number;
  items: DailyReportSearchItem[];
}

export interface DailyReportSettings {
  publicEnabled: boolean;
  retentionDays: number;
  topN: number;
  minCpuReqM: number;
  minMemReqB: number;
  excludeSystemNamespaces: boolean;
  publicClusterIds: string[];
  accessMode: 'open' | 'link';
}

// ── 외부 서비스 (공개 페이지 `/external-services`) ─────────────────────────────
export type ExternalServiceKind = 'Ingress' | 'LoadBalancer' | 'ExternalIP' | 'NodePort';

export interface ExternalServiceEntry {
  kind: ExternalServiceKind;
  namespace: string;
  name: string;
  /** 외부 IP(NodePort 는 null — 노드 주소 × port) */
  ip: string | null;
  /** LoadBalancer 가 IP 대신 주는 호스트명(클라우드 LB) */
  hostname: string | null;
  /** Ingress rule 에 선언된 도메인 */
  host: string | null;
  port: number;
  protocol: string;
  scheme: 'http' | 'https' | null;
  portName: string | null;
  target: string | null;
  paths: string[];
  serviceType: string | null;
  /** IP → 도메인 역조회 결과(nslookup) */
  ptrNames: string[];
  ptrSource: 'ssh' | 'backend' | null;
  /** 도메인 정방향 검증 — 도메인의 A 레코드가 이 엔드포인트 IP 를 가리키는지. null = 검증 안 함 */
  fwd: {
    domain: string;
    status: 'match' | 'mismatch' | 'nxdomain';
    ips: string[];
    source: 'node' | 'backend' | null;
    checkedAt: string | null;
  } | null;
  /** 응답 확인 — TCP 연결 또는 (Ingress) Host 헤더를 실은 HTTP 요청. null = 확인 안 함 */
  probe: {
    reachable: boolean;
    method: 'tcp' | 'http';
    httpStatus: number | null;
    latencyMs: number | null;
    error: string | null;
    source: 'node' | 'backend' | null;
    checkedAt: string | null;
  } | null;
  /** TLS 인증서 — https Ingress 와 TLS 포트의 엔드포인트. daysLeft 는 조회 시점 기준. null = 대상 아님/확인 안 함 */
  tls: {
    level: 'ok' | 'warning' | 'critical' | 'expired' | 'error';
    notAfter: string | null;
    daysLeft: number | null;
    subjectCn: string | null;
    issuerCn: string | null;
    san: string[];
    hostMatch: boolean | null;
    error: string | null;
    source: 'node' | 'backend' | null;
    checkedAt: string | null;
  } | null;
  owner?: NsOwner | null;
  /** 최근 newBadgeDays 일 안에 새로 열린 엔드포인트 */
  isNew?: boolean;
}

export interface ExternalServiceChanges {
  cluster: { id: string; name: string };
  days: number;
  total: number;
  added: number;
  removed: number;
  items: {
    detectedAt: string;
    change: 'added' | 'removed';
    kind: string;
    namespace: string;
    name: string;
    address: string | null;
    host: string | null;
    port: number | null;
    scheme: string | null;
    by: string;
  }[];
}

export interface ExternalServicesView {
  cluster: { id: string; name: string };
  collectedAt: string | null;
  collectedBy?: string;
  resolver?: string | null;
  summary: { byKind: Record<string, number>; total: number; ips: number; resolved: number; issues?: number; tlsExpiring?: number } | null;
  tlsThresholds?: { warnDays: number; criticalDays: number };
  newBadgeDays?: number;
  error: string | null;
  entries: ExternalServiceEntry[];
  nodeIps: { name: string; internalIp: string | null; externalIp: string | null }[];
}

export interface ExternalServicesSettings {
  publicEnabled: boolean;
  publicClusterIds: string[];
  scheduleEnabled: boolean;
  scheduleCron: string;
  includeNodeport: boolean;
  excludeNamespaces: string[];
  backendPtr: boolean;
  dnsTimeoutSec: number;
  ptrCommand: string;
  checkSource: 'auto' | 'node' | 'backend';
  forwardCheck: boolean;
  fwdCommand: string;
  probeEnabled: boolean;
  probeHttp: boolean;
  probeTimeoutSec: number;
  probeMax: number;
  probeTcpCommand: string;
  probeHttpCommand: string;
  tlsCheck: boolean;
  tlsPorts: number[];
  tlsWarnDays: number;
  tlsCriticalDays: number;
  tlsCommand: string;
  accessMode: 'open' | 'link';
  changeRetentionDays: number;
  newBadgeDays: number;
}

// ── NS 마이그레이션 (개발 → 운영 클러스터) — /ns-migration ──────────────────────
export type NsMigKindGroup = 'base' | 'workload' | 'secret';
export interface NsMigKind { kind: string; apiVersion: string; group: NsMigKindGroup; label: string }
export interface NsMigKindCatalog { data: NsMigKind[]; defaultKinds: string[]; ruleTypes: NsMigRuleType[] }
export type NsMigRuleType = 'image_registry' | 'string' | 'replicas' | 'label';
export interface NsMigRule { type: NsMigRuleType; from: string; to: string; kind?: string | null; name?: string | null }
export interface NsMigOptions { keepNodePorts: boolean; forceConflicts: boolean }
export interface NsMigSpec {
  sourceClusterId: string; targetClusterId: string;
  sourceNamespace: string; targetNamespace: string;
  kinds: string[]; includeSecrets: boolean; rules: NsMigRule[]; options: NsMigOptions;
}
export interface NsMigProfile extends NsMigSpec { id: string; name: string; createdBy: string | null; updatedAt: string | null }
export type NsMigRunState = 'queued' | 'running' | 'succeeded' | 'failed' | 'partial';
export interface NsMigItem {
  kind: string; name: string; action: 'create' | 'update' | 'unchanged' | 'error';
  notes: string[]; diff: string; status: 'ok' | 'failed'; message: string;
}
export interface NsMigSkipped { kind: string; name: string; reason: string }
export interface NsMigSummary { create: number; update: number; unchanged: number; failed: number; skipped: number }
export interface NsMigRunStep {
  id: string; label: string; status: 'pending' | 'running' | 'success' | 'failed';
  detail?: string; startedMs?: number; durationMs?: number;
}
export interface NsMigRun {
  id: string; sourceClusterId: string; targetClusterId: string;
  sourceNamespace: string; targetNamespace: string;
  mode: 'plan' | 'apply'; dryRun: boolean; triggeredBy: string | null; runState: NsMigRunState;
  summary: NsMigSummary | null; error: string | null; steps: NsMigRunStep[];
  queuedAt: string | null; startedAt: string | null; finishedAt: string | null; durationMs: number;
  spec?: Partial<NsMigSpec>; logLines?: string; items?: { resources: NsMigItem[]; skipped: NsMigSkipped[] };
}

/** 자원 관리 요약 칩(Pod 오류·대기·request 미설정) 상세 팝업의 Pod 한 건. */
export interface AllocProblemPod {
  namespace: string;
  name: string;
  node: string | null;
  phase: string;
  /** 상태 사유(컨테이너 waiting reason·스케줄 실패 메시지 등). request 미설정 목록은 빈 문자열. */
  reason: string;
  restarts: number;
  ownerKind: string | null;
  ownerName: string | null;
  createdAt: string | null;
}
export interface AllocProblemPodsResponse {
  kind: 'error' | 'pending' | 'norequest';
  total: number;
  /** true 면 items 가 상한(500)에서 잘린 것 — total 이 전체 건수. */
  truncated: boolean;
  items: AllocProblemPod[];
}

// ── NS 선택 기억 (계정·클러스터별 마지막 선택 + 최근 선택 NS) ──────────────────────
export interface NsClusterPrefs {
  clusterId: string;
  /** 마지막 선택 — 비어 있으면 "전체 네임스페이스" */
  selected: string[];
  /** 최근 선택 NS, 최신이 앞 (개수는 recentLimit, 기본 3) */
  recent: string[];
}

export interface NsPrefs {
  recentLimit: number;
  clusters: NsClusterPrefs[];
}

// ── DC 인벤토리 (/dc-inventory) — 랙·장비·케이블·IPAM 물리 구간 대장 ─────────────────────
export type DcDeviceRole = 'server' | 'leaf' | 'spine' | 'super-spine' | 'fa-core' | 'mgmt' | 'patch';
export type DcDeviceStatus = 'planned' | 'active' | 'spare' | 'maintenance' | 'decommission';

export interface DcDevice {
  id: string;
  hostname: string;
  role: DcDeviceRole;
  status: DcDeviceStatus;
  deviceTypeId: string | null;
  deviceTypeModel: string | null;
  rackId: string | null;
  rackName: string | null;
  positionU: number | null;
  /** "U21-U22" — 장비가 차지하는 U 범위. 랙 안 위치가 정해지지 않았으면 null. */
  uRange: string | null;
  uHeight: number;
  face: 'front' | 'rear';
  serial: string | null;
  assetTag: string | null;
  clusterId: string | null;
  clusterName: string | null;
  k8sNodeName: string | null;
  /** 서버 운영 정보(자유 텍스트) — 서버 일괄 등록이 채운다. */
  serverConfig: string | null;
  environment: string | null;
  purpose: string | null;
  osVersion: string | null;
  networkConfig: string | null;
  redundancy: string | null;
  description: string | null;
  version: number;
}

export interface DcOverview {
  racks: number;
  devices: number;
  interfaces: number;
  cables: number;
  prefixes: number;
  ipAddresses: number;
  unrackedDevices: number;
  unconnectedInterfaces: number;
  /** 아직 DC 인벤토리 장비에 연결되지 않은 노드 서버스펙·인프라 노드 수. */
  unlinkedExisting: number;
}

export type DcImportAction = 'insert' | 'update' | 'error';
export interface DcImportRowError { column: string; code: string; message: string }
export interface DcImportChange { column: string; old: string | number | boolean | null; new: string | number | boolean | null }
export interface DcImportRow {
  /** Excel 행 번호(헤더가 1행). */
  row: number;
  key: string;
  action: DcImportAction;
  summary?: string;
  changes?: DcImportChange[];
  errors?: DcImportRowError[];
  warnings?: string[];
}
export interface DcImportSheet {
  name: string;
  total: number;
  insert: number;
  update: number;
  skip: number;
  error: number;
  rows: DcImportRow[];
  /** 응답에 싣는 행 수 상한에 걸려 일부만 실렸다(건수는 항상 전체). */
  truncated: boolean;
}
export interface DcImportResult {
  sha256: string;
  filename: string;
  ok: boolean;
  applied: boolean;
  batchId: string | null;
  summary: { insert: number; update: number; skip: number; error: number };
  sheets: DcImportSheet[];
  implicitCreated: string[];
  warnings: string[];
}

export type DcLinkCategory = 'linkable' | 'create' | 'mismatch' | 'duplicate_hostname';
export interface DcLinkItem {
  hostname: string;
  category: DcLinkCategory;
  specCount: number;
  infraNodeCount: number;
  clusters: string[];
  deviceId: string | null;
  existing: { serial: string | null; rack: string | null; rackUnit: string | null };
  diffs: { field: string; existing: string; device: string }[];
  defaultPrefer: 'existing' | 'device';
}
export interface DcLinkPreview {
  linked: number;
  counts: Record<DcLinkCategory, number>;
  items: DcLinkItem[];
}
export interface DcLinkResult {
  linked: number;
  failed: number;
  skipped: number;
  results: { hostname: string; status: 'linked' | 'created' | 'error'; error?: string; deviceId?: string }[];
}

// ── DC 인벤토리 토폴로지 (구간 · 클러스터 · 패브릭 계층 · 랙) ─────────────────────────────
export interface DcTopoSite { id: string; name: string; description: string | null; version: number }
export interface DcTopoZoneCluster { linkId: string; clusterId: string; name: string; status: string; note: string | null }
export interface DcTopoZone {
  id: string;
  siteId: string;
  name: string;
  zoneNo: number | null;
  description: string | null;
  version: number;
  clusters: DcTopoZoneCluster[];
  rackCount: number;
  deviceCount: number;
}
/** 패브릭 장비(FA 코어 0 · super-spine 1 · spine 2 · leaf 3). x·y 는 사용자가 끌어 놓은 위치(없으면 자동 배치). */
export interface DcTopoFabricNode {
  id: string;
  hostname: string;
  role: DcDeviceRole;
  tier: number;
  status: DcDeviceStatus;
  rackId: string | null;
  rackName: string | null;
  zoneId: string | null;
  clusterId: string | null;
  version: number;
  x: number | null;
  y: number | null;
  pinned: boolean;
}
export interface DcTopoRackDevice {
  id: string;
  hostname: string;
  role: DcDeviceRole;
  status: DcDeviceStatus;
  positionU: number | null;
  uHeight: number;
  face: 'front' | 'rear';
  uRange: string | null;
  clusterId: string | null;
}
export interface DcTopoRack {
  id: string;
  name: string;
  rackNo: number | null;
  rowId: string;
  rowName: string | null;
  zoneId: string | null;
  uHeight: number;
  usedU: number;
  version: number;
  devices: DcTopoRackDevice[];
  x: number | null;
  y: number | null;
  pinned: boolean;
}
/** logical = 화면에서 그은 연결, cable = 등록된 케이블에서 파생, both = 둘 다. */
export interface DcTopoEdge {
  upperId: string;
  lowerId: string;
  linkId: string | null;
  note: string | null;
  cableCount: number;
  kind: 'logical' | 'cable' | 'both';
}
export interface DcTopology {
  sites: DcTopoSite[];
  zones: DcTopoZone[];
  fabric: DcTopoFabricNode[];
  racks: DcTopoRack[];
  edges: DcTopoEdge[];
  unracked: { id: string; hostname: string; role: DcDeviceRole; status: DcDeviceStatus }[];
  ontology: {
    entities: { id: string; type: string; name: string }[];
    relationships: { source: string; type: string; target: string }[];
  };
}

/** 서버 일괄 등록 미리보기·확정 결과 — 전체 양식 결과에 "어느 열을 무엇으로 읽었는지" 와 자동 생성 위치가 붙는다. */
export interface DcServerImportResult extends DcImportResult {
  headerRow: number;
  columns: { column: string; field: string | null; label: string | null }[];
  createdLocations: string[];
}

// ── 노드 OS 파라미터 감시 (`/manager/clusters/:clusterId/os-param-watch`) ───────────────────
export type NodeParamOperator = 'any' | 'eq' | 'ne' | 'gte' | 'lte' | 'in';
export type NodeParamSeverity = 'info' | 'warning' | 'critical';

export interface NodeParamRule {
  id: string;
  clusterId: string | null;
  clusterName: string | null;
  param: string;
  operator: NodeParamOperator;
  expected: string | null;
  nodePattern: string | null;
  severity: NodeParamSeverity;
  checkPersistent: boolean;
  description: string | null;
  enabled: boolean;
  createdBy: string | null;
  updatedAt: string | null;
}
export type NodeParamRuleInput = Omit<NodeParamRule, 'id' | 'clusterName' | 'createdBy' | 'updatedAt'>;

export interface NodeParamRuleList {
  items: NodeParamRule[];
  operators: { value: NodeParamOperator; label: string }[];
}

export interface NodeParamStatus {
  param: string;
  runtime: string | null;
  persistent: string | null;
  persistentSource: string | null;
  severity: NodeParamSeverity;
  operator: NodeParamOperator;
  expected: string | null;
  ok: boolean;
  reason: string;
  persistedOk: boolean;
  reported: boolean;
  ruleIds: string[];
}

/** reporting = 정상 보고 · late = 주기의 3배 넘게 늦음 · offline = 무응답 알람 기준 초과. */
export type NodeParamAgentState = 'reporting' | 'late' | 'offline' | 'unknown';

export interface NodeParamNode {
  agentId: string;
  node: string;
  hostIp: string | null;
  agentVersion: string | null;
  state: NodeParamAgentState;
  lastSeenAt: string | null;
  lastSeenAgeSec: number | null;
  lastChangeAt: string | null;
  lastError: string | null;
  snapshotAt: string | null;
  violationCount: number;
  mismatchCount: number;
  params: NodeParamStatus[];
}

export interface NodeParamClusterState {
  clusterId: string;
  intervalSec: number;
  offlineMinutes: number;
  ruleCount: number;
  nodes: NodeParamNode[];
}

export interface NodeParamChange {
  id: string;
  node: string;
  param: string;
  oldValue: string | null;
  newValue: string | null;
  changeType: 'changed' | 'added' | 'removed';
  /** agent = 노드 에이전트 감지 · ssh = SSH 수집 비교(OS 파라미터 변경 점검) */
  source: string;
  lastUnchangedAt: string | null;
  detectedAt: string | null;
}

export interface NodeParamSettings {
  intervalSec: number;
  offlineMinutes: number;
  agentImage: string;
  agentNamespace: string;
  ingestBaseUrl: string;
  tlsVerify: boolean;
  tokenConfigured: boolean;
}

export interface NodeParamManifest {
  yaml: string;
  apiBaseUrl: string;
  apiBaseUrlFromSettings: boolean;
  tokenConfigured: boolean;
}

// ── containerd 설정 수집 (`POST /clusters/{id}/collect-containerd-config`) ─────────
export interface ContainerdConfigCollectRequest {
  hosts: string[];
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  useSudo?: boolean;
  connectTimeout?: number;
  containerdPath?: string;
  configPaths?: string[];
  parallelism?: number;
  /** certs.d(레지스트리 hosts.toml·인증서)도 함께 읽는다(기본 켬). 키 파일은 내용 없이 크기·권한만. */
  collectCertsD?: boolean;
  /** 비우면 config.toml registry.config_path → /etc/containerd/certs.d. */
  certsDDirs?: string[];
}
export interface ContainerdConfigPerHost {
  host: string;
  status: string;
  sourceLabel?: string | null;
  configFile?: string | null;
  paramCount?: number | null;
  configVersion?: string | null;
  stored?: boolean;
  error?: string | null;
  rawStdout?: string | null;
  rawStderr?: string | null;
  exitCode?: number | null;
  registryCount?: number | null;
  registryFileCount?: number | null;
  certExpiring?: number | null;
  certsDDirs?: string[] | null;
  certsDError?: string | null;
}
export interface ContainerdConfigCollectResponse {
  clusterId: string;
  changed: number;
  hosts: ContainerdConfigPerHost[];
  componentKey: string;
  errors: string[];
}

// ── 서비스 구성 (`/manager/clusters/:clusterId/services`) ─────────────────────────────────
/** 현재 값을 다시 읽는 수집 종류 — 화면의 '현재 값 수집' 이 여는 모달. */
export type ServiceConfigCollectKind = 'versions' | 'etcd-systemd' | 'containerd-config' | 'kernel-params' | 'static-pods' | 'kubelet-config' | 'nic';
export type ServiceConfigRestartScope = 'immediate' | 'restart_member' | 'restart_service' | 'rolling_restart_ds' | 'reboot'
  | 'restart_static_pod' | 'restart_kubelet' | 'nic_queue_reset';
/** not_applicable = 값이 없는 이유가 미수집이 아니라 감지한 컴포넌트 버전에 없는 키. */
export type ServiceConfigItemStatus = 'same' | 'differs' | 'mixed' | 'unknown' | 'not_applicable';

/** 항목의 컴포넌트 버전 규칙(`service_config_items.versions`) — 비면 모든 버전. 경계는 since ≤ 버전 < removedIn. */
export interface ServiceConfigVersionRule {
  since?: string | null;
  removedIn?: string | null;
  replacedBy?: string | null;
  note?: string | null;
  /** 버전 구간별로 값을 읽고 쓰는 위치가 다를 때 — 처음 일치한 구간. */
  sourceKeysByVersion?: { since?: string | null; removedIn?: string | null; sourceKeys: Record<string, unknown> }[];
}
/** 선택 범위 노드 버전 기준 판정 — yes · no(감지한 노드 전부 없음) · partial · unknown(버전 모름). */
export interface ServiceConfigApplicability {
  state: 'yes' | 'no' | 'partial' | 'unknown';
  notApplicableNodes: string[];
}
/** 관리자 항목 편집용 카탈로그 행. */
export interface ServiceConfigCatalogItem {
  id: string;
  service: string;
  section: string;
  key: string;
  label: string | null;
  help: string | null;
  valueType: string;
  unit: string | null;
  options: string[] | null;
  defaultValue: string | null;
  minValue: string | null;
  maxValue: string | null;
  restartScope: string;
  sourceKeys: Record<string, unknown> | null;
  versions: ServiceConfigVersionRule | null;
  versionRule: string | null;
  sortOrder: number;
  enabled: boolean;
}
export interface ServiceConfigCatalogUpdate {
  section?: string;
  label?: string | null;
  help?: string | null;
  defaultValue?: string | null;
  sourceKeys?: Record<string, unknown>;
  versions?: ServiceConfigVersionRule | null;
  enabled?: boolean;
}
export interface ServiceConfigCatalogCreate {
  key: string;
  section?: string | null;
  label?: string | null;
  help?: string | null;
  valueType: string;
  options?: string[] | null;
  defaultValue?: string | null;
  sourceKeys?: Record<string, unknown> | null;
  versions?: ServiceConfigVersionRule | null;
}

export interface ServiceConfigServiceDef {
  key: string;
  label: string;
  /** 서비스 레일에 쓰는 짧은 이름(없으면 label). */
  short?: string;
  icon: string;
  description: string;
  collectKinds: ServiceConfigCollectKind[];
  /** 노드 그룹 재정의를 쓰는 서비스인가(cilium 처럼 클러스터 값이 하나면 false). */
  groupSupported: boolean;
  itemCount?: number;
}
export interface ServiceConfigVersionInfo {
  id: string;
  versionNo: number;
  /** 보이는 이름 — 저장 시각 YYYYMMDD-HH:MM(마이그레이션 전 행은 V{n}). 내부 키는 versionNo. */
  versionLabel?: string | null;
  status: 'imported' | 'saved' | 'applied' | 'superseded';
  groupId: string | null;
  note: string | null;
  createdBy: string | null;
  createdAt: string | null;
  appliedAt: string | null;
  valueCount: number;
  /** CONTAINERD certs.d 파일 수(0 = 관리 안 함 또는 없음). */
  fileCount?: number;
}
export interface ServiceConfigCurrent {
  uniform: boolean;
  value: string | null;
  groups: { value: string; nodes: string[] }[];
  nodeCount: number;
}
export interface ServiceConfigRow {
  id: string;
  key: string;
  label: string | null;
  help: string | null;
  valueType: string;
  unit: string | null;
  options: string[] | null;
  defaultValue: string | null;
  /** 수치형 막대 끌기 범위(선택). */
  minValue?: string | null;
  maxValue?: string | null;
  restartScope: ServiceConfigRestartScope;
  /** 선택 범위의 실효 값(그룹이면 재정의 ?? 기본). */
  versionValue: string | null;
  /** 기본 그룹 최신 값 — 그룹 화면의 '상속' 표시. */
  baseValue: string | null;
  /** 그룹 재정의 값(그룹 화면만). */
  overrideValue: string | null;
  inherited: boolean;
  current: ServiceConfigCurrent;
  status: ServiceConfigItemStatus;
  versions?: ServiceConfigVersionRule | null;
  /** 버전 규칙 한 줄(`1.14 이상 · 대체: x`). */
  versionRule?: string | null;
  applicability?: ServiceConfigApplicability;
}
export interface ServiceConfigGroupInfo {
  id: string;
  name: string;
  nodePattern: string;
  description: string | null;
  sortOrder: number;
  nodes: string[];
}
export interface ServiceConfigPending {
  versionNo: number;
  /** 보이는 이름 — 저장 시각 YYYYMMDD-HH:MM(마이그레이션 전 행은 V{n}). 내부 키는 versionNo. */
  versionLabel?: string | null;
  baselineVersionNo: number | null;
  baselineVersionLabel?: string | null;
  count: number;
  note: string | null;
  createdBy: string | null;
  createdAt: string | null;
}
export interface ServiceConfigView {
  service: ServiceConfigServiceDef;
  group: { id: string | null; name: string; nodePattern: string | null };
  groups: ServiceConfigGroupInfo[];
  defaultNodes: string[];
  allNodes: string[];
  defaultVersionNo: number | null;
  pending: ServiceConfigPending | null;
  versions: ServiceConfigVersionInfo[];
  version: ServiceConfigVersionInfo | null;
  sources: { component: string; node: string; source: string; collectedAt: string | null }[];
  nodes: string[];
  counts: { items: number; same: number; differs: number; mixed: number; unknown: number; notApplicable?: number };
  /** 이미 수집된 스냅샷에서 감지한 컴포넌트 실행 버전(cluster = 다수 버전). */
  componentVersion?: { cluster: string | null; source: string | null; uniform: boolean; nodes: Record<string, string> };
  sections: { name: string; items: ServiceConfigRow[] }[];
  /** CONTAINERD 만 — certs.d 레지스트리 호스트 설정. */
  registry?: RegistryHostsView | null;
}

// ── CONTAINERD certs.d (서비스 구성 ▸ CONTAINERD ▸ 레지스트리) ──
export type RegistryFileKind = 'hosts' | 'ca' | 'client_cert' | 'key' | 'other';
export interface RegistryCertInfo {
  subject?: string;
  issuer?: string;
  notAfter?: string;
  fingerprint?: string;
  error?: string;
}
export interface RegistryHostHeader { name: string; values: string[] }
export interface RegistryHostExtra { key: string; /** JSON 값 */ value: string }
export interface RegistryHostEntry {
  url: string;
  capabilities: string[] | null;
  skipVerify: boolean | null;
  ca: string | string[] | null;
  client: string | (string | string[])[] | null;
  overridePath: boolean | null;
  header: RegistryHostHeader[];
  extra: RegistryHostExtra[];
}
export interface RegistryHostForm {
  server: string | null;
  hosts: RegistryHostEntry[];
  extra: RegistryHostExtra[];
  parseError: string | null;
}
export interface RegistryFileRow {
  name: string;
  kind: RegistryFileKind;
  size: number | null;
  mode: string | null;
  sha256: string | null;
  private: boolean;
  cert: RegistryCertInfo | null;
  parseError: string | null;
  nodes: string[];
  variantCount: number;
  inVersion: boolean;
  sameAsVersion: boolean | null;
  daysLeft: number | null;
  expiryLevel: ServiceConfigLevel;
}
export interface RegistryHostsEntry {
  ns: string;
  inVersion: boolean;
  /** 노드 그룹 화면 — 이 그룹이 레지스트리를 재정의했는가. */
  overridden: boolean;
  /** 노드 그룹 화면 — 기본 그룹의 hosts.toml(상속 값). */
  inheritedText: string | null;
  versionText: string | null;
  form: RegistryHostForm;
  nodeGroups: { nodes: string[]; text: string | null; sameAsVersion: boolean }[];
  missingNodes: string[];
  driftNodes: string[];
  files: RegistryFileRow[];
  expiryLevel: ServiceConfigLevel;
  versionFiles: { name: string; content: string }[];
}
export interface RegistryHostsView {
  registries: RegistryHostsEntry[];
  collectedNodes: string[];
  /** certs.d 를 아직 수집하지 않은 노드(config.toml 만 수집됨). */
  uncollectedNodes: string[];
  dirs: string[];
  warnDays: number;
  /** 이 범위 버전이 certs.d 파일을 담고 있는가. */
  managed: boolean;
}
export interface ServiceConfigImportResult {
  version: ServiceConfigVersionInfo;
  imported: number;
  total: number;
  mixed: string[];
  nodes: string[];
}

/** 의존 규칙 평가 결과 1건 — recommend(제안) · require(조건) · impact(안내). */
export interface ServiceConfigRuleResult {
  ruleId: string;
  ruleKey: string;
  kind: 'recommend' | 'require' | 'impact';
  ruleType: string;
  sourceService: string;
  sourceKey: string;
  sourceValue: string | null;
  targetService: string | null;
  targetKey: string | null;
  targetValue: string | null;
  ok: boolean;
  suggested: string | null;
  reason: string | null;
  /** 이번 편집과 관련된 필수 조건 위반 — 저장 불가. */
  blocking: boolean;
  touched: boolean;
  /** 이 화면에서 제안값으로 바로 고칠 수 있는가. */
  fixableHere: boolean;
}
export interface ServiceConfigEvaluation {
  changed: string[];
  results: ServiceConfigRuleResult[];
  blocking: number;
}
export interface ServiceConfigDiffRow {
  key: string;
  a: string | null;
  b: string | null;
  change: 'changed' | 'added' | 'removed';
  section?: string | null;
  label?: string | null;
}
export interface ServiceConfigCompare {
  a: ServiceConfigVersionInfo;
  b: ServiceConfigVersionInfo;
  rows: ServiceConfigDiffRow[];
}
export interface ServiceConfigSaveResult {
  version: ServiceConfigVersionInfo;
  changes: ServiceConfigDiffRow[];
}

// ── 서비스 구성 적용 ─────────────────────────────────────────────────────────
export interface ServiceConfigApplyPlan {
  service: ServiceConfigServiceDef;
  supported: boolean;
  group: { id: string | null; name: string };
  versionNo: number;
  /** 보이는 이름 — 저장 시각 YYYYMMDD-HH:MM(마이그레이션 전 행은 V{n}). 내부 키는 versionNo. */
  versionLabel?: string | null;
  versionStatus: string;
  baselineVersionNo: number | null;
  baselineVersionLabel?: string | null;
  targetMode: 'scope' | 'nodes';
  scopeNodes: string[];
  targets: { node: string; host: string }[];
  changes: ServiceConfigDiffRow[];
  /** 적용 때 나갈 명령(비밀값 없음) — 대화상자에 그대로 보인다. */
  commands: string[];
  /** CONTAINERD — 바뀐 certs.d 파일 수 · 옮길 레지스트리 · config.toml 값 변경(재시작) 여부 · 주의. */
  fileChangeCount?: number;
  removedNs?: string[];
  restartNeeded?: boolean;
  warnings?: string[];
  /** 대상 노드 버전 확인 — 버전에 없는 키는 skipped 로 빠지고, 일부 노드에만 없으면 warnings. */
  versionCheck?: ServiceConfigVersionCheck;
}
export interface ServiceConfigVersionCheckEntry {
  key: string;
  rule: string | null;
  replacedBy: string | null;
  nodes: string[];
}
export interface ServiceConfigVersionCheck {
  detected: string | null;
  uniform: boolean;
  source: string | null;
  skipped: ServiceConfigVersionCheckEntry[];
  warnings: ServiceConfigVersionCheckEntry[];
}
export interface ServiceConfigApplyNodeResult {
  node: string;
  host: string;
  status: 'ok' | 'failed' | 'skipped';
  before: Record<string, string | null>;
  after: Record<string, string | null>;
  error: string | null;
  durationMs: number;
  /** NIC — 적용은 됐지만 알아 둘 것(lacp_rate 재기동 후 반영·NM 미관리 런타임만 등). */
  notes?: string[];
  /** '재시작 안 함' 으로 파일·ConfigMap 만 바꿈 — 노드 탭에 '설정 대기 · 재시작 필요'. */
  restartPending?: boolean;
}
/** 노드 탭 한 행. */
export interface ServiceConfigNodeRow {
  node: string;
  groupId: string | null;
  groupName: string;
  appliedVersionNo: number | null;
  appliedVersionLabel?: string | null;
  appliedAt: string | null;
  restartPending: boolean;
  lastRestartAt: string | null;
  lastResult: { status: string; error: string | null; action: 'apply' | 'restart'; at: string | null } | null;
  driftKeys: string[];
  source: string | null;
  collectedAt: string | null;
}
export interface ServiceConfigNodes {
  restartable: boolean;
  clusterScoped: boolean;
  baselineVersionNo: number | null;
  baselineVersionLabel?: string | null;
  runningRunId: string | null;
  nodes: ServiceConfigNodeRow[];
  counts: { nodes: number; restartPending: number; drift: number };
}
export interface ServiceConfigHistoryDay {
  day: string;
  lastCollectedAt: string;
  snapshots: number;
  nodes: number;
  sources: string[];
  changedKeys: number;
}
export interface ServiceConfigHistory {
  days: ServiceConfigHistoryDay[];
  windowDays: number;
  truncated: boolean;
}
export interface ServiceConfigHistoryRow {
  key: string;
  label: string | null;
  section: string | null;
  then: string | null;
  now: string | null;
  change: 'added' | 'removed' | 'changed';
  nodes: string[];
}
export interface ServiceConfigHistoryDiff {
  day: string;
  thenCollectedAt: string | null;
  nodes: string[];
  rows: ServiceConfigHistoryRow[];
  unchanged: { key: string; label: string | null; section: string | null; value: string; uniform: boolean; nodeCount: number }[];
}
export interface ServiceConfigApplyRun {
  id: string;
  service: string;
  groupId: string | null;
  versionNo: number;
  /** 보이는 이름 — 저장 시각 YYYYMMDD-HH:MM(마이그레이션 전 행은 V{n}). 내부 키는 versionNo. */
  versionLabel?: string | null;
  status: 'running' | 'succeeded' | 'partial' | 'failed' | 'stopped';
  targetMode: 'scope' | 'nodes';
  targets: { node: string; host: string }[];
  options: Record<string, unknown>;
  changes: ServiceConfigDiffRow[];
  nodeResults: ServiceConfigApplyNodeResult[];
  stopRequested: boolean;
  startedBy: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** [ts, level, message] — 상세 조회에서만. */
  logLines?: [string, string, string][];
}
export type ServiceConfigLevel = 'ok' | 'warning' | 'critical';
export interface ServiceConfigDriftRow {
  key: string;
  node: string;
  current: string;
  expected: string;
  groupId: string | null;
  groupName: string;
  baselineVersionNo: number;
  baselineVersionLabel?: string | null;
}
export interface ServiceConfigKeySignal {
  key: string;
  lastChange: ServiceConfigParamChange | null;
}
export interface ServiceConfigParamChange {
  node: string;
  key: string;
  oldValue: string | null;
  newValue: string | null;
  changeType: string;
  /** 감지 경로 — agent · k8s_api · ssh · apply. */
  source?: string;
  detectedAt: string | null;
}
/** 서비스 상태 — 드리프트(기준 버전과 다른 노드 값)·열린 알람·최근 변경·미적용·최근 적용. */
export interface ServiceConfigStatus {
  service: string;
  label: string;
  level: ServiceConfigLevel;
  reasons: string[];
  drift: {
    baselineVersionNo: number | null;
    baselineVersionLabel?: string | null;
    baselineStatus: string | null;
    nodes: string[];
    keys: string[];
    /** 그룹 id('' = 기본) → 기준과 다른 노드. */
    byGroup: Record<string, string[]>;
    nodeCount: number;
    lastCollectedAt: string | null;
    rows: ServiceConfigDriftRow[];
  };
  pending: ServiceConfigView['pending'];
  lastRun: { id: string; versionNo: number; versionLabel?: string | null; status: ServiceConfigApplyRun['status']; startedBy: string | null; startedAt: string | null; finishedAt: string | null } | null;
  offlineNodes: string[];
  errors: string[];
  /** 키별 신호 — 목록(응답 키 camelCase 변환이 설정 키를 망가뜨리지 않게). */
  keySignals: ServiceConfigKeySignal[];
  recentChanges: ServiceConfigParamChange[];
  recentRuns: { id: string; versionNo: number; versionLabel?: string | null; status: ServiceConfigApplyRun['status']; startedBy: string | null; targetMode: string; targetCount: number; startedAt: string | null }[];
  /** CONTAINERD — certs.d 인증서 만료 임박·만료(파일별, 노드 목록). */
  certExpiry?: { key: string; registry: string; file: string; subject: string | null; notAfter: string | null; daysLeft: number | null; level: ServiceConfigLevel; nodes: string[] }[];
}
export interface ServiceConfigStatusAll {
  services: Record<string, { level: ServiceConfigLevel; reasons: string[]; error?: string }>;
}
/** 서비스 구성 ▸ 버전 탭 — 구성 요소 한 노드(또는 대표 파드·클러스터)의 버전. 수집 스냅샷에서 파생. */
export interface ComponentVersionNode {
  node: string;
  version: string | null;
  source: string;
  /** 스냅샷이 마지막으로 바뀌어 기록된 시각(수집은 바뀐 때만 저장한다). */
  recordedAt: string | null;
  /** 런타임 이름(containerd) · NIC 드라이버 이름 등 보조 정보. */
  detail?: string;
}
export interface ServiceComponentVersion {
  key: string;
  label: string;
  source: string;
  nodes: ComponentVersionNode[];
  versions: { version: string; count: number }[];
  primary: string | null;
  mixed: boolean;
  missing: number;
}
export interface VersionSkewWarning {
  level: 'warning' | 'critical';
  component: string;
  node: string | null;
  message: string;
}
export interface ServiceComponentVersions {
  service: string;
  label: string;
  components: ServiceComponentVersion[];
  skew: VersionSkewWarning[];
  /** skew 판정 기준 API 서버 버전(없으면 판정 안 함). */
  apiReference: string | null;
  primary: string | null;
  distinct: number;
  level: ServiceConfigLevel;
  errors: string[];
}
export interface ServiceComponentVersionsAll {
  services: Record<string, { primary: string | null; distinct: number; level: ServiceConfigLevel; reasons: string[] }>;
}
export interface ServiceConfigWatchSettings {
  enabled: boolean;
  intervalMin: number;
}
export interface ServiceConfigApplySettings {
  sysctlFile: string;
  ciliumNamespace: string;
  ciliumConfigmap: string;
  ciliumDaemonset: string;
  rolloutTimeoutSec: number;
  etcdMode: 'auto' | 'static_pod' | 'systemd';
  etcdManifest: string;
  etcdEnvFile: string;
  etcdService: string;
  etcdBackupDir: string;
  etcdHealthCmd: string;
  etcdHealthExpect: string;
  etcdHealthTimeoutSec: number;
  containerdConfig: string;
  containerdService: string;
  containerdRestartCmd: string;
  containerdCertsDir: string;
  certsExpiryWarnDays: number;
  nodeReadyTimeoutSec: number;
  staticPodManifestDir: string;
  apiserverHealthCmd: string;
  controllerManagerHealthCmd: string;
  schedulerHealthCmd: string;
  controlPlaneHealthExpect: string;
  controlPlaneHealthTimeoutSec: number;
  kubeletConfig: string;
  kubeletService: string;
  kubeletRestartCmd: string;
  nicEthtool: string;
  nicRollbackTimerSec: number;
  nicMemberWaitSec: number;
  nicRejoinTimeoutSec: number;
  /** 설정 버전 이름(YYYYMMDD-HH:MM)을 만들 시간대 — 기본 Asia/Seoul */
  versionTz: string;
}

// ── NIC 상태(서비스 구성 ▸ NIC, `/nic-watch`) ──
export type NicLevel = 'ok' | 'info' | 'warning' | 'critical';
export interface NicFinding {
  level: Exclude<NicLevel, 'ok'>;
  code: string;
  node: string;
  iface: string | null;
  title: string;
  detail: string;
  hint: string;
  /** 표에서 같은 판정을 함께 표시하는 하위 인터페이스. */
  related: string[];
}
export interface NicSlaveState {
  name?: string;
  miiStatus: string | null;
  speed: number | null;
  duplex: string | null;
  linkFailures: number | null;
  aggregatorId: number | null;
  partnerMac: string | null;
  partnerKey: number | null;
}
export interface NicBond {
  mode: string | null;
  xmitHashPolicy: string | null;
  lacpRate: string | null;
  miimon: number | null;
  updelay: number | null;
  downdelay: number | null;
  slaves: string[];
  active: { aggregatorId?: number | null; ports?: number | null; partnerMac?: string | null; actorKey?: number | null; partnerKey?: number | null };
  slaveState: NicSlaveState[];
}
export interface NicRates {
  windowMinutes: number;
  drops: number;
  dropsPerMin: number;
  dropCounter: string | null;
  rxDropped: number;
  crc: number;
  flaps: number;
  bondLinkFailures: number;
}
/** 목록 행(가벼운 형태) — 카운터·offload 전체·본딩 하위·경고는 `NicInterfaceDetail`(펼칠 때 따로 조회). */
export interface NicInterfaceRow {
  node: string;
  name: string;
  kind: 'physical' | 'bond' | 'vlan' | 'tunnel' | 'bridge' | 'virtual' | string;
  operstate: string | null;
  carrier: number | null;
  speed: number | null;
  duplex: string | null;
  autoneg: boolean | null;
  mtu: number | null;
  master: string | null;
  lowers: string[];
  vlanId: number | null;
  driver: { driver: string | null; version: string | null; firmware: string | null; bus: string | null } | null;
  ring: { rx: number | null; rxMax: number | null; tx: number | null; txMax: number | null } | null;
  bond: Omit<NicBond, 'slaveState'> | null;
  lacp: NicSlaveState | null;
  offload: { name: string; label: string; on: boolean }[];
  rates: NicRates | null;
  level: NicLevel;
  /** 위험·확인 필요 경고 수. */
  findingCount: number;
}
export interface NicInterfaceDetail extends Omit<NicInterfaceRow, 'bond' | 'findingCount'> {
  bond: NicBond | null;
  features: { name: string; label: string; on: boolean; fixed: boolean }[];
  counters: { name: string; value: number }[];
  findings: NicFinding[];
}
/** K8S MANAGER ▸ NIC 탭 — 물리 NIC 인벤토리 행(본딩/LACP·제조사·ring·채널·전일 대비 변경). */
export interface NicInventoryRow {
  node: string;
  iface: string;
  operstate: string | null;
  speed: number | null;
  bond: string | null;
  mode: string | null;
  lacpRate: string | null;
  hashPolicy: string | null;
  miimon: number | null;
  aggregatorId: number | null;
  activeAggregatorId: number | null;
  partnerMac: string | null;
  vendor: string | null;
  pciVendor: string | null;
  pciDevice: string | null;
  driver: string | null;
  driverVersion: string | null;
  firmware: string | null;
  bus: string | null;
  ringRx: number | null;
  ringRxMax: number | null;
  ringTx: number | null;
  ringTxMax: number | null;
  channels: number | null;
  channelsMax: number | null;
  level: NicLevel;
  flags: { level: NicLevel; code: string; title: string }[];
  changes: { field: string; label: string; from: string | number | null; to: string | number | null }[];
}
export interface NicInventory {
  clusterId: string;
  /** null = 실시간(마지막 보고). */
  day: string | null;
  baseDay: string | null;
  /** 고를 수 있는 일 스냅샷 날짜(최근 30일, 새것부터). */
  days: string[];
  reportedAt: string | null;
  expected: { bondMode: string | null; hashPolicy: string | null; lacpRate: string | null };
  summary: { nodes: number; nics: number; critical: number; warning: number; info: number; vendors: string[] };
  rows: NicInventoryRow[];
}
export interface NicViewQuery {
  q?: string;
  kind?: string;
  onlyFlagged?: boolean;
  offset?: number;
  limit?: number;
}
export interface NicWatchSettings {
  enabled: boolean;
  /** 서비스 구성 nic 설정 값을 읽을 대상 — 본딩과 그 하위(기본) | glob. */
  targetMode: 'bond_members' | 'glob';
  targetGlob: string[];
  includeKinds: string[];
  includeNames: string[];
  excludeNames: string[];
  expectedBondMode: string;
  expectedHashPolicy: string;
  expectedLacpRate: string;
  minSpeedMbps: number;
  crossNodeCheck: boolean;
  rateWindowMinutes: number;
  dropWarnPerMin: number;
  crcWarnCount: number;
  flapWarnCount: number;
  offloadExpect: { name: string; on: boolean }[];
  staleMinutes: number;
}
export interface NicWatchSettingsOut extends NicWatchSettings {
  options: { kinds: string[]; bondModes: string[]; hashPolicies: string[]; lacpRates: string[]; features: { name: string; label: string }[] };
}
/** 클러스터별 NIC 판정 기준 — 공통 기준(global) 위에 이 클러스터가 재정의한 항목(overridden, 서버 필드명 snake_case)만 얹은 실효 기준(effective). */
export interface NicClusterSettingsOut {
  effective: NicWatchSettings;
  global: NicWatchSettings;
  overridden: string[];
  options: NicWatchSettingsOut['options'];
}
/** 보고된 구성에서 뽑은 기준 제안 — 읽기 전용, 저장은 운영자가 한다. */
export interface NicObserved {
  nodeCount: number;
  interfaces: Record<string, string[]>;
  bondCount: number;
  speeds: number[];
  suggest: Partial<Pick<NicWatchSettings, 'expectedBondMode' | 'expectedHashPolicy' | 'expectedLacpRate' | 'minSpeedMbps'>>;
}
export interface NicOverrideSummary { clusterId: string; clusterName: string; fields: string[] }
export interface NicClusterView {
  interfaces: NicInterfaceRow[];
  interfacesTotal: number;
  offset: number;
  limit: number;
  /** 앞 300건(요약만 요청하면 5건). 전체 수는 `findingsTotal`. */
  findings: NicFinding[];
  findingsTotal: number;
  summary: { critical: number; warning: number; info: number; nodes: number; stale: number; level: NicLevel; latestReceivedAt: string | null };
  pendingAgents: { node: string; agentVersion: string | null; reason: string }[];
  agentCount: number;
  settings: NicWatchSettings;
  /** 이 클러스터가 공통 기준과 다르게 정한 항목(서버 필드명) */
  overridden: string[];
}

// ── 공통 서비스(/common-services) — 여러 클러스터가 함께 쓰는 LDAP AD·KEYCLOAK·JENKINS·ARGOCD·NEXUS ──
export type CommonServiceHostKind = 'k8s' | 'podman' | 'external';
export type CommonServiceCredPurpose = 'app_api' | 'ssh' | 'ldap_bind';
export interface CommonServiceParamField {
  key: string;
  label: string;
  type: 'string' | 'int' | 'bool' | 'list';
  default: unknown;
  help: string;
}
export interface CommonServiceDef {
  key: string;
  label: string;
  icon: string;
  description: string;
  hostKinds: CommonServiceHostKind[];
  defaultHostKind: CommonServiceHostKind;
  endpointPlaceholder: string;
  credentials: { purpose: CommonServiceCredPurpose; label: string; help: string }[];
  paramFields: CommonServiceParamField[];
}
export interface CommonServiceParam { key: string; value: unknown }
export interface CommonServiceInstance {
  id: string;
  serviceType: string;
  name: string;
  description: string | null;
  endpointUrl: string | null;
  tlsVerify: boolean;
  hostKind: CommonServiceHostKind;
  clusterId: string | null;
  clusterName: string | null;
  namespace: string | null;
  workloadKind: string | null;
  workloadName: string | null;
  sshHost: string | null;
  sshPort: number | null;
  containerName: string | null;
  params: CommonServiceParam[];
  watchEnabled: boolean;
  status: 'unknown' | 'ok' | 'partial' | 'error';
  lastCollectedAt: string | null;
  lastError: string | null;
  failCount: number;
  credentials: { purpose: CommonServiceCredPurpose; authType: string; username: string | null; hasSecret: boolean }[];
  links: { clusterId: string; clusterName: string | null; relation: string | null }[];
  createdBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}
export interface CommonServiceCredentialInput {
  purpose: CommonServiceCredPurpose;
  authType: 'password' | 'token' | 'private_key';
  username?: string | null;
  /** 비우면 저장된 값 유지(쓰기 전용). */
  secret?: string | null;
  clear?: boolean;
}
export interface CommonServiceInstanceInput {
  serviceType: string;
  name: string;
  description?: string | null;
  endpointUrl?: string | null;
  tlsVerify: boolean;
  hostKind: CommonServiceHostKind;
  clusterId?: string | null;
  namespace?: string | null;
  workloadKind?: string | null;
  workloadName?: string | null;
  sshHost?: string | null;
  sshPort?: number | null;
  containerName?: string | null;
  params: CommonServiceParam[];
  watchEnabled: boolean;
  credentials: CommonServiceCredentialInput[];
  links: { clusterId: string; relation?: string | null }[];
}
export interface CommonServiceCandidate {
  serviceType: string;
  namespace: string;
  workloadKind: string;
  workloadName: string;
  images: string[];
  replicas: number | null;
  endpointUrl: string | null;
}
export interface CommonServiceConfigItem {
  key: string;
  value: string | null;
  changed?: { old: string | null; new: string | null; at: string | null };
}
export interface CommonServiceConfig {
  components: { component: string; collectedAt: string | null; meta: Record<string, unknown>; items: CommonServiceConfigItem[] }[];
}
export interface CommonServiceChange {
  id: string;
  component: string;
  key: string;
  oldValue: string | null;
  newValue: string | null;
  source: 'schedule' | 'manual';
  detectedAt: string | null;
}
export interface CommonServiceRunSummary {
  components?: number;
  keys?: number;
  changed?: number;
  changes?: { component: string; key: string; old: string | null; new: string | null }[];
  errors?: string[];
}
export interface CommonServiceRun {
  id: string;
  kind: 'collect' | 'test';
  trigger: 'manual' | 'schedule';
  status: 'running' | 'succeeded' | 'partial' | 'failed';
  startedBy: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  summary: CommonServiceRunSummary;
  steps: { name: string; label: string; status: string; message: string }[];
  logLines?: [string, string, string][];
}
export interface CommonServiceRunResult extends CommonServiceRunSummary {
  runId: string;
  status: CommonServiceRun['status'];
}
export interface CommonServiceWatchSettings {
  enabled: boolean;
  intervalMin: number;
}
export interface CommonServiceStatusMap {
  services: Record<string, { count: number; level: 'ok' | 'warning' | 'critical'; reasons: string[] }>;
}

// ── SSH 터미널 즐겨찾기 명령(서버 저장, 사용자별) ─────────────────────────────
export type SshFavoriteRunMode = 'insert' | 'run';
export interface SshFavorite {
  id: string;
  name: string;
  description?: string | null;
  command: string;
  /** insert = 입력만, run = 입력 후 Enter */
  runMode: SshFavoriteRunMode;
  sortOrder: number;
  /** 기본 명령에서 온 행이면 프리셋 키, 내가 만든 명령이면 null */
  presetKey?: string | null;
  /** 기본 명령인데 기본값과 다르면 true */
  modified: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface SshFavoriteCreate {
  name: string;
  description?: string | null;
  command: string;
  runMode: SshFavoriteRunMode;
}
export type SshFavoriteUpdate = Partial<SshFavoriteCreate>;

// ── 가입 신청 + 관리자 승인 (/auth/signup*) ───────────────────────────────
export type SignupStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'withdrawn';

/** 로그인 화면용 공개 설정 — 운영값(상한·보존 기간)은 싣지 않는다. */
export interface SignupPublicConfig {
  enabled: boolean;
  minPasswordLength: number;
  allowedEmailDomains: string[];
  notice: string;
}

export interface SignupSubmitPayload {
  username: string;
  password: string;
  displayName: string;
  email: string;
  department?: string;
  reason?: string;
  /** 봇용 숨김 필드(honeypot) — 사람은 비워 둔다. */
  website?: string;
}

export interface SignupSettings {
  enabled: boolean;
  minPasswordLength: number;
  allowedEmailDomains: string[];
  pendingExpireDays: number;
  retentionDays: number;
  maxPending: number;
  notice: string;
  ldapEnabled: boolean;
  oidcEnabled: boolean;
}

/** 사내 토큰 SSO 설정(관리자) — backend routers/auth_token_sso.py TokenSsoSettingsOut. */
export interface TokenSsoSettings {
  enabled: boolean;
  autoRedirect: boolean;
  displayName: string;
  loginUrl: string;
  returnParam: string;
  tokenCookie: string;
  verifyUrl: string;
  bodyFormat: 'json' | 'form';
  /** JSON 객체 문자열 — {token}·{client_ip}·{client_id}·{service_key}·{cookie:이름} 자리표시자. */
  requestTemplate: string;
  clientId: string;
  hasServiceKey: boolean;
  serviceKeyHeader: string;
  successPath: string;
  successValues: string;
  usernamePath: string;
  displayNamePath: string;
  emailPath: string;
  autoProvision: boolean;
  defaultRole: 'viewer' | 'operator';
  publicBaseUrl: string;
  caBundle: string;
  timeoutSeconds: number;
  callbackUrl: string;
}

export interface SignupRequestItem {
  id: string;
  username: string;
  displayName: string;
  email: string;
  department: string | null;
  reason: string | null;
  status: SignupStatus;
  requestIp: string | null;
  userAgent: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  grantedRole: 'viewer' | 'operator' | null;
  userId: string | null;
  createdAt: string;
  expiresAt: string | null;
}

export interface SignupRequestList {
  items: SignupRequestItem[];
  counts: Record<SignupStatus, number>;
}

// ── 클러스터 점검 상태 요약 (/ops-checks/summary) — K8s 허브 점검 탭 결과가 원천 ──
export type ClusterCheckLevel = 'healthy' | 'warning' | 'critical' | 'none';

export interface ClusterCheckProblem {
  source: OpsCheckSource;
  itemRefId: string;
  name: string;
  status: 'warning' | 'critical';
  lastRunAt: string | null;
}

export interface ClusterCheckSummary {
  clusterId: string;
  /** 점검 탭 항목 마지막 결과 중 가장 나쁜 값. 결과가 없으면 `none`. */
  status: ClusterCheckLevel;
  counts: Record<ClusterCheckLevel, number>;
  total: number;
  /** 경고·위험 항목 — 심각한 것부터. */
  problems: ClusterCheckProblem[];
}

// ── Cilium 데이터패스 (`/manager/clusters/:clusterId/cilium-datapath`) — Rust 노드 에이전트(pep-bpf-agent) 보고 ──────
export type CiliumMapLevel = 'critical' | 'warning' | 'ok' | 'unknown';

export interface CiliumBpfMap {
  name: string;
  group: string;
  mapType: string;
  maxEntries: number;
  /** 센 항목 수 — 시간 예산이 남지 않아 세지 못했으면 null. */
  entries: number | null;
  /** 끝까지 세지 못함 — entries 는 하한. */
  partial: boolean;
  /** 같은 그룹(엔드포인트별 맵) 개수 — 이 맵은 그 중 가장 찬 맵. */
  members: number;
  elapsedMs: number;
  pinned: boolean;
  keySize: number;
  valueSize: number;
  error: string | null;
  pct: number | null;
  level: CiliumMapLevel;
  label: string;
  configKey: string | null;
  note: string;
  recommendation: string | null;
}

export interface CiliumBpfProgram {
  name: string;
  progType: string;
  count: number;
  tags: string[];
  loadedAt: string | null;
  runTimeNs: number | null;
  runCnt: number | null;
  diff: 'same' | 'changed' | 'new' | 'removed';
}

export interface CiliumBpfFeatures {
  kernel?: string;
  capBpf?: boolean;
  capSysAdmin?: boolean;
  capPerfmon?: boolean;
  kernelCapBpf?: boolean;
  kernelBatchOps?: boolean;
  kernelDropReason?: boolean;
  btf?: boolean;
  bpfStatsEnabled?: boolean;
  pinDirsFound?: string[];
}

export interface CiliumBpfAgent {
  id: string;
  node: string;
  hostIp: string | null;
  agentVersion: string | null;
  state: 'reporting' | 'offline' | 'never';
  lastSeenAt: string | null;
  collectedAt: string | null;
  collectMs: number | null;
  features: CiliumBpfFeatures;
  maps: CiliumBpfMap[];
  mapsSkipped: number;
  programs: CiliumBpfProgram[];
  programsOther: number;
  programsError: string | null;
  baselineAt: string | null;
  errors: string[];
}

export interface CiliumDatapathRun {
  id: string;
  clusterId: string;
  kind: string;
  status: 'running' | 'succeeded' | 'partial' | 'failed';
  targetNodes: string[];
  doneNodes: string[];
  summary: { critical?: number; warning?: number; missing?: string[] };
  requestedBy: string | null;
  createdAt: string | null;
  finishedAt: string | null;
}

export interface CiliumDatapathView {
  clusterId: string;
  settings: {
    warnPct: number;
    critPct: number;
    intervalSec: number;
    sysAdmin: boolean;
    mapBudgetMs: number;
    totalBudgetMs: number;
    offlineMinutes: number;
  };
  columns: { group: string; label: string; configKey: string | null; known: boolean }[];
  agents: CiliumBpfAgent[];
  summary: { agents: number; reporting: number; critical: number; warning: number };
  lastRun: CiliumDatapathRun | null;
  tokenConfigured: boolean;
}

export interface CiliumDatapathSettings {
  intervalSec: number;
  mapBudgetMs: number;
  totalBudgetMs: number;
  warnPct: number;
  critPct: number;
  pinDirs: string[];
  mapPrefixes: string[];
  programPrefixes: string[];
  sysAdmin: boolean;
  runTimeoutSec: number;
  offlineMinutes: number;
  agentImage: string;
  agentNamespace: string;
  ingestBaseUrl: string;
  tlsVerify: boolean;
  tokenConfigured: boolean;
}

export interface CiliumDatapathManifest {
  yaml: string;
  apiBaseUrl: string;
  apiBaseUrlFromSettings: boolean;
  tokenConfigured: boolean;
  sysAdmin: boolean;
}

// 계정 잠금 정책 — AppSetting `auth.lockout` (Settings ▸ 접근 제어 ▸ 계정 잠금 정책)
export interface LockoutSettings {
  enabled: boolean;
  maxFailures: number;
  sameIpExempt: boolean;
  codeTtlMinutes: number;
  resendSeconds: number;
  codeMaxAttempts: number;
  bounds: Record<'maxFailures' | 'codeTtlMinutes' | 'resendSeconds' | 'codeMaxAttempts', [number, number]>;
  /** 인증번호 메일을 보낼 채널이 있는지. */
  mailReady: boolean;
}

export interface UnlockCodeResponse {
  emailMasked: string | null;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

/** POST /auth/login 423 응답 detail — 잠긴 계정. */
export interface AccountLockedDetail {
  code: 'account_locked';
  message: string;
  emailMasked: string | null;
  canEmail: boolean;
}

// ── 노드 허브(K8s 허브 ▸ 리소스 ▸ 노드) ────────────────────────────────────────
export type NodeHubStatus = 'healthy' | 'warning' | 'critical' | 'unknown';
export type MaintenanceScope = 'node' | 'cluster';
export type MaintenanceState = 'active' | 'scheduled' | 'ended';

export interface MaintenanceWindow {
  id: string;
  clusterId: string;
  scope: MaintenanceScope;
  /** node 범위의 노드 glob(쉼표 구분). cluster 범위면 null. */
  target: string | null;
  reason: string;
  startsAt: string;
  endsAt: string;
  excludeBulk: boolean;
  createdBy: string | null;
  createdAt: string | null;
  endedAt: string | null;
  endedBy: string | null;
  state: MaintenanceState;
}

export interface MaintenanceCreateInput {
  scope: MaintenanceScope;
  target: string | null;
  reason: string;
  startsAt: string | null;
  endsAt: string;
  excludeBulk: boolean;
}

export interface MaintenanceList {
  items: MaintenanceWindow[];
  settings: { maxHours: number };
}

export interface NodeHubAgent {
  state: 'reporting' | 'late' | 'offline' | 'unknown';
  hostIp: string | null;
  version: string | null;
  lastSeenAt: string | null;
  lastSeenAgeSec: number | null;
  violationCount: number;
  mismatchCount: number;
}

export interface NodeHubLocation {
  site: string | null;
  hall: string | null;
  row: string | null;
  rack: string | null;
  u: number | null;
}

export interface NodeHubRow {
  name: string;
  roles: string[];
  status: NodeHubStatus;
  /** 상태 판정 근거(NotReady · DiskPressure · critical 알람 N · 에이전트 무응답 …). */
  reasons: string[];
  conditions: string[];
  kubeletVersion: string | null;
  unschedulable: boolean;
  taints: number;
  cpuCapacity: string | null;
  memCapacity: string | null;
  cpuUsage: string | null;
  memUsage: string | null;
  ageSeconds: number | null;
  ip: string | null;
  agent: NodeHubAgent | null;
  location: NodeHubLocation | null;
  maintenance: MaintenanceWindow[];
  inMaintenance: boolean;
}

export interface NodeHubOverview {
  clusterId: string;
  clusterName: string;
  generatedAt: string;
  /** K8S 노드 조회 실패 사유 — 있으면 DB 가 아는 노드만 unknown 으로 나온다. */
  k8sError: string | null;
  summary: {
    total: number;
    critical: number;
    warning: number;
    unknown: number;
    inMaintenance: number;
    cordoned: number;
    agentOffline: number;
    agentMissing: number;
    located: number;
  };
  items: NodeHubRow[];
  maintenance: MaintenanceWindow[];
  cache?: string | null;
  cacheAgeSeconds?: number | null;
  metricsAvailable?: boolean;
}

// ── 노드 인스펙터 (K8S 허브 ▸ 점검 ▸ 노드 인스펙터) ──────────────────────────────
export type InspectStatus = 'pass' | 'warn' | 'fail' | 'error' | 'skip';
export type InspectMode = 'regular' | 'preupgrade' | 'prejoin';
export type InspectStepName = 'target' | 'facts' | 'ssh' | 'judge' | 'result';
export type InspectStepStatus = 'pending' | 'running' | 'done' | 'failed';

export interface InspectStep {
  name: InspectStepName;
  label: string;
  status: InspectStepStatus;
  detail?: string;
}

export interface InspectEvidence {
  node: string;
  value: string;
  verdict: string;
  /** bad = 실패, warn = 경고, ok = 정상(요약 행 포함), err = 읽지 못함 */
  tone: 'bad' | 'warn' | 'ok' | 'err';
}

export interface InspectRemediation {
  inline?: string;
  commands?: string[];
  persist?: string[];
}

export interface InspectFinding {
  checkId: string;
  title: string;
  group?: string | null;
  scope?: string | null;
  severity?: string | null;
  origin?: string | null;
  status: InspectStatus;
  message: string;
  rule?: string | null;
  nodes: string[];
  errorNodes: string[];
  newNodes?: string[];
  evidence: InspectEvidence[];
  evaluated: number;
  remediation: InspectRemediation;
}

export interface InspectSummary {
  pass?: number; warn?: number; fail?: number; error?: number; skip?: number;
  new?: number; resolved?: number; previousSeq?: number | null;
}

export interface InspectNodeRow {
  node: string;
  group: string | null;
  fail: number | null;
  warn: number | null;
  error: number | null;
  checks: string[];
  sources: string[];
  skipped?: string;
}

export interface NodeInspectRun {
  id: string;
  seq: number;
  clusterId: string;
  mode: InspectMode;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  source?: string | null;
  requestedBy?: string | null;
  options: { groups?: string[] | null; checkIds?: string[] | null; nodeGlob?: string | null; includeMaintenance?: boolean };
  nodeCount: number | null;
  inspectedCount: number | null;
  summary: InspectSummary;
  steps: InspectStep[];
  ack?: { by: string; at: string; note?: string | null; count?: number } | null;
  error?: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** 노드 이름 → 제외 사유(유지보수 중 등). 키가 노드 이름이라 camelize 영향이 없다(하이픈만 씀). */
  skippedNodes: Record<string, string>;
  /** SSH 수집 여부·방식(계정·비밀번호는 저장하지 않음). */
  ssh?: { used: boolean; port?: number; sudo?: boolean; auth?: 'password' | 'key'; ok?: number; total?: number };
  findings?: InspectFinding[];
  /** 컴포넌트(kubelet·containerd·kernel·osImage·pepAgent) → 버전 → 노드 목록 */
  versionMatrix?: Record<string, Record<string, string[]>>;
  logLines?: [string, string, string][];
  nodes?: InspectNodeRow[];
  /** 노드 추가 전 — 지정한 호스트와 마법사 완료 결정(확인자). */
  prejoin?: {
    hosts: { name: string; address?: string | null }[];
    decision?: { by: string; at: string; groupIds: string[]; note?: string | null } | null;
  } | null;
}

/** 게이트(D10) — 실패 있으면 막힘, 경고·수집 실패는 확인 후 통과(업그레이드 전은 실행 시각 제한도). */
export interface NodeInspectGate {
  mode?: InspectMode;
  state: 'none' | 'blocked' | 'needs_ack' | 'stale' | 'ready';
  ready: boolean;
  reason: string;
  fail: number;
  /** 경고 + 수집 실패 */
  attention: number;
  runId?: string;
  seq?: number;
  ack?: NodeInspectRun['ack'];
  finishedAt?: string | null;
}

/** 노드 추가 전 1단계 확인 표 행 */
export interface PrejoinHostRow {
  host: string;
  address: string | null;
  resolved: boolean;
  reverse: string | null;
  portOpen: boolean;
  latencyMs: number | null;
  error: string | null;
  existing: boolean;
  ok: boolean;
}

/** 노드 추가 전 4단계 — 서비스 구성 노드 그룹과 새 호스트 일치 */
export interface PrejoinGroupMatch {
  id: string;
  service: string;
  name: string;
  nodePattern: string;
  hosts: string[];
}

export interface NodeInspectRemediation {
  inline?: string | null;
  commands?: string[];
  persist?: string[];
}

/** 노드 인스펙터 검사 정의 — DB 행(공통 또는 클러스터 재정의·전용). */
export interface NodeInspectCheck {
  id: string;
  checkId: string;
  clusterId: string | null;
  /** builtin(기본) · sysctl_rule(OS 파라미터 감시 규칙 연결) · custom(직접 추가) */
  origin: string;
  group: string;
  /** local(노드 단독) · cross(노드 간 다수결) */
  scope: string;
  /** 사실 출처 — api · agent · ssh(SSH 묶음 수집) */
  sources: string[];
  /** 사실 경로 — api.<키> · agent.<키> · sysctl:<파라미터> · ssh.<검사 id> */
  fact: string;
  /** SSH 조회 명령 — 관리자에게만 원문, 그 밖에는 null(`hasCommand` 로 있는지만). */
  command?: string | null;
  hasCommand?: boolean;
  /** SSH 출력 해석 방식(파서 이름) */
  extract?: string | null;
  op: string;
  expected?: string | null;
  /** 판정 보조 값 — 키는 서버 응답 변환으로 camelCase(failOp …). 편집기는 snake_case 로 보여 준다. */
  params: Record<string, unknown>;
  severity: string;
  nodeGlob?: string | null;
  enabled: boolean;
  modes: string[];
  title: string;
  msgPass: string;
  msgFail: string;
  remediation: NodeInspectRemediation;
  sortOrder: number;
  overridesCommon?: boolean;
  /** 기본 검사에서 바꿀 수 없는 필드(snake_case 이름) */
  lockedFields?: string[];
  updatedBy?: string | null;
  updatedAt?: string | null;
}

/** 검사 저장 본문 — 만들 때는 필수 필드 전부, 고칠 때는 바꾼 필드만. */
export type NodeInspectCheckInput = Partial<Pick<NodeInspectCheck,
  'checkId' | 'group' | 'scope' | 'fact' | 'command' | 'extract' | 'op' | 'expected' | 'params' | 'severity'
  | 'nodeGlob' | 'enabled' | 'modes' | 'title' | 'msgPass' | 'msgFail' | 'remediation' | 'sortOrder'>>;

/** 검사 시험 실행 결과(저장 안 함). */
export interface NodeInspectCheckTestResult {
  finding: InspectFinding;
  nodes: { node: string; value: unknown; error: string | null }[];
  /** SSH 검사의 노드별 원래 출력(구간 종료 코드 rc, 끝나지 않았으면 null) */
  raw: { node: string; out: string | null; rc: number | null; stderr: string }[];
  check: NodeInspectCheck;
}


export interface NodeInspectRunRequest {
  mode: InspectMode;
  groups?: string[] | null;
  nodeGlob?: string | null;
  includeMaintenance?: boolean;
  /** SSH 묶음 수집 접속 정보 — 저장되지 않는다. 없으면 SSH 검사는 해당 없음. */
  ssh?: { username: string; port: number; password?: string | null; privateKey?: string | null; useSudo: boolean } | null;
}

// ── DevOps Manager 홈 (`/manager`) — 클러스터별 K8S 서비스·노드 OS·점검·알람 집계 ──────────────
export type ManagerLevel = 'ok' | 'warning' | 'critical' | 'unknown';
export interface ManagerServiceRow {
  key: string;
  label: string;
  level: ManagerLevel;
  reasons: string[];
  driftNodes: number;
  offlineNodes: number;
}
export interface ManagerCluster {
  id: string;
  name: string;
  operationLevel: string | null;
  k8sVersion: string | null;
  ciliumVersion: string | null;
  nodeCount: number | null;
  hasKubeconfig: boolean;
  prometheusEnabled: boolean;
  level: ManagerLevel;
  problems: string[];
  k8s: { level: ManagerLevel; services: ManagerServiceRow[] };
  os: {
    level: ManagerLevel;
    reasons: string[];
    services: ManagerServiceRow[];
    inspector: { runId: string; seq: number; fail: number; warn: number; level: ManagerLevel; finishedAt: string | null } | null;
    /** 노드 다수(또는 기준) OS·커널 — 예: "Rocky Linux 9.4 · 커널 5.14.0-427" */
    osLabel: string | null;
    /** 노드 OS 서비스 설정(기준·담당자)이 저장돼 있는가 */
    registered: boolean;
  };
  apps: { level: ManagerLevel; items: ManagerAppRow[] };
  checks: {
    level: ManagerLevel;
    status: string;
    critical: number;
    warning: number;
    total: number;
    problems: { name: string; status: string; message?: string | null; lastRunAt?: string | null }[];
  };
  /** items = 위험 먼저·최근 순 상위 20건(전체 수는 critical + warning) */
  configIssues: number;
}
/** 앱 서비스 판정(개요) — 네임스페이스 단위 주요 앱. */
export interface ManagerAppRow {
  id: string;
  name: string;
  namespace: string;
  owner: string | null;
  healthPolicy: ManagerHealthPolicy;
  level: ManagerLevel;
  reasons: string[];
  workloads: number;
  ready: number;
  total: number;
  replicas?: [number, number];
}
export type ManagerHealthPolicy = 'all' | 'half';
export type ManagerResourceKind = 'deployments' | 'statefulsets' | 'daemonsets' | 'cronjobs' | 'services' | 'ingresses' | 'configmaps';
export interface ManagerResourceRef { kind: ManagerResourceKind; name: string }
/** 앱 서비스 등록 정보 */
export interface ManagerApp {
  id: string;
  clusterId: string;
  namespace: string;
  name: string;
  selectorMode: 'label' | 'pick';
  labelSelector: string | null;
  resources: ManagerResourceRef[];
  healthPolicy: ManagerHealthPolicy;
  owner: string | null;
  description: string | null;
  createdBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}
export interface ManagerAppInput {
  clusterId: string;
  namespace: string;
  name: string;
  selectorMode: 'label' | 'pick';
  labelSelector: string | null;
  resources: ManagerResourceRef[];
  healthPolicy: ManagerHealthPolicy;
  owner: string | null;
  description: string | null;
}
export interface ManagerAppCandidates {
  namespace: string;
  resources: { kind: ManagerResourceKind; kindLabel: string; name: string; status: string; labels: string[]; matched: boolean }[];
  selectorError: string | null;
  suggestions: string[];
}
export interface ManagerAppResource {
  kind: ManagerResourceKind;
  kindLabel: string;
  name: string;
  images: string[];
  level: ManagerLevel;
  reason: string | null;
  restarts: number | null;
  lastReason?: string;
  status: string;
  desired?: number | null;
  ready?: number | null;
  restartable?: boolean;
  scalable?: boolean;
}
export interface ManagerAppDetail {
  app: ManagerApp;
  cluster: { id: string; name: string };
  status: ManagerAppRow;
  resources: ManagerAppResource[];
  events: { type: string; reason: string | null; message: string; object: string; kind: string; count: number; ts: string | null }[];
}
export interface ManagerOsSettings {
  baselineOs: string | null;
  baselineKernel: string | null;
  baselineRuntime: string | null;
  owner: string | null;
  description: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  registered: boolean;
}
export interface ManagerOsNode {
  name: string;
  ready: boolean;
  roles: string[];
  unschedulable: boolean;
  osImage: string | null;
  kernel: string | null;
  runtime: string | null;
  kubelet: string | null;
  level: ManagerLevel;
  reasons: string[];
  agent: { state: 'online' | 'offline' | 'unknown'; lastSeenAt: string | null; violations: number; version: string | null; error: string | null } | null;
  inspector: { fail: number; warn: number } | null;
}
export interface ManagerOsDetail {
  cluster: { id: string; name: string; nodeCount: number | null };
  settings: ManagerOsSettings;
  baseline: { osImage: string | null; kernel: string | null; runtime: string | null; source: Record<'osImage' | 'kernel' | 'runtime', string> };
  level: ManagerLevel;
  reasons: string[];
  error: string | null;
  nodes: ManagerOsNode[];
  services: ManagerServiceRow[];
  inspector: { runId: string; seq: number; summary: Record<string, number>; finishedAt: string | null } | null;
  changes: { node: string; param: string; old: string | null; new: string | null; type: string; at: string | null }[];
}
// ── DevOps 관리 서비스(JENKINS·ARGOCD·KEYCLOAK·NEXUS = 공통 서비스, ISILON NAS = Isilon 서버) ──
export type ManagerDevopsKind = 'jenkins' | 'argocd' | 'keycloak' | 'isilon' | 'nexus';
export interface ManagerDevopsRow {
  kind: ManagerDevopsKind;
  id: string;
  name: string;
  level: ManagerLevel;
  reasons: string[];
  version: string | null;
  endpoint: string | null;
  hosting: string;
  clusters: { id: string; name: string }[];
  changes24h: number;
  owner: string | null;
  watch: boolean;
  lastCollectedAt: string | null;
}
export interface ManagerDevopsSettings { quotaWarn: number; quotaCrit: number }
export interface ManagerDevopsList {
  kinds: { key: ManagerDevopsKind; label: string }[];
  items: ManagerDevopsRow[];
  settings: ManagerDevopsSettings;
}
export interface ManagerDevopsQuota { path: string; type: string | null; limit: number | null; used: number | null; pct: number | null; level: ManagerLevel }
export interface ManagerDevopsEdit {
  // 공통 서비스
  hostKind?: 'k8s' | 'podman' | 'external';
  endpointUrl?: string | null;
  tlsVerify?: boolean;
  clusterId?: string | null;
  namespace?: string | null;
  workloadKind?: string | null;
  workloadName?: string | null;
  sshHost?: string | null;
  sshPort?: number | null;
  containerName?: string | null;
  watchEnabled?: boolean;
  credentials?: { purpose: string; authType: string; username: string | null; hasSecret: boolean }[];
  // Isilon
  host?: string;
  port?: number;
  username?: string | null;
  hasSecret?: boolean;
  description?: string | null;
  clusterIds: string[];
}
export interface ManagerDevopsDetail {
  service: ManagerDevopsRow;
  settings: ManagerDevopsSettings;
  edit: ManagerDevopsEdit;
  common?: {
    config: { component: string; collectedAt: string | null; items: { key: string; value: string | null; changed?: { old: string | null; new: string | null; at: string } }[] }[];
    changes: { id: string; component: string; key: string; oldValue: string | null; newValue: string | null; source: string; detectedAt: string }[];
    runs: { id: string; kind: string; trigger: string; status: string; startedBy: string | null; startedAt: string; finishedAt: string | null }[];
    lastError: string | null;
  };
  isilon?: {
    collectedAt: string | null;
    connectionOk: boolean | null;
    connectionError: string | null;
    errors: string[];
    quotas: ManagerDevopsQuota[];
    exports: { id: number | string | null; paths: string[]; clients: string[]; clientsTotal: number; readOnly: boolean }[];
    commands: { label: string; ok: boolean; error: string | null; durationMs: number }[];
  };
}
/** 요청 본문 — snake_case 로 보낸다(axios 요청은 변환하지 않는다). 비밀은 비우면 기존 값 유지. */
export interface ManagerDevopsInput {
  name: string;
  description?: string | null;
  owner?: string | null;
  cluster_ids: string[];
  host_kind?: 'k8s' | 'podman' | 'external';
  endpoint_url?: string | null;
  tls_verify?: boolean;
  cluster_id?: string | null;
  namespace?: string | null;
  workload_kind?: string | null;
  workload_name?: string | null;
  ssh_host?: string | null;
  ssh_port?: number | null;
  container_name?: string | null;
  ssh_username?: string | null;
  ssh_secret?: string | null;
  watch_enabled?: boolean;
  host?: string | null;
  port?: number | null;
  username?: string | null;
  secret?: string | null;
}
export type ManagerChartScope = 'cluster' | 'app' | 'os';
export interface ManagerChartSettings {
  charts: ManagerChartDef[];
  defaults: ManagerChartDef[];
  appCharts: ManagerChartDef[];
  appDefaults: ManagerChartDef[];
  osCharts: ManagerChartDef[];
  osDefaults: ManagerChartDef[];
}
export interface ManagerOverview {
  clusters: ManagerCluster[];
  generatedAt: string;
}
export interface ManagerChartDef {
  key: string;
  title: string;
  unit: string;
  max: number | null;
  /** PromQL 차트만 — Grafana 패널 차트는 비어 있다. */
  promql?: string;
  source?: 'promql' | 'grafana';
  grafana?: ManagerGrafanaPanelRef;
  /** Grafana 차트 — 공유 주소의 from·to 대신 화면 시간 범위를 쓴다(기본). */
  followRange?: boolean;
}
/** Grafana 변수 — 값 `$cluster` 는 클러스터마다 그 클러스터 이름(실시간 모드만). 이름이 키 변환에 바뀌지 않게 목록으로. */
export interface ManagerGrafanaVar { name: string; value: string }
export interface ManagerGrafanaPanelRef {
  base: string;
  uid: string;
  slug: string;
  panelId: number;
  orgId: number;
  /** live = 백엔드가 Grafana 조회 API 로 질의해 PEP 가 그림 · embed = Grafana d-solo iframe */
  mode: 'live' | 'embed';
  vars: ManagerGrafanaVar[];
  panelType: string;
  /** 공유 주소의 시간 범위(화면 범위를 따르지 않을 때) — 예: now-6h / now */
  from?: string;
  to?: string;
  datasource?: { uid: string; type: string } | null;
  queries?: { refId: string; expr: string }[];
}
export interface ManagerChart {
  key: string;
  title: string;
  unit: string;
  max: number | null;
  source?: 'promql' | 'grafana';
  grafana?: ManagerGrafanaPanelRef;
  followRange?: boolean;
  series: { clusterId: string; name: string; points: [number, number][]; last: number | null }[];
  errors: { clusterId: string; name: string; error: string }[];
}
export interface ManagerCharts {
  range: string;
  step: string;
  charts: ManagerChart[];
  offline: { clusterId: string; name: string; reason: string }[];
  /** 서버가 질의한 시각(epoch 초) */
  generatedAt?: number;
}
export interface ManagerGrafanaSettings {
  hosts: string[];
  hasToken: boolean;
  verifyTls: boolean;
}
export interface ManagerGrafanaParsed {
  base: string;
  host: string;
  uid: string;
  slug: string;
  panelId: number;
  orgId: number;
  vars: ManagerGrafanaVar[];
  from: string | null;
  to: string | null;
}
export interface ManagerGrafanaPanelInfo {
  type: string;
  title: string;
  unit: string;
  datasource: { uid: string; type: string } | null;
  queries: { refId: string; expr: string }[];
  supported: boolean;
  reason: string | null;
}
export interface ManagerGrafanaInspect {
  parsed: ManagerGrafanaParsed;
  hostAllowed: boolean;
  hasToken: boolean;
  panel: ManagerGrafanaPanelInfo | null;
  /** Grafana 가 iframe 임베드를 허용하는가(X-Frame-Options 없음) — 확인 못 하면 null */
  embedAllowed: boolean | null;
  dashboardTitle?: string;
  error: string | null;
}

// ── K8S LLM OPS / LLM 위키 ──────────────────────────────────────────────────
export type LlmOpsSeverity = 'critical' | 'warning' | 'info';
export type LlmOpsFindingState = 'open' | 'acked' | 'resolved' | 'dismissed';
export type LlmOpsSourceKey = 'matrix' | 'deep' | 'node';

export interface LlmOpsGuideStep {
  /** 서버가 명령 문자열로 다시 정한 값 — check(읽기 전용) | change(변경, 실행 버튼 없음·콘솔 이동만). */
  kind: 'check' | 'change';
  text: string;
  command: string;
  console: string | null;
}

export interface LlmOpsEvidence {
  source: LlmOpsSourceKey;
  group: string;
  ref: string;
  severity: LlmOpsSeverity;
  title: string;
  message: string;
  at: string | null;
}

export interface LlmOpsFinding {
  id: string;
  clusterId: string;
  clusterName: string | null;
  fingerprint: string;
  severity: LlmOpsSeverity;
  title: string;
  summary: string | null;
  rootCause: string | null;
  evidence: LlmOpsEvidence[];
  guideSteps: LlmOpsGuideStep[];
  citations: RagCitation[];
  confidence: number | null;
  degraded: boolean;
  state: LlmOpsFindingState;
  occurrences: number;
  feedback: 'up' | 'down' | null;
  firstSeen: string | null;
  lastSeen: string | null;
  resolvedAt: string | null;
  lastRunId: string | null;
  stateBy: string | null;
  wikiProposalId?: string | null;
}

export interface LlmOpsRunStep { name: string; label: string; status: string; detail?: string }

export interface LlmOpsRun {
  id: string;
  kind: 'analysis' | 'report' | 'wiki_sync' | 'wiki_compile';
  clusterId: string | null;
  sourceId: string | null;
  trigger: string;
  status: 'running' | 'succeeded' | 'failed' | 'partial';
  requestedBy: string | null;
  summary: Record<string, unknown>;
  llm: { status?: string; profile?: string; model?: string; latencyMs?: number; promptTokens?: number; completionTokens?: number; error?: string | null };
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  steps?: LlmOpsRunStep[];
  logLines?: [string, string, string][];
}

export interface LlmOpsIssueCounts { open: number; critical: number; warning: number; new: number; resolved: number; carryover: number }

export interface LlmOpsReport {
  id: string;
  scopeKey: string;
  clusterId: string | null;
  reportDate: string;
  overallStatus: 'healthy' | 'warning' | 'critical';
  degraded: boolean;
  trigger: string;
  runId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  issues: Partial<LlmOpsIssueCounts>;
  stats?: {
    status: string;
    clusters: number;
    issues: LlmOpsIssueCounts;
    matrix: Record<string, number>;
    perCluster: { clusterId: string; clusterName: string; status: string; issues: LlmOpsIssueCounts }[];
  };
  narrative?: { summary?: string; recommendations?: string[] };
  markdown?: string;
}

export interface LlmOpsOverviewCluster {
  clusterId: string;
  clusterName: string;
  status: string;
  open: number;
  critical: number;
  warning: number;
  topTitles: string[];
  lastAnalysis: { id: string; status: string; trigger: string; startedAt: string | null } | null;
}

export interface LlmOpsOverview {
  clusters: LlmOpsOverviewCluster[];
  latestReport: LlmOpsReport | null;
  settings: { autoAnalyze: string; reportEnabled: boolean; reportCron: string; reportTimezone: string };
}

export interface LlmOpsSettings {
  autoAnalyze: 'off' | 'critical' | 'warning';
  autoDebounceMinutes: number;
  windowHours: number;
  minSeverity: LlmOpsSeverity;
  maxSignals: number;
  useWiki: boolean;
  ragK: number;
  reportEnabled: boolean;
  reportCron: string;
  reportTimezone: string;
  reportPerCluster: boolean;
  reportAnalyzeFirst: boolean;
  carryoverDays: number;
  notifyInApp: boolean;
  wikiCompileOnSync: boolean;
  wikiFeedbackOnResolve: boolean;
}

export interface LlmWikiSource {
  id: string;
  name: string;
  kind: 'git' | 'upload' | 'path' | 'confluence';
  config: {
    url?: string; branch?: string; subdir?: string; username?: string; root?: string;
    /** confluence — 스페이스·상위 페이지·라벨 또는 CQL 범위, 최대 페이지 수, 주기 동기화 세션 사용자 */
    spaceKey?: string; parentPageId?: string; labels?: string; cql?: string; maxPages?: number | string; runAs?: string;
  };
  includeGlobs: string[];
  excludeGlobs: string[];
  credentialRef: string | null;
  scheduleCron: string | null;
  enabled: boolean;
  lastRevision: string | null;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncSummary: { documents?: number; added?: number; changed?: number; removed?: number; chunks?: number; embedded?: number; embedFailed?: number; proposals?: number };
  docCount: number;
  chunkCount: number;
  createdBy: string | null;
  createdAt: string | null;
}

export interface LlmWikiConfluencePreview {
  status: string;
  cql: string;
  detail?: string | null;
  items: { id: string; title: string; spaceKey: string; version: number | null; url: string; updated: string }[];
  more?: boolean;
  maxPages?: number;
  logs: { level: string; message: string }[];
}

export type LlmWikiSourceInput = Pick<LlmWikiSource, 'name' | 'kind' | 'config' | 'includeGlobs' | 'excludeGlobs' | 'credentialRef' | 'scheduleCron' | 'enabled'>;

export interface LlmWikiDocument {
  id: string;
  sourceId: string;
  path: string;
  title: string;
  /** 원본 문서 링크(Confluence 페이지) */
  sourceUrl?: string | null;
  lineCount: number;
  chunkCount: number;
  updatedAt: string | null;
}

export interface LlmWikiDocumentDetail extends LlmWikiDocument {
  sourceName: string | null;
  content: string;
  headings: { level: number; text: string; line: number }[];
  chunks: { id: string; ordinal: number; headingPath: string; lineFrom: number; lineTo: number; chars: number }[];
}

export interface LlmWikiHit {
  id: string;
  documentId: string;
  sourceId: string;
  path: string;
  docTitle: string;
  headingPath: string;
  text: string;
  lineFrom: number;
  lineTo: number;
  similarity: number | null;
}

export interface LlmWikiPage {
  id: string;
  slug: string;
  title: string;
  topic: string;
  version: number;
  approvedBy: string | null;
  updatedAt: string | null;
  openProposals: number;
  sourceCount: number;
  bodyMd?: string;
  history?: { version: number; at: string; by: string; reason: string; origin: string }[];
  sourceChunkIds?: string[];
}

export interface LlmWikiProposal {
  id: string;
  pageId: string;
  pageTitle: string | null;
  origin: 'compile' | 'finding' | 'manual';
  reason: string;
  bodyMd: string;
  currentBodyMd: string | null;
  sourceChunkIds: string[];
  findingId: string | null;
  state: 'open' | 'approved' | 'rejected';
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string | null;
}

// ── 시트(Excel 호환 표 문서) — 셀 형식 원천은 backend services/spreadsheet/model.py ──
export type SheetCellValue = string | number | boolean;
export interface SheetCell {
  r: number;               // 0-based 행
  c: number;               // 0-based 열
  v?: SheetCellValue;      // 값(수식이면 계산값 = Excel 캐시 값)
  f?: string;              // '=' 없는 수식
  s?: number;              // styles 번호
  t?: 'e';                 // 오류값(#DIV/0! 등)
}
export interface SheetBorderSide { style: string; color: string }
export interface SheetStyle {
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean;
  color?: string; size?: number; font?: string; fill?: string;
  h?: 'left' | 'center' | 'right'; v?: 'top' | 'middle' | 'bottom';
  wrap?: boolean; indent?: number; fmt?: string;
  border?: Partial<Record<'top' | 'right' | 'bottom' | 'left', SheetBorderSide>>;
}
export interface SheetMerge { r: number; c: number; rs: number; cs: number }
/** 조건부 서식 — cell(값 비교)·text(포함)·dup(중복)·scale(색조)·bar(데이터 막대). 범위는 "A1:C10". */
export interface SheetCond {
  range: string;
  kind: 'cell' | 'text' | 'dup' | 'scale' | 'bar';
  op?: 'gt' | 'lt' | 'ge' | 'le' | 'eq' | 'ne' | 'between' | 'notbetween';
  a?: string; b?: string;
  fill?: string; color?: string;
  lo?: string; mid?: string; hi?: string; bar?: string;
}
/** 데이터 유효성(목록) — items 또는 source(범위 참조) */
export interface SheetCheck { range: string; kind: 'list'; items: string[]; source?: string; strict: boolean }
export interface SheetNote { r: number; c: number; text: string; author?: string; at?: string }
export interface SheetFilter { range: string; rules: { col: number; values: string[] }[]; sort?: { col: number; asc: boolean } }
export interface SheetChart {
  id: string; kind: 'bar' | 'col' | 'line' | 'pie' | 'area' | 'scatter'; range: string; title: string;
  r: number; c: number; w: number; h: number;
  /** 가져온 파일에 있던 차트 — 내보낼 때 원본 그림을 되살린다 */
  original?: boolean;
}
/** 탭 2·3단계 속성(backend services/spreadsheet/model.py normalize_extras) — 키는 소문자 한 단어 */
export interface SheetExtras {
  uid?: string;
  conds?: SheetCond[];
  checks?: SheetCheck[];
  notes?: SheetNote[];
  filter?: SheetFilter | null;
  hrows?: number[];
  hcols?: number[];
  print?: string | null;
  charts?: SheetChart[];
}
export interface SheetName { name: string; ref: string }
export interface SheetTabData {
  id?: string;
  name: string;
  hidden: boolean;
  cells: SheetCell[];
  styles: SheetStyle[];
  colWidths: Record<string, number>;
  rowHeights: Record<string, number>;
  merges: SheetMerge[];
  freeze: { rows: number; cols: number };
  extras?: SheetExtras;
}
export interface SheetCompatWarning { sheet: string | null; kind: string; count: number; detail: string }
export interface SheetDocSummary {
  id: string;
  title: string;
  tenantId: string | null;
  source: 'pep' | 'xlsx' | 'csv';
  sourceFilename: string | null;
  owner: string | null;
  updatedBy: string | null;
  version: number;
  compatWarnings: SheetCompatWarning[];
  createdAt: string | null;
  updatedAt: string | null;
  tabCount: number;
  cellCount: number;
}
export interface SheetOriginalParts {
  filename: string | null;
  size: number;
  /** sheets: 탭 uid → {name, charts, images} · vba: 매크로 보관 여부 */
  parts: { sheets?: Record<string, { name: string; charts: number; images: number }>; vba?: boolean };
}
export interface SheetDoc extends SheetDocSummary { tabs: SheetTabData[]; names?: SheetName[]; original?: SheetOriginalParts | null }
export interface SheetImportReport {
  filename: string;
  sheets: { name: string; hidden: boolean; cells: number; formulas: number; merges: number }[];
  warnings: SheetCompatWarning[];
  stats: { cells: number; formulas: number; merges: number };
  names?: number;
  preserved?: SheetOriginalParts['parts'] | null;
}
export interface SheetDiffChange { sheet: string; addr: string; r: number; c: number; kind: 'added' | 'removed' | 'changed' | 'style'; before: SheetCellValue | null; after: SheetCellValue | null }
export interface SheetDiff {
  from: number; to: number;
  sheets: { sheet: string; kind: 'added' | 'removed' }[];
  changes: SheetDiffChange[];
  counts: { added: number; removed: number; changed: number; style: number };
  total: number; truncated: boolean;
}
export interface SheetSource { kind: string; title: string; columns: string[]; rows: (SheetCellValue | null)[][]; truncated: boolean }
export interface SheetImportResponse { dryRun: boolean; report: SheetImportReport; doc?: SheetDoc }
export interface SheetSaveResponse { id: string; version: number; updatedAt: string; updatedBy: string; tabs: { id: string; name: string }[] }
export interface SheetVersionItem { version: number; title: string; author: string | null; createdAt: string | null }

// ── 클러스터 라이프사이클(Day 0~3) · K8S 인스펙터 (`/api/v1/lifecycle`) ─────────────────────────
export type LifecycleStage = 'day0' | 'day1' | 'day2' | 'day3';
export type LifecycleStatus = 'pass' | 'warn' | 'fail' | 'pending' | 'na';

export interface LifecycleHistoryEntry {
  from: LifecycleStage; to: LifecycleStage; at: string; by: string; note: string; warns: string[]; kind: 'advance' | 'set';
}

export interface LifecycleState {
  stage: LifecycleStage;
  /** false = 아직 지정 안 함(운영 중 Day 2 로 본다). */
  stageSet: boolean;
  since: string | null;
  owner: string | null;
  history: LifecycleHistoryEntry[];
}

/* K8S 인스펙터 (/manager/clusters/:id/inspector) — 실행기(Bash·Ansible·Python·K8S API) 점검 항목·그룹(DAY0~3)·실행 */
export type InspectorExecutor = 'bash' | 'ansible' | 'python' | 'k8s_api';
export type InspectorArea = 'linux' | 'k8s' | 'hw' | 'core' | 'ops';
export type InspectorStatus = 'pass' | 'warn' | 'fail' | 'error' | 'na';
export interface InspectorOption { value: string; label: string }
export interface InspectorMeta {
  areas: InspectorOption[];
  executors: InspectorOption[];
  parses: InspectorOption[];
  ops: InspectorOption[];
  argParses: string[];
  noExpectedOps: string[];
  builtins: string[];
  pyImports: string[];
  ansibleModules: string[];
}
/** 실행기별 명령 — bash `command` · ansible `tasks`(YAML) · python `builtin`+`params` | `source` · k8s_api `path`+`namePath`. */
export interface InspectorSpec {
  command?: string;
  tasks?: string;
  builtin?: string;
  params?: Record<string, unknown>;
  source?: string;
  path?: string;
  namePath?: string;
}
export interface InspectorItemInput {
  key?: string | null;
  title: string;
  area: InspectorArea;
  executor: InspectorExecutor;
  spec: InspectorSpec;
  target: 'node' | 'cluster';
  nodeGlob: string | null;
  parse: string;
  parseArg: string | null;
  op: string;
  expected: string | null;
  severity: 'fail' | 'warn';
  groups: string[];
  hint: string;
  remediation: string | null;
  enabled: boolean;
}
export interface InspectorItem extends InspectorItemInput {
  key: string;
  /** 목록에 보이는 한 줄 명령. */
  command: string;
  /** 사람이 읽는 통과 조건 — 「첫 숫자 ≤ 85」. */
  condition: string;
  origin: 'builtin' | 'custom';
  sortOrder: number;
  updatedBy: string | null;
  updatedAt: string | null;
}
export interface InspectorGroup {
  key: string;
  name: string;
  hint: string;
  /** day0~day3 — 단계 전환 관문 그룹만. */
  stage: LifecycleStage | null;
  builtin: boolean;
  sortOrder: number;
  itemKeys: string[];
}
export interface InspectorNodeHit { name: string; value: string; status: InspectorStatus }
export interface InspectorResult {
  key: string;
  status: InspectorStatus | 'pending';
  value: string;
  nodes: InspectorNodeHit[];
  checkedAt: string | null;
}
export interface InspectorGroupStats extends InspectorGroup {
  total: number;
  passed: number;
  counts: Partial<Record<InspectorStatus | 'pending', number>>;
  blockers: { key: string; title: string; status: string }[];
  warns: { key: string; title: string; status: string }[];
}
export interface InspectorStep { name: InspectorExecutor; label: string; status: 'pending' | 'running' | 'done' | 'failed'; done: number; total: number }
export interface InspectorRun {
  id: string;
  seq: number;
  groupKeys: string[];
  status: 'running' | 'done' | 'failed';
  summary: Partial<Record<InspectorStatus, number>>;
  requestedBy: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  itemCount: number;
  error: string | null;
  itemKeys?: string[];
  results?: (Omit<InspectorResult, 'checkedAt' | 'status'> & { status: InspectorStatus; ms: number })[];
  steps?: InspectorStep[];
  logLines?: [string, string, string][];
}
export interface InspectorClusterDetail {
  cluster: { id: string; name: string };
  state: LifecycleState;
  nextStage: LifecycleStage | null;
  results: InspectorResult[];
  groups: InspectorGroupStats[];
  lastRun: InspectorRun | null;
}
export interface InspectorExecutorInfo {
  key: InspectorExecutor;
  label: string;
  settings: Record<string, string | number | boolean>;
  items: number;
}
export interface InspectorSshAuth { username: string; port: number; password?: string; privateKey?: string; useSudo: boolean }
export interface InspectorTestResult {
  status: InspectorStatus;
  value: string;
  nodes: InspectorNodeHit[];
  samples: { name: string; output: string; rc: number | null; error: string | null }[];
}

/* 차트메이커 (/chart-maker) — spec 은 차트 스펙 원형 그대로(키 변환 안 함), 검증은 vendor/chart-maker 의 zod 스키마 */
export interface ChartMakerClusterRef { id: string; name: string; prometheus: boolean; kubeconfig: boolean }
export interface ChartMakerMeta { user: string; canDelete: boolean; docSources: string[]; clusters: ChartMakerClusterRef[] }
export interface ChartMakerChartSummary {
  id: string; title: string; chart: string; clusterId: string | null; clusterName: string | null; version: number;
  createdBy: string | null; updatedBy: string | null; createdAt: string | null; updatedAt: string | null;
}
export interface ChartMakerVersionItem { version: number; message: string | null; author: string | null; createdAt: string | null }
export interface ChartMakerChart extends ChartMakerChartSummary { spec: unknown; versions: ChartMakerVersionItem[] }
export interface ChartMakerVersion extends ChartMakerVersionItem { spec: unknown }

// ── 문서 허브 색인 (/documents — GET /docs/index) ──
export type DocKind =
  | 'guide' | 'sheet' | 'ops_note' | 'command' | 'mindmap'
  | 'wiki_page' | 'wiki_doc' | 'arch_doc' | 'ops_report' | 'trend';
export interface DocIndexRow {
  kind: DocKind;
  id: string;
  title: string;
  category: string | null;
  status: string | null;
  author: string | null;
  source: string | null;
  /** 정상이면 null — 값이 있으면 문제 행(사유) */
  problem: string | null;
  updatedAt: string | null;
  /** 여는 곳 — 본문이 있는 종류는 열람 화면(`/documents/:kind/:id`), 나머지는 원래 화면·외부 URL(트렌드) */
  openUrl: string;
  /** 원래 화면(편집·전용 기능) */
  originUrl: string;
}
export interface DocDetail extends DocIndexRow {
  /** html = 에디터 본문(정화해 그린다), markdown */
  bodyFormat: 'html' | 'markdown';
  body: string;
  info: Array<{ label: string; value: string }>;
}
export interface DocRelatedItem extends DocIndexRow { similarity: number | null }
export interface DocIndexResponse { items: DocIndexRow[]; total: number; problems: number }
export interface DocIndexSummary {
  kinds: Array<{ kind: DocKind; total: number; problems: number }>;
  generatedAt: string;
}

// ── K8S 인스펙터 「모범 사례」「업그레이드 영향」 · 상세 서랍 「경로」 · 읽기 전용 MCP ──
export type K8sAuditLevel = 'crit' | 'warn';
export interface K8sAuditRule { key: string; label: string; category: string; help: string }
export interface K8sAuditTarget { kind: string; kindLabel: string; namespace: string; name: string }
export interface K8sAuditFinding extends K8sAuditTarget {
  rule: string; label: string; category: string; level: K8sAuditLevel; evidence: string;
}
export interface K8sAuditResponse {
  findings: K8sAuditFinding[];
  passed: (K8sAuditTarget & { rules: number })[];
  rules: K8sAuditRule[];
  activeRules: number;
  errors: string[];
  scannedAt: string;
}
export interface K8sAuditSettings {
  excludedNamespaces: string[];
  disabledRules: string[];
  rules: K8sAuditRule[];
}
export interface K8sUpgradeFinding {
  level: K8sAuditLevel; kind: string; namespace: string; name: string; apiVersion: string;
  replacement: string; removedIn: string; source: 'live' | 'helm'; release: string;
}
export interface K8sUpgradeResponse {
  current: string;
  gitVersion: string;
  target: string;
  choices: string[];
  path: string[];
  findings: K8sUpgradeFinding[];
  steps: { from: string; to: string; removedApis: string[]; found: number }[];
  nodes: { total: number; allowedSkew: number; incompatible: { name: string; version: string }[] };
  errors: string[];
}
export type K8sPathResult = 'pass' | 'fail' | 'warn' | 'info';
export interface K8sPathChain {
  service: string;
  port: string;
  route: string;
  hops: { step: string; result: K8sPathResult; check: string; reason: string }[];
  nodes: { kind: string; label: string; result: K8sPathResult }[];
}
export interface K8sPathResponse { kind: string; namespace: string; name: string; chains: K8sPathChain[]; error: string | null }
export interface McpTool { name: string; description: string }
export interface McpSettings {
  enabled: boolean;
  tools: Record<string, boolean>;
  maxTokenDays: number;
  toolList: McpTool[];
}
export interface McpToken {
  id: string; name: string; owner: string; prefix: string;
  createdAt: string; expiresAt: string | null; lastUsedAt: string | null;
  token?: string;
}
