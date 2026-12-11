// DevOps 관리 서비스 상세(`/manager/devops/:kind/:id`) — Jenkins·ArgoCD·Keycloak·Nexus(공통 서비스 인스턴스)와 Isilon NAS(Isilon 서버).
// 연결·사용 클러스터·담당자, 공통 서비스는 수집한 설정(컴포넌트별)·변경 이력·수집 이력, Isilon 은 쿼터 사용률·NFS 내보내기·명령 결과.
// 「지금 수집」은 SSE 실시간 로그(RunLogPanel) — 관리자는 실제로 나간 명령 줄도 본다.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronRight, ExternalLink, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog, RunLogPanel, useToast } from '@/components/common';
import { EmptyState } from '@/components/common/EmptyState';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { DEVOPS_ICON, LevelIcon, ManagerDevopsDialog } from '@/components/manager';
import { BTN, alarmHref, devopsKind } from '@/components/manager/shared';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useLogPref } from '@/hooks/useLogPref';
import { useDeleteManagerDevops, useManagerDevopsDetail, useManagerOverview } from '@/hooks/useManager';
import { applyRunEvent, useRunLog } from '@/hooks/useRunLog';
import { postSse } from '@/lib/sse';
import { cn, formatApiError } from '@/lib/utils';
import { camelizeKeys, managerApi } from '@/services/api';
import type { ManagerDevopsKind, ManagerLevel } from '@/types';

const TH = 'whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground';
const TD = 'border-b border-border px-3 py-1.5 align-middle';
const KINDS: ManagerDevopsKind[] = ['jenkins', 'argocd', 'keycloak', 'isilon', 'nexus'];
const fmtTs = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const RUN_STATUS: Record<string, [ManagerLevel, string]> = {
  succeeded: ['ok', '성공'], partial: ['warning', '일부 실패'], failed: ['critical', '실패'], running: ['unknown', '진행 중'],
};

function fmtBytes(n: number | null): string {
  if (n == null) return '—';
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}

/** 공통 서비스 수집 컴포넌트 이름 → 화면 이름. */
function compLabel(c: string): string {
  const fixed: Record<string, string> = {
    deploy: '워크로드', 'podman:inspect': '컨테이너', 'app:system': '시스템', 'app:plugins': '플러그인',
    'app:clusters': '등록 클러스터', 'app:repositories': '저장소', 'app:blobstores': 'Blob 저장소', 'app:security': '보안',
  };
  if (fixed[c]) return fixed[c];
  if (c.startsWith('configmap:')) return `ConfigMap ${c.slice(10)}`;
  if (c.startsWith('app:realm:')) return `realm ${c.slice(10).replace(/:clients$/, ' 클라이언트').replace(/:idp$/, ' IdP')}`;
  if (c.startsWith('file:')) return c.slice(5);
  return c;
}

function KV({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <tr>
      <td className={`${TD} w-28 whitespace-nowrap text-muted-foreground`}>{k}</td>
      <td className={`${TD} break-all`}>{children}</td>
    </tr>
  );
}

function ConfigCard({ config }: { config: NonNullable<import('@/types').ManagerDevopsDetail['common']>['config'] }) {
  const [comp, setComp] = useState(config[0]?.component ?? '');
  const [q, setQ] = useState('');
  const cur = config.find((c) => c.component === comp) ?? config[0];
  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return (cur?.items ?? []).filter((i) => !ql || i.key.toLowerCase().includes(ql) || (i.value ?? '').toLowerCase().includes(ql));
  }, [cur, q]);
  return (
    <MacCard title="수집한 설정" titleExtra={cur && <span className="text-xs text-muted-foreground">{fmtTs(cur.collectedAt)}</span>} bodyPadding="p-0">
      {config.length === 0 ? <EmptyState compact title="아직 수집한 설정 없음" description="「지금 수집」으로 가져온다." /> : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
            <select className="h-8 rounded-xl border border-border bg-card px-2.5 text-sm" value={cur?.component} onChange={(e) => setComp(e.target.value)} aria-label="컴포넌트">
              {config.map((c) => <option key={c.component} value={c.component}>{compLabel(c.component)} ({c.items.length})</option>)}
            </select>
            <input className="h-8 min-w-[140px] flex-1 rounded-xl border border-border bg-card px-2.5 text-sm" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="키·값 찾기" aria-label="설정 찾기" />
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full border-collapse text-sm">
              <tbody>
                {rows.slice(0, 500).map((i) => (
                  <tr key={i.key} className="hover:bg-secondary/40">
                    <td className={`${TD} w-[40%] break-all font-mono text-xs text-muted-foreground`}>{i.key}</td>
                    <td className={`${TD} break-all font-mono text-xs`}>
                      {i.value ?? ''}
                      {i.changed && <span className="ml-2 rounded-md bg-status-warning/15 px-1 text-status-warning" title={`${i.changed.old ?? '없음'} → ${i.changed.new ?? '없음'}`}>24시간 안 변경</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 500 && <p className="px-3 py-2 text-xs text-muted-foreground">앞 500개만 — 찾기로 좁힌다.</p>}
          </div>
        </>
      )}
    </MacCard>
  );
}

export function ManagerDevopsPage() {
  const { kind: rawKind, id } = useParams<{ kind: string; id: string }>();
  const kind = (KINDS.includes(rawKind as ManagerDevopsKind) ? rawKind : undefined) as ManagerDevopsKind | undefined;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useManagerDevopsDetail(kind, id);
  const ov = useManagerOverview();
  const { canOperate, withHint, ariaWithHint } = useCanOperate();
  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('manager-devops-run');
  const abortRef = useRef<AbortController | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const del = useDeleteManagerDevops();

  if (!kind || q.isError) {
    return (
      <PageShell density="hub">
        <EmptyState title="DevOps 서비스를 찾을 수 없음" description={q.isError ? formatApiError(q.error) : undefined}
          action={{ label: 'DevOps Manager', onClick: () => navigate('/') }} />
      </PageShell>
    );
  }
  const d = q.data;
  if (!d) return <PageShell density="hub"><div className="h-64 animate-pulse rounded-md bg-secondary" /></PageShell>;

  const s = d.service;
  const meta = devopsKind(kind);
  const Icon = DEVOPS_ICON[kind];
  const busy = runLog.running;
  const fullHref = kind === 'isilon' ? '/isilon-nfs' : '/common-services';

  const collect = async () => {
    const title = `${s.name} 지금 수집`;
    const run = runLog.begin(title, '요청 전송');
    setShowLog(true);
    const ac = new AbortController();
    abortRef.current = ac;
    let error: string | null = null;
    try {
      await postSse(managerApi.devopsCollectStreamUrl(kind, s.id), {}, (evt) => {
        if (evt.type === 'result') {
          const r = camelizeKeys<{ status?: string; ok?: boolean; connectionOk?: boolean }>(evt.result);
          const ok = r.ok ?? (r.status ? r.status === 'succeeded' : true);
          run.log(ok ? 'info' : 'warn', ok ? '완료' : '완료 — 일부 실패, 로그 확인');
        } else if (evt.type === 'error') error = String(evt.message ?? '실행 실패');
        else if (evt.type !== 'run') applyRunEvent(run, evt);
      }, ac.signal);
    } catch (e) {
      if (!ac.signal.aborted) error = e instanceof Error ? e.message : String(e);
      else run.log('warn', '로그 보기만 멈춤 — 서버 쪽 수집은 끝까지 진행된다');
    } finally {
      abortRef.current = null;
    }
    if (error) {
      run.log('error', error);
      toast.error('수집 실패', error);
    } else toast.success('수집 완료', s.name);
    run.end();
    void qc.invalidateQueries({ queryKey: ['manager', 'devops'] });
  };

  const remove = async () => {
    try {
      await del.mutateAsync({ kind, id: s.id });
      toast.success('DevOps 서비스 삭제됨', s.name);
      navigate('/');
    } catch (e) {
      toast.error('삭제 실패', formatApiError(e));
    }
  };

  const iso = d.isilon;
  const common = d.common;
  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <nav aria-label="위치" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground hover:underline">DevOps Manager</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span>DevOps 관리 서비스</span>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{meta.label}</span>
      </nav>
      <PageHeader title={s.name} icon={Icon}
        titleExtra={(
          <span className="flex flex-wrap items-center gap-2">
            <LevelIcon level={s.level} />
            <span className="rounded-md border border-border px-1.5 text-xs text-muted-foreground">{meta.label}{s.version ? ` ${s.version}` : ''}</span>
            <span className="text-xs text-muted-foreground">{[s.hosting, s.owner && `담당 ${s.owner}`].filter(Boolean).join(' · ')}</span>
          </span>
        )}
        actions={(
          <>
            <button type="button" className={BTN} disabled={!canOperate || busy} onClick={() => void collect()}
              title={withHint(kind === 'isilon' ? '읽기 전용 isi 명령으로 쿼터·NFS 내보내기 수집' : '설정값 수집 — 바뀐 값은 변경 이력·알람으로')}
              aria-label={ariaWithHint('지금 수집')}>
              <RefreshCw className={cn('h-4 w-4', busy && 'animate-spin')} aria-hidden="true" />지금 수집
            </button>
            <Link to={fullHref} className={BTN} title={kind === 'isilon' ? 'Isilon NFS 화면' : '공통 서비스 화면(수집 파라미터·감시 설정)'}>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />{kind === 'isilon' ? 'Isilon NFS' : '공통 서비스'}
            </Link>
            <button type="button" className={BTN} disabled={!canOperate} onClick={() => setEditing(true)}
              title={withHint('편집')} aria-label={ariaWithHint('편집')}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" className={BTN} disabled={!canOperate} onClick={() => setConfirmDel(true)}
              title={withHint('삭제')} aria-label={ariaWithHint('삭제')}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        )} />

      {s.level !== 'ok' && (s.reasons.length > 0 || s.alerts.critical + s.alerts.warning > 0) && (
        <div role="status" className={cn('flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm',
          s.level === 'critical' ? 'border-status-critical/40 bg-status-critical/10' : s.level === 'warning' ? 'border-status-warning/40 bg-status-warning/10' : 'border-border bg-secondary')}>
          <LevelIcon level={s.level} />
          <span className="min-w-0 flex-1">{[...s.reasons, s.alerts.critical + s.alerts.warning ? `열린 알람 ${s.alerts.critical + s.alerts.warning}` : ''].filter(Boolean).join(' · ')}</span>
          {s.alerts.critical + s.alerts.warning > 0 && <Link to={alarmHref(null, s.name)} className="text-xs text-primary hover:underline">알람 인박스</Link>}
        </div>
      )}

      {(runLog.lines.length > 0 || busy) && (
        <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog} maxHeight="max-h-64"
          actions={busy ? <button type="button" className={BTN} onClick={() => abortRef.current?.abort()}>로그 멈춤</button> : undefined} />
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]">
        <div className="flex min-w-0 flex-col gap-4">
          {iso && (
            <>
              {iso.connectionError && (
                <div role="alert" className="flex items-center gap-2 rounded-md border border-status-critical/40 bg-status-critical/10 px-3 py-2 text-sm">
                  <LevelIcon level="critical" />{iso.connectionError}
                </div>
              )}
              <MacCard title="쿼터" titleExtra={<span className="text-xs text-muted-foreground">경고 {d.settings.quotaWarn}% · 위험 {d.settings.quotaCrit}% · {fmtTs(iso.collectedAt)}</span>} bodyPadding="p-0">
                {iso.quotas.length === 0 ? <EmptyState compact title={iso.collectedAt ? '쿼터 없음' : '아직 수집 안 됨'} description={iso.collectedAt ? undefined : '「지금 수집」으로 가져온다.'} /> : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                      <thead><tr><th className={TH} aria-label="상태" /><th className={TH}>경로</th><th className={TH}>한도</th><th className={TH}>사용</th><th className={TH}>사용률</th></tr></thead>
                      <tbody>
                        {iso.quotas.map((r) => (
                          <tr key={r.path} className="hover:bg-secondary/40">
                            <td className={`${TD} w-8`}><LevelIcon level={r.level} /></td>
                            <td className={`${TD} font-mono text-xs`}>{r.path}</td>
                            <td className={`${TD} whitespace-nowrap tabular-nums`}>{fmtBytes(r.limit)}</td>
                            <td className={`${TD} whitespace-nowrap tabular-nums`}>{fmtBytes(r.used)}</td>
                            <td className={`${TD} w-40`}>
                              {r.pct == null ? '—' : (
                                <span className="flex items-center gap-2">
                                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                                    <span className={cn('block h-full rounded-full', r.level === 'critical' ? 'bg-status-critical' : r.level === 'warning' ? 'bg-status-warning' : 'bg-muted-foreground/50',
                                      r.pct >= 100 ? 'w-full' : r.pct >= 90 ? 'w-11/12' : r.pct >= 75 ? 'w-3/4' : r.pct >= 50 ? 'w-1/2' : r.pct >= 25 ? 'w-1/4' : 'w-[8%]')} />
                                  </span>
                                  <span className="w-12 text-right tabular-nums">{r.pct}%</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </MacCard>
              <MacCard title="NFS 내보내기" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{iso.exports.length}</span>} bodyPadding="p-0">
                {iso.exports.length === 0 ? <EmptyState compact title="내보내기 없음" /> : (
                  <table className="w-full border-collapse text-sm">
                    <thead><tr><th className={TH}>경로</th><th className={TH}>클라이언트</th><th className={TH}>읽기 전용</th></tr></thead>
                    <tbody>
                      {iso.exports.map((e, i) => (
                        <tr key={String(e.id ?? i)} className="hover:bg-secondary/40">
                          <td className={`${TD} font-mono text-xs`}>{e.paths.join(', ')}</td>
                          <td className={`${TD} text-xs`} title={e.clients.join('\n')}>{e.clients.slice(0, 3).join(', ')}{e.clientsTotal > 3 ? ` 외 ${e.clientsTotal - 3}` : ''}</td>
                          <td className={`${TD} text-xs`}>{e.readOnly ? '예' : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </MacCard>
            </>
          )}
          {common && (
            <>
              <ConfigCard config={common.config} />
              <MacCard title="변경 이력" titleExtra={<span className="text-xs text-muted-foreground">최근 30건</span>} bodyPadding="p-0">
                {common.changes.length === 0 ? <EmptyState compact title="변경 없음" /> : (
                  <div className="max-h-[360px] overflow-auto">
                    <table className="w-full border-collapse text-sm">
                      <thead><tr><th className={TH}>컴포넌트</th><th className={TH}>키</th><th className={TH}>변경</th><th className={TH}>시각</th></tr></thead>
                      <tbody>
                        {common.changes.map((c) => (
                          <tr key={c.id} className="hover:bg-secondary/40">
                            <td className={`${TD} whitespace-nowrap text-xs text-muted-foreground`}>{compLabel(c.component)}</td>
                            <td className={`${TD} break-all font-mono text-xs`}>{c.key}</td>
                            <td className={`${TD} break-all font-mono text-xs`}>{c.oldValue ?? '없음'} → {c.newValue ?? '없음'}</td>
                            <td className={`${TD} whitespace-nowrap text-xs tabular-nums text-muted-foreground`}>{fmtTs(c.detectedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </MacCard>
            </>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <MacCard title="연결" bodyPadding="p-0">
            <table className="w-full border-collapse text-sm">
              <tbody>
                <KV k="주소">{s.endpoint ? <span className="font-mono text-xs">{s.endpoint}</span> : '—'}</KV>
                <KV k="호스팅">{s.hosting}</KV>
                <KV k="접속 정보">
                  {(kind === 'isilon' ? d.edit.hasSecret : d.edit.credentials?.some((c) => c.hasSecret)) ? '암호화 저장됨' : <span className="text-status-warning">없음</span>}
                </KV>
                <KV k="사용 클러스터">
                  {s.clusters.length === 0 ? <span className="text-muted-foreground">지정 안 함</span> : (
                    <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                      {s.clusters.map((c) => <Link key={c.id} to={`${CLUSTER_BASE}/${c.id}/status`} className="text-primary hover:underline">{c.name}</Link>)}
                    </span>
                  )}
                </KV>
                <KV k="마지막 수집">{fmtTs(s.lastCollectedAt)}</KV>
                {kind !== 'isilon' && <KV k="변경 감지">{s.watch ? '켜짐' : '꺼짐'}{s.changes24h ? ` · 24시간 변경 ${s.changes24h}` : ''}</KV>}
                {d.edit.description && <KV k="설명">{d.edit.description}</KV>}
              </tbody>
            </table>
          </MacCard>
          {iso && iso.commands.length > 0 && (
            <MacCard title="명령 결과" bodyPadding="p-0">
              <table className="w-full border-collapse text-sm">
                <tbody>
                  {iso.commands.map((c) => (
                    <tr key={c.label} className="hover:bg-secondary/40">
                      <td className={`${TD} w-8`}><LevelIcon level={c.ok ? 'ok' : 'critical'} /></td>
                      <td className={TD} title={c.error ?? undefined}>{c.label}{c.error && <span className="block truncate text-xs text-status-critical">{c.error}</span>}</td>
                      <td className={`${TD} whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground`}>{c.durationMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </MacCard>
          )}
          {common && (
            <MacCard title="수집 이력" bodyPadding="p-0">
              {common.runs.length === 0 ? <EmptyState compact title="수집 이력 없음" /> : (
                <table className="w-full border-collapse text-sm">
                  <tbody>
                    {common.runs.map((r) => {
                      const [lv, label] = RUN_STATUS[r.status] ?? ['unknown', r.status];
                      return (
                        <tr key={r.id} className="hover:bg-secondary/40">
                          <td className={`${TD} w-8`}><LevelIcon level={lv} /></td>
                          <td className={TD}>{label}<span className="ml-2 text-xs text-muted-foreground">{r.trigger === 'schedule' ? '주기' : r.startedBy ?? '수동'}</span></td>
                          <td className={`${TD} whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground`}>{fmtTs(r.startedAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </MacCard>
          )}
        </div>
      </div>

      <ConfirmDialog open={confirmDel} danger title={`${s.name} 삭제`} confirmLabel="삭제" busy={del.isPending}
        description={kind === 'isilon'
          ? 'Isilon 서버 등록과 저장된 SSH 자격증명을 지운다. 장비는 건드리지 않는다.'
          : '공통 서비스 인스턴스와 수집 이력·변경 이력·접속 정보를 지운다. 서비스 자체는 건드리지 않는다.'}
        onConfirm={() => void remove()} onCancel={() => setConfirmDel(false)} />
      {editing && (
        <ManagerDevopsDialog edit={{ row: s, values: d.edit }} clusters={ov.data?.clusters ?? []} onClose={() => setEditing(false)} />
      )}
    </PageShell>
  );
}
