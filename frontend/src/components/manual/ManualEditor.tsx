import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog, useToast } from '@/components/common';
import { RichTextEditor } from '@/components/editor/RichTextEditor';
import { BTN, BTN_ICON, BTN_PRIMARY } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { BusyLabel } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { useSaveManual } from '@/hooks/useManuals';
import { cn, formatApiError } from '@/lib/utils';
import type { ManualDoc } from '@/types';

const INPUT = cn(fieldClass, 'h-8 w-full px-2.5');

export function ManualEditor({ topic, doc, onClose }: { topic: string; doc: ManualDoc; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveManual(topic);
  const [draft, setDraft] = useState(doc);
  // 편집을 시작할 때의 저장 시각 — 그사이 다른 사람이 저장하면 서버가 409 로 막는다.
  const [baseUpdatedAt] = useState(doc.updatedAt ?? null);
  const [dirty, setDirty] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (next: (d: ManualDoc) => ManualDoc) => {
    setDraft(next);
    setDirty(true);
  };
  const setSection = (id: string, patch: Partial<ManualDoc['sections'][number]>) =>
    change((d) => ({ ...d, sections: d.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const move = (from: number, to: number) =>
    change((d) => {
      const sections = [...d.sections];
      sections.splice(to, 0, ...sections.splice(from, 1));
      return { ...d, sections };
    });

  const valid = draft.title.trim() && draft.sections.every((s) => s.title.trim());

  const submit = async () => {
    try {
      await save.mutateAsync({
        title: draft.title.trim(),
        summary: draft.summary.trim(),
        sections: draft.sections.map((s) => ({ ...s, title: s.title.trim() })),
        baseUpdatedAt: baseUpdatedAt,
      });
      toast.success('매뉴얼 저장됨', draft.title.trim());
      onClose();
    } catch (e) {
      toast.error('매뉴얼 저장 실패', formatApiError(e));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end gap-2">
        <button type="button" className={BTN} onClick={() => (dirty ? setConfirmCancel(true) : onClose())}>취소</button>
        <button type="button" className={BTN_PRIMARY} disabled={!valid || save.isPending} onClick={() => { void submit(); }}>
          <BusyLabel busy={save.isPending}>저장</BusyLabel>
        </button>
      </div>

      <input className={INPUT} aria-label="제목" placeholder="제목" maxLength={200} value={draft.title}
        onChange={(e) => change((d) => ({ ...d, title: e.target.value }))} />
      <input className={INPUT} aria-label="한 줄 요약" placeholder="한 줄 요약" maxLength={500} value={draft.summary}
        onChange={(e) => change((d) => ({ ...d, summary: e.target.value }))} />

      {draft.sections.map((s, i) => (
        <MacCard key={s.id} className="space-y-2">
          <div className="flex items-center gap-2">
            <input className={INPUT} aria-label={`${i + 1}번째 섹션 제목`} placeholder="섹션 제목" maxLength={200} value={s.title}
              onChange={(e) => setSection(s.id, { title: e.target.value })} />
            <button type="button" className={BTN_ICON} title="위로" aria-label="섹션 위로" disabled={i === 0} onClick={() => move(i, i - 1)}>
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" className={BTN_ICON} title="아래로" aria-label="섹션 아래로" disabled={i === draft.sections.length - 1} onClick={() => move(i, i + 1)}>
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" className={BTN_ICON} title="섹션 삭제" aria-label="섹션 삭제"
              onClick={() => change((d) => ({ ...d, sections: d.sections.filter((x) => x.id !== s.id) }))}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <RichTextEditor value={s.html} minHeight="120px"
            // 에디터가 처음 내용을 정규화하며 부르는 호출은 수정으로 치지 않는다.
            onChange={(html) => { if (html !== s.html) setSection(s.id, { html }); }} />
        </MacCard>
      ))}

      <button type="button" className={BTN}
        onClick={() => change((d) => ({ ...d, sections: [...d.sections, { id: `s-${Date.now().toString(36)}`, title: '', html: '' }] }))}>
        <Plus className="h-4 w-4" aria-hidden="true" /> 섹션 추가
      </button>

      <ConfirmDialog
        open={confirmCancel}
        title="고친 내용을 버릴까요?"
        confirmLabel="버리기"
        danger
        onConfirm={onClose}
        onCancel={() => setConfirmCancel(false)}
      />
    </div>
  );
}
