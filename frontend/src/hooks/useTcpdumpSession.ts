// TCPDUMP 캡처 세션 — WebSocket 하나로 창(지점)마다 패킷 줄을 받고 종료·묶음 명령을 보낸다.
// 줄은 초당 수백 개까지 와서 FLUSH_MS 마다 모아 한 번만 그린다. 화면을 떠나면 소켓이 닫히고 서버가 캡처를 멈춘다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { camelizeKeys, snakeizeKeys, tcpdumpApi } from '@/services/api';
import { getAuthToken } from '@/stores/authStore';
import type { StepRailItem } from '@/components/common/StepRail';
import type {
  TcpdumpCaptureState, TcpdumpMultiRequest, TcpdumpMultiResult, TcpdumpSessionEvent,
} from '@/types';

export interface CapturePaneState {
  state: TcpdumpCaptureState;
  lines: string[];
  packets: number;
  error: string | null;
  command: string;
  /** 이 창에서 돌고 있는 묶음 명령 수 */
  running: number;
}

interface Session {
  panes: Record<string, CapturePaneState>;
  steps: StepRailItem[];
  result: TcpdumpMultiResult | null;
  open: boolean;
}

const FLUSH_MS = 200;
/** 창 하나가 들고 있는 줄 수 — 넘으면 앞에서부터 버린다. */
const MAX_LINES = 1000;

const STEPS: StepRailItem[] = [
  { id: 'capture', label: '캡처 시작', status: 'pending' },
  { id: 'calls', label: '테스트 호출', status: 'pending' },
  { id: 'analyze', label: '판정', status: 'pending' },
];
const IDLE: Session = { panes: {}, steps: [], result: null, open: false };

const CLOSE_REASON: Record<number, string> = {
  1006: '서버와 연결이 끊겼습니다 — 네트워크·프록시(WebSocket 허용)를 확인하세요.',
  4401: '세션이 만료됐습니다 — 다시 로그인하세요.',
  4402: 'operator 이상 권한 또는 이 화면의 접근 권한이 필요합니다.',
};

function applyEvent(s: Session, e: TcpdumpSessionEvent): Session {
  if (e.type === 'step') {
    return { ...s, steps: s.steps.map((x) => (x.id === e.name ? { ...x, label: e.label, status: e.status } : x)) };
  }
  if (e.type === 'result') return { ...s, result: e.result };
  if (e.type === 'error') {
    return { ...s, steps: s.steps.map((x) => (x.status === 'running' ? { ...x, status: 'failed' } : x)) };
  }
  const p = s.panes[e.point];
  if (!p) return s;
  const put = (patch: Partial<CapturePaneState>) => ({ ...s, panes: { ...s.panes, [e.point]: { ...p, ...patch } } });
  const push = (lines: string[]) => [...p.lines, ...lines].slice(-MAX_LINES);
  switch (e.type) {
    case 'state': return put({ state: e.state, error: e.error, command: e.command });
    case 'lines': return put({ lines: push(e.lines), packets: e.packets ?? p.packets });
    case 'exec': return put({ lines: push([`$ ${e.command}`]), running: p.running + 1 });
    case 'exec_end': {
      const note = e.error ?? (e.exitCode ? `exit ${e.exitCode}` : '');
      return put({ lines: note ? push([`[${note}]`]) : p.lines, running: Math.max(0, p.running - 1) });
    }
  }
}

export function useTcpdumpSession(onError: (message: string) => void) {
  const [session, setSession] = useState<Session>(IDLE);
  const wsRef = useRef<WebSocket | null>(null);
  const onErrorRef = useRef(onError);
  useEffect(() => { onErrorRef.current = onError; });

  const close = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    ws?.close();
    setSession(IDLE);
  }, []);
  useEffect(() => () => { wsRef.current?.close(); wsRef.current = null; }, []);

  const start = useCallback((request: TcpdumpMultiRequest) => {
    wsRef.current?.close();
    const pane: CapturePaneState = { state: 'connecting', lines: [], packets: 0, error: null, command: '', running: 0 };
    setSession({
      panes: Object.fromEntries(request.points.map((p) => [p.name, pane])), steps: STEPS, result: null, open: true,
    });
    const ws = new WebSocket(tcpdumpApi.sessionUrl(getAuthToken()));
    wsRef.current = ws;
    let queue: TcpdumpSessionEvent[] = [];
    let timer: number | undefined;
    let failed = false;
    const flush = () => {
      timer = undefined;
      const batch = queue;
      queue = [];
      if (wsRef.current === ws) setSession((s) => batch.reduce(applyEvent, s));
    };
    ws.onopen = () => ws.send(JSON.stringify({ type: 'init', request: snakeizeKeys(request) }));
    ws.onmessage = (ev) => {
      const e = camelizeKeys<TcpdumpSessionEvent>(JSON.parse(String(ev.data)));
      if (e.type === 'error' && wsRef.current === ws) { failed = true; onErrorRef.current(e.message); }
      queue.push(e);
      timer ??= window.setTimeout(flush, FLUSH_MS);
    };
    ws.onclose = (ev) => {
      window.clearTimeout(timer);
      flush();
      if (wsRef.current !== ws) return;
      wsRef.current = null;
      if (!failed && ev.code !== 1000) onErrorRef.current(CLOSE_REASON[ev.code] ?? `연결이 끊겼습니다 (코드 ${ev.code}).`);
      setSession((s) => ({
        ...s,
        open: false,
        panes: Object.fromEntries(Object.entries(s.panes).map(([k, p]) => [k, {
          ...p, running: 0, state: p.state === 'failed' ? p.state : 'stopped',
        }])),
      }));
    };
  }, []);

  const send = (msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify(msg));
  };

  return {
    ...session,
    start,
    close,
    /** 고른 창만, 없으면 전부(진행 중인 테스트 호출 포함) 멈춘다. */
    stop: (points?: string[]) => send(points ? { type: 'stop', points } : { type: 'stop' }),
    exec: (points: string[], command: string) => send({ type: 'exec', points, command }),
  };
}
