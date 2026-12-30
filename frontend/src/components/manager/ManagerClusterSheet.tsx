// 클러스터 시트 — DevOps Manager 상태 탭의 본체. 행 = 클러스터(운영 레벨별 묶음, 문제 먼저), 열 = K8S·노드 OS·앱·점검·버전·노드.
// 이상 칸에만 상태색과 짧은 사유를 적고 정상 칸은 회색 점(사유 전문은 칸 hover). 정상 클러스터는 묶음마다 「정상 N개」 한 줄로 접는다.
// 옛 클러스터 목록(펼침 트리)과 상태 그리드(클러스터 × 서비스)를 합친 것이다(2026-12-17) — 같은 문제를 두 번 그리지 않는다.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { cn, formatNumber } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common/EmptyState';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useOperationLevels } from '@/hooks/useOperationLevels';
import { zoneOf } from '@/lib/zones';
import type { ManagerCluster } from '@/types';
import { LevelHeadRow } from './LevelHeadRow';
import { ManagerAppDialog } from './ManagerAppDialog';
import { checkCell, more, type CellVal } from './checkCell';
import { SERVICE_NAME, SHEET_TD, SHEET_TH, appHref, osHref, serviceHref, sortClusters } from './shared';

const COLS = 7;


function k8sCell(c: ManagerCluster): CellVal {
  if (!c.hasKubeconfig) return { level: 'unknown', text: '미등록', title: c.problems.join('\n') || 'kubeconfig 미등록', to: '/cluster-manage' };
  const bad = c.k8s.services.filter((s) => s.level !== 'ok');
  return {
    level: c.k8s.level,
    text: more(bad.map((s) => SERVICE_NAME[s.key] ?? s.key)),
    title: bad.map((s) => `${s.key}: ${s.reasons.join(', ') || '상태 확인 필요'}`).join('\n') || `서비스 ${c.k8s.services.length}개 정상`,
    to: serviceHref(c.id, bad[0]?.key ?? c.k8s.services[0]?.key ?? ''),
  };
}

function osCell(c: ManagerCluster): CellVal {
  const reasons = [...c.os.reasons, ...c.os.services.flatMap((s) => s.reasons)];
  return { level: c.os.level, text: reasons[0] ?? '', title: [...new Set(reasons)].join('\n') || c.os.osLabel || '노드 OS', to: osHref(c.id) };
}

function appCell(c: ManagerCluster): CellVal | null {
  const items = c.apps.items;
  if (!items.length) return null;
  const bad = items.filter((a) => a.level !== 'ok');
  return {
    level: c.apps.level,
    text: more(bad.map((a) => `${a.name} ${a.ready}/${a.total}`)),
    title: bad.map((a) => `${a.name} (${a.namespace}): ${a.reasons.join(', ') || '상태 확인 필요'}`).join('\n') || `앱 ${items.length}개 정상`,
    to: appHref((bad[0] ?? items[0]).id),
  };
}

function StateCell({ v }: { v: CellVal | null }) {
  if (!v) return <span className="text-xs text-muted-foreground">—</span>;
  if (v.level === 'ok') return <span title={v.title} className="text-xs text-muted-foreground">정상</span>;
  return (
    <Link to={v.to} title={v.title}
      className={cn('flex min-w-0 items-center gap-1.5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        v.level === 'critical' ? 'text-status-critical' : v.level === 'warning' ? 'text-status-warning' : 'text-muted-foreground')}>
      <span className="truncate">{v.text || '확인 필요'}</span>
    </Link>
  );
}

function NameCell({ c }: { c: ManagerCluster }) {
  return (
    <th scope="row" className={cn(SHEET_TD, 'text-left font-normal')}>
      <Link to={clusterHref(c.id, 'status')} className="block truncate font-semibold text-primary hover:underline">{c.name}</Link>
    </th>
  );
}

const STATE_HEADS = ['K8S', '노드 OS', '앱', '점검'];

function StateCells({ c }: { c: ManagerCluster }) {
  return (
    <>
      <td className={SHEET_TD}><StateCell v={k8sCell(c)} /></td>
      <td className={SHEET_TD}><StateCell v={c.hasKubeconfig ? osCell(c) : null} /></td>
      <td className={SHEET_TD}><StateCell v={c.hasKubeconfig ? appCell(c) : null} /></td>
      <td className={SHEET_TD}><StateCell v={checkCell(c)} /></td>
    </>
  );
}

function ClusterRow({ c }: { c: ManagerCluster }) {
  return (
    <tr>
      <NameCell c={c} />
      <StateCells c={c} />
      <td className={cn(SHEET_TD, 'text-xs tabular-nums text-muted-foreground')}>{c.k8sVersion ?? '—'}</td>
      <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(c.nodeCount)}</td>
    </tr>
  );
}

/** 첫 화면(지역 표 아래) — 모든 지역의 문제 클러스터와 사유. */
export function ProblemClusterSheet({ clusters }: { clusters: ManagerCluster[] }) {
  const bad = sortClusters(clusters).filter((c) => c.level !== 'ok');
  return (
    <MacCard title="문제 클러스터" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(bad.length)}</span>} bodyPadding="p-0">
      {bad.length === 0 ? <EmptyState compact title="문제 클러스터 없음" /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] table-fixed text-sm">
            <colgroup><col className="w-[20%]" /><col className="w-24" /><col /><col /><col /><col /></colgroup>
            <thead>
              <tr>{['클러스터', '지역', ...STATE_HEADS].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {bad.map((c) => (
                <tr key={c.id}>
                  <NameCell c={c} />
                  <td className={cn(SHEET_TD, 'truncate')}>{zoneOf(c)}</td>
                  <StateCells c={c} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </MacCard>
  );
}

export function ManagerClusterSheet({ clusters }: { clusters: ManagerCluster[] }) {
  const { data: levels } = useOperationLevels();
  const { canOperate, withHint } = useCanOperate();
  const [openOk, setOpenOk] = useState<Record<string, boolean>>({});
  const [reg, setReg] = useState(false);

  const groups = useMemo(() => {
    const order = (levels ?? []).map((l) => l.value);
    const map = new Map<string, ManagerCluster[]>();
    for (const c of sortClusters(clusters)) map.set(c.operationLevel ?? '', [...(map.get(c.operationLevel ?? '') ?? []), c]);
    const rank = (k: string) => (k === '' ? 999 : order.indexOf(k) === -1 ? 500 : order.indexOf(k));
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [clusters, levels]);

  const regLabel = '앱 서비스 등록';

  return (
    <MacCard title="클러스터" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{clusters.length}</span>}
      bodyPadding="p-0"
      actions={(
        <button type="button" onClick={() => setReg(true)} disabled={!canOperate} title={withHint(regLabel)} aria-label={regLabel}
          className="grid h-6 w-6 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}>
      {groups.length === 0 ? <EmptyState compact title="클러스터 없음" /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-[20%]" /><col /><col /><col /><col /><col className="w-24" /><col className="w-14" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={SHEET_TH}>클러스터</th>
                {STATE_HEADS.map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}
                <th scope="col" className={SHEET_TH}>버전</th>
                <th scope="col" className={cn(SHEET_TH, 'text-right')}>노드</th>
              </tr>
            </thead>
            {groups.map(([lv, list]) => {
              const key = lv || '-';
              const bad = list.filter((c) => c.level !== 'ok');
              const ok = list.filter((c) => c.level === 'ok');
              const open = openOk[key] ?? false;
              return (
                <tbody key={key}>
                  <LevelHeadRow level={lv} count={list.length} cols={COLS} />
                  {[...bad, ...(open ? ok : [])].map((c) => <ClusterRow key={c.id} c={c} />)}
                  {ok.length > 0 && (
                    <tr>
                      <td colSpan={COLS} className="p-0">
                        <button type="button" aria-expanded={open} onClick={() => setOpenOk((s) => ({ ...s, [key]: !open }))}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                          <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-90')} aria-hidden="true" />
                          <span>정상 {ok.length}개</span>
                          {!open && <span className="truncate">{ok.map((c) => c.name).join(' · ')}</span>}
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
      {reg && <ManagerAppDialog open clusters={clusters} onClose={() => setReg(false)} />}
    </MacCard>
  );
}
