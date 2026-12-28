// K8S 인스펙터 ▸ 정기 실행 — 위: 그룹별 주기·다음 실행·최근 JOB 성공 여부 시트 / 아래: 고른 정기 실행의 JOB 이력과 설정(`ScheduleForm`).
// JOB 결과(성공·일부 수집 실패·실패)는 「점검이 제대로 돌았는가」이고, 통과·경고·실패는 점검이 찾은 문제다.
import { useState } from 'react';
import { Play, Plus } from 'lucide-react';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useInspectorDefs, useInspectorRuns, useInspectorSchedules, useRunInspectorSchedule, useSaveInspectorSchedule } from '@/hooks/useInspector';
import { useRunCancel } from '@/hooks/useRunCancel';
import { useUrlParams } from '@/hooks/useUrlParams';
import { describeCron, timezoneLabel } from '@/lib/cron';
import { inspectorApi } from '@/services/api';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { InfoHint, LoadingState, SegTabs, useToast } from '@/components/common';
import { SwitchToggle } from '@/components/common/SwitchToggle';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_ICON, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import type { InspectorJobStatus, InspectorRun, InspectorSchedule } from '@/types';
import { JOB_LABEL, JOB_TEXT, ROW, TABLE, durationText, fmtTime } from './inspectorMeta';
import { RunHistory } from './RunHistory';
import { ScheduleForm } from './ScheduleForm';

const HINT = '그룹을 정해진 주기로 PEP 작업자가 실행합니다. 누르고 기다릴 필요가 없고, 결과는 클러스터 상태·알림에 쓰입니다.\n'
  + 'Bash·Ansible 항목은 설정에 SSH 접속 정보를 저장해야 함께 돕니다.';
const BLOCK: Record<InspectorJobStatus, string> = {
  done: 'bg-muted-foreground/35', partial: 'bg-status-warning', failed: 'bg-status-critical',
  running: 'bg-primary motion-safe:animate-pulse', queued: 'border border-primary', cancelled: 'border border-muted-foreground/35',
};
const idOf = (s: InspectorSchedule) => `${s.clusterId}/${s.groupKey}`;
const isActive = (r: InspectorRun | undefined) => r?.jobStatus === 'running' || r?.jobStatus === 'queued';

/** 최근 JOB — 왼쪽이 오래된 것. */
function JobStrip({ runs }: { runs: InspectorRun[] }) {
  const ended = runs.filter((r) => !isActive(r) && r.jobStatus !== 'cancelled');
  const ok = ended.filter((r) => r.jobStatus === 'done').length;
  return (
    <span className="flex items-center gap-2">
      <span className="flex gap-0.5">
        {[...runs].reverse().map((r) => (
          <span key={r.id} role="img" className={cn('h-4 w-2 rounded', BLOCK[r.jobStatus])}
            title={`#${r.seq} ${fmtTime(r.startedAt)} ${JOB_LABEL[r.jobStatus]}${r.error ? ` — ${r.error}` : ''}`} aria-label={`${fmtTime(r.startedAt)} ${JOB_LABEL[r.jobStatus]}`} />
        ))}
      </span>
      {ended.length > 0 && <span className="tabular-nums text-muted-foreground">{ok}/{ended.length}</span>}
    </span>
  );
}

function ScheduleRow({ s, on, showCluster, onSelect }: { s: InspectorSchedule; on: boolean; showCluster: boolean; onSelect: () => void }) {
  const { canOperate, withHint, hint } = useCanOperate(s.clusterId);
  const saveM = useSaveInspectorSchedule();
  const runM = useRunInspectorSchedule();
  const toast = useToast();
  const last = s.recent[0];
  const active = isActive(last);
  const { stop, stopping } = useRunCancel(active ? last.id : null, (id) => inspectorApi.cancelRun(s.clusterId, id));
  const n = last?.summary ?? {};
  const skipped = s.lastNote?.startsWith('건너뜀') || s.lastNote === 'cron 오류' ? s.lastNote : null;
  const setEnabled = (enabled: boolean) => saveM.mutate(
    { clusterId: s.clusterId, groupKey: s.groupKey, body: { cron: s.cron, enabled, affectsStatus: s.affectsStatus } },
    { onError: (e) => toast.error(`${s.groupName} 정기 실행 저장 실패`, formatApiError(e)) },
  );
  const runNow = () => runM.mutate(s, {
    onSuccess: (r) => toast.success(`${s.groupName} #${r.seq} 실행 시작`),
    onError: (e) => toast.error(`${s.groupName} 실행 실패`, formatApiError(e)),
  });
  return (
    <tr className={cn(ROW, 'cursor-pointer', on && 'bg-primary/5')} onClick={onSelect}>
      {showCluster && <td className={cn(SHEET_TD, 'truncate')} title={s.clusterName}>{s.clusterName}</td>}
      <td className={cn(SHEET_TD, 'truncate')}>
        <button type="button" aria-current={on || undefined} className="font-medium text-primary">{s.groupName}</button>
        <span className="ml-1.5 text-xs tabular-nums text-muted-foreground">{formatNumber(s.itemCount)}</span>
        {s.sshItemCount > 0 && !s.ssh.saved && (
          <span className="ml-1.5 text-xs text-status-warning" title="SSH 접속 정보가 없어 Bash·Ansible 항목은 빠집니다 — 설정에서 저장하세요">SSH {s.sshItemCount} 제외</span>
        )}
      </td>
      <td className={cn(SHEET_TD, 'truncate', !s.enabled && 'text-muted-foreground')} title={s.cron}>{describeCron(s.cron) ?? s.cron}</td>
      <td className={cn(SHEET_TD, 'tabular-nums', !s.enabled && 'text-muted-foreground')}>{s.enabled ? fmtTime(s.nextRunAt) : '—'}</td>
      <td className={cn(SHEET_TD, 'truncate')} title={skipped ?? last?.error ?? undefined}>
        {last && <><span className="tabular-nums">{fmtTime(last.startedAt)}</span> <span className={JOB_TEXT[last.jobStatus]}>{JOB_LABEL[last.jobStatus]}</span></>}
        {active && (
          <button type="button" onClick={(e) => { e.stopPropagation(); void stop(); }} disabled={!canOperate || stopping} title={hint}
            className="ml-1 min-h-6 px-1.5 text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
            aria-label={`${s.groupName} 실행 중지`}>{stopping ? '중지 중' : '중지'}</button>
        )}
        {!last && !skipped && <span className="text-muted-foreground">실행 전</span>}
        {skipped && <span className={cn('text-status-critical', last && 'ml-1.5')}>{skipped === 'cron 오류' ? skipped : '건너뜀'}</span>}
      </td>
      {!showCluster && <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{durationText(last)}</td>}
      <td className={cn(SHEET_TD, 'tabular-nums')}>{last && !active && last.jobStatus !== 'failed' && Object.keys(n).length > 0 ? (
        <>
          {!!n.fail && <span className="font-semibold text-status-critical">실패 {formatNumber(n.fail)} · </span>}
          {!!n.warn && <span className="text-status-warning">경고 {formatNumber(n.warn)} · </span>}
          {!!n.error && <span className="text-muted-foreground">수집 실패 {formatNumber(n.error)} · </span>}
          통과 {(n.pass ?? 0) + (n.na ?? 0)}
        </>
      ) : <span className="text-muted-foreground">—</span>}</td>
      <td className={SHEET_TD}><JobStrip runs={s.recent} /></td>
      <td className={SHEET_TD} onClick={(e) => e.stopPropagation()}>
        <span className="flex items-center justify-end gap-2">
          <SwitchToggle checked={s.enabled} onChange={setEnabled} label={s.enabled ? '켜짐' : '꺼짐'} title={`${s.groupName} 정기 실행 ${s.enabled ? '끄기' : '켜기'}`} disabled={!canOperate || saveM.isPending} hint={hint} />
          <button type="button" className={BTN_ICON} onClick={runNow} disabled={!canOperate || runM.isPending || active}
            title={active ? '실행 중' : withHint('지금 실행')} aria-label={`${s.groupName} 지금 실행`}><Play className="h-4 w-4" aria-hidden /></button>
        </span>
      </td>
    </tr>
  );
}

type JobFilter = 'all' | 'bad' | 'done';

function JobHistory({ s }: { s: InspectorSchedule }) {
  const [filter, setFilter] = useState<JobFilter>('all');
  const itemsQ = useInspectorDefs(s.clusterId);
  const q = useInspectorRuns(s.clusterId, { groupKey: s.groupKey, jobs: true, limit: 100, poll: isActive(s.recent[0]) });
  if (q.isLoading) return <LoadingState compact />;
  if (q.isError) return <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />;
  const runs = q.data ?? [];
  const bad = runs.filter((r) => r.jobStatus === 'failed' || r.jobStatus === 'partial');
  const done = runs.filter((r) => r.jobStatus === 'done');
  if (!runs.length) return <EmptyState compact title="JOB 이력 없음" />;
  const shown = filter === 'bad' ? bad : filter === 'done' ? done : runs;
  return (
    <>
      <div className="border-b border-border px-3 py-1.5">
        <SegTabs label="JOB 결과" value={filter} onChange={setFilter}
          options={[['all', `전체 ${runs.length}`], ['done', `성공 ${done.length}`], ['bad', `문제 ${bad.length}`, '실패와 일부 수집 실패']] as const} />
      </div>
      {shown.length === 0 ? <EmptyState compact title="맞는 JOB 없음" />
        : <RunHistory clusterId={s.clusterId} runs={shown} items={itemsQ.data?.items ?? []} />}
    </>
  );
}

export function ScheduleTab({ clusterId }: { clusterId: string }) {
  const [params, setParams] = useUrlParams({ job: '', view: '', all: '' });
  const q = useInspectorSchedules();
  const itemsQ = useInspectorDefs(clusterId);
  const { canOperate, withHint } = useCanOperate(clusterId);
  if (q.isLoading) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const every = q.data?.items ?? [];
  const tz = q.data?.timezone;
  const all = params.all === '1';
  const own = every.filter((s) => s.clusterId === clusterId);
  const rows = all ? every : own;
  const free = (itemsQ.data?.groups ?? []).filter((g) => !own.some((s) => s.groupKey === g.key));
  const adding = params.view === 'new' && free.length > 0;
  const current = rows.find((s) => idOf(s) === params.job) ?? rows[0];
  const view = params.view === 'settings' ? 'settings' : 'history';
  const TH = SHEET_TH;
  return (
    <div className="space-y-3">
      <MacCard title="정기 실행" titleExtra={<InfoHint text={HINT} />} bodyPadding="p-0" className="overflow-x-auto"
        actions={(
          <>
            <SegTabs label="범위" value={all ? 'all' : 'one'} onChange={(v) => setParams({ all: v === 'all' ? '1' : null, job: null })}
              options={[['one', '이 클러스터'], ['all', '전체']] as const} />
            <button type="button" className={BTN} onClick={() => setParams({ view: 'new' })} disabled={!canOperate || !free.length}
              title={free.length ? withHint('그룹에 주기 넣기') : '모든 그룹에 주기가 있습니다'}><Plus className="h-4 w-4" aria-hidden />정기 실행</button>
          </>
        )}>
        {rows.length === 0 ? <EmptyState compact title="정기 실행 없음" /> : (
          <table className={TABLE}>
            <thead>
              <tr>
                {all && <th className={TH}>클러스터</th>}
                <th className={TH} title="뒤의 수는 켜진 항목 수">그룹</th>
                <th className={TH} title={`${timezoneLabel(tz)} 기준`}>주기</th>
                <th className={TH}>다음 실행</th>
                <th className={TH} title="성공 — 모든 항목의 결과를 모음 · 일부 수집 실패 — 결과를 못 모은 항목이 있음 · 실패 — 실행이 멈췄거나 하나도 못 모음">최근 JOB</th>
                {!all && <th className={cn(TH, 'text-right')}>소요</th>}
                <th className={TH} title="최근 JOB 에서 점검이 찾은 문제">점검 결과</th>
                <th className={TH} title="최근 JOB 14번 — 오른쪽이 최신, 수는 성공/끝난 JOB">성공 이력</th>
                <th className={TH} aria-label="사용·실행" />
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => <ScheduleRow key={idOf(s)} s={s} showCluster={all} on={!adding && current === s}
                onSelect={() => setParams({ job: idOf(s), view: view === 'settings' ? 'settings' : null })} />)}
            </tbody>
          </table>
        )}
      </MacCard>
      {adding ? (
        <MacCard title="새 정기 실행">
          <ScheduleForm clusterId={clusterId} schedule={null} groups={free} timezone={tz}
            onDone={(key) => setParams({ view: null, job: key ? `${clusterId}/${key}` : null })} />
        </MacCard>
      ) : current && (
        <MacCard key={idOf(current)} title={all ? `${current.clusterName} · ${current.groupName}` : current.groupName} bodyPadding={view === 'settings' ? 'p-4' : 'p-0'} className="overflow-x-auto"
          actions={<SegTabs mode="tabs" label="정기 실행 보기" value={view} onChange={(v) => setParams({ view: v === 'history' ? null : v })}
            options={[['history', 'JOB 이력'], ['settings', '설정']] as const} />}>
          {view === 'settings'
            ? <ScheduleForm clusterId={current.clusterId} schedule={current} groups={[]} timezone={tz} onDone={(key) => { if (!key) setParams({ view: null, job: null }); }} />
            : <JobHistory s={current} />}
        </MacCard>
      )}
    </div>
  );
}
