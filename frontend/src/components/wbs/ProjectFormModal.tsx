import { useId, useState } from 'react';
import { X, Loader2, FolderOpen } from 'lucide-react';
import { TenantScopeSelect, useModalA11y } from '@/components/common';
import type { Project, ProjectCreate, ProjectUpdate } from '@/types';
import { useCreateProject, useUpdateProject } from '@/hooks/useProjects';
import { formatApiError, cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

const COLOR_OPTIONS = [
  { value: 'blue',   label: '파랑',  cls: 'bg-chart-1' },
  { value: 'emerald', label: '초록', cls: 'bg-chart-2' },
  { value: 'violet', label: '보라',  cls: 'bg-chart-4' },
  { value: 'amber',  label: '노랑',  cls: 'bg-chart-3' },
  { value: 'rose',   label: '빨강',  cls: 'bg-chart-5' },
  { value: 'slate',  label: '회색',  cls: 'bg-chart-8' },
];

interface Props {
  initial?: Project;
  onClose: () => void;
}

export function ProjectFormModal({ initial, onClose }: Props) {
  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;
  const isEdit = !!initial;

  const createMut = useCreateProject();
  const updateMut = useUpdateProject();

  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [goal, setGoal] = useState(initial?.goal ?? '');
  const [color, setColor] = useState(initial?.color ?? 'blue');
  const [startDate, setStartDate] = useState(initial?.startDate ?? '');
  const [endDate, setEndDate] = useState(initial?.endDate ?? '');
  const [tenantId, setTenantId] = useState<string | null>(initial?.tenantId ?? null);
  const [error, setError] = useState<string | null>(null);

  // ESC 닫기 · 포커스 트랩 · 초점 복원 (공용 훅) — 이 모달은 마운트=열림
  const dialogRef = useModalA11y(true, onClose);

  const isPending = createMut.isPending || updateMut.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    if (startDate && endDate && startDate > endDate) {
      setError('종료일이 시작일보다 빠릅니다.');
      return;
    }
    try {
      if (isEdit && initial) {
        // D-162: 수정 모드에서 지운 값은 null 로 보낸다 — 키를 생략하면 서버가 기존 값을 유지해
        // 설명·목표·기간을 비울 수 없었다.
        const data: ProjectUpdate = {
          name: name.trim(),
          description: description.trim() || null,
          goal: goal.trim() || null,
          color,
          startDate: startDate || null,
          endDate: endDate || null,
          tenantId,
        };
        await updateMut.mutateAsync({ id: initial.id, data });
      } else {
        const payload: ProjectCreate = {
          name: name.trim(),
          description: description.trim() || undefined,
          goal: goal.trim() || undefined,
          color,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          tenantId,
        };
        await createMut.mutateAsync(payload);
      }
      onClose();
    } catch (err) {
      setError(formatApiError(err));
    }
  };

  const inputCls = cn(fieldClass, 'w-full h-8 px-3 text-sm');
  const labelCls = 'block text-sm font-medium text-muted-foreground mb-1';

  return (
    <div ref={dialogRef} className="fixed inset-0 z-50 flex items-center justify-center" role="dialog" aria-modal="true" aria-labelledby={f('title')}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !isPending && onClose()} />
      <form
        onSubmit={handleSubmit}
        className="relative bg-card border border-border rounded-md shadow-card w-full max-w-md mx-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center gap-2 px-5 pt-5 pb-3">
          {/* §12.12: 대화상자 헤더 아이콘 타일 대신 제목 앞 작은 아이콘 */}
          <FolderOpen className="w-4 h-4 text-muted-foreground flex-shrink-0" aria-hidden />
          <div className="flex-1 min-w-0">
            <h2 id={f('title')} className="text-base font-semibold">{isEdit ? `프로젝트 수정: ${initial?.name ?? ''}` : '새 프로젝트'}</h2>
          </div>
          <button type="button" onClick={onClose} disabled={isPending} title="닫기" aria-label="닫기"
            className="p-1.5 rounded-lg text-muted-foreground hover:bg-secondary disabled:opacity-50">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-3.5">
          <div>
            <label htmlFor={f('name')} className={labelCls}>프로젝트 이름 *</label>
            <input id={f('name')} type="text" value={name} onChange={(e) => setName(e.target.value)}
              placeholder="예) Q3 인프라 고도화" className={inputCls} required autoFocus />
          </div>

          <div>
            <label htmlFor={f('goal')} className={labelCls}>목표</label>
            <textarea id={f('goal')} value={goal} onChange={(e) => setGoal(e.target.value)}
              placeholder="프로젝트 달성 목표를 입력하세요"
              className={cn(inputCls, 'h-auto py-2', 'resize-none')} rows={2} />
          </div>

          <div>
            <label htmlFor={f('desc')} className={labelCls}>설명</label>
            <textarea id={f('desc')} value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder="프로젝트 상세 설명 (선택)"
              className={cn(inputCls, 'h-auto py-2', 'resize-none')} rows={2} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={f('start')} className={labelCls}>시작일</label>
              <input id={f('start')} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label htmlFor={f('end')} className={labelCls}>종료일</label>
              <input id={f('end')} type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
            </div>
          </div>

          {/* 공유 범위 — 비공개 프로젝트의 업무 항목은 프로젝트 테넌트 멤버에게만 보인다 */}
          <TenantScopeSelect value={tenantId} onChange={setTenantId} labelClassName={labelCls} selectClassName={inputCls} />

          <div>
            <p className={labelCls}>색상</p>
            <div className="flex items-center gap-2 flex-wrap">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setColor(c.value)}
                  className={`w-7 h-7 rounded-full ${c.cls} transition-opacity ${
                    color === c.value ? 'ring-1 ring-offset-2 ring-primary' : 'opacity-60 hover:opacity-100'
                  }`}
                  title={c.label}
                  aria-label={`색상 ${c.label}`}
                  aria-pressed={color === c.value}
                />
              ))}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-sm text-status-critical bg-status-critical/10 rounded-xl px-3 py-2">{error}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border bg-muted/30">
          <button type="button" onClick={onClose} disabled={isPending}
            className="inline-flex items-center h-8 px-3.5 text-sm font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-xl disabled:opacity-50">
            취소
          </button>
          <button type="submit" disabled={!name.trim() || isPending}
            className="px-3.5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl disabled:opacity-50 inline-flex h-8 items-center gap-1.5 shadow-card">
            {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            {isEdit ? '저장' : '만들기'}
          </button>
        </div>
      </form>
    </div>
  );
}
