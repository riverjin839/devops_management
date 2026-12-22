// K8S MANAGER ▸ NIC 탭(`/manager?tab=nic&cluster=<id>`) — 클러스터 하나의 물리 NIC 인벤토리 시트.
// 2026-12-18 목업 「K8S MANAGER · NIC 점검」: 랜딩 패턴(뒤 빛 번짐 + 유리판) 위 시트 1장, 클러스터는 이름만 고르는 셀렉트,
// 열 = Node·Bond·Iface·제조사·Ring RX/TX(현재·최대)·채널·LACP(Rate·해시·miimon·Agg)·변경·Link. 문제 노드 먼저(노드 안은 bond0 부터),
// 정상 노드는 접는다. 머리글을 누르면 그 열의 셀렉트 — 정렬과 값으로 거르기. 늘 마지막 보고를 보이고(1분마다 조용히 갱신),
// 「변경」은 가장 최근 일 스냅샷(매일 00:30 KST) 대비.
// 시트 안 「전체 | DIFF」 탭 — DIFF 는 Ring·채널·LACP 설정이 같은 NIC 를 한 줄로 묶어 설정이 몇 갈래인지 보인다.
// 줄을 누르면 전체 탭이 그 묶음만 보인다.
import { useMemo, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowDown, ArrowUp, Check, ChevronDown, Download, Radar, Search, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { cn, formatRelativeTime } from '@/lib/utils';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { NIC_GLOW_BG } from '@/lib/landing';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common/EmptyState';
import { NicCollectModal } from '@/components/versions';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useNicInventory } from '@/hooks/useNicWatch';
import { BTN_ICON, SHEET_TD, SHEET_TH, sortClusters } from './shared';
import type { ManagerCluster, NicInventoryRow, NicLevel } from '@/types';
import { fieldClass } from '@/components/ui/input';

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

/** DIFF 묶음 키 — 본딩·제조사·Ring·채널·LACP 설정이 모두 같으면 한 묶음. */
const groupKey = (r: NicInventoryRow) => [r.bond, r.vendor, r.ringRx, r.ringTx, r.ringRxMax, r.ringTxMax, r.channels, r.channelsMax,
  r.bond ? r.lacpRate : null, r.bond ? r.hashPolicy : null, r.bond ? r.miimon : null].map((v) => v ?? '').join('|');

interface NicGroup { key: string; first: NicInventoryRow; rows: NicInventoryRow[]; nodes: string[] }

function groupRows(rows: NicInventoryRow[]): NicGroup[] {
  const map = new Map<string, NicGroup>();
  for (const r of [...rows].sort(byPlace)) {
    const key = groupKey(r);
    const g = map.get(key) ?? { key, first: r, rows: [], nodes: [] };
    g.rows.push(r);
    if (!g.nodes.includes(r.node)) g.nodes.push(r.node);
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.rows.length - a.rows.length || byPlace(a.first, b.first));
}

/** prod-w-01, 02, 03, 05 → [prod-w-01~03, prod-w-05] — 이름 끝 숫자가 이어지는 구간을 한 줄로. */
function nodeRuns(nodes: string[]): string[] {
  const byPrefix = new Map<string, string[]>();
  const out: string[] = [];
  for (const n of nodes) {
    const m = /^(.*?)(\d+)$/.exec(n);
    if (!m) { out.push(n); continue; }
    byPrefix.set(m[1], [...(byPrefix.get(m[1]) ?? []), m[2]]);
  }
  for (const [prefix, nums] of byPrefix) {
    nums.sort((a, b) => Number(a) - Number(b));
    let start = nums[0];
    nums.forEach((n, i) => {
      if (Number(nums[i + 1]) === Number(n) + 1) return;
      out.push(prefix + (start === n ? n : `${start}~${n}`));
      start = nums[i + 1];
    });
  }
  return out;
}

const ITEM = 'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground outline-none data-[highlighted]:bg-secondary';
const MENU = 'z-50 max-h-[60vh] min-w-40 overflow-y-auto rounded-xl border border-border bg-card p-1 text-sm shadow-md';
const INPUT = cn(fieldClass, 'h-8 px-2.5');

function ClusterPicker({ clusters, value, onChange }: { clusters: ManagerCluster[]; value: ManagerCluster | undefined; onChange: (id: string) => void }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger aria-label={`클러스터 선택 — ${value?.name ?? ''}`}
        className="inline-flex h-8 min-w-0 max-w-64 items-center gap-2 rounded-xl border border-border bg-card px-2.5 text-sm font-semibold text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary">
        <span className="truncate">{value?.name ?? '클러스터'}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={cn(MENU, 'min-w-[var(--radix-dropdown-menu-trigger-width)] bg-card/40 backdrop-blur-md')}>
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

const BORDER_L = 'border-l border-border';

/** DIFF 탭 — 전체 시트와 같은 열, 한 줄 = 설정 묶음 하나. Node 칸은 이어지는 번호를 한 줄로 접고 ⌄ 로 전부 펼친다. */
function DiffTable({ groups, picked, onPick }: { groups: NicGroup[]; picked: string | null; onPick: (key: string) => void }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const th = (label: string, title?: string, extra?: string, rowSpan?: number) => (
    <th scope="col" rowSpan={rowSpan} title={title} className={cn(SHEET_TH, extra)}>{label}</th>
  );
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr>
          {th('Node', '묶음에 든 노드 — 이어지는 번호는 한 줄로', undefined, 2)}
          {th('Bond', COLS.bond.title, undefined, 2)}
          {th('Iface', '묶음에 든 인터페이스', undefined, 2)}
          {th('제조사', COLS.vendor.title, undefined, 2)}
          <th colSpan={2} scope="colgroup" className={cn(SHEET_TH, BORDER_L, 'text-center')}>Ring RX/TX</th>
          {th('채널', COLS.ch.title, cn(BORDER_L, 'text-right'), 2)}
          <th colSpan={4} scope="colgroup" className={cn(SHEET_TH, BORDER_L, 'text-center')}>LACP</th>
          {th('변경', '가장 최근 일 스냅샷 대비 바뀐 NIC 수', BORDER_L, 2)}
          {th('Link', '링크 down 인 NIC 수', undefined, 2)}
        </tr>
        <tr>
          {th('현재', COLS.ringCur.title, cn(BORDER_L, 'text-right'))}
          {th('최대', COLS.ringMax.title, 'text-right')}
          {th('Rate', COLS.rate.title, BORDER_L)}
          {th('해시', COLS.hash.title)}
          {th('miimon', COLS.miimon.title, 'text-right')}
          {th('Agg', COLS.agg.title)}
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => {
          const r = g.first;
          const td = cn(SHEET_TD, 'py-1 whitespace-nowrap');
          const tone = (...codes: string[]) => LEVEL_TEXT[flagLevel(r, ...codes) ?? 'ok'];
          const runs = nodeRuns(g.nodes);
          const expanded = open.has(g.key);
          const aggs = [...new Set(g.rows.map((x) => x.aggregatorId ?? '—'))].sort((a, b) => compare(a, b));
          const aggBad = g.rows.some((x) => flagLevel(x, 'lacp_aggregator', 'lacp_no_partner'));
          const changed = g.rows.filter((x) => x.changes.length).length;
          const down = g.rows.filter(isDown).length;
          const on = picked === g.key;
          return (
            <tr key={g.key} onClick={() => onPick(g.key)} title={`노드 ${g.nodes.length} · NIC ${g.rows.length}`}
              className={cn('cursor-pointer hover:bg-secondary/40', on && 'bg-primary/10')}>
              <td className={cn(SHEET_TD, 'py-1 align-top font-medium')}>
                <div className="flex items-start gap-1.5">
                  <div className="whitespace-nowrap">
                    {(expanded ? g.nodes : runs).map((n) => <div key={n}>{n}</div>)}
                  </div>
                  {runs.length < g.nodes.length && (
                    <button type="button" aria-expanded={expanded} title={expanded ? '접기' : `전체 ${g.nodes.length}대 펼침`}
                      aria-label={expanded ? '접기' : `전체 ${g.nodes.length}대 펼침`}
                      onClick={(e) => { e.stopPropagation(); toggle(g.key); }}
                      className="mt-0.5 rounded text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </td>
              <td className={td}>
                <button type="button" aria-pressed={on} title="이 묶음만 전체 탭에서 보기"
                  className="rounded hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {r.bond ?? '—'}
                </button>
              </td>
              <td className={td}>{[...new Set(g.rows.map((x) => x.iface))].sort((a, b) => compare(a, b)).join(', ')}</td>
              <td className={cn(td, tone('vendor_diff'))}>{r.vendor ?? '—'}</td>
              <td className={cn(td, BORDER_L, 'text-right tabular-nums', tone('ring_below_max'))}>{pair(r.ringRx, r.ringTx)}</td>
              <td className={cn(td, 'text-right tabular-nums text-muted-foreground')}>{pair(r.ringRxMax, r.ringTxMax)}</td>
              <td className={cn(td, BORDER_L, 'text-right tabular-nums', tone('channel_below_max'))}>
                {r.channels ?? '—'}<span className="text-muted-foreground"> / {r.channelsMax ?? '—'}</span>
              </td>
              <td className={cn(td, BORDER_L, tone('lacp_rate'))}>{r.bond ? r.lacpRate ?? '—' : ''}</td>
              <td className={cn(td, tone('hash_policy'))}>{r.bond ? r.hashPolicy ?? '—' : ''}</td>
              <td className={cn(td, 'text-right tabular-nums', tone('miimon_off'))}>{r.bond ? r.miimon ?? '—' : ''}</td>
              <td className={cn(td, 'tabular-nums', aggBad && 'font-semibold text-status-critical')}>{r.bond ? aggs.join(', ') : ''}</td>
              <td className={cn(td, BORDER_L, 'text-status-info')}>{changed ? `${changed}건` : ''}</td>
              <td className={cn(td, down ? 'font-semibold text-status-critical' : 'text-muted-foreground')}>{down ? `down ${down}` : 'up'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ManagerNicTab({ clusters }: { clusters: ManagerCluster[] }) {
  const [params, setParams] = useSearchParams();
  const sorted = useMemo(() => sortClusters(clusters), [clusters]);
  const cluster = sorted.find((c) => c.id === params.get('cluster')) ?? sorted[0];
  const [collectOpen, setCollectOpen] = useState(false);
  const { canOperate, withHint, ariaWithHint } = useCanOperate(cluster?.id);
  const [q, setQ] = useState('');
  const [unfold, setUnfold] = useState(false);
  const [sort, setSort] = useState<Sort>({ key: null, dir: 1 });
  const [filters, setFilters] = useState<Partial<Record<ColKey, string>>>({});
  const [view, setView] = useState<'all' | 'diff'>('all');
  const [group, setGroup] = useState<string | null>(null);
  const inv = useNicInventory(cluster?.id ?? '');
  const data = inv.data;
  const all = useMemo(() => data?.rows ?? [], [data]);

  const pickCluster = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('cluster', id);
    setParams(next, { replace: true });
    setUnfold(false);
    setFilters({});
    setGroup(null);
  };
  const setFilter = (k: ColKey, v: string | undefined) => setFilters((f) => ({ ...f, [k]: v }));

  const groups = useMemo(() => groupRows(all), [all]);
  const picked = groups.find((g) => g.key === group) ?? null;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const active = (Object.entries(filters) as [ColKey, string | undefined][]).filter(([, v]) => v != null);
    const list = all.filter((r) => (!needle || [r.node, r.iface, r.bond, r.vendor].some((v) => v?.toLowerCase().includes(needle)))
      && active.every(([k, v]) => COLS[k].text(r) === v) && (!picked || groupKey(r) === picked.key));
    return sortRows(list, sort);
  }, [all, q, filters, sort, picked]);
  const badNodes = useMemo(() => new Set(rows.filter(isProblem).map((r) => r.node)), [rows]);
  const shown = unfold || picked ? rows : rows.filter((r) => badNodes.has(r.node));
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
  const pickGroup = (key: string) => { setGroup(key); setView('all'); };
  const tab = (v: 'all' | 'diff', label: string, title?: string, extra?: number) => (
    <button type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} title={title}
      className={cn('-mb-px h-8 border-b-2 px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        view === v ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
      {label}{extra != null && <span className="ml-1 font-normal tabular-nums text-muted-foreground">{extra}</span>}
    </button>
  );
  const count = (code: string) => all.filter((r) => r.flags.some((f) => f.code === code)).length;
  const th = (k: ColKey, extra?: { className?: string; colSpan?: number; rowSpan?: number }) => (
    <ColTh k={k} rows={all} sort={sort} setSort={setSort} filter={filters[k]} setFilter={setFilter} {...extra} />
  );

  return (
    <>
    <div className="relative isolate">
      <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-[6%] -top-4 bottom-0 -z-10 blur-[10px]', NIC_GLOW_BG)} />
      <MacCard rootClassName="border-card/80 bg-card/70 backdrop-blur-lg backdrop-saturate-150" bodyPadding="p-0"
        actions={(
          <div className="flex w-full flex-wrap items-center gap-2">
            <ClusterPicker clusters={sorted} value={cluster} onChange={pickCluster} />
            <div role="tablist" aria-label="NIC 보기" className="flex items-center">
              {tab('all', '전체')}
              {tab('diff', 'DIFF', 'Ring·채널·LACP 설정이 같은 NIC 묶음', all.length ? groups.length : undefined)}
            </div>
            <span className="flex-1" />
            <label className={cn('relative', view === 'diff' && 'hidden')}>
              <span className="sr-only">노드·인터페이스 검색</span>
              <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="노드·Iface·제조사" className={cn(INPUT, 'w-44 pl-7')} />
            </label>
            {data?.reportedAt && (
              <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground" title="마지막 보고">{formatRelativeTime(data.reportedAt)}</span>
            )}
            <div className="flex items-center gap-1.5">
              <button type="button" className={BTN_ICON} disabled={!canOperate} onClick={() => setCollectOpen(true)}
                title={withHint('수집 — SSH')} aria-label={ariaWithHint('수집')}>
                <Radar className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" className={BTN_ICON} onClick={exportCsv} disabled={!rows.length} title="CSV 내려받기 — 보이는 행" aria-label="CSV 내려받기">
                <Download className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}>
        {inv.isError ? (
          <EmptyState title="NIC 인벤토리를 읽지 못했습니다" action={{ label: '다시 시도', onClick: () => void inv.refetch() }} />
        ) : inv.isLoading ? (
          <div className="m-4 h-48 animate-pulse rounded-xl bg-secondary" />
        ) : !all.length ? (
          <EmptyState title="NIC 보고 없음" action={canOperate ? { label: 'SSH 로 수집', onClick: () => setCollectOpen(true) } : undefined} />
        ) : view === 'diff' ? (
          <div className="overflow-x-auto">
            <DiffTable groups={groups} picked={picked?.key ?? null} onPick={pickGroup} />
          </div>
        ) : (
          <>
            {picked && (
              <div className="flex items-center gap-2 border-b border-border bg-primary/5 px-4 py-1.5 text-xs text-muted-foreground">
                <span>설정 묶음</span>
                <span className="min-w-0 truncate text-foreground">
                  {[picked.first.bond ?? '—', picked.first.vendor ?? '—', `Ring ${pair(picked.first.ringRx, picked.first.ringTx)}`,
                    `채널 ${pair(picked.first.channels, picked.first.channelsMax)}`,
                    picked.first.bond && [picked.first.lacpRate, picked.first.hashPolicy, `miimon ${picked.first.miimon ?? '—'}`].join(' · ')]
                    .filter(Boolean).join(' · ')} — NIC {picked.rows.length}
                </span>
                <button type="button" onClick={() => setGroup(null)} aria-label="묶음 해제" title="묶음 해제"
                  className="rounded text-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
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
    {/* 유리판(backdrop-filter) 안에 두면 fixed 가 카드 기준이 되므로 밖에 둔다. */}
    <NicCollectModal key={cluster.id} open={collectOpen} clusterId={cluster.id} onClose={() => setCollectOpen(false)} />
    </>
  );
}
