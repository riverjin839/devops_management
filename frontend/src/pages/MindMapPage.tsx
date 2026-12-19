import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Map as MapIcon,
  Plus,
  Trash2,
  Edit2,
  ChevronRight,
  ExternalLink,
  Link2,
  ListTree,
  Network,
} from 'lucide-react';
import {
  useMindMaps,
  useMindMap,
  useCreateMindMap,
  useUpdateMindMap,
  useDeleteMindMap,
  useCreateNode,
  useUpdateNode,
  useDeleteNode,
} from '@/hooks/useMindMap';
import type { MindMapListItem, MindMapNode, MindMapUpdate } from '@/types';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, Skeleton, TenantScopeSelect } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { buildNodeTree, countDescendants, NodeEditor, TextInputDialog, MindMapCanvas, MindMapOutline } from '@/components/mindmap';
import type { NodeShape, NodeBorderStyle, NodeSize, NodeEditorValue, NodeActionProps } from '@/components/mindmap';

// ── Main Page ────────────────────────────────────────────────────────────────
type ViewMode = 'canvas' | 'outline';
const VIEW_MODE_KEY = 'mindmap.viewMode';

function readViewMode(): ViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === 'outline' ? 'outline' : 'canvas';
  } catch {
    return 'canvas';
  }
}

const inputCls = cn(fieldClass, 'w-full h-8 px-2.5 text-sm');

export function MindMapPage() {
  const mapsQuery = useMindMaps();
  const maps = useMemo(() => mapsQuery.data ?? [], [mapsQuery.data]);
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const mapQuery = useMindMap(selectedMapId);
  const currentMap = mapQuery.data;
  const createMap = useCreateMindMap();
  const updateMap = useUpdateMindMap();
  const deleteMap = useDeleteMindMap();
  const createNode = useCreateNode(selectedMapId ?? '');
  const updateNode = useUpdateNode(selectedMapId ?? '');
  const deleteNode = useDeleteNode(selectedMapId ?? '');
  const formId = useId();

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showCreateMap, setShowCreateMap] = useState(false);
  const [editingMapTitle, setEditingMapTitle] = useState('');
  const [editingMapConfluence, setEditingMapConfluence] = useState('');
  const [editingMapTenant, setEditingMapTenant] = useState<string | null>(null);
  const [nodeEditorState, setNodeEditorState] = useState<{
    mode: 'create' | 'edit';
    parentId?: string;
    node?: MindMapNode;
  } | null>(null);
  const [mapDialog, setMapDialog] = useState<{ kind: 'rename' | 'confluence'; map: MindMapListItem } | null>(null);
  const [mapToDelete, setMapToDelete] = useState<MindMapListItem | null>(null);
  const [nodeToDelete, setNodeToDelete] = useState<MindMapNode | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(readViewMode);

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try { localStorage.setItem(VIEW_MODE_KEY, mode); } catch { /* 저장 불가(사생활 보호 모드 등) — 이번 세션만 유지 */ }
  };

  // 목록이 바뀌면(첫 로드·삭제) 선택을 유효한 맵으로 맞춘다.
  useEffect(() => {
    if (!mapsQuery.isSuccess) return;
    if (selectedMapId && maps.some((m) => m.id === selectedMapId)) return;
    const next = maps[0]?.id ?? null;
    if (next !== selectedMapId) {
      setSelectedMapId(next);
      setSelectedNodeId(null);
    }
  }, [mapsQuery.isSuccess, maps, selectedMapId]);

  const resetCreateForm = () => {
    setShowCreateMap(false);
    setEditingMapTitle('');
    setEditingMapConfluence('');
    setEditingMapTenant(null);
  };

  const handleCreateMap = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = editingMapTitle.trim();
    if (!title || createMap.isPending) return;
    try {
      const m = await createMap.mutateAsync({
        title,
        confluenceUrl: editingMapConfluence.trim() || undefined,
        tenantId: editingMapTenant,
      });
      setSelectedMapId(m.id);
      setSelectedNodeId(null);
      resetCreateForm();
    } catch {
      /* 실패 사유는 hook 토스트가 알린다 — 입력은 그대로 둔다 */
    }
  };

  const handleMapDialogSubmit = async (value: string) => {
    if (!mapDialog) return;
    const data: MindMapUpdate = mapDialog.kind === 'rename'
      ? { title: value }
      : { confluenceUrl: value || null };
    try {
      await updateMap.mutateAsync({ id: mapDialog.map.id, data });
      setMapDialog(null);
    } catch {
      /* hook 토스트 */
    }
  };

  const confirmDeleteMap = async () => {
    if (!mapToDelete) return;
    const id = mapToDelete.id;
    try {
      await deleteMap.mutateAsync(id);
      if (selectedMapId === id) {
        setSelectedMapId(maps.find((m) => m.id !== id)?.id ?? null);
        setSelectedNodeId(null);
      }
      setMapToDelete(null);
    } catch {
      /* hook 토스트 — 선택은 그대로 */
    }
  };

  const handleAddRootNode = () => {
    if (!selectedMapId) return;
    setNodeEditorState({ mode: 'create', parentId: undefined });
  };

  const handleAddChild = useCallback((parentId: string) => {
    setNodeEditorState({ mode: 'create', parentId });
  }, []);

  const handleAddSibling = useCallback((nodeId: string) => {
    const selected = currentMap?.nodes.find((n) => n.id === nodeId);
    if (!selected) return;
    setNodeEditorState({ mode: 'create', parentId: selected.parentId ?? undefined });
  }, [currentMap]);

  const handleEditNode = useCallback((node: MindMapNode) => {
    setNodeEditorState({ mode: 'edit', node });
  }, []);

  // 삭제는 키보드·마우스 모두 확인을 거친다(15차 A-6).
  const handleDeleteNode = useCallback((nodeId: string) => {
    const node = currentMap?.nodes.find((n) => n.id === nodeId);
    if (node) setNodeToDelete(node);
  }, [currentMap]);

  const nodeToDeleteDescendants = useMemo(() => {
    if (!nodeToDelete || !currentMap) return 0;
    return countDescendants(nodeToDelete.id, buildNodeTree(currentMap.nodes).children);
  }, [nodeToDelete, currentMap]);

  const confirmDeleteNode = async () => {
    if (!nodeToDelete) return;
    const id = nodeToDelete.id;
    try {
      await deleteNode.mutateAsync(id);
      // 부모로 선택을 옮겨 키보드 사용자가 트리·캔버스에서 위치를 잃지 않게 한다.
      setSelectedNodeId(nodeToDelete.parentId ?? null);
      setNodeToDelete(null);
    } catch {
      /* hook 토스트 */
    }
  };

  const handleNodeSave = async (value: NodeEditorValue) => {
    if (!selectedMapId || !nodeEditorState) return;
    const shapeExtra = { shape: value.shape, borderStyle: value.borderStyle, size: value.size };

    try {
      if (nodeEditorState.mode === 'create') {
        const created = await createNode.mutateAsync({
          mindmapId: selectedMapId,
          parentId: nodeEditorState.parentId ?? null,
          label: value.label,
          note: value.note || undefined,
          color: value.color || undefined,
          extra: shapeExtra,
        });
        setSelectedNodeId(created.id);
      } else if (nodeEditorState.mode === 'edit' && nodeEditorState.node) {
        // 비운 메모·기본 색은 null 로 보내야 해제된다(undefined = 기존 값 유지).
        await updateNode.mutateAsync({
          nodeId: nodeEditorState.node.id,
          data: {
            label: value.label,
            note: value.note || null,
            color: value.color || null,
            extra: { ...(nodeEditorState.node.extra ?? {}), ...shapeExtra },
          },
        });
      }
      setNodeEditorState(null);
    } catch {
      /* hook 토스트 — 편집기는 열어 두어 입력을 잃지 않게 한다 */
    }
  };

  const modalOpen = !!nodeEditorState || !!nodeToDelete || !!mapDialog || !!mapToDelete;
  const nodeSaving = createNode.isPending || updateNode.isPending;

  const renderMain = () => {
    if (!selectedMapId) {
      if (mapsQuery.isLoading) return <LoadingState />;
      return (
        <EmptyState
          icon={MapIcon}
          title="선택된 마인드맵이 없습니다."
          description="왼쪽 목록에서 마인드맵을 고르거나 새로 만드세요."
        />
      );
    }
    if (mapQuery.isLoading) return <LoadingState label="마인드맵을 불러오는 중…" />;
    if (!currentMap) {
      return (
        <ErrorState
          error={mapQuery.error}
          title="마인드맵을 불러오지 못했습니다."
          onRetry={() => { void mapQuery.refetch(); }}
        />
      );
    }
    if (currentMap.nodes.length === 0) {
      return (
        <EmptyState
          icon={MapIcon}
          title="노드가 없습니다."
          description="루트 노드부터 시작해 자식 노드를 자유롭게 추가하세요."
          action={{ label: '첫 번째 노드 추가', onClick: handleAddRootNode }}
        />
      );
    }
    const common: NodeActionProps = {
      mindmap: currentMap,
      selectedNodeId,
      onNodeSelect: setSelectedNodeId,
      onAddChild: handleAddChild,
      onAddSibling: handleAddSibling,
      onEditNode: handleEditNode,
      onDeleteNode: handleDeleteNode,
      keyboardDisabled: modalOpen,
    };
    return viewMode === 'outline'
      ? <MindMapOutline key={currentMap.id} {...common} />
      : <MindMapCanvas key={currentMap.id} {...common} />;
  };

  const showCanvasGrid = viewMode === 'canvas' && !!currentMap && currentMap.nodes.length > 0;
  const centered = !(currentMap && currentMap.nodes.length > 0);

  return (
    <div className="app-min-h-screen bg-background flex">
      <h1 className="sr-only">마인드맵</h1>
      <aside className="w-64 flex-shrink-0 border-r border-border bg-card flex flex-col">
        <div className="px-4 py-3.5 border-b border-border flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight truncate">마인드맵</p>
            {mapsQuery.isSuccess && (
              <p className="text-xs text-muted-foreground tabular-nums">전체 {maps.length}개</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => { setShowCreateMap(true); setEditingMapTitle(''); }}
            className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground hover:text-primary transition-colors"
            title="새 마인드맵"
            aria-label="새 마인드맵"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {showCreateMap && (
          <form onSubmit={handleCreateMap} className="px-3 py-2.5 border-b border-border bg-muted/20 space-y-1.5" aria-label="새 마인드맵 만들기">
            <label htmlFor={`${formId}-title`} className="block text-xs font-medium text-muted-foreground">제목</label>
            <input
              id={`${formId}-title`}
              type="text"
              value={editingMapTitle}
              onChange={(e) => setEditingMapTitle(e.target.value)}
              placeholder="제목을 입력하고 Enter"
              className={inputCls}
              required
              autoFocus
            />
            <label htmlFor={`${formId}-confluence`} className="block text-xs font-medium text-muted-foreground">Confluence URL (선택)</label>
            <input
              id={`${formId}-confluence`}
              type="url"
              value={editingMapConfluence}
              onChange={(e) => setEditingMapConfluence(e.target.value)}
              placeholder="https://…"
              className={inputCls}
            />
            <TenantScopeSelect
              value={editingMapTenant}
              onChange={setEditingMapTenant}
              labelClassName="block text-xs font-medium text-muted-foreground mb-1"
              selectClassName={inputCls}
            />
            <div className="flex gap-1.5">
              <button
                type="submit"
                disabled={createMap.isPending || !editingMapTitle.trim()}
                aria-busy={createMap.isPending || undefined}
                className="flex-1 py-1.5 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors disabled:opacity-60"
              >
                {createMap.isPending ? '생성 중…' : '생성'}
              </button>
              <button type="button" onClick={resetCreateForm} className="flex-1 py-1.5 text-sm bg-secondary hover:bg-secondary/80 border border-border rounded-xl transition-colors">취소</button>
            </div>
          </form>
        )}

        <div className="flex-1 overflow-y-auto py-2 space-y-0.5">
          {mapsQuery.isLoading ? (
            <div className="space-y-2 px-2">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="block w-full h-12 rounded-xl" />
              ))}
            </div>
          ) : mapsQuery.isError && maps.length === 0 ? (
            <ErrorState
              compact
              error={mapsQuery.error}
              title="마인드맵 목록을 불러오지 못했습니다."
              onRetry={() => { void mapsQuery.refetch(); }}
            />
          ) : maps.length === 0 ? (
            <EmptyState
              compact
              icon={MapIcon}
              title="마인드맵이 없습니다."
              description="새 마인드맵을 만들어 아이디어를 정리하세요."
              action={{ label: '새로 만들기', onClick: () => setShowCreateMap(true), variant: 'secondary' }}
            />
          ) : (
            maps.map((m) => {
              const isActive = selectedMapId === m.id;
              return (
                <div
                  key={m.id}
                  className={`group mx-2 rounded-xl transition-colors flex items-center gap-1 ${
                    isActive
                      ? 'bg-primary/10 text-primary ring-1 ring-primary/20'
                      : 'hover:bg-secondary text-foreground'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => { setSelectedMapId(m.id); setSelectedNodeId(null); }}
                    aria-current={isActive ? 'true' : undefined}
                    className="flex-1 min-w-0 text-left pl-3 py-2.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    <span className={`block text-sm truncate ${isActive ? 'font-semibold' : 'font-medium'}`}>{m.title}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">{m.nodeCount}개 노드</span>
                  </button>
                  {m.confluenceUrl && (
                    <a
                      href={m.confluenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1 rounded-xl text-primary hover:bg-primary/10"
                      title={`Confluence: ${m.confluenceUrl}`}
                      aria-label={`${m.title} Confluence 문서 열기 (새 창)`}
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <div className="flex items-center gap-0.5 pr-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => setMapDialog({ kind: 'confluence', map: m })}
                      className="p-1 hover:bg-secondary rounded-xl text-muted-foreground hover:text-primary"
                      title="Confluence 링크 변경"
                      aria-label={`${m.title} Confluence 링크 변경`}
                    >
                      <Link2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMapDialog({ kind: 'rename', map: m })}
                      className="p-1 hover:bg-secondary rounded-xl text-muted-foreground hover:text-primary"
                      title="이름 변경"
                      aria-label={`${m.title} 이름 변경`}
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMapToDelete(m)}
                      className="p-1 hover:bg-status-critical/10 rounded-xl text-muted-foreground hover:text-status-critical"
                      title="삭제"
                      aria-label={`${m.title} 삭제`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <div className="px-6 py-3 border-b border-border flex items-center gap-3 bg-card">
          {currentMap ? (
            <>
              <span className="text-xs font-medium text-muted-foreground">마인드맵</span>
              <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="text-sm font-semibold truncate">{currentMap.title}</span>
              <span className="text-xs px-2 py-0.5 rounded bg-secondary text-muted-foreground tabular-nums">
                {currentMap.nodes.length} 노드
              </span>
              <div className="flex-1" />
              <div className="flex items-center gap-0.5 p-0.5 rounded-xl border border-border" role="group" aria-label="보기 방식">
                <button
                  type="button"
                  onClick={() => changeViewMode('canvas')}
                  aria-pressed={viewMode === 'canvas'}
                  className={`px-2.5 py-1 text-sm rounded-xl flex items-center gap-1.5 transition-colors ${
                    viewMode === 'canvas' ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Network className="w-3.5 h-3.5" aria-hidden="true" /> 캔버스
                </button>
                <button
                  type="button"
                  onClick={() => changeViewMode('outline')}
                  aria-pressed={viewMode === 'outline'}
                  className={`px-2.5 py-1 text-sm rounded-xl flex items-center gap-1.5 transition-colors ${
                    viewMode === 'outline' ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ListTree className="w-3.5 h-3.5" aria-hidden="true" /> 목록 보기
                </button>
              </div>
              <button
                type="button"
                onClick={handleAddRootNode}
                className="px-3 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors flex h-8 items-center gap-1.5 shadow-card"
              >
                <Plus className="w-3.5 h-3.5" /> 루트 노드
              </button>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">마인드맵을 선택하거나 새로 만드세요</span>
          )}
        </div>

        <div
          className={`flex-1 relative overflow-hidden bg-background ${
            showCanvasGrid ? 'bg-[radial-gradient(circle,hsl(var(--border))_1px,transparent_1px)] bg-[length:24px_24px]' : ''
          } ${centered ? 'flex items-center justify-center' : ''}`}
        >
          {renderMain()}
        </div>
      </main>

      {nodeEditorState && (
        <NodeEditor
          key={nodeEditorState.mode === 'edit' && nodeEditorState.node
            ? `edit-${nodeEditorState.node.id}`
            : `create-${nodeEditorState.parentId ?? 'root'}`}
          initial={nodeEditorState.mode === 'edit' && nodeEditorState.node
            ? {
              label: nodeEditorState.node.label,
              note: nodeEditorState.node.note ?? '',
              color: nodeEditorState.node.color ?? '',
              shape: ((nodeEditorState.node.extra?.shape as NodeShape) ?? 'rounded'),
              borderStyle: ((nodeEditorState.node.extra?.borderStyle as NodeBorderStyle) ?? 'solid'),
              size: ((nodeEditorState.node.extra?.size as NodeSize) ?? 'md'),
            }
            : null}
          title={nodeEditorState.mode === 'create' ? '노드 추가' : '노드 수정'}
          busy={nodeSaving}
          onSave={handleNodeSave}
          onClose={() => setNodeEditorState(null)}
        />
      )}

      {mapDialog && (
        <TextInputDialog
          key={`${mapDialog.kind}-${mapDialog.map.id}`}
          open
          title={mapDialog.kind === 'rename' ? '마인드맵 이름 변경' : 'Confluence 링크 변경'}
          label={mapDialog.kind === 'rename' ? '제목' : 'Confluence URL'}
          type={mapDialog.kind === 'rename' ? 'text' : 'url'}
          required={mapDialog.kind === 'rename'}
          initialValue={mapDialog.kind === 'rename' ? mapDialog.map.title : (mapDialog.map.confluenceUrl ?? '')}
          placeholder={mapDialog.kind === 'rename' ? '마인드맵 제목' : 'https://…'}
          hint={mapDialog.kind === 'confluence' ? '비우고 저장하면 링크를 제거합니다.' : undefined}
          busy={updateMap.isPending}
          onSubmit={handleMapDialogSubmit}
          onCancel={() => setMapDialog(null)}
        />
      )}

      <ConfirmDialog
        open={!!mapToDelete}
        title="마인드맵 삭제"
        description={mapToDelete
          ? `"${mapToDelete.title}" 과 노드 ${mapToDelete.nodeCount}개가 모두 삭제됩니다. 되돌릴 수 없습니다.`
          : undefined}
        confirmLabel="삭제"
        danger
        busy={deleteMap.isPending}
        onConfirm={() => { void confirmDeleteMap(); }}
        onCancel={() => setMapToDelete(null)}
      />

      <ConfirmDialog
        open={!!nodeToDelete}
        title="노드 삭제"
        description={nodeToDelete
          ? nodeToDeleteDescendants > 0
            ? `"${nodeToDelete.label}" 과 하위 노드 ${nodeToDeleteDescendants}개가 함께 삭제됩니다.`
            : `"${nodeToDelete.label}" 노드를 삭제합니다.`
          : undefined}
        confirmLabel="삭제"
        danger
        busy={deleteNode.isPending}
        onConfirm={() => { void confirmDeleteNode(); }}
        onCancel={() => setNodeToDelete(null)}
      />
    </div>
  );
}
