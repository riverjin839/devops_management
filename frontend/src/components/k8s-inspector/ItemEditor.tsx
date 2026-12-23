// K8S 인스펙터 ▸ 항목 상세 — 영역·대상·그룹·실행기별 명령(파일 가져오기)·통과 조건·시험 실행.
// 처음엔 보기 상태로 전부 잠겨 있고 「수정」을 눌러야 고친다. 이 항목에 해당하지 않는 칸은 숨기지 않고 `NotApplicable` 로 잠근다.
// 저장 전에 서버 검사(`/inspector/items/validate`)를 그대로 보여 준다 — 쓰기 명령·변경 모듈·허용 안 된 import 는 저장 불가.
import { useState, type DragEvent, type ReactNode } from 'react';
import { Check, FileText, FlaskConical, Pencil, RotateCcw, Save, Trash2, Upload, X } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useClusters } from '@/hooks/useCluster';
import { useDeleteInspectorItem, useDropInspectorOverride, useInspectorMeta, useSaveInspectorItem } from '@/hooks/useInspector';
import { inspectorApi } from '@/services/api';
import { cn, formatApiError } from '@/lib/utils';
import { ConfirmDialog, InfoHint, SegTabs, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { BTN, BTN_PRIMARY, LEVEL_TEXT } from '@/components/manager/shared';
import { afterModalClose } from '@/components/service-config/afterModalClose';
import type { InspectorExecutor, InspectorGroup, InspectorItem, InspectorItemInput, InspectorSpec, InspectorTestResult } from '@/types';
import { useSshLogin } from '@/hooks/useSshLogin';
import { BuiltinParams } from './BuiltinParams';
import { OwnMark } from './InspectorCells';
import { AREAS, AREA_LABEL, BLANK, EXECUTORS, EX_LABEL, INPUT, STATUS_LABEL, STATUS_LEVEL, SUBTITLE, toInput } from './inspectorMeta';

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

// 보기 상태에서도 값은 또렷하게 — 공용 입력의 disabled 흐림을 걷고 바탕만 바꾼다.
const VIEW = 'disabled:cursor-default disabled:border-transparent disabled:bg-secondary disabled:opacity-100';
const FIELD = cn(INPUT, VIEW);
// 분절 탭은 고른 것만 또렷하게.
const SEG_VIEW = '[&_button[aria-pressed=true]]:!opacity-100';
const CODE = cn(fieldClass, VIEW, 'w-full p-2 font-mono text-xs leading-5');

const chipClass = (on: boolean) => cn('h-6 rounded-xl border px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
  on ? 'border-primary text-primary' : 'border-border text-muted-foreground enabled:hover:bg-secondary disabled:border-dashed disabled:opacity-50');

function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1', className)}>
      <span className={SUBTITLE}>{label} {hint && <InfoHint text={hint} />}</span>
      {children}
    </div>
  );
}

/** 이 항목에 해당하지 않는 칸. */
function NotApplicable({ label }: { label: string }) {
  return <input className={cn(INPUT, 'border-dashed bg-transparent text-muted-foreground')} value={`${label} — 해당 없음`} disabled readOnly aria-label={label} />;
}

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

export function ItemEditor({ item, groups, clusterId, onSaved, onClose }: {
  item: InspectorItem | null; groups: InspectorGroup[]; clusterId: string;
  onSaved: (key: string) => void; /** 삭제했거나 새 항목을 취소함. */ onClose: () => void;
}) {
  const metaQ = useInspectorMeta();
  const meta = metaQ.data;
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { canOperate, withHint } = useCanOperate(null);
  const toast = useToast();
  const { data: clusters = [] } = useClusters();
  const saveM = useSaveInspectorItem();
  const delM = useDeleteInspectorItem();
  const dropM = useDropInspectorOverride(clusterId);
  // 이미 이 클러스터만 다른 항목은 이 클러스터의 값만 고친다. 내장 판정기의 기준 값은 자기 칸에서 범위를 고른다.
  const [scope, setScope] = useState<'all' | 'one'>('all');
  const [deleting, setDeleting] = useState(false);
  const [draft, setD] = useState<InspectorItemInput>(item ? toInput(item) : BLANK);
  const [editing, setEditing] = useState(!item);
  const d = editing || !item ? draft : toInput(item);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [errors, setErrors] = useState<string[] | null>(null);
  const [test, setTest] = useState<InspectorTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const { username: sshUser, setUsername: setSshUser, password: sshPw, setPassword: setSshPw } = useSshLogin();

  const ex = d.executor;
  const builtin = ex === 'python' && !!d.spec.builtin;
  const sshEx = ex === 'bash' || ex === 'ansible';
  const onlyHere = !!item?.own || (scope === 'one' && !builtin);
  const canScope = editing && !!item && !item.own && !!clusterId && !builtin && (!item.clusterIds.length || item.clusterIds.includes(clusterId));
  const lockedPy = ex === 'python' && !builtin && !isAdmin;
  const needArg = !!meta?.argParses.includes(d.parse);
  const noExpected = !!meta?.noExpectedOps.includes(d.op);
  const parseLabel = meta?.parses.find((p) => p.value === d.parse)?.label ?? d.parse;
  const opLabel = meta?.ops.find((o) => o.value === d.op)?.label ?? d.op;
  const condition = builtin ? '판정기 결과' : `${parseLabel}${needArg && d.parseArg ? `(${d.parseArg})` : ''} ${opLabel}${noExpected ? '' : ` ${d.expected ?? ''}`}`;
  const builtinLabel = (b: string) => { const label = meta?.builtinFields.find((x) => x.key === b)?.label; return label ? `${label} (${b})` : b; };
  const set = (patch: Partial<InspectorItemInput>) => { setD((p) => ({ ...p, ...patch })); setErrors(null); };
  const setSpec = (s: InspectorSpec) => set({ spec: s });
  const setExecutor = (next: InspectorExecutor) => {
    set({
      executor: next, spec: {}, target: next === 'k8s_api' ? 'cluster' : next === 'python' ? d.target : 'node',
      parse: next === 'k8s_api' ? 'json_path' : d.parse,
    });
    setFile(null);
  };
  const busy = saveM.isPending || delM.isPending || dropM.isPending;

  const validate = async (body: InspectorItemInput) => {
    try {
      const r = await inspectorApi.validateItems([body]);
      setErrors(r.data.items[0]?.errors ?? []);
    } catch (e) {
      setErrors([formatApiError(e)]);
    }
  };

  const loadFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 200_000) { toast.error('파일 가져오기 실패', `${f.name} — 200KB 를 넘습니다`); return; }
    const spec = fromFile(ex, await f.text());
    const next = { ...d, spec };
    setD(next);
    setFile({ name: f.name, size: f.size });
    await validate(next);
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); if (editing && !lockedPy) void loadFile(e.dataTransfer.files[0]); };

  const edit = () => { if (item) setD(toInput(item)); setScope('all'); setTest(null); setEditing(true); };
  const cancel = () => {
    if (!item) { onClose(); return; }
    setErrors(null); setFile(null); setTest(null); setEditing(false);
  };
  const save = () => {
    saveM.mutate({ key: item?.key, body: d, onlyCluster: onlyHere ? clusterId : undefined }, {
      onSuccess: (saved) => { toast.success(`${saved.title} 저장`); setErrors(null); setFile(null); setEditing(false); onSaved(saved.key); },
      onError: (e) => { const msg = formatApiError(e); setErrors(msg.split('; ')); toast.error('항목 저장 실패', msg); },
    });
  };
  // mutate 콜백은 목록이 갱신돼 이 화면이 사라지면 불리지 않으므로 끝을 직접 기다린다.
  const remove = async () => {
    if (!item) return;
    try {
      await delM.mutateAsync(item.key);
      setDeleting(false);
      toast.success(`${item.title} 삭제`);
      afterModalClose(onClose);
    } catch (e) {
      toast.error('항목 삭제 실패', formatApiError(e));
    }
  };
  const dropOwn = () => {
    if (!item) return;
    dropM.mutate({ kind: 'item', key: item.key }, {
      onSuccess: () => { toast.success(`${item.title} 공통 값으로 되돌림`); setEditing(false); },
      onError: (e) => toast.error('공통 값으로 되돌리지 못함', formatApiError(e)),
    });
  };
  const runTest = async () => {
    if (!clusterId) return;
    setTesting(true);
    setTest(null);
    try {
      const ssh = sshEx && sshPw ? { username: sshUser, port: 22, password: sshPw, useSudo: true } : null;
      setTest((await inspectorApi.test(clusterId, { item: d, ssh })).data.result);
    } catch (e) {
      toast.error('시험 실행 실패', formatApiError(e));
    } finally {
      setTesting(false);
    }
  };

  const valid = !!d.title.trim() && (builtin || !!specText(ex, d.spec).trim());

  return (
    <MacCard title={item ? '항목 상세' : '새 항목'} titleExtra={item && <span className="max-w-48 truncate text-xs"><span className="font-mono text-muted-foreground" title={item.key}>{item.key}</span><OwnMark own={item.own} /></span>}
      rootClassName="flex min-h-0 flex-col" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col"
      actions={editing ? (
        <span className="flex items-center gap-1.5">
          <button type="button" className={BTN} onClick={cancel} disabled={busy}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={save}
            disabled={busy || !valid || !canOperate || lockedPy || (errors !== null && errors.length > 0)}
            title={!canOperate ? withHint('저장') : lockedPy ? 'Python 코드 항목은 관리자 전용' : errors?.length ? `저장 불가 — ${errors[0]}` : undefined}>
            <Save className="h-4 w-4" aria-hidden />저장
          </button>
        </span>
      ) : (
        <span className="flex items-center gap-1.5">
          {item?.own && (
            <button type="button" className={BTN} onClick={dropOwn} disabled={!canOperate || busy} title={withHint('이 클러스터만의 값을 지우고 공통 값을 따릅니다')}>
              <RotateCcw className="h-4 w-4" aria-hidden />공통 값으로
            </button>
          )}
          <button type="button" className={BTN} onClick={edit} disabled={!canOperate || lockedPy || !!item?.own?.removed}
            title={!canOperate ? withHint('수정') : lockedPy ? 'Python 코드 항목은 관리자 전용' : item?.own?.removed ? '이 클러스터에서 쓰지 않는 항목' : undefined}>
            <Pencil className="h-4 w-4" aria-hidden />수정
          </button>
        </span>
      )}>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <ConfirmDialog open={deleting} danger title={`${item?.title ?? ''} 항목 삭제`} description="모든 그룹에서 빠지고 최근 결과도 지웁니다." confirmLabel="삭제"
        busy={delM.isPending} onConfirm={() => void remove()} onCancel={() => setDeleting(false)} />
      <fieldset disabled={!editing} className="min-w-0 space-y-4" aria-label="항목 설정">
        {canScope && (
          <Field label="저장 범위" hint="「이 클러스터」로 저장하면 공통 값과 다른 칸만 이 클러스터에 따로 적용되고, 나머지는 공통 값을 따릅니다.">
            <div><SegTabs label="저장 범위" value={scope} onChange={setScope} options={[['all', '공통'], ['one', '이 클러스터']] as const} /></div>
          </Field>
        )}
        <Field label="이름"><input className={FIELD} value={d.title} onChange={(e) => set({ title: e.target.value })} aria-label="이름" /></Field>
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <Field label="영역">
            <select className={FIELD} value={d.area} onChange={(e) => set({ area: e.target.value as InspectorItemInput['area'] })} aria-label="영역">
              {AREAS.map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
            </select>
          </Field>
          <Field label="대상" hint="노드 대상은 노드마다 판정, 클러스터 대상은 한 번. 노드 이름 패턴(쉼표로 여러 개)을 비우면 모든 노드. 클러스터·노드를 고를 수 있는 것은 Python 뿐입니다.">
            <div className="grid grid-cols-2 gap-1.5">
              <select className={FIELD} value={d.target} disabled={ex !== 'python'} onChange={(e) => set({ target: e.target.value as 'node' | 'cluster' })} aria-label="대상 종류">
                <option value="cluster">클러스터</option><option value="node">노드</option>
              </select>
              {d.target === 'node'
                ? <input className={FIELD} placeholder="노드 전체" value={d.nodeGlob ?? ''} onChange={(e) => set({ nodeGlob: e.target.value || null })} aria-label="대상 노드 이름 패턴" />
                : <NotApplicable label="노드" />}
            </div>
          </Field>
        </div>
        <Field label="클러스터" hint="고른 클러스터에서만 실행합니다.">
          {onlyHere ? <NotApplicable label="클러스터 지정" /> : <div className="flex flex-wrap items-center gap-1">
            <SegTabs label="적용 클러스터" className={SEG_VIEW} value={d.clusterIds.length ? 'some' : 'all'} onChange={(v) => set({ clusterIds: v === 'all' ? [] : [clusterId || clusters[0]?.id].filter(Boolean) })}
              options={[['all', '모두'], ['some', '지정']] as const} />
            {d.clusterIds.length > 0 && clusters.map((c) => {
              const on = d.clusterIds.includes(c.id);
              return <button key={c.id} type="button" aria-pressed={on} className={chipClass(on)}
                onClick={() => set({ clusterIds: on ? d.clusterIds.filter((x) => x !== c.id) : [...d.clusterIds, c.id] })}>{c.name}</button>;
            })}
          </div>}
        </Field>
        <Field label="그룹">
          <div className="flex flex-wrap gap-1">
            {groups.map((g) => {
              const on = d.groups.includes(g.key);
              return (
                <button key={g.key} type="button" aria-pressed={on} title={g.hint}
                  onClick={() => set({ groups: on ? d.groups.filter((x) => x !== g.key) : [...d.groups, g.key] })}
                  className={chipClass(on)}>{g.name}</button>
              );
            })}
          </div>
        </Field>

        <div className="space-y-1.5">
          <span className={SUBTITLE}>EXECUTOR <InfoHint text="조회 전용 — 쓰기 명령·변경 모듈은 저장 거부. 공통 설정은 「EXECUTOR」 탭." /></span>
          <div className="flex flex-wrap items-center gap-2">
            <SegTabs label="EXECUTOR" value={ex} onChange={setExecutor} size="md" className={SEG_VIEW} options={EXECUTORS.map((e) => [e, EX_LABEL[e]] as const)} />
            {ex === 'python' && (
              <SegTabs label="Python 방식" className={SEG_VIEW} value={builtin ? 'builtin' : 'source'}
                onChange={(v) => setSpec(v === 'builtin' ? { builtin: meta?.builtins[0] ?? '', params: {} } : { source: '' })}
                options={[['builtin', '내장 판정기'], ['source', '사용자 코드']] as const} />
            )}
          </div>
          {builtin ? (
            <div className="space-y-1.5">
              <select className={FIELD} value={d.spec.builtin} onChange={(e) => setSpec({ builtin: e.target.value, params: {} })} aria-label="내장 판정기">
                {(meta?.builtins ?? []).map((b) => <option key={b} value={b}>{builtinLabel(b)}</option>)}
              </select>
              <BuiltinParams key={`${String(editing)}:${d.spec.builtin}`} spec={d.spec} clusterId={item?.own ? '' : clusterId} onChange={setSpec}
                fields={meta?.builtinFields.find((b) => b.key === d.spec.builtin)?.fields ?? []} inputClass={VIEW} codeClass={CODE} segClass={SEG_VIEW} />
            </div>
          ) : (
            <>
              <div className="flex items-center pt-1">
                <span className={SUBTITLE}>{SPEC_LABEL[ex]} <InfoHint text={SPEC_HINT[ex]} /></span>
                <label className={cn('ml-auto inline-flex h-7 cursor-pointer items-center gap-1 rounded-xl border border-border px-2 text-xs text-foreground hover:bg-secondary focus-within:ring-2 focus-within:ring-ring',
                  (lockedPy || !editing) && 'pointer-events-none opacity-50')} title={`파일 가져오기 (${ACCEPT[ex]}) — 끌어다 놓아도 됨`}>
                  <Upload className="h-3.5 w-3.5" aria-hidden />가져오기
                  <input type="file" accept={ACCEPT[ex]} className="sr-only" aria-label={`${EX_LABEL[ex]} 파일 가져오기`} disabled={lockedPy}
                    onChange={(e) => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              </div>
              {ex === 'k8s_api' ? (
                <div className="space-y-1.5" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
                  <input className={cn(FIELD, 'font-mono text-xs')} value={d.spec.path ?? ''} placeholder={PLACEHOLDER.k8s_api}
                    onChange={(e) => setSpec({ ...d.spec, path: e.target.value })} aria-label="GET 경로" spellCheck={false} />
                  <input className={cn(FIELD, 'font-mono text-xs')} value={d.spec.namePath ?? ''} placeholder="items[*].metadata.name"
                    onChange={(e) => setSpec({ ...d.spec, namePath: e.target.value || undefined })} aria-label="이름 경로" title="여러 값일 때 값마다 붙일 이름(JSON 경로)" spellCheck={false} />
                </div>
              ) : (
                <textarea className={CODE} rows={ex === 'bash' ? 3 : 8} spellCheck={false}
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

        <Field label="통과 조건" hint="출력 해석 → 연산자 → 기준값. 노드 대상은 노드마다 판정하고, 「노드 간 같음」은 다수와 다른 노드를 찾습니다. 내장 판정기는 스스로 판정합니다.">
          {builtin ? <NotApplicable label="해석·연산자·기준값" /> : (
            <>
              <div className="grid grid-cols-[1fr_96px_1fr] gap-1.5">
                <select className={FIELD} value={d.parse} onChange={(e) => set({ parse: e.target.value })} aria-label="출력 해석">
                  {(meta?.parses ?? []).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
                <select className={FIELD} value={d.op} onChange={(e) => set({ op: e.target.value })} aria-label="연산자">
                  {(meta?.ops ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {noExpected ? <NotApplicable label="기준값" />
                  : <input className={FIELD} value={d.expected ?? ''} placeholder="기준값" onChange={(e) => set({ expected: e.target.value })} aria-label="기준값" />}
              </div>
              {needArg ? (
                <input className={cn(FIELD, 'font-mono text-xs')} value={d.parseArg ?? ''} onChange={(e) => set({ parseArg: e.target.value || null })}
                  placeholder={d.parse === 'json_path' || d.parse === 'count' ? 'items[*].status.phase' : d.parse === 'regex' ? '(\\d+)' : '키'} aria-label="해석 인자" spellCheck={false} />
              ) : <NotApplicable label="해석 인자" />}
            </>
          )}
          <p className="rounded-xl bg-secondary/60 px-2 py-1.5 text-xs">
            <span className="font-mono">{condition}</span> <span className="text-muted-foreground">→ 통과 · 아니면 {d.severity === 'fail' ? '실패' : '경고'}</span>
          </p>
        </Field>
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <Field label="심각도" hint="통과 조건에 맞지 않을 때의 판정.">
            <select className={FIELD} value={d.severity} onChange={(e) => set({ severity: e.target.value as 'fail' | 'warn' })} aria-label="심각도">
              <option value="fail">실패</option><option value="warn">경고</option>
            </select>
          </Field>
          <Field label="조치 명령" hint="문제일 때 결과에 보여 주기만 하고 실행하지 않습니다.">
            <input className={cn(FIELD, 'font-mono text-xs')} value={d.remediation ?? ''} onChange={(e) => set({ remediation: e.target.value || null })} aria-label="조치 명령" />
          </Field>
        </div>
        <Field label="설명"><input className={FIELD} value={d.hint} onChange={(e) => set({ hint: e.target.value })} aria-label="설명" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="h-4 w-4 accent-primary" />켜짐</label>
      </fieldset>

        {test && (
          <div className="mt-4 space-y-1 rounded-xl border border-border p-2 text-xs" aria-live="polite">
            <p className="flex items-center gap-1.5"><span className={LEVEL_TEXT[STATUS_LEVEL[test.status]]}>{STATUS_LABEL[test.status]}</span> <span className="truncate text-muted-foreground" title={test.value}>{test.value}</span></p>
            {test.samples.map((s) => (
              <p key={s.name} className="flex gap-2"><span className="shrink-0 text-muted-foreground">{s.name}</span>
                <span className={cn('truncate font-mono', s.error && 'text-status-critical')} title={s.error ?? s.output}>{s.error ?? (s.output || '(빈 출력)')}</span></p>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-1.5 border-t border-border px-4 py-3">
        {sshEx ? (
          <div className="grid grid-cols-[96px_1fr] gap-1.5">
            <input className={INPUT} value={sshUser} onChange={(e) => setSshUser(e.target.value)} aria-label="시험 SSH 계정" />
            <input className={INPUT} type="password" value={sshPw} onChange={(e) => setSshPw(e.target.value)} placeholder="시험용 SSH 비밀번호" aria-label="시험 SSH 비밀번호" autoComplete="current-password" />
          </div>
        ) : <NotApplicable label="시험용 SSH" />}
        <div className="flex gap-1.5">
          <button type="button" className={BTN} onClick={() => void runTest()} disabled={!clusterId || testing || !canOperate || lockedPy}
            title={!clusterId ? '클러스터를 고르세요' : !canOperate ? withHint('시험') : '선택한 클러스터에 실행만 하고 저장하지 않습니다'}>
            <FlaskConical className="h-4 w-4" aria-hidden />{testing ? '시험 중' : '시험'}
          </button>
          {item && editing && !onlyHere && (
            <button type="button" className={cn(BTN, 'ml-auto text-status-critical')} onClick={() => setDeleting(true)} disabled={busy || !canOperate || (!!item.spec.source && !isAdmin)}
              title={!canOperate ? withHint('삭제') : undefined}>
              <Trash2 className="h-4 w-4" aria-hidden />삭제
            </button>
          )}
        </div>
      </div>
    </MacCard>
  );
}
