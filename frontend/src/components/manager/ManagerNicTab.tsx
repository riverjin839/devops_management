// K8S MANAGER ▸ NIC 탭(`/manager?tab=nic&cluster=<id>`) — 클러스터 하나의 물리 NIC 인벤토리 시트.
// 2026-12-18 목업 「K8S MANAGER · NIC 점검」: 랜딩 패턴(뒤 빛 번짐 + 유리판) 위 시트 1장, 클러스터는 이름만 고르는 셀렉트,
// 열 = Node·Iface·Bond·LACP(Rate·해시·miimon·Agg)·제조사·Ring RX/TX(현재·최대)·채널·변경. 문제 노드 먼저, 정상 노드는 접는다.
// 실시간(마지막 보고, 1분마다 다시 읽기)과 기준일(매일 00:30 KST 일 스냅샷) 두 보기 — 「변경」은 직전 일 스냅샷 대비.
// 머리글을 누르면 그 열로 정렬(다시 누르면 반대로) — 기본은 문제 먼저·노드 묶음.
import { useMemo, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowDown, ArrowUp, ChevronDown, ChevronsUpDown, Download, Pause, Play, Search } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { cn, parseUTC } from '@/lib/utils';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { LANDING_GLOW_BG } from '@/lib/landing';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common/EmptyState';
import { useNicInventory } from '@/hooks/useNicWatch';
import { BTN, SHEET_TD, SHEET_TH, serviceHref, sortClusters } from './shared';
import type { ManagerCluster, NicInventoryRow, NicLevel } from '@/types';

type SortKey = 'node' | 'iface' | 'bond' | 'rate' | 'hash' | 'miimon' | 'agg' | 'vendor' | 'ringCur' | 'ringMax' | 'ch' | 'chg';
interface Sort { key: SortKey | null; dir: 1 | -1 }

const LEVEL_RANK: Record<NicLevel, number> = { critical: 0, warning: 1, info: 2, ok: 3 };
const LEVEL_TEXT: Record<NicLevel, string> = {
  critical: 'text-status-critical', warning: 'text-status-warning', info: 'text-status-info', ok: '',
};
const isProblem = (r: NicInventoryRow) => r.level === 'critical' || r.level === 'warning';

const SORT_VALUE: Record<SortKey, (r: NicInventoryRow) => string | number | null> = {
  node: (r) => r.node, iface: (r) => r.iface, bond: (r) => r.bond, rate: (r) => r.lacpRate, hash: (r) => r.hashPolicy,
  miimon: (r) => r.miimon, agg: (r) => r.aggregatorId, vendor: (r) => r.vendor, ringCur: (r) => r.ringRx,
  ringMax: (r) => r.ringRxMax, ch: (r) => r.channels, chg: (r) => r.changes.length,
};

function compare(a: string | number, b: string | number): number {
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'ko', { numeric: true });
}

function sortRows(rows: NicInventoryRow[], sort: Sort): NicInventoryRow[] {
  const base = (a: NicInventoryRow, b: NicInventoryRow) => compare(a.node, b.node) || compare(a.iface, b.iface);
  if (!sort.key) {
    // 노드 묶음을 유지하고 묶음은 가장 나쁜 행 순서로
    const worst = new Map<string, number>();
    for (const r of rows) worst.set(r.node, Math.min(worst.get(r.node) ?? 9, LEVEL_RANK[r.level]));
    return [...rows].sort((a, b) => (worst.get(a.node)! - worst.get(b.node)!) || base(a, b));
  }
  const get = SORT_VALUE[sort.key];
  return [...rows].sort((a, b) => {
    const va = get(a), vb = get(b);
    if (va == null || va === '' || vb == null || vb === '') {  // 빈 값은 방향과 상관없이 뒤로
      return (va == null || va === '' ? 1 : 0) - (vb == null || vb === '' ? 1 : 0) || base(a, b);
    }
    return compare(va, vb) * sort.dir || base(a, b);
  });
}

/** 셀 강조 — 행 판정 코드가 가리키는 칸만 상태색. */
function flagLevel(r: NicInventoryRow, ...codes: string[]): NicLevel | null {
  const hit = r.flags.filter((f) => codes.includes(f.code));
  return hit.length ? hit.reduce((m, f) => (LEVEL_RANK[f.level] < LEVEL_RANK[m] ? f.level : m), 'ok' as NicLevel) : null;
}

function stamp(iso: string): string {
  const d = parseUTC(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const dayLabel = (day: string) => `${day.slice(5).replace('-', '/')} 00:30`;
const ITEM = 'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground outline-none data-[highlighted]:bg-secondary';
const INPUT = 'h-8 rounded-xl border border-border bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function ClusterPicker({ clusters, value, onChange }: { clusters: ManagerCluster[]; value: ManagerCluster | undefined; onChange: (id: string) => void }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger aria-label={`클러스터 선택 — ${value?.name ?? ''}`}
        className="inline-flex h-8 min-w-0 max-w-64 items-center gap-2 rounded-xl border border-border bg-card px-2.5 text-sm font-semibold text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary">
        <span className="truncate">{value?.name ?? '클러스터'}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4}
          className="z-50 max-h-[70vh] w-60 overflow-y-auto rounded-md border border-border bg-card p-1 text-sm shadow-md">
          {clusters.map((c) => (
            <DropdownMenu.Item key={c.id} className={cn(ITEM, c.id === value?.id && 'bg-primary/10')} onSelect={() => onChange(c.id)}>
              <span className="min-w-0 truncate">{c.name}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function SortTh({ k, label, title, sort, onSort, className, numeric }: {
  k: SortKey; label: string; title: string; sort: Sort; onSort: (k: SortKey) => void; className?: string; numeric?: boolean;
}) {
  const active = sort.key === k;
  const Icon = !active ? ChevronsUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
  return (
    <th scope="col" title={title} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
      className={cn(SHEET_TH, numeric && 'text-right', className)}>
      <button type="button" onClick={() => onSort(k)}
        className={cn('inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active && 'text-primary', numeric && 'flex-row-reverse')}>
        {label}
        <Icon className={cn('h-3 w-3', !active && 'opacity-40')} aria-hidden="true" />
      </button>
    </th>
  );
}

const pair = (a: number | null, b: number | null) => (a == null && b == null ? '—' : `${a ?? '—'} / ${b ?? '—'}`);
const changeText = (c: NicInventoryRow['changes'][number]) =>
  c.field === 'iface' ? '새 NIC' : `${c.label} ${c.from ?? '—'}→${c.to ?? '—'}`;

function NicRow({ r, showNode, groupEnd }: { r: NicInventoryRow; showNode: boolean; groupEnd: boolean }) {
  const td = cn(SHEET_TD, 'py-1', !groupEnd && 'border-b-border/40');
  const tone = (...codes: string[]) => LEVEL_TEXT[flagLevel(r, ...codes) ?? 'ok'];
  return (
    <tr title={r.flags.map((f) => f.title).join(' · ') || undefined} className="hover:bg-secondary/40">
      <td className={cn(td, 'whitespace-nowrap font-medium')}>{showNode ? r.node : ''}</td>
      <td className={cn(td, 'whitespace-nowrap', tone('link_down'))}>
        {r.iface}{r.operstate && r.operstate !== 'up' && <span className="ml-1.5 rounded border border-current px-1 text-xs">{r.operstate}</span>}
      </td>
      <td className={cn(td, 'whitespace-nowrap', tone('bond_mode'))} title={r.mode ?? undefined}>{r.bond ?? '—'}</td>
      <td className={cn(td, 'whitespace-nowrap', tone('lacp_rate'))}>{r.bond ? r.lacpRate ?? '—' : ''}</td>
      <td className={cn(td, 'whitespace-nowrap', tone('hash_policy'))}>{r.bond ? r.hashPolicy ?? '—' : ''}</td>
      <td className={cn(td, 'text-right tabular-nums', tone('miimon_off'))}>{r.bond ? r.miimon ?? '—' : ''}</td>
      <td className={cn(td, 'whitespace-nowrap tabular-nums', tone('lacp_aggregator', 'lacp_no_partner'))}
        title={r.bond ? `활성 ${r.activeAggregatorId ?? '—'} · 상대 ${r.partnerMac ?? '—'}` : undefined}>
        {r.bond ? r.aggregatorId ?? '—' : ''}
      </td>
      <td className={cn(td, 'whitespace-nowrap', tone('vendor_diff'))}
        title={[r.pciVendor && `${r.pciVendor}:${r.pciDevice ?? ''}`, r.driver, r.driverVersion, r.firmware && `FW ${r.firmware}`, r.bus]
          .filter(Boolean).join(' · ') || undefined}>
        {r.vendor ?? '—'}
      </td>
      <td className={cn(td, 'text-right tabular-nums', tone('ring_below_max'))}>{pair(r.ringRx, r.ringTx)}</td>
      <td className={cn(td, 'text-right tabular-nums text-muted-foreground')}>{pair(r.ringRxMax, r.ringTxMax)}</td>
      <td className={cn(td, 'text-right tabular-nums', tone('channel_below_max'))}>
        {r.channels ?? '—'}<span className="text-muted-foreground"> / {r.channelsMax ?? '—'}</span>
      </td>
      <td className={cn(td, 'whitespace-nowrap text-xs')}>
        {r.changes.slice(0, 2).map((c) => (
          <span key={c.field} className="mr-1 rounded border border-border px-1 text-status-info">{changeText(c)}</span>
        ))}
        {r.changes.length > 2 && <span className="text-muted-foreground" title={r.changes.slice(2).map(changeText).join(' · ')}>+{r.changes.length - 2}</span>}
      </td>
    </tr>
  );
}

export function ManagerNicTab({ clusters }: { clusters: ManagerCluster[] }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const sorted = useMemo(() => sortClusters(clusters), [clusters]);
  const cluster = sorted.find((c) => c.id === params.get('cluster')) ?? sorted[0];
  const [day, setDay] = useState('');
  const [live, setLive] = useState(true);
  const [q, setQ] = useState('');
  const [onlyBad, setOnlyBad] = useState(true);
  const [unfold, setUnfold] = useState(false);
  const [sort, setSort] = useState<Sort>({ key: null, dir: 1 });
  const inv = useNicInventory(cluster?.id ?? '', day, live);
  const data = inv.data;

  const pickCluster = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('cluster', id);
    setParams(next, { replace: true });
    setDay('');
    setUnfold(false);
  };
  const onSort = (k: SortKey) => setSort((s) => (s.key === k ? { key: k, dir: s.dir === 1 ? -1 : 1 } : { key: k, dir: 1 }));

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (data?.rows ?? []).filter((r) => !needle
      || [r.node, r.iface, r.bond, r.vendor].some((v) => v?.toLowerCase().includes(needle)));
    return sortRows(list, sort);
  }, [data, q, sort]);
  const badNodes = useMemo(() => new Set(rows.filter(isProblem).map((r) => r.node)), [rows]);
  const shown = onlyBad && !unfold ? rows.filter((r) => badNodes.has(r.node)) : rows;
  const folded = rows.length - shown.length;
  const foldedNodes = new Set(rows.filter((r) => !badNodes.has(r.node)).map((r) => r.node)).size;
  const grouped = !sort.key || sort.key === 'node';

  const exportCsv = () => {
    const head = ['Node', 'Iface', 'Bond', '모드', 'LACP Rate', '해시', 'miimon', 'Agg', '제조사', 'PCI', '드라이버', 'FW',
      'Ring RX', 'Ring TX', 'Ring RX 최대', 'Ring TX 최대', '채널', '채널 최대', '판정', '사유', '변경'];
    downloadCsv(`nic-${cluster?.name ?? 'cluster'}-${day || 'live'}.csv`, buildCsv(head, rows.map((r) => [
      r.node, r.iface, r.bond, r.mode, r.lacpRate, r.hashPolicy, r.miimon, r.aggregatorId, r.vendor,
      r.pciVendor && `${r.pciVendor}:${r.pciDevice ?? ''}`, r.driver, r.firmware, r.ringRx, r.ringTx, r.ringRxMax, r.ringTxMax,
      r.channels, r.channelsMax, r.level, r.flags.map((f) => f.title).join(' · '), r.changes.map(changeText).join(' · '),
    ])));
  };

  if (!cluster) return <EmptyState title="등록된 클러스터 없음" />;
  const meta = data && [
    `노드 ${data.summary.nodes}`, `NIC ${data.summary.nics}`,
    data.day ? `${dayLabel(data.day)} 스냅샷` : data.reportedAt ? `${stamp(data.reportedAt)} 보고${live ? '' : ' · 갱신 멈춤'}` : null,
  ].filter(Boolean).join(' · ');
  const all = data?.rows ?? [];
  const count = (code: string) => all.filter((r) => r.flags.some((f) => f.code === code)).length;

  return (
    <div className="relative isolate">
      <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-[6%] -top-4 bottom-0 -z-10 blur-[10px]', LANDING_GLOW_BG)} />
      <MacCard rootClassName="border-card/80 bg-card/70 backdrop-blur-lg backdrop-saturate-150" bodyPadding="p-0"
        actions={(
          <div className="flex w-full flex-wrap items-center gap-2">
            <ClusterPicker clusters={sorted} value={cluster} onChange={pickCluster} />
            <span className="min-w-0 truncate text-xs tabular-nums text-muted-foreground">{meta}</span>
            <span className="flex-1" />
            <label className="relative">
              <span className="sr-only">노드·인터페이스 검색</span>
              <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="노드·Iface·제조사" className={cn(INPUT, 'w-44 pl-7')} />
            </label>
            <div role="group" aria-label="보기" className="inline-flex h-8 overflow-hidden rounded-xl border border-border">
              {([[false, '전체'], [true, '문제만']] as const).map(([v, label]) => (
                <button key={label} type="button" aria-pressed={onlyBad === v} onClick={() => { setOnlyBad(v); setUnfold(false); }}
                  className={cn('px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    onlyBad === v ? 'bg-primary/10 font-semibold text-primary' : 'bg-card text-muted-foreground hover:bg-secondary')}>
                  {label}
                </button>
              ))}
            </div>
            <select aria-label="기준일" title="매일 00:30 일 스냅샷 · 보관 90일" value={day} onChange={(e) => setDay(e.target.value)} className={INPUT}>
              <option value="">오늘 · 실시간</option>
              {(data?.days ?? []).map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
            </select>
            <button type="button" className={BTN} aria-pressed={live} disabled={!!day}
              title={live ? '1분마다 다시 읽는 중 — 누르면 멈춤' : '갱신 멈춤 — 누르면 1분마다 다시 읽기'} onClick={() => setLive((v) => !v)}>
              {live ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}실시간
            </button>
            <Link to={serviceHref(cluster.id, 'nic')} className={BTN} title="서비스 구성 ▸ NIC 에서 SSH 로 지금 수집">수집</Link>
            <button type="button" className={BTN} onClick={exportCsv} disabled={!rows.length} title="보이는 행(필터 적용) CSV" aria-label="CSV 내려받기">
              <Download className="h-3.5 w-3.5" aria-hidden="true" />CSV
            </button>
          </div>
        )}>
        {inv.isError ? (
          <EmptyState title="NIC 인벤토리를 읽지 못했습니다" action={{ label: '다시 시도', onClick: () => void inv.refetch() }} />
        ) : inv.isLoading ? (
          <div className="m-4 h-48 animate-pulse rounded-md bg-secondary" />
        ) : !all.length ? (
          <EmptyState title={day ? '이 날 스냅샷 없음' : 'NIC 보고 없음'}
            action={day ? undefined : { label: 'SSH 로 수집', onClick: () => navigate(serviceHref(cluster.id, 'nic')) }} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <SortTh k="node" label="Node" title="노드" sort={sort} onSort={onSort} className="border-b-0" />
                    <SortTh k="iface" label="Iface" title="물리 인터페이스(본딩 하위 포함)" sort={sort} onSort={onSort} className="border-b-0" />
                    <SortTh k="bond" label="Bond" title="상위 본딩 — 모드는 칸 hover" sort={sort} onSort={onSort} className="border-b-0" />
                    <th colSpan={4} scope="colgroup" className={cn(SHEET_TH, 'border-l border-border text-center')}
                      title={`본딩 LACP 설정 — 기준 ${data?.expected.lacpRate ?? '—'} · ${data?.expected.hashPolicy ?? '—'}`}>LACP</th>
                    <SortTh k="vendor" label="제조사" title="PCI vendor — ID·드라이버·펌웨어는 칸 hover" sort={sort} onSort={onSort} className="border-b-0 border-l border-border" />
                    <th colSpan={2} scope="colgroup" className={cn(SHEET_TH, 'border-l border-border text-center')} title="ethtool -g ring 크기 RX / TX">Ring RX/TX</th>
                    <SortTh k="ch" label="채널" title="ethtool -l combined 현재 / 최대" sort={sort} onSort={onSort} numeric className="border-b-0 border-l border-border" />
                    <SortTh k="chg" label="변경" title={data?.baseDay ? `${dayLabel(data.baseDay)} 스냅샷 대비` : '비교할 스냅샷 없음'} sort={sort} onSort={onSort} className="border-b-0" />
                  </tr>
                  <tr>
                    <th className={SHEET_TH} aria-hidden="true" /><th className={SHEET_TH} aria-hidden="true" /><th className={SHEET_TH} aria-hidden="true" />
                    <SortTh k="rate" label="Rate" title={`lacp_rate — 기준 ${data?.expected.lacpRate ?? '—'}`} sort={sort} onSort={onSort} className="border-l border-border" />
                    <SortTh k="hash" label="해시" title={`xmit_hash_policy — 기준 ${data?.expected.hashPolicy ?? '—'}`} sort={sort} onSort={onSort} />
                    <SortTh k="miimon" label="miimon" title="miimon ms — 0 이면 링크 감시 꺼짐" sort={sort} onSort={onSort} numeric />
                    <SortTh k="agg" label="Agg" title="Aggregator ID — 활성 Aggregator 밖이면 집계 실패" sort={sort} onSort={onSort} />
                    <th className={cn(SHEET_TH, 'border-l border-border')} aria-hidden="true" />
                    <SortTh k="ringCur" label="현재" title="현재 ring — 최대보다 작으면 경고색" sort={sort} onSort={onSort} numeric className="border-l border-border" />
                    <SortTh k="ringMax" label="최대" title="하드웨어 최대 ring" sort={sort} onSort={onSort} numeric />
                    <th className={cn(SHEET_TH, 'border-l border-border')} aria-hidden="true" /><th className={SHEET_TH} aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => {
                    const prev = shown[i - 1];
                    const next = shown[i + 1];
                    return (
                      <NicRow key={`${r.node}/${r.iface}`} r={r} showNode={!grouped || prev?.node !== r.node}
                        groupEnd={!grouped || next?.node !== r.node} />
                    );
                  })}
                  {!shown.length && (
                    <tr><td colSpan={12} className={cn(SHEET_TD, 'py-6 text-center text-muted-foreground')}>{q ? '검색 결과 없음' : '문제 없음'}</td></tr>
                  )}
                  {folded > 0 && (
                    <tr>
                      <td colSpan={12} className={SHEET_TD}>
                        <button type="button" onClick={() => setUnfold(true)}
                          className="rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          정상 노드 {foldedNodes}개 · NIC {folded} ▸
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2 text-xs text-muted-foreground">
              <span>Ring 여유 <b className="tabular-nums text-foreground">{count('ring_below_max')}</b></span>
              <span>채널 여유 <b className="tabular-nums text-foreground">{count('channel_below_max')}</b></span>
              <span>제조사 다름 <b className="tabular-nums text-foreground">{count('vendor_diff')}</b></span>
              <span>제조사 <b className="text-foreground">{data?.summary.vendors.join(' · ') || '—'}</b></span>
            </div>
          </>
        )}
      </MacCard>
    </div>
  );
}
