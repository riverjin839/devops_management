import { useMemo, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { WorkGuideTreeNode } from '@/types';
import type { ServiceGroup } from './serviceTree';

// 인라인 스타일 금지(frontend/CLAUDE.md) — 깊이별 들여쓰기 클래스. 더 깊으면 마지막 단계로 둔다.
const INDENT = ['pl-0', 'pl-3.5', 'pl-7', 'pl-10', 'pl-14', 'pl-[4.5rem]', 'pl-[5.25rem]'];

interface DocTreeProps {
  nodes: WorkGuideTreeNode[];
  /** 지금 연 문서 — 강조하고 조상을 펼친다 */
  activeId?: string;
  /** 끌어 놓기로 상위 문서를 바꾼다. 없으면 끌기 꺼짐(viewer). null = 최상위로 */
  onMove?: (id: string, parentId: string | null) => void;
  /** 문서가 아닌 묶음 줄(서비스 탭) — 끌 수 없고, 누르면 `onGroup`, 숫자는 묶음 안 문서 수 */
  groups?: Map<string, ServiceGroup>;
  onGroup?: (group: ServiceGroup) => void;
  /** 처음에 접어 둘 노드 */
  initialCollapsed?: Iterable<string>;
}

/** 문서 위계 트리(D-287) — `parent_id` 로 그린다. 상위가 안 보이는(비공개·다른 테넌트) 문서는 최상위로 올린다. */
export function DocTree({ nodes, activeId, onMove, groups, onGroup, initialCollapsed }: DocTreeProps) {
  const { roots, children, parentOf } = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    const kids = new Map<string, WorkGuideTreeNode[]>();
    const top: WorkGuideTreeNode[] = [];
    const parent = new Map<string, string>();
    for (const n of nodes) {
      if (n.parentId && ids.has(n.parentId) && n.parentId !== n.id) {
        kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
        parent.set(n.id, n.parentId);
      } else {
        top.push(n);
      }
    }
    return { roots: top, children: kids, parentOf: parent };
  }, [nodes]);

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(initialCollapsed));
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  // 연 문서의 조상은 접혀 있어도 펼쳐 보인다.
  const forcedOpen = useMemo(() => {
    const open = new Set<string>();
    let cur = activeId ? parentOf.get(activeId) : undefined;
    while (cur && !open.has(cur)) { open.add(cur); cur = parentOf.get(cur); }
    return open;
  }, [activeId, parentOf]);

  const isDescendant = (id: string, maybeAncestor: string) => {
    let cur: string | undefined = id;
    while (cur) { if (cur === maybeAncestor) return true; cur = parentOf.get(cur); }
    return false;
  };

  const drop = (e: DragEvent, parentId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    const id = dragId;
    setDragId(null); setOverId(null);
    if (!id || !onMove || id === parentId) return;
    if (parentId && isDescendant(parentId, id)) return;
    if ((parentOf.get(id) ?? null) === parentId) return;
    onMove(id, parentId);
  };

  const toggle = (id: string) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const render = (n: WorkGuideTreeNode, depth: number) => {
    const kids = children.get(n.id) ?? [];
    const open = kids.length > 0 && (!collapsed.has(n.id) || forcedOpen.has(n.id));
    const group = groups?.get(n.id);
    return (
      <li key={n.id} role="treeitem" aria-expanded={kids.length ? open : undefined} aria-selected={n.id === activeId}>
        <div
          draggable={Boolean(onMove) && !group}
          onDragStart={(e) => { setDragId(n.id); e.dataTransfer.effectAllowed = 'move'; }}
          onDragEnd={() => { setDragId(null); setOverId(null); }}
          onDragOver={(e) => { if (dragId && dragId !== n.id) { e.preventDefault(); setOverId(n.id); } }}
          onDragLeave={() => setOverId((cur) => (cur === n.id ? null : cur))}
          onDrop={(e) => drop(e, n.id)}
          className={cn(
            'flex h-7 items-center gap-0.5 rounded-xl pr-2 text-sm', INDENT[Math.min(depth, INDENT.length - 1)],
            n.id === activeId ? 'bg-primary/10 text-primary font-semibold' : 'hover:bg-secondary/60',
            overId === n.id && 'ring-1 ring-primary',
          )}
        >
          {kids.length ? (
            <button type="button" onClick={() => toggle(n.id)} aria-label={open ? '접기' : '펼치기'} title={open ? '접기' : '펼치기'}
              className="flex h-6 w-6 flex-none items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary">
              {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          ) : <span className="w-6 flex-none" aria-hidden />}
          {group ? (
            <button type="button" onClick={() => onGroup?.(group)} title={`${n.title} 문서만 보기`} aria-pressed={n.id === activeId}
              className="h-full min-w-0 flex-1 truncate rounded text-left font-semibold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary">
              {n.title}
            </button>
          ) : (
            <Link to={`/documents/guide/${n.id}`} title={n.title}
              className="flex h-full min-w-0 flex-1 items-center gap-1 truncate focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded">
              <span className="truncate">{n.title}</span>
              {n.visibility === 'private' && <Lock className="h-3 w-3 flex-none text-muted-foreground" aria-label="비공개" />}
            </Link>
          )}
          {kids.length > 0 && <span className="text-xs tabular-nums text-muted-foreground">{group?.count ?? kids.length}</span>}
        </div>
        {open && <ul role="group">{kids.map((k) => render(k, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <ul
      role="tree"
      aria-label="문서 트리"
      onDragOver={(e) => { if (dragId) e.preventDefault(); }}
      onDrop={(e) => drop(e, null)}
      className="space-y-px"
    >
      {roots.map((n) => render(n, 0))}
    </ul>
  );
}
