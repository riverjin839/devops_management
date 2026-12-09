// DevOps Manager ▸ 라이프사이클 탭 — 여러 클러스터의 Day 0(설계)·1(구축)·2(운영)·3(고도화) 단계를 한 보드로 본다.
// 점검 실행·체크리스트·단계 전환은 클러스터별 K8S 인스펙터(`/manager/clusters/:id/inspector?kind=dayN`)가 맡고, 여기는 보드와 요약만.
// 지금은 목업 — mockData.ts 의 가짜 데이터로 그린다.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleDashed, Flag, ScanSearch, Server } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { EmptyState } from '@/components/common/EmptyState';
import { SegTabs } from '@/components/common';
import { useClusters } from '@/hooks/useCluster';
import { LevelIcon } from '../badges';
import { OkFold } from '../ManagerClusterList';
import { BTN, BTN_PRIMARY } from '../shared';
import type { ManagerLevel } from '@/types';
import { MOCK_CLUSTERS, STAGES, STAGE_META, gateOf, resultOf, itemsOf, type LifecycleCluster } from './mockData';

function Progress({ pass, total, blocked }: { pass: number; total: number; blocked: boolean }) {
  const pct = total ? Math.round((pass / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
        aria-label={`체크리스트 ${pass}/${total}`}>
        <div className={cn('h-full rounded-full', blocked ? 'bg-status-critical' : 'bg-muted-foreground/60')} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{pass}/{total}</span>
    </div>
  );
}

function Board({ clusters, selected, onSelect }: { clusters: LifecycleCluster[]; selected: string; onSelect: (id: string) => void }) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {STAGES.map((s) => {
        const meta = STAGE_META[s];
        const list = clusters.filter((c) => c.stage === s);
        return (
          <MacCard key={s} title={`${meta.label} · ${meta.name}`} bodyPadding="p-0"
            titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{list.length}</span>}
            actions={<InfoHint text={meta.hint} label={`${meta.label} 설명`} side="bottom" />}>
            {list.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">이 단계의 클러스터 없음</div>
            ) : (
              <ul className="divide-y divide-border">
                {list.map((c) => {
                  const g = gateOf(c);
                  const blocked = g.blockers.length > 0;
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => onSelect(c.id)} aria-pressed={selected === c.id}
                        className={cn('flex w-full flex-col gap-1.5 px-4 py-2.5 text-left hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                          selected === c.id && 'bg-primary/10')}>
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">{c.name}</span>
                          <span className="shrink-0 rounded-md border border-border px-1 text-xs text-muted-foreground">{c.operationLevel}</span>
                          <span className="ml-auto flex shrink-0 items-center gap-1 text-xs">
                            {blocked && <span className="font-semibold text-status-critical">차단 {g.blockers.length}</span>}
                            {g.warns.length > 0 && <span className="text-status-warning">경고 {g.warns.length}</span>}
                          </span>
                        </span>
                        <Progress pass={g.pass} total={g.total} blocked={blocked} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </MacCard>
        );
      })}
    </div>
  );
}

/** 비교 목업 — Manager 목록 패턴: 문제 먼저 · 정상은 「정상 N개」로 접기 · 상태 아이콘 → 이름 → 숫자 배지 · 빈 칸은 EmptyState. */
const levelOf = (c: LifecycleCluster): ManagerLevel => {
  const g = gateOf(c);
  return g.blockers.length ? 'critical' : g.warns.length ? 'warning' : 'ok';
};
const RANK: Record<ManagerLevel, number> = { critical: 0, unknown: 1, warning: 2, ok: 3 };

function CountPill({ n, level, title }: { n: number; level: 'critical' | 'warning'; title: string }) {
  if (!n) return null;
  return (
    <span title={title} aria-label={title}
      className={cn('inline-grid h-[18px] min-w-[18px] place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums leading-none',
        level === 'critical' ? 'bg-status-critical text-primary-foreground' : 'bg-status-warning/15 text-status-warning')}>{n}</span>
  );
}

function ManagerBoard({ clusters, selected, onSelect }: { clusters: LifecycleCluster[]; selected: string; onSelect: (id: string) => void }) {
  const [openOk, setOpenOk] = useState<Record<string, boolean>>({});
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {STAGES.map((s) => {
        const meta = STAGE_META[s];
        const list = clusters.filter((c) => c.stage === s).sort((a, b) => RANK[levelOf(a)] - RANK[levelOf(b)] || a.name.localeCompare(b.name));
        const okN = list.filter((c) => levelOf(c) === 'ok').length;
        const shown = openOk[s] ? list : list.filter((c) => levelOf(c) !== 'ok');
        const worst = list.length ? levelOf(list[0]) : 'ok';
        return (
          <MacCard key={s} title={`${meta.label} · ${meta.name}`} bodyPadding="p-0"
            titleExtra={<span className="inline-flex items-center gap-1.5">{list.length > 0 && <LevelIcon level={worst} className="h-3.5 w-3.5" />}<span className="text-xs tabular-nums text-muted-foreground">{list.length}</span></span>}
            actions={<InfoHint text={meta.hint} label={`${meta.label} 설명`} side="bottom" />}>
            {list.length === 0 ? (
              <EmptyState compact title="이 단계의 클러스터 없음" />
            ) : (
              <div className="divide-y divide-border">
                {shown.map((c) => {
                  const g = gateOf(c);
                  return (
                    <button key={c.id} type="button" onClick={() => onSelect(c.id)} aria-pressed={selected === c.id}
                      className={cn('grid w-full grid-cols-[18px_minmax(0,1fr)_auto_auto] items-center gap-2 py-1.5 pl-1.5 pr-2 text-left text-sm hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                        selected === c.id && 'bg-secondary/60')}>
                      <LevelIcon level={levelOf(c)} />
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-semibold text-primary">{c.name}</span>
                        <span className="shrink-0 rounded border border-border px-1 text-xs text-muted-foreground">{c.operationLevel}</span>
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground" title={`체크리스트 통과 ${g.pass}/${g.total}`}>{g.pass}/{g.total}</span>
                      <span className="flex items-center justify-end gap-1">
                        <CountPill n={g.blockers.length} level="critical" title={`필수 미통과 ${g.blockers.length}`} />
                        <CountPill n={g.warns.length} level="warning" title={`경고 ${g.warns.length}`} />
                      </span>
                    </button>
                  );
                })}
                {okN > 0 && !openOk[s] && (
                  <OkFold n={okN} label="클러스터" icon={Server} showLabel={false} onOpen={() => setOpenOk((p) => ({ ...p, [s]: true }))} />
                )}
              </div>
            )}
          </MacCard>
        );
      })}
    </div>
  );
}

function StageSummary({ c, linkId, manager }: { c: LifecycleCluster; linkId: string | null; manager: boolean }) {
  const cur = STAGES.indexOf(c.stage);
  return (
    <ul className="divide-y divide-border">
      {STAGES.map((s, i) => {
        const g = gateOf(c, s);
        const meta = STAGE_META[s];
        const blocked = g.blockers.length > 0;
        const future = i > cur;
        const problems = itemsOf(s).filter((it) => ['fail', 'warn'].includes(resultOf(c, it.key).status));
        const href = linkId ? `/manager/clusters/${linkId}/inspector?kind=${s}` : null;
        return (
          <li key={s} className={cn('grid grid-cols-[112px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5', future && 'text-muted-foreground')}>
            <span className="flex items-center gap-1.5 whitespace-nowrap text-sm">
              <span className="font-semibold">{meta.label}</span>{meta.name}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs">
                {i === cur && <span className="inline-flex items-center gap-0.5 text-primary"><CircleDashed className="h-3 w-3" aria-hidden="true" />현재 단계</span>}
                {i < cur && <span className="text-muted-foreground">완료</span>}
                {future && <span>예정</span>}
                {!future && blocked && <span className="font-semibold text-status-critical">필수 미통과 {g.blockers.length}</span>}
                {!future && g.warns.length > 0 && <span className="text-status-warning">경고 {g.warns.length}</span>}
              </div>
              {!future && problems.length > 0 && (
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                  {problems.map((p) => (
                    <span key={p.key} className="inline-flex items-center gap-1">
                      <LevelIcon level={resultOf(c, p.key).status === 'fail' ? 'critical' : 'warning'} className="h-3 w-3" />{p.title}
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-1 max-w-xs"><Progress pass={g.pass} total={g.total} blocked={!future && blocked} /></div>
            </div>
            {href ? (
              <Link to={href} title={`${c.name} ${meta.label} 점검 — K8S 인스펙터에서 열기`} aria-label={`${meta.label} K8S 인스펙터에서 열기`}
                className={manager ? BTN : 'inline-flex h-7 items-center gap-1 rounded-xl border border-border bg-card px-2 text-xs text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'}>
                <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />인스펙터
              </Link>
            ) : <span />}
          </li>
        );
      })}
    </ul>
  );
}

export function LifecycleTab() {
  const [selectedId, setSelectedId] = useState(MOCK_CLUSTERS[1].id);
  const [look, setLook] = useState<'current' | 'manager'>('manager');
  const manager = look === 'manager';
  const c = MOCK_CLUSTERS.find((x) => x.id === selectedId) ?? MOCK_CLUSTERS[0];
  // 목업 클러스터 → 실제 등록 클러스터(같은 순번)로 인스펙터 링크를 건다. 등록 클러스터가 없으면 링크 없음.
  const { data: real = [] } = useClusters();
  const idx = MOCK_CLUSTERS.indexOf(c);
  const linkId = real.length ? real[idx % real.length].id : null;
  const meta = STAGE_META[c.stage];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="rounded-md border border-dashed border-border px-1.5 py-0.5">목업 데이터</span>
        <SegTabs label="디자인 비교" value={look} onChange={setLook} options={[['current', '현재'], ['manager', 'Manager 패턴']] as const} />
        <InfoHint text={'백엔드 연결 전 화면 검토용 목업입니다. 점검 실행·체크리스트·단계 전환은 클러스터별 K8S 인스펙터에서 하고, 이 탭은 여러 클러스터의 단계 보드와 요약만 보여 줍니다.\n「인스펙터」 링크는 목업이라 등록된 클러스터 중 같은 순번으로 연결됩니다.'} label="목업 안내" />
      </div>

      {manager
        ? <ManagerBoard clusters={MOCK_CLUSTERS} selected={c.id} onSelect={setSelectedId} />
        : <Board clusters={MOCK_CLUSTERS} selected={c.id} onSelect={setSelectedId} />}

      <MacCard title={c.name} icon={Flag} bodyPadding="p-0"
        titleExtra={<span className="rounded-md bg-primary/10 px-1.5 text-xs font-semibold text-primary">{meta.label} {meta.name}</span>}
        description={`${c.operationLevel} · 담당 ${c.owner} · 단계 시작 ${c.since}`}
        actions={linkId ? (
          <Link to={`/manager/clusters/${linkId}/inspector?kind=${c.stage}`}
            className={BTN_PRIMARY}>
            <ScanSearch className="h-4 w-4" aria-hidden="true" />{meta.label} 점검 열기
          </Link>
        ) : <span className="text-xs text-muted-foreground">등록된 클러스터 없음</span>}>
        <StageSummary c={c} linkId={linkId} manager={manager} />
      </MacCard>
    </div>
  );
}
