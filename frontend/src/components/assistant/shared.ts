// DEVOPS AI ASSISTANT 화면 공용 — 상수·검증·SKILL.md 미리보기. 서버 규칙(`services/assistant/skills.py`)과 같게 둔다.
import type { AssistantSkill, AssistantSkillInput, AssistantSkillScope } from '@/types';

export { BTN, BTN_PRIMARY, SHEET_TH, SHEET_TD } from '@/components/manager/shared';

export const ASSISTANT_NAME = 'DEVOPS AI ASSISTANT';
export const ASSISTANT_BASE = '/assistant';

export const SCOPE_LABEL: Record<AssistantSkillScope, string> = { me: '나만', project: '프로젝트', all: '전체' };
export const SCOPE_HINT: Record<AssistantSkillScope, string> = {
  me: '나에게만 보입니다',
  project: '프로젝트 멤버에게 보입니다 — operator 이상이 저장',
  all: '모든 사용자에게 보입니다 — 관리자만 저장',
};
export const EFFORT_HINT = '조사 깊이 — low 는 빠른 답, high 는 도구를 더 많이 부르고 더 오래 생각합니다';
export const VARS = ['cluster', 'namespace', 'project', 'user'] as const;
export const REF_KINDS = ['wiki_page', 'work_item', 'ops_note', 'url'] as const;
export const REF_KIND_LABEL: Record<string, string> = {
  wiki_page: '위키 페이지', work_item: '업무', ops_note: '운영 노트', url: '링크',
};

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,31}$/;
const WRITE_VERB_RE = /\b(apply|patch|delete|scale|exec|restart|drain|cordon|uncordon|taint|rollout\s+undo)\b/gi;

export function emptySkill(): AssistantSkillInput {
  return {
    slug: '', label: '', description: '', category: '장애 분석', scope: 'me', projectId: null, effort: 'medium',
    body: '', tools: [], outputTemplate: '', refs: [], examples: '', enabled: true, pinned: false,
  };
}

export function toInput(s: AssistantSkill | AssistantSkillInput): AssistantSkillInput {
  return {
    slug: s.slug, label: s.label, description: s.description, category: s.category, scope: s.scope,
    projectId: s.projectId ?? null, effort: s.effort, body: s.body ?? '', tools: [...(s.tools ?? [])],
    outputTemplate: s.outputTemplate ?? '', refs: (s.refs ?? []).map((r) => ({ ...r })), examples: s.examples ?? '',
    enabled: s.enabled ?? true, pinned: s.pinned ?? false,
  };
}

/** 저장 전 검증 — 서버 `validate()` 와 같은 문구. 호출 중복은 서버(409)가 판정한다. */
export function validateSkill(d: AssistantSkillInput, categories: string[], toolNames: string[]): string[] {
  const errs: string[] = [];
  if (!d.label.trim()) errs.push('이름 없음');
  else if (d.label.length > 60) errs.push('이름 60자 초과');
  if (!SLUG_RE.test(d.slug)) errs.push('호출 형식: 영문 소문자·숫자·- 3~32자');
  const desc = d.description.trim();
  if (desc.length < 10) errs.push('설명 10자 이상');
  else if (desc.length > 200) errs.push('설명 200자 초과');
  if (categories.length && !categories.includes(d.category)) errs.push('분류 값이 올바르지 않음');
  if (d.scope === 'project' && !d.projectId) errs.push('프로젝트 선택');
  if (!d.tools.length) errs.push('도구 1개 이상');
  const unknown = d.tools.filter((t) => toolNames.length && !toolNames.includes(t));
  if (unknown.length) errs.push(`없는 도구: ${unknown.join(', ')}`);
  if (d.body.length > 8000) errs.push('지침 8,000자 초과');
  const verbs = writeVerbs(d.body);
  if (verbs.length) errs.push(`지침에 쓰기 동사(${verbs.join(', ')}) — 실행 지시는 둘 수 없음(제안만)`);
  if (d.outputTemplate.length > 2000) errs.push('출력 틀 2,000자 초과');
  if (d.examples.length > 2000) errs.push('예시 질문 2,000자 초과');
  return errs;
}

export function writeVerbs(text: string): string[] {
  return [...new Set([...text.matchAll(WRITE_VERB_RE)].map((m) => m[0].toLowerCase()))].sort();
}

/** 모델이 받는 SKILL.md — 서버 `render_skill_md` 와 같은 모양(내보내기는 서버 결과를 쓴다). */
export function renderSkillMd(d: AssistantSkillInput): string {
  const lines = [
    '---',
    `name: ${d.slug}`,
    `description: ${d.description}`,
    'x-pep:',
    `  label: ${d.label}`,
    `  category: ${d.category}`,
    `  scope: ${d.scope}`,
    `  effort: ${d.effort}`,
    `  allowed-tools: [${d.tools.join(', ')}]`,
    `  pinned: ${d.pinned}`,
    `  enabled: ${d.enabled}`,
    '---',
    '',
    d.body.trimEnd(),
  ];
  if (d.outputTemplate) lines.push('', '## 출력 틀', d.outputTemplate.trimEnd());
  if (d.refs.length) lines.push('', '## 참고 자료', ...d.refs.map((r) => `- ${r.kind}: ${r.title}`));
  const ex = d.examples.split('\n').map((x) => x.trim()).filter(Boolean);
  if (ex.length) lines.push('', '## 예시 질문', ...ex.map((x) => `- ${x}`));
  return `${lines.join('\n')}\n`;
}

/** axios 오류 → 한 줄 사유(422 의 detail 배열·문자열 모두). */
export function errorText(e: unknown): string {
  const err = e as { response?: { status?: number; data?: { detail?: unknown } }; message?: string };
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((d) => (typeof d === 'string' ? d : (d as { msg?: string })?.msg ?? '')).filter(Boolean).join(' · ');
  }
  return err?.message ?? '요청 실패';
}

export function shortTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 대화 목록 묶음 — 오늘 / 7일 / 이전 */
export function groupByAge<T extends { updatedAt: string }>(rows: T[]): { label: string; rows: T[] }[] {
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const week = startToday.getTime() - 6 * 86400_000;
  const g: { label: string; rows: T[] }[] = [
    { label: '오늘', rows: [] }, { label: '7일', rows: [] }, { label: '이전', rows: [] },
  ];
  for (const r of rows) {
    const t = new Date(r.updatedAt).getTime();
    g[t >= startToday.getTime() ? 0 : t >= week ? 1 : 2].rows.push(r);
  }
  return g.filter((x) => x.rows.length);
}

/** 아쉬워요 사유 — 서버 `services/assistant/feedback.py` FEEDBACK_REASONS 와 같은 키·순서. */
export const FEEDBACK_REASONS: { key: string; label: string }[] = [
  { key: 'no_evidence', label: '근거 부족' },
  { key: 'wrong', label: '틀린 내용' },
  { key: 'misread', label: '질문 오해' },
  { key: 'slow', label: '느림' },
  { key: 'other', label: '기타' },
];
export const FEEDBACK_REASON_LABEL: Record<string, string> = Object.fromEntries(FEEDBACK_REASONS.map((r) => [r.key, r.label]));
