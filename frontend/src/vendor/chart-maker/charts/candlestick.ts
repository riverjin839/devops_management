/**
 * 캔들스틱 — 버킷별 시작·끝·최고·최저.
 * 상승 = 파랑, 하락 = 주황 (적·녹 대신 색각 이상에도 구분되는 쌍). 결측 버킷은 회색 점선.
 * 기준선(limit, request 등)은 점선 + 직접 라벨.
 */
import * as d3 from 'd3';
import type { CandlestickSpec, Candle, ChartData } from '../core/spec';
import { createFrame, pointerIn, type ChartHandle } from '../core/frame';
import { seriesColor, v } from '../core/theme';
import { axisFormatter, fmtDateTime, fmtTime, formatValue, niceDomain, ticksFor } from '../core/format';

type Data = ChartData['candlestick'];

export interface CandlestickRenderOptions {
  height?: number;
  /** 사용량 지표는 0 기준이 읽기 쉽다 */
  zeroBased?: boolean;
}

export function renderCandlestick(
  container: HTMLElement,
  data: Data,
  spec: Pick<CandlestickSpec, 'title' | 'subtitle'>,
  opts: CandlestickRenderOptions = {},
): ChartHandle<Data> {
  let current = data;
  const H = opts.height ?? 340;
  const zeroBased = opts.zeroBased ?? true;
  const UP = seriesColor(0);
  const DOWN = seriesColor(1);

  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);

  function draw(width: number) {
    const { candles, references, unit } = current;
    frame.body.replaceChildren();
    const m = { top: 24, right: references.length ? 110 : 16, bottom: 26, left: 52 };
    const iw = Math.max(100, width - m.left - m.right);
    const ih = H - m.top - m.bottom;

    const x = d3
      .scaleBand<number>()
      .domain(candles.map((c) => c.t))
      .range([0, iw])
      .paddingInner(0.35)
      .paddingOuter(0.2);
    const real = candles.filter((c) => c.count > 0);
    const lo = d3.min([...real.map((c) => c.low), ...references.map((r) => r.value)]) ?? 0;
    const hi = d3.max([...real.map((c) => c.high), ...references.map((r) => r.value)]) ?? 1;
    const pad = (hi - lo) * 0.08 || 1;
    const y = d3
      .scaleLinear()
      .domain(niceDomain(zeroBased ? Math.min(0, lo) : lo - pad, hi + pad, 5, unit))
      .range([ih, 0]);
    const yTicks = ticksFor(...(y.domain() as [number, number]), 5, unit);

    const svg = d3
      .select(frame.body)
      .append('svg')
      .attr('width', width)
      .attr('height', H)
      .attr('role', 'img')
      .attr('aria-label', `${spec.title}, 캔들 ${candles.length}개`);
    const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

    g.append('g')
      .attr('class', 'cm-grid')
      .call(d3.axisLeft(y).tickValues(yTicks).tickSize(-iw).tickFormat(() => ''));
    g.append('g')
      .attr('class', 'cm-axis')
      .call(d3.axisLeft(y).tickValues(yTicks).tickFormat((d) => axisFormatter(unit)(+d)).tickSizeOuter(0));
    if (unit) g.append('text').attr('x', -m.left + 4).attr('y', -12).text(unit);

    // x 라벨은 폭에 맞춰 솎아냄
    const every = Math.max(1, Math.ceil(candles.length / Math.max(2, Math.floor(iw / 64))));
    g.append('g')
      .attr('class', 'cm-axis')
      .attr('transform', `translate(0,${ih})`)
      .call(
        d3
          .axisBottom(x)
          .tickValues(candles.filter((_, i) => i % every === 0).map((c) => c.t))
          .tickFormat((t) => fmtTime(t))
          .tickSizeOuter(0),
      );

    const bw = x.bandwidth();
    const cx = (c: Candle) => (x(c.t) ?? 0) + bw / 2;
    const color = (c: Candle) => (c.count === 0 ? v('--cm-missing') : c.close >= c.open ? UP : DOWN);

    const items = g.append('g').selectAll('g').data(candles).join('g');
    items
      .append('line')
      .attr('x1', cx)
      .attr('x2', cx)
      .attr('y1', (c) => y(c.high))
      .attr('y2', (c) => y(c.low))
      .style('stroke', color)
      .style('stroke-width', 1.5);
    items
      .append('rect')
      .attr('x', (c) => x(c.t) ?? 0)
      .attr('width', bw)
      .attr('y', (c) => y(Math.max(c.open, c.close)))
      .attr('height', (c) => Math.max(1.5, Math.abs(y(c.open) - y(c.close))))
      .attr('rx', Math.min(2, bw / 4))
      .style('fill', color)
      .style('stroke-dasharray', (c) => (c.count === 0 ? '2 2' : null));

    // 기준선 + 직접 라벨
    const refs = g.append('g').selectAll('g').data(references).join('g');
    refs
      .append('line')
      .attr('x1', 0)
      .attr('x2', iw)
      .attr('y1', (r) => y(r.value))
      .attr('y2', (r) => y(r.value))
      .style('stroke', v('--cm-text'))
      .style('stroke-width', 1.25)
      .style('stroke-dasharray', '6 4');
    refs
      .append('text')
      .attr('class', 'cm-strong')
      .attr('x', iw + 6)
      .attr('y', (r) => y(r.value))
      .attr('dy', '0.35em')
      .text((r) => `${r.label} ${formatValue(r.value, unit)}`);

    // 크로스헤어 + 캔들 단위 히트 영역
    const cross = g.append('line').attr('y1', 0).attr('y2', ih).style('stroke', v('--cm-axis')).style('pointer-events', 'none').style('opacity', 0);
    const step = x.step();
    g.append('g')
      .selectAll('rect')
      .data(candles)
      .join('rect')
      .attr('x', (c) => (x(c.t) ?? 0) - (step - bw) / 2)
      .attr('width', step)
      .attr('height', ih)
      .style('fill', 'transparent')
      .on('mousemove', (ev: MouseEvent, c) => {
        cross.attr('x1', cx(c)).attr('x2', cx(c)).style('opacity', 1);
        const chg = c.close - c.open;
        frame.showTip(
          {
            title: `${fmtDateTime(c.t)} 구간`,
            rows:
              c.count === 0
                ? [['상태', '샘플 없음 (결측)']]
                : [
                    ['시작', formatValue(c.open, unit)],
                    ['끝', formatValue(c.close, unit)],
                    ['최고', formatValue(c.high, unit)],
                    ['최저', formatValue(c.low, unit)],
                    ['변화', `${chg >= 0 ? '▲' : '▼'} ${formatValue(Math.abs(chg), unit)}`],
                    ['샘플 수', String(c.count)],
                  ],
          },
          pointerIn(frame.root, ev),
        );
      })
      .on('mouseleave', () => {
        cross.style('opacity', 0);
        frame.hideTip();
      });

    const over = references.flatMap((r) => (real.some((c) => c.high > r.value) ? [r.label] : []));
    frame.setNote(over.length ? { warn: true, text: `기준선 초과: ${over.join(', ')}` } : null);
  }

  function updateSide() {
    const u = current.unit;
    const hasMissing = current.candles.some((c) => c.count === 0);
    frame.setLegend([
      { label: '상승 (끝 ≥ 시작)', color: UP },
      { label: '하락 (끝 < 시작)', color: DOWN },
      ...(hasMissing ? [{ label: '결측', color: v('--cm-missing') }] : []),
      ...(current.references.length ? [{ label: '기준선', color: v('--cm-text'), shape: 'dash' as const }] : []),
    ]);
    frame.setTable({
      columns: [{ label: '구간 시작' }, ...['시작', '최고', '최저', '끝'].map((l) => ({ label: l, numeric: true })), { label: '샘플', numeric: true }],
      rows: current.candles.map((c) => [fmtDateTime(c.t), formatValue(c.open, u), formatValue(c.high, u), formatValue(c.low, u), formatValue(c.close, u), c.count]),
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
