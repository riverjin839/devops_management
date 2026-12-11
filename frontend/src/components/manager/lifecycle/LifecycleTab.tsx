// DevOps Manager ▸ 라이프사이클 탭 — 클러스터 × Day 0(설계)·1(구축)·2(운영)·3(고도화) 시트(`GET /lifecycle/overview`).
// 행 = 클러스터(문제 먼저, 정상은 「정상 N개」로 접기), 열 = 단계. 사유·용어 설명은 hover.
// 판정은 저장된 최신 결과만 읽는다 — 점검 실행·수동 확인·단계 전환은 클러스터별 K8S 인스펙터
// (`/manager/clusters/:id/inspector?kind=dayN`)가 맡는다.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScanSearch, Server } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { EmptyState } from '@/components/common/EmptyState';
import { useLifecycleOverview } from '@/hooks/useLifecycle';
import type { LifecycleCheck, LifecycleOverviewCluster, LifecycleStage, ManagerLevel } from '@/types';
import { LevelIcon } from '../badges';
import { OkFold } from '../ManagerClusterList';
import { BTN, LEVEL_RANK, SHEET_TD, SHEET_TH } from '../shared';
import { STAGES, STAGE_META, stageLabel } from './meta';

type Cell = LifecycleOverviewCluster['stages'][LifecycleStage];

const cellLevel = (g: Cell): ManagerLevel => (g.blockers ? 'critical' : g.warns ? 'warning' : 'ok');
const levelOf = (c: LifecycleOverviewCluster): ManagerLevel => cellLevel(c.stages[c.stage]);
const passOf = (g: Cell) => (g.counts.pass ?? 0) + (g.counts.na ?? 0);

function CountPill({ n, level, title }: { n: number; level: 'critical' | 'warning'; title: string }) {
  if (!n) return null;
  return (
    <span title={title} aria-label={title}
      className={cn('inline-grid h-[18px] min-w-[18px] place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums leading-none',
        level === 'critical' ? 'bg-status-critical text-primary-foreground' : 'bg-status-warning/15 text-status-warning')}>{n}</span>
  );
}

function cellTip(stage: LifecycleStage, g: Cell): string {
  const parts = [`${stageLabel(stage)} ${passOf(g)}/${g.total}`];
  if (g.counts.fail) parts.push(`실패 ${g.counts.fail}`);
  if (g.counts.warn) parts.push(`경고 ${g.counts.warn}`);
  if (g.counts.pending) parts.push(`대기 ${g.counts.pending}`);
  if (g.blockers) parts.push(`필수 미통과 ${g.blockers}`);
  return parts.join(' · ');
}

/** Day 칸 — 지난 단계 「완료」, 현재 단계 n/m(문제면 상태 아이콘), 다음 단계 「–」. */
function StageCell({ c, stage }: { c: LifecycleOverviewCluster; stage: LifecycleStage }) {
  const i = STAGES.indexOf(stage);
  const cur = STAGES.indexOf(c.stage);
  if (i > cur) return <span className="text-muted-foreground">–</span>;
  const g = c.stages[stage];
  const lv = cellLevel(g);
  const tip = cellTip(stage, g);
  if (i < cur && lv === 'ok') return <span className="text-muted-foreground" title={tip}>완료</span>;
  return (
    <span className="inline-flex items-center gap-1.5" title={tip} aria-label={tip}>
      {lv !== 'ok' && <LevelIcon level={lv} className="h-3.5 w-3.5" />}
      <span className={cn('tabular-nums', i === cur ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{passOf(g)}/{g.total}</span>
    </span>
  );
}

function ClusterSheet({ clusters, selected, onSelect }: {
  clusters: LifecycleOverviewCluster[]; selected: string; onSelect: (id: string) => void;
}) {
  const [showOk, setShowOk] = useState(false);
  const sorted = [...clusters].sort((a, b) => LEVEL_RANK[levelOf(a)] - LEVEL_RANK[levelOf(b)] || a.name.localeCompare(b.name));
  const okN = sorted.filter((c) => levelOf(c) === 'ok').length;
  const rows = showOk ? sorted : sorted.filter((c) => levelOf(c) !== 'ok' || c.id === selected);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className={cn(SHEET_TH, 'w-8')} aria-label="상태" />
            <th className={SHEET_TH}>클러스터</th>
            <th className={SHEET_TH}>운영 레벨</th>
            <th className={SHEET_TH}>단계</th>
            {STAGES.map((s) => (
              <th key={s} className={SHEET_TH}>
                <span className="inline-flex items-center gap-1">{STAGE_META[s].label}<InfoHint text={`${STAGE_META[s].name} — ${STAGE_META[s].hint}`} label={STAGE_META[s].label} /></span>
              </th>
            ))}
            <th className={cn(SHEET_TH, 'text-right')}>문제</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const g = c.stages[c.stage];
            const who = [c.owner ? `담당 ${c.owner}` : '담당 미지정', c.since ? `단계 시작 ${c.since.slice(0, 10)}` : null].filter(Boolean).join(' · ');
            return (
              <tr key={c.id} onClick={() => onSelect(c.id)} aria-selected={selected === c.id}
                className={cn('cursor-pointer hover:bg-secondary/40', selected === c.id && 'bg-secondary/60')}>
                <td className={SHEET_TD}><LevelIcon level={levelOf(c)} /></td>
                <td className={SHEET_TD}>
                  <button type="button" onClick={(e) => { e.stopPropagation(); onSelect(c.id); }} title={who}
                    className="font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.name}</button>
                </td>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{c.operationLevel || '–'}</td>
                <td className={cn(SHEET_TD, 'whitespace-nowrap')}
                  title={c.stageSet ? undefined : '단계를 지정하지 않음 — 운영 중(Day 2)으로 봅니다. 관리자가 K8S 인스펙터에서 지정합니다.'}>
                  {stageLabel(c.stage)}{!c.stageSet && <span className="ml-1 text-xs text-muted-foreground">미지정</span>}
                </td>
                {STAGES.map((s) => <td key={s} className={SHEET_TD}><StageCell c={c} stage={s} /></td>)}
                <td className={cn(SHEET_TD, 'text-right')}>
                  <span className="inline-flex items-center justify-end gap-1">
                    <CountPill n={g.blockers} level="critical" title={`필수 미통과 ${g.blockers}`} />
                    <CountPill n={g.warns} level="warning" title={`경고 ${g.warns}`} />
                  </span>
                </td>
              </tr>
            );
          })}
          {okN > 0 && !showOk && (
            <tr><td colSpan={5 + STAGES.length} className="border-b border-border px-1.5">
              <OkFold n={okN} label="클러스터" icon={Server} showLabel={false} onOpen={() => setShowOk(true)} />
            </td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** 선택 클러스터 — 행 = Day, 현재 단계 문제 항목은 이름만(상태는 아이콘). */
function StageSheet({ c, checks }: { c: LifecycleOverviewCluster; checks: LifecycleCheck[] }) {
  const cur = STAGES.indexOf(c.stage);
  const titleOf = (key: string) => checks.find((x) => x.key === key)?.title ?? key;
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr>
          <th className={cn(SHEET_TH, 'w-8')} aria-label="상태" />
          <th className={SHEET_TH}>단계</th>
          <th className={SHEET_TH}>진행</th>
          <th className={cn(SHEET_TH, 'text-right')}>통과</th>
          <th className={SHEET_TH}>문제 항목</th>
          <th className={SHEET_TH} aria-label="이동" />
        </tr>
      </thead>
      <tbody>
        {STAGES.map((s, i) => {
          const g = c.stages[s];
          const future = i > cur;
          const problems = i === cur ? c.problems : [];
          return (
            <tr key={s} className={cn('hover:bg-secondary/40', future && 'text-muted-foreground')}>
              <td className={SHEET_TD}>{future ? null : <LevelIcon level={cellLevel(g)} />}</td>
              <td className={cn(SHEET_TD, 'whitespace-nowrap')}><span className="font-medium">{STAGE_META[s].label}</span> {STAGE_META[s].name}</td>
              <td className={cn(SHEET_TD, 'whitespace-nowrap')}>{i < cur ? '완료' : i === cur ? '현재' : '예정'}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums')} title={cellTip(s, g)}>{future ? '–' : `${passOf(g)}/${g.total}`}</td>
              <td className={SHEET_TD}>
                {problems.length > 0 ? (
                  <span className="flex flex-wrap gap-x-3 gap-y-0.5">
                    {problems.map((p) => (
                      <span key={p.key} className="inline-flex items-center gap-1" title={`${p.status === 'pending' ? '대기' : p.status === 'fail' ? '실패' : '경고'} — ${titleOf(p.key)}`}>
                        <LevelIcon level={p.status === 'fail' ? 'critical' : p.status === 'warn' ? 'warning' : 'unknown'} className="h-3.5 w-3.5" />{p.title}
                      </span>
                    ))}
                  </span>
                ) : <span className="text-muted-foreground">–</span>}
              </td>
              <td className={cn(SHEET_TD, 'w-px whitespace-nowrap text-right')}>
                {!future && (
                  <Link to={`/manager/clusters/${c.id}/inspector?kind=${s}`} className={BTN}
                    title={`${c.name} ${STAGE_META[s].label} 점검 — K8S 인스펙터`} aria-label={`${STAGE_META[s].label} K8S 인스펙터에서 열기`}>
                    <ScanSearch className="h-4 w-4" aria-hidden="true" />점검
                  </Link>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function LifecycleTab() {
  const { data, isLoading, isError } = useLifecycleOverview();
  const clusters = data?.clusters ?? [];
  const [selectedId, setSelectedId] = useState('');
  const sorted = [...clusters].sort((a, b) => LEVEL_RANK[levelOf(a)] - LEVEL_RANK[levelOf(b)] || a.name.localeCompare(b.name));
  const c = clusters.find((x) => x.id === selectedId) ?? sorted[0];

  if (isLoading) return <MacCard title="라이프사이클"><p className="text-sm text-muted-foreground">불러오는 중…</p></MacCard>;
  if (isError) return <MacCard title="라이프사이클"><p className="text-sm text-status-critical">라이프사이클 개요를 불러오지 못했습니다.</p></MacCard>;
  if (!c) return <MacCard title="라이프사이클"><EmptyState title="등록된 클러스터 없음" /></MacCard>;
  const hint = '저장된 최신 판정 기준입니다. 점검 실행·수동 확인·단계 전환은 클러스터별 K8S 인스펙터에서 합니다. 단계를 지정하지 않은 클러스터는 운영 중(Day 2)으로 봅니다.';
  return (
    <div className="flex flex-col gap-4">
      <MacCard title="라이프사이클" bodyPadding="p-0" titleExtra={<InfoHint text={hint} label="라이프사이클 안내" />}>
        <ClusterSheet clusters={clusters} selected={c.id} onSelect={setSelectedId} />
      </MacCard>
      <MacCard title={c.name} bodyPadding="p-0"
        titleExtra={<InfoHint label={`${c.name} 정보`}
          text={[c.operationLevel || '운영 레벨 없음', c.owner ? `담당 ${c.owner}` : '담당 미지정',
            c.since ? `단계 시작 ${c.since.slice(0, 10)}` : '단계 미지정', c.lastRunAt ? `마지막 점검 ${c.lastRunAt.slice(0, 16).replace('T', ' ')}` : '점검 기록 없음'].join(' · ')} />}>
        <StageSheet c={c} checks={data?.checks ?? []} />
      </MacCard>
    </div>
  );
}
