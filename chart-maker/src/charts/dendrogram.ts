/**
 * 덴드로그램 — 두 가지 모드를 한 렌더러로.
 *  - hierarchy: 자원 계층. x = 깊이, 잎 옆에 값 막대 (Pod 수)
 *  - linkage  : 계층 군집. x = 합쳐진 거리, cutHeight 에서 자른 군집별 색
 * 잎이 maxLeaves 를 넘으면 아래쪽 그룹부터 접고, 내부 노드를 클릭해 펼치거나 접는다.
 */
import * as d3 from 'd3';
import type { ChartData, DendrogramSpec, TreeNode } from '../core/spec';
import { createFrame, pointerIn, type ChartHandle } from '../core/frame';
import { seriesColor, v } from '../core/theme';
import { clustersAt } from '../transforms/cluster';
import { countLeaves } from '../transforms/tree';

type Data = ChartData['dendrogram'];

const ROW_H = 22;
const MAX_COLORED = 7; // 범주색 8개 중 7개 + 나머지 회색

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

interface Placed {
  node: TreeNode;
  depth: number;
  x: number;
  y: number;
  parent?: Placed;
  collapsed: boolean;
  leaves: number;
  total: number;
  colorKey: number | null;
}

const isInternal = (n: TreeNode) => (n.children?.length ?? 0) > 0;

/** 보이는 잎이 max 이하가 될 때까지 아래쪽 그룹부터 접는다 */
export function initialCollapse(root: TreeNode, max: number, mode: Data['mode']): Set<string> {
  const collapsed = new Set<string>();
  const visibleLeaves = (n: TreeNode): number => (!isInternal(n) || collapsed.has(n.id) ? 1 : n.children!.reduce((s, c) => s + visibleLeaves(c), 0));
  while (visibleLeaves(root) > max) {
    // 자식이 모두 잎(또는 접힘)인 펼쳐진 내부 노드 = 접을 후보
    const cands: TreeNode[] = [];
    const walk = (n: TreeNode) => {
      if (!isInternal(n) || collapsed.has(n.id)) return;
      if (n.children!.every((c) => !isInternal(c) || collapsed.has(c.id))) cands.push(n);
      else n.children!.forEach(walk);
    };
    walk(root);
    const pick = cands
      .filter((c) => c !== root)
      .sort((a, b) => (mode === 'linkage' ? (a.height ?? 0) - (b.height ?? 0) : b.children!.length - a.children!.length))[0];
    if (!pick) break;
    collapsed.add(pick.id);
  }
  return collapsed;
}

export function renderDendrogram(
  container: HTMLElement,
  data: Data,
  spec: Pick<DendrogramSpec, 'title' | 'subtitle' | 'options'>,
): ChartHandle<Data> {
  let current = data;
  let collapsed = initialCollapse(data.root, spec.options.maxLeaves, data.mode);

  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);
  frame.setActions([
    { label: '모두 펼치기', onClick: () => ((collapsed = new Set()), frame.redraw()) },
    { label: '기본 보기', onClick: () => ((collapsed = initialCollapse(current.root, spec.options.maxLeaves, current.mode)), frame.redraw()) },
  ]);

  /** 색 기준: hierarchy = 1단계 자식(네임스페이스), linkage = cutHeight 군집 */
  function colorMap(): Map<string, number | null> {
    const { root, mode, cutHeight } = current;
    const out = new Map<string, number | null>();
    if (mode === 'linkage') {
      if (cutHeight == null) return out;
      const cl = clustersAt(root, cutHeight);
      const leafIds = (n: TreeNode): string[] => (isInternal(n) ? n.children!.flatMap(leafIds) : [n.id]);
      const walk = (n: TreeNode) => {
        const ks = new Set(leafIds(n).map((id) => cl.get(id)));
        const k = ks.size === 1 ? [...ks][0]! : null;
        out.set(n.id, k != null && k < MAX_COLORED ? k : null);
        n.children?.forEach(walk);
      };
      walk(root);
      return out;
    }
    const tops = [...(root.children ?? [])].sort((a, b) => sumValue(b) - sumValue(a));
    tops.forEach((t, i) => {
      const k = i < MAX_COLORED ? i : null;
      const walk = (n: TreeNode) => {
        out.set(n.id, k);
        n.children?.forEach(walk);
      };
      walk(t);
    });
    return out;
  }

  function draw(width: number) {
    const { root, mode, valueLabel, cutHeight } = current;
    frame.body.replaceChildren();
    const colors = colorMap();
    const hasValues = mode === 'hierarchy' && sumValue(root) > 0;

    // 보이는 트리 배치: 잎 순서대로 y, 내부 노드는 첫·끝 자식의 가운데
    const placed: Placed[] = [];
    let leafIdx = 0;
    const place = (n: TreeNode, depth: number, parent?: Placed): Placed => {
      const isCollapsed = collapsed.has(n.id) && isInternal(n);
      const p: Placed = { node: n, depth, x: 0, y: 0, parent, collapsed: isCollapsed, leaves: countLeaves(n), total: sumValue(n), colorKey: colors.get(n.id) ?? null };
      placed.push(p);
      if (isInternal(n) && !isCollapsed) {
        const kids = n.children!.map((c) => place(c, depth + 1, p));
        p.y = (kids[0]!.y + kids[kids.length - 1]!.y) / 2;
      } else {
        p.y = leafIdx++ * ROW_H + ROW_H / 2;
      }
      return p;
    };
    place(root, 0);
    const visLeaves = placed.filter((p) => !isInternal(p.node) || p.collapsed);
    const maxDepth = d3.max(placed, (p) => p.depth) ?? 1;

    const labelW = Math.min(240, Math.max(110, width * 0.28));
    const barW = hasValues ? Math.min(160, width * 0.18) : 0;
    const m = { top: mode === 'hierarchy' ? 26 : 10, left: 14, right: 12 + barW + labelW, bottom: mode === 'linkage' ? 48 : 6 };
    const tw = Math.max(80, width - m.left - m.right);
    const H = m.top + visLeaves.length * ROW_H + m.bottom;

    const hMax = d3.max(placed, (p) => p.node.height ?? 0) || 1;
    const xDist = d3.scaleLinear().domain([hMax, 0]).range([0, tw]);
    for (const p of placed) {
      const leafLike = !isInternal(p.node) || p.collapsed;
      p.x = mode === 'linkage' ? (leafLike ? tw : xDist(p.node.height ?? 0)) : leafLike ? tw : (p.depth / maxDepth) * tw;
    }

    const svg = d3.select(frame.body).append('svg').attr('width', width).attr('height', H).attr('role', 'img').attr('aria-label', `${spec.title}, 잎 ${visLeaves.length}개`);
    const g = svg.append('g').attr('transform', `translate(${m.left},${m.top})`);
    const color = (k: number | null) => (k == null ? v('--cm-axis') : seriesColor(k));
    const ink = (k: number | null) => (k == null ? v('--cm-text-2') : seriesColor(k));

    if (mode === 'hierarchy') {
      // 단계 제목 (깊이별 가장 흔한 kind)
      for (let d = 0; d < maxDepth; d++) {
        const kinds = d3.rollups(placed.filter((p) => p.depth === d), (v2) => v2.length, (p) => p.node.kind ?? '');
        const k = kinds.sort((a, b) => b[1] - a[1])[0]?.[0];
        if (k) g.append('text').attr('x', (d / maxDepth) * tw).attr('y', -12).text(k);
      }
      g.append('text').attr('x', tw + 10).attr('y', -12).text('워크로드');
      if (hasValues) g.append('text').attr('x', tw + labelW).attr('y', -12).text(valueLabel);
    } else {
      g.append('g')
        .attr('class', 'cm-axis')
        .attr('transform', `translate(0,${visLeaves.length * ROW_H + 6})`)
        .call(d3.axisBottom(xDist).ticks(Math.max(2, Math.floor(tw / 80))).tickSizeOuter(0));
      g.append('text').attr('x', 0).attr('y', visLeaves.length * ROW_H + 44).text(`← ${valueLabel} (멀수록 덜 비슷함)`);
      if (cutHeight != null) {
        g.append('line')
          .attr('x1', xDist(cutHeight))
          .attr('x2', xDist(cutHeight))
          .attr('y1', -4)
          .attr('y2', visLeaves.length * ROW_H + 4)
          .style('stroke', v('--cm-text'))
          .style('stroke-dasharray', '5 4');
      }
    }

    // 가지 (직각 꺾은선)
    g.append('g')
      .selectAll('path')
      .data(placed.filter((p) => p.parent))
      .join('path')
      .attr('d', (p) => `M${p.parent!.x},${p.parent!.y} V${p.y} H${p.x}`)
      .style('fill', 'none')
      .style('stroke', (p) => color(p.colorKey))
      .style('stroke-width', 1.5);

    // 노드
    const nodes = g.append('g').selectAll('g').data(placed).join('g').attr('transform', (p) => `translate(${p.x},${p.y})`);
    nodes
      .append('circle')
      .attr('r', (p) => (p.depth === 0 ? 5 : isInternal(p.node) ? 4 : 3))
      .style('fill', (p) => (p.collapsed ? v('--cm-surface') : color(p.colorKey)))
      .style('stroke', (p) => (p.collapsed ? color(p.colorKey) : v('--cm-surface')))
      .style('stroke-width', 1.5);

    // 내부 노드 이름 (hierarchy 모드만)
    if (mode === 'hierarchy') {
      nodes
        .filter((p) => isInternal(p.node) && !p.collapsed)
        .append('text')
        .attr('class', 'cm-strong')
        .attr('x', 6)
        .attr('y', -7)
        // 배경색 테두리로 지나가는 가지 선 위에서도 읽히게
        .style('paint-order', 'stroke')
        .style('stroke', v('--cm-surface'))
        .style('stroke-width', 4)
        .style('stroke-linejoin', 'round')
        .text((p) => fit(p.node.name, Math.max(60, tw / Math.max(1, maxDepth) - 10)));
    }

    // 잎(또는 접힌 그룹) 라벨 + 값 막대
    const leafG = g.append('g').selectAll('g').data(visLeaves).join('g').attr('transform', (p) => `translate(${tw + 10},${p.y})`);
    leafG
      .append('text')
      .attr('class', 'cm-label')
      .attr('dy', '0.35em')
      .text((p) => (p.collapsed ? `▸ ${fit(p.node.name || '그룹', labelW - 70)} (${p.leaves}개)` : fit(p.node.name, labelW - 16)));
    if (hasValues) {
      const vmax = d3.max(visLeaves, (p) => p.total) || 1;
      const bx = labelW - 10;
      leafG
        .append('rect')
        .attr('x', bx)
        .attr('y', -6)
        .attr('height', 12)
        .attr('rx', 3)
        .attr('width', (p) => Math.max(1, (p.total / vmax) * (barW - 36)))
        .style('fill', (p) => color(p.colorKey));
      leafG
        .append('text')
        .attr('x', (p) => bx + Math.max(1, (p.total / vmax) * (barW - 36)) + 6)
        .attr('dy', '0.35em')
        .text((p) => String(p.total));
    }

    // 상호작용: 행 hover = 잎 정보, 내부 노드 클릭 = 접기·펼치기
    const pathOf = (p: Placed) => {
      const names: string[] = [];
      for (let q: Placed | undefined = p.parent; q; q = q.parent) if (q.node.name) names.unshift(q.node.name);
      return names.join(' › ');
    };
    leafG
      .append('rect')
      .attr('x', -tw - 10)
      .attr('y', -ROW_H / 2)
      .attr('width', tw + 10 + labelW + barW)
      .attr('height', ROW_H)
      .style('fill', 'transparent')
      .attr('class', (p) => (p.collapsed ? 'cm-click' : null))
      .on('click', (_, p) => {
        if (p.collapsed) {
          collapsed.delete(p.node.id);
          frame.redraw();
        }
      })
      .on('mousemove', (ev: MouseEvent, p) => {
        const rows: [string, string][] = [];
        if (pathOf(p)) rows.push(['상위', pathOf(p)]);
        if (p.node.kind) rows.push(['종류', p.node.kind]);
        if (p.collapsed) rows.push(['포함', `잎 ${p.leaves}개 (클릭해 펼치기)`]);
        if (hasValues) rows.push([valueLabel, String(p.total)]);
        if (p.node.detail) rows.push(['상태', p.node.detail]);
        if (mode === 'linkage' && p.colorKey != null) rows.push(['군집', `#${p.colorKey + 1}`]);
        frame.showTip({ title: p.node.name || '그룹', rows }, pointerIn(frame.root, ev));
      })
      .on('mouseleave', () => frame.hideTip());

    // 클릭 대상은 맨 위 레이어 (잎 행 hover 영역에 가려지지 않게)
    g.append('g')
      .selectAll('circle')
      .data(placed.filter((p) => isInternal(p.node) && !p.collapsed && p.depth > 0))
      .join('circle')
      .attr('cx', (p) => p.x)
      .attr('cy', (p) => p.y)
      .attr('r', 10)
      .attr('class', 'cm-click')
      .style('fill', 'transparent')
      .on('click', (_, p) => {
        collapsed.add(p.node.id);
        frame.hideTip();
        frame.redraw();
      })
      .on('mousemove', (ev: MouseEvent, p) =>
        frame.showTip(
          {
            title: p.node.name || '군집',
            rows: [
              ['잎 수', String(p.leaves)],
              ...(mode === 'linkage' ? ([['합쳐진 거리', (p.node.height ?? 0).toFixed(3)]] as [string, string][]) : []),
              ...(hasValues ? ([[valueLabel, String(p.total)]] as [string, string][]) : []),
              ['동작', '클릭해 접기'],
            ],
          },
          pointerIn(frame.root, ev),
        ),
      )
      .on('mouseleave', () => frame.hideTip());

    const nCollapsed = placed.filter((p) => p.collapsed).length;
    const parts: string[] = [];
    if (mode === 'hierarchy') {
      parts.push(`${root.children?.length ?? 0}개 그룹 · 잎 ${countLeaves(root)}개${hasValues ? ` · ${valueLabel} 합계 ${sumValue(root)}` : ''}`);
    } else {
      parts.push(`문서 ${countLeaves(root)}건`);
      if (cutHeight != null) parts.push(`거리 ${cutHeight} 기준 군집 ${new Set(clustersAt(root, cutHeight).values()).size}개`);
    }
    if (nCollapsed) parts.push(`접힌 그룹 ${nCollapsed}개 (▸ 클릭해 펼치기)`);
    frame.setNote(parts.join(' · '));
  }

  function updateSide() {
    const { root, mode, cutHeight, valueLabel } = current;
    if (mode === 'hierarchy') {
      const tops = [...(root.children ?? [])].sort((a, b) => sumValue(b) - sumValue(a));
      frame.setLegend([
        ...tops.slice(0, MAX_COLORED).map((t, i) => ({ label: t.name, color: seriesColor(i) })),
        ...(tops.length > MAX_COLORED ? [{ label: `그 외 ${tops.length - MAX_COLORED}개`, color: v('--cm-axis') }] : []),
      ]);
    } else if (cutHeight != null) {
      const sizes = d3.rollups([...clustersAt(root, cutHeight).values()], (x) => x.length, (k) => k).sort((a, b) => a[0] - b[0]);
      frame.setLegend([
        ...sizes.filter(([k]) => k < MAX_COLORED).map(([k, n]) => ({ label: `군집 ${k + 1} (${n}건)`, color: seriesColor(k) })),
        ...(sizes.length > MAX_COLORED ? [{ label: '작은 군집', color: v('--cm-axis') }] : []),
        { label: `기준 거리 ${cutHeight}`, color: v('--cm-text'), shape: 'dash' as const },
      ]);
    } else frame.setLegend([]);

    const cl = mode === 'linkage' && cutHeight != null ? clustersAt(root, cutHeight) : null;
    const rows: (string | number)[][] = [];
    const walk = (n: TreeNode, path: string[]) => {
      if (!isInternal(n)) rows.push([n.name, path.join(' › '), n.kind ?? '', mode === 'hierarchy' ? (n.value ?? '') : cl ? `#${(cl.get(n.id) ?? 0) + 1}` : '']);
      else n.children!.forEach((c) => walk(c, n.name ? [...path, n.name] : path));
    };
    walk(root, []);
    frame.setTable({
      columns: [{ label: '이름' }, { label: '상위' }, { label: '종류' }, { label: mode === 'hierarchy' ? valueLabel : '군집', numeric: mode === 'hierarchy' }],
      rows,
    });
  }

  updateSide();
  frame.redraw();
  return {
    root: frame.root,
    update(next) {
      current = next;
      collapsed = initialCollapse(next.root, spec.options.maxLeaves, next.mode);
      updateSide();
      frame.redraw();
    },
    destroy: () => frame.destroy(),
  };
}

function sumValue(n: TreeNode): number {
  return n.children?.length ? n.children.reduce((s, c) => s + sumValue(c), 0) : (n.value ?? 0);
}
