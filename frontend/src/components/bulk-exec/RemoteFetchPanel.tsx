import { FolderInput, Square } from 'lucide-react';
import { CommandTraceList } from '@/components/common';
import { ExecutionStepsTimeline } from '@/components/daily-check';
import type { FetchFileResponse } from '@/services/api';
import { SMALL_INPUT } from './bulkExecStyles';
import type { KnownNode } from './types';

/** SCP "다른 노드에서 불러오기" — 원본 노드의 텍스트 파일을 업로드 내용으로 가져온다. */
export function RemoteFetchPanel({
  f, knownNodes, fetchSourceKey, setFetchSourceKey, fetchRemotePath, setFetchRemotePath,
  fetchFileMutation, doFetchFile, fetchDeniedHint, fetchTrace,
}: {
  f: (k: string) => string;
  knownNodes: KnownNode[];
  fetchSourceKey: string;
  setFetchSourceKey: (v: string) => void;
  fetchRemotePath: string;
  setFetchRemotePath: (v: string) => void;
  fetchFileMutation: { isPending: boolean; abort: () => void };
  doFetchFile: () => Promise<void>;
  fetchDeniedHint: string | undefined;
  fetchTrace: FetchFileResponse | null;
}) {
  return (
    <div className="mt-2 p-2.5 bg-secondary/30 border border-border rounded-xl space-y-2">
      <div>
        <label htmlFor={f('fetchSrc')} className="block text-xs text-foreground mb-1 font-semibold">원본 노드</label>
        <select
          id={f('fetchSrc')}
          value={fetchSourceKey}
          onChange={(e) => setFetchSourceKey(e.target.value)}
          className={SMALL_INPUT}
        >
          <option value="">노드를 선택하세요</option>
          {knownNodes.map((n) => (
            <option key={n.key} value={n.key}>{n.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={f('fetchPath')} className="block text-xs text-foreground mb-1 font-semibold">원격 파일 경로</label>
        <input
          id={f('fetchPath')}
          type="text"
          value={fetchRemotePath}
          onChange={(e) => setFetchRemotePath(e.target.value)}
          placeholder="/etc/hosts"
          className={`${SMALL_INPUT} font-mono`}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        위 인증 정보(사용자/포트/비밀번호|키)를 그대로 사용해 텍스트 파일을 읽어옵니다. 조회 전용이라 확인 없이 실행됩니다.
      </p>
      {fetchFileMutation.isPending ? (
        <button
          type="button"
          onClick={fetchFileMutation.abort}
          className="w-full flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-xl bg-secondary hover:bg-secondary/80 text-foreground border border-border"
        >
          <Square className="w-3 h-3 fill-current" aria-hidden /> 중지
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void doFetchFile()}
          disabled={!!fetchDeniedHint || !fetchSourceKey || !fetchRemotePath.trim()}
          title={fetchDeniedHint ?? '원본 노드의 텍스트 파일을 업로드 내용으로 불러오기'}
          aria-label={fetchDeniedHint ? `불러오기 — ${fetchDeniedHint}` : '불러오기'}
          className="w-full flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <FolderInput className="w-3 h-3" aria-hidden />
          불러오기
        </button>
      )}
      {fetchTrace && (fetchTrace.steps?.length || fetchTrace.commands?.length) ? (
        <div className="pt-1 border-t border-border space-y-2">
          <ExecutionStepsTimeline steps={fetchTrace.steps} />
          <CommandTraceList commands={fetchTrace.commands ?? []} />
        </div>
      ) : null}
    </div>
  );
}
