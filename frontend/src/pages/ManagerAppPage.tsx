// 앱 서비스 상세(`/manager/apps/:appId`) — 네임스페이스 단위 주요 앱 하나. 리소스(라벨·직접 고른)·최근 이벤트·열린 알람,
// 오른쪽 차트(범위 「앱 서비스」 PromQL). 재시작·스케일은 SSE 실시간 로그(RunLogPanel), 관리자는 kubectl 동등 명령 줄도 본다.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronRight, FileText, Package, Pencil, RotateCw, Scaling, Trash2 } from 'lucide-react';
import { ConfirmDialog, RunLogPanel, useToast } from '@/components/common';
import { EmptyState } from '@/components/common/EmptyState';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MacCard } from '@/components/ui/MacCard';
import { ChartPanel, LevelFigure, LevelIcon, ManagerAppDialog } from '@/components/manager';
import { BTN, BTN_PRIMARY, alarmHref } from '@/components/manager/shared';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useLogPref } from '@/hooks/useLogPref';
import { useDeleteManagerApp, useManagerApp, useManagerAppCharts, useManagerOverview } from '@/hooks/useManager';
import { applyRunEvent, useRunLog } from '@/hooks/useRunLog';
import { postSse } from '@/lib/sse';
import { cn, formatApiError } from '@/lib/utils';
import { camelizeKeys, managerApi } from '@/services/api';
import { useAuthStore } from '@/stores/authStore';
import { useQueryClient } from '@tanstack/react-query';
import type { ManagerAppResource } from '@/types';
import { fieldClass } from '@/components/ui/input';

const TH = 'whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground';
const TD = 'border-b border-border px-3 py-1.5 align-middle';
const fmtTs = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

function ScaleDialog({ targets, onClose, onRun }: {
  targets: ManagerAppResource[]; onClose: () => void; onRun: (t: ManagerAppResource, replicas: number) => void;
}) {
  const [name, setName] = useState(targets[0]?.name ?? '');
  const t = targets.find((x) => x.name === name);
  const [replicas, setReplicas] = useState(String(t?.desired ?? 1));
  const n = Number(replicas);
  const valid = Number.isInteger(n) && n >= 0 && n <= 500;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>스케일</DialogTitle>
          <DialogDescription>레플리카 수를 바꾸고 Ready 가 될 때까지 실행 로그로 따라간다.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 px-5 py-1">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">워크로드</span>
            <select className={cn(fieldClass, 'h-8 px-2.5 text-sm')} value={name}
              onChange={(e) => { setName(e.target.value); setReplicas(String(targets.find((x) => x.name === e.target.value)?.desired ?? 1)); }}>
              {targets.map((x) => <option key={x.name} value={x.name}>{x.kindLabel} {x.name} (현재 {x.desired})</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">레플리카</span>
            <input className={cn(fieldClass, 'h-8 w-32 px-2.5 text-sm tabular-nums')} inputMode="numeric"
              value={replicas} onChange={(e) => setReplicas(e.target.value)} aria-invalid={!valid} />
          </label>
          {valid && n === 0 && <p role="alert" className="text-sm text-status-critical">0 으로 줄이면 이 워크로드가 멈춘다.</p>}
        </div>
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={cn(BTN_PRIMARY, n === 0 && 'bg-status-critical hover:bg-status-critical/90')}
            disabled={!t || !valid || n === t.desired} onClick={() => t && onRun(t, n)}>스케일</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ManagerAppPage() {
  const { appId } = useParams<{ appId: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const q = useManagerApp(appId);
  const d = q.data;
  const { canOperate, withHint, ariaWithHint } = useCanOperate(d?.cluster.id);
  const ov = useManagerOverview();
  const [range, setRange] = useState('1h');
  const charts = useManagerAppCharts(appId, range);
  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('manager-app-run');
  const abortRef = useRef<AbortController | null>(null);
  const [confirm, setConfirm] = useState<'restart' | 'delete' | null>(null);
  const [scaling, setScaling] = useState(false);
  const [editing, setEditing] = useState(false);
  const del = useDeleteManagerApp();

  if (q.isError) {
    return (
      <PageShell density="hub">
        <EmptyState title="앱 서비스를 찾을 수 없음" description={formatApiError(q.error)}
          action={{ label: 'DevOps Manager', onClick: () => navigate('/') }} />
      </PageShell>
    );
  }
  if (!d) return <PageShell density="hub"><div className="h-64 animate-pulse rounded-md bg-secondary" /></PageShell>;

  const { app, cluster, status } = d;
  const restartable = d.resources.filter((r) => r.restartable);
  const scalable = d.resources.filter((r) => r.scalable);

  const runStream = async (title: string, url: string, body: unknown) => {
    const run = runLog.begin(title, '요청 전송');
    setShowLog(true);
    const ac = new AbortController();
    abortRef.current = ac;
    let error: string | null = null;
    try {
      await postSse(url, body, (evt) => {
        if (evt.type === 'result') {
          const r = camelizeKeys<{ ok?: boolean; ready?: boolean | null }>(evt.result);
          run.log(r.ok === false ? 'warn' : 'info', r.ready === false ? '완료 — 일부 워크로드는 아직 Ready 가 아님' : '완료');
        } else if (evt.type === 'error') error = String(evt.message ?? '실행 실패');
        else applyRunEvent(run, evt);
      }, ac.signal);
    } catch (e) {
      if (!ac.signal.aborted) error = e instanceof Error ? e.message : String(e);
      else run.log('warn', '로그 보기만 멈춤 — 서버 쪽 실행은 끝까지 진행된다');
    } finally {
      abortRef.current = null;
    }
    if (error) {
      run.log('error', error);
      toast.error(`${title} 실패`, error);
    } else toast.success(`${title} 완료`);
    run.end();
    void qc.invalidateQueries({ queryKey: ['manager'] });
  };

  const restart = () => {
    setConfirm(null);
    void runStream(`${app.name} 재시작`, managerApi.restartStreamUrl(app.id), { wait: true });
  };
  const scale = (t: ManagerAppResource, replicas: number) => {
    setScaling(false);
    void runStream(`${t.name} 스케일 ${t.desired} → ${replicas}`, managerApi.scaleStreamUrl(app.id),
      { kind: t.kind, name: t.name, replicas, wait: true });
  };
  const remove = async () => {
    try {
      await del.mutateAsync(app.id);
      toast.success('앱 서비스 등록 해제됨', app.name);
      navigate('/');
    } catch (e) {
      toast.error('해제 실패', formatApiError(e));
    }
  };

  const busy = runLog.running;
  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <nav aria-label="위치" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground hover:underline">DevOps Manager</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <Link to={`${CLUSTER_BASE}/${cluster.id}/status`} className="hover:text-foreground hover:underline">{cluster.name}</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span>앱 서비스</span>
      </nav>
      <PageHeader title={app.name} icon={Package}
        titleExtra={(
          <span className="flex flex-wrap items-center gap-2">
            <LevelIcon level={status.level} />
            <span className="rounded-md border border-border px-1.5 text-xs text-muted-foreground">{app.namespace}</span>
            <span className="text-xs text-muted-foreground">
              {[app.owner && `담당 ${app.owner}`, app.createdAt && `등록 ${app.createdAt.slice(0, 10)}`].filter(Boolean).join(' · ')}
            </span>
          </span>
        )}
        actions={(
          <>
            <button type="button" className={BTN} disabled={!canOperate || busy || !restartable.length}
              title={withHint('Deployment·StatefulSet·DaemonSet rollout restart')} aria-label={ariaWithHint('재시작')}
              onClick={() => setConfirm('restart')}>
              <RotateCw className="h-4 w-4" aria-hidden="true" />재시작
            </button>
            <button type="button" className={BTN} disabled={!canOperate || busy || !scalable.length}
              title={withHint('레플리카 수 바꾸기')} aria-label={ariaWithHint('스케일')} onClick={() => setScaling(true)}>
              <Scaling className="h-4 w-4" aria-hidden="true" />스케일
            </button>
            <Link to={`${CLUSTER_BASE}/${cluster.id}/logs?namespace=${encodeURIComponent(app.namespace)}`} className={BTN}>
              <FileText className="h-4 w-4" aria-hidden="true" />로그
            </Link>
            <button type="button" className={BTN} disabled={!canOperate} title={withHint('앱 서비스 편집')} aria-label={ariaWithHint('편집')}
              onClick={() => setEditing(true)}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" className={BTN} disabled={!canOperate} title={withHint('등록 해제')} aria-label={ariaWithHint('등록 해제')}
              onClick={() => setConfirm('delete')}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        )} />

      {status.level !== 'ok' && status.reasons.length > 0 && (
        <div role="status" className={cn('flex items-center gap-2 rounded-md border px-3 py-2 text-sm',
          status.level === 'critical' ? 'border-status-critical/40 bg-status-critical/10' : status.level === 'warning' ? 'border-status-warning/40 bg-status-warning/10' : 'border-border bg-secondary')}>
          <LevelIcon level={status.level} />
          <span>{status.reasons.join(' · ')}</span>
        </div>
      )}

      {(runLog.lines.length > 0 || busy) && (
        <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog} maxHeight="max-h-64"
          actions={busy ? <button type="button" className={BTN} onClick={() => abortRef.current?.abort()}>로그 멈춤</button> : undefined} />
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,460px)]">
        <div className="flex min-w-0 flex-col gap-4">
          <MacCard title="리소스" titleExtra={(
            <span className="font-mono text-xs text-muted-foreground">
              {app.selectorMode === 'label' ? app.labelSelector : `직접 고른 ${app.resources.length}개`}
              {' · '}{app.healthPolicy === 'half' ? '최소 50% Ready' : '모든 레플리카 Ready'}
            </span>
          )} bodyPadding="p-0">
            {d.resources.length === 0 ? (
              <EmptyState compact title={status.reasons[0] ?? '일치하는 리소스 없음'} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead><tr><th className={TH} aria-label="상태" /><th className={TH}>종류</th><th className={TH}>이름</th><th className={TH}>상태</th><th className={TH}>재시작</th><th className={TH}>이미지</th></tr></thead>
                  <tbody>
                    {d.resources.map((r) => (
                      <tr key={`${r.kind}/${r.name}`} className="hover:bg-secondary/40">
                        <td className={`${TD} w-8`}><LevelIcon level={r.level} /></td>
                        <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{r.kindLabel}</td>
                        <td className={TD} title={r.reason ?? undefined}>{r.name}</td>
                        <td className={`${TD} whitespace-nowrap tabular-nums`}>{r.status}</td>
                        <td className={`${TD} tabular-nums`} title={r.lastReason ? `마지막 종료 사유 ${r.lastReason}` : undefined}>
                          {r.restarts == null ? '' : r.restarts}
                          {r.lastReason && <span className="ml-1 text-xs text-status-warning">{r.lastReason}</span>}
                        </td>
                        <td className={`${TD} max-w-[280px] truncate font-mono text-xs text-muted-foreground`} title={r.images.join('\n')}>{r.images.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </MacCard>

          {d.alerts.length > 0 && (
            <MacCard title="열린 알람" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{d.alerts.length}</span>}
              actions={<Link to={alarmHref(cluster.id, app.namespace)} className="text-xs text-primary hover:underline">알람 인박스</Link>} bodyPadding="p-0">
              <table className="w-full border-collapse text-sm">
                <tbody>
                  {d.alerts.map((a) => (
                    <tr key={a.id} className="hover:bg-secondary/40">
                      <td className={`${TD} w-8`}><LevelIcon level={a.severity === 'critical' ? 'critical' : 'warning'} /></td>
                      <td className={`${TD} whitespace-nowrap`}>{a.alertname}</td>
                      <td className={TD}>{a.summary ?? a.resource ?? ''}</td>
                      <td className={`${TD} whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground`}>{fmtTs(a.startsAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </MacCard>
          )}

          <MacCard title="최근 이벤트" bodyPadding="p-0">
            {d.events.length === 0 ? <EmptyState compact title="이벤트 없음" /> : (
              <table className="w-full border-collapse text-sm">
                <tbody>
                  {d.events.map((e, i) => (
                    <tr key={i} className="hover:bg-secondary/40">
                      <td className={`${TD} w-8`}><LevelIcon level={e.type === 'Warning' ? 'warning' : 'ok'} /></td>
                      <td className={`${TD} whitespace-nowrap`}>{e.reason}</td>
                      <td className={TD}><span className="text-muted-foreground">{e.object}</span> {e.message}{e.count > 1 ? ` (×${e.count})` : ''}</td>
                      <td className={`${TD} whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground`}>{fmtTs(e.ts)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </MacCard>
          {app.description && <p className="text-sm text-muted-foreground">{app.description}</p>}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <MacCard title="상태" bodyPadding="p-2">
            <LevelFigure level={status.level} kind="app" name={app.name} />
          </MacCard>
          <ChartPanel data={charts.data} isLoading={charts.isLoading} isError={charts.isError} range={range} onRange={setRange}
            isAdmin={isAdmin} scope="app" narrow />
        </div>
      </div>

      <ConfirmDialog open={confirm === 'restart'} danger title={`${app.name} 재시작`} confirmLabel="재시작"
        description={`${cluster.name} / ${app.namespace} — 워크로드 ${restartable.length}개를 rollout restart 한다. 파드가 차례로 다시 뜬다.`}
        onConfirm={restart} onCancel={() => setConfirm(null)}>
        <ul className="list-disc pl-5 text-sm">{restartable.map((r) => <li key={r.name}>{r.kindLabel} {r.name}</li>)}</ul>
      </ConfirmDialog>
      <ConfirmDialog open={confirm === 'delete'} danger title="앱 서비스 등록 해제" confirmLabel="해제" busy={del.isPending}
        description={`${app.name} 등록만 지운다. 클러스터의 리소스는 그대로 둔다.`}
        onConfirm={() => void remove()} onCancel={() => setConfirm(null)} />
      {scaling && <ScaleDialog targets={scalable} onClose={() => setScaling(false)} onRun={scale} />}
      {editing && (
        <ManagerAppDialog open app={app} onClose={() => setEditing(false)}
          clusters={ov.data?.clusters ?? [{ id: cluster.id, name: cluster.name, hasKubeconfig: true }]} />
      )}
    </PageShell>
  );
}
