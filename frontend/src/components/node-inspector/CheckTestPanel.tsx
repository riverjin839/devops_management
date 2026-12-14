// 검사 시험 실행 — 검사 1개를 노드 1대(노드 간 검사는 비교할 노드 전부)에 돌려 본다. 저장하지 않는다.
// 저장 전 편집 내용(draft)으로 시험할 수 있다. 실행 로그는 실시간(관리자는 실제 나간 명령 줄), 「로그 보기」로 접는다.
import { useRef, useState } from 'react';
import { FlaskConical, Square } from 'lucide-react';
import { InfoHint, RunLogPanel } from '@/components/common';
import { useLogPref } from '@/hooks/useLogPref';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import { nodeInspectorApi } from '@/services/api';
import type { NodeInspectCheckInput, NodeInspectCheckTestResult } from '@/types';
import { SshAccessFields } from './SshAccessFields';
import { ValidationStatusIcon } from './ValidationStatusIcon';
import type { SshAccess } from './sshAccess';
import { sshReady, sshRequest } from './sshAccess';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm');

function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '없음';
  return typeof v === 'string' ? v : JSON.stringify(v);
}

export function CheckTestPanel({ clusterId, checkId, draft, isSsh, isCross, nodeNames, ssh, onSshChange, canRun, disabledReason }: {
  clusterId: string;
  checkId: string;
  /** 저장 전 바뀐 필드(없으면 저장된 정의로 시험) */
  draft: NodeInspectCheckInput | null;
  isSsh: boolean;
  isCross: boolean;
  nodeNames: string[];
  ssh: SshAccess;
  onSshChange: (v: SshAccess) => void;
  canRun: boolean;
  disabledReason?: string;
}) {
  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('node-inspector-check-test');
  const [node, setNode] = useState('');
  const [result, setResult] = useState<NodeInspectCheckTestResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const running = runLog.running;
  const credsOk = !isSsh || sshReady(ssh);

  const start = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setResult(null);
    const res = await streamLogged<NodeInspectCheckTestResult>(runLog, {
      title: `${checkId} 시험 실행`,
      first: `시험 요청 — ${isCross ? '비교할 노드 전부' : (node.trim() || '첫 노드')}${draft ? ' · 저장 전 편집 내용' : ''}`
        + (isSsh ? (ssh.enabled ? ` · SSH ${ssh.username.trim()}:${ssh.port}` : ' · SSH 없음') : ''),
      url: nodeInspectorApi.checkTestStreamUrl(clusterId, checkId),
      body: { node: isCross ? null : (node.trim() || null), draft, ssh: isSsh ? sshRequest(ssh) : null },
      signal: ac.signal,
      summarize: (r) => [[r.finding.status === 'fail' || r.finding.status === 'error' ? 'warn' : 'info',
        `판정 ${r.finding.status} · 노드 ${r.nodes.length}대`]],
    });
    abortRef.current = null;
    if (res.ok) setResult(res.data);
  };

  return (
    <div className="flex flex-col gap-3">
      {!isCross && (
        <div>
          <div className="mb-1 flex items-center gap-1">
            <label htmlFor="ni-test-node" className="text-xs text-muted-foreground">노드</label>
            <InfoHint label="노드" text="비우면 대상 패턴에 맞는 첫 노드에서 돌린다." />
          </div>
          <input id="ni-test-node" list="ni-test-nodes" value={node} onChange={(e) => setNode(e.target.value)}
            placeholder="자동" className={`${INPUT} font-mono`} />
          <datalist id="ni-test-nodes">{nodeNames.map((n) => <option key={n} value={n}>{n}</option>)}</datalist>
        </div>
      )}
      {isCross && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          노드 전부
          <InfoHint label="노드" text="노드 간 검사는 비교할 노드 전부에서 읽는다." />
        </p>
      )}
      {isSsh && <SshAccessFields value={ssh} onChange={onSshChange} sshCheckCount={1} />}
      {running ? (
        <button type="button" onClick={() => abortRef.current?.abort()}
          className="h-8 flex items-center justify-center gap-2 rounded-xl border border-border bg-secondary px-4 text-sm font-medium text-foreground hover:bg-secondary/80">
          <Square className="h-4 w-4 fill-current" aria-hidden /> 중지
        </button>
      ) : (
        <button type="button" onClick={() => { void start(); }} disabled={!canRun || !credsOk}
          title={!canRun ? disabledReason : !credsOk ? 'SSH 계정과 비밀번호 또는 개인 키를 넣으세요' : '이 검사만 시험 실행 (저장 안 함)'}
          aria-label={!canRun && disabledReason ? `시험 실행 — ${disabledReason}` : '시험 실행'}
          className="flex h-8 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
          <FlaskConical className="h-4 w-4" aria-hidden /> 시험 실행
        </button>
      )}
      <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog} maxHeight="14rem"
        idleHint="시험 실행 로그가 여기에 실시간으로 쌓입니다." />
      {result && (
        <div className="space-y-2" aria-live="polite">
          <div className="flex items-start gap-2 text-sm">
            <ValidationStatusIcon status={result.finding.status} className="mt-0.5 h-4 w-4" />
            <span className="text-foreground">{result.finding.message}</span>
          </div>
          {result.finding.rule && <p className="text-xs text-muted-foreground">기준: {result.finding.rule}</p>}
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="py-1 pr-2 font-normal">노드</th>
                <th scope="col" className="py-1 font-normal">읽은 값</th>
              </tr>
            </thead>
            <tbody>
              {result.nodes.map((r) => {
                const bad = result.finding.nodes.includes(r.node);
                return (
                  <tr key={r.node} className="border-t border-border align-top">
                    <td className="py-1 pr-2 font-mono">{r.node}</td>
                    <td className={`py-1 font-mono break-all ${r.error ? 'text-muted-foreground' : bad ? 'text-status-warning' : 'text-foreground'}`}>
                      {r.error ? `수집 실패 — ${r.error}` : show(r.value)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {result.raw.map((r) => (
            <div key={r.node}>
              <p className="mb-1 text-xs text-muted-foreground">
                {r.node} 원래 출력 · 종료 코드 {r.rc ?? '없음(끝나지 않음)'}
              </p>
              <code className="block max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md bg-secondary px-2 py-1.5 font-mono text-xs text-foreground">
                {r.out || '(출력 없음)'}{r.stderr ? `\n— stderr —\n${r.stderr}` : ''}
              </code>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
