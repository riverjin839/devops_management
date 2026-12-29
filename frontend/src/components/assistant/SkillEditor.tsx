import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Download, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { ConfirmDialog, EmptyState, InfoHint, PageHeader, PageShell, SwitchToggle, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { assistantApi } from '@/services/api';
import {
  useAssistantProjects, useAssistantSkill, useAssistantSkills, useAssistantSkillVersions, useAssistantTools,
  useDeleteAssistantSkill, useSaveAssistantSkill,
} from '@/hooks/useAssistant';
import type { AssistantSkillInput, AssistantSkillScope } from '@/types';
import { cn } from '@/lib/utils';
import {
  ASSISTANT_BASE, BTN, BTN_PRIMARY, EFFORT_HINT, REF_KINDS, REF_KIND_LABEL, SCOPE_HINT, SCOPE_LABEL, SHEET_TD, SHEET_TH, VARS,
  emptySkill, errorText, renderSkillMd, toInput, validateSkill, writeVerbs,
} from './shared';
import { fieldClass } from '@/components/ui/input';

const FIELD = cn(fieldClass, 'h-8 w-full px-2.5');
const AREA = 'w-full rounded-xl border border-border bg-background px-2 py-1.5 font-mono text-xs text-foreground disabled:opacity-60';
const LABEL = 'mb-1 flex items-center gap-1 text-xs text-muted-foreground';

const HINT = {
  label: '목록·대화에 보이는 이름 (60자)',
  slug: '대화에서 /호출 로 부릅니다 — 영문 소문자·숫자·- 3~32자, 보이는 범위 안에서 겹치면 안 됩니다',
  description: '언제 쓰는 기능인지 — 모델이 이 문장을 보고 기능을 고릅니다 (10~200자)',
  scope: '누가 볼 수 있나 — 전체는 관리자, 프로젝트는 operator 이상만 저장',
  body: '모델이 따르는 절차. {{cluster}} 같은 변수는 대화 범위로 채워집니다. 쓰기 동사(apply·delete·scale…)는 저장되지 않습니다 — 조치는 제안만',
  tools: '이 기능이 부를 수 있는 도구. 전부 읽기 전용',
  template: '답의 머리글 틀 (선택)',
  refs: '답할 때 먼저 볼 문서 (선택)',
  examples: '한 줄에 하나 — 새 대화 첫 화면과 AI 초안 평가에 씁니다',
  md: '모델이 받는 SKILL.md — 내보내기와 같은 형식',
};

/** 기능 편집기 — 새 기능(`/assistant/skills/new`, 가져오기 초안은 location.state.draft)과 편집(`/:skillId`). */
export function SkillEditor() {
  const { skillId } = useParams();
  const isNew = !skillId || skillId === 'new';
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: skill, isError } = useAssistantSkill(isNew ? null : skillId!);
  const { data: list } = useAssistantSkills();
  const { data: tools = [] } = useAssistantTools();
  const { data: projects = [] } = useAssistantProjects();
  const { data: versions = [] } = useAssistantSkillVersions(isNew ? null : skillId!);
  const save = useSaveAssistantSkill();
  const del = useDeleteAssistantSkill();

  const [form, setForm] = useState<AssistantSkillInput>(() => {
    const draft = (location.state as { draft?: Partial<AssistantSkillInput> } | null)?.draft;
    return draft ? { ...emptySkill(), ...draft } : emptySkill();
  });
  const [baseVersion, setBaseVersion] = useState<number | undefined>();
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (skill) {
      setForm(toInput(skill));
      setBaseVersion(skill.version);
    }
  }, [skill]);

  const meta = list?.meta;
  const toolNames = tools.map((t) => t.name);
  const errors = useMemo(() => validateSkill(form, meta?.categories ?? [], toolNames), [form, meta, toolNames]);
  const verbs = writeVerbs(form.body);
  const md = renderSkillMd(form);
  const canEdit = isNew || !!skill?.canEdit;
  const set = <K extends keyof AssistantSkillInput>(k: K, v: AssistantSkillInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const insertVar = (v: string) => {
    const el = bodyRef.current;
    const token = `{{${v}}}`;
    if (!el) return set('body', form.body + token);
    const { selectionStart: a, selectionEnd: b } = el;
    const next = form.body.slice(0, a) + token + form.body.slice(b);
    set('body', next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  };

  const onSave = () => {
    setTried(true);
    setServerError(null);
    if (errors.length) return;
    save.mutate({ id: isNew ? null : skillId!, data: form, baseVersion }, {
      onSuccess: (sk) => {
        toast.success('저장됨', `${sk.label} v${sk.version}`);
        setTried(false);
        if (isNew) navigate(`${ASSISTANT_BASE}/skills/${sk.id}`, { replace: true });
      },
      onError: (e) => setServerError(errorText(e)),
    });
  };

  const onExport = async () => {
    if (isNew) return;
    try {
      const { data } = await assistantApi.exportSkill(skillId!);
      const url = URL.createObjectURL(new Blob([data], { type: 'text/markdown' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${form.slug || 'skill'}.SKILL.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error('내보내기 실패', errorText(e));
    }
  };

  if (!isNew && isError) {
    return (
      <PageShell density="hub">
        <EmptyState title="기능을 찾을 수 없음" action={{ label: '기능 센터', onClick: () => navigate(`${ASSISTANT_BASE}/skills`) }} />
      </PageShell>
    );
  }

  const saveHint = !canEdit ? (skill?.editHint ?? '') : undefined;

  return (
    <PageShell density="hub" className="space-y-4">
      <PageHeader
        back={{ to: `${ASSISTANT_BASE}/skills`, label: '기능 센터' }}
        title={isNew ? '새 기능' : (skill?.label ?? '기능')}
        titleExtra={!isNew && skill ? <span className="text-xs text-muted-foreground">v{skill.version}</span> : undefined}
        actions={(
          <>
            <button type="button" className={BTN} onClick={() => setDraftOpen(true)} disabled={!canEdit} title={saveHint ?? '한 문장으로 초안 채우기'}>
              <Sparkles className="h-4 w-4" />AI 초안
            </button>
            {!isNew && (
              <button type="button" className={BTN} onClick={onExport} title="SKILL.md 내보내기">
                <Download className="h-4 w-4" />내보내기
              </button>
            )}
            {!isNew && (
              <button type="button" className={BTN} onClick={() => setConfirmDelete(true)} disabled={!canEdit} title={saveHint ?? '삭제'}>
                <Trash2 className="h-4 w-4" />삭제
              </button>
            )}
            <button type="button" className={BTN_PRIMARY} onClick={onSave} disabled={!canEdit || save.isPending} title={saveHint ?? '저장'} aria-busy={save.isPending}>
              <BusyLabel busy={save.isPending}>저장</BusyLabel>
            </button>
          </>
        )}
      />

      {(tried && errors.length > 0) || serverError ? (
        <div role="alert" className="rounded-xl border border-status-critical/40 px-3 py-2 text-sm text-status-critical">
          {serverError ?? errors.join(' · ')}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-4">
          <MacCard title="기본">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label htmlFor="sk-label" className={LABEL}>이름<InfoHint text={HINT.label} label="이름" /></label>
                <input id="sk-label" className={FIELD} value={form.label} maxLength={60} onChange={(e) => set('label', e.target.value)} />
              </div>
              <div>
                <label htmlFor="sk-slug" className={LABEL}>호출<InfoHint text={HINT.slug} label="호출" /></label>
                <div className="flex items-center gap-1">
                  <span className="text-sm text-muted-foreground">/</span>
                  <input id="sk-slug" className={cn(FIELD, 'font-mono')} value={form.slug} maxLength={32}
                    onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} />
                </div>
              </div>
              <div className="md:col-span-2">
                <label htmlFor="sk-desc" className={LABEL}>설명<InfoHint text={HINT.description} label="설명" /></label>
                <input id="sk-desc" className={FIELD} value={form.description} maxLength={200} onChange={(e) => set('description', e.target.value)} />
              </div>
              <div>
                <label htmlFor="sk-cat" className={LABEL}>분류</label>
                <select id="sk-cat" className={FIELD} value={form.category} onChange={(e) => set('category', e.target.value)}>
                  {(meta?.categories ?? [form.category]).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <span className={LABEL}>effort<InfoHint text={EFFORT_HINT} label="effort" /></span>
                <div role="radiogroup" aria-label="effort" className="flex gap-1">
                  {(['low', 'medium', 'high'] as const).map((e) => (
                    <button key={e} type="button" role="radio" aria-checked={form.effort === e} onClick={() => set('effort', e)}
                      className={cn('h-8 flex-1 rounded-xl border text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        form.effort === e ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-secondary')}>
                      {e}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className={LABEL}>범위<InfoHint text={HINT.scope} label="범위" /></span>
                <div role="radiogroup" aria-label="범위" className="flex gap-1">
                  {(['me', 'project', 'all'] as AssistantSkillScope[]).map((s) => {
                    const blocked = (s === 'all' && !meta?.canSaveAll) || (s === 'project' && !meta?.canSaveProject);
                    return (
                      <button key={s} type="button" role="radio" aria-checked={form.scope === s} disabled={blocked}
                        title={blocked ? SCOPE_HINT[s] : SCOPE_HINT[s]} onClick={() => set('scope', s)}
                        className={cn('h-8 flex-1 rounded-xl border text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
                          form.scope === s ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-secondary')}>
                        {SCOPE_LABEL[s]}
                      </button>
                    );
                  })}
                </div>
              </div>
              {form.scope === 'project' ? (
                <div>
                  <label htmlFor="sk-proj" className={LABEL}>프로젝트</label>
                  <select id="sk-proj" className={FIELD} value={form.projectId ?? ''} onChange={(e) => set('projectId', e.target.value || null)}>
                    <option value="">선택</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              ) : <div />}
              <div className="flex flex-wrap items-center gap-4 md:col-span-2">
                <SwitchToggle checked={form.enabled} label="켜짐" onChange={(v) => set('enabled', v)} />
                <SwitchToggle checked={form.pinned} label="새 대화에 고정" onChange={(v) => set('pinned', v)} />
              </div>
            </div>
          </MacCard>

          <MacCard
            title="지침"
            titleExtra={<InfoHint text={HINT.body} label="지침" />}
            actions={(
              <div className="flex items-center gap-1">
                <span className="text-xs text-muted-foreground">변수</span>
                {VARS.map((v) => (
                  <button key={v} type="button" onClick={() => insertVar(v)} title={`{{${v}}} 넣기`}
                    className="h-6 rounded border border-border px-1.5 font-mono text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    {v}
                  </button>
                ))}
              </div>
            )}
          >
            <textarea ref={bodyRef} aria-label="지침" rows={12} className={AREA} value={form.body} maxLength={8000}
              onChange={(e) => set('body', e.target.value)} />
            <div className="mt-1 flex justify-between text-xs text-muted-foreground">
              <span className={verbs.length ? 'text-status-critical' : ''}>{verbs.length ? `쓰기 동사: ${verbs.join(', ')}` : ''}</span>
              <span className="tabular-nums">{form.body.length.toLocaleString()} / 8,000</span>
            </div>
          </MacCard>

          <MacCard title="도구" titleExtra={<InfoHint text={HINT.tools} label="도구" />} bodyPadding="p-0"
            actions={<span className="text-xs tabular-nums text-muted-foreground">{form.tools.length} 선택</span>}>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={cn(SHEET_TH, 'w-8')}><span className="sr-only">선택</span></th>
                    <th className={SHEET_TH}>도구</th>
                    <th className={SHEET_TH}>그룹</th>
                    <th className={SHEET_TH}>접근</th>
                    <th className={SHEET_TH}>대상</th>
                  </tr>
                </thead>
                <tbody>
                  {tools.map((t) => {
                    const on = form.tools.includes(t.name);
                    return (
                      <tr key={t.name} className="hover:bg-row-hover">
                        <td className={SHEET_TD}>
                          <input type="checkbox" checked={on} aria-label={t.name}
                            onChange={() => set('tools', on ? form.tools.filter((x) => x !== t.name) : [...form.tools, t.name])} />
                        </td>
                        <td className={cn(SHEET_TD, 'font-mono text-xs')} title={t.description}>{t.name}</td>
                        <td className={cn(SHEET_TD, 'text-muted-foreground')}>{t.group}</td>
                        <td className={cn(SHEET_TD, 'text-muted-foreground')}>읽기</td>
                        <td className={cn(SHEET_TD, 'text-muted-foreground')}>{t.target}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </MacCard>

          <MacCard title="출력 틀" titleExtra={<InfoHint text={HINT.template} label="출력 틀" />}>
            <textarea aria-label="출력 틀" rows={4} className={AREA} value={form.outputTemplate} maxLength={2000}
              onChange={(e) => set('outputTemplate', e.target.value)} />
          </MacCard>

          <MacCard title="참고 자료" titleExtra={<InfoHint text={HINT.refs} label="참고 자료" />} bodyPadding="p-0"
            actions={(
              <button type="button" className={BTN} disabled={form.refs.length >= 20}
                onClick={() => set('refs', [...form.refs, { kind: 'wiki_page', title: '', ref: '' }])}>
                <Plus className="h-4 w-4" />추가
              </button>
            )}>
            {form.refs.length === 0 ? (
              <EmptyState compact title="없음" />
            ) : (
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={SHEET_TH}>종류</th>
                    <th className={SHEET_TH}>자료</th>
                    <th className={SHEET_TH}>주소</th>
                    <th className={SHEET_TH}><span className="sr-only">삭제</span></th>
                  </tr>
                </thead>
                <tbody>
                  {form.refs.map((r, i) => {
                    const patch = (p: Partial<typeof r>) => set('refs', form.refs.map((x, j) => (j === i ? { ...x, ...p } : x)));
                    return (
                      <tr key={i}>
                        <td className={cn(SHEET_TD, 'w-36')}>
                          <select aria-label="종류" className={FIELD} value={r.kind} onChange={(e) => patch({ kind: e.target.value })}>
                            {REF_KINDS.map((k) => <option key={k} value={k}>{REF_KIND_LABEL[k]}</option>)}
                          </select>
                        </td>
                        <td className={SHEET_TD}>
                          <input aria-label="자료 제목" className={FIELD} value={r.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} />
                        </td>
                        <td className={SHEET_TD}>
                          <input aria-label="자료 주소" className={FIELD} value={r.ref ?? ''} maxLength={500} onChange={(e) => patch({ ref: e.target.value })} />
                        </td>
                        <td className={cn(SHEET_TD, 'w-10')}>
                          <button type="button" title="삭제" aria-label={`${r.title || '자료'} 삭제`}
                            onClick={() => set('refs', form.refs.filter((_, j) => j !== i))}
                            className="flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </MacCard>

          <MacCard title="예시 질문" titleExtra={<InfoHint text={HINT.examples} label="예시 질문" />}>
            <textarea aria-label="예시 질문" rows={3} className={AREA} value={form.examples} maxLength={2000}
              onChange={(e) => set('examples', e.target.value)} />
          </MacCard>
        </div>

        <div className="space-y-4">
          <MacCard title="SKILL.md" titleExtra={<InfoHint text={HINT.md} label="SKILL.md" />}>
            <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-foreground">{md}</pre>
          </MacCard>
          {!isNew && (
            <MacCard title="버전" bodyPadding="p-0">
              {versions.length === 0 ? (
                <EmptyState compact title="없음" />
              ) : (
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <th className={SHEET_TH}>버전</th>
                      <th className={SHEET_TH}>저장</th>
                      <th className={SHEET_TH}>누가</th>
                      <th className={SHEET_TH}><span className="sr-only">되돌리기</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {versions.map((v) => (
                      <tr key={v.version} className="hover:bg-row-hover">
                        <td className={cn(SHEET_TD, 'tabular-nums')}>v{v.version}</td>
                        <td className={cn(SHEET_TD, 'text-muted-foreground')}>{v.savedAt ? new Date(v.savedAt).toLocaleString('ko-KR') : ''}</td>
                        <td className={cn(SHEET_TD, 'text-muted-foreground')}>{v.savedBy}</td>
                        <td className={cn(SHEET_TD, 'text-right')}>
                          {v.version !== skill?.version && (
                            <button type="button" className={BTN} disabled={!canEdit}
                              title="이 버전 내용으로 편집기를 채웁니다 — 저장하면 새 버전"
                              onClick={() => setForm(toInput({ ...emptySkill(), ...v.snapshot }))}>
                              되돌리기
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </MacCard>
          )}
        </div>
      </div>

      {draftOpen && (
        <DraftDialog
          onClose={() => setDraftOpen(false)}
          onDraft={(d) => {
            setForm((f) => ({ ...f, ...d, scope: f.scope, projectId: f.projectId, enabled: f.enabled, pinned: f.pinned }));
            setDraftOpen(false);
          }}
        />
      )}

      <ConfirmDialog
        open={confirmDelete}
        danger
        title="기능 삭제"
        description={`${form.label} (/${form.slug})`}
        confirmLabel="삭제"
        busy={del.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => del.mutate(skillId!, {
          onSuccess: () => navigate(`${ASSISTANT_BASE}/skills`),
          onError: (e) => { setConfirmDelete(false); toast.error('삭제 실패', errorText(e)); },
        })}
      />
    </PageShell>
  );
}

function DraftDialog({ onClose, onDraft }: { onClose: () => void; onDraft: (d: Partial<AssistantSkillInput>) => void }) {
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await assistantApi.draftSkill(prompt.trim());
      if (data.status === 'ok' && data.draft) onDraft(data.draft);
      else setError(data.error ? `초안 실패: ${data.error}` : 'AI 서버가 응답하지 않습니다');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>AI 초안</DialogTitle>
        </DialogHeader>
        <textarea aria-label="기능 설명" rows={4} autoFocus className={AREA} value={prompt} maxLength={500}
          placeholder="예: GPU 노드 XID 오류가 나면 드라이버·DCGM 지표·최근 변경을 대조해서 원인 정리"
          onChange={(e) => setPrompt(e.target.value)} />
        {error && <div role="alert" className="text-sm text-status-critical">{error}</div>}
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose} disabled={busy}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={run} disabled={busy || prompt.trim().length < 5}>
            {busy ? '작성 중' : '채우기'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
