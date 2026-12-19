import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Plus,
  X,
  Edit2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  GitBranch,
  LayoutGrid,
  Rows3,
  Building2,
  Spline,
  Minus,
  CornerDownRight,
  HelpCircle,
  Download,
  FileImage,
} from 'lucide-react';
import { useBulkUpdatePositions } from '@/hooks/useMindMap';
import type { MindMap, MindMapNode } from '@/types';
import { useThemeColorKey } from '@/lib/chartTokens';
import { mindMapPalette } from './palette';
import { BORDER_DASH, buildNodeTree, getNodeExtra, nodeDimensions, nodeColor, withAlpha, mindmapLayout, treeLayout, orgChartLayout, computeBranchColors } from './layout';
import type { LayoutMode, ConnStyle, PosMap } from './layout';
import { renderNodeShape } from './renderNodeShape';
import { ToolGroup, ToolDivider, ToolBtn } from './ToolbarPrimitives';

// ── Canvas ───────────────────────────────────────────────────────────────────
function triggerDownload(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const ARROW_DIR: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

const SHORTCUTS: [string, string][] = [
  ['방향키', '노드 선택 · 인접 노드 이동'],
  ['Insert / Ctrl + Enter', '자식 노드 추가'],
  ['Enter', '형제 노드 추가'],
  ['Delete / Backspace', '노드 삭제(확인 후)'],
  ['F2', '노드 수정'],
  ['Esc', '선택 해제'],
  ['+ / -', '확대 / 축소'],
  ['0', '100%'],
  ['Ctrl + 0', '화면 맞춤'],
  ['?', '도움말 열기 / 닫기'],
];

export interface NodeActionProps {
  mindmap: MindMap;
  onNodeSelect: (nodeId: string | null) => void;
  selectedNodeId: string | null;
  onAddChild: (parentId: string) => void;
  onAddSibling: (nodeId: string) => void;
  onEditNode: (node: MindMapNode) => void;
  onDeleteNode: (nodeId: string) => void;
  /** 노드 편집기·확인 창 등 모달이 열려 있으면 단축키를 받지 않는다(15차 A-6). */
  keyboardDisabled: boolean;
}

export function MindMapCanvas({
  mindmap,
  onNodeSelect,
  selectedNodeId,
  onAddChild,
  onAddSibling,
  onEditNode,
  onDeleteNode,
  keyboardDisabled,
}: NodeActionProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('mindmap');
  const [connStyle, setConnStyle] = useState<ConnStyle>('bezier');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [hoverShortcut, setHoverShortcut] = useState(false);
  const panStart = useRef({ x: 0, y: 0 });
  const panOrigin = useRef({ x: 0, y: 0 });
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);
  const [nodePositions, setNodePositions] = useState<PosMap>(new globalThis.Map());
  const { mutate: savePositions } = useBulkUpdatePositions(mindmap.id);
  const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 아직 서버에 보내지 않은 이동분 — 움직인 노드만 보낸다(15차 A-13, 정책 ⑦).
  const pendingMoves = useRef<PosMap>(new globalThis.Map());
  // 저장 실패 시 화면 좌표를 서버 값으로 되돌리는 트리거.
  const [resetTick, setResetTick] = useState(0);

  const nodes = mindmap.nodes;
  const { byId, children: childMap } = useMemo(() => buildNodeTree(nodes), [nodes]);
  const themeKey = useThemeColorKey();
  const palette = useMemo(() => { void themeKey; return mindMapPalette(); }, [themeKey]);
  const branchColors = useMemo(() => computeBranchColors(nodes, palette), [nodes, palette]);

  const getLayout = useCallback((targetNodes: MindMapNode[]) => {
    if (layoutMode === 'tree') return treeLayout(targetNodes, 600, 120);
    if (layoutMode === 'orgchart') return orgChartLayout(targetNodes, 600, 120);
    return mindmapLayout(targetNodes);
  }, [layoutMode]);

  useEffect(() => {
    void resetTick;
    if (nodes.length === 0) { setNodePositions(new globalThis.Map()); return; }
    const layout = getLayout(nodes);
    const map = new globalThis.Map<string, { x: number; y: number }>();
    for (const n of nodes) {
      // 30초 refetch 가 와도 아직 저장 대기 중인 이동은 덮지 않는다.
      const pending = pendingMoves.current.get(n.id);
      if (pending) map.set(n.id, pending);
      else if (n.x != null && n.y != null) map.set(n.id, { x: n.x, y: n.y });
      else map.set(n.id, layout.get(n.id) ?? { x: 600, y: 400 });
    }
    setNodePositions(map);
  }, [nodes, getLayout, resetTick]);

  /** 대기 중인 이동분을 바로 보낸다. 디바운스 타이머·언마운트(맵 전환은 key 로 언마운트)에서 호출. */
  const flushPositions = useCallback(() => {
    if (saveTimeout.current) {
      clearTimeout(saveTimeout.current);
      saveTimeout.current = null;
    }
    if (pendingMoves.current.size === 0) return;
    const updates = Array.from(pendingMoves.current.entries()).map(([id, pos]) => ({ id, ...pos }));
    pendingMoves.current = new globalThis.Map();
    savePositions(updates, { onError: () => setResetTick((t) => t + 1) });
  }, [savePositions]);

  // 화면 이탈·맵 전환 시 미반영 이동분 flush — 타이머만 지우면 마지막 800ms 안의 이동이 사라진다.
  useEffect(() => () => flushPositions(), [flushPositions]);

  // 휠 줌 — React 의 onWheel 은 passive 라 preventDefault 가 무시돼 페이지가 함께 스크롤된다(15차 A-22).
  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.min(3, Math.max(0.2, z - e.deltaY * 0.001)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleAutoLayout = () => {
    if (nodes.length === 0) return;
    const newPositions = getLayout(nodes);
    setNodePositions(newPositions);
    pendingMoves.current = new globalThis.Map(newPositions);
    flushPositions();
  };

  const fitToScreen = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const getPos = (nodeId: string) => nodePositions.get(nodeId) ?? { x: 400, y: 300 };
  const roots = childMap.get(null) ?? [];
  const rootIds = new Set(roots.map((n) => n.id));

  const handleSvgMouseDown = (e: React.MouseEvent) => {
    if (e.target === svgRef.current || (e.target as SVGElement).tagName === 'rect') {
      setIsPanning(true);
      panStart.current = { x: e.clientX, y: e.clientY };
      panOrigin.current = { ...pan };
    }
  };

  const handleSvgMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isPanning) return;
    setPan({
      x: panOrigin.current.x + (e.clientX - panStart.current.x),
      y: panOrigin.current.y + (e.clientY - panStart.current.y),
    });
  }, [isPanning]);

  const handleSvgMouseUp = () => {
    setIsPanning(false);
    if (!dragNodeId) return;
    setDragNodeId(null);
    if (pendingMoves.current.size === 0) return;
    if (saveTimeout.current) clearTimeout(saveTimeout.current);
    saveTimeout.current = setTimeout(flushPositions, 800);
  };

  const handleNodeMouseDown = (e: React.MouseEvent, nodeId: string) => {
    e.stopPropagation();
    surfaceRef.current?.focus({ preventScroll: true });
    setDragNodeId(nodeId);
    onNodeSelect(nodeId);
  };

  const handleNodeMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragNodeId || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left - pan.x) / zoom;
    const y = (e.clientY - rect.top - pan.y) / zoom;
    pendingMoves.current.set(dragNodeId, { x, y });
    setNodePositions((prev) => new globalThis.Map(prev).set(dragNodeId, { x, y }));
  }, [dragNodeId, pan, zoom]);

  const navigateToNearest = useCallback((direction: 'left' | 'right' | 'up' | 'down') => {
    if (!selectedNodeId) return;
    const from = nodePositions.get(selectedNodeId) ?? { x: 400, y: 300 };
    let bestId: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const node of nodes) {
      if (node.id === selectedNodeId) continue;
      const p = nodePositions.get(node.id) ?? { x: 400, y: 300 };
      const dx = p.x - from.x;
      const dy = p.y - from.y;
      const valid =
        (direction === 'left' && dx < 0) ||
        (direction === 'right' && dx > 0) ||
        (direction === 'up' && dy < 0) ||
        (direction === 'down' && dy > 0);
      if (!valid) continue;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = node.id;
      }
    }

    if (bestId) onNodeSelect(bestId);
  }, [selectedNodeId, nodes, onNodeSelect, nodePositions]);

  // 단축키는 캔버스(포커스 가능한 surface)에서만 받는다 — 모달·사이드바·툴바 버튼의 Tab·Enter·Backspace 를
  // 가로채지 않는다(15차 A-6). Tab 은 가로채지 않고, 자식 추가는 Insert / Ctrl+Enter.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (keyboardDisabled || e.target !== e.currentTarget || e.nativeEvent.isComposing || e.altKey) return;
    const key = e.key;
    const mod = e.ctrlKey || e.metaKey;

    if (key === '?') {
      e.preventDefault();
      setShowShortcuts((s) => !s);
      return;
    }
    if (!mod && (key === '+' || key === '=')) {
      e.preventDefault();
      setZoom((z) => Math.min(3, z + 0.1));
      return;
    }
    if (!mod && key === '-') {
      e.preventDefault();
      setZoom((z) => Math.max(0.2, z - 0.1));
      return;
    }
    if (key === '0') {
      e.preventDefault();
      if (mod) fitToScreen();
      else setZoom(1);
      return;
    }

    const dir = ARROW_DIR[key];
    if (!selectedNodeId) {
      // 선택이 없으면 방향키로 첫 루트(없으면 첫 노드)를 고른다 — 마우스 없이도 시작할 수 있게.
      if (dir) {
        e.preventDefault();
        const first = [...roots].sort((a, b) => a.sortOrder - b.sortOrder)[0] ?? nodes[0];
        if (first) onNodeSelect(first.id);
      }
      return;
    }

    if (key === 'Insert' || (key === 'Enter' && mod)) {
      e.preventDefault();
      onAddChild(selectedNodeId);
    } else if (key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onAddSibling(selectedNodeId);
    } else if (key === 'Delete' || key === 'Backspace') {
      e.preventDefault();
      onDeleteNode(selectedNodeId);
    } else if (key === 'F2') {
      e.preventDefault();
      const node = byId.get(selectedNodeId);
      if (node) onEditNode(node);
    } else if (key === 'Escape') {
      e.preventDefault();
      onNodeSelect(null);
    } else if (dir) {
      e.preventDefault();
      navigateToNearest(dir);
    }
  };

  const getEdgePath = (x1: number, y1: number, x2: number, y2: number) => {
    if (connStyle === 'straight') return `M ${x1} ${y1} L ${x2} ${y2}`;
    if (connStyle === 'elbow') {
      const mid = (x1 + x2) / 2;
      return `M ${x1} ${y1} H ${mid} V ${y2} H ${x2}`;
    }
    const mid = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
  };

  const exportMindMap = useCallback(async (format: 'svg' | 'png') => {
    const svg = svgRef.current;
    if (!svg) return;
    // 선택 핸들(추가·형제·수정·삭제)이 캡처되지 않도록 선택 해제 후 다음 프레임에 캡처.
    onNodeSelect(null);
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    const innerG = svg.querySelector('g') as SVGGraphicsElement | null;
    if (!innerG) return;
    let bbox: DOMRect;
    try { bbox = innerG.getBBox(); } catch { return; }
    const pad = 40;
    const vbX = bbox.x - pad, vbY = bbox.y - pad;
    const vbW = Math.max(1, bbox.width + pad * 2), vbH = Math.max(1, bbox.height + pad * 2);

    const clone = svg.cloneNode(true) as SVGSVGElement;
    const cloneBg = clone.querySelector('rect'); // 첫 rect = 100%/100% 투명 배경
    if (cloneBg) cloneBg.remove();
    const cg = clone.querySelector('g');
    if (cg) cg.removeAttribute('transform'); // pan/zoom 제거 → 전체 1:1
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
    clone.setAttribute('width', String(vbW));
    clone.setAttribute('height', String(vbH));
    clone.removeAttribute('class');
    clone.removeAttribute('style');
    // 흰 배경
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('x', String(vbX)); bg.setAttribute('y', String(vbY));
    bg.setAttribute('width', String(vbW)); bg.setAttribute('height', String(vbH));
    bg.setAttribute('fill', '#ffffff');
    clone.insertBefore(bg, clone.firstChild);

    const svgStr = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${svgStr}`], { type: 'image/svg+xml;charset=utf-8' });
    const ts = new Date().toISOString().slice(0, 10);

    if (format === 'svg') {
      const url = URL.createObjectURL(svgBlob);
      triggerDownload(url, `mindmap-${ts}.svg`);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    // PNG — SVG 를 이미지로 그려 canvas 래스터화 (2x).
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vbW * scale);
      canvas.height = Math.ceil(vbH * scale);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (blob) {
            const purl = URL.createObjectURL(blob);
            triggerDownload(purl, `mindmap-${ts}.png`);
            setTimeout(() => URL.revokeObjectURL(purl), 1000);
          }
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }, [onNodeSelect]);

  const selectedNode = selectedNodeId ? byId.get(selectedNodeId) : undefined;

  return (
    <div className="relative w-full h-full">
      <div
        ref={surfaceRef}
        // 캔버스는 방향키·Insert·F2 등을 직접 처리하는 복합 위젯이라 포커스를 받아야 한다(15차 A-6).
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="application"
        aria-roledescription="마인드맵 캔버스"
        aria-label={`${mindmap.title} 마인드맵 캔버스`}
        aria-describedby={hintId}
        onKeyDown={handleKeyDown}
        className="absolute inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
      >
        <p id={hintId} className="sr-only">
          방향키로 노드를 고르고 Insert 또는 Ctrl+Enter 로 자식, Enter 로 형제 노드를 추가합니다. F2 수정, Delete 삭제, 물음표 키로 단축키 도움말을 엽니다.
          키보드로 전체 구조를 보려면 상단의 목록 보기를 쓰세요.
        </p>
        <p className="sr-only" aria-live="polite">
          {selectedNode ? `선택: ${selectedNode.label}` : ''}
        </p>
        <svg
          ref={svgRef}
          className={`w-full h-full ${isPanning || dragNodeId ? 'cursor-grabbing' : 'cursor-grab'}`}
          onMouseDown={handleSvgMouseDown}
          onMouseMove={(e) => { handleSvgMouseMove(e); handleNodeMouseMove(e); }}
          onMouseUp={handleSvgMouseUp}
          onMouseLeave={handleSvgMouseUp}
          onClick={(e) => {
            const tag = (e.target as SVGElement).tagName;
            if (tag === 'svg' || tag === 'rect') onNodeSelect(null);
          }}
        >
          <rect x="0" y="0" width="100%" height="100%" fill="transparent" />
          <g transform={`translate(${pan.x},${pan.y}) scale(${zoom})`}>
            {nodes.map((node) => {
              if (!node.parentId) return null;
              const parent = byId.get(node.parentId);
              if (!parent) return null;
              const from = getPos(parent.id);
              const to = getPos(node.id);
              const parentRoot = rootIds.has(parent.id);
              const childRoot = rootIds.has(node.id);
              const pDims = nodeDimensions(parent, parentRoot);
              const cDims = nodeDimensions(node, childRoot);

              let x1 = from.x;
              let y1 = from.y;
              let x2 = to.x;
              let y2 = to.y;

              if (layoutMode === 'mindmap') {
                const goRight = to.x >= from.x;
                x1 = goRight ? from.x + pDims.w / 2 : from.x - pDims.w / 2;
                x2 = goRight ? to.x - cDims.w / 2 : to.x + cDims.w / 2;
              } else {
                x1 = from.x;
                y1 = from.y + pDims.h / 2;
                x2 = to.x;
                y2 = to.y - cDims.h / 2;
              }

              const branchColor = branchColors.get(node.id) ?? palette.root;
              return (
                <path
                  key={`edge-${node.id}`}
                  d={getEdgePath(x1, y1, x2, y2)}
                  fill="none"
                  stroke={withAlpha(branchColor, 0.5)}
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {nodes.map((node) => {
              const pos = getPos(node.id);
              const isRoot = rootIds.has(node.id);
              const isSelected = selectedNodeId === node.id;
              const color = nodeColor(node, isRoot, palette);
              const kids = childMap.get(node.id) ?? [];
              const extra = getNodeExtra(node);
              const { w: nodeW, h: nodeH } = nodeDimensions(node, isRoot);
              const shape = extra.shape ?? 'rounded';
              const strokeDasharray = BORDER_DASH[extra.borderStyle ?? 'solid'];

              return (
                <g key={node.id}
                  transform={`translate(${pos.x - nodeW / 2},${pos.y - nodeH / 2})`}
                  onMouseDown={(e) => handleNodeMouseDown(e, node.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                >
                  {renderNodeShape(
                    shape,
                    nodeW,
                    nodeH,
                    withAlpha(color, 0.15),
                    color,
                    isSelected ? 2.5 : 1.5,
                    strokeDasharray,
                  )}

                  <text
                    x={nodeW / 2}
                    y={nodeH / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={isRoot ? 12 : 11}
                    fontWeight={isRoot ? '600' : '400'}
                    fill={color}
                    className="pointer-events-none select-none"
                  >
                    {node.label.length > 18 ? `${node.label.slice(0, 16)}…` : node.label}
                  </text>

                  {kids.length > 0 && (
                    <g transform={`translate(${nodeW - 14}, -6)`}>
                      <circle r="8" fill={color} fillOpacity={0.8} />
                      <text x="0" y="0" textAnchor="middle" dominantBaseline="middle"
                        fontSize="8" fill={palette.badgeText} fontWeight="600" className="pointer-events-none select-none">
                        {kids.length}
                      </text>
                    </g>
                  )}

                  {isSelected && (
                    <g>
                      <g transform={`translate(${nodeW + 4}, ${nodeH / 2 - 20})`} onClick={(e) => { e.stopPropagation(); onAddChild(node.id); }} className="cursor-pointer">
                        <title>자식 노드 추가 (Insert)</title>
                        <circle r="9" className="fill-primary" fillOpacity={0.9} />
                        <Plus x={-5} y={-5} width={10} height={10} strokeWidth={2.5} className="text-primary-foreground pointer-events-none" aria-hidden />
                      </g>
                      <g transform={`translate(${nodeW + 4}, ${nodeH / 2})`} onClick={(e) => { e.stopPropagation(); onAddSibling(node.id); }} className="cursor-pointer">
                        <title>형제 노드 추가 (Enter)</title>
                        <circle r="9" className="fill-primary" fillOpacity={0.9} />
                        <ArrowLeftRight x={-5} y={-5} width={10} height={10} strokeWidth={2.5} className="text-primary-foreground pointer-events-none" aria-hidden />
                      </g>
                      <g transform={`translate(${nodeW + 4}, ${nodeH / 2 + 20})`} onClick={(e) => { e.stopPropagation(); onEditNode(node); }} className="cursor-pointer">
                        <title>노드 수정 (F2)</title>
                        <circle r="9" className="fill-muted-foreground" fillOpacity={0.9} />
                        <Edit2 x={-5} y={-5} width={10} height={10} strokeWidth={2.5} className="text-background pointer-events-none" aria-hidden />
                      </g>
                      <g transform={`translate(${nodeW / 2}, ${nodeH + 12})`} onClick={(e) => { e.stopPropagation(); onDeleteNode(node.id); }} className="cursor-pointer">
                        <title>노드 삭제 (Delete)</title>
                        <circle r="9" className="fill-status-critical" fillOpacity={0.8} />
                        <X x={-5} y={-5} width={10} height={10} strokeWidth={2.5} className="text-background pointer-events-none" aria-hidden />
                      </g>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <div className="absolute top-3 right-3 z-10 flex items-center gap-0.5 bg-card border border-border rounded-md p-1 shadow-card">
        <ToolGroup>
          <ToolBtn onClick={() => setZoom((z) => Math.min(3, z + 0.1))} title="확대 (+)"><ZoomIn className="w-4 h-4" /></ToolBtn>
          <ToolBtn onClick={() => setZoom((z) => Math.max(0.2, z - 0.1))} title="축소 (-)"><ZoomOut className="w-4 h-4" /></ToolBtn>
          <ToolBtn onClick={fitToScreen} title="화면 맞춤 (Ctrl+0)"><Maximize2 className="w-4 h-4" /></ToolBtn>
        </ToolGroup>
        <ToolDivider />
        <ToolGroup>
          <ToolBtn onClick={handleAutoLayout} title="자동 배치"><GitBranch className="w-4 h-4" /></ToolBtn>
        </ToolGroup>
        <ToolDivider />
        <ToolGroup>
          <ToolBtn onClick={() => setLayoutMode('mindmap')} active={layoutMode === 'mindmap'} title="마인드맵"><LayoutGrid className="w-4 h-4" /></ToolBtn>
          <ToolBtn onClick={() => setLayoutMode('tree')} active={layoutMode === 'tree'} title="트리"><Rows3 className="w-4 h-4" /></ToolBtn>
          <ToolBtn onClick={() => setLayoutMode('orgchart')} active={layoutMode === 'orgchart'} title="조직도"><Building2 className="w-4 h-4" /></ToolBtn>
        </ToolGroup>
        <ToolDivider />
        <ToolGroup>
          <ToolBtn onClick={() => setConnStyle('bezier')} active={connStyle === 'bezier'} title="베지어"><Spline className="w-4 h-4" /></ToolBtn>
          <ToolBtn onClick={() => setConnStyle('straight')} active={connStyle === 'straight'} title="직선"><Minus className="w-4 h-4" /></ToolBtn>
          <ToolBtn onClick={() => setConnStyle('elbow')} active={connStyle === 'elbow'} title="꺾은선"><CornerDownRight className="w-4 h-4" /></ToolBtn>
        </ToolGroup>
        <ToolDivider />
        <ToolGroup>
          <ToolBtn onClick={() => exportMindMap('png')} title="PNG 내보내기"><Download className="w-4 h-4" /></ToolBtn>
          <ToolBtn onClick={() => exportMindMap('svg')} title="SVG 내보내기"><FileImage className="w-4 h-4" /></ToolBtn>
        </ToolGroup>
        <span className="text-xs text-muted-foreground tabular-nums px-2 font-medium select-none">{Math.round(zoom * 100)}%</span>
      </div>

      <div className="absolute bottom-4 right-4">
        <button
          type="button"
          onClick={() => setShowShortcuts((s) => !s)}
          onMouseEnter={() => setHoverShortcut(true)}
          onMouseLeave={() => setHoverShortcut(false)}
          aria-expanded={showShortcuts}
          className="p-2 rounded-xl border border-border bg-card shadow-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
          title="단축키 도움말 (?)"
          aria-label="단축키 도움말"
        >
          <HelpCircle className="w-4 h-4" />
        </button>
      </div>

      {(showShortcuts || hoverShortcut) && (
        <div className="absolute bottom-14 right-4 bg-card border border-border rounded-md p-4 text-sm shadow-card w-80 z-20">
          <div className="flex items-center justify-between mb-1">
            <p className="font-semibold">키보드 단축키</p>
            <span className="text-xs text-muted-foreground">? 키 토글</span>
          </div>
          <p className="text-xs text-muted-foreground mb-3">캔버스를 클릭하거나 Tab 으로 캔버스에 포커스한 뒤 씁니다.</p>
          <ul className="space-y-1.5">
            {SHORTCUTS.map(([k, v]) => (
              <li key={k} className="flex items-center justify-between gap-3 text-muted-foreground">
                <kbd className="px-1.5 py-0.5 rounded-md bg-secondary border border-border text-xs font-mono text-foreground">
                  {k}
                </kbd>
                <span className="text-xs">{v}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {selectedNode?.note && (
        <div className="absolute bottom-4 left-4 bg-card border border-border rounded-md px-4 py-3 max-w-sm shadow-card">
          <div className="flex items-center gap-1.5 mb-1">
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
            <p className="text-xs font-medium text-muted-foreground">{selectedNode.label}</p>
          </div>
          <p className="text-sm whitespace-pre-wrap text-foreground/90 leading-relaxed">{selectedNode.note}</p>
        </div>
      )}
    </div>
  );
}
