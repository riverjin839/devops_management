// 실행 추적 — "실행" 버튼의 진행 여부와 오류만 다룬다(CLAUDE.md riverjin839 요청, 2026-12-14 변경).
// 실행 로그 화면(RunLogPanel·「로그 보기」)은 없앴다. 실행 1건(`begin` → `end`) 동안 남긴 error/warn 줄을 모아
// 끝날 때 토스트 1개로 띄운다(같은 문장은 한 번만) — 최종 실패는 호출자가 `toast.error` 대신 `run.fail(사유)` 로 끝낸다. 오류가 있으면 오류 토스트(사유 앞 3줄 + 외 N건), 경고만 있으면 경고 토스트.
// info·cmd 줄은 버린다(성공 알림은 호출자가 띄운다). 노드에 나간 명령은 서버 `services/command_trace.py` 가 계속 기록한다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useToastSafe } from '@/components/common/Toast';
import { postSse, type SseEvent } from '@/lib/sse';
import { formatApiError, formatNumber } from '@/lib/utils';
import { camelizeKeys, snakeizeKeys } from '@/services/api';

export type RunLogLevel = 'info' | 'warn' | 'error' | 'cmd';
export type RunStepStatus = 'running' | 'done' | 'failed';

/** 대상별 진행 — 서버가 SSE `progress{done,total}` 를 보내는 실행만 있다. */
export interface RunProgressCount { done: number; total: number }

/** 실행 1건 전용 기록기 — `begin` 이 돌려준다. `end` 가 이 실행의 오류·경고를 토스트로 띄운다. */
export interface RunLogHandle {
  log: (level: RunLogLevel, message: string) => void;
  setStep: (name: string, label: string, status: RunStepStatus) => void;
  setProgress: (p: RunProgressCount) => void;
  end: () => void;
  /** 실패로 끝낸다 — 서버가 보낸 오류 줄과 사유를 토스트 1개로 띄운다. 화면을 떠난 뒤에도 뜬다(`end` 는 안 뜬다). */
  fail: (...reasons: string[]) => void;
  claim: () => void;
}

export interface RunLog {
  running: boolean;
  progress: RunProgressCount | null;
  /** 실행 시작 — 그 실행 전용 핸들을 돌려준다. */
  begin: (title: string, firstMessage?: string) => RunLogHandle;
  /** 핸들 없이 기록 — 가장 최근에 시작한 실행에 붙는다. */
  log: (level: RunLogLevel, message: string) => void;
  setStep: (name: string, label: string, status: RunStepStatus) => void;
  /** 진행 중인 실행 전부를 끝낸다(각 실행의 오류·경고 토스트를 띄운다). */
  end: () => void;
  clear: () => void;
}

const LEVELS: RunLogLevel[] = ['info', 'warn', 'error', 'cmd'];

export function toRunLogLevel(v: unknown): RunLogLevel {
  return LEVELS.includes(v as RunLogLevel) ? (v as RunLogLevel) : 'info';
}

interface ActiveRun { title: string; errors: string[]; warns: string[] }

const MAX_LINES = 3;

export function summarizeLines(lines: string[]): string {
  const head = lines.slice(0, MAX_LINES).join('\n');
  return lines.length > MAX_LINES ? `${head}\n외 ${lines.length - MAX_LINES}건` : head;
}

export function useRunLog(): RunLog {
  const toast = useToastSafe();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<RunProgressCount | null>(null);
  const active = useRef(new Map<number, ActiveRun>());
  const seq = useRef(0);
  const last = useRef<number | null>(null);

  const record = useCallback((r: ActiveRun | undefined, level: RunLogLevel, message: string) => {
    if (!r) return;
    const lines = level === 'error' ? r.errors : level === 'warn' ? r.warns : null;
    if (lines && !lines.includes(message)) lines.push(message);
  }, []);

  const finish = useCallback((id: number) => {
    const r = active.current.get(id);
    if (!r) return;
    active.current.delete(id);
    if (r.errors.length) toastRef.current.error(`${r.title} 실패`, summarizeLines(r.errors));
    else if (r.warns.length) toastRef.current.warning(`${r.title} — 경고 ${r.warns.length}건`, summarizeLines(r.warns));
    setRunning(active.current.size > 0);
    setProgress(null);
  }, []);

  const begin = useCallback((title: string): RunLogHandle => {
    const id = ++seq.current;
    const r: ActiveRun = { title, errors: [], warns: [] };
    active.current.set(id, r);
    last.current = id;
    setRunning(true);
    setProgress(null);
    return {
      log: (level, message) => record(active.current.get(id), level, message),
      setStep: () => {},
      setProgress: (p) => { if (active.current.has(id)) setProgress(p); },
      end: () => finish(id),
      fail: (...reasons) => {
        reasons.forEach((m) => record(r, 'error', m));
        active.current.set(id, r);
        finish(id);
      },
      claim: () => {},
    };
  }, [record, finish]);

  const log = useCallback((level: RunLogLevel, message: string) => {
    const id = last.current;
    const r = id != null ? active.current.get(id) : undefined;
    if (r) record(r, level, message);
    else if (level === 'error') toastRef.current.error('실행 실패', message);
    else if (level === 'warn') toastRef.current.warning('경고', message);
  }, [record]);

  const end = useCallback(() => {
    [...active.current.keys()].forEach(finish);
  }, [finish]);

  // 화면을 떠나면 진행 중이던 실행은 토스트 없이 버린다.
  useEffect(() => {
    const runs = active.current;
    return () => { runs.clear(); };
  }, []);

  const setStep = useCallback(() => {}, []);
  const clear = useCallback(() => {}, []);

  return { running, progress, begin, log, setStep, end, clear };
}

/** 서버 SSE 의 `log`·`step` 이벤트를 실행 로그에 그대로 반영한다(`result`·`error` 는 호출자가 처리).
 *  이벤트 규약: log{level,ts,message} · step{name,label,status: running|done|failed}. */
export function applyRunEvent(run: Pick<RunLog, 'log' | 'setStep'>, evt: SseEvent): void {
  if (evt.type === 'log') run.log(toRunLogLevel(evt.level), String(evt.message ?? ''));
  else if (evt.type === 'step') {
    const st: RunStepStatus = evt.status === 'failed' ? 'failed' : evt.status === 'done' ? 'done' : 'running';
    run.setStep(String(evt.name ?? ''), String(evt.label ?? evt.name ?? ''), st);
  }
}

/** 저장된 실행 기록 한 줄(서버 DB 의 지난 실행 로그). */
export interface RunLogLine { ts: string; level: RunLogLevel; message: string }

/** 지난 실행 기록(DB)을 LogViewer 텍스트로 — `HH:MM:SS LEVEL message`. 실시간 실행 로그 화면용이 아니다. */
export function formatRunLog(lines: RunLogLine[]): string {
  return lines
    .map((l) => {
      const t = new Date(l.ts);
      const hhmmss = Number.isNaN(t.getTime()) ? l.ts : t.toLocaleTimeString('ko-KR', { hour12: false });
      return `${hhmmss} ${l.level.toUpperCase().padEnd(5)} ${l.message}`;
    })
    .join('\n');
}

// ── 단건 요청·큐잉·SSE 실행 헬퍼 — 실패·경고는 토스트 (DESIGN_SYSTEM.md §12.9.1) ─────────────

/** 실행 로그 한 줄 — `[level, message]`. */
export type RunLogEntry = [RunLogLevel, string];

/** 시작 시각(`performance.now()`)부터의 경과 — "1234ms" / "12.3s". */
export function elapsed(t0: number): string {
  const ms = Math.round(performance.now() - t0);
  return ms < 10_000 ? `${formatNumber(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function isAbortError(e: unknown): boolean {
  const x = e as { name?: string; code?: string } | null;
  return x?.name === 'CanceledError' || x?.code === 'ERR_CANCELED' || x?.name === 'AbortError';
}

/** 실행 결과 — `run` 은 이 실행의 핸들(`keepOpen` 이면 이어서 `pollIntoRunLog`·`end` 에 넘긴다). */
export type RunLoggedResult<T> =
  | { ok: true; data: T; run: RunLogHandle }
  | { ok: false; error: unknown; aborted: boolean; run: RunLogHandle };

/**
 * 단건 요청형 실행(동기 1응답)을 감싼다. throw 하지 않고 결과 union 을 돌려준다 —
 * 실패 토스트(`formatApiError(r.error)` 로 구체적 사유)·성공 토스트·결과 표는 호출자가 처리한다.
 * `keepOpen` 이면 끝내지 않는다(큐잉 후 `pollIntoRunLog` 로 이어가는 경우).
 */
export async function runLogged<T>(
  runLog: Pick<RunLog, 'begin'>,
  opts: { title: string; fn: (run: RunLogHandle) => Promise<T>; keepOpen?: boolean },
): Promise<RunLoggedResult<T>> {
  const { title, fn, keepOpen = false } = opts;
  const run = runLog.begin(title);
  try {
    const data = await fn(run);
    if (!keepOpen) run.end();
    return { ok: true, data, run };
  } catch (error) {
    run.end();
    return { ok: false, error, aborted: isAbortError(error), run };
  }
}

/**
 * 큐잉(Celery)형 실행의 진행을 도메인 리소스 폴링으로 실행 로그에 이어 쓴다.
 * `describe(snap, prev)` 가 이전 스냅샷과 비교해 새로 생긴 변화만 줄로 돌려준다.
 * `isDone` 이 참이 되거나 `timeoutMs` 가 지나거나 `signal` 이 abort 되면 끝내고 end 를 부른다.
 * 조회 실패는 warn 한 줄만 남기고 계속 폴링한다(백엔드 일시 오류로 로그가 끊기지 않게).
 */
export async function pollIntoRunLog<S>(
  run: Pick<RunLog, 'log' | 'end'> & { claim?: () => void },
  opts: {
    fetch: () => Promise<S>;
    describe: (snap: S, prev: S | undefined) => RunLogEntry[];
    isDone: (snap: S) => boolean;
    intervalMs?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  },
): Promise<S | undefined> {
  const { fetch, describe, isDone, intervalMs = 2000, timeoutMs = 180_000, signal } = opts;
  const t0 = performance.now();
  let prev: S | undefined;
  let warned = false;
  const sleep = (ms: number) => new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
  try {
    for (;;) {
      if (signal?.aborted) return prev;
      try {
        // 폴링 요청이 이 실행 것임을 표시 — 응답의 실행 명령이 다른 실행 로그로 가지 않게.
        run.claim?.();
        const snap = await fetch();
        for (const [level, msg] of describe(snap, prev)) run.log(level, msg);
        prev = snap;
        if (isDone(snap)) return snap;
      } catch (e) {
        if (!warned) { run.log('warn', `진행 조회 실패(재시도) — ${formatApiError(e)}`); warned = true; }
      }
      if (performance.now() - t0 > timeoutMs) {
        run.log('warn', `${Math.round(timeoutMs / 1000)}초 안에 끝나지 않아 추적 중지 — 백그라운드에서 계속 진행될 수 있음`);
        return prev;
      }
      await sleep(intervalMs);
    }
  } finally {
    run.end();
  }
}

/**
 * SSE 실행(서버가 단계를 흘리는 실행)을 감싼다(D-135). 서버 `log` 의 error/warn 줄은 끝날 때 토스트 1개로 모아 뜨고,
 * `error` 이벤트·연결 실패는 `{ok:false}` 로 돌려준다(실패 토스트는 호출자). ``result`` 는 camelCase 로 바꿔 돌려준다. 본문은 camelCase 로 넘기면 snake_case 로 보낸다.
 * throw 하지 않고 `runLogged` 와 같은 결과 union 을 돌려준다.
 */
export async function streamLogged<T>(
  runLog: Pick<RunLog, 'begin'>,
  opts: {
    title: string;
    url: string;
    body: unknown;
    signal?: AbortSignal;
    headers?: Record<string, string>;
    /** 모든 SSE 이벤트를 먼저 받아 본다(단계 레일처럼 화면 상태를 갱신할 때). */
    onEvent?: (evt: SseEvent) => void;
  },
): Promise<RunLoggedResult<T>> {
  const { title, url, body, signal, headers, onEvent } = opts;
  const run = runLog.begin(title);
  let result: T | undefined;
  let streamError: string | null = null;
  try {
    await postSse(url, snakeizeKeys(body), (evt) => {
      onEvent?.(evt);
      if (evt.type === 'result') result = camelizeKeys<T>(evt.result);
      else if (evt.type === 'error') streamError = String(evt.message ?? '실행 실패');
      else if (evt.type === 'progress') run.setProgress({ done: Number(evt.done), total: Number(evt.total) });
      else applyRunEvent(run, evt);
    }, signal, headers);
    if (streamError) throw new Error(streamError);
    if (result === undefined) throw new Error('결과 없이 스트림이 끝났습니다.');
    run.end();
    return { ok: true, data: result, run };
  } catch (error) {
    run.end();
    return { ok: false, error, aborted: isAbortError(error), run };
  }
}

/** 콘솔형 단건 실행(stdout/stderr 를 돌려주는 SSH·kubectl 실행) 응답 → 실행 로그 줄(D-135).
 *  출력 본문은 ExecOutputTabs/LogViewer 가 보여주므로 여기서는 결과 요약만 남긴다. */
export interface ConsoleRunLike {
  host?: string | null;
  exitCode?: number | null;
  durationMs?: number | null;
  stderr?: string | null;
  error?: string | null;
  status?: string | null;
  executedCommand?: string | null;
}

export function consoleRunLines(res: ConsoleRunLike | ConsoleRunLike[], label?: string): RunLogEntry[] {
  const rows = Array.isArray(res) ? res : [res];
  const out: RunLogEntry[] = [];
  let failed = 0;
  for (const r of rows) {
    const firstErr = (r.error || '').trim()
      || (r.stderr || '').split('\n').map((l) => l.trim()).find(Boolean)
      || '';
    const bad = !!r.error || (r.status != null && r.status !== 'ok' && r.status !== 'success')
      || (r.exitCode != null && r.exitCode !== 0);
    if (bad) failed += 1;
    const parts = [r.host || label || '결과'];
    if (r.status) parts.push(r.status);
    parts.push(`exit ${r.exitCode ?? '—'}`);
    if (r.durationMs != null) parts.push(`${formatNumber(r.durationMs)}ms`);
    if (bad && firstErr) parts.push(`오류 — ${firstErr.slice(0, 200)}`);
    out.push([bad ? 'error' : 'info', parts.join(' · ')]);
  }
  if (rows.length > 1) {
    out.push([failed ? 'warn' : 'info', `대상 ${rows.length} · 성공 ${rows.length - failed} · 실패 ${failed}`]);
  }
  return out;
}
