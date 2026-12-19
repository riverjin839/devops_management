import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Plus, Trash2, Edit2, ChevronRight } from 'lucide-react';
import { buildNodeTree, flattenOutline } from './layout';
import type { NodeActionProps } from './MindMapCanvas';

// ── Outline (목록 보기 — 캔버스 대안, 15차 A-16·정책 ⑧) ─────────────────────────
export function MindMapOutline({
  mindmap,
  onNodeSelect,
  selectedNodeId,
  onAddChild,
  onAddSibling,
  onEditNode,
  onDeleteNode,
  keyboardDisabled,
}: NodeActionProps) {
  const nodes = mindmap.nodes;
  const { children: childMap } = useMemo(() => buildNodeTree(nodes), [nodes]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const rows = useMemo(() => flattenOutline(nodes, childMap, collapsed), [nodes, childMap, collapsed]);
  const treeRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef(new globalThis.Map<string, HTMLLIElement>());
  const refocusAfterDelete = useRef(false);
  const fid = useId();

  const requestDelete = (id: string) => {
    refocusAfterDelete.current = true;
    onDeleteNode(id);
  };

  const activeId = rows.some((r) => r.node.id === selectedNodeId) ? selectedNodeId : rows[0]?.node.id ?? null;

  // 로빙 탭 인덱스 — 트리 안에 포커스가 있을 때만 선택 행으로 포커스를 옮긴다.
  useEffect(() => {
    if (!activeId) return;
    const el = itemRefs.current.get(activeId);
    const active = document.activeElement;
    // 트리 안에 있었거나, 트리에서 시작한 삭제로 포커스가 사라졌으면(body) 선택 행으로 되돌린다.
    const lost = refocusAfterDelete.current && active === document.body;
    if (el && (treeRef.current?.contains(active) || lost) && active !== el) {
      refocusAfterDelete.current = false;
      el.focus();
    }
  }, [activeId]);

  const setOpen = (id: string, open: boolean) => {
    setCollapsed((prev) => {
      if (open === !prev.has(id)) return prev;
      const next = new Set(prev);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addChild = (id: string) => {
    setOpen(id, true);
    onAddChild(id);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (keyboardDisabled || e.nativeEvent.isComposing || e.altKey) return;
    const target = e.target as HTMLElement;
    if (target.getAttribute('role') !== 'treeitem') return;
    const idx = rows.findIndex((r) => r.node.id === target.dataset.nodeId);
    if (idx < 0) return;
    const row = rows[idx];
    const id = row.node.id;
    const isOpen = row.hasKids && !collapsed.has(id);
    const mod = e.ctrlKey || e.metaKey;
    const select = (i: number) => { const r = rows[i]; if (r) onNodeSelect(r.node.id); };

    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); select(Math.min(rows.length - 1, idx + 1)); break;
      case 'ArrowUp': e.preventDefault(); select(Math.max(0, idx - 1)); break;
      case 'Home': e.preventDefault(); select(0); break;
      case 'End': e.preventDefault(); select(rows.length - 1); break;
      case 'ArrowRight':
        e.preventDefault();
        if (row.hasKids && !isOpen) setOpen(id, true);
        else if (isOpen) select(idx + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (isOpen) setOpen(id, false);
        else if (row.parentId) onNodeSelect(row.parentId);
        break;
      case 'Insert': e.preventDefault(); addChild(id); break;
      case 'Enter':
        e.preventDefault();
        if (mod) addChild(id);
        else if (!e.shiftKey) onAddSibling(id);
        break;
      case 'F2': e.preventDefault(); onEditNode(row.node); break;
      case 'Delete':
      case 'Backspace': e.preventDefault(); requestDelete(id); break;
      default:
    }
  };

  const actionBtn = 'p-1 rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground';

  return (
    <div className="absolute inset-0 overflow-y-auto p-4">
      <p id={`${fid}-hint`} className="text-xs text-muted-foreground mb-2">
        ↑↓ 이동 · ←→ 접기/펼치기 · Enter 형제 추가 · Insert 또는 Ctrl+Enter 자식 추가 · F2 수정 · Delete 삭제
      </p>
      <ul
        ref={treeRef}
        role="tree"
        aria-label={`${mindmap.title} 노드 목록`}
        aria-describedby={`${fid}-hint`}
        onKeyDown={handleKeyDown}
        className="space-y-0.5"
      >
        {rows.map((r) => {
          const n = r.node;
          const isSelected = n.id === selectedNodeId;
          const isOpen = r.hasKids && !collapsed.has(n.id);
          return (
            <li
              key={n.id}
              ref={(el) => { if (el) itemRefs.current.set(n.id, el); else itemRefs.current.delete(n.id); }}
              role="treeitem"
              data-node-id={n.id}
              aria-level={r.level}
              aria-posinset={r.posInSet}
              aria-setsize={r.setSize}
              aria-selected={isSelected}
              aria-expanded={r.hasKids ? isOpen : undefined}
              aria-label={n.label}
              aria-describedby={n.note ? `${fid}-note-${n.id}` : undefined}
              tabIndex={n.id === activeId ? 0 : -1}
              onClick={() => onNodeSelect(n.id)}
              onFocus={(e) => { if (e.target === e.currentTarget && !isSelected) onNodeSelect(n.id); }}
              className={`group flex items-center gap-1.5 pr-2 py-1.5 rounded-xl cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                isSelected ? 'bg-primary/10' : 'hover:bg-secondary'
              }`}
              style={{ paddingLeft: `${(r.level - 1) * 20 + 8}px` }}
            >
              {r.hasKids ? (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => { e.stopPropagation(); setOpen(n.id, !isOpen); }}
                  className="p-0.5 rounded-xl text-muted-foreground hover:bg-secondary"
                  title={isOpen ? '접기' : '펼치기'}
                  aria-label={isOpen ? `${n.label} 접기` : `${n.label} 펼치기`}
                >
                  <ChevronRight className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                </button>
              ) : (
                <span className="w-[18px] flex-shrink-0" aria-hidden="true" />
              )}
              <span
                className={`w-2 h-2 rounded-full flex-shrink-0 ${n.color ? '' : 'bg-muted-foreground'}`}
                style={n.color ? { backgroundColor: n.color } : undefined}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className={`block text-sm truncate ${r.level === 1 ? 'font-semibold' : ''}`}>{n.label}</span>
                {n.note && (
                  <span id={`${fid}-note-${n.id}`} className="block text-xs text-muted-foreground truncate">{n.note}</span>
                )}
              </span>
              <span className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                <button type="button" tabIndex={-1} onClick={(e) => { e.stopPropagation(); addChild(n.id); }}
                  className={actionBtn} title="자식 노드 추가" aria-label={`${n.label}에 자식 노드 추가`}>
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button type="button" tabIndex={-1} onClick={(e) => { e.stopPropagation(); onAddSibling(n.id); }}
                  className={actionBtn} title="형제 노드 추가" aria-label={`${n.label}의 형제 노드 추가`}>
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>
                <button type="button" tabIndex={-1} onClick={(e) => { e.stopPropagation(); onEditNode(n); }}
                  className={actionBtn} title="노드 수정" aria-label={`${n.label} 수정`}>
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button type="button" tabIndex={-1} onClick={(e) => { e.stopPropagation(); requestDelete(n.id); }}
                  className={`${actionBtn} hover:text-status-critical`} title="노드 삭제" aria-label={`${n.label} 삭제`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
