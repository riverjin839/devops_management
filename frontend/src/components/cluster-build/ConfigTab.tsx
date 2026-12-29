// 구성 — Git 브랜치의 서버·변수, 커밋·다른 클러스터와의 비교, 실제 클러스터와의 대조. 고치면 MR 이 만들어진다.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, FilePen, Pencil, Plus, RefreshCw } from 'lucide-react';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, SegTabs, useToast } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN, BTN_ICON } from '@/components/manager/shared';
import { useBuildClusters, useBuildCommits, useBuildConfig, useBuildConform, useBuildDiff, useUnregisterBuild } from '@/hooks/useClusterBuild';
import { useCanOperate } from '@/hooks/useCanOperate';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { BuildCluster } from '@/types';
import { MrSheet } from './RunTab';
import { SourceEdit } from './SourceEdit';
import { BuildEditDialog, VariableDialog } from './dialogs';
import { roles, short } from './buildMeta';

type View = 'now' | 'diff' | 'real';
const count = (n: number) => <span className="text-xs tabular-nums text-muted-foreground">{formatNumber(n)}</span>;

function Now({ build }: { build: BuildCluster }) {
  const q = useBuildConfig(build.clusterId);
  const { canOperate, withHint } = useCanOperate(build.clusterId);
  const [find, setFind] = useState('');
  const [edit, setEdit] = useState<{ name: string; value: string } | null>(null);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const c = q.data;
  if (c.missing) return <><MrSheet title="열린 MR" mrs={c.mrs} need={build.approvals} /><EmptyState title="구성 파일 없음" description={c.missing} /></>;
  const vars = c.vars.filter((v) => (find ? v.name.includes(find.trim()) : true));
  return (
    <>
      {c.issues.length > 0 && (
        <MacCard title="조치 필요" titleExtra={count(c.issues.length)} bodyPadding="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm"><thead><tr><th scope="col" className={SHEET_TH}>내용</th><th scope="col" className={SHEET_TH}>파일</th></tr></thead>
              <tbody>{c.issues.map((i) => <tr key={i.file + i.text}><td className={cn(SHEET_TD, 'text-status-critical')}>{i.text}</td><td className={SHEET_TD}>{i.file}</td></tr>)}</tbody></table>
          </div>
        </MacCard>
      )}
      <MrSheet title="열린 MR" mrs={c.mrs} need={build.approvals} />
      <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
        <MacCard title="서버" titleExtra={count(c.hosts.length)} bodyPadding="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th scope="col" className={SHEET_TH}>이름</th><th scope="col" className={SHEET_TH}>주소</th><th scope="col" className={SHEET_TH}>역할</th></tr></thead>
              <tbody>{c.hosts.map((h) => <tr key={h.name}><td className={SHEET_TD}>{h.name}</td><td className={SHEET_TD} title={h.nodeIp !== h.address ? `노드 IP ${h.nodeIp}` : undefined}>{h.address}</td><td className={SHEET_TD}>{roles(h.roles)}</td></tr>)}</tbody>
            </table>
          </div>
        </MacCard>
        <MacCard title="변수" titleExtra={count(c.vars.length)} bodyPadding="p-0" actions={(
          <>
            <input className={cn(fieldClass, 'h-8 w-40 px-2 text-sm')} type="search" aria-label="변수 찾기" placeholder="찾기" value={find} onChange={(e) => setFind(e.target.value)} />
            <button type="button" className={BTN_ICON} disabled={!canOperate} title={withHint('변수 추가')} aria-label="변수 추가" onClick={() => setEdit({ name: '', value: '' })}><Plus className="h-4 w-4" aria-hidden /></button>
          </>
        )}>
          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0"><tr><th scope="col" className={SHEET_TH}>변수</th><th scope="col" className={SHEET_TH}>값</th><th scope="col" className={cn(SHEET_TH, 'w-12')}><span className="sr-only">고치기</span></th></tr></thead>
              <tbody>{vars.map((v) => (
                <tr key={v.name}>
                  <td className={cn(SHEET_TD, v.main && 'font-semibold')} title={v.source}>{v.name}</td>
                  <td className={cn(SHEET_TD, 'max-w-72 truncate')} title={v.value}>{v.value}</td>
                  <td className={cn(SHEET_TD, 'text-right')}><button type="button" className={cn(BTN_ICON, 'h-7 w-7')} disabled={!canOperate} title={withHint(`${v.name} 고치기`)} aria-label={`${v.name} 고치기`} onClick={() => setEdit(v)}><Pencil className="h-3.5 w-3.5" aria-hidden /></button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </MacCard>
      </div>
      {edit && <VariableDialog clusterId={build.clusterId} name={edit.name} value={edit.value} onClose={() => setEdit(null)} />}
    </>
  );
}

function Diff({ build }: { build: BuildCluster }) {
  const commits = useBuildCommits(build.clusterId, true);
  const others = useBuildClusters().data?.items.filter((c) => c.clusterId !== build.clusterId) ?? [];
  const [pick, setPick] = useState<string | null>(null);
  const base = pick ?? (commits.data?.[1] ? `base:${commits.data[1].sha}` : '');
  const [kind, id] = base.split(':');
  const q = useBuildDiff(build.clusterId, base ? { [kind]: id } : null);
  return (
    <MacCard title="비교" bodyPadding="p-0" titleExtra={q.data && count(q.data.rows.length)} actions={(
      <select className={cn(fieldClass, 'h-8 max-w-80 px-2 text-sm')} aria-label="비교 대상" value={base} onChange={(e) => setPick(e.target.value)}>
        <option value="">고르기</option>
        <optgroup label="커밋">{commits.data?.slice(1).map((c) => <option key={c.sha} value={`base:${c.sha}`}>{short(c.sha)} · {c.title}{c.runSeq ? ` · #${c.runSeq}` : ''}</option>)}</optgroup>
        <optgroup label="클러스터">{others.map((c) => <option key={c.clusterId} value={`other:${c.clusterId}`}>{c.name}</option>)}</optgroup>
      </select>
    )}>
      {!base ? <EmptyState compact title="비교할 대상을 고르세요" /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <LoadingState />
        : q.data.rows.length === 0 ? <EmptyState compact title="다른 값 없음" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] table-fixed text-sm">
              <thead><tr><th scope="col" className={SHEET_TH}>항목</th><th scope="col" className={SHEET_TH}>{kind === 'other' ? others.find((c) => c.clusterId === id)?.name : short(q.data.base)}</th><th scope="col" className={SHEET_TH}>지금</th></tr></thead>
              <tbody>{q.data.rows.map((r) => (
                <tr key={r.name}><td className={cn(SHEET_TD, 'break-words')}>{r.name.replace('[호스트] ', '')}</td><td className={cn(SHEET_TD, 'break-words', r.before === null && 'text-muted-foreground')}>{r.before ?? '없음'}</td>
                  <td className={cn(SHEET_TD, 'break-words', r.after === null && 'text-muted-foreground')}>{r.after ?? '없음'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
    </MacCard>
  );
}

function Real({ build }: { build: BuildCluster }) {
  const q = useBuildConform(build.clusterId, !build.preparing);
  const [all, setAll] = useState(false);
  if (build.preparing) return <EmptyState title="설치 전" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const bad = q.data.rows.filter((r) => !r.same);
  const rows = all ? q.data.rows : bad;
  return (
    <MacCard title="실제 클러스터" titleExtra={<span className={cn('text-xs tabular-nums', bad.length ? 'text-status-critical' : 'text-muted-foreground')}>{bad.length ? `다름 ${formatNumber(bad.length)}` : '일치'}</span>} bodyPadding="p-0" actions={(
      <>
        <button type="button" className={BTN} aria-pressed={all} onClick={() => setAll(!all)}>{all ? '다른 것만' : `전체 ${formatNumber(q.data.rows.length)}`}</button>
        <button type="button" className={BTN_ICON} title="다시 읽기" aria-label="다시 읽기" disabled={q.isFetching} onClick={() => void q.refetch()}><RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden /></button>
      </>
    )}>
      {rows.length === 0 ? <EmptyState compact title="다른 값 없음" /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead><tr><th scope="col" className={SHEET_TH}>항목</th><th scope="col" className={SHEET_TH}>Git</th><th scope="col" className={SHEET_TH}>실제</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.name}><td className={SHEET_TD}>{r.name}</td><td className={SHEET_TD}>{r.git}</td><td className={cn(SHEET_TD, !r.same && 'text-status-critical')}>{r.real}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </MacCard>
  );
}

export function ConfigTab({ build }: { build: BuildCluster }) {
  const [view, setView] = useState<View>('now');
  const [dialog, setDialog] = useState<'edit' | 'off' | null>(null);
  const [editing, setEditing] = useState(false);
  const config = useBuildConfig(build.clusterId).data;
  const sha = config?.sha;
  const projectUrl = config?.projectUrl;
  const { canOperate, withHint } = useCanOperate(build.clusterId);
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const off = useUnregisterBuild(build.clusterId);
  const toast = useToast();
  const navigate = useNavigate();
  const busy = build.currentRunId ? '진행 중인 작업을 끝낸 뒤' : null;
  if (editing) return <SourceEdit build={build} onClose={() => setEditing(false)} />;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SegTabs mode="tabs" size="md" label="구성 보기" value={view} onChange={setView} options={[['now', '구성'], ['diff', '비교', '지난 커밋이나 다른 클러스터와 다른 값'], ['real', '대조', 'Git 의 값과 실제 클러스터']] as const} />
        {projectUrl && <a className="inline-flex items-center gap-1 text-sm text-primary hover:underline" href={`${projectUrl}/-/tree/${build.branch}`} target="_blank" rel="noopener noreferrer">{build.branch}{sha && ` · ${short(sha)}`}<ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>}
        <div className="ml-auto flex gap-4">
          <button type="button" className={BTN} disabled={!canOperate || !config || !!config.missing} title={withHint('인벤토리와 extra vars 원문을 고쳐 MR 로 올립니다')} onClick={() => setEditing(true)}><FilePen className="h-4 w-4" aria-hidden />원문 고치기</button>
          <button type="button" className={BTN} disabled={!canOperate || !!busy} title={busy ?? withHint('브랜치·파일 경로·버전')} onClick={() => setDialog('edit')}>등록 정보</button>
          <button type="button" className={BTN} disabled={!isAdmin || !!busy} title={busy ?? (isAdmin ? 'Git 파일·클러스터·이력은 그대로 둡니다' : '관리자만 해제할 수 있습니다')} onClick={() => setDialog('off')}>등록 해제</button>
        </div>
      </div>
      {view === 'now' ? <Now build={build} /> : view === 'diff' ? <Diff build={build} /> : <Real build={build} />}
      {dialog === 'edit' && <BuildEditDialog build={build} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={dialog === 'off'} title={`${build.name} 등록 해제`} description="Git 파일, 클러스터, 작업 이력은 그대로입니다." confirmLabel="해제" busy={off.isPending} onCancel={() => setDialog(null)}
        onConfirm={() => off.mutate(undefined, { onSuccess: () => navigate('/build'), onError: (e) => toast.error('등록 해제 실패', formatApiError(e)) })} />
    </div>
  );
}
