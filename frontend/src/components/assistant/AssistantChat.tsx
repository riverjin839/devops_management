import { formatNumber } from '@/lib/utils';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUp, AtSign, Bot, Copy, FileText, Loader2, Paperclip, RotateCcw, ShieldCheck, Square, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CitationList } from '@/components/common/CitationList';
import { JumpToLatest } from '@/components/common/JumpToLatest';
import { useChatScroll } from '@/hooks/useChatScroll';
import { InfoHint, useToast } from '@/components/common';
import { InfoRequestChips } from '@/components/agent/InfoRequestChips';
import { StreamHttpError, describeLlmError, streamChat } from '@/components/agent/agentStream';
import { agentApi } from '@/services/api';
import { useClusters } from '@/hooks/useCluster';
import { assistantKeys, useAssistantMessages, useAssistantProjects, useAssistantSkills } from '@/hooks/useAssistant';
import type { AgentInfoRequest, AssistantFeedbackRating, AssistantSkill, AssistantStep, RagCitation } from '@/types';
import { cn, generateUUID } from '@/lib/utils';
import { ASSISTANT_BASE, ASSISTANT_NAME } from './shared';
import { DocCitations } from './DocCitations';
import { InvestigationSteps } from './InvestigationSteps';
import { AnswerMarkdown, FeedbackButtons, GapNotice } from './AnswerQuality';
import { buttonVariants } from '@/components/ui/button';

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
  attachments?: Attachment[];
  streaming?: boolean;
  /** 시스템 줄의 부연 — hover(ⓘ)로만 보인다 */
  hint?: string;
  /** 저장된 답 메시지 id — 평가 버튼 대상(저장 못 한 답·폴백 답은 없음) */
  serverId?: string | null;
  feedback?: AssistantFeedbackRating | null;
  feedbackReason?: string | null;
  feedbackNote?: string | null;
}

interface Attachment {
  name: string;
  size: number;
  text: string;
}

const READ_ONLY_HINT = '조회만 합니다 — kubectl get·describe·logs·top 상당. 변경 명령은 실행하지 않고 제안과 해당 PEP 화면 링크로 답합니다.';
const CHIP = 'inline-flex h-7 items-center gap-1 rounded-xl border border-border bg-secondary px-2 text-xs text-foreground';
const ICON_BTN = 'flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';
const GHOST_SELECT = 'h-8 max-w-[160px] truncate rounded-xl bg-transparent px-1.5 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';
// 첨부는 글자 파일만(로그·YAML·JSON·MD 등) — 내용을 질문의 근거로 보낸다(서버 저장 없음).
const MAX_FILE_BYTES = 512 * 1024;
const MAX_FILES = 5;
const MAX_ATTACH_CHARS = 60000;
const OFFLINE_TEXT = 'AI 서버가 응답하지 않습니다. 설정 → AI/LLM 에서 연결 상태를 확인하세요.';

/**
 * DEVOPS AI ASSISTANT 대화 — 새 대화(`/assistant`)와 이어 보기(`/assistant/c/:id`).
 * 입력창 좌하단 @ 로 기능(스킬)·클립으로 글자 파일 첨부, 우하단에서 프로젝트·범위(클러스터/NS)를 고르고 스트림으로 답을 받는다. 읽기 전용 — 실행 로그 패널은 없다.
 */
export function AssistantChat() {
  const { conversationId } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  // 같은 주소로 다시 들어와도(새 대화 화면에서 「새 대화」) 탐색마다 key 가 바뀐다 — 화면 초기화 기준.
  const location = useLocation();
  const navKey = location.key;
  // 답의 근거 번호를 누르면 그 답의 조사 과정을 펼치고 해당 걸음을 강조한다.
  const [cite, setCite] = useState<{ msgId: string; i: number; key: number } | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const { data: skillsData } = useAssistantSkills();
  const { data: projects = [] } = useAssistantProjects();
  const { data: clusters = [] } = useClusters();
  const { data: serverMsgs } = useAssistantMessages(conversationId ?? null);

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const { scrollRef, contentRef, spacerRef, behind, onScroll, toEnd, pin, reset } = useChatScroll(messages);
  // 문서 허브 열람의 「묻기」 — 질문과 문서 본문 첨부를 채워 연다(보내기는 사람이). 효과에서 바로 보내면 새 대화 초기화와
  // 엇갈려(StrictMode 이중 실행 포함) 방금 보낸 줄이 지워진다.
  const docAsk = (location.state as { docAsk?: { question: string; name: string; text: string } } | null)?.docAsk;
  const [input, setInput] = useState(docAsk?.question ?? '');
  const [busy, setBusy] = useState(false);
  const [skill, setSkill] = useState<string | null>(search.get('skill'));
  const [projectId, setProjectId] = useState<string | null>(search.get('project'));
  const [clusterId, setClusterId] = useState('');
  const [namespace, setNamespace] = useState('');
  const [files, setFiles] = useState<Attachment[]>(
    docAsk ? [{ name: docAsk.name, size: docAsk.text.length, text: docAsk.text }] : [],
  );
  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const createdRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const skills = useMemo(() => (skillsData?.data ?? []).filter((s) => s.enabled), [skillsData]);
  const pinned = skills.filter((s) => s.pinned);
  const project = projects.find((p) => p.id === projectId) ?? null;
  const cluster = clusters.find((c) => c.id === clusterId) ?? null;

  // 다른 대화·새 대화로 옮기면 진행 중인 답은 화면에서 떼어 낸다 — 끊지 않고 뒤에서 끝까지 받아 기록에 남기고,
  // 이 화면의 진행 표시(스피너·중지)와 끝난 뒤 주소 이동은 하지 않는다. 방금 만든 대화로 주소만 바뀐 것은 제외.
  const firstRef = useRef(true);
  useEffect(() => {
    if (firstRef.current) { firstRef.current = false; return; }
    if (conversationId && createdRef.current === conversationId) return;
    abortRef.current = null;
    setBusy(false);
    reset();
  }, [conversationId, navKey, reset]);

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
        steps: m.steps, serverId: m.role === 'assistant' ? m.id : null,
        feedback: m.feedback ?? null, feedbackReason: m.feedbackReason ?? null, feedbackNote: m.feedbackNote ?? null,
      })));
    }
  }, [conversationId, serverMsgs, navKey]);

  // 새 대화 진입 시 프로젝트 기본값(범위·기능)을 채운다.
  useEffect(() => {
    if (!project || conversationId) return;
    if (project.clusterId) setClusterId(project.clusterId);
    if (project.namespace) setNamespace(project.namespace);
    if (project.defaultSkill && !search.get('skill')) setSkill(project.defaultSkill);
  }, [project, conversationId, search]);

  useEffect(() => { inputRef.current?.focus(); }, [conversationId]);

  const slashQuery = /^[/@]([a-z0-9-]*)$/.exec(input.trim())?.[1];
  const slashMatches = slashQuery !== undefined
    ? skills.filter((s) => s.slug.startsWith(slashQuery) || s.label.includes(slashQuery)).slice(0, 8)
    : [];

  const pickSkill = (s: AssistantSkill) => {
    setSkill(s.slug);
    if (/^[/@][a-z0-9-]*$/.test(input.trim())) setInput('');
    setSkillMenuOpen(false);
    inputRef.current?.focus();
  };

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      if (next.length >= MAX_FILES) { toast.error(`첨부는 ${MAX_FILES}개까지`); break; }
      if (f.size > MAX_FILE_BYTES) { toast.error(`${f.name}: 512KB 초과`); continue; }
      const text = await f.text();
      if (text.includes('\u0000')) { toast.error(`${f.name}: 글자 파일만 첨부할 수 있습니다`); continue; }
      next.push({ name: f.name, size: f.size, text });
    }
    setFiles(next);
    if (fileRef.current) fileRef.current.value = '';
    inputRef.current?.focus();
  };

  const attachmentExtra = (list: Attachment[]): string | undefined => {
    if (!list.length) return undefined;
    const per = Math.floor(MAX_ATTACH_CHARS / list.length);
    return list.map((f) => `[첨부 파일 ${f.name}]\n${f.text.length > per ? `${f.text.slice(-per)}\n…(앞부분 생략)` : f.text}`).join('\n\n');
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

  const run = async (query: string, skillSlug: string | null, attachments: Attachment[] = []) => {
    const cid = conversationId ?? null;
    const extra = attachmentExtra(attachments);
    const context = extra ? { extra } : undefined;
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
    const ac = new AbortController();
    abortRef.current = ac;
    // 이 실행이 아직 화면에 붙어 있는지 — 대화를 옮기면 떼어 낸다(위 effect).
    const live = () => abortRef.current === ac;
    // 끊긴 스트림·중지 — 말풍선을 닫고 진행 중이던 조사 걸음을 닫는다(조회 중 표시가 남지 않게).
    // 사용자가 멈춘 걸음은 실패가 아니라 회색 '중단됨'(stopped), 스트림이 끊긴 걸음만 실패(error).
    const closeAnswer = (by: 'user' | 'stream' = 'stream') => setMessages((prev) => prev.map((m) => (m.id === answerId && m.streaming
      ? { ...m, streaming: false, steps: m.steps?.map((x) => (x.status === 'running'
        ? { ...x, status: by === 'user' ? 'stopped' as const : 'error' as const, summary: '중단됨' }
        : x)) }
      : m)));
    setBusy(true);
    try {
      await streamChat(
        { query, context, conversation_id: cid, assistant: true, skill: skillSlug, project_id: projectId, scope },
        (delta) => {
          if (!live()) return;
          ensureAnswer();
          gotDelta = true;
          setMessages((prev) => prev.map((m) => (m.id === answerId ? { ...m, content: m.content + delta } : m)));
        },
        (done) => {
          if (!live()) {
            // 떼어 낸 실행 — 기록만 새로 고친다(사이드바 목록·그 대화 메시지).
            qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
            if (done.conversation_id) qc.invalidateQueries({ queryKey: assistantKeys.messages(done.conversation_id) });
            return;
          }
          const reason = done.status === 'ok' ? null : describeLlmError(done.error);
          if (gotDelta) {
            setMessages((prev) => prev.map((m) => (m.id === answerId
              ? { ...m, streaming: false, model: done.model, citations: done.citations, requests: done.requests,
                steps: done.steps ?? m.steps, serverId: done.message_id ?? null,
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
          if (!live()) return;
          ensureAnswer();
          setMessages((prev) => prev.map((m) => {
            if (m.id !== answerId) return m;
            const rest = (m.steps ?? []).filter((x) => x.i !== step.i);
            return { ...m, steps: [...rest, step].sort((a, b) => a.i - b.i) };
          }));
        },
        ac.signal,
      );
      if (live()) closeAnswer();
    } catch (err) {
      if (!live()) {
        // 떼어 낸 실행의 실패 — 지금 화면과 무관하다.
      } else if (ac.signal.aborted) {
        // 사용자가 중지 — 서버는 연결이 끊기면 생성을 멈추고 이 턴은 저장하지 않는다.
        if (gotDelta || started) closeAnswer('user');
        push({ role: 'system', content: '중지됨', hint: '이 질문과 답은 대화 기록에 남지 않습니다.' });
      } else if (gotDelta) {
        setMessages((prev) => prev.map((m) => (m.id === answerId ? { ...m, streaming: false } : m)));
      } else if (err instanceof StreamHttpError && err.status === 429) {
        // 사용자당 동시 답 상한(기본 3) — 폴백으로 다시 보내지 않는다(같은 상한에 걸린다).
        if (started) setMessages((prev) => prev.filter((m) => m.id !== answerId));
        push({ role: 'system', content: '동시에 진행 중인 답이 많습니다 — 하나가 끝난 뒤 다시 보내 주세요.' });
      } else if (err instanceof StreamHttpError && err.status === 404 && cid) {
        push({ role: 'system', content: '이전 대화를 찾을 수 없습니다 — 새 대화에서 다시 물어 주세요.' });
      } else {
        if (started) setMessages((prev) => prev.filter((m) => m.id !== answerId));
        try {
          const { data } = await agentApi.chat({
            query, context, conversationId: cid, assistant: true, skill: skillSlug, projectId,
            scope: scope ?? undefined,
          });
          if (!live()) {
            qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
            return;
          }
          if (data.status === 'offline') push({ role: 'system', content: data.answer });
          else push({ role: 'assistant', content: data.answer, model: data.model, citations: data.citations ?? [], requests: data.requests ?? [], skill: skillSlug });
          finishConversation(data.conversationId ?? null);
        } catch {
          if (live()) push({ role: 'system', content: OFFLINE_TEXT });
        }
      }
    } finally {
      if (live()) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  };

  const stop = () => abortRef.current?.abort();

  // 어시스턴트 화면을 떠나도 끊지 않는다 — 뒤에서 끝까지 받아 대화 기록에 남긴다(화면 갱신만 멈춤).
  useEffect(() => () => { abortRef.current = null; }, []);

  // reuseSkill — 다시 생성은 그 질문을 보낼 때 고른 기능으로(지금 고른 기능이 아니라).
  const send = (raw?: string, reuse?: Attachment[], reuseSkill?: string | null) => {
    let query = (raw ?? input).trim();
    if (!query || busy) return;
    const attachments = reuse ?? files;
    let skillSlug = reuseSkill !== undefined ? reuseSkill : skill;
    const m = /^[/@]([a-z0-9-]+)\s+([\s\S]+)$/.exec(query);
    if (m && skills.some((s) => s.slug === m[1])) {
      skillSlug = m[1];
      query = m[2].trim();
      setSkill(skillSlug);
    }
    if (raw === undefined) setInput('');
    if (!reuse) setFiles([]);
    pin();
    push({ role: 'user', content: query, skill: skillSlug, attachments });
    void run(query, skillSlug, attachments);
  };

  const regenerate = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser) send(lastUser.content, lastUser.attachments ?? [], lastUser.skill);
  };

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success('복사됨'),
      () => toast.error('복사 실패', '브라우저가 클립보드 쓰기를 막았습니다. 글자를 직접 선택해 복사하세요.'),
    );
  };

  const empty = messages.length === 0 && !conversationId;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;

  const composer = (
    <div className="relative">
      {slashMatches.length > 0 && (
        <ul role="listbox" aria-label="기능" className="absolute bottom-full left-0 z-10 mb-1 w-80 overflow-hidden rounded-xl border border-border bg-card shadow-md">
          {slashMatches.map((s) => (
            <li key={s.id}>
              <button type="button" role="option" aria-selected={false} onClick={() => pickSkill(s)} title={s.description}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none">
                <span className="text-primary">@{s.slug}</span>
                <span className="truncate text-muted-foreground">{s.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="rounded-composer border border-border bg-card shadow-sm transition-colors focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
        {(skill || files.length > 0) && (
          <div className="flex flex-wrap gap-1.5 px-3 pt-2.5">
            {skill && (
              <span className={CHIP}>
                <AtSign className="h-3 w-3 text-primary" />
                <span className="text-primary">{skills.find((x) => x.slug === skill)?.label ?? skill}</span>
                <button type="button" onClick={() => setSkill(null)} title="기능 해제" aria-label="기능 해제"
                  className="text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {files.map((f) => (
              <span key={f.name} className={CHIP} title={`${formatNumber(f.size / 1024, 1)}KB`}>
                <FileText className="h-3 w-3 text-muted-foreground" />
                <span className="max-w-[180px] truncate">{f.name}</span>
                <button type="button" onClick={() => setFiles((prev) => prev.filter((x) => x.name !== f.name))}
                  title="첨부 빼기" aria-label={`${f.name} 빼기`}
                  className="text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={inputRef}
          rows={empty ? 4 : 2}
          value={input}
          aria-label="질문"
          placeholder="무엇이든 물어보세요"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (slashMatches.length === 1) pickSkill(slashMatches[0]);
              else send();
            }
          }}
          className="block w-full resize-none bg-transparent px-3 pt-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <Popover open={skillMenuOpen} onOpenChange={setSkillMenuOpen}>
            <PopoverTrigger className={ICON_BTN} title="기능" aria-label="기능">
              <AtSign className="h-4 w-4" />
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="max-h-80 w-72 overflow-y-auto p-1">
              {skills.length === 0 ? (
                <div className="px-3 py-2 text-sm text-muted-foreground">등록한 기능 없음</div>
              ) : (
                <ul aria-label="등록한 기능">
                  {[...skills].sort((a, b) => Number(b.pinned) - Number(a.pinned)).map((s) => (
                    <li key={s.id}>
                      <button type="button" onClick={() => pickSkill(s)} title={s.description}
                        className={cn('flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-sm hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none',
                          skill === s.slug && 'text-primary')}>
                        <span className="truncate">{s.label}</span>
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">@{s.slug}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Link to={`${ASSISTANT_BASE}/skills`} onClick={() => setSkillMenuOpen(false)}
                className="mt-1 block border-t border-border px-2.5 pb-1 pt-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                기능 센터
              </Link>
            </PopoverContent>
          </Popover>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={files.length >= MAX_FILES}
            title="파일 첨부" aria-label="파일 첨부" className={ICON_BTN}>
            <Paperclip className="h-4 w-4" />
          </button>
          <input ref={fileRef} type="file" multiple hidden aria-hidden
            accept=".log,.txt,.out,.err,.yaml,.yml,.json,.md,.conf,.cfg,.ini,.toml,.csv,.sh,.py,.xml,.properties,.env.example,text/*"
            onChange={(e) => { void addFiles(e.target.files); }} />

          <div className="ml-auto flex min-w-0 items-center gap-0.5">
            <select aria-label="프로젝트" value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value || null)}
              disabled={!!conversationId} className={GHOST_SELECT} title={conversationId ? '대화의 프로젝트는 새 대화에서 고릅니다' : '프로젝트'}>
              <option value="">프로젝트 없음</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select aria-label="클러스터" value={clusterId} onChange={(e) => setClusterId(e.target.value)} className={GHOST_SELECT} title="클러스터">
              <option value="">전체 클러스터</option>
              {clusters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input aria-label="네임스페이스" placeholder="네임스페이스" value={namespace} onChange={(e) => setNamespace(e.target.value)}
              className={cn(GHOST_SELECT, 'w-24 placeholder:text-muted-foreground')} />
            <span className="flex h-8 items-center px-1 text-muted-foreground" title="읽기 전용">
              <ShieldCheck className="h-4 w-4" />
              <InfoHint text={READ_ONLY_HINT} label="읽기 전용" />
            </span>
            {busy ? (
              <button type="button" onClick={stop} title="중지" aria-label="중지"
                className={cn(buttonVariants({ size: 'icon' }), 'ml-1 flex')}>
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button type="button" onClick={() => send()} disabled={!input.trim()} title="보내기" aria-label="보내기"
                className="ml-1 flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
      {project && (
        <div className="mt-1.5 text-xs text-muted-foreground">
          프로젝트 <Link to={`${ASSISTANT_BASE}/projects/${project.id}`} className="text-primary hover:underline">{project.name}</Link>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-6 py-6">
            {empty ? (
              <div className="flex min-h-[60vh] flex-col justify-center space-y-4">
                <div className="flex flex-col items-center gap-1.5 text-primary">
                  <Bot className="h-9 w-9" aria-hidden />
                  <span className="text-sm font-semibold tracking-wide">Devops Assistant</span>
                </div>
                <h1 className="text-center text-xl font-semibold text-foreground">무엇을 도와드릴까요?</h1>
                {pinned.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-2" aria-label="자주 쓰는 기능">
                    {pinned.map((s) => (
                      <button key={s.id} type="button" onClick={() => pickSkill(s)} title={s.description}
                        className={cn('inline-flex h-8 items-center gap-1.5 rounded-composer border px-3.5 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                          skill === s.slug
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-card text-foreground hover:border-primary hover:bg-primary/10 hover:text-primary')}>
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
                {composer}
              </div>
            ) : (
              <div ref={contentRef} className="space-y-5">
                {messages.map((m) => (
                  <div key={m.id} data-q={m.role === 'user' || undefined} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                    {m.role === 'user' ? (
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-secondary px-3 py-2 text-sm text-foreground">
                        {m.skill && <span className="mr-1 text-xs text-primary">@{m.skill}</span>}
                        {m.content}
                        {!!m.attachments?.length && (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {m.attachments.map((f) => (
                              <span key={f.name} className="inline-flex items-center gap-1 text-xs text-muted-foreground"><FileText className="h-3 w-3" />{f.name}</span>
                            ))}
                          </span>
                        )}
                      </div>
                    ) : m.role === 'system' ? (
                      <div className="flex w-full items-center gap-1 rounded-xl border border-border px-3 py-2 text-sm text-muted-foreground">
                        {m.content}
                        {m.hint && <InfoHint text={m.hint} label={m.content} />}
                      </div>
                    ) : (
                      <div className="w-full space-y-2">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">{ASSISTANT_NAME}</span>
                          {m.model && <span>{m.model}</span>}
                        </div>
                        {!!m.steps?.length && (
                          <InvestigationSteps steps={m.steps} live={!!m.streaming && !m.content}
                            focus={cite?.msgId === m.id ? cite.i : null} focusKey={cite?.key} />
                        )}
                        {!m.streaming && <GapNotice steps={m.steps} />}
                        {m.streaming && !m.content ? (
                          m.steps?.length ? null : (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />조사 중</div>
                          )
                        ) : (
                          <AnswerMarkdown content={m.content} streaming={m.streaming} steps={m.steps}
                            onCite={(i) => setCite((c) => ({ msgId: m.id, i, key: (c?.key ?? 0) + 1 }))} />
                        )}
                        {!m.streaming && <DocCitations steps={m.steps} />}
                        {!!m.citations?.length && <CitationList citations={m.citations} searchQuery={m.searchQuery} />}
                        {!!m.requests?.length && <InfoRequestChips requests={m.requests} onProvide={(t) => send(t)} />}
                        {!m.streaming && (
                          <div className="flex gap-1">
                            {m.content.trim() !== '' && (
                              <button type="button" onClick={() => copy(m.content)} title="복사" aria-label="답 복사"
                                className="flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {m.id === lastAssistantId && (
                              <button type="button" onClick={regenerate} disabled={busy} title="다시 생성" aria-label="다시 생성"
                                className="flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {m.serverId && (
                              <FeedbackButtons messageId={m.serverId}
                                value={{ feedback: m.feedback, feedbackReason: m.feedbackReason, feedbackNote: m.feedbackNote }}
                                onChange={(v) => {
                                  setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...v } : x)));
                                  if (conversationId) qc.invalidateQueries({ queryKey: assistantKeys.messages(conversationId) });
                                  qc.invalidateQueries({ queryKey: assistantKeys.skills });
                                }} />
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
              </div>
            )}
            <div ref={spacerRef} aria-hidden />
          </div>
        </div>
        <JumpToLatest show={behind} onClick={() => toEnd()} />
      </div>

      {!empty && (
        <div className="border-t border-border bg-background">
          <div className="mx-auto w-full max-w-3xl px-6 py-3">{composer}</div>
        </div>
      )}
    </div>
  );
}
