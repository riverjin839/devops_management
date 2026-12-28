/**
 * 카토그램 (Dorling) — 리전마다 원 하나. 원 면적 = 규모(Pod·노드 수 등), 색 = 지표(순차 4단계).
 * 원은 실제 위치 근처에 두되 겹치지 않게 밀어내고, 많이 밀린 원은 실제 위치까지 가는 선을 긋는다.
 * 배경 지도는 world-atlas 110m 육지 윤곽 (번들에 포함, 외부 요청 없음).
 */
import * as d3 from 'd3';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import landTopo from 'world-atlas/land-110m.json';
import type { CartogramSpec, ChartData, RegionDatum } from '../core/spec';
import { createFrame, pointerIn, type ChartHandle } from '../core/frame';
import { sequentialColors, sequentialInk, v } from '../core/theme';
import { formatValue } from '../core/format';
import { dorling } from '../transforms/regions';

type Data = ChartData['cartogram'];

const topo = landTopo as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(topo, topo.objects.land);

/** 색 구간: percent 는 0–100 고정(리전 간 비교 쉽게), 그 외는 관측 범위를 nice 하게 */
export function colorBins(values: number[], unit: string | null, bins: number): number[] {
  const hi = unit === 'percent' ? 100 : d3.nice(0, d3.max(values) ?? 1, bins)[1] || 1;
  return d3.range(1, bins).map((i) => (hi * i) / bins);
}

export function renderCartogram(
  container: HTMLElement,
  data: Data,
  spec: Pick<CartogramSpec, 'title' | 'subtitle'> & { options?: { colorBins?: number } },
): ChartHandle<Data> {
  let current = data;
  const nBins = spec.options?.colorBins ?? 4;
  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);

  const colored = () => current.colorUnit != null;
  const thresholds = () => colorBins(current.regions.flatMap((r) => (r.color == null ? [] : [r.color])), current.colorUnit, nBins);
  const fills = sequentialColors(nBins);
  const inks = sequentialInk(nBins);
  const binOf = (val: number) => d3.bisectRight(thresholds(), val);
  const fillOf = (r: RegionDatum) => (!colored() ? fills[Math.min(1, nBins - 1)]! : r.color == null ? v('--cm-missing') : fills[binOf(r.color)]!);
  const inkOf = (r: RegionDatum) => (!colored() ? inks[Math.min(1, nBins - 1)]! : r.color == null ? v('--cm-text') : inks[binOf(r.color)]!);
  const fmtSize = (n: number) => (Number.isInteger(n) ? n.toLocaleString('ko-KR') : formatValue(n, ''));
  const fmtColor = (n: number | null) => (n == null ? '데이터 없음' : formatValue(n, current.colorUnit ?? ''));

  function draw(width: number) {
    const { regions } = current;
    frame.body.replaceChildren();
    if (!regions.length) {
      d3.select(frame.body).append('p').attr('class', 'cm-note').attr('title', '내장 좌표표에 없는 리전은 추가 리전 좌표(coordinates)로 위치를 지정합니다').text('좌표 있는 리전 없음');
      return;
    }

    // 리전이 모인 범위만 보여 주되 너무 좁아지지 않게 (경도 60°·위도 35° 이상)
    const lons = regions.map((r) => r.lon);
    const lats = regions.map((r) => r.lat);
    let [x0, x1] = [d3.min(lons)! - 20, d3.max(lons)! + 20];
    let [y0, y1] = [d3.min(lats)! - 15, d3.max(lats)! + 15];
    if (x1 - x0 < 60) [x0, x1] = [(x0 + x1) / 2 - 30, (x0 + x1) / 2 + 30];
    if (y1 - y0 < 35) [y0, y1] = [(y0 + y1) / 2 - 17.5, (y0 + y1) / 2 + 17.5];
    // 넓게 퍼져 있으면 세계 전체 (남극 제외)
    if (x1 - x0 >= 180) [x0, x1, y0, y1] = [-180, 180, Math.min(-50, y0), Math.max(75, y1)];
    [y0, y1] = [Math.max(-58, y0), Math.min(80, y1)];
    const projection = d3.geoNaturalEarth1();
    const pts: [number, number][] = [];
    for (const lon of d3.range(5).map((i) => x0 + ((x1 - x0) * i) / 4))
      for (const lat of [y0, (y0 + y1) / 2, y1]) pts.push([Math.max(-180, Math.min(180, lon)), lat]);
    const extent = { type: 'MultiPoint' as const, coordinates: pts };
    // 폭에 맞춘 뒤 높이를 정하고, 너무 높으면 높이에 맞춘다
    projection.fitWidth(width - 16, extent);
    const [[, by0], [, by1]] = d3.geoPath(projection).bounds(extent);
    const H = Math.round(Math.max(200, Math.min(460, by1 - by0 + 16)));
    projection.fitExtent([[8, 8], [width - 8, H - 8]], extent);
    const path = d3.geoPath(projection);

    const maxSize = d3.max(regions, (r) => r.size) ?? 1;
    const maxR = Math.max(16, Math.min(64, width * 0.075, H * 0.16));
    // 이 반지름 이상이면 이름을 원 안에 (좁은 화면에서도 가장 큰 원은 안에)
    const INSIDE_R = Math.min(24, maxR * 0.9);
    const items = regions.map((r) => {
      const [px, py] = projection([r.lon, r.lat]) ?? [width / 2, H / 2];
      return { ...r, x0: px, y0: py, r: Math.max(4, Math.sqrt(r.size / maxSize) * maxR) };
    });
    const placed = dorling(items, { w: width, h: H });

    const svg = d3
      .select(frame.body)
      .append('svg')
      .attr('width', width)
      .attr('height', H)
      .attr('role', 'img')
      .attr('aria-label', `${spec.title}, 리전 ${regions.length}곳. 가장 큰 리전 ${regions[0]!.id} ${current.sizeLabel} ${fmtSize(regions[0]!.size)}`);
    const defs = svg.append('defs');
    const clipId = `cm-clip-${Math.random().toString(36).slice(2, 8)}`;
    defs.append('clipPath').attr('id', clipId).append('rect').attr('width', width).attr('height', H).attr('rx', 8);

    const map = svg.append('g').attr('clip-path', `url(#${clipId})`);
    map.append('rect').attr('width', width).attr('height', H).attr('rx', 8).style('fill', v('--cm-surface-2'));
    map.append('path').datum(d3.geoGraticule10()).attr('d', path).style('fill', 'none').style('stroke', v('--cm-grid')).style('stroke-width', 0.6);
    map.append('path').datum(land).attr('d', path).style('fill', v('--cm-surface')).style('stroke', v('--cm-axis')).style('stroke-width', 0.6);

    // 밀려난 원: 실제 위치 점 + 연결선
    const moved = placed.filter((p) => Math.hypot(p.x - p.x0, p.y - p.y0) > p.r * 0.6);
    const leaders = svg.append('g');
    leaders
      .selectAll('line')
      .data(moved)
      .join('line')
      .attr('x1', (p) => p.x0)
      .attr('y1', (p) => p.y0)
      .attr('x2', (p) => p.x)
      .attr('y2', (p) => p.y)
      .style('stroke', v('--cm-text-2'))
      .style('stroke-width', 1);
    leaders
      .selectAll('circle')
      .data(moved)
      .join('circle')
      .attr('cx', (p) => p.x0)
      .attr('cy', (p) => p.y0)
      .attr('r', 2)
      .style('fill', v('--cm-text-2'));

    const nodes = svg
      .append('g')
      .selectAll('g')
      .data([...placed].sort((a, b) => b.r - a.r))
      .join('g')
      .attr('transform', (p) => `translate(${p.x},${p.y})`);
    nodes
      .append('circle')
      .attr('r', (p) => p.r)
      .style('fill', fillOf)
      .style('stroke-width', 1.5)
      .style('stroke-dasharray', (p) => (colored() && p.color == null ? '3 2' : null))
      .style('stroke', (p) => (colored() && p.color == null ? v('--cm-text-2') : v('--cm-surface')));

    const big = nodes.filter((p) => p.r >= INSIDE_R);
    big
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '-0.15em')
      .style('fill', inkOf)
      .style('font-weight', 600)
      .style('font-size', '12px')
      .text((p) => p.label);
    big
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '1.05em')
      .style('fill', inkOf)
      .text((p) => fmtSize(p.size));
    // 작은 원 라벨: 큰 리전부터 놓고, 이미 놓인 라벨·원과 겹치면 생략 (툴팁·표에서 확인)
    const boxes: [number, number, number, number][] = placed.map((p) => [p.x - p.r * 0.8, p.y - p.r * 0.8, p.x + p.r * 0.8, p.y + p.r * 0.8]);
    const hit = (b: [number, number, number, number]) => boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    const labeled = new Set<string>();
    for (const p of [...placed].sort((a, b) => b.size - a.size)) {
      if (p.r >= INSIDE_R) continue;
      const w = [...p.label].reduce((acc, ch) => acc + (/[ㄱ-힝]/.test(ch) ? 11 : 6.5), 0);
      const b: [number, number, number, number] = [p.x - w / 2, p.y + p.r + 1, p.x + w / 2, p.y + p.r + 15];
      if (hit(b) || b[0] < 0 || b[2] > width || b[3] > H) continue;
      boxes.push(b);
      labeled.add(p.id);
    }
    // 원 위에 그려야 다른 원에 가리지 않는다
    svg
      .append('g')
      .style('pointer-events', 'none')
      .selectAll('text')
      .data(placed.filter((p) => p.r < INSIDE_R && labeled.has(p.id)))
      .join('text')
      .attr('class', 'cm-label')
      .attr('text-anchor', 'middle')
      .attr('x', (p) => p.x)
      .attr('y', (p) => p.y + p.r + 12)
      .style('paint-order', 'stroke')
      .style('stroke', v('--cm-surface-2'))
      .style('stroke-width', 3)
      .style('stroke-linejoin', 'round')
      .text((p) => p.label);

    nodes
      .on('mousemove', (ev: MouseEvent, p) => {
        nodes.classed('cm-dim', (o) => o !== p);
        frame.showTip(
          {
            title: p.label === p.id ? p.id : `${p.label} (${p.id})`,
            rows: [
              [current.sizeLabel, fmtSize(p.size)],
              ...(colored() ? ([['지표', fmtColor(p.color)]] as [string, string][]) : []),
              ...(p.detail ? ([['구성', p.detail]] as [string, string][]) : []),
            ],
          },
          pointerIn(frame.root, ev),
        );
      })
      .on('mouseleave', () => {
        nodes.classed('cm-dim', false);
        frame.hideTip();
      });

    const total = d3.sum(regions, (r) => r.size) + d3.sum(current.unclassified, (u) => u.size);
    const top = regions[0]!;
    const notes = [`${current.sizeLabel} 합계 ${fmtSize(total)} · 가장 큰 리전 ${top.label} ${fmtSize(top.size)} (${Math.round((top.size / total) * 100)}%)`];
    if (colored()) {
      const hot = regions.filter((r) => r.color != null).sort((a, b) => b.color! - a.color!)[0];
      if (hot) notes.push(`지표 최고 ${hot.label} ${fmtColor(hot.color)}`);
    }
    if (current.unclassified.length) {
      notes.push(
        `지도에 못 놓은 항목: ${current.unclassified
          .slice(0, 4)
          .map((u) => `${u.id} ${fmtSize(u.size)}`)
          .join(', ')}${current.unclassified.length > 4 ? ' 외' : ''} (coordinates 로 위치 지정 가능)`,
      );
    }
    frame.setNote(notes.join(' · '));
  }

  function updateSide() {
    const t = thresholds();
    const fmtT = (x: number) => (current.colorUnit === 'percent' && Number.isInteger(x) ? `${x}%` : formatValue(x, current.colorUnit ?? ''));
    frame.setLegend(
      colored()
        ? [
            ...fills.map((c, i) => ({
              label: i === 0 ? `< ${fmtT(t[0]!)}` : i === fills.length - 1 ? `≥ ${fmtT(t[i - 1]!)}` : `${fmtT(t[i - 1]!)}–${fmtT(t[i]!)}`,
              color: c,
              shape: 'circle' as const,
            })),
            ...(current.regions.some((r) => r.color == null) ? [{ label: '데이터 없음', color: v('--cm-missing'), shape: 'circle' as const }] : []),
            { label: `원 면적 = ${current.sizeLabel}`, color: v('--cm-text-2'), shape: 'glyph' as const, glyph: '◯' },
          ]
        : [{ label: `원 면적 = ${current.sizeLabel}`, color: fills[Math.min(1, fills.length - 1)]!, shape: 'circle' as const }],
    );
    frame.setTable({
      columns: [
        { label: '리전' },
        { label: '위치' },
        { label: current.sizeLabel, numeric: true },
        ...(colored() ? [{ label: `지표 (${current.colorUnit})`, numeric: true }] : []),
        { label: '구성' },
      ],
      rows: [
        ...current.regions.map((r) => [r.id, r.label, r.size, ...(colored() ? [fmtColor(r.color)] : []), r.detail ?? '']),
        ...current.unclassified.map((u) => [u.id, '좌표 없음', u.size, ...(colored() ? ['-'] : []), '']),
      ],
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
