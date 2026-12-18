// K8S MANAGER ▸ NIC 탭(`/manager?tab=nic&cluster=<id>`) — 클러스터 하나의 물리 NIC 인벤토리 시트.
// 2026-12-18 목업 「K8S MANAGER · NIC 점검」: 랜딩 패턴(뒤 빛 번짐 + 유리판) 위 시트 1장, 클러스터는 이름만 고르는 셀렉트,
// 열 = Node·Bond·Iface·제조사·Ring RX/TX(현재·최대)·채널·LACP(Rate·해시·miimon·Agg)·변경·Link. 문제 노드 먼저(노드 안은 bond0 부터),
// 정상 노드는 접는다. 머리글을 누르면 그 열의 셀렉트 — 정렬과 값으로 거르기. 늘 실시간(마지막 보고) 보기이고,
// 「변경」은 가장 최근 일 스냅샷(매일 00:30 KST) 대비.
import { useMemo, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowDown, ArrowUp, Check, ChevronDown, Download, Search } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { cn, parseUTC } from '@/lib/utils';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { LANDING_GLOW_BG } from '@/lib/landing';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common/EmptyState';
import { useNicInventory } from '@/hooks/useNicWatch';
import { BTN, SHEET_TD, SHEET_TH, serviceHref, sortClusters } from './shared';
import type { ManagerCluster, NicInventoryRow, NicLevel } from '@/types';

type ColKey = 'node' | 'bond' | 'iface' | 'vendor' | 'ringCur' | 'ringMax' | 'ch' | 'rate' | 'hash' | 'miimon' | 'agg' | 'chg' | 'link';
interface Sort { key: ColKey | null; dir: 1 | -1 }
interface Col {
  label: string;
  title: string;
  /** 정렬 값 — 빈 값은 방향과 상관없이 뒤로. */
  sort: (r: NicInventoryRow) => string | number | null;
  /** 필터 셀렉트에 보이는 글자 그대로. */
  text: (r: NicInventoryRow) => string;
  numeric?: boolean;
}

const pair = (a: number | null, b: number | null) => (a == null && b == null ? '—' : `${a ?? '—'} / ${b ?? '—'}`);
const changeText = (c: NicInventoryRow['changes'][number]) =>
  c.field === 'iface' ? '새 NIC' : `${c.label} ${c.from ?? '—'}→${c.to ?? '—'}`;
const isDown = (r: NicInventoryRow) => !!r.operstate && r.operstate !== 'up';

const COLS: Record<ColKey, Col> = {
  node: { label: 'Node', title: '노드', sort: (r) => r.node, text: (r) => r.node },
  bond: { label: 'Bond', title: '상위 본딩 — 노드 안에서 bond0 부터. 모드는 칸 hover', sort: (r) => r.bond, text: (r) => r.bond ?? '—' },
  iface: { label: 'Iface', title: '물리 인터페이스(본딩 하위 포함)', sort: (r) => r.iface, text: (r) => r.iface },
  vendor: { label: '제조사', title: 'PCI vendor — ID·드라이버·펌웨어는 칸 hover', sort: (r) => r.vendor, text: (r) => r.vendor ?? '—' },
  ringCur: { label: '현재', title: '현재 ring RX / TX — 최대보다 작으면 경고색', sort: (r) => r.ringRx, text: (r) => pair(r.ringRx, r.ringTx), numeric: true },
  ringMax: { label: '최대', title: '하드웨어 최대 ring RX / TX', sort: (r) => r.ringRxMax, text: (r) => pair(r.ringRxMax, r.ringTxMax), numeric: true },
  ch: { label: '채널', title: 'ethtool -l combined 현재 / 최대', sort: (r) => r.channels, text: (r) => pair(r.channels, r.channelsMax), numeric: true },
  rate: { label: 'Rate', title: 'lacp_rate', sort: (r) => r.lacpRate, text: (r) => r.lacpRate ?? '—' },
  hash: { label: '해시', title: 'xmit_hash_policy', sort: (r) => r.hashPolicy, text: (r) => r.hashPolicy ?? '—' },
  miimon: { label: 'miimon', title: 'miimon ms — 0 이면 링크 감시 꺼짐', sort: (r) => r.miimon, text: (r) => String(r.miimon ?? '—'), numeric: true },
  agg: { label: 'Agg', title: 'Aggregator ID — 활성 Aggregator 밖이면 집계 실패', sort: (r) => r.aggregatorId, text: (r) => String(r.aggregatorId ?? '—') },
  chg: { label: '변경', title: '가장 최근 일 스냅샷(00:30) 대비', sort: (r) => r.changes.length || null, text: (r) => (r.changes.length ? '있음' : '없음') },
  link: { label: 'Link', title: '링크 상태 up / down', sort: (r) => (isDown(r) ? 0 : 1), text: (r) => (isDown(r) ? r.operstate ?? 'down' : 'up') },
};

const LEVEL_RANK: Record<NicLevel, number> = { critical: 0, warning: 1, info: 2, ok: 3 };
const LEVEL_TEXT: Record<NicLevel, string> = {
  critical: 'text-status-critical', warning: 'text-status-warning', info: 'text-status-info', ok: '',
};
const isProblem = (r: NicInventoryRow) => r.level === 'critical' || r.level === 'warning';
const blank = (v: unknown): v is null | '' => v == null || v === '';

function compare(a: string | number, b: string | number): number {
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'ko', { numeric: true });
}

/** 노드 → bond0, bond1 … → 본딩 없는 NIC → Iface 순. */
function byPlace(a: NicInventoryRow, b: NicInventoryRow): number {
  return compare(a.node, b.node)
    || (blank(a.bond) ? 1 : 0) - (blank(b.bond) ? 1 : 0)
    || compare(a.bond ?? '', b.bond ?? '')
    || compare(a.iface, b.iface);
}

function sortRows(rows: NicInventoryRow[], sort: Sort): NicInventoryRow[] {
  if (!sort.key) {
    // 노드 묶음을 유지하고 묶음은 가장 나쁜 행 순서로
    const worst = new Map<string, number>();
    for (const r of rows) worst.set(r.node, Math.min(worst.get(r.node) ?? 9, LEVEL_RANK[r.level]));
    return [...rows].sort((a, b) => (worst.get(a.node)! - worst.get(b.node)!) || byPlace(a, b));
  }
  const get = COLS[sort.key].sort;
  return [...rows].sort((a, b) => {
    const va = get(a), vb = get(b);
    if (blank(va) || blank(vb)) return (blank(va) ? 1 : 0) - (blank(vb) ? 1 : 0) || byPlace(a, b);
    return compare(va, vb) * sort.dir || byPlace(a, b);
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

const ITEM = 'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground outline-none data-[highlighted]:bg-secondary';
const MENU = 'z-50 max-h-[60vh] min-w-40 overflow-y-auto rounded-md border border-border bg-card p-1 text-sm shadow-md';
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
        <DropdownMenu.Content align="start" sideOffset={4} className={cn(MENU, 'w-60')}>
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

/** 머리글 — 누르면 그 열의 셀렉트(정렬 + 값으로 거르기). */
function ColTh({ k, rows, sort, setSort, filter, setFilter, className, colSpan, rowSpan }: {
  k: ColKey; rows: NicInventoryRow[]; sort: Sort; setSort: (s: Sort) => void;
  filter: string | undefined; setFilter: (k: ColKey, v: string | undefined) => void;
  className?: string; colSpan?: number; rowSpan?: number;
}) {
  const col = COLS[k];
  const values = useMemo(() => [...new Set(rows.map(col.text))].sort((a, b) => compare(a, b)), [rows, col]);
  const active = sort.key === k;
  return (
    <th scope="col" colSpan={colSpan} rowSpan={rowSpan} title={col.title} className={cn(SHEET_TH, col.numeric && 'text-right', className)}
      aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger aria-label={`${col.label} 정렬·필터${filter ? ` — ${filter}` : ''}`}
          className={cn('inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:text-foreground',
            (active || filter) && 'text-primary')}>
          {col.label}
          {filter && <span className="max-w-28 truncate font-semibold">{filter}</span>}
          {active && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />)}
          <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={4} className={MENU}>
            {([[1, '오름차순', ArrowUp], [-1, '내림차순', ArrowDown]] as const).map(([dir, label, Icon]) => (
              <DropdownMenu.Item key={dir} className={cn(ITEM, active && sort.dir === dir && 'text-primary')}
                onSelect={() => setSort(active && sort.dir === dir ? { key: null, dir: 1 } : { key: k, dir })}>
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}
              </DropdownMenu.Item>
            ))}
            <DropdownMenu.Separator className="my-1 h-px bg-border" />
            <DropdownMenu.RadioGroup value={filter ?? ''} onValueChange={(v) => setFilter(k, v || undefined)}>
              {['', ...values].map((v) => (
                <DropdownMenu.RadioItem key={v || '__all'} value={v} className={cn(ITEM, 'data-[state=checked]:text-primary')}>
                  <span className="grid w-3.5 place-items-center">
                    <DropdownMenu.ItemIndicator><Check className="h-3.5 w-3.5" aria-hidden="true" /></DropdownMenu.ItemIndicator>
                  </span>
                  <span className="min-w-0 truncate">{v || '전체'}</span>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </th>
  );
}

function NicRow({ r, showNode, groupEnd }: { r: NicInventoryRow; showNode: boolean; groupEnd: boolean }) {
  const td = cn(SHEET_TD, 'py-1', !groupEnd && 'border-b-border/40');
  const tone = (...codes: string[]) => LEVEL_TEXT[flagLevel(r, ...codes) ?? 'ok'];
  return (
    <tr title={r.flags.map((f) => f.title).join(' · ') || undefined} className="hover:bg-secondary/40">
      <td className={cn(td, 'whitespace-nowrap font-medium')}>{showNode ? r.node : ''}</td>
      <td className={cn(td, 'whitespace-nowrap', tone('bond_mode'))} title={r.mode ?? undefined}>{r.bond ?? '—'}</td>
      <td className={cn(td, 'whitespace-nowrap')}>{r.iface}</td>
      <td className={cn(td, 'whitespace-nowrap', tone('vendor_diff'))}
        title={[r.pciVendor && `${r.pciVendor}:${r.pciDevice ?? ''}`, r.driver, r.driverVersion, r.firmware && `FW ${r.firmware}`, r.bus]
          .filter(Boolean).join(' · ') || undefined}>
        {r.vendor ?? '—'}
      </td>
      <td className={cn(td, 'border-l border-border whitespace-nowrap text-right tabular-nums', tone('ring_below_max'))}>{pair(r.ringRx, r.ringTx)}</td>
      <td className={cn(td, 'whitespace-nowrap text-right tabular-nums text-muted-foreground')}>{pair(r.ringRxMax, r.ringTxMax)}</td>
      <td className={cn(td, 'border-l border-border whitespace-nowrap text-right tabular-nums', tone('channel_below_max'))}>
        {r.channels ?? '—'}<span className="text-muted-foreground"> / {r.channelsMax ?? '—'}</span>
      </td>
      <td className={cn(td, 'border-l border-border whitespace-nowrap', tone('lacp_rate'))}>{r.bond ? r.lacpRate ?? '—' : ''}</td>
      <td className={cn(td, 'whitespace-nowrap', tone('hash_policy'))}>{r.bond ? r.hashPolicy ?? '—' : ''}</td>
      <td className={cn(td, 'text-right tabular-nums', tone('miimon_off'))}>{r.bond ? r.miimon ?? '—' : ''}</td>
      <td className={cn(td, 'whitespace-nowrap tabular-nums', tone('lacp_aggregator', 'lacp_no_partner'))}
        title={r.bond ? `활성 ${r.activeAggregatorId ?? '—'} · 상대 ${r.partnerMac ?? '—'}` : undefined}>
        {r.bond ? r.aggregatorId ?? '—' : ''}
      </td>
      <td className={cn(td, 'border-l border-border whitespace-nowrap text-xs')}>
        {r.changes.slice(0, 2).map((c) => (
          <span key={c.field} className="mr-1 rounded border border-border px-1 text-status-info">{changeText(c)}</span>
        ))}
        {r.changes.length > 2 && <span className="text-muted-foreground" title={r.changes.slice(2).map(changeText).join(' · ')}>+{r.changes.length - 2}</span>}
      </td>
      <td className={cn(td, 'whitespace-nowrap', isDown(r) ? 'font-semibold text-status-critical' : 'text-muted-foreground')}>
        {COLS.link.text(r)}
      </td>
    </tr>
  );
}

export function ManagerNicTab({ clusters }: { clusters: ManagerCluster[] }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const sorted = useMemo(() => sortClusters(clusters), [clusters]);
  const cluster = sorted.find((c) => c.id === params.get('cluster')) ?? sorted[0];
  const [live, setLive] = useState(true);
  const [q, setQ] = useState('');
  const [unfold, setUnfold] = useState(false);
  const [sort, setSort] = useState<Sort>({ key: null, dir: 1 });
  const [filters, setFilters] = useState<Partial<Record<ColKey, string>>>({});
  const inv = useNicInventory(cluster?.id ?? '', live);
  const data = inv.data;
  const all = useMemo(() => data?.rows ?? [], [data]);

  const pickCluster = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('cluster', id);
    setParams(next, { replace: true });
    setUnfold(false);
    setFilters({});
  };
  const setFilter = (k: ColKey, v: string | undefined) => setFilters((f) => ({ ...f, [k]: v }));

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const active = (Object.entries(filters) as [ColKey, string | undefined][]).filter(([, v]) => v != null);
    const list = all.filter((r) => (!needle || [r.node, r.iface, r.bond, r.vendor].some((v) => v?.toLowerCase().includes(needle)))
      && active.every(([k, v]) => COLS[k].text(r) === v));
    return sortRows(list, sort);
  }, [all, q, filters, sort]);
  const badNodes = useMemo(() => new Set(rows.filter(isProblem).map((r) => r.node)), [rows]);
  const shown = unfold ? rows : rows.filter((r) => badNodes.has(r.node));
  const folded = rows.length - shown.length;
  const foldedNodes = new Set(rows.filter((r) => !badNodes.has(r.node)).map((r) => r.node)).size;
  const grouped = !sort.key || sort.key === 'node';

  const exportCsv = () => {
    const head = ['Node', 'Bond', '모드', 'Iface', '제조사', 'PCI', '드라이버', 'FW', 'Ring RX', 'Ring TX', 'Ring RX 최대', 'Ring TX 최대',
      '채널', '채널 최대', 'LACP Rate', '해시', 'miimon', 'Agg', '변경', 'Link', '판정', '사유'];
    downloadCsv(`nic-${cluster?.name ?? 'cluster'}.csv`, buildCsv(head, rows.map((r) => [
      r.node, r.bond, r.mode, r.iface, r.vendor, r.pciVendor && `${r.pciVendor}:${r.pciDevice ?? ''}`, r.driver, r.firmware,
      r.ringRx, r.ringTx, r.ringRxMax, r.ringTxMax, r.channels, r.channelsMax, r.lacpRate, r.hashPolicy, r.miimon, r.aggregatorId,
      r.changes.map(changeText).join(' · '), COLS.link.text(r), r.level, r.flags.map((f) => f.title).join(' · '),
    ])));
  };

  if (!cluster) return <EmptyState title="등록된 클러스터 없음" />;
  const meta = data && [
    `노드 ${data.summary.nodes}`, `NIC ${data.summary.nics}`,
    data.reportedAt ? `${stamp(data.reportedAt)} 보고${live ? '' : ' · 갱신 멈춤'}` : null,
  ].filter(Boolean).join(' · ');
  const count = (code: string) => all.filter((r) => r.flags.some((f) => f.code === code)).length;
  const th = (k: ColKey, extra?: { className?: string; colSpan?: number; rowSpan?: number }) => (
    <ColTh k={k} rows={all} sort={sort} setSort={setSort} filter={filters[k]} setFilter={setFilter} {...extra} />
  );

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
            <button type="button" aria-pressed={live} onClick={() => setLive((v) => !v)}
              title={live ? '1분마다 다시 읽는 중 — 누르면 멈춤' : '갱신 멈춤 — 누르면 다시 실시간'}
              className={cn(BTN, live ? 'border-status-healthy bg-status-healthy/10 text-status-healthy hover:bg-status-healthy/15' : 'bg-secondary text-muted-foreground')}>
              <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', live ? 'animate-pulse bg-status-healthy motion-reduce:animate-none' : 'bg-muted-foreground')} />
              {live ? '실시간' : '멈춤'}
            </button>
            <Link to={serviceHref(cluster.id, 'nic')} className={BTN} title="서비스 구성 ▸ NIC 에서 SSH 로 지금 수집">수집</Link>
            <button type="button" className={BTN} onClick={exportCsv} disabled={!rows.length} title="보이는 행(검색·필터 적용) CSV" aria-label="CSV 내려받기">
              <Download className="h-3.5 w-3.5" aria-hidden="true" />CSV
            </button>
          </div>
        )}>
        {inv.isError ? (
          <EmptyState title="NIC 인벤토리를 읽지 못했습니다" action={{ label: '다시 시도', onClick: () => void inv.refetch() }} />
        ) : inv.isLoading ? (
          <div className="m-4 h-48 animate-pulse rounded-md bg-secondary" />
        ) : !all.length ? (
          <EmptyState title="NIC 보고 없음" action={{ label: 'SSH 로 수집', onClick: () => navigate(serviceHref(cluster.id, 'nic')) }} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    {th('node', { rowSpan: 2 })}
                    {th('bond', { rowSpan: 2 })}
                    {th('iface', { rowSpan: 2 })}
                    {th('vendor', { rowSpan: 2 })}
                    <th colSpan={2} scope="colgroup" className={cn(SHEET_TH, 'border-l border-border text-center')} title="ethtool -g ring 크기 RX / TX">Ring RX/TX</th>
                    {th('ch', { rowSpan: 2, className: 'border-l border-border' })}
                    <th colSpan={4} scope="colgroup" className={cn(SHEET_TH, 'border-l border-border text-center')}
                      title={`본딩 LACP 설정 — 기준 ${data?.expected.lacpRate ?? '—'} · ${data?.expected.hashPolicy ?? '—'}`}>LACP</th>
                    {th('chg', { rowSpan: 2, className: 'border-l border-border' })}
                    {th('link', { rowSpan: 2 })}
                  </tr>
                  <tr>
                    {th('ringCur', { className: 'border-l border-border' })}
                    {th('ringMax')}
                    {th('rate', { className: 'border-l border-border' })}
                    {th('hash')}
                    {th('miimon')}
                    {th('agg')}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => (
                    <NicRow key={`${r.node}/${r.iface}`} r={r} showNode={!grouped || shown[i - 1]?.node !== r.node}
                      groupEnd={!grouped || shown[i + 1]?.node !== r.node} />
                  ))}
                  {!shown.length && !folded && (
                    <tr><td colSpan={13} className={cn(SHEET_TD, 'py-6 text-center text-muted-foreground')}>검색 결과 없음</td></tr>
                  )}
                  {folded > 0 && (
                    <tr>
                      <td colSpan={13} className={SHEET_TD}>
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
              <span>Link down <b className="tabular-nums text-foreground">{all.filter(isDown).length}</b></span>
              <span>제조사 <b className="text-foreground">{data?.summary.vendors.join(' · ') || '—'}</b></span>
            </div>
          </>
        )}
      </MacCard>
    </div>
  );
}
