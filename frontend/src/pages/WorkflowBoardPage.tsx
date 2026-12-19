import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { GitFork, Plus, Trash2, Check, X, Zap, Play, GitBranch, Clock, Bell, Link2 } from 'lucide-react';
import { workflowsApi } from '@/services/api';
import { useToast, PageHeader, EmptyState, ConfirmDialog } from '@/components/common';
import { formatApiError, cn } from '@/lib/utils';
import { useCanOperate } from '@/hooks/useCanOperate';
import type {
  Workflow,
  WorkflowStep,
  WorkflowStepType,
  WorkflowStepStatus,
  WorkflowStepUpdate,
  WorkflowUpdate,
} from '@/types';
import { fieldClass } from '@/components/ui/input';
import {
  CARD_W, CARD_H, CANVAS_W, CANVAS_H, ZOOM_MIN, ZOOM_MAX, PORT_R, PORT_HIT,
  STEP_STATUS, STEP_STATUS_KEYS, normalizeStatus, TYPE_SVG_COLOR, REFERENCE_TYPE_LABELS,
  bezierPath, computeAutoLayout, ReferenceSelect, WorkflowSidebar, WorkflowToolbar,
} from '@/components/workflow-board';

// ─── step type config ─────────────────────────────────────────────────────────
type StepTypeCfg = { label: string; border: string; header: string; dot: string; icon: React.ReactNode };
const STEP_TYPE: Record<WorkflowStepType, StepTypeCfg> = {
  trigger:      { label: 'Trigger',      border: 'border-chart-4/60',    header: 'bg-chart-4/10',     dot: 'bg-chart-4',     icon: <Zap       className="w-3.5 h-3.5" /> },
  action:       { label: 'Action',       border: 'border-chart-1/60',    header: 'bg-chart-1/10',     dot: 'bg-chart-1',     icon: <Play      className="w-3.5 h-3.5" /> },
  condition:    { label: 'Condition',    border: 'border-chart-3/60',    header: 'bg-chart-3/10',     dot: 'bg-chart-3',     icon: <GitBranch className="w-3.5 h-3.5" /> },
  wait:         { label: 'Wait',         border: 'border-chart-6/60',    header: 'bg-chart-6/10',     dot: 'bg-chart-6',     icon: <Clock     className="w-3.5 h-3.5" /> },
  notification: { label: 'Notification', border: 'border-chart-2/60',    header: 'bg-chart-2/10',     dot: 'bg-chart-2',     icon: <Bell      className="w-3.5 h-3.5" /> },
};
const STEP_TYPE_KEYS = Object.keys(STEP_TYPE) as WorkflowStepType[];

// ─── component ────────────────────────────────────────────────────────────────
export function WorkflowBoardPage() {
  // drag state for cards
  const [localPos, setLocalPos] = useState<Record<string, { x: number; y: number }>>({});
  const [dragging, setDragging] = useState<{
    stepId: string; startX: number; startY: number; origX: number; origY: number;
  } | null>(null);

  // selection
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // pending edge drag (port drag-to-connect)
  const [pendingEdge, setPendingEdge] = useState<{
    sourceStepId: string;
    fromX: number; fromY: number;
    toX: number;   toY: number;
  } | null>(null);

  // workflow name editing
  const [editingWfId, setEditingWfId] = useState<string | null>(null);
  const [wfEditTitle, setWfEditTitle] = useState('');
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false);
  const [headerTitleDraft, setHeaderTitleDraft] = useState('');

  // workflow create
  const [showCreateWf, setShowCreateWf] = useState(false);
  const [newWfTitle, setNewWfTitle] = useState('');
  const [newWfConfluence, setNewWfConfluence] = useState('');
  const [editingHeaderConfluence, setEditingHeaderConfluence] = useState(false);
  const [headerConfluenceDraft, setHeaderConfluenceDraft] = useState('');

  // step editing
  const [editingStep, setEditingStep] = useState<string | null>(null);
  const [stepTitle, setStepTitle] = useState('');
  const [stepDesc, setStepDesc] = useState('');
  const [stepRefType, setStepRefType] = useState('');
  const [stepRefId, setStepRefId] = useState('');

  // dropdowns
  const [typeMenuStep, setTypeMenuStep] = useState<string | null>(null);
  const [statusMenuStep, setStatusMenuStep] = useState<string | null>(null);

  // delete confirm (D-161)
  const [wfDeleteTarget, setWfDeleteTarget] = useState<Workflow | null>(null);
  const [stepDeleteTarget, setStepDeleteTarget] = useState<WorkflowStep | null>(null);
  const [savingStep, setSavingStep] = useState(false);

  // zoom
  const [zoom, setZoom] = useState(1.0);
  const scrollRef = useRef<HTMLDivElement>(null);

  // ── data ─────────────────────────────────────────────────────────────────────
  const queryClient = useQueryClient();
  const toast = useToast();
  // 쓰기 9개 전부 서버가 operator 이상을 요구한다 — viewer 는 캔버스를 읽기 전용으로 본다(D-160).
  const { canOperate, hint: operateHint, withHint, ariaWithHint } = useCanOperate();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['workflows'],
    queryFn: () => workflowsApi.getAll().then((r) => r.data),
    staleTime: 1000 * 10,
  });
  const workflows = data?.data ?? [];
  const selectedWf = workflows.find((w) => w.id === selectedId) ?? null;

  // 선택된 워크플로의 상태별 카운트 (헤더 진행률 시각화용)
  const statusCounts = useMemo(() => {
    const init: Record<WorkflowStepStatus, number> = {
      'todo': 0, 'in-progress': 0, 'blocked': 0, 'done': 0, 'skipped': 0,
    };
    if (!selectedWf) return init;
    for (const s of selectedWf.steps) {
      // completed=true 인 단계는 status 와 무관하게 'done' 으로 카운트 (체크박스 단축)
      const eff = s.completed ? 'done' : normalizeStatus(s.status);
      init[eff] = (init[eff] ?? 0) + 1;
    }
    return init;
  }, [selectedWf]);

  const invalidate = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['workflows'] }),
    [queryClient],
  );

  // ── canvas coordinate helper ──────────────────────────────────────────────────
  const canvasCoords = useCallback((clientX: number, clientY: number) => {
    const el = scrollRef.current;
    if (!el) return { x: clientX, y: clientY };
    const rect = el.getBoundingClientRect();
    return {
      x: (clientX - rect.left + el.scrollLeft) / zoom,
      y: (clientY - rect.top  + el.scrollTop)  / zoom,
    };
  }, [zoom]);

  // ── mutations ─────────────────────────────────────────────────────────────────
  // 쓰기 실패는 화면별로 사유를 알린다(D-159) — 전역 onError 는 두지 않는다.
  const failToast = useCallback(
    (title: string) => (err: unknown) => toast.error(title, formatApiError(err)),
    [toast],
  );

  const createWorkflow = useMutation({
    mutationFn: ({ title, confluenceUrl }: { title: string; confluenceUrl?: string }) =>
      workflowsApi.create({ title, confluenceUrl }),
    onSuccess: (res) => {
      invalidate();
      setSelectedId(res.data.id);
      setShowCreateWf(false);
      setNewWfTitle('');
      setNewWfConfluence('');
    },
    onError: failToast('워크플로 생성 실패'),
  });

  const updateWorkflow = useMutation({
    mutationFn: ({ id, d }: { id: string; d: WorkflowUpdate }) => workflowsApi.update(id, d),
    onSuccess: () => {
      invalidate();
      setEditingWfId(null);
      setEditingHeaderTitle(false);
      setEditingHeaderConfluence(false);
    },
    onError: failToast('워크플로 저장 실패'),
  });

  const deleteWorkflow = useMutation({
    mutationFn: (id: string) => workflowsApi.delete(id),
    onSuccess: (_, id) => { invalidate(); if (selectedId === id) setSelectedId(null); },
    onError: failToast('워크플로 삭제 실패'),
  });

  const addStep = useMutation({
    mutationFn: ({ wfId, count }: { wfId: string; count: number }) =>
      workflowsApi.createStep(wfId, {
        title: `단계 ${count + 1}`,
        posX: 80 + (count % 4) * (CARD_W + 80),
        posY: 80 + Math.floor(count / 4) * (CARD_H + 60),
        orderIndex: count,
      }),
    onSuccess: invalidate,
    onError: failToast('단계 추가 실패'),
  });

  const updateStep = useMutation({
    mutationFn: ({ wfId, stepId, stepData }: { wfId: string; stepId: string; stepData: WorkflowStepUpdate }) =>
      workflowsApi.updateStep(wfId, stepId, stepData),
    onSuccess: invalidate,
    onError: failToast('단계 저장 실패'),
  });

  const deleteStep = useMutation({
    mutationFn: ({ wfId, stepId }: { wfId: string; stepId: string }) =>
      workflowsApi.deleteStep(wfId, stepId),
    onSuccess: () => { invalidate(); setEditingStep(null); },
    onError: failToast('단계 삭제 실패'),
  });

  const createEdge = useMutation({
    mutationFn: ({ wfId, sourceStepId, targetStepId }: { wfId: string; sourceStepId: string; targetStepId: string }) =>
      workflowsApi.createEdge(wfId, { sourceStepId, targetStepId }),
    onSuccess: invalidate,
    onError: failToast('연결 생성 실패'),
  });

  const deleteEdge = useMutation({
    mutationFn: ({ wfId, edgeId }: { wfId: string; edgeId: string }) =>
      workflowsApi.deleteEdge(wfId, edgeId),
    onSuccess: invalidate,
    onError: failToast('연결 삭제 실패'),
  });

  /** 로컬로 먼저 옮긴 카드 위치를 버리고 서버 값으로 되돌린다(저장 실패 시). */
  const dropLocalPos = useCallback((ids: string[]) => {
    setLocalPos((prev) => {
      const next = { ...prev };
      for (const id of ids) delete next[id];
      return next;
    });
  }, []);

  const confirmDeleteWorkflow = async () => {
    if (!wfDeleteTarget) return;
    try {
      await deleteWorkflow.mutateAsync(wfDeleteTarget.id);
    } catch {
      // onError 토스트가 사유를 알린다.
    } finally {
      setWfDeleteTarget(null);
    }
  };

  const confirmDeleteStep = async () => {
    if (!stepDeleteTarget || !selectedWf) return;
    try {
      await deleteStep.mutateAsync({ wfId: selectedWf.id, stepId: stepDeleteTarget.id });
    } catch {
      // onError 토스트가 사유를 알린다.
    } finally {
      setStepDeleteTarget(null);
    }
  };

  // ── zoom: ctrl+wheel ──────────────────────────────────────────────────────────
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom((prev) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, prev - e.deltaY * 0.002)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ── Escape cancels pending edge ───────────────────────────────────────────────
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setPendingEdge(null); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, []);

  // ── dropdown close on outside click ──────────────────────────────────────────
  useEffect(() => {
    const h = () => { setTypeMenuStep(null); setStatusMenuStep(null); };
    document.addEventListener('click', h);
    return () => document.removeEventListener('click', h);
  }, []);

  // ── helpers ───────────────────────────────────────────────────────────────────
  const getPos = (step: WorkflowStep) => localPos[step.id] ?? { x: step.posX, y: step.posY };

  const handleAutoLayout = async () => {
    if (!selectedWf || !canOperate) return;
    const positions = computeAutoLayout(selectedWf.steps, selectedWf.edges);
    // 1. 로컬 위치 즉시 반영 — 사용자가 변화를 바로 보게.
    setLocalPos((prev) => ({ ...prev, ...positions }));
    // 2. 백엔드는 Promise.all 로 병렬 호출하고, invalidate 는 마지막에 한 번만.
    //    각 mutation 을 따로 .mutate 하면 invalidate 가 N번 → N번 refetch 라 비효율.
    const targets = selectedWf.steps
      .map((s) => ({ s, p: positions[s.id] }))
      .filter((t) => t.p);
    try {
      await Promise.all(
        targets.map(({ s, p }) =>
          workflowsApi.updateStep(selectedWf.id, s.id, { posX: p.x, posY: p.y }),
        ),
      );
      invalidate();
      toast.success('자동 배치됨', `${targets.length}개 단계 위치 갱신`);
    } catch (e) {
      // 일부만 저장됐을 수 있다 — 로컬 위치를 버리고 서버에 실제 저장된 위치를 다시 읽는다.
      dropLocalPos(targets.map((t) => t.s.id));
      invalidate();
      toast.error('자동 배치 실패', formatApiError(e));
    }
  };

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>, step: WorkflowStep) => {
    if (pendingEdge || !canOperate) return;
    if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pos = getPos(step);
    setDragging({ stepId: step.id, startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y });
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>, step: WorkflowStep) => {
    if (!dragging || dragging.stepId !== step.id) return;
    const dx = (e.clientX - dragging.startX) / zoom;
    const dy = (e.clientY - dragging.startY) / zoom;
    setLocalPos((prev) => ({
      ...prev,
      [step.id]: { x: Math.max(0, dragging.origX + dx), y: Math.max(0, dragging.origY + dy) },
    }));
  };

  const handleCardPointerUp = (step: WorkflowStep) => {
    if (!dragging || dragging.stepId !== step.id) return;
    const pos = localPos[step.id];
    if (pos && selectedWf) {
      updateStep.mutate(
        { wfId: selectedWf.id, stepId: step.id, stepData: { posX: pos.x, posY: pos.y } },
        // 저장 실패 시 카드가 옮겨진 채 남지 않도록 원위치(D-159).
        { onError: () => dropLocalPos([step.id]) },
      );
    }
    setDragging(null);
  };

  // ── port drag handlers ────────────────────────────────────────────────────────
  const handlePortPointerDown = (e: React.PointerEvent<HTMLDivElement>, step: WorkflowStep) => {
    e.stopPropagation();
    e.preventDefault();
    if (!canOperate) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = canvasCoords(e.clientX, e.clientY);
    const pos = getPos(step);
    setPendingEdge({
      sourceStepId: step.id,
      fromX: pos.x + CARD_W,
      fromY: pos.y + CARD_H / 2,
      toX: x,
      toY: y,
    });
  };

  const handlePortPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pendingEdge) return;
    const { x, y } = canvasCoords(e.clientX, e.clientY);
    setPendingEdge((prev) => prev ? { ...prev, toX: x, toY: y } : null);
  };

  const handlePortPointerUp = (e: React.PointerEvent<HTMLDivElement>, step: WorkflowStep) => {
    if (!pendingEdge || pendingEdge.sourceStepId !== step.id) return;
    const { x, y } = canvasCoords(e.clientX, e.clientY);
    const target = selectedWf?.steps.find((s) => {
      if (s.id === step.id) return false;
      const sp = getPos(s);
      return Math.hypot(x - sp.x, y - (sp.y + CARD_H / 2)) <= PORT_HIT;
    });
    if (target && selectedWf) {
      createEdge.mutate({ wfId: selectedWf.id, sourceStepId: step.id, targetStepId: target.id });
    }
    setPendingEdge(null);
  };

  const startEditStep = (step: WorkflowStep) => {
    if (pendingEdge || !canOperate) return;
    setEditingStep(step.id);
    setStepTitle(step.title);
    setStepDesc(step.description ?? '');
    setStepRefType(step.referenceType ?? '');
    setStepRefId(step.referenceId ?? '');
  };

  const saveEditStep = async () => {
    if (!editingStep || !selectedWf || savingStep) return;
    setSavingStep(true);
    try {
      await updateStep.mutateAsync({
        wfId: selectedWf.id,
        stepId: editingStep,
        stepData: {
          title: stepTitle.trim() || '단계',
          // 비운 값은 null — undefined 면 JSON 에서 빠져 옛 설명·참조가 남는다(D-162).
          description: stepDesc.trim() || null,
          referenceType: stepRefType || null,
          referenceId: stepRefType && stepRefId.trim() ? stepRefId.trim() : null,
        },
      });
      // 저장이 끝난 뒤에만 편집기를 닫는다 — 실패하면 입력이 남아 다시 저장할 수 있다.
      setEditingStep(null);
    } catch {
      // onError 토스트가 사유를 알린다.
    } finally {
      setSavingStep(false);
    }
  };

  // ── render ────────────────────────────────────────────────────────────────────
  return (
    <div className="app-h-screen flex flex-col overflow-hidden bg-background">
      <PageHeader
        className="px-5 py-3 border-b border-border flex-shrink-0"
        icon={GitFork}
        title="워크플로"
        description="업무 흐름을 단계와 연결로 기획하고 진행 상태를 추적합니다."
        actions={
          <button
            onClick={() => setShowCreateWf(true)}
            disabled={!canOperate}
            title={withHint('새 워크플로')}
            aria-label={ariaWithHint('새 워크플로')}
            className="px-3 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors inline-flex h-8 items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" aria-hidden /> 새 워크플로
          </button>
        }
      />
      <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* ── Left sidebar ── */}
      <WorkflowSidebar
        showCreateWf={showCreateWf}
        canOperate={canOperate}
        newWfTitle={newWfTitle}
        setNewWfTitle={setNewWfTitle}
        createWorkflow={createWorkflow}
        newWfConfluence={newWfConfluence}
        setNewWfConfluence={setNewWfConfluence}
        setShowCreateWf={setShowCreateWf}
        isLoading={isLoading}
        isError={isError}
        error={error}
        refetch={refetch}
        workflows={workflows}
        operateHint={operateHint}
        selectedId={selectedId}
        setSelectedId={setSelectedId}
        editingWfId={editingWfId}
        setEditingWfId={setEditingWfId}
        wfEditTitle={wfEditTitle}
        setWfEditTitle={setWfEditTitle}
        updateWorkflow={updateWorkflow}
        withHint={withHint}
        ariaWithHint={ariaWithHint}
        setWfDeleteTarget={setWfDeleteTarget}
      />

      {/* ── Main canvas ── */}
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {!selectedWf ? (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState
              icon={GitFork}
              title="선택된 워크플로가 없습니다."
              description={canOperate
                ? '왼쪽 목록에서 워크플로를 고르거나 새로 만들어 보세요.'
                : '왼쪽 목록에서 워크플로를 고르세요.'}
              action={canOperate && !isLoading && !isError
                ? { label: '새 워크플로 만들기', onClick: () => setShowCreateWf(true) }
                : undefined}
            />
          </div>
        ) : (
          <>
            {/* ── Toolbar ── */}
            <WorkflowToolbar
              selectedWf={selectedWf}
              canOperate={canOperate}
              operateHint={operateHint}
              withHint={withHint}
              ariaWithHint={ariaWithHint}
              editingHeaderTitle={editingHeaderTitle}
              setEditingHeaderTitle={setEditingHeaderTitle}
              headerTitleDraft={headerTitleDraft}
              setHeaderTitleDraft={setHeaderTitleDraft}
              editingHeaderConfluence={editingHeaderConfluence}
              setEditingHeaderConfluence={setEditingHeaderConfluence}
              headerConfluenceDraft={headerConfluenceDraft}
              setHeaderConfluenceDraft={setHeaderConfluenceDraft}
              updateWorkflow={updateWorkflow}
              statusCounts={statusCounts}
              pendingEdge={pendingEdge !== null}
              zoom={zoom}
              setZoom={setZoom}
              handleAutoLayout={handleAutoLayout}
              addStep={addStep}
            />

            {/* ── Canvas ── */}
            <div
              ref={scrollRef}
              className="flex-1 overflow-auto"
              style={{
                backgroundImage: 'radial-gradient(circle, hsl(var(--border)) 1px, transparent 1px)',
                backgroundSize: '24px 24px',
                cursor: pendingEdge ? 'crosshair' : 'default',
              }}
              onClick={() => { setTypeMenuStep(null); setStatusMenuStep(null); }}
            >
              <div style={{ width: CANVAS_W * zoom, height: CANVAS_H * zoom, position: 'relative' }}>
                <div
                  style={{
                    width: CANVAS_W, height: CANVAS_H,
                    transform: `scale(${zoom})`, transformOrigin: 'top left',
                    position: 'absolute', top: 0, left: 0,
                  }}
                >
                  {/* ── SVG layer: ports + edges + pending edge ── */}
                  <svg
                    className="absolute inset-0"
                    width={CANVAS_W}
                    height={CANVAS_H}
                    style={{ overflow: 'visible', pointerEvents: 'none' }}
                  >
                    <defs>
                      <marker id="wf-arrow" markerWidth="10" markerHeight="8" refX="8" refY="4" orient="auto">
                        <polygon points="0 0, 8 4, 0 8" fill="hsl(var(--muted-foreground))" opacity="0.75" />
                      </marker>
                      <marker id="wf-arrow-pending" markerWidth="10" markerHeight="8" refX="8" refY="4" orient="auto">
                        <polygon points="0 0, 8 4, 0 8" fill="hsl(var(--primary))" />
                      </marker>
                    </defs>

                    {/* 1. Port circles (behind edges) */}
                    {selectedWf.steps.map((step) => {
                      const pos = getPos(step);
                      const cy = pos.y + CARD_H / 2;
                      const tc = TYPE_SVG_COLOR[step.stepType] ?? TYPE_SVG_COLOR.action;
                      const hasOut = selectedWf.edges.some((e) => e.sourceStepId === step.id);
                      const hasIn  = selectedWf.edges.some((e) => e.targetStepId === step.id);
                      // highlight target port when pending edge is near it
                      const isHoverTarget = pendingEdge && pendingEdge.sourceStepId !== step.id &&
                        Math.hypot(pendingEdge.toX - pos.x, pendingEdge.toY - cy) <= PORT_HIT;
                      return (
                        <g key={`port-${step.id}`} style={{ pointerEvents: 'none' }}>
                          {/* left port — incoming */}
                          <circle
                            cx={pos.x} cy={cy} r={isHoverTarget ? PORT_R + 3 : PORT_R}
                            fill={isHoverTarget ? 'hsl(var(--primary))' : hasIn ? tc.fill : 'hsl(var(--card))'}
                            stroke={isHoverTarget ? 'hsl(var(--primary))' : hasIn ? tc.stroke : 'hsl(var(--border))'}
                            strokeWidth={isHoverTarget ? 2.5 : 2}
                            style={{ transition: 'r 0.1s, fill 0.1s' }}
                          />
                          {/* right port — outgoing */}
                          <circle
                            cx={pos.x + CARD_W} cy={cy} r={PORT_R}
                            fill={hasOut ? tc.fill : 'hsl(var(--card))'}
                            stroke={hasOut ? tc.stroke : 'hsl(var(--border))'}
                            strokeWidth={2}
                          />
                        </g>
                      );
                    })}

                    {/* 2. Existing edges (on top of port circles) — hover 시 중간에 X 버튼으로 안전하게 삭제 */}
                    {selectedWf.edges.map((edge) => {
                      const src = selectedWf.steps.find((s) => s.id === edge.sourceStepId);
                      const tgt = selectedWf.steps.find((s) => s.id === edge.targetStepId);
                      if (!src || !tgt) return null;
                      const sp = getPos(src);
                      const tp = getPos(tgt);
                      const sx = sp.x + CARD_W;
                      const sy = sp.y + CARD_H / 2;
                      const tx = tp.x;
                      const ty = tp.y + CARD_H / 2;
                      const mx = (sx + tx) / 2;
                      const my = (sy + ty) / 2;
                      const d = bezierPath(sx, sy, tx, ty);
                      return (
                        <g key={edge.id} className="group/edge" style={{ pointerEvents: 'all' }}>
                          {/* 넓은 hover 영역 (투명) */}
                          <path d={d} stroke="transparent" strokeWidth={16} fill="none" />
                          {/* 실제 라인 */}
                          <path
                            d={d}
                            stroke="hsl(var(--muted-foreground))"
                            strokeOpacity={0.55}
                            strokeWidth={1.8}
                            fill="none"
                            markerEnd="url(#wf-arrow)"
                            className="group-hover/edge:stroke-status-critical group-hover/edge:stroke-[2.4px] transition-colors"
                            style={{ pointerEvents: 'none' }}
                          />
                          {/* hover 시에만 보이는 중간 X 버튼 — 클릭 한 번 더 필요해 실수 방지 */}
                          {canOperate && (
                          <g
                            className="opacity-0 group-hover/edge:opacity-100 transition-opacity"
                            style={{ cursor: 'pointer' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteEdge.mutate({ wfId: selectedWf.id, edgeId: edge.id });
                            }}
                          >
                            <circle cx={mx} cy={my} r={9} fill="hsl(var(--card))" strokeWidth={1.6} className="stroke-status-critical" />
                            <line x1={mx - 3.5} y1={my - 3.5} x2={mx + 3.5} y2={my + 3.5} stroke="currentColor" className="text-status-critical" strokeWidth={1.8} strokeLinecap="round" />
                            <line x1={mx + 3.5} y1={my - 3.5} x2={mx - 3.5} y2={my + 3.5} stroke="currentColor" className="text-status-critical" strokeWidth={1.8} strokeLinecap="round" />
                          </g>
                          )}
                        </g>
                      );
                    })}

                    {/* 3. Pending edge preview */}
                    {pendingEdge && (
                      <path
                        d={bezierPath(pendingEdge.fromX, pendingEdge.fromY, pendingEdge.toX, pendingEdge.toY)}
                        stroke="hsl(var(--primary))"
                        strokeWidth={2}
                        strokeOpacity={0.8}
                        strokeDasharray="7 4"
                        fill="none"
                        markerEnd="url(#wf-arrow-pending)"
                        style={{ pointerEvents: 'none' }}
                      />
                    )}
                  </svg>

                  {/* ── Step cards ── */}
                  {selectedWf.steps.map((step) => {
                    const pos = getPos(step);
                    const isDraggingThis = dragging?.stepId === step.id;
                    const isEditing = editingStep === step.id;
                    const typeCfg = STEP_TYPE[step.stepType as WorkflowStepType] ?? STEP_TYPE.action;
                    const stepStatus = normalizeStatus(step.status);
                    const statusCfg = STEP_STATUS[stepStatus] ?? STEP_STATUS['todo'];
                    const isSourceOfPending = pendingEdge?.sourceStepId === step.id;

                    return (
                      <div
                        key={step.id}
                        style={{
                          position: 'absolute', left: pos.x, top: pos.y, width: CARD_W,
                          zIndex: isDraggingThis ? 20 : isEditing ? 15 : 1,
                        }}
                        className={`rounded-md border-2 shadow-sm select-none bg-card transition-shadow ${typeCfg.border} ${
                          step.completed ? 'opacity-70' : ''
                        } ${isSourceOfPending ? 'ring-1 ring-primary' : ''} ${
                          isDraggingThis ? 'shadow-xl opacity-90' : ''
                        }`}
                        onPointerDown={(e) => handleCardPointerDown(e, step)}
                        onPointerMove={(e) => handleCardPointerMove(e, step)}
                        onPointerUp={() => handleCardPointerUp(step)}
                      >
                        {/* Header */}
                        <div className={`flex items-center justify-between px-3 py-2 rounded-t-sm border-b border-border ${typeCfg.header} cursor-grab active:cursor-grabbing`}>
                          <div className="flex items-center gap-1.5" data-no-drag>
                            {/* type selector */}
                            <div className="relative" onClick={(e) => e.stopPropagation()}>
                              <button
                                onClick={() => { setTypeMenuStep(typeMenuStep === step.id ? null : step.id); setStatusMenuStep(null); }}
                                disabled={!canOperate}
                                title={withHint('단계 유형 변경')}
                                aria-label={ariaWithHint(`단계 유형: ${typeCfg.label}`)}
                                aria-expanded={typeMenuStep === step.id}
                                className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-sm font-medium ${typeCfg.header} hover:brightness-110 disabled:cursor-default disabled:hover:brightness-100`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${typeCfg.dot} flex-shrink-0`} />
                                {typeCfg.icon}
                                <span className="text-foreground/70">{typeCfg.label}</span>
                              </button>
                              {typeMenuStep === step.id && (
                                <div className="absolute top-full left-0 mt-1 bg-card border border-border rounded-md shadow-xl z-50 py-1 min-w-[150px]">
                                  {STEP_TYPE_KEYS.map((t) => (
                                    <button key={t}
                                      onClick={() => { if (selectedWf) updateStep.mutate({ wfId: selectedWf.id, stepId: step.id, stepData: { stepType: t } }); setTypeMenuStep(null); }}
                                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-secondary transition-colors ${step.stepType === t ? 'text-primary' : 'text-foreground'}`}
                                    >
                                      <span className={`w-1.5 h-1.5 rounded-full ${STEP_TYPE[t].dot}`} />
                                      {STEP_TYPE[t].icon}
                                      {STEP_TYPE[t].label}
                                      {step.stepType === t && <Check className="w-3 h-3 ml-auto" />}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            {/* status selector */}
                            <div className="relative" onClick={(e) => e.stopPropagation()}>
                              <button
                                onClick={() => { setStatusMenuStep(statusMenuStep === step.id ? null : step.id); setTypeMenuStep(null); }}
                                disabled={!canOperate}
                                title={withHint('단계 상태 변경')}
                                aria-label={ariaWithHint(`단계 상태: ${statusCfg.label}`)}
                                aria-expanded={statusMenuStep === step.id}
                                className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-sm font-medium disabled:cursor-default ${statusCfg.cls}`}
                              >
                                {statusCfg.label}
                              </button>
                              {statusMenuStep === step.id && (
                                <div className="absolute top-full left-0 mt-1 bg-card border border-border rounded-md shadow-xl z-50 py-1 min-w-[120px]">
                                  {STEP_STATUS_KEYS.map((st) => (
                                    <button key={st}
                                      onClick={() => { if (selectedWf) updateStep.mutate({ wfId: selectedWf.id, stepId: step.id, stepData: { status: st } }); setStatusMenuStep(null); }}
                                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-secondary transition-colors ${stepStatus === st ? 'font-semibold' : ''}`}
                                    >
                                      <span className={`px-1.5 py-0.5 rounded text-sm ${STEP_STATUS[st].cls}`}>{STEP_STATUS[st].label}</span>
                                      {stepStatus === st && <Check className="w-3 h-3 ml-auto text-primary" />}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1" data-no-drag>
                            <span className="text-sm text-muted-foreground font-mono">#{selectedWf.steps.indexOf(step) + 1}</span>
                            <button
                              onClick={(e) => { e.stopPropagation(); setStepDeleteTarget(step); }}
                              disabled={!canOperate}
                              title={withHint('단계 삭제')}
                              aria-label={ariaWithHint(`${step.title} 단계 삭제`)}
                              className="p-0.5 rounded text-muted-foreground hover:text-status-critical hover:bg-status-critical/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Body */}
                        <div className="px-3 py-2.5" data-no-drag>
                          <div className="flex items-start gap-2 mb-1.5">
                            <button
                              onClick={(e) => { e.stopPropagation(); if (selectedWf) updateStep.mutate({ wfId: selectedWf.id, stepId: step.id, stepData: { completed: !step.completed } }); }}
                              disabled={!canOperate}
                              aria-pressed={step.completed}
                              title={withHint(step.completed ? '완료 해제' : '완료로 표시')}
                              aria-label={ariaWithHint(`${step.title} ${step.completed ? '완료 해제' : '완료로 표시'}`)}
                              className={`flex-shrink-0 w-[18px] h-[18px] rounded border-2 flex items-center justify-center transition-colors mt-0.5 disabled:cursor-not-allowed ${step.completed ? 'bg-muted-foreground border-muted-foreground text-background' : 'border-border hover:border-primary'}`}
                            >
                              {step.completed && <Check className="w-2.5 h-2.5" />}
                            </button>
                            {isEditing ? (
                              <input
                                type="text"
                                value={stepTitle}
                                onChange={(e) => setStepTitle(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') void saveEditStep(); if (e.key === 'Escape') setEditingStep(null); }}
                                onClick={(e) => e.stopPropagation()}
                                aria-label="단계 제목"
                                className="flex-1 text-sm font-medium bg-background border border-primary rounded px-1.5 py-0.5 focus:outline-none"
                                autoFocus
                              />
                            ) : canOperate ? (
                              <button
                                type="button"
                                className={`flex-1 text-left text-sm font-medium leading-tight cursor-text hover:text-primary rounded ${step.completed ? 'line-through text-muted-foreground' : ''}`}
                                onClick={(e) => { e.stopPropagation(); startEditStep(step); }}
                                title="단계 편집"
                              >
                                {step.title}
                              </button>
                            ) : (
                              <span className={`flex-1 text-sm font-medium leading-tight ${step.completed ? 'line-through text-muted-foreground' : ''}`}>
                                {step.title}
                              </span>
                            )}
                          </div>

                          {isEditing ? (
                            <div>
                              <textarea
                                value={stepDesc}
                                onChange={(e) => setStepDesc(e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                onKeyDown={(e) => { if (e.key === 'Escape') setEditingStep(null); }}
                                placeholder="상세 내용 입력…"
                                aria-label="단계 상세 내용"
                                rows={2}
                                className={cn(fieldClass, 'w-full text-sm px-2 py-1 resize-none')}
                              />
                              {/* 연계 항목 선택 — 타입 선택 시 해당 카테고리의 실제 항목 목록을 드롭다운으로 노출 */}
                              <div className="mt-1.5 space-y-1" onClick={(e) => e.stopPropagation()}>
                                <select
                                  value={stepRefType}
                                  aria-label="연계 항목 유형"
                                  onChange={(e) => { setStepRefType(e.target.value); setStepRefId(''); }}
                                  className={cn(fieldClass, 'w-full h-7 text-xs px-2 text-muted-foreground')}
                                >
                                  <option value="">— 연계 항목 없음 —</option>
                                  {Object.entries(REFERENCE_TYPE_LABELS).map(([k, v]) => (
                                    <option key={k} value={k}>{v}</option>
                                  ))}
                                </select>
                                {stepRefType && (
                                  <ReferenceSelect
                                    type={stepRefType}
                                    value={stepRefId}
                                    onChange={setStepRefId}
                                  />
                                )}
                              </div>
                              <div className="flex gap-1 mt-1.5">
                                <button onClick={(e) => { e.stopPropagation(); void saveEditStep(); }}
                                  disabled={savingStep}
                                  className="flex-1 py-1 text-sm bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors disabled:opacity-60">
                                  {savingStep ? '저장 중…' : '저장'}
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); setEditingStep(null); }}
                                  aria-label="편집 취소"
                                  className="inline-flex items-center h-7 px-2 text-sm bg-secondary rounded hover:bg-secondary/80 transition-colors">
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          ) : step.description ? (
                            <p
                              className={`text-sm text-muted-foreground leading-relaxed line-clamp-2 ${canOperate ? 'cursor-text hover:text-foreground/80' : ''}`}
                              onClick={(e) => { e.stopPropagation(); startEditStep(step); }}
                            >
                              {step.description}
                            </p>
                          ) : canOperate ? (
                            <p className="text-sm text-muted-foreground italic cursor-text"
                              onClick={(e) => { e.stopPropagation(); startEditStep(step); }}>
                              내용 입력…
                            </p>
                          ) : null}
                          {/* 연계 항목 배지 (편집 모드 아닐 때) */}
                          {!isEditing && step.referenceType && (
                            <div className="mt-1.5 pt-1.5 border-t border-border/50 flex items-center gap-1">
                              <Link2 className="w-2.5 h-2.5 text-primary/60 flex-shrink-0" />
                              <span className="text-xs text-primary/70 font-medium">
                                {REFERENCE_TYPE_LABELS[step.referenceType] ?? step.referenceType}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Right port drag handle */}
                        <div
                          data-no-drag
                          aria-hidden
                          style={{
                            position: 'absolute', right: -8, top: '50%',
                            transform: 'translateY(-50%)',
                            width: 16, height: 24,
                            cursor: canOperate ? 'crosshair' : 'default', zIndex: 10,
                          }}
                          onPointerDown={(e) => handlePortPointerDown(e, step)}
                          onPointerMove={(e) => handlePortPointerMove(e)}
                          onPointerUp={(e) => handlePortPointerUp(e, step)}
                        />
                      </div>
                    );
                  })}

                  {selectedWf.steps.length === 0 && (
                    <div className="absolute inset-0 flex items-center justify-center" style={{ pointerEvents: 'none' }}>
                      <p className="text-muted-foreground text-sm">
                        {canOperate ? '"단계 추가" 버튼으로 워크플로를 구성하세요.' : '아직 단계가 없습니다.'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="absolute bottom-4 right-4 text-sm text-muted-foreground pointer-events-none">
              {canOperate ? 'Ctrl + 스크롤로 줌 · 우측 포트 드래그로 연결' : 'Ctrl + 스크롤로 줌'}
            </div>
          </>
        )}
      </main>
      </div>

      <ConfirmDialog
        open={wfDeleteTarget !== null}
        danger
        busy={deleteWorkflow.isPending}
        title="워크플로 삭제"
        confirmLabel="삭제"
        description={wfDeleteTarget
          ? `「${wfDeleteTarget.title}」 워크플로를 삭제합니다. 단계 ${wfDeleteTarget.steps.length}개와 연결 ${wfDeleteTarget.edges.length}개가 함께 삭제되며 되돌릴 수 없습니다.`
          : undefined}
        onConfirm={() => { void confirmDeleteWorkflow(); }}
        onCancel={() => setWfDeleteTarget(null)}
      />
      <ConfirmDialog
        open={stepDeleteTarget !== null}
        danger
        busy={deleteStep.isPending}
        title="단계 삭제"
        confirmLabel="삭제"
        description={stepDeleteTarget
          ? `「${stepDeleteTarget.title}」 단계를 삭제합니다. 이 단계에 이어진 연결 ${
            selectedWf?.edges.filter((e) => e.sourceStepId === stepDeleteTarget.id || e.targetStepId === stepDeleteTarget.id).length ?? 0
          }개도 함께 삭제되며 되돌릴 수 없습니다.`
          : undefined}
        onConfirm={() => { void confirmDeleteStep(); }}
        onCancel={() => setStepDeleteTarget(null)}
      />
    </div>
  );
}
