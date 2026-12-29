import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MessageSquarePlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { ConfirmDialog, EmptyState, InfoHint, PageHeader, PageShell, SwitchToggle, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useClusters } from '@/hooks/useCluster';
import {
  useAssistantConversations, useAssistantProjects, useAssistantSkills, useDeleteAssistantProject, useSaveAssistantProject,
} from '@/hooks/useAssistant';
import type { AssistantProject, AssistantProjectInput } from '@/types';
import { cn, formatNumber } from '@/lib/utils';
import { ASSISTANT_BASE, BTN, BTN_PRIMARY, REF_KINDS, REF_KIND_LABEL, SHEET_TD, SHEET_TH, errorText, shortTime } from './shared';
import { fieldClass } from '@/components/ui/input';

const FIELD = cn(fieldClass, 'h-8 w-full px-2.5');
const AREA = 'w-full rounded-xl border border-border bg-background px-2 py-1.5 text-sm text-foreground';
const LABEL = 'mb-1 flex items-center gap-1 text-xs text-muted-foreground';
const PROJECTS_HINT = '프로젝트 = 지침 + 지식 + 기본 범위. 프로젝트에서 시작한 대화는 이 지침과 지식을 먼저 봅니다.';

function scopeText(p: AssistantProject): string {
  return [p.clusterName, p.namespace].filter(Boolean).join(' / ') || '전체';
}

/** 프로젝트 목록(`/assistant/projects`) 또는 상세(`/:projectId`). */
export function ProjectsView() {
  const { projectId } = useParams();
  return projectId ? <ProjectDetail id={projectId} /> : <ProjectList />;
}

function ProjectList() {
  const { data: projects = [], isLoading } = useAssistantProjects();
  const [editing, setEditing] = useState<AssistantProject | 'new' | null>(null);

  return (
    <PageShell density="hub" className="space-y-4">
      <PageHeader
        title="프로젝트"
        titleExtra={<InfoHint text={PROJECTS_HINT} label="프로젝트" />}
        actions={<button type="button" className={BTN_PRIMARY} onClick={() => setEditing('new')}><Plus className="h-4 w-4" />추가</button>}
      />
      <MacCard bodyPadding="p-0">
        {!isLoading && projects.length === 0 ? (
          <EmptyState compact title="프로젝트 없음" action={{ label: '추가', onClick: () => setEditing('new') }} />
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={SHEET_TH}>프로젝트</th>
                <th className={SHEET_TH}>범위</th>
                <th className={SHEET_TH}>기본 기능</th>
                <th className={cn(SHEET_TH, 'text-right')}>지식</th>
                <th className={cn(SHEET_TH, 'text-right')}>대화</th>
                <th className={SHEET_TH}>공유</th>
                <th className={SHEET_TH}>최근</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} className="hover:bg-row-hover">
                  <td className={SHEET_TD}>
                    <Link to={`${ASSISTANT_BASE}/projects/${p.id}`} className="text-primary hover:underline" title={p.instructions.slice(0, 200)}>{p.name}</Link>
                  </td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{scopeText(p)}</td>
                  <td className={cn(SHEET_TD, 'font-mono text-xs text-muted-foreground')}>{p.defaultSkill ? `/${p.defaultSkill}` : ''}</td>
                  <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(p.sources.length)}</td>
                  <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(p.conversations)}</td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')} title={p.owner ?? ''}>{p.shared ? '공유' : '나'}</td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{shortTime(p.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </MacCard>
      {editing && <ProjectDialog project={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </PageShell>
  );
}

function ProjectDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { data: projects = [], isLoading } = useAssistantProjects();
  const { data: convs = [] } = useAssistantConversations(id);
  const del = useDeleteAssistantProject();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const p = projects.find((x) => x.id === id);

  if (!p) {
    return (
      <PageShell density="hub">
        {!isLoading && <EmptyState title="프로젝트를 찾을 수 없음" action={{ label: '프로젝트', onClick: () => navigate(`${ASSISTANT_BASE}/projects`) }} />}
      </PageShell>
    );
  }
  const hint = p.canEdit ? undefined : (p.editHint ?? '');

  return (
    <PageShell density="hub" className="space-y-4">
      <PageHeader
        back={{ to: `${ASSISTANT_BASE}/projects`, label: '프로젝트' }}
        title={p.name}
        titleExtra={<span className="text-xs text-muted-foreground">{scopeText(p)}</span>}
        actions={(
          <>
            <button type="button" className={BTN} onClick={() => setEditing(true)} disabled={!p.canEdit} title={hint ?? '편집'}>
              <Pencil className="h-4 w-4" />편집
            </button>
            <button type="button" className={BTN} onClick={() => setDeleting(true)} disabled={!p.canEdit} title={hint ?? '삭제'}>
              <Trash2 className="h-4 w-4" />삭제
            </button>
            <Link to={`${ASSISTANT_BASE}?project=${p.id}`} className={BTN_PRIMARY}>
              <MessageSquarePlus className="h-4 w-4" />새 대화
            </Link>
          </>
        )}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <MacCard title="지침">
          {p.instructions
            ? <p className="whitespace-pre-wrap text-sm text-foreground">{p.instructions}</p>
            : <EmptyState compact title="없음" />}
        </MacCard>
        <MacCard title="설정" bodyPadding="p-0">
          <table className="w-full border-collapse text-sm">
            <tbody>
              {([
                ['기본 범위', scopeText(p)],
                ['기본 기능', p.defaultSkill ? `/${p.defaultSkill}` : '없음'],
                ['공유', p.shared ? '공유' : '나만'],
                ['소유', p.owner ?? ''],
                ['대화', String(p.conversations)],
              ] as const).map(([k, v]) => (
                <tr key={k}>
                  <th scope="row" className={cn(SHEET_TD, 'w-28 text-left text-xs font-normal text-muted-foreground')}>{k}</th>
                  <td className={SHEET_TD}>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </MacCard>
      </div>

      <MacCard title="지식" bodyPadding="p-0"
        titleExtra={<InfoHint text="대화가 먼저 찾아보는 문서 — 위키·업무·운영 노트" label="지식" />}>
        {p.sources.length === 0 ? (
          <EmptyState compact title="없음" />
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={SHEET_TH}>원천</th>
                <th className={SHEET_TH}>종류</th>
                <th className={SHEET_TH}>주소</th>
              </tr>
            </thead>
            <tbody>
              {p.sources.map((s, i) => (
                <tr key={i} className="hover:bg-row-hover">
                  <td className={SHEET_TD}>{s.title}</td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{REF_KIND_LABEL[s.kind] ?? s.kind}</td>
                  <td className={cn(SHEET_TD, 'truncate text-muted-foreground')}>{s.ref}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </MacCard>

      <MacCard title="대화" bodyPadding="p-0">
        {convs.length === 0 ? (
          <EmptyState compact title="없음" />
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={SHEET_TH}>제목</th>
                <th className={SHEET_TH}>최근</th>
              </tr>
            </thead>
            <tbody>
              {convs.map((c) => (
                <tr key={c.id} className="hover:bg-row-hover">
                  <td className={SHEET_TD}>
                    <Link to={`${ASSISTANT_BASE}/c/${c.id}`} className="text-primary hover:underline">{c.title || '제목 없음'}</Link>
                  </td>
                  <td className={cn(SHEET_TD, 'w-32 text-muted-foreground')}>{shortTime(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </MacCard>

      {editing && <ProjectDialog project={p} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={deleting}
        danger
        title="프로젝트 삭제"
        description={`${p.name} — 대화는 남고 프로젝트 범위 기능은 함께 지워집니다`}
        confirmLabel="삭제"
        busy={del.isPending}
        onCancel={() => setDeleting(false)}
        onConfirm={() => del.mutate(p.id, {
          onSuccess: () => navigate(`${ASSISTANT_BASE}/projects`),
          onError: (e) => { setDeleting(false); toast.error('삭제 실패', errorText(e)); },
        })}
      />
    </PageShell>
  );
}

function ProjectDialog({ project, onClose }: { project: AssistantProject | null; onClose: () => void }) {
  const navigate = useNavigate();
  const save = useSaveAssistantProject();
  const { data: clusters = [] } = useClusters();
  const { data: skills } = useAssistantSkills();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<AssistantProjectInput>(() => ({
    name: project?.name ?? '',
    instructions: project?.instructions ?? '',
    clusterId: project?.clusterId ?? null,
    namespace: project?.namespace ?? null,
    defaultSkill: project?.defaultSkill ?? null,
    sources: (project?.sources ?? []).map((s) => ({ ...s })),
    shared: project?.shared ?? false,
  }));
  const set = <K extends keyof AssistantProjectInput>(k: K, v: AssistantProjectInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = () => {
    if (!form.name.trim()) { setError('이름 없음'); return; }
    setError(null);
    const data = { ...form, name: form.name.trim(), sources: form.sources.filter((s) => s.title.trim()) };
    save.mutate({ id: project?.id ?? null, data }, {
      onSuccess: (p) => { onClose(); if (!project) navigate(`${ASSISTANT_BASE}/projects/${p.id}`); },
      onError: (e) => setError(errorText(e)),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{project ? '프로젝트 편집' : '새 프로젝트'}</DialogTitle>
        </DialogHeader>
        <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
          <div>
            <label htmlFor="pj-name" className={LABEL}>이름</label>
            <input id="pj-name" className={FIELD} value={form.name} maxLength={80} autoFocus onChange={(e) => set('name', e.target.value)} />
          </div>
          <div>
            <label htmlFor="pj-ins" className={LABEL}>지침<InfoHint text="이 프로젝트 대화마다 모델이 먼저 읽는 지침 — 서비스 설명·답 형식·먼저 볼 문서" label="지침" /></label>
            <textarea id="pj-ins" rows={5} className={AREA} value={form.instructions} maxLength={8000} onChange={(e) => set('instructions', e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label htmlFor="pj-cl" className={LABEL}>클러스터</label>
              <select id="pj-cl" className={FIELD} value={form.clusterId ?? ''} onChange={(e) => set('clusterId', e.target.value || null)}>
                <option value="">전체</option>
                {clusters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pj-ns" className={LABEL}>네임스페이스</label>
              <input id="pj-ns" className={FIELD} value={form.namespace ?? ''} maxLength={128} onChange={(e) => set('namespace', e.target.value || null)} />
            </div>
            <div>
              <label htmlFor="pj-sk" className={LABEL}>기본 기능</label>
              <select id="pj-sk" className={FIELD} value={form.defaultSkill ?? ''} onChange={(e) => set('defaultSkill', e.target.value || null)}>
                <option value="">없음</option>
                {(skills?.data ?? []).filter((s) => s.enabled).map((s) => <option key={s.id} value={s.slug}>{s.label}</option>)}
              </select>
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className={LABEL}>지식</span>
              <button type="button" className={BTN} disabled={form.sources.length >= 20}
                onClick={() => set('sources', [...form.sources, { kind: 'wiki_page', title: '', ref: '' }])}>
                <Plus className="h-4 w-4" />추가
              </button>
            </div>
            {form.sources.map((s, i) => {
              const patch = (p: Partial<typeof s>) => set('sources', form.sources.map((x, j) => (j === i ? { ...x, ...p } : x)));
              return (
                <div key={i} className="mb-1 flex gap-1">
                  <select aria-label="종류" className={cn(FIELD, 'w-32')} value={s.kind} onChange={(e) => patch({ kind: e.target.value })}>
                    {REF_KINDS.map((k) => <option key={k} value={k}>{REF_KIND_LABEL[k]}</option>)}
                  </select>
                  <input aria-label="원천 제목" placeholder="제목" className={FIELD} value={s.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} />
                  <input aria-label="원천 주소" placeholder="주소" className={FIELD} value={s.ref ?? ''} maxLength={500} onChange={(e) => patch({ ref: e.target.value })} />
                  <button type="button" title="삭제" aria-label={`${s.title || '원천'} 삭제`}
                    onClick={() => set('sources', form.sources.filter((_, j) => j !== i))}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
          <SwitchToggle checked={form.shared} label="테넌트 공유" onChange={(v) => set('shared', v)} />
          {error && <div role="alert" className="text-sm text-status-critical">{error}</div>}
        </div>
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose} disabled={save.isPending}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={save.isPending} aria-busy={save.isPending}><BusyLabel busy={save.isPending}>저장</BusyLabel></button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
