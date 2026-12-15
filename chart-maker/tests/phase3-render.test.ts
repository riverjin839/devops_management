// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ChartSpec } from '../src/core/spec';
import { renderCartogram, renderChart, renderChord } from '../src/index';
import { DAY_END, DAY_START, sampleCartogram, sampleChord } from '../demo/sample';

const range = { start: new Date(DAY_START).toISOString(), end: new Date(DAY_END).toISOString() };
const box = () => document.body.appendChild(document.createElement('div'));
const parse = <C extends ChartSpec['chart']>(o: object) => ChartSpec.parse({ range, ...o }) as Extract<ChartSpec, { chart: C }>;

describe('3단계 렌더러 (jsdom)', () => {
  it('chord: 그룹 호·리본, 기타 묶음, 정책 경고, 흐름 표', () => {
    const el = box();
    const spec = parse<'chord'>({ chart: 'chord', title: 'c', query: { expr: 'x', sourceLabel: 's', targetLabel: 't' } });
    const data = sampleChord();
    renderChord(el, data, spec);
    expect(data.names).toHaveLength(8);
    expect(data.names.at(-1)).toBe('기타');
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/가장 큰 흐름: ingress → api-gateway/);
    expect(el.querySelector('.cm-note')!.textContent).toContain('catalog, search');
    expect(el.querySelector('.cm-legend')!.textContent).toContain('기타 (3개)');
    expect(el.querySelector('.cm-legend .cm-icon-warn')).not.toBeNull();
    expect(el.querySelector('.cm-note .cm-warn')!.textContent).toContain('catalog, search');
    expect(el.textContent).not.toContain('⚠');
    const flows = data.matrix.flat().filter((x) => x > 0).length;
    expect(el.querySelectorAll('.cm-table tbody tr')).toHaveLength(flows);
  });

  it('chord: 흐름이 없으면 안내 문구', () => {
    const el = box();
    renderChord(el, { names: [], matrix: [], unit: 'rps', folded: [], unprotected: null }, { title: 'c' });
    expect(el.textContent).toContain('흐름 없음');
  });

  it('cartogram: 리전 원, 색 구간 범례, 좌표 없는 항목 메모', () => {
    const el = box();
    const spec = parse<'cartogram'>({ chart: 'cartogram', title: 'm', source: { kind: 'kubernetes' } });
    const data = sampleCartogram();
    renderChart(el, spec, data);
    expect(data.regions.map((r) => r.id)).toContain('ap-northeast-2');
    expect(data.unclassified.map((u) => u.id)).toEqual(expect.arrayContaining(['onprem-dc1', '(region 라벨 없음)']));
    expect(el.querySelector('.cm-legend')!.textContent).toContain('≥ 75%');
    expect(el.querySelector('.cm-legend')!.textContent).toContain('데이터 없음');
    expect(el.querySelector('.cm-note')!.textContent).toContain('onprem-dc1');
    expect(el.querySelectorAll('.cm-table tbody tr')).toHaveLength(data.regions.length + data.unclassified.length);
  });

  it('cartogram: 지표 없으면 단색 + 면적 범례만', () => {
    const el = box();
    const d = sampleCartogram();
    renderCartogram(el, { ...d, colorUnit: null }, { title: 'm' });
    expect(el.querySelector('.cm-legend')!.textContent).toBe('원 면적 = 파드 수');
  });
});
