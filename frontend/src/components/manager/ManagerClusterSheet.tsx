// 클러스터 시트 — DevOps Manager 상태 탭의 본체. 행 = 클러스터(운영 레벨별 묶음, 문제 먼저), 열 = K8S·노드 OS·앱·점검·버전·노드.
// 이상 칸에만 상태색과 짧은 사유를 적고 정상 칸은 회색 점(사유 전문은 칸 hover). 정상 클러스터는 묶음마다 「정상 N개」 한 줄로 접는다.
// 옛 클러스터 목록(펼침 트리)과 상태 그리드(클러스터 × 서비스)를 합친 것이다(2026-12-17) — 같은 문제를 두 번 그리지 않는다.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common/EmptyState';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useCheckMatrixGrid } from '@/hooks/useCheckMatrix';
import { useLlmOpsOverview } from '@/hooks/useLlmOps';
import { levelColor, levelLabel, levelSectionClasses, levelSectionStyle, useOperationLevels } from '@/hooks/useOperationLevels';
import { cellState } from '@/components/check-heatmap/heatmapModel';
import type { CheckMatrixGrid, ManagerCluster, ManagerLevel } from '@/types';
import { AiBadge, ConfigBadge, LevelIcon } from './badges';
import { ManagerAppDialog } from './ManagerAppDialog';
import { LEVEL_RANK, SERVICE_NAME, SHEET_TD, SHEET_TH, appHref, osHref, serviceHref, sortClusters } from './shared';

interface CellVal { level: ManagerLevel; text: string; title: string; to: string }
const COLS = 8;

const worse = (a: ManagerLevel, b: ManagerLevel) => (LEVEL_RANK[a] <= LEVEL_RANK[b] ? a : b);
const more = (names: string[]) => (names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0] ?? '');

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

/** 운영 점검 + 점검 매트릭스 — 둘 다 이 클러스터의 점검이라 한 칸에 모은다. */
function checkCell(c: ManagerCluster, grid: CheckMatrixGrid | undefined): CellVal {
  const names = c.checks.problems.map((p) => p.name);
  const lines = c.checks.problems.map((p) => (p.message ? `${p.name}: ${p.message}` : p.name));
  let level = c.checks.level;
  for (const item of grid?.items ?? []) {
    if (!item.enabled) continue;
    const st = cellState(item, grid?.cells[item.id]?.[c.id]);
    if (st === 'ok' || st === 'none' || st === 'hold') continue;
    level = worse(level, st === 'warn' ? 'warning' : 'critical');
    if (!names.includes(item.name)) { names.push(item.name); lines.push(item.name); }
  }
  return { level, text: more(names), title: lines.join('\n') || '점검 정상', to: `${CLUSTER_BASE}/${c.id}/checks` };
}

function StateCell({ v }: { v: CellVal | null }) {
  if (!v) return <span className="text-xs text-muted-foreground">—</span>;
  if (v.level === 'ok') return <span role="img" aria-label="정상" title={v.title} className="inline-block h-2 w-2 rounded-full bg-muted-foreground/30" />;
  return (
    <Link to={v.to} title={v.title}
      className={cn('flex min-w-0 items-center gap-1.5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        v.level === 'critical' ? 'text-status-critical' : v.level === 'warning' ? 'text-status-warning' : 'text-muted-foreground')}>
      <LevelIcon level={v.level} />
      <span className="truncate">{v.text || '확인 필요'}</span>
    </Link>
  );
}

interface Row { c: ManagerCluster; level: ManagerLevel; check: CellVal }

function ClusterRow({ row: { c, level, check }, ai }: { row: Row; ai?: { open: number; critical: number } }) {
  return (
    <tr className="hover:bg-secondary/40">
      <td className={SHEET_TD}><span className="flex"><LevelIcon level={level} /></span></td>
      <th scope="row" className={cn(SHEET_TD, 'text-left font-normal')}>
        <span className="flex min-w-0 items-center gap-1.5">
          <Link to={`${CLUSTER_BASE}/${c.id}/status`} className="truncate font-semibold text-primary hover:underline">{c.name}</Link>
          <ConfigBadge n={c.configIssues} />
          {ai && <AiBadge critical={ai.critical} open={ai.open} />}
        </span>
      </th>
      <td className={SHEET_TD}><StateCell v={k8sCell(c)} /></td>
      <td className={SHEET_TD}><StateCell v={c.hasKubeconfig ? osCell(c) : null} /></td>
      <td className={SHEET_TD}><StateCell v={c.hasKubeconfig ? appCell(c) : null} /></td>
      <td className={SHEET_TD}><StateCell v={check} /></td>
      <td className={cn(SHEET_TD, 'text-xs tabular-nums text-muted-foreground')}>{c.k8sVersion ?? '—'}</td>
      <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{c.nodeCount ?? '—'}</td>
    </tr>
  );
}

export function ManagerClusterSheet({ clusters }: { clusters: ManagerCluster[] }) {
  const { data: levels } = useOperationLevels();
  const { data: grid } = useCheckMatrixGrid();
  const ai = useLlmOpsOverview().data?.clusters;
  const { canOperate, withHint } = useCanOperate();
  const [openOk, setOpenOk] = useState<Record<string, boolean>>({});
  const [reg, setReg] = useState(false);

  const groups = useMemo(() => {
    const order = (levels ?? []).map((l) => l.value);
    const map = new Map<string, Row[]>();
    // 점검 매트릭스 문제는 c.level 에 들어 있지 않다 — 행 상태·접기는 점검 칸까지 합친 레벨로.
    for (const c of sortClusters(clusters)) {
      const check = checkCell(c, grid);
      const row = { c, check, level: worse(c.level, check.level) };
      map.set(c.operationLevel ?? '', [...(map.get(c.operationLevel ?? '') ?? []), row]);
    }
    const rank = (k: string) => (k === '' ? 999 : order.indexOf(k) === -1 ? 500 : order.indexOf(k));
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [clusters, levels, grid]);

  const rows = groups.flatMap(([, list]) => list);
  const count = (lv: ManagerLevel) => rows.filter((r) => r.level === lv).length;
  const summary = (['critical', 'warning', 'ok'] as const).filter((lv) => count(lv) > 0);
  const regLabel = '앱 서비스 등록';

  return (
    <MacCard title="클러스터" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{clusters.length}</span>}
      bodyPadding="p-0"
      actions={(
        <span className="flex items-center gap-3 text-xs">
          {summary.map((lv) => (
            <span key={lv} className="inline-flex items-center gap-1 tabular-nums text-muted-foreground">
              <LevelIcon level={lv} />{count(lv)}
            </span>
          ))}
          <button type="button" onClick={() => setReg(true)} disabled={!canOperate} title={withHint(regLabel)} aria-label={regLabel}
            className="grid h-6 w-6 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
      )}>
      {groups.length === 0 ? <EmptyState compact title="클러스터 없음" /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
            <colgroup>
              <col className="w-9" /><col className="w-[18%]" /><col /><col /><col /><col /><col className="w-24" /><col className="w-14" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={SHEET_TH}><span className="sr-only">상태</span></th>
                <th scope="col" className={SHEET_TH}>클러스터</th>
                <th scope="col" className={SHEET_TH}>K8S</th>
                <th scope="col" className={SHEET_TH}>노드 OS</th>
                <th scope="col" className={SHEET_TH}>앱</th>
                <th scope="col" className={SHEET_TH}>점검</th>
                <th scope="col" className={SHEET_TH}>버전</th>
                <th scope="col" className={cn(SHEET_TH, 'text-right')}>노드</th>
              </tr>
            </thead>
            {groups.map(([lv, list]) => {
              const key = lv || '-';
              const bad = list.filter((r) => r.level !== 'ok').sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
              const ok = list.filter((r) => r.level === 'ok');
              const open = openOk[key] ?? false;
              // 운영 레벨 색 — 관리자가 고른 색(클러스터 flyout 과 같은 chart-N 매핑·customHex).
              const sec = levelSectionClasses(lv ? levelColor(levels, lv) : 'muted');
              const custom = lv ? levelSectionStyle(levels, lv) : undefined;
              return (
                <tbody key={key}>
                  <tr>
                    <th scope="colgroup" colSpan={COLS} className={cn('border-b px-3 py-1 text-left text-xs font-semibold', sec.header)} style={custom?.header}>
                      <span className="inline-flex items-center gap-1.5">
                        <span className={cn('h-2 w-2 rounded-sm', sec.dot)} aria-hidden="true" />
                        {lv ? levelLabel(levels, lv).replace(/\s*\(.*\)\s*$/, '') : '운영 레벨 미지정'}
                        <span className="font-normal tabular-nums">{list.length}</span>
                      </span>
                    </th>
                  </tr>
                  {[...bad, ...(open ? ok : [])].map((r) => (
                    <ClusterRow key={r.c.id} row={r} ai={ai?.find((x) => x.clusterId === r.c.id)} />
                  ))}
                  {ok.length > 0 && (
                    <tr>
                      <td colSpan={COLS} className="border-b border-border p-0">
                        <button type="button" aria-expanded={open} onClick={() => setOpenOk((s) => ({ ...s, [key]: !open }))}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                          <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-90')} aria-hidden="true" />
                          <span>정상 {ok.length}개</span>
                          {!open && <span className="truncate">{ok.map((r) => r.c.name).join(' · ')}</span>}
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
