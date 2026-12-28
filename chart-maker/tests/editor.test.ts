// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ChartSpec, absoluteRange } from '../src/core/spec';
import { CHARTS, FIELDS, fieldForIssue, switchChart, template } from '../src/editor/fields';
import { diffPaths, getAt, setAt } from '../src/editor/path';
import { applyIssues, buildForm, resetFormState, structureKey, type FormEnv } from '../editor/form';
import { LocalBackend } from '../editor/backend';
import { sampleFor } from '../editor/samples';
import { renderChart } from '../src/index';

const kinds = CHARTS.map((c) => c.chart);

describe('경로 도우미', () => {
  it('setAt 은 원본을 바꾸지 않고, undefined 는 키를 지운다', () => {
    const a = { q: { expr: 'x', unit: 'u' }, list: [{ v: 1 }] };
    const b = setAt(a, 'q.expr', 'y');
    expect(a.q.expr).toBe('x');
    expect(b.q.expr).toBe('y');
    expect(b.list).toBe(a.list);
    expect('unit' in setAt(a, 'q.unit', undefined).q).toBe(false);
    expect(getAt(setAt(a, 'list.0.v', 5), 'list.0.v')).toBe(5);
    expect(Array.isArray(setAt(a, 'list.0.v', 5).list)).toBe(true);
  });

  it('diffPaths 는 바뀐 잎 경로만', () => {
    expect(diffPaths({ a: 1, b: { c: [1, 2] } }, { a: 1, b: { c: [1, 3] }, d: 'x' })).toEqual([
      { path: 'b.c.1', before: 2, after: 3 },
      { path: 'd', before: undefined, after: 'x' },
    ]);
  });
});

describe('편집 정의 (fields)', () => {
  it.each(kinds)('%s 시작 스펙은 검증을 통과한다', (k) => {
    const r = ChartSpec.safeParse(template(k));
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
  });

  it.each(kinds)('%s: 보이는 필수 필드는 시작 스펙에 값이 있다', (k) => {
    const t = template(k);
    for (const f of FIELDS[k]) {
      if (f.showIf && !f.showIf(t)) continue;
      if ('optional' in f && f.optional) continue;
      if (f.kind === 'variant') expect(getAt(t, `${f.path}.kind`), f.path).toBeDefined();
      else expect(getAt(t, f.path), `${k}.${f.path}`).toBeDefined();
    }
  });

  it.each(kinds)('%s: 변형(variant) 시작값은 모두 검증을 통과한다', (k) => {
    for (const f of FIELDS[k]) {
      if (f.kind !== 'variant') continue;
      for (const o of f.options) {
        const s = setAt(template(k), f.path, o.initial);
        const r = ChartSpec.safeParse(s);
        // 빈 PromQL 처럼 사용자가 채워야 하는 값만 실패해야 한다
        const bad = r.success ? [] : r.error.issues.filter((i) => i.code !== 'too_small');
        expect(bad, `${k}.${f.path}=${o.value}`).toEqual([]);
      }
    }
  });

  it.each(kinds)('%s: 필드 경로는 스키마의 실제 경로다 (오류가 그 필드로 간다)', (k) => {
    for (const f of FIELDS[k]) {
      expect(fieldForIssue(k, f.path)).toBe(f.path);
      expect(fieldForIssue(k, `${f.path}.0`)).toBe(f.path);
    }
    expect(fieldForIssue(k, 'range.last')).toBe('range');
  });

  it('유형을 바꿔도 클러스터 · 네임스페이스 · 기간은 이어받는다', () => {
    const from = { ...template('gantt'), cluster: 'prod', namespaces: ['a'], range: { last: '7d' } } as ChartSpec;
    const to = switchChart(from, 'horizon');
    expect(to.chart).toBe('horizon');
    expect([to.cluster, to.namespaces, to.range]).toEqual(['prod', ['a'], { last: '7d' }]);
  });
});

describe('기간', () => {
  it('상대 기간은 now 기준', () => {
    expect(absoluteRange({ last: '90m' }, 10_000_000)).toEqual({ start: 10_000_000 - 90 * 60_000, end: 10_000_000 });
    expect(absoluteRange({ last: '2d' }, 0).start).toBe(-2 * 86_400_000);
    expect(ChartSpec.safeParse({ ...template('gantt'), range: { last: '0h' } }).success).toBe(false);
    expect(ChartSpec.safeParse({ ...template('gantt'), range: { last: '5w' } }).success).toBe(false);
  });

  it('검증 오류는 한국어로', () => {
    const r = ChartSpec.safeParse({ ...template('horizon'), title: '', query: { expr: '', seriesLabel: 'a' }, options: { bands: 9 } });
    const msg = Object.fromEntries(r.error!.issues.map((i) => [i.path.join('.'), i.message]));
    expect(msg.title).toBe('비워 둘 수 없습니다');
    expect(msg['query.expr']).toBe('비워 둘 수 없습니다');
    expect(msg['options.bands']).toBe('4 이하여야 합니다');
  });
});

const envFor = (spec: ChartSpec, over: Partial<FormEnv> = {}): FormEnv & { sets: [string, unknown][] } => {
  const sets: [string, unknown][] = [];
  let cur = spec;
  return {
    get spec() {
      return cur;
    },
    set(path, value) {
      sets.push([path, value]);
      cur = setAt(cur, path, value);
    },
    setChart() {},
    probe() {},
    probes: new Map(),
    canProbe: true,
    docSources: ['git'],
    sets,
    ...over,
  };
};

describe('편집 양식 (DOM)', () => {
  it.each(kinds)('%s 양식에 보이는 필드가 모두 그려진다', (k) => {
    const t = template(k);
    const form = buildForm(envFor(t));
    for (const f of FIELDS[k]) {
      // 같은 경로를 원천별로 다른 필드가 쓰는 경우(카토그램 regionLabel)는 하나라도 보이면 됨
      const shown = FIELDS[k].some((g) => g.path === f.path && (!g.showIf || g.showIf(t)));
      expect(Boolean(form.querySelector(`.field[data-path="${f.path}"]`)), `${k}.${f.path}`).toBe(shown);
    }
    expect(form.querySelector(`.type[data-chart="${k}"]`)?.getAttribute('aria-checked')).toBe('true');
  });

  it('입력하면 경로에 값이 들어가고, 선택 필드를 비우면 지운다', () => {
    const env = envFor(template('gantt'));
    const form = buildForm(env);
    const sel = form.querySelector<HTMLInputElement>('#f-jobLabelSelector')!;
    sel.value = 'app=batch';
    sel.dispatchEvent(new Event('input'));
    sel.value = '';
    sel.dispatchEvent(new Event('input'));
    expect(env.sets).toEqual([
      ['jobLabelSelector', 'app=batch'],
      ['jobLabelSelector', undefined],
    ]);
    // 체크박스는 최신 스펙 기준으로 계산 (연속 해제)
    const boxes = form.querySelectorAll<HTMLInputElement>('[data-path="sources"] input');
    boxes[0]!.checked = false;
    boxes[0]!.dispatchEvent(new Event('change'));
    boxes[1]!.checked = false;
    boxes[1]!.dispatchEvent(new Event('change'));
    expect(env.spec.chart === 'gantt' && env.spec.sources).toEqual(['nodeMaintenance']);
  });

  it('숫자 선택지는 숫자로 저장된다', () => {
    const env = envFor(template('horizon'));
    const form = buildForm(env);
    const step = form.querySelector<HTMLSelectElement>('#f-query-stepSec')!;
    step.value = '3600';
    step.dispatchEvent(new Event('change'));
    expect(getAt(env.spec, 'query.stepSec')).toBe(3600);
  });

  it('검증 오류는 해당 필드 아래, 기준선 오류는 그 줄에 표시된다', () => {
    const spec = setAt(setAt(template('candlestick'), 'query.expr', ''), 'referenceLines', [{ label: '', value: 1 }]);
    const form = buildForm(envFor(spec));
    const r = ChartSpec.safeParse(spec);
    applyIssues(form, r.error!.issues.map((i) => ({ path: i.path.join('.'), field: fieldForIssue('candlestick', i.path.join('.')), message: i.message })));
    expect(form.querySelector('[data-path="query.expr"] > .err')!.textContent).toBe('비워 둘 수 없습니다');
    expect(form.querySelector('#f-query-expr')!.getAttribute('aria-invalid')).toBe('true');
    expect(form.querySelector('.issues')!.hasAttribute('hidden')).toBe(true);
    // 고치면 지워진다
    applyIssues(form, []);
    expect(form.querySelector('[data-path="query.expr"] > .err')!.textContent).toBe('');
    expect(form.querySelector('#f-query-expr')!.hasAttribute('aria-invalid')).toBe(false);
  });

  it('라벨 확인 결과로 칩을 보여 주고, 결과에 없는 라벨은 경고한다', () => {
    const env = envFor(setAt(template('chord'), 'query.sourceLabel', 'src'));
    env.probes.set('query.expr', { expr: (template('chord') as { query: { expr: string } }).query.expr, result: { series: 2, labels: [{ name: 'source_workload_namespace', distinct: 3, examples: ['a'] }] } });
    const form = buildForm(env);
    const box = form.querySelector('[data-chips-path="query.sourceLabel"]')!;
    expect(box.querySelectorAll('.chip').length).toBe(1);
    expect(box.textContent).toContain('"src" 라벨이 없습니다');
    (box.querySelector('.chip') as HTMLButtonElement).click();
    expect(env.sets.at(-1)).toEqual(['query.sourceLabel', 'source_workload_namespace']);
  });

  it('서버에 없는 문서 원천은 경고', () => {
    const form = buildForm(envFor(setAt(template('arc'), 'docs.source', 'confluence')));
    expect(form.querySelector('[data-path="docs.source"]')!.textContent).toContain('Confluence 원천이 설정돼 있지 않습니다');
  });

  it('양식 모양이 바뀌는 변경만 structureKey 가 바뀐다', () => {
    const t = template('residual');
    expect(structureKey(setAt(t, 'title', 'x'))).toBe(structureKey(t));
    expect(structureKey(setAt(t, 'prediction', { kind: 'promql', predictedExpr: '', actualExpr: '' }))).not.toBe(structureKey(t));
    expect(structureKey(setAt(t, 'range', { last: '3d' }))).not.toBe(structureKey(t));
  });

  it.each(kinds)('%s 샘플 미리보기가 그려진다', (k) => {
    const spec = ChartSpec.parse(template(k));
    const host = document.createElement('div');
    document.body.append(host);
    const h = renderChart(host, spec, sampleFor(spec) as never);
    expect(host.querySelector('svg')).not.toBeNull();
    h.destroy();
    host.remove();
  });
});

describe('검증에서 잡은 문제 (slop 점검)', () => {
  it('기준선: 다른 줄에서 고친 이름이 삭제 · 종류 변경 때 되돌아가지 않는다', () => {
    const env = envFor(setAt(template('candlestick'), 'referenceLines', [{ label: 'a', value: 1 }, { label: 'b', value: 2 }]));
    const form = buildForm(env);
    const name0 = form.querySelector<HTMLInputElement>('[aria-label="기준선 1 이름"]')!;
    name0.value = 'limit';
    name0.dispatchEvent(new Event('input'));
    form.querySelector<HTMLButtonElement>('[aria-label="기준선 2 삭제"]')!.click();
    expect(getAt(env.spec, 'referenceLines')).toEqual([{ label: 'limit', value: 1 }]);
    const kind0 = form.querySelector<HTMLSelectElement>('[aria-label="기준선 1 값 종류"]')!;
    kind0.value = 'expr';
    kind0.dispatchEvent(new Event('change'));
    expect(getAt(env.spec, 'referenceLines')).toEqual([{ label: 'limit' }]);
  });

  it('기준선은 고정값 또는 비어 있지 않은 PromQL 이 있어야 한다', () => {
    const bad = (lines: unknown) => ChartSpec.safeParse(setAt(template('candlestick'), 'referenceLines', lines));
    expect(bad([{ label: 'x' }]).error!.issues[0]).toMatchObject({ path: ['referenceLines', 0], message: '고정값 또는 PromQL 중 하나가 필요합니다' });
    expect(bad([{ label: 'x', expr: '' }]).success).toBe(false);
    expect(bad([{ label: 'x', expr: 'up' }]).success).toBe(true);
    expect(bad([{ label: 'x', value: 0 }]).success).toBe(true);
  });

  it('기준선 고정값을 지워도 PromQL 칸으로 바뀌지 않는다', () => {
    resetFormState();
    const env = envFor(setAt(template('candlestick'), 'referenceLines', [{ label: 'a', value: 5 }]));
    const form = buildForm(env);
    const before = structureKey(env.spec);
    const v = form.querySelector<HTMLInputElement>('[aria-label="기준선 1 값"]')!;
    v.value = '';
    v.dispatchEvent(new Event('input'));
    expect(getAt(env.spec, 'referenceLines')).toEqual([{ label: 'a' }]);
    expect(structureKey(env.spec)).toBe(before);
    expect(buildForm(env).querySelector('[aria-label="기준선 1 값"]')).not.toBeNull();
    resetFormState();
  });

  it('기준선 값이 없다는 오류는 이름 칸이 아니라 값 칸을 표시한다', () => {
    const spec = setAt(template('candlestick'), 'referenceLines', [{ label: 'a' }]);
    const form = buildForm(envFor(spec));
    const r = ChartSpec.safeParse(spec);
    applyIssues(form, r.error!.issues.map((i) => ({ path: i.path.join('.'), field: fieldForIssue('candlestick', i.path.join('.')), message: i.message })));
    expect(form.querySelector('[aria-label="기준선 1 이름"]')!.hasAttribute('aria-invalid')).toBe(false);
    expect(form.querySelector('[aria-label="기준선 1 PromQL"]')!.getAttribute('aria-invalid')).toBe('true');
    const spec2 = setAt(template('candlestick'), 'referenceLines', [{ label: '', value: 1 }]);
    const form2 = buildForm(envFor(spec2));
    const r2 = ChartSpec.safeParse(spec2);
    applyIssues(form2, r2.error!.issues.map((i) => ({ path: i.path.join('.'), field: fieldForIssue('candlestick', i.path.join('.')), message: i.message })));
    expect(form2.querySelector('[aria-label="기준선 1 이름"]')!.getAttribute('aria-invalid')).toBe('true');
    expect(form2.querySelector('[aria-label="기준선 1 값"]')!.hasAttribute('aria-invalid')).toBe(false);
  });

  it('기간 직접 입력 중 "24h" 를 쳐도 입력칸이 사라지지 않는다', () => {
    resetFormState();
    const env = envFor(template('gantt'));
    let form = buildForm(env);
    const sel = form.querySelector<HTMLSelectElement>('#f-range')!;
    sel.value = 'custom';
    sel.dispatchEvent(new Event('change'));
    const before = structureKey(env.spec);
    form = buildForm(env);
    const input = form.querySelector<HTMLInputElement>('[aria-label^="최근 기간"]')!;
    input.value = '24h';
    input.dispatchEvent(new Event('input'));
    expect(env.spec.range).toEqual({ last: '24h' });
    expect(structureKey(env.spec)).toBe(before); // 다시 그려지지 않음
    expect(buildForm(env).querySelector('[aria-label^="최근 기간"]')).not.toBeNull();
    // 선택지를 고르면 직접 입력 모드 해제
    const sel2 = buildForm(env).querySelector<HTMLSelectElement>('#f-range')!;
    sel2.value = '6h';
    sel2.dispatchEvent(new Event('change'));
    expect(buildForm(env).querySelector('[aria-label^="최근 기간"]')).toBeNull();
    resetFormState();
  });

  it('같은 오류는 다시 쓰지 않는다 (스크린리더가 입력마다 다시 읽지 않게)', () => {
    const spec = setAt(template('horizon'), 'query.expr', '');
    const form = buildForm(envFor(spec));
    const issues = [{ path: 'query.expr', field: 'query.expr', message: '비워 둘 수 없습니다' }];
    applyIssues(form, issues);
    const err = form.querySelector('[data-path="query.expr"] > .err')!;
    const node = err.firstChild;
    applyIssues(form, issues);
    expect(err.firstChild).toBe(node);
  });

  it('네임스페이스 안내는 실제 동작(비우면 클러스터 전체 · 권한 필요)과 같다', () => {
    const form = buildForm(envFor(template('gantt')));
    expect(form.querySelector('[data-path="namespaces"]')!.textContent).toContain('전체 조회 권한');
  });
});

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe('브라우저 저장 (서버 없을 때)', () => {
  it('저장 · 버전 · 충돌 · 삭제', async () => {
    const b = new LocalBackend(new MemStorage() as unknown as Storage);
    const d1 = await b.create(template('gantt'), '처음');
    expect(d1.latestVersion).toBe(1);
    const d2 = await b.update(d1.id, { ...template('gantt'), title: '둘째' }, 1, '제목');
    expect(d2.latestVersion).toBe(2);
    expect(d2.versions.map((v) => v.version)).toEqual([2, 1]);
    await expect(b.update(d1.id, template('gantt'), 1)).rejects.toMatchObject({ status: 409, body: { latestVersion: 2 } });
    await expect(b.create({ chart: 'gantt' })).rejects.toMatchObject({ status: 400 });
    expect((await b.version(d1.id, 1)).spec.title).toBe('변경 작업 타임라인');
    expect((await b.list()).map((s) => s.title)).toEqual(['둘째']);
    await b.remove(d1.id);
    expect(await b.list()).toEqual([]);
  });
});
