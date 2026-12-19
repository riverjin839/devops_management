import type { MindMapNode } from '@/types';
import type { MindMapPalette } from './palette';

const NODE_W_ROOT = 130;
const NODE_H_ROOT = 44;
const NODE_W = 106;
const NODE_H = 34;
const H_GAP = 150;
const V_GAP = 24;
const LEVEL_GAP = 120;
const SIBLING_GAP = 26;

export const BORDER_DASH: Record<NodeBorderStyle, string | undefined> = {
  solid: undefined,
  dashed: '6,3',
  dotted: '2,3',
};

const SIZE_MULTIPLIER: Record<NodeSize, number> = {
  sm: 0.8,
  md: 1,
  lg: 1.25,
};

export type LayoutMode = 'mindmap' | 'tree' | 'orgchart';
export type ConnStyle = 'bezier' | 'straight' | 'elbow';
export type NodeShape = 'rect' | 'rounded' | 'pill' | 'circle' | 'diamond' | 'hexagon' | 'parallelogram' | 'cloud';
export type NodeBorderStyle = 'solid' | 'dashed' | 'dotted';
export type NodeSize = 'sm' | 'md' | 'lg';

export type PosMap = globalThis.Map<string, { x: number; y: number }>;

interface NodeExtra {
  shape?: NodeShape;
  borderStyle?: NodeBorderStyle;
  size?: NodeSize;
}

export const NODE_SHAPES: { value: NodeShape; label: string }[] = [
  { value: 'rect', label: '사각형' },
  { value: 'rounded', label: '둥근 사각형' },
  { value: 'pill', label: '알약' },
  { value: 'circle', label: '원' },
  { value: 'diamond', label: '마름모' },
  { value: 'hexagon', label: '육각형' },
  { value: 'parallelogram', label: '평행사변형' },
  { value: 'cloud', label: '구름' },
];

export const BORDER_OPTIONS: { value: NodeBorderStyle; label: string }[] = [
  { value: 'solid', label: '실선' },
  { value: 'dashed', label: '파선' },
  { value: 'dotted', label: '점선' },
];

export const SIZE_OPTIONS: { value: NodeSize; label: string }[] = [
  { value: 'sm', label: '작게' },
  { value: 'md', label: '보통' },
  { value: 'lg', label: '크게' },
];

// ── Tree helpers ─────────────────────────────────────────────────────────────
export function buildNodeTree(nodes: MindMapNode[]) {
  const byId = new globalThis.Map(nodes.map((n): [string, MindMapNode] => [n.id, n]));
  const children = new globalThis.Map<string | null, MindMapNode[]>();
  for (const n of nodes) {
    const pid = n.parentId ?? null;
    if (!children.has(pid)) children.set(pid, []);
    children.get(pid)!.push(n);
  }
  return { byId, children };
}

export function getNodeExtra(node: MindMapNode): NodeExtra {
  return (node.extra ?? {}) as NodeExtra;
}

export function nodeDimensions(node: MindMapNode, isRoot: boolean) {
  const baseW = isRoot ? NODE_W_ROOT : NODE_W;
  const baseH = isRoot ? NODE_H_ROOT : NODE_H;
  const extra = getNodeExtra(node);
  const scale = SIZE_MULTIPLIER[extra.size ?? 'md'];
  return { w: baseW * scale, h: baseH * scale };
}

export function nodeColor(node: MindMapNode, isRoot: boolean, palette: MindMapPalette) {
  if (node.color) return node.color;
  return isRoot ? palette.root : palette.node;
}

function rgbaFromHex(hex: string, alpha: number) {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** 사용자 hex(node.color)와 토큰 리터럴(cssVarColor 의 `hsl(h, s, l)`)을 모두 받아 투명도를 입힌다. */
export function withAlpha(color: string, alpha: number) {
  if (color.startsWith('#')) return rgbaFromHex(color, alpha);
  const m = /^hsl\(([^)]*)\)$/.exec(color);
  return m ? `hsla(${m[1]}, ${alpha})` : color;
}

export function getNodeShapePath(shape: NodeShape, w: number, h: number): string {
  switch (shape) {
    case 'diamond':
      return `${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`;
    case 'hexagon': {
      const inset = Math.max(12, w * 0.16);
      return `${inset},0 ${w - inset},0 ${w},${h / 2} ${w - inset},${h} ${inset},${h} 0,${h / 2}`;
    }
    case 'parallelogram': {
      const skew = Math.max(10, w * 0.14);
      return `${skew},0 ${w},0 ${w - skew},${h} 0,${h}`;
    }
    default:
      return '';
  }
}
function subtreeHeight(nodeId: string, childMap: globalThis.Map<string | null, MindMapNode[]>): number {
  const kids = childMap.get(nodeId) ?? [];
  if (kids.length === 0) return NODE_H + V_GAP;
  return kids.reduce((sum, k) => sum + subtreeHeight(k.id, childMap), 0);
}

function placeBranch(
  nodeId: string,
  parentX: number,
  centerY: number,
  dir: 1 | -1,
  childMap: globalThis.Map<string | null, MindMapNode[]>,
  positions: PosMap,
) {
  const kids = (childMap.get(nodeId) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
  if (kids.length === 0) return;

  const totalH = kids.reduce((s, k) => s + subtreeHeight(k.id, childMap), 0) - V_GAP;
  let y = centerY - totalH / 2;
  const childX = parentX + dir * H_GAP;

  for (const kid of kids) {
    const kh = subtreeHeight(kid.id, childMap);
    const ky = y + (kh - V_GAP) / 2;
    positions.set(kid.id, { x: childX, y: ky });
    placeBranch(kid.id, childX, ky, dir, childMap, positions);
    y += kh;
  }
}

export function mindmapLayout(nodes: MindMapNode[], cx = 600, cy = 400): PosMap {
  const positions: PosMap = new globalThis.Map();
  const { children } = buildNodeTree(nodes);
  const roots = (children.get(null) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
  if (roots.length === 0) return positions;

  const placeRoot = (root: MindMapNode, rootCx: number, rootCy: number) => {
    positions.set(root.id, { x: rootCx, y: rootCy });
    const kids = (children.get(root.id) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
    const half = Math.ceil(kids.length / 2);
    const rightKids = kids.slice(0, half);
    const leftKids = kids.slice(half);

    const placeSide = (sideKids: MindMapNode[], dir: 1 | -1) => {
      if (sideKids.length === 0) return;
      const totalH = sideKids.reduce((s, k) => s + subtreeHeight(k.id, children), 0) - V_GAP;
      let y = rootCy - totalH / 2;
      for (const kid of sideKids) {
        const kh = subtreeHeight(kid.id, children);
        const ky = y + (kh - V_GAP) / 2;
        positions.set(kid.id, { x: rootCx + dir * H_GAP, y: ky });
        placeBranch(kid.id, rootCx + dir * H_GAP, ky, dir, children, positions);
        y += kh;
      }
    };

    placeSide(rightKids, 1);
    placeSide(leftKids, -1);
  };

  if (roots.length === 1) {
    placeRoot(roots[0], cx, cy);
  } else {
    const rowH = NODE_H_ROOT + V_GAP;
    const totalH = roots.length * rowH - V_GAP;
    let ry = cy - totalH / 2;
    for (const root of roots) {
      placeRoot(root, cx, ry + NODE_H_ROOT / 2);
      ry += rowH;
    }
  }
  return positions;
}

function computeDownHeight(nodeId: string, childMap: globalThis.Map<string | null, MindMapNode[]>): number {
  const kids = childMap.get(nodeId) ?? [];
  if (kids.length === 0) return NODE_W;
  const sum = kids.reduce((acc, kid) => acc + computeDownHeight(kid.id, childMap), 0) + SIBLING_GAP * (kids.length - 1);
  return Math.max(NODE_W, sum);
}

function placeBranchDown(
  nodeId: string,
  centerX: number,
  y: number,
  childMap: globalThis.Map<string | null, MindMapNode[]>,
  positions: PosMap,
) {
  positions.set(nodeId, { x: centerX, y });
  const kids = (childMap.get(nodeId) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
  if (kids.length === 0) return;

  const widths = kids.map((k) => computeDownHeight(k.id, childMap));
  const totalW = widths.reduce((a, b) => a + b, 0) + SIBLING_GAP * (kids.length - 1);
  let cursor = centerX - totalW / 2;

  kids.forEach((kid, idx) => {
    const subtreeW = widths[idx];
    const childX = cursor + subtreeW / 2;
    placeBranchDown(kid.id, childX, y + LEVEL_GAP, childMap, positions);
    cursor += subtreeW + SIBLING_GAP;
  });
}

export function treeLayout(nodes: MindMapNode[], cx = 600, cy = 120): PosMap {
  const positions: PosMap = new globalThis.Map();
  const { children } = buildNodeTree(nodes);
  const roots = (children.get(null) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
  if (roots.length === 0) return positions;

  const widths = roots.map((r) => computeDownHeight(r.id, children));
  const totalW = widths.reduce((a, b) => a + b, 0) + SIBLING_GAP * (roots.length - 1);
  let cursor = cx - totalW / 2;

  roots.forEach((root, idx) => {
    const subtreeW = widths[idx];
    const x = cursor + subtreeW / 2;
    placeBranchDown(root.id, x, cy, children, positions);
    cursor += subtreeW + SIBLING_GAP;
  });

  return positions;
}

export function orgChartLayout(nodes: MindMapNode[], cx = 600, cy = 120): PosMap {
  return treeLayout(nodes, cx, cy);
}

/** 노드별 가지 색 — 부모를 따라 올라가며 첫 루트의 몇 번째 가지인지 찾는다.
 *  API 로 순환 `parent_id` 가 들어와도 멈추지 않도록 방문 집합으로 루프를 끊는다(15차 A-20). */
export function computeBranchColors(nodes: MindMapNode[], palette: MindMapPalette): globalThis.Map<string, string> {
  const { byId, children } = buildNodeTree(nodes);
  const out = new globalThis.Map<string, string>();
  const roots = (children.get(null) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
  const root = roots[0];
  if (!root) {
    for (const n of nodes) out.set(n.id, palette.root);
    return out;
  }

  const rootKids = (children.get(root.id) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
  const branchIndex = new globalThis.Map(rootKids.map((kid, idx) => [kid.id, idx % palette.branch.length]));

  for (const n of nodes) {
    let color = palette.root;
    const visited = new Set<string>();
    let cur: MindMapNode | undefined = n;
    while (cur && cur.parentId && !visited.has(cur.id)) {
      visited.add(cur.id);
      if (cur.parentId === root.id) { color = palette.branch[branchIndex.get(cur.id) ?? 0]; break; }
      cur = byId.get(cur.parentId);
    }
    out.set(n.id, color);
  }
  return out;
}

/** 하위 노드 수(자기 자신 제외) — 순환이 있어도 방문 집합으로 끝난다. */
export function countDescendants(nodeId: string, childMap: globalThis.Map<string | null, MindMapNode[]>): number {
  const visited = new Set<string>([nodeId]);
  const stack = [...(childMap.get(nodeId) ?? [])];
  let count = 0;
  while (stack.length) {
    const n = stack.pop()!;
    if (visited.has(n.id)) continue;
    visited.add(n.id);
    count += 1;
    stack.push(...(childMap.get(n.id) ?? []));
  }
  return count;
}

/** 개요 트리용 평탄화 — 루트부터 깊이 우선. 부모가 없거나 순환에 갇혀 루트에서 닿지 않는 노드는
 *  끝에 최상위로 붙여 목록 보기에서도 빠지지 않게 한다(방문 집합으로 순환 차단). */
interface OutlineRow {
  node: MindMapNode;
  level: number;
  parentId: string | null;
  hasKids: boolean;
  posInSet: number;
  setSize: number;
}

export function flattenOutline(
  nodes: MindMapNode[],
  childMap: globalThis.Map<string | null, MindMapNode[]>,
  collapsed: Set<string>,
): OutlineRow[] {
  const rows: OutlineRow[] = [];
  const visited = new Set<string>();
  const sortKids = (list: MindMapNode[]) => [...list].sort((a, b) => a.sortOrder - b.sortOrder);

  // 접힌 가지의 자손도 "닿은 노드"로 표시해 아래 고아 판정에 섞이지 않게 한다.
  const markVisited = (n: MindMapNode) => {
    if (visited.has(n.id)) return;
    visited.add(n.id);
    for (const k of childMap.get(n.id) ?? []) markVisited(k);
  };

  const walk = (list: MindMapNode[], level: number, parentId: string | null) => {
    const kids = sortKids(list).filter((k) => !visited.has(k.id));
    kids.forEach((n, idx) => {
      if (visited.has(n.id)) return;
      visited.add(n.id);
      const sub = (childMap.get(n.id) ?? []).filter((k) => !visited.has(k.id));
      rows.push({ node: n, level, parentId, hasKids: sub.length > 0, posInSet: idx + 1, setSize: kids.length });
      if (!collapsed.has(n.id)) walk(sub, level + 1, n.id);
      else for (const d of sub) markVisited(d);
    });
  };

  walk(childMap.get(null) ?? [], 1, null);
  const stray = nodes.filter((n) => !visited.has(n.id));
  if (stray.length) walk(stray.filter((n) => !visited.has(n.id)), 1, null);
  return rows;
}
