// NIC 묶음 튜닝 창(`/nic-tune/group?cluster=&key=`) — K8S ▸ NIC ▸ DIFF 의 묶음 줄 튜닝 아이콘이 여는 별도 창.
// NIC 마다 개별 창과 같은 순서(원복 타이머 → 변경 → 재합류 확인 → 해제 → 저장)를 서버 API 로 하나씩 돌린다(lib/nicTune.ts `tuneNic`).
// 같은 노드의 NIC 은 동시에 건드리지 않고, 첫 노드가 끝나야 나머지를 시작하며, 하나라도 실패하면 새 NIC 을 시작하지 않는다.
// 끝나면 값을 바꾼 노드만 다시 수집해 표에 전 → 후로 보인다. 실패해 되돌아갈 노드는 원복이 끝난 뒤 수집한다.
// 이 창이 순서를 쥐고 있다 — 닫으면 진행 중이던 NIC 은 원복 타이머가 되돌린다.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, RefreshCw } from 'lucide-react';
import {
  capped, channelCommand, nicValues, recollect, ringArgs, ringCommand, sameValues, takeGroup, tuneNic, waitRollback,
  type GroupGoal, type GroupTarget, type NicValues, type TuneFailure,
} from '@/lib/nicTune';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { summarizeLines } from '@/hooks/useRunLog';
import { EmptyState } from '@/components/common/EmptyState';
import { useToast } from '@/components/common/Toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NicSshFields } from '@/components/manager/NicSshFields';
import { useNicSsh } from '@/hooks/useNicSsh';
import { BTN, BTN_ICON, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import type { NicTuneState } from '@/types';

type RunStatus = 'running' | 'done' | 'skipped' | 'failed';
interface RowState {
  status: RunStatus; note: string; now?: NicValues;
  /** 값을 바꾼 NIC 만 — 접속 주소와 바꾸기 전 값, 다시 수집한 값. */
  host?: string; before?: NicValues; after?: NicValues;
}
const STATUS: Record<RunStatus, [string, string]> = {
  running: ['', 'text-primary'], done: ['완료', 'text-status-healthy'], skipped: ['건너뜀', 'text-status-warning'], failed: ['실패', 'text-status-critical'],
};
const ring = (v: NicValues) => `${formatNumber(v.ringRx)} / ${formatNumber(v.ringTx)}`;
const idOf = (t: GroupTarget) => `${t.node}/${t.iface}`;

export function NicTuneGroupPage() {
  const [sp] = useSearchParams();
  const clusterId = sp.get('cluster') ?? '';
  const [group] = useState(() => takeGroup(sp.get('key') ?? ''));
  const targets = useMemo(() => group?.targets ?? [], [group]);
  const toast = useToast();

  const ssh = useNicSsh();
  const [goal, setGoal] = useState<GroupGoal>({
    ringRx: group?.ringRxMax ?? 0, ringTx: group?.ringTxMax ?? 0, channels: group?.channelsMax ?? 0, rollbackSec: 300, persist: true,
  });
  const [parallel, setParallel] = useState(1);
  const [picked, setPicked] = useState(() => new Set(targets.map(idOf)));
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [collecting, setCollecting] = useState(false);
  /** 원복을 기다리는 노드 — 끝날 때까지 수집도 튜닝도 하지 않는다. */
  const [reverting, setReverting] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState('');
  const stop = useRef(false);

  useEffect(() => { document.title = `묶음 튜닝 · NIC ${formatNumber(targets.length)}`; }, [targets.length]);
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  if (!group || !targets.length) return <EmptyState title="묶음 정보 없음" description="K8S ▸ NIC ▸ DIFF 에서 묶음의 튜닝 아이콘으로 다시 여세요" />;

  const first = targets[0];
  const rx = capped(goal.ringRx, group.ringRxMax), tx = capped(goal.ringTx, group.ringTxMax), ch = capped(goal.channels, group.channelsMax);
  const setRx = rx !== first.ringRx ? rx : null, setTx = tx !== first.ringTx ? tx : null, setCh = ch !== first.channels ? ch : null;
  const commands = [
    setRx || setTx ? ringCommand('ethtool', '<iface>', ringArgs(setRx, setTx)) : null,
    setCh ? channelCommand('ethtool', '<iface>', `combined ${setCh}`) : null,
  ].filter((c): c is string => !!c);
  const queue = targets.filter((t) => picked.has(idOf(t)) && rows[idOf(t)]?.status !== 'done' && !reverting.has(t.node));
  const nodeCount = new Set(queue.map((t) => t.node)).size;
  const tally = (s: RunStatus) => Object.values(rows).filter((r) => r.status === s).length;
  const nothing = !rx && !tx && !ch;

  const collect = async (hosts: Map<string, string>) => {
    setCollecting(true);
    try {
      const { values, errors } = await recollect(clusterId, hosts, ssh.body);
      setRows((r) => Object.fromEntries(Object.entries(r).map(([id, s]) => [id, s.before && values.has(id) ? { ...s, after: values.get(id) } : s])));
      if (errors.length) toast.error(`다시 수집하지 못한 노드 ${errors.length}대`, summarizeLines(errors));
    } catch (e) {
      toast.error('튜닝한 노드를 다시 수집하지 못함', formatApiError(e));
    } finally {
      setCollecting(false);
    }
  };
  const tunedHosts = new Map(targets.flatMap((t) => { const host = rows[idOf(t)]?.host; return host && !reverting.has(t.node) ? [[t.node, host] as const] : []; }));

  const start = async () => {
    setConfirm(false);
    stop.current = false;
    setStopping(false);
    setRunning(true);
    const byNode = new Map<string, GroupTarget[]>();
    for (const t of queue) byNode.set(t.node, [...(byNode.get(t.node) ?? []), t]);
    const [canary, ...rest] = [...byNode.values()];
    let failed = 0;
    let done = 0;
    const tuned = new Map<string, string>();
    const reverts = new Map<string, { iface: string; at: number }>();
    const put = (t: GroupTarget, s: RowState) => setRows((r) => ({ ...r, [idOf(t)]: { ...r[idOf(t)], ...s } }));
    const changed = (t: GroupTarget, before?: NicTuneState) => {
      if (!before) return {};
      tuned.set(t.node, before.host);
      return { host: before.host, before: nicValues(before), after: undefined };
    };
    const runNode = async (list: GroupTarget[]) => {
      for (const t of list) {
        if (stop.current) return;
        try {
          const out = await tuneNic(clusterId, { node: t.node, iface: t.iface, ...ssh.body }, goal,
            (label) => put(t, { status: 'running', note: label }));
          put(t, { status: out.status, note: out.note, now: nicValues(out.state), ...changed(t, out.before) });
          if (out.status === 'done') done += 1;
        } catch (e) {
          failed += 1;
          stop.current = true;
          const why = formatApiError(e);
          const { rollback, revertAt, before } = e as TuneFailure;
          if (revertAt) reverts.set(t.node, { iface: t.iface, at: revertAt });
          const back = rollback === 'auto' ? ` · ${goal.rollbackSec}초 안에 자동 원복, 그 뒤 다시 수집` : rollback ? ' · 원복 여부 불명, 노드에서 확인' : '';
          put(t, { status: 'failed', note: why + back, ...changed(t, before) });
          toast.error(`${t.node} ${t.iface} 튜닝 실패 — 멈춤`, why + back);
        }
      }
    };
    await runNode(canary);
    const worker = async () => {
      for (let next = rest.shift(); next && !stop.current; next = rest.shift()) await runNode(next);
    };
    await Promise.all(Array.from({ length: parallel }, worker));
    setRunning(false);
    setStopping(false);
    if (!failed) toast.success(`묶음 튜닝 ${stop.current ? '중지' : '끝'} — 완료 ${done}`);
    setReverting((s) => new Set([...s, ...reverts.keys()]));
    reverts.forEach(async ({ iface, at }, node) => {
      const reverted = await waitRollback(clusterId, { node, iface, ...ssh.body }, at);
      setReverting((s) => new Set([...s].filter((n) => n !== node)));
      if (reverted) await collect(new Map([[node, tuned.get(node)!]]));
      else toast.error(`${node} ${iface} 다시 수집하지 않음`, '원복이 끝났는지 확인하지 못함 — 노드 값을 확인한 뒤 새로고침으로 수집');
    });
    const settled = new Map([...tuned].filter(([node]) => !reverts.has(node)));
    if (settled.size) await collect(settled);
  };

  const submit = (e: FormEvent) => { e.preventDefault(); setTyped(''); setConfirm(true); };
  const toggle = (ids: string[], on: boolean) => setPicked((p) => {
    const next = new Set(p);
    ids.forEach((x) => (on ? next.add(x) : next.delete(x)));
    return next;
  });
  const goalRow = (label: string, cur: number | null, max: number | null, key: 'ringRx' | 'ringTx' | 'channels') => max != null && (
    <tr>
      <th scope="row" className={cn(SHEET_TD, 'whitespace-nowrap text-left font-normal')}>{label}</th>
      <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(cur)}</td>
      <td className={cn(SHEET_TD, 'text-right')}>
        <Input type="number" min={1} max={max} value={goal[key] || ''} placeholder={String(cur ?? '')} title="비우면 바꾸지 않음" disabled={running} aria-label={`${label} 목표`}
          onChange={(e) => setGoal({ ...goal, [key]: Number(e.target.value) })} className="h-7 w-20 px-1.5 text-right" />
      </td>
      <td className={cn(SHEET_TD, 'text-right')}>
        <button type="button" disabled={running} onClick={() => setGoal({ ...goal, [key]: max })} title="목표를 최대로" aria-label={`${label} 최대로`}
          className="rounded tabular-nums text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground">{formatNumber(max)}</button>
      </td>
    </tr>
  );
  const change = [setRx && `RX ${formatNumber(first.ringRx)} → ${formatNumber(setRx)}`, setTx && `TX ${formatNumber(first.ringTx)} → ${formatNumber(setTx)}`, setCh && `채널 ${first.channels ?? '—'} → ${setCh}`]
    .filter(Boolean).join(' · ') || '없음 — 저장만 확인';
  const allOn = targets.every((t) => picked.has(idOf(t)));

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card px-4">
        <h1 className="text-sm font-semibold">묶음 튜닝</h1>
        <span className="text-xs text-muted-foreground">노드 {new Set(targets.map((t) => t.node)).size} · NIC {formatNumber(targets.length)}</span>
        <span className="flex-1" />
        <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
          완료 <b className="text-foreground">{formatNumber(tally('done'))}</b> · 건너뜀 <b className="text-foreground">{formatNumber(tally('skipped'))}</b> · 실패{' '}
          <b className={tally('failed') ? 'text-status-critical' : 'text-foreground'}>{formatNumber(tally('failed'))}</b>
        </span>
        {tunedHosts.size > 0 && (
          <button type="button" className={BTN_ICON} disabled={running || collecting} onClick={() => void collect(tunedHosts)}
            title={`튜닝한 노드 ${tunedHosts.size}대 다시 수집`} aria-label="튜닝한 노드 다시 수집">
            <RefreshCw className={cn('h-4 w-4', collecting && 'animate-spin')} aria-hidden="true" />
          </button>
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        <form onSubmit={submit} className="flex w-[22rem] shrink-0 flex-col gap-4 overflow-y-auto border-r border-border bg-card p-4">
          <NicSshFields ssh={ssh} disabled={running} />
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full border-collapse text-sm">
              <thead><tr>
                <th scope="col" className={SHEET_TH}>항목</th>
                {['현재', '목표', '최대'].map((h) => <th key={h} scope="col" className={cn(SHEET_TH, 'text-right')}>{h}</th>)}
              </tr></thead>
              <tbody>
                {goalRow('Ring RX', first.ringRx, group.ringRxMax, 'ringRx')}
                {goalRow('Ring TX', first.ringTx, group.ringTxMax, 'ringTx')}
                {goalRow('채널', first.channels, group.channelsMax, 'channels')}
              </tbody>
            </table>
          </div>
          {commands.length > 0 && (
            <pre aria-label="NIC 마다 실행할 명령" title="NIC 마다 원복 타이머를 건 뒤 실행한다" className="whitespace-pre-wrap break-all rounded-xl bg-secondary px-3 py-2 font-mono text-xs">{commands.join('\n')}</pre>
          )}
          <fieldset disabled={running} className="flex flex-col gap-2 text-sm">
            <label htmlFor="nic-group-rollback" className="flex items-center justify-between" title="확인이 끝나지 않으면 이 시간 뒤 노드가 스스로 되돌린다">원복(초)
              <Input id="nic-group-rollback" type="number" min={60} max={3600} required value={goal.rollbackSec || ''} onChange={(e) => setGoal({ ...goal, rollbackSec: Number(e.target.value) })} className="h-7 w-20 px-1.5 text-right" />
            </label>
            <label htmlFor="nic-group-parallel" className="flex items-center justify-between" title="첫 노드가 끝난 뒤 이만큼의 노드를 함께 — 같은 노드의 NIC 은 늘 하나씩">동시 노드
              <Input id="nic-group-parallel" type="number" min={1} max={10} required value={parallel || ''} onChange={(e) => setParallel(Number(e.target.value))} className="h-7 w-20 px-1.5 text-right" />
            </label>
            <label className="flex items-center gap-1.5" title="NetworkManager 에 기록 — 지원하지 않는 노드는 결과에 표시">
              <input type="checkbox" checked={goal.persist} onChange={(e) => setGoal({ ...goal, persist: e.target.checked })} />재부팅 후에도 유지
            </label>
          </fieldset>
          {running ? (
            <button type="button" className={cn(BTN, 'justify-center')} disabled={stopping} title="진행 중인 NIC 은 마치고 멈춘다" onClick={() => { stop.current = true; setStopping(true); }}>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{stopping ? '멈추는 중' : '중지'}
            </button>
          ) : (
            <button type="submit" className={cn(BTN_PRIMARY, 'justify-center')} disabled={!queue.length || nothing || collecting}>NIC {formatNumber(queue.length)}개 튜닝</button>
          )}
        </form>
        <main className="min-w-0 flex-1 overflow-auto p-4">
          <table className="w-full border-collapse text-sm">
            <thead><tr>
              <th scope="col" className={cn(SHEET_TH, 'w-8')}>
                <input type="checkbox" aria-label="모두 고르기" checked={allOn} disabled={running} onChange={(e) => toggle(targets.map(idOf), e.target.checked)} />
              </th>
              {['Node', 'IP', 'Bond', 'Iface'].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}
              <th scope="col" className={cn(SHEET_TH, 'text-right')}>Ring RX/TX</th>
              <th scope="col" className={cn(SHEET_TH, 'text-right')}>채널</th>
              <th scope="col" className={SHEET_TH}>상태</th>
            </tr></thead>
            <tbody>
              {targets.map((t, i) => {
                const id = idOf(t);
                const st = rows[id];
                const now = st?.after ?? st?.now ?? t;
                const from = st?.after && st.before;
                const valueTone = from && (sameValues(from, now) ? 'text-status-warning' : 'text-status-healthy');
                const [word, tone] = st ? STATUS[st.status] : ['', ''];
                const td = cn(SHEET_TD, 'whitespace-nowrap py-1');
                return (
                  <tr key={id}>
                    <td className={td}><input type="checkbox" aria-label={`${t.node} ${t.iface}`} checked={picked.has(id)} disabled={running || st?.status === 'done'} onChange={(e) => toggle([id], e.target.checked)} /></td>
                    <td className={cn(td, 'font-medium')}>{targets[i - 1]?.node === t.node ? '' : t.node}</td>
                    <td className={cn(td, 'font-mono text-xs')}>{targets[i - 1]?.node === t.node ? '' : t.ip ?? '—'}</td>
                    <td className={td}>{t.bond ?? '—'}</td>
                    <td className={td}>{t.iface}</td>
                    <td className={cn(td, 'text-right tabular-nums')}>{from && <span className="text-muted-foreground">{ring(from)} → </span>}<span className={cn(valueTone)}>{ring(now)}</span></td>
                    <td className={cn(td, 'text-right tabular-nums')}>{from && <span className="text-muted-foreground">{from.channels ?? '—'} → </span>}<span className={cn(valueTone)}>{now.channels ?? '—'}</span></td>
                    <td className={cn(td, 'w-full max-w-0 truncate')} title={st?.note || undefined}>
                      {st && <><span className={cn('font-semibold', tone)}>{word}</span>{word && st.note && ' · '}<span className={cn(st.status === 'running' ? 'text-primary' : 'text-muted-foreground')}>{st.note}</span></>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </main>
      </div>

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle className="text-status-critical">NIC {formatNumber(queue.length)}개의 링크가 차례로 끊깁니다</DialogTitle></DialogHeader>
          <div className="space-y-3 px-5 pb-3 text-sm">
            <dl className="detail-section">
              {[['대상', `노드 ${formatNumber(nodeCount)} · NIC ${formatNumber(queue.length)}`], ['변경', change],
                ['순서', `첫 노드 확인 뒤 ${parallel}대씩 · 실패하면 멈춤`],
                ['원복', `NIC 마다 ${goal.rollbackSec}초 자동 원복`], ['이중화', '없는 NIC 은 건너뜀']].map(([k, v]) => (
                <div key={k} className="contents"><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
            <label className="flex flex-col gap-1 text-xs font-semibold">계속하려면 NIC 수 {queue.length} 입력
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" autoComplete="off" className="font-mono font-normal" />
            </label>
          </div>
          <DialogFooter className="justify-end">
            <button type="button" className={BTN} onClick={() => setConfirm(false)}>취소</button>
            <button type="button" className={BTN_PRIMARY} disabled={typed.trim() !== String(queue.length)} onClick={() => void start()}>실행</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
