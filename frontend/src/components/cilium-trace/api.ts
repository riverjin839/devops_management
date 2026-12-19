import { getAuthToken } from '@/stores/authStore';
import api from '@/services/api';

// ── Types ──────────────────────────
export interface CiliumStatus {
  clusterId: string;
  ciliumInstalled: boolean;
  hubbleRelayInstalled: boolean;
  /** hubble-relay 확인 자체가 실패한 사유(RBAC 거부 등) — 있으면 "미설치"로 보지 않는다. */
  hubbleRelayError?: string | null;
  agentCount: number;
  ciliumVersion?: string | null;
  namespace: string;
  error?: string | null;
}
export interface CiliumAgent {
  podName: string;
  namespace: string;
  nodeName?: string | null;
  nodeIp?: string | null;
  ready: boolean;
}
interface CiliumAgentsResponse {
  clusterId: string;
  agents: CiliumAgent[];
  error?: string | null;
}

/** SearchableSelect 옵션 라벨 — podName + node 로 호스트 번호 검색이 되게. */
export function agentLabel(a: CiliumAgent): string {
  return `${a.podName}${a.nodeName ? ` · ${a.nodeName}` : ''}${a.ready ? '' : ' (준비 안 됨)'}`;
}
export type BpfKind =
  | 'endpoint' | 'lb' | 'nat' | 'ct' | 'tunnel'
  | 'policy' | 'fs' | 'metrics' | 'ipcache' | 'node';

export interface BpfInspectResponse {
  clusterId: string;
  kind: string;
  podName: string;
  raw: string;
  /** JSON 으로 파싱되면 서버가 원본을 싣지 않는다 — 원본은 download 로 받는다. */
  rawOmitted?: boolean;
  rawSize?: number;
  parsed?: Record<string, unknown>[] | Record<string, unknown> | null;
  isJson: boolean;
  error?: string | null;
  executed?: string | null;
}

export const BPF_KINDS: { id: BpfKind; label: string; desc: string }[] = [
  { id: 'endpoint', label: 'Endpoints',    desc: 'cilium-dbg bpf endpoint list' },
  { id: 'lb',       label: 'LB / Services', desc: 'bpf lb list' },
  { id: 'nat',      label: 'NAT',          desc: 'bpf nat list' },
  { id: 'ct',       label: 'Conntrack',    desc: 'bpf ct list global' },
  { id: 'tunnel',   label: 'Tunnels',      desc: 'bpf tunnel list' },
  { id: 'ipcache',  label: 'IP Cache',     desc: 'bpf ipcache list' },
  { id: 'node',     label: 'Nodes',        desc: 'bpf node list' },
  { id: 'metrics',  label: 'Metrics',      desc: 'bpf metrics list' },
  { id: 'fs',       label: 'BPF FS',       desc: 'bpf fs show' },
  { id: 'policy',   label: 'Policy (per-EP)', desc: 'bpf policy get <id>' },
];

// ── API helpers ─────────────────────────────────────────────────────────────
export const ciliumApi = {
  status: (clusterId: string) =>
    api.get<CiliumStatus>(`/cilium/${clusterId}/status`).then((r) => r.data),
  agents: (clusterId: string) =>
    api.get<CiliumAgentsResponse>(`/cilium/${clusterId}/agents`).then((r) => r.data),
  bpfInspect: (clusterId: string, body: { kind: BpfKind; podName?: string; namespace?: string; endpointId?: string }, signal?: AbortSignal) =>
    api.post<BpfInspectResponse>(`/cilium/${clusterId}/bpf-inspect`, {
      cluster_id: clusterId,
      kind: body.kind,
      pod_name: body.podName,
      namespace: body.namespace ?? 'kube-system',
      endpoint_id: body.endpointId,
    }, { signal }).then((r) => r.data),
  // BPF 맵 원본 파일 — 서버가 흘려보낸다(조회 응답에는 JSON 원본이 실리지 않음).
  bpfDownload: (clusterId: string, body: { kind: BpfKind; podName?: string; endpointId?: string; format: 'json' | 'text' }, signal?: AbortSignal) =>
    api.post<Blob>(`/cilium/${clusterId}/bpf-inspect/download`, {
      cluster_id: clusterId,
      kind: body.kind,
      pod_name: body.podName,
      namespace: 'kube-system',
      endpoint_id: body.endpointId,
      format: body.format,
    }, { responseType: 'blob', timeout: 5 * 60_000, signal }).then((r) => r.data),
  // 직접 명령 읽기 전용 허용 목록(서버 원천) — 목록 밖은 admin 만 실행(정책 2).
  execAllowlist: (clusterId: string) =>
    api.get<{ clusterId: string; commands: string[]; adminOnlyOutside: boolean }>(`/cilium/${clusterId}/exec-command/allowlist`).then((r) => r.data),
  execCommand: (clusterId: string, body: { podName?: string; namespace?: string; commandArgs: string; timeout?: number }, signal?: AbortSignal) =>
    api.post<CiliumExecResponse>(`/cilium/${clusterId}/exec-command`, {
      pod_name: body.podName,
      namespace: body.namespace ?? 'kube-system',
      command_args: body.commandArgs,
      timeout: body.timeout ?? 30,
    }, { timeout: ((body.timeout ?? 30) + 30) * 1000, signal }).then((r) => r.data),
};

export interface CiliumExecResponse {
  clusterId: string;
  podName: string;
  commandArgs: string;
  raw: string;
  exitCode: number | null;
  error: string | null;
  executed: string | null;
  durationMs: number;
}

// ── SSE stream helper (fetch-based, supports Authorization header) ──────────
export interface SseStreamHandle {
  abort: () => void;
}

/**
 * 서버가 스트림을 닫으면(agent 파드 재시작·`kubectl exec` 종료·프록시 타임아웃) `onDone` 을 부른다 —
 * 예전엔 종료 콜백이 없어 화면이 멈춘 스트림을 "실행 중"으로 보여줬다(D-174 ②).
 * 사용자가 `abort()` 로 끊은 경우에는 어떤 콜백도 부르지 않는다.
 */
export function startSseStream(
  url: string,
  onLine: (line: string) => void,
  onError: (err: string) => void,
  onDone: () => void,
): SseStreamHandle {
  const ac = new AbortController();
  const token = getAuthToken();
  fetch(url, {
    signal: ac.signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
    .then(async (resp) => {
      if (!resp.ok) {
        // 거절 사유(403 권한·테넌트, 404 클러스터 등)를 서버 detail 그대로 보여준다.
        let detail = '';
        try {
          const body = await resp.json();
          if (typeof body?.detail === 'string') detail = body.detail;
        } catch { /* 본문이 JSON 이 아니면 상태 코드만 */ }
        onError(`서버 오류 ${resp.status}${detail ? ` — ${detail}` : ''}`);
        return;
      }
      if (!resp.body) {
        onError('스트림 본문이 비어있습니다.');
        return;
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';
      let done = false;
      while (!done) {
        const chunk = await reader.read();
        if (chunk.done) { done = true; break; }
        const value = chunk.value;
        buf += decoder.decode(value, { stream: true });
        // SSE event 구분: "\n\n"
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const ln of block.split('\n')) {
            if (ln.startsWith('data:')) onLine(ln.slice(5).trimStart());
          }
        }
      }
      if (!ac.signal.aborted) onDone();
    })
    .catch((e) => {
      if (ac.signal.aborted) return;
      onError(e instanceof Error ? e.message : String(e));
    });
  return { abort: () => ac.abort() };
}
