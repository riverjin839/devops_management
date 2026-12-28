// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ChartSpec } from '../src/core/spec';
import { renderCandlestick, renderChart, renderDualAxis, renderGantt, renderResidual } from '../src/index';
import { DAY_END, DAY_START, sampleCandles, sampleDual, sampleGantt, sampleResidual } from '../demo/sample';

const range = { start: new Date(DAY_START).toISOString(), end: new Date(DAY_END).toISOString() };
const box = () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
};

describe('렌더러 (jsdom)', () => {
  it('gantt: 작업 행, 실패 표시, 겹침 메모, 표', () => {
    const el = box();
    const spec = ChartSpec.parse({ chart: 'gantt', title: '타임라인', range });
    if (spec.chart !== 'gantt') throw new Error();
    const h = renderGantt(el, sampleGantt(), spec);
    expect(el.querySelectorAll('g.row')).toHaveLength(8);
    expect(el.textContent).toContain('실패');
    expect(el.querySelector('svg .cm-icon-fail')).not.toBeNull();
    expect(el.querySelector('.cm-note .cm-warn .cm-icon-warn')).not.toBeNull();
    expect(el.textContent).not.toMatch(/[⚠✕]/);
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/겹치는 구간 \d+곳/);
    expect(el.querySelectorAll('.cm-table tbody tr')).toHaveLength(8);
    h.update({ tasks: [], now: DAY_START });
    expect(el.querySelectorAll('g.row')).toHaveLength(0);
    h.destroy();
    expect(el.children).toHaveLength(0);
  });

  it('candlestick: 캔들 24개, 기준선 라벨', () => {
    const el = box();
    renderCandlestick(el, sampleCandles(), { title: 'CPU' });
    expect(el.querySelectorAll('.cm-table tbody tr')).toHaveLength(24);
    expect(el.textContent).toContain('CPU limit 5.00 cores');
  });

  it('dualAxis: 기본 분리 패널, 버튼으로 이중 축 전환 (오른쪽 축 생김)', () => {
    const el = box();
    const spec = ChartSpec.parse({
      chart: 'dualAxis', title: 'd', range,
      left: { label: '요청', expr: 'x', mark: 'bar', unit: 'rps' }, right: { label: '지연', expr: 'y', mark: 'line', unit: 'ms' },
    });
    if (spec.chart !== 'dualAxis') throw new Error();
    renderDualAxis(el, sampleDual(), spec);
    // d3.axisRight 는 text-anchor=start 를 붙인다 → 오른쪽 축 존재 여부
    const rightAxes = () => el.querySelectorAll('g.cm-axis[text-anchor="start"]').length;
    const btn = (label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === label)!;
    expect(btn('분리 패널').getAttribute('aria-pressed')).toBe('true');
    expect(rightAxes()).toBe(0);
    btn('이중 축').click();
    expect(btn('이중 축').getAttribute('aria-pressed')).toBe('true');
    expect(rightAxes()).toBe(1);
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/상관계수 r = /);
  });

  it('residual: 이상치 강조와 라벨', () => {
    const el = box();
    const spec = ChartSpec.parse({ chart: 'residual', title: 'r', range, prediction: { kind: 'vpa' } });
    if (spec.chart !== 'residual') throw new Error();
    renderResidual(el, sampleResidual(), spec);
    expect(el.textContent).toContain('search-indexer-7f9/indexer');
    expect(el.textContent).not.toContain('⚠');
    expect(el.querySelector('.cm-note')!.textContent).toMatch(/이상치 \d+개/);
  });

  it('renderChart 는 스펙 종류로 렌더러를 고른다', () => {
    const el = box();
    const spec = ChartSpec.parse({ chart: 'candlestick', title: 'x', range, query: { expr: 'up' } });
    renderChart(el, spec, sampleCandles());
    expect(el.querySelector('.cm-title')!.textContent).toBe('x');
  });
});
