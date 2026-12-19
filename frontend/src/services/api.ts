import axios, { type InternalAxiosRequestConfig } from 'axios';
import { Cluster, Addon, CheckLog, SummaryStats, ApiResponse, PaginatedResponse, Playbook, PlaybookRunOptions, AgentChatRequest, AgentChatResponse, AgentHealthResponse, MetricCard, MetricQueryResult, MetricSparklineResult, ClusterItem, WorkItem, WorkItemType, WorkItemListResponse, WorkItemCreate, WorkItemUpdate, WorkItemStatusResponse, KanbanStatus, UiSettings, ClusterLinksPayload, WorkGuide, WorkGuideCreate, WorkGuideUpdate, WorkGuideListResponse, OpsNote, OpsNoteCreate, OpsNoteUpdate, OpsNoteListResponse, MindMap, MindMapListItem, MindMapCreate, MindMapUpdate, MindMapNode, MindMapNodeCreate, MindMapNodeUpdate, ManagementServer, ManagementServerCreate, ManagementServerUpdate, ManagementServerListResponse, TopologyTraceRequest, TopologyTraceResponse, TrendDigest, TrendItem, TrendSource, ClusterTrendsResponse, ReleaseNotesResponse, CheckMatrixItem, CheckMatrixItemInput, CheckMatrixGrid, CheckMatrixHistory, CheckMatrixSettings, CheckMatrixRunbook, CheckMatrixRun, CheckMatrixRunDetail, CheckMatrixRunList, CheckMatrixBatchResult, SystemErrorListResponse, SystemDiagnostics, CheckMatrixCancelResult, CheckMatrixSourceConfigEntry, CheckMatrixCatalog, CheckMatrixItemPreviewInput, CheckMatrixItemPreviewResult, CheckMatrixItemSourceConfig, CheckMatrixItemDetail, ClusterStatusBreakdown, SchemaHealthReport, SchemaRepairResult, LlmSettings, LlmProfile, LlmProfileModels, LlmHealthEntry, LlmTestResult, LlmCredentialSummary, LlmUsageBucket, Tenant, TenantBrief, ClusterAccessLevel, HealthCheckRunResult, AddonCheckRunResult, SignupPublicConfig, SignupSubmitPayload, SignupSettings, SignupRequestList, SignupRequestItem, SignupStatus, ClusterCheckSummary, LockoutSettings, UnlockCodeResponse, TokenSsoSettings } from '@/types';
import { currentRequestOwner, OWNER_FIELD, publishFromResponse } from '@/lib/commandTrace';
import { newRequestId, REQUEST_ID_HEADER } from '@/lib/requestId';
import { isDebugEnabled, useDebugStore } from '@/stores/debugStore';
import { getAuthToken, expireAuthSession, type AuthUser } from '@/stores/authStore';

// snake_case → camelCase 변환 (Backend는 snake_case, Frontend는 camelCase)
function toCamelCase(str: string): string {
  return str.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

// camelCase → snake_case 변환 (Frontend → Backend 요청 시)
function toSnakeCase(str: string): string {
  return str.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

// dunder 스타일 리터럴 키(예: pageStyles 의 '__default__' 센티널)는 필드명이 아니라
// 맵의 고정 식별자이므로 camelCase/snake_case 변환 대상에서 제외한다 — 변환하면
// '__default__' → '_Default__' 로 깨져 조회가 항상 실패한다.
const LITERAL_KEY_RE = /^__.+__$/;

function convertKeys(obj: unknown): unknown {
  if (Array.isArray(obj)) return obj.map(convertKeys);
  if (obj !== null && typeof obj === 'object') {
    return Object.fromEntries(
      Object.entries(obj as Record<string, unknown>).map(([key, value]) => [
        LITERAL_KEY_RE.test(key) ? key : toCamelCase(key),
        convertKeys(value),
      ])
    );
  }
  return obj;
}

/** axios 를 거치지 않는 응답(SSE 이벤트 본문 등)을 화면 타입(camelCase)으로 바꾼다. */
export function camelizeKeys<T>(obj: unknown): T {
  return convertKeys(obj) as T;
}

/** 요청 본문 camelCase → snake_case. axios 를 거치지 않는 SSE(postSse) 본문을 만들 때 쓴다. */
export function snakeizeKeys(obj: unknown): unknown {
  return convertKeysToSnake(obj);
}

function convertKeysToSnake(obj: unknown): unknown {
  // 파일 업로드 본문(FormData·Blob)은 그대로 — 키 변환이 본문을 빈 객체로 만들지 않게.
  if ((typeof FormData !== 'undefined' && obj instanceof FormData) || (typeof Blob !== 'undefined' && obj instanceof Blob)) return obj;
  if (Array.isArray(obj)) return obj.map(convertKeysToSnake);
  if (obj !== null && typeof obj === 'object') {
    return Object.fromEntries(
      Object.entries(obj as Record<string, unknown>).map(([key, value]) => [
        LITERAL_KEY_RE.test(key) ? key : toSnakeCase(key),
        convertKeysToSnake(value),
      ])
    );
  }
  return obj;
}

// 동기 실행(요청 안에서 끝까지 도는 SSH·kubectl·ansible·체커)은 기본 30초 timeout 에 잘린다 — 서버 한도에 맞춘다.
// 프록시(nginx /api·ingress) read timeout 도 3600초라 이 값까지는 끊기지 않는다.
const SYNC_RUN_TIMEOUT = 5 * 60_000;
/** 서버 쪽 실행 한도(초) + 접속·응답 여유 — 서버가 먼저 끝내고 사유를 돌려주게 클라이언트를 조금 더 길게 둔다. */
const runTimeout = (serverSeconds: number, marginSeconds = 30) => (serverSeconds + marginSeconds) * 1000;

const api = axios.create({
  baseURL: '/api/v1',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor - camelCase → snake_case 자동 변환 + debug 로깅
type DebugConfig = InternalAxiosRequestConfig & { __debugStart?: number };
api.interceptors.request.use(
  (config) => {
    // Attach JWT if present. Skip the snake_case conversion for the login
    // payload (it goes to /auth/login, body is already snake_case keys).
    const token = getAuthToken();
    if (token) {
      config.headers.set('Authorization', `Bearer ${token}`);
    }
    // 요청 추적 ID — 재시도는 같은 ID 를 유지한다(lib/requestId.ts).
    if (!config.headers.has(REQUEST_ID_HEADER)) config.headers.set(REQUEST_ID_HEADER, newRequestId());
    // 이 요청을 보낸 실행 로그(lib/commandTrace) — 응답의 실행 명령을 그 실행에만 붙인다. 재시도는 같은 config 라 유지된다.
    const cfgExt = config as unknown as Record<string, unknown>;
    if (cfgExt[OWNER_FIELD] === undefined) {
      const owner = currentRequestOwner();
      if (owner) cfgExt[OWNER_FIELD] = owner;
    }
    // FormData/Blob/File 은 own-enumerable 프로퍼티가 없어 convertKeysToSnake 가
    // 빈 객체({})로 뭉개버린다 — multipart 업로드(backup import 등)가 깨지므로 건너뛴다.
    if (config.data && typeof config.data === 'object'
      && !(config.data instanceof FormData) && !(config.data instanceof Blob)) {
      config.data = convertKeysToSnake(config.data);
    }
    if (isDebugEnabled('global')) {
      (config as DebugConfig).__debugStart = performance.now();
      useDebugStore.getState().pushEvent({
        kind: 'request',
        method: config.method?.toUpperCase(),
        url: config.url,
        payload: config.data,
      });
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// GET 재시도 — 게이트웨이 502/503/504 와 네트워크 단절은 대개 일시적(replica 롤링, ingress
// 업스트림 교체, 백엔드 재기동)이라 짧은 백오프로 2회 재시도한다. 멱등한 GET 에만 적용하고
// 타임아웃(ECONNABORTED)·취소는 재시도하지 않는다. config.__noRetry 로 개별 opt-out.
type RetryConfig = InternalAxiosRequestConfig & { __retryCount?: number; __noRetry?: boolean };
const RETRY_STATUSES = new Set([502, 503, 504]);
const RETRY_DELAYS_MS = [500, 1500];
function retryDelay(error: unknown): number | null {
  const err = error as { config?: RetryConfig; response?: { status?: number }; code?: string } | undefined;
  const cfg = err?.config;
  if (!cfg || cfg.__noRetry || (cfg.method ?? 'get').toLowerCase() !== 'get') return null;
  const status = err?.response?.status;
  const network = !err?.response && err?.code !== 'ECONNABORTED' && err?.code !== 'ERR_CANCELED';
  if (!(status != null && RETRY_STATUSES.has(status)) && !network) return null;
  const n = cfg.__retryCount ?? 0;
  if (n >= RETRY_DELAYS_MS.length) return null;
  cfg.__retryCount = n + 1;
  return RETRY_DELAYS_MS[n];
}

// Response interceptor - snake_case → camelCase 자동 변환 + debug 로깅
api.interceptors.response.use(
  (response) => {
    // 관리자 요청이면 서버가 실제로 날린 명령을 헤더로 돌려준다 — 그 요청을 보낸 실행 로그에 CMD 줄로(lib/commandTrace).
    publishFromResponse(response);
    if (response.data && typeof response.data === 'object' && !(response.data instanceof Blob)) {
      response.data = convertKeys(response.data);
    }
    if (isDebugEnabled('global')) {
      const start = (response.config as DebugConfig).__debugStart;
      useDebugStore.getState().pushEvent({
        kind: 'response',
        method: response.config.method?.toUpperCase(),
        url: response.config.url,
        status: response.status,
        durationMs: start ? Math.round(performance.now() - start) : undefined,
      });
    }
    return response;
  },
  async (error) => {
    publishFromResponse(error?.response);
    const delay = retryDelay(error);
    if (delay != null) {
      await new Promise((r) => setTimeout(r, delay));
      return api.request(error.config as RetryConfig);
    }
    // 401 from any endpoint other than the login itself means the token is
    // missing/expired/invalid — drop the session so AuthGate routes back to
    // the login screen. Login's own 401 (bad credentials) is left for the
    // form to display. D-079: 무언 로그아웃이 아니라 사유('expired')와 보고 있던
    // 경로를 남겨 로그인 화면이 안내하고 재로그인 후 복귀시킨다.
    const url: string | undefined = error?.config?.url;
    if (error?.response?.status === 401 && !url?.endsWith('/auth/login')) {
      expireAuthSession();
    }
    if (isDebugEnabled('global')) {
      const start = (error?.config as DebugConfig | undefined)?.__debugStart;
      const rawDetail = error?.response?.data?.detail;
      const detailStr = typeof rawDetail === 'string'
        ? rawDetail
        : rawDetail !== undefined && rawDetail !== null
          ? JSON.stringify(rawDetail)
          : undefined;
      useDebugStore.getState().pushEvent({
        kind: 'error',
        method: error?.config?.method?.toUpperCase(),
        url: error?.config?.url,
        status: error?.response?.status,
        durationMs: start ? Math.round(performance.now() - start) : undefined,
        message: detailStr ?? (typeof error?.message === 'string' ? error.message : String(error?.message ?? '')),
      });
    }
    console.error('API Error:', error.response?.data || error.message);
    return Promise.reject(error);
  }
);

// ── Auth API ──────────────────────────────────────────────────────────────
// Response keys are camelCase post-interceptor; request keys are camelCase
// here and auto-converted to snake_case by the request interceptor.
export interface LoginResponse { accessToken: string; tokenType: string; user: AuthUser }

export type UserRoleApi = 'admin' | 'operator' | 'viewer';

export const authApi = {
  login: (username: string, password: string) =>
    api.post<LoginResponse>('/auth/login', { username, password }),
  me: () => api.get<AuthUser>('/auth/me'),
  /** 슬라이딩 재발급 — 만료 전 토큰을 새 토큰으로(로그인 시각 유지, SESSION_MAX_HOURS 넘으면 401). */
  refresh: () => api.post<LoginResponse>('/auth/refresh'),
  changeMyPassword: (currentPassword: string, newPassword: string) =>
    api.post<AuthUser>('/auth/me/password', { currentPassword, newPassword }),
  listUsers: () => api.get<AuthUser[]>('/auth/users'),
  createUser: (payload: { username: string; password: string; role: UserRoleApi; displayName?: string }) =>
    api.post<AuthUser>('/auth/users', payload),
  deleteUser: (id: string) => api.delete(`/auth/users/${id}`),
  updateUserRole: (id: string, role: UserRoleApi) =>
    api.put<AuthUser>(`/auth/users/${id}/role`, { role }),
  resetPassword: (id: string, newPassword: string) =>
    api.post<AuthUser>(`/auth/users/${id}/password`, { newPassword }),

  // ── 계정 잠금 — 5회 실패 잠금 + 등록 메일 6자리 인증번호(services/account_lockout.py). ──
  /** 관리자 잠금 해제 — 실패 횟수 0, 발급된 인증번호 무효. */
  unlockUser: (id: string) => api.post<AuthUser>(`/auth/users/${id}/unlock`),
  /** 로그인 화면(public) — 잠긴 계정의 등록 메일로 인증번호를 보낸다. */
  requestUnlockCode: (username: string) =>
    api.post<UnlockCodeResponse>('/auth/unlock/request', { username }),
  /** 로그인 화면(public) — 인증번호가 맞으면 잠금 해제. */
  verifyUnlockCode: (username: string, code: string) =>
    api.post<{ unlocked: boolean }>('/auth/unlock/verify', { username, code }),
  lockoutSettings: () => api.get<LockoutSettings>('/auth/lockout/settings'),
  updateLockoutSettings: (payload: Partial<Omit<LockoutSettings, 'bounds' | 'mailReady'>>) =>
    api.put<LockoutSettings>('/auth/lockout/settings', payload),

  // ── 가입 신청 + 관리자 승인 — 설정 원천은 AppSetting `auth.signup`(Settings ▸ 가입 신청). ──
  /** 로그인 화면의 "가입 신청" 노출 여부·폼 정책(public). */
  signupConfig: () => api.get<SignupPublicConfig>('/auth/signup/config'),
  /** 신청 접수(public, 202) — 계정은 관리자 승인 때 만들어진다. */
  submitSignup: (payload: SignupSubmitPayload) =>
    api.post<{ ok: boolean; detail: string }>('/auth/signup', payload),
  signupSettings: () => api.get<SignupSettings>('/auth/signup/settings'),
  updateSignupSettings: (payload: Partial<Omit<SignupSettings, 'ldapEnabled' | 'oidcEnabled'>>) =>
    api.put<SignupSettings>('/auth/signup/settings', payload),
  listSignupRequests: (status: SignupStatus | 'all') =>
    api.get<SignupRequestList>('/auth/signup/requests', { params: { status } }),
  approveSignup: (id: string, role: 'viewer' | 'operator', note?: string) =>
    api.post<SignupRequestItem>(`/auth/signup/requests/${id}/approve`, { role, note: note || null }),
  rejectSignup: (id: string, note?: string) =>
    api.post<SignupRequestItem>(`/auth/signup/requests/${id}/reject`, { note: note || null }),

  // ── 사내 IdP SSO(OIDC) — R-7. 설정 원천은 AppSetting `auth.oidc`(Settings ▸ 접근 제어). ──
  /** 로그인 화면 버튼 노출 여부(public) — enabled·displayName 만. */
  oidcConfig: () => api.get<{ enabled: boolean; displayName: string }>('/auth/oidc/config'),
  /** SSO 시작 주소 — axios 호출이 아니라 브라우저가 이동한다(서버가 IdP 로 302). */
  oidcLoginUrl: (returnTo?: string | null) =>
    `${api.defaults.baseURL ?? '/api/v1'}/auth/oidc/login${returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ''}`,
  /** 콜백 handoff code(1회용·60초) → 세션 토큰 + 로그인 시 보낸 복귀 경로. */
  oidcExchange: (code: string) =>
    api.post<LoginResponse & { returnTo: string }>('/auth/oidc/exchange', { code }),
  oidcSettings: () => api.get<{
    enabled: boolean; displayName: string; issuer: string; clientId: string; hasSecret: boolean;
    scopes: string; usernameClaim: string; displayNameClaim: string; emailClaim: string;
    autoProvision: boolean; defaultRole: 'viewer' | 'operator'; allowedDomains: string[];
    requireEmailVerified: boolean; publicBaseUrl: string; redirectUri: string;
  }>('/auth/oidc/settings'),
  /** 보낸 키만 바뀐다. clientSecret 은 입력했을 때만 교체, clearClientSecret 이면 삭제. */
  updateOidcSettings: (payload: Partial<{
    enabled: boolean; displayName: string; issuer: string; clientId: string; clientSecret: string;
    clearClientSecret: boolean; scopes: string; usernameClaim: string; displayNameClaim: string;
    emailClaim: string; autoProvision: boolean; defaultRole: 'viewer' | 'operator';
    allowedDomains: string[]; requireEmailVerified: boolean; publicBaseUrl: string;
  }>) => api.put('/auth/oidc/settings', payload),
  /** 연결 확인 — discovery·JWKS 를 실제로 받아 본다(issuer 를 비우면 저장된 값). */
  testOidcSettings: (issuer?: string) => api.post<{
    ok: boolean;
    steps: { name: string; ok: boolean; detail: string }[];
    authorizationEndpoint?: string; tokenEndpoint?: string; userinfoEndpoint?: string | null;
    algorithms?: string[]; pkceS256?: boolean; jwksKeys?: number;
  }>('/auth/oidc/settings/test', { issuer: issuer || null }),

  // ── 사내 토큰 SSO(쿠키 토큰 + IAM 검증 API) — D-264. 설정 원천은 AppSetting `auth.token_sso`. ──
  tokenSsoConfig: () => api.get<{ enabled: boolean; displayName: string; autoRedirect: boolean }>('/auth/token-sso/config'),
  /** 브라우저가 이동한다(서버가 SSO 로그인 페이지로 302). */
  tokenSsoLoginUrl: (returnTo?: string | null) =>
    `${api.defaults.baseURL ?? '/api/v1'}/auth/token-sso/login${returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ''}`,
  tokenSsoExchange: (code: string) =>
    api.post<LoginResponse & { returnTo: string }>('/auth/token-sso/exchange', { code }),
  tokenSsoSettings: () => api.get<TokenSsoSettings>('/auth/token-sso/settings'),
  /** 보낸 키만 바뀐다. serviceKey 는 입력했을 때만 교체, clearServiceKey 면 삭제. */
  updateTokenSsoSettings: (payload: Partial<Omit<TokenSsoSettings, 'hasServiceKey' | 'callbackUrl'> & {
    serviceKey: string; clearServiceKey: boolean;
  }>) => api.put<TokenSsoSettings>('/auth/token-sso/settings', payload),
  /** 연결 확인 — token 을 비우면 이 브라우저의 토큰 쿠키로 IAM 검증 API 를 불러 본다. */
  testTokenSsoSettings: (token?: string) => api.post<{
    ok: boolean;
    steps: { name: string; ok: boolean; detail: string }[];
    /** 가린 응답 JSON 원문(키 이름 그대로 — 경로 설정에 쓴다). */
    responsePreview: string | null;
    username: string | null;
  }>('/auth/token-sso/settings/test', { token: token || null }),

  // ── 사내 디렉터리(LDAP/AD) — R-7. 로그인은 /auth/login 그대로, 설정 원천은 AppSetting `auth.ldap`. ──
  ldapSettings: () => api.get<{
    enabled: boolean; serverUrls: string[]; startTls: boolean; tlsVerify: boolean; caCertPem: string;
    timeoutSeconds: number; bindMode: 'direct' | 'search'; bindDnTemplate: string; serviceBindDn: string;
    hasBindPassword: boolean; userSearchBase: string; userSearchFilter: string; displayNameAttribute: string;
    emailAttribute: string; groupAttribute: string; allowedGroups: string[]; autoProvision: boolean;
    defaultRole: 'viewer' | 'operator'; priority: 'local_first' | 'ldap_first'; protectLocalAdmins: boolean;
    /** 백엔드 이미지에 ldap3 모듈이 있는지. */
    moduleAvailable: boolean;
  }>('/auth/ldap/settings'),
  /** 보낸 키만 바뀐다. bindPassword 는 입력했을 때만 교체(암호화 저장), clearBindPassword 면 삭제. */
  updateLdapSettings: (payload: Partial<{
    enabled: boolean; serverUrls: string[]; startTls: boolean; tlsVerify: boolean; caCertPem: string;
    timeoutSeconds: number; bindMode: 'direct' | 'search'; bindDnTemplate: string; serviceBindDn: string;
    bindPassword: string; clearBindPassword: boolean; userSearchBase: string; userSearchFilter: string;
    displayNameAttribute: string; emailAttribute: string; groupAttribute: string; allowedGroups: string[];
    autoProvision: boolean; defaultRole: 'viewer' | 'operator'; priority: 'local_first' | 'ldap_first';
    protectLocalAdmins: boolean;
  }>) => api.put('/auth/ldap/settings', payload),
  /** 연결 확인 — 서버 연결 → 서비스 바인드 → (선택) 사용자 검색(비밀번호 없이 검색만). 함께 보낸 설정 값은
   *  저장하지 않고 저장된 설정 위에 얹어 확인한다. 실패도 200 + 단계별 결과. */
  testLdapSettings: (payload: Partial<{
    serverUrls: string[]; startTls: boolean; tlsVerify: boolean; caCertPem: string; timeoutSeconds: number;
    bindMode: 'direct' | 'search'; bindDnTemplate: string; serviceBindDn: string; bindPassword: string;
    clearBindPassword: boolean; userSearchBase: string; userSearchFilter: string; displayNameAttribute: string;
    emailAttribute: string; groupAttribute: string; allowedGroups: string[]; testUsername: string;
  }>) => api.post<{
    ok: boolean;
    steps: { name: string; ok: boolean; detail: string }[];
    warnings?: string[];
    server?: string;
    user?: { dn: string; displayName?: string | null; email?: string | null; groups?: string[]; groupAllowed?: boolean };
  }>('/auth/ldap/settings/test', payload),
};

// ── Audit logs API ────────────────────────────────────────────────────────
export interface AuditLogQuery {
  page?: number;
  pageSize?: number;
  action?: string;
  /** 액션 패밀리 필터 — 'batch_job.' 이면 batch_job.* 전부 (action 과 동시 지정 시 action 우선). */
  actionPrefix?: string;
  targetType?: string;
  actorUsername?: string;
  status?: string;
  /** 귀속 테넌트 id, 또는 'none'(귀속 없음) */
  tenantId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export const systemDiagnosticsApi = {
  // Celery inspect(최대 3초)·DB 조회를 서버가 모으므로 기본 30초보다 넉넉하게 둘 필요는 없다.
  get: () => api.get<SystemDiagnostics>('/system-diagnostics'),
};

export const systemErrorsApi = {
  list: (params: { requestId?: string; path?: string; page?: number; pageSize?: number } = {}) =>
    api.get<SystemErrorListResponse>('/system-errors', {
      params: {
        request_id: params.requestId || undefined,
        path: params.path || undefined,
        page: params.page,
        page_size: params.pageSize,
      },
    }),
};

export const auditLogsApi = {
  list: (params: AuditLogQuery = {}) => {
    // Manual snake_case for query params so axios doesn't double-convert.
    const q: Record<string, string | number> = {};
    if (params.page) q.page = params.page;
    if (params.pageSize) q.page_size = params.pageSize;
    if (params.action) q.action = params.action;
    if (params.actionPrefix) q.action_prefix = params.actionPrefix;
    if (params.targetType) q.target_type = params.targetType;
    if (params.actorUsername) q.actor_username = params.actorUsername;
    if (params.status) q.status = params.status;
    if (params.tenantId) q.tenant_id = params.tenantId;
    if (params.dateFrom) q.date_from = params.dateFrom;
    if (params.dateTo) q.date_to = params.dateTo;
    return api.get<import('@/types').AuditLogListResponse>('/audit-logs', { params: q });
  },
};

export const releaseNotesApi = {
  list: () => api.get<ReleaseNotesResponse>('/release-notes'),
};

// Clusters API
export const clustersApi = {
  getAll: () => api.get<ApiResponse<Cluster[]>>('/clusters'),
  getById: (id: string) => api.get<ApiResponse<Cluster>>(`/clusters/${id}`),
  create: (data: Partial<Cluster> & { kubeconfigContent?: string; skipConnectivityCheck?: boolean }) =>
    api.post<ApiResponse<Cluster>>('/clusters', data),
  // 값 해제(빈 입력)는 `null` 로 보내야 저장된다 — `undefined` 는 JSON 직렬화에서 사라지고
  // 백엔드 `exclude_unset=True` 가 "미전송 = 기존 값 유지"로 처리한다. (DESIGN.md D-031/D-041)
  update: (id: string, data: Partial<Cluster> | import('@/types').ClusterManageUpdate) =>
    api.put<ApiResponse<Cluster>>(`/clusters/${id}`, data),
  delete: (id: string) => api.delete(`/clusters/${id}`),
  reorder: (clusterIds: string[]) =>
    api.post<{ updated: number }>('/clusters/reorder', { clusterIds }),
  getStatusBreakdown: (id: string) =>
    api.get<ClusterStatusBreakdown>(`/clusters/${id}/status-breakdown`),
  getKubeconfig: (id: string) =>
    api.get<{ content: string; path: string }>(`/clusters/${id}/kubeconfig`),
  updateKubeconfig: (id: string, content: string) =>
    api.put<{ content: string; path: string }>(`/clusters/${id}/kubeconfig`, { content }),
  autoUpdate: (id: string, opts?: { dryRun?: boolean; signal?: AbortSignal }) =>
    api.post<{
      clusterId: string;
      clusterName: string;
      dryRun?: boolean;
      updated?: Record<string, unknown>;
      current?: Record<string, unknown>;
      proposed?: Record<string, unknown>;
      diff?: { field: string; current: unknown; proposed: unknown; changed: boolean }[];
      warnings: string[];
    }>(`/clusters/${id}/auto-update`, undefined, {
      params: opts?.dryRun ? { dry_run: 'true' } : undefined,
      signal: opts?.signal,
      timeout: SYNC_RUN_TIMEOUT,
    }),
  getCiliumConfig: (id: string) =>
    api.get<{ live: string | null; stored: string | null; /** live | stored | none | masked(viewer 숨김 정책) */ source: string; error: string | null }>(`/clusters/${id}/cilium-config`),
  updateCustomValues: (id: string, values: Record<string, unknown>) =>
    api.put<{ clusterId: string; customValues: Record<string, unknown> }>(
      `/clusters/${id}/custom-values`, { values },
    ),
};

// 백업 / 복구
export interface BackupMetaTable { name: string; rows: number; isLog: boolean }
export interface BackupMetaResponse { version: string; totalRows: number; tables: BackupMetaTable[]; logTables: string[] }
export interface BackupImportTableDiff {
  name: string; incoming: number; existing: number;
  insertCount: number; updateCount: number; unchangedCount: number; deleteCandidates: number;
}
export interface BackupImportDiff {
  version?: string | null; createdAt?: string | null;
  backupOptions: Record<string, unknown>;
  totalIncoming: number; totalExisting: number;
  tables: BackupImportTableDiff[];
}
export interface BackupImportResponse {
  dryRun: boolean; mode: 'merge' | 'replace';
  inserted: number; updated: number; deleted: number;
  errors: string[]; diff: BackupImportDiff;
}

export const schemaHealthApi = {
  // 모델 vs 실제 DB 드리프트 점검 (admin)
  get: () => api.get<SchemaHealthReport>('/schema-health'),
  // 안전한 드리프트만 복구 — dryRun 이면 실행할 SQL 만 확인
  repair: (dryRun = false) =>
    api.post<SchemaRepairResult>('/schema-health/repair', undefined, { params: { dry_run: dryRun } }),
};

export const backupApi = {
  meta: () => api.get<BackupMetaResponse>('/backup/meta'),
  // export → blob
  exportDownload: (includeLogs = false, includeSensitive = false) =>
    api.get('/backup/export', {
      params: { include_logs: includeLogs, include_sensitive: includeSensitive },
      responseType: 'blob',
      // 서버가 테이블을 차례로 스트리밍한다 — 대형 DB 는 전송에 수 분이 걸려 기본 30초에 끊긴다.
      timeout: 10 * 60_000,
    }),
  importPreview: (file: File, mode: 'merge' | 'replace', includeLogs: boolean) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', mode);
    fd.append('include_logs', String(includeLogs));
    return api.post<BackupImportResponse>('/backup/import/preview', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 5 * 60_000,   // 대용량 파싱 고려 5분
    });
  },
  importApply: (file: File, mode: 'merge' | 'replace', includeLogs: boolean, confirm: boolean) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', mode);
    fd.append('include_logs', String(includeLogs));
    fd.append('confirm', String(confirm));
    return api.post<BackupImportResponse>('/backup/import', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 10 * 60_000,
    });
  },
};

// Cluster 커스텀 컬럼 (Confluence 스타일)
export const clusterCustomFieldsApi = {
  list: () =>
    api.get<{ data: import('@/types').ClusterCustomField[] }>('/cluster-custom-fields'),
  create: (data: import('@/types').ClusterCustomFieldCreate) =>
    api.post<import('@/types').ClusterCustomField>('/cluster-custom-fields', data),
  update: (id: string, data: import('@/types').ClusterCustomFieldUpdate) =>
    api.put<import('@/types').ClusterCustomField>(`/cluster-custom-fields/${id}`, data),
  delete: (id: string) =>
    api.delete(`/cluster-custom-fields/${id}`),
};

// Work item 커스텀 필드
export const workItemCustomFieldsApi = {
  list: () =>
    api.get<{ data: import('@/types').WorkItemCustomField[] }>('/work-item-custom-fields'),
};

// Versions API — 클러스터 컴포넌트 버전/설정 스냅샷 수집(서비스 구성 "현재 값 수집" 이 쓴다).
// SSH 수집(etcd systemd·kubelet·커널 파라미터·containerd·kubeadm 인증서·노드 NIC)은 components/versions 모달이 스트림으로 부른다.

/** `POST /collect-versions` 응답의 컴포넌트별 결과 — 실행 로그가 대상마다 한 줄씩 남긴다. */
export interface VersionCollectComponent {
  component: string;
  version: string | null;
  changed: boolean;
}

export const versionsApi = {
  collect: (clusterId: string, signal?: AbortSignal) =>
    api.post<{
      clusterId: string; changed: number; errors: string[]; collectedAt: string;
      /** 구버전 백엔드는 이 필드가 없다. */
      components?: VersionCollectComponent[];
    }>(
      `/clusters/${clusterId}/collect-versions`, undefined, { signal, timeout: SYNC_RUN_TIMEOUT },
    ),
};

// Bulk SSH/SCP API
export interface NodeSummary {
  name: string;
  internalIp?: string | null;
  externalIp?: string | null;
  roles: string[];
  ready: boolean;
  os?: string | null;
  kubeletVersion?: string | null;
}

export interface BulkExecResultItem {
  host: string;
  /** 사용자가 선택한 노드 이름 (있으면 host 대신 이 값을 화면에 표시) */
  name?: string | null;
  clusterId?: string | null;
  clusterName?: string | null;
  status: 'ok' | 'error' | 'timeout' | 'auth_error' | 'connect_error';
  exitCode?: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  error?: string | null;
}

export interface BulkExecResponse {
  action: 'ssh' | 'scp';
  mode: 'sequential' | 'parallel';
  total: number;
  okCount: number;
  errorCount: number;
  totalDurationMs: number;
  results: BulkExecResultItem[];
}

export interface BulkExecRequest {
  clusterId?: string;
  action: 'ssh' | 'scp';
  targets: {
    host: string;
    username?: string;
    port?: number;
    /** 표시용 노드 이름 — 결과 테이블에 그대로 echo back 됨 */
    name?: string;
    clusterId?: string;
    clusterName?: string;
  }[];
  username: string;
  port: number;
  password?: string;
  privateKey?: string;
  command?: string;
  /** command 가 python 스크립트 본문일 때만 지정 — 서버가 원격 python3 로 감싸 실행 */
  language?: 'bash' | 'python';
  scpContent?: string;
  scpRemotePath?: string;
  mode: 'sequential' | 'parallel';
  parallelism: number;
  connectTimeout: number;
  execTimeout: number;
  /** 청크 단위 병렬 실행 — 대규모 배치에서 메모리/베스천 부담 완화 */
  chunkSize?: number;
  chunkPauseMs?: number;
}

export interface FetchFileRequest {
  /** 읽어올 원본 노드 — 업로드 대상(targets)과는 별개 */
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  remotePath: string;
  connectTimeout: number;
}

export interface FetchFileResponse {
  host: string;
  status: 'ok' | 'error' | 'timeout' | 'auth_error' | 'connect_error';
  content: string;
  size: number;
  error?: string | null;
  // 연결/파일확인/읽기 각 단계에서 무엇을 시도했는지 — 연결 실패의 "왜"를 화면에서
  // 바로 보여주기 위함(batch_job 실행 추적과 동일 shape).
  steps?: import('@/types').DeepCheckExecStep[];
  commands?: BatchJobCommandTrace[];
}

export const bulkExecApi = {
  nodeList: (clusterId: string) =>
    api.get<{ clusterId: string; clusterName: string; nodes: NodeSummary[] }>(
      `/clusters/${clusterId}/node-list`,
    ),
  fetchFile: (payload: FetchFileRequest, signal?: AbortSignal) =>
    api.post<FetchFileResponse>('/bulk-exec/fetch-file', payload, { signal }),
  run: (payload: BulkExecRequest, signal?: AbortSignal) => {
    // 대규모 호스트 실행 시간 추정: 청크 수 × (exec_timeout+connect_timeout+pause) + 여유.
    // 기본 30초 timeout 은 100+ 호스트에서 바로 끊겨 에러가 됨.
    const n = payload.targets?.length ?? 0;
    const chunk = (payload as { chunkSize?: number }).chunkSize ?? 30;
    const perChunk = (payload.connectTimeout + payload.execTimeout) * 1000 + 500;
    const estimate = Math.ceil(n / chunk) * perChunk + 10_000;
    const timeout = Math.max(60_000, Math.min(estimate, 30 * 60_000));   // 1분~30분 범위
    return api.post<BulkExecResponse>('/bulk-exec/run', payload, { signal, timeout });
  },
};

// etcdctl API
export interface EtcdMasterCandidate {
  name: string;
  internalIp?: string | null;
  externalIp?: string | null;
}

export interface EtcdPreset {
  key: string;
  label: string;
  args: string;
}

export interface EtcdCtlRunResponse {
  host: string;
  status: 'ok' | 'error' | 'timeout' | 'auth_error' | 'connect_error';
  exitCode?: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  error?: string | null;
  executedCommand: string;
}

export interface EtcdCtlRunRequest {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  args: string;
  envFile: string;
  useEnv: boolean;
  extraEnv?: Record<string, string>;
  etcdctlPath: string;
  timeout: number;
}

export interface EtcdLogsRequest {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  unit: string;
  tail: number;
  since?: string;
  grep?: string;
}

export interface McPreset {
  key: string;
  label: string;
  args: string;
}

export interface McRunRequest {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  args: string;
  alias: string;
  mcPath: string;
  extraEnv?: Record<string, string>;
  timeout: number;
}

export const mcApi = {
  presets: (clusterId: string) =>
    api.get<{ presets: import('@/types').McEffectivePreset[] }>(`/clusters/${clusterId}/mc/presets`),
  run: (clusterId: string, payload: McRunRequest, signal?: AbortSignal) =>
    api.post<EtcdCtlRunResponse>(`/clusters/${clusterId}/mc/run`, payload, { signal, timeout: runTimeout(payload.timeout || 60) }),
  getPersonalPresets: () =>
    api.get<import('@/types').McPersonalPresets>('/mc/presets/personal'),
  savePersonalPresets: (payload: import('@/types').McPersonalPresets) =>
    api.put<import('@/types').McPersonalPresets>('/mc/presets/personal', payload),
  getSharedPresets: () =>
    api.get<{ presets: McPreset[] }>('/mc/presets/shared'),
  saveSharedPresets: (presets: McPreset[]) =>
    api.put<{ presets: McPreset[] }>('/mc/presets/shared', { presets }),
};

// ── Terminal / log Appearance API ───────────────────────────────────────────
export const terminalAppearanceApi = {
  get: () =>
    api.get<import('@/types').TerminalAppearanceResponse>('/terminal-appearance'),
  save: (appearance: import('@/types').TerminalAppearance) =>
    api.put<import('@/types').TerminalAppearanceResponse>('/terminal-appearance', { appearance }),
  saveShared: (templates: import('@/types').TerminalTemplate[]) =>
    api.put<{ templates: import('@/types').TerminalTemplate[] }>('/terminal-appearance/shared', { templates }),
};

export const etcdctlApi = {
  presets: (clusterId: string) =>
    api.get<{ presets: EtcdPreset[] }>(`/clusters/${clusterId}/etcdctl/presets`),
  masters: (clusterId: string) =>
    api.get<{ clusterId: string; clusterName: string; candidates: EtcdMasterCandidate[] }>(
      `/clusters/${clusterId}/etcdctl/master-candidates`,
    ),
  run: (clusterId: string, payload: EtcdCtlRunRequest, signal?: AbortSignal) =>
    api.post<EtcdCtlRunResponse>(`/clusters/${clusterId}/etcdctl/run`, payload, { signal, timeout: runTimeout(payload.timeout || 30) }),
  logs: (clusterId: string, payload: EtcdLogsRequest, signal?: AbortSignal) =>
    api.post<EtcdCtlRunResponse>(`/clusters/${clusterId}/etcdctl/logs`, payload, { signal, timeout: runTimeout(60) }),
};

// Health API
export const healthApi = {
  runCheck: (clusterId: string) =>
    api.post<HealthCheckRunResult>(`/health/check/${clusterId}`, undefined, { timeout: SYNC_RUN_TIMEOUT }),
  runAddonCheck: (clusterId: string, addonId: string) =>
    api.post<AddonCheckRunResult>(`/health/check/${clusterId}/addons/${addonId}`, undefined, { timeout: 2 * 60_000 }),
  getAddons: (clusterId: string) => api.get<ApiResponse<Addon[]>>(`/health/addons/${clusterId}`),
  getSummary: () => api.get<ApiResponse<SummaryStats>>('/health/summary'),
  exportReport: (clusterId?: string, fmt: 'md' | 'csv' = 'md') =>
    api.get('/health/report', {
      params: { ...(clusterId ? { cluster_id: clusterId } : {}), fmt },
      responseType: 'blob',
    }),
  createAddon: (data: Partial<Addon>) => api.post<ApiResponse<Addon>>('/health/addons', data),
  updateAddon: (addonId: string, data: Partial<Addon>) => api.put<ApiResponse<Addon>>(`/health/addons/${addonId}`, data),
  deleteAddon: (addonId: string) => api.delete(`/health/addons/${addonId}`),
};

// History API
export const historyApi = {
  getLogs: (clusterId?: string, page = 1, pageSize = 20) =>
    // GET 쿼리 파라미터는 요청 인터셉터의 camelCase→snake_case 변환이 적용되지 않아
    // (params 가 아니라 body 만 변환) 백엔드 파라미터명(cluster_id/page_size)을 직접 맞춘다.
    api.get<PaginatedResponse<CheckLog>>('/history', {
      params: { cluster_id: clusterId, page, page_size: pageSize },
    }),
};

// 클러스터 콘솔 ▸ Ansible ▸ 모듈(ad-hoc) 실행·프리셋 설정
export const ansibleConsoleApi = {
  getSettings: () => api.get<import('@/types').AnsibleConsoleSettings>('/ansible-console/settings'),
  savePresets: (presets: import('@/types').AnsiblePreset[]) =>
    api.put<import('@/types').AnsibleConsoleSettings>('/ansible-console/settings/presets', { presets }),
  saveSettings: (data: { read_modules?: string[]; timeout_seconds?: number }) =>
    api.put<import('@/types').AnsibleConsoleSettings>('/ansible-console/settings', data),
  startRun: (clusterId: string, opts: import('@/types').AnsibleAdhocRunOptions) =>
    api.post<{ runId: string; status: string }>(`/ansible-console/clusters/${clusterId}/adhoc`, opts),
  getRunProgress: (runId: string, since = 0) =>
    api.get<import('@/types').AnsibleAdhocRunProgress>(`/ansible-console/adhoc/${runId}`, { params: { since } }),
  cancelRun: (runId: string) =>
    api.post<import('@/types').AnsibleAdhocRunProgress>(`/ansible-console/adhoc/${runId}/cancel`),
  getRuns: (clusterId: string, limit = 50) =>
    api.get<{ data: import('@/types').AnsibleAdhocRun[] }>(`/ansible-console/clusters/${clusterId}/adhoc`, { params: { limit } }),
};

// Playbooks API
export const playbooksApi = {
  getAll: (clusterId?: string) =>
    api.get<ApiResponse<Playbook[]>>('/playbooks', {
      params: clusterId ? { clusterId } : {},
    }),
  create: (data: Partial<Playbook>) => api.post<ApiResponse<Playbook>>('/playbooks', data),
  update: (id: string, data: import('@/types').PlaybookUpdatePayload) =>
    api.put<ApiResponse<Playbook>>(`/playbooks/${id}`, data),
  delete: (id: string) => api.delete(`/playbooks/${id}`),
  // R1 — 백그라운드 실행 시작. 자격증명은 이 요청 본문으로만 가고 서버에 저장되지 않는다.
  startRun: (id: string, creds?: PlaybookRunOptions) =>
    api.post<import('@/types').PlaybookRunStart>(`/playbooks/${id}/runs`, creds ?? {}),
  // R1 — 진행·로그(since 이후 줄만).
  getRunProgress: (runId: string, since = 0) =>
    api.get<import('@/types').PlaybookRunProgress>(`/playbooks/runs/${runId}`, { params: { since } }),
  // R2 — 실행 취소(실행 스레드가 1초 안에 ansible 프로세스를 끊는다).
  cancelRun: (runId: string) =>
    api.post<import('@/types').PlaybookRunProgress>(`/playbooks/runs/${runId}/cancel`),
  // D-066 — append-only 실행 이력(최신 lastResult 덮어쓰기와 별개로 전부 보존).
  getRuns: (id: string, limit = 50) =>
    api.get<ApiResponse<import('@/types').PlaybookRunHistoryEntry[]>>(`/playbooks/${id}/runs`, {
      params: { limit },
    }),
  toggleDashboard: (id: string) => api.patch<ApiResponse<Playbook>>(`/playbooks/${id}/dashboard`),
  getDashboard: (clusterId: string) => api.get<ApiResponse<Playbook[]>>(`/playbooks/dashboard/${clusterId}`),
  exportReport: (clusterId?: string) =>
    api.get('/playbooks/report', {
      params: clusterId ? { cluster_id: clusterId } : {},
      responseType: 'blob',
    }),
};

// Ansible Playbook 파일 / Inventory — DB 자체 관리 (path 입력 대체)
export const ansibleAssetsApi = {
  // Playbook YAML files (공용 — 클러스터 무관)
  listFiles: () =>
    api.get<import('@/types').AnsiblePlaybookFile[]>('/playbook-files'),
  createFile: (data: { name: string; description?: string; content: string; tags?: string }) =>
    api.post<import('@/types').AnsiblePlaybookFile>('/playbook-files', data),
  updateFile: (id: string, data: Partial<{ name: string; description: string; content: string; tags: string }>) =>
    api.put<import('@/types').AnsiblePlaybookFile>(`/playbook-files/${id}`, data),
  deleteFile: (id: string) => api.delete(`/playbook-files/${id}`),

  // Inventories (per-cluster, multiple)
  listInventories: (clusterId?: string) =>
    api.get<import('@/types').AnsibleInventory[]>('/playbook-inventories', {
      params: clusterId ? { cluster_id: clusterId } : {},
    }),
  createInventory: (data: {
    clusterId: string; name: string; description?: string; content: string; isDefault?: boolean;
  }) => api.post<import('@/types').AnsibleInventory>('/playbook-inventories', data),
  updateInventory: (id: string, data: Partial<{ name: string; description: string; content: string; isDefault: boolean }>) =>
    api.put<import('@/types').AnsibleInventory>(`/playbook-inventories/${id}`, data),
  deleteInventory: (id: string) => api.delete(`/playbook-inventories/${id}`),
};

// Agent API (AI Mode — fail-safe)
export const agentApi = {
  chat: (data: AgentChatRequest & { conversationId?: string | null }) =>
    api.post<AgentChatResponse>('/agent/chat', data, { timeout: 120000 }),
  health: () =>
    api.get<AgentHealthResponse>('/agent/health', { timeout: 5000 }),
  conversations: (params?: { projectId?: string; limit?: number }) =>
    api.get<{ data: import('@/types').AgentConversationSummary[] }>('/agent/conversations', {
      params: params ? { project_id: params.projectId, limit: params.limit } : undefined,
    }),
  renameConversation: (conversationId: string, title: string) =>
    api.patch<{ ok: boolean }>(`/agent/conversations/${conversationId}`, { title }),
  messages: (conversationId: string) =>
    api.get<{ data: import('@/types').AgentMessageOut[] }>(`/agent/conversations/${conversationId}/messages`),
  deleteConversation: (conversationId: string) =>
    api.delete<{ ok: boolean }>(`/agent/conversations/${conversationId}`),
  /** 답 평가 — rating null 이면 취소. 아쉬워요(down)는 reason 필수. */
  setFeedback: (messageId: string, data: { rating: import('@/types').AssistantFeedbackRating | null; reason?: string | null; note?: string | null }) =>
    api.put<{ ok: boolean; feedback: import('@/types').AssistantFeedbackRating | null; feedbackReason: string | null; feedbackNote: string | null }>(
      `/agent/messages/${messageId}/feedback`, data),
};

// DEVOPS AI ASSISTANT — 기능 센터(스킬)·도구 레지스트리·프로젝트. 대화는 agentApi 를 함께 쓴다.
type _AsSkill = import('@/types').AssistantSkill;
type _AsSkillIn = import('@/types').AssistantSkillInput;
export const assistantApi = {
  tools: () => api.get<{ data: import('@/types').AssistantTool[] }>('/assistant/tools'),
  skills: (params?: { q?: string; category?: string }) =>
    api.get<{ data: _AsSkill[]; meta: import('@/types').AssistantSkillMeta }>('/assistant/skills', { params }),
  skill: (id: string) => api.get<_AsSkill>(`/assistant/skills/${id}`),
  skillFeedback: (id: string, days = 30) =>
    api.get<{ data: import('@/types').AssistantFeedbackItem[]; meta: { days: number; reasons: import('@/types').AssistantFeedbackReason[] } }>(
      `/assistant/skills/${id}/feedback`, { params: { days } }),
  createSkill: (data: _AsSkillIn) => api.post<_AsSkill>('/assistant/skills', data),
  updateSkill: (id: string, data: _AsSkillIn & { baseVersion?: number }) =>
    api.put<_AsSkill>(`/assistant/skills/${id}`, data),
  toggleSkill: (id: string, data: { enabled?: boolean; pinned?: boolean }) =>
    api.patch<_AsSkill>(`/assistant/skills/${id}`, data),
  deleteSkill: (id: string) => api.delete<{ ok: boolean }>(`/assistant/skills/${id}`),
  copySkill: (id: string) => api.post<_AsSkill>(`/assistant/skills/${id}/copy`),
  versions: (id: string) =>
    api.get<{ data: import('@/types').AssistantSkillVersion[] }>(`/assistant/skills/${id}/versions`),
  exportSkill: (id: string) =>
    api.get<string>(`/assistant/skills/${id}/export`, { responseType: 'text', transformResponse: (r) => r }),
  parseSkill: (text: string) =>
    api.post<Partial<_AsSkillIn> & { droppedTools?: string[] }>('/assistant/skills/parse', { text }),
  renderSkill: (data: _AsSkillIn) => api.post<{ text: string }>('/assistant/skills/render', data),
  draftSkill: (prompt: string) =>
    api.post<{ status: string; error?: string | null; model?: string; draft: Partial<_AsSkillIn> | null }>(
      '/assistant/skills/draft', { prompt }, { timeout: 120000 }),
  projects: () => api.get<{ data: import('@/types').AssistantProject[] }>('/assistant/projects'),
  project: (id: string) => api.get<import('@/types').AssistantProject>(`/assistant/projects/${id}`),
  createProject: (data: import('@/types').AssistantProjectInput) =>
    api.post<import('@/types').AssistantProject>('/assistant/projects', data),
  updateProject: (id: string, data: import('@/types').AssistantProjectInput) =>
    api.put<import('@/types').AssistantProject>(`/assistant/projects/${id}`, data),
  deleteProject: (id: string, keepConversations = true) =>
    api.delete<{ ok: boolean }>(`/assistant/projects/${id}`, { params: { keep_conversations: keepConversations } }),
};

// LLM 게이트웨이 설정 API (Settings → AI/LLM 탭)
export const llmApi = {
  getSettings: () =>
    api.get<{ data: LlmSettings; purposes: string[] }>('/llm/settings'),
  updateSettings: (data: LlmSettings) =>
    api.put<{ data: LlmSettings; warnings: string[] }>('/llm/settings', data),
  health: () =>
    api.get<{ data: LlmHealthEntry[] }>('/llm/health', { timeout: 15000 }),
  profileModels: (name: string) =>
    api.get<LlmProfileModels>(`/llm/profiles/${encodeURIComponent(name)}/models`, { timeout: 15000 }),
  /** 편집 중(저장 전) 프로필 값으로 모델 목록 조회 — 새 프로필도 저장 없이 모델을 고른다 */
  probeModels: (profile: LlmProfile) =>
    api.post<LlmProfileModels>('/llm/probe-models', { profile }, { timeout: 15000 }),
  testProfile: (profile: string, prompt?: string) =>
    api.post<LlmTestResult>('/llm/test', { profile, ...(prompt ? { prompt } : {}) }, { timeout: 120000 }),
  /** 계층별 연결 진단(SSE: log·step·result) — `streamLogged` 로 소비. 본문 `{ profile }`. */
  diagnoseStreamUrl: () => '/api/v1/llm/diagnose',
  usage: () =>
    api.get<{ data: LlmUsageBucket[] }>('/llm/usage'),
  listCredentials: () =>
    api.get<{ data: LlmCredentialSummary[] }>('/llm/credentials'),
  createCredential: (name: string, apiKey: string) =>
    api.post<{ data: { name: string; hint: string }; updated: boolean }>('/llm/credentials', { name, apiKey }),
  deleteCredential: (name: string) =>
    api.delete<{ ok: boolean }>(`/llm/credentials/${encodeURIComponent(name)}`),
  ragSearch: (q: string, k = 5) =>
    api.get<{ data: import('@/types').RagCitation[] }>('/llm/rag-search', { params: { q, k }, timeout: 30000 }),
  getAnalysisScope: () =>
    api.get<{ data: import('@/types').LlmAnalysisScope }>('/llm/analysis-scope'),
  updateAnalysisScope: (data: import('@/types').LlmAnalysisScope) =>
    api.put<{ data: import('@/types').LlmAnalysisScope; warnings: string[] }>('/llm/analysis-scope', data),
};

// PromQL Metric Cards API
export const promqlApi = {
  getCards: (category?: string) =>
    api.get<{ data: MetricCard[] }>('/promql/cards', {
      params: category ? { category } : {},
    }),
  createCard: (data: Partial<MetricCard>) =>
    api.post<MetricCard>('/promql/cards', data),
  updateCard: (id: string, data: Partial<MetricCard>) =>
    api.put<MetricCard>(`/promql/cards/${id}`, data),
  deleteCard: (id: string) => api.delete(`/promql/cards/${id}`),
  querySparkline: (id: string) =>
    api.get<MetricSparklineResult>(`/promql/query/${id}/sparkline`),
  queryAll: () =>
    api.get<MetricQueryResult[]>('/promql/query/all'),
  testQuery: (promql: string) =>
    api.post<MetricQueryResult>('/promql/query/test', { promql }),
  health: () =>
    api.get<{ status: string; detail?: string }>('/promql/health', { timeout: 5000 }),
};

// Cluster Items — 현황 관리 대시보드의 '아이템' 카드 (클러스터별)
export const clusterItemsApi = {
  types: () =>
    api.get<{ data: import('@/types').ClusterItemType[] }>('/cluster-item-types'),
  list: (clusterId: string) =>
    api.get<{ data: ClusterItem[] }>(`/clusters/${clusterId}/items`),
  create: (clusterId: string, data: Partial<ClusterItem>) =>
    api.post<ClusterItem>(`/clusters/${clusterId}/items`, data),
  update: (itemId: string, data: Partial<ClusterItem>) =>
    api.put<ClusterItem>(`/cluster-items/${itemId}`, data),
  remove: (itemId: string) => api.delete(`/cluster-items/${itemId}`),
  run: (itemId: string) =>
    // AI(LLM) 아이템은 응답이 길 수 있어 넉넉히 잡는다.
    api.post<ClusterItem>(`/cluster-items/${itemId}/run`, undefined, { timeout: 130000 }),
};

// Work Items API — 이슈와 작업 통합. type 필터로 둘을 구분.
export interface WorkItemFilters {
  type?: WorkItemType;
  clusterId?: string;
  assignee?: string;
  category?: string;
  priority?: string;
  kanbanStatus?: string;
  /** 등록 타입 — Jira 이슈 종류 (Task/Sub-task/Bug/... 정확 일치, 대소문자 무시). */
  jiraIssueType?: string;
  module?: string;
  startedFrom?: string;
  startedTo?: string;
  closed?: boolean;
  allAttendees?: boolean;
  sprintId?: string;
  /** 제목(title/content) 검색어 — ILIKE 부분 일치 */
  q?: string;
  limit?: number;
}

export const projectsApi = {
  getAll: (status?: string) =>
    api.get<import('@/types').ProjectListResponse>('/projects', { params: status ? { status } : undefined }),
  create: (data: import('@/types').ProjectCreate) =>
    api.post<import('@/types').Project>('/projects', data),
  update: (id: string, data: import('@/types').ProjectUpdate) =>
    api.put<import('@/types').Project>(`/projects/${id}`, data),
  delete: (id: string) =>
    api.delete(`/projects/${id}`),
};

export const sprintsApi = {
  getAll: (status?: string) =>
    api.get<import('@/types').SprintListResponse>('/sprints', { params: status ? { status } : undefined }),
  getCurrent: () =>
    api.get<import('@/types').Sprint | null>('/sprints/current'),
  create: (data: import('@/types').SprintCreate) =>
    api.post<import('@/types').Sprint>('/sprints', data),
  update: (id: string, data: import('@/types').SprintUpdate) =>
    api.put<import('@/types').Sprint>(`/sprints/${id}`, data),
  carryOver: (id: string, to: string) =>
    api.post<import('@/types').Sprint>(`/sprints/${id}/carry-over`, undefined, { params: { to } }),
  delete: (id: string) =>
    api.delete(`/sprints/${id}`),
};

export const workItemsApi = {
  // 업무 일정 알람(알림 종) — 서버가 지연/오늘/내일 마감을 판정한다.
  myAlarms: () => api.get<import('@/types').MyWorkAlarms>('/work-items/my-alarms'),
  dismissAlarm: (id: string) => api.post(`/work-items/my-alarms/${id}/dismiss`),
  restoreAlarms: () => api.delete<{ ok: boolean; restored: number }>('/work-items/my-alarms/dismissals'),
  watch: (id: string) => api.post<{ watching: boolean; watchers: string[] }>(`/work-items/${id}/watch`),
  unwatch: (id: string) => api.delete<{ watching: boolean; watchers: string[] }>(`/work-items/${id}/watch`),
  getAll: (params?: WorkItemFilters) =>
    api.get<WorkItemListResponse>('/work-items', {
      params: params
        ? Object.fromEntries(
            Object.entries(params)
              .filter(([, v]) => v !== undefined && v !== '')
              .map(([k, v]) => [toSnakeCase(k), v])
          )
        : undefined,
    }),
  getById: (id: string) => api.get<WorkItem>(`/work-items/${id}`),
  create: (data: WorkItemCreate) => api.post<WorkItem>('/work-items', data),
  update: (id: string, data: WorkItemUpdate) => api.put<WorkItem>(`/work-items/${id}`, data),
  patchStatus: (id: string, kanbanStatus: KanbanStatus) =>
    api.patch<WorkItemStatusResponse>(`/work-items/${id}/status`, { kanban_status: kanbanStatus }),
  delete: (id: string) => api.delete(`/work-items/${id}`),
  listComments: (id: string) =>
    api.get<import('@/types').WorkItemComment[]>(`/work-items/${id}/comments`),
  addComment: (id: string, body: string) =>
    api.post<import('@/types').WorkItemComment>(`/work-items/${id}/comments`, { body }),
  deleteComment: (commentId: string) =>
    api.delete(`/work-items/comments/${commentId}`),
  listActivities: (id: string) =>
    api.get<import('@/types').WorkItemActivity[]>(`/work-items/${id}/activities`),
  exportCsv: (params?: Omit<WorkItemFilters, 'closed'>) =>
    api.get('/work-items/export/csv', {
      params: params
        ? Object.fromEntries(
            Object.entries(params)
              .filter(([, v]) => v !== undefined && v !== '')
              .map(([k, v]) => [toSnakeCase(k), v])
          )
        : undefined,
      responseType: 'blob',
    }),
  // 날짜별 시간 블록 (time blocks)
  listTimeBlocksRange: (start: string, end: string) =>
    api.get<import('@/types').WorkItemTimeBlock[]>('/work-items/time-blocks/range', { params: { start, end } }),
  createTimeBlock: (itemId: string, data: { blockDate: string; startMinute: number; endMinute: number; note?: string | null }) =>
    api.post<import('@/types').WorkItemTimeBlock>(`/work-items/${itemId}/time-blocks`, data),
  updateTimeBlock: (blockId: string, data: { blockDate?: string; startMinute?: number; endMinute?: number; note?: string | null }) =>
    api.patch<import('@/types').WorkItemTimeBlock>(`/work-items/time-blocks/${blockId}`, data),
  deleteTimeBlock: (blockId: string) => api.delete(`/work-items/time-blocks/${blockId}`),
};

// Jira 연동 — 공통 설정(관리자) + 사용자별 PAT + 가져오기.
export const jiraApi = {
  getConfig: () => api.get<import('@/types').JiraConfig>('/jira/config'),
  updateConfig: (data: Partial<import('@/types').JiraConfig>) =>
    api.put<import('@/types').JiraConfig>('/jira/config', data),
  getCredential: () => api.get<import('@/types').JiraCredentialStatus>('/jira/credential'),
  saveCredential: (token: string, authType: import('@/types').JiraAuthType = 'pat', jiraAccount?: string) =>
    api.put<import('@/types').JiraCredentialStatus>('/jira/credential', { token, authType, jiraAccount }),
  deleteCredential: () => api.delete('/jira/credential'),
  test: () => api.post<import('@/types').JiraTestResult>('/jira/test'),
  confluenceTest: () => api.post<import('@/types').JiraTestResult>('/jira/confluence/test'),
  // Confluence 검색 — "Jira 가져오기"와 동일한 검색→선택→반영 패턴.
  confluenceSearch: (cql: string, limit = 25) =>
    api.get<import('@/types').ConfluenceSearchResult>('/jira/confluence/search', { params: { cql, limit } }),
  confluenceLink: (data: import('@/types').ConfluenceLinkRequest) =>
    api.post<import('@/types').WorkItem>('/jira/confluence/link', data),
  confluenceSync: (itemId: string) =>
    api.post<import('@/types').ConfluenceSyncResult>(`/jira/confluence/sync/${itemId}`, undefined, { timeout: 2 * 60_000 }),
  // 상위 페이지 ID 입력칸 hover 툴팁용 — 페이지 ID → 제목 단건 조회.
  confluencePageInfo: (pageId: string) =>
    api.get<import('@/types').ConfluencePageInfo>('/jira/confluence/page-info', {
      params: { page_id: pageId },
    }),
  // 상위 페이지 ID 아래 하위 페이지 "가져오기" — 고른 페이지를 새 상위로 선택.
  confluenceChildren: (pageId: string) =>
    api.get<import('@/types').ConfluenceChildPagesResult>('/jira/confluence/children', {
      params: { page_id: pageId },
    }),
  ssoDiagnose: () =>
    api.post<import('@/types').SsoDiagnoseResult>('/jira/sso/diagnose', undefined, { timeout: 90_000 }),
  // SSO 자동 로그인 — data 지정 시 파드 내 폼 로그인(ID/PW), 생략 시 서버측 브라우저(헤디드).
  // 헤디드 경로는 사용자가 브라우저에서 로그인을 마칠 때까지 기다리므로 타임아웃을 길게(4분).
  ssoLogin: (data?: import('@/types').JiraSsoLoginRequest) =>
    api.post<import('@/types').JiraSsoLoginResult>('/jira/sso/login', data, { timeout: 4 * 60_000 }),
  // K8s/컨테이너 배포용 로컬 SSO 도우미 스크립트 다운로드 (본인 PC 에서 실행).
  downloadSsoHelper: () => api.get<Blob>('/jira/sso/helper', { responseType: 'blob' }),
  import: (data: import('@/types').JiraImportRequest) =>
    api.post<import('@/types').JiraImportResult>('/jira/import', data, { timeout: SYNC_RUN_TIMEOUT }),
  importExcel: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post<import('@/types').JiraExcelImportResult>('/jira/import/excel', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 2 * 60_000,
    });
  },
  importPaste: (text: string) =>
    api.post<import('@/types').JiraExcelImportResult>('/jira/import/paste', { text }, {
      timeout: 2 * 60_000,
    }),
  importSaveToBoard: (rows: import('@/types').JiraExcelRow[], tenantId?: string | null) =>
    // tenantId: undefined = 고르지 않음(키 생략 → 서버 기본), null = "전체 공유" 명시
    api.post<import('@/types').JiraImportResult>('/jira/import/excel/save', { rows, ...(tenantId !== undefined ? { tenantId } : {}) }, {
      timeout: 2 * 60_000,
    }),
  // /jira-import 화면의 2단계 저장 — dryRun=true 로 행별 생성/갱신/변경 필드를 먼저 받고,
  // 사용자가 고른 키(onlyKeys)만 dryRun=false 로 적용한다. tenantId 는 새 업무의 공유 범위.
  importExcelSave: (req: import('@/types').JiraExcelSaveRequest) =>
    api.post<import('@/types').JiraExcelSaveResult>('/jira/import/excel/save', req, {
      timeout: 2 * 60_000,
    }),
  push: (itemId: string, data: import('@/types').JiraPushRequest) =>
    api.post<import('@/types').JiraPushResult>(`/jira/push/${itemId}`, data, { timeout: 2 * 60_000 }),
  provisionDefaults: (workItemId?: string) =>
    api.get<import('@/types').ProvisionDefaults>('/jira/provision/defaults', {
      params: workItemId ? { work_item_id: workItemId } : undefined,
    }),
  provision: (data: import('@/types').ProvisionRequest) =>
    api.post<import('@/types').ProvisionResult>('/jira/provision', data, { timeout: 2 * 60_000 }),
  lookupIssues: (projectKey: string, issueType: string) =>
    api.get<import('@/types').JiraIssueLookupResult>('/jira/lookup/issues', {
      params: { project_key: projectKey, issue_type: issueType },
    }),
  refreshItem: (itemId: string) =>
    api.post<import('@/types').JiraImportResult>(`/jira/refresh/${itemId}`),
  // 연결 복구 — Jira 이슈는 건드리지 않고 PEP 쪽 연결만 정리/교체한다.
  unlink: (itemId: string, data?: import('@/types').JiraUnlinkRequest) =>
    api.post<import('@/types').JiraUnlinkResult>(`/jira/unlink/${itemId}`, data ?? {}),
  relink: (itemId: string, data: import('@/types').JiraRelinkRequest) =>
    api.post<import('@/types').JiraRelinkResult>(`/jira/relink/${itemId}`, data),
  verifyLinks: (allUsers = false) =>
    api.post<import('@/types').JiraVerifyLinksResult>('/jira/verify-links', undefined, {
      params: { all_users: allUsers },
      // 키마다 1콜이라 건수가 많으면 오래 걸린다.
      timeout: 3 * 60_000,
    }),
  // 주간보고
  weeklyPreview: (data?: import('@/types').WeeklyReportRequest) =>
    api.post<import('@/types').WeeklyReport>('/jira/weekly-report/preview', data ?? {}),
  weeklySettings: () =>
    api.get<import('@/types').WeeklyReportSettings>('/jira/weekly-report/settings'),
  updateWeeklySettings: (data: import('@/types').WeeklyReportSettings) =>
    api.put<import('@/types').WeeklyReportSettings>('/jira/weekly-report/settings', data),
  /** 주간보고 게시의 SSE 버전 — fetch+reader 로 소비(`streamLogged`). 단계 build·target·session·render·upsert·audit
   *  를 흘리고 마지막 `result` 는 `weeklyPublish` 응답과 같은 본문이다. 본문은 snake_case(streamLogged 가 변환). */
  weeklyPublishStreamUrl: () => '/api/v1/jira/weekly-report/publish/stream',
};

// ── ServiceNow ITSM 연동 (Jira 연동 업무 대상, 수동 등록) ───────────────────────
export const serviceNowApi = {
  getConfig: () => api.get<import('@/types').ServiceNowConfig>('/servicenow/config'),
  updateConfig: (data: import('@/types').ServiceNowConfigUpdate) =>
    api.put<import('@/types').ServiceNowConfig>('/servicenow/config', data),
  test: () => api.post<import('@/types').ServiceNowTestResult>('/servicenow/test'),
  register: (itemId: string) =>
    api.post<import('@/types').ServiceNowRegisterResult>(`/servicenow/register/${itemId}`, undefined, { timeout: 2 * 60_000 }),
};

// Today work items summary — task + issue 모두 대상 (백엔드 동일).
// primary_assignee 와 secondary_assignee 둘 다 그룹 키로 등록되므로 같은 아이템이
// 두 사람의 그룹에 중복 노출될 수 있다 (협업자 가시성용).
export interface TodayTaskGroup {
  assignee: string;
  todayTasks: WorkItem[];
  inProgressTasks: WorkItem[];
  overdueTasks?: WorkItem[];
}

export interface TodayTasksSummary {
  date: string;
  totalToday: number;
  totalInProgress: number;
  groups: TodayTaskGroup[];
}

export const todayWorkItemsApi = {
  getSummary: (date?: string) =>
    api.get<TodayTasksSummary>('/work-items/today/summary', { params: date ? { date } : {} }),
};

// 멀티테넌시 1단계 — 테넌트/멤버/클러스터 바인딩 (admin 전용, routers/tenants.py)
export const tenantsApi = {
  list: () => api.get<Tenant[]>('/tenants'),
  // 업무·지식 데이터 "공유 범위" 선택지 — admin 은 전체, 그 외는 내가 속한 테넌트
  mine: () => api.get<TenantBrief[]>('/tenants/mine'),
  create: (data: { name: string; description?: string | null }) => api.post<Tenant>('/tenants', data),
  update: (id: string, data: { name?: string; description?: string | null; maxConcurrentRuns?: number | null }) =>
    api.put<Tenant>(`/tenants/${id}`, data),
  remove: (id: string) => api.delete(`/tenants/${id}`),
  putMembers: (id: string, userIds: string[]) => api.put<Tenant>(`/tenants/${id}/members`, { userIds }),
  putBindings: (id: string, bindings: { clusterId: string; access: ClusterAccessLevel }[]) =>
    api.put<Tenant>(`/tenants/${id}/bindings`, { bindings }),
  // 로그인 사용자 기준 — 키: 제한된 클러스터 id, 값: 'read' | 'operate' | null(접근 불가)
  // 멀티테넌시 4단계 — 테넌트 LLM 라우팅 오버라이드 / 테넌트별 24h 사용량 (admin)
  putLlmRouting: (id: string, routing: import('@/types').TenantLlmRouting) =>
    api.put<Tenant>(`/tenants/${id}/llm-routing`, { routing }),
  llmUsage: () => api.get<import('@/types').TenantLlmUsage[]>('/tenants/llm-usage'),
  // 멀티테넌시 5단계 — 상한을 지정한 테넌트별 실행 중·대기 중 백그라운드 실행 (admin)
  runSlots: () => api.get<import('@/types').TenantRunSlots[]>('/tenants/run-slots'),
  myClusterAccess: () =>
    api.get<{ clusters: Record<string, ClusterAccessLevel | null> }>('/tenants/my-cluster-access'),
};

// 사용자별 클러스터 권한 직접 지정 (admin 전용, routers/cluster_access_grants.py)
export const clusterAccessApi = {
  summary: () => api.get<import('@/types').ClusterGrantSummary[]>('/cluster-access/summary'),
  getUser: (userId: string) => api.get<import('@/types').UserClusterAccess>(`/cluster-access/users/${userId}`),
  saveGrants: (changes: import('@/types').ClusterGrantChange[]) =>
    api.put<{ created: number; updated: number; removed: number }>('/cluster-access/grants/bulk', { changes }),
  roles: () => api.get<import('@/types').ClusterRoleGrants>('/cluster-access/roles'),
  saveRoleGrants: (changes: import('@/types').ClusterRoleGrantChange[]) =>
    api.put<{ created: number; updated: number; removed: number }>('/cluster-access/role-grants/bulk', { changes }),
};

export const uiSettingsApi = {
  get: () => api.get<UiSettings>('/ui-settings'),
  update: (data: Partial<UiSettings>) => api.put<UiSettings>('/ui-settings', data),
  getClusterLinks: () => api.get<{ data: ClusterLinksPayload; version?: string | null }>('/ui-settings/cluster-links'),
  /** admin 전용. `version` 이 서버 문서 버전과 다르면 409, http(s) 아닌 URL 은 422. */
  updateClusterLinks: (data: ClusterLinksPayload) =>
    api.put<{ data: ClusterLinksPayload; version?: string | null }>('/ui-settings/cluster-links', data),
  getOperationLevels: () =>
    api.get<{ levels: import('@/types').OperationLevelItem[] }>('/ui-settings/operation-levels'),
  updateOperationLevels: (levels: import('@/types').OperationLevelItem[]) =>
    api.put<{ levels: import('@/types').OperationLevelItem[] }>('/ui-settings/operation-levels', { levels }),
  getFeatureAccess: () =>
    api.get<{ data: import('@/types').FeatureAccessMap }>('/ui-settings/feature-access'),
  updateFeatureAccess: (access: import('@/types').FeatureAccessMap) =>
    api.put<{ data: import('@/types').FeatureAccessMap }>('/ui-settings/feature-access', { access }),
  getWorkItemBoardSettings: () =>
    api.get<{ data: import('@/types').WorkItemBoardSettings }>('/ui-settings/work-item-board'),
  updateWorkItemBoardSettings: (data: import('@/types').WorkItemBoardSettings) =>
    api.put<{ data: import('@/types').WorkItemBoardSettings }>('/ui-settings/work-item-board', { data }),
  getClusterViewerMask: () =>
    api.get<{ data: import('@/types').ClusterViewerMaskSetting }>('/ui-settings/cluster-viewer-mask'),
  updateClusterViewerMask: (data: import('@/types').ClusterViewerMaskSetting) =>
    api.put<{ data: import('@/types').ClusterViewerMaskSetting }>('/ui-settings/cluster-viewer-mask', { data }),
  getClusterEndpointAllowlist: () =>
    api.get<{ data: import('@/types').ClusterEndpointAllowlist }>('/ui-settings/cluster-endpoint-allowlist'),
  updateClusterEndpointAllowlist: (data: import('@/types').ClusterEndpointAllowlist) =>
    api.put<{ data: import('@/types').ClusterEndpointAllowlist }>('/ui-settings/cluster-endpoint-allowlist', { data }),
};

export const nodeLabelsApi = {
  getNodes: (clusterId: string) =>
    api.get(`/clusters/${clusterId}/nodes`),
  patchNodeLabels: (
    clusterId: string,
    nodeName: string,
    payload: { add: Record<string, string>; remove: string[] }
  ) =>
    api.patch(
      `/clusters/${clusterId}/nodes/${encodeURIComponent(nodeName)}/labels`,
      payload
    ),
};

// ── K8S 접근 권한 (RBAC) ─────────────────────────────────────────────────────
// 실행(provision)만 SSE 라 fetch 로 직접 소비한다 — URL 은 k8sRbacStreamUrl 참고.
export const k8sRbacApi = {
  getPresets: (clusterId: string) =>
    api.get<import('@/types').RbacPresetCatalog>(`/clusters/${clusterId}/rbac/presets`),
  getNamespaces: (clusterId: string) =>
    api.get<{ data: import('@/types').RbacNamespace[] }>(`/clusters/${clusterId}/rbac/namespaces`),

  getServiceAccounts: (clusterId: string, namespace?: string) =>
    api.get<{ data: import('@/types').RbacServiceAccount[] }>(
      `/clusters/${clusterId}/rbac/service-accounts`,
      { params: namespace ? { namespace } : undefined },
    ),
  createServiceAccount: (
    clusterId: string,
    payload: { namespace: string; name: string; labels?: Record<string, string> },
  ) => api.post(`/clusters/${clusterId}/rbac/service-accounts`, payload),
  deleteServiceAccount: (clusterId: string, namespace: string, name: string) =>
    api.delete(
      `/clusters/${clusterId}/rbac/service-accounts/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
    ),

  getRoles: (clusterId: string, namespace?: string) =>
    api.get<{ data: import('@/types').RbacRole[] }>(`/clusters/${clusterId}/rbac/roles`, {
      params: namespace ? { namespace } : undefined,
    }),
  getClusterRoles: (clusterId: string, includeSystem = false) =>
    api.get<{ data: import('@/types').RbacRole[] }>(`/clusters/${clusterId}/rbac/cluster-roles`, {
      params: { include_system: includeSystem },
    }),
  upsertRole: (
    clusterId: string,
    namespace: string,
    name: string,
    payload: { rules: import('@/types').RbacPolicyRule[]; labels?: Record<string, string> },
  ) =>
    api.put(
      `/clusters/${clusterId}/rbac/roles/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
      payload,
    ),
  upsertClusterRole: (
    clusterId: string,
    name: string,
    payload: { rules: import('@/types').RbacPolicyRule[]; labels?: Record<string, string> },
  ) => api.put(`/clusters/${clusterId}/rbac/cluster-roles/${encodeURIComponent(name)}`, payload),
  deleteRole: (clusterId: string, namespace: string, name: string) =>
    api.delete(
      `/clusters/${clusterId}/rbac/roles/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
    ),
  deleteClusterRole: (clusterId: string, name: string) =>
    api.delete(`/clusters/${clusterId}/rbac/cluster-roles/${encodeURIComponent(name)}`),

  getBindings: (clusterId: string, namespace?: string, includeSystem = false) =>
    api.get<{ data: import('@/types').RbacBinding[] }>(`/clusters/${clusterId}/rbac/bindings`, {
      params: { ...(namespace ? { namespace } : {}), include_system: includeSystem },
    }),
  createBinding: (
    clusterId: string,
    payload: {
      kind: 'RoleBinding' | 'ClusterRoleBinding';
      name: string;
      namespace?: string | null;
      roleKind: 'Role' | 'ClusterRole';
      roleName: string;
      subjects: { kind: string; name: string; namespace?: string | null }[];
    },
  ) => api.post(`/clusters/${clusterId}/rbac/bindings`, payload),
  deleteBinding: (clusterId: string, kind: string, name: string, namespace?: string | null) =>
    api.delete(`/clusters/${clusterId}/rbac/bindings/${kind}/${encodeURIComponent(name)}`, {
      params: namespace ? { namespace } : undefined,
    }),

  accessReview: (
    clusterId: string,
    payload: { namespace: string; serviceAccount: string; namespaces?: string[] },
  ) =>
    api.post<{ data: import('@/types').RbacAccessReviewEntry[] }>(
      `/clusters/${clusterId}/rbac/access-review`,
      payload,
    ),
  issueKubeconfig: (
    clusterId: string,
    payload: {
      namespace: string;
      serviceAccount: string;
      longLivedToken?: boolean;
      tokenTtlSeconds?: number;
    },
  ) =>
    api.post<import('@/types').RbacKubeconfigResult>(`/clusters/${clusterId}/rbac/kubeconfig`, payload),
};

/** 클러스터 연결 검증 SSE — 단계별 step(running→ok|fail|skip) 이벤트 후 done/error 로 끝난다. */
export const clustersVerifyStreamUrl = (clusterId: string) =>
  `/api/v1/clusters/${clusterId}/verify/stream`;

/** 액세스 발급 SSE — Authorization 헤더가 필요해 EventSource 대신 fetch 로 소비한다. */
export const k8sRbacStreamUrl = (clusterId: string) =>
  `/api/v1/clusters/${clusterId}/rbac/provision/stream`;

// 노드 이미지 배포(prepull) — 특정 이미지를 배포되지 않은 다른 노드로 복제
export interface NodeImageDistributeTarget {
  host: string;
  name?: string;
  clusterId?: string;
  clusterName?: string;
}

export interface NodeImageDistributeRequest {
  image: string;
  targets: NodeImageDistributeTarget[];
  runtime: 'auto' | 'crictl' | 'nerdctl' | 'ctr';
  namespace: string;
  sudo: boolean;
  username: string;
  port: number;
  password?: string;
  privateKey?: string;
  mode: 'sequential' | 'parallel';
  parallelism: number;
  connectTimeout: number;
  execTimeout: number;
  chunkSize?: number;
  chunkPauseMs?: number;
}

export interface NodeImageDistributeResponse {
  image: string;
  command: string;
  mode: 'sequential' | 'parallel';
  total: number;
  okCount: number;
  errorCount: number;
  totalDurationMs: number;
  // 결과 아이템은 bulk-exec 와 동일한 형태
  results: BulkExecResultItem[];
}

export const nodeImagesApi = {
  getNodeImages: (clusterId: string) =>
    api.get(`/clusters/${clusterId}/node-images`),
  exportCsv: (clusterId: string, sort: 'default' | 'size' | 'lines' = 'default') =>
    api.get<Blob>(`/clusters/${clusterId}/node-images/export.csv?sort=${sort}`, {
      responseType: 'blob',
    }),
  distribute: (clusterId: string, payload: NodeImageDistributeRequest, signal?: AbortSignal) => {
    // 이미지 pull 은 노드당 수십초~수분 소요될 수 있어 타임아웃을 넉넉히 추정.
    const n = payload.targets?.length ?? 0;
    const chunk = payload.chunkSize ?? 10;
    const perChunk = (payload.connectTimeout + payload.execTimeout) * 1000 + 500;
    const estimate = Math.ceil(n / chunk) * perChunk + 10_000;
    const timeout = Math.max(60_000, Math.min(estimate, 60 * 60_000)); // 1분~60분 범위
    return api.post<NodeImageDistributeResponse>(
      `/clusters/${clusterId}/node-images/distribute`,
      payload,
      { signal, timeout },
    );
  },
};

export const clusterTrendsApi = {
  // per-node 메트릭 추이. metrics/nodes 는 콤마 구분 문자열로 전달.
  get: (
    clusterId: string,
    params: { range: string; metrics: string[]; nodes: string[] }
  ) =>
    api.get<ClusterTrendsResponse>(`/k8s/${clusterId}/trends`, {
      params: {
        range: params.range,
        metrics: params.metrics.join(','),
        nodes: params.nodes.join(','),
      },
      // 서버가 지표를 병렬 질의해 25초 안에 끝낸다(D-184) — 여유 10초.
      timeout: 35_000,
    }),
};


// Workflows API
export const workflowsApi = {
  getAll: () => api.get<{ data: import('@/types').Workflow[] }>('/workflows'),
  create: (data: import('@/types').WorkflowCreate) => api.post<import('@/types').Workflow>('/workflows', data),
  update: (id: string, data: import('@/types').WorkflowUpdate) => api.put<import('@/types').Workflow>(`/workflows/${id}`, data),
  delete: (id: string) => api.delete(`/workflows/${id}`),
  createStep: (workflowId: string, data: import('@/types').WorkflowStepCreate) =>
    api.post<import('@/types').WorkflowStep>(`/workflows/${workflowId}/steps`, data),
  updateStep: (workflowId: string, stepId: string, data: import('@/types').WorkflowStepUpdate) =>
    api.put<import('@/types').WorkflowStep>(`/workflows/${workflowId}/steps/${stepId}`, data),
  deleteStep: (workflowId: string, stepId: string) =>
    api.delete(`/workflows/${workflowId}/steps/${stepId}`),
  createEdge: (workflowId: string, data: import('@/types').WorkflowEdgeCreate) =>
    api.post<import('@/types').WorkflowEdge>(`/workflows/${workflowId}/edges`, data),
  deleteEdge: (workflowId: string, edgeId: string) =>
    api.delete(`/workflows/${workflowId}/edges/${edgeId}`),
};

// Work Guides API
export const workGuidesApi = {
  getAll: (params?: { category?: string; status?: string; priority?: string }) =>
    api.get<WorkGuideListResponse>('/work-guides', {
      params: params
        ? Object.fromEntries(
            Object.entries(params)
              .filter(([, v]) => v !== undefined && v !== '')
              .map(([k, v]) => [toSnakeCase(k === 'status' ? 'guide_status' : k), v])
          )
        : undefined,
    }),
  create: (data: WorkGuideCreate) => api.post<WorkGuide>('/work-guides', data),
  update: (id: string, data: WorkGuideUpdate) => api.put<WorkGuide>(`/work-guides/${id}`, data),
  delete: (id: string) => api.delete(`/work-guides/${id}`),
  /** 문서 검색 — 임베딩 시맨틱 우선, 불가 시 ILIKE 폴백 (embeddingAvailable 로 구분) */
  search: (q: string, limit = 10) =>
    api.get<import('@/types').GuideSearchResult>('/work-guides/search', { params: { q, limit } }),
};

// Confluence 문서 가져오기/내보내기 API (routers/confluence.py)
export const confluenceDocsApi = {
  search: (data: import('@/types').ConfluenceDocSearchRequest) =>
    api.post<import('@/types').ConfluenceDocSearchResult>('/confluence/docs/search', data),
  import: (data: import('@/types').ConfluenceDocImportRequest) =>
    api.post<import('@/types').ConfluenceDocImportResult>('/confluence/docs/import', data, {
      timeout: 2 * 60_000, // 페이지별 조회+변환 — 기본 30s 로는 부족
    }),
  export: (guideId: string, data?: import('@/types').ConfluenceDocExportRequest) =>
    api.post<import('@/types').ConfluenceDocExportResult>(
      `/confluence/docs/export/${guideId}`, data ?? {}, { timeout: 2 * 60_000 }),
  pull: (guideId: string, force = false) =>
    api.post<import('@/types').ConfluenceDocPullResult>(
      `/confluence/docs/pull/${guideId}`, { force }, { timeout: 2 * 60_000 }),
  remote: (guideId: string) =>
    api.get<import('@/types').ConfluenceDocRemoteInfo>(`/confluence/docs/remote/${guideId}`),
  settings: () =>
    api.get<import('@/types').ConfluenceDocsSettings>('/confluence/docs/settings'),
  updateSettings: (data: import('@/types').ConfluenceDocsSettings) =>
    api.put<import('@/types').ConfluenceDocsSettings>('/confluence/docs/settings', data),
};

// Saved Scripts API (노드 일괄 실행 - 사용자별 저장 스크립트, bash/python)
export const savedScriptsApi = {
  list: (language?: import('@/types').ScriptLanguage) =>
    api.get<import('@/types').SavedScript[]>('/saved-scripts', {
      params: language ? { language } : undefined,
    }),
  create: (data: import('@/types').SavedScriptCreate) =>
    api.post<import('@/types').SavedScript>('/saved-scripts', data),
  update: (id: string, data: import('@/types').SavedScriptUpdate) =>
    api.put<import('@/types').SavedScript>(`/saved-scripts/${id}`, data),
  delete: (id: string) => api.delete(`/saved-scripts/${id}`),
};

// SSH 터미널 즐겨찾기 명령 — 사용자별 서버 저장(첫 조회 때 기본 명령 시드)
export const sshFavoritesApi = {
  list: () => api.get<import('@/types').SshFavorite[]>('/ssh-favorites'),
  create: (data: import('@/types').SshFavoriteCreate) =>
    api.post<import('@/types').SshFavorite>('/ssh-favorites', data),
  update: (id: string, data: import('@/types').SshFavoriteUpdate) =>
    api.put<import('@/types').SshFavorite>(`/ssh-favorites/${id}`, data),
  delete: (id: string) => api.delete(`/ssh-favorites/${id}`),
  reorder: (ids: string[]) => api.put<import('@/types').SshFavorite[]>('/ssh-favorites/order', { ids }),
  reset: () => api.post<import('@/types').SshFavorite[]>('/ssh-favorites/reset'),
};

// 스크립트 라이브러리 API (DB 저장·버전관리되는 Python/Ansible/Shell 실행 스크립트 — Phase 1)
export const scriptsApi = {
  list: (params?: { kind?: import('@/types').ScriptKind; tag?: string; q?: string }) =>
    api.get<import('@/types').ExecutableScript[]>('/scripts', { params }),
  get: (id: string) => api.get<import('@/types').ExecutableScript>(`/scripts/${id}`),
  create: (data: import('@/types').ExecutableScriptCreate) =>
    api.post<import('@/types').ExecutableScript>('/scripts', data),
  update: (id: string, data: import('@/types').ExecutableScriptUpdate) =>
    api.put<import('@/types').ExecutableScript>(`/scripts/${id}`, data),
  delete: (id: string) => api.delete(`/scripts/${id}`),
  listVersions: (id: string) =>
    api.get<import('@/types').ExecutableScriptVersion[]>(`/scripts/${id}/versions`),
  createVersion: (id: string, data: import('@/types').ExecutableScriptVersionCreate) =>
    api.post<import('@/types').ExecutableScriptVersion>(`/scripts/${id}/versions`, data),
  setCurrentVersion: (id: string, versionId: string) =>
    api.put<import('@/types').ExecutableScript>(`/scripts/${id}/current-version`, { versionId }),
  testRun: (id: string, data: import('@/types').ScriptTestRunRequest) =>
    api.post<import('@/types').ScriptTestRunResponse>(`/scripts/${id}/test-run`, data, {
      timeout: 60_000,
    }),
  getAccessSettings: () => api.get<{ adminOnly: boolean }>('/scripts/access-settings'),
};

// Commands API (지식 허브 - 주요 명령어/파라미터 모음)
export const commandsApi = {
  list: (params?: { category?: string; importance?: string; q?: string }) =>
    api.get<{ data: import('@/types').CommandEntry[]; total: number }>('/commands', {
      params: params
        ? Object.fromEntries(
            Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
          )
        : undefined,
    }),
  create: (data: import('@/types').CommandEntryCreate) =>
    api.post<import('@/types').CommandEntry>('/commands', data),
  update: (id: string, data: import('@/types').CommandEntryUpdate) =>
    api.put<import('@/types').CommandEntry>(`/commands/${id}`, data),
  delete: (id: string) => api.delete(`/commands/${id}`),
};

// Ops Notes API (업무 게시판)
export const opsNotesApi = {
  getAll: (service?: string) =>
    api.get<OpsNoteListResponse>('/ops-notes', {
      params: service ? { service } : undefined,
    }),
  create: (data: OpsNoteCreate) => api.post<OpsNote>('/ops-notes', data),
  update: (id: string, data: OpsNoteUpdate) => api.put<OpsNote>(`/ops-notes/${id}`, data),
  delete: (id: string) => api.delete(`/ops-notes/${id}`),
};

// VOC 게시판 API
export const vocApi = {
  getAll: (params?: { category?: string; status?: string }) =>
    api.get<import('@/types').VocListResponse>('/voc', { params: params || undefined }),
  create: (data: import('@/types').VocCreate) => api.post<import('@/types').VocPost>('/voc', data),
  update: (id: string, data: import('@/types').VocUpdate) =>
    api.put<import('@/types').VocPost>(`/voc/${id}`, data),
  reply: (id: string, data: import('@/types').VocReply) =>
    api.post<import('@/types').VocPost>(`/voc/${id}/reply`, data),
  delete: (id: string) => api.delete(`/voc/${id}`),
};

export const noticesApi = {
  list: (params?: { kind?: string; q?: string; limit?: number }) =>
    api.get<import('@/types').Notice[]>('/notices', { params }),
  create: (data: import('@/types').NoticeInput) => api.post<import('@/types').Notice>('/notices', data),
  update: (id: string, data: Partial<import('@/types').NoticeInput>) =>
    api.put<import('@/types').Notice>(`/notices/${id}`, data),
  delete: (id: string) => api.delete(`/notices/${id}`),
};

// Mind Map API
export const docIndexApi = {
  list: (params: { q?: string; kind?: string; state?: 'problem' | 'ok'; offset?: number; limit?: number }) =>
    api.get<import('@/types').DocIndexResponse>('/docs/index', { params }),
  summary: () => api.get<import('@/types').DocIndexSummary>('/docs/index/summary'),
  detail: (kind: string, id: string) => api.get<import('@/types').DocDetail>(`/docs/index/${kind}/${id}`),
  related: (kind: string, id: string) =>
    api.get<{ items: import('@/types').DocRelatedItem[] }>(`/docs/index/${kind}/${id}/related`),
};

export const sheetsApi = {
  list: (q?: string) => api.get<import('@/types').SheetDocSummary[]>('/sheets', { params: q ? { q } : {} }),
  get: (id: string) => api.get<import('@/types').SheetDoc>(`/sheets/${id}`),
  create: (data: { title: string; tenantId?: string | null }) => api.post<import('@/types').SheetDoc>('/sheets', data),
  update: (id: string, data: { title?: string; tenantId?: string | null }) =>
    api.patch<import('@/types').SheetDocSummary>(`/sheets/${id}`, data),
  remove: (id: string) => api.delete(`/sheets/${id}`),
  save: (id: string, baseVersion: number, tabs: import('@/types').SheetTabData[], names?: import('@/types').SheetName[]) =>
    api.put<import('@/types').SheetSaveResponse>(`/sheets/${id}/content`, { baseVersion, tabs, ...(names ? { names } : {}) }, { timeout: 120_000 }),
  version: (id: string) => api.get<{ version: number; updatedBy: string | null; updatedAt: string | null }>(`/sheets/${id}/version`),
  /** 함께 편집 WebSocket(Yjs 중계) — 토큰은 query param(WS 는 헤더 불가) */
  collabUrl: (id: string, token: string | null) => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${window.location.host}/api/v1/sheets/${id}/collab?token=${encodeURIComponent(token ?? '')}`;
  },
  diff: (id: string, version: number, against?: number) =>
    api.get<import('@/types').SheetDiff>(`/sheets/${id}/versions/${version}/diff`, { params: against ? { against } : {} }),
  source: (kind: 'clusters' | 'nodes') => api.get<import('@/types').SheetSource>(`/sheets/sources/${kind}`),
  prom: (query: string, cluster?: string | null) =>
    api.post<{ value: number | null; error: string | null }>('/sheets/prom', { query, cluster: cluster || null }, { timeout: 20_000 }),
  importFile: (file: File, opts: { dryRun: boolean; title?: string; tenantId?: string | null; targetId?: string }) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('dry_run', String(opts.dryRun));
    if (opts.title) fd.append('title', opts.title);
    if (opts.tenantId) fd.append('tenant_id', opts.tenantId);
    if (opts.targetId) fd.append('target_id', opts.targetId);
    return api.post<import('@/types').SheetImportResponse>('/sheets/import', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120_000,
    });
  },
  exportFile: (id: string, format: 'xlsx' | 'csv', tabId?: string) =>
    api.get<Blob>(`/sheets/${id}/export`, { params: { format, ...(tabId ? { tab_id: tabId } : {}) }, responseType: 'blob', timeout: 120_000 }),
  versions: (id: string) => api.get<import('@/types').SheetVersionItem[]>(`/sheets/${id}/versions`),
  restore: (id: string, version: number) => api.post<import('@/types').SheetDoc>(`/sheets/${id}/versions/${version}/restore`),
};

/* 차트메이커 — 스펙 키(sampleStepSec)·Prometheus 라벨(source_workload_namespace)이 대소문자 변환에 깨지지 않게
   본문은 JSON 문자열로 보내고 응답은 텍스트로 받아 직접 파싱한다(인터셉터는 객체만 변환). */
async function cmRaw<T>(method: 'get' | 'post' | 'put' | 'delete', url: string, body?: unknown, params?: Record<string, string>): Promise<T> {
  try {
    const res = await api.request<string>({
      method,
      url,
      params,
      data: body === undefined ? undefined : JSON.stringify(body),
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      responseType: 'text',
      transformResponse: (d: unknown) => d,
      timeout: 120_000,
    });
    return (res.data ? JSON.parse(res.data) : null) as T;
  } catch (e) {
    const r = (e as { response?: { data?: unknown } }).response;
    if (r && typeof r.data === 'string') {
      try { r.data = JSON.parse(r.data); } catch { /* 본문이 JSON 이 아니면 그대로 */ }
    }
    throw e;
  }
}

export const chartMakerApi = {
  meta: () => cmRaw<Record<string, unknown>>('get', '/chart-maker/meta').then((d) => camelizeKeys<import('@/types').ChartMakerMeta>(d)),
  promQuery: (clusterId: string, expr: string, time?: number) =>
    cmRaw<{ resultType: string; result: { metric: Record<string, string>; value: [number, string] }[] }>('post', `/chart-maker/clusters/${clusterId}/prom/query`, { expr, ...(time ? { time } : {}) }),
  promQueryRange: (clusterId: string, expr: string, start: number, end: number, step: number) =>
    cmRaw<{ resultType: string; result: { metric: Record<string, string>; values: [number, string][] }[] }>('post', `/chart-maker/clusters/${clusterId}/prom/query_range`, { expr, start, end, step }),
  k8sList: <T>(clusterId: string, kind: string, namespaces: string[] | 'all', labelSelector?: string) =>
    cmRaw<{ items: T[]; truncated: boolean }>('get', `/chart-maker/clusters/${clusterId}/k8s/${kind}`, undefined, {
      ...(namespaces !== 'all' && namespaces.length ? { namespaces: namespaces.join(',') } : {}),
      ...(labelSelector ? { label_selector: labelSelector } : {}),
    }),
  docs: <T>(scope?: string) => cmRaw<{ docs: T[] }>('get', '/chart-maker/docs', undefined, { source: 'pep', ...(scope ? { scope } : {}) }),
  list: (q?: string) => cmRaw<unknown[]>('get', '/chart-maker/charts', undefined, q ? { q } : undefined)
    .then((d) => camelizeKeys<import('@/types').ChartMakerChartSummary[]>(d)),
  get: (id: string) => cmRaw<{ spec: unknown }>('get', `/chart-maker/charts/${id}`).then(withSpec),
  version: (id: string, v: number) => cmRaw<{ spec: unknown }>('get', `/chart-maker/charts/${id}/versions/${v}`)
    .then((d) => ({ ...camelizeKeys<Omit<import('@/types').ChartMakerVersion, 'spec'>>({ ...d, spec: undefined }), spec: d.spec }) as import('@/types').ChartMakerVersion),
  create: (spec: unknown, message?: string) => cmRaw<{ spec: unknown }>('post', '/chart-maker/charts', { spec, message }).then(withSpec),
  update: (id: string, spec: unknown, baseVersion: number, message?: string) =>
    cmRaw<{ spec: unknown }>('put', `/chart-maker/charts/${id}`, { spec, base_version: baseVersion, message }).then(withSpec),
  remove: (id: string) => cmRaw<null>('delete', `/chart-maker/charts/${id}`),
};
function withSpec(d: { spec: unknown }): import('@/types').ChartMakerChart {
  return { ...camelizeKeys<Omit<import('@/types').ChartMakerChart, 'spec'>>({ ...d, spec: undefined }), spec: d.spec } as import('@/types').ChartMakerChart;
}

export const mindmapApi = {
  list: () => api.get<MindMapListItem[]>('/mindmaps/'),
  get: (id: string) => api.get<MindMap>(`/mindmaps/${id}`),
  create: (data: MindMapCreate) => api.post<MindMap>('/mindmaps/', data),
  // 값 해제(메모·색·Confluence 링크 비우기)는 `null` 로 보낸다 — `undefined` 는 "기존 값 유지"(clustersApi.update 주석 참고).
  update: (id: string, data: MindMapUpdate) => api.put<MindMap>(`/mindmaps/${id}`, data),
  delete: (id: string) => api.delete(`/mindmaps/${id}`),
  // nodes
  createNode: (mapId: string, data: MindMapNodeCreate) =>
    api.post<MindMapNode>(`/mindmaps/${mapId}/nodes`, data),
  updateNode: (mapId: string, nodeId: string, data: MindMapNodeUpdate) =>
    api.put<MindMapNode>(`/mindmaps/${mapId}/nodes/${nodeId}`, data),
  deleteNode: (mapId: string, nodeId: string) =>
    api.delete(`/mindmaps/${mapId}/nodes/${nodeId}`),
  // 움직인 노드만 보낸다 — 서버는 부분 갱신을 받고, 보내지 않은 노드 좌표는 그대로 둔다(동시 편집자 보호).
  bulkUpdatePositions: (mapId: string, updates: { id: string; x: number; y: number }[]) =>
    api.patch<MindMapNode[]>(`/mindmaps/${mapId}/nodes/positions`, updates),
};

// Management Servers API
export const managementServersApi = {
  getAll: (serverType?: string) =>
    api.get<ManagementServerListResponse>('/management-servers', {
      params: serverType ? { server_type: serverType } : {},
    }),
  create: (data: ManagementServerCreate) => api.post<ManagementServer>('/management-servers', data),
  update: (id: string, data: ManagementServerUpdate) =>
    api.put<ManagementServer>(`/management-servers/${id}`, data),
  delete: (id: string) => api.delete(`/management-servers/${id}`),
  ping: (id: string) =>
    // 응답 키는 axios 인터셉터가 camelCase 로 바꾼다(서버 latency_ms → latencyMs).
    api.post<{ ok: boolean; host: string; port: number; latencyMs: number | null; detail: string }>(
      `/management-servers/${id}/ping`
    ),
};

// Isilon NFS 모니터링 API
export const isilonNfsApi = {
  servers: {
    getAll: () => api.get<import('@/types').IsilonServer[]>('/isilon-nfs/servers'),
    create: (data: import('@/types').IsilonServerCreate) =>
      api.post<import('@/types').IsilonServer>('/isilon-nfs/servers', data),
    update: (id: string, data: import('@/types').IsilonServerUpdate) =>
      api.put<import('@/types').IsilonServer>(`/isilon-nfs/servers/${id}`, data),
    delete: (id: string) => api.delete(`/isilon-nfs/servers/${id}`),
    test: (id: string) =>
      api.post<import('@/types').IsilonTestResult>(`/isilon-nfs/servers/${id}/test`),
  },
  commands: {
    getAll: (serverId?: string) =>
      api.get<import('@/types').IsilonCommand[]>('/isilon-nfs/commands', {
        params: serverId ? { server_id: serverId } : {},
      }),
    create: (data: import('@/types').IsilonCommandCreate) =>
      api.post<import('@/types').IsilonCommand>('/isilon-nfs/commands', data),
    update: (id: string, data: import('@/types').IsilonCommandUpdate) =>
      api.put<import('@/types').IsilonCommand>(`/isilon-nfs/commands/${id}`, data),
    delete: (id: string) => api.delete(`/isilon-nfs/commands/${id}`),
  },
  /** mc 클라이언트 패턴 — 등록된 명령 중 선택한 키만 온디맨드 실행(캐시 미사용). */
  runCommands: (serverId: string, keys: string[]) =>
    api.post<import('@/types').IsilonRunResponse>(`/isilon-nfs/servers/${serverId}/run`, { keys }, { timeout: SYNC_RUN_TIMEOUT }),
};

// Infra Nodes API (물리 서버 노드)
export const infraNodesApi = {
  getAll: (params?: { clusterId?: string; rackName?: string }) =>
    api.get<import('@/types').InfraNodeListResponse>('/infra-nodes', { params, headers: { 'X-API-Scopes': 'infra_topology.read' } }),
  create: (data: import('@/types').InfraNodeCreate) =>
    api.post<import('@/types').InfraNode>('/infra-nodes', data, { headers: { 'X-API-Scopes': 'infra_topology.edit' } }),
  update: (id: string, data: import('@/types').InfraNodeUpdate) =>
    api.put<import('@/types').InfraNode>(`/infra-nodes/${id}`, data, { headers: { 'X-API-Scopes': 'infra_topology.edit' } }),
  delete: (id: string) => api.delete(`/infra-nodes/${id}`, { headers: { 'X-API-Scopes': 'infra_topology.force_fix' } }),
};

// Node Server Spec (자산 관리 대장)
export const nodeSpecsApi = {
  list: (params?: { clusterId?: string; status?: string; role?: string; search?: string }, signal?: AbortSignal) =>
    api.get<import('@/types').NodeServerSpecListResponse>('/node-specs', {
      params: params
        ? {
            cluster_id: params.clusterId,
            status: params.status,
            role: params.role,
            search: params.search,
          }
        : undefined,
      signal,
    }),
  create: (data: import('@/types').NodeServerSpecCreate) =>
    api.post<import('@/types').NodeServerSpec>('/node-specs', data),
  update: (id: string, data: import('@/types').NodeServerSpecUpdate) =>
    api.put<import('@/types').NodeServerSpec>(`/node-specs/${id}`, data),
  delete: (id: string) =>
    api.delete(`/node-specs/${id}`),
  importFromCluster: (
    clusterId: string,
    payload: import('@/types').NodeSpecImportRequest = {},
    signal?: AbortSignal,
  ) =>
    api.post<import('@/types').NodeSpecImportResult>(`/node-specs/import/${clusterId}`, payload, { signal, timeout: SYNC_RUN_TIMEOUT }),
  collectHostFacts: (
    clusterId: string,
    payload: import('@/types').NodeSpecHostFactsCollectRequest,
    signal?: AbortSignal,
  ) =>
    api.post<import('@/types').NodeSpecHostFactsCollectResponse>(`/node-specs/collect-host-facts/${clusterId}`, payload, { signal, timeout: 180000 }),
  csvPreview: (
    payload: import('@/types').NodeSpecCsvUploadRequest,
    signal?: AbortSignal,
  ) =>
    api.post<import('@/types').NodeSpecCsvPreviewResponse>('/node-specs/csv/preview', payload, { signal }),
  csvApply: (
    payload: import('@/types').NodeSpecCsvUploadRequest,
    signal?: AbortSignal,
  ) =>
    api.post<import('@/types').NodeSpecCsvApplyResponse>('/node-specs/csv/apply', payload, { signal }),
};


// Topology Trace API
export const topologyTraceApi = {
  trace: (payload: TopologyTraceRequest) =>
    api.post<TopologyTraceResponse>('/topology-trace', payload),
  packetFlowV2: (payload: import('@/types').PacketFlowRequestV2, signal?: AbortSignal) =>
    api.post<import('@/types').PacketFlowResponseV2>('/topology-trace/packet-flow-v2', payload, { signal }),
  hubbleFlows: (payload: import('@/types').HubbleFlowsRequest, signal?: AbortSignal) =>
    api.post<import('@/types').HubbleFlowsResponse>('/topology-trace/hubble-flows', payload, { signal }),
  tcpdumpRun: (payload: import('@/types').TcpdumpCaptureRequest, signal?: AbortSignal) =>
    // 캡처 시간(최대 120초) + 접속 timeout 동안 응답이 없다 — 그보다 길게.
    api.post<import('@/types').TcpdumpCaptureResponse>('/topology-trace/tcpdump', payload, {
      signal, timeout: runTimeout((payload.durationSec ?? 10) + (payload.connectTimeout ?? 10)),
    }),
  // clusterId: 화면이 선택한 클러스터 — 서버가 host 소속 클러스터와 함께 테넌트 operate 판정에 쓴다(쿼리 파라미터).
  tcpdumpInterfaces: (payload: import('@/types').TcpdumpInterfacesRequest, signal?: AbortSignal, clusterId?: string) =>
    api.post<import('@/types').TcpdumpInterfacesResponse>('/topology-trace/tcpdump/interfaces', payload, {
      signal,
      params: clusterId ? { cluster_id: clusterId } : undefined,
    }),
};

// Assignees API (담당자 관리)
export const assigneesApi = {
  getAll: () => api.get<{ data: import('@/types').Assignee[] }>('/ui-settings/assignees'),
  update: (assignees: import('@/types').Assignee[]) =>
    // accounts: 이번 저장으로 발급(created)·해제(revoked)된 로그인 계정의 사번 목록(D-156).
    api.put<{ data: import('@/types').Assignee[]; accounts?: { created?: string[]; revoked?: string[] } }>(
      '/ui-settings/assignees', { assignees },
    ),
  // 본인 담당자 정보 + 필수 항목 등록 여부(첫 로그인 "내 정보 등록" 팝업 판정).
  getMine: () => api.get<import('@/types').MyAssigneeResponse>('/ui-settings/assignees/me'),
  // 본인 담당자 정보만 부분 수정 — admin 이 아닌 사용자(operator/viewer)도 호출 가능.
  updateMine: (patch: import('@/types').SelfAssigneePatch) =>
    api.put<{ data: import('@/types').Assignee[]; me: import('@/types').Assignee; profileComplete: boolean }>(
      '/ui-settings/assignees/me', patch,
    ),
};

// Ontology API
export const ontologyApi = {
  getGraph: (clusterId: string) =>
    api.get<import('@/types').OntologyGraph>(`/ontology/graph/${clusterId}`),
  /** operator + 클러스터 operate 필요(아니면 403). */
  createEntity: (data: import('@/types').OntologyEntityCreate) =>
    api.post<import('@/types').OntologyEntity>('/ontology/entities', data),
  /** operator + 클러스터 operate 필요(아니면 403). */
  createRelationship: (data: import('@/types').OntologyRelationshipCreate) =>
    api.post<import('@/types').OntologyRelationship>('/ontology/relationships', data),
  /** 클러스터 read 필요 — viewer 도 실행할 수 있다. */
  analyzeImpact: (data: import('@/types').OntologyImpactRequest) =>
    api.post<import('@/types').OntologyImpactResponse>('/ontology/impact', data),
};

// Incident Analysis API
export const analyzeApi = {
  /** LLM 타임아웃(120초)보다 길게 — axios 기본 30초면 분석이 끝나기 전에 끊긴다(D-109). */
  analyze: (data: import('@/types').IncidentAnalysisRequest, signal?: AbortSignal) =>
    api.post<import('@/types').IncidentAnalysisResponse>('/analyze/incident', data, { timeout: 150_000, signal }),
  health: () =>
    api.get<import('@/types').AnalyzerHealthResponse>('/analyze/health'),
  listNamespaces: (
    clusterId: string,
    onlyWithIssues = false,
    withCounts = false,
    namespacePattern = '',
    podPattern = '',
    signal?: AbortSignal,
  ) =>
    api.get<import('@/types').AnalyzeNamespacesResponse>(
      `/analyze/clusters/${clusterId}/namespaces`,
      {
        params: {
          only_with_issues: onlyWithIssues,
          with_counts: withCounts,
          namespace_pattern: namespacePattern,
          pod_pattern: podPattern,
        },
        // 거대 클러스터에서 with_counts/only_with_issues 일 때만 무거우므로 그 경우만 긴 타임아웃.
        timeout: (onlyWithIssues || withCounts) ? 150_000 : 30_000,
        signal,
      },
    ),
  listPods: (clusterId: string, namespace: string, onlyWithIssues = false, signal?: AbortSignal) =>
    api.get<import('@/types').AnalyzePodsResponse>(
      `/analyze/clusters/${clusterId}/namespaces/${namespace}/pods`,
      { params: { only_with_issues: onlyWithIssues }, timeout: 120_000, signal },
    ),
  /** container 를 비우면 서버가 고른다(default-container 어노테이션 → 실패·재시작 컨테이너 → 첫 컨테이너, D-115). */
  fetchContext: (clusterId: string, namespace: string, podName: string, tailLines = 200, container?: string) =>
    api.get<import('@/types').AnalyzeIncidentContext>(
      `/analyze/clusters/${clusterId}/namespaces/${namespace}/pods/${podName}/context`,
      { params: { tail_lines: tailLines, ...(container ? { container } : {}) } },
    ),
  /** 파드 컨테이너(+init) 목록 — 로그/터미널 셀렉터용. */
  podContainers: (clusterId: string, namespace: string, podName: string) =>
    api.get<import('@/types').K8sPodContainersResponse>(
      `/analyze/clusters/${clusterId}/namespaces/${namespace}/pods/${podName}/containers`,
    ),
};

// Service Topology API — 자동 그래프 + 수동 연계 + 실트래픽
export const serviceTopologyApi = {
  getClusterGraph: (
    clusterId: string,
    opts?: { mode?: 'summary' | 'detail'; includePods?: boolean; withMetrics?: boolean },
  ) =>
    api.get<import('@/types').ClusterTopologyResponse>(
      `/service-topology/${clusterId}/cluster-graph`,
      {
        params: {
          mode: opts?.mode ?? 'summary',
          include_pods: opts?.includePods ?? false,
          with_metrics: opts?.withMetrics ?? false,
        },
        timeout: 120_000,
      },
    ),
  getGraph: (
    clusterId: string,
    namespace: string,
    opts?: { includePods?: boolean; includeOrphans?: boolean; withMetrics?: boolean },
  ) =>
    api.get<import('@/types').TopologyGraphResponse>(
      `/service-topology/${clusterId}/graph`,
      {
        params: {
          namespace,
          include_pods: opts?.includePods ?? false,
          include_orphans: opts?.includeOrphans ?? false,
          with_metrics: opts?.withMetrics ?? true,
        },
        timeout: 60_000,
      },
    ),
  getTraffic: (
    clusterId: string,
    namespace: string,
    opts?: { sinceSeconds?: number; limit?: number },
  ) =>
    api.get<import('@/types').TopologyTrafficResponse>(
      `/service-topology/${clusterId}/traffic`,
      {
        params: {
          namespace,
          since_seconds: opts?.sinceSeconds ?? 60,
          limit: opts?.limit ?? 2000,
        },
        timeout: 60_000,
      },
    ),
  createLink: (clusterId: string, data: {
    namespace: string; sourceKind: string; sourceName: string;
    targetKind: string; targetName: string; linkType: string;
    label?: string | null; note?: string | null;
  }) => api.post<import('@/types').ServiceTopologyLink>(`/service-topology/${clusterId}/links`, data),
  deleteLink: (linkId: string) => api.delete(`/service-topology/links/${linkId}`),
  createExternalNode: (clusterId: string, data: {
    namespace: string; name: string; nodeType: string; note?: string | null;
  }) => api.post<import('@/types').ServiceTopologyExternalNode>(`/service-topology/${clusterId}/external-nodes`, data),
  deleteExternalNode: (nodeId: string) => api.delete(`/service-topology/external-nodes/${nodeId}`),
};

// Architecture Docs API — 서비스 모듈별 아키텍처/플로우 문서 (자동 생성 + 현행화 + 수동 편집)
export const architectureDocsApi = {
  list: (clusterId?: string) =>
    api.get<import('@/types').ArchDocSummary[]>('/architecture-docs', {
      params: clusterId ? { cluster_id: clusterId } : {},
    }),
  get: (serviceId: string) =>
    api.get<import('@/types').ArchDoc>(`/architecture-docs/${serviceId}`),
  sync: (serviceId: string, opts?: { prune?: boolean }) =>
    api.post<import('@/types').ArchDoc>(
      `/architecture-docs/${serviceId}/sync`,
      undefined,
      { params: { prune: opts?.prune ?? false }, timeout: 120_000 },
    ),
  llmRegenerate: (serviceId: string) =>
    api.post<import('@/types').ArchDoc>(
      `/architecture-docs/${serviceId}/llm-regenerate`, undefined, { timeout: 180_000 },
    ),
  patch: (serviceId: string, data: {
    summaryOverride?: string | null;
    // node_id 는 값으로 전달 — 키로 쓰면 axios 키 변환에 깨진다
    annotations?: { id: string; text: string | null }[];
    autoSyncEnabled?: boolean;
  }) => api.patch<import('@/types').ArchDoc>(`/architecture-docs/${serviceId}`, data),
  patchLayout: (serviceId: string, view: import('@/types').ArchViewType,
                positions: { id: string; x: number; y: number }[]) =>
    api.patch<import('@/types').ArchDoc>(
      `/architecture-docs/${serviceId}/layout`, { view, positions },
    ),
  createManualNode: (serviceId: string, data: {
    label: string; kind: string; description?: string | null;
    style?: Record<string, unknown> | null;
  }) => api.post<import('@/types').ArchManualNode>(
    `/architecture-docs/${serviceId}/manual-nodes`, data),
  updateManualNode: (serviceId: string, nodePk: string, data: {
    label?: string; kind?: string; description?: string | null;
    style?: Record<string, unknown> | null;
  }) => api.patch<import('@/types').ArchManualNode>(
    `/architecture-docs/${serviceId}/manual-nodes/${nodePk}`, data),
  deleteManualNode: (serviceId: string, nodePk: string) =>
    api.delete(`/architecture-docs/${serviceId}/manual-nodes/${nodePk}`),
  createManualEdge: (serviceId: string, data: {
    sourceId: string; targetId: string; edgeType?: string;
    label?: string | null; description?: string | null;
    view?: import('@/types').ArchViewType | 'both'; sortOrder?: number;
  }) => api.post<import('@/types').ArchManualEdge>(
    `/architecture-docs/${serviceId}/manual-edges`, data),
  deleteManualEdge: (serviceId: string, edgePk: string) =>
    api.delete(`/architecture-docs/${serviceId}/manual-edges/${edgePk}`),
  getSchedule: () =>
    api.get<import('@/types').ArchDocSchedule>('/architecture-docs/schedule'),
  setSchedule: (data: { enabled: boolean; cron: string }) =>
    api.put<import('@/types').ArchDocSchedule>('/architecture-docs/schedule', data),
};

// K8s Events API (kubewatch 웹훅 수신 이벤트 조회)
export const k8sEventsApi = {
  list: (params?: {
    clusterId?: string;
    severity?: string;
    resourceKind?: string;
    limit?: number;
    offset?: number;
    /** 이전 페이지 nextCursor — 주면 offset 은 무시된다(키셋 "더 보기"). */
    cursor?: string;
  }) => api.get<import('@/types').K8sEventListResponse>('/events/', { params }),
  /** 심각도별 건수 — 목록의 심각도 필터·limit 과 무관한 서버 집계(D-111). */
  stats: (clusterId?: string | null) =>
    api.get<import('@/types').K8sEventStats>('/events/stats', {
      params: clusterId ? { cluster_id: clusterId } : {},
    }),
  delete: (id: string) => api.delete(`/events/${id}`),
  getAnalysis: (id: string) =>
    api.get<{ data: import('@/types').AlertIncidentAnalysis }>(`/events/${id}/analysis`),
  triggerAnalysis: (id: string) =>
    api.post<{ ok: boolean; status: string; detail?: string }>(`/events/${id}/analyze`),
};

// Trend Digest API
export const trendsApi = {
  /** 단건 수집(구 서버 폴백) — 전 소스를 다 모은 뒤 한 번에 응답한다. 화면은 `collectStreamUrl` 을 먼저 쓴다. */
  triggerCollect: (targetDate?: string, lookbackDays?: number) =>
    api.post<TrendDigest>('/trends/collect', undefined, {
      timeout: 10 * 60_000, // 전 소스(GitHub/RSS)를 다 모은 뒤 응답한다
      params: {
        ...(targetDate ? { target_date: targetDate } : {}),
        ...(lookbackDays ? { lookback_days: lookbackDays } : {}),
      },
    }),
  /** 지금 수집(SSE: log·step·result) — `streamLogged` 로 소비. 본문 `{ targetDate?, lookbackDays }`
   *  (streamLogged 가 snake_case 로 바꾼다). 같은 값을 쿼리로도 붙여 서버가 어느 쪽으로 받든 맞게 한다.
   *  이미 수집 중이면 409 "이미 수집 중입니다". */
  collectStreamUrl: (targetDate?: string, lookbackDays?: number) => {
    const p = new URLSearchParams();
    if (targetDate) p.set('target_date', targetDate);
    if (lookbackDays) p.set('lookback_days', String(lookbackDays));
    const qs = p.toString();
    return `/api/v1/trends/collect/stream${qs ? `?${qs}` : ''}`;
  },
  listDigests: (limit = 30) =>
    api.get<TrendDigest[]>('/trends/digests', { params: { limit } }),
  listItems: (date: string, category?: string, itemType?: string) =>
    api.get<TrendItem[]>(`/trends/items/${date}`, {
      params: { ...(category && { category }), ...(itemType && { item_type: itemType }) },
    }),
  listSources: () => api.get<TrendSource[]>('/trends/sources'),
  toggleSource: (id: string, enabled: boolean) =>
    api.patch<TrendSource>(`/trends/sources/${id}`, { enabled }),
  createSource: (data: import('@/types').TrendSourceCreate) => api.post<TrendSource>('/trends/sources', data),
  updateSource: (id: string, data: Partial<import('@/types').TrendSourceCreate>) =>
    api.put<TrendSource>(`/trends/sources/${id}`, data),
  /** 기본은 비활성화(과거 다이제스트 보존). `hard` 는 admin 전용 완전 삭제. */
  deleteSource: (id: string, hard = false) =>
    api.delete(`/trends/sources/${id}`, hard ? { params: { hard: true } } : undefined),
  /** GitHub API 주소·허용 호스트·토큰 설정 여부(토큰 값은 돌려주지 않는다). */
  getSettings: () => api.get<import('@/types').TrendSettings>('/trends/settings'),
  /** admin 전용. `githubToken` 은 쓰기 전용 — 비우면(undefined) 기존 토큰을 유지한다. */
  updateSettings: (data: import('@/types').TrendSettingsUpdate) => api.put<import('@/types').TrendSettings>('/trends/settings', data),
};

// LAKE Service Monitoring — lake-service-monitoring PDCA
import type {
  LakeService as _LakeService,
  LakeServiceInput as _LakeServiceInput,
  LakeServiceListResponse as _LakeServiceListResponse,
  LakeServiceCheck as _LakeServiceCheck,
  LakeServiceCheckListResponse as _LakeServiceCheckListResponse,
  LakeServiceTypeInfo as _LakeServiceTypeInfo,
} from '@/types';

export const lakeServicesApi = {
  listTypes: () => api.get<_LakeServiceTypeInfo[]>('/lake-services/types'),
  list: (params?: {
    clusterId?: string;
    serviceType?: string;
    category?: string;
    enabled?: boolean;
    domain?: string;
    categoryId?: string;
    offset?: number;
    limit?: number;
  }) => api.get<_LakeServiceListResponse>('/lake-services', { params }),
  get: (id: string) => api.get<_LakeService>(`/lake-services/${id}`),
  listChecks: (id: string, params?: { offset?: number; limit?: number }) =>
    api.get<_LakeServiceCheckListResponse>(`/lake-services/${id}/checks`, { params }),
  create: (data: _LakeServiceInput) => api.post<_LakeService>('/lake-services', data),
  remove: (id: string) => api.delete(`/lake-services/${id}`),
  runCheck: (id: string) => api.post<_LakeServiceCheck>(`/lake-services/${id}/check`, undefined, { timeout: 2 * 60_000 }),
};

// LAKE service type 카탈로그 (lake-service-type-management PDCA)
import type {
  LakeServiceTypeRow as _LakeServiceTypeRow,
  LakeServiceTypeInput as _LakeServiceTypeInput,
  LakeServiceTypeUpdate as _LakeServiceTypeUpdate,
  LakeServiceTypeListResponseRows as _LakeServiceTypeListResponseRows,
} from '@/types';

export const lakeServiceTypesApi = {
  list: (params?: { enabled?: boolean; domain?: string; offset?: number; limit?: number }) =>
    api.get<_LakeServiceTypeListResponseRows>('/lake-service-types', { params }),
  create: (data: _LakeServiceTypeInput) =>
    api.post<_LakeServiceTypeRow>('/lake-service-types', data),
  update: (id: string, data: _LakeServiceTypeUpdate) =>
    api.put<_LakeServiceTypeRow>(`/lake-service-types/${id}`, data),
  toggleEnabled: (id: string, enabled: boolean) =>
    api.patch<_LakeServiceTypeRow>(`/lake-service-types/${id}/enabled`, { enabled }),
  remove: (id: string) => api.delete(`/lake-service-types/${id}`),
};

// PEP/APP 서비스 상위 카테고리 (service-category-catalog PDCA)
import type {
  ServiceCategory as _ServiceCategory,
  ServiceCategoryInput as _ServiceCategoryInput,
  ServiceCategoryUpdate as _ServiceCategoryUpdate,
  ServiceCategoryListResponse as _ServiceCategoryListResponse,
} from '@/types';

export const serviceCategoriesApi = {
  list: (params?: { domain?: string; enabled?: boolean; offset?: number; limit?: number }) =>
    api.get<_ServiceCategoryListResponse>('/service-categories', { params }),
  create: (data: _ServiceCategoryInput) =>
    api.post<_ServiceCategory>('/service-categories', data),
  update: (id: string, data: _ServiceCategoryUpdate) =>
    api.put<_ServiceCategory>(`/service-categories/${id}`, data),
  remove: (id: string) => api.delete(`/service-categories/${id}`),
};

// Pod-to-pod bottleneck analyzer — pod-bottleneck-analyzer PDCA
import type {
  BottleneckRun as _BottleneckRun,
  BottleneckRunListResponse as _BottleneckRunListResponse,
  BottleneckProbeCatalogEntry as _BottleneckProbeCatalogEntry,
} from '@/types';

/** 병목 진단 실행(SSE) — fetch+reader 로 소비(`lib/sse.ts` postSse). 본문은 snake_case. */
export const podBottleneckStreamUrl = '/api/v1/pod-bottleneck/run/stream';
/** versions SSH 수집의 SSE 버전(D-135) — 호스트가 끝날 때마다 log·step, 마지막에 동기 응답과 같은 result. */
export type VersionsCollectKind = 'etcd-systemd' | 'kernel-params' | 'kubelet-config' | 'kubeadm-certs' | 'node-nics' | 'containerd-config' | 'nic';
export const versionsCollectStreamUrl = (clusterId: string, kind: VersionsCollectKind) =>
  `/api/v1/clusters/${clusterId}/collect-${kind}/stream`;

/** 인프라 K8s 동기화·노드 검증(SSE, D-089) — fetch+reader 로 소비. result 이벤트의 `result` 는 snake_case. */
export const infraNodeStream = {
  syncUrl: (clusterId: string) => `/api/v1/infra-nodes/sync/${clusterId}/stream`,
  verifyUrl: (nodeId: string) => `/api/v1/infra-nodes/${nodeId}/verify/stream`,
  headers: { 'X-API-Scopes': 'infra_topology.sync' } as Record<string, string>,
};

export const podBottleneckApi = {
  listProbes: () => api.get<_BottleneckProbeCatalogEntry[]>('/pod-bottleneck/probes'),
  listRuns: (params?: {
    clusterId?: string;
    namespace?: string;
    sourcePod?: string;
    destPod?: string;
    offset?: number;
    limit?: number;
  }) => api.get<_BottleneckRunListResponse>('/pod-bottleneck/runs', { params }),
  getRun: (id: string) => api.get<_BottleneckRun>(`/pod-bottleneck/runs/${id}`),
  deleteRun: (id: string) => api.delete(`/pod-bottleneck/runs/${id}`),
};

// Batch Jobs API
export interface BatchJobTypeDescriptor {
  jobType: string;
  label: string;
  description: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  paramSchema: Record<string, { type: string; label?: string; default?: any; help?: string }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  defaultParams: Record<string, any>;
  /** false = 클러스터 스코프 잡 — host/SSH 자격증명 불필요 (kubeconfig 로 실행). */
  requiresSsh: boolean;
  /** 정적 실행 단계 계획 — 실행 전에도 타임라인을 그린다. */
  stepPlan?: { id: string; label: string }[];
}

export interface BatchJob {
  id: string;
  clusterId: string;
  name: string;
  description?: string | null;
  jobType: string;
  defaultHost?: string | null;
  defaultPort: number;
  defaultUsername: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: Record<string, any> | null;
  cron?: string | null;
  enabled: boolean;
  lastStatus: string;
  lastRunAt?: string | null;
  lastScheduleCheckAt?: string | null;
  lastScheduleNote?: string | null;
  createdAt: string;
  updatedAt: string;
  hasSavedPassword: boolean;
  hasSavedPrivateKey: boolean;
  /** false = 클러스터 스코프 잡 — host/SSH 자격증명 불필요. 구버전 응답은 undefined(=SSH 취급). */
  requiresSsh?: boolean;
  /** 'system'(기존 job_type 하드코딩) | 'script'(스크립트 라이브러리 참조) — Phase 2. */
  executionMode?: string;
  scriptId?: string | null;
  scriptVersionId?: string | null;
  /** 표시 편의를 위해 서버에서 join — executionMode='script' 일 때만 값이 있음. */
  scriptName?: string | null;
  scriptKind?: string | null;
}

export interface BatchJobCreate {
  clusterId: string;
  name: string;
  description?: string;
  jobType: string;
  defaultHost?: string;
  defaultPort?: number;
  defaultUsername?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: Record<string, any>;
  cron?: string;
  enabled?: boolean;
  // Plaintext on the way in; backend encrypts before persisting.
  savedPassword?: string;
  savedPrivateKey?: string;
  /** 'system'(기본) | 'script' — 'script' 면 scriptId 가 필요하고 jobType 은 서버가 "script" 로 강제한다. */
  executionMode?: string;
  scriptId?: string;
  /** 비우면 항상 최신 버전 — 특정 버전에 고정하려면 지정. */
  scriptVersionId?: string;
}

export interface BatchJobUpdate {
  name?: string;
  // null = 값을 비움(clear). undefined = 변경 없음 — JSON 직렬화에서 키가 빠진다.
  description?: string | null;
  defaultHost?: string | null;
  defaultPort?: number;
  defaultUsername?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params?: Record<string, any>;
  cron?: string | null;
  enabled?: boolean;
  savedPassword?: string;
  savedPrivateKey?: string;
  clearSavedPassword?: boolean;
  clearSavedPrivateKey?: boolean;
}

export interface BatchJobRunRequest {
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  paramOverride?: Record<string, any>;
  timeout?: number;
}

export interface BatchJobRun {
  id: string;
  jobId: string;
  status: string;
  trigger: string;
  /** 실행자 스냅샷 — manual/bulk 만 채워짐. schedule 실행은 null(사람이 아님). */
  triggeredByUsername?: string | null;
  host?: string | null;
  executedCommand?: string | null;
  exitCode?: number | null;
  stdout: string;
  stderr: string;
  error?: string | null;
  /** 이 실행에 실제로 사용된 merge 후 파라미터 스냅샷 (admin 감사용). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  paramsSnapshot?: Record<string, any> | null;
  /** 스크립트 기반 잡이 이 실행에서 실제로 사용한 버전 — job.scriptVersionId 가 null
   *  (항상 최신)이어도 이 실행이 정확히 어느 버전을 돌렸는지 가리킨다. */
  scriptVersionId?: string | null;
  /** 단계별 실행 trace — DeepCheckExecStep 과 동일 shape (id/label/status/detail/metrics/startedMs/durationMs). */
  steps?: import('@/types').DeepCheckExecStep[] | null;
  /** 실제로 나간 명령 기록 (kind/command/exitCode/durationMs/stdout/stderr/truncated). */
  commands?: BatchJobCommandTrace[] | null;
  durationMs: number;
  startedAt: string;
  finishedAt?: string | null;
}

export interface BatchJobCommandTrace {
  kind: string; // kubectl | ssh
  command: string;
  exitCode?: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
}

export interface BatchJobTestConnectionRequest {
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  timeout?: number;
}

export interface BatchJobPreflightCheck {
  check: string;
  ok?: boolean | null; // null = 선행 단계 실패로 확인 불가
  detail: string;
}

export interface BatchJobTestConnectionResponse {
  status: 'ok' | 'auth_error' | 'connect_error' | 'timeout' | 'error';
  latencyMs: number;
  host: string;
  port: number;
  username: string;
  usedSavedPassword: boolean;
  usedSavedPrivateKey: boolean;
  error?: string | null;
  /** ssh: 단일 SSH 검증 / k8s: kubeconfig→kubectl→API→RBAC 단계별 사전 점검 */
  mode?: 'ssh' | 'k8s';
  checks?: BatchJobPreflightCheck[];
}

export interface BatchJobStopResponse {
  stopped: boolean;
  /** 실제 강제종료(SSH 채널 close / kubectl kill / celery revoke)가 시도됐는지. */
  interrupted: boolean;
  message: string;
  run?: BatchJobRun | null;
}

export const batchJobsApi = {
  listTypes: () =>
    api.get<{ data: BatchJobTypeDescriptor[] }>('/batch-jobs/types'),
  list: (params?: { clusterId?: string; jobType?: string }) =>
    api.get<{ data: BatchJob[] }>('/batch-jobs', { params }),
  create: (data: BatchJobCreate) => api.post<BatchJob>('/batch-jobs', data),
  update: (id: string, data: BatchJobUpdate) => api.put<BatchJob>(`/batch-jobs/${id}`, data),
  delete: (id: string) => api.delete(`/batch-jobs/${id}`),
  run: (id: string, payload: BatchJobRunRequest, signal?: AbortSignal) =>
    api.post<BatchJobRun>(`/batch-jobs/${id}/run`, payload, { signal, timeout: 600000 }),
  stop: (id: string) => api.post<BatchJobStopResponse>(`/batch-jobs/${id}/stop`),
  bulkRun: (jobIds: string[]) =>
    api.post<{ queued: number; skipped: number; results: { jobId: string; queued: boolean; reason?: string | null }[] }>(
      '/batch-jobs/bulk-run', { jobIds },
    ),
  listRuns: (id: string, limit = 50) =>
    api.get<{ data: BatchJobRun[] }>(`/batch-jobs/${id}/runs`, { params: { limit } }),
  testConnection: (id: string, payload: BatchJobTestConnectionRequest) =>
    api.post<BatchJobTestConnectionResponse>(`/batch-jobs/${id}/test-connection`, payload, {
      timeout: 60000,
    }),
};

// ─── Deep Check / Daily Check Review / Notifications ─────────────────

import type {
  DeepCheckDefinition,
  DeepCheckDefinitionInput,
  DeepCheckDefinitionResults,
  DeepCheckPreviewInput,
  DeepCheckResult,
  DeepCheckReview,
  DeepCheckTestResult,
  DeepCheckTypeSchema,
  DailyCheckTrend,
  NotificationChannel,
  NotificationChannelInput,
  NotificationLogEntry,
  OpsCheckCatalogItem,
  OpsCheckRun,
  OpsCheckRunItem,
  OpsCheckRunRequestItem,
} from '@/types';

// Daily check (DailyChecker) — Deep check 와 다른 파이프라인. 회차 picker / 최신 로그 조회 /
// 수동 실행 공통 사용. 응답 카멜 변환은 axios 인터셉터가 처리.
export interface DailyCheckLogLite {
  id: string;
  clusterId: string;
  checkedAt: string;
  overallStatus: string;
  scheduleType: string;
}

export const dailyCheckApi = {
  latestLog: (clusterId: string) =>
    api.get<DailyCheckLogLite>(`/daily-check/results/${clusterId}/latest`),
  listLogs: (clusterId: string, params?: { limit?: number; offset?: number }) =>
    api.get<DailyCheckLogLite[]>(`/daily-check/results/${clusterId}`, { params }),
  runNow: (clusterId: string) =>
    api.post<DailyCheckLogLite>(`/daily-check/run/${clusterId}`, undefined, { timeout: SYNC_RUN_TIMEOUT }),
};

export const deepCheckApi = {
  listResults: (clusterId: string, params?: { limit?: number; offset?: number }) =>
    api.get<DeepCheckResult[]>(`/deep-check/results/${clusterId}`, { params }),
  review: (dailyCheckLogId: string) =>
    api.get<DeepCheckReview>(`/deep-check/review/${dailyCheckLogId}`),
  regenerateReview: (dailyCheckLogId: string) =>
    api.post<DeepCheckReview>(`/deep-check/review/${dailyCheckLogId}/regenerate`),
  trend: (clusterId: string, days = 7) =>
    api.get<DailyCheckTrend>(`/deep-check/trend/${clusterId}`, { params: { days } }),
  runNow: (clusterId: string) =>
    // 백그라운드(Celery) 실행 — status:'queued'(+taskId). worker 부재 시 동기 폴백(status:'ok'+checksRun).
    api.post<{ status: string; checksRun?: number; taskId?: string | null }>(
      `/deep-check/run/${clusterId}`,
    ),
};

export const deepCheckDefinitionsApi = {
  listCheckTypes: () => api.get<DeepCheckTypeSchema[]>('/deep-check/check-types'),
  list: (params?: {
    clusterId?: string; includeGlobal?: boolean; withStatus?: boolean; checkType?: string;
  }) => {
    // Manual snake_case for query params so axios doesn't double-convert.
    const q: Record<string, string | boolean> = {};
    if (params?.clusterId) q.cluster_id = params.clusterId;
    if (params?.includeGlobal !== undefined) q.include_global = params.includeGlobal;
    if (params?.withStatus) q.with_status = true;
    // 항목 상세(/checks/:itemId) — cluster_id 없이 이 check_type 의 글로벌+전 클러스터 정의를 조회.
    if (params?.checkType) q.check_type = params.checkType;
    return api.get<DeepCheckDefinition[]>('/deep-check/definitions', { params: q });
  },
  create: (data: DeepCheckDefinitionInput) =>
    api.post<DeepCheckDefinition>('/deep-check/definitions', data),
  update: (id: string, data: DeepCheckDefinitionInput) =>
    api.put<DeepCheckDefinition>(`/deep-check/definitions/${id}`, data),
  remove: (id: string) => api.delete(`/deep-check/definitions/${id}`),
  duplicate: (id: string) =>
    api.post<DeepCheckDefinition>(`/deep-check/definitions/${id}/duplicate`),
  test: (id: string, clusterId?: string) =>
    api.post<DeepCheckTestResult>(
      `/deep-check/definitions/${id}/test`,
      undefined,
      { params: clusterId ? { cluster_id: clusterId } : undefined, timeout: SYNC_RUN_TIMEOUT },
    ),
  run: (id: string, clusterId?: string) =>
    api.post<DeepCheckTestResult>(
      `/deep-check/definitions/${id}/run`,
      undefined,
      { params: clusterId ? { cluster_id: clusterId } : undefined, timeout: SYNC_RUN_TIMEOUT },
    ),
  preview: (data: DeepCheckPreviewInput) =>
    api.post<DeepCheckTestResult>('/deep-check/definitions/preview', data, { timeout: SYNC_RUN_TIMEOUT }),
  results: (id: string, params?: { limit?: number; offset?: number; status?: string }) =>
    api.get<DeepCheckDefinitionResults>(`/deep-check/definitions/${id}/results`, { params }),
};

export const checkMatrixApi = {
  listItems: () => api.get<CheckMatrixItem[]>('/check-matrix/items'),
  createItem: (data: CheckMatrixItemInput) =>
    api.post<CheckMatrixItem>('/check-matrix/items', data),
  updateItem: (id: string, data: CheckMatrixItemInput) =>
    api.put<CheckMatrixItem>(`/check-matrix/items/${id}`, data),
  removeItem: (id: string) => api.delete(`/check-matrix/items/${id}`),
  reorderItems: (itemIds: string[]) =>
    api.post('/check-matrix/items/reorder', { itemIds }),
  // 등록 마법사 — 실행기술별 점검 종류 카탈로그, 저장 전 테스트
  getCatalog: () => api.get<CheckMatrixCatalog>('/check-matrix/exec-techs'),
  // 플레이북 테스트는 실제 ansible 실행이라 기본 30s 를 넘길 수 있어 여유를 준다.
  previewItem: (data: CheckMatrixItemPreviewInput) =>
    api.post<CheckMatrixItemPreviewResult>('/check-matrix/items/preview', data, { timeout: 300000 }),
  // 행(카드) 단위 임계값/파라미터 — 기본 등록 카드도 확인·수정 가능하게 하는 경로
  getItemSourceConfig: (itemId: string) =>
    api.get<CheckMatrixItemSourceConfig>(`/check-matrix/items/${itemId}/source-config`),
  putItemSourceConfig: (
    itemId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: { thresholds?: Record<string, any>; params?: Record<string, any>; dedicated?: boolean },
  ) => api.put<{ definitionId: string; dedicated: boolean; created: boolean }>(
    `/check-matrix/items/${itemId}/source-config`, data,
  ),
  getGrid: () => api.get<CheckMatrixGrid>('/check-matrix/grid'),
  // 항목 상세(/checks/:itemId) — 이 항목의 클러스터별 cron/최근 결과
  getItemDetail: (itemId: string) =>
    api.get<CheckMatrixItemDetail>(`/check-matrix/items/${itemId}/detail`),
  getCellHistory: (itemId: string, clusterId: string, days = 30) =>
    api.get<CheckMatrixHistory>(`/check-matrix/cell/${itemId}/${clusterId}/history`, { params: { days } }),
  postManualEntry: (
    itemId: string,
    clusterId: string,
    data: { status: string; value?: number | null; message?: string | null },
  ) => api.post(`/check-matrix/cell/${itemId}/${clusterId}/manual-entry`, data),
  putSchedule: (itemId: string, clusterId: string, data: { cronExpr: string | null; enabled: boolean }) =>
    api.put(`/check-matrix/schedule/${itemId}/${clusterId}`, data),
  putClusterCron: (clusterId: string, checkCronExpr: string | null, checkCronEnabled = true) =>
    api.put(`/check-matrix/clusters/${clusterId}/cron`, { checkCronExpr, checkCronEnabled }),
  getSettings: () => api.get<CheckMatrixSettings>('/check-matrix/settings'),
  putSettings: (retentionDays: number) =>
    api.put<CheckMatrixSettings>('/check-matrix/settings', { retentionDays }),
  // 실행 계획 — 이 셀이 대상 클러스터에서 무슨 명령을 도는지 (실행하지 않음)
  getCellRunbook: (itemId: string, clusterId: string) =>
    api.get<CheckMatrixRunbook>(`/check-matrix/cell/${itemId}/${clusterId}/runbook`),
  // 소스 설정 편집 — deep_check thresholds/params 또는 addon config
  putSourceConfig: (itemId: string, clusterId: string, entries: CheckMatrixSourceConfigEntry[]) =>
    api.put<{ updated: string; scope: 'cluster' | 'global'; copiedFromGlobal: boolean }>(
      `/check-matrix/cell/${itemId}/${clusterId}/source-config`, { entries },
    ),
  // 수동 실행 — 셀은 동기(결과 즉시), 클러스터/항목은 큐잉 후 batchId 폴링
  // 동기 실행 — 느린 점검(pod_to_pod 프로브, core_bundle 등)이 기본 30s 를 넘길 수 있어
  // 백엔드 셀 태스크 한도(280s)에 맞춰 여유를 준다.
  runCell: (itemId: string, clusterId: string) =>
    // 큐잉 후 즉시 queued 수행을 돌려준다 — 진행은 getRun(id) 폴링으로 본다.
    api.post<CheckMatrixRun>(`/check-matrix/cell/${itemId}/${clusterId}/run`),
  runCluster: (clusterId: string) =>
    api.post<CheckMatrixBatchResult>(`/check-matrix/clusters/${clusterId}/run`),
  runItem: (itemId: string) =>
    api.post<CheckMatrixBatchResult>(`/check-matrix/items/${itemId}/run`),
  listRuns: (params: {
    itemId?: string; clusterId?: string; batchId?: string;
    trigger?: string; runState?: string; limit?: number; offset?: number;
  }) => api.get<CheckMatrixRunList>('/check-matrix/runs', {
    params: {
      item_id: params.itemId,
      cluster_id: params.clusterId,
      batch_id: params.batchId,
      trigger: params.trigger,
      run_state: params.runState,
      limit: params.limit,
      offset: params.offset,
    },
  }),
  getRun: (runId: string) => api.get<CheckMatrixRunDetail>(`/check-matrix/runs/${runId}`),
  // 대기/실행 중 취소 — 대기 중은 워커가 집지 않고, 실행 중은 워커 프로세스를 끊는다.
  cancelRun: (runId: string) => api.post<CheckMatrixCancelResult>(`/check-matrix/runs/${runId}/cancel`),
  cancelBatch: (batchId: string) => api.post<CheckMatrixCancelResult>(`/check-matrix/batches/${batchId}/cancel`),
};

export const notificationsApi = {
  list: () => api.get<NotificationChannel[]>('/notifications/channels'),
  create: (data: NotificationChannelInput) =>
    api.post<NotificationChannel>('/notifications/channels', data),
  update: (id: string, data: NotificationChannelInput) =>
    api.put<NotificationChannel>(`/notifications/channels/${id}`, data),
  remove: (id: string) => api.delete(`/notifications/channels/${id}`),
  test: (id: string) => api.post<NotificationLogEntry>(`/notifications/test/${id}`),
  log: (limit = 50) => api.get<NotificationLogEntry[]>('/notifications/log', { params: { limit } }),
  // 개인 인앱 알림 (알림 종) — 안 읽은 것만
  listMy: (limit = 30, category?: import('@/types').NotificationCategory) =>
    api.get<import('@/types').MyNotificationsResponse>('/notifications/my', {
      params: { limit, ...(category ? { category } : {}) },
    }),
  // 알림 화면 — 읽은 것 포함 전체 이력
  history: (params: { offset?: number; limit?: number; category?: import('@/types').NotificationCategory; type?: string; unread_only?: boolean; q?: string }) =>
    api.get<import('@/types').NotificationHistoryResponse>('/notifications/my/history', { params }),
  markRead: (id: string) => api.post(`/notifications/my/${id}/read`),
  markUnread: (id: string) => api.post(`/notifications/my/${id}/unread`),
  removeMy: (id: string) => api.delete(`/notifications/my/${id}`),
  markAllRead: (category?: import('@/types').NotificationCategory) =>
    api.post('/notifications/my/read-all', null, { params: category ? { category } : {} }),
  getPrefs: () => api.get<import('@/types').NotificationPrefs>('/notifications/my/prefs'),
  putPrefs: (data: import('@/types').NotificationPrefsInput) =>
    api.put<import('@/types').NotificationPrefs>('/notifications/my/prefs', data),
  getDelivery: () => api.get<import('@/types').NotificationDeliverySettings>('/notifications/delivery-settings'),
  putDelivery: (data: import('@/types').NotificationDeliverySettings) =>
    api.put<import('@/types').NotificationDeliverySettings>('/notifications/delivery-settings', data),
};

// ── Observability (관측 스택 지표) ──────────────────────────────
// 주의: 요청 인터셉터는 **body 만** camelCase→snake_case 로 바꾼다(쿼리 파라미터는 그대로
// 나간다). 그래서 아래 params 는 처음부터 snake_case 로 적는다.
export const observabilityApi = {
  modules: () => api.get<import('@/types').ObservabilityModule[]>('/observability/modules'),

  // include_disabled=true — "사용 안 함" 지표도 받아 화면에서 다시 켤 수 있게 한다(D-186).
  metrics: (module?: string, includeDisabled = true) =>
    api.get<import('@/types').ObservabilityMetric[]>('/observability/metrics', {
      params: { ...(module ? { module } : {}), include_disabled: includeDisabled },
    }),
  // 저장 전 PromQL 시험 조회(D-186) — 조회일 뿐 실행이 아니라 실행 로그 없이 인라인 결과만.
  previewMetric: (clusterId: string, query: string) =>
    api.post<import('@/types').ObservabilityPreviewResult>('/observability/metrics/preview', {
      clusterId, query,
    }),
  // push 스냅샷 "오래됨" 기준(D-183). PUT 은 admin.
  settings: () => api.get<import('@/types').ObservabilitySettings>('/observability/settings'),
  updateSettings: (data: import('@/types').ObservabilitySettings) =>
    api.put<import('@/types').ObservabilitySettings>('/observability/settings', data),
  createMetric: (data: import('@/types').ObservabilityMetricInput) =>
    api.post<import('@/types').ObservabilityMetric>('/observability/metrics', data),
  updateMetric: (id: string, data: Partial<import('@/types').ObservabilityMetricInput>) =>
    api.put<import('@/types').ObservabilityMetric>(`/observability/metrics/${id}`, data),
  deleteMetric: (id: string) => api.delete(`/observability/metrics/${id}`),

  metricValues: (module: string, clusterId?: string | null) =>
    api.get<import('@/types').ObservabilityMetricValuesResponse>('/observability/metrics/values', {
      params: { module, ...(clusterId ? { cluster_id: clusterId } : {}) },
    }),

  promRules: (clusterId?: string | null, state?: string, q?: string) =>
    api.get<import('@/types').PromViewResponse>('/observability/prometheus/rules', {
      params: {
        ...(clusterId ? { cluster_id: clusterId } : {}),
        ...(state && state !== 'all' ? { state } : {}),
        ...(q ? { q } : {}),
      },
    }),
  promTargets: (clusterId?: string | null, health?: string) =>
    api.get<import('@/types').PromViewResponse>('/observability/prometheus/targets', {
      params: {
        ...(clusterId ? { cluster_id: clusterId } : {}),
        ...(health && health !== 'all' ? { health } : {}),
      },
    }),
  promActiveAlerts: (clusterId?: string | null) =>
    api.get<import('@/types').PromViewResponse>('/observability/prometheus/active-alerts', {
      params: clusterId ? { cluster_id: clusterId } : undefined,
    }),
};

export const opsCheckApi = {
  catalog: (clusterId: string) =>
    api.get<OpsCheckCatalogItem[]>(`/ops-checks/catalog/${clusterId}`),
  /** 볼 수 있는 클러스터별 점검 탭 상태 요약 — 클러스터 상태 아이콘의 원천. */
  summary: () => api.get<ClusterCheckSummary[]>('/ops-checks/summary'),
  run: (clusterId: string, items: OpsCheckRunRequestItem[]) =>
    api.post<OpsCheckRun>('/ops-checks/run', { clusterId, items }),
  getRun: (runId: string) => api.get<OpsCheckRun>(`/ops-checks/runs/${runId}`),
  // 아직 안 돈 항목은 건너뛰고, 실행 중인 항목이 끝나면 멈춘다.
  cancelRun: (runId: string) => api.post<OpsCheckRun>(`/ops-checks/runs/${runId}/cancel`),
  getRunItems: (runId: string) =>
    api.get<OpsCheckRunItem[]>(`/ops-checks/runs/${runId}/items`),
};

export const k8sResourcesApi = {
  // refresh=true: 서버 목록 캐시(SWR)를 건너뛰고 새로 조회 — 수동 "새로고침" 버튼 전용
  list: (clusterId: string, kind: string, namespace?: string, refresh?: boolean) =>
    api.get<import('@/types').K8sResourceListResponse>(
      `/k8s/${clusterId}/resources/${kind}`,
      { params: { ...(namespace ? { namespace } : {}), ...(refresh ? { refresh: true } : {}) }, timeout: 120_000 },
    ),
  /** NS 별 ResourceQuota 사용/한도 요약(전 NS quota 1회 LIST) — Namespaces 목록의 Quota 열 */
  namespaceQuotas: (clusterId: string, refresh?: boolean) =>
    api.get<import('@/types').K8sNamespaceQuotaResponse>(
      `/k8s/${clusterId}/namespace-quotas`,
      { params: refresh ? { refresh: true } : {}, timeout: 120_000 },
    ),
  yaml: (clusterId: string, kind: string, namespace: string, name: string) =>
    api.get<import('@/types').K8sResourceDetail>(
      `/k8s/${clusterId}/resources/${kind}/${namespace || '-'}/${name}/yaml`,
    ),
  resourceEvents: (clusterId: string, kind: string, namespace: string, name: string) =>
    api.get<import('@/types').K8sRelatedEventsResponse>(
      `/k8s/${clusterId}/resources/${kind}/${namespace || '-'}/${name}/events`,
    ),
  // ── 쓰기 액션 (require_operator + 감사 로그) ───────────────────────────────
  capabilities: (clusterId: string) =>
    api.get<import('@/types').K8sCapabilitiesResponse>(`/k8s/${clusterId}/resources-capabilities`),
  kindAvailability: (clusterId: string) =>
    api.get<import('@/types').KindAvailabilityResponse>(`/k8s/${clusterId}/kind-availability`, { timeout: 60_000 }),
  richNodes: (clusterId: string, refresh?: boolean) =>
    api.get<import('@/types').K8sNodesResponse>(`/k8s/${clusterId}/nodes`, { params: refresh ? { refresh: true } : undefined, timeout: 60_000 }),
  /** opts.limit 을 주면 페이지 조회 — 응답 continueToken 을 다음 호출의 opts.cont 로 넘긴다. */
  richPods: (clusterId: string, namespace?: string, opts?: { refresh?: boolean; limit?: number; cont?: string }) =>
    api.get<import('@/types').K8sPodsResponse>(`/k8s/${clusterId}/pods`, {
      params: {
        ...(namespace ? { namespace } : {}),
        ...(opts?.refresh ? { refresh: true } : {}),
        ...(opts?.limit ? { limit: opts.limit } : {}),
        ...(opts?.cont ? { continue: opts.cont } : {}),
      },
      timeout: 120_000,
    }),
  podsSummary: (clusterId: string) =>
    api.get<import('@/types').K8sPodsSummaryResponse>(`/k8s/${clusterId}/pods-summary`, { timeout: 120_000 }),
  scale: (clusterId: string, kind: string, namespace: string, name: string, replicas: number) =>
    api.post<import('@/types').K8sWriteResult>(
      `/k8s/${clusterId}/resources/${kind}/${namespace || '-'}/${name}/scale`,
      { replicas },
    ),
  restart: (clusterId: string, kind: string, namespace: string, name: string) =>
    api.post<import('@/types').K8sWriteResult>(
      `/k8s/${clusterId}/resources/${kind}/${namespace || '-'}/${name}/restart`,
    ),
  remove: (clusterId: string, kind: string, namespace: string, name: string) =>
    api.delete<import('@/types').K8sWriteResult>(
      `/k8s/${clusterId}/resources/${kind}/${namespace || '-'}/${name}`,
    ),
  apply: (clusterId: string, kind: string, namespace: string, name: string, yaml: string) =>
    api.put<import('@/types').K8sWriteResult>(
      `/k8s/${clusterId}/resources/${kind}/${namespace || '-'}/${name}/yaml`,
      { yaml },
    ),
  cordon: (clusterId: string, name: string, unschedulable: boolean) =>
    api.post<import('@/types').K8sWriteResult>(
      `/k8s/${clusterId}/nodes/${name}/cordon`,
      { unschedulable },
    ),
  drain: (clusterId: string, name: string) =>
    api.post<import('@/types').K8sDrainResult>(`/k8s/${clusterId}/nodes/${name}/drain`, {}, { timeout: 120_000 }),
  // ── CRD (Custom Resources) ────────────────────────────────────────────────
  crds: (clusterId: string) =>
    api.get<import('@/types').K8sCrdListResponse>(`/k8s/${clusterId}/crds`),
  crdObjects: (clusterId: string, group: string, version: string, plural: string, namespace?: string) =>
    api.get<import('@/types').K8sResourceListResponse>(
      `/k8s/${clusterId}/crds/${group}/${version}/${plural}`,
      { params: namespace ? { namespace } : undefined, timeout: 60_000 },
    ),
  crdObjectYaml: (clusterId: string, group: string, version: string, plural: string, namespace: string, name: string) =>
    api.get<import('@/types').K8sResourceYaml>(
      `/k8s/${clusterId}/crds/${group}/${version}/${plural}/${namespace || '-'}/${name}/yaml`,
    ),
  // ── 네임스페이스 대시보드 보강 ────────────────────────────────────────────
  /** 이 NS 에 오브젝트가 있는 namespaced CRD + 개수 (CRD 당 limit=1 프로브). */
  nsCustomResources: (clusterId: string, namespace: string, refresh = false) =>
    api.get<import('@/types').K8sNsCustomResourcesResponse>(
      `/k8s/${clusterId}/namespaces/${encodeURIComponent(namespace)}/custom-resources`,
      { params: refresh ? { refresh: true } : undefined, timeout: 60_000 },
    ),
  /** subject 가 이 NS 를 가리키는 ClusterRoleBinding (cluster-scoped 라 NS 필터로는 안 잡힘). */
  nsClusterRoleBindings: (clusterId: string, namespace: string, refresh = false) =>
    api.get<import('@/types').K8sBindingListResponse>(
      `/k8s/${clusterId}/namespaces/${encodeURIComponent(namespace)}/cluster-role-bindings`,
      { params: refresh ? { refresh: true } : undefined },
    ),
  /** 다른 NS 에 있으면서 subject 가 이 NS(SA·SA 그룹)를 가리키는 RoleBinding + 참조 Role 규칙. */
  nsExternalRoleBindings: (clusterId: string, namespace: string, refresh = false) =>
    api.get<import('@/types').K8sBindingListResponse>(
      `/k8s/${clusterId}/namespaces/${encodeURIComponent(namespace)}/external-role-bindings`,
      { params: refresh ? { refresh: true } : undefined },
    ),
};

// ── K8s 자원 관리 (allocation: request vs 사용량 slack) ──────────────────────
export const k8sAllocationApi = {
  nodes: (clusterId: string, refresh = false) =>
    api.get<import('@/types').AllocNodesResponse>(
      `/k8s/${clusterId}/allocation/nodes`,
      { params: refresh ? { refresh: true } : undefined, timeout: 120_000 },
    ),
  node: (clusterId: string, node: string) =>
    api.get<import('@/types').AllocNodeRefreshResponse>(
      `/k8s/${clusterId}/allocation/nodes/${encodeURIComponent(node)}`,
      { timeout: 30_000 },
    ),
  namespaces: (clusterId: string, refresh = false) =>
    api.get<import('@/types').AllocNamespacesResponse>(
      `/k8s/${clusterId}/allocation/namespaces`,
      { params: refresh ? { refresh: true } : undefined, timeout: 120_000 },
    ),
  namespace: (clusterId: string, namespace: string) =>
    api.get<import('@/types').AllocNamespaceRefreshResponse>(
      `/k8s/${clusterId}/allocation/namespaces/${encodeURIComponent(namespace)}`,
      { timeout: 30_000 },
    ),
  workloads: (clusterId: string, namespace: string) =>
    api.get<import('@/types').AllocWorkloadsResponse>(
      `/k8s/${clusterId}/allocation/namespaces/${namespace}/workloads`,
      { timeout: 120_000 },
    ),
  pods: (clusterId: string, namespace: string, kind: string, name: string) =>
    api.get<import('@/types').AllocPodsResponse>(
      `/k8s/${clusterId}/allocation/namespaces/${namespace}/workloads/${kind}/${name}/pods`,
      { timeout: 120_000 },
    ),
  /** 노드에 스케줄된 파드 전량(여러 NS) + 컨테이너 req/lim/usage — 노드 클릭 드릴다운. */
  nodePods: (clusterId: string, node: string) =>
    api.get<import('@/types').AllocNodePodsResponse>(
      `/k8s/${clusterId}/allocation/nodes/${encodeURIComponent(node)}/pods`,
      { timeout: 120_000 },
    ),
  /** POD 용량/상태 — 개요 스냅샷에서 파생(요청 스레드가 apiserver 를 치지 않음). 구
   * `k8sResourcesApi.podsSummary`(전량 Pod 60초 요청)를 대체한다. */
  podsSummary: (clusterId: string, refresh = false) =>
    api.get<import('@/types').K8sPodsSummaryResponse>(
      `/k8s/${clusterId}/allocation/pods-summary`,
      { params: refresh ? { refresh: true } : undefined, timeout: 30_000 },
    ),
  /** 요약 칩(Pod 오류·대기·request 미설정) 상세 팝업 — 해당 Pod 목록(최대 500건). */
  problemPods: (clusterId: string, kind: 'error' | 'pending' | 'norequest') =>
    api.get<import('@/types').AllocProblemPodsResponse>(
      `/k8s/${clusterId}/allocation/problem-pods`,
      { params: { kind }, timeout: 120_000 },
    ),
};

// ── 일일 리포트 — 조회는 비인증 공개 API(`/public/daily-report`), 설정은 JWT(admin 변경) ──
/** 공개 화면 공유 링크 토큰 — 공개 방식이 `link` 인 화면은 URL `?t=` 의 토큰을 모든 공개 API 에 싣는다. */
export function shareToken(): string | undefined {
  try {
    return new URLSearchParams(window.location.search).get('t') || undefined;
  } catch {
    return undefined;
  }
}

export const dailyReportApi = {
  clusters: () => api.get<import('@/types').DailyReportClusters>('/public/daily-report/clusters', {
    params: { t: shareToken() },
  }),
  report: (clusterId: string, date: string, rankBy: import('@/types').DailyReportRankBy) =>
    api.get<import('@/types').DailyReport>('/public/daily-report/report', {
      params: { cluster_id: clusterId, date, rank_by: rankBy, t: shareToken() }, timeout: 60_000,
    }),
  search: (clusterId: string, date: string, q: string, rankBy: import('@/types').DailyReportRankBy) =>
    api.get<import('@/types').DailyReportSearch>('/public/daily-report/search', {
      params: { cluster_id: clusterId, date, q, rank_by: rankBy, t: shareToken() }, timeout: 60_000,
    }),
  period: (clusterId: string, end: string, period: 'week' | 'month', rankBy: import('@/types').DailyReportRankBy) =>
    api.get<import('@/types').DailyReportPeriod>('/public/daily-report/period', {
      params: { cluster_id: clusterId, end, period, rank_by: rankBy, t: shareToken() }, timeout: 120_000,
    }),
  settings: () => api.get<import('@/types').DailyReportSettings>('/daily-report/settings'),
  putSettings: (body: Partial<import('@/types').DailyReportSettings>) =>
    api.put<import('@/types').DailyReportSettings>('/daily-report/settings', body),
  owners: () => api.get<import('@/types').NsOwnersSettings>('/daily-report/owners'),
  putOwners: (body: Partial<import('@/types').NsOwnersSettings>) =>
    api.put<import('@/types').NsOwnersSettings>('/daily-report/owners', body),
  /** SSE — NS 담당자 라벨 다시 읽기(`postSse`). */
  ownersRefreshStreamUrl: '/api/v1/daily-report/owners/refresh/stream',
};

// ── 서비스 구성 — 설정 목록·현재 값(수집 스냅샷)·설정 버전(JWT). 노드 실행 없음 ──
const toEntries = (values: Record<string, string | null>) =>
  Object.entries(values).map(([key, value]) => ({ key, value }));
/** NIC 상태(서비스 구성 ▸ NIC) — 노드 파라미터 에이전트 보고의 읽기 전용 판정. 설정 저장은 admin. */
export const nicWatchApi = {
  // GET 쿼리는 요청 인터셉터가 snake_case 로 바꾸지 않으므로 직접 쓴다.
  cluster: (clusterId: string, p: import('@/types').NicViewQuery = {}) =>
    api.get<import('@/types').NicClusterView>(`/nic-watch/clusters/${clusterId}`, {
      params: { q: p.q || undefined, kind: p.kind || undefined, only_flagged: p.onlyFlagged || undefined, offset: p.offset ?? 0, limit: p.limit ?? 100 },
    }),
  interfaceDetail: (clusterId: string, node: string, iface: string) =>
    api.get<import('@/types').NicInterfaceDetail>(
      `/nic-watch/clusters/${clusterId}/nodes/${encodeURIComponent(node)}/interfaces/${encodeURIComponent(iface)}`),
  settings: () => api.get<import('@/types').NicWatchSettingsOut>('/nic-watch/settings'),
  updateSettings: (body: Partial<import('@/types').NicWatchSettings>) =>
    api.put<import('@/types').NicWatchSettingsOut>('/nic-watch/settings', body),
  /** 클러스터별 판정 기준(공통 기준 위의 재정의). 저장·초기화는 admin. resetFields 는 서버 필드명(snake_case). */
  clusterSettings: (clusterId: string) => api.get<import('@/types').NicClusterSettingsOut>(`/nic-watch/clusters/${clusterId}/settings`),
  updateClusterSettings: (clusterId: string, body: Partial<import('@/types').NicWatchSettings> & { resetFields?: string[] }) =>
    api.put<import('@/types').NicClusterSettingsOut>(`/nic-watch/clusters/${clusterId}/settings`, body),
  clearClusterSettings: (clusterId: string) => api.delete<import('@/types').NicClusterSettingsOut>(`/nic-watch/clusters/${clusterId}/settings`),
  observed: (clusterId: string) => api.get<import('@/types').NicObserved>(`/nic-watch/clusters/${clusterId}/observed`),
  overrides: () => api.get<import('@/types').NicOverrideSummary[]>('/nic-watch/overrides'),
  /** K8S MANAGER ▸ NIC 탭 — `day`(YYYY-MM-DD) 없으면 실시간. */
  inventory: (clusterId: string) =>
    api.get<import('@/types').NicInventory>(`/nic-watch/clusters/${clusterId}/inventory`),
};

/** 공통 서비스(/common-services) — 인스턴스 등록·K8S 에서 가져오기·수집(SSE)·설정·변경·실행 이력·감시 설정. */
export const commonServicesApi = {
  catalog: () => api.get<{ services: import('@/types').CommonServiceDef[]; hostKinds: string[] }>('/common-services/catalog'),
  status: () => api.get<import('@/types').CommonServiceStatusMap>('/common-services/status'),
  instances: (serviceType?: string) =>
    api.get<{ items: import('@/types').CommonServiceInstance[] }>('/common-services/instances',
      { params: serviceType ? { service_type: serviceType } : {} }),
  create: (body: import('@/types').CommonServiceInstanceInput) =>
    api.post<import('@/types').CommonServiceInstance>('/common-services/instances', body),
  update: (id: string, body: import('@/types').CommonServiceInstanceInput) =>
    api.put<import('@/types').CommonServiceInstance>(`/common-services/instances/${id}`, body),
  remove: (id: string) => api.delete<{ deleted: boolean }>(`/common-services/instances/${id}`),
  discover: (body: { clusterId: string; namespace?: string | null; serviceType?: string | null }) =>
    api.post<{ items: import('@/types').CommonServiceCandidate[] }>('/common-services/discover', body),
  config: (id: string) => api.get<import('@/types').CommonServiceConfig>(`/common-services/instances/${id}/config`),
  changes: (id: string) => api.get<{ items: import('@/types').CommonServiceChange[] }>(`/common-services/instances/${id}/changes`),
  runs: (id: string) => api.get<{ items: import('@/types').CommonServiceRun[] }>(`/common-services/instances/${id}/runs`),
  run: (id: string, runId: string) => api.get<import('@/types').CommonServiceRun>(`/common-services/instances/${id}/runs/${runId}`),
  /** 지금 수집(collect) / 접속 테스트(test, 저장 없음) — SSE 실시간 로그. */
  runStreamUrl: (id: string, kind: 'collect' | 'test') => `/api/v1/common-services/instances/${id}/run/stream?kind=${kind}`,
  watchSettings: () => api.get<import('@/types').CommonServiceWatchSettings>('/common-services/watch-settings'),
  updateWatchSettings: (body: Partial<import('@/types').CommonServiceWatchSettings>) =>
    api.put<import('@/types').CommonServiceWatchSettings>('/common-services/watch-settings', body),
};

export const serviceConfigApi = {
  services: () => api.get<{ items: import('@/types').ServiceConfigServiceDef[] }>('/service-config/services'),
  /** 서비스별 수준·사유(레일 상태 점). 아래 status 는 한 서비스 전체. */
  statusAll: (clusterId: string) =>
    api.get<import('@/types').ServiceConfigStatusAll>(`/service-config/clusters/${clusterId}/status`),
  status: (clusterId: string, service: string) =>
    api.get<import('@/types').ServiceConfigStatus>(`/service-config/clusters/${clusterId}/${service}/status`),
  /** 서비스별 대표 버전·가짓수·버전 차이 수준(레일 사유). */
  componentVersionsAll: (clusterId: string) =>
    api.get<import('@/types').ServiceComponentVersionsAll>(`/service-config/clusters/${clusterId}/component-versions`),
  /** 한 서비스의 구성 요소 버전(노드별) + 버전 차이 경고 — 수집 스냅샷에서 파생, 노드에는 아무것도 안 한다. */
  componentVersions: (clusterId: string, service: string) =>
    api.get<import('@/types').ServiceComponentVersions>(`/service-config/clusters/${clusterId}/${service}/component-versions`),
  /** 컨트롤 플레인 정적 파드 플래그를 노드별로 수집(K8S API, 노드는 그대로). */
  collectStaticPods: (clusterId: string) =>
    api.post<{ changed: number; components: { component: string; node: string; version: string | null; changed: boolean }[]; errors: string[] }>(
      `/service-config/clusters/${clusterId}/collect-static-pods`),
  view: (clusterId: string, service: string, version?: number | string, groupId?: string) =>
    api.get<import('@/types').ServiceConfigView>(`/service-config/clusters/${clusterId}/${service}`,
      { params: { ...(version ? { version } : {}), ...(groupId ? { group_id: groupId } : {}) } }),
  importCurrent: (clusterId: string, service: string) =>
    api.post<import('@/types').ServiceConfigImportResult>(`/service-config/clusters/${clusterId}/${service}/import`),
  /** 편집 중 초안 → 의존 규칙 결과(저장 안 함, 읽기 권한). */
  // 설정 값은 [{key, value}] 목록으로 보낸다 — 요청 인터셉터가 객체 키를 snake_case 로 바꿔 `SystemdCgroup` 같은 키가 망가지므로.
  evaluate: (clusterId: string, service: string, groupId: string | null, values: Record<string, string | null>) =>
    api.post<import('@/types').ServiceConfigEvaluation>('/service-config/evaluate',
      { clusterId, service, groupId, values: toEntries(values) }),
  saveVersion: (clusterId: string, service: string,
    body: { baseVersionNo: number; groupId: string | null; values: Record<string, string | null>; note?: string;
      /** CONTAINERD certs.d — 주면 이 범위 파일 전체(그룹은 재정의 레지스트리만), 없으면 직전 버전 파일을 이어받는다. */
      files?: { path: string; content: string }[] | null }) =>
    api.post<import('@/types').ServiceConfigSaveResult>(`/service-config/clusters/${clusterId}/${service}/versions`,
      { ...body, values: toEntries(body.values) }),
  compare: (clusterId: string, service: string, a: number, b: number, groupId: string | null) =>
    api.get<import('@/types').ServiceConfigCompare>(`/service-config/clusters/${clusterId}/${service}/versions/compare`,
      { params: { a, b, ...(groupId ? { group_id: groupId } : {}) } }),
  revert: (clusterId: string, service: string, versionNo: number, groupId: string | null) =>
    api.post<import('@/types').ServiceConfigSaveResult>(
      `/service-config/clusters/${clusterId}/${service}/versions/${versionNo}/revert`, undefined,
      { params: groupId ? { group_id: groupId } : {} }),
  createGroup: (clusterId: string, service: string, body: { name: string; nodePattern: string; description?: string | null }) =>
    api.post(`/service-config/clusters/${clusterId}/${service}/groups`, body),
  updateGroup: (clusterId: string, service: string, groupId: string,
    body: { name: string; nodePattern: string; description?: string | null }) =>
    api.put(`/service-config/clusters/${clusterId}/${service}/groups/${groupId}`, body),
  deleteGroup: (clusterId: string, service: string, groupId: string) =>
    api.delete(`/service-config/clusters/${clusterId}/${service}/groups/${groupId}`),
  applyPlan: (clusterId: string, service: string, version: number | null, groupId: string | null) =>
    api.get<import('@/types').ServiceConfigApplyPlan>(`/service-config/clusters/${clusterId}/${service}/apply/plan`,
      { params: { ...(version ? { version } : {}), ...(groupId ? { group_id: groupId } : {}) } }),
  /** 적용 SSE — `postSse` 로 부른다(본문은 snake_case 그대로, 결과는 camelizeKeys). */
  applyStreamUrl: (clusterId: string, service: string) => `/api/v1/service-config/clusters/${clusterId}/${service}/apply/stream`,
  /** 재시작만 SSE(노드 탭 롤링 재시작·선택 노드 재시작) — CONTAINERD·KUBELET·CILIUM. */
  restartStreamUrl: (clusterId: string, service: string) => `/api/v1/service-config/clusters/${clusterId}/${service}/restart/stream`,
  /** 노드 탭 — 노드별 적용 버전·설정 대기(재시작 필요)·드리프트. */
  nodes: (clusterId: string, service: string) =>
    api.get<import('@/types').ServiceConfigNodes>(`/service-config/clusters/${clusterId}/${service}/nodes`),
  /** 수집 이력 — 날짜별(화면 시간대). */
  history: (clusterId: string, service: string, groupId: string | null, tzOffsetMin: number) =>
    api.get<import('@/types').ServiceConfigHistory>(`/service-config/clusters/${clusterId}/${service}/history`,
      { params: { tz_offset_min: tzOffsetMin, ...(groupId ? { group_id: groupId } : {}) } }),
  historyDiff: (clusterId: string, service: string, day: string, groupId: string | null, tzOffsetMin: number) =>
    api.get<import('@/types').ServiceConfigHistoryDiff>(`/service-config/clusters/${clusterId}/${service}/history/diff`,
      { params: { day, tz_offset_min: tzOffsetMin, ...(groupId ? { group_id: groupId } : {}) } }),
  historyRestore: (clusterId: string, service: string, day: string, groupId: string | null, tzOffsetMin: number) =>
    api.post<import('@/types').ServiceConfigSaveResult>(`/service-config/clusters/${clusterId}/${service}/history/restore`,
      { day, groupId, tzOffsetMin }),
  applyRuns: (clusterId: string, service: string) =>
    api.get<{ items: import('@/types').ServiceConfigApplyRun[] }>(`/service-config/clusters/${clusterId}/${service}/apply-runs`),
  applyRun: (clusterId: string, service: string, runId: string) =>
    api.get<import('@/types').ServiceConfigApplyRun>(`/service-config/clusters/${clusterId}/${service}/apply-runs/${runId}`),
  stopApplyRun: (clusterId: string, service: string, runId: string) =>
    api.post(`/service-config/clusters/${clusterId}/${service}/apply-runs/${runId}/stop`),
  settings: () => api.get<import('@/types').ServiceConfigApplySettings>('/service-config/settings'),
  updateSettings: (body: Partial<import('@/types').ServiceConfigApplySettings>) =>
    api.put<import('@/types').ServiceConfigApplySettings>('/service-config/settings', body),
  /** 변경 감지·알람 설정(주기 수집·변경/드리프트 알람). */
  watchSettings: () => api.get<import('@/types').ServiceConfigWatchSettings>('/service-config/watch-settings'),
  updateWatchSettings: (body: Partial<import('@/types').ServiceConfigWatchSettings>) =>
    api.put<import('@/types').ServiceConfigWatchSettings>('/service-config/watch-settings', body),
  /** 항목 카탈로그(끈 항목 포함) — 컴포넌트 버전 규칙·값 위치. 수정·추가는 admin. */
  catalog: (service: string) =>
    api.get<{ items: import('@/types').ServiceConfigCatalogItem[] }>(`/service-config/catalog/${service}`),
  updateCatalogItem: (itemId: string, body: import('@/types').ServiceConfigCatalogUpdate) =>
    api.put<import('@/types').ServiceConfigCatalogItem>(`/service-config/catalog/items/${itemId}`, body),
  createCatalogItem: (service: string, body: import('@/types').ServiceConfigCatalogCreate) =>
    api.post<import('@/types').ServiceConfigCatalogItem>(`/service-config/catalog/${service}`, body),
};

// ── 노드 OS 파라미터 감시 — 노드 에이전트(DaemonSet) 보고 기반. 규칙·상태·변경 이력·설치 매니페스트(JWT) ──
// 노드 허브 — K8s 허브 ▸ 리소스 ▸ 노드. 노드 집계(K8S·에이전트·알람·DC 위치) + 유지보수 창.
// DevOps Manager 홈 — 여러 클러스터 집계(읽기 전용) + 차트 정의(AppSetting, admin 저장).
export const managerApi = {
  overview: () => api.get<import('@/types').ManagerOverview>('/manager/overview'),
  charts: (range: string, clusterId?: string) =>
    api.get<import('@/types').ManagerCharts>('/manager/charts', { params: clusterId ? { range, cluster_id: clusterId } : { range } }),
  settings: () => api.get<import('@/types').ManagerChartSettings>('/manager/settings'),
  /** 범위별 — 넘긴 목록만 바뀐다(charts=클러스터·appCharts=앱 서비스·osCharts=노드 OS). */
  saveSettings: (body: Partial<Record<'charts' | 'appCharts' | 'osCharts', import('@/types').ManagerChartDef[]>>) =>
    api.put<import('@/types').ManagerChartSettings>('/manager/settings', body),
  /** Grafana 공유 패널 연동(admin) — 토큰은 응답에 없다(hasToken 만). token: undefined = 그대로, '' = 지움. */
  grafanaSettings: () => api.get<import('@/types').ManagerGrafanaSettings>('/manager/grafana/settings'),
  saveGrafanaSettings: (body: { hosts: string[]; token?: string; verifyTls: boolean }) =>
    api.put<import('@/types').ManagerGrafanaSettings>('/manager/grafana/settings', body),
  inspectGrafana: (url: string) => api.post<import('@/types').ManagerGrafanaInspect>('/manager/grafana/inspect', { url }),
  // 앱 서비스
  apps: (clusterId?: string) =>
    api.get<{ items: import('@/types').ManagerApp[] }>('/manager/apps', { params: clusterId ? { cluster_id: clusterId } : {} }),
  app: (id: string) => api.get<import('@/types').ManagerAppDetail>(`/manager/apps/${id}`),
  appCharts: (id: string, range: string) => api.get<import('@/types').ManagerCharts>(`/manager/apps/${id}/charts`, { params: { range } }),
  namespaces: (clusterId: string) => api.get<{ items: string[] }>(`/manager/clusters/${clusterId}/namespaces`),
  candidates: (clusterId: string, namespace: string, selector: string | null) =>
    api.get<import('@/types').ManagerAppCandidates>(`/manager/clusters/${clusterId}/app-candidates`,
      { params: { namespace, ...(selector ? { selector } : {}) } }),
  createApp: (body: import('@/types').ManagerAppInput) => api.post<import('@/types').ManagerApp>('/manager/apps', body),
  updateApp: (id: string, body: import('@/types').ManagerAppInput) => api.put<import('@/types').ManagerApp>(`/manager/apps/${id}`, body),
  deleteApp: (id: string) => api.delete(`/manager/apps/${id}`),
  /** 재시작·스케일 SSE — `postSse` 로 부른다(본문 snake_case, 결과는 camelizeKeys). */
  restartStreamUrl: (id: string) => `/api/v1/manager/apps/${id}/restart/stream`,
  scaleStreamUrl: (id: string) => `/api/v1/manager/apps/${id}/scale/stream`,
  // 노드 OS 서비스
  os: (clusterId: string) => api.get<import('@/types').ManagerOsDetail>(`/manager/clusters/${clusterId}/os`),
  saveOs: (clusterId: string, body: Partial<import('@/types').ManagerOsSettings>) =>
    api.put<import('@/types').ManagerOsSettings>(`/manager/clusters/${clusterId}/os`, body),
  osCharts: (clusterId: string, range: string) =>
    api.get<import('@/types').ManagerCharts>(`/manager/clusters/${clusterId}/os/charts`, { params: { range } }),  // DevOps 관리 서비스
  devops: () => api.get<import('@/types').ManagerDevopsList>('/manager/devops'),
  devopsDetail: (kind: string, id: string) => api.get<import('@/types').ManagerDevopsDetail>(`/manager/devops/${kind}/${id}`),
  createDevops: (kind: string, body: import('@/types').ManagerDevopsInput) =>
    api.post<{ id: string; kind: string }>(`/manager/devops/${kind}`, body),
  updateDevops: (kind: string, id: string, body: import('@/types').ManagerDevopsInput) =>
    api.put<{ id: string; kind: string }>(`/manager/devops/${kind}/${id}`, body),
  deleteDevops: (kind: string, id: string) => api.delete(`/manager/devops/${kind}/${id}`),
  saveDevopsSettings: (body: { quota_warn: number; quota_crit: number }) =>
    api.put<import('@/types').ManagerDevopsSettings>('/manager/devops/settings', body),
  /** 지금 수집 SSE — `postSse` 로 부른다. */
  devopsCollectStreamUrl: (kind: string, id: string) => `/api/v1/manager/devops/${kind}/${id}/collect/stream`,
};

export const nodeHubApi = {
  overview: (clusterId: string, refresh = false) =>
    api.get<import('@/types').NodeHubOverview>(`/clusters/${clusterId}/node-overview`, { params: refresh ? { refresh: true } : {} }),
  maintenance: (clusterId: string) =>
    api.get<import('@/types').MaintenanceList>(`/clusters/${clusterId}/maintenance`),
  startMaintenance: (clusterId: string, body: import('@/types').MaintenanceCreateInput) =>
    api.post<import('@/types').MaintenanceWindow>(`/clusters/${clusterId}/maintenance`, body),
  endMaintenance: (clusterId: string, windowId: string) =>
    api.post<import('@/types').MaintenanceWindow>(`/clusters/${clusterId}/maintenance/${windowId}/end`),
};

export const nodeParamWatchApi = {
  rules: (clusterId?: string) =>
    api.get<import('@/types').NodeParamRuleList>('/node-params/rules', { params: clusterId ? { cluster_id: clusterId } : {} }),
  createRule: (body: import('@/types').NodeParamRuleInput) =>
    api.post<import('@/types').NodeParamRule>('/node-params/rules', body),
  updateRule: (id: string, body: import('@/types').NodeParamRuleInput) =>
    api.put<import('@/types').NodeParamRule>(`/node-params/rules/${id}`, body),
  deleteRule: (id: string) => api.delete(`/node-params/rules/${id}`),
  nodes: (clusterId: string) =>
    api.get<import('@/types').NodeParamClusterState>(`/node-params/clusters/${clusterId}/nodes`),
  changes: (clusterId: string, params: { node?: string; param?: string; limit?: number } = {}) =>
    api.get<{ items: import('@/types').NodeParamChange[] }>(`/node-params/clusters/${clusterId}/changes`, { params }),
  deleteAgent: (clusterId: string, agentId: string) =>
    api.delete(`/node-params/clusters/${clusterId}/agents/${agentId}`),
  manifest: (clusterId: string) =>
    api.get<import('@/types').NodeParamManifest>(`/node-params/clusters/${clusterId}/manifest`),
  settings: () => api.get<import('@/types').NodeParamSettings>('/node-params/settings'),
  updateSettings: (body: Partial<Omit<import('@/types').NodeParamSettings, 'tokenConfigured'>>) =>
    api.put<import('@/types').NodeParamSettings>('/node-params/settings', body),
};

// ── Cilium 데이터패스 — Rust 노드 에이전트(pep-bpf-agent) 보고 기반. 맵 사용률·프로그램·지금 수집(SSE)·설정(JWT) ──
export const ciliumDatapathApi = {
  view: (clusterId: string) => api.get<import('@/types').CiliumDatapathView>(`/cilium-datapath/clusters/${clusterId}`),
  runs: (clusterId: string, limit = 20) =>
    api.get<{ items: import('@/types').CiliumDatapathRun[] }>(`/cilium-datapath/clusters/${clusterId}/runs`, { params: { limit } }),
  /** SSE 엔드포인트 경로 — `streamLogged` 로 호출(본문은 camelCase → snake_case 자동 변환). */
  collectStreamUrl: (clusterId: string) => `/api/v1/cilium-datapath/clusters/${clusterId}/collect`,
  setBaseline: (clusterId: string, agentId: string) =>
    api.post<{ ok: boolean; node: string; baselineAt: string }>(`/cilium-datapath/clusters/${clusterId}/agents/${agentId}/baseline`),
  deleteAgent: (clusterId: string, agentId: string) =>
    api.delete(`/cilium-datapath/clusters/${clusterId}/agents/${agentId}`),
  manifest: (clusterId: string) =>
    api.get<import('@/types').CiliumDatapathManifest>(`/cilium-datapath/clusters/${clusterId}/manifest`),
  settings: () => api.get<import('@/types').CiliumDatapathSettings>('/cilium-datapath/settings'),
  updateSettings: (body: Partial<Omit<import('@/types').CiliumDatapathSettings, 'tokenConfigured'>>) =>
    api.put<import('@/types').CiliumDatapathSettings>('/cilium-datapath/settings', body),
};

// ── 노드 인스펙터 — K8S 허브 ▸ 점검 ▸ 노드 인스펙터. 실행은 SSE(`streamLogged`) ──────────────
// ── 클러스터 라이프사이클(Day 0~3) 개요 ─────────────────────────────────────────────────────
export const inspectorApi = {
  meta: () => api.get<import('@/types').InspectorMeta>('/inspector/meta'),
  items: () => api.get<{ items: import('@/types').InspectorItem[]; groups: import('@/types').InspectorGroup[] }>('/inspector/items'),
  createItem: (body: import('@/types').InspectorItemInput) => api.post<{ item: import('@/types').InspectorItem }>('/inspector/items', body),
  updateItem: (key: string, body: import('@/types').InspectorItemInput) =>
    api.put<{ item: import('@/types').InspectorItem }>(`/inspector/items/${encodeURIComponent(key)}`, body),
  deleteItem: (key: string) => api.delete<{ ok: boolean }>(`/inspector/items/${encodeURIComponent(key)}`),
  validateItems: (items: import('@/types').InspectorItemInput[]) =>
    api.post<{ items: { index: number; key: string | null; exists: boolean; errors: string[] }[] }>('/inspector/items/validate', { items }),
  importItems: (items: import('@/types').InspectorItemInput[], overwrite: boolean) =>
    api.post<{ created: number; updated: number }>('/inspector/items/import', { items, overwrite }),
  createGroup: (body: { name: string; hint: string; itemKeys?: string[] }) =>
    api.post<{ group: import('@/types').InspectorGroup }>('/inspector/groups', body),
  updateGroup: (key: string, body: { name: string; hint: string; itemKeys?: string[] }) =>
    api.put<{ group: import('@/types').InspectorGroup }>(`/inspector/groups/${encodeURIComponent(key)}`, body),
  deleteGroup: (key: string) => api.delete<{ ok: boolean }>(`/inspector/groups/${encodeURIComponent(key)}`),
  executors: () => api.get<{ executors: import('@/types').InspectorExecutorInfo[] }>('/inspector/executors'),
  saveExecutors: (body: Partial<Record<import('@/types').InspectorExecutor, Record<string, string | number | boolean>>>) =>
    api.put<{ executors: import('@/types').InspectorExecutorInfo[] }>('/inspector/executors', body),
  cluster: (clusterId: string) => api.get<import('@/types').InspectorClusterDetail>(`/inspector/clusters/${clusterId}`),
  runs: (clusterId: string, limit = 30) =>
    api.get<{ items: import('@/types').InspectorRun[] }>(`/inspector/clusters/${clusterId}/runs`, { params: { limit } }),
  /** 실행 SSE — `streamLogged` 로 호출(log·step·item·result). */
  runStreamUrl: (clusterId: string) => `/api/v1/inspector/clusters/${clusterId}/runs`,
  test: (clusterId: string, body: { item: import('@/types').InspectorItemInput; ssh?: import('@/types').InspectorSshAuth | null }) =>
    api.post<{ result: import('@/types').InspectorTestResult }>(`/inspector/clusters/${clusterId}/test`, body),
  advance: (clusterId: string, body: { ackWarns: boolean; note?: string | null }) =>
    api.post<{ state: import('@/types').LifecycleState }>(`/inspector/clusters/${clusterId}/advance`, body),
};

export const nodeInspectorApi = {
  checks: (clusterId: string) =>
    api.get<{ items: import('@/types').NodeInspectCheck[] }>(`/node-inspector/clusters/${clusterId}/checks`),
  runs: (clusterId: string, limit = 30) =>
    api.get<{ items: import('@/types').NodeInspectRun[] }>(`/node-inspector/clusters/${clusterId}/runs`, { params: { limit } }),
  latest: (clusterId: string) =>
    api.get<{ run: import('@/types').NodeInspectRun | null }>(`/node-inspector/clusters/${clusterId}/runs/latest`),
  run: (clusterId: string, runId: string) =>
    api.get<{ run: import('@/types').NodeInspectRun }>(`/node-inspector/clusters/${clusterId}/runs/${runId}`),
  /** SSE 엔드포인트 경로 — `streamLogged` 로 호출(본문 camelCase → snake_case 자동 변환). */
  runStreamUrl: (clusterId: string) => `/api/v1/node-inspector/clusters/${clusterId}/runs/stream`,
  reevaluate: (clusterId: string, runId: string) =>
    api.post<{ run: import('@/types').NodeInspectRun }>(`/node-inspector/clusters/${clusterId}/runs/${runId}/re-evaluate`),
  ack: (clusterId: string, runId: string, note?: string) =>
    api.post<{ run: import('@/types').NodeInspectRun }>(`/node-inspector/clusters/${clusterId}/runs/${runId}/ack`, { note: note || null }),
  report: (clusterId: string, runId: string, format: 'txt' | 'json') =>
    api.get<Blob>(`/node-inspector/clusters/${clusterId}/runs/${runId}/report.${format}`, { responseType: 'blob' }),
  // ── 검사 관리 — 공통(clusterId 없음) = admin, 클러스터 재정의·전용 = 그 클러스터 operate ──
  createCheck: (body: import('@/types').NodeInspectCheckInput, clusterId?: string | null) =>
    api.post<{ check: import('@/types').NodeInspectCheck }>(
      clusterId ? `/node-inspector/clusters/${clusterId}/checks` : '/node-inspector/checks', body),
  updateCheck: (checkId: string, body: import('@/types').NodeInspectCheckInput, clusterId?: string | null) =>
    api.put<{ check: import('@/types').NodeInspectCheck }>(
      clusterId ? `/node-inspector/clusters/${clusterId}/checks/${encodeURIComponent(checkId)}`
        : `/node-inspector/checks/${encodeURIComponent(checkId)}`, body),
  deleteCheck: (checkId: string, clusterId?: string | null) =>
    api.delete<{ deleted: number; kind: 'override' | 'custom' }>(
      clusterId ? `/node-inspector/clusters/${clusterId}/checks/${encodeURIComponent(checkId)}`
        : `/node-inspector/checks/${encodeURIComponent(checkId)}`),
  resetCheck: (checkId: string) =>
    api.post<{ check: import('@/types').NodeInspectCheck }>(`/node-inspector/checks/${encodeURIComponent(checkId)}/reset`),
  validateCheck: (body: import('@/types').NodeInspectCheckInput) =>
    api.post<{ errors: Record<string, string>; commandReasons: string[] }>('/node-inspector/checks/validate', body),
  /** 검사 1개 시험 실행 SSE — `streamLogged` 로 호출(저장 안 함). */
  checkTestStreamUrl: (clusterId: string, checkId: string) =>
    `/api/v1/node-inspector/clusters/${clusterId}/checks/${encodeURIComponent(checkId)}/test`,
  // ── 게이트·노드 추가 전 마법사 ──
  gate: (clusterId: string, mode: import('@/types').InspectMode, runId?: string | null) =>
    api.get<import('@/types').NodeInspectGate>(`/node-inspector/clusters/${clusterId}/gate`,
      { params: { mode, run_id: runId || undefined } }),
  /** 1단계 확인 SSE(이름 해석·포트 응답) — `streamLogged` 로 호출. */
  prejoinResolveStreamUrl: (clusterId: string) => `/api/v1/node-inspector/clusters/${clusterId}/prejoin/resolve`,
  /** 3단계 검사 SSE — `streamLogged` 로 호출(접속 정보 저장 안 함). */
  prejoinStreamUrl: (clusterId: string) => `/api/v1/node-inspector/clusters/${clusterId}/prejoin/stream`,
  prejoinGroups: (clusterId: string, hosts: string[]) =>
    api.get<{ items: import('@/types').PrejoinGroupMatch[] }>(`/node-inspector/clusters/${clusterId}/prejoin/groups`,
      { params: { hosts: hosts.join(',') } }),
  prejoinComplete: (clusterId: string, runId: string, groupIds: string[]) =>
    api.post<{ run: import('@/types').NodeInspectRun; gate: import('@/types').NodeInspectGate }>(
      `/node-inspector/clusters/${clusterId}/runs/${runId}/prejoin/complete`, { groupIds }),
};

// ── 외부 서비스 — 조회는 비인증 공개 API(저장 스냅샷), 수집(SSE)·설정은 JWT ──────────────────
export const externalServicesApi = {
  clusters: () => api.get<{ clusters: { id: string; name: string }[]; accessMode?: string; linkExpiresAt?: string | null }>(
    '/public/external-services/clusters', { params: { t: shareToken() } }),
  view: (clusterId: string) => api.get<import('@/types').ExternalServicesView>(`/public/external-services/${clusterId}`, {
    params: { t: shareToken() },
  }),
  changes: (clusterId: string, days: number) =>
    api.get<import('@/types').ExternalServiceChanges>(`/public/external-services/${clusterId}/changes`, {
      params: { days, t: shareToken() },
    }),
  /** SSE 엔드포인트 경로 — `postSse` 로 호출(본문은 snake_case). */
  collectStreamUrl: (clusterId: string) => `/api/v1/external-services/${clusterId}/collect/stream`,
  settings: () => api.get<import('@/types').ExternalServicesSettings>('/external-services/settings'),
  putSettings: (body: Partial<import('@/types').ExternalServicesSettings>) =>
    api.put<import('@/types').ExternalServicesSettings>('/external-services/settings', body),
};

// ── 공개 화면 공유 링크(만료 기한이 있는 접근 토큰) — admin ─────────────────────────────
export const publicShareApi = {
  list: (includeInactive = false) =>
    api.get<{ links: import('@/types').PublicShareLink[] }>('/public-share-links', { params: { include_inactive: includeInactive } }),
  create: (body: { label: string; page: import('@/types').PublicSharePage; expiresDays: number; clusterIds?: string[] }) =>
    api.post<import('@/types').PublicShareLink>('/public-share-links', body),
  revoke: (id: string) => api.delete<import('@/types').PublicShareLink>(`/public-share-links/${id}`),
};

// ── K8S 자원 효율화 (히스토리/추천/정책/실행) ─────────────────────────────────
export const k8sEfficiencyApi = {
  schedule: () => api.get<import('@/types').EffSchedule>('/k8s/efficiency/schedule'),
  putSchedule: (body: { enabled: boolean; defaultCron: string; clusters?: Record<string, { enabled: boolean; cron: string | null }> }) =>
    api.put<import('@/types').EffSchedule>('/k8s/efficiency/schedule', body),
  policyDefaults: () => api.get<import('@/types').EffPolicyDefaults>('/k8s/efficiency/policy-defaults'),
  putPolicyDefaults: (body: Partial<import('@/types').EffPolicyDefaults>) =>
    api.put<import('@/types').EffPolicyDefaults>('/k8s/efficiency/policy-defaults', body),
  run: (runId: string) => api.get<import('@/types').EffRun>(`/k8s/efficiency/runs/${runId}`, { timeout: 15_000 }),
  rollback: (runId: string) => api.post<{ runId: string; taskId: string | null }>(`/k8s/efficiency/runs/${runId}/rollback`),
  runs: (clusterId: string, runType?: string, limit = 30) =>
    api.get<{ count: number; items: import('@/types').EffRun[] }>(`/k8s/${clusterId}/efficiency/runs`,
      { params: { limit, ...(runType ? { run_type: runType } : {}) } }),
  collect: (clusterId: string) => api.post<{ runId: string; taskId: string | null }>(`/k8s/${clusterId}/efficiency/collect`),
  nsSeries: (clusterId: string, namespace: string, range: string) =>
    api.get<import('@/types').EffNsSeries>(`/k8s/${clusterId}/efficiency/history/namespaces`, { params: { namespace, range } }),
  ranking: (clusterId: string, range: string, metric: 'cpu' | 'mem', top = 10) =>
    api.get<import('@/types').EffRanking>(`/k8s/${clusterId}/efficiency/history/ranking`, { params: { range, metric, top } }),
  summary: (clusterId: string) =>
    api.get<{ count: number; items: import('@/types').EffNsSummaryItem[] }>(`/k8s/${clusterId}/efficiency/history/summary`),
  quotas: (clusterId: string) =>
    api.get<{ count: number; items: import('@/types').EffQuotaItem[] }>(`/k8s/${clusterId}/efficiency/quotas`, { timeout: 60_000 }),
  recommendations: (clusterId: string, status = 'open', namespace?: string) =>
    api.get<import('@/types').EffRecommendationsResponse>(`/k8s/${clusterId}/efficiency/recommendations`,
      { params: { status, ...(namespace ? { namespace } : {}) } }),
  generate: (clusterId: string) => api.post<{ runId: string; taskId: string | null }>(`/k8s/${clusterId}/efficiency/recommendations/generate`),
  dismiss: (clusterId: string, recId: string) =>
    api.post<import('@/types').EffRecommendation>(`/k8s/${clusterId}/efficiency/recommendations/${recId}/dismiss`),
  apply: (clusterId: string, body: { recommendationIds: string[]; dryRun: boolean }) =>
    api.post<{ runId: string; taskId: string | null; targets: Record<string, unknown>[] }>(`/k8s/${clusterId}/efficiency/apply`, body),
  quotaAdjust: (clusterId: string, body: { namespace: string; cpuM?: number | null; memB?: number | null; dryRun: boolean }) =>
    api.post<{ runId: string; taskId: string | null }>(`/k8s/${clusterId}/efficiency/quota/adjust`, body),
  customScale: (clusterId: string, body: { namespace: string; targetIndex: number; value: number; dryRun: boolean }) =>
    api.post<{ runId: string; taskId: string | null }>(`/k8s/${clusterId}/efficiency/custom-targets/scale`, body),
  policies: (clusterId: string) =>
    api.get<{ count: number; items: import('@/types').EffNamespacePolicy[] }>(`/k8s/${clusterId}/efficiency/policies`),
  putPolicy: (clusterId: string, namespace: string, body: import('@/types').EffNamespacePolicyBody) =>
    api.put<import('@/types').EffNamespacePolicy>(`/k8s/${clusterId}/efficiency/policies/${encodeURIComponent(namespace)}`, body),
  deletePolicy: (clusterId: string, namespace: string) =>
    api.delete(`/k8s/${clusterId}/efficiency/policies/${encodeURIComponent(namespace)}`),
};

// ── Helm 릴리스 (목록·리비전·비교·롤백) ─────────────────────────────────────────────
export const k8sHelmApi = {
  releases: (clusterId: string, namespace?: string) =>
    api.get<import('@/types').HelmReleaseListResponse>(
      `/k8s/${clusterId}/helm/releases`,
      { params: namespace ? { namespace } : undefined, timeout: 60_000 },
    ),
  history: (clusterId: string, namespace: string, name: string) =>
    api.get<import('@/types').HelmReleaseListResponse>(`/k8s/${clusterId}/helm/releases/${namespace}/${name}/history`),
  values: (clusterId: string, namespace: string, name: string, revision?: number) =>
    api.get<{ name: string; namespace: string; revision: number; yaml: string }>(
      `/k8s/${clusterId}/helm/releases/${namespace}/${name}/values`,
      { params: revision ? { revision } : undefined },
    ),
  diff: (clusterId: string, namespace: string, name: string, from: number, to: number) =>
    api.get<import('@/types').HelmReleaseDiff>(`/k8s/${clusterId}/helm/releases/${namespace}/${name}/diff`, { params: { from, to } }),
  rollback: (clusterId: string, namespace: string, name: string, revision: number) =>
    api.post<import('@/types').HelmRollbackResult>(
      `/k8s/${clusterId}/helm/releases/${namespace}/${name}/rollback`, { revision }, { timeout: 150_000 },
    ),
};

export const k8sChangesApi = {
  list: (clusterId: string, p: { hours: number; namespace?: string[]; kind?: string[]; q?: string; events?: boolean }) =>
    api.get<import('@/types').K8sChangesResponse>(`/k8s/${clusterId}/changes`, {
      params: {
        hours: p.hours,
        namespace: p.namespace?.length ? p.namespace.join(',') : undefined,
        kind: p.kind?.length ? p.kind.join(',') : undefined,
        q: p.q || undefined,
        events: p.events || undefined,
      },
    }),
  forResource: (clusterId: string, kind: string, namespace: string, name: string) =>
    api.get<import('@/types').K8sResourceChangesResponse>(`/k8s/${clusterId}/changes/${kind}/${namespace || '-'}/${name}`),
  relations: (clusterId: string, kind: string, namespace: string, name: string) =>
    api.get<import('@/types').K8sRelationsResponse>(`/k8s/${clusterId}/resources/${kind}/${namespace || '-'}/${name}/relations`, { timeout: 60_000 }),
  compare: (clusterId: string, kind: string, namespace: string, name: string) =>
    api.get<import('@/types').K8sCompareResponse>(`/k8s/${clusterId}/resources/${kind}/${namespace || '-'}/${name}/compare`, { timeout: 90_000 }),
  collect: (clusterId: string) => api.post<{ queued: boolean }>(`/k8s/${clusterId}/changes/collect`),
  settings: () => api.get<import('@/types').K8sChangeSettings>('/k8s-changes/settings'),
  saveSettings: (body: Partial<Omit<import('@/types').K8sChangeSettings, 'availableKinds'>>) =>
    api.put<import('@/types').K8sChangeSettings>('/k8s-changes/settings', body),
};

// ── 스트리밍 URL 헬퍼 (인증 fetch / WebSocket 에서 사용) ──────────────────────
export const k8sStreamUrls = {
  /** 클러스터 이벤트 SSE — Authorization 헤더 fetch 로 소비. */
  events: (clusterId: string, namespace?: string) => {
    const qs = namespace ? `?namespace=${encodeURIComponent(namespace)}` : '';
    return `/api/v1/analyze/clusters/${clusterId}/events/stream${qs}`;
  },
  /** 파드 로그 SSE 스트림 — Authorization 헤더 fetch 로 소비. */
  logsStream: (
    clusterId: string, namespace: string, pod: string,
    opts: {
      container?: string; tailLines?: number; follow?: boolean; previous?: boolean; timestamps?: boolean;
      /** 이어 받기(D-187) — 마지막 수신 줄 이후만 다시 받는다. 서버 `since_seconds`. */
      sinceSeconds?: number;
    },
  ) => {
    const p = new URLSearchParams({
      tail_lines: String(opts.tailLines ?? 200),
      follow: String(opts.follow ?? true),
      previous: String(opts.previous ?? false),
      timestamps: String(opts.timestamps ?? true),
    });
    if (opts.container) p.set('container', opts.container);
    if (opts.sinceSeconds && opts.sinceSeconds > 0) p.set('since_seconds', String(Math.ceil(opts.sinceSeconds)));
    return `/api/v1/analyze/clusters/${clusterId}/namespaces/${namespace}/pods/${pod}/logs/stream?${p.toString()}`;
  },
  /** 파드 로그 전체 다운로드 (non-follow) — Authorization fetch → blob. */
  logsDownload: (clusterId: string, namespace: string, pod: string, container?: string, previous = false) => {
    const p = new URLSearchParams({ previous: String(previous) });
    if (container) p.set('container', container);
    return `/api/v1/analyze/clusters/${clusterId}/namespaces/${namespace}/pods/${pod}/logs/download?${p.toString()}`;
  },
  /** Pod exec WebSocket — 토큰은 query param 으로 전달(WS 는 헤더 불가). */
  exec: (clusterId: string, namespace: string, pod: string, container: string | undefined, token: string | null, command = '/bin/sh') => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const p = new URLSearchParams({ namespace, pod, command });
    if (container) p.set('container', container);
    if (token) p.set('token', token);
    return `${proto}://${window.location.host}/api/v1/k8s/${clusterId}/exec?${p.toString()}`;
  },
  /** k9s TUI SSH WebSocket — 토큰만 query param, SSH 자격증명은 init 프레임으로 전달. */
  k9s: (clusterId: string, token: string | null) => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const p = new URLSearchParams();
    if (token) p.set('token', token);
    return `${proto}://${window.location.host}/api/v1/k8s/${clusterId}/k9s?${p.toString()}`;
  },
  /**
   * 개별 노드 SSH 터미널 WebSocket — k9s 와 동일하게 토큰만 query param 이고 SSH
   * 자격증명은 init 프레임으로 전달한다. `clusterId` 는 감사 로그 맥락용(선택).
   */
  nodeSsh: (token: string | null, clusterId?: string) => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const p = new URLSearchParams();
    if (token) p.set('token', token);
    if (clusterId) p.set('cluster_id', clusterId);
    return `${proto}://${window.location.host}/api/v1/node-ssh/session?${p.toString()}`;
  },
};

// ── 개별 노드 SSH 터미널 — 접속 전 연결/자격증명 사전 검증 ────────────────────
export interface NodeSshTestResult {
  host: string;
  status: 'ok' | 'error' | 'timeout' | 'auth_error' | 'connect_error';
  durationMs: number;
  error?: string | null;
}

export const nodeSshApi = {
  test: (body: {
    host: string; port: number; username: string;
    password?: string; privateKey?: string;
  }) => api.post<NodeSshTestResult>('/node-ssh/test', body, { timeout: 30_000 }),
};

// ── 일일점검 리뷰: 리소스 수 추세 체크리스트 ──────────────────────────────────
export const metricTrendApi = {
  get: (clusterId: string, date?: string) =>
    api.get<import('@/types').MetricTrendResponse>(`/metric-trend/${clusterId}`, { params: date ? { date } : undefined }),
  snapshot: (clusterId: string) =>
    api.post<{ ok: boolean; queued: boolean; taskId: string }>(
      `/metric-trend/${clusterId}/snapshot`, {}, { timeout: 30_000 }),
  check: (clusterId: string, itemKey: string, isChecked: boolean, date?: string, note?: string) =>
    api.put(`/metric-trend/${clusterId}/check`, { itemKey, isChecked, date, note }),
  editSnapshot: (snapshotId: string, counts: Record<string, number>) =>
    api.put(`/metric-trend/snapshots/${snapshotId}`, { counts }),
  listItems: (clusterId?: string) =>
    api.get<{ items: import('@/types').MetricChecklistItemT[] }>(`/metric-trend/items/all`, { params: clusterId ? { cluster_id: clusterId } : undefined }),
  createItem: (body: Partial<import('@/types').MetricChecklistItemT>) =>
    api.post<import('@/types').MetricChecklistItemT>(`/metric-trend/items`, body),
  updateItem: (id: string, body: Partial<import('@/types').MetricChecklistItemT>) =>
    api.put<import('@/types').MetricChecklistItemT>(`/metric-trend/items/${id}`, body),
  deleteItem: (id: string) => api.delete(`/metric-trend/items/${id}`),
  getSchedule: () =>
    api.get<{ enabled: boolean; cron: string; lastRunAt: string | null; nextRun: string | null }>(`/metric-trend/schedule`),
  setSchedule: (enabled: boolean, cron: string) =>
    api.put<{ enabled: boolean; cron: string; nextRun: string | null }>(`/metric-trend/schedule`, { enabled, cron }),
};

// ── Reactions API (이모지 공감 — ops_note / work_item_comment / work_guide 공통) ──
export const reactionsApi = {
  get: (targetType: string, targetId: string) =>
    api.get<import('@/types').ReactionSummary>('/reactions', {
      params: { target_type: targetType, target_id: targetId },
    }),
  toggle: (targetType: string, targetId: string, emoji: string) =>
    api.post<import('@/types').ReactionSummary>('/reactions/toggle', { targetType, targetId, emoji }),
};


// ── 홈/네비게이션 개인화 (기본 홈 탭, 즐겨찾기 경로) ─────────────────────────
export const homePrefsApi = {
  get: () => api.get<import('@/types').HomePrefs>('/me/home-prefs'),
  update: (data: import('@/types').HomePrefsUpdate) =>
    api.put<import('@/types').HomePrefs>('/me/home-prefs', data),
};

// ── NS 선택 기억 (마지막 선택 · 최근 선택 NS) ───────────────────────────────
export const nsPrefsApi = {
  get: () => api.get<import('@/types').NsPrefs>('/me/ns-prefs'),
  update: (data: { clusterId: string; selected: string[]; recentLimit?: number }) =>
    api.put<import('@/types').NsPrefs>('/me/ns-prefs', data),
};

// ── NS 마이그레이션 (개발 → 운영) — /ns-migration ─────────────────────────────
export const nsMigrationApi = {
  kinds: () => api.get<import('@/types').NsMigKindCatalog>('/ns-migration/kinds'),
  namespaces: (clusterId: string) =>
    api.get<{ data: string[]; error: string | null }>(`/ns-migration/clusters/${clusterId}/namespaces`),
  // 변환된 다중 문서 YAML 다운로드 — 소스 수집이라 큰 NS 는 오래 걸릴 수 있다.
  exportBundle: (spec: import('@/types').NsMigSpec) =>
    api.post('/ns-migration/export', spec, { responseType: 'blob', timeout: 5 * 60_000 }),
  // 큐잉 후 queued run 을 돌려준다 — 진행은 run(id) 폴링으로 본다.
  createRun: (spec: import('@/types').NsMigSpec & { mode: 'plan' | 'apply' }) =>
    api.post<import('@/types').NsMigRun>('/ns-migration/runs', spec),
  runs: (limit = 30) => api.get<{ data: import('@/types').NsMigRun[] }>('/ns-migration/runs', { params: { limit } }),
  run: (id: string) => api.get<import('@/types').NsMigRun>(`/ns-migration/runs/${id}`),
  profiles: () => api.get<{ data: import('@/types').NsMigProfile[] }>('/ns-migration/profiles'),
  createProfile: (body: import('@/types').NsMigSpec & { name: string }) =>
    api.post<import('@/types').NsMigProfile>('/ns-migration/profiles', body),
  updateProfile: (id: string, body: import('@/types').NsMigSpec & { name: string }) =>
    api.put<import('@/types').NsMigProfile>(`/ns-migration/profiles/${id}`, body),
  deleteProfile: (id: string) => api.delete(`/ns-migration/profiles/${id}`),
};

export default api;

// ── DC 인벤토리 (/dc-inventory) ───────────────────────────────────────────────────────
export const dcApi = {
  overview: () => api.get<import('@/types').DcOverview>('/dc/overview'),
  devices: (params: { q?: string; role?: string; status?: string; unracked?: boolean; limit?: number }, signal?: AbortSignal) =>
    api.get<{ items: import('@/types').DcDevice[]; total: number }>('/dc/devices', {
      params: {
        q: params.q || undefined,
        role: params.role || undefined,
        status: params.status || undefined,
        unracked: params.unracked ? 'true' : undefined,
        limit: params.limit ?? 1000,
      },
      signal,
    }),
  /** 빈 양식(시트별 헤더 + 설명 시트). */
  importTemplate: () => api.get<Blob>('/dc/import/template.xlsx', { responseType: 'blob' }),
  /** 현재 데이터를 일괄 등록 양식 그대로. */
  exportXlsx: () => api.get<Blob>('/dc/export.xlsx', { responseType: 'blob', timeout: SYNC_RUN_TIMEOUT }),
  /** 미리보기 — DB 를 바꾸지 않는다. 수천 행 첫 등록은 수십 초 걸릴 수 있다. */
  importPreview: (file: File, signal?: AbortSignal) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post<import('@/types').DcImportResult>('/dc/import/preview', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: SYNC_RUN_TIMEOUT,
      signal,
    });
  },
  /** 확정 SSE 경로 — `postSse(url, FormData{file, sha256})`. */
  importApplyStreamUrl: '/api/v1/dc/import/apply/stream',
  topology: () => api.get<import('@/types').DcTopology>('/dc/topology'),
  savePositions: (positions: { objectType: 'device' | 'rack'; objectId: string; x: number; y: number }[]) =>
    api.put<{ saved: number }>('/dc/topology/positions', { positions }),
  resetPositions: () => api.delete<{ removed: number }>('/dc/topology/positions'),
  /** 리소스 공통 쓰기 — `sites`·`halls`(구간)·`rack-rows`·`racks`·`devices`·`zone-clusters`·`links` 등. */
  list: <T = Record<string, unknown>>(resource: string, params?: Record<string, string | number | undefined>) =>
    api.get<{ items: T[]; total: number }>(`/dc/${resource}`, { params }),
  create: <T = Record<string, unknown>>(resource: string, body: Record<string, unknown>) =>
    api.post<T>(`/dc/${resource}`, body),
  update: <T = Record<string, unknown>>(resource: string, id: string, body: Record<string, unknown>) =>
    api.put<T>(`/dc/${resource}/${id}`, body),
  remove: (resource: string, id: string) => api.delete(`/dc/${resource}/${id}`),
  /** 서버 일괄 등록 양식(서버구성 · 서버환경 · 호스트명 · … · 하단 위치). */
  serverImportTemplate: () => api.get<Blob>('/dc/import/servers/template.xlsx', { responseType: 'blob' }),
  /** 서버 일괄 등록 미리보기 — 파일 또는 붙여넣은 표(2차원 배열, 첫 줄 헤더). DB 를 바꾸지 않는다. */
  serverImportPreview: (input: { file?: File; rows?: string[][] }) => {
    const fd = new FormData();
    if (input.file) fd.append('file', input.file);
    if (input.rows) fd.append('rows_json', JSON.stringify(input.rows));
    return api.post<import('@/types').DcServerImportResult>('/dc/import/servers/preview', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: SYNC_RUN_TIMEOUT,
    });
  },
  /** 서버 일괄 등록 확정 SSE 경로 — `postSse(url, FormData{file|rows_json, sha256})`. */
  serverImportApplyStreamUrl: '/api/v1/dc/import/servers/apply/stream',
  linkPreview: () => api.get<import('@/types').DcLinkPreview>('/dc/devices/link/preview'),
  /** 기존 데이터 연결 SSE 경로 — 본문 `{items: [{hostname, action, prefer}]}`. */
  linkApplyStreamUrl: '/api/v1/dc/devices/link/apply/stream',
};

// ── K8S LLM OPS — AI 진단·운영 점검 리포트(분석 전용) ───────────────────────────
/** 쿼리 파라미터는 인터셉터가 snake_case 로 바꾸지 않는다(본문만) — 키를 직접 바꾸고 빈 값은 뺀다. */
function snakeParams(p: Record<string, string | number | undefined>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(p)) {
    if (v !== undefined && v !== '') out[k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)] = v;
  }
  return out;
}

export const llmOpsApi = {
  overview: () => api.get<import('@/types').LlmOpsOverview>('/llm-ops/overview'),
  findings: (params: { clusterId?: string; state?: string; severity?: string }) =>
    api.get<{ items: import('@/types').LlmOpsFinding[] }>('/llm-ops/findings', { params: snakeParams(params) }),
  patchFinding: (id: string, body: { state?: import('@/types').LlmOpsFindingState; feedback?: 'up' | 'down' | 'none' }) =>
    api.patch<import('@/types').LlmOpsFinding>(`/llm-ops/findings/${id}`, body),
  sources: () => api.get<{ items: { key: import('@/types').LlmOpsSourceKey; label: string }[] }>('/llm-ops/sources'),
  /** SSE — `streamLogged` 로 호출. 결과 `{run, findings}`. */
  analyzeStreamUrl: (clusterId: string) => `/api/v1/llm-ops/analyze/${clusterId}/stream`,
  runs: (params: { clusterId?: string; kind?: string; limit?: number }) =>
    api.get<{ items: import('@/types').LlmOpsRun[] }>('/llm-ops/runs', { params: snakeParams(params) }),
  run: (id: string) => api.get<import('@/types').LlmOpsRun>(`/llm-ops/runs/${id}`),
  reports: (params: { clusterId?: string; scopeKey?: string; limit?: number }) =>
    api.get<{ items: import('@/types').LlmOpsReport[] }>('/llm-ops/reports', { params: snakeParams(params) }),
  report: (id: string) => api.get<import('@/types').LlmOpsReport>(`/llm-ops/reports/${id}`),
  reportMarkdown: (id: string) => api.get<Blob>(`/llm-ops/reports/${id}/markdown`, { responseType: 'blob' }),
  /** SSE — 본문 `{clusterId?, reportDate?, analyzeFirst?}`. 결과 `{run}`. */
  generateStreamUrl: '/api/v1/llm-ops/reports/generate/stream',
  settings: () => api.get<{ settings: import('@/types').LlmOpsSettings; defaults: import('@/types').LlmOpsSettings }>('/llm-ops/settings'),
  saveSettings: (body: Partial<import('@/types').LlmOpsSettings>) =>
    api.put<{ settings: import('@/types').LlmOpsSettings }>('/llm-ops/settings', body),
};

// ── LLM 위키 — 내부 MD 문서 소스·위키 페이지·변경 제안 ──────────────────────────
export const llmWikiApi = {
  sources: () => api.get<{ items: import('@/types').LlmWikiSource[] }>('/llm-wiki/sources'),
  createSource: (body: import('@/types').LlmWikiSourceInput) => api.post<import('@/types').LlmWikiSource>('/llm-wiki/sources', body),
  updateSource: (id: string, body: import('@/types').LlmWikiSourceInput) =>
    api.put<import('@/types').LlmWikiSource>(`/llm-wiki/sources/${id}`, body),
  deleteSource: (id: string) => api.delete(`/llm-wiki/sources/${id}`),
  previewConfluence: (config: import('@/types').LlmWikiSourceInput['config']) =>
    api.post<import('@/types').LlmWikiConfluencePreview>('/llm-wiki/sources/confluence/preview', { config }),
  syncStreamUrl: (id: string) => `/api/v1/llm-wiki/sources/${id}/sync/stream`,
  /** 업로드 SSE — 본문 FormData(file). */
  uploadStreamUrl: (id: string) => `/api/v1/llm-wiki/sources/${id}/upload/stream`,
  documents: (params: { sourceId?: string; q?: string }) =>
    api.get<{ items: import('@/types').LlmWikiDocument[] }>('/llm-wiki/documents', { params: snakeParams(params) }),
  document: (id: string) => api.get<import('@/types').LlmWikiDocumentDetail>(`/llm-wiki/documents/${id}`),
  chunks: (ids: string[]) => api.get<{ items: import('@/types').LlmWikiHit[] }>('/llm-wiki/chunks', { params: { ids: ids.join(',') } }),
  search: (q: string, k = 8) => api.get<{ items: import('@/types').LlmWikiHit[]; mode: 'vector' | 'keyword' }>('/llm-wiki/search', { params: { q, k } }),
  pages: () => api.get<{ items: import('@/types').LlmWikiPage[] }>('/llm-wiki/pages'),
  page: (id: string) => api.get<import('@/types').LlmWikiPage>(`/llm-wiki/pages/${id}`),
  createPage: (body: { title: string; topic?: string; bodyMd?: string }) => api.post<import('@/types').LlmWikiPage>('/llm-wiki/pages', body),
  deletePage: (id: string) => api.delete(`/llm-wiki/pages/${id}`),
  draftStreamUrl: (id: string) => `/api/v1/llm-wiki/pages/${id}/draft/stream`,
  proposals: (params: { state?: string; pageId?: string }) =>
    api.get<{ items: import('@/types').LlmWikiProposal[] }>('/llm-wiki/proposals', { params: snakeParams(params) }),
  decide: (id: string, body: { decision: 'approve' | 'reject'; bodyMd?: string }) =>
    api.post<{ proposal: import('@/types').LlmWikiProposal; page: import('@/types').LlmWikiPage | null }>(`/llm-wiki/proposals/${id}/decide`, body),
};

export const k8sAuditApi = {
  bestPractices: (clusterId: string) =>
    api.get<import('@/types').K8sAuditResponse>(`/k8s/${clusterId}/audit/best-practices`, { timeout: 90_000 }),
  upgrade: (clusterId: string, target?: string) =>
    api.get<import('@/types').K8sUpgradeResponse>(`/k8s/${clusterId}/audit/upgrade`, { params: { target: target || undefined }, timeout: 90_000 }),
  path: (clusterId: string, kind: string, namespace: string, name: string) =>
    api.get<import('@/types').K8sPathResponse>(`/k8s/${clusterId}/resources/${kind}/${namespace}/${name}/path`, { timeout: 60_000 }),
  settings: () => api.get<import('@/types').K8sAuditSettings>('/k8s-audit/settings'),
  saveSettings: (body: { excludedNamespaces?: string[]; disabledRules?: string[] }) =>
    api.put<import('@/types').K8sAuditSettings>('/k8s-audit/settings', body),
};

export const mcpApi = {
  settings: () => api.get<import('@/types').McpSettings>('/mcp/settings'),
  saveSettings: (body: { enabled?: boolean; maxTokenDays?: number; tools?: Record<string, boolean> }) =>
    api.put<import('@/types').McpSettings>('/mcp/settings', body),
  tokens: () => api.get<import('@/types').McpToken[]>('/mcp/tokens'),
  createToken: (body: { name: string; days: number }) => api.post<import('@/types').McpToken>('/mcp/tokens', body),
  revokeToken: (id: string) => api.delete<{ ok: boolean }>(`/mcp/tokens/${id}`),
};
