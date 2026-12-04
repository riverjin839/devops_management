import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Rocket, Plus, Target, Pencil, Trash2, X, Loader2, CheckCircle2,
  ArrowRightLeft, CalendarDays, Users, Clock,
} from 'lucide-react';
import { ConfirmDialog, useToast, useModalA11y, PageHeader, PageShell, EmptyState, ErrorState, LoadingState } from '@/components/common';
import { useCanOperate } from '@/hooks/useCanOperate';
import { formatApiError } from '@/lib/utils';
import {
  useSprints, useCreateSprint, useUpdateSprint, useDeleteSprint, useCarryOverSprint,
} from '@/hooks/useSprints';
import type { Sprint, SprintStatus, SprintCreate, SprintUpdate } from '@/types';

/**
 * 모달 제출 값 — 수정 payload(`SprintUpdate`, 비운 선택 필드는 `null` — D-144)에 생성 필수 필드를 확정한 모양.
 * 생성 모드는 `null` 을 만들지 않는다(빈 값은 생략).
 */
type SprintFormSubmit = SprintUpdate & Pick<SprintCreate, 'name' | 'startDate' | 'endDate'>;

// ── date helpers ──────────────────────────────────────────────────────────
function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDaysStr(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function daysBetween(fromStr: string, toStr: string): number {
  const a = new Date(fromStr + 'T00:00:00');
  const b = new Date(toStr + 'T00:00:00');
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}
function fmtDate(s: string): string {
  const d = new Date(s + 'T00:00:00');
  if (isNaN(d.getTime())) return s;
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

const STATUS_META: Record<SprintStatus, { label: string; cls: string }> = {
  planning:  { label: '계획',   cls: 'bg-status-unknown/10 text-status-unknown border-status-unknown/30' },
  active:    { label: '진행중', cls: 'bg-chart-1/10 text-chart-1-text border-chart-1/30' },
  completed: { label: '완료',   cls: 'bg-secondary text-muted-foreground border-border' },
};

// ── create / edit modal ────────────────────────────────────────────────────
interface FormState { name: string; goal: string; jiraNo: string; confluenceLink: string; startDate: string; endDate: string; status: SprintStatus; }

function SprintModal({
  initial, onClose, onSubmit, busy,
}: {
  initial?: Sprint;
  onClose: () => void;
  onSubmit: (data: SprintFormSubmit) => void;
  busy: boolean;
}) {
  const dialogRef = useModalA11y(true, onClose);
  const titleId = useId();
  const { canOperate, withHint } = useCanOperate();
  const start = initial?.startDate ?? todayStr();
  const [form, setForm] = useState<FormState>({
    name: initial?.name ?? `스프린트 ${(() => { const d = new Date(); return `${d.getMonth() + 1}/${d.getDate()}`; })()}`,
    goal: initial?.goal ?? '',
    jiraNo: initial?.jiraNo ?? '',
    confluenceLink: initial?.confluenceLink ?? '',
    startDate: start,
    endDate: initial?.endDate ?? addDaysStr(start, 13),
    status: initial?.status ?? 'active',
  });
  const invalidRange = daysBetween(form.startDate, form.endDate) < 0;
  const canSubmit = form.name.trim().length > 0 && !invalidRange && !busy && canOperate;
  // 수정 모드에서 비운 선택 필드는 null(D-144) — 생성 모드는 생략.
  const blank = initial ? null : undefined;
  const submit = () => onSubmit({
    name: form.name.trim(),
    goal: form.goal.trim() || blank,
    jiraNo: form.jiraNo.trim() || blank,
    confluenceLink: form.confluenceLink.trim() || blank,
    startDate: form.startDate,
    endDate: form.endDate,
    status: form.status,
  });

  // 기간 프리셋 — 1~4주 빠른 설정. (종료일 포함이므로 N주 = 시작일 + 7N-1 일)
  const durationDays = daysBetween(form.startDate, form.endDate) + 1;
  const activeWeeks = durationDays > 0 && durationDays % 7 === 0 ? durationDays / 7 : null;
  const setWeeks = (n: number) => setForm((f) => ({ ...f, endDate: addDaysStr(f.startDate, n * 7 - 1) }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="bg-card border border-border rounded-md w-full max-w-md shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-border">
          <h2 id={titleId} className="font-semibold flex items-center gap-2"><Rocket className="w-4 h-4 text-primary" />{initial ? '스프린트 수정' : '새 스프린트'}</h2>
          <button onClick={onClose} aria-label="닫기" className="p-1 rounded-lg hover:bg-secondary text-muted-foreground"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3">
          <div>
            <label htmlFor="sprint-name" className="block text-sm font-medium text-muted-foreground mb-1">이름</label>
            <input
              id="sprint-name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full px-3 py-2 text-sm bg-secondary border border-border rounded-lg focus:outline-none focus:border-primary/50"
              placeholder="스프린트 이름"
            />
          </div>
          <div>
            <label htmlFor="sprint-goal" className="block text-sm font-medium text-muted-foreground mb-1">목표 (선택)</label>
            <textarea
              id="sprint-goal"
              value={form.goal}
              onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))}
              rows={2}
              className="w-full px-3 py-2 text-sm bg-secondary border border-border rounded-lg focus:outline-none focus:border-primary/50 resize-none"
              placeholder="이번 반복에서 이루려는 것"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sprint-jira-no" className="block text-sm font-medium text-muted-foreground mb-1">JIRA NO (선택)</label>
              <input
                id="sprint-jira-no"
                value={form.jiraNo}
                onChange={(e) => setForm((f) => ({ ...f, jiraNo: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-secondary border border-border rounded-lg focus:outline-none focus:border-primary/50 font-mono"
                placeholder="예) PROJ-123"
              />
            </div>
            <div>
              <label htmlFor="sprint-confluence" className="block text-sm font-medium text-muted-foreground mb-1">Confluence 링크 (선택)</label>
              <input
                id="sprint-confluence"
                value={form.confluenceLink}
                onChange={(e) => setForm((f) => ({ ...f, confluenceLink: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-secondary border border-border rounded-lg focus:outline-none focus:border-primary/50"
                placeholder="https://..."
              />
            </div>
          </div>
          <div>
            <span className="block text-sm font-medium text-muted-foreground mb-1">기간</span>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setWeeks(n)}
                  className={`px-2.5 py-1 text-sm rounded-lg border transition-colors ${activeWeeks === n ? 'bg-primary/10 text-primary border-primary/30' : 'bg-secondary border-border text-muted-foreground hover:text-foreground'}`}
                >
                  {n}주
                </button>
              ))}
              <span className="text-xs text-muted-foreground ml-1">
                {activeWeeks ? `${activeWeeks}주` : `${durationDays > 0 ? durationDays : 0}일`} · 종료일 직접 지정 가능
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sprint-start" className="block text-sm font-medium text-muted-foreground mb-1">시작일</label>
              <input
                id="sprint-start"
                type="date"
                value={form.startDate}
                onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-secondary border border-border rounded-lg focus:outline-none focus:border-primary/50 font-mono"
              />
            </div>
            <div>
              <label htmlFor="sprint-end" className="block text-sm font-medium text-muted-foreground mb-1">종료일</label>
              <input
                id="sprint-end"
                type="date"
                value={form.endDate}
                onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
                className={`w-full px-3 py-2 text-sm bg-secondary border rounded-lg focus:outline-none font-mono ${invalidRange ? 'border-status-critical/60' : 'border-border focus:border-primary/50'}`}
              />
            </div>
          </div>
          {invalidRange && <p className="text-sm text-status-critical">종료일은 시작일 이후여야 합니다.</p>}
          <div className="flex items-center gap-2">
            {(['planning', 'active', 'completed'] as SprintStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setForm((f) => ({ ...f, status: s }))}
                className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${form.status === s ? STATUS_META[s].cls : 'bg-secondary border-border text-muted-foreground hover:text-foreground'}`}
              >
                {STATUS_META[s].label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-lg bg-secondary hover:bg-secondary/80 border border-border">취소</button>
          <button
            onClick={submit}
            disabled={!canSubmit}
            title={withHint(initial ? '저장' : '생성')}
            className="px-4 py-2 text-sm rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            {initial ? '저장' : '생성'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── carry-over modal ────────────────────────────────────────────────────────
function CarryOverModal({
  source, targets, onClose, onConfirm, busy,
}: {
  source: Sprint;
  targets: Sprint[];
  onClose: () => void;
  onConfirm: (toId: string) => void;
  busy: boolean;
}) {
  const dialogRef = useModalA11y(true, onClose);
  const titleId = useId();
  const [toId, setToId] = useState(targets[0]?.id ?? '');
  const remaining = source.totalItems - source.doneItems;
  const { canOperate, withHint } = useCanOperate();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="bg-card border border-border rounded-md w-full max-w-md shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-border">
          <h2 id={titleId} className="font-semibold flex items-center gap-2"><ArrowRightLeft className="w-4 h-4 text-primary" />미완료 이월</h2>
          <button onClick={onClose} aria-label="닫기" className="p-1 rounded-lg hover:bg-secondary text-muted-foreground"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{source.name}</span> 의 미완료 항목
            <span className="mx-1 px-1.5 py-0.5 rounded bg-status-warning/10 text-status-warning text-sm font-semibold">{remaining}건</span>
            을 다른 스프린트로 옮깁니다.
          </p>
          {targets.length === 0 ? (
            <p className="text-sm text-status-critical">이월할 대상 스프린트가 없습니다. 먼저 새 스프린트를 만들어 주세요.</p>
          ) : (
            <div>
              <label htmlFor="carryover-target" className="block text-sm font-medium text-muted-foreground mb-1">이월 대상</label>
              <select
                id="carryover-target"
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-secondary border border-border rounded-lg focus:outline-none focus:border-primary/50"
              >
                {targets.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({fmtDate(s.startDate)} ~ {fmtDate(s.endDate)})</option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-lg bg-secondary hover:bg-secondary/80 border border-border">취소</button>
          <button
            onClick={() => onConfirm(toId)}
            disabled={!toId || busy || remaining === 0 || !canOperate}
            title={withHint('이월')}
            className="px-4 py-2 text-sm rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRightLeft className="w-4 h-4" />}이월
          </button>
        </div>
      </div>
    </div>
  );
}

// ── sprint card ──────────────────────────────────────────────────────────────
function SprintCard({
  sprint, onEdit, onDelete, onCarryOver, onComplete, onOpenBoard,
}: {
  sprint: Sprint;
  onEdit: (s: Sprint) => void;
  onDelete: (s: Sprint) => void;
  onCarryOver: (s: Sprint) => void;
  onComplete: (s: Sprint) => void;
  onOpenBoard: (s: Sprint) => void;
}) {
  const pct = sprint.achievementRate;
  const remaining = sprint.totalItems - sprint.doneItems;
  const left = daysBetween(todayStr(), sprint.endDate);
  const meta = STATUS_META[sprint.status];
  // 쓰기는 operator 이상(서버 require_operator, 업무 항목과 같은 기준) — 숨기지 않고 비활성 + 사유(D-145).
  const { canOperate, withHint, ariaWithHint } = useCanOperate();
  return (
    <div className="bg-card border border-border rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <span className={`text-xs px-1.5 py-0.5 rounded border ${meta.cls}`}>{meta.label}</span>
            <h3 className="font-semibold truncate">{sprint.name}</h3>
          </div>
          <p className="text-sm text-muted-foreground inline-flex items-center gap-1">
            <CalendarDays className="w-3 h-3" />{fmtDate(sprint.startDate)} ~ {fmtDate(sprint.endDate)}
            {sprint.status !== 'completed' && (
              left < 0 ? <span className="ml-1 text-status-critical font-medium">종료일 경과</span>
              : left === 0 ? <span className="ml-1 text-status-warning font-medium">오늘 마감</span>
              : <span className="ml-1 text-primary font-medium">D-{left}</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button onClick={() => onEdit(sprint)} disabled={!canOperate} title={withHint('수정')} aria-label={ariaWithHint(`${sprint.name} 수정`)} className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed"><Pencil className="w-3.5 h-3.5" /></button>
          <button onClick={() => onDelete(sprint)} disabled={!canOperate} title={withHint('삭제')} aria-label={ariaWithHint(`${sprint.name} 삭제`)} className="p-1.5 rounded-lg hover:bg-status-critical/10 text-muted-foreground hover:text-status-critical disabled:opacity-50 disabled:cursor-not-allowed"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      {sprint.goal && (
        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
          <Target className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-primary/70" />{sprint.goal}
        </p>
      )}

      <div>
        <div className="flex items-center justify-between text-sm mb-1">
          <span className="text-muted-foreground">진행률</span>
          <span className="font-semibold text-primary">{pct}%</span>
        </div>
        <div className="h-2 rounded-full bg-secondary overflow-hidden">
          <div className="h-full bg-primary rounded-full transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="flex items-center gap-3 text-sm text-muted-foreground flex-wrap">
        <span>완료 {sprint.doneItems}</span>
        <span>전체 {sprint.totalItems}</span>
        {remaining > 0 && <span className="text-status-warning">미완료 {remaining}</span>}
        {sprint.totalEffortHours > 0 && <span className="inline-flex items-center gap-0.5"><Clock className="w-3 h-3" />{sprint.totalEffortHours}h</span>}
        {sprint.assignees.length > 0 && <span className="inline-flex items-center gap-0.5"><Users className="w-3 h-3" />{sprint.assignees.length}명</span>}
      </div>

      <div className="flex items-center gap-2 pt-1 border-t border-border/60">
        <button onClick={() => onOpenBoard(sprint)} className="text-sm px-2.5 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 border border-border text-muted-foreground hover:text-foreground transition-colors">
          게시판에서 보기
        </button>
        {sprint.status !== 'completed' && (
          <>
            {remaining > 0 && (
              <button onClick={() => onCarryOver(sprint)} disabled={!canOperate} title={withHint('미완료 항목 이월')} className="text-sm px-2.5 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 border border-border text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed">
                <ArrowRightLeft className="w-3 h-3" />이월
              </button>
            )}
            <button onClick={() => onComplete(sprint)} disabled={!canOperate} title={withHint('스프린트 종료')} className="ml-auto text-sm px-2.5 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 border border-border text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed">
              <CheckCircle2 className="w-3 h-3" />종료
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ── page ──────────────────────────────────────────────────────────────────
export function SprintsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { data, isLoading, isError, error, refetch } = useSprints();
  const sprints = useMemo(() => data?.data ?? [], [data]);
  const { canOperate, hint: operateHint, withHint, ariaWithHint } = useCanOperate();

  const createSprint = useCreateSprint();
  const updateSprint = useUpdateSprint();
  const deleteSprint = useDeleteSprint();
  const carryOver = useCarryOverSprint();

  const [modal, setModal] = useState<{ mode: 'create' } | { mode: 'edit'; sprint: Sprint } | null>(null);
  const [carryOverFor, setCarryOverFor] = useState<Sprint | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Sprint | null>(null);

  const active = sprints.filter((s) => s.status === 'active');
  const planning = sprints.filter((s) => s.status === 'planning');
  const completed = sprints.filter((s) => s.status === 'completed');

  const handleCreate = (patch: SprintFormSubmit) => {
    // 생성 모드 모달은 null 을 만들지 않는다(빈 값은 생략) — `?? undefined` 는 타입만 좁힌다.
    const payload: SprintCreate = {
      ...patch,
      goal: patch.goal ?? undefined,
      jiraNo: patch.jiraNo ?? undefined,
      confluenceLink: patch.confluenceLink ?? undefined,
    };
    createSprint.mutate(payload, {
      onSuccess: () => { setModal(null); toast.success('스프린트 생성됨', payload.name); },
      onError: (err) => toast.error('생성 실패', formatApiError(err, '스프린트를 만들 수 없습니다.')),
    });
  };
  const handleEdit = (patch: SprintFormSubmit) => {
    if (modal?.mode !== 'edit') return;
    // null 은 "비우기"(D-144).
    updateSprint.mutate({ id: modal.sprint.id, data: patch }, {
      onSuccess: () => { setModal(null); toast.success('스프린트 수정됨', patch.name ?? modal.sprint.name); },
      onError: (err) => toast.error('수정 실패', formatApiError(err, '스프린트를 수정할 수 없습니다.')),
    });
  };
  const handleComplete = (s: Sprint) => {
    updateSprint.mutate({ id: s.id, data: { status: 'completed' } }, {
      onSuccess: () => toast.success('스프린트 종료', `${s.name} 를 완료 처리했습니다.`),
      onError: (err) => toast.error('종료 실패', formatApiError(err, '스프린트를 종료할 수 없습니다.')),
    });
  };
  const handleCarryOver = (toId: string) => {
    if (!carryOverFor) return;
    carryOver.mutate({ id: carryOverFor.id, to: toId }, {
      onSuccess: () => { setCarryOverFor(null); toast.success('이월됨', '미완료 항목을 옮겼습니다.'); },
      onError: (err) => toast.error('이월 실패', formatApiError(err, '항목을 이월할 수 없습니다.')),
    });
  };
  const doDelete = () => {
    if (!confirmDelete) return;
    const s = confirmDelete;
    setConfirmDelete(null);
    deleteSprint.mutate(s.id, {
      onSuccess: () => toast.success('스프린트 삭제됨', `${s.name} (업무 연결만 해제, 업무는 유지)`),
      onError: (err) => toast.error('삭제 실패', formatApiError(err, '스프린트를 삭제할 수 없습니다.')),
    });
  };
  const openBoard = (s: Sprint) => navigate(`/tasks-mgmt?sprint=${s.id}`);

  // 이월 대상 — 자기 자신 제외, 완료 아닌 스프린트.
  const carryTargets = carryOverFor ? sprints.filter((s) => s.id !== carryOverFor.id && s.status !== 'completed') : [];

  const renderGroup = (title: string, list: Sprint[]) =>
    list.length > 0 && (
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground px-1">{title} <span className="text-sm">{list.length}</span></h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {list.map((s) => (
            <SprintCard
              key={s.id}
              sprint={s}
              onEdit={(sp) => setModal({ mode: 'edit', sprint: sp })}
              onDelete={setConfirmDelete}
              onCarryOver={setCarryOverFor}
              onComplete={handleComplete}
              onOpenBoard={openBoard}
            />
          ))}
        </div>
      </div>
    );

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="hub" className="space-y-5">
        <PageHeader
          icon={Rocket}
          title="스프린트"
          description="반복(iteration) 단위로 업무를 계획·추적합니다."
          actions={
            <button
              onClick={() => setModal({ mode: 'create' })}
              disabled={!canOperate}
              title={withHint('새 스프린트')}
              aria-label={ariaWithHint('새 스프린트')}
              className="px-4 py-2 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />새 스프린트
            </button>
          }
        />

        {isLoading ? (
          <LoadingState />
        ) : isError ? (
          // 조회 실패를 "아직 없음"으로 보여주면 빈 상태 CTA 를 따라 중복 생성한다(D-137).
          <ErrorState error={error} title="스프린트를 불러오지 못했습니다" onRetry={() => { void refetch(); }} />
        ) : sprints.length === 0 ? (
          <EmptyState
            icon={Rocket}
            title="아직 스프린트가 없습니다."
            description={canOperate
              ? '1~4주 등 원하는 기간의 반복으로 팀의 업무를 묶어 추적해 보세요.'
              : `스프린트 생성은 ${operateHint ?? 'operator 이상 권한이 필요합니다'}.`}
            action={canOperate ? { label: '첫 스프린트 만들기', onClick: () => setModal({ mode: 'create' }) } : undefined}
          />
        ) : (
          <div className="space-y-6">
            {renderGroup('진행중', active)}
            {renderGroup('예정', planning)}
            {renderGroup('완료', completed)}
          </div>
        )}
      </PageShell>

      {modal?.mode === 'create' && (
        <SprintModal onClose={() => setModal(null)} onSubmit={handleCreate} busy={createSprint.isPending} />
      )}
      {modal?.mode === 'edit' && (
        <SprintModal initial={modal.sprint} onClose={() => setModal(null)} onSubmit={handleEdit} busy={updateSprint.isPending} />
      )}
      {carryOverFor && (
        <CarryOverModal
          source={carryOverFor}
          targets={carryTargets}
          onClose={() => setCarryOverFor(null)}
          onConfirm={handleCarryOver}
          busy={carryOver.isPending}
        />
      )}

      <ConfirmDialog
        open={confirmDelete !== null}
        title="스프린트 삭제"
        description={confirmDelete ? `"${confirmDelete.name}" 스프린트를 삭제할까요? 연결된 업무는 삭제되지 않고 스프린트 배정만 해제됩니다.` : ''}
        confirmLabel="삭제"
        cancelLabel="취소"
        danger
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
