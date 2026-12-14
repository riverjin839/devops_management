// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ChartSpec } from '../src/core/spec';
import { renderArc, renderChart, renderDendrogram, renderHorizon } from '../src/index';
import { DAY_END, DAY_START, sampleArc, sampleDocClusters, sampleHorizon, sampleResourceTree } from '../demo/sample';

const range = { start: new Date(DAY_START).toISOString(), end: new Date(DAY_END).toISOString() };
const box = () => document.body.appendChild(document.createElement('div'));
const parse = <C extends ChartSpec['chart']>(o: object) => ChartSpec.parse({ range, ...o }) as Extract<ChartSpec, { chart: C }>;

describe('2단계 렌더러 (jsdom)', () => {
  it('horizon: 계열마다 행 + 띠 경로, 결측 표시, 체류 상위 메모', () => {
    const el = box();
    const spec = parse<'horizon'>({ chart: 'horizon', title: 'h', query: { expr: 'x', seriesLabel: 'instance' } });
    renderHorizon(el, sampleHorizon(), spec);
    const rows = el.querySelectorAll('g.hrow');
    expect(rows).toHaveLength(14);
    expect(rows[0]!.querySelectorAll('path')).toHaveLength(3);
    expect(el.querySelectorAll('rect.missing').length).toBe(3);
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/체류 상위/);
    expect(el.querySelectorAll('.cm-table tbody tr')).toHaveLength(14);
  });

  it('dendrogram(hierarchy): 잎 막대, 상한을 넘으면 접고 펼치기 버튼으로 전부 보임', () => {
    const el = box();
    const spec = parse<'dendrogram'>({ chart: 'dendrogram', title: 't', source: { kind: 'resources' }, options: { maxLeaves: 10 } });
    renderDendrogram(el, sampleResourceTree(), spec);
    expect(el.textContent).toContain('▸');
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/접힌 그룹 \d+개/);
    [...el.querySelectorAll('button')].find((b) => b.textContent === '모두 펼치기')!.click();
    expect(el.textContent).not.toContain('▸');
    expect(el.textContent).toContain('payment-api');
    expect(el.querySelector('.cm-note')!.textContent).toContain('파드 수 합계 66');
  });

  it('dendrogram(linkage): 거리 축, 기준선, 군집 범례', () => {
    const el = box();
    const spec = parse<'dendrogram'>({ chart: 'dendrogram', title: 't', source: { kind: 'documents', docs: { source: 'git' } } });
    renderDendrogram(el, sampleDocClusters(0.85), spec);
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/거리 0.85 기준 군집 \d+개/);
    expect(el.querySelector('.cm-legend')!.textContent).toContain('군집 1');
    expect(el.textContent).toContain('클러스터 아키텍처');
  });

  it('arc: 호 = 링크 수, 참조 없는 문서 메모, hover 로 강조', () => {
    const el = box();
    const data = sampleArc();
    renderChart(el, parse<'arc'>({ chart: 'arc', title: 'a', docs: { source: 'git' } }), data);
    const arcs = el.querySelectorAll('.cm-hscroll svg > g > g:nth-of-type(1) > path');
    expect(arcs).toHaveLength(data.links.length);
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/참조 없는 문서 1건: 용어집/);
    const hit = el.querySelector('.cm-hscroll svg > g > g:nth-of-type(2) > g rect')!;
    hit.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(el.querySelectorAll('path.cm-dim').length).toBeGreaterThan(0);
    hit.dispatchEvent(new MouseEvent('mouseleave'));
    expect(el.querySelectorAll('path.cm-dim').length).toBe(0);
  });

  it('arc: 문서가 많으면 가로 스크롤 폭으로 넓힌다', () => {
    const el = box();
    const nodes = Array.from({ length: 60 }, (_, i) => ({ id: `d${i}`, label: `문서 ${i}`, category: 'x' }));
    renderArc(el, { nodes, links: [{ source: 'd0', target: 'd59', weight: 1 }], omitted: 5 }, { title: 'a' });
    expect(Number(el.querySelector('.cm-hscroll svg')!.getAttribute('width'))).toBeGreaterThan(59 * 22);
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/5건 생략/);
    expect(el.querySelector('.cm-note .cm-hint')!.getAttribute('title')).toContain('분류 필터');
  });
});
