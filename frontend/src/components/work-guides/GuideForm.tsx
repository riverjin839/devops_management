import { useId, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { workGuidesApi } from '@/services/api';
import type { WorkGuide, WorkGuideCreate, WorkGuideUpdate } from '@/types';
import { ConfluenceUrlInput, TenantScopeSelect } from '@/components/common';
import { RichTextEditor } from '@/components/editor';
import { formatApiError, cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

const CATEGORIES = ['배포', '트러블슈팅', '모니터링', '보안', '기타'];
/** 리치 에디터는 비워도 `<p></p>` 를 남긴다 — 빈 문단뿐이면 빈 본문으로 본다. */
const EMPTY_RICH_RE = /^\s*(<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>\s*)*$/i;

interface GuideFormProps {
  initial?: WorkGuide | null;
  allGuides: WorkGuide[];
  defaultParentId?: string | null;
  onCancel: () => void;
  onSaved: (savedId?: string) => void;
}

export function GuideForm({ initial, allGuides, defaultParentId, onCancel, onSaved }: GuideFormProps) {
  const qc = useQueryClient();
  const isEdit = Boolean(initial);

  const [title, setTitle]       = useState(initial?.title ?? '');
  const [content, setContent]   = useState(initial?.content ?? '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [priority, setPriority] = useState(initial?.priority ?? 'medium');
  const [tags, setTags]         = useState(initial?.tags ?? '');
  const [status, setStatus]     = useState(initial?.status ?? 'draft');
  const [author, setAuthor]     = useState(initial?.author ?? '');
  const [confluenceUrl, setConfluenceUrl] = useState(initial?.confluenceUrl ?? '');
  const [tenantId, setTenantId] = useState<string | null>(initial?.tenantId ?? null);
  const [parentId, setParentId] = useState<string>(
    initial?.parentId ?? defaultParentId ?? '',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');

  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;

  const getDescendantIds = (id: string): string[] => {
    const kids = allGuides.filter((g) => g.parentId === id);
    return [id, ...kids.flatMap((k) => getDescendantIds(k.id))];
  };
  const excludeIds = isEdit && initial ? new Set(getDescendantIds(initial.id)) : new Set<string>();
  const parentOptions = allGuides.filter((g) => !excludeIds.has(g.id));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError('제목은 필수입니다.'); return; }
    setSaving(true); setError('');
    try {
      const body = EMPTY_RICH_RE.test(content) ? '' : content.trim();
      if (isEdit && initial) {
        // 수정 모드에서 비운 필드는 null — undefined 면 JSON 에서 빠져 옛 값이 남는다(D-162).
        const patch: WorkGuideUpdate = {
          title: title.trim(),
          content: body || null,
          category: category || null,
          priority,
          tags: tags.trim() || null,
          status,
          author: author.trim() || null,
          parentId: parentId || null,
          confluenceUrl: confluenceUrl.trim() || null,
          tenantId,
        };
        await workGuidesApi.update(initial.id, patch);
        await qc.invalidateQueries({ queryKey: ['work-guides'] });
        onSaved(initial.id);
      } else {
        const payload: WorkGuideCreate = {
          title: title.trim(),
          content: body || undefined,
          category: category || undefined,
          priority,
          tags: tags.trim() || undefined,
          status,
          author: author.trim() || undefined,
          parentId: parentId || null,
          confluenceUrl: confluenceUrl.trim() || undefined,
          tenantId,
        };
        const res = await workGuidesApi.create(payload);
        await qc.invalidateQueries({ queryKey: ['work-guides'] });
        onSaved(res.data?.id);
      }
    } catch (err) {
      // 403·테넌트 422 등 서버 사유를 그대로 보여 준다(D-159).
      setError(`저장에 실패했습니다 — ${formatApiError(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const inputCls = cn(fieldClass, 'w-full h-8 px-3 text-sm');
  const labelCls = 'block text-sm font-medium mb-1';

  return (
    <>
      {error && (
        <div role="alert" className="mb-4 px-3 py-2 bg-status-critical/10 border border-status-critical/30 rounded-lg text-sm text-status-critical flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />{error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={f('title')} className={labelCls}>제목 *</label>
          <input
            id={f('title')}
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="페이지 제목"
            className={inputCls}
            autoFocus
          />
        </div>

        <div>
          <label htmlFor={f('parent')} className={labelCls}>상위 페이지</label>
          <select id={f('parent')} value={parentId} onChange={(e) => setParentId(e.target.value)} className={inputCls}>
            <option value="">— 최상위 페이지 —</option>
            {parentOptions.map((g) => (
              <option key={g.id} value={g.id}>{g.title}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label htmlFor={f('category')} className={labelCls}>카테고리</label>
            <select id={f('category')} value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              <option value="">— 선택 —</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={f('priority')} className={labelCls}>우선순위</label>
            <select id={f('priority')} value={priority} onChange={(e) => setPriority(e.target.value)} className={inputCls}>
              <option value="high">높음</option>
              <option value="medium">보통</option>
              <option value="low">낮음</option>
            </select>
          </div>
          <div>
            <label htmlFor={f('status')} className={labelCls}>상태</label>
            <select id={f('status')} value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>
              <option value="draft">초안</option>
              <option value="active">활성</option>
              <option value="archived">보관</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={f('author')} className={labelCls}>작성자</label>
            <input id={f('author')} type="text" value={author} onChange={(e) => setAuthor(e.target.value)}
              placeholder="이름 또는 팀명" className={inputCls} />
          </div>
          <div>
            <label htmlFor={f('tags')} className={labelCls}>태그 (쉼표 구분)</label>
            <input id={f('tags')} type="text" value={tags} onChange={(e) => setTags(e.target.value)}
              placeholder="예: k8s, nginx, 긴급" className={inputCls} />
          </div>
        </div>

        <TenantScopeSelect value={tenantId} onChange={setTenantId} labelClassName={labelCls} selectClassName={inputCls} />

        <ConfluenceUrlInput
          id={f('confluence')}
          value={confluenceUrl}
          onChange={setConfluenceUrl}
        />

        <div>
          <label htmlFor={f('content')} className="text-sm font-medium block mb-2">내용</label>
          <div id={f('content')}>
            <RichTextEditor
              value={content}
              onChange={setContent}
              placeholder="페이지 내용을 작성하세요. 서식 도구모음을 사용하여 Confluence처럼 편집할 수 있습니다."
              minHeight="320px"
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-border">
          <button type="button" onClick={onCancel}
            className="inline-flex items-center h-8 px-4 text-sm font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-lg transition-colors">
            취소
          </button>
          <button type="submit" disabled={saving}
            className="inline-flex items-center h-8 px-4 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors disabled:opacity-60">
            {saving ? '저장 중…' : isEdit ? '저장' : '등록'}
          </button>
        </div>
      </form>
    </>
  );
}
