import { ChevronRight, Zap } from 'lucide-react';
import { LABEL, SMALL_INPUT, SEG_BTN } from './bulkExecStyles';

/** 고급 설정 — 실행 방식·제한 시간·묶음 */
export function AdvancedSettings({
  f, advancedSummary, mode, setMode, parallelism, setParallelism,
  connectTimeout, setConnectTimeout, execTimeout, setExecTimeout,
  chunkSize, setChunkSize, chunkPauseMs, setChunkPauseMs,
}: {
  f: (k: string) => string;
  advancedSummary: string;
  mode: 'sequential' | 'parallel';
  setMode: (v: 'sequential' | 'parallel') => void;
  parallelism: number;
  setParallelism: (v: number) => void;
  connectTimeout: number;
  setConnectTimeout: (v: number) => void;
  execTimeout: number;
  setExecTimeout: (v: number) => void;
  chunkSize: number;
  setChunkSize: (v: number) => void;
  chunkPauseMs: number;
  setChunkPauseMs: (v: number) => void;
}) {
  return (
    <details className="group">
      <summary className="cursor-pointer text-sm font-semibold list-none flex items-center gap-1.5">
        <ChevronRight className="w-3.5 h-3.5 group-open:rotate-90 transition-transform" aria-hidden />
        고급 설정
        <span className="text-xs font-normal text-muted-foreground truncate">{advancedSummary}</span>
      </summary>
      <div className="mt-2 space-y-3">
        <div>
          <p id={f('modeLabel')} className={LABEL}>실행 방식</p>
          <div className="flex items-center bg-secondary/60 rounded-xl p-[3px] gap-px" role="group" aria-labelledby={f('modeLabel')}>
            {(['parallel', 'sequential'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} className={`flex-1 ${SEG_BTN(mode === m)}`}>
                {m === 'parallel' ? <><Zap className="w-3 h-3 inline mr-1" aria-hidden />병렬</> : '순차'}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {mode === 'parallel' && (
            <div>
              <label htmlFor={f('par')} className={LABEL}>동시성</label>
              <input id={f('par')} type="number" min={1} max={50} value={parallelism} onChange={(e) => setParallelism(Number(e.target.value) || 1)} className={SMALL_INPUT} />
            </div>
          )}
          <div>
            <label htmlFor={f('cto')} className={LABEL}>연결 제한 시간(초)</label>
            <input id={f('cto')} type="number" min={1} max={60} value={connectTimeout} onChange={(e) => setConnectTimeout(Number(e.target.value) || 8)} className={SMALL_INPUT} />
          </div>
          <div>
            <label htmlFor={f('eto')} className={LABEL}>실행 제한 시간(초)</label>
            <input id={f('eto')} type="number" min={1} max={600} value={execTimeout} onChange={(e) => setExecTimeout(Number(e.target.value) || 60)} className={SMALL_INPUT} />
          </div>
          <div>
            <label htmlFor={f('chunk')} className={LABEL}>묶음 크기(개)</label>
            <input id={f('chunk')} type="number" min={1} max={200} value={chunkSize} onChange={(e) => setChunkSize(Number(e.target.value) || 30)} className={SMALL_INPUT} />
          </div>
          <div>
            <label htmlFor={f('pause')} className={LABEL}>묶음 간 대기(ms)</label>
            <input id={f('pause')} type="number" min={0} max={5000} step={50} value={chunkPauseMs} onChange={(e) => setChunkPauseMs(Number(e.target.value) || 0)} className={SMALL_INPUT} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          노드별 SSH 접속·명령 실행 최대 시간입니다. 묶음 크기만큼 병렬 실행한 뒤 대기 시간만큼 쉬고 다음 묶음으로 넘어갑니다(베스천·게이트웨이 순간 부하 완화).
        </p>
      </div>
    </details>
  );
}
