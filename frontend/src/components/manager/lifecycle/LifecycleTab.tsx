// DevOps Manager ▸ 라이프사이클 탭 — 클러스터 × Day 0(설계)·1(구축)·2(운영)·3(고도화) 시트.
// 행 = 클러스터(문제 먼저, 정상은 「정상 N개」로 접기), 열 = 단계. 사유·용어 설명은 hover.
// 점검 실행·체크리스트·단계 전환은 클러스터별 K8S 인스펙터(`/manager/clusters/:id/inspector?kind=dayN`)가 맡는다.
// 지금은 목업 — mockData.ts 의 가짜 데이터로 그린다.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScanSearch, Server } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { useClusters } from '@/hooks/useCluster';
import type { ManagerLevel } from '@/types';
import { LevelIcon } from '../badges';
import { OkFold } from '../ManagerClusterList';
import { BTN, LEVEL_RANK, SHEET_TD, SHEET_TH } from '../shared';
import { MOCK_CLUSTERS, STAGES, STAGE_META, gateOf, itemsOf, resultOf, type LifecycleCluster, type Stage } from './mockData';

const levelOf = (c: LifecycleCluster, stage: Stage = c.stage): ManagerLevel => {
  const g = gateOf(c, stage);
  return g.blockers.length ? 'critical' : g.warns.length ? 'warning' : 'ok';
};

/** 문제 항목 사유 — 칸 hover 로만 보인다. */
function reasonsOf(c: LifecycleCluster, stage: Stage): string {
  const g = gateOf(c, stage);
  const lines = [
    ...g.blockers.map((b) => `필수 미통과 — ${b.item.title}: ${resultOf(c, b.item.key).evidence}`),
    ...g.warns.map((w) => `경고 — ${w.item.title}: ${resultOf(c, w.item.key).evidence}`),
  ];
  return [`${STAGE_META[stage].label} ${STAGE_META[stage].name} ${g.pass}/${g.total}`, ...lines].join('\n');
}

function CountPill({ n, level, title }: { n: number; level: 'critical' | 'warning'; title: string }) {
  if (!n) return null;
  return (
    <span title={title} aria-label={title}
      className={cn('inline-grid h-[18px] min-w-[18px] place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums leading-none',
        level === 'critical' ? 'bg-status-critical text-primary-foreground' : 'bg-status-warning/15 text-status-warning')}>{n}</span>
  );
}

/** Day 칸 — 지난 단계 「완료」, 현재 단계 n/m(문제면 상태 아이콘), 다음 단계 「–」. */
function StageCell({ c, stage }: { c: LifecycleCluster; stage: Stage }) {
  const i = STAGES.indexOf(stage);
  const cur = STAGES.indexOf(c.stage);
  if (i > cur) return <span className="text-muted-foreground">–</span>;
  const g = gateOf(c, stage);
  const lv = levelOf(c, stage);
  const tip = reasonsOf(c, stage);
  if (i < cur && lv === 'ok') return <span className="text-muted-foreground" title={tip}>완료</span>;
  return (
    <span className="inline-flex items-center gap-1.5" title={tip} aria-label={tip}>
      {lv !== 'ok' && <LevelIcon level={lv} className="h-3.5 w-3.5" />}
      <span className={cn('tabular-nums', i === cur ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{g.pass}/{g.total}</span>
    </span>
  );
}

function ClusterSheet({ clusters, selected, onSelect }: { clusters: LifecycleCluster[]; selected: string; onSelect: (id: string) => void }) {
  const [showOk, setShowOk] = useState(false);
  const sorted = [...clusters].sort((a, b) => LEVEL_RANK[levelOf(a)] - LEVEL_RANK[levelOf(b)] || a.name.localeCompare(b.name));
  const okN = sorted.filter((c) => levelOf(c) === 'ok').length;
  const rows = showOk ? sorted : sorted.filter((c) => levelOf(c) !== 'ok');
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
            const g = gateOf(c);
            const meta = STAGE_META[c.stage];
            return (
              <tr key={c.id} onClick={() => onSelect(c.id)} aria-selected={selected === c.id}
                className={cn('cursor-pointer hover:bg-secondary/40', selected === c.id && 'bg-secondary/60')}>
                <td className={SHEET_TD}><LevelIcon level={levelOf(c)} /></td>
                <td className={SHEET_TD}>
                  <button type="button" onClick={(e) => { e.stopPropagation(); onSelect(c.id); }} title={`담당 ${c.owner} · 단계 시작 ${c.since}`}
                    className="font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.name}</button>
                </td>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{c.operationLevel}</td>
                <td className={cn(SHEET_TD, 'whitespace-nowrap')}>{meta.label} {meta.name}</td>
                {STAGES.map((s) => <td key={s} className={SHEET_TD}><StageCell c={c} stage={s} /></td>)}
                <td className={cn(SHEET_TD, 'text-right')}>
                  <span className="inline-flex items-center justify-end gap-1">
                    <CountPill n={g.blockers.length} level="critical" title={`필수 미통과 ${g.blockers.length}`} />
                    <CountPill n={g.warns.length} level="warning" title={`경고 ${g.warns.length}`} />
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

/** 선택 클러스터 — 행 = Day, 문제 항목은 이름만(근거는 hover). */
function StageSheet({ c, linkId }: { c: LifecycleCluster; linkId: string | null }) {
  const cur = STAGES.indexOf(c.stage);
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
          const g = gateOf(c, s);
          const meta = STAGE_META[s];
          const future = i > cur;
          const problems = itemsOf(s).filter((it) => ['fail', 'warn'].includes(resultOf(c, it.key).status));
          return (
            <tr key={s} className={cn('hover:bg-secondary/40', future && 'text-muted-foreground')}>
              <td className={SHEET_TD}>{future ? null : <LevelIcon level={levelOf(c, s)} />}</td>
              <td className={cn(SHEET_TD, 'whitespace-nowrap')}><span className="font-medium">{meta.label}</span> {meta.name}</td>
              <td className={cn(SHEET_TD, 'whitespace-nowrap')}>{i < cur ? '완료' : i === cur ? '현재' : '예정'}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{future ? '–' : `${g.pass}/${g.total}`}</td>
              <td className={SHEET_TD}>
                {!future && problems.length > 0 ? (
                  <span className="flex flex-wrap gap-x-3 gap-y-0.5">
                    {problems.map((p) => {
                      const r = resultOf(c, p.key);
                      return (
                        <span key={p.key} className="inline-flex items-center gap-1" title={r.evidence} aria-label={`${p.title} — ${r.evidence}`}>
                          <LevelIcon level={r.status === 'fail' ? 'critical' : 'warning'} className="h-3.5 w-3.5" />{p.title}
                        </span>
                      );
                    })}
                  </span>
                ) : <span className="text-muted-foreground">–</span>}
              </td>
              <td className={cn(SHEET_TD, 'w-px whitespace-nowrap text-right')}>
                {linkId && !future && (
                  <Link to={`/manager/clusters/${linkId}/inspector?kind=${s}`} className={BTN}
                    title={`${c.name} ${meta.label} 점검 — K8S 인스펙터`} aria-label={`${meta.label} K8S 인스펙터에서 열기`}>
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
  const [selectedId, setSelectedId] = useState(MOCK_CLUSTERS[1].id);
  const c = MOCK_CLUSTERS.find((x) => x.id === selectedId) ?? MOCK_CLUSTERS[0];
  // 목업 클러스터 → 실제 등록 클러스터(같은 순번)로 인스펙터 링크를 건다. 등록 클러스터가 없으면 링크 없음.
  const { data: real = [] } = useClusters();
  const idx = MOCK_CLUSTERS.indexOf(c);
  const linkId = real.length ? real[idx % real.length].id : null;
  const mockHint = '백엔드 연결 전 화면 검토용 목업입니다. 점검 실행·체크리스트·단계 전환은 클러스터별 K8S 인스펙터에서 합니다. 「점검」 링크는 등록된 클러스터 중 같은 순번으로 연결됩니다.';
  return (
    <div className="flex flex-col gap-4">
      <MacCard title="라이프사이클" bodyPadding="p-0"
        titleExtra={<span className="inline-flex items-center gap-1.5"><span className="rounded border border-dashed border-border px-1.5 text-xs text-muted-foreground">목업</span><InfoHint text={mockHint} label="목업 안내" /></span>}>
        <ClusterSheet clusters={MOCK_CLUSTERS} selected={c.id} onSelect={setSelectedId} />
      </MacCard>
      <MacCard title={c.name} bodyPadding="p-0"
        titleExtra={<InfoHint text={`${c.operationLevel} · 담당 ${c.owner} · 단계 시작 ${c.since}`} label={`${c.name} 정보`} />}>
        <StageSheet c={c} linkId={linkId} />
      </MacCard>
    </div>
  );
}
