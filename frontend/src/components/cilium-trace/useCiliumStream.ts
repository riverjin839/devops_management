import { useEffect, useRef, useState } from 'react';
import type { RunLog, RunLogHandle } from '@/hooks/useRunLog';
import { type SseStreamHandle, startSseStream } from './api';

/** 서버가 스트림을 닫았을 때 목록 끝에 붙는 안내 줄(D-174 ②). */
const STREAM_ENDED_NOTE = '스트림이 종료됐습니다(서버) — 다시 시작하세요';

/** 스트림 수명주기 알림 — 실행 로그에 남기려고 쓴다(첫 이벤트·서버 종료·오류). */
interface StreamLifecycle {
  onFirst?: () => void;
  onError?: (err: string, received: number) => void;
  onEnd?: (received: number) => void;
}

/**
 * Monitor·Hubble 공용 SSE 스트림 상태 — 80ms 묶음 반영(화면 폭주 방지) + 일시정지 + 서버 종료 감지.
 *
 * D-174 ① 일시정지는 `pausedRef` 로 읽는다 — 예전엔 flush 타이머가 `start()` 시점의 `paused`(=false)를
 * 클로저로 잡아 눌러도 화면이 계속 흘렀다. 일시정지 중 들어온 이벤트는 버퍼(상한 `cap`)에 모였다가
 * 재개 시 반영된다. D-174 ② 서버 종료·오류·사용자 중단 모두 같은 `finish()` 로 타이머를 정리하고
 * "실행 중" 상태를 해제한다.
 */
export function useBufferedSseStream<T>(cap: number, makeNote: (text: string) => T) {
  const [events, setEvents] = useState<T[]>([]);
  const [running, setRunning] = useState(false);
  const [paused, setPausedState] = useState(false);
  const [ended, setEnded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pausedRef = useRef(false);
  const handleRef = useRef<SseStreamHandle | null>(null);
  const buffer = useRef<T[]>([]);
  const timer = useRef<number | null>(null);
  const gen = useRef(0);
  /** 이번 스트림에서 받은 이벤트 수(상한으로 잘린 것 포함) — 실행 로그 요약용. */
  const received = useRef(0);

  const setPaused = (v: boolean) => { pausedRef.current = v; setPausedState(v); };
  const clearTimer = () => {
    if (timer.current != null) window.clearInterval(timer.current);
    timer.current = null;
  };
  const flush = (force: boolean) => {
    if ((!force && pausedRef.current) || buffer.current.length === 0) return;
    const chunk = buffer.current;
    buffer.current = [];
    setEvents((prev) => {
      const next = [...prev, ...chunk];
      return next.length > cap ? next.slice(next.length - cap) : next;
    });
  };
  const finish = () => {
    clearTimer();
    handleRef.current = null;
    setRunning(false);
    setPaused(false);
  };

  // 화면 이탈 시 스트림·타이머 정리
  useEffect(() => () => {
    gen.current += 1;
    handleRef.current?.abort();
    if (timer.current != null) window.clearInterval(timer.current);
  }, []);

  const start = (url: string, toEvent: (line: string) => T, life: StreamLifecycle = {}) => {
    handleRef.current?.abort();
    clearTimer();
    const my = ++gen.current;
    buffer.current = [];
    received.current = 0;
    setEvents([]);
    setErr(null);
    setEnded(false);
    setRunning(true);
    setPaused(false);
    handleRef.current = startSseStream(
      url,
      (line) => {
        if (my !== gen.current) return;
        received.current += 1;
        if (received.current === 1) life.onFirst?.();
        buffer.current.push(toEvent(line));
        if (buffer.current.length > cap) buffer.current.splice(0, buffer.current.length - cap);
      },
      (e) => {
        if (my !== gen.current) return;
        flush(true);
        finish();
        setErr(e);
        life.onError?.(e, received.current);
      },
      () => {
        if (my !== gen.current) return;
        buffer.current.push(makeNote(STREAM_ENDED_NOTE));
        flush(true);
        finish();
        setEnded(true);
        life.onEnd?.(received.current);
      },
    );
    timer.current = window.setInterval(() => flush(false), 80);
  };

  /** 사용자 중지 — 받은 이벤트 수를 돌려준다. */
  const stop = (): number => {
    gen.current += 1;
    handleRef.current?.abort();
    flush(true);
    finish();
    return received.current;
  };

  const clear = () => { setEvents([]); buffer.current = []; };
  const togglePause = () => setPaused(!pausedRef.current);

  return { events, running, paused, ended, err, start, stop, clear, togglePause };
}

/**
 * 스트림 1건을 실행 로그에 잇는다 — 시작 요청·첫 이벤트·서버 종료·오류·사용자 중지를 한 실행으로 기록.
 * 이벤트 본문은 결과 패널(실시간 이벤트/흐름)에 쌓이고, 실행 로그에는 수명주기만 남긴다.
 */
export function useStreamRunLog(runLog: RunLog) {
  const handle = useRef<RunLogHandle | null>(null);
  // 언마운트(클러스터 전환) 시 스트림이 끊기므로 실행도 끝낸다.
  useEffect(() => () => {
    handle.current?.log('warn', '화면 전환으로 스트림 종료');
    handle.current?.end();
    handle.current = null;
  }, []);
  const begin = (title: string, first: string): StreamLifecycle => {
    handle.current?.end();
    const h = runLog.begin(title, first);
    handle.current = h;
    const t0 = performance.now();
    const secs = () => `${((performance.now() - t0) / 1000).toFixed(1)}s`;
    return {
      onFirst: () => h.log('info', `첫 이벤트 수신 (${secs()}) — 이벤트 본문은 결과 패널`),
      onError: (e, n) => { h.log('error', `스트림 오류 — ${e} (수신 ${n}건, ${secs()})`); h.end(); if (handle.current === h) handle.current = null; },
      onEnd: (n) => { h.log('warn', `${STREAM_ENDED_NOTE} (수신 ${n}건, ${secs()})`); h.end(); if (handle.current === h) handle.current = null; },
    };
  };
  const stopped = () => {
    const h = handle.current;
    if (!h) return;
    h.end();
    handle.current = null;
  };
  const note = (level: 'info' | 'warn', msg: string) => handle.current?.log(level, msg);
  return { begin, stopped, note };
}
