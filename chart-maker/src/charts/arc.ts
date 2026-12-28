/**
 * 아크 다이어그램 — 문서를 한 줄에 놓고 상호 참조를 위쪽 호로.
 * 호 두께 = 참조 건수, 같은 분류 안 참조는 분류 색, 분류를 넘는 참조는 회색.
 * 참조가 없는 문서는 속이 빈 원 + 메모. 문서에 hover 하면 연결된 호만 강조.
 */
import * as d3 from 'd3';
import type { ArcSpec, ChartData, DocLink } from '../core/spec';
import { createFrame, pointerIn, type ChartHandle, type NotePart } from '../core/frame';
import { seriesColor, v } from '../core/theme';

type Data = ChartData['arc'];

const MIN_GAP = 22; // 문서 사이 최소 간격 — 부족하면 가로 스크롤
const MAX_COLORED = 7;

const charW = (ch: string) => (/[ㄱ-힝]/.test(ch) ? 11 : 6.5);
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

export function renderArc(container: HTMLElement, data: Data, spec: Pick<ArcSpec, 'title' | 'subtitle'>, opts: { maxArcHeight?: number } = {}): ChartHandle<Data> {
  let current = data;
  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);

  /** 분류 색: 문서 수가 많은 분류부터 고정 순서 */
  function categoryColors(): Map<string, number | null> {
    const counts = d3.rollups(current.nodes, (x) => x.length, (n) => n.category).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return new Map(counts.map(([c], i) => [c, i < MAX_COLORED ? i : null]));
  }

  function draw(width: number) {
    const { nodes, links } = current;
    frame.body.replaceChildren();
    const cc = categoryColors();
    const colorOf = (cat: string) => {
      const k = cc.get(cat);
      return k == null ? v('--cm-text-2') : seriesColor(k);
    };

    const labelLen = Math.min(150, d3.max(nodes, (n) => [...n.label].reduce((w, ch) => w + charW(ch), 0)) ?? 80);
    const drop = labelLen * Math.sin(Math.PI / 4) + 20; // 45° 회전 라벨이 차지하는 높이
    const m = { left: 24 + labelLen * 0.7, right: 24 };
    const innerW = Math.max(width - m.left - m.right, (nodes.length - 1) * MIN_GAP);
    const svgW = innerW + m.left + m.right;
    const x = d3
      .scalePoint<string>()
      .domain(nodes.map((n) => n.id))
      .range([0, innerW]);
    const maxSpan = d3.max(links, (l) => Math.abs(x(l.source)! - x(l.target)!)) ?? 0;
    const arcH = Math.min(opts.maxArcHeight ?? 220, maxSpan / 2);
    const baseY = arcH + 16;
    const H = baseY + drop + 10;

    const deg = new Map<string, number>();
    for (const l of links) {
      deg.set(l.source, (deg.get(l.source) ?? 0) + l.weight);
      deg.set(l.target, (deg.get(l.target) ?? 0) + l.weight);
    }
    const wMax = d3.max(links, (l) => l.weight) ?? 1;
    const sw = d3.scaleSqrt().domain([1, Math.max(2, wMax)]).range([1.2, 7]);
    const r = d3.scaleSqrt().domain([0, d3.max([...deg.values()]) ?? 1]).range([3.5, 9]);
    const byId = new Map(nodes.map((n) => [n.id, n]));

    const scroll = d3.select(frame.body).append('div').attr('class', 'cm-hscroll');
    const svg = scroll
      .append('svg')
      .attr('width', svgW)
      .attr('height', H)
      .attr('role', 'img')
      .attr('aria-label', `${spec.title}, 문서 ${nodes.length}건, 참조 ${links.length}쌍`);
    const g = svg.append('g').attr('transform', `translate(${m.left},${baseY})`);

    g.append('line').attr('x1', -8).attr('x2', innerW + 8).style('stroke', v('--cm-axis'));

    // 호: 반타원, 위쪽. 넓은 것부터 그려 좁은 호가 위에 오도록
    const arcPath = (l: DocLink) => {
      const a = x(l.source)!;
      const b = x(l.target)!;
      const [x1, x2] = a < b ? [a, b] : [b, a];
      const rx = (x2 - x1) / 2;
      const ry = maxSpan ? (rx / (maxSpan / 2)) * arcH : rx;
      return `M${x1},0 A${rx},${Math.max(4, ry)} 0 0 1 ${x2},0`;
    };
    const sameCat = (l: DocLink) => byId.get(l.source)?.category === byId.get(l.target)?.category;
    const sorted = [...links].sort((p, q) => Math.abs(x(q.source)! - x(q.target)!) - Math.abs(x(p.source)! - x(p.target)!));
    const arcs = g
      .append('g')
      .selectAll('path')
      .data(sorted)
      .join('path')
      .attr('d', arcPath)
      .style('fill', 'none')
      .style('stroke', (l) => (sameCat(l) ? colorOf(byId.get(l.source)!.category) : v('--cm-axis')))
      .style('stroke-width', (l) => sw(l.weight))
      .style('stroke-opacity', 0.7)
      .style('stroke-linecap', 'round')
      .on('mousemove', (ev: MouseEvent, l) =>
        frame.showTip(
          { title: `${byId.get(l.source)!.label} ↔ ${byId.get(l.target)!.label}`, rows: [['상호 참조', `${l.weight}건`], ['분류', sameCat(l) ? byId.get(l.source)!.category : '분류 간 참조']] },
          pointerIn(frame.root, ev),
        ),
      )
      .on('mouseleave', () => frame.hideTip());

    const nodeG = g
      .append('g')
      .selectAll('g')
      .data(nodes)
      .join('g')
      .attr('transform', (n) => `translate(${x(n.id)},0)`);
    nodeG
      .append('circle')
      .attr('r', (n) => r(deg.get(n.id) ?? 0))
      .style('fill', (n) => ((deg.get(n.id) ?? 0) === 0 ? v('--cm-surface') : colorOf(n.category)))
      .style('stroke', (n) => ((deg.get(n.id) ?? 0) === 0 ? colorOf(n.category) : v('--cm-surface')))
      .style('stroke-width', 2);
    const labels = nodeG
      .append('text')
      .attr('class', 'cm-label')
      .attr('transform', 'translate(4,14) rotate(-45)')
      .attr('text-anchor', 'end')
      .text((n) => fit(n.label, labelLen));

    // 문서 hover: 연결된 호·문서만 강조
    const neighbors = (id: string) => new Set(links.flatMap((l) => (l.source === id ? [l.target] : l.target === id ? [l.source] : [])));
    nodeG
      .append('rect')
      .attr('x', -MIN_GAP / 2)
      .attr('width', MIN_GAP)
      .attr('y', -14)
      .attr('height', drop + 14)
      .style('fill', 'transparent')
      .attr('class', (n) => (n.url ? 'cm-click' : null))
      .on('click', (_, n) => {
        if (n.url) window.open(n.url, '_blank', 'noopener');
      })
      .on('mousemove', (ev: MouseEvent, n) => {
        const nb = neighbors(n.id);
        arcs.classed('cm-dim', (l) => l.source !== n.id && l.target !== n.id);
        nodeG.classed('cm-dim', (o) => o.id !== n.id && !nb.has(o.id));
        labels.style('font-weight', (o) => (o.id === n.id ? 700 : null));
        const top = links
          .filter((l) => l.source === n.id || l.target === n.id)
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 5)
          .map((l) => [byId.get(l.source === n.id ? l.target : l.source)!.label, `${l.weight}건`] as [string, string]);
        frame.showTip(
          { title: n.label, rows: [['분류', n.category], ['참조 합계', `${deg.get(n.id) ?? 0}건`], ...top, ...(n.url ? ([['열기', '클릭']] as [string, string][]) : [])] },
          pointerIn(frame.root, ev),
        );
      })
      .on('mouseleave', () => {
        arcs.classed('cm-dim', false);
        nodeG.classed('cm-dim', false);
        labels.style('font-weight', null);
        frame.hideTip();
      });

    const isolated = nodes.filter((n) => (deg.get(n.id) ?? 0) === 0);
    const cross = links.filter((l) => !sameCat(l)).length;
    const parts: NotePart[] = [`문서 ${nodes.length}건 · 참조 ${links.length}쌍 (분류 간 ${cross}쌍)`];
    if (isolated.length) parts.push(`${current.omitted ? '표시된 문서끼리는 ' : ''}참조 없는 문서 ${isolated.length}건: ${isolated.slice(0, 5).map((n) => n.label).join(', ')}${isolated.length > 5 ? ' 외' : ''}`);
    if (current.omitted) parts.push({ text: `${current.omitted}건 생략`, hint: '최대 문서 수를 넘은 문서는 그리지 않습니다 — 분류 필터로 좁혀 보세요' });
    frame.setNote(parts);
  }

  function updateSide() {
    const cc = categoryColors();
    const cats = [...cc.entries()];
    frame.setLegend([
      ...cats.filter(([, k]) => k != null).map(([c, k]) => ({ label: c, color: seriesColor(k!), shape: 'circle' as const })),
      ...(cats.some(([, k]) => k == null) ? [{ label: '그 외 분류', color: v('--cm-text-2'), shape: 'circle' as const }] : []),
      { label: '분류 간 참조', color: v('--cm-axis'), shape: 'line' as const },
      { label: '참조 없음', color: v('--cm-text-2'), shape: 'glyph' as const, glyph: '○' },
    ]);
    const deg = new Map<string, number>();
    for (const l of current.links) {
      deg.set(l.source, (deg.get(l.source) ?? 0) + l.weight);
      deg.set(l.target, (deg.get(l.target) ?? 0) + l.weight);
    }
    const byId = new Map(current.nodes.map((n) => [n.id, n]));
    frame.setTable({
      columns: [{ label: '문서' }, { label: '분류' }, { label: '참조 합계', numeric: true }, { label: '주요 연결' }],
      rows: current.nodes.map((n) => [
        n.label,
        n.category,
        deg.get(n.id) ?? 0,
        current.links
          .filter((l) => l.source === n.id || l.target === n.id)
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 3)
          .map((l) => byId.get(l.source === n.id ? l.target : l.source)?.label)
          .join(', '),
      ]),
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

