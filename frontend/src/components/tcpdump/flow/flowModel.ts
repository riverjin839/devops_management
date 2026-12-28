// TCPDUMP 흐름 도해의 원천 — 시각 t(초)만 받아 탐침·구슬·창·판정 상태를 돌려준다. 화면(flowScene)은 이 값만 그린다.
// scripts/ui/tcpdump_flow/build.mjs 도 여기 좌표로 flow.svg 를 만든다 — X·LANE·POINTS 를 바꾸면 그림도 다시 만든다.

type Lane = 'a' | 'b';
type Spot = [number, number];
interface Call { lane: Lane; at: number }
interface Ball { at: Spot; z: number; drop: number }

export const STEPS = [
  { id: 'call', group: '셋팅', name: '호출', sec: 3.2, say: '보낼 명령과 위치를 정한다 · 10.0.0.10:443, client 에서' },
  { id: 'probe', group: '셋팅', name: '탐색', sec: 10.4, say: 'K8S 노드 전부에서 캡처한 채 테스트 호출 3회' },
  { id: 'target', group: '셋팅', name: '대상', sec: 4.2, say: '호출이 지난 노드와 백엔드 파드를 추천 · node-c 는 빠짐' },
  { id: 'extra', group: '셋팅', name: '추가', sec: 3.6, say: '더 볼 대상이 있으면 넣는다 · 없으면 그대로 실행' },
  { id: 'capture', group: '실행', name: '캡처', sec: 3.2, say: '대상 6곳에서 동시에 tcpdump · 창 6개' },
  { id: 'run', group: '실행', name: '테스트', sec: 13.6, say: '캡처가 준비되면 테스트 호출 4회' },
  { id: 'verdict', group: '실행', name: '판정', sec: 5, say: '2회 유실 · 마지막으로 보인 곳 node-b, 다음 api-b' },
  { id: 'stop', group: '실행', name: '종료', sec: 3.6, say: '전체 종료 · 노드에 남는 tcpdump 없음' },
  { id: 'again', group: '드롭 추적', name: '재호출', sec: 6.6, say: '실패한 2회를 같은 출발 포트로 다시 보낸다 · 노드 전부에서 캡처' },
  { id: 'kernel', group: '드롭 추적', name: '커널', sec: 6.6, say: 'SYN 이 온 노드에만 커널 추적(pwru)을 켜고 한 번 더 보낸다' },
  { id: 'cause', group: '드롭 추적', name: '원인', sec: 5, say: 'node-b 커널 rp_filter 가 버림 2/2' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

/** 단계가 시작하는 시각 — 마지막 값은 한 바퀴 길이. */
export const STARTS = STEPS.reduce<number[]>((list, step) => [...list, list[list.length - 1] + step.sec], [0]);
export const TOTAL = STARTS[STEPS.length];
export const POINTS = ['client', 'lb', 'node-a', 'node-b', 'api-a', 'api-b'];
/** 드롭 추적 시트의 행 — 앱처럼 버린 노드가 맨 위. */
export const NODES = ['node-b', 'client', 'lb', 'node-a', 'node-c'];

/** 판 위 좌표(그림 단위). */
export const X = { load: -158, client: -140, lb: -66, node: 12, drain: 78, gate: 96, pod: 122, cup: 158 };
export const LANE = { a: -54, b: 0, c: 54 };
export const NODE_IN = X.node - 22;

const ROUTE: Record<Lane, Spot[]> = {
  a: [[X.load, 0], [X.lb, 0], [NODE_IN, LANE.a], [X.cup, LANE.a]],
  b: [[X.load, 0], [X.drain, 0]],
};
const legsOf = (route: Spot[]) => route.slice(1).map((p, i) => Math.hypot(p[0] - route[i][0], p[1] - route[i][1]));
const lengthOf = (route: Spot[]) => legsOf(route).reduce((a, b) => a + b, 0);
function along(route: Spot[], share: number): Spot {
  const legs = legsOf(route);
  let left = share * lengthOf(route);
  let i = 0;
  while (i < legs.length - 1 && left > legs[i]) left -= legs[i++];
  const f = Math.min(1, left / legs[i]);
  const [from, to] = [route[i], route[i + 1]];
  return [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f];
}
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const ease = (v: number) => { const u = clamp01(v); return u * u * (3 - 2 * u); };

/** 호출 간격 · 가는 시간 · 돌아오는 시간(초). */
const GAP = 3.2;
const OUT = 1.7;
const BACK = 1.15;
const OUT_B = OUT * (lengthOf(ROUTE.b) / lengthOf(ROUTE.a));
const callsFrom = (from: number, lanes: Lane[], gap = GAP): Call[] => lanes.map((lane, i) => ({ lane, at: from + 0.5 + i * gap }));
const PROBE_CALLS = callsFrom(STARTS[1] + 0.6, ['a', 'b', 'a']);
const RUN_CALLS = callsFrom(STARTS[5], ['a', 'b', 'a', 'b']);
const AGAIN_CALLS = callsFrom(STARTS[8] + 0.8, ['b', 'b'], 2.4);
const KERNEL_CALLS = callsFrom(STARTS[9] + 0.8, ['b', 'b'], 2.4);
const CALLS = [...PROBE_CALLS, ...RUN_CALLS, ...AGAIN_CALLS, ...KERNEL_CALLS];
/** 창 한 칸에 그리는 줄 수 = 테스트 호출 횟수. */
export const ROWS = RUN_CALLS.length;

/** 굴러가는 구슬 — 없으면 null. `drop` 은 배수구로 빠진 정도(0~1). */
function ballOf(call: Call, t: number): Ball | null {
  const u = t - call.at;
  if (u < 0) return null;
  if (call.lane === 'a') {
    if (u > OUT + BACK + 0.2) return null;
    const share = u < OUT ? u / OUT : 1 - Math.max(0, u - OUT - 0.2) / BACK;
    return { at: along(ROUTE.a, clamp01(share)), z: 0, drop: 0 };
  }
  if (u < OUT_B) return { at: along(ROUTE.b, u / OUT_B), z: 0, drop: 0 };
  const drop = (u - OUT_B) / 0.4;
  return drop > 1 ? null : { at: [X.drain, 0], z: 0, drop };
}

const SEEN: Record<Lane, string[]> = { a: ['client', 'lb', 'node-a', 'api-a'], b: ['client', 'lb', 'node-b'] };
const SPOT: Record<string, number> = { client: X.client, lb: X.lb, 'node-a': X.node, 'node-b': X.node, 'api-a': X.pod, 'api-b': X.pod };
/** 호출이 지점을 처음 지나는 시각 — 안 지나면 Infinity. */
function passAt(call: Call, name: string): number {
  if (!SEEN[call.lane].includes(name)) return Infinity;
  const total = call.lane === 'a' ? OUT : OUT_B;
  for (let i = 0; i <= 60; i++) if (along(ROUTE[call.lane], i / 60)[0] >= SPOT[name]) return call.at + (total * i) / 60;
  return Infinity;
}
const perPoint = <T,>(make: (name: string) => T): Record<string, T> => Object.fromEntries(POINTS.map((name) => [name, make(name)]));
/** 장전기에 구슬이 놓여 있는 동안(처음 ~ 마지막 호출). */
const LOADED = [[0.9, RUN_CALLS[ROWS - 1].at], [STARTS[8] + 0.2, KERNEL_CALLS[1].at]];
const PASS = perPoint((name) => CALLS.map((call) => passAt(call, name)));

export function stateAt(time: number) {
  const t = Math.min(Math.max(time, 0), TOTAL - 0.001);
  let step = 0;
  while (t >= STARTS[step + 1]) step++;
  const since = (i: number, lag = 0, sec = 0.7) => ease((t - STARTS[i] - lag) / sec);
  const end = 1 - since(7, 0.5);
  const node = since(1, 0, 0.6);
  /** 드롭 추적 1차는 노드에서만 캡처하고, 2차(커널) 전에 거둔다. */
  const again = since(8, 0.1) * (1 - since(9));
  // node-c 는 추천에서 빠져 올라갔다가, 추가 단계에서 넣을 수 있다는 뜻으로 한 번 내려온다.
  const extra = 0.45 * Math.sin(Math.PI * clamp01((t - STARTS[3] - 0.5) / 2));
  const down: Record<string, number> = {
    client: node * end + again, lb: node * end + again, 'node-a': node * end + again, 'node-b': node * end + again,
    'node-c': node * (1 - since(2, 0.5)) + extra + again,
    'api-a': since(2, 1.3) * end, 'api-b': since(2, 1.6) * end,
  };
  /** 구슬이 막 지난 탐침이 튀는 정도. */
  const hit = perPoint((name) => PASS[name].reduce((m, at) => (t >= at ? Math.max(m, Math.exp((at - t) / 0.22)) : m), 0));
  const rows = perPoint((name) => RUN_CALLS.map((_, i) => ease((t - PASS[name][PROBE_CALLS.length + i]) / 0.25)));
  const rolling = CALLS.reduce<Ball | null>((ball, call) => ball ?? ballOf(call, t), null);
  const load = LOADED.find(([from, to]) => t < to && (from < 1 || t >= from));
  const waiting: Ball | null = load ? { at: [X.load, 0], z: 34 * (1 - ease((t - load[0]) / 0.9)) ** 2, drop: 0 } : null;
  /** lb 분기 — 0 은 node-b 쪽, 1 은 node-a 쪽. */
  const turn = CALLS.reduce((now, call, i) => {
    if (t < call.at - 0.35) return now;
    const from = CALLS[i - 1]?.lane === 'a' ? 1 : 0;
    const to = call.lane === 'a' ? 1 : 0;
    return from + (to - from) * ease((t - call.at + 0.35) / 0.3);
  }, 0);
  return {
    step, down, hit, rows, ball: rolling ?? waiting, turn, screen: since(4, 0.3), verdict: since(6, 0.2, 0.5) * (1 - since(8)),
    /** 창 자리에 뜨는 드롭 추적 시트와 그 열이 채워진 정도. */
    sheet: since(8, 0.1),
    syn: (name: string) => AGAIN_CALLS.filter((call) => t >= passAt(call, name)).length,
    cols: { cilium: since(8, 5.6, 0.4), reason: ease((t - KERNEL_CALLS[0].at - OUT_B) / 0.4), rp: since(9, 5.6, 0.4) } as Record<string, number>,
    scope: since(9, 0.1) * (1 - since(10, 1.2)),
    cause: since(10, 0.2, 0.5),
  };
}
