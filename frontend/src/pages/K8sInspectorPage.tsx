// K8S 인스펙터(목업) — 노드 인스펙터를 클러스터 생명주기로 넓힌 화면. K8s 클러스터 허브 ▸ 점검 ▸ K8S 인스펙터
// (`/k8s/:clusterId/inspector`). 점검 종류 = Day 0 설계 · Day 1 구축 · Day 2 운영 · Day 3 고도화, 각 Day 안에
// 대상 그룹 클러스터(PEP DB 사실) · 노드(지금의 노드 인스펙터 사실 — 세부 모드 설계 일치/노드 추가 전/정기/업그레이드 전/튜닝).
// 배치(DESIGN_SYSTEM §12.6.1): 좌 실행 조건(≤320px, 하단 고정 실행 바) / 우 상단 실행 로그(중심) / 우 하단 결과.
// 지금은 목업 — components/k8s-inspector/mockData.ts 의 가짜 결과로 그리고 실행·전환은 화면 안에서만 흉내 낸다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Boxes, CircleDashed, ExternalLink, Play, ScanSearch, Server, UserCheck } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useLogPref } from '@/hooks/useLogPref';
import { useRunLog } from '@/hooks/useRunLog';
import { cn } from '@/lib/utils';
import { ClusterSidebar, InfoHint, PageShell, RunLogPanel, SegTabs } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { LevelIcon } from '@/components/manager/badges';
import type { ManagerLevel } from '@/types';
import {
  MOCK_CURRENT_STAGE, MOCK_HISTORY, MOCK_NODES, NODE_MODE_HINT, NODE_MODE_LABEL, STAGES, STAGE_META, STAGE_NODE_MODES,
  checksOf, gateOfStage, resultOf, type CheckStatus, type InspectCheck, type InspectResult, type NodeMode, type Stage,
} from '@/components/k8s-inspector/mockData';

const STATUS_LEVEL: Record<CheckStatus, ManagerLevel> = { pass: 'ok', na: 'ok', warn: 'warning', fail: 'critical', pending: 'unknown' };
const STATUS_LABEL: Record<CheckStatus, string> = { pass: '통과', na: '해당 없음', warn: '경고', fail: '실패', pending: '미평가' };
const TABS = ['results', 'history'] as const;
type Tab = (typeof TABS)[number];
const PRIMARY = 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const SECONDARY = 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function StageButton({ stage, current, future, selected, onSelect }: { stage: Stage; current: boolean; future: boolean; selected: boolean; onSelect: () => void }) {
  const meta = STAGE_META[stage];
  const g = gateOfStage(stage);
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onSelect}
      className={cn('flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'border-primary/40 bg-primary/10' : 'border-border hover:bg-secondary')}>
      <span className="w-12 shrink-0 font-semibold text-foreground">{meta.label}</span>
      <span className="min-w-0 flex-1 truncate text-foreground">{meta.name}</span>
      {current && <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-primary"><CircleDashed className="h-3 w-3" aria-hidden="true" />현재</span>}
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{g.pass}/{g.total}</span>
      {!future && g.blockers.length > 0 && <span className="shrink-0 text-xs font-semibold text-status-critical" title={`필수 항목 ${g.blockers.length}건 미통과`}>{g.blockers.length}</span>}
    </button>
  );
}

function ResultRow({ check, r, clusterId, canOperate, withHint, onConfirm }: {
  check: InspectCheck; r: InspectResult; clusterId: string; canOperate: boolean; withHint: (s: string) => string; onConfirm: () => void;
}) {
  const href = check.to?.replace('{cid}', clusterId);
  const label = `${check.title} 확인 표시`;
  return (
    <li className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-2 px-4 py-2 hover:bg-secondary/40">
      <LevelIcon level={STATUS_LEVEL[r.status]} className="mt-0.5" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-foreground">{check.title}</span>
          {check.required && <span className="rounded-md bg-secondary px-1 text-xs text-muted-foreground">필수</span>}
          {check.manual && <span className="rounded-md border border-border px-1 text-xs text-muted-foreground">수동</span>}
          {check.manual && !href && <span className="rounded-md border border-dashed border-border px-1 text-xs text-muted-foreground">기능 준비 중</span>}
          <InfoHint text={`${check.hint}\n사실: ${check.fact}`} label={`${check.title} 설명`} />
        </div>
        <div className={cn('truncate text-xs', r.status === 'fail' ? 'text-status-critical' : r.status === 'warn' ? 'text-status-warning' : 'text-muted-foreground')} title={r.evidence}>
          <span className="sr-only">{STATUS_LABEL[r.status]} — </span>{r.evidence}
          {r.confirmedBy && <span className="ml-1.5 text-muted-foreground">· 확인 {r.confirmedBy}</span>}
        </div>
        {r.nodes && r.nodes.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-1" aria-label={`${check.title} 위반 노드`}>
            {r.nodes.map((n) => (
              <li key={n.name} title={n.value}
                className={cn('rounded-md border px-1.5 text-xs', r.status === 'fail' ? 'border-status-critical/30 text-status-critical' : 'border-status-warning/30 text-status-warning')}>
                {n.name} <span className="text-muted-foreground">{n.value}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-1">
        {check.manual && r.status !== 'pass' && (
          <button type="button" disabled={!canOperate} title={withHint(label)} aria-label={label} onClick={onConfirm}
            className="inline-flex h-7 items-center gap-1 rounded-xl border border-border bg-card px-2 text-xs text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />확인
          </button>
        )}
        {href && (
          <Link to={href} title={`${check.title} — 해당 화면으로 이동`} aria-label={`${check.title} 화면으로 이동`}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </li>
  );
}

function GroupHead({ icon: Icon, label, extra, hint }: { icon: typeof Server; label: string; extra: string; hint?: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-border bg-muted/20 px-4 py-1.5 text-xs text-muted-foreground">
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="font-semibold text-foreground">{label}</span>
      <span className="tabular-nums">{extra}</span>
      {hint && <InfoHint text={hint} label={`${label} 설명`} />}
    </div>
  );
}

export function K8sInspectorPage() {
  const { data: clusters = [] } = useClusters();
  const hub = useK8sHub();
  const [selected, setSelected] = useState('');
  const clusterId = hub ? hub.clusterId : (selected || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '목업 클러스터';
  const [params, setParams] = useUrlParams({ stage: '', tab: 'results' });
  const stage: Stage = pickParam(params.stage, STAGES, MOCK_CURRENT_STAGE);
  const tab: Tab = pickParam(params.tab, TABS, 'results');
  const meta = STAGE_META[stage];
  const modes = STAGE_NODE_MODES[stage];
  const [modeByStage, setModeByStage] = useState<Partial<Record<Stage, NodeMode>>>({});
  const nodeMode = modeByStage[stage] ?? modes[0];
  const [targets, setTargets] = useState({ cluster: true, node: true });
  const [confirmed, setConfirmed] = useState<Record<string, true>>({});
  const [ack, setAck] = useState(false);
  const [currentStage, setCurrentStage] = useState<Stage>(MOCK_CURRENT_STAGE);
  const [showLog, setShowLog] = useLogPref('k8s-inspector');
  const run = useRunLog();
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const result = (c: InspectCheck): InspectResult =>
    (confirmed[c.key] ? { status: 'pass', evidence: '담당자 확인 (목업)', confirmedBy: '나' } : resultOf(c.key));
  const clusterChecks = checksOf(stage, 'cluster');
  const nodeChecks = checksOf(stage, 'node', nodeMode);
  const gate = useMemo(() => {
    const all = checksOf(stage).map((c) => ({ c, r: confirmed[c.key] ? { status: 'pass' as const } : resultOf(c.key) }));
    return {
      blockers: all.filter((x) => x.c.required && (x.r.status === 'fail' || x.r.status === 'pending')),
      warns: all.filter((x) => x.r.status === 'warn'),
    };
  }, [stage, confirmed]);
  const nextIdx = STAGES.indexOf(stage) + 1;
  const next = stage === currentStage ? STAGES[nextIdx] : undefined;
  const advanceLabel = next ? `${STAGE_META[next].label} ${STAGE_META[next].name} 단계로 전환` : '';
  const blocked = gate.blockers.length > 0;
  const needAck = gate.warns.length > 0 && !ack;
  const selectedCount = (targets.cluster ? clusterChecks.length : 0) + (targets.node ? nodeChecks.length : 0);

  const execute = async () => {
    const scope = [targets.cluster && '클러스터', targets.node && `노드(${NODE_MODE_LABEL[nodeMode]})`].filter(Boolean).join(' · ');
    const h = run.begin(`${clusterName} ${meta.label} 점검`, `실행 요청 — ${meta.label} ${meta.name} · ${scope} · 검사 ${selectedCount}개`);
    const step = async (name: string, label: string, body: () => Promise<void>) => {
      h.setStep(name, label, 'running');
      await body();
      h.setStep(name, label, 'done');
    };
    await step('target', '대상 확인', async () => {
      await sleep(250);
      if (targets.node) h.log('info', `노드 ${MOCK_NODES.length}대 (유지보수 0대 제외) — control-plane 3 · gpu 6`);
    });
    if (!alive.current) { h.end(); return; }
    await step('facts', '사실 읽기', async () => {
      if (targets.cluster) {
        for (const c of clusterChecks) {
          await sleep(140);
          h.log('info', `[${c.fact}] ${c.title}`);
        }
      }
      if (targets.node) {
        h.log('cmd', 'k8s-api GET /api/v1/nodes?resourceVersion=0');
        await sleep(200);
        for (const c of nodeChecks.filter((x) => x.cmd)) {
          h.log('cmd', `ssh ${MOCK_NODES.length}대 — ${c.cmd}`);
          await sleep(160);
        }
        h.log('info', `노드 사실 ${MOCK_NODES.length}/${MOCK_NODES.length}대 수집`);
      }
    });
    if (!alive.current) { h.end(); return; }
    await step('judge', '판정', async () => {
      for (const c of [...(targets.cluster ? clusterChecks : []), ...(targets.node ? nodeChecks : [])]) {
        await sleep(120);
        const r = result(c);
        h.log(r.status === 'fail' ? 'error' : r.status === 'pass' ? 'info' : 'warn', `${STATUS_LABEL[r.status]} — ${c.title}: ${r.evidence}`);
      }
    });
    h.log(blocked ? 'error' : 'info', `완료 — 필수 미통과 ${gate.blockers.length} · 경고 ${gate.warns.length} (목업 — 저장되지 않음)`);
    h.setStep('result', '결과', blocked ? 'failed' : 'done');
    h.end();
  };

  const advance = () => {
    if (!next) return;
    const h = run.begin(`${clusterName} 단계 전환`, `${meta.label} → ${STAGE_META[next].label}`);
    if (gate.warns.length) h.log('warn', `경고 ${gate.warns.length}건 확인 후 진행: ${gate.warns.map((w) => w.c.title).join(', ')}`);
    h.log('info', `${STAGE_META[next].label} ${STAGE_META[next].name} 단계로 전환했습니다. (목업 — 저장되지 않음)`);
    h.end();
    setCurrentStage(next);
    setParams({ stage: next });
    setAck(false);
  };

  const toggle = (k: 'cluster' | 'node') => setTargets((t) => ({ ...t, [k]: !t[k] }));

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setSelected(id ?? '')} iconOnly />
        <div className="min-w-0 flex-1">
          <PageHeader className="mb-3" icon={ScanSearch} title="K8S 인스펙터"
            titleExtra={(
              <span className="inline-flex items-center gap-2">
                <span className="rounded-md border border-dashed border-border px-1.5 py-0.5 text-xs text-muted-foreground">목업 데이터</span>
                <InfoHint text={'노드 인스펙터를 클러스터 생명주기로 넓힌 화면의 목업입니다.\n점검 종류 = Day 0 설계 · Day 1 구축 · Day 2 운영 · Day 3 고도화. 각 Day 안에 클러스터 검사(PEP 데이터)와 노드 검사(지금의 노드 인스펙터 — 설계 일치·노드 추가 전·정기·업그레이드 전·튜닝)가 들어갑니다.\n결과는 가짜 데이터이고, 실행·전환·확인은 이 화면 안에서만 바뀝니다.'} />
              </span>
            )} />

          <div className="grid grid-cols-1 gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[620px] lg:grid-cols-[320px_minmax(0,1fr)]">
            {/* 좌: 실행 조건 */}
            <MacCard title="실행 조건" rootClassName="flex min-w-0 flex-col lg:min-h-0" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
                <div>
                  <p className="mb-1 flex items-center gap-1 text-sm text-muted-foreground">
                    점검 종류 <InfoHint text="클러스터 생명주기 단계. 「현재」 단계의 검사가 다음 단계로 넘어가는 관문이 됩니다." />
                  </p>
                  <div role="radiogroup" aria-label="점검 종류" className="flex flex-col gap-1.5">
                    {STAGES.map((s) => (
                      <StageButton key={s} stage={s} current={s === currentStage} future={STAGES.indexOf(s) > STAGES.indexOf(currentStage)} selected={s === stage}
                        onSelect={() => { setParams({ stage: s }); setAck(false); }} />
                    ))}
                  </div>
                </div>

                <fieldset className="space-y-1.5">
                  <legend className="mb-1 text-sm text-muted-foreground">대상</legend>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={targets.cluster} onChange={() => toggle('cluster')} className="h-4 w-4 rounded accent-primary" />
                    <Boxes className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />클러스터
                    <span className="ml-auto text-xs tabular-nums text-muted-foreground">검사 {clusterChecks.length}</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={targets.node} onChange={() => toggle('node')} className="h-4 w-4 rounded accent-primary" />
                    <Server className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />노드 {MOCK_NODES.length}대
                    <span className="ml-auto text-xs tabular-nums text-muted-foreground">검사 {nodeChecks.length}</span>
                  </label>
                  {targets.node && (
                    <div className="pl-6 pt-1">
                      {modes.length > 1 ? (
                        <SegTabs label="노드 검사 모드" value={nodeMode} onChange={(m) => setModeByStage((p) => ({ ...p, [stage]: m }))}
                          options={modes.map((m) => [m, NODE_MODE_LABEL[m], NODE_MODE_HINT[m]] as const)} />
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          모드 {NODE_MODE_LABEL[nodeMode]} <InfoHint text={NODE_MODE_HINT[nodeMode]} />
                        </span>
                      )}
                    </div>
                  )}
                </fieldset>

                {next && (
                  <div className="space-y-1.5 text-sm">
                    <p className="flex items-center gap-1 text-muted-foreground">
                      전환 게이트 <InfoHint text={'필수 검사가 실패·미평가면 막히고, 경고는 확인 표시 후 넘어갈 수 있습니다(노드 인스펙터 업그레이드 전 게이트와 같은 규칙).'} />
                    </p>
                    {gate.blockers.map((b) => (
                      <div key={b.c.key} className="flex items-center gap-1.5 text-status-critical">
                        <LevelIcon level={STATUS_LEVEL[b.r.status]} className="h-3.5 w-3.5" />
                        <span className="truncate">{b.c.title}</span>
                      </div>
                    ))}
                    {gate.warns.map((w) => (
                      <div key={w.c.key} className="flex items-center gap-1.5 text-status-warning">
                        <LevelIcon level="warning" className="h-3.5 w-3.5" /><span className="truncate">{w.c.title}</span>
                      </div>
                    ))}
                    {!blocked && gate.warns.length > 0 && (
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="h-4 w-4 rounded accent-primary" />
                        경고 {gate.warns.length}건 확인
                      </label>
                    )}
                    {!blocked && gate.warns.length === 0 && <p className="text-muted-foreground">막힌 항목 없음</p>}
                  </div>
                )}
              </div>
              {/* 하단 고정 실행 바 */}
              <div className="space-y-2 border-t border-border px-4 py-3">
                <button type="button" className={PRIMARY} onClick={() => void execute()} disabled={run.running || selectedCount === 0}
                  title={selectedCount === 0 ? '대상을 하나 이상 고르세요' : `${meta.label} 점검 실행 — 조회만 하고 노드를 바꾸지 않습니다`}>
                  <Play className="h-4 w-4" aria-hidden="true" />{meta.label} 점검 실행
                </button>
                {next && (
                  <button type="button" className={SECONDARY} onClick={advance} aria-label={advanceLabel}
                    disabled={!canOperate || blocked || needAck || run.running}
                    title={!canOperate ? withHint(advanceLabel) : blocked ? `필수 항목 ${gate.blockers.length}건이 통과하지 않았습니다` : needAck ? `경고 ${gate.warns.length}건을 확인해야 합니다` : advanceLabel}>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />{advanceLabel}
                  </button>
                )}
              </div>
            </MacCard>

            {/* 우: 실행 로그(중심) + 결과 */}
            <div className="flex min-h-0 min-w-0 flex-col gap-3">
              <div className="flex min-h-[200px] flex-1 flex-col">
                <RunLogPanel run={run} show={showLog} onShowChange={setShowLog} fill
                  idleHint="점검을 실행하면 대상 확인 → 사실 읽기 → 판정 과정이 여기에 실시간으로 쌓입니다. 관리자에게는 노드에 보낸 조회 명령도 보입니다." />
              </div>
              <MacCard title={`${meta.label} ${meta.name}`} rootClassName="flex min-h-0 flex-[2] flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-y-auto"
                titleExtra={<span className="text-xs text-muted-foreground">최근 실행 #14 · 12-09 09:12</span>}
                actions={<SegTabs mode="tabs" label="결과 보기" value={tab} onChange={(t) => setParams({ tab: t })} options={[['results', '결과'], ['history', '이력']] as const} />}>
                {tab === 'history' ? (
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="px-4 py-2 font-medium">#</th><th className="px-2 py-2 font-medium">시각</th><th className="px-2 py-2 font-medium">점검 종류</th>
                        <th className="px-2 py-2 font-medium">대상</th><th className="px-2 py-2 font-medium">통과 · 경고 · 실패</th><th className="px-2 py-2 font-medium">실행</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {MOCK_HISTORY.map((h) => (
                        <tr key={h.seq} className="hover:bg-secondary/40">
                          <td className="px-4 py-2 tabular-nums">{h.seq}</td><td className="px-2 py-2 tabular-nums">{h.at}</td>
                          <td className="px-2 py-2">{STAGE_META[h.stage].label}</td><td className="px-2 py-2">{h.scope}</td>
                          <td className="px-2 py-2 tabular-nums">{h.pass} · <span className={h.warn ? 'text-status-warning' : ''}>{h.warn}</span> · <span className={h.fail ? 'text-status-critical' : ''}>{h.fail}</span></td>
                          <td className="px-2 py-2">{h.by}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <>
                    {targets.cluster && (
                      <section aria-label="클러스터 검사">
                        <GroupHead icon={Boxes} label="클러스터" extra={`검사 ${clusterChecks.length}`} hint="PEP 데이터(DC 인벤토리·서비스 구성·알람·운영 점검 등)를 사실로 읽어 판정합니다 — 클러스터에 새로 묻지 않습니다." />
                        <ul className="divide-y divide-border">
                          {clusterChecks.map((c) => (
                            <ResultRow key={c.key} check={c} r={result(c)} clusterId={clusterId} canOperate={canOperate} withHint={withHint}
                              onConfirm={() => setConfirmed((p) => ({ ...p, [c.key]: true }))} />
                          ))}
                        </ul>
                      </section>
                    )}
                    {targets.node && (
                      <section aria-label="노드 검사">
                        <GroupHead icon={Server} label={`노드 · ${NODE_MODE_LABEL[nodeMode]}`} extra={`${MOCK_NODES.length}대 · 검사 ${nodeChecks.length}`} hint={NODE_MODE_HINT[nodeMode]} />
                        <ul className="divide-y divide-border">
                          {nodeChecks.map((c) => (
                            <ResultRow key={c.key} check={c} r={result(c)} clusterId={clusterId} canOperate={canOperate} withHint={withHint} onConfirm={() => undefined} />
                          ))}
                        </ul>
                      </section>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2 text-xs text-muted-foreground">
                      <span>{meta.label} 도구</span>
                      {meta.tools.map((t) => (
                        <Link key={t.to} to={t.to} className="rounded-md border border-border px-1.5 py-0.5 text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t.label}</Link>
                      ))}
                    </div>
                  </>
                )}
              </MacCard>
            </div>
          </div>
        </div>
      </PageShell>
    </div>
  );
}
