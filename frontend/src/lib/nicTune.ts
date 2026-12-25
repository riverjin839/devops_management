// NIC 튜닝 명령 — 개별 창(NicTunePopupPage)과 묶음 창(NicTuneGroupPage)이 같은 명령을 만든다.
// 서버(services/nic_tune.py)가 원복 타이머 명령을 이 모양 그대로 알아보므로 형식을 바꾸면 거기도 바꾼다.
import { collectNicNodes, nicTuneApi, nicWatchApi } from '@/services/api';
import type { NicTuneState, NicTuneTarget } from '@/types';

export const ringArgs = (rx: number | null, tx: number | null) => [rx && `rx ${rx}`, tx && `tx ${tx}`].filter(Boolean).join(' ');
export const capped = (goal: number, max: number | null) => (max ? Math.min(goal, max) : null);

export const ringCommand = (eth: string, iface: string, args: string) => `${eth} -G ${iface} ${args}`;
export const channelCommand = (eth: string, iface: string, args: string) => `${eth} -L ${iface} ${args}`;
/** 목표를 비운 항목도 다른 길로 바뀔 수 있다 — 원복은 늘 전 항목. */
export function armCommand(base: NicTuneState, sec: number): string {
  const back = [
    base.ringRx || base.ringTx ? ringCommand(base.ethtool, base.iface, ringArgs(base.ringRx, base.ringTx)) : null,
    base.channels ? channelCommand(base.ethtool, base.iface, `combined ${base.channels}`) : null,
  ].filter(Boolean).join('; ');
  return `systemd-run --collect --unit=${base.rollbackUnit} --on-active=${sec}s /bin/sh -c '${back}'`;
}
export const stopCommand = (s: NicTuneState) => `systemctl stop ${s.rollbackUnit}.timer`;

type NmProp = [string, number | null];
export const nmGoals = (rx: number | null, tx: number | null, ch: number | null): NmProp[] =>
  [['ethtool.ring-rx', rx], ['ethtool.ring-tx', tx], ['ethtool.channels-combined', ch]];
export const nmUnsaved = (s: NicTuneState, goals: NmProp[]) =>
  goals.filter(([p, v]) => v && s.nmProps.some((x) => x.name === p && x.value !== String(v)));
export const nmUnsupported = (s: NicTuneState, goals: NmProp[]) => goals.some(([p, v]) => v && !s.nmProps.some((x) => x.name === p));
export const saveCommand = (connection: string, unsaved: NmProp[]) =>
  `nmcli connection modify '${connection.replace(/'/g, "'\\''")}' ${unsaved.map(([p, v]) => `${p} ${v}`).join(' ')}`;

// ── 튜닝한 노드 다시 수집 ──────────────────────────────────────────────────────

export type NicValues = Pick<NicTuneState, 'ringRx' | 'ringTx' | 'channels'>;
export const nicValues = ({ ringRx, ringTx, channels }: NicValues): NicValues => ({ ringRx, ringTx, channels });
export const sameValues = (a: NicValues, b: NicValues) => a.ringRx === b.ringRx && a.ringTx === b.ringTx && a.channels === b.channels;

const RECOLLECTED = 'nic-recollected';
/** 다른 창(NIC 시트)에 새 값이 저장됐음을 알린다. */
function announceRecollected(clusterId: string) {
  const ch = new BroadcastChannel(RECOLLECTED);
  ch.postMessage(clusterId);
  ch.close();
}
export function onRecollected(cb: (clusterId: string) => void): () => void {
  const ch = new BroadcastChannel(RECOLLECTED);
  ch.onmessage = (e: MessageEvent<string>) => cb(e.data);
  return () => ch.close();
}

/** 이 노드들만 다시 수집해 저장된 값을 돌려준다(키 = `node/iface`). `hosts` = 노드 이름 → 접속 주소. 수집하지 못한 노드는 `errors` 에만 담긴다. */
export async function recollect(
  clusterId: string, hosts: Map<string, string>, ssh: Omit<NicTuneTarget, 'node' | 'iface'>,
): Promise<{ values: Map<string, NicValues>; errors: string[] }> {
  const { hosts: results } = (await collectNicNodes(clusterId, {
    ...ssh, hosts: [...hosts.values()], hostNames: Object.fromEntries([...hosts].map(([node, host]) => [host, node])),
  })).data;
  const stored = new Set(results.filter((h) => h.stored).map((h) => h.node));
  const rows = (await nicWatchApi.inventory(clusterId)).data.rows;
  announceRecollected(clusterId);
  return {
    values: new Map(rows.filter((r) => stored.has(r.node)).map((r) => [`${r.node}/${r.iface}`, nicValues(r)])),
    errors: results.filter((h) => !h.stored).map((h) => `${h.node ?? h.host} — ${h.error || h.status}`),
  };
}

// ── 묶음 튜닝 ────────────────────────────────────────────────────────────────

export interface GroupTarget { node: string; iface: string; ip: string | null; bond: string | null; ringRx: number | null; ringTx: number | null; channels: number | null }
export interface GroupPayload { ringRxMax: number | null; ringTxMax: number | null; channelsMax: number | null; targets: GroupTarget[] }
/** 0 = 바꾸지 않음. */
export interface GroupGoal { ringRx: number; ringTx: number; channels: number; rollbackSec: number; persist: boolean }
export interface TuneOutcome { status: 'done' | 'skipped'; note: string; state: NicTuneState; /** 값을 바꾼 NIC 만 — 바꾸기 전. */ before?: NicTuneState }
/** 값을 건드린 뒤의 실패 — `before` 는 바꾸기 전 값. 타이머를 이미 해제한 저장 실패에는 `rollback` 이 없다. */
export interface TuneFailure { rollback?: 'auto' | 'unknown'; /** 원복 타이머가 끝나는 시각. */ revertAt?: number; before?: NicTuneState }

const STORE = 'nic-tune-group:';

/** 대상이 수백 개라 주소에 싣지 않고 넘긴다. 반환 = 새 창이 읽을 키. */
export function handOverGroup(payload: GroupPayload): string {
  const key = Date.now().toString(36);
  localStorage.setItem(STORE + key, JSON.stringify(payload));
  return key;
}
/** 새 창 쪽 — 한 번 읽으면 그 창에만 남긴다(새로고침 대비). */
export function takeGroup(key: string): GroupPayload | null {
  const raw = localStorage.getItem(STORE + key) ?? sessionStorage.getItem(STORE + key);
  if (!raw) return null;
  localStorage.removeItem(STORE + key);
  sessionStorage.setItem(STORE + key, raw);
  return JSON.parse(raw) as GroupPayload;
}

const sleep = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const REJOIN_POLL_MS = 3000;
/** 원복 타이머가 끝나기 이만큼 전까지 확인하지 못하면 실패로 본다. */
const MARGIN_MS = 15_000;
/** systemd 타이머는 정한 시각보다 1분까지 늦게 돌 수 있다(AccuracySec 기본값). */
const TIMER_LATE_MS = 90_000;

const ROLLBACK_POLL_MS = 30_000;

/** 원복 타이머가 꺼질 때까지 기다린다 — 그 전에 수집하면 곧 사라질 값이 저장된다. 꺼진 것을 끝내 확인하지 못하면 false. */
export async function waitRollback(clusterId: string, target: NicTuneTarget, revertAt: number): Promise<boolean> {
  while (Date.now() < revertAt + TIMER_LATE_MS) {
    const state = await nicTuneApi.state(clusterId, target).then((r) => r.data, () => null);
    if (state && !state.rollbackActive) {
      await sleep(REJOIN_POLL_MS); // 타이머가 꺼진 직후에는 ethtool 이 아직 되돌리는 중일 수 있다
      return true;
    }
    await sleep(Math.min(ROLLBACK_POLL_MS, Math.max(REJOIN_POLL_MS, revertAt - Date.now())));
  }
  return false;
}

/** NIC 하나 — 현재 값 → 원복 타이머 → 변경 → 본딩 재합류 확인 → 타이머 해제 → 저장. 실패하면 던진다(타이머는 켜 둔 채라 노드가 스스로 되돌린다). */
export async function tuneNic(clusterId: string, target: NicTuneTarget, goal: GroupGoal, onStep: (label: string) => void): Promise<TuneOutcome> {
  const { iface } = target;
  const exec = async (command: string, label: string): Promise<NicTuneState> => {
    onStep(label);
    const { result, state, stateError } = (await nicTuneApi.run(clusterId, { ...target, command, confirm: true })).data;
    if (result?.status !== 'ok') throw new Error(`${label} — ${result?.error || result?.stderr?.trim() || `종료 코드 ${result?.exitCode ?? '없음'}`}`);
    if (!state) throw new Error(`${label} 뒤 상태를 읽지 못함 — ${stateError ?? '응답 없음'}`);
    return state;
  };

  onStep('현재 값');
  const base = (await nicTuneApi.state(clusterId, target)).data;
  const rx = capped(goal.ringRx, base.ringRxMax), tx = capped(goal.ringTx, base.ringTxMax), ch = capped(goal.channels, base.channelsMax);
  const setRx = rx !== base.ringRx ? rx : null, setTx = tx !== base.ringTx ? tx : null, setCh = ch !== base.channels ? ch : null;
  const changing = !!(setRx || setTx || setCh);
  if (base.rollbackActive) return { status: 'skipped', note: '원복 타이머가 이미 켜짐 — 다른 튜닝이 진행 중', state: base };
  if (changing && !base.redundant) return { status: 'skipped', note: `이중화 없음(${base.redundantWhy}) — 개별 튜닝 창에서`, state: base };

  let state = base;
  if (changing) {
    const armedAt = Date.now();
    await exec(armCommand(base, goal.rollbackSec), '원복 준비');
    const revertAt = Date.now() + goal.rollbackSec * 1000;
    let armed = true;
    const deadline = armedAt + goal.rollbackSec * 1000 - MARGIN_MS;
    try {
      const rejoined = async (s: NicTuneState): Promise<NicTuneState> => {
        let cur = s;
        while (!cur.redundant) {
          if (Date.now() > deadline) throw new Error(`본딩에 다시 합류하지 못함 — ${cur.redundantWhy}`);
          onStep('재합류 확인');
          await sleep(REJOIN_POLL_MS);
          cur = (await nicTuneApi.state(clusterId, target)).data;
        }
        return cur;
      };
      if (setRx || setTx) state = await rejoined(await exec(ringCommand(base.ethtool, iface, ringArgs(setRx, setTx)), 'Ring 변경'));
      if (setCh) state = await rejoined(await exec(channelCommand(base.ethtool, iface, `combined ${setCh}`), '채널 변경'));
      // 드라이버가 값을 반올림하기도 한다 — 처음 값 그대로일 때만 실패로 본다
      const applied = (s: NicTuneState) => (!setRx || s.ringRx !== base.ringRx) && (!setTx || s.ringTx !== base.ringTx) && (!setCh || s.channels !== base.channels);
      if (!applied(state)) throw new Error('명령은 성공했지만 값이 바뀌지 않음');
      if (Date.now() > deadline) throw new Error('확인이 원복 시간 안에 끝나지 않음');
      armed = false;
      state = await exec(stopCommand(base), '타이머 해제');
      if (!applied(state)) throw new Error('타이머를 해제하기 전에 되돌아감');
    } catch (e) {
      throw Object.assign(e as Error, { rollback: armed ? 'auto' : 'unknown', revertAt, before: base } satisfies TuneFailure);
    }
  }
  const before = changing ? base : undefined;
  if (!goal.persist) return { status: 'done', before, note: changing ? '재부팅하면 원래 값' : '이미 목표 값', state };
  const goals = nmGoals(rx, tx, ch);
  const unsaved = nmUnsaved(state, goals);
  if (unsaved.length && state.nmConnection) {
    try {
      state = await exec(saveCommand(state.nmConnection, unsaved), '저장');
    } catch (e) {
      throw Object.assign(e as Error, { before } satisfies TuneFailure);
    }
  }
  const volatile = nmUnsupported(state, goals) || !state.nmConnection;
  return { status: 'done', before, note: volatile ? '재부팅하면 원래 값' : changing || unsaved.length ? '' : '이미 목표 값', state };
}
