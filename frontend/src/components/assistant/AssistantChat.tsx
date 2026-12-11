import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, Copy, Loader2, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { CitationList } from '@/components/common/CitationList';
import { InfoHint, useToast } from '@/components/common';
import { InfoRequestChips } from '@/components/agent/InfoRequestChips';
import { StreamHttpError, describeLlmError, streamChat } from '@/components/agent/agentStream';
import { agentApi } from '@/services/api';
import { useClusters } from '@/hooks/useCluster';
import { assistantKeys, useAssistantMessages, useAssistantProjects, useAssistantSkills } from '@/hooks/useAssistant';
import type { AgentInfoRequest, AssistantSkill, AssistantStep, RagCitation } from '@/types';
import { cn, generateUUID } from '@/lib/utils';
import { ASSISTANT_BASE, ASSISTANT_NAME, SHEET_TD, SHEET_TH } from './shared';
import { InvestigationSteps } from './InvestigationSteps';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model?: string | null;
  skill?: string | null;
  citations?: RagCitation[];
  requests?: AgentInfoRequest[];
  searchQuery?: string;
  steps?: AssistantStep[];
  streaming?: boolean;
}

const READ_ONLY_HINT = '조회만 합니다 — kubectl get·describe·logs·top 상당. 변경 명령은 실행하지 않고 제안과 해당 PEP 화면 링크로 답합니다.';
const CHIP = 'inline-flex h-7 items-center gap-1 rounded-xl border border-border bg-card px-2 text-xs text-foreground';
const CHIP_SELECT = 'h-7 rounded-xl border border-border bg-card px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const OFFLINE_TEXT = 'AI 서버가 응답하지 않습니다. 설정 → AI/LLM 에서 연결 상태를 확인하세요.';

/**
 * DEVOPS AI ASSISTANT 대화 — 새 대화(`/assistant`)와 이어 보기(`/assistant/c/:id`).
 * 기능(`/호출`)·프로젝트·범위(클러스터/NS)를 칩으로 고르고 스트림으로 답을 받는다. 읽기 전용 — 실행 로그 패널은 없다.
 */
export function AssistantChat() {
  const { conversationId } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: skillsData } = useAssistantSkills();
  const { data: projects = [] } = useAssistantProjects();
  const { data: clusters = [] } = useClusters();
  const { data: serverMsgs } = useAssistantMessages(conversationId ?? null);

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [skill, setSkill] = useState<string | null>(search.get('skill'));
  const [projectId, setProjectId] = useState<string | null>(search.get('project'));
  const [clusterId, setClusterId] = useState('');
  const [namespace, setNamespace] = useState('');
  const createdRef = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const skills = useMemo(() => (skillsData?.data ?? []).filter((s) => s.enabled), [skillsData]);
  const pinned = skills.filter((s) => s.pinned);
  const project = projects.find((p) => p.id === projectId) ?? null;
  const cluster = clusters.find((c) => c.id === clusterId) ?? null;

  // 대화 전환 — 방금 만든 대화(스트림 끝에 주소만 바뀐 것)는 화면 상태를 그대로 둔다.
  useEffect(() => {
    if (!conversationId) {
      createdRef.current = null;
      setMessages([]);
      return;
    }
    if (createdRef.current === conversationId) return;
    createdRef.current = null;
    if (serverMsgs) {
      setMessages(serverMsgs.map((m) => ({
        id: m.id, role: m.role, content: m.content, model: m.model, citations: m.citations, requests: m.requests,
        steps: m.steps,
      })));
    }
  }, [conversationId, serverMsgs]);

  // 새 대화 진입 시 프로젝트 기본값(범위·기능)을 채운다.
  useEffect(() => {
    if (!project || conversationId) return;
    if (project.clusterId) setClusterId(project.clusterId);
    if (project.namespace) setNamespace(project.namespace);
    if (project.defaultSkill && !search.get('skill')) setSkill(project.defaultSkill);
  }, [project, conversationId, search]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);
  useEffect(() => { inputRef.current?.focus(); }, [conversationId]);

  const slashQuery = /^\/([a-z0-9-]*)$/.exec(input.trim())?.[1];
  const slashMatches = slashQuery !== undefined
    ? skills.filter((s) => s.slug.startsWith(slashQuery) || s.label.includes(slashQuery)).slice(0, 8)
    : [];

  const pickSkill = (s: AssistantSkill) => {
    setSkill(s.slug);
    setInput('');
    inputRef.current?.focus();
  };

  const push = (m: Omit<ChatMsg, 'id'> & { id?: string }) =>
    setMessages((prev) => [...prev, { id: m.id ?? generateUUID(), ...m }]);

  const finishConversation = (id: string | null) => {
    qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
    if (id && id !== conversationId) {
      createdRef.current = id;
      qc.removeQueries({ queryKey: assistantKeys.messages(id) });
      navigate(`${ASSISTANT_BASE}/c/${id}`, { replace: !conversationId });
    }
  };

  const run = async (query: string, skillSlug: string | null) => {
    const cid = conversationId ?? null;
    const scope = cluster || namespace ? { cluster_id: cluster?.id ?? null, cluster_name: cluster?.name ?? null, namespace: namespace || null } : null;
    const answerId = generateUUID();
    let started = false;
    let gotDelta = false;
    // 답 말풍선은 첫 조사 걸음이나 첫 글자에서 만든다 — 조사 과정이 답 위에 먼저 보이게.
    const ensureAnswer = () => {
      if (started) return;
      started = true;
      setMessages((prev) => [...prev, { id: answerId, role: 'assistant', content: '', streaming: true, skill: skillSlug, steps: [] }]);
    };
    setBusy(true);
    try {
      await streamChat(
        { query, conversation_id: cid, assistant: true, skill: skillSlug, project_id: projectId, scope },
        (delta) => {
          ensureAnswer();
          gotDelta = true;
          setMessages((prev) => prev.map((m) => (m.id === answerId ? { ...m, content: m.content + delta } : m)));
        },
        (done) => {
          const reason = done.status === 'ok' ? null : describeLlmError(done.error);
          if (gotDelta) {
            setMessages((prev) => prev.map((m) => (m.id === answerId
              ? { ...m, streaming: false, model: done.model, citations: done.citations, requests: done.requests,
                steps: done.steps ?? m.steps,
                searchQuery: done.retrieval?.rewritten ? done.retrieval.searchQuery : undefined }
              : m)));
          } else {
            if (started) setMessages((prev) => prev.filter((m) => m.id !== answerId));
            push({ role: 'system', content: OFFLINE_TEXT });
          }
          if (reason) push({ role: 'system', content: `실패 사유: ${reason}` });
          finishConversation(done.conversation_id);
        },
        (step) => {
          ensureAnswer();
          setMessages((prev) => prev.map((m) => {
            if (m.id !== answerId) return m;
            const rest = (m.steps ?? []).filter((x) => x.i !== step.i);
            return { ...m, steps: [...rest, step].sort((a, b) => a.i - b.i) };
          }));
        },
      );
      // done 없이 끊긴 스트림 — 말풍선을 닫는다(조회 중 표시가 남지 않게).
      setMessages((prev) => prev.map((m) => (m.id === answerId && m.streaming
        ? { ...m, streaming: false, steps: m.steps?.map((x) => (x.status === 'running' ? { ...x, status: 'error' as const, summary: '중단됨' } : x)) }
        : m)));
    } catch (err) {
      if (gotDelta) {
        setMessages((prev) => prev.map((m) => (m.id === answerId ? { ...m, streaming: false } : m)));
      } else if (err instanceof StreamHttpError && err.status === 404 && cid) {
        push({ role: 'system', content: '이전 대화를 찾을 수 없습니다 — 새 대화에서 다시 물어 주세요.' });
      } else {
        if (started) setMessages((prev) => prev.filter((m) => m.id !== answerId));
        try {
          const { data } = await agentApi.chat({
            query, conversationId: cid, assistant: true, skill: skillSlug, projectId,
            scope: scope ?? undefined,
          });
          if (data.status === 'offline') push({ role: 'system', content: data.answer });
          else push({ role: 'assistant', content: data.answer, model: data.model, citations: data.citations ?? [], requests: data.requests ?? [], skill: skillSlug });
          finishConversation(data.conversationId ?? null);
        } catch {
          push({ role: 'system', content: OFFLINE_TEXT });
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const send = (raw?: string) => {
    let query = (raw ?? input).trim();
    if (!query || busy) return;
    let skillSlug = skill;
    const m = /^\/([a-z0-9-]+)\s+([\s\S]+)$/.exec(query);
    if (m && skills.some((s) => s.slug === m[1])) {
      skillSlug = m[1];
      query = m[2].trim();
      setSkill(skillSlug);
    }
    if (raw === undefined) setInput('');
    push({ role: 'user', content: query, skill: skillSlug });
    void run(query, skillSlug);
  };

  const regenerate = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser) send(lastUser.content);
  };

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success('복사됨'),
      () => toast.error('복사 실패'),
    );
  };

  const empty = messages.length === 0 && !conversationId;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-6 py-6">
          {empty ? (
            <div className="space-y-5 pt-10">
              <h1 className="text-xl font-semibold text-foreground">무엇을 볼까요</h1>
              {pinned.length > 0 && (
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <th className={SHEET_TH}>기능</th>
                      <th className={SHEET_TH}>분류</th>
                      <th className={cn(SHEET_TH, 'text-right')}>도구</th>
                      <th className={SHEET_TH}>예시</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pinned.map((s) => {
                      const example = s.examples.split('\n').find((x) => x.trim()) ?? '';
                      return (
                        <tr key={s.id} className="hover:bg-secondary/40">
                          <td className={SHEET_TD}>
                            <button type="button" onClick={() => pickSkill(s)} title={s.description}
                              className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                              {s.label}
                            </button>
                          </td>
                          <td className={cn(SHEET_TD, 'text-muted-foreground')}>{s.category}</td>
                          <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{s.tools.length}</td>
                          <td className={cn(SHEET_TD, 'text-muted-foreground')}>
                            {example && (
                              <button type="button" onClick={() => { setSkill(s.slug); setInput(example); inputRef.current?.focus(); }}
                                className="truncate text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                {example}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {messages.map((m) => (
                <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                  {m.role === 'user' ? (
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-secondary px-3 py-2 text-sm text-foreground">
                      {m.skill && <span className="mr-1 text-xs text-primary">/{m.skill}</span>}
                      {m.content}
                    </div>
                  ) : m.role === 'system' ? (
                    <div className="w-full rounded-xl border border-border px-3 py-2 text-sm text-muted-foreground">{m.content}</div>
                  ) : (
                    <div className="w-full space-y-2">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">{ASSISTANT_NAME}</span>
                        {m.model && <span>{m.model}</span>}
                      </div>
                      {!!m.steps?.length && <InvestigationSteps steps={m.steps} live={!!m.streaming} />}
                      {m.streaming && !m.content ? (
                        m.steps?.length ? null : (
                          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />조사 중</div>
                        )
                      ) : m.streaming ? (
                        <p className="whitespace-pre-wrap text-sm text-foreground">
                          {m.content}
                          <span className="-mb-0.5 ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-current" aria-hidden />
                        </p>
                      ) : (
                        <div className="prose prose-sm max-w-none text-foreground dark:prose-invert [&_pre]:overflow-x-auto [&_pre]:text-xs">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                        </div>
                      )}
                      {!!m.citations?.length && <CitationList citations={m.citations} searchQuery={m.searchQuery} />}
                      {!!m.requests?.length && <InfoRequestChips requests={m.requests} onProvide={(t) => send(t)} />}
                      {!m.streaming && (
                        <div className="flex gap-1">
                          <button type="button" onClick={() => copy(m.content)} title="복사" aria-label="답 복사"
                            className="flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          {m.id === lastAssistantId && (
                            <button type="button" onClick={regenerate} disabled={busy} title="다시 생성" aria-label="다시 생성"
                              className="flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {busy && !messages.some((m) => m.streaming) && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />조사 중
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-border bg-background">
        <div className="mx-auto w-full max-w-3xl space-y-2 px-6 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {skill ? (
              <span className={CHIP}>
                <span className="text-primary">/{skill}</span>
                <button type="button" onClick={() => setSkill(null)} title="기능 해제" aria-label="기능 해제"
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : (
              <select aria-label="기능" value="" onChange={(e) => e.target.value && setSkill(e.target.value)} className={CHIP_SELECT}>
                <option value="">기능</option>
                {skills.map((s) => <option key={s.id} value={s.slug}>{s.label}</option>)}
              </select>
            )}
            <select aria-label="프로젝트" value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value || null)}
              disabled={!!conversationId} className={CHIP_SELECT} title={conversationId ? '대화의 프로젝트는 새 대화에서 고릅니다' : '프로젝트'}>
              <option value="">프로젝트 없음</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select aria-label="클러스터" value={clusterId} onChange={(e) => setClusterId(e.target.value)} className={CHIP_SELECT}>
              <option value="">전체(내 권한)</option>
              {clusters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input aria-label="네임스페이스" placeholder="네임스페이스" value={namespace} onChange={(e) => setNamespace(e.target.value)}
              className={cn(CHIP_SELECT, 'w-32')} />
            <span className={cn(CHIP, 'ml-auto text-muted-foreground')}>
              <ShieldCheck className="h-3.5 w-3.5" />읽기 전용
              <InfoHint text={READ_ONLY_HINT} label="읽기 전용" />
            </span>
          </div>

          <div className="relative">
            {slashMatches.length > 0 && (
              <ul role="listbox" aria-label="기능" className="absolute bottom-full left-0 mb-1 w-80 overflow-hidden rounded-md border border-border bg-card shadow-md">
                {slashMatches.map((s) => (
                  <li key={s.id}>
                    <button type="button" role="option" aria-selected={false} onClick={() => pickSkill(s)} title={s.description}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none">
                      <span className="text-primary">/{s.slug}</span>
                      <span className="truncate text-muted-foreground">{s.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              aria-label="질문"
              placeholder="질문 · /기능"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (slashMatches.length === 1) pickSkill(slashMatches[0]);
                  else send();
                }
              }}
              className="w-full resize-none rounded-xl border border-border bg-card py-2 pl-3 pr-12 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button type="button" onClick={() => send()} disabled={busy || !input.trim()} title="보내기" aria-label="보내기"
              className="absolute bottom-3 right-2 flex h-7 w-7 items-center justify-center rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
          {project && (
            <div className="text-xs text-muted-foreground">
              프로젝트 <Link to={`${ASSISTANT_BASE}/projects/${project.id}`} className="text-primary hover:underline">{project.name}</Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
