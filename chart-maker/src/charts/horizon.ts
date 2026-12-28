/**
 * 호라이즌 차트 — 계열마다 낮은 띠 하나. 값을 bands 단계로 접어 겹쳐 그리므로
 * 진한 색 = 높은 값. 수십~수백 계열을 한 화면에서 비교한다. (음수 값은 0 으로 처리)
 */
import * as d3 from 'd3';
import type { ChartData, HorizonSpec } from '../core/spec';
import { createFrame, pointerIn, type ChartHandle } from '../core/frame';
import { sequentialColors, v } from '../core/theme';
import { fmtDateTime, fmtTime, formatValue } from '../core/format';
import { bandFill, seriesStats } from '../transforms/horizon';

type Data = ChartData['horizon'];

const charW = (ch: string) => (/[ㄱ-힝]/.test(ch) ? 12 : 7);
const fit = (s: string, max: number) => {
  let w = 0;
  let out = '';
  for (const ch of s) {
    if (w + charW(ch) > max - 10) return `${out}…`;
    w += charW(ch);
    out += ch;
  }
  return out;
};

export function renderHorizon(
  container: HTMLElement,
  data: Data,
  spec: Pick<HorizonSpec, 'title' | 'subtitle' | 'options'>,
): ChartHandle<Data> {
  let current = data;
  const bands = spec.options.bands;
  const rowH = spec.options.rowHeight;
  const colors = sequentialColors(bands);

  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);

  function draw(width: number) {
    const { series, start, stepMs, max, unit } = current;
    frame.body.replaceChildren();
    const n = d3.max(series, (s) => s.values.length) ?? 0;
    // 이름 길이에 맞추되 좁은 화면에서는 폭의 35% 까지만
    const need = (d3.max(series, (sr) => [...sr.key].reduce((w, ch) => w + charW(ch), 0)) ?? 60) + 22;
    const labelW = Math.min(need, Math.max(90, width * 0.35), 200);
    const m = { top: 24, right: 12, left: labelW };
    const iw = Math.max(100, width - m.left - m.right);
    const gap = 2;
    const H = m.top + series.length * (rowH + gap) + 8;

    const x = d3
      .scaleLinear()
      .domain([0, Math.max(1, n - 1)])
      .range([0, iw]);
    const tAt = (i: number) => start + i * stepMs;
    const time = d3.scaleTime().domain([tAt(0), tAt(Math.max(1, n - 1))]).range([0, iw]);

    const svg = d3
      .select(frame.body)
      .append('svg')
      .attr('width', width)
      .attr('height', H)
      .attr('role', 'img')
      .attr('aria-label', `${spec.title}, 계열 ${series.length}개`);
    const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

    g.append('g')
      .attr('class', 'cm-axis')
      .call(
        d3
          .axisTop<Date>(time)
          .ticks(Math.max(2, Math.floor(iw / 90)))
          .tickFormat((d) => fmtTime(+d))
          .tickSizeOuter(0),
      );

    const area = (b: number) =>
      d3
        .area<number | null>()
        .defined((val) => val != null)
        .x((_, i) => x(i))
        .y0(rowH)
        .y1((val) => rowH - bandFill(val, max, bands)[b]! * rowH)
        .curve(d3.curveStepAfter);

    const rows = g
      .selectAll('g.hrow')
      .data(series)
      .join('g')
      .attr('class', 'hrow')
      .attr('transform', (_, i) => `translate(0,${i * (rowH + gap) + gap})`);

    rows.append('rect').attr('width', iw).attr('height', rowH).style('fill', v('--cm-surface-2'));
    for (let b = 0; b < bands; b++) {
      rows
        .append('path')
        .attr('d', (s) => area(b)(s.values))
        .style('fill', colors[b]!);
    }
    // 결측 구간 표시
    rows
      .selectAll('rect.missing')
      .data((s) => s.values.flatMap((val, i) => (val == null ? [i] : [])))
      .join('rect')
      .attr('class', 'missing')
      .attr('x', (i) => x(i))
      .attr('width', Math.max(1, iw / Math.max(1, n - 1)))
      .attr('height', rowH)
      .style('fill', v('--cm-missing'))
      .style('fill-opacity', 0.5);
    rows
      .append('text')
      .attr('class', 'cm-label')
      .attr('x', -8)
      .attr('y', rowH / 2)
      .attr('dy', '0.35em')
      .attr('text-anchor', 'end')
      .text((s) => fit(s.key, labelW - 8));

    // 크로스헤어: 모든 띠를 가로지르는 세로선 + 해당 행 툴팁
    const cross = g
      .append('line')
      .attr('y1', 0)
      .attr('y2', H - m.top - 8)
      .style('stroke', v('--cm-text'))
      .style('stroke-width', 1)
      .style('pointer-events', 'none')
      .style('opacity', 0);
    g.append('rect')
      .attr('width', iw)
      .attr('height', H - m.top - 8)
      .style('fill', 'transparent')
      .on('mousemove', (ev: MouseEvent) => {
        const [mx, my] = d3.pointer(ev);
        const i = Math.max(0, Math.min(n - 1, Math.round(x.invert(mx))));
        const r = Math.floor(my / (rowH + gap));
        const s = series[r];
        if (!s) return;
        cross.attr('x1', x(i)).attr('x2', x(i)).style('opacity', 1);
        const st = seriesStats(s.values, max, bands);
        frame.showTip(
          {
            title: s.key,
            rows: [
              ['시각', fmtDateTime(tAt(i))],
              ['값', formatValue(s.values[i], unit)],
              ['평균', formatValue(st.mean, unit)],
              ['최고', `${formatValue(st.peak, unit)} (${st.peakIndex >= 0 ? fmtTime(tAt(st.peakIndex)) : '—'})`],
            ],
          },
          pointerIn(frame.root, ev),
        );
      })
      .on('mouseleave', () => {
        cross.style('opacity', 0);
        frame.hideTip();
      });

    // 최상단 띠에 오래 머문 계열 상위 3개 — 데이터에서 읽은 사실만
    const hot = series
      .map((s) => ({ key: s.key, r: seriesStats(s.values, max, bands).topBandRatio }))
      .filter((h) => h.r > 0)
      .sort((a, b) => b.r - a.r)
      .slice(0, 3);
    const parts: string[] = [];
    if (hot.length) parts.push(`최상단 띠(> ${formatValue((max * (bands - 1)) / bands, unit)}) 체류 상위: ${hot.map((h) => `${h.key} ${Math.round(h.r * 100)}%`).join(', ')}`);
    if (current.omitted) parts.push(`계열 ${current.omitted}개는 상한(${spec.options.maxSeries}) 초과로 생략`);
    // 기준 최대값을 넘는 값은 띠가 가득 찬 것으로만 보이므로 따로 알린다 (fixed 척도 등)
    const over = series.filter((s) => s.values.some((x) => x != null && x > max));
    if (over.length) parts.push(`기준 최대 ${formatValue(max, unit)} 를 넘는 값이 있는 계열 ${over.length}개 (${over.slice(0, 3).map((s) => s.key).join(', ')}) — 띠는 가득 찬 것으로 표시, 실제 값은 툴팁·표`);
    frame.setNote(parts.join(' · ') || null);
  }

  function updateSide() {
    const { max, unit } = current;
    const step = max / bands;
    frame.setLegend(
      colors.map((c, b) => ({ label: `${formatValue(b * step, unit)}–${formatValue((b + 1) * step, unit)}`, color: c })),
    );
    frame.setTable({
      columns: [{ label: '계열' }, { label: '평균', numeric: true }, { label: '최고', numeric: true }, { label: '최고 시각' }, { label: '최상단 띠 비율', numeric: true }],
      rows: current.series.map((s) => {
        const st = seriesStats(s.values, max, bands);
        return [s.key, formatValue(st.mean, unit), formatValue(st.peak, unit), st.peakIndex >= 0 ? fmtDateTime(current.start + st.peakIndex * current.stepMs) : '—', `${Math.round(st.topBandRatio * 100)}%`];
      }),
    });
  }

  updateSide();
  frame.redraw();
  return {
    root: frame.root,
    update(next) {
      current = next;
      updateSide();
      frame.redraw();
    },
    destroy: () => frame.destroy(),
  };
}
