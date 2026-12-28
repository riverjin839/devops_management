import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, PanelRightClose, PanelRightOpen, Users } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { workGuidesApi } from '@/services/api';
import type { DocType, DocVisibility, WorkGuide, WorkGuideCreate, WorkGuideUpdate } from '@/types';
import { DOC_SERVICES, DOC_TYPE_LABEL, DOC_TYPES } from '@/components/documents/docAxes';
import { useAuthStore } from '@/stores/authStore';
import {
  ConfirmDialog, ConfluenceUrlInput, MorphChevron, SegTabs, SwitchToggle, TenantScopeSelect, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { DOC_BAR_H, DOC_BAR_TOP, DOC_PANEL_STICKY, RichTextEditor } from '@/components/editor';
import { formatApiError, cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ParentPicker } from './ParentPicker';
import { TemplateStart } from './TemplateStart';

/** 리치 에디터는 비워도 `<p></p>` 를 남긴다 — 빈 문단뿐이면 빈 본문으로 본다. */
const EMPTY_RICH_RE = /^\s*(<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>\s*)*$/i;
const DRAFT_PREFIX = 'pep:doc-draft:';
const PANEL_KEY = 'pep:doc-props-open';

/** 폼 값 한 벌 — 변경 여부 비교와 임시 저장(localStorage)에 같은 모양을 쓴다. */
interface DocFields {
  title: string;
  content: string;
  docType: DocType | '';
  serviceKey: string;
  visibility: DocVisibility;
  showAuthor: boolean;
  priority: string;
  tags: string;
  status: string;
  author: string;
  confluenceUrl: string;
  tenantId: string | null;
  parentId: string;
}

interface Draft { savedAt: string; fields: DocFields }

const sameFields = (a: DocFields, b: DocFields) => JSON.stringify(a) === JSON.stringify(b);
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

function readDraft(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

interface GuideFormProps {
  initial?: WorkGuide | null;
  allGuides: WorkGuide[];
  defaultParentId?: string | null;
  /** 취소의 목적지(수정이면 열람 화면, 새 문서면 문서 관리). */
  backTo: string;
  onSaved: (savedId?: string) => void;
  /** 위 막대에서 저장 버튼과 떨어뜨려 둘 파괴 동작(수정 화면의 「삭제」). */
  dangerAction?: ReactNode;
}

/**
 * 문서 작성·수정 화면 본체(D-303) — 위 막대(뒤로·저장 상태·취소·저장)와 툴바·속성 패널이 화면 위에 붙고,
 * 가운데는 큰 제목과 본문만 둔다. 저장 전 변경은 이 브라우저에 임시 저장하고(다시 열면 복원), 저장하지 않고
 * 나가려 하면 확인을 받는다. Ctrl/⌘+S 로 저장.
 */
export function GuideForm({ initial, allGuides, defaultParentId, backTo, onSaved, dangerAction }: GuideFormProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const isEdit = Boolean(initial);
  const me = useAuthStore((st) => st.user);

  const base = useMemo<DocFields>(() => ({
    title: initial?.title ?? '',
    content: initial?.content ?? '',
    docType: initial?.docType ?? '',
    serviceKey: initial?.serviceKey ?? '',
    visibility: initial?.visibility ?? 'shared',
    showAuthor: initial?.showAuthor ?? true,
    priority: initial?.priority ?? 'medium',
    tags: initial?.tags ?? '',
    status: initial?.status ?? 'draft',
    author: initial ? (initial.author ?? '') : (me?.displayName || me?.username || ''),
    confluenceUrl: initial?.confluenceUrl ?? '',
    tenantId: initial?.tenantId ?? null,
    parentId: initial?.parentId ?? defaultParentId ?? '',
  }), [initial, defaultParentId, me]);

  const [v, setV] = useState<DocFields>(base);
  const set = <K extends keyof DocFields>(k: K, val: DocFields[K]) => setV((p) => ({ ...p, [k]: val }));

  const draftKey = DRAFT_PREFIX + (initial?.id ?? 'new');
  const [pendingDraft, setPendingDraft] = useState<Draft | null>(() => {
    const d = readDraft(draftKey);
    return d && !sameFields(d.fields, base) ? d : null;
  });
  const [draftAt, setDraftAt] = useState<string | null>(null);
  const dirty = !sameFields(v, base);

  // 임시 저장 — 입력이 1초 멈추면 이 브라우저에 남긴다. 복원 여부를 묻는 동안에는 덮어쓰지 않는다.
  useEffect(() => {
    if (pendingDraft || !dirty) return;
    const t = window.setTimeout(() => {
      const savedAt = new Date().toISOString();
      try {
        localStorage.setItem(draftKey, JSON.stringify({ savedAt, fields: v } satisfies Draft));
        setDraftAt(savedAt);
      } catch {
        // 저장 공간이 꽉 차면 임시 저장만 건너뛴다 — 저장 버튼은 그대로 동작한다.
      }
    }, 1000);
    return () => window.clearTimeout(t);
  }, [v, dirty, draftKey, pendingDraft]);

  const clearDraft = useCallback(() => {
    localStorage.removeItem(draftKey);
    setDraftAt(null);
  }, [draftKey]);

  const restoreDraft = () => {
    if (!pendingDraft) return;
    setV(pendingDraft.fields);
    setPendingDraft(null);
  };
  const discardDraft = () => {
    setPendingDraft(null);
    clearDraft();
  };

  // 저장하지 않은 변경이 있으면 새로 고침·탭 닫기를 확인한다.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const requestLeave = (to: string) => {
    if (dirty) setLeaveTo(to);
    else navigate(to);
  };
  // 위 막대의 링크(뒤로)도 같은 확인을 거친다 — BrowserRouter 라 라우터 차단(useBlocker)을 쓸 수 없다.
  const onBarClickCapture = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest('a');
    if (!a || !dirty) return;
    e.preventDefault();
    setLeaveTo(a.getAttribute('href') ?? backTo);
  };

  // 공개 범위·작성자 표시는 소유자·admin 만(서버 403, D-288). 소유자 없는 옛 문서는 처음 정하는 사람이 소유자가 된다.
  const ownerOnlyLocked = isEdit && Boolean(initial?.createdBy) && me?.role !== 'admin' && initial?.createdBy !== me?.username;
  const ownerHint = ownerOnlyLocked ? `소유자(${initial?.createdBy})나 관리자만 바꿀 수 있습니다` : undefined;

  // 상위 문서로 고를 수 없는 것 — 수정 중인 문서와 그 하위(순환 방지).
  const parentExclude = useMemo(() => {
    const out = new Set<string>();
    if (initial) {
      const walk = (id: string) => {
        out.add(id);
        allGuides.filter((g) => g.parentId === id).forEach((k) => walk(k.id));
      };
      walk(initial.id);
    }
    return out;
  }, [allGuides, initial]);

  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const save = async () => {
    if (saving) return;
    if (!v.title.trim()) {
      toast.error('제목 없음', '제목을 입력해야 저장됩니다.');
      titleRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const body = EMPTY_RICH_RE.test(v.content) ? '' : v.content.trim();
      let savedId: string | undefined;
      if (isEdit && initial) {
        // 수정 모드에서 비운 필드는 null — undefined 면 JSON 에서 빠져 옛 값이 남는다(D-162).
        const patch: WorkGuideUpdate = {
          title: v.title.trim(),
          content: body || null,
          docType: v.docType || null,
          serviceKey: v.serviceKey || null,
          ...(ownerOnlyLocked ? {} : { visibility: v.visibility, showAuthor: v.showAuthor }),
          priority: v.priority,
          tags: v.tags.trim() || null,
          status: v.status,
          author: v.author.trim() || null,
          parentId: v.parentId || null,
          confluenceUrl: v.confluenceUrl.trim() || null,
          tenantId: v.tenantId,
        };
        await workGuidesApi.update(initial.id, patch);
        savedId = initial.id;
      } else {
        const payload: WorkGuideCreate = {
          title: v.title.trim(),
          content: body || undefined,
          docType: v.docType || null,
          serviceKey: v.serviceKey || null,
          visibility: v.visibility,
          showAuthor: v.showAuthor,
          priority: v.priority,
          tags: v.tags.trim() || undefined,
          status: v.status,
          author: v.author.trim() || undefined,
          parentId: v.parentId || null,
          confluenceUrl: v.confluenceUrl.trim() || undefined,
          tenantId: v.tenantId,
        };
        savedId = (await workGuidesApi.create(payload)).data?.id;
      }
      clearDraft();
      await qc.invalidateQueries({ queryKey: ['work-guides'] });
      onSaved(savedId);
    } catch (err) {
      // 403·테넌트 422 등 서버 사유를 그대로 보인다(D-159). 입력은 임시 저장본에 남아 있다.
      toast.error('저장 실패', formatApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) !== '0');
  const togglePanel = (open: boolean) => {
    setPanelOpen(open);
    localStorage.setItem(PANEL_KEY, open ? '1' : '0');
  };
  const [moreOpen, setMoreOpen] = useState(() => Boolean(initial?.tags || initial?.confluenceUrl || initial?.tenantId));

  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;
  const selCls = cn(fieldClass, 'h-8 w-full px-2.5 text-sm');
  const lblCls = 'mb-1 block text-xs font-semibold text-foreground';

  // 위 막대의 위치 경로 — 문서 관리 › 상위 문서들(열람 화면 링크). 상위를 바꾸면 바로 따라 바뀐다.
  const crumbs = useMemo(() => {
    const byId = new Map(allGuides.map((g) => [g.id, g]));
    const chain: { to: string; label: string }[] = [];
    const seen = new Set<string>();
    for (let p = byId.get(v.parentId); p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
      seen.add(p.id);
      chain.unshift({ to: `/documents/guide/${p.id}`, label: p.title });
    }
    return [{ to: '/documents', label: '문서 관리' }, ...chain];
  }, [allGuides, v.parentId]);

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div
        onClickCapture={onBarClickCapture}
        className={cn(DOC_BAR_TOP, DOC_BAR_H, 'z-20 -mx-8 flex items-center border-b border-border bg-background px-8')}
      >
        <PageHeader
          className="w-full flex-nowrap items-center"
          crumbs={crumbs}
          title={<span className="block max-w-sm truncate">{v.title.trim() || (isEdit ? '제목 없음' : '새 문서')}</span>}
          titleExtra={isEdit && <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-xs text-muted-foreground">수정 중</span>}
          actions={(
            <>
              {pendingDraft ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span title="저장하지 않은 입력이 이 브라우저에 남아 있다">임시 저장본 {hhmm(pendingDraft.savedAt)}</span>
                  <Button type="button" size="sm" variant="outline" onClick={restoreDraft}>복원</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={discardDraft}>버리기</Button>
                </span>
              ) : draftAt && (
                <span className="text-xs tabular-nums text-muted-foreground" title="이 브라우저에만 저장됨 — 「저장」해야 파트에 보인다">
                  임시 저장 {hhmm(draftAt)}
                </span>
              )}
              {dangerAction && <span className="mr-3 border-r border-border pr-3">{dangerAction}</span>}
              <Button type="button" variant="outline" onClick={() => requestLeave(backTo)}>취소</Button>
              <Button type="submit" disabled={saving} title="Ctrl+S">{saving ? '저장 중…' : '저장'}</Button>
            </>
          )}
        />
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        <div className="min-w-0 flex-1">
          <div className="mx-auto max-w-5xl pb-24 pt-8">
            <input
              ref={titleRef}
              id={f('title')}
              aria-label="제목"
              value={v.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder="제목"
              autoFocus={!isEdit}
              className="mb-3 w-full bg-transparent px-3 text-2xl font-semibold text-foreground outline-none placeholder:text-muted-foreground/60"
            />
            {!isEdit && EMPTY_RICH_RE.test(v.content) && (
              <TemplateStart onPick={(html, docType) => setV((p) => ({ ...p, content: html, docType: p.docType || docType || '' }))} />
            )}
            <RichTextEditor
              layout="page"
              value={v.content}
              onChange={(html) => set('content', html)}
              placeholder="입력하거나 / 로 삽입"
              minHeight="60vh"
            />
          </div>
        </div>

        {!panelOpen && (
          // 접힌 속성 — 오른쪽 끝 좁은 띠. 띠 전체가 펼치기 버튼이다(D-276 가장자리 대상).
          <button
            type="button"
            onClick={() => togglePanel(true)}
            title="속성 펼치기"
            aria-label="속성 펼치기"
            aria-expanded={false}
            className={cn(
              'flex shrink-0 items-center gap-2 border-border py-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-row-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
              'lg:w-10 lg:flex-col lg:self-stretch lg:border-l lg:pt-5',
              DOC_PANEL_STICKY,
            )}
          >
            <PanelRightOpen className="h-4 w-4" />
            <span className="lg:[writing-mode:vertical-rl]">속성</span>
          </button>
        )}
        {panelOpen && (
          <aside
            aria-label="속성"
            className={cn(
              'shrink-0 space-y-3 border-border pb-6 pt-4 lg:w-60 lg:self-start lg:overflow-y-auto lg:border-l lg:pl-4',
              DOC_PANEL_STICKY,
            )}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">속성</span>
              <Button type="button" size="icon" variant="ghost" onClick={() => togglePanel(false)} title="속성 접기" aria-label="속성 접기" aria-expanded>
                <PanelRightClose />
              </Button>
            </div>

            <div>
              <label htmlFor={f('parent')} className={lblCls}>상위</label>
              <ParentPicker id={f('parent')} guides={allGuides} exclude={parentExclude} value={v.parentId} onChange={(id) => set('parentId', id)} />
            </div>
            <div>
              <label htmlFor={f('docType')} className={lblCls}>유형</label>
              <select id={f('docType')} value={v.docType} onChange={(e) => set('docType', e.target.value as DocType | '')} className={selCls}>
                <option value="">선택</option>
                {DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPE_LABEL[t]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={f('service')} className={lblCls}>서비스</label>
              <select id={f('service')} value={v.serviceKey} onChange={(e) => set('serviceKey', e.target.value)} className={selCls}>
                <option value="">선택</option>
                {DOC_SERVICES.map((sv) => <option key={sv.key} value={sv.key}>{sv.label}</option>)}
              </select>
            </div>
            <div>
              <span id={f('status')} className={lblCls}>상태</span>
              <SegTabs fill labelledBy={f('status')} value={v.status} onChange={(x) => set('status', x)}
                options={[['draft', '초안'], ['active', '활성'], ['archived', '보관']] as const} />
            </div>
            <div title={ownerHint}>
              <span id={f('vis')} className={lblCls} title="파트: 파트원 모두 · 나만: 나와 관리자">공개</span>
              <SegTabs fill labelledBy={f('vis')} value={v.visibility} disabled={ownerOnlyLocked}
                onChange={(x) => set('visibility', x)}
                options={[
                  ['shared', <span key="s" className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />파트</span>],
                  ['private', <span key="p" className="inline-flex items-center gap-1"><Lock className="h-3.5 w-3.5" />나만</span>],
                ] as const} />
            </div>
            <div>
              <label htmlFor={f('author')} className={lblCls}>작성자</label>
              <div className="flex items-center gap-3">
                <input id={f('author')} value={v.author} onChange={(e) => set('author', e.target.value)}
                  placeholder="이름 또는 팀" className={cn(selCls, 'min-w-0 flex-1')} />
                <SwitchToggle label="표시" checked={v.showAuthor} onChange={(x) => set('showAuthor', x)}
                  disabled={ownerOnlyLocked} hint={ownerHint} title="끄면 다른 사람에게 작성자를 숨긴다" />
              </div>
            </div>

            <button type="button" onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen}
              className="flex h-8 w-full items-center gap-1 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary">
              <MorphChevron kind="chevron" on={moreOpen} className="h-3.5 w-3.5" /> 더보기
            </button>
            {moreOpen && (
              <div className="space-y-3 border-t border-border pt-3">
                <div>
                  <span id={f('priority')} className={lblCls}>우선순위</span>
                  <SegTabs fill labelledBy={f('priority')} value={v.priority} onChange={(x) => set('priority', x)}
                    options={[['high', '높음'], ['medium', '보통'], ['low', '낮음']] as const} />
                </div>
                <div>
                  <label htmlFor={f('tags')} className={lblCls}>태그</label>
                  <input id={f('tags')} value={v.tags} onChange={(e) => set('tags', e.target.value)}
                    placeholder="k8s, nginx" title="쉼표로 구분" className={selCls} />
                </div>
                <ConfluenceUrlInput id={f('confluence')} label="Confluence" showHint={false}
                  value={v.confluenceUrl} onChange={(x) => set('confluenceUrl', x)} />
                <TenantScopeSelect value={v.tenantId} onChange={(x) => set('tenantId', x)}
                  labelClassName={lblCls} selectClassName={selCls} />
              </div>
            )}
          </aside>
        )}
      </div>

      <ConfirmDialog
        open={leaveTo !== null}
        danger
        title="저장하지 않고 나가기"
        confirmLabel="나가기"
        description="저장하지 않은 변경을 버립니다."
        onConfirm={() => { const to = leaveTo ?? backTo; clearDraft(); setLeaveTo(null); navigate(to); }}
        onCancel={() => setLeaveTo(null)}
      />
    </form>
  );
}
