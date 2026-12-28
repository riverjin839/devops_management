// K8S MANAGER ▸ NIC 탭(`/manager?tab=nic&cluster=<id>`) — 클러스터 하나의 물리 NIC 인벤토리 시트.
// 2026-12-18 목업 「K8S MANAGER · NIC 점검」: 랜딩 패턴(뒤 빛 번짐 + 유리판) 위 시트 1장, 클러스터는 이름만 고르는 셀렉트,
// 열 = Node·Bond·Iface·제조사·Ring RX/TX(현재·최대)·채널·LACP(Rate·해시·miimon·Agg)·변경·Link. 문제 노드 먼저(노드 안은 bond0 부터),
// 정상 노드는 접는다. 머리글을 누르면 그 열의 셀렉트 — 정렬과 값으로 거르기. 늘 마지막 보고를 보이고(1분마다 조용히 갱신),
// 「변경」은 가장 최근 일 스냅샷(매일 00:30 KST) 대비.
// 시트 안 「전체 | DIFF」 탭 — DIFF 는 Ring·채널·LACP 설정이 같은 NIC 를 한 줄로 묶어 설정이 몇 갈래인지 보인다.
// 머리글 셀렉트(정렬·거르기)와 검색은 두 탭이 함께 쓴다 — DIFF 는 걸러진 NIC 만으로 묶는다. 묶음 줄의 튜닝 아이콘은 묶음 전체(`/nic-tune/group`).
// 줄을 누르면 그 자리에서 소속 NIC 를 펼친다. 노드·Iface 가 많아도 칸은 한 줄(「외 N」)로 줄여 폭이 늘지 않는다(전체는 hover·펼침).
// 튜닝 아이콘은 Iface 줄마다 — 새 창(`/nic-tune/popup`)에서 SSH 로 Ring·채널을 바꾼다.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowDown, ArrowUp, Check, ChevronDown, Download, Radar, Search, SlidersHorizontal } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { cn, formatRelativeTime, formatNumber } from '@/lib/utils';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { handOverGroup, onRecollected } from '@/lib/nicTune';
import { collectPopupFeatures } from '@/lib/popupRect';
import { NIC_GLOW_BG } from '@/lib/landing';
import { MacCard } from '@/components/ui/MacCard';
import { useToast } from '@/components/common/Toast';
import { EmptyState } from '@/components/common/EmptyState';
import { NicCollectModal } from '@/components/versions';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useNicInventory } from '@/hooks/useNicWatch';
import { BTN_ICON, SHEET_TD, SHEET_TH, sortClusters } from './shared';
import type { ManagerCluster, NicInventoryRow, NicLevel } from '@/types';
import { fieldClass } from '@/components/ui/input';

type ColKey = 'node' | 'ip' | 'bond' | 'iface' | 'vendor' | 'ringCur' | 'ringMax' | 'ch' | 'rate' | 'hash' | 'miimon' | 'agg' | 'chg' | 'link';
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

const pair = (a: number | null, b: number | null) => (a == null && b == null ? '—' : `${formatNumber(a)} / ${formatNumber(b)}`);
const changeText = (c: NicInventoryRow['changes'][number]) =>
  c.field === 'iface' ? '새 NIC' : `${c.label} ${c.from ?? '—'}→${c.to ?? '—'}`;
const isDown = (r: NicInventoryRow) => !!r.operstate && r.operstate !== 'up';

const COLS: Record<ColKey, Col> = {
  node: { label: 'Node', title: '노드', sort: (r) => r.node, text: (r) => r.node },
  ip: { label: 'IP', title: '노드 IP — SSH 접속 주소', sort: (r) => r.hostIp, text: (r) => r.hostIp ?? '—' },
  bond: { label: 'Bond', title: '상위 본딩 — 노드 안에서 bond0 부터. 모드는 칸 hover', sort: (r) => r.bond, text: (r) => r.bond ?? r.upper ?? '—' },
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

/** LACP 칸이 비는 이유 — 상위가 아예 없으면 undefined. */
const lacpBlank = (r: NicInventoryRow) =>
  r.upper ? `상위 ${r.upper} — ${r.upperError ?? 'LACP 를 읽지 못함(브리지, 수집에서 제외된 본딩, 또는 SSH 로 수집하지 않은 team·OVS)'}` : undefined;
const bondTitle = (r: NicInventoryRow) =>
  [r.mode, r.lagDriver, r.lagAt && `SSH ${formatRelativeTime(r.lagAt)}`].filter(Boolean).join(' · ') || lacpBlank(r);
const aggTitle = (r: NicInventoryRow) =>
  !r.bond ? undefined : r.lagDriver ? `상대 ${r.partnerMac ?? '—'}` : `활성 ${r.activeAggregatorId ?? '—'} · 상대 ${r.partnerMac ?? '—'}`;

/** DIFF 묶음 키 — 본딩·제조사·Ring·채널·LACP 설정이 모두 같으면 한 묶음. */
const groupKey = (r: NicInventoryRow) => [r.bond, r.upper, r.lagDriver, r.vendor, r.ringRx, r.ringTx, r.ringRxMax, r.ringTxMax, r.channels, r.channelsMax,
  r.bond ? r.lacpRate : null, r.bond ? r.hashPolicy : null, r.bond ? r.miimon : null].map((v) => v ?? '').join('|');

interface NicGroup { key: string; first: NicInventoryRow; rows: NicInventoryRow[]; nodes: string[] }

/** 묶음을 정렬할 때 대표 줄 — 변경·Link 는 묶음 안에서 갈리므로 가장 눈에 띄는 줄. */
function groupFace(g: NicGroup, key: ColKey): NicInventoryRow {
  if (key === 'chg') return g.rows.reduce((m, r) => (r.changes.length > m.changes.length ? r : m), g.first);
  return (key === 'link' && g.rows.find(isDown)) || g.first;
}

function groupRows(rows: NicInventoryRow[], sort: Sort): NicGroup[] {
  const map = new Map<string, NicGroup>();
  for (const r of [...rows].sort(byPlace)) {
    const key = groupKey(r);
    const g = map.get(key) ?? { key, first: r, rows: [], nodes: [] };
    g.rows.push(r);
    if (!g.nodes.includes(r.node)) g.nodes.push(r.node);
    map.set(key, g);
  }
  const groups = [...map.values()].sort((a, b) => b.rows.length - a.rows.length || byPlace(a.first, b.first));
  const { key } = sort;
  if (!key) return groups;
  const owner = new Map(groups.map((g) => [groupFace(g, key), g]));
  return sortRows([...owner.keys()], sort).map((r) => owner.get(r)!);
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

/** 앞 `n` 개만 보이고 나머지는 「외 N」 — 묶음이 커도 칸 폭이 늘지 않게. */
const brief = (list: string[], n: number) => (list.length > n ? `${list.slice(0, n).join(', ')} 외 ${list.length - n}` : list.join(', '));

/** 긴 이름은 앞을 줄인다 — 노드 이름은 끝 번호로 구분된다. */
const tail = (name: string, n = 24) => (name.length > n ? `…${name.slice(1 - n)}` : name);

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

interface TuneProps { canOperate: boolean; withHint: (t: string) => string; ariaWithHint: (l: string) => string; onTune: (r: NicInventoryRow) => void; onTuneGroup: (g: NicGroup) => void }

/** `group` 이 있으면 묶음 전체 튜닝. */
function TuneCell({ r, className, tune, group }: { r: NicInventoryRow; className: string; tune: TuneProps; group?: NicGroup }) {
  const room = !!flagLevel(r, 'ring_below_max', 'channel_below_max');
  const what = group ? `묶음 튜닝(NIC ${formatNumber(group.rows.length)})` : '튜닝';
  return (
    <td className={cn(className, 'text-center')}>
      <button type="button" disabled={!tune.canOperate}
        onClick={(e) => { e.stopPropagation(); if (group) tune.onTuneGroup(group); else tune.onTune(r); }}
        title={tune.withHint(room ? `${what} — 최대보다 작음` : what)} aria-label={tune.ariaWithHint(group ? `${r.node} ${r.iface} ${what}` : `${r.node} ${r.iface} 튜닝`)}
        className={cn('inline-flex h-7 w-7 items-center justify-center rounded-xl border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
          room ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90' : 'border-border bg-card text-muted-foreground hover:bg-secondary')}>
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </td>
  );
}

/** `inGroup` — DIFF 묶음 안의 줄: 노드 이름을 들여 쓰고 IP 를 같은 칸에 붙인다. */
function NicRow({ r, showNode, groupEnd, tune, inGroup = false }: {
  r: NicInventoryRow; showNode: boolean; groupEnd: boolean; tune: TuneProps; inGroup?: boolean;
}) {
  const td = cn(SHEET_TD, 'py-1', inGroup && 'px-2', !groupEnd && 'border-b-border/40');
  const tone = (...codes: string[]) => LEVEL_TEXT[flagLevel(r, ...codes) ?? 'ok'];
  return (
    <tr title={r.flags.map((f) => f.title).join(' · ') || undefined} className="hover:bg-row-hover">
      <td className={cn(td, 'whitespace-nowrap', inGroup ? 'pl-9' : 'font-medium')} title={inGroup ? r.node : undefined}>
        {showNode && (inGroup ? tail(r.node) : r.node)}
      </td>
      <td className={cn(td, 'whitespace-nowrap font-mono text-xs')}>{showNode ? r.hostIp ?? '—' : ''}</td>
      <td className={cn(td, 'whitespace-nowrap', tone('bond_mode'), !r.bond && 'text-muted-foreground')} title={bondTitle(r)}>
        {COLS.bond.text(r)}
      </td>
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
      <TuneCell r={r} className={td} tune={tune} />
      <td className={cn(td, 'border-l border-border whitespace-nowrap', tone('lacp_rate'))} title={lacpBlank(r)}>{r.bond || r.upper ? r.lacpRate ?? '—' : ''}</td>
      <td className={cn(td, 'whitespace-nowrap', tone('hash_policy'))}>{r.bond || r.upper ? r.hashPolicy ?? '—' : ''}</td>
      <td className={cn(td, 'text-right tabular-nums', tone('miimon_off'))}>{r.bond || r.upper ? r.miimon ?? '—' : ''}</td>
      <td className={cn(td, 'whitespace-nowrap tabular-nums', tone('lacp_aggregator', 'lacp_no_partner'))}
        title={aggTitle(r)}>
        {r.bond || r.upper ? r.aggregatorId ?? '—' : ''}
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

const GROUP_PAGE = 20;
type HeadCell = (k: ColKey, extra?: { className?: string; colSpan?: number; rowSpan?: number }) => ReactNode;

/** DIFF 탭 — 한 줄 = 설정 묶음 하나. 누르면 소속 NIC 가 아래로 펼쳐진다(큰 묶음은 20개씩). */
function DiffTable({ groups, tune, th }: { groups: NicGroup[]; tune: TuneProps; th: HeadCell }) {
  /** 펼친 묶음 → 보이는 NIC 수. */
  const [open, setOpen] = useState<Record<string, number>>({});
  const show = (key: string, n: number) => setOpen((o) => ({ ...o, [key]: n }));
  const head = (k: ColKey, className?: string, rowSpan?: number) => th(k, { className: cn('px-2', className), rowSpan });
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr>
          {head('node', undefined, 2)}
          <th scope="col" rowSpan={2} title="묶음에 든 노드 수 — 펼친 줄은 IP" className={cn(SHEET_TH, 'px-2')}>노드</th>
          {head('bond', undefined, 2)}
          {head('iface', undefined, 2)}
          {head('vendor', undefined, 2)}
          <th colSpan={2} scope="colgroup" className={cn(SHEET_TH, BORDER_L, 'text-center')}>Ring RX/TX</th>
          {head('ch', BORDER_L, 2)}
          <th scope="col" rowSpan={2} title="Ring·채널 튜닝 — 묶음 전체 또는 펼친 NIC 하나, 새 창" className={cn(SHEET_TH, 'px-2 text-center')}>튜닝</th>
          <th colSpan={4} scope="colgroup" className={cn(SHEET_TH, BORDER_L, 'text-center')}>LACP</th>
          {head('chg', BORDER_L, 2)}
          {head('link', undefined, 2)}
        </tr>
        <tr>
          {head('ringCur', BORDER_L)}
          {head('ringMax')}
          {head('rate', BORDER_L)}
          {head('hash')}
          {head('miimon')}
          {head('agg')}
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => {
          const r = g.first;
          const td = cn(SHEET_TD, 'px-2 py-1 whitespace-nowrap');
          const tone = (...codes: string[]) => LEVEL_TEXT[flagLevel(r, ...codes) ?? 'ok'];
          const limit = open[g.key] ?? 0;
          const expanded = limit > 0;
          const runs = nodeRuns(g.nodes).length;
          const ifaces = [...new Set(g.rows.map((x) => x.iface))].sort((a, b) => compare(a, b));
          const aggs = [...new Set(g.rows.map((x) => x.aggregatorId ?? '—'))].sort((a, b) => compare(a, b));
          const aggBad = g.rows.some((x) => flagLevel(x, 'lacp_aggregator', 'lacp_no_partner'));
          const changed = g.rows.filter((x) => x.changes.length).length;
          const down = g.rows.filter(isDown).length;
          return (
            <Fragment key={g.key}>
            <tr onClick={() => show(g.key, expanded ? 0 : GROUP_PAGE)} title={`노드 ${formatNumber(g.nodes.length)} · NIC ${formatNumber(g.rows.length)}`}
              className={cn('cursor-pointer hover:bg-secondary/40', expanded && 'bg-primary/10')}>
              <td className={cn(td, 'max-w-56 font-medium')} title={g.nodes.join(', ')}>
                <button type="button" aria-expanded={expanded}
                  className="flex min-h-6 max-w-full items-center gap-1.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground', !expanded && '-rotate-90')} aria-hidden="true" />
                  <span className="truncate">{tail(nodeRuns(g.nodes)[0])}{runs > 1 && ` 외 ${runs - 1}`}</span>
                </button>
              </td>
              <td className={cn(td, 'tabular-nums text-muted-foreground')}>{formatNumber(g.nodes.length)}대</td>
              <td className={cn(td, !r.bond && 'text-muted-foreground')} title={bondTitle(r)}>{COLS.bond.text(r)}</td>
              <td className={cn(td, 'max-w-40 truncate')} title={ifaces.join(', ')}>{brief(ifaces, 2)}</td>
              <td className={cn(td, tone('vendor_diff'))}>{r.vendor ?? '—'}</td>
              <td className={cn(td, BORDER_L, 'text-right tabular-nums', tone('ring_below_max'))}>{pair(r.ringRx, r.ringTx)}</td>
              <td className={cn(td, 'text-right tabular-nums text-muted-foreground')}>{pair(r.ringRxMax, r.ringTxMax)}</td>
              <td className={cn(td, BORDER_L, 'text-right tabular-nums', tone('channel_below_max'))}>
                {r.channels ?? '—'}<span className="text-muted-foreground"> / {r.channelsMax ?? '—'}</span>
              </td>
              <TuneCell r={r} className={td} tune={tune} group={g} />
              <td className={cn(td, BORDER_L, tone('lacp_rate'))} title={lacpBlank(r)}>{r.bond || r.upper ? r.lacpRate ?? '—' : ''}</td>
              <td className={cn(td, tone('hash_policy'))}>{r.bond || r.upper ? r.hashPolicy ?? '—' : ''}</td>
              <td className={cn(td, 'text-right tabular-nums', tone('miimon_off'))}>{r.bond || r.upper ? r.miimon ?? '—' : ''}</td>
              <td className={cn(td, 'tabular-nums', aggBad && 'font-semibold text-status-critical')}>{r.bond ? brief(aggs.map(String), 2) : ''}</td>
              <td className={cn(td, BORDER_L, 'text-status-info')}>{changed ? `${formatNumber(changed)}건` : ''}</td>
              <td className={cn(td, down ? 'font-semibold text-status-critical' : 'text-muted-foreground')}>{down ? `down ${formatNumber(down)}` : 'up'}</td>
            </tr>
            {g.rows.slice(0, limit).map((x, i) => (
              <NicRow key={`${x.node}/${x.iface}`} r={x} showNode={g.rows[i - 1]?.node !== x.node} groupEnd tune={tune} inGroup />
            ))}
            {expanded && g.rows.length > limit && (
              <tr>
                <td colSpan={15} className={cn(SHEET_TD, 'pl-9')}>
                  <button type="button" onClick={() => show(g.key, limit + GROUP_PAGE * 5)}
                    className="rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    나머지 {formatNumber(g.rows.length - limit)} ▸
                  </button>
                </td>
              </tr>
            )}
            </Fragment>
          );
        })}
        {!groups.length && <tr><td colSpan={15} className={cn(SHEET_TD, 'py-6 text-center text-muted-foreground')}>검색 결과 없음</td></tr>}
      </tbody>
    </table>
  );
}

export function ManagerNicTab({ clusters }: { clusters: ManagerCluster[] }) {
  const [params, setParams] = useSearchParams();
  const sorted = useMemo(() => sortClusters(clusters), [clusters]);
  const cluster = sorted.find((c) => c.id === params.get('cluster')) ?? sorted[0];
  const toast = useToast();
  const [collectOpen, setCollectOpen] = useState(false);
  const { canOperate, withHint, ariaWithHint } = useCanOperate(cluster?.id);
  const [q, setQ] = useState('');
  const [unfold, setUnfold] = useState(false);
  const [sort, setSort] = useState<Sort>({ key: null, dir: 1 });
  const [filters, setFilters] = useState<Partial<Record<ColKey, string>>>({});
  const [view, setView] = useState<'all' | 'diff'>('all');
  const qc = useQueryClient();
  useEffect(() => onRecollected((id) => void qc.invalidateQueries({ queryKey: ['nic-watch', 'inventory', id] })), [qc]);
  const inv = useNicInventory(cluster?.id ?? '');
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
    const list = all.filter((r) => (!needle || [r.node, r.hostIp, r.iface, r.bond ?? r.upper, r.vendor].some((v) => v?.toLowerCase().includes(needle)))
      && active.every(([k, v]) => COLS[k].text(r) === v));
    return sortRows(list, sort);
  }, [all, q, filters, sort]);
  const groups = useMemo(() => groupRows(rows, sort), [rows, sort]);
  const badNodes = useMemo(() => new Set(rows.filter(isProblem).map((r) => r.node)), [rows]);
  const shown = unfold ? rows : rows.filter((r) => badNodes.has(r.node));
  const folded = rows.length - shown.length;
  const foldedNodes = new Set(rows.filter((r) => !badNodes.has(r.node)).map((r) => r.node)).size;
  const grouped = !sort.key || sort.key === 'node';

  const exportCsv = () => {
    const head = ['Node', 'IP', 'Bond', '모드', 'Iface', '제조사', 'PCI', '드라이버', 'FW', 'Ring RX', 'Ring TX', 'Ring RX 최대', 'Ring TX 최대',
      '채널', '채널 최대', 'LACP Rate', '해시', 'miimon', 'Agg', '변경', 'Link', '판정', '사유'];
    downloadCsv(`nic-${cluster?.name ?? 'cluster'}.csv`, buildCsv(head, rows.map((r) => [
      r.node, r.hostIp, r.bond ?? r.upper, r.mode, r.iface, r.vendor, r.pciVendor && `${r.pciVendor}:${r.pciDevice ?? ''}`, r.driver, r.firmware,
      r.ringRx, r.ringTx, r.ringRxMax, r.ringTxMax, r.channels, r.channelsMax, r.lacpRate, r.hashPolicy, r.miimon, r.aggregatorId,
      r.changes.map(changeText).join(' · '), COLS.link.text(r), r.level, r.flags.map((f) => f.title).join(' · '),
    ])));
  };

  if (!cluster) return <EmptyState title="등록된 클러스터 없음" />;
  const openTune = (r: NicInventoryRow) => {
    const query = new URLSearchParams({ cluster: cluster.id, node: r.node, iface: r.iface, ip: r.hostIp ?? '' });
    openWindow(`/nic-tune/popup?${query}`, `nic_tune_${r.node}_${r.iface}`);
  };
  const openTuneGroup = (g: NicGroup) => {
    const { ringRxMax, ringTxMax, channelsMax } = g.first;
    const key = handOverGroup({ ringRxMax, ringTxMax, channelsMax,
      targets: g.rows.map((r) => ({ node: r.node, iface: r.iface, ip: r.hostIp, bond: r.bond ?? r.upper, ringRx: r.ringRx, ringTx: r.ringTx, channels: r.channels })) });
    openWindow(`/nic-tune/group?${new URLSearchParams({ cluster: cluster.id, key })}`, `nic_tune_group_${key}`);
  };
  const openWindow = (url: string, name: string) => {
    if (!window.open(url, name, collectPopupFeatures())) toast.error('튜닝 창을 열지 못함', '브라우저가 팝업을 막았습니다 — 주소창에서 이 사이트의 팝업을 허용하세요');
  };
  const tune: TuneProps = { canOperate, withHint, ariaWithHint, onTune: openTune, onTuneGroup: openTuneGroup };
  const tab = (v: 'all' | 'diff', label: string, title?: string, extra?: number) => (
    <button type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} title={title}
      className={cn('-mb-px h-8 border-b-2 px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        view === v ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
      {label}{extra != null && <span className="ml-1 font-normal tabular-nums text-muted-foreground">{extra}</span>}
    </button>
  );
  const count = (code: string) => all.filter((r) => r.flags.some((f) => f.code === code)).length;
  const th: HeadCell = (k, extra) => (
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
            <label className="relative">
              <span className="sr-only">노드·IP·인터페이스 검색</span>
              <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="노드·IP·Iface" className={cn(INPUT, 'w-44 pl-7')} />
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
            <DiffTable groups={groups} tune={tune} th={th} />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    {th('node', { rowSpan: 2 })}
                    {th('ip', { rowSpan: 2 })}
                    {th('bond', { rowSpan: 2 })}
                    {th('iface', { rowSpan: 2 })}
                    {th('vendor', { rowSpan: 2 })}
                    <th colSpan={2} scope="colgroup" className={cn(SHEET_TH, 'border-l text-center')} title="ethtool -g ring 크기 RX / TX">Ring RX/TX</th>
                    {th('ch', { rowSpan: 2, className: 'border-l border-border' })}
                    <th scope="col" rowSpan={2} className={cn(SHEET_TH, 'text-center')} title="Ring·채널 튜닝 — 새 창">튜닝</th>
                    <th colSpan={4} scope="colgroup" className={cn(SHEET_TH, 'border-l text-center')}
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
                      groupEnd={!grouped || shown[i + 1]?.node !== r.node} tune={tune} />
                  ))}
                  {!shown.length && !folded && (
                    <tr><td colSpan={15} className={cn(SHEET_TD, 'py-6 text-center text-muted-foreground')}>검색 결과 없음</td></tr>
                  )}
                  {folded > 0 && (
                    <tr>
                      <td colSpan={15} className={SHEET_TD}>
                        <button type="button" onClick={() => setUnfold(true)}
                          className="rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          정상 노드 {formatNumber(foldedNodes)}개 · NIC {formatNumber(folded)} ▸
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2 text-xs text-muted-foreground">
              <span>Ring 여유 <b className="tabular-nums text-foreground">{formatNumber(count('ring_below_max'))}</b></span>
              <span>채널 여유 <b className="tabular-nums text-foreground">{formatNumber(count('channel_below_max'))}</b></span>
              <span>제조사 다름 <b className="tabular-nums text-foreground">{formatNumber(count('vendor_diff'))}</b></span>
              <span>Link down <b className="tabular-nums text-foreground">{formatNumber(all.filter(isDown).length)}</b></span>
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
