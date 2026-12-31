// 튜닝 창의 「현재 값」 시트 — 노드의 본딩(bond0, bond1 …)과 그 하위 NIC. 줄을 누르면 튜닝 대상이 그 NIC 으로 바뀐다.
import { Fragment, useMemo, useState } from 'react';
import { cn, formatNumber, formatRelativeTime } from '@/lib/utils';
import { SHEET_TD, SHEET_TH } from './shared';
import { NIC_LEVEL_TEXT, byPlace, flagLevel, isDown, pair } from './nicRows';
import type { NicInventoryRow } from '@/types';

const HEAD: [string, string, boolean][] = [
  ['Iface', '본딩과 하위 NIC — 누르면 튜닝 대상이 바뀐다', false], ['Link', '링크 상태 — 본딩은 up 인 하위 수', false],
  ['Ring RX/TX', '현재 ring — 최대보다 작으면 경고색', true], ['최대', '하드웨어 최대 ring RX / TX', true],
  ['채널', 'combined 현재 / 최대', true], ['Agg', 'Aggregator ID — 활성 Aggregator 밖이면 집계 실패', false],
];
const TD = cn(SHEET_TD, 'whitespace-nowrap py-1');
const tone = (r: NicInventoryRow, ...codes: string[]) => NIC_LEVEL_TEXT[flagLevel(r, ...codes) ?? 'ok'];

function BondRow({ name, rows }: { name: string; rows: NicInventoryRow[] }) {
  const r = rows[0];
  const up = rows.filter((x) => !isDown(x)).length;
  const settings = ([[r.mode, 'bond_mode'], [r.lacpRate, 'lacp_rate'], [r.hashPolicy, 'hash_policy'], [r.miimon != null && `miimon ${r.miimon}`, 'miimon_off']] as const)
    .filter(([v]) => v);
  return (
    <tr>
      <th scope="row" className={cn(SHEET_TD, 'whitespace-nowrap py-1 text-left font-semibold')}>{name}</th>
      <td className={cn(TD, 'tabular-nums', up < rows.length && 'font-semibold text-status-critical')}>{up}/{rows.length} up</td>
      <td colSpan={4} className={cn(TD, 'text-muted-foreground')} title={r.upperError ?? undefined}>
        {settings.map(([v, code], i) => <Fragment key={code}>{i > 0 && ' · '}<span className={tone(r, code)}>{v}</span></Fragment>)}
        {!settings.length && '—'}
      </td>
    </tr>
  );
}

export function NicNodeSheet({ rows, live, iface, lock, onPick }: {
  rows: NicInventoryRow[];
  /** 이 창이 SSH 로 읽은 값인가(아니면 저장된 마지막 보고). */
  live: boolean;
  iface: string;
  /** 대상을 바꿀 수 없는 이유. */
  lock: string | null;
  onPick: (iface: string) => void;
}) {
  const [unfold, setUnfold] = useState(false);
  const { bonds, single } = useMemo(() => {
    const byBond = new Map<string, NicInventoryRow[]>();
    const rest: NicInventoryRow[] = [];
    for (const r of [...rows].sort(byPlace)) {
      const name = r.bond ?? r.upper;
      if (name) byBond.set(name, [...(byBond.get(name) ?? []), r]);
      else rest.push(r);
    }
    return { bonds: [...byBond], single: rest };
  }, [rows]);
  const showSingle = unfold || !bonds.length || single.some((r) => r.iface === iface);

  const nicRow = (r: NicInventoryRow, inBond: boolean) => {
    const current = r.iface === iface;
    const locked = !!lock && !current;
    return (
      <tr key={r.iface} title={locked ? lock : r.flags.map((f) => f.title).join(' · ') || undefined} aria-current={current || undefined}
        onClick={() => { if (!locked && !current) onPick(r.iface); }} className={cn(!locked && !current && 'cursor-pointer', current && 'bg-primary/10')}>
        <td className={cn(TD, inBond && 'pl-8')}>
          <button type="button" disabled={locked} aria-pressed={current}
            className={cn('min-h-6 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', current && 'font-semibold')}>{r.iface}</button>
        </td>
        <td className={cn(TD, isDown(r) ? 'font-semibold text-status-critical' : 'text-muted-foreground')}>{isDown(r) ? r.operstate : 'up'}</td>
        <td className={cn(TD, 'text-right tabular-nums', tone(r, 'ring_below_max'))}>{pair(r.ringRx, r.ringTx)}</td>
        <td className={cn(TD, 'text-right tabular-nums text-muted-foreground')}>{pair(r.ringRxMax, r.ringTxMax)}</td>
        <td className={cn(TD, 'text-right tabular-nums', tone(r, 'channel_below_max'))}>{pair(r.channels, r.channelsMax)}</td>
        <td className={cn(TD, 'tabular-nums', tone(r, 'lacp_aggregator', 'lacp_no_partner'))}>{inBond ? r.aggregatorId ?? '—' : ''}</td>
      </tr>
    );
  };

  const at = rows[0]?.reportedAt;
  return (
    <section className="flex max-h-[45%] shrink-0 flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">현재 값</h2>
        {at && <span className="text-xs tabular-nums text-muted-foreground" title={live ? '이 창이 노드에서 읽은 값' : '마지막으로 저장된 보고'}>{live ? 'SSH' : '보고'} · {formatRelativeTime(at)}</span>}
      </div>
      <div className="min-h-0 overflow-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead><tr>
            {HEAD.map(([label, title, right]) => <th key={label} scope="col" title={title} className={cn(SHEET_TH, 'sticky top-0', right && 'text-right')}>{label}</th>)}
          </tr></thead>
          <tbody>
            {bonds.map(([name, list]) => (
              <Fragment key={name}>
                <BondRow name={name} rows={list} />
                {list.map((r) => nicRow(r, true))}
              </Fragment>
            ))}
            {showSingle ? single.map((r) => nicRow(r, false)) : single.length > 0 && (
              <tr>
                <td colSpan={HEAD.length} className={TD}>
                  <button type="button" onClick={() => setUnfold(true)}
                    className="min-h-6 rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    본딩 없는 NIC {formatNumber(single.length)} ▸
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
