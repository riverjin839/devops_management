/**
 * 잔차 플롯 — x = 예측값, y = 실측 − 예측.
 * 평균 ± kσ 밖 점은 이상치(위험색 + ⚠ 라벨), 예측값 구간별 평균선으로 편향과 분산 증가를 보여준다.
 * 최근접 점 탐색은 Delaunay 로 해서 점이 많아도 hover 가 가볍다.
 */
import * as d3 from 'd3';
import type { ChartData, ResidualPoint, ResidualSpec } from '../core/spec';
import { createFrame, pointerIn, type ChartHandle } from '../core/frame';
import { seriesColor, v } from '../core/theme';
import { axisFormatter, formatValue, niceDomain, ticksFor } from '../core/format';
import { residualStats, samplePoints } from '../transforms/residuals';

type Data = ChartData['residual'];

export function renderResidual(
  container: HTMLElement,
  data: Data,
  spec: Pick<ResidualSpec, 'title' | 'subtitle' | 'options'>,
  opts: { height?: number } = {},
): ChartHandle<Data> {
  let current = data;
  const H = opts.height ?? 380;
  const k = spec.options.sigma;
  const POINT = seriesColor(0);
  const TREND = seriesColor(1);

  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);

  function draw(width: number) {
    const { unit } = current;
    const stats = residualStats(current.points, k);
    const outlierIds = new Set(stats.outliers.map((p) => p.id));
    const pts = samplePoints(current.points, spec.options.maxPoints, outlierIds);
    frame.body.replaceChildren();

    const m = { top: 14, right: 20, bottom: 40, left: 68 };
    const iw = Math.max(120, width - m.left - m.right);
    const ih = H - m.top - m.bottom;

    const xTickN = Math.max(2, Math.floor(iw / 80));
    const [x0, x1] = d3.extent(pts, (p) => p.predicted) as [number, number];
    const x = d3.scaleLinear().domain(niceDomain(x0 ?? 0, x1 ?? 1, xTickN, unit)).range([0, iw]);
    const lim = Math.max(d3.max(pts, (p) => Math.abs(p.residual)) ?? 1, Math.abs(stats.mean) + k * stats.sd) * 1.1 || 1;
    const y = d3.scaleLinear().domain(niceDomain(-lim, lim, 6, unit)).range([ih, 0]);
    const yTicks = ticksFor(...(y.domain() as [number, number]), 6, unit);
    const xTicks = ticksFor(...(x.domain() as [number, number]), xTickN, unit);

    const svg = d3
      .select(frame.body)
      .append('svg')
      .attr('width', width)
      .attr('height', H)
      .attr('role', 'img')
      .attr('aria-label', `${spec.title}, 점 ${pts.length}개, 이상치 ${stats.outliers.length}개`);
    const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);

    g.append('g').attr('class', 'cm-grid').call(d3.axisLeft(y).tickValues(yTicks).tickSize(-iw).tickFormat(() => ''));
    g.append('g').attr('class', 'cm-axis').call(d3.axisLeft(y).tickValues(yTicks).tickFormat((d) => (+d > 0 ? '+' : '') + axisFormatter(unit)(+d)).tickSizeOuter(0));
    g.append('g')
      .attr('class', 'cm-axis')
      .attr('transform', `translate(0,${ih})`)
      .call(d3.axisBottom(x).tickValues(xTicks).tickFormat((d) => axisFormatter(unit)(+d)).tickSizeOuter(0));
    g.append('text').attr('x', iw / 2).attr('y', ih + 34).attr('text-anchor', 'middle').text(`예측값${unit ? ` (${unit})` : ''}`);
    g.append('text')
      .attr('transform', `translate(${-58},${ih / 2}) rotate(-90)`)
      .attr('text-anchor', 'middle')
      .text('잔차 = 실측 − 예측');

    // 0 선, ±kσ 선
    g.append('line').attr('x1', 0).attr('x2', iw).attr('y1', y(0)).attr('y2', y(0)).style('stroke', v('--cm-text')).style('stroke-width', 1.25);
    for (const sgn of [1, -1]) {
      const yy = y(stats.mean + sgn * k * stats.sd);
      g.append('line').attr('x1', 0).attr('x2', iw).attr('y1', yy).attr('y2', yy).style('stroke', v('--cm-text-2')).style('stroke-dasharray', '5 4');
      g.append('text')
        .attr('x', iw)
        .attr('y', yy - 5)
        .attr('text-anchor', 'end')
        .text(`${sgn > 0 ? '+' : '−'}${k}σ`);
    }

    // 구간 평균 (편향) — 점 아래에 깔리도록 먼저 그림
    if (stats.trend.length >= 2) {
      g.append('path')
        .datum(stats.trend)
        .attr(
          'd',
          d3
            .line<(typeof stats.trend)[number]>()
            .x((d) => x(d.x))
            .y((d) => y(d.mean))
            .curve(d3.curveMonotoneX),
        )
        .style('fill', 'none')
        .style('stroke', TREND)
        .style('stroke-width', 2);
    }

    const normal = pts.filter((p) => !outlierIds.has(p.id));
    const outs = pts.filter((p) => outlierIds.has(p.id));
    g.append('g')
      .selectAll('circle')
      .data(normal)
      .join('circle')
      .attr('cx', (p) => x(p.predicted))
      .attr('cy', (p) => y(p.residual))
      .attr('r', 3.5)
      .style('fill', POINT)
      .style('fill-opacity', 0.85)
      .style('stroke', v('--cm-surface'))
      .style('stroke-width', 1);
    g.append('g')
      .selectAll('circle')
      .data(outs)
      .join('circle')
      .attr('cx', (p) => x(p.predicted))
      .attr('cy', (p) => y(p.residual))
      .attr('r', 5)
      .style('fill', v('--cm-critical'))
      .style('stroke', v('--cm-surface'))
      .style('stroke-width', 2);
    // 라벨은 상위 N 개만 (전 점 라벨 금지)
    g.append('g')
      .selectAll('text')
      .data(stats.outliers.slice(0, spec.options.maxOutlierLabels))
      .join('text')
      .attr('class', 'cm-strong')
      .attr('x', (p) => x(p.predicted) + (x(p.predicted) > iw - 150 ? -8 : 8))
      .attr('text-anchor', (p) => (x(p.predicted) > iw - 150 ? 'end' : 'start'))
      .attr('y', (p) => y(p.residual))
      .attr('dy', '0.35em')
      .text((p) => `⚠ ${p.id}`);

    // hover: 최근접 점
    const ring = g.append('circle').attr('r', 8).style('fill', 'none').style('stroke', v('--cm-text')).style('stroke-width', 1.5).style('opacity', 0).style('pointer-events', 'none');
    const delaunay = d3.Delaunay.from(pts, (p) => x(p.predicted), (p) => y(p.residual));
    g.append('rect')
      .attr('width', iw)
      .attr('height', ih)
      .style('fill', 'transparent')
      .on('mousemove', (ev: MouseEvent) => {
        const [mx, my] = d3.pointer(ev);
        const i = delaunay.find(mx, my);
        const p: ResidualPoint | undefined = pts[i];
        if (!p || Math.hypot(x(p.predicted) - mx, y(p.residual) - my) > 30) {
          ring.style('opacity', 0);
          frame.hideTip();
          return;
        }
        ring.attr('cx', x(p.predicted)).attr('cy', y(p.residual)).style('opacity', 1);
        const z = stats.sd ? (p.residual - stats.mean) / stats.sd : 0;
        frame.showTip(
          {
            title: `${outlierIds.has(p.id) ? '⚠ 이상치 · ' : ''}${p.id}`,
            rows: [
              ...(p.namespace ? ([['네임스페이스', p.namespace]] as [string, string][]) : []),
              ['예측', formatValue(p.predicted, unit)],
              ['실측', formatValue(p.actual, unit)],
              ['잔차', `${p.residual > 0 ? '+' : ''}${formatValue(p.residual, unit)}`],
              ['표준점수', `${z >= 0 ? '+' : ''}${z.toFixed(1)}σ`],
            ],
          },
          pointerIn(frame.root, ev),
        );
      })
      .on('mouseleave', () => {
        ring.style('opacity', 0);
        frame.hideTip();
      });

    frame.setNote(describe(stats, unit, current.points.length, pts.length));
  }

  function updateSide() {
    const u = current.unit;
    const stats = residualStats(current.points, k);
    frame.setLegend([
      { label: `대상 (±${k}σ 이내)`, color: POINT, shape: 'circle' },
      { label: `⚠ 이상치 (±${k}σ 밖)`, color: v('--cm-critical'), shape: 'circle' },
      { label: '예측값 구간별 평균', color: TREND, shape: 'line' },
    ]);
    const outIds = new Set(stats.outliers.map((p) => p.id));
    frame.setTable({
      columns: [{ label: '대상' }, { label: '네임스페이스' }, { label: '예측', numeric: true }, { label: '실측', numeric: true }, { label: '잔차', numeric: true }, { label: '이상치' }],
      rows: [...current.points]
        .sort((a, b) => Math.abs(b.residual) - Math.abs(a.residual))
        .map((p) => [p.id, p.namespace ?? '', formatValue(p.predicted, u), formatValue(p.actual, u), formatValue(p.residual, u), outIds.has(p.id) ? '⚠ 예' : '']),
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

/** 통계에서 읽어낸 사실만 문장으로 */
function describe(stats: ReturnType<typeof residualStats>, unit: string, total: number, shown: number): string {
  const parts: string[] = [];
  parts.push(`n=${stats.n}, 평균 잔차 ${stats.mean >= 0 ? '+' : ''}${formatValue(stats.mean, unit)}, σ=${formatValue(stats.sd, unit)}, 이상치 ${stats.outliers.length}개`);
  const t = stats.trend;
  if (t.length >= 3) {
    const first = t[0]!.spread;
    const last = t[t.length - 1]!.spread;
    // 관찰된 사실만 적고 처방은 하지 않는다 (구간당 점 수가 적으면 우연일 수 있음)
    if (first > 0 && last / first >= 1.5) parts.push(`예측값이 큰 구간의 오차 폭이 작은 구간의 ${(last / first).toFixed(1)}배`);
  }
  if (stats.sd > 0 && Math.abs(stats.mean) > 0.5 * stats.sd) {
    // 위험의 종류는 자원마다 다르다: 메모리는 OOM, CPU 는 스로틀링 (실제 위험은 limit 설정에 달림)
    const risk = unit === 'bytes' ? ' — 이 값으로 limit 를 잡으면 OOM 가능' : unit === 'cores' ? ' — 이 값으로 limit 를 잡으면 스로틀링 가능' : '';
    parts.push(stats.mean > 0 ? `전체적으로 과소 예측(실측이 더 큼)${risk}` : '전체적으로 과대 예측(실측이 더 작음)');
  }
  if (shown < total) parts.push(`점 ${total}개 중 ${shown}개 표본 표시 (이상치는 모두 포함)`);
  return parts.join(' · ');
}
