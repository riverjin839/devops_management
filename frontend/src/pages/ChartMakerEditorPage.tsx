// 차트메이커 편집 — 좌: 스펙 양식(유형·클러스터·기간·필드) / 우: 미리보기(실데이터).
// 데이터는 여는 사람의 클러스터 권한으로 PEP 백엔드를 거쳐 읽고, 변환·그리기는 브라우저(vendor/chart-maker)에서 한다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { History, Loader2, Play, Save } from 'lucide-react';
import type { ChartMakerChart, ChartMakerVersion } from '@/types';
import { EmptyState, ErrorState, LoadingState, PageShell, useToast } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { BTN, ChartCanvas, ChartSpecForm, ChartVersionsDialog, PRIMARY, type ProbeState } from '@/components/chart-maker';
import { useChartMakerChart, useChartMakerMeta } from '@/hooks/useChartMaker';
import { chartMakerApi } from '@/services/api';
import { useNodeMetricDefinitions } from '@/hooks/useNodeMetrics';
import { chartData, probe, usesNodeMetrics, usesPrometheus } from '@/lib/chartMaker';
import { applyNodeMetric, clearNodeMetric, tooLong } from '@/lib/nodeMetricExpr';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { ChartSpec } from '@/vendor/chart-maker/core/spec';
import { fieldForIssue, switchChart, template, type ChartKind } from '@/vendor/chart-maker/editor/fields';
import { getAt, setAt } from '@/vendor/chart-maker/editor/path';

const TIME = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

/** 문서 원천을 이 화면이 읽을 수 있는 것으로 — 원본 템플릿의 기본값(git)은 PEP 에서 못 읽는다 */
function fitDocSource(spec: ChartSpec, sources: string[]): ChartSpec {
  let out = spec;
  for (const path of ['docs.source', 'source.docs.source']) {
    const cur = getAt(out, path);
    if (typeof cur === 'string' && sources.length && !sources.includes(cur)) out = setAt(out, path, sources[0]);
  }
  return out;
}

const norm = (s: unknown) => {
  const r = ChartSpec.safeParse(s);
  return JSON.stringify(r.success ? r.data : s);
};

interface Saved { id: string; version: number; versions: ChartMakerChart['versions'] }
interface Live { key: string; spec: ChartSpec; data: unknown; at: Date }

export function ChartMakerEditorPage() {
  const { id } = useParams<{ id: string }>();
  // 노드 메트릭 화면의 「차트」가 붙여 여는 값 — 새 차트의 시작 내용으로 한 번만 쓴다
  const [params] = useSearchParams();
  const [fromMetric, fromCluster] = [params.get('metric'), params.get('cluster')];
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useChartMakerMeta();
  const chartQ = useChartMakerChart(id);
  const nodeDefsQ = useNodeMetricDefinitions();
  const nodeDefs = nodeDefsQ.data;
  const clusters = useMemo(() => meta.data?.clusters ?? [], [meta.data]);

  const [draft, setDraft] = useState<ChartSpec>(() => template('candlestick'));
  const [baseline, setBaseline] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [loadedFrom, setLoadedFrom] = useState<number | null>(null);
  const [memo, setMemo] = useState('');
  const [saving, setSaving] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [probes, setProbes] = useState<Map<string, ProbeState>>(new Map());
  const [live, setLive] = useState<Live | null>(null);
  const [drawing, setDrawing] = useState(false);
  const initFor = useRef<string | null>(null);
  const drawSeq = useRef(0);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  /* ── 검증 ── */
  const check = useMemo(() => {
    const r = ChartSpec.safeParse(draft);
    const byField = new Map<string, string[]>();
    const loose: string[] = [];
    if (!r.success) {
      for (const i of r.error.issues) {
        const path = i.path.join('.');
        const f = fieldForIssue(draft.chart, path);
        if (f) byField.set(f, [...(byField.get(f) ?? []), i.message]);
        else loose.push(`${path || '스펙'}: ${i.message}`);
      }
    }
    return { spec: r.success ? r.data : null, byField, loose, count: r.success ? 0 : r.error.issues.length };
  }, [draft]);
  const dirty = norm(draft) !== baseline;

  /* ── 그리기 ── */
  const draw = useCallback(async (spec: ChartSpec) => {
    const seq = ++drawSeq.current;
    setDrawing(true);
    try {
      const data = await chartData(spec, clusters);
      if (seq !== drawSeq.current) return;
      setLive({ key: JSON.stringify(spec), spec, data, at: new Date() });
    } catch (e) {
      if (seq !== drawSeq.current) return;
      toast.error('그리지 못했습니다', formatApiError(e));
    } finally {
      if (seq === drawSeq.current) setDrawing(false);
    }
  }, [clusters, toast]);

  /* ── 불러오기 ── */
  const load = useCallback((spec: ChartSpec, from: Saved | null) => {
    setDraft(spec);
    setBaseline(norm(spec));
    setSaved(from);
    setLoadedFrom(null);
    setProbes(new Map());
    setLive(null);
    drawSeq.current++;
  }, []);

  useEffect(() => {
    if (id || !meta.data || initFor.current === 'new' || (fromMetric && nodeDefsQ.isLoading)) return;
    initFor.current = 'new';
    const cluster = (meta.data.clusters.find((c) => c.id === fromCluster) ?? meta.data.clusters[0])?.name ?? '';
    const def = nodeDefs?.metrics.find((m) => m.key === fromMetric);
    if (!nodeDefs || !def) {
      load({ ...template('candlestick'), cluster } as ChartSpec, null);
      return;
    }
    const spec = applyNodeMetric({ ...template('horizon'), cluster } as ChartSpec, 'query.expr', def, nodeDefs.metrics, nodeDefs.settings.historyHours);
    load(spec, null);
    void draw(spec);
  }, [id, meta.data, load, draw, fromMetric, fromCluster, nodeDefs, nodeDefsQ.isLoading]);

  useEffect(() => {
    if (!id || !chartQ.data || !meta.data || initFor.current === id) return;
    initFor.current = id;
    const c = chartQ.data;
    const r = ChartSpec.safeParse(c.spec);
    const spec = (r.success ? r.data : c.spec) as ChartSpec;
    load(spec, { id: c.id, version: c.version, versions: c.versions });
    if (r.success) void draw(r.data);
  }, [id, chartQ.data, meta.data, load, draw]);

  useEffect(() => {
    if (!dirty) return undefined;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  /* ── 편집 ── */
  const docSources = useMemo(() => meta.data?.docSources ?? [], [meta.data]);
  const set = useCallback((path: string, value: unknown) => setDraft((d) => fitDocSource(setAt(d, path, value), docSources)), [docSources]);
  const setNodeMetric = useCallback((path: string, key: string | null) => {
    if (!nodeDefs) return;
    const def = nodeDefs.metrics.find((m) => m.key === key);
    setDraft((d) => (def ? applyNodeMetric(d, path, def, nodeDefs.metrics, nodeDefs.settings.historyHours) : clearNodeMetric(d, path, nodeDefs.metrics)));
  }, [nodeDefs]);
  const setChart = useCallback((chart: ChartKind) => {
    setDraft((d) => fitDocSource(switchChart(d, chart), docSources));
    setProbes(new Map());
    // 다른 유형의 이전 차트를 남겨 두면 헷갈린다
    drawSeq.current++;
    setLive(null);
    setDrawing(false);
  }, [docSources]);
  const runProbe = useCallback((exprPath: string) => {
    const d = draftRef.current;
    const expr = getAt(d, exprPath);
    const put = (s: ProbeState) => setProbes((m) => new Map(m).set(exprPath, s));
    if (typeof expr !== 'string' || !expr.trim()) { put({ error: '쿼리를 먼저 입력하세요' }); return; }
    put({ loading: true, expr });
    probe(d, clusters, expr)
      .then((result) => put({ result, expr }))
      .catch((e) => put({ error: formatApiError(e), expr }));
  }, [clusters]);

  /* ── 저장 ── */
  const save = async (asNew: boolean) => {
    if (!check.spec) {
      toast.error('저장하지 못했습니다', `입력 오류 ${formatNumber(check.count)}개 — 표시된 항목을 고치세요`);
      return;
    }
    setSaving(true);
    try {
      const message = memo.trim() || (loadedFrom != null ? `v${loadedFrom} 내용으로 되돌림` : undefined);
      const c = asNew || !saved
        ? await chartMakerApi.create(check.spec, message)
        : await chartMakerApi.update(saved.id, check.spec, saved.version, message);
      qc.setQueryData(['chart-maker', 'chart', c.id], c);
      void qc.invalidateQueries({ queryKey: ['chart-maker', 'charts'] });
      setSaved({ id: c.id, version: c.version, versions: c.versions });
      setBaseline(norm(check.spec));
      setLoadedFrom(null);
      setMemo('');
      toast.success('저장됨', `${c.title} · v${c.version}`);
      if (c.id !== id) {
        initFor.current = c.id;
        navigate(`/chart-maker/${c.id}`, { replace: true });
      }
    } catch (e) {
      toast.error('저장하지 못했습니다', formatApiError(e));
    } finally {
      setSaving(false);
    }
  };

  const onLoadVersion = (v: ChartMakerVersion) => {
    const r = ChartSpec.safeParse(v.spec);
    setDraft((r.success ? r.data : v.spec) as ChartSpec);
    setLoadedFrom(v.version);
    setProbes(new Map());
  };

  /* ── 화면 ── */
  if (meta.isLoading || (id && chartQ.isLoading)) return <PageShell density="console" sidebar={false}><LoadingState /></PageShell>;
  if (meta.isError) return <PageShell density="console" sidebar={false}><ErrorState error={meta.error} onRetry={() => { void meta.refetch(); }} /></PageShell>;
  if (id && chartQ.isError) return <PageShell density="console" sidebar={false}><ErrorState error={chartQ.error} onRetry={() => { void chartQ.refetch(); }} /></PageShell>;

  const state = [saved ? `v${saved.version}` : '저장 안 됨'];
  if (loadedFrom != null) state.push(`v${loadedFrom} 불러옴`);
  if (dirty && saved) state.push('변경 있음');
  if (check.count) state.push(`오류 ${formatNumber(check.count)}`);
  const stale = !!live && !!check.spec && JSON.stringify(check.spec) !== live.key;
  const nodeBased = usesNodeMetrics(draft);
  const clusterRef = clusters.find((c) => c.name === draft.cluster);

  return (
    <PageShell density="console" sidebar={false} className="flex flex-col gap-3">
      <PageHeader
        back={{ to: '/chart-maker', label: '차트메이커' }}
        title={draft.title || '제목 없음'}
        titleExtra={(
          <span className={cn('text-xs', check.count ? 'text-status-critical' : 'text-muted-foreground')} aria-live="polite">{state.join(' · ')}</span>
        )}
        actions={(
          <>
            {saved && (
              <button type="button" className={BTN} onClick={() => setVersionsOpen(true)}>
                <History className="h-4 w-4" aria-hidden /> 버전
              </button>
            )}
            <input aria-label="저장 메모" className={cn(fieldClass, 'h-8 w-48 px-2.5')} placeholder="저장 메모" maxLength={200} value={memo} onChange={(e) => setMemo(e.target.value)} />
            {saved && (
              <button type="button" className={BTN} disabled={saving || !check.spec} onClick={() => { void save(true); }}>사본 저장</button>
            )}
            <button type="button" className={PRIMARY} disabled={saving || (!!saved && !dirty && loadedFrom == null)} onClick={() => { void save(false); }}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />} 저장
            </button>
          </>
        )}
      />

      <div className="grid min-h-0 grid-cols-1 gap-3 lg:grid-cols-[380px_minmax(0,1fr)]">
        <MacCard title="스펙" bodyPadding="p-3">
          {check.loose.length > 0 && (
            <div className="mb-3 space-y-0.5" role="alert">
              {check.loose.map((m) => <p key={m} className="text-xs text-status-critical">{m}</p>)}
            </div>
          )}
          <ChartSpecForm spec={draft} clusters={clusters} docSources={docSources} issues={check.byField} probes={probes} set={set} setChart={setChart} nodeMetrics={nodeDefs} setNodeMetric={setNodeMetric} runProbe={runProbe} />
        </MacCard>

        <MacCard
          title="미리보기"
          description={live ? `${TIME.format(live.at)} 조회${stale ? ' · 스펙 바뀜' : ''}` : undefined}
          actions={(
            <button type="button" className={stale || !live ? PRIMARY : BTN} disabled={drawing || !check.spec} onClick={() => { if (check.spec) void draw(check.spec); }}>
              {drawing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />} 그리기
            </button>
          )}
        >
          {usesPrometheus(draft) && clusterRef && !clusterRef.prometheus && (
            <p className="mb-2 text-xs text-status-warning">{clusterRef.name} — Prometheus 꺼짐</p>
          )}
          {nodeBased && clusterRef && !clusterRef.nodeMetrics && (
            <p className="mb-2 text-xs text-status-warning">{clusterRef.name} — 노드 메트릭 보고 없음</p>
          )}
          {nodeBased && nodeDefs && tooLong(draft, nodeDefs.settings.historyHours) && (
            <p className="mb-2 text-xs text-status-warning" title="그보다 앞은 비어 보입니다. 보관 시간은 노드 메트릭 ▸ 설정에서 72시간까지 늘립니다.">노드 메트릭 보관 {nodeDefs.settings.historyHours}시간</p>
          )}
          {live ? (
            <ChartCanvas spec={live.spec} data={live.data} className={cn((stale || drawing) && 'opacity-60')} />
          ) : drawing ? <LoadingState /> : (
            check.spec
              ? <EmptyState icon={Play} title="아직 안 그림" />
              : <EmptyState title={`입력 오류 ${formatNumber(check.count)}개`} />
          )}
        </MacCard>
      </div>

      {saved && (
        <ChartVersionsDialog
          open={versionsOpen}
          chartId={saved.id}
          currentVersion={saved.version}
          versions={saved.versions}
          onClose={() => setVersionsOpen(false)}
          onLoad={onLoadVersion}
        />
      )}
    </PageShell>
  );
}
