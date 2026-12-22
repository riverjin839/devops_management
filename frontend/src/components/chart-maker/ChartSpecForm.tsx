// 차트 스펙 입력 양식 — 필드 정의는 vendor/chart-maker/editor/fields.ts(차트메이커 원본과 같음)를 그대로 쓴다.
// 필드 경로 = 스펙 경로라 zod 검증 오류를 그 필드 아래에 바로 보인다.
import { useId, useState, type ReactNode } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import type { ChartMakerClusterRef, NodeMetricDefinitions } from '@/types';
import { InfoHint, SwitchToggle } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { NodeMetricPicker } from './NodeMetricPicker';
import { chip, SMALL_BTN } from './styles';
import { usesCluster, usesNodeMetrics, usesPrometheus } from '@/lib/chartMaker';
import { isNodeExpr, takesNodeMetric } from '@/lib/nodeMetricExpr';
import type { ChartSpec } from '@/vendor/chart-maker/core/spec';
import type { LabelProbe } from '@/vendor/chart-maker/resolve/resolvers';
import { CHARTS, FIELDS, GROUP_LABEL, RANGE_PRESETS, type ChartKind, type Field, type Group } from '@/vendor/chart-maker/editor/fields';
import { getAt } from '@/vendor/chart-maker/editor/path';

export interface ProbeState { loading?: boolean; error?: string; result?: LabelProbe; expr?: string }

interface Props {
  spec: ChartSpec;
  clusters: ChartMakerClusterRef[];
  /** 이 화면이 읽을 수 있는 문서 원천(meta.docSources) — 나머지 선택지는 숨긴다 */
  docSources: string[];
  /** 노드 메트릭 정의 — 못 읽으면 고르기 칸을 숨긴다 */
  nodeMetrics?: NodeMetricDefinitions;
  /** 필드 경로 → 오류 문구 */
  issues: Map<string, string[]>;
  probes: Map<string, ProbeState>;
  set: (path: string, value: unknown) => void;
  setChart: (chart: ChartKind) => void;
  /** key 가 null 이면 PromQL 로 되돌린다 */
  setNodeMetric: (path: string, key: string | null) => void;
  runProbe: (exprPath: string) => void;
}

const INPUT = cn(fieldClass, 'h-8 w-full px-2.5');
const AREA = cn(fieldClass, 'w-full px-2.5 py-1.5 font-mono text-xs');

function Row({ id, label, help, errors, children, extra }: { id?: string; label: string; help?: string; errors?: string[]; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1">
        {id ? <label htmlFor={id} className="text-xs text-foreground font-semibold">{label}</label> : <span className="text-xs text-muted-foreground">{label}</span>}
        {help && <InfoHint text={help} label={label} />}
      </div>
      {children}
      {extra}
      {errors?.map((m) => <p key={m} className="text-xs text-status-critical" role="alert">{m}</p>)}
    </div>
  );
}

/** 비우면 키를 지우는 텍스트 입력 */
function TextInput({ id, value, onChange, optional, mono, placeholder, list }: {
  id: string; value: unknown; onChange: (v: string | undefined) => void; optional?: boolean; mono?: boolean; placeholder?: string; list?: string;
}) {
  return (
    <input
      id={id}
      list={list}
      className={cn(INPUT, mono && 'font-mono text-xs')}
      value={typeof value === 'string' ? value : ''}
      placeholder={placeholder}
      onChange={(e) => onChange(optional && e.target.value === '' ? undefined : e.target.value)}
    />
  );
}

function JsonInput({ id, value, onChange, placeholder }: { id: string; value: unknown; onChange: (v: unknown) => void; placeholder?: string }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const shown = text ?? (value && Object.keys(value as object).length ? JSON.stringify(value, null, 2) : '');
  return (
    <>
      <textarea
        id={id}
        rows={3}
        className={AREA}
        value={shown}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text === null) return;
          try {
            onChange(text.trim() ? JSON.parse(text) : {});
            setText(null);
            setErr('');
          } catch (e) {
            setErr(`JSON 형식 오류: ${(e as Error).message}`);
          }
        }}
      />
      {err && <p className="text-xs text-status-critical" role="alert">{err}</p>}
    </>
  );
}

/** 문서 원천 필드(docs.source · source.docs.source / docs.scope · source.docs.scope) */
const isDocPath = (path: string, leaf: 'source' | 'scope') => path === `docs.${leaf}` || path.endsWith(`.docs.${leaf}`);

type Line = { label: string; expr?: string; value?: number };

function RefLines({ lines, onChange }: { lines: Line[]; onChange: (next: Line[]) => void }) {
  const put = (i: number, l: Line) => onChange(lines.map((x, j) => (j === i ? l : x)));
  return (
    <div className="space-y-1.5">
      {lines.map((l, i) => {
        const isExpr = l.expr !== undefined;
        return (
          <div key={i} className="flex items-center gap-1">
            <input aria-label={`기준선 ${i + 1} 이름`} className={cn(INPUT, 'w-28 shrink-0')} value={l.label} onChange={(e) => put(i, { ...l, label: e.target.value })} />
            <select
              aria-label={`기준선 ${i + 1} 종류`}
              className={cn(INPUT, 'w-24 shrink-0')}
              value={isExpr ? 'e' : 'v'}
              onChange={(e) => put(i, e.target.value === 'e' ? { label: l.label, expr: '' } : { label: l.label, value: 0 })}
            >
              <option value="v">고정값</option>
              <option value="e">PromQL</option>
            </select>
            {isExpr ? (
              <input aria-label={`기준선 ${i + 1} PromQL`} className={cn(INPUT, 'font-mono text-xs')} value={l.expr} onChange={(e) => put(i, { label: l.label, expr: e.target.value })} />
            ) : (
              <input aria-label={`기준선 ${i + 1} 값`} type="number" className={INPUT} value={l.value ?? ''} onChange={(e) => put(i, { label: l.label, value: e.target.value === '' ? undefined : Number(e.target.value) })} />
            )}
            <button type="button" className="rounded-xl p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title="기준선 빼기" aria-label={`기준선 ${i + 1} 빼기`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        );
      })}
      <button type="button" className={SMALL_BTN} onClick={() => onChange([...lines, { label: '기준선', value: 0 }])}>
        <Plus className="h-3 w-3" aria-hidden /> 기준선
      </button>
    </div>
  );
}

function rangeMode(range: unknown, custom: boolean): string {
  const r = (range ?? {}) as { last?: string };
  if (r.last == null) return 'absolute';
  if (custom) return 'custom';
  return RANGE_PRESETS.some((p) => p.last === r.last) ? r.last : 'custom';
}
const toLocal = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : '');

export function ChartSpecForm({ spec, clusters, docSources, nodeMetrics, issues, probes, set, setChart, setNodeMetric, runProbe }: Props) {
  const uid = useId();
  const fid = (path: string) => `${uid}-${path.replace(/\./g, '-')}`;
  const [customRange, setCustomRange] = useState(false);
  const [tagText, setTagText] = useState<Record<string, string>>({});
  const err = (path: string) => issues.get(path);

  const tagsInput = (path: string, placeholder?: string) => {
    const arr = (getAt(spec, path) as string[] | undefined) ?? [];
    return (
      <input
        id={fid(path)}
        className={INPUT}
        placeholder={placeholder}
        value={tagText[path] ?? arr.join(', ')}
        onChange={(e) => {
          setTagText((t) => ({ ...t, [path]: e.target.value }));
          set(path, e.target.value.split(',').map((s) => s.trim()).filter(Boolean));
        }}
        onBlur={() => setTagText((t) => { const n = { ...t }; delete n[path]; return n; })}
      />
    );
  };

  const probeStatus = (path: string) => {
    const p = probes.get(path);
    if (!p) return null;
    const stale = p.expr != null && p.expr !== getAt(spec, path);
    return (
      <p className={cn('text-xs', p.error ? 'text-status-critical' : 'text-muted-foreground')} aria-live="polite">
        {p.loading ? <><Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden />실행 중</>
          : p.error ? p.error
            : p.result ? `시계열 ${p.result.series.toLocaleString()}개 · 라벨 ${p.result.labels.length}개${stale ? ' · 쿼리 바뀜' : ''}` : null}
      </p>
    );
  };

  const control = (f: Field): ReactNode => {
    const v = getAt(spec, f.path);
    const id = fid(f.path);
    switch (f.kind) {
      case 'text': {
        const listId = f.suggestions ? `${id}-list` : undefined;
        return (
          <Row id={id} label={f.label} help={f.help} errors={err(f.path)}>
            <TextInput id={id} value={v} onChange={(x) => set(f.path, x)} optional={f.optional} mono={f.mono} placeholder={isDocPath(f.path, 'scope') ? '분류 · 비우면 전체' : f.placeholder} list={listId} />
            {f.suggestions && <datalist id={listId}>{f.suggestions.map((s) => <option key={s} value={s} aria-label={s} />)}</datalist>}
          </Row>
        );
      }
      case 'promql': {
        const pickable = nodeMetrics && takesNodeMetric(spec, f.path);
        const fromNodes = isNodeExpr(v);
        const first = nodeMetrics?.metrics.find((m) => m.enabled && m.inTable) ?? nodeMetrics?.metrics[0];
        return (
          <Row id={id} label={fromNodes ? f.label.replace('PromQL', '조회식') : f.label} help={f.help} errors={err(f.path)} extra={probeStatus(f.path)}>
            {pickable && first && (
              <div className="flex gap-1.5" role="radiogroup" aria-label={`${f.label} 원천`}>
                <button type="button" role="radio" aria-checked={!fromNodes} className={chip(!fromNodes, 'sm')} onClick={() => { if (fromNodes) setNodeMetric(f.path, null); }}>PromQL</button>
                <button type="button" role="radio" aria-checked={fromNodes} className={chip(fromNodes, 'sm')} title={`노드 에이전트가 보고한 값 — Prometheus 없이 그립니다. 최근 ${nodeMetrics.settings.historyHours}시간 보관`}
                  onClick={() => { if (!fromNodes) setNodeMetric(f.path, first.key); }}>노드 메트릭</button>
              </div>
            )}
            {pickable && fromNodes && (
              <NodeMetricPicker expr={v} label={f.label} clusterId={clusters.find((c) => c.name === spec.cluster)?.id ?? ''} defs={nodeMetrics}
                onMetric={(key) => setNodeMetric(f.path, key)} onExpr={(expr) => set(f.path, expr)} />
            )}
            <textarea id={id} rows={3} spellCheck={false} className={AREA} value={typeof v === 'string' ? v : ''} onChange={(e) => set(f.path, f.optional && e.target.value === '' ? undefined : e.target.value)} />
            <button type="button" className={SMALL_BTN} disabled={probes.get(f.path)?.loading} onClick={() => runProbe(f.path)} title="쿼리를 실행해 결과 라벨을 아래 매핑 필드의 선택지로">라벨 확인</button>
          </Row>
        );
      }
      case 'number':
        return (
          <Row id={id} label={f.label} help={f.help} errors={err(f.path)}>
            <input
              id={id}
              type="number"
              className={INPUT}
              min={f.min}
              max={f.max}
              step={f.step}
              value={typeof v === 'number' ? v : ''}
              onChange={(e) => set(f.path, e.target.value === '' ? (f.optional ? undefined : '') : Number(e.target.value))}
            />
          </Row>
        );
      case 'select':
        return (
          <Row id={id} label={f.label} help={f.help} errors={err(f.path)}>
            <select id={id} className={INPUT} value={String(v ?? '')} onChange={(e) => set(f.path, f.options.find((o) => String(o.value) === e.target.value)?.value)}>
              {f.options.filter((o) => !isDocPath(f.path, 'source') || docSources.includes(String(o.value))).map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
            </select>
          </Row>
        );
      case 'checks': {
        const arr = (v as (string | number)[] | undefined) ?? [];
        return (
          <Row label={f.label} help={f.help} errors={err(f.path)}>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={f.label}>
              {f.options.map((o) => {
                const on = arr.includes(o.value);
                return (
                  <button key={String(o.value)} type="button" aria-pressed={on} className={chip(on, 'sm')}
                    onClick={() => set(f.path, on ? arr.filter((x) => x !== o.value) : [...arr, o.value])}>
                    {o.label}
                  </button>
                );
              })}
            </div>
          </Row>
        );
      }
      case 'toggle':
        return (
          <Row label={f.label} help={f.help} errors={err(f.path)}>
            <SwitchToggle checked={Boolean(v)} onChange={(x) => set(f.path, x)} label={f.label} />
          </Row>
        );
      case 'tags':
        return <Row id={id} label={f.label} help={f.help} errors={err(f.path)}>{tagsInput(f.path, f.placeholder)}</Row>;
      case 'label': {
        const p = probes.get(f.probe);
        const cur = typeof v === 'string' ? v : '';
        return (
          <Row id={id} label={f.label} help={f.help} errors={err(f.path)}>
            <TextInput id={id} value={v} onChange={(x) => set(f.path, x ?? '')} mono />
            {p?.result && (
              p.result.labels.length === 0 ? <p className="text-xs text-status-warning">쿼리 결과에 라벨 없음</p> : (
                <div className="flex flex-wrap gap-1">
                  {p.result.labels.map((l) => (
                    <button key={l.name} type="button" aria-pressed={l.name === cur} className={chip(l.name === cur, 'sm')}
                      title={`값 ${l.distinct >= 1000 ? '1000개 이상' : `${l.distinct}개`} · 예: ${l.examples.join(', ')}`}
                      onClick={() => set(f.path, l.name)}>
                      {l.name} <span className="tabular-nums opacity-70">{l.distinct >= 1000 ? '1000+' : l.distinct}</span>
                    </button>
                  ))}
                </div>
              )
            )}
            {p?.result && cur && !p.result.labels.some((l) => l.name === cur) && <p className="text-xs text-status-warning">쿼리 결과에 &quot;{cur}&quot; 라벨 없음</p>}
          </Row>
        );
      }
      case 'variant': {
        const cur = getAt(spec, `${f.path}.kind`);
        return (
          <Row label={f.label} help={f.help} errors={err(f.path)}>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={f.label}>
              {f.options.map((o) => (
                <button key={o.value} type="button" role="radio" aria-checked={o.value === cur} className={chip(o.value === cur, 'sm')}
                  onClick={() => { if (o.value !== cur) set(f.path, structuredClone(o.initial)); }}>
                  {o.label}
                </button>
              ))}
            </div>
          </Row>
        );
      }
      case 'refLines':
        return (
          <Row label={f.label} help={f.help} errors={err(f.path)}>
            <RefLines lines={(v as Line[] | undefined) ?? []} onChange={(next) => set(f.path, next)} />
          </Row>
        );
      case 'json':
        return (
          <Row id={id} label={f.label} help={f.help} errors={err(f.path)}>
            <JsonInput id={id} value={v} onChange={(x) => set(f.path, x)} placeholder={f.placeholder} />
          </Row>
        );
    }
  };

  const fields = FIELDS[spec.chart].filter((f) => !f.showIf || f.showIf(spec));
  const groups = (['data', 'mapping', 'options'] as Group[]).map((g) => [g, fields.filter((f) => f.group === g)] as const).filter(([, fs]) => fs.length);
  const range = (spec.range ?? {}) as { last?: string; start?: string; end?: string };
  const mode = rangeMode(spec.range, customRange);
  const needsCluster = usesCluster(spec);
  const known = clusters.some((c) => c.name === spec.cluster);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <span className="text-xs text-muted-foreground">유형</span>
        <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="차트 유형">
          {CHARTS.map((c) => (
            <button key={c.chart} type="button" role="radio" aria-checked={c.chart === spec.chart} title={`${c.question}\n데이터: ${c.needs}`}
              className={cn(chip(c.chart === spec.chart, 'sm'), 'whitespace-nowrap py-1.5 text-left')} onClick={() => { if (c.chart !== spec.chart) setChart(c.chart); }}>
              {c.name}
            </button>
          ))}
        </div>
      </div>

      <section className="space-y-3">
        <Row id={fid('title')} label="제목" errors={err('title')}>
          <TextInput id={fid('title')} value={spec.title} onChange={(x) => set('title', x ?? '')} />
        </Row>
        <Row id={fid('subtitle')} label="부제" errors={err('subtitle')}>
          <TextInput id={fid('subtitle')} value={spec.subtitle} onChange={(x) => set('subtitle', x)} optional />
        </Row>
        {needsCluster && (
          <Row id={fid('cluster')} label="클러스터" help="여는 사람의 클러스터 권한으로 조회합니다" errors={err('cluster')}>
            <select id={fid('cluster')} className={INPUT} value={known ? spec.cluster : ''} onChange={(e) => set('cluster', e.target.value)}>
              {!known && <option value="" disabled>{spec.cluster ? `${spec.cluster} (등록 안 됨)` : '선택'}</option>}
              {clusters.map((c) => (
                <option key={c.id} value={c.name}>{c.name}{!c.prometheus ? ' · Prometheus 꺼짐' : ''}{!c.kubeconfig ? ' · kubeconfig 없음' : ''}</option>
              ))}
            </select>
          </Row>
        )}
        {needsCluster && (usesPrometheus(spec) || !usesNodeMetrics(spec)) && (
          <Row id={fid('namespaces')} label="네임스페이스" help="쉼표로 구분 · 비우면 전체. PromQL 의 $namespace 가 이 값으로 바뀝니다" errors={err('namespaces')}>
            {tagsInput('namespaces', '비우면 전체')}
          </Row>
        )}
        <Row id={fid('range')} label="기간" help={mode === 'absolute' ? '저장한 차트를 열 때도 이 기간 그대로' : '저장한 차트를 열 때마다 그 시각 기준으로 다시 계산'} errors={err('range')}>
          <select
            id={fid('range')}
            className={INPUT}
            value={mode}
            onChange={(e) => {
              const v = e.target.value;
              setCustomRange(v === 'custom');
              if (v === 'absolute') {
                const end = new Date();
                end.setSeconds(0, 0);
                set('range', { start: new Date(+end - 24 * 3600_000).toISOString(), end: end.toISOString() });
              } else if (v === 'custom') set('range', { last: range.last ?? '3d' });
              else set('range', { last: v });
            }}
          >
            {RANGE_PRESETS.map((p) => <option key={p.last} value={p.last}>{p.label}</option>)}
            <option value="custom">직접 입력</option>
            <option value="absolute">고정 기간</option>
          </select>
          {mode === 'custom' && (
            <input aria-label="최근 기간 (예: 3d, 12h, 90m)" className={cn(INPUT, 'font-mono text-xs')} placeholder="3d · 12h · 90m" value={range.last ?? ''} onChange={(e) => set('range.last', e.target.value.trim())} />
          )}
          {mode === 'absolute' && (
            <div className="grid grid-cols-2 gap-1">
              <input type="datetime-local" aria-label="시작" className={INPUT} value={toLocal(range.start)} onChange={(e) => set('range.start', fromLocal(e.target.value))} />
              <input type="datetime-local" aria-label="끝" className={INPUT} value={toLocal(range.end)} onChange={(e) => set('range.end', fromLocal(e.target.value))} />
            </div>
          )}
        </Row>
      </section>

      {groups.map(([g, fs]) => (
        <section key={g} className="space-y-3 border-t border-border pt-3">
          <h3 className="text-xs font-semibold text-foreground">{GROUP_LABEL[g]}</h3>
          {fs.map((f) => <div key={f.path}>{control(f)}</div>)}
        </section>
      ))}
    </div>
  );
}
