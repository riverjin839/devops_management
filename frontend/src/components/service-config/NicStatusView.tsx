// 서비스 구성 ▸ NIC — 노드 파라미터 에이전트(1.2.0+)가 보고한 인터페이스 상태(읽기 전용).
// 경고(본딩/LACP·링크·MTU·ring buffer·드롭·CRC·offload, 노드 간 값 차이) + 노드 × 인터페이스 표. 행을 펼치면 전체 offload·카운터·본딩 하위 상태.
// 노드 수백 대 클러스터를 위해 검색·종류·본딩·경고만 필터와 페이지는 서버가 하고(한 페이지 100행), 행 상세는 펼칠 때만 읽는다.
// 본딩 필터(?bond=)는 보고된 본딩 이름으로 칩을 만들고, 고르면 그 본딩·하위·그 위 VLAN 만 노드별로 묶어 보인다.
// 정상은 중립색, 상태색은 비정상에만(DESIGN_SYSTEM §12.12). 판정 기준은 설정 대화상자(admin)에서 고친다(UI-First).
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronRight, Network, Settings2 } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InfoHint, LoadingState, StatusBadge } from '@/components/common';
import { useNicInterfaceDetail, useNicWatch } from '@/hooks/useNicWatch';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatRelativeTime } from '@/lib/utils';
import type { NicFinding, NicInterfaceDetail, NicInterfaceRow, NicLevel } from '@/types';
import { NicSettingsDialog } from './NicSettingsDialog';

const TH = 'text-left px-3 py-2 text-xs font-medium text-muted-foreground border-b border-border whitespace-nowrap';
const TD = 'px-3 py-2 border-b border-border align-top text-sm';
const INPUT = 'px-2 py-1 text-sm rounded-xl border border-border bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary';
const PAGE = 100;

const KIND_LABEL: Record<string, string> = { physical: '물리', bond: '본딩', vlan: 'VLAN', tunnel: '터널', bridge: '브리지', virtual: '가상' };
const LEVEL_LABEL: Record<Exclude<NicLevel, 'ok'>, string> = { critical: '위험', warning: '확인 필요', info: '참고' };
/** 표의 offload 짧은 이름. */
const OFFLOAD_SHORT: Record<string, string> = {
  'rx-checksum': 'RX csum', 'tx-checksum-ip-generic': 'TX csum', 'tx-tcp-segmentation': 'TSO', 'rx-gro': 'GRO',
  'rx-lro': 'LRO', 'tx-udp_tnl-segmentation': '터널 TSO',
};

function speedText(mbps: number | null): string {
  if (!mbps) return '-';
  return mbps >= 1000 ? `${mbps % 1000 === 0 ? mbps / 1000 : (mbps / 1000).toFixed(1)}G` : `${mbps}M`;
}

function levelBadge(level: NicLevel) {
  if (level === 'ok') return null;
  return <StatusBadge variant={level} label={LEVEL_LABEL[level]} />;
}

function FindingItem({ f }: { f: NicFinding }) {
  return (
    <li className="px-3 py-2 border-b border-border last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        {levelBadge(f.level)}
        <span className="text-xs text-muted-foreground">{f.node}{f.iface ? <> · <span className="font-mono">{f.iface}</span></> : null}</span>
        <span className="text-sm font-medium text-foreground">{f.title}</span>
      </div>
      {f.detail && <p className="mt-1 text-xs text-foreground break-words">{f.detail}</p>}
      {f.hint && <p className="mt-0.5 text-xs text-muted-foreground break-words">{f.hint}</p>}
    </li>
  );
}

function BondCell({ r }: { r: NicInterfaceRow }) {
  if (r.bond) {
    const b = r.bond;
    return (
      <div className="text-xs space-y-0.5">
        <div className="font-mono text-foreground">{[b.mode, b.xmitHashPolicy, b.mode === '802.3ad' ? b.lacpRate : null].filter(Boolean).join(' · ') || '-'}</div>
        {b.active.aggregatorId != null && (
          <div className="text-muted-foreground">Aggregator {b.active.aggregatorId} · {b.active.ports ?? '?'}/{b.slaves.length} 포트</div>
        )}
      </div>
    );
  }
  if (r.lacp) {
    return (
      <div className="text-xs space-y-0.5 text-muted-foreground">
        {r.lacp.aggregatorId != null && <div>Aggregator {r.lacp.aggregatorId}</div>}
        {r.lacp.partnerMac && <div className="font-mono" title="LACP 상대(스위치) 시스템 MAC">{r.lacp.partnerMac}</div>}
      </div>
    );
  }
  return <span className="text-muted-foreground">-</span>;
}

function RingCell({ r }: { r: NicInterfaceRow }) {
  if (!r.ring) return <span className="text-muted-foreground">-</span>;
  const { rx, rxMax, tx, txMax } = r.ring;
  return (
    <div className="text-xs font-mono tabular-nums whitespace-nowrap" title="현재 / 최대 (ethtool -g)">
      <div>RX {rx ?? '-'}<span className="text-muted-foreground">/{rxMax ?? '-'}</span></div>
      <div>TX {tx ?? '-'}<span className="text-muted-foreground">/{txMax ?? '-'}</span></div>
    </div>
  );
}

function RowDetailLoader({ clusterId, row }: { clusterId: string; row: NicInterfaceRow }) {
  const q = useNicInterfaceDetail(clusterId, row.node, row.name, true);
  if (q.isLoading) return <LoadingState />;
  if (q.isError || !q.data) return <ErrorState error={q.error} title="상세를 불러오지 못했습니다" onRetry={() => { void q.refetch(); }} />;
  const d = q.data;
  return (
    <>
      {d.findings.length > 0 && (
        <ul className="mb-3 rounded-md border border-border bg-card">{d.findings.map((f, i) => <FindingItem key={`${f.code}|${i}`} f={f} />)}</ul>
      )}
      <RowDetail r={d} />
    </>
  );
}

function RowDetail({ r }: { r: NicInterfaceDetail }) {
  return (
    <div className="grid gap-3 md:grid-cols-3 text-xs">
      <div className="space-y-1">
        <p className="font-semibold text-foreground">드라이버</p>
        {r.driver ? (
          <ul className="space-y-0.5 text-muted-foreground">
            <li>드라이버 <span className="font-mono text-foreground">{r.driver.driver || '-'}</span> {r.driver.version}</li>
            <li>펌웨어 <span className="font-mono text-foreground">{r.driver.firmware || '-'}</span></li>
            <li>버스 <span className="font-mono">{r.driver.bus || '-'}</span></li>
            <li>autoneg {r.autoneg == null ? '-' : r.autoneg ? 'on' : 'off'}</li>
          </ul>
        ) : <p className="text-muted-foreground">정보 없음(가상 인터페이스·드라이버 미지원)</p>}
        {r.lowers.length > 0 && <p className="text-muted-foreground">하위: <span className="font-mono">{r.lowers.join(', ')}</span></p>}
        {r.bond && r.bond.slaveState.length > 0 && (
          <table className="w-full mt-2">
            <thead><tr><th className={TH}>하위</th><th className={TH}>MII</th><th className={TH}>속도</th><th className={TH}>Agg</th><th className={TH}>실패</th></tr></thead>
            <tbody>
              {r.bond.slaveState.map((s) => (
                <tr key={s.name}>
                  <td className="px-3 py-1 font-mono">{s.name}</td>
                  <td className={`px-3 py-1 ${s.miiStatus && s.miiStatus !== 'up' ? 'text-status-critical' : ''}`}>{s.miiStatus ?? '-'}</td>
                  <td className="px-3 py-1">{speedText(s.speed)}</td>
                  <td className="px-3 py-1">{s.aggregatorId ?? '-'}</td>
                  <td className="px-3 py-1 tabular-nums">{s.linkFailures ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="space-y-1">
        <p className="font-semibold text-foreground">offload <span className="font-normal text-muted-foreground">(ethtool -k)</span></p>
        {r.features.length === 0 ? <p className="text-muted-foreground">정보 없음</p> : (
          <ul className="space-y-0.5">
            {r.features.map((f) => (
              <li key={f.name} className="flex gap-2 font-mono">
                <span className="text-muted-foreground flex-1 truncate" title={f.name}>{f.label}</span>
                <span className="text-foreground">{f.on ? 'on' : 'off'}{f.fixed ? <span className="text-muted-foreground"> [fixed]</span> : null}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-1">
        <p className="font-semibold text-foreground">카운터 <span className="font-normal text-muted-foreground">(누적, drv: = ethtool -S)</span></p>
        {r.rates && (
          <p className="text-muted-foreground">최근 {r.rates.windowMinutes}분: 드롭 {r.rates.drops}{r.rates.dropCounter ? ` (${r.rates.dropCounter})` : ''} · CRC {r.rates.crc} · 끊김 {r.rates.flaps} · rx_dropped {r.rates.rxDropped}</p>
        )}
        <ul className="space-y-0.5 max-h-56 overflow-y-auto">
          {r.counters.map((c) => (
            <li key={c.name} className="flex gap-2 font-mono">
              <span className="text-muted-foreground flex-1 truncate" title={c.name}>{c.name}</span>
              <span className="tabular-nums text-foreground">{c.value.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** 본딩 필터 — 보고된 본딩 이름으로 만든 radiogroup(←/→ 로 이동하며 바로 고른다). 본딩이 없으면 그리지 않는다. */
function BondFilter({ bonds, total, value, onChange }: {
  bonds: { name: string; count: number }[]; total: number; value: string; onChange: (v: string) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const opts = [{ v: '', label: '전체', count: total }, ...bonds.map((b) => ({ v: b.name, label: b.name, count: b.count }))];
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + opts.length) % opts.length;
    onChange(opts[n].v);
    refs.current[n]?.focus();
  };
  return (
    <div className="flex items-center gap-1.5">
      <span id="nic-bond-filter" className="text-xs text-muted-foreground">본딩</span>
      <div role="radiogroup" aria-labelledby="nic-bond-filter" className="inline-flex rounded-xl border border-border bg-muted/20 p-0.5">
        {opts.map((o, i) => {
          const on = value === o.v;
          return (
            <button key={o.v || '_all'} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={on}
              tabIndex={on ? 0 : -1} onClick={() => onChange(o.v)} onKeyDown={(e) => onKey(e, i)}
              title={o.v ? `${o.v} 와 하위·VLAN 만` : '모든 인터페이스'}
              className={cn('inline-flex items-center gap-1.5 px-2.5 py-0.5 text-sm rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                on ? 'bg-card text-foreground shadow-sm border border-border font-medium' : 'border border-transparent text-muted-foreground hover:text-foreground')}>
              <span className={o.v ? 'font-mono' : undefined}>{o.label}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{o.count.toLocaleString()}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** ``embedded`` = 서비스 구성 NIC 의 상태 탭 안(서비스 이름 제목은 페이지가 그린다). */
export function NicStatusView({ clusterId, isAdmin, embedded = false }: { clusterId: string; isAdmin: boolean; embedded?: boolean }) {
  const navigate = useNavigate();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [{ bond }, setUrl] = useUrlParams({ bond: '' });
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const q2 = useDebouncedValue(query.trim(), 300);
  useEffect(() => { setPage(0); }, [q2, kind, onlyFlagged, bond, clusterId]);
  const q = useNicWatch(clusterId, { q: q2, kind, onlyFlagged, bond, offset: page * PAGE, limit: PAGE });
  const data = q.data;
  const setBond = (v: string) => setUrl({ bond: v || null });
  // 오래된 링크 등 — 보고된 본딩에 없는 이름이면 필터를 푼다(이 클러스터의 응답일 때만).
  const staleBond = !!bond && !!data && !q.isPlaceholderData && !data.bonds.some((b) => b.name === bond);
  useEffect(() => { if (staleBond) setUrl({ bond: null }); }, [staleBond, setUrl]);

  const findings = useMemo(() => (data?.findings ?? []).filter((f) => showInfo || f.level !== 'info'), [data, showInfo]);
  const rows = data?.interfaces ?? [];
  const total = data?.interfacesTotal ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const latest = data?.summary.latestReceivedAt ?? null;
  const toggle = (k: string) => setOpen((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="space-y-3 pb-4">
      <div className="flex flex-wrap items-center gap-3">
        {!embedded && <h2 className="inline-flex items-center gap-1 text-lg font-semibold text-foreground">
          NIC
          <InfoHint label="NIC 설명" side="bottom"
            text="노드 파라미터 에이전트(1.2.0 이상)가 보고 주기마다 읽는 인터페이스 상태 — 본딩/LACP, 링크 속도·MTU·끊김, ring buffer 와 드롭 카운터, offload. 읽기 전용이며 노드 설정은 바꾸지 않는다." />
        </h2>}
        {data && (
          <span className="text-xs text-muted-foreground">
            노드 {data.summary.nodes}개{latest ? ` · 마지막 보고 ${formatRelativeTime(latest)}` : ''}
            {data.settings.enabled ? '' : ' · 수집 꺼짐'}
            {data.overridden.length > 0 ? ` · 이 클러스터 기준 ${data.overridden.length}개 재정의` : ''}
          </span>
        )}
        <div className="ml-auto">
          <Button size="sm" variant="outline" onClick={() => setSettingsOpen(true)} title="수집 대상·판정 기준" aria-label="NIC 설정">
            <Settings2 /> NIC 설정
          </Button>
        </div>
      </div>

      {q.isLoading && !data ? <LoadingState /> : q.isError ? (
        <ErrorState error={q.error} title="NIC 상태를 불러오지 못했습니다" onRetry={() => { void q.refetch(); }} />
      ) : !data ? null : data.summary.nodes === 0 ? (
        <MacCard>
          <EmptyState icon={Network} title="NIC 상태가 아직 없음"
            description={(data.agentCount === 0
              ? '「SSH 로 수집」으로 지금 읽어 오거나, 노드 파라미터 에이전트(1.2.0 이상)를 설치하면 1분마다 들어온다(드롭·플래핑 감시는 에이전트가 있을 때만).'
              : `${data.pendingAgents[0]?.reason ?? '다음 보고를 기다리는 중'} — 「SSH 로 수집」으로 지금 읽어 올 수도 있다.`)}
            action={{ label: '에이전트 설치 화면으로', onClick: () => navigate(`/k8s/${clusterId}/os-param-watch`) }} />
        </MacCard>
      ) : (
        <>
          {data.pendingAgents.length > 0 && (
            <MacCard title="NIC 를 보고하지 않는 노드" titleExtra={<span className="text-xs text-muted-foreground">{data.pendingAgents.length}개</span>}>
              <ul className="space-y-1 text-sm">
                {data.pendingAgents.map((a) => (
                  <li key={a.node}><span className="font-medium text-foreground">{a.node}</span> <span className="text-muted-foreground">— {a.reason}</span></li>
                ))}
              </ul>
            </MacCard>
          )}

          <MacCard title="경고" bodyPadding="p-0"
            titleExtra={(
              <span className="text-xs text-muted-foreground">위험 {data.summary.critical} · 확인 필요 {data.summary.warning} · 참고 {data.summary.info}
                {showInfo && data.findingsTotal > data.findings.length ? ` · 앞 ${data.findings.length}건 표시` : ''}
              </span>
            )}
            actions={(
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" checked={showInfo} onChange={(e) => setShowInfo(e.target.checked)} /> 참고 포함
              </label>
            )}>
            {findings.length === 0 ? <EmptyState compact title="경고 없음" /> : (
              <ul className="max-h-80 overflow-y-auto">{findings.map((f, i) => <FindingItem key={`${f.code}|${f.node}|${f.iface}|${i}`} f={f} />)}</ul>
            )}
          </MacCard>

          <MacCard title="인터페이스" bodyPadding="p-0"
            titleExtra={(
              <span className="text-xs text-muted-foreground">
                {bond ? <><span className="font-mono">{bond}</span> · </> : null}{total.toLocaleString()}개{q.isFetching ? ' · 갱신 중' : ''}
              </span>
            )}
            actions={(
              <div className="flex flex-wrap items-center gap-2">
                {data.bonds.length > 0 && <BondFilter bonds={data.bonds} total={data.baseTotal} value={bond} onChange={setBond} />}
                <input className={`${INPUT} w-44`} placeholder="노드·인터페이스(glob 가능)" value={query} onChange={(e) => setQuery(e.target.value)}
                  title="이름 일부 또는 glob(예: gpu-*, ens1f?)" aria-label="노드·인터페이스 검색" />
                <select className={INPUT} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="인터페이스 종류">
                  <option value="">전체 종류</option>
                  {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> 경고만
                </label>
              </div>
            )}>
            {bond && data.bondScope && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs text-muted-foreground border-b border-border bg-secondary/40">
                <span><span className="font-mono font-medium text-foreground">{bond}</span> 만 보는 중 — 본딩 {data.bondScope.bonds} · 하위 {data.bondScope.slaves} · VLAN {data.bondScope.vlans}</span>
                <span className="tabular-nums">하위 드롭 합계 {data.bondScope.dropsPerMin.toLocaleString()}/분</span>
                {data.bondScope.flagged > 0
                  ? <span className="text-status-critical">경고 행 {data.bondScope.flagged}</span>
                  : <span>경고 행 없음</span>}
                <button type="button" onClick={() => setBond('')}
                  className="text-primary hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">전체 보기</button>
              </div>
            )}
            {rows.length === 0 ? <EmptyState compact title="조건에 맞는 인터페이스 없음" /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px]">
                  <thead>
                    <tr>
                      <th className={TH}>노드</th><th className={TH}>인터페이스</th><th className={TH}>상태</th><th className={TH}>속도</th>
                      <th className={TH}>MTU</th><th className={TH}>본딩 / LACP</th><th className={TH}>Ring</th>
                      <th className={TH}>드롭/분</th><th className={TH}>CRC · 끊김</th><th className={TH}>offload</th><th className={TH}>판정</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const k = `${r.node}|${r.name}`;
                      // 본딩 필터 중엔 노드 안에서 본딩 → 하위 → VLAN 순 — 같은 노드 연속 행은 노드 칸을 비우고 하위를 들여쓴다.
                      const grouped = !!bond;
                      const sameNode = grouped && i > 0 && rows[i - 1].node === r.node;
                      const child = grouped && r.kind !== 'bond';
                      const expanded = open.has(k);
                      const down = r.operstate === 'down' && r.level !== 'ok' && r.level !== 'info';
                      return (
                        <Fragment key={k}>
                          <tr className="hover:bg-secondary/50">
                            <td className={`${TD} text-xs whitespace-nowrap`}>{sameNode ? null : r.node}</td>
                            <td className={TD}>
                              <div className={child ? 'ml-2 pl-3 border-l border-border' : undefined}>
                              <button type="button" onClick={() => toggle(k)} aria-expanded={expanded}
                                aria-label={`${r.node} ${r.name} 상세 ${expanded ? '접기' : '펼치기'}`}
                                className="inline-flex items-start gap-1 text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                {expanded ? <ChevronDown className="w-4 h-4 mt-0.5 shrink-0" /> : <ChevronRight className="w-4 h-4 mt-0.5 shrink-0" />}
                                <span>
                                  <span className="font-mono text-foreground">{r.name}</span>
                                  <span className="block text-xs text-muted-foreground">
                                    {KIND_LABEL[r.kind] ?? r.kind}{r.vlanId != null ? ` ${r.vlanId}` : ''}{r.master ? ` · ${r.master} 하위` : ''}
                                    {r.driver?.driver ? ` · ${r.driver.driver}` : ''}
                                  </span>
                                </span>
                              </button>
                              </div>
                            </td>
                            <td className={`${TD} text-xs ${down ? 'text-status-critical' : ''}`}>{r.operstate ?? '-'}</td>
                            <td className={`${TD} text-xs whitespace-nowrap`}>{speedText(r.speed)}{r.duplex && r.duplex !== 'full' ? ` ${r.duplex}` : ''}</td>
                            <td className={`${TD} text-xs tabular-nums`}>{r.mtu ?? '-'}</td>
                            <td className={TD}><BondCell r={r} /></td>
                            <td className={TD}><RingCell r={r} /></td>
                            <td className={`${TD} text-xs tabular-nums`}>
                              {r.rates ? r.rates.dropsPerMin.toLocaleString() : <span className="text-muted-foreground" title="카운터 표본이 쌓이면 계산한다(최대 몇 분)">측정 중</span>}
                            </td>
                            <td className={`${TD} text-xs tabular-nums`}>{r.rates ? `${r.rates.crc} · ${r.rates.flaps}` : '-'}</td>
                            <td className={`${TD} text-xs`}>
                              {r.offload.length === 0 ? <span className="text-muted-foreground">-</span> : (
                                <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                                  {r.offload.map((o) => (
                                    <span key={o.name} title={`${o.label} ${o.on ? 'on' : 'off'}`}
                                      className={o.on ? 'text-foreground' : 'text-muted-foreground line-through'}>{OFFLOAD_SHORT[o.name] ?? o.label}</span>
                                  ))}
                                </span>
                              )}
                            </td>
                            <td className={TD}>
                              {r.level === 'ok' || r.level === 'info' ? <span className="text-xs text-muted-foreground">{r.level === 'info' ? '참고' : '정상'}</span> : (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap">{levelBadge(r.level)}<span className="text-xs text-muted-foreground">{r.findingCount}</span></span>
                              )}
                            </td>
                          </tr>
                          {expanded && (
                            <tr>
                              <td colSpan={11} className="px-4 py-3 border-b border-border bg-secondary/30">
                                <RowDetailLoader clusterId={clusterId} row={r} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
                {pages > 1 && (
                  <div className="flex items-center justify-end gap-2 px-3 py-2 text-xs text-muted-foreground">
                    <span>{(page * PAGE + 1).toLocaleString()}–{Math.min(total, (page + 1) * PAGE).toLocaleString()} / {total.toLocaleString()}</span>
                    <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="이전 페이지">이전</Button>
                    <span className="tabular-nums">{page + 1} / {pages}</span>
                    <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label="다음 페이지">다음</Button>
                  </div>
                )}
              </div>
            )}
          </MacCard>
        </>
      )}
      <NicSettingsDialog open={settingsOpen} isAdmin={isAdmin} clusterId={clusterId} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
