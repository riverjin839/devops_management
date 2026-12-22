// K8S 인스펙터 ▸ 항목 편집기 — 영역·대상·그룹·실행기별 명령(파일 가져오기)·통과 조건·시험 실행.
// 저장 전에 서버 검사(`/inspector/items/validate`)를 그대로 보여 준다 — 쓰기 명령·변경 모듈·허용 안 된 import 는 저장 불가.
import { useState, type DragEvent } from 'react';
import { Check, FileText, FlaskConical, Save, Trash2, Upload, X } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useDeleteInspectorItem, useInspectorMeta, useSaveInspectorItem } from '@/hooks/useInspector';
import { inspectorApi } from '@/services/api';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint, SegTabs, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_PRIMARY, LEVEL_TEXT } from '@/components/manager/shared';
import type { InspectorExecutor, InspectorGroup, InspectorItem, InspectorItemInput, InspectorSpec, InspectorTestResult } from '@/types';
import { useSshLogin } from '@/hooks/useSshLogin';
import { AREAS, AREA_LABEL, BLANK, EXECUTORS, EX_LABEL, INPUT, LABEL, MONO, STATUS_LABEL, STATUS_LEVEL, toInput } from './inspectorMeta';

const ACCEPT: Record<InspectorExecutor, string> = { bash: '.sh,.bash,.txt', ansible: '.yml,.yaml', python: '.py', k8s_api: '.json,.yaml,.yml,.txt' };
const SPEC_LABEL: Record<InspectorExecutor, string> = { bash: '명령', ansible: '작업(YAML)', python: '코드', k8s_api: 'GET 경로' };
const SPEC_HINT: Record<InspectorExecutor, string> = {
  bash: '노드마다 SSH 로 실행하는 조회 명령. 쓰기·변경 명령(rm·systemctl restart·sysctl -w·파일 리다이렉트 …)은 저장 거부.',
  ansible: '읽기 모듈(command·shell·setup·stat·slurp·package_facts·service_facts·getent·find·uri GET …)만. 마지막 작업 결과(stdout 또는 결과 JSON)로 판정.',
  python: 'PEP 워커에서 check(ctx) 를 실행. ctx = {cluster, params, nodes}. 반환값(문자열·숫자·dict)으로 판정. 허용 import 만, 편집은 관리자.',
  k8s_api: 'API 서버에 GET 만 보냅니다(Secret·토큰·proxy 경로 금지). 응답 JSON 을 JSON 경로로 판정.',
};
const PLACEHOLDER: Record<InspectorExecutor, string> = {
  bash: "cat /proc/sys/vm/swappiness",
  ansible: '- name: kernel\n  ansible.builtin.command: uname -r\n  changed_when: false',
  python: "import json\n\ndef check(ctx):\n    return len(ctx['nodes'])",
  k8s_api: '/api/v1/nodes',
};

const specText = (ex: InspectorExecutor, s: InspectorSpec) =>
  ex === 'bash' ? s.command ?? '' : ex === 'ansible' ? s.tasks ?? '' : ex === 'python' ? s.source ?? '' : s.path ?? '';

/** 가져온 파일 → 실행기 명령 칸. K8S API 는 JSON·YAML 의 path(없으면 첫 줄). */
function fromFile(ex: InspectorExecutor, text: string): InspectorSpec {
  if (ex === 'bash') return { command: text.replace(/^#!.*\n/, '').trim() };
  if (ex === 'ansible') return { tasks: text };
  if (ex === 'python') return { source: text };
  try {
    const j = JSON.parse(text) as { path?: string; namePath?: string; name_path?: string };
    if (j.path) return { path: j.path, namePath: j.namePath ?? j.name_path };
  } catch { /* YAML·한 줄 */ }
  const m = /^\s*path:\s*(\S+)/m.exec(text);
  return { path: (m ? m[1] : text.split('\n').find((l) => l.trim()) ?? '').trim() };
}

export function ItemEditor({ item, groups, clusterId, onSaved, onDeleted }: {
  item: InspectorItem | null; groups: InspectorGroup[]; clusterId: string;
  onSaved: (key: string) => void; onDeleted: () => void;
}) {
  const metaQ = useInspectorMeta();
  const meta = metaQ.data;
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { canOperate, withHint } = useCanOperate(null);
  const toast = useToast();
  const saveM = useSaveInspectorItem();
  const delM = useDeleteInspectorItem();
  const [d, setD] = useState<InspectorItemInput>(item ? toInput(item) : BLANK);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [errors, setErrors] = useState<string[] | null>(null);
  const [test, setTest] = useState<InspectorTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const { username: sshUser, setUsername: setSshUser, password: sshPw, setPassword: setSshPw } = useSshLogin();

  const ex = d.executor;
  const builtin = ex === 'python' && !!d.spec.builtin;
  const lockedPy = ex === 'python' && !builtin && !isAdmin;
  const needArg = !!meta?.argParses.includes(d.parse);
  const noExpected = !!meta?.noExpectedOps.includes(d.op);
  const parseLabel = meta?.parses.find((p) => p.value === d.parse)?.label ?? d.parse;
  const opLabel = meta?.ops.find((o) => o.value === d.op)?.label ?? d.op;
  const condition = builtin ? '판정기 결과' : `${parseLabel}${needArg && d.parseArg ? `(${d.parseArg})` : ''} ${opLabel}${noExpected ? '' : ` ${d.expected ?? ''}`}`;
  const set = (patch: Partial<InspectorItemInput>) => { setD((p) => ({ ...p, ...patch })); setErrors(null); };
  const setSpec = (s: InspectorSpec) => set({ spec: s });
  const setExecutor = (next: InspectorExecutor) => {
    set({
      executor: next, spec: {}, target: next === 'k8s_api' ? 'cluster' : next === 'python' ? d.target : 'node',
      parse: next === 'k8s_api' ? 'json_path' : d.parse,
    });
    setFile(null);
  };
  const busy = saveM.isPending || delM.isPending;

  const validate = async (draft: InspectorItemInput) => {
    try {
      const r = await inspectorApi.validateItems([draft]);
      setErrors(r.data.items[0]?.errors ?? []);
    } catch (e) {
      setErrors([formatApiError(e)]);
    }
  };

  const loadFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 200_000) { toast.error('파일 가져오기 실패', `${f.name} — 200KB 를 넘습니다`); return; }
    const spec = fromFile(ex, await f.text());
    const draft = { ...d, spec };
    setD(draft);
    setFile({ name: f.name, size: f.size });
    await validate(draft);
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); void loadFile(e.dataTransfer.files[0]); };

  const save = () => {
    saveM.mutate({ key: item?.key, body: d }, {
      onSuccess: (saved) => { toast.success(`${saved.title} 저장`); onSaved(saved.key); },
      onError: (e) => { const msg = formatApiError(e); setErrors(msg.split('; ')); toast.error('항목 저장 실패', msg); },
    });
  };
  const remove = () => {
    if (!item) return;
    delM.mutate(item.key, {
      onSuccess: () => { toast.success(`${item.title} 삭제`); onDeleted(); },
      onError: (e) => toast.error('항목 삭제 실패', formatApiError(e)),
    });
  };
  const runTest = async () => {
    if (!clusterId) return;
    setTesting(true);
    setTest(null);
    try {
      const ssh = (ex === 'bash' || ex === 'ansible') && sshPw ? { username: sshUser, port: 22, password: sshPw, useSudo: true } : null;
      setTest((await inspectorApi.test(clusterId, { item: d, ssh })).data.result);
    } catch (e) {
      toast.error('시험 실행 실패', formatApiError(e));
    } finally {
      setTesting(false);
    }
  };

  const valid = !!d.title.trim() && (builtin || !!specText(ex, d.spec).trim());

  return (
    <MacCard title={item ? item.title : '새 항목'} titleExtra={item && <span className="font-mono text-xs text-muted-foreground">{item.key}</span>}
      rootClassName="flex min-h-0 flex-col" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <label className="block space-y-1"><span className={LABEL}>이름</span>
          <input className={INPUT} value={d.title} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1"><span className={LABEL}>영역</span>
            <select className={INPUT} value={d.area} onChange={(e) => set({ area: e.target.value as InspectorItemInput['area'] })}>
              {AREAS.map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
            </select>
          </label>
          <label className="space-y-1"><span className={LABEL}>대상 <InfoHint text="노드 대상은 노드마다 판정, 클러스터 대상은 한 번. 노드 glob(쉼표로 여러 개)을 비우면 모든 노드." /></span>
            {d.target === 'node'
              ? <input className={INPUT} placeholder="노드 전체" value={d.nodeGlob ?? ''} onChange={(e) => set({ nodeGlob: e.target.value || null })} aria-label="대상 노드 glob" />
              : <input className={INPUT} value="클러스터" disabled aria-label="대상" />}
          </label>
        </div>
        <div className="space-y-1">
          <span className={LABEL}>그룹</span>
          <div className="flex flex-wrap gap-1">
            {groups.map((g) => {
              const on = d.groups.includes(g.key);
              return (
                <button key={g.key} type="button" aria-pressed={on} title={g.hint}
                  onClick={() => set({ groups: on ? d.groups.filter((x) => x !== g.key) : [...d.groups, g.key] })}
                  className={cn('rounded-xl border px-2 py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    on ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:bg-secondary')}>{g.name}</button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className={LABEL}>실행기 <InfoHint text="조회 전용 — 쓰기 명령·변경 모듈은 저장 거부. 실행기 공통 설정은 「실행기」 탭." /></span>
          <SegTabs label="실행기" value={ex} onChange={setExecutor} size="md" options={EXECUTORS.map((e) => [e, EX_LABEL[e]] as const)} />
          {ex === 'python' && (
            <div className="flex items-center gap-2 pt-1">
              <SegTabs label="Python 방식" value={builtin ? 'builtin' : 'source'}
                onChange={(v) => setSpec(v === 'builtin' ? { builtin: meta?.builtins[0] ?? '', params: {} } : { source: '' })}
                options={[['builtin', '내장 판정기'], ['source', '사용자 코드']] as const} />
              <label className="ml-auto flex items-center gap-1 text-xs text-foreground font-semibold">대상
                <select className="h-7 rounded-xl border border-border bg-background px-2 text-xs" value={d.target} onChange={(e) => set({ target: e.target.value as 'node' | 'cluster' })}>
                  <option value="cluster">클러스터</option><option value="node">노드</option>
                </select></label>
            </div>
          )}
          {builtin ? (
            <div className="space-y-1.5">
              <select className={INPUT} value={d.spec.builtin} onChange={(e) => setSpec({ ...d.spec, builtin: e.target.value })} aria-label="내장 판정기">
                {(meta?.builtins ?? []).map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
              <div className="space-y-1"><span className={LABEL}>기준 값(JSON)</span>
                <ParamsInput value={d.spec.params ?? {}} onChange={(params) => setSpec({ ...d.spec, params })} />
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center pt-1">
                <span className={LABEL}>{SPEC_LABEL[ex]} <InfoHint text={SPEC_HINT[ex]} /></span>
                <label className={cn('ml-auto inline-flex h-7 cursor-pointer items-center gap-1 rounded-xl border border-border px-2 text-xs text-foreground hover:bg-secondary focus-within:ring-2 focus-within:ring-ring',
                  lockedPy && 'pointer-events-none opacity-50')} title={`파일 가져오기 (${ACCEPT[ex]}) — 끌어다 놓아도 됨`}>
                  <Upload className="h-3.5 w-3.5" aria-hidden />가져오기
                  <input type="file" accept={ACCEPT[ex]} className="sr-only" aria-label={`${EX_LABEL[ex]} 파일 가져오기`} disabled={lockedPy}
                    onChange={(e) => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              </div>
              {ex === 'k8s_api' ? (
                <div className="space-y-1.5" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
                  <input className={cn(INPUT, 'font-mono text-xs')} value={d.spec.path ?? ''} placeholder={PLACEHOLDER.k8s_api}
                    onChange={(e) => setSpec({ ...d.spec, path: e.target.value })} aria-label="GET 경로" spellCheck={false} />
                  <input className={cn(INPUT, 'font-mono text-xs')} value={d.spec.namePath ?? ''} placeholder="items[*].metadata.name"
                    onChange={(e) => setSpec({ ...d.spec, namePath: e.target.value || undefined })} aria-label="이름 경로" title="여러 값일 때 값마다 붙일 이름(JSON 경로)" spellCheck={false} />
                </div>
              ) : (
                <textarea className={cn(MONO, !specText(ex, d.spec) && 'border-dashed')} rows={ex === 'bash' ? 3 : 8} spellCheck={false}
                  value={specText(ex, d.spec)} placeholder={PLACEHOLDER[ex]} disabled={lockedPy} title={lockedPy ? '관리자 전용' : undefined}
                  onDragOver={(e) => e.preventDefault()} onDrop={onDrop} aria-label={SPEC_LABEL[ex]}
                  onChange={(e) => setSpec(ex === 'bash' ? { command: e.target.value } : ex === 'ansible' ? { tasks: e.target.value } : { source: e.target.value })} />
              )}
            </>
          )}
          {(file || errors) && (
            <div className="flex items-center gap-1.5 text-xs">
              {file && <><FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="font-mono text-foreground">{file.name}</span>
                <span className="text-muted-foreground">{(file.size / 1024).toFixed(1)}KB</span></>}
              {errors && (errors.length === 0
                ? <span className="ml-auto inline-flex items-center gap-1 text-muted-foreground"><Check className="h-3.5 w-3.5" aria-hidden />검사 통과</span>
                : <span className="ml-auto inline-flex min-w-0 items-center gap-1 text-status-critical" role="alert" title={errors.join('\n')}>
                  <X className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{errors[0]}{errors.length > 1 ? ` 외 ${errors.length - 1}` : ''}</span></span>)}
            </div>
          )}
        </div>

        {!builtin && (
          <div className="space-y-1">
            <span className={LABEL}>통과 조건 <InfoHint text="출력 해석 → 연산자 → 기준값. 노드 대상은 노드마다 판정하고, 「노드 간 같음」은 다수와 다른 노드를 찾습니다." /></span>
            <div className="grid grid-cols-[1fr_96px_1fr] gap-1.5">
              <select className={INPUT} value={d.parse} onChange={(e) => set({ parse: e.target.value })} aria-label="출력 해석">
                {(meta?.parses ?? []).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
              <select className={INPUT} value={d.op} onChange={(e) => set({ op: e.target.value })} aria-label="연산자">
                {(meta?.ops ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <input className={INPUT} value={noExpected ? '' : d.expected ?? ''} disabled={noExpected} placeholder={noExpected ? '—' : '기준값'}
                onChange={(e) => set({ expected: e.target.value })} aria-label="기준값" />
            </div>
            {needArg && (
              <input className={cn(INPUT, 'font-mono text-xs')} value={d.parseArg ?? ''} onChange={(e) => set({ parseArg: e.target.value || null })}
                placeholder={d.parse === 'json_path' || d.parse === 'count' ? "items[*].status.phase" : d.parse === 'regex' ? '(\\d+)' : '키'} aria-label="해석 인자" spellCheck={false} />
            )}
          </div>
        )}
        <div className="grid grid-cols-[120px_1fr] gap-1.5">
          <select className={INPUT} value={d.severity} onChange={(e) => set({ severity: e.target.value as 'fail' | 'warn' })} aria-label="아니면">
            <option value="fail">아니면 실패</option><option value="warn">아니면 경고</option>
          </select>
          <input className={cn(INPUT, 'font-mono text-xs')} value={d.remediation ?? ''} placeholder="조치 명령(표시만)" onChange={(e) => set({ remediation: e.target.value || null })} aria-label="조치 명령" />
        </div>
        <p className="rounded-xl bg-secondary/60 px-2 py-1.5 text-xs">
          <span className="font-mono">{condition}</span> <span className="text-muted-foreground">→ 통과 · 아니면 {d.severity === 'fail' ? '실패' : '경고'}</span>
        </p>
        <label className="block space-y-1"><span className={LABEL}>설명</span>
          <input className={INPUT} value={d.hint} onChange={(e) => set({ hint: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="accent-primary" />켜짐</label>

        {test && (
          <div className="space-y-1 rounded-xl border border-border p-2 text-xs" aria-live="polite">
            <p className="flex items-center gap-1.5"><span className={LEVEL_TEXT[STATUS_LEVEL[test.status]]}>{STATUS_LABEL[test.status]}</span> <span className="truncate text-muted-foreground" title={test.value}>{test.value}</span></p>
            {test.samples.map((s) => (
              <p key={s.name} className="flex gap-2"><span className="shrink-0 text-muted-foreground">{s.name}</span>
                <span className={cn('truncate font-mono', s.error && 'text-status-critical')} title={s.error ?? s.output}>{s.error ?? (s.output || '(빈 출력)')}</span></p>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-1.5 border-t border-border px-4 py-3">
        {(ex === 'bash' || ex === 'ansible') && (
          <div className="grid grid-cols-[96px_1fr] gap-1.5">
            <input className={INPUT} value={sshUser} onChange={(e) => setSshUser(e.target.value)} aria-label="시험 SSH 계정" />
            <input className={INPUT} type="password" value={sshPw} onChange={(e) => setSshPw(e.target.value)} placeholder="시험용 SSH 비밀번호" aria-label="시험 SSH 비밀번호" autoComplete="current-password" />
          </div>
        )}
        <div className="flex gap-1.5">
          <button type="button" className={BTN} onClick={() => void runTest()} disabled={!clusterId || testing || !canOperate || lockedPy}
            title={!clusterId ? '클러스터를 고르세요' : !canOperate ? withHint('시험') : '선택한 클러스터에 실행만 하고 저장하지 않습니다'}>
            <FlaskConical className="h-4 w-4" aria-hidden />{testing ? '시험 중' : '시험'}
          </button>
          {item && (
            <button type="button" className={cn(BTN, 'text-status-critical')} onClick={remove} disabled={busy || !canOperate || (!!item.spec.source && !isAdmin)}
              title={!canOperate ? withHint('삭제') : undefined}>
              <Trash2 className="h-4 w-4" aria-hidden />삭제
            </button>
          )}
          <button type="button" className={cn(BTN_PRIMARY, 'ml-auto')} onClick={save}
            disabled={busy || !valid || !canOperate || lockedPy || (errors !== null && errors.length > 0)}
            title={!canOperate ? withHint('저장') : lockedPy ? 'Python 코드 항목은 관리자 전용' : errors?.length ? `저장 불가 — ${errors[0]}` : undefined}>
            <Save className="h-4 w-4" aria-hidden />저장
          </button>
        </div>
      </div>
    </MacCard>
  );
}

function ParamsInput({ value, onChange }: { value: Record<string, unknown>; onChange: (v: Record<string, unknown>) => void }) {
  const [text, setText] = useState(JSON.stringify(value, null, 2));
  const [bad, setBad] = useState(false);
  return (
    <textarea className={cn(MONO, bad && 'border-status-critical')} rows={3} value={text} spellCheck={false} aria-invalid={bad} aria-label="기준 값 JSON"
      onChange={(e) => {
        setText(e.target.value);
        try { onChange(JSON.parse(e.target.value || '{}') as Record<string, unknown>); setBad(false); } catch { setBad(true); }
      }} />
  );
}
