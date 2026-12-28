import { Plus, Check, X, Pencil, ZoomIn, ZoomOut, Maximize2, LayoutGrid, Link2, ExternalLink } from 'lucide-react';
import type { Workflow, WorkflowStepStatus } from '@/types';
import { ZOOM_MIN, ZOOM_MAX, STEP_STATUS, STEP_STATUS_KEYS } from './constants';
import type { WorkflowUpdateMutation } from './types';
import { BusyLabel, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// ─── 캔버스 상단 툴바 ─────────────────────────────────────────────────────────
interface WorkflowToolbarProps {
  selectedWf: Workflow;
  canOperate: boolean;
  operateHint: string | undefined;
  withHint: (title: string) => string;
  ariaWithHint: (label: string) => string;
  editingHeaderTitle: boolean;
  setEditingHeaderTitle: React.Dispatch<React.SetStateAction<boolean>>;
  headerTitleDraft: string;
  setHeaderTitleDraft: React.Dispatch<React.SetStateAction<string>>;
  editingHeaderConfluence: boolean;
  setEditingHeaderConfluence: React.Dispatch<React.SetStateAction<boolean>>;
  headerConfluenceDraft: string;
  setHeaderConfluenceDraft: React.Dispatch<React.SetStateAction<string>>;
  updateWorkflow: WorkflowUpdateMutation;
  statusCounts: Record<WorkflowStepStatus, number>;
  pendingEdge: boolean;
  zoom: number;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  handleAutoLayout: () => void;
  addStep: { mutate: (v: { wfId: string; count: number }) => void; isPending: boolean };
}

export function WorkflowToolbar({
  selectedWf, canOperate, operateHint, withHint, ariaWithHint, editingHeaderTitle, setEditingHeaderTitle,
  headerTitleDraft, setHeaderTitleDraft, editingHeaderConfluence, setEditingHeaderConfluence,
  headerConfluenceDraft, setHeaderConfluenceDraft, updateWorkflow, statusCounts, pendingEdge, zoom, setZoom,
  handleAutoLayout, addStep,
}: WorkflowToolbarProps) {
  return (
    <div className="flex items-center justify-between px-5 py-2.5 border-b border-border bg-card flex-shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        {editingHeaderTitle ? (
          <>
            <input
              value={headerTitleDraft}
              onChange={(e) => setHeaderTitleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && headerTitleDraft.trim())
                  updateWorkflow.mutate({ id: selectedWf.id, d: { title: headerTitleDraft.trim() } });
                if (e.key === 'Escape') setEditingHeaderTitle(false);
              }}
              className="text-base font-semibold bg-background border border-primary rounded px-2 py-0.5 focus:outline-none min-w-0 w-56"
              aria-label="워크플로 이름"
              autoFocus
            />
            <button
              onClick={() => headerTitleDraft.trim() && updateWorkflow.mutate({ id: selectedWf.id, d: { title: headerTitleDraft.trim() } })}
              aria-label="제목 저장"
              className="p-1 rounded text-primary hover:bg-primary/10"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => setEditingHeaderTitle(false)} aria-label="편집 취소" className="p-1 rounded text-muted-foreground hover:bg-secondary">
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        ) : canOperate ? (
          <button
            className="flex items-center gap-1.5 group/title min-w-0"
            onClick={() => { setHeaderTitleDraft(selectedWf.title); setEditingHeaderTitle(true); }}
            title="이름 변경"
          >
            <h2 className="text-base font-semibold truncate group-hover/title:text-primary transition-colors">
              {selectedWf.title}
            </h2>
            <Pencil className="w-3 h-3 text-faint group-hover/title:text-primary transition-colors flex-shrink-0" aria-hidden />
          </button>
        ) : (
          <h2 className="text-base font-semibold truncate min-w-0">{selectedWf.title}</h2>
        )}

        {/* Confluence 링크 — 설정되어 있으면 열기 + 연필 아이콘으로 인라인 편집, 없으면 + Confluence */}
        {editingHeaderConfluence ? (
          <div className="flex items-center gap-1">
            <input
              type="url"
              value={headerConfluenceDraft}
              onChange={(e) => setHeaderConfluenceDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  // 비우면 null — 링크 해제(D-162). 저장 성공 시 onSuccess 가 편집기를 닫는다.
                  updateWorkflow.mutate({
                    id: selectedWf.id,
                    d: { confluenceUrl: headerConfluenceDraft.trim() || null },
                  });
                }
                if (e.key === 'Escape') setEditingHeaderConfluence(false);
              }}
              placeholder="Confluence URL"
              aria-label="Confluence URL"
              className="text-xs bg-background border border-primary rounded px-2 py-0.5 focus:outline-none w-64"
              autoFocus
            />
            <button
              onClick={() => {
                updateWorkflow.mutate({
                  id: selectedWf.id,
                  d: { confluenceUrl: headerConfluenceDraft.trim() || null },
                });
              }}
              disabled={updateWorkflow.isPending}
              aria-label="Confluence 링크 저장"
              className="p-1 rounded text-primary hover:bg-primary/10 disabled:opacity-50"
            >
              <Check className="w-3 h-3" />
            </button>
            <button onClick={() => setEditingHeaderConfluence(false)} aria-label="편집 취소" className="p-1 rounded text-muted-foreground hover:bg-secondary">
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : selectedWf.confluenceUrl ? (
          <div className="inline-flex items-center gap-0.5">
            <a
              href={selectedWf.confluenceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
              title={selectedWf.confluenceUrl}
            >
              <ExternalLink className="w-3 h-3" /> Confluence
            </a>
            <button
              onClick={() => { setHeaderConfluenceDraft(selectedWf.confluenceUrl ?? ''); setEditingHeaderConfluence(true); }}
              disabled={!canOperate}
              className="p-0.5 rounded text-muted-foreground hover:text-primary hover:bg-secondary disabled:opacity-40 disabled:cursor-not-allowed"
              title={withHint('Confluence 링크 수정')}
              aria-label={ariaWithHint('Confluence 링크 수정')}
            >
              <Pencil className="w-3 h-3" />
            </button>
          </div>
        ) : canOperate ? (
          <button
            onClick={() => { setHeaderConfluenceDraft(''); setEditingHeaderConfluence(true); }}
            className="text-xs px-1.5 py-0.5 rounded border border-dashed border-border text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors inline-flex items-center gap-1"
            title="Confluence 링크 추가"
            aria-label="Confluence 링크 추가"
          >
            <Link2 className="w-3 h-3" aria-hidden /> Confluence
          </button>
        ) : null}
        {/* 진행률 바 + 상태별 카운트 — 기획 게시판이라 진행 추적이 핵심 */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-1.5 w-32 rounded-full overflow-hidden bg-secondary/60">
            {(STEP_STATUS_KEYS as WorkflowStepStatus[]).map((st) => {
              const n = statusCounts[st];
              const total = selectedWf.steps.length || 1;
              if (n === 0) return null;
              return (
                <div
                  key={st}
                  className={`h-full ${STEP_STATUS[st].barCls}`}
                  style={{ width: `${(n / total) * 100}%` }}
                  title={`${STEP_STATUS[st].label}: ${n}`}
                />
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 text-xs whitespace-nowrap">
            <span className="text-muted-foreground">{selectedWf.steps.length}단계</span>
            {(STEP_STATUS_KEYS as WorkflowStepStatus[]).filter((st) => statusCounts[st] > 0).map((st) => (
              <span key={st} className={`px-1.5 py-0.5 rounded ${STEP_STATUS[st].cls}`}>
                {STEP_STATUS[st].label} {statusCounts[st]}
              </span>
            ))}
            <span className="text-muted-foreground">· 연결 {selectedWf.edges.length}</span>
          </div>
        </div>
        {!canOperate && (
          <span className="text-xs text-muted-foreground whitespace-nowrap" title={operateHint}>
            읽기 전용 — 편집 권한 필요({operateHint})
          </span>
        )}
        {pendingEdge && (
          <span className="text-sm px-2.5 py-1 bg-primary/10 text-primary border border-primary/30 rounded animate-pulse">
            연결할 대상 포트에 드롭하세요 · Esc 취소
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        {/* zoom */}
        <div className="flex items-center gap-0.5 border border-border rounded-lg overflow-hidden">
          <button onClick={() => setZoom((z) => Math.max(ZOOM_MIN, +(z - 0.1).toFixed(2)))}
            aria-label="축소"
            className="px-2 py-1.5 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors">
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => setZoom(1)}
            className="px-2 py-1.5 text-sm hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors min-w-[42px]">
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => setZoom((z) => Math.min(ZOOM_MAX, +(z + 0.1).toFixed(2)))}
            aria-label="확대"
            className="px-2 py-1.5 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors">
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => setZoom(1)}
            aria-label="배율 초기화"
            className="px-2 py-1.5 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors border-l border-border">
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <button onClick={handleAutoLayout}
          disabled={!canOperate}
          title={withHint('자동 배치')}
          aria-label={ariaWithHint('자동 배치')}
          className={cn(buttonVariants({ variant: 'outline' }), 'flex')}>
          <LayoutGrid className="w-3.5 h-3.5" />
          자동 배치
        </button>
        <button
          onClick={() => addStep.mutate({ wfId: selectedWf.id, count: selectedWf.steps.length })}
          disabled={!canOperate || addStep.isPending}
          title={withHint('단계 추가')}
          aria-label={ariaWithHint('단계 추가')}
          className="px-2.5 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors flex h-8 items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          aria-busy={addStep.isPending}
        >
          <BusyLabel busy={addStep.isPending}><Plus className="w-3.5 h-3.5" />
          단계 추가</BusyLabel>
        </button>
      </div>
    </div>
  );
}
