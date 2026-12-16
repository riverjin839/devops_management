import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronDown, ChevronRight, Pencil, Play, Terminal } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useTerminalEnvSync } from '@/hooks/useTerminalEnvSync';
import { useRunLog, runLogged } from '@/hooks/useRunLog';
import { useCancelPlaybookRun, usePlaybookRuns, usePlaybooks, useRunPlaybook } from '@/hooks/usePlaybook';
import { useAdhocRuns, useAnsibleConsoleSettings, useCancelAdhocRun, useRunAdhoc } from '@/hooks/useAnsibleConsole';
import { isGuardedLevel, useOperationLevels } from '@/hooks/useOperationLevels';
import { usePlaybookStore } from '@/stores/playbookStore';
import {
  ConfirmDialog, EmptyState, ErrorState, InfoHint, LoadingState, PageShell, SegTabs, SwitchToggle, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { LevelIcon } from '@/components/manager/badges';
import { AnsiblePresetDialog, AnsibleRunResult } from '@/components/ansible-console';
import { judgeModule, shortModule } from '@/lib/ansibleDanger';
import { fieldClass } from '@/components/ui/input';
import { cn, formatApiError } from '@/lib/utils';
import type { AnsibleAdhocRun, AnsibleAdhocRunOptions, AnsiblePreset, ManagerLevel, PlaybookRunOptions } from '@/types';

const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm');
const LABEL = 'block text-sm text-muted-foreground mb-1';
const PB_LEVEL: Record<string, ManagerLevel> = { healthy: 'ok', warning: 'warning', critical: 'critical' };
// 서버 PlaybookRunRequest 와 같은 규칙 — 옵션처럼 읽히는 '-' 시작·공백을 실행 전에 막는다.
const LIMIT_RE = /^[A-Za-z0-9_.:[\]*,!&~@][A-Za-z0-9_.:\-[\]*,!&~@]*$/;
const TAGS_RE = /^[A-Za-z0-9_][A-Za-z0-9_,-]*$/;
const MODULE_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const COMMON_MODULES = ['command', 'shell', 'ping', 'setup', 'stat', 'service_facts', 'systemd', 'service', 'copy', 'file', 'lineinfile', 'sysctl', 'package'];
const CHANGE_ALWAYS = new Set(['command', 'shell', 'raw']);

type Mode = 'playbook' | 'module';
const MODES = [['playbook', '플레이북'], ['module', '모듈']] as const;
/** 확인창 — 대상(limit)과 위험 사유. */
interface Confirm { mode: Mode; limit: string; reason: string }

const adhocCommand = (r: Pick<AnsibleAdhocRun, 'module' | 'args'>) => `${shortModule(r.module)}${r.args ? ` ${r.args}` : ''}`;

/**
 * Manager 클러스터 화면 ▸ 콘솔 ▸ Ansible.
 * - 플레이북: 이 클러스터에 등록된 플레이북을 limit·태그·점검 모드로 실행(`useRunPlaybook`). 등록·편집은 `/playbooks`.
 * - 모듈: ansible 모듈 1개(ad-hoc)를 실행(`useRunAdhoc`) — 프리셋은 AppSetting `ansible_console.settings`.
 * 조회(점검 모드·조회 모듈·조회 명령)는 확인 없이, 변경만 danger 확인(§12.6.1) — 보호 등급 클러스터는 이름 입력.
 * 실행 로그 화면은 없고 오류는 토스트.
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
  const [mode, setMode] = useState<Mode>('playbook');
  const { data: levels } = useOperationLevels();
  const guarded = isGuardedLevel(levels, clusters.find((c) => c.id === clusterId)?.operationLevel);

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


  // 모듈(ad-hoc)
  const settingsQ = useAnsibleConsoleSettings();
  const readModules = settingsQ.data?.readModules ?? [];
  const presets = settingsQ.data?.presets ?? [];
  const [presetOpen, setPresetOpen] = useState(false);
  const [module, setModule] = useState('command');
  const [args, setArgs] = useState('uptime');
  const [modCheck, setModCheck] = useState(false);
  const moduleBad = !MODULE_RE.test(module.trim());
  const verdict = judgeModule(module, args, readModules);
  const adhocRunsQ = useAdhocRuns(clusterId);
  const adhocRuns = adhocRunsQ.data ?? [];
  const [pickedAdhocId, setPickedAdhocId] = useState<string | null>(null);
  const shownAdhoc = adhocRuns.find((r) => r.id === pickedAdhocId) ?? adhocRuns[0] ?? null;
  const adhocMut = useRunAdhoc();
  const cancelAdhoc = useCancelAdhocRun();
  const [adhocRunId, setAdhocRunId] = useState<string | null>(null);
  const adhocRunning = adhocMut.isPending;

  const pickPreset = (p: AnsiblePreset) => {
    setModule(p.module);
    setArgs(p.args);
    setBecome(p.become);
  };

  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [typedName, setTypedName] = useState('');
  const authSummary = authMode === 'key' ? (privateKey.trim() ? '키' : '인벤토리') : password ? '비밀번호' : '인벤토리';

  const creds = (): PlaybookRunOptions => {
    const opts: PlaybookRunOptions = { ssh_username: username.trim() || undefined, ssh_port: port || undefined, become };
    if (authMode === 'password' && password) opts.ssh_password = password;
    if (authMode === 'key' && privateKey.trim()) opts.ssh_private_key = privateKey.trim();
    if (become && becomePass) opts.become_password = becomePass;
    return opts;
  };

  const executePlaybook = async (limitValue: string) => {
    if (!pb) return;
    setCurrentTask('');
    setPickedRunId(null);
    const r = await runLogged(runLog, {
      title: `${pb.name} 실행`,
      fn: (h) => runMut.mutateAsync({
        id: pb.id,
        creds: { ...creds(), limit: limitValue || undefined, tags: tags.trim() || undefined, check_mode: checkMode },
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

  const executeModule = async (limitValue: string) => {
    const opts: AnsibleAdhocRunOptions = {
      ...creds(), module: module.trim(), args: args.trim(), limit: limitValue || undefined, check_mode: !verdict.readOnly && modCheck,
    };
    setPickedAdhocId(null);
    const r = await runLogged(runLog, {
      title: `${adhocCommand(opts)} 실행`,
      fn: (h) => adhocMut.mutateAsync({ clusterId, opts, run: h, onStarted: setAdhocRunId }),
    });
    setAdhocRunId(null);
    if (!r.ok && !r.aborted) toast.error(`${shortModule(opts.module)} 실행 실패`, formatApiError(r.error));
  };

  const isPlaybook = mode === 'playbook';
  const safe = isPlaybook ? checkMode : verdict.readOnly || modCheck;
  const ready = canOperate && !limitBad && (isPlaybook
    ? !!pb && !running && !tagsBad
    : !!clusterId && !adhocRunning && !moduleBad);
  const request = (limitValue = limit.trim()) => {
    if (!ready) return;
    if (safe) {
      void (isPlaybook ? executePlaybook(limitValue) : executeModule(limitValue));
      return;
    }
    setTypedName('');
    setConfirm({
      mode,
      limit: limitValue,
      reason: isPlaybook ? '점검 모드가 꺼져 있어 노드 설정을 실제로 바꿀 수 있습니다.' : verdict.reason ?? '노드를 바꿀 수 있는 명령입니다.',
    });
  };
  const preview = !confirm ? '' : confirm.mode === 'playbook'
    ? `ansible-playbook ${pb?.playbookFileName ?? pb?.playbookPath ?? pb?.name ?? ''}${confirm.limit ? ` --limit ${confirm.limit}` : ''}${tags.trim() ? ` --tags ${tags.trim()}` : pb?.tags ? ` --tags ${pb.tags}` : ''}${become ? ' -b' : ''}`
    : `ansible ${confirm.limit || 'all'} -m ${module.trim()}${args.trim() ? ` -a ${JSON.stringify(args.trim())}` : ''}${become ? ' -b' : ''}${modCheck ? ' --check' : ''}`;

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console">
        <PageHeader
          className="mb-3"
          icon={BookOpen}
          title="Ansible"
          titleExtra={<InfoHint text="플레이북: 이 클러스터에 등록된 플레이북을 대상(limit)·태그·점검 모드로 실행한다 — limit·태그·점검 모드를 쓴 실행은 플레이북 상태를 바꾸지 않는다. 모듈: ansible 모듈 1개를 바로 실행한다(ad-hoc). 조회는 바로, 변경은 실행 전에 확인한다." />}
        />
        <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[480px]">
          <MacCard title="실행 조건" rootClassName="min-w-0 flex flex-col lg:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0"
            actions={<SegTabs label="실행 종류" value={mode} onChange={setMode} options={MODES} />}>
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
                {isPlaybook ? (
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
                ) : (
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span id={f('prl')} className="text-sm text-muted-foreground">프리셋</span>
                      <button type="button" onClick={() => setPresetOpen(true)} disabled={!canOperate || !settingsQ.data}
                        title={withHint('프리셋 편집')} aria-label={ariaWithHint('프리셋 편집')}
                        className="inline-flex items-center gap-1 rounded text-xs text-primary hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <Pencil className="h-3 w-3" aria-hidden="true" />편집
                      </button>
                    </div>
                    {settingsQ.isLoading ? (
                      <LoadingState />
                    ) : settingsQ.isError ? (
                      <ErrorState compact error={settingsQ.error} title="프리셋을 불러오지 못했습니다" onRetry={() => { void settingsQ.refetch(); }} />
                    ) : presets.length === 0 ? (
                      <EmptyState compact icon={Terminal} title="프리셋 없음" />
                    ) : (
                      <div role="group" aria-labelledby={f('prl')} className="flex flex-wrap gap-1.5">
                        {presets.map((p) => {
                          const change = !judgeModule(p.module, p.args, readModules).readOnly;
                          const on = shortModule(p.module) === shortModule(module) && p.args === args;
                          return (
                            <button key={p.id} type="button" onClick={() => pickPreset(p)} aria-pressed={on}
                              title={`${adhocCommand(p)}${change ? ' — 변경 명령' : ''}`}
                              className={cn('inline-flex items-center gap-1.5 rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                on && 'border-primary bg-primary/10 text-primary')}>
                              {change && <span className="h-1.5 w-1.5 rounded-full bg-status-critical" aria-label="변경 명령" />}
                              {p.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label htmlFor={f('limit')} className={`${LABEL} flex items-center gap-1`}>
                    대상
                    <InfoHint text="ansible --limit 패턴. 비우면 인벤토리 전체(플레이북은 플레이북 인벤토리, 모듈은 클러스터 기본 인벤토리 — 없으면 클러스터 노드 InternalIP). 예: 10.0.0.5,10.0.0.6 · worker-0[1:3] · all:!10.0.0.9" />
                  </label>
                  <input id={f('limit')} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="전체"
                    aria-invalid={limitBad} className={cn(INPUT, 'font-mono', limitBad && 'border-status-critical')} />
                  {limitBad && <p className="mt-1 text-xs text-status-critical">공백·'-' 시작은 쓸 수 없습니다</p>}
                </div>

                {isPlaybook ? (
                  <>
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
                  </>
                ) : (
                  <>
                    <div>
                      <label htmlFor={f('mod')} className={LABEL}>모듈</label>
                      <input id={f('mod')} list={f('mods')} value={module} onChange={(e) => setModule(e.target.value)}
                        aria-invalid={moduleBad} className={cn(INPUT, 'font-mono', moduleBad && 'border-status-critical')} />
                      <datalist id={f('mods')}>{COMMON_MODULES.map((m) => <option key={m} value={m}>{m}</option>)}</datalist>
                      {moduleBad && <p className="mt-1 text-xs text-status-critical">모듈 이름(예: ansible.builtin.systemd)만 쓸 수 있습니다</p>}
                    </div>
                    <div>
                      <label htmlFor={f('args')} className={`${LABEL} flex items-center gap-1`}>
                        인자
                        <InfoHint text="ansible -a 와 같다. command·shell 은 명령, 그 밖의 모듈은 key=value 또는 json 객체." />
                      </label>
                      <textarea id={f('args')} rows={2} value={args} onChange={(e) => setArgs(e.target.value)}
                        className={cn(INPUT, 'h-auto py-1.5 font-mono resize-y')} />
                      {!verdict.readOnly && verdict.reason && (
                        <p className="mt-1 text-xs text-status-critical" aria-live="polite">{verdict.reason}</p>
                      )}
                    </div>
                    {!verdict.readOnly && (
                      <div className="flex items-center gap-1">
                        <SwitchToggle checked={modCheck} onChange={setModCheck} label="점검 모드" />
                        <InfoHint text="ansible --check — 바꿀 내용만 보고 노드는 바꾸지 않는다(command·shell 은 건너뛴다)." />
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="border-t border-border p-3 space-y-2">
              <p aria-live="polite" className={cn('text-xs', safe ? 'text-muted-foreground' : 'text-status-critical')}>
                <span className="rounded border border-current px-2 font-semibold">
                  {safe ? (isPlaybook || !verdict.readOnly ? '점검 실행' : '조회 실행') : '변경 실행'}
                </span>
              </p>
              <button type="button" onClick={() => request()} disabled={!ready}
                title={withHint('실행')} aria-label={ariaWithHint('실행')}
                className="w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Play className="w-4 h-4" aria-hidden="true" />실행
              </button>
            </div>
          </MacCard>

          <div className="min-w-0 min-h-[320px] flex flex-col">
            {!isPlaybook ? (
              <AnsibleRunResult
                key="module"
                title={shownAdhoc && !adhocRunning ? adhocCommand(shownAdhoc) : adhocCommand({ module, args })}
                run={adhocRunning ? null : shownAdhoc}
                runs={adhocRuns}
                runsError={adhocRunsQ.error}
                onRetryRuns={() => { void adhocRunsQ.refetch(); }}
                running={adhocRunning}
                currentTask=""
                onCancel={() => { if (adhocRunId) cancelAdhoc.mutate(adhocRunId); }}
                onPickRun={setPickedAdhocId}
                onRetryFailed={(hosts) => request(hosts.join(','))}
                retryDisabled={!ready}
                retryHint={withHint('실패한 호스트만 다시 실행')}
                ignoreChanged={!!shownAdhoc && CHANGE_ALWAYS.has(shortModule(shownAdhoc.module))}
                historyCommand={(r) => adhocCommand(r as AnsibleAdhocRun)}
              />
            ) : pb ? (
              <AnsibleRunResult
                key={pb.id}
                title={pb.name}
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

      {settingsQ.data && (
        <AnsiblePresetDialog open={presetOpen} onClose={() => setPresetOpen(false)} settings={settingsQ.data} />
      )}

      <ConfirmDialog
        open={confirm !== null}
        title="변경 실행"
        description={confirm?.reason}
        confirmLabel="실행"
        danger
        confirmDisabled={guarded && typedName.trim() !== clusterName}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          setConfirm(null);
          void (confirm.mode === 'playbook' ? executePlaybook(confirm.limit) : executeModule(confirm.limit));
        }}
      >
        <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">클러스터</dt><dd>{clusterName}{guarded && <span className="ml-2 text-xs text-status-critical">보호 등급</span>}</dd>
          <dt className="text-muted-foreground">대상</dt><dd className="font-mono">{confirm?.limit || '전체'}</dd>
          <dt className="text-muted-foreground">명령</dt>
          <dd><pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-background p-2 text-xs font-mono">{preview}</pre></dd>
        </dl>
        {guarded && (
          <label className="mt-3 block text-sm">
            <span className="mb-1 block text-muted-foreground">클러스터 이름 입력</span>
            <input value={typedName} onChange={(e) => setTypedName(e.target.value)} placeholder={clusterName} autoComplete="off"
              className={cn(INPUT, 'font-mono')} />
          </label>
        )}
      </ConfirmDialog>
    </div>
  );
}
