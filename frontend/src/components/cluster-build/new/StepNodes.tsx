// 2단계 — 설치할 노드. 서버 목록·붙여넣기·범위에서 고르고 역할을 정한 뒤 두 곳에서 접속을 확인한다.
import { useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, SegTabs, StatLine, useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { useBuildServers } from '@/hooks/useClusterBuild';
import { clusterBuildApi } from '@/services/api';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { Field, FormDialog, INPUT } from '../Field';
import { SshFields } from '../SshFields';
import { useSshForm } from '../useSshForm';
import { ApiAddress } from './ApiAddress';
import { cpsOf, expandRange, parsePaste, workersOf, type Draft, type PickedNode } from './draft';
import type { ApiChoice } from './useApiChoice';
import type { NodeCheck } from './useNodeCheck';
import { useRows } from './useRows';

type Source = 'list' | 'paste' | 'range';
interface Server extends PickedNode { usedBy: string | null }
type Row = { rack: string; hosts: Server[] } | Server;
const NO_RACK = '랙 없음';
const spec = (s: PickedNode) => (s.cpu ? `${formatNumber(s.cpu)}코어${s.memoryGb ? ` · ${formatNumber(s.memoryGb)}GB` : ''}` : '—');

function AddServers({ mode, onAdd }: { mode: 'paste' | 'range'; onAdd: (nodes: PickedNode[]) => void }) {
  const [text, setText] = useState('');
  const [first, setFirst] = useState('');
  const got = mode === 'paste' ? parsePaste(text) : text || first ? expandRange(text, first.trim()) : { nodes: [], bad: null };
  return (
    <form className="flex max-w-2xl flex-col gap-3 p-4" onSubmit={(e) => { e.preventDefault(); onAdd(got.nodes); }}>
      {mode === 'paste' ? (
        <Field label="이름 · IP · 역할 · 랙" hint="엑셀에서 열을 그대로 붙여넣습니다. 역할과 랙은 없어도 됩니다">
          <textarea className={cn(fieldClass, 'h-48 w-full px-2 py-1 font-mono text-xs')} spellCheck={false} autoFocus value={text} placeholder={'gpu-b01-01\t10.20.8.11\tworker\tB01'} onChange={(e) => setText(e.target.value)} />
        </Field>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="이름 범위"><input className={INPUT} spellCheck={false} autoFocus value={text} placeholder="gpu-b01-[01-40]" onChange={(e) => setText(e.target.value)} /></Field>
          <Field label="시작 IP" hint="첫 서버의 IP. 하나씩 늘려 갑니다"><input className={INPUT} spellCheck={false} value={first} placeholder="10.20.8.11" onChange={(e) => setFirst(e.target.value)} /></Field>
        </div>
      )}
      {got.bad && <p className="text-sm text-status-critical">{mode === 'paste' ? `읽을 수 없는 줄 — ${got.bad}` : got.bad}</p>}
      <div><button type="submit" className={BTN_PRIMARY} disabled={!!got.bad || got.nodes.length === 0}>{got.nodes.length ? `${formatNumber(got.nodes.length)}대 넣기` : '넣기'}</button></div>
    </form>
  );
}

function Role({ node, onChange }: { node: PickedNode; onChange: (cp: boolean) => void }) {
  return <SegTabs label={`${node.name} 역할`} value={node.cp ? 'cp' : 'wk'} onChange={(v) => onChange(v === 'cp')} options={[['cp', '컨트롤 플레인'], ['wk', '워커']] as const} />;
}

function CheckCell({ state }: { state: NodeCheck['state'][string] | undefined }) {
  if (!state) return <span className="text-muted-foreground">—</span>;
  if (state.at === 'wait') return <span className="text-muted-foreground">대기</span>;
  if (state.at === 'run') return <Loader2 className="h-4 w-4 animate-spin text-primary motion-reduce:animate-none" role="img" aria-label="확인 중" />;
  return state.error ? <span className="block max-w-72 truncate text-status-critical" title={state.error}>{state.error}</span> : <>성공</>;
}

export function StepNodes({ draft, patch, check, api }: { draft: Draft; patch: (p: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => void; check: NodeCheck; api: ApiChoice }) {
  const servers = useBuildServers();
  const toast = useToast();
  const ssh = useSshForm();
  const [source, setSource] = useState<Source>('list');
  const [find, setFind] = useState('');
  const [rack, setRack] = useState('');
  const [only, setOnly] = useState<'all' | 'picked' | 'bad'>('all');
  const [asking, setAsking] = useState(false);
  const last = useRef<string | null>(null);

  const all = useMemo<Server[]>(() => {
    const listed = (servers.data ?? []).flatMap((s) => (s.address ? [{ ...s, address: s.address, cp: false, usedBy: s.usedBy === draft.name ? null : s.usedBy }] : []));
    const names = new Set(listed.map((s) => s.name));
    return [...draft.added.filter((n) => !names.has(n.name)).map((n) => ({ ...n, usedBy: null })), ...listed];
  }, [servers.data, draft.added, draft.name]);
  const picked = useMemo(() => new Map(draft.nodes.map((n) => [n.name, n])), [draft.nodes]);
  const failed = draft.nodes.filter((n) => check.state[n.name]?.error);
  const q = find.trim().toLowerCase();
  const shown = all.filter((s) => (!q || s.name.includes(q) || s.address.includes(q)) && (!rack || (s.rack ?? NO_RACK) === rack)
    && (only === 'all' || (only === 'picked' ? picked.has(s.name) : !!check.state[s.name]?.error)));
  const groups = new Map<string, Server[]>();
  shown.forEach((s) => { const k = s.rack ?? NO_RACK; groups.set(k, [...(groups.get(k) ?? []), s]); });
  const rows: Row[] = [...groups].flatMap(([name, hosts]) => [{ rack: name, hosts } as Row, ...hosts]);
  const order = rows.filter((r): r is Server => 'name' in r);
  const win = useRows(rows.length);

  const pick = (hosts: Server[], on: boolean) => patch((d) => {
    const names = new Set(hosts.filter((h) => !h.usedBy).map((h) => h.name));
    const have = new Set(d.nodes.map((n) => n.name));
    return { nodes: on ? [...d.nodes, ...hosts.filter((h) => names.has(h.name) && !have.has(h.name)).map((h): PickedNode => ({ name: h.name, address: h.address, rack: h.rack, cpu: h.cpu, memoryGb: h.memoryGb, cp: h.cp }))]
      : d.nodes.filter((n) => !names.has(n.name)) };
  });
  const toggle = (s: Server, shift: boolean) => {
    const on = !picked.has(s.name);
    const [a, b] = [order.findIndex((x) => x.name === last.current), order.indexOf(s)];
    pick(shift && a >= 0 ? order.slice(Math.min(a, b), Math.max(a, b) + 1) : [s], on);
    last.current = s.name;
  };
  const add = (nodes: PickedNode[]) => {
    const used = new Map(all.filter((s) => s.usedBy).map((s) => [s.address, s]));
    const ok = nodes.filter((n) => !used.has(n.address));
    patch((d) => {
      const names = new Set(ok.map((n) => n.name));
      return { added: [...d.added.filter((n) => !names.has(n.name)), ...ok], nodes: [...d.nodes.filter((n) => !names.has(n.name)), ...ok] };
    });
    setSource('list');
    const skip = nodes.length - ok.length;
    if (skip) toast.show({ variant: 'warning', title: `${formatNumber(skip)}대는 넣지 않음`, description: '다른 클러스터가 쓰는 IP', details: nodes.filter((n) => used.has(n.address)).map((n) => `${n.name} ${n.address} — ${used.get(n.address)!.usedBy}`) });
    else toast.success(`${formatNumber(ok.length)}대 넣음`);
  };
  const recommend = async () => {
    try {
      const pool = draft.nodes.filter((n) => !check.state[n.name]?.error).map(({ name, rack: r, cpu, memoryGb }) => ({ name, rack: r, cpu, memoryGb }));
      const { controlPlane } = (await clusterBuildApi.planRoles(pool)).data;
      patch((d) => ({ nodes: d.nodes.map((n) => ({ ...n, cp: controlPlane.includes(n.name) })) }));
      toast.success(`컨트롤 플레인 ${formatNumber(controlPlane.length)}대`, controlPlane.join(', '));
    } catch (e) { toast.error('역할 추천 실패', formatApiError(e)); }
  };
  const startCheck = () => {
    setAsking(false);
    void check.run(draft.nodes, ssh.value, () => { setSource('list'); setOnly('bad'); });
  };
  const cps = cpsOf(draft).length;
  const done = draft.nodes.filter((n) => check.state[n.name]?.at === 'done').length;
  const racks = [...new Set(all.map((s) => s.rack ?? NO_RACK))];
  const hosts = order.filter((s) => !s.usedBy);
  const allShown = hosts.length > 0 && hosts.every((s) => picked.has(s.name));
  return (
    <div className="flex flex-col gap-3">
      <MacCard title="설치할 노드" bodyPadding="p-0" actions={(
        <>
          <SegTabs mode="tabs" label="서버 고르는 방법" value={source} onChange={setSource} options={[['list', '서버 목록', 'DC 인벤토리와 노드 서버스펙에 있는 서버'], ['paste', '붙여넣기'], ['range', '범위']] as const} />
          {source === 'list' && (
            <>
              <input className={cn(fieldClass, 'h-8 w-40 px-2 text-sm')} type="search" aria-label="서버 찾기" placeholder="이름 · IP" value={find} onChange={(e) => setFind(e.target.value)} />
              <select className={cn(fieldClass, 'h-8 px-2 text-sm')} aria-label="랙" value={rack} onChange={(e) => setRack(e.target.value)}><option value="">모든 랙</option>{racks.map((r) => <option key={r}>{r}</option>)}</select>
              <SegTabs label="보기" value={only} onChange={setOnly} options={[['all', '전체'], ['picked', '고른 것'], ...(failed.length || only === 'bad' ? [['bad', '실패'] as const] : [])]} />
              <button type="button" className={BTN} disabled={!hosts.length} title="지금 보이는 서버를 모두 고르거나 뺍니다" onClick={() => pick(hosts, !allShown)}>{allShown ? '모두 빼기' : '모두 고르기'}</button>
            </>
          )}
        </>
      )}>
        <div className="flex flex-wrap items-center gap-3 px-4 py-2">
          <StatLine items={[
            { label: '고름', value: draft.nodes.length }, { label: '컨트롤 플레인', value: cps, tone: cps % 2 === 0 ? 'critical' : 'neutral' }, { label: '워커', value: workersOf(draft).length },
            { label: '랙', value: new Set(draft.nodes.flatMap((n) => n.rack ?? [])).size }, ...(check.busy || done ? [{ label: '접속 확인', value: done }] : []), ...(failed.length ? [{ label: '실패', value: failed.length, tone: 'critical' as const }] : []),
          ]} />
          <div className="ml-auto flex gap-2">
            {failed.length > 0 && !check.busy && <button type="button" className={BTN} onClick={() => { patch({ nodes: draft.nodes.filter((n) => !failed.includes(n)) }); setOnly('all'); }}>실패 빼기</button>}
            <button type="button" className={BTN} disabled={!draft.nodes.length} title="랙을 나누고 사양이 작은 서버부터 컨트롤 플레인으로 고릅니다" onClick={() => void recommend()}>역할 추천</button>
            <button type="button" className={BTN} disabled={!draft.nodes.length || check.busy} aria-busy={check.busy} title="PEP 에서 로그인해 보고, 실행 클러스터에서 SSH 포트에 접속해 봅니다" onClick={() => setAsking(true)}><BusyLabel busy={check.busy}>접속 확인</BusyLabel></button>
          </div>
        </div>
        {check.busy && <div className="h-0.5 bg-border" role="progressbar" aria-label="접속 확인" aria-valuemin={0} aria-valuemax={draft.nodes.length} aria-valuenow={done}><div className="h-full w-full origin-left bg-primary transition-transform" style={{ transform: `scaleX(${done / Math.max(1, draft.nodes.length)})` }} /></div>}
        {source !== 'list' ? <AddServers key={source} mode={source} onAdd={add} /> : servers.isError ? <ErrorState error={servers.error} onRetry={() => void servers.refetch()} /> : !servers.data ? <LoadingState /> : all.length === 0
          ? <EmptyState compact title="서버 목록이 비어 있음" action={{ label: '붙여넣기', onClick: () => setSource('paste') }} /> : null}
        {/* 스크롤 상자는 늘 그려 둔다 — 보이는 줄 계산이 이 상자를 잰다 */}
        <div ref={win.ref} className={cn('max-h-[32rem] overflow-auto', (source !== 'list' || !all.length) && 'hidden')}>
          <table className="w-full min-w-[720px] text-sm">
            <thead className="sticky top-0 z-10"><tr>
              <th scope="col" className={SHEET_TH} title="Shift 를 누른 채 누르면 사이가 모두 선택됩니다">이름</th><th scope="col" className={SHEET_TH}>IP</th><th scope="col" className={SHEET_TH}>사양</th><th scope="col" className={SHEET_TH}>역할</th>
              <th scope="col" className={SHEET_TH} title="PEP 에서 로그인하고 실행 클러스터에서 포트에 접속해 본 결과">접속</th></tr></thead>
            <tbody>
              {win.before > 0 && <tr aria-hidden style={{ height: win.before - 3 }}><td colSpan={5} aria-label="화면 밖의 서버" /></tr>}
              {rows.slice(win.from, win.to).map((r) => {
                if ('hosts' in r) {
                  const free = r.hosts.filter((h) => !h.usedBy);
                  const on = free.filter((h) => picked.has(h.name)).length;
                  return (
                    <tr key={`rack:${r.rack}`} className="h-9"><td colSpan={5} className={cn(SHEET_TD, 'bg-surface-container-high py-0')}>
                      <label className="inline-flex items-center gap-2 font-semibold">
                        <input type="checkbox" className="accent-primary" ref={(el) => { if (el) el.indeterminate = on > 0 && on < free.length; }} checked={on > 0 && on === free.length} disabled={!free.length} onChange={() => pick(free, on < free.length)} />
                        {r.rack === NO_RACK ? r.rack : `랙 ${r.rack}`}<span className="font-normal tabular-nums text-muted-foreground">{formatNumber(on)} / {formatNumber(free.length)}</span></label></td></tr>
                  );
                }
                const n = picked.get(r.name);
                return (
                  <tr key={r.name} className={cn('h-9', r.usedBy ? 'text-muted-foreground' : 'cursor-pointer select-none')} onClick={(e) => { if (!r.usedBy && !(e.target as HTMLElement).closest('button')) toggle(r, e.shiftKey); }}>
                    <td className={cn(SHEET_TD, 'py-0')}><span className="inline-flex items-center gap-2">
                      <input type="checkbox" className="accent-primary" checked={!!n} disabled={!!r.usedBy} aria-label={r.name} onClick={(e) => { e.stopPropagation(); toggle(r, e.shiftKey); }} onChange={() => undefined} />{r.name}</span></td>
                    <td className={cn(SHEET_TD, 'py-0 tabular-nums')}>{r.address}</td>
                    <td className={cn(SHEET_TD, 'py-0 tabular-nums')}>{spec(n ?? r)}</td>
                    <td className={cn(SHEET_TD, 'py-0')}>{r.usedBy ? <span title="다른 클러스터에서 쓰는 서버">{r.usedBy}</span> : n && <Role node={n} onChange={(cp) => patch((d) => ({ nodes: d.nodes.map((x) => (x.name === n.name ? { ...x, cp } : x)) }))} />}</td>
                    <td className={cn(SHEET_TD, 'py-0')}>{n && <CheckCell state={check.state[r.name]} />}</td>
                  </tr>
                );
              })}
              {win.after > 0 && <tr aria-hidden style={{ height: win.after - 3 }}><td colSpan={5} aria-label="화면 밖의 서버" /></tr>}
            </tbody>
          </table>
          {all.length > 0 && rows.length === 0 && <EmptyState compact title="찾는 서버 없음" />}
        </div>
      </MacCard>
      <ApiAddress draft={draft} patch={patch} choice={api} />
      {asking && (
        <FormDialog title={`접속 확인 — ${formatNumber(draft.nodes.length)}대`} ok="확인" busy={false} disabled={!ssh.ready} onSubmit={startCheck} onClose={() => setAsking(false)}><SshFields form={ssh} /></FormDialog>
      )}
    </div>
  );
}
