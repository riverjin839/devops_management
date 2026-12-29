// 4단계 — 마지막 확인. 캡처할 목록을 보고 노드·파드·다른 주소를 더하거나 포트·인터페이스를 고친다.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, X } from 'lucide-react';
import { InfoHint, SegTabs } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { SHEET_TD as TD, SHEET_TH as TH } from '@/components/ui/sheet';
import { formatApiError } from '@/lib/utils';
import { tcpdumpApi, type NodeSummary } from '@/services/api';
import type { TcpdumpPoint } from '@/types';
import { MAX_POINTS, nodeIp, ROLE_LABEL, uniqueName } from './setup';

const KINDS = [['node', '노드'], ['pod', '파드'], ['host', '직접 입력']] as const;

interface Props {
  clusterId: string;
  nodes: NodeSummary[];
  points: TcpdumpPoint[];
  sender: string;
  onChange: (points: TcpdumpPoint[]) => void;
}

export function StepExtra({ clusterId, nodes, points, sender, onChange }: Props) {
  const [kind, setKind] = useState<'node' | 'pod' | 'host'>('node');
  const [host, setHost] = useState('');
  const [ns, setNs] = useState('');
  const [podName, setPodName] = useState('');
  const [query, setQuery] = useState<{ ns: string; q: string } | null>(null);
  const podsQ = useQuery({
    queryKey: ['tcpdump', 'pods', clusterId, query],
    queryFn: async () => (await tcpdumpApi.pods(clusterId, query?.ns ?? '', query?.q ?? '')).data,
    enabled: query !== null,
  });

  const full = points.length >= MAX_POINTS;
  const add = (p: Omit<TcpdumpPoint, 'iface'>) => {
    if (!full) onChange([...points, { ...p, iface: 'any', name: uniqueName(p.name, points.map((x) => x.name)) }]);
  };
  const update = (name: string, patch: Partial<TcpdumpPoint>) =>
    onChange(points.map((p) => (p.name === name ? { ...p, ...patch } : p)));
  const addHost = () => {
    const h = host.trim();
    if (!h) return;
    add({ role: 'hop', name: h, host: h, ip: h, port: null });
    setHost('');
  };

  return (
    <div className="space-y-3">
      <div className="max-h-[36vh] overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className={TH}>대상 {points.length}/{MAX_POINTS}</th>
              <th className={TH}>구분</th>
              <th className={TH}>주소</th>
              <th className={TH}>포트<InfoHint text="이 지점에서 받는 포트 — 캡처 필터에 들어간다. 비우면 다른 지점 포트만 쓴다" /></th>
              <th className={TH}>인터페이스</th>
              <th className={TH}><span className="sr-only">빼기</span></th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.name}>
                <td className={`${TD} whitespace-nowrap font-medium`}>{p.name}</td>
                <td className={`${TD} whitespace-nowrap`}>{ROLE_LABEL[p.role]}</td>
                <td className={`${TD} whitespace-nowrap font-mono text-xs`} title={`SSH ${p.host}`}>{p.ip}</td>
                <td className={TD}>
                  <Input aria-label={`${p.name} 포트`} inputMode="numeric" value={p.port ?? ''} className="h-7 w-20 font-mono text-xs"
                    onChange={(e) => update(p.name, { port: Number(e.target.value) || null })} />
                </td>
                <td className={TD}>
                  {p.role === 'pod' ? <span className="font-mono text-xs" title="파드의 veth — 실행할 때 노드에서 찾는다">veth</span> : (
                    <Input aria-label={`${p.name} 인터페이스`} value={p.iface} className="h-7 w-28 font-mono text-xs"
                      onChange={(e) => update(p.name, { iface: e.target.value })} />
                  )}
                </td>
                <td className={`${TD} text-right`}>
                  {p.name !== sender && (
                    <button type="button" aria-label={`${p.name} 빼기`} title="빼기" onClick={() => onChange(points.filter((x) => x.name !== p.name))}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground">
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <fieldset disabled={full} title={full ? `대상은 ${MAX_POINTS}개까지` : undefined} className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-foreground">추가</span>
          <SegTabs label="추가할 대상" value={kind} onChange={setKind} options={KINDS} />
          {kind === 'node' && (
            <Select aria-label="추가할 노드" value="" className="h-8 min-w-0 flex-1 text-sm"
              onChange={(e) => {
                const n = nodes.find((x) => x.name === e.target.value);
                if (n) add({ role: 'hop', name: n.name, host: nodeIp(n), ip: nodeIp(n), port: null });
              }}>
              <option value="">노드 고르기</option>
              {nodes.map((n) => <option key={n.name} value={n.name}>{n.name} ({nodeIp(n)})</option>)}
            </Select>
          )}
          {kind === 'pod' && (
            <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); setQuery({ ns: ns.trim(), q: podName.trim() }); }}>
              <Input aria-label="네임스페이스" placeholder="네임스페이스" value={ns} onChange={(e) => setNs(e.target.value)} className="h-8 w-36 text-sm" />
              <Input aria-label="파드 이름 일부" placeholder="파드 이름" value={podName} onChange={(e) => setPodName(e.target.value)} className="h-8 min-w-0 flex-1 text-sm" />
              <Button type="submit" size="icon" variant="outline" aria-label="파드 찾기" title="파드 찾기"><Search aria-hidden /></Button>
            </form>
          )}
          {kind === 'host' && (
            <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); addHost(); }}>
              <Input aria-label="추가할 주소" placeholder="10.0.0.5" value={host} onChange={(e) => setHost(e.target.value)} className="h-8 min-w-0 flex-1 font-mono text-sm" />
              <Button type="submit" size="icon" variant="outline" aria-label="주소 추가" title="추가"><Plus aria-hidden /></Button>
            </form>
          )}
        </div>
        {kind === 'pod' && query && (
          <div className="max-h-36 overflow-y-auto text-xs">
            {podsQ.isFetching && <p className="text-muted-foreground">찾는 중…</p>}
            {podsQ.isError && <p role="alert" className="text-status-critical">{formatApiError(podsQ.error)}</p>}
            {podsQ.data?.length === 0 && <p className="text-muted-foreground">맞는 파드가 없습니다.</p>}
            {podsQ.data?.map((p) => (
              <button key={`${p.namespace}/${p.name}`} type="button"
                onClick={() => add({
                  role: 'pod', name: p.name, host: p.nodeIp || p.node, ip: p.podIp, port: p.ports[0] ?? null,
                  podIp: p.podIp, podNamespace: p.namespace, podName: p.name,
                })}
                className="flex min-h-7 w-full items-center gap-2 rounded-xl px-2 text-left hover:bg-secondary">
                <span className="min-w-0 flex-1 truncate font-mono">{p.namespace}/{p.name}</span>
                <span className="font-mono text-muted-foreground">{p.podIp} · {p.node}</span>
              </button>
            ))}
          </div>
        )}
      </fieldset>
    </div>
  );
}
