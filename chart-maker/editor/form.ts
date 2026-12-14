/** 스펙 입력 양식 — FIELDS 정의를 DOM 으로 */
import type { ChartSpec } from '../src/core/spec';
import { CHARTS, FIELDS, GROUP_LABEL, RANGE_PRESETS, type Field, type Group } from '../src/editor/fields';
import { getAt } from '../src/editor/path';
import type { LabelProbe } from './backend';

type Attrs = Record<string, string | number | boolean | undefined | ((ev: Event) => void)>;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (k === 'value') (el as HTMLInputElement).value = String(v);
    else if (k === 'checked') (el as HTMLInputElement).checked = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c != null && c !== false) el.append(c);
  return el;
}

export interface ProbeState {
  loading?: boolean;
  error?: string;
  result?: LabelProbe;
  /** 확인했을 때의 쿼리 — 쿼리가 바뀌면 결과를 흐리게 */
  expr?: string;
}

export interface FormEnv {
  spec: ChartSpec;
  set(path: string, value: unknown): void;
  setChart(chart: ChartSpec['chart']): void;
  probe(exprPath: string): void;
  probes: Map<string, ProbeState>;
  canProbe: boolean;
  docSources: string[];
}

const fid = (path: string) => `f-${path.replace(/[^a-zA-Z0-9]/g, '-')}`;

/** 차트 유형 아이콘 (작은 선 그림) */
const ICONS: Record<ChartSpec['chart'], string> = {
  gantt: '<rect x="3" y="5" width="10" height="3" rx="1"/><rect x="9" y="11" width="11" height="3" rx="1"/><rect x="5" y="17" width="8" height="3" rx="1"/>',
  candlestick: '<path d="M6 3v18M12 6v14M18 4v12" stroke-width="1.5"/><rect x="4" y="7" width="4" height="8" rx=".5"/><rect x="10" y="10" width="4" height="6" rx=".5"/><rect x="16" y="6" width="4" height="6" rx=".5"/>',
  dualAxis: '<rect x="4" y="12" width="3" height="8"/><rect x="10" y="8" width="3" height="12"/><rect x="16" y="10" width="3" height="10"/><path d="M3 9l6-4 6 3 6-5" fill="none" stroke-width="1.8"/>',
  residual: '<path d="M3 12h18" stroke-width="1.5"/><circle cx="6" cy="9" r="1.6"/><circle cx="9" cy="14" r="1.6"/><circle cx="13" cy="10" r="1.6"/><circle cx="16" cy="15" r="1.6"/><circle cx="19" cy="5" r="1.6"/>',
  horizon: '<path d="M3 8c3-3 5 1 8-1s5-3 10 0v2H3z"/><path d="M3 15c3-2 6 1 9-1s5-2 9 0v3H3z" opacity=".55"/>',
  dendrogram: '<path d="M4 12h4M8 6v12M8 6h5M8 18h5M13 4v4M13 16v4M13 4h7M13 8h7M13 16h7M13 20h7" fill="none" stroke-width="1.6"/>',
  arc: '<path d="M4 18a5 5 0 0 1 10 0M8 18a6 6 0 0 1 12 0M4 18a8 8 0 0 1 16 0" fill="none" stroke-width="1.6"/><circle cx="4" cy="18" r="1.6"/><circle cx="8" cy="18" r="1.6"/><circle cx="14" cy="18" r="1.6"/><circle cx="20" cy="18" r="1.6"/>',
  chord: '<circle cx="12" cy="12" r="8" fill="none" stroke-width="2"/><path d="M6 8c4 4 8 4 12 0M7 17c3-5 7-5 10-1" fill="none" stroke-width="1.6"/>',
  cartogram: '<circle cx="7" cy="9" r="3"/><circle cx="16" cy="8" r="4.5"/><circle cx="11" cy="17" r="2.5"/>',
};
export const chartIcon = (c: ChartSpec['chart']) => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor" stroke="currentColor" stroke-width="0">${ICONS[c]}</svg>`;

function wrap(f: { path: string; label: string; help?: string }, control: Node, extra?: Node | null, labelFor = true) {
  return h(
    'div',
    { class: 'field', 'data-path': f.path },
    labelFor ? h('label', { for: fid(f.path) }, f.label) : h('div', { class: 'flabel', id: `${fid(f.path)}-l` }, f.label),
    control,
    extra ?? null,
    f.help ? h('p', { class: 'help' }, f.help) : null,
    h('p', { class: 'err', role: 'alert' }),
  );
}

function textControl(env: FormEnv, f: { path: string; optional?: boolean; mono?: boolean; placeholder?: string; suggestions?: string[] }) {
  const listId = f.suggestions ? `${fid(f.path)}-dl` : undefined;
  const input = h('input', {
    id: fid(f.path),
    type: 'text',
    class: f.mono ? 'mono' : undefined,
    value: (getAt(env.spec, f.path) as string | undefined) ?? '',
    placeholder: f.placeholder,
    list: listId,
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: (e) => {
      const v = (e.target as HTMLInputElement).value;
      env.set(f.path, v === '' && f.optional ? undefined : v);
    },
  });
  if (!f.suggestions) return input;
  return h('div', {}, input, h('datalist', { id: listId }, ...f.suggestions.map((s) => h('option', { value: s }))));
}

function promqlControl(env: FormEnv, f: Extract<Field, { kind: 'promql' }>) {
  const ta = h('textarea', {
    id: fid(f.path),
    class: 'mono',
    rows: 3,
    spellcheck: 'false',
    value: (getAt(env.spec, f.path) as string | undefined) ?? '',
    oninput: (e) => {
      const v = (e.target as HTMLTextAreaElement).value;
      env.set(f.path, v.trim() === '' && f.optional ? undefined : v);
    },
  });
  const btn = h(
    'button',
    {
      type: 'button',
      class: 'btn sm',
      'data-probe': f.path,
      disabled: !env.canProbe,
      title: env.canProbe ? '이 쿼리를 한 번 실행해 결과 라벨을 확인합니다' : '서버에 연결됐을 때 쓸 수 있습니다',
      onclick: () => env.probe(f.path),
    },
    '결과 라벨 확인',
  );
  const status = h('span', { class: 'probe-status', 'data-probe-status': f.path, 'aria-live': 'polite' });
  return wrap(f, ta, h('div', { class: 'row' }, btn, status));
}

function numberControl(env: FormEnv, f: Extract<Field, { kind: 'number' }>) {
  const cur = getAt(env.spec, f.path) as number | undefined;
  return h('input', {
    id: fid(f.path),
    type: 'number',
    inputmode: 'decimal',
    value: cur ?? '',
    min: f.min,
    max: f.max,
    step: f.step ?? 1,
    placeholder: f.optional ? '비움' : undefined,
    oninput: (e) => {
      const raw = (e.target as HTMLInputElement).value;
      // 빈 칸은 지워서 기본값이 들어가거나(선택 항목) "필수" 오류로 보이게
      env.set(f.path, raw === '' ? undefined : Number(raw));
    },
  });
}

function selectControl(env: FormEnv, f: Extract<Field, { kind: 'select' }>) {
  const cur = getAt(env.spec, f.path);
  const numeric = typeof f.options[0]?.value === 'number';
  const opts = [...f.options];
  // 저장된 스펙에 목록 밖 값이 있으면(예: stepSec 600) 그대로 보여 준다
  if (cur != null && !opts.some((o) => o.value === cur)) opts.push({ value: cur as string | number, label: `${cur} (직접 지정)` });
  return h(
    'select',
    {
      id: fid(f.path),
      onchange: (e) => {
        const v = (e.target as HTMLSelectElement).value;
        env.set(f.path, numeric ? Number(v) : v);
      },
    },
    ...opts.map((o) => h('option', { value: o.value, selected: o.value === cur ? true : undefined }, o.label)),
  );
}

function checksControl(env: FormEnv, f: Extract<Field, { kind: 'checks' }>) {
  const cur = (getAt(env.spec, f.path) as string[] | undefined) ?? [];
  return h(
    'div',
    { class: 'checks', role: 'group', 'aria-labelledby': `${fid(f.path)}-l` },
    ...f.options.map((o) =>
      h(
        'label',
        { class: 'check' },
        h('input', {
          type: 'checkbox',
          checked: cur.includes(String(o.value)),
          onchange: (e) => {
            const on = (e.target as HTMLInputElement).checked;
            const now = (getAt(env.spec, f.path) as string[] | undefined) ?? [];
            const next = f.options.map((x) => String(x.value)).filter((v) => (v === o.value ? on : now.includes(v)));
            env.set(f.path, next);
          },
        }),
        o.label,
      ),
    ),
  );
}

function tagsControl(env: FormEnv, f: { path: string; placeholder?: string }) {
  const cur = (getAt(env.spec, f.path) as string[] | undefined) ?? [];
  return h('input', {
    id: fid(f.path),
    type: 'text',
    value: cur.join(', '),
    placeholder: f.placeholder,
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: (e) => {
      const list = (e.target as HTMLInputElement).value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      env.set(f.path, list);
    },
  });
}

function labelControl(env: FormEnv, f: Extract<Field, { kind: 'label' }>) {
  const input = textControl(env, { path: f.path, mono: true });
  const chips = h('div', { class: 'chips', 'data-chips-for': f.probe, 'data-chips-path': f.path });
  return wrap(f, input, chips);
}

/** 프로브 결과로 라벨 고르기 칩·상태 문구 갱신 */
export function applyProbes(form: HTMLElement, env: FormEnv) {
  for (const status of form.querySelectorAll<HTMLElement>('[data-probe-status]')) {
    const path = status.dataset.probeStatus!;
    const p = env.probes.get(path);
    const stale = p?.expr != null && p.expr !== getAt(env.spec, path);
    status.className = `probe-status${p?.error ? ' bad' : ''}${stale ? ' stale' : ''}`;
    status.textContent = p?.loading
      ? '실행 중…'
      : p?.error
        ? p.error
        : p?.result
          ? `시계열 ${p.result.series.toLocaleString('ko-KR')}개 · 라벨 ${p.result.labels.length}개${stale ? ' (쿼리 바뀜 — 다시 확인)' : ''}`
          : '';
  }
  const focused = document.activeElement as HTMLElement | null;
  const refocus = focused?.classList.contains('chip') ? `${focused.parentElement?.dataset.chipsPath}|${focused.dataset.label}` : null;
  for (const box of form.querySelectorAll<HTMLElement>('[data-chips-for]')) {
    const probePath = box.dataset.chipsFor!;
    const target = box.dataset.chipsPath!;
    const p = env.probes.get(probePath);
    box.replaceChildren();
    const cur = getAt(env.spec, target) as string | undefined;
    if (!p?.result) {
      if (env.canProbe) box.append(h('span', { class: 'hint' }, '위 쿼리에서 "결과 라벨 확인" 을 누르면 고를 수 있습니다'));
      continue;
    }
    if (p.result.labels.length === 0) {
      box.append(h('span', { class: 'hint bad' }, '쿼리 결과가 비어 있거나 라벨이 없습니다'));
      continue;
    }
    for (const l of p.result.labels) {
      box.append(
        h(
          'button',
          {
            type: 'button',
            class: `chip${l.name === cur ? ' on' : ''}`,
            'data-label': l.name,
            'aria-pressed': l.name === cur ? 'true' : 'false',
            title: `값 ${l.distinct >= 1000 ? '1000개 이상' : `${l.distinct}개`} · 예: ${l.examples.join(', ')}`,
            onclick: () => {
              const input = form.querySelector<HTMLInputElement>(`#${fid(target)}`);
              if (input) input.value = l.name;
              env.set(target, l.name);
            },
          },
          l.name,
          h('span', { class: 'n' }, l.distinct >= 1000 ? '1000+' : String(l.distinct)),
        ),
      );
    }
    if (cur && !p.result.labels.some((l) => l.name === cur)) {
      box.append(h('span', { class: 'hint bad' }, `⚠ 쿼리 결과에 "${cur}" 라벨이 없습니다`));
    }
    if (refocus?.startsWith(`${target}|`)) box.querySelector<HTMLElement>(`.chip[data-label="${CSS.escape(refocus.slice(target.length + 1))}"]`)?.focus();
  }
}

function variantControl(env: FormEnv, f: Extract<Field, { kind: 'variant' }>) {
  const cur = getAt(env.spec, `${f.path}.kind`);
  return h(
    'div',
    { class: 'seg', role: 'radiogroup', 'aria-labelledby': `${fid(f.path)}-l` },
    ...f.options.map((o) =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': o.value === cur ? 'true' : 'false',
          onclick: () => {
            if (o.value === cur) return;
            env.set(f.path, structuredClone(o.initial));
          },
        },
        o.label,
      ),
    ),
  );
}

function refLinesControl(env: FormEnv, f: Extract<Field, { kind: 'refLines' }>) {
  type Line = { label: string; expr?: string; value?: number };
  // 핸들러는 렌더 시점 배열이 아니라 최신 스펙을 읽는다 (아니면 다른 줄에서 고친 이름 · 값이 삭제 · 종류 변경 때 되돌아감)
  const current = () => (getAt(env.spec, f.path) as Line[] | undefined) ?? [];
  const lines = current();
  const setLines = (next: Line[]) => env.set(f.path, next);
  const rows = lines.map((line, i) => {
    const byValue = refKind(line, i) === 'v';
    return h(
      'div',
      { class: 'refline', 'data-path': `${f.path}.${i}` },
      h('div', { class: 'row' },
        h('input', {
          type: 'text',
          'aria-label': `기준선 ${i + 1} 이름`,
          'data-key': 'label',
          value: line.label,
          placeholder: '이름',
          oninput: (e) => env.set(`${f.path}.${i}.label`, (e.target as HTMLInputElement).value),
        }),
        h(
          'select',
          {
            'aria-label': `기준선 ${i + 1} 값 종류`,
            onchange: (e) => {
              const kind = (e.target as HTMLSelectElement).value;
              const next = [...current()];
              const label = next[i]?.label ?? line.label;
              next[i] = kind === 'value' ? { label, value: 0 } : { label };
              refKinds[i] = kind === 'value' ? 'v' : 'e';
              setLines(next);
            },
          },
          h('option', { value: 'value', selected: byValue ? true : undefined }, '고정값'),
          h('option', { value: 'expr', selected: !byValue ? true : undefined }, 'PromQL'),
        ),
        h('button', { type: 'button', class: 'btn sm ghost', 'aria-label': `기준선 ${i + 1} 삭제`, onclick: () => {
          refKinds.splice(i, 1);
          setLines(current().filter((_, j) => j !== i));
        } }, '삭제'),
      ),
      byValue
        ? h('input', {
            type: 'number',
            'aria-label': `기준선 ${i + 1} 값`,
            value: line.value ?? '',
            step: 'any',
            oninput: (e) => {
              const raw = (e.target as HTMLInputElement).value;
              refKinds[i] = 'v';
              env.set(`${f.path}.${i}.value`, raw === '' ? undefined : Number(raw));
            },
          })
        : h('textarea', {
            class: 'mono',
            rows: 2,
            spellcheck: 'false',
            'aria-label': `기준선 ${i + 1} PromQL`,
            value: line.expr ?? '',
            oninput: (e) => {
              const v = (e.target as HTMLTextAreaElement).value;
              env.set(`${f.path}.${i}.expr`, v.trim() === '' ? undefined : v);
            },
          }),
      h('p', { class: 'err', role: 'alert' }),
    );
  });
  return h(
    'div',
    { class: 'reflines' },
    ...rows,
    h('button', { type: 'button', class: 'btn sm', onclick: () => {
      refKinds[current().length] = 'v';
      setLines([...current(), { label: `기준선 ${current().length + 1}`, value: 0 }]);
    } }, '+ 기준선 추가'),
  );
}

function jsonControl(env: FormEnv, f: Extract<Field, { kind: 'json' }>) {
  const cur = getAt(env.spec, f.path);
  const ta = h('textarea', {
    id: fid(f.path),
    class: 'mono',
    rows: 3,
    spellcheck: 'false',
    placeholder: f.placeholder,
    value: cur && Object.keys(cur as object).length ? JSON.stringify(cur, null, 1) : '',
    oninput: (e) => {
      const el = e.target as HTMLTextAreaElement;
      const err = el.closest('.field')!.querySelector<HTMLElement>('.err')!;
      const raw = el.value.trim();
      try {
        env.set(f.path, raw === '' ? {} : JSON.parse(raw));
        el.removeAttribute('aria-invalid');
        err.dataset.local = '';
        err.textContent = '';
      } catch {
        el.setAttribute('aria-invalid', 'true');
        err.dataset.local = '1';
        err.textContent = 'JSON 형식이 아닙니다';
      }
    },
  });
  return ta;
}

function fieldEl(env: FormEnv, f: Field): HTMLElement | null {
  if (f.showIf && !f.showIf(env.spec)) return null;
  switch (f.kind) {
    case 'text':
      return wrap(f, textControl(env, f));
    case 'promql':
      return promqlControl(env, f);
    case 'number':
      return wrap(f, numberControl(env, f));
    case 'select': {
      // 문서 원천: 서버에 설정 안 된 원천은 표시
      if (f.path.endsWith('docs.source')) {
        const el = wrap(f, selectControl(env, f));
        const cur = getAt(env.spec, f.path) as string;
        if (!env.docSources.includes(cur)) {
          el.insertBefore(h('p', { class: 'help bad' }, `⚠ 서버에 ${cur === 'git' ? 'Git 문서 저장소' : cur === 'pep' ? 'PEP 지식 허브' : 'Confluence'} 원천이 설정돼 있지 않습니다`), el.querySelector('.err'));
        }
        return el;
      }
      return wrap(f, selectControl(env, f));
    }
    case 'checks':
      return wrap(f, checksControl(env, f), null, false);
    case 'toggle':
      return h(
        'div',
        { class: 'field', 'data-path': f.path },
        h(
          'label',
          { class: 'check' },
          h('input', { id: fid(f.path), type: 'checkbox', checked: Boolean(getAt(env.spec, f.path)), onchange: (e) => env.set(f.path, (e.target as HTMLInputElement).checked) }),
          f.label,
        ),
        f.help ? h('p', { class: 'help' }, f.help) : null,
        h('p', { class: 'err', role: 'alert' }),
      );
    case 'tags':
      return wrap(f, tagsControl(env, f));
    case 'label':
      return labelControl(env, f);
    case 'variant':
      return wrap(f, variantControl(env, f), null, false);
    case 'refLines':
      return wrap(f, refLinesControl(env, f), null, false);
    case 'json':
      return wrap(f, jsonControl(env, f));
  }
}

/** 기간을 "직접 입력" 으로 고른 상태 — 선택지와 같은 값(24h)을 쳐도 입력칸을 유지 */
let customRange = false;
// 고정값 칸을 지우는 중에는 value 도 expr 도 없다 — 그때 PromQL 칸으로 바뀌지 않게 줄마다 고른 종류를 기억
let refKinds: ('v' | 'e')[] = [];
function refKind(line: { expr?: string; value?: number } | undefined, i: number): 'v' | 'e' {
  if (line?.value != null) return 'v';
  if (line?.expr != null) return 'e';
  return refKinds[i] ?? 'e';
}
/** 다른 차트를 불러올 때 */
export function resetFormState() {
  customRange = false;
  refKinds = [];
}
function rangeMode(spec: ChartSpec): string {
  const r = (spec.range ?? {}) as { last?: string };
  if (r.last == null) return 'absolute';
  if (customRange) return 'custom';
  return RANGE_PRESETS.some((p) => p.last === r.last) ? r.last : 'custom';
}

function rangeField(env: FormEnv) {
  const r = (env.spec.range ?? {}) as { last?: string; start?: string; end?: string };
  const preset = rangeMode(env.spec);
  const toLocal = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(+d)) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const fromLocal = (v: string) => (v ? new Date(v).toISOString() : '');
  const sel = h(
    'select',
    {
      id: fid('range'),
      onchange: (e) => {
        const v = (e.target as HTMLSelectElement).value;
        customRange = v === 'custom';
        if (v === 'absolute') {
          const end = new Date();
          end.setSeconds(0, 0);
          env.set('range', { start: new Date(+end - 24 * 3600_000).toISOString(), end: end.toISOString() });
        } else if (v === 'custom') env.set('range', { last: r.last ?? '3d' });
        else env.set('range', { last: v });
      },
    },
    ...RANGE_PRESETS.map((p) => h('option', { value: p.last, selected: preset === p.last ? true : undefined }, p.label)),
    h('option', { value: 'custom', selected: preset === 'custom' ? true : undefined }, '최근 … (직접 입력)'),
    h('option', { value: 'absolute', selected: preset === 'absolute' ? true : undefined }, '고정 기간'),
  );
  let extra: HTMLElement | null = null;
  if (preset === 'custom') {
    extra = h('input', {
      type: 'text',
      class: 'mono',
      'aria-label': '최근 기간 (예: 3d, 12h, 90m)',
      value: r.last ?? '',
      placeholder: '예: 3d, 12h, 90m',
      oninput: (e) => env.set('range.last', (e.target as HTMLInputElement).value.trim()),
    });
  } else if (preset === 'absolute') {
    extra = h(
      'div',
      { class: 'row two' },
      h('input', { type: 'datetime-local', 'aria-label': '시작', value: toLocal(r.start), oninput: (e) => env.set('range.start', fromLocal((e.target as HTMLInputElement).value)) }),
      h('input', { type: 'datetime-local', 'aria-label': '끝', value: toLocal(r.end), oninput: (e) => env.set('range.end', fromLocal((e.target as HTMLInputElement).value)) }),
    );
  }
  const help = preset === 'absolute' ? '저장한 차트를 열 때도 이 기간을 그대로 봅니다' : '저장한 차트를 열 때마다 그 시각 기준으로 다시 계산합니다';
  return wrap({ path: 'range', label: '기간', help }, h('div', { class: 'stack' }, sel, extra));
}

/** 양식 전체 */
export function buildForm(env: FormEnv): HTMLElement {
  const spec = env.spec;
  const picker = h(
    'div',
    { class: 'types', role: 'radiogroup', 'aria-label': '차트 유형' },
    ...CHARTS.map((c) => {
      const on = c.chart === spec.chart;
      const b = h(
        'button',
        { type: 'button', role: 'radio', class: 'type', 'aria-checked': on ? 'true' : 'false', tabindex: on ? 0 : -1, 'data-chart': c.chart, title: `${c.question} — ${c.needs}`, onclick: () => env.setChart(c.chart) },
        h('span', { class: 'ico' }),
        h('span', { class: 'tname' }, c.name),
      );
      (b.querySelector('.ico') as HTMLElement).innerHTML = chartIcon(c.chart);
      return b;
    }),
  );
  // 방향키로 유형 이동 (radiogroup 관례)
  picker.addEventListener('keydown', (e) => {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const i = CHARTS.findIndex((c) => c.chart === spec.chart);
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    const next = CHARTS[(i + d + CHARTS.length) % CHARTS.length]!.chart;
    env.setChart(next);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.type[data-chart="${next}"]`)?.focus());
  });
  const info = CHARTS.find((c) => c.chart === spec.chart)!;

  const groups: Record<Group, HTMLElement[]> = { data: [], mapping: [], options: [] };
  for (const f of FIELDS[spec.chart]) {
    const el = fieldEl(env, f);
    if (el) groups[f.group].push(el);
  }

  const section = (n: number, title: string, ...kids: (Node | null)[]) => h('section', { class: 'sec' }, h('h2', {}, h('span', { class: 'step' }, String(n)), title), ...kids);

  const form = h(
    'form',
    { class: 'form', novalidate: true, onsubmit: (e) => e.preventDefault() },
    h('div', { class: 'issues', role: 'alert', 'aria-live': 'polite' }),
    section(1, '차트 유형', picker, h('p', { class: 'typeinfo' }, h('b', {}, info.question), h('br'), `필요한 데이터: ${info.needs}`)),
    section(
      2,
      '기본',
      wrap({ path: 'title', label: '제목' }, textControl(env, { path: 'title' })),
      wrap({ path: 'subtitle', label: '부제목' }, textControl(env, { path: 'subtitle', optional: true, placeholder: '선택' })),
      h('div', { class: 'row two' },
        wrap({ path: 'cluster', label: '클러스터 이름' }, textControl(env, { path: 'cluster' })),
        wrap({ path: 'namespaces', label: '네임스페이스', help: '쉼표로 구분. 비우면 클러스터 전체라 전체 조회 권한이 있어야 합니다' }, tagsControl(env, { path: 'namespaces', placeholder: '비우면 클러스터 전체' })),
      ),
      rangeField(env),
    ),
    ...(['data', 'mapping', 'options'] as Group[])
      .filter((g) => groups[g].length)
      .map((g, i) => section(3 + i, GROUP_LABEL[g], ...groups[g])),
  );
  applyProbes(form, env);
  return form;
}

/** 검증 오류를 필드 아래에 (필드가 없는 오류는 맨 위 목록에) */
export function applyIssues(form: HTMLElement, issues: { path: string; field: string | null; message: string }[]) {
  const next = new Map<HTMLElement, string[]>();
  const nameIssue = new Set<HTMLElement>();
  const valueIssue = new Set<HTMLElement>();
  const orphan: string[] = [];
  for (const is of issues) {
    // 기준선처럼 줄 단위 경로가 있으면 그 줄에, 아니면 필드에
    const line = form.querySelector<HTMLElement>(`.refline[data-path="${is.path.split('.').slice(0, 2).join('.')}"]`);
    const box = line ?? (is.field ? form.querySelector<HTMLElement>(`.field[data-path="${is.field}"]`) : null);
    const err = box?.querySelector<HTMLElement>(':scope > .err');
    if (!err) {
      orphan.push(`${is.path || '스펙'}: ${is.message}`);
      continue;
    }
    if (line) (is.path.split('.')[2] === 'label' ? nameIssue : valueIssue).add(err);
    const list = next.get(err) ?? [];
    if (!list.includes(is.message)) list.push(is.message);
    next.set(err, list);
  }
  for (const err of form.querySelectorAll<HTMLElement>('.err')) {
    if (err.dataset.local === '1') continue;
    const text = (next.get(err) ?? []).join(' · ');
    // 같은 문구를 다시 넣으면 role=alert 가 입력할 때마다 다시 읽힌다
    if (err.textContent !== text) err.textContent = text;
    // 기준선 줄은 이름 칸과 값 칸을 따로 표시한다 (값이 없다는 오류에 이름 칸이 빨개지지 않게)
    if (err.parentElement?.classList.contains('refline')) {
      const name = err.parentElement.querySelector('[data-key="label"]');
      const value = err.parentElement.querySelector(':scope > input, :scope > textarea');
      for (const [el, bad] of [[name, nameIssue.has(err)], [value, valueIssue.has(err)]] as const) {
        if (bad) el?.setAttribute('aria-invalid', 'true');
        else el?.removeAttribute('aria-invalid');
      }
      continue;
    }
    const control = err.parentElement?.querySelector(':scope > input, :scope > textarea, :scope > select, :scope > * > input, :scope > * > textarea, :scope > * > select');
    if (!control) continue;
    if (text) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
  }
  const top = form.querySelector<HTMLElement>('.issues')!;
  top.replaceChildren(...(orphan.length ? [h('b', {}, '고칠 항목'), h('ul', {}, ...orphan.map((o) => h('li', {}, o)))] : []));
  top.hidden = orphan.length === 0;
}

/** showIf · 변형 · 기준선 수처럼 양식 모양을 바꾸는 상태 */
export function structureKey(spec: ChartSpec): string {
  if (!FIELDS[spec.chart]) return 'invalid';
  const shown = FIELDS[spec.chart].map((f) => (f.showIf ? (f.showIf(spec) ? 1 : 0) : 1)).join('');
  const variants = FIELDS[spec.chart]
    .filter((f) => f.kind === 'variant')
    .map((f) => String(getAt(spec, `${f.path}.kind`)))
    .join(',');
  const refs = ((getAt(spec, 'referenceLines') as { expr?: string; value?: number }[] | undefined) ?? []).map((r, i) => refKind(r, i)).join('');
  const range = rangeMode(spec);
  const docs = JSON.stringify(getAt(spec, 'docs.source') ?? getAt(spec, 'source.docs.source') ?? '');
  return `${spec.chart}|${shown}|${variants}|${refs}|${range}|${docs}`;
}
