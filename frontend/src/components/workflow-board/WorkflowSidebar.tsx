import { GitFork, Trash2, Check, X, ChevronRight, Pencil } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { EmptyState, LoadingState, ErrorState } from '@/components/common';
import { cn } from '@/lib/utils';
import type { Workflow } from '@/types';
import { fieldClass } from '@/components/ui/input';
import type { WorkflowUpdateMutation } from './types';

// ─── 좌측 워크플로 목록 ───────────────────────────────────────────────────────
interface WorkflowSidebarProps {
  showCreateWf: boolean;
  canOperate: boolean;
  newWfTitle: string;
  setNewWfTitle: React.Dispatch<React.SetStateAction<string>>;
  createWorkflow: { mutate: (v: { title: string; confluenceUrl?: string }) => void; isPending: boolean };
  newWfConfluence: string;
  setNewWfConfluence: React.Dispatch<React.SetStateAction<string>>;
  setShowCreateWf: React.Dispatch<React.SetStateAction<boolean>>;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => Promise<unknown>;
  workflows: Workflow[];
  operateHint: string | undefined;
  selectedId: string | null;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  editingWfId: string | null;
  setEditingWfId: React.Dispatch<React.SetStateAction<string | null>>;
  wfEditTitle: string;
  setWfEditTitle: React.Dispatch<React.SetStateAction<string>>;
  updateWorkflow: WorkflowUpdateMutation;
  withHint: (title: string) => string;
  ariaWithHint: (label: string) => string;
  setWfDeleteTarget: React.Dispatch<React.SetStateAction<Workflow | null>>;
}

export function WorkflowSidebar({
  showCreateWf, canOperate, newWfTitle, setNewWfTitle, createWorkflow, newWfConfluence, setNewWfConfluence,
  setShowCreateWf, isLoading, isError, error, refetch, workflows, operateHint, selectedId, setSelectedId,
  editingWfId, setEditingWfId, wfEditTitle, setWfEditTitle, updateWorkflow, withHint, ariaWithHint,
  setWfDeleteTarget,
}: WorkflowSidebarProps) {
  return (
    <aside className="w-64 flex-shrink-0 border-r border-border flex flex-col bg-card">

      {showCreateWf && canOperate && (
        <div className="px-3 py-3 border-b border-border bg-surface-container-high space-y-2">
          <input
            type="text"
            value={newWfTitle}
            onChange={(e) => setNewWfTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newWfTitle.trim()) {
                createWorkflow.mutate({
                  title: newWfTitle.trim(),
                  confluenceUrl: newWfConfluence.trim() || undefined,
                });
              }
              if (e.key === 'Escape') { setShowCreateWf(false); setNewWfTitle(''); setNewWfConfluence(''); }
            }}
            placeholder="워크플로 이름"
            aria-label="워크플로 이름"
            className={cn(fieldClass, 'w-full h-8 px-2 text-sm')}
            autoFocus
          />
          <input
            type="url"
            value={newWfConfluence}
            onChange={(e) => setNewWfConfluence(e.target.value)}
            placeholder="Confluence URL (선택)"
            aria-label="Confluence URL (선택)"
            className={cn(fieldClass, 'w-full h-8 px-2 text-sm')}
          />
          <div className="flex gap-2">
            <button
              onClick={() => newWfTitle.trim() && createWorkflow.mutate({
                title: newWfTitle.trim(),
                confluenceUrl: newWfConfluence.trim() || undefined,
              })}
              disabled={!newWfTitle.trim() || createWorkflow.isPending}
              className="flex-1 px-2 py-1 text-sm bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50"
              aria-busy={createWorkflow.isPending}
            >
              <BusyLabel busy={createWorkflow.isPending}>생성</BusyLabel>
            </button>
            <button
              onClick={() => { setShowCreateWf(false); setNewWfTitle(''); setNewWfConfluence(''); }}
              className="flex-1 px-2 py-1 text-sm bg-secondary text-foreground rounded hover:bg-secondary/80"
            >
              취소
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-2">
        {isLoading ? (
          <LoadingState compact label="워크플로를 불러오는 중…" />
        ) : isError ? (
          <ErrorState compact error={error} title="워크플로 목록을 불러오지 못했습니다." onRetry={() => { void refetch(); }} />
        ) : workflows.length === 0 ? (
          <EmptyState
            compact
            icon={GitFork}
            title="워크플로가 없습니다."
            description={canOperate ? '첫 워크플로를 만들어 단계를 구성해 보세요.' : `워크플로를 만들려면 ${operateHint}.`}
            action={canOperate ? { label: '새로 만들기', onClick: () => setShowCreateWf(true) } : undefined}
          />
        ) : (
          <ul aria-label="워크플로 목록">{
          workflows.map((wf) => {
            const doneCount = wf.steps.filter((s) => s.completed).length;
            const total = wf.steps.length;
            const isSelected = selectedId === wf.id;
            const isRenamingThis = editingWfId === wf.id;

            return (
              <li key={wf.id} className={`group relative ${isSelected ? 'bg-primary/10' : 'hover:bg-secondary'}`}>
                {isRenamingThis ? (
                  <div className="px-3 py-2 flex items-center gap-1.5">
                    <input
                      value={wfEditTitle}
                      onChange={(e) => setWfEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && wfEditTitle.trim())
                          updateWorkflow.mutate({ id: wf.id, d: { title: wfEditTitle.trim() } });
                        if (e.key === 'Escape') setEditingWfId(null);
                      }}
                      className="flex-1 min-w-0 px-2 py-1 text-sm bg-background border border-primary rounded focus:outline-none"
                      aria-label="워크플로 이름"
                      autoFocus
                      onClick={(e) => e.stopPropagation()}
                    />
                    <button
                      onClick={() => wfEditTitle.trim() && updateWorkflow.mutate({ id: wf.id, d: { title: wfEditTitle.trim() } })}
                      disabled={updateWorkflow.isPending}
                      aria-label="제목 저장"
                      className="p-1 rounded text-primary hover:bg-primary/10 disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => setEditingWfId(null)} aria-label="편집 취소" className="p-1 rounded text-muted-foreground hover:bg-secondary">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 px-3 py-2.5">
                    {/* D-165 — 항목 본문을 <button> 으로: 키보드로 워크플로를 열 수 있다. */}
                    <button
                      type="button"
                      onClick={() => setSelectedId(wf.id)}
                      aria-current={isSelected ? 'true' : undefined}
                      className="flex-1 min-w-0 flex items-start gap-2 text-left rounded"
                    >
                      <ChevronRight
                        aria-hidden
                        className={`w-3 h-3 mt-1 flex-shrink-0 transition-transform ${isSelected ? 'rotate-90 text-foreground' : 'text-muted-foreground'}`}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{wf.title}</p>
                        <p className="text-sm text-muted-foreground">{total}단계 · {doneCount}/{total} 완료</p>
                        {total > 0 && (
                          <div className="mt-1 h-1 bg-secondary rounded-full overflow-hidden">
                            <div className="h-full w-full origin-left bg-primary transition-transform duration-300" style={{ transform: `scaleX(${doneCount / total})` }} />
                          </div>
                        )}
                      </div>
                    </button>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                      <button
                        onClick={(e) => { e.stopPropagation(); setEditingWfId(wf.id); setWfEditTitle(wf.title); }}
                        disabled={!canOperate}
                        title={withHint('이름 변경')}
                        aria-label={ariaWithHint(`${wf.title} 이름 변경`)}
                        className="p-1 rounded hover:bg-secondary hover:text-foreground text-muted-foreground disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); setWfDeleteTarget(wf); }}
                        disabled={!canOperate}
                        title={withHint('워크플로 삭제')}
                        aria-label={ariaWithHint(`${wf.title} 워크플로 삭제`)}
                        className="p-1 rounded hover:bg-status-critical/20 hover:text-status-critical text-muted-foreground disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}</ul>
        )}
      </div>
    </aside>
  );
}
