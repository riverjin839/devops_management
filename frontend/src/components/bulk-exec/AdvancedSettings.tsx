import { SegTabs } from '@/components/common/SegTabs';
import { ChevronRight, Zap } from 'lucide-react';
import { LABEL, SMALL_INPUT } from './bulkExecStyles';
import { InfoHint } from '@/components/common/InfoHint';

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
          <SegTabs value={mode} onChange={setMode} labelledBy={f('modeLabel')} size="md" fill
            options={[['parallel', <><Zap className="w-3 h-3" aria-hidden />병렬</>], ['sequential', '순차']] as const} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {mode === 'parallel' && (
            <div>
              <label htmlFor={f('par')} className={LABEL}>동시성</label>
              <input id={f('par')} type="number" min={1} max={50} value={parallelism} onChange={(e) => setParallelism(Number(e.target.value) || 1)} className={SMALL_INPUT} />
            </div>
          )}
          <div>
            <label htmlFor={f('cto')} className={LABEL}>연결 제한 시간(초) <InfoHint text="노드별 SSH 접속 최대 시간" /></label>
            <input id={f('cto')} type="number" min={1} max={60} value={connectTimeout} onChange={(e) => setConnectTimeout(Number(e.target.value) || 8)} className={SMALL_INPUT} />
          </div>
          <div>
            <label htmlFor={f('eto')} className={LABEL}>실행 제한 시간(초) <InfoHint text="노드별 명령 실행 최대 시간" /></label>
            <input id={f('eto')} type="number" min={1} max={600} value={execTimeout} onChange={(e) => setExecTimeout(Number(e.target.value) || 60)} className={SMALL_INPUT} />
          </div>
          <div>
            <label htmlFor={f('chunk')} className={LABEL}>묶음 크기(개) <InfoHint text="이만큼 실행한 뒤 대기하고 다음 묶음으로 넘어갑니다." /></label>
            <input id={f('chunk')} type="number" min={1} max={200} value={chunkSize} onChange={(e) => setChunkSize(Number(e.target.value) || 30)} className={SMALL_INPUT} />
          </div>
          <div>
            <label htmlFor={f('pause')} className={LABEL}>묶음 간 대기(ms) <InfoHint text="베스천·게이트웨이 순간 부하를 줄이려고 묶음 사이에 쉬는 시간" /></label>
            <input id={f('pause')} type="number" min={0} max={5000} step={50} value={chunkPauseMs} onChange={(e) => setChunkPauseMs(Number(e.target.value) || 0)} className={SMALL_INPUT} />
          </div>
        </div>
      </div>
    </details>
  );
}
