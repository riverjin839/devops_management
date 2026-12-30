// 진행 — 지금 작업(없으면 마지막 작업)의 큰 단계와, 고른 단계의 내용.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, FilePlus2, GitPullRequestArrow, Plus } from 'lucide-react';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { useBuildAction, useBuildConfig, useBuildConfigState, useBuildRun, useEditBuildConfig } from '@/hooks/useClusterBuild';
import { useCanOperate } from '@/hooks/useCanOperate';
import { BUILD_NEW } from '@/lib/clusterHref';
import { cn, formatApiError, formatDateTime, formatNumber } from '@/lib/utils';
import type { BuildCluster, BuildMr, BuildRun } from '@/types';
import { AfterBuild } from '@/components/load-test';
import { suiteAfter } from '@/components/load-test/benchMeta';
import { useBenchOverview } from '@/hooks/useLoadTest';
import { BENCH_STAGE, BuildProgress, BuildStepper, type Mark } from './BuildStepper';
import { CheckPanel } from './CheckPanel';
import { Field, FormDialog, INPUT } from './Field';
import { StepsPanel } from './StepsPanel';
import { CheckDialog, NewRunDialog, StartDialog } from './dialogs';
import { k8sText, KIND_META, editFor, isBad, short, target } from './buildMeta';

const MR_STATE: Record<string, string> = { opened: '열림', merged: '병합됨', closed: '닫힘' };

export function MrSheet({ mrs, need, title = 'MR' }: { mrs: BuildMr[]; need: number; title?: string }) {
  if (mrs.length === 0) return null;
  return (
    <MacCard title={title} bodyPadding="p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead><tr><th scope="col" className={SHEET_TH}>MR</th><th scope="col" className={SHEET_TH}>제목</th><th scope="col" className={SHEET_TH}>상태</th><th scope="col" className={SHEET_TH} title="MR 을 만든 사람은 빼고 셉니다">승인</th></tr></thead>
          <tbody>{mrs.map((m) => (
            <tr key={m.iid}>
              <td className={SHEET_TD}>{m.webUrl ? <a className="inline-flex items-center gap-1 text-primary hover:underline" href={m.webUrl} target="_blank" rel="noopener noreferrer">!{m.iid}<ExternalLink className="h-3 w-3" aria-hidden /></a> : `!${m.iid}`}</td>
              <td className={SHEET_TD}>{m.title}</td>
              <td className={SHEET_TD}>{MR_STATE[m.state] ?? m.state}</td>
              <td className={cn(SHEET_TD, m.approvers.length < need && m.state === 'opened' && 'text-status-warning')}>{m.approvers.join(', ') || '없음'} · {formatNumber(m.approvers.length)}/{formatNumber(need)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </MacCard>
  );
}

function ConfigStage({ build, run, onNodes }: { build: BuildCluster; run: BuildRun; onNodes: () => void }) {
  const open = run.status !== 'closed' && run.status !== 'done';
  const q = useBuildConfigState(build.clusterId, run.id, open);
  const edit = useEditBuildConfig(build.clusterId);
  const { canOperate, withHint } = useCanOperate(build.clusterId);
  const toast = useToast();
  if (!open) return <MrSheet mrs={run.mr ? [run.mr] : []} need={build.approvals} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const s = q.data;
  const waiting = s.mrs.length > 0;
  const propose = () => {
    const change = editFor(run.kind, run.params, []);
    if (!change) { onNodes(); return; }
    edit.mutate(change, { onSuccess: (m) => toast.success(`MR !${m.iid} 만듦`), onError: (e) => toast.error('MR 만들기 실패', formatApiError(e)) });
  };
  return (
    <>
      {s.todo && (
        <MacCard title="조치 필요" actions={!waiting && run.kind !== 'install' && (
          <button type="button" className={BTN} disabled={!canOperate || edit.isPending} title={withHint('이 작업에 필요한 변경을 MR 로 올립니다')} aria-busy={edit.isPending} onClick={propose}>
            <BusyLabel busy={edit.isPending}><GitPullRequestArrow className="h-4 w-4" aria-hidden />MR 만들기</BusyLabel></button>
        )}>
          <p className="text-sm text-status-critical">{s.todo}</p>
          {waiting && <p className="mt-1 text-sm">MR 이 병합되면 점검할 수 있습니다</p>}
        </MacCard>
      )}
      <MrSheet title="열린 MR" mrs={s.mrs} need={build.approvals} />
      <dl className="detail-section">
        <dt>브랜치</dt><dd>{run.branch}</dd><dt>커밋</dt><dd>{short(s.head)}</dd>
        <dt>K8S</dt><dd>{s.k8sVersion || '없음'}</dd><dt>서버</dt><dd>{formatNumber(s.nodes)}대</dd>
        <dt>승인</dt><dd>{s.merged ? `!${s.merged.iid} · ${s.merged.approvers.join(', ') || '없음'}` : '—'}</dd>
      </dl>
    </>
  );
}

function AddHostsDialog({ clusterId, nodes, onClose }: { clusterId: string; nodes: string[]; onClose: () => void }) {
  const edit = useEditBuildConfig(clusterId);
  const have = useBuildConfig(clusterId).data?.hosts.map((h) => h.name) ?? [];
  const toast = useToast();
  const [ip, setIp] = useState<Record<string, string>>({});
  const miss = nodes.filter((n) => !have.includes(n));
  return (
    <FormDialog title="인벤토리에 추가" ok="MR 만들기" busy={edit.isPending} disabled={miss.some((n) => !ip[n]?.trim())} onClose={onClose}
      onSubmit={() => edit.mutate({ addNodes: miss.map((name) => ({ name, address: ip[name].trim() })) }, { onSuccess: (m) => { toast.success(`MR !${m.iid} 만듦`); onClose(); }, onError: (e) => toast.error('MR 만들기 실패', formatApiError(e)) })}>
      {miss.map((n) => <Field key={n} label={`${n} IP`}><input className={INPUT} value={ip[n] ?? ''} spellCheck={false} onChange={(e) => setIp({ ...ip, [n]: e.target.value })} /></Field>)}
    </FormDialog>
  );
}

// 「나중에」를 누른 구축 — 이 브라우저에서만 기억한다. 다시 묻지 않고, 단계는 눌러서 언제든 연다
const LATER = 'pep-bench-later:';
const readLater = (id: string) => { try { return localStorage.getItem(LATER + id) === '1'; } catch { return false; } };
const saveLater = (id: string) => { try { localStorage.setItem(LATER + id, '1'); } catch { /* 저장소를 못 쓰면 다음에 다시 권한다 */ } };

type DialogName = 'check' | 'start' | 'stop' | 'close' | 'new' | 'nodes';

function RunView({ build, run, readAt, past }: { build: BuildCluster; run: BuildRun; readAt: number; past: boolean }) {
  const [picked, setPicked] = useState<{ status: string; view: number } | null>(null);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [reason, setReason] = useState('');
  const { canOperate, withHint } = useCanOperate(build.clusterId);
  const act = useBuildAction(build.clusterId, run.id);
  const toast = useToast();
  const meta = KIND_META[run.kind];
  const s = run.status;
  // 고른 단계는 상태가 바뀌면 풀려서 지금 단계로 따라간다
  const guided = run.kind === 'install' && s === 'done';
  const bench = useBenchOverview(build.clusterId, guided).data;
  const suite = suiteAfter(bench, run.finishedAt);
  const [later, setLater] = useState(() => readLater(run.id));
  const step: { mark: Mark; sub: string } | undefined = run.kind !== 'install' ? undefined : !guided ? { mark: 'wait', sub: '권장' } : !suite ? { mark: 'next', sub: '권장' }
    : suite.live ? { mark: 'now', sub: `${formatNumber(suite.done)}/${formatNumber(suite.total)}` } : suite.bad ? { mark: 'fail', sub: `미달 ${formatNumber(suite.bad)}` } : { mark: 'done', sub: '미달 없음' };
  const now = guided && !past && (suite || !later) ? BENCH_STAGE : s === 'closed' ? (run.steps.length ? 2 : run.precheck ? 1 : 0) : Math.min(run.stage, 3);
  const view = picked?.status === s ? picked.view : now;
  const go = (action: 'stop' | 'close' | 'recheck', body?: unknown) => act.mutate({ action, body }, { onSuccess: () => setDialog(null), onError: (e) => toast.error('처리 실패', formatApiError(e)) });
  const btn = (label: string, onClick: () => void, cls = BTN, off = false, title = label) => (
    <button key={label} type="button" className={cls} disabled={!canOperate || off || act.isPending} title={withHint(title)} onClick={onClick}>{label}</button>
  );
  const again = run.precheck ? '다시 점검' : '점검 시작';
  const actions = past && s !== 'done' && s !== 'closed' ? null : (
    <>
      {['config', 'blocked', 'ready', 'failed', 'cancelled', 'review'].includes(s) && btn('그만두기', () => setDialog('close'), cn(BTN, 'mr-2'), false, '이 작업을 끝내고 이력에 남깁니다')}
      {['config', 'blocked', 'ready', 'failed', 'cancelled'].includes(s) && btn(again, () => setDialog('check'), s === 'ready' && !run.checkExpired ? BTN : BTN_PRIMARY)}
      {(s === 'ready' || s === 'blocked') && !run.checkExpired && btn(meta.start, () => setDialog('start'), s === 'ready' ? BTN_PRIMARY : BTN, s !== 'ready', s === 'ready' ? meta.start : '조치 필요 항목이 남아 있습니다')}
      {(s === 'queued' || s === 'running') && btn('중지', () => setDialog('stop'), cn(BTN, 'text-status-critical'))}
      {s === 'review' && btn('다시 확인', () => go('recheck'), BTN_PRIMARY, false, '사후 점검과 브랜치 저장 확인을 다시 합니다')}
      {(s === 'done' || s === 'closed') && !build.currentRunId && btn('새 작업', () => setDialog('new'), view === BENCH_STAGE ? BTN : BTN_PRIMARY)}
    </>
  );
  const side: [string, string | null | undefined, string?][] = [
    ['Kubespray', run.params.fromKubespray && run.params.fromKubespray !== run.params.kubesprayVersion ? `${run.params.fromKubespray} → ${run.params.kubesprayVersion}` : run.params.kubesprayVersion],
    ['K8S', k8sText(run.params)],
    ['대상', run.params.nodes?.join(', ')], ['플레이북', meta.playbook], ['브랜치', run.branch], ['커밋', run.commitSha && short(run.commitSha), run.commitSha ?? undefined],
    ['MR', run.mr && `!${run.mr.iid} · ${MR_STATE[run.mr.state] ?? run.mr.state}`], ['승인', run.mr?.approvers.join(', ')], ['실행 클러스터', run.runner?.name], ['요청', run.requestedBy], ['실행', run.startedBy],
    ['저장', run.savedSha && `${short(run.savedSha)} · ${run.savedAt ? formatDateTime(run.savedAt) : ''}`, run.savedSha ? `${run.branch} 브랜치에서 ${run.savedSha} 확인` : undefined], ['메모', run.note],
  ];
  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
      <div className="flex min-w-0 flex-col gap-3">
        <MacCard title={`${meta.label} #${run.seq}`} titleExtra={<span className="truncate text-xs text-muted-foreground">{target(run)}</span>} actions={actions} bodyPadding="p-0">
          <BuildStepper run={run} view={view} onView={(v) => setPicked({ status: s, view: v })} bench={step} />
          <BuildProgress run={run} readAt={readAt} />
        </MacCard>
        {run.error && !run.issue && <p role="alert" className={cn('rounded-lg border p-3 text-sm', isBad(s) ? 'border-status-critical/40 bg-status-critical/10' : 'border-border bg-card')}>{run.error}</p>}
        {run.checkExpired && <p role="alert" className="rounded-lg border border-status-warning/40 bg-status-warning/10 p-3 text-sm">점검한 지 오래되어 다시 점검해야 시작할 수 있습니다</p>}
        {view === BENCH_STAGE && <AfterBuild clusterId={build.clusterId} builtAt={run.finishedAt} onLater={() => { saveLater(run.id); setLater(true); setPicked({ status: s, view: 3 }); }} />}
        {view === 0 && <ConfigStage build={build} run={run} onNodes={() => setDialog('nodes')} />}
        {view === 1 && (run.precheck ? <CheckPanel key="pre" run={run} check={run.precheck} title={meta.pre} canWaive={s === 'blocked'} /> : <EmptyState title="점검 전" />)}
        {view === 2 && <StepsPanel key={run.attempt} run={run} />}
        {view === 3 && (run.postcheck ? <CheckPanel key="post" run={run} check={run.postcheck} title="사후 점검" canWaive={s === 'review'} /> : <EmptyState title="사후 점검 전" />)}
      </div>
      <dl className="detail-section">
        {side.filter(([, v]) => v).map(([k, v, t]) => <div key={k} className="contents"><dt>{k}</dt><dd title={t}>{v}</dd></div>)}
      </dl>
      {dialog === 'check' && <CheckDialog run={run} onClose={() => setDialog(null)} />}
      {dialog === 'start' && <StartDialog run={run} onClose={() => setDialog(null)} />}
      {dialog === 'new' && <NewRunDialog build={build} onClose={() => setDialog(null)} />}
      {dialog === 'nodes' && <AddHostsDialog clusterId={build.clusterId} nodes={run.params.nodes ?? []} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={dialog === 'stop'} danger title={`${meta.run} 중지`} description="서버가 중간 상태로 남습니다. 다시 실행해야 끝납니다." confirmLabel="중지" busy={act.isPending} onConfirm={() => go('stop')} onCancel={() => setDialog(null)} />
      {dialog === 'close' && (
        <FormDialog title={`${meta.label} #${run.seq} 그만두기`} ok="그만두기" busy={act.isPending} disabled={reason.trim().length < 2} onSubmit={() => go('close', { reason: reason.trim() })} onClose={() => setDialog(null)}>
          <Field label="사유" hint="이력에 남습니다"><input className={INPUT} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </FormDialog>
      )}
    </div>
  );
}

/** 작업이 없을 때 — 구성 파일이 없으면 파일부터 만든다. */
function Start({ build }: { build: BuildCluster }) {
  const config = useBuildConfig(build.clusterId);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { canOperate, withHint } = useCanOperate(build.clusterId);
  if (config.isError) return <ErrorState error={config.error} onRetry={() => void config.refetch()} />;
  if (!config.data) return <LoadingState />;
  const { missing, mrs } = config.data;
  const label = missing ? '노드 고르기' : build.preparing ? '신규 구축' : '새 작업';
  const Icon = missing ? FilePlus2 : Plus;
  return (
    <>
      {missing && mrs.length > 0 ? (
        <>
          <MrSheet title="열린 MR" mrs={mrs} need={build.approvals} />
          <EmptyState title="병합 대기" description="MR 이 병합되면 구축을 시작할 수 있습니다" />
        </>
      ) : (
        <EmptyState title={missing ? '구성 파일 없음' : '작업 없음'} description={missing ?? undefined}>
          <button type="button" className={cn(BTN_PRIMARY, 'mt-4')} disabled={!canOperate} title={withHint(missing ? '인벤토리와 변수 파일을 만들어 MR 로 올립니다' : label)} onClick={() => (missing ? navigate(`${BUILD_NEW}?cluster=${build.clusterId}`) : setOpen(true))}>
            <Icon className="h-4 w-4" aria-hidden />{label}</button>
        </EmptyState>
      )}
      {open && <NewRunDialog build={build} onClose={() => setOpen(false)} />}
    </>
  );
}

export function RunTab({ build, runId, latest }: { build: BuildCluster; runId: string | null; latest: string | null }) {
  const id = runId ?? build.currentRunId ?? latest;
  const q = useBuildRun(build.clusterId, id);
  if (!id) return <Start build={build} />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  return <RunView key={q.data.id} build={build} run={q.data} readAt={q.dataUpdatedAt} past={!!runId && runId !== build.currentRunId} />;
}
