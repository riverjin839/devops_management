/**
 * 이중 축 차트.
 * 두 축 범위를 마음대로 잡으면 없는 상관이 보이기 때문에:
 *  - 기본 레이아웃은 x 축을 공유하는 분리 패널 ('split')
 *  - 'dual' 은 옵션이며, 두 축 모두 0 에서 시작하도록 고정
 *  - 축 제목 옆에 범례 기호를 붙여 어느 축이 어느 계열인지 색에만 의존하지 않게 함
 */
import * as d3 from 'd3';
import type { AlignedPoint, ChartData, DualAxisSpec } from '../core/spec';
import { createFrame, pointerIn, type ChartHandle } from '../core/frame';
import { seriesColor, v } from '../core/theme';
import { axisFormatter, fmtDateTime, fmtTime, formatValue } from '../core/format';

type Data = ChartData['dualAxis'];
type Side = 'left' | 'right';

export interface DualAxisRenderOptions {
  height?: number;
  /** 사용자가 바꾼 레이아웃을 바깥에서 저장하고 싶을 때 */
  onLayoutChange?: (layout: 'split' | 'dual') => void;
}

export function renderDualAxis(
  container: HTMLElement,
  data: Data,
  spec: Pick<DualAxisSpec, 'title' | 'subtitle' | 'left' | 'right' | 'options'>,
  opts: DualAxisRenderOptions = {},
): ChartHandle<Data> & { setLayout(l: 'split' | 'dual'): void } {
  let current = data;
  let layout = spec.options.layout;
  const H = opts.height ?? 360;
  const COLOR: Record<Side, string> = { left: seriesColor(0), right: seriesColor(1) };
  const glyph = (s: Side) => (spec[s].mark === 'bar' ? '■' : '●');

  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);

  function setLayout(l: 'split' | 'dual') {
    layout = l;
    opts.onLayoutChange?.(l);
    frame.setActions(actions());
    frame.redraw();
  }
  const actions = () => [
    { label: '분리 패널', pressed: layout === 'split', onClick: () => setLayout('split') },
    { label: '이중 축', pressed: layout === 'dual', onClick: () => setLayout('dual') },
  ];
  frame.setActions(actions());

  function draw(width: number) {
    const pts = current.points;
    frame.body.replaceChildren();
    const dual = layout === 'dual';
    const m = { top: 22, right: dual ? 56 : 16, bottom: 26, left: 56 };
    const iw = Math.max(100, width - m.left - m.right);
    const gap = 30;
    const panelH = dual ? H - m.top - m.bottom : (H - m.top - m.bottom - gap) / 2;

    const x = d3
      .scaleBand<number>()
      .domain(pts.map((p) => p.t))
      .range([0, iw])
      .paddingInner(0.3)
      .paddingOuter(0.15);
    const cx = (p: AlignedPoint) => (x(p.t) ?? 0) + x.bandwidth() / 2;

    // 0 기준 고정 — 축 범위 조작으로 상관을 과장하지 않음
    const yFor = (s: Side, top: number) =>
      d3
        .scaleLinear()
        .domain([0, (d3.max(pts, (p) => p[s]) ?? 1) * 1.08 || 1])
        .nice()
        .range([top + panelH, top]);
    const yL = yFor('left', 0);
    const yR = yFor('right', dual ? 0 : panelH + gap);

    const svg = d3.select(frame.body).append('svg').attr('width', width).attr('height', H).attr('role', 'img').attr('aria-label', spec.title);
    const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

    const axisTitle = (s: Side, xPos: number, yPos: number, anchor: string) =>
      g
        .append('text')
        .attr('class', 'cm-strong')
        .attr('x', xPos)
        .attr('y', yPos)
        .attr('text-anchor', anchor)
        .text(`${glyph(s)} ${spec[s].label}${spec[s].unit ? ` (${spec[s].unit})` : ''}`);

    g.append('g').attr('class', 'cm-grid').call(d3.axisLeft(yL).ticks(dual ? 5 : 3).tickSize(-iw).tickFormat(() => ''));
    g.append('g').attr('class', 'cm-axis').call(d3.axisLeft(yL).ticks(dual ? 5 : 3).tickFormat((d) => axisFormatter(spec.left.unit)(+d)).tickSizeOuter(0));
    if (dual) {
      g.append('g')
        .attr('class', 'cm-axis')
        .attr('transform', `translate(${iw},0)`)
        .call(d3.axisRight(yR).ticks(5).tickFormat((d) => axisFormatter(spec.right.unit)(+d)).tickSizeOuter(0));
      axisTitle('left', -m.left + 4, -10, 'start');
      axisTitle('right', iw + m.right - 4, -10, 'end');
    } else {
      g.append('g').attr('class', 'cm-grid').call(d3.axisLeft(yR).ticks(3).tickSize(-iw).tickFormat(() => ''));
      g.append('g').attr('class', 'cm-axis').call(d3.axisLeft(yR).ticks(3).tickFormat((d) => axisFormatter(spec.right.unit)(+d)).tickSizeOuter(0));
      axisTitle('left', -m.left + 4, -10, 'start');
      axisTitle('right', -m.left + 4, panelH + gap - 10, 'start');
    }

    const every = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(iw / 64))));
    g.append('g')
      .attr('class', 'cm-axis')
      .attr('transform', `translate(0,${dual ? panelH : panelH * 2 + gap})`)
      .call(
        d3
          .axisBottom(x)
          .tickValues(pts.filter((_, i) => i % every === 0).map((p) => p.t))
          .tickFormat((t) => fmtTime(t))
          .tickSizeOuter(0),
      );

    const drawSeries = (s: Side, y: d3.ScaleLinear<number, number>) => {
      const def = spec[s];
      const base = y.range()[0]!;
      if (def.mark === 'bar') {
        g.append('g')
          .selectAll('rect')
          .data(pts.filter((p) => p[s] != null))
          .join('rect')
          .attr('x', (p) => x(p.t) ?? 0)
          .attr('width', x.bandwidth())
          .attr('y', (p) => y(p[s]!))
          .attr('height', (p) => Math.max(0, base - y(p[s]!)))
          .attr('rx', Math.min(3, x.bandwidth() / 4))
          .style('fill', COLOR[s]);
      } else {
        const line = d3
          .line<AlignedPoint>()
          .defined((p) => p[s] != null)
          .x(cx)
          .y((p) => y(p[s]!));
        g.append('path').datum(pts).attr('d', line).style('fill', 'none').style('stroke', COLOR[s]).style('stroke-width', 2).style('stroke-linejoin', 'round');
        g.append('g')
          .selectAll('circle')
          .data(pts.filter((p) => p[s] != null))
          .join('circle')
          .attr('cx', cx)
          .attr('cy', (p) => y(p[s]!))
          .attr('r', 3.5)
          .style('fill', COLOR[s])
          .style('stroke', v('--cm-surface'))
          .style('stroke-width', 1.5);
      }
    };
    // 막대를 먼저 그려 선이 위에 오도록
    const order: Side[] = spec.left.mark === 'bar' ? ['left', 'right'] : ['right', 'left'];
    for (const s of order) drawSeries(s, s === 'left' ? yL : yR);

    const fullH = dual ? panelH : panelH * 2 + gap;
    const cross = g.append('line').attr('y1', 0).attr('y2', fullH).style('stroke', v('--cm-axis')).style('pointer-events', 'none').style('opacity', 0);
    g.append('g')
      .selectAll('rect')
      .data(pts)
      .join('rect')
      .attr('x', (p) => (x(p.t) ?? 0) - (x.step() - x.bandwidth()) / 2)
      .attr('width', x.step())
      .attr('height', fullH)
      .style('fill', 'transparent')
      .on('mousemove', (ev: MouseEvent, p) => {
        cross.attr('x1', cx(p)).attr('x2', cx(p)).style('opacity', 1);
        frame.showTip(
          {
            title: fmtDateTime(p.t),
            rows: (['left', 'right'] as Side[]).map((s) => [`${glyph(s)} ${spec[s].label}`, formatValue(p[s], spec[s].unit)]),
          },
          pointerIn(frame.root, ev),
        );
      })
      .on('mouseleave', () => {
        cross.style('opacity', 0);
        frame.hideTip();
      });

    // 상관계수는 보조 정보로만 노출 (인과 아님)
    const both = pts.filter((p) => p.left != null && p.right != null) as { left: number; right: number }[];
    const r = pearson(both.map((p) => p.left), both.map((p) => p.right));
    frame.setNote(r == null ? null : { text: `상관계수 r = ${r.toFixed(2)} (n=${both.length})`, hint: '함께 움직이는 정도일 뿐 원인 관계를 뜻하지 않습니다' });
  }

  function updateSide() {
    frame.setLegend((['left', 'right'] as Side[]).map((s) => ({ label: `${spec[s].label} — ${spec[s].mark === 'bar' ? '막대' : '선'}`, color: COLOR[s], shape: spec[s].mark === 'bar' ? ('square' as const) : ('circle' as const) })));
    frame.setTable({
      columns: [{ label: '시각' }, { label: spec.left.label, numeric: true }, { label: spec.right.label, numeric: true }],
      rows: current.points.map((p) => [fmtDateTime(p.t), formatValue(p.left, spec.left.unit), formatValue(p.right, spec.right.unit)]),
    });
  }

  updateSide();
  frame.redraw();
  return {
    root: frame.root,
    setLayout,
    update(next) {
      current = next;
      updateSide();
      frame.redraw();
    },
    destroy: () => frame.destroy(),
  };
}

export function pearson(a: number[], b: number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 3) return null;
  const ma = d3.mean(a)!;
  const mb = d3.mean(b)!;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i]! - ma;
    const db = b[i]! - mb;
    sab += da * db;
    saa += da * da;
    sbb += db * db;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
}
