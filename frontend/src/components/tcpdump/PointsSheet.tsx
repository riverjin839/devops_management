// TCPDUMP 지점 시트 — 출발지·경유지(노드)·백엔드(파드)를 한 줄씩. 지점마다 동시에 tcpdump 를 뜬다.
import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, X } from 'lucide-react';
import { bulkExecApi, topologyTraceApi } from '@/services/api';
import type { TcpdumpPoint, TcpdumpPodItem, TcpdumpRole } from '@/types';
import { ErrorState, InfoHint } from '@/components/common';
import { Input, Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { formatApiError } from '@/lib/utils';

const ROLE_LABEL: Record<TcpdumpRole, string> = { src: '출발지', hop: '경유지', pod: '백엔드' };

const ROLE_HINT: Record<TcpdumpRole, string> = {
  src: '테스트 호출을 보내는 노드 — 나가는 SYN 이 보이는지 확인한다',
  hop: 'VIP·로드밸런서·인그레스가 뜬 노드 — 주소에 VIP 를 적으면 받는 곳으로 고를 수 있다',
  pod: '파드가 뜬 노드에서 파드 veth(ip route get 파드IP)로 캡처한다',
};

function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  let i = 2;
  while (taken.includes(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

interface Props {
  clusterId: string;
  points: TcpdumpPoint[];
  onChange: (points: TcpdumpPoint[]) => void;
  disabled?: boolean;
}

export function PointsSheet({ clusterId, points, onChange, disabled }: Props) {
  const fid = useId();
  const [nodeRole, setNodeRole] = useState<'src' | 'hop'>('src');
  const [podOpen, setPodOpen] = useState(false);
  const [ns, setNs] = useState('');
  const [podFilter, setPodFilter] = useState('');
  const [podQuery, setPodQuery] = useState<{ ns: string; q: string } | null>(null);

  const nodesQ = useQuery({
    queryKey: ['tcpdump', 'nodes', clusterId],
    queryFn: async () => (await bulkExecApi.nodeList(clusterId)).data.nodes,
    enabled: !!clusterId,
    staleTime: 60_000,
  });
  const podsQ = useQuery({
    queryKey: ['tcpdump', 'pods', clusterId, podQuery],
    queryFn: async () => (await topologyTraceApi.pods(clusterId, podQuery?.ns ?? '', podQuery?.q ?? '')).data,
    enabled: !!clusterId && podQuery !== null,
  });

  const names = points.map((p) => p.name);
  const update = (i: number, patch: Partial<TcpdumpPoint>) =>
    onChange(points.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const addNode = (nodeName: string) => {
    const n = nodesQ.data?.find((x) => x.name === nodeName);
    if (!n) return;
    const ip = n.internalIp || n.externalIp || n.name;
    onChange([...points, { role: nodeRole, name: uniqueName(n.name, names), host: ip, ip, port: null, iface: 'any' }]);
  };
  const addPod = (p: TcpdumpPodItem) => {
    onChange([...points, {
      role: 'pod', name: uniqueName(p.name, names), host: p.nodeIp || p.node, ip: p.podIp,
      port: p.ports[0] ?? null, iface: 'any', podIp: p.podIp, podNamespace: p.namespace, podName: p.name,
    }]);
    setPodOpen(false);
  };

  const sorted = points.map((p, i) => ({ p, i })).sort((a, b) =>
    ['src', 'hop', 'pod'].indexOf(a.p.role) - ['src', 'hop', 'pod'].indexOf(b.p.role));

  return (
    <div className="space-y-2">
      {points.length === 0 ? (
        <p className="text-xs text-muted-foreground">출발지·경유지 노드와 백엔드 파드를 추가하세요.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {sorted.map(({ p, i }) => (
            <li key={i} className="space-y-1.5 p-2">
              <div className="flex items-center gap-1.5">
                <span className="w-12 shrink-0 text-xs font-semibold text-foreground">
                  {ROLE_LABEL[p.role]}<InfoHint text={ROLE_HINT[p.role]} />
                </span>
                <Input aria-label={`${ROLE_LABEL[p.role]} 이름`} value={p.name} disabled={disabled}
                  onChange={(e) => update(i, { name: e.target.value })} className="h-7 min-w-0 flex-1 text-xs" />
                <button type="button" disabled={disabled} onClick={() => onChange(points.filter((_, j) => j !== i))}
                  className="rounded-xl p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  aria-label={`${p.name} 지점 빼기`} title="지점 빼기">
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_56px_64px] gap-1.5">
                <Input aria-label={`${p.name} 주소`} value={p.ip} disabled={disabled || p.role === 'pod'}
                  title={`SSH 노드 ${p.host}`} placeholder="주소"
                  onChange={(e) => update(i, { ip: e.target.value })} className="h-7 font-mono text-xs w-full min-w-0" />
                <Input aria-label={`${p.name} 포트`} inputMode="numeric" value={p.port ?? ''} disabled={disabled} placeholder="포트"
                  onChange={(e) => update(i, { port: e.target.value ? Number(e.target.value) || null : null })}
                  className="h-7 font-mono text-xs w-full min-w-0" />
                <Input aria-label={`${p.name} 캡처 인터페이스`} value={p.role === 'pod' ? 'veth' : p.iface}
                  disabled={disabled || p.role === 'pod'} title={p.role === 'pod' ? '파드 veth — 실행 때 정해진다' : '캡처 인터페이스'}
                  onChange={(e) => update(i, { iface: e.target.value })} className="h-7 font-mono text-xs w-full min-w-0" />
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-1.5">
        <Select aria-label="추가할 노드 구분" value={nodeRole} disabled={disabled}
          onChange={(e) => setNodeRole(e.target.value as 'src' | 'hop')} className="h-8 w-20 text-xs">
          <option value="src">출발지</option>
          <option value="hop">경유지</option>
        </Select>
        <Select aria-label="노드 추가" value="" disabled={disabled || !nodesQ.data}
          onChange={(e) => addNode(e.target.value)} className="h-8 min-w-0 flex-1 text-xs">
          <option value="">{nodesQ.isLoading ? '노드 불러오는 중…' : '+ 노드'}</option>
          {nodesQ.data?.map((n) => (
            <option key={n.name} value={n.name}>{n.name}{n.internalIp ? ` (${n.internalIp})` : ''}</option>
          ))}
        </Select>
        <Button type="button" size="sm" variant="outline" disabled={disabled} aria-expanded={podOpen}
          onClick={() => setPodOpen((v) => !v)}>
          <Plus aria-hidden /> 파드
        </Button>
      </div>
      {nodesQ.isError && (
        <ErrorState compact error={nodesQ.error} title="노드 목록을 불러오지 못했습니다" onRetry={() => { void nodesQ.refetch(); }} />
      )}

      {podOpen && (
        <div className="space-y-1.5 rounded-lg border border-border p-2">
          <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); setPodQuery({ ns: ns.trim(), q: podFilter.trim() }); }}>
            <Input id={`${fid}-ns`} aria-label="네임스페이스" placeholder="네임스페이스" value={ns}
              onChange={(e) => setNs(e.target.value)} className="h-7 w-28 text-xs" />
            <Input aria-label="파드 이름 일부" placeholder="파드 이름" value={podFilter}
              onChange={(e) => setPodFilter(e.target.value)} className="h-7 min-w-0 flex-1 text-xs" />
            <Button type="submit" size="sm" variant="outline" aria-label="파드 찾기"><Search aria-hidden /></Button>
          </form>
          {podsQ.isError && <p role="alert" className="text-xs text-status-critical">{formatApiError(podsQ.error)}</p>}
          {podsQ.isFetching && <p className="text-xs text-muted-foreground">찾는 중…</p>}
          {podsQ.data && podsQ.data.length === 0 && <p className="text-xs text-muted-foreground">맞는 파드가 없습니다.</p>}
          {podsQ.data && podsQ.data.length > 0 && (
            <ul className="max-h-48 overflow-y-auto">
              {podsQ.data.map((p) => (
                <li key={`${p.namespace}/${p.name}`}>
                  <button type="button" onClick={() => addPod(p)}
                    className="flex w-full items-baseline gap-2 rounded-xl px-1.5 py-1 text-left text-xs hover:bg-secondary">
                    <span className="min-w-0 flex-1 truncate font-mono">{p.namespace}/{p.name}</span>
                    <span className="shrink-0 font-mono text-muted-foreground">{p.podIp}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
