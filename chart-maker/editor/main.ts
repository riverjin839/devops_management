/**
 * Chart Maker 편집 화면
 *  유형 선택 → 기본 · 데이터 · 필드 매핑 · 옵션 입력 → 미리보기(샘플 / 실데이터) → 저장(버전) · 이력 비교 · 되돌리기
 */
import { ChartSpec, renderChart, type ChartHandle } from '../src/index';
import { chartInfo, fieldForIssue, switchChart, template, type ChartKind } from '../src/editor/fields';
import { diffPaths, getAt, setAt } from '../src/editor/path';
import { ApiError, connect, type Backend, type Detail, type Summary } from './backend';
import { applyIssues, applyProbes, buildForm, chartIcon, h, resetFormState, structureKey, type FormEnv, type ProbeState } from './form';
import { sampleFor } from './samples';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/* ───────────── 상태 ───────────── */

let backend: Backend;
/** 편집 중인 스펙 (검증 전이라 형식이 어긋날 수 있음) */
let draft: ChartSpec;
/** 저장된 차트를 편집 중이면 그 정보 */
let saved: Detail | null = null;
/** 변경 여부 판단 기준 (정규화한 JSON) */
let baseline = '';
/** 저장 안 한 새 차트에서 유형을 오갈 때 입력값 보존 */
const drafts = new Map<ChartKind, ChartSpec>();
let mode: 'sample' | 'live' = 'sample';
const probes = new Map<string, ProbeState>();
let formEl: HTMLElement | null = null;
let formKey = '';
let handle: ChartHandle<unknown> | null = null;
let renderedKey = '';
let liveAt: Date | null = null;
let jsonEditing = false;
/** 불러온 이전 버전 번호 (저장 전까지 안내) */
let loadedFrom: number | null = null;

const fmtTime = new Intl.DateTimeFormat('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const when = (iso: string) => fmtTime.format(new Date(iso));

/* ───────────── 검증 ───────────── */

function check() {
  const r = ChartSpec.safeParse(draft);
  const issues = r.success
    ? []
    : r.error.issues.map((i) => {
        const path = i.path.join('.');
        return { path, field: fieldForIssue(draft.chart, path), message: i.message };
      });
  return { ok: r.success, spec: r.success ? r.data : null, issues };
}
const norm = (s: unknown) => {
  const r = ChartSpec.safeParse(s);
  return JSON.stringify(r.success ? r.data : s);
};
const isDirty = () => norm(draft) !== baseline;

/* ───────────── 양식 ───────────── */

const env = (): FormEnv => ({
  // 양식 이벤트가 늘 최신 스펙을 읽도록 (스냅샷이면 연속 입력 때 이전 값으로 되돌아감)
  get spec() {
    return draft;
  },
  set,
  setChart,
  probe: runProbe,
  probes,
  canProbe: !!backend.probe,
  docSources: backend.meta.docSources,
});

function renderForm() {
  const active = document.activeElement as HTMLInputElement | null;
  const focusId = active?.id;
  const sel = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
  const scroll = $('panel').scrollTop;
  formEl = buildForm(env());
  $('panel').replaceChildren(formEl);
  formKey = structureKey(draft);
  $('panel').scrollTop = scroll;
  if (focusId) {
    const el = document.getElementById(focusId) as HTMLInputElement | null;
    if (el) {
      el.focus({ preventScroll: true });
      if (sel && el.setSelectionRange && sel[0] != null) {
        try {
          el.setSelectionRange(sel[0], sel[1] ?? sel[0]);
        } catch {
          /* number 입력 등 */
        }
      }
    }
  }
}

function set(path: string, value: unknown) {
  draft = setAt(draft, path, value);
  changed();
}

function setChart(chart: ChartKind) {
  if (chart === draft.chart) return;
  drafts.set(draft.chart, draft);
  const kept = drafts.get(chart);
  draft = kept ? ({ ...kept, cluster: draft.cluster, namespaces: draft.namespaces, range: draft.range } as ChartSpec) : switchChart(draft, chart);
  probes.clear();
  changed(true);
}

function changed(rebuild = false) {
  if (rebuild || !formEl || structureKey(draft) !== formKey) renderForm();
  const c = check();
  applyIssues(formEl!, c.issues);
  applyProbes(formEl!, env());
  updateHeader(c.issues.length);
  updateJson();
  schedulePreview();
}

/* ───────────── 라벨 확인 (필드 매핑) ───────────── */

async function runProbe(exprPath: string) {
  if (!backend.probe) return;
  const expr = getAt(draft, exprPath) as string | undefined;
  if (!expr?.trim()) {
    probes.set(exprPath, { error: '쿼리를 먼저 입력하세요' });
    applyProbes(formEl!, env());
    return;
  }
  probes.set(exprPath, { loading: true, expr });
  applyProbes(formEl!, env());
  try {
    const result = await backend.probe(expr, draft.namespaces ?? [], draft.range);
    probes.set(exprPath, { result, expr });
  } catch (e) {
    probes.set(exprPath, { error: e instanceof Error ? e.message : String(e), expr });
  }
  applyProbes(formEl!, env());
}

/* ───────────── 미리보기 ───────────── */

let previewTimer = 0;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = window.setTimeout(preview, 180);
}

function showChart(spec: ChartSpec, data: unknown) {
  handle?.destroy();
  $('chart').replaceChildren();
  handle = renderChart($('chart'), spec, data as never) as ChartHandle<unknown>;
}

function previewMessage(kind: 'info' | 'error' | 'stale' | null, text = '', action?: { label: string; onClick: () => void }) {
  const box = $('pv-msg');
  box.className = `pv-msg${kind ? ` ${kind}` : ''}`;
  box.hidden = !kind;
  box.replaceChildren(text, action ? h('button', { type: 'button', class: 'btn sm', onclick: action.onClick }, action.label) : '');
}

function preview() {
  const c = check();
  $('chart').classList.toggle('dim', !c.ok);
  if (!c.ok) {
    // 다른 유형의 이전 차트를 남겨 두면 헷갈리므로 비운다
    if (handle && renderedKey && JSON.parse(renderedKey).chart !== draft.chart) {
      handle.destroy();
      handle = null;
      renderedKey = '';
      $('chart').replaceChildren(h('div', { class: 'placeholder' }, `${chartInfo(draft.chart).name} — 필수 항목을 채우면 미리보기가 그려집니다`));
    }
    previewMessage('error', `스펙 오류 ${c.issues.length}개 — 왼쪽에 표시된 항목을 고치면 다시 그립니다.`);
    return;
  }
  const key = JSON.stringify(c.spec);
  if (mode === 'sample') {
    previewMessage(null);
    if (key === renderedKey) return;
    renderedKey = key;
    // 샘플 간트는 샘플 시각 기준이라, 고정 기간이면 막대가 기간 밖으로 빠진다 → 샘플 미리보기만 상대 기간으로
    const spec = c.spec!.chart === 'gantt' && !('last' in c.spec!.range) ? { ...c.spec!, range: { last: '24h' } } : c.spec!;
    showChart(spec, sampleFor(spec));
    $('pv-state').textContent = '샘플 데이터 — 쿼리 · 기간과 관계없는 예시입니다';
    return;
  }
  // 실데이터: 쿼리 비용이 있어 입력할 때마다 조회하지 않는다
  const stale = key !== renderedKey;
  $('chart').classList.toggle('dim', stale && renderedKey !== '' && JSON.parse(renderedKey).chart !== c.spec!.chart);
  if (stale) previewMessage('stale', renderedKey ? '스펙이 바뀌었습니다.' : '아직 그리지 않았습니다.', { label: '실데이터로 그리기', onClick: loadLive });
  else previewMessage(null);
}

let liveSeq = 0;
async function loadLive() {
  const c = check();
  if (!c.ok || !backend.data) return preview();
  const key = JSON.stringify(c.spec);
  // 조회 중에 다시 누르거나 다른 차트를 열면, 늦게 도착한 이전 응답이 최신 화면을 덮지 않도록
  const seq = ++liveSeq;
  previewMessage('info', '실데이터 조회 중…');
  $('pv-run').setAttribute('disabled', '');
  try {
    const body = await backend.data(c.spec);
    if (seq !== liveSeq || mode !== 'live') return;
    renderedKey = key;
    liveAt = new Date();
    showChart(body.spec, body.data);
    $('chart').classList.remove('dim');
    previewMessage(null);
    $('pv-state').textContent = `실데이터 · ${fmtTime.format(liveAt)} 조회 · 여는 사람의 권한으로 조회됩니다`;
  } catch (e) {
    if (seq !== liveSeq || mode !== 'live') return;
    const err = e as ApiError;
    const extra = err.body?.issues?.length ? ` (${err.body.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' · ')})` : '';
    previewMessage('error', `조회 실패: ${err.message}${extra}`, { label: '다시 시도', onClick: loadLive });
  } finally {
    if (seq === liveSeq) $('pv-run').removeAttribute('disabled');
  }
}

function setMode(next: 'sample' | 'live') {
  mode = next;
  liveSeq++;
  $('pv-run').removeAttribute('disabled');
  for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === next));
  $('pv-run').hidden = next !== 'live';
  renderedKey = '';
  if (next === 'live') {
    $('pv-state').textContent = '실데이터 — "실데이터로 그리기" 를 누르면 조회합니다';
    void loadLive();
  } else preview();
}

/* ───────────── 머리글 · 상태 ───────────── */

function updateHeader(issueCount: number) {
  const dirty = isDirty();
  $('doc-title').textContent = draft.title || '(제목 없음)';
  const ver = saved ? `v${saved.latestVersion}` : '저장 안 됨';
  const parts = [ver];
  if (loadedFrom != null) parts.push(`v${loadedFrom} 내용 불러옴`);
  if (dirty) parts.push('변경 사항 있음');
  if (issueCount) parts.push(`오류 ${issueCount}`);
  $('doc-state').textContent = parts.join(' · ');
  $('doc-state').className = `doc-state${dirty ? ' dirty' : ''}${issueCount ? ' bad' : ''}`;
  $('save').toggleAttribute('disabled', saved != null && !dirty && loadedFrom == null);
  $('save-as').hidden = !saved;
  document.title = `${dirty ? '● ' : ''}${draft.title || 'Chart Maker'} — 편집`;
}

function updateJson() {
  if (jsonEditing) return;
  ($('json') as HTMLTextAreaElement).value = JSON.stringify({ spec: draft }, null, 2);
  $('json-msg').textContent = '';
}

/* ───────────── 불러오기 · 저장 ───────────── */

function load(spec: ChartSpec, detail: Detail | null) {
  saved = detail;
  draft = structuredClone(spec);
  baseline = norm(detail ? detail.spec : spec);
  loadedFrom = null;
  drafts.clear();
  probes.clear();
  resetFormState();
  renderedKey = '';
  jsonEditing = false;
  const url = new URL(location.href);
  if (detail) url.searchParams.set('id', detail.id);
  else url.searchParams.delete('id');
  history.replaceState(null, '', url);
  changed(true);
  renderHistory();
  if (mode === 'live') void loadLive();
}

function confirmDiscard() {
  return !isDirty() || confirm('저장하지 않은 변경 사항이 있습니다. 버리고 계속할까요?');
}

function newChart(chart: ChartKind = 'gantt') {
  if (!confirmDiscard()) return;
  load(template(chart), null);
}

async function openSaved(id: string) {
  try {
    const d = await backend.get(id);
    load(d.spec, d);
  } catch (e) {
    toast(`불러오지 못했습니다: ${(e as Error).message}`, true);
  }
}

function focusFirstIssue() {
  const bad = formEl?.querySelector<HTMLElement>('[aria-invalid="true"]');
  bad?.focus();
  bad?.scrollIntoView({ block: 'center' });
}

function openSave(asNew = false) {
  const c = check();
  if (!c.ok) {
    toast(`저장하기 전에 오류 ${c.issues.length}개를 고쳐 주세요`, true);
    focusFirstIssue();
    return;
  }
  const dlg = $<HTMLDialogElement>('dlg-save');
  dlg.dataset.asNew = asNew || !saved ? '1' : '';
  $('save-title').textContent = asNew || !saved ? '새 차트로 저장' : `v${saved!.latestVersion + 1} 로 저장`;
  $('save-desc').textContent =
    asNew || !saved
      ? `${backend.kind === 'server' ? '서버' : '이 브라우저'}에 새 차트(v1)로 저장합니다.`
      : '이전 버전은 그대로 남고 새 버전이 최신이 됩니다.';
  const msg = $<HTMLInputElement>('save-msg');
  msg.value = loadedFrom != null && !asNew ? `v${loadedFrom} 로 되돌림` : '';
  $('save-err').replaceChildren();
  dlg.showModal();
  msg.focus();
}

let saving = false;
async function doSave() {
  if (saving) return;
  const dlg = $<HTMLDialogElement>('dlg-save');
  const asNew = dlg.dataset.asNew === '1';
  const c = check();
  if (!c.ok) return;
  const message = $<HTMLInputElement>('save-msg').value.trim() || undefined;
  const btn = $('save-ok');
  btn.setAttribute('disabled', '');
  saving = true;
  try {
    const d = asNew || !saved ? await backend.create(c.spec, message) : await backend.update(saved.id, c.spec, saved.latestVersion, message);
    dlg.close();
    saved = d;
    baseline = norm(d.spec);
    loadedFrom = null;
    const url = new URL(location.href);
    url.searchParams.set('id', d.id);
    history.replaceState(null, '', url);
    changed();
    renderHistory();
    toast(`v${d.latestVersion} 저장됨`);
  } catch (e) {
    const err = e as ApiError;
    const box = $('save-err');
    if (err.status === 409) {
      box.replaceChildren(
        h('p', {}, err.message),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn sm', onclick: () => { dlg.dataset.asNew = '1'; void doSave(); } }, '내 편집 내용을 새 차트로 저장'),
          h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { dlg.close(); if (confirm('최신 버전을 불러오면 지금 편집 내용은 사라집니다. 계속할까요?')) void openSaved(saved!.id); } }, '최신 버전 불러오기'),
        ),
      );
    } else box.replaceChildren(h('p', {}, `저장 실패: ${err.message}`));
  } finally {
    saving = false;
    btn.removeAttribute('disabled');
  }
}

/* ───────────── 저장된 차트 목록 ───────────── */

async function openList() {
  const dlg = $<HTMLDialogElement>('dlg-open');
  const list = $('open-list');
  list.replaceChildren(h('p', { class: 'muted' }, '불러오는 중…'));
  dlg.showModal();
  let items: Summary[] = [];
  try {
    items = await backend.list();
  } catch (e) {
    list.replaceChildren(h('p', { class: 'bad' }, `목록을 불러오지 못했습니다: ${(e as Error).message}`));
    return;
  }
  const q = $<HTMLInputElement>('open-q');
  q.value = '';
  const draw = () => {
    const needle = q.value.trim().toLowerCase();
    const shown = items.filter((s) => !needle || s.title.toLowerCase().includes(needle) || chartInfo(s.chart).name.includes(needle));
    if (!items.length) return list.replaceChildren(h('p', { class: 'muted' }, '저장된 차트가 없습니다.'));
    if (!shown.length) return list.replaceChildren(h('p', { class: 'muted' }, '검색 결과가 없습니다.'));
    list.replaceChildren(
      ...shown.map((s) => {
        const ico = h('span', { class: 'ico' });
        ico.innerHTML = chartIcon(s.chart);
        const mine = s.createdBy === backend.meta.user;
        return h(
          'div',
          { class: `item${saved?.id === s.id ? ' current' : ''}` },
          h(
            'button',
            { type: 'button', class: 'item-main', onclick: () => { if (saved?.id !== s.id && !confirmDiscard()) return; dlg.close(); void openSaved(s.id); } },
            ico,
            h('span', { class: 'item-text' },
              h('b', {}, s.title),
              h('span', { class: 'muted' }, `${chartInfo(s.chart).name} · v${s.latestVersion} · ${when(s.updatedAt)} · ${s.updatedBy}`),
            ),
          ),
          mine
            ? h('button', {
                type: 'button',
                class: 'btn sm ghost',
                'aria-label': `${s.title} 삭제`,
                onclick: async () => {
                  if (!confirm(`"${s.title}" 과 모든 버전을 삭제할까요?`)) return;
                  try {
                    await backend.remove(s.id);
                    items = items.filter((x) => x.id !== s.id);
                    if (saved?.id === s.id) {
                      saved = null;
                      baseline = '';
                      const url = new URL(location.href);
                      url.searchParams.delete('id');
                      history.replaceState(null, '', url);
                      changed();
                      renderHistory();
                    }
                    draw();
                  } catch (e) {
                    toast(`삭제 실패: ${(e as Error).message}`, true);
                  }
                },
              }, '삭제')
            : null,
        );
      }),
    );
  };
  q.oninput = draw;
  draw();
  q.focus();
}

/* ───────────── 버전 이력 ───────────── */

const short = (v: unknown) => {
  if (v === undefined) return '(없음)';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 90 ? `${s.slice(0, 88)}…` : s;
};

function renderHistory() {
  const box = $('history');
  if (!saved) {
    box.replaceChildren(h('p', { class: 'muted' }, '저장하면 버전마다 이력이 남고, 이전 버전과 비교하거나 되돌릴 수 있습니다.'));
    return;
  }
  const d = saved;
  box.replaceChildren(
    h('p', { class: 'muted' }, `처음 만든 사람 ${d.createdBy} · ${when(d.createdAt)}`),
    h(
      'ol',
      { class: 'versions' },
      ...d.versions.map((v) => {
        const diffBox = h('div', { class: 'diff', hidden: true });
        const latest = v.version === d.latestVersion;
        return h(
          'li',
          {},
          h('div', { class: 'vrow' },
            h('span', { class: 'vno' }, `v${v.version}`),
            h('span', { class: 'vmeta' },
              h('b', {}, v.message || (v.version === 1 ? '처음 저장' : '설명 없음')),
              h('span', { class: 'muted' }, `${when(v.savedAt)} · ${v.savedBy}${latest ? ' · 최신' : ''}`),
            ),
            h('button', { type: 'button', class: 'btn sm ghost', 'aria-expanded': 'false', onclick: (e) => void compare(v.version, diffBox, e.currentTarget as HTMLElement) }, '지금과 비교'),
            latest
              ? null
              : h('button', { type: 'button', class: 'btn sm', onclick: () => void restore(v.version) }, '이 버전 불러오기'),
          ),
          diffBox,
        );
      }),
    ),
  );
}

async function compare(version: number, box: HTMLElement, btn: HTMLElement) {
  if (!box.hidden) {
    box.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    return;
  }
  box.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  box.replaceChildren(h('p', { class: 'muted' }, '불러오는 중…'));
  try {
    const { spec } = await backend.version(saved!.id, version);
    const now = check().spec ?? draft;
    const diffs = diffPaths(spec, now);
    box.replaceChildren(
      diffs.length
        ? h('table', {},
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '항목'), h('th', { scope: 'col' }, `v${version}`), h('th', { scope: 'col' }, '지금'))),
            h('tbody', {}, ...diffs.map((x) => h('tr', {}, h('th', { scope: 'row' }, x.path), h('td', { class: 'before' }, short(x.before)), h('td', { class: 'after' }, short(x.after))))),
          )
        : h('p', { class: 'muted' }, '지금 편집 내용과 같습니다.'),
    );
  } catch (e) {
    box.replaceChildren(h('p', { class: 'bad' }, (e as Error).message));
  }
}

async function restore(version: number) {
  if (!confirmDiscard()) return;
  try {
    const { spec } = await backend.version(saved!.id, version);
    draft = structuredClone(spec);
    loadedFrom = version;
    probes.clear();
    changed(true);
    toast(`v${version} 내용을 불러왔습니다 — 저장하면 v${saved!.latestVersion + 1} 이 됩니다`);
  } catch (e) {
    toast((e as Error).message, true);
  }
}

/* ───────────── 스펙 JSON ───────────── */

function applyJson() {
  const raw = ($('json') as HTMLTextAreaElement).value;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    $('json-msg').textContent = `JSON 형식 오류: ${(e as Error).message}`;
    return;
  }
  const spec = (obj as { spec?: unknown })?.spec ?? obj;
  const chart = (spec as { chart?: string })?.chart;
  if (!chart || !['gantt', 'candlestick', 'dualAxis', 'residual', 'horizon', 'dendrogram', 'arc', 'chord', 'cartogram'].includes(chart)) {
    $('json-msg').textContent = 'chart 값이 올바르지 않습니다';
    return;
  }
  draft = spec as ChartSpec;
  jsonEditing = false;
  probes.clear();
  changed(true);
  toast('JSON 을 양식에 반영했습니다');
}

/* ───────────── 기타 ───────────── */

let toastTimer = 0;
function toast(text: string, bad = false) {
  const t = $('toast');
  t.textContent = text;
  t.className = `toast show${bad ? ' bad' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = 'toast'), 3200);
}

function selectTab(name: 'json' | 'history') {
  for (const b of document.querySelectorAll<HTMLElement>('[data-tab]')) {
    const on = b.dataset.tab === name;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  $('tab-json').hidden = name !== 'json';
  $('tab-history').hidden = name !== 'history';
}

async function main() {
  const { backend: b, problem } = await connect();
  backend = b;
  const store = backend.kind === 'local' ? '이 브라우저에만 저장 · 샘플 데이터' : backend.meta.storage === 'file' ? `공유 저장소 · ${backend.meta.user}` : `서버 메모리 저장(재시작 시 사라짐) · ${backend.meta.user}`;
  $('store').textContent = store;
  $('store').className = `badge${backend.kind === 'local' || backend.meta.storage === 'memory' ? ' warn' : ''}`;
  if (problem) toast(problem, true);
  if (!backend.data) {
    $('mode-live').setAttribute('disabled', '');
    $('mode-live').title = '서버에 연결됐을 때 쓸 수 있습니다';
  }

  $('new').onclick = () => newChart(draft.chart);
  $('open').onclick = () => void openList();
  $('save').onclick = () => openSave();
  $('save-as').onclick = () => openSave(true);
  $('save-cancel').onclick = () => $<HTMLDialogElement>('dlg-save').close();
  $('save-form').onsubmit = (e) => {
    e.preventDefault();
    void doSave();
  };
  $('open-close').onclick = () => $<HTMLDialogElement>('dlg-open').close();
  $('pv-run').onclick = () => void loadLive();
  for (const m of document.querySelectorAll<HTMLElement>('[data-mode]')) m.onclick = () => setMode(m.dataset.mode as 'sample' | 'live');
  for (const t of document.querySelectorAll<HTMLElement>('[data-tab]')) {
    t.onclick = () => selectTab(t.dataset.tab as 'json' | 'history');
    t.onkeydown = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const next = t.dataset.tab === 'json' ? 'history' : 'json';
      selectTab(next);
      document.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
    };
  }
  $('json').oninput = () => {
    jsonEditing = true;
    $('json-msg').textContent = '편집 중 — "양식에 반영" 을 눌러 적용';
  };
  $('json-apply').onclick = applyJson;
  $('json-reset').onclick = () => {
    jsonEditing = false;
    updateJson();
  };
  $('json-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ spec: check().spec ?? draft }, null, 2));
      toast('스펙 JSON 을 복사했습니다 (기본값 포함)');
    } catch {
      toast('복사하지 못했습니다', true);
    }
  };
  // 처음엔 OS 설정을 따르고(차트 색도 prefers-color-scheme 를 따름), 버튼을 누르면 고정
  const isDark = () => document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  const themeLabel = () => ($('theme').textContent = isDark() ? '라이트 모드' : '다크 모드');
  themeLabel();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeLabel);
  $('theme').onclick = () => {
    document.documentElement.dataset.theme = isDark() ? 'light' : 'dark';
    themeLabel();
  };
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if ($<HTMLDialogElement>('dlg-save').open) return;
      if ($('save').hasAttribute('disabled')) toast('바뀐 내용이 없습니다');
      else openSave();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (!isDirty()) return;
    e.preventDefault();
    e.returnValue = ''; // 이전 브라우저용
  });

  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  const chart = params.get('chart') as ChartKind | null;
  load(template(chart && chartInfo(chart) ? chart : 'gantt'), null);
  if (id) await openSaved(id);
  selectTab('json');
}

void main();
