// DevOps Manager ▸ 라이프사이클 탭 — 클러스터를 Day 0(설계)·1(구축)·2(운영)·3(고도화) 단계로 보고,
// 단계마다 체크리스트(=다음 단계 전환 게이트)를 기존 기능 데이터로 판정한다.
// 지금은 목업 — mockData.ts 의 가짜 데이터로 그리고, 재평가·전환은 화면 안에서만 흉내 낸다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CircleDashed, ExternalLink, Flag, RefreshCw, UserCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { RunLogPanel } from '@/components/common/RunLogPanel';
import { SegTabs } from '@/components/common/SegTabs';
import { useRunLog } from '@/hooks/useRunLog';
import { useCanOperate } from '@/hooks/useCanOperate';
import { LevelIcon } from '../badges';
import { BTN, BTN_PRIMARY } from '../shared';
import type { ManagerLevel } from '@/types';
import {
  CHECKLIST, MOCK_CLUSTERS, STAGES, STAGE_META, gateOf, hrefOf, itemsOf, nextStage, resultOf,
  type CheckResult, type CheckStatus, type LifecycleCluster, type Stage,
} from './mockData';

const STATUS_LEVEL: Record<CheckStatus, ManagerLevel> = { pass: 'ok', na: 'ok', warn: 'warning', fail: 'critical', pending: 'unknown' };
const STATUS_LABEL: Record<CheckStatus, string> = { pass: '통과', na: '해당 없음', warn: '경고', fail: '실패', pending: '미평가' };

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

function CheckRow({ clusterId, item, r, canOperate, hint, onConfirm }: {
  clusterId: string; item: (typeof CHECKLIST)[number]; r: CheckResult; canOperate: boolean; hint: (s: string) => string; onConfirm: () => void;
}) {
  const href = hrefOf(item, clusterId);
  const label = `${item.title} 확인 표시`;
  return (
    <li className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-2 px-4 py-2 hover:bg-secondary/40">
      <LevelIcon level={STATUS_LEVEL[r.status]} className="mt-0.5" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-foreground">{item.title}</span>
          {item.required && <span className="rounded-md bg-secondary px-1 text-xs text-muted-foreground">필수</span>}
          <span className="rounded-md border border-border px-1 text-xs text-muted-foreground">{item.mode === 'auto' ? '자동' : '수동'}</span>
          {!href && <span className="rounded-md border border-dashed border-border px-1 text-xs text-muted-foreground">기능 준비 중</span>}
          <InfoHint text={item.probe ? `${item.hint}\n판정 근거: ${item.probe}` : item.hint} label={`${item.title} 설명`} />
        </div>
        <div className={cn('truncate text-xs', r.status === 'fail' ? 'text-status-critical' : r.status === 'warn' ? 'text-status-warning' : 'text-muted-foreground')}
          title={r.evidence}>
          <span className="sr-only">{STATUS_LABEL[r.status]} — </span>
          {r.evidence}
          {r.confirmedBy && <span className="ml-1.5 text-muted-foreground">· 확인 {r.confirmedBy}</span>}
        </div>
      </div>
      <div className="flex items-center gap-1">
        {item.mode === 'manual' && r.status !== 'pass' && (
          <button type="button" className={cn(BTN, 'h-7 px-2 text-xs')} disabled={!canOperate} title={hint(label)} aria-label={label} onClick={onConfirm}>
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />확인
          </button>
        )}
        {href && (
          <Link to={href} title={`${item.title} — 해당 화면으로 이동`} aria-label={`${item.title} 화면으로 이동`}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </li>
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function LifecycleTab() {
  const [clusters, setClusters] = useState<LifecycleCluster[]>(MOCK_CLUSTERS);
  const [selectedId, setSelectedId] = useState(MOCK_CLUSTERS[1].id);
  const c = clusters.find((x) => x.id === selectedId) ?? clusters[0];
  const [view, setView] = useState<Stage>(c.stage);
  const [ack, setAck] = useState(false);
  const [showLog, setShowLog] = useState(true);
  const run = useRunLog();
  const { canOperate, withHint } = useCanOperate();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const select = (id: string) => {
    setSelectedId(id);
    const next = clusters.find((x) => x.id === id);
    if (next) setView(next.stage);
    setAck(false);
  };

  const gate = useMemo(() => gateOf(c), [c]);
  const next = nextStage(c.stage);
  const meta = STAGE_META[c.stage];
  const blocked = gate.blockers.length > 0;
  const needAck = gate.warns.length > 0 && !ack;

  const update = (fn: (x: LifecycleCluster) => LifecycleCluster) => setClusters((list) => list.map((x) => (x.id === c.id ? fn(x) : x)));

  const evaluate = async () => {
    const h = run.begin(`${c.name} 라이프사이클 재평가`, `${meta.label} ${meta.name} 체크리스트 ${gate.total}개 항목 판정을 시작합니다.`);
    for (const item of itemsOf(c.stage)) {
      if (!alive.current) { h.end(); return; }
      h.setStep(item.key, item.title, 'running');
      await sleep(260);
      const r = resultOf(c, item.key);
      if (item.mode === 'manual') {
        h.log(r.status === 'pass' ? 'info' : 'warn', `[수동] ${item.title} — ${r.status === 'pass' ? `확인됨 (${r.confirmedBy})` : '담당자 확인 대기'}`);
      } else {
        h.log('info', `[${item.probe}] ${item.title} 조회`);
        await sleep(160);
        h.log(r.status === 'fail' ? 'error' : r.status === 'warn' || r.status === 'pending' ? 'warn' : 'info',
          `  → ${STATUS_LABEL[r.status]}: ${r.evidence}`);
      }
      h.setStep(item.key, item.title, r.status === 'fail' ? 'failed' : 'done');
    }
    h.log(gate.blockers.length ? 'error' : 'info',
      `판정 완료 — 통과 ${gate.pass}/${gate.total} · 차단 ${gate.blockers.length} · 경고 ${gate.warns.length}`);
    h.end();
  };

  const advance = () => {
    if (!next) return;
    const h = run.begin(`${c.name} 단계 전환`, `${meta.label} → ${STAGE_META[next].label} 전환 요청`);
    if (gate.warns.length) h.log('warn', `경고 ${gate.warns.length}건 확인 후 진행: ${gate.warns.map((w) => w.item.title).join(', ')}`);
    h.log('info', `${STAGE_META[next].label} ${STAGE_META[next].name} 단계로 전환했습니다. (목업 — 저장되지 않음)`);
    h.end();
    update((x) => ({ ...x, stage: next, since: new Date().toISOString().slice(0, 10) }));
    setView(next);
    setAck(false);
  };

  const confirmManual = (key: string) => {
    update((x) => ({ ...x, checks: { ...x.checks, [key]: { status: 'pass', evidence: '담당자 확인 (목업)', confirmedBy: '나' } } }));
  };

  const advanceLabel = next ? `${STAGE_META[next].label} ${STAGE_META[next].name} 단계로 전환` : '';
  const advanceReason = blocked ? `필수 항목 ${gate.blockers.length}건이 통과하지 않았습니다` : needAck ? `경고 ${gate.warns.length}건을 확인해야 합니다` : '';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="rounded-md border border-dashed border-border px-1.5 py-0.5">목업 데이터</span>
        <InfoHint text={'백엔드 연결 전 화면 검토용 목업입니다. 클러스터·판정 결과는 가짜 데이터이고, 재평가·전환·확인은 이 화면 안에서만 바뀝니다.'} label="목업 안내" />
      </div>

      <Board clusters={clusters} selected={c.id} onSelect={select} />

      <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
        {/* 좌: 제어 */}
        <MacCard title={c.name} icon={Flag} rootClassName="flex flex-col" className="flex flex-1 flex-col gap-3"
          titleExtra={<span className="rounded-md bg-primary/10 px-1.5 text-xs font-semibold text-primary">{meta.label} {meta.name}</span>}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">운영 레벨</dt><dd>{c.operationLevel}</dd>
            <dt className="text-muted-foreground">담당</dt><dd>{c.owner}</dd>
            <dt className="text-muted-foreground">단계 시작</dt><dd className="tabular-nums">{c.since}</dd>
            <dt className="text-muted-foreground">체크리스트</dt><dd className="tabular-nums">{gate.pass}/{gate.total} 통과</dd>
          </dl>

          {next ? (
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-center gap-1.5 text-muted-foreground">
                전환 게이트 <InfoHint text={'현재 단계 체크리스트가 다음 단계로 넘어가는 관문입니다.\n필수 항목이 실패·미평가면 막히고, 경고는 확인 표시 후 넘어갈 수 있습니다.'} label="전환 게이트" />
              </div>
              {gate.blockers.map((b) => (
                <div key={b.item.key} className="flex items-center gap-1.5 text-status-critical">
                  <LevelIcon level={STATUS_LEVEL[b.r.status]} className="h-3.5 w-3.5" />{b.item.title}
                </div>
              ))}
              {gate.warns.map((w) => (
                <div key={w.item.key} className="flex items-center gap-1.5 text-status-warning">
                  <LevelIcon level="warning" className="h-3.5 w-3.5" />{w.item.title}
                </div>
              ))}
              {!blocked && gate.warns.length === 0 && <div className="text-muted-foreground">막힌 항목 없음</div>}
              {!blocked && gate.warns.length > 0 && (
                <label className="mt-1 flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="h-4 w-4 rounded accent-primary" />
                  경고 {gate.warns.length}건 확인
                </label>
              )}
            </div>
          ) : (
            <div className="text-sm text-muted-foreground">마지막 단계 — 고도화 항목을 계속 채워 갑니다.</div>
          )}

          <div className="mt-auto flex flex-col gap-2 border-t border-border pt-3">
            <button type="button" className={BTN} onClick={() => void evaluate()} disabled={run.running}>
              <RefreshCw className={cn('h-4 w-4', run.running && 'animate-spin')} aria-hidden="true" />재평가
            </button>
            {next && (
              <button type="button" className={BTN_PRIMARY} onClick={advance}
                disabled={!canOperate || blocked || needAck || run.running}
                title={!canOperate ? withHint(advanceLabel) : advanceReason || advanceLabel} aria-label={advanceLabel}>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />{advanceLabel}
              </button>
            )}
          </div>
        </MacCard>

        {/* 우: 실행 로그(중심) + 결과 */}
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex h-64 flex-col">
            <RunLogPanel run={run} show={showLog} onShowChange={setShowLog} fill
              idleHint="재평가를 누르면 항목별 판정 과정과 근거가 여기에 실시간으로 쌓입니다." />
          </div>

          <MacCard title="체크리스트" bodyPadding="p-0"
            actions={(
              <SegTabs mode="tabs" label="단계" value={view} onChange={setView}
                options={STAGES.map((s) => [s, (
                  <span key={s} className="inline-flex items-center gap-1">
                    {s === c.stage && <CircleDashed className="h-3 w-3" aria-hidden="true" />}{STAGE_META[s].label}
                  </span>
                ), `${STAGE_META[s].name}${s === c.stage ? ' — 현재 단계' : ''}`] as const)} />
            )}>
            <ul className="divide-y divide-border">
              {itemsOf(view).map((item) => (
                <CheckRow key={item.key} clusterId={c.id} item={item} r={resultOf(c, item.key)}
                  canOperate={canOperate} hint={withHint} onConfirm={() => confirmManual(item.key)} />
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2 text-xs text-muted-foreground">
              <span>{STAGE_META[view].label} 도구</span>
              {STAGE_META[view].tools.map((t) => (
                <Link key={t.to} to={t.to} className="rounded-md border border-border px-1.5 py-0.5 text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {t.label}
                </Link>
              ))}
            </div>
          </MacCard>
        </div>
      </div>
    </div>
  );
}
