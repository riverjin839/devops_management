import { SSH_AUTH_OPTIONS } from '@/components/common/sshAuthOptions';
import { SegTabs } from '@/components/common/SegTabs';
import { SHEET_TH } from '@/components/ui/sheet';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { X, Cable, Play, Loader2 } from 'lucide-react';
import { bulkExecApi } from '@/services/api';
import type { NodeSummary } from '@/services/api';
import type { NicCollectRequest, NicCollectResponse } from '@/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAbortableMutation } from '@/hooks/useAbortableMutation';
import { useRunLog } from '@/hooks/useRunLog';
import { DoubleScrollX, RunProgress, useToast } from '@/components/common';
import { useModalA11y } from '@/components/common/useModalA11y';
import { RawOutputDetails, CollectErrorList } from './RawOutputDetails';
import { streamCollect, toastCollected } from './collectRunLog';
import { formatApiError, cn, formatNumber } from '@/lib/utils';
import { COLLECT_POPUP_CLASS } from '@/lib/popupRect';
import { fieldClass } from '@/components/ui/input';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';
import { buttonVariants } from '@/components/ui/button';
import { useSshLogin } from '@/hooks/useSshLogin';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';

interface Props {
  open: boolean;
  clusterId: string;
  onClose: () => void;
}

/** NIC 현재 값 수집(서비스 구성 ▸ NIC · K8S MANAGER ▸ NIC 탭) — 노드마다 SSH 로 **조회 명령만**(sysfs·/proc/net/bonding·ethtool -g/-l/-k/-i/-S) 실행.
 *  결과는 노드 파라미터 에이전트 보고와 같은 NIC 상태 + 서비스 구성 `nic:{node}` 스냅샷(설정 값이 같으면 저장 안 함).
 *  에이전트가 없는 클러스터도 NIC 화면·설정 비교를 쓸 수 있게 한다. 노드 수백 대는 동시 실행 수로 조절.
 */
export function NicCollectModal({ open, clusterId, onClose }: Props) {
  const toast = useToast();
  const qc = useQueryClient();

  // 자격증명 (세션 한정)
  const { username, setUsername, password, setPassword } = useSshLogin({ open });
  const [port, setPort] = useState(22);
  const [authMode, setAuthMode] = useState<'password' | 'key'>('password');
  const [privateKey, setPrivateKey] = useState('');
  const [useSudo, setUseSudo] = useState(false);

  const [parallelism, setParallelism] = useState(20);

  // 대상
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<NicCollectResponse | null>(null);

  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) setResult(null); }, [open]);
  useEffect(() => { if (result) resultRef.current?.scrollIntoView({ block: 'start' }); }, [result]);

  const usernameId = useId();
  const portId = useId();
  const parallelismId = useId();
  const titleId = useId();
  const dialogRef = useModalA11y(open, onClose);

  const nodeQ = useQuery({
    queryKey: ['nic-collect-nodes', clusterId],
    queryFn: () => bulkExecApi.nodeList(clusterId).then((r) => r.data.nodes),
    enabled: open && !!clusterId,
  });
  const nodes: NodeSummary[] = useMemo(() => nodeQ.data ?? [], [nodeQ.data]);

  // 처음 열릴 때 모든 노드 자동 선택
  useEffect(() => {
    if (!open) return;
    if (nodes.length === 0) return;
    setSelected(new Set(nodes.map((n) => n.internalIp || n.name).filter(Boolean) as string[]));
  }, [open, nodes]);

  const hostNames = useMemo(() => Object.fromEntries(nodes.map((n) => [n.internalIp || n.name, n.name])), [nodes]);

  // 실행 로그(D-135) — 수집을 SSE 스트림으로 실행해 서버가 흘리는 시작·호스트별 결과([i/N])·요약 줄을 실시간으로 쌓는다.
  // 결과 표·토스트·중지는 기존 mutation 흐름 그대로(streamCollect 가 동기 응답과 같은 본문을 돌려준다).
  const runLog = useRunLog();
  const collectMut = useAbortableMutation({
    mutationFn: (_: void, signal) =>
      streamCollect<NicCollectResponse>(runLog, {
        title: 'NIC 현재 값 수집',
        clusterId,
        kind: 'nic',

        body: {
          hosts: Array.from(selected),
          port,
          username,
          password: authMode === 'password' ? password : undefined,
          privateKey: authMode === 'key' ? privateKey : undefined,
          useSudo,
          parallelism,
          hostNames: Object.fromEntries([...selected].map((h) => [h, hostNames[h] ?? h])),
        } satisfies NicCollectRequest,

        signal
      }),
    onSuccess: (d) => {
      setResult(d);
      void qc.invalidateQueries({ queryKey: ['nic-watch'] });
      toastCollected(toast, 'NIC', d, `${formatNumber(d.changed)}대 저장`);
    },
    onError: (e: unknown) => {
      toast.error('수집 실패', formatApiError(e));
    },
  });

  const handleRun = () => collectMut.mutate();

  const canRun = selected.size > 0
    && (authMode === 'password' ? !!password : !!privateKey.trim());

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={() => !collectMut.isPending && onClose()} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={cn('relative bg-card border border-border rounded-xl shadow-2xl overflow-hidden flex flex-col', COLLECT_POPUP_CLASS)}>
        <div className="flex items-center gap-3 px-5 py-4 border-b border-border bg-surface-container-high">
          <Cable className="w-4 h-4 text-muted-foreground flex-shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <h2 id={titleId} className="text-base font-semibold">NIC 현재 값 수집</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              노드마다 SSH 로 조회 명령만 실행한다 — <span className="font-mono">/sys/class/net</span>·<span className="font-mono">/proc/net/bonding</span>·
              <span className="font-mono">ethtool -g -l -k -i -S</span>. 노드 설정은 바꾸지 않는다.
            </p>
          </div>
          <button onClick={onClose} disabled={collectMut.isPending} title="닫기" aria-label="닫기"
            className="p-1 rounded hover:bg-secondary text-muted-foreground disabled:opacity-40">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 px-5 py-4 overflow-y-auto space-y-4">
          {/* SSH 자격증명 */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label htmlFor={usernameId} className="text-xs text-foreground mb-1 block font-semibold">SSH 사용자</label>
              <input id={usernameId} value={username} onChange={(e) => setUsername(e.target.value)}
                className={cn(fieldClass, 'w-full h-7 px-2 text-sm font-mono')} />
            </div>
            <div>
              <label htmlFor={portId} className="text-xs text-foreground mb-1 block font-semibold">SSH 포트</label>
              <input id={portId} type="number" value={port} onChange={(e) => setPort(Number(e.target.value) || 22)}
                min={1} max={65535}
                className={cn(fieldClass, 'w-full h-7 px-2 text-sm font-mono')} />
            </div>
            <div>
              <label htmlFor={parallelismId} className="text-xs text-foreground mb-1 block font-semibold"
                title="동시에 여는 SSH 세션 수 상한(1~50). 노드 500대·동시 20이면 약 1분.">
                동시 실행 수
              </label>
              <input id={parallelismId} type="number" value={parallelism}
                onChange={(e) => setParallelism(Number(e.target.value) || 20)}
                min={1} max={50}
                className={cn(fieldClass, 'w-full h-7 px-2 text-sm font-mono')} />
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-1.5 text-sm text-foreground/80">
                <input type="checkbox" checked={useSudo} onChange={(e) => setUseSudo(e.target.checked)} />
                sudo 사용
              </label>
            </div>
          </div>

          <div>
            <div className="flex items-center gap-2 mb-1">
              <SegTabs value={authMode} onChange={setAuthMode} options={SSH_AUTH_OPTIONS} label="SSH 인증 방식" />
              <span className="text-xs text-muted-foreground">{SSH_KEEP_NOTE}</span>
            </div>
            {authMode === 'password' ? (
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder="SSH 비밀번호"
                aria-label="SSH 비밀번호"
                className={cn(fieldClass, 'w-full h-7 px-2 text-sm font-mono')} />
            ) : (
              <textarea value={privateKey} onChange={(e) => setPrivateKey(e.target.value)}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                rows={3}
                aria-label="SSH 개인키 (PEM)"
                className={cn(fieldClass, 'w-full px-2 py-1 text-sm font-mono')} />
            )}
          </div>

          {/* 노드 선택 */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-foreground font-semibold">대상 노드 ({formatNumber(selected.size)} / {formatNumber(nodes.length)})</label>
              <div className="flex gap-1">
                <button onClick={() => setSelected(new Set(nodes.map((n) => n.internalIp || n.name).filter(Boolean) as string[]))}
                  className="text-xs text-primary hover:underline">모두</button>
                <button onClick={() => setSelected(new Set())}
                  className="text-xs text-muted-foreground hover:text-foreground">해제</button>
              </div>
            </div>
            <div className="max-h-80 overflow-y-auto border border-border rounded-lg bg-background p-1">
              {nodes.length === 0 ? (
                <p className="text-center py-3 text-sm text-muted-foreground">
                  {nodeQ.isLoading ? '노드 불러오는 중…' : nodeQ.isError ? (
                    <span className="block space-y-1.5">
                      <span className="block text-status-critical">노드 목록을 불러오지 못했습니다.</span>
                      <span className="block text-xs text-muted-foreground">{formatApiError(nodeQ.error)}</span>
                      <button onClick={() => nodeQ.refetch()}
                        className="inline-flex items-center h-7 px-2 text-xs font-medium rounded-xl border border-border hover:bg-secondary transition-colors">
                        다시 시도
                      </button>
                    </span>
                  ) : '노드 없음'}
                </p>
              ) : nodes.map((n) => {
                const host = n.internalIp || n.name;
                const on = selected.has(host);
                const isMaster = n.roles.includes('control-plane');
                return (
                  <label key={n.name}
                    className={`flex items-center gap-2 px-2 py-1 rounded cursor-pointer text-sm ${
                      on ? 'bg-primary/5' : 'hover:bg-muted/30'
                    }`}>
                    <input type="checkbox" checked={on}
                      onChange={() => setSelected((s) => {
                        const next = new Set(s);
                        if (next.has(host)) next.delete(host); else next.add(host);
                        return next;
                      })} />
                    <span className="font-mono text-foreground">{n.name}</span>
                    <span className="text-muted-foreground">{n.internalIp ?? ''}</span>
                    {isMaster && (
                      <span className="ml-auto text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary">master</span>
                    )}
                  </label>
                );
              })}
            </div>
          </div>

          {/* 결과 */}
          {result && (
            <div ref={resultRef} className="border border-border rounded-xl overflow-hidden">
              <div className="flex items-center gap-2 px-3 py-2 bg-surface-container-high border-b border-border">
                {result.changed === result.hosts.length
                  ? <CIRCLE_ICON.healthy className="w-3.5 h-3.5" />
                  : <CIRCLE_ICON.warning className="w-3.5 h-3.5" />}
                <span className="text-sm font-semibold">
                  저장 {formatNumber(result.changed)}대{result.changed < result.hosts.length ? ` · 실패 ${formatNumber(result.hosts.length - result.changed)}대` : ''}
                </span>
              </div>
              <DoubleScrollX>
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className={cn(SHEET_TH, 'px-2')}>Host</th>
                      <th className={cn(SHEET_TH, 'px-2')}>상태</th>
                      <th className={cn(SHEET_TH, 'px-2')}>노드</th>
                      <th className={cn(SHEET_TH, 'px-2')}>인터페이스</th>
                      <th className={cn(SHEET_TH, 'px-2')}>저장</th>
                      <th className={cn(SHEET_TH, 'px-2')}>출력</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.hosts.map((h) => (
                      <tr key={h.host} className="border-t border-border">
                        <td className="px-2 py-1 font-mono">{h.host}</td>
                        <td className={`px-2 py-1 ${h.status === 'ok' ? 'text-muted-foreground' : 'text-status-critical'}`}>
                          {h.status}
                        </td>
                        <td className="px-2 py-1 font-mono">{h.node ?? '—'}</td>
                        <td className="px-2 py-1 font-mono">{formatNumber(h.interfaceCount)}
                          {(h.warnings ?? []).length > 0 && <span className="block text-xs text-status-warning">{h.warnings?.join(' · ')}</span>}
                        </td>
                        <td className="px-2 py-1">
                          {h.stored === true
                            ? <span className="text-xs text-muted-foreground">저장</span>
                            : <span className="text-xs text-status-critical">{h.error ?? '실패'}</span>}
                        </td>
                        <td className="px-2 py-1 align-top">
                          <RawOutputDetails stdout={h.rawStdout} stderr={h.rawStderr} exitCode={h.exitCode} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DoubleScrollX>
              <CollectErrorList errors={result.errors} />
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-border bg-muted/10">
          {collectMut.isPending && <RunProgress progress={runLog.progress} className="mr-auto min-w-40 self-center" />}
          <button onClick={onClose} disabled={collectMut.isPending}
            className={buttonVariants({ variant: result ? 'default' : 'outline' })}>
            {result ? '완료' : '닫기'}
          </button>
          {collectMut.isPending ? (
            <button onClick={collectMut.abort}
              className={cn(buttonVariants({ variant: 'destructive' }), 'flex')}>
              <Loader2 className="w-3 h-3 animate-spin" /> 중지
            </button>
          ) : (
            <button onClick={handleRun}
              disabled={!canRun}
              className={cn(buttonVariants({ variant: result ? 'outline' : 'default' }), 'flex')}>
              <Play className="w-3 h-3" /> {result ? '다시 실행' : '수집 실행'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
