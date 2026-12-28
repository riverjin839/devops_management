import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Pin, PinOff, Plus, ThumbsDown, ThumbsUp, Upload } from 'lucide-react';
import { EmptyState, InfoHint, PageHeader, PageShell, SegTabs, SwitchToggle, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { assistantApi } from '@/services/api';
import {
  useAssistantSkills, useAssistantTools, useCopyAssistantSkill, useToggleAssistantSkill,
} from '@/hooks/useAssistant';
import { cn, formatNumber } from '@/lib/utils';
import { ASSISTANT_BASE, BTN, BTN_PRIMARY, EFFORT_HINT, FEEDBACK_REASON_LABEL, SCOPE_HINT, SCOPE_LABEL, SHEET_TD, SHEET_TH, errorText } from './shared';
import { SkillFeedbackList } from './SkillFeedbackList';

type Tab = 'skills' | 'tools';

const TOOLS_HINT = '어시스턴트가 부를 수 있는 도구 — 전부 읽기 전용입니다. 기능은 이 중 고른 도구만 씁니다.';
const SKILLS_HINT = '기능 = 지침 + 도구 + 출력 틀. 대화에서 /호출 로 부르거나 고정하면 새 대화 첫 화면에 보입니다. 내보내기는 SKILL.md 형식입니다.';

/** 기능 센터 — 기능(스킬) 시트 + 도구 레지스트리. 행을 누르면 편집기로. */
export function SkillsView() {
  const navigate = useNavigate();
  const toast = useToast();
  const { data, isLoading } = useAssistantSkills();
  const { data: tools = [] } = useAssistantTools();
  const toggle = useToggleAssistantSkill();
  const copy = useCopyAssistantSkill();
  const [tab, setTab] = useState<Tab>('skills');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [fbSkillId, setFbSkillId] = useState<string | null>(null);

  const skills = useMemo(() => data?.data ?? [], [data]);
  const categories = data?.meta.categories ?? [];
  const fbDays = data?.meta.feedbackDays ?? 30;
  const fbSkill = skills.find((s) => s.id === fbSkillId) ?? null;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return skills.filter((s) => (!category || s.category === category)
      && (!needle || `${s.label} ${s.slug} ${s.description}`.toLowerCase().includes(needle)));
  }, [skills, q, category]);

  const importFile = async (file: File) => {
    try {
      const text = await file.text();
      const { data: draft } = await assistantApi.parseSkill(text);
      if (draft.droppedTools?.length) toast.warning('없는 도구 제외', draft.droppedTools.join(', '));
      navigate(`${ASSISTANT_BASE}/skills/new`, { state: { draft } });
    } catch (e) {
      toast.error('가져오기 실패', errorText(e));
    }
  };

  const onToggle = (id: string, patch: { enabled?: boolean; pinned?: boolean }) =>
    toggle.mutate({ id, ...patch }, { onError: (e) => toast.error('변경 실패', errorText(e)) });

  const onCopy = (id: string) =>
    copy.mutate(id, {
      onSuccess: (sk) => navigate(`${ASSISTANT_BASE}/skills/${sk.id}`),
      onError: (e) => toast.error('복사 실패', errorText(e)),
    });

  return (
    <PageShell density="hub" className="space-y-4">
      <PageHeader
        title="기능 센터"
        titleExtra={<InfoHint text={SKILLS_HINT} label="기능 센터" />}
        actions={(
          <>
            <input ref={fileRef} type="file" accept=".md,text/markdown" className="hidden" aria-label="SKILL.md 파일"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
            <button type="button" className={BTN} onClick={() => fileRef.current?.click()} title="SKILL.md 가져오기">
              <Upload className="h-4 w-4" />가져오기
            </button>
            <Link to={`${ASSISTANT_BASE}/skills/new`} className={BTN_PRIMARY}>
              <Plus className="h-4 w-4" />추가
            </Link>
          </>
        )}
      />

      <SegTabs<Tab>
        label="기능 센터 보기"
        mode="tabs"
        value={tab}
        onChange={setTab}
        options={[['skills', `기능 ${skills.length}`], ['tools', `도구 ${tools.length}`]] as const}
      />

      {tab === 'skills' ? (
        <MacCard bodyPadding="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
            <input aria-label="기능 검색" placeholder="검색" value={q} onChange={(e) => setQ(e.target.value)}
              className="h-8 w-56 rounded-xl border border-border bg-background px-2 text-sm" />
            <select aria-label="분류" value={category} onChange={(e) => setCategory(e.target.value)}
              className="h-8 rounded-xl border border-border bg-background px-2 text-sm">
              <option value="">분류 전체</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {!isLoading && rows.length === 0 ? (
            <EmptyState compact title="기능 없음" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={SHEET_TH}>기능</th>
                    <th className={SHEET_TH}>호출</th>
                    <th className={SHEET_TH}>분류</th>
                    <th className={cn(SHEET_TH, 'text-right')}>도구</th>
                    <th className={SHEET_TH}>
                      <span className="inline-flex items-center gap-1">effort<InfoHint text={EFFORT_HINT} label="effort" /></span>
                    </th>
                    <th className={SHEET_TH}>범위</th>
                    <th className={cn(SHEET_TH, 'text-right')}>버전</th>
                    <th className={cn(SHEET_TH, 'text-right')}>사용</th>
                    <th className={SHEET_TH}>
                      <span className="inline-flex items-center gap-1">평가<InfoHint label="답 평가" text={`최근 ${fbDays}일 좋아요 · 아쉬워요. 아쉬워요 수를 누르면 목록(관리자·기능 작성자)`} /></span>
                    </th>
                    <th className={SHEET_TH}>켜짐</th>
                    <th className={SHEET_TH}><span className="sr-only">동작</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id} className={cn('hover:bg-secondary/40', fbSkillId === s.id && 'bg-secondary')}>
                      <td className={SHEET_TD}>
                        <Link to={`${ASSISTANT_BASE}/skills/${s.id}`} title={s.description} className="text-primary hover:underline">
                          {s.label}
                        </Link>
                      </td>
                      <td className={cn(SHEET_TD, 'font-mono text-xs text-muted-foreground')}>/{s.slug}</td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground')}>{s.category}</td>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums')} title={s.tools.join(', ')}>{s.tools.length}</td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground')}>{s.effort}</td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground')} title={SCOPE_HINT[s.scope]}>{SCOPE_LABEL[s.scope]}</td>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>v{s.version}</td>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{formatNumber(s.useCount)}</td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap tabular-nums')}>
                        <span className="inline-flex items-center gap-1 text-muted-foreground" title="좋아요">
                          <ThumbsUp className="h-3 w-3" aria-hidden />{formatNumber(s.feedback?.up ?? 0)}
                        </span>
                        <span className="ml-3 inline-flex items-center gap-1 text-muted-foreground" title="아쉬워요">
                          <ThumbsDown className="h-3 w-3" aria-hidden />
                          {(s.feedback?.down ?? 0) > 0 ? (
                            <button type="button" onClick={() => setFbSkillId(fbSkillId === s.id ? null : s.id)}
                              aria-expanded={fbSkillId === s.id}
                              title={s.feedback?.topReason ? `주된 사유: ${FEEDBACK_REASON_LABEL[s.feedback.topReason] ?? s.feedback.topReason} ${formatNumber(s.feedback.topReasonCount)}` : '아쉬워요 목록'}
                              aria-label={`${s.label} 아쉬워요 ${formatNumber(s.feedback?.down)}건 목록`}
                              className="rounded-xl px-0.5 text-status-critical hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                              {s.feedback?.down}
                            </button>
                          ) : 0}
                        </span>
                      </td>
                      <td className={SHEET_TD}>
                        <SwitchToggle checked={s.enabled} label={`${s.label} 켜짐`} disabled={!s.canEdit} hint={s.editHint ?? undefined}
                          onChange={(v) => onToggle(s.id, { enabled: v })} />
                      </td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap text-right')}>
                        <button type="button" disabled={!s.canEdit} onClick={() => onToggle(s.id, { pinned: !s.pinned })}
                          title={!s.canEdit ? (s.editHint ?? '') : s.pinned ? '고정 해제' : '새 대화에 고정'}
                          aria-label={`${s.label} ${s.pinned ? '고정 해제' : '고정'}`}
                          className={cn('inline-flex h-7 w-7 items-center justify-center rounded-xl hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
                            s.pinned ? 'text-primary' : 'text-muted-foreground')}>
                          {s.pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
                        </button>
                        <button type="button" onClick={() => onCopy(s.id)} title="내 기능으로 복사" aria-label={`${s.label} 복사`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </MacCard>
      ) : null}
      {tab === 'skills' && fbSkill && <SkillFeedbackList skill={fbSkill} days={fbDays} onClose={() => setFbSkillId(null)} />}
      {tab === 'skills' ? null : (
        <MacCard bodyPadding="p-0" title="도구" titleExtra={<InfoHint text={TOOLS_HINT} label="도구" />}>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <th className={SHEET_TH}>도구</th>
                  <th className={SHEET_TH}>그룹</th>
                  <th className={SHEET_TH}>접근</th>
                  <th className={SHEET_TH}>대상</th>
                  <th className={cn(SHEET_TH, 'text-right')}>쓰는 기능</th>
                </tr>
              </thead>
              <tbody>
                {tools.map((t) => (
                  <tr key={t.name} className="hover:bg-row-hover">
                    <td className={cn(SHEET_TD, 'font-mono text-xs')} title={t.description}>{t.name}</td>
                    <td className={cn(SHEET_TD, 'text-muted-foreground')}>{t.group}</td>
                    <td className={cn(SHEET_TD, 'text-muted-foreground')}>읽기</td>
                    <td className={cn(SHEET_TD, 'text-muted-foreground')}>{t.target}</td>
                    <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{t.skills}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </MacCard>
      )}
    </PageShell>
  );
}
