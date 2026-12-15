import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronDown, ChevronRight, Play } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useTerminalEnvSync } from '@/hooks/useTerminalEnvSync';
import { useRunLog, runLogged } from '@/hooks/useRunLog';
import { useCancelPlaybookRun, usePlaybookRuns, usePlaybooks, useRunPlaybook } from '@/hooks/usePlaybook';
import { usePlaybookStore } from '@/stores/playbookStore';
import {
  ConfirmDialog, EmptyState, ErrorState, InfoHint, LoadingState, PageShell, SegTabs, SwitchToggle, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { LevelIcon } from '@/components/manager/badges';
import { AnsibleRunResult } from '@/components/ansible-console';
import { fieldClass } from '@/components/ui/input';
import { cn, formatApiError } from '@/lib/utils';
import type { ManagerLevel, PlaybookRunOptions } from '@/types';

const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm');
const LABEL = 'block text-sm text-muted-foreground mb-1';
const PB_LEVEL: Record<string, ManagerLevel> = { healthy: 'ok', warning: 'warning', critical: 'critical' };
// 서버 PlaybookRunRequest 와 같은 규칙 — 옵션처럼 읽히는 '-' 시작·공백을 실행 전에 막는다.
const LIMIT_RE = /^[A-Za-z0-9_.:[\]*,!&~@][A-Za-z0-9_.:\-[\]*,!&~@]*$/;
const TAGS_RE = /^[A-Za-z0-9_][A-Za-z0-9_,-]*$/;

/**
 * Manager 클러스터 화면 ▸ 콘솔 ▸ Ansible — 이 클러스터에 등록된 플레이북을 limit·태그·점검 모드로 실행한다.
 * 실행은 `/playbooks` 와 같은 백그라운드 실행(`useRunPlaybook`), 등록·편집은 `/playbooks` 에서 한다.
 * 점검 모드는 확인 없이, 변경 실행만 danger 확인(§12.6.1). 실행 로그 화면은 없고 오류는 토스트.
 */
export function AnsibleConsolePage() {
  const hub = useK8sHub();
  const clusterId = hub?.clusterId ?? '';
  const { data: clusters = [] } = useClusters();
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';
  useTerminalEnvSync(clusters, clusterId || null);
  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId || null);
  const toast = useToast();
  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;

  const playbooksQ = usePlaybooks(clusterId || undefined);
  const playbooks = useMemo(
    () => [...(playbooksQ.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [playbooksQ.data],
  );
  const [pickedId, setPickedId] = useState('');
  const pb = playbooks.find((p) => p.id === pickedId) ?? playbooks[0];

  // 접속 — 이 실행에만 쓰고 저장하지 않는다. 비우면 인벤토리의 ansible_user 등을 쓴다.
  const [authOpen, setAuthOpen] = useState(false);
  const [username, setUsername] = useState('root');
  const [port, setPort] = useState(22);
  const [authMode, setAuthMode] = useState<'password' | 'key'>('key');
  const [password, setPassword] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [become, setBecome] = useState(true);
  const [becomePass, setBecomePass] = useState('');

  const [limit, setLimit] = useState('');
  const [tags, setTags] = useState('');
  const [checkMode, setCheckMode] = useState(true);
  const limitBad = !!limit.trim() && !LIMIT_RE.test(limit.trim());
  const tagsBad = !!tags.trim() && !TAGS_RE.test(tags.trim());

  const runsQ = usePlaybookRuns(pb?.id, !!pb);
  const runs = runsQ.data ?? [];
  const [pickedRunId, setPickedRunId] = useState<string | null>(null);
  const shownRun = runs.find((r) => r.id === pickedRunId) ?? runs[0] ?? null;

  const runMut = useRunPlaybook();
  const cancelMut = useCancelPlaybookRun();
  const activeRunId = usePlaybookStore((s) => (pb ? s.activeRuns[pb.id] : undefined));
  const runningIds = usePlaybookStore((s) => s.runningIds);
  const running = !!pb && runningIds.has(pb.id);
  const [currentTask, setCurrentTask] = useState('');
  const runLog = useRunLog();

  const [confirm, setConfirm] = useState<string | null>(null);
  const authSummary = authMode === 'key' ? (privateKey.trim() ? '키' : '인벤토리') : password ? '비밀번호' : '인벤토리';

  const execute = async (limitValue: string) => {
    if (!pb) return;
    const opts: PlaybookRunOptions = {
      ssh_username: username.trim() || undefined,
      ssh_port: port || undefined,
      become,
      limit: limitValue || undefined,
      tags: tags.trim() || undefined,
      check_mode: checkMode,
    };
    if (authMode === 'password' && password) opts.ssh_password = password;
    if (authMode === 'key' && privateKey.trim()) opts.ssh_private_key = privateKey.trim();
    if (become && becomePass) opts.become_password = becomePass;
    setCurrentTask('');
    setPickedRunId(null);
    const r = await runLogged(runLog, {
      title: `${pb.name} 실행`,
      fn: (h) => runMut.mutateAsync({
        id: pb.id,
        creds: opts,
        run: {
          log: (level, message) => {
            if (/^(TASK|HANDLER) \[/.test(message)) setCurrentTask(message);
            h.log(level, message);
          },
        },
      }),
    });
    if (!r.ok && !r.aborted) toast.error(`${pb.name} 실행 실패`, formatApiError(r.error));
  };

  const ready = !!pb && canOperate && !running && !limitBad && !tagsBad;
  const request = (limitValue = limit.trim()) => {
    if (!ready) return;
    if (checkMode) void execute(limitValue);
    else setConfirm(limitValue);
  };
  const preview = pb
    ? `ansible-playbook ${pb.playbookFileName ?? pb.playbookPath ?? pb.name}${confirm ? ` --limit ${confirm}` : ''}${tags.trim() ? ` --tags ${tags.trim()}` : pb.tags ? ` --tags ${pb.tags}` : ''}${become ? ' -b' : ''}`
    : '';

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console">
        <PageHeader
          className="mb-3"
          icon={BookOpen}
          title="Ansible"
          titleExtra={<InfoHint text="이 클러스터에 등록된 플레이북을 대상(limit)·태그·점검 모드를 정해 실행한다. 점검 모드는 노드를 바꾸지 않고(--check) 바로 실행, 끄면 실행 전에 확인한다. limit·태그·점검 모드를 쓴 실행은 플레이북 상태를 바꾸지 않고 이력에만 남는다. 등록·편집은 플레이북 화면." />}
        />
        <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[480px]">
          <MacCard title="실행 조건" rootClassName="min-w-0 flex flex-col lg:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto">
              <section className="border-b border-border">
                <button type="button" onClick={() => setAuthOpen((v) => !v)} aria-expanded={authOpen} aria-controls={f('auth')}
                  className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-left hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {authOpen ? <ChevronDown className="w-3.5 h-3.5" aria-hidden /> : <ChevronRight className="w-3.5 h-3.5" aria-hidden />}
                  접속
                  <span className="ml-auto text-xs font-mono font-normal text-muted-foreground truncate">
                    {username || '인벤토리'}:{port} · {authSummary}{become ? ' · sudo' : ''}
                  </span>
                </button>
                {authOpen && (
                  <div id={f('auth')} className="px-4 pb-4 space-y-3">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label htmlFor={f('user')} className={LABEL}>사용자</label>
                        <input id={f('user')} value={username} onChange={(e) => setUsername(e.target.value)} className={INPUT} />
                      </div>
                      <div>
                        <label htmlFor={f('port')} className={LABEL}>포트</label>
                        <input id={f('port')} type="number" value={port} onChange={(e) => setPort(Number(e.target.value) || 22)} className={INPUT} />
                      </div>
                    </div>
                    <SegTabs label="인증" value={authMode} onChange={setAuthMode} options={[['key', '개인키'], ['password', '비밀번호']]} size="md" />
                    {authMode === 'password' ? (
                      <div>
                        <label htmlFor={f('pw')} className={LABEL}>비밀번호</label>
                        <input id={f('pw')} type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT} />
                      </div>
                    ) : (
                      <div>
                        <label htmlFor={f('key')} className={LABEL}>개인키(PEM)</label>
                        <textarea id={f('key')} rows={4} value={privateKey} onChange={(e) => setPrivateKey(e.target.value)}
                          placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                          className={cn(INPUT, 'h-auto py-2 text-xs font-mono resize-none')} />
                      </div>
                    )}
                    <SwitchToggle checked={become} onChange={setBecome} label="권한 상승(sudo)" />
                    {become && (
                      <div>
                        <label htmlFor={f('bpw')} className={LABEL}>sudo 비밀번호</label>
                        <input id={f('bpw')} type="password" autoComplete="off" value={becomePass} onChange={(e) => setBecomePass(e.target.value)} className={INPUT} />
                      </div>
                    )}
                  </div>
                )}
              </section>

              <div className="px-4 py-3 space-y-4">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <span id={f('pbl')} className="text-sm text-muted-foreground">플레이북</span>
                    <Link to={`/playbooks?cluster=${clusterId}`} className="text-xs text-primary hover:underline">관리</Link>
                  </div>
                  {playbooksQ.isLoading ? (
                    <LoadingState />
                  ) : playbooksQ.isError ? (
                    <ErrorState compact error={playbooksQ.error} title="플레이북을 불러오지 못했습니다" onRetry={() => { void playbooksQ.refetch(); }} />
                  ) : playbooks.length === 0 ? (
                    <EmptyState compact icon={BookOpen} title="등록된 플레이북 없음" />
                  ) : (
                    <div role="radiogroup" aria-labelledby={f('pbl')} className="rounded-md border border-border">
                      {playbooks.map((p) => (
                        <label key={p.id} title={p.description ?? undefined}
                          className={cn('flex cursor-pointer items-center gap-2 border-b border-border px-3 py-1.5 text-sm last:border-b-0 hover:bg-secondary/40',
                            p.id === pb?.id && 'bg-secondary/60')}>
                          <input type="radio" name={f('pb')} checked={p.id === pb?.id}
                            onChange={() => { setPickedId(p.id); setPickedRunId(null); }} className="accent-primary" />
                          <span className="min-w-0 flex-1 truncate">{p.name}</span>
                          {PB_LEVEL[p.status] && p.status !== 'healthy' && <LevelIcon level={PB_LEVEL[p.status]} />}
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor={f('limit')} className={`${LABEL} flex items-center gap-1`}>
                    대상
                    <InfoHint text="ansible --limit 패턴. 비우면 인벤토리 전체(인벤토리가 없으면 클러스터 노드 InternalIP). 예: 10.0.0.5,10.0.0.6 · worker-0[1:3] · all:!10.0.0.9" />
                  </label>
                  <input id={f('limit')} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="전체"
                    aria-invalid={limitBad} className={cn(INPUT, 'font-mono', limitBad && 'border-status-critical')} />
                  {limitBad && <p className="mt-1 text-xs text-status-critical">공백·'-' 시작은 쓸 수 없습니다</p>}
                </div>

                <div>
                  <label htmlFor={f('tags')} className={LABEL}>태그</label>
                  <input id={f('tags')} value={tags} onChange={(e) => setTags(e.target.value)} placeholder={pb?.tags || '전체'}
                    aria-invalid={tagsBad} className={cn(INPUT, 'font-mono', tagsBad && 'border-status-critical')} />
                  {tagsBad && <p className="mt-1 text-xs text-status-critical">영문·숫자·_·-·, 만 쓸 수 있습니다</p>}
                </div>

                <div className="flex items-center gap-1">
                  <SwitchToggle checked={checkMode} onChange={setCheckMode} label="점검 모드" />
                  <InfoHint text="ansible-playbook --check — 바꿀 내용만 보고 노드는 바꾸지 않는다. 끄면 실행 전에 확인한다." />
                </div>
              </div>
            </div>

            <div className="border-t border-border p-3 space-y-2">
              <p aria-live="polite" className={cn('text-xs', checkMode ? 'text-muted-foreground' : 'text-status-critical')}>
                <span className="rounded border border-current px-2 font-semibold">{checkMode ? '점검 실행' : '변경 실행'}</span>
              </p>
              <button type="button" onClick={() => request()} disabled={!ready}
                title={withHint('실행')} aria-label={ariaWithHint('실행')}
                className="w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Play className="w-4 h-4" aria-hidden="true" />실행
              </button>
            </div>
          </MacCard>

          <div className="min-w-0 min-h-[320px] flex flex-col">
            {pb ? (
              <AnsibleRunResult
                playbookName={pb.name}
                run={running ? null : shownRun}
                runs={runs}
                runsError={runsQ.error}
                onRetryRuns={() => { void runsQ.refetch(); }}
                running={running}
                currentTask={currentTask}
                onCancel={() => { if (activeRunId) cancelMut.mutate([activeRunId]); }}
                onPickRun={setPickedRunId}
                onRetryFailed={(hosts) => request(hosts.join(','))}
                retryDisabled={!ready}
                retryHint={withHint('실패한 호스트만 다시 실행')}
              />
            ) : (
              <MacCard rootClassName="flex-1"><EmptyState compact icon={BookOpen} title="플레이북을 고르세요" /></MacCard>
            )}
          </div>
        </div>
      </PageShell>

      <ConfirmDialog
        open={confirm !== null}
        title="변경 실행"
        description="점검 모드가 꺼져 있어 노드 설정을 실제로 바꿀 수 있습니다."
        confirmLabel="실행"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => { const l = confirm ?? ''; setConfirm(null); void execute(l); }}
      >
        <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">클러스터</dt><dd>{clusterName}</dd>
          <dt className="text-muted-foreground">대상</dt><dd className="font-mono">{confirm || '전체'}</dd>
          <dt className="text-muted-foreground">명령</dt>
          <dd><pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-background p-2 text-xs font-mono">{preview}</pre></dd>
        </dl>
      </ConfirmDialog>
    </div>
  );
}
