// NIC 튜닝 창(`/nic-tune/popup?cluster=&node=&iface=&ip=`) — K8S MANAGER ▸ NIC 의 튜닝 아이콘이 여는 별도 브라우저 창.
// 명령은 아래 입력줄로만 보낸다 — 서버가 성격을 판정해 위험한 명령은 확인 팝업을 거친다(원시 터미널이면 팝업을 우회할 수 있다).
// 명령마다 새 SSH 접속이라 cd·환경변수는 이어지지 않는다. 자격증명은 이 창의 메모리에만 두고 요청마다 보낸다.
// 단계는 출력 글자를 해석하지 않고 서버가 따로 읽은 상태(`NicTuneState`)와 실행한 힌트로 정한다.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, RefreshCw } from 'lucide-react';
import { nicTuneApi } from '@/services/api';
import { cn, formatApiError } from '@/lib/utils';
import { StepRail, type StepRailItem } from '@/components/common/StepRail';
import { useToast } from '@/components/common/Toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { BTN, BTN_ICON, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import type { NicTuneConfirmation, NicTuneState } from '@/types';
import { useSshLogin } from '@/hooks/useSshLogin';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';

const STEPS = ['접속', '현재 값', '원복 준비', '튜닝', '확인', '저장'];
const RISK_TITLE: Record<NicTuneConfirmation['level'], string> = {
  link: '링크가 잠깐 끊깁니다', danger: '노드 통신이 끊길 수 있습니다', stop: '자동 원복을 끕니다', change: '설정이 바뀔 수 있는 명령입니다',
};

interface Hint { id: string; label: string; cmd: string; title: string; risky?: boolean; goal?: Partial<Goal> }
/** 0(빈칸) = 그 항목은 바꾸지 않는다. */
interface Goal { ringRx: number; ringTx: number; channels: number; rollbackSec: number }

const ringArgs = (rx: number | null, tx: number | null) => [rx && `rx ${rx}`, tx && `tx ${tx}`].filter(Boolean).join(' ');
const capped = (goal: number, max: number | null) => (max ? Math.min(goal, max) : null);
const ringPair = (s: NicTuneState | null) => `${s?.ringRx ?? '—'}/${s?.ringTx ?? '—'}`;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

export function NicTunePopupPage() {
  const [sp] = useSearchParams();
  const clusterId = sp.get('cluster') ?? '';
  const node = sp.get('node') ?? '';
  const iface = sp.get('iface') ?? '';
  const toast = useToast();

  const [cred, setCred] = useState({ port: 22, privateKey: '', useSudo: false });
  const { username, setUsername, password, setPassword } = useSshLogin();
  const [useKey, setUseKey] = useState(false);
  const [base, setBase] = useState<NicTuneState | null>(null);
  const [state, setState] = useState<NicTuneState | null>(null);
  const [goal, setGoal] = useState<Goal>({ ringRx: 0, ringTx: 0, channels: 0, rollbackSec: 300 });
  const [ran, setRan] = useState<Set<string>>(new Set());
  const [seen, setSeen] = useState(false);
  const [output, setOutput] = useState('');
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ command: string; need: NicTuneConfirmation } | null>(null);
  const [typed, setTyped] = useState('');
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const outRef = useRef<HTMLPreElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const target = {
    node, iface, port: cred.port, username, useSudo: cred.useSudo,
    ...(useKey ? { privateKey: cred.privateKey } : { password }),
  };

  useEffect(() => { document.title = `튜닝 · ${node} ${iface}`; }, [node, iface]);
  useEffect(() => { outRef.current?.scrollTo({ top: outRef.current.scrollHeight }); }, [output]);

  const armed = !!state?.rollbackActive;
  useEffect(() => {
    if (!armed || !deadline) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [armed, deadline]);
  const left = armed && deadline ? Math.max(0, Math.round((deadline - now) / 1000)) : null;

  const refresh = async () => {
    setBusy(true);
    try {
      setState((await nicTuneApi.state(clusterId, target)).data);
    } catch (e) {
      toast.error('현재 값을 읽지 못함', formatApiError(e));
    } finally {
      setBusy(false);
    }
  };
  // 타이머가 끝나면 노드가 스스로 되돌아갔는지 다시 읽는다.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (left !== 0) return;
    const t = setTimeout(() => { setDeadline(null); void refreshRef.current(); }, 3000);
    return () => clearTimeout(t);
  }, [left]);

  const plan = useMemo(() => {
    if (!state || !base) return null;
    const eth = state.ethtool;
    const rx = capped(goal.ringRx, state.ringRxMax);
    const tx = capped(goal.ringTx, state.ringTxMax);
    const ch = capped(goal.channels, state.channelsMax);
    const setRx = rx !== state.ringRx ? rx : null;
    const setTx = tx !== state.ringTx ? tx : null;
    const view: Hint[] = [
      ...(rx || tx ? [{ id: 'ring', label: 'Ring 보기', cmd: `${eth} -g ${iface}`, title: '최대값과 현재값' }] : []),
      ...(ch ? [{ id: 'ch', label: '채널 보기', cmd: `${eth} -l ${iface}`, title: '최대값과 현재값' }] : []),
      ...(state.bond ? [{ id: 'bond', label: '본딩 상태', cmd: `cat /proc/net/bonding/${state.bond}`, title: '짝 인터페이스가 살아 있는지' }] : []),
    ];
    // 비운 항목도 「최대」 힌트나 직접 입력으로 바꿀 수 있다 — 원복은 늘 전 항목
    const back = [
      base.ringRx || base.ringTx ? `${eth} -G ${iface} ${ringArgs(base.ringRx, base.ringTx)}` : null,
      base.channels ? `${eth} -L ${iface} combined ${base.channels}` : null,
    ].filter(Boolean).join('; ');
    const props: [string, number | null][] = [['ethtool.ring-rx', rx], ['ethtool.ring-tx', tx], ['ethtool.channels-combined', ch]];
    const save = props.filter(([p, v]) => v && state.nmProps.some((x) => x.name === p && x.value !== String(v)));
    // 드라이버가 값을 반올림하기도 한다 — 명령이 성공했고 처음 값에서 바뀌었으면 적용된 것으로 본다
    const ringOk = (!setRx || (ran.has('setRing') && state.ringRx !== base.ringRx))
      && (!setTx || (ran.has('setRing') && state.ringTx !== base.ringTx));
    const chOk = !ch || state.channels === ch || (ran.has('setCh') && state.channels !== base.channels);
    const unsupported = props.some(([p, v]) => v && !state.nmProps.some((x) => x.name === p));
    return { eth, setRx, setTx, ch, view, back, save, unsupported, ringOk, chOk };
  }, [state, base, goal, iface, ran]);

  const viewed = !!plan && plan.view.every((h) => ran.has(h.id));
  useEffect(() => { if (viewed) setSeen(true); }, [viewed]);

  const tuned = !!plan && plan.ringOk && plan.chOk;
  const touched = ran.has('setRing') || ran.has('setCh');
  const volatile = !!plan?.unsupported;
  const verified = tuned && viewed && (!state?.bond || state.redundant || !base?.redundant);
  const saved = !!plan && !armed && !plan.save.length;
  const finished = [!!state, seen, armed || (ran.has('arm') && verified), tuned, verified, saved];
  const firstOpen = finished.indexOf(false);
  const step = firstOpen < 0 ? STEPS.length : firstOpen;

  const setHint = (id: 'setRing' | 'setCh', what: string, args: string, goalPatch?: Partial<Goal>): Hint => ({
    id, label: what, risky: true, goal: goalPatch, title: '큐를 다시 만드는 동안 링크가 잠깐 내려간다',
    cmd: `${plan?.eth} -${id === 'setRing' ? 'G' : 'L'} ${iface} ${args}`,
  });
  /** 목표 값 명령 + 항목별 최대 명령(누르면 목표도 최대로 맞춘다). 같은 명령은 한 번만. */
  const tuneHints = (): Hint[] => {
    if (!plan || !state) return [];
    const { setRx, setTx, ch } = plan;
    const { ringRxMax, ringTxMax, channelsMax } = state;
    const below = (cur: number | null, max: number | null): max is number => !!max && cur !== max;
    const all = [
      ...(!plan.ringOk ? [setHint('setRing', `Ring ${[setRx && 'RX', setTx && 'TX'].filter(Boolean).join('·')} 목표`, ringArgs(setRx, setTx))] : []),
      ...(ch && !plan.chOk ? [setHint('setCh', '채널 목표', `combined ${ch}`)] : []),
      ...(below(state.ringRx, ringRxMax) ? [setHint('setRing', 'Ring RX 최대', `rx ${ringRxMax}`, { ringRx: ringRxMax })] : []),
      ...(below(state.ringTx, ringTxMax) ? [setHint('setRing', 'Ring TX 최대', `tx ${ringTxMax}`, { ringTx: ringTxMax })] : []),
      ...(below(state.channels, channelsMax) ? [setHint('setCh', '채널 최대', `combined ${channelsMax}`, { channels: channelsMax })] : []),
    ];
    // 목표가 곧 최대면 한 줄로 — 자리는 목표, 이름은 최대
    return all.filter((h, i) => all.findIndex((x) => x.cmd === h.cmd) === i)
      .map((h) => all.filter((x) => x.cmd === h.cmd).at(-1) ?? h);
  };
  const hints: Hint[] = !plan ? [] : [
    [], plan.view,
    [{ id: 'arm', label: '원복 타이머', title: '접속이 끊겨도 이 시간 뒤 노드가 스스로 이전 값으로 되돌린다',
      cmd: `systemd-run --collect --unit=${state?.rollbackUnit} --on-active=${goal.rollbackSec}s /bin/sh -c '${plan.back}'` }],
    tuneHints(),
    plan.view,
    [
      ...(armed ? [{ id: 'stop', label: '타이머 해제', risky: true, title: '해제하면 자동으로 되돌아가지 않는다', cmd: `systemctl stop ${state?.rollbackUnit}.timer` }] : []),
      ...(plan.save.length && state?.nmConnection ? [{ id: 'save', label: '영구 기록', risky: true, title: '재부팅 후에도 유지 — 연결을 다시 올리지 않는다',
        cmd: `nmcli connection modify '${state.nmConnection.replace(/'/g, "'\\''")}' ${plan.save.map(([p, v]) => `${p} ${v}`).join(' ')}` }] : []),
    ],
    [],
  ][step];

  const steps: StepRailItem[] = STEPS.map((label, i) => ({
    id: label, label,
    status: i < step ? 'done' : i === step ? 'running' : 'pending',
    sub: i > step || !base ? undefined
      : [`${username}@${base.host}`, `Ring ${ringPair(base)} · 채널 ${base.channels ?? '—'}`, armed ? '타이머 켜짐' : undefined,
        touched ? `Ring ${ringPair(state)} · 채널 ${state?.channels ?? '—'}` : undefined,
        i < step ? (state?.bond ? `${state.bond} 정상` : '값 확인') : undefined,
        i < step ? (volatile ? '재부팅하면 원래 값' : 'NetworkManager') : undefined][i],
  }));

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const st = (await nicTuneApi.state(clusterId, target)).data;
      if (!st.ringRxMax && !st.ringTxMax && !st.channelsMax) {
        toast.error('튜닝할 값 없음', `${iface} 드라이버가 Ring·채널 조회를 지원하지 않거나 노드에 ethtool 이 없습니다`);
        return;
      }
      setBase(st);
      setState(st);
      setGoal((g) => ({ ...g, ringRx: st.ringRxMax ?? 0, ringTx: st.ringTxMax ?? 0, channels: st.channelsMax ?? 0 }));
    } catch (err) {
      toast.error('접속 실패', formatApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const run = async (cmd: string, need?: NicTuneConfirmation) => {
    setBusy(true);
    try {
      const r = (await nicTuneApi.run(clusterId, {
        ...target, command: cmd, confirm: !!need, confirmIface: need?.needTyped ? typed.trim() : undefined,
      })).data;
      if (r.confirmation) {
        setTyped('');
        setPending({ command: cmd, need: r.confirmation });
        return;
      }
      const res = r.result;
      const text = [res?.stdout, res?.stderr].filter(Boolean).join('\n').trimEnd();
      setOutput((o) => `${o}[${username}@${node}]$ ${cmd}\n${text ? `${text}\n` : ''}`);
      setPending(null);
      setCommand('');
      const ok = res?.status === 'ok';
      if (!ok) toast.error('명령 실패', res?.error || res?.stderr || `종료 코드 ${res?.exitCode ?? '없음'}`);
      if (r.stateError) toast.error('상태를 다시 읽지 못함', r.stateError);
      if (r.state) setState(r.state);
      const hint = hints.find((h) => h.cmd === cmd);
      if (hint?.id === 'arm' && ok) { setNow(Date.now()); setDeadline(Date.now() + goal.rollbackSec * 1000); }
      if (ok) {
        setRan((prev) => {
          // 링크를 건드렸으면 다시 확인해야 한다
          const next = need && need.level !== 'stop' && need.level !== 'change'
            ? new Set([...prev].filter((x) => x === 'arm' || x === 'setRing' || x === 'setCh')) : new Set(prev);
          if (hint) next.add(hint.id);
          return next;
        });
      }
    } catch (e) {
      toast.error('명령을 실행하지 못함', formatApiError(e));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (command.trim() && !busy) void run(command.trim());
  };

  const locked = step > 3;
  const goalRow = (label: string, cur: number | null, max: number | null, key: 'ringRx' | 'ringTx' | 'channels') => max != null && (
    <tr>
      <th scope="row" className={cn(SHEET_TD, 'text-left font-normal')}>{label}</th>
      <td className={cn(SHEET_TD, 'text-right font-semibold tabular-nums', cur != null && cur < max && 'text-status-warning')}>{cur ?? '—'}</td>
      <td className={cn(SHEET_TD, 'text-right')}>
        <Input type="number" min={1} max={max} value={goal[key] || ''} placeholder={String(cur ?? '')} title="비우면 바꾸지 않음" disabled={locked} aria-label={`${label} 목표`}
          onChange={(e) => {
            setGoal((g) => ({ ...g, [key]: Number(e.target.value) }));
            setRan((r) => new Set([...r].filter((x) => x !== 'setRing' && x !== 'setCh')));
          }} className="h-7 w-20 px-1.5 text-right" />
      </td>
      <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{max}</td>
    </tr>
  );
  const need = pending?.need;
  const pendingCmd = pending?.command ?? '';
  const pendingId = hints.find((h) => h.cmd === pendingCmd)?.id;
  const to = (key: string) => pendingCmd.match(new RegExp(` ${key} (\\d+)`))?.[1];
  const change = pendingId === 'setRing' ? [to('rx') && `RX ${state?.ringRx ?? '—'} → ${to('rx')}`, to('tx') && `TX ${state?.ringTx ?? '—'} → ${to('tx')}`].filter(Boolean).join(' · ')
    : pendingId === 'setCh' ? `채널 ${state?.channels ?? '—'} → ${to('combined')}` : null;
  const facts: [string, string, string?][] = !need ? [] : [
    ['대상', `${node} · ${need.target}`],
    ...(change ? [['변경', change] as [string, string]] : []),
    ...(need.level === 'link' || need.level === 'danger' ? [
      ['이중화', need.redundant ? '있음 — 짝 인터페이스로 통신 유지' : `없음 — ${need.redundantWhy}`, need.redundant ? 'text-status-healthy' : 'text-status-critical'] as [string, string, string],
      ['원복', need.rollbackActive ? '자동 원복 켜짐' : '자동 원복 꺼짐', need.rollbackActive ? 'text-status-healthy' : 'text-status-critical'] as [string, string, string],
    ] : []),
    ...(need.level === 'stop' ? [['영향', '이후 자동으로 되돌아가지 않음', 'text-status-warning'] as [string, string, string]] : []),
  ];
  const field = 'flex flex-col gap-1 text-xs font-semibold text-foreground';

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card px-4">
        <h1 className="text-sm font-semibold">{node} · {iface}</h1>
        <span className="truncate font-mono text-xs text-muted-foreground">
          {[state?.host ?? sp.get('ip'), state?.bond].filter(Boolean).join(' · ')}
        </span>
        <span className="flex-1" />
        {armed && (
          <span className="text-xs font-semibold tabular-nums text-status-warning" title="이 시간 안에 해제하지 않으면 노드가 스스로 이전 값으로 돌아간다">
            자동 원복 {left != null ? clock(left) : '켜짐'}
          </span>
        )}
        {state && (
          <button type="button" className={BTN_ICON} disabled={busy} onClick={() => void refresh()} title="현재 값 다시 읽기" aria-label="현재 값 다시 읽기">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="w-56 shrink-0 overflow-y-auto border-r border-border bg-card p-4"><StepRail steps={steps} label="튜닝 단계" /></aside>
        <main className="flex min-w-0 flex-1 flex-col gap-2.5 p-4">
          {!state ? (
            <form onSubmit={(e) => void connect(e)} className="flex max-w-md flex-col gap-3 rounded-xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold">SSH 접속</h2>
              <div className="flex gap-2.5">
                <label htmlFor="nic-tune-user" className={cn(field, 'flex-1')}>사용자
                  <Input id="nic-tune-user" value={username} required onChange={(e) => setUsername(e.target.value)} className="font-mono font-normal" />
                </label>
                <label htmlFor="nic-tune-port" className={cn(field, 'w-24')}>포트
                  <Input id="nic-tune-port" type="number" min={1} max={65535} value={cred.port} onChange={(e) => setCred({ ...cred, port: Number(e.target.value) || 22 })} className="font-mono font-normal" />
                </label>
              </div>
              <label htmlFor="nic-tune-secret" className={field}>{useKey ? '개인키' : '비밀번호'}
                {useKey
                  ? <Textarea id="nic-tune-secret" rows={4} required value={cred.privateKey} onChange={(e) => setCred({ ...cred, privateKey: e.target.value })} className="font-mono font-normal" />
                  : <Input id="nic-tune-secret" type="password" required autoComplete="off" value={password} title={SSH_KEEP_NOTE}
                    onChange={(e) => setPassword(e.target.value)} className="font-normal" />}
              </label>
              <div className="flex items-center gap-4 text-sm">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={useKey} onChange={(e) => setUseKey(e.target.checked)} />개인키</label>
                <label className="flex items-center gap-1.5" title="비밀번호 없는 sudo(sudo -n) 로 실행">
                  <input type="checkbox" checked={cred.useSudo} onChange={(e) => setCred({ ...cred, useSudo: e.target.checked })} />sudo
                </label>
                <span className="flex-1" />
                <button type="submit" className={BTN_PRIMARY} disabled={busy}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}접속
                </button>
              </div>
            </form>
          ) : (
            <>
              <pre ref={outRef} aria-label="명령 결과" aria-live="polite"
                className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-border bg-card p-3 font-mono text-xs leading-relaxed">
                {output}
              </pre>
              <form onSubmit={submit} className="flex gap-2">
                <Input ref={inputRef} value={command} onChange={(e) => setCommand(e.target.value)} readOnly={busy} aria-label="명령"
                  placeholder="명령 입력" title="명령마다 새로 접속한다 — cd·환경변수는 이어지지 않는다" className="flex-1 font-mono" autoComplete="off" spellCheck={false} />
                <button type="submit" className={BTN_PRIMARY} disabled={busy || !command.trim()}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}실행
                </button>
              </form>
            </>
          )}
        </main>
        {state && (
          <aside className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto py-4 pr-4">
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <table className="w-full border-collapse text-sm">
                <thead><tr>
                  <th scope="col" className={SHEET_TH}>항목</th>
                  {['현재', '목표', '최대'].map((h) => <th key={h} scope="col" className={cn(SHEET_TH, 'text-right')}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {goalRow('Ring RX', state.ringRx, state.ringRxMax, 'ringRx')}
                  {goalRow('Ring TX', state.ringTx, state.ringTxMax, 'ringTx')}
                  {goalRow('채널', state.channels, state.channelsMax, 'channels')}
                  <tr>
                    <th scope="row" className={cn(SHEET_TD, 'text-left font-normal')} title="확인하지 않으면 이 시간 뒤 이전 값으로 되돌린다">원복(초)</th>
                    <td className={cn(SHEET_TD, 'text-right text-muted-foreground')}>{armed ? '켜짐' : '꺼짐'}</td>
                    <td className={cn(SHEET_TD, 'text-right')}>
                      <Input type="number" min={60} max={3600} value={goal.rollbackSec || ''} disabled={armed || locked} aria-label="자동 원복까지 초"
                        onChange={(e) => setGoal((g) => ({ ...g, rollbackSec: Number(e.target.value) }))} className="h-7 w-20 px-1.5 text-right" />
                    </td>
                    <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>3600</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {step === STEPS.length ? (
              <p className="text-sm font-semibold text-status-healthy">
                튜닝 완료{volatile ? '' : ' — 재부팅 후에도 유지'}
              </p>
            ) : (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold">힌트</h2>
                {hints.map((h) => (
                  <button key={h.cmd} type="button" title={h.title} disabled={busy}
                    onClick={() => { setCommand(h.cmd); if (h.goal) setGoal((g) => ({ ...g, ...h.goal })); inputRef.current?.focus(); }}
                    className="rounded-xl border border-border bg-card px-3 py-2 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                    <span className="flex justify-between text-sm font-semibold">
                      {h.label}
                      {ran.has(h.id) && !h.risky ? <span className="text-status-healthy">완료</span> : h.risky && <span className="text-status-warning">주의</span>}
                    </span>
                    <span className="mt-1 block break-all font-mono text-xs text-muted-foreground">{h.cmd}</span>
                  </button>
                ))}
              </section>
            )}
            {step >= 4 && volatile && (
              <p className="text-xs text-status-warning">재부팅하면 원래 값 — NetworkManager 가 저장하지 못하는 항목이 있음</p>
            )}
          </aside>
        )}
      </div>

      <Dialog open={!!pending} onOpenChange={(o) => { if (!o && !busy) setPending(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className={cn(need?.needTyped && 'text-status-critical')}>{need && RISK_TITLE[need.level]}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 px-5 pb-3 text-sm">
            <pre className="whitespace-pre-wrap break-all rounded-lg bg-secondary px-3 py-2 font-mono text-xs">{pending?.command}</pre>
            <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
              {facts.map(([k, v, tone]) => (
                <div key={k} className="contents"><dt className="font-semibold">{k}</dt><dd className={tone}>{v}</dd></div>
              ))}
            </dl>
            {need?.blocked ? <p className="font-semibold text-status-critical">{need.blocked}</p> : need?.needTyped && (
              <label className={field}>계속하려면 {need.target} 입력
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} className="font-mono font-normal" autoComplete="off" />
              </label>
            )}
          </div>
          <DialogFooter className="justify-end">
            <button type="button" className={BTN} disabled={busy} onClick={() => setPending(null)}>취소</button>
            <button type="button" className={BTN_PRIMARY}
              disabled={busy || !need || !!need.blocked || (need.needTyped && typed.trim() !== need.target)}
              onClick={() => { if (pending) void run(pending.command, pending.need); }}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}실행
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
