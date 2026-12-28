// 검사 관리 — 노드 인스펙터 검사 정의(DB 행)를 화면에서 보고 고친다(UI-First).
// 좌: 검사 목록(필터 전체·기본·직접 추가·재정의·꺼짐 + 검색, 그룹별) / 가운데: 편집기 / 우: 시험 실행(저장 안 함).
// 저장 범위: 이 클러스터(재정의·전용, operate) | 공통(모든 클러스터, admin). 쓰기 명령은 서버가 저장을 거부한다.
import { useEffect, useMemo, useState } from 'react';
import { Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { ConfirmDialog, EmptyState, ErrorState, InfoHint, LoadingState, SegTabs, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import {
  useDeleteNodeInspectCheck, useNodeInspectChecks, useResetNodeInspectCheck, useSaveNodeInspectCheck,
} from '@/hooks/useNodeInspector';
import { nodeInspectorApi } from '@/services/api';
import { formatApiError, cn } from '@/lib/utils';
import type { NodeInspectCheck } from '@/types';
import { CheckEditor } from './CheckEditor';
import { CheckTestPanel } from './CheckTestPanel';
import type { CheckForm } from './checkForm';
import { GROUP_LABEL, changedInput, emptyForm, formFromCheck, formToInput } from './checkForm';
import type { SshAccess } from './sshAccess';
import { fieldClass } from '@/components/ui/input';

type Filter = 'all' | 'builtin' | 'custom' | 'override' | 'off';
const FILTERS: ReadonlyArray<readonly [Filter, string]> = [
  ['all', '전체'], ['builtin', '기본'], ['custom', '직접 추가'], ['override', '재정의'], ['off', '꺼짐'],
];
const NEW = '__new__';

function matches(c: NodeInspectCheck, f: Filter): boolean {
  if (f === 'builtin') return c.origin !== 'custom';
  if (f === 'custom') return c.origin === 'custom';
  if (f === 'override') return !!c.clusterId;
  if (f === 'off') return !c.enabled;
  return true;
}

function serverErrors(err: unknown): Record<string, string> {
  const detail = (err as { response?: { data?: { detail?: { errors?: Record<string, string> } } } })?.response?.data?.detail;
  return detail && typeof detail === 'object' && detail.errors ? detail.errors : {};
}

export function ChecksManager({ clusterId, clusterName, isAdmin, canOperate, operateHint, nodeNames, ssh, onSshChange }: {
  clusterId: string;
  clusterName: string;
  isAdmin: boolean;
  canOperate: boolean;
  operateHint?: string;
  nodeNames: string[];
  ssh: SshAccess;
  onSshChange: (v: SshAccess) => void;
}) {
  const toast = useToast();
  const checksQ = useNodeInspectChecks(clusterId);
  const save = useSaveNodeInspectCheck();
  const del = useDeleteNodeInspectCheck();
  const reset = useResetNodeInspectCheck();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<CheckForm | null>(null);
  const [scope, setScope] = useState<'cluster' | 'common'>('cluster');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [commandReasons, setCommandReasons] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<null | 'delete' | 'reset'>(null);

  const checks = useMemo(() => checksQ.data ?? [], [checksQ.data]);
  const check = selected && selected !== NEW ? checks.find((c) => c.checkId === selected) ?? null : null;
  const isNew = selected === NEW;

  // 고를 때·저장으로 정의가 바뀔 때만 폼을 그 검사로 맞춘다 — 백그라운드 재조회(창 포커스 등)가 편집 중인 내용을
  // 지우지 않게 객체가 아니라 (id·범위·수정 시각)으로 본다.
  const checkKey = check ? `${check.checkId}|${check.clusterId ?? ''}|${check.updatedAt ?? ''}` : '';
  useEffect(() => {
    setErrors({});
    setCommandReasons([]);
    if (isNew) {
      setForm(emptyForm());
      setScope('cluster');
    } else if (check) {
      setForm(formFromCheck(check));
      setScope(check.clusterId ? 'cluster' : (isAdmin ? 'common' : 'cluster'));
    } else {
      setForm(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- check 객체가 아니라 checkKey 로 맞춘다(위 주석)
  }, [checkKey, isNew, isAdmin]);

  // 처음 열면 첫 검사를 고른다.
  useEffect(() => {
    if (!selected && checks.length) setSelected(checks[0].checkId);
  }, [checks, selected]);

  // 입력 중 검증(서버 규칙 하나 — 쓰기 명령은 「저장 불가」로 바로 보인다).
  const fullInput = useMemo(() => (form ? formToInput(form) : null), [form]);
  useEffect(() => {
    if (!fullInput) return;
    const t = window.setTimeout(() => {
      nodeInspectorApi.validateCheck(fullInput.input).then(({ data }) => {
        const errs = { ...data.errors };
        if (!isAdmin && check?.hasCommand) delete errs.command; // 원문을 모르는 사람에게 명령 오류는 의미 없음
        if (fullInput.paramsError) errs.params = fullInput.paramsError;
        setErrors(errs);
        setCommandReasons(data.commandReasons ?? []);
      }).catch(() => { /* 검증 실패는 저장 때 다시 본다 */ });
    }, 400);
    return () => window.clearTimeout(t);
  }, [fullInput, isAdmin, check?.hasCommand]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return checks.filter((c) => matches(c, filter)
      && (!q || c.checkId.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)));
  }, [checks, filter, query]);
  const grouped = useMemo(() => {
    const out = new Map<string, NodeInspectCheck[]>();
    for (const c of filtered) out.set(c.group, [...(out.get(c.group) ?? []), c]);
    return [...out.entries()];
  }, [filtered]);

  const draft = form && check ? changedInput(form, check, isAdmin) : null;
  const dirty = isNew || (!!draft && Object.keys(draft).length > 0);
  const scopeTarget = scope === 'cluster' ? clusterId : null;
  const canWrite = scope === 'common' ? isAdmin : canOperate;
  const writeHint = scope === 'common' && !isAdmin ? '공통 정의는 관리자만 고칠 수 있습니다' : operateHint;
  const blocking = Object.keys(errors).length > 0 || commandReasons.length > 0;

  const onSave = async () => {
    if (!form || !fullInput) return;
    if (fullInput.paramsError) { setErrors((e) => ({ ...e, params: fullInput.paramsError as string })); return; }
    try {
      const saved = await save.mutateAsync(isNew
        ? { mode: 'create', checkId: fullInput.input.checkId ?? '', body: fullInput.input, clusterId: scopeTarget }
        : { mode: 'update', checkId: check?.checkId ?? '', body: draft ?? {}, clusterId: scopeTarget });
      toast.success(isNew ? `검사 ${saved.checkId} 추가` : scopeTarget && !check?.clusterId
        ? `${saved.checkId} — ${clusterName} 에서 재정의` : `${saved.checkId} 저장`);
      setSelected(saved.checkId);
    } catch (e) {
      setErrors((prev) => ({ ...prev, ...serverErrors(e) }));
      toast.error('저장하지 못했습니다', formatApiError(e));
    }
  };

  const onDelete = async () => {
    if (!check) return;
    try {
      const r = await del.mutateAsync({ checkId: check.checkId, clusterId: check.clusterId ? clusterId : null });
      toast.success(r.kind === 'override' ? `${check.checkId} 재정의 해제 — 공통 정의로 돌아감` : `${check.checkId} 삭제`);
      if (r.kind !== 'override') setSelected(null);
    } catch (e) {
      toast.error('지우지 못했습니다', formatApiError(e));
    } finally {
      setConfirm(null);
    }
  };

  const onReset = async () => {
    if (!check) return;
    try {
      await reset.mutateAsync(check.checkId);
      toast.success(`${check.checkId} 기본값으로 되돌림`);
    } catch (e) {
      toast.error('되돌리지 못했습니다', formatApiError(e));
    } finally {
      setConfirm(null);
    }
  };

  if (checksQ.isLoading) return <LoadingState />;
  if (checksQ.isError) {
    return <ErrorState error={checksQ.error} title="검사 정의를 불러오지 못했습니다" onRetry={() => { void checksQ.refetch(); }} />;
  }

  const deleteLabel = check?.clusterId ? (check.overridesCommon ? '재정의 해제' : '삭제') : '삭제';
  const canDelete = !!check && (check.clusterId ? canOperate : (isAdmin && check.origin === 'custom'));
  const canReset = !!check && !check.clusterId && check.origin !== 'custom' && isAdmin;
  const btn = 'inline-flex items-center gap-1.5 rounded-xl border border-border px-2.5 py-1 text-xs text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-[300px_minmax(0,1fr)_380px] xl:h-[calc(100vh-var(--topbar-h)-10rem)] xl:min-h-[560px]">
      {/* 좌: 검사 목록 */}
      <MacCard title="검사 목록" rootClassName="min-w-0 flex flex-col xl:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0"
        actions={(
          <button type="button" onClick={() => setSelected(NEW)} disabled={!canOperate}
            title={operateHint ?? '직접 추가 검사 만들기'} aria-label={operateHint ? `검사 추가 — ${operateHint}` : '검사 추가'} className={btn}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> 추가
          </button>
        )}>
        <div className="space-y-2 border-b border-border px-3 py-2">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="검사 id·제목 검색"
            aria-label="검사 검색" className={cn(fieldClass, 'w-full h-8 px-3 text-sm')} />
          <SegTabs label="검사 목록 필터" value={filter} onChange={setFilter} options={FILTERS} />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto py-1">
          {grouped.length === 0 ? (
            <EmptyState title="해당하는 검사가 없습니다" compact
              description="검색어나 필터를 바꾸거나 「추가」로 검사를 만드세요."
              action={query || filter !== 'all'
                ? { label: '필터 지우기', variant: 'secondary', onClick: () => { setQuery(''); setFilter('all'); } }
                : undefined} />
          ) : grouped.map(([group, items]) => (
            <div key={group} className="py-1">
              <p className="px-3 py-1 text-xs text-muted-foreground">{GROUP_LABEL[group] ?? group}</p>
              {items.map((c) => {
                const on = c.checkId === selected;
                return (
                  <button key={c.checkId} type="button" onClick={() => setSelected(c.checkId)} aria-pressed={on}
                    title={c.title}
                    className={`flex w-full flex-col items-start gap-0.5 px-3 py-1.5 text-left hover:bg-secondary/60 ${on ? 'bg-secondary' : ''}`}>
                    <span className={`w-full truncate font-mono text-xs ${c.enabled ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{c.checkId}</span>
                    <span className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                      {c.origin === 'custom' && <span className="rounded border border-border px-1">직접 추가</span>}
                      {c.clusterId && <span className="rounded border border-border px-1">{c.overridesCommon ? '재정의' : '이 클러스터'}</span>}
                      {c.sources.includes('ssh') && <span className="rounded border border-border px-1">SSH</span>}
                      {!c.enabled && <span className="rounded border border-border px-1">꺼짐</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </MacCard>

      {/* 가운데: 편집기 */}
      <MacCard title={isNew ? '새 검사' : (check?.checkId ?? '검사')}
        titleExtra={check ? <InfoHint text={`${check.title}${check.updatedBy ? ` · 마지막 수정 ${check.updatedBy}` : ''}`} /> : undefined}
        rootClassName="min-w-0 flex flex-col xl:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0"
        actions={check && (
          <span className="flex items-center gap-1.5">
            {canReset && (
              <button type="button" className={btn} onClick={() => setConfirm('reset')}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden /> 기본값으로
              </button>
            )}
            {(check.clusterId || check.origin === 'custom') && (
              <button type="button" className={btn} onClick={() => setConfirm('delete')} disabled={!canDelete}
                title={canDelete ? deleteLabel : (check.clusterId ? operateHint : '공통 검사는 관리자만 지울 수 있습니다')}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden /> {deleteLabel}
              </button>
            )}
          </span>
        )}>
        {!form ? (
          <EmptyState title="검사를 고르세요" description="왼쪽 목록에서 검사를 고르거나 추가하세요." />
        ) : (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
              <CheckEditor form={form} onChange={setForm} check={check} isNew={isNew} isAdmin={isAdmin}
                errors={errors} commandReasons={commandReasons} readOnly={!canOperate && !isAdmin} />
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
              <SegTabs label="저장 범위" value={scope} onChange={(v) => { if (!check?.clusterId) setScope(v); }}
                options={[
                  ['cluster', `이 클러스터 (${clusterName})`, '이 클러스터에서만 — 공통 정의를 가린다'],
                  ['common', '공통', isAdmin ? '모든 클러스터' : '관리자만'],
                ] as const} />
              {check?.clusterId && <span className="text-xs text-muted-foreground">{check.overridesCommon ? '이 클러스터 재정의' : '이 클러스터 전용'}</span>}
              <button type="button" onClick={() => { void onSave(); }}
                disabled={!dirty || !canWrite || blocking || save.isPending || (scope === 'common' && !!check?.clusterId)}
                title={!canWrite ? writeHint : blocking ? '입력 오류를 고치세요' : !dirty ? '바뀐 내용이 없습니다' : '저장'}
                aria-label={!canWrite && writeHint ? `저장 — ${writeHint}` : '저장'}
                className="ml-auto inline-flex h-8 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50" aria-busy={save.isPending}>
                <BusyLabel busy={save.isPending}><Save className="h-4 w-4" aria-hidden /> {isNew ? '추가' : '저장'}</BusyLabel>
              </button>
            </div>
          </>
        )}
      </MacCard>

      {/* 우: 시험 실행 */}
      <MacCard title="시험 실행" titleExtra={<InfoHint text="이 검사 하나만 실제로 돌려 본다. 결과는 저장하지 않는다(실행 기록·이력 없음). 저장 전 편집 내용으로 시험할 수 있다." />}
        rootClassName="min-w-0 flex flex-col xl:min-h-0" bodyPadding="px-4 py-3" className="flex-1 min-h-0 overflow-y-auto">
        {form && (check || isNew) ? (
          <CheckTestPanel key={selected ?? ''} clusterId={clusterId} checkId={form.checkId.trim()}
            draft={isNew ? fullInput?.input ?? null : (dirty ? draft : null)}
            isSsh={form.fact.startsWith('ssh.')} isCross={form.scope === 'cross'} nodeNames={nodeNames}
            ssh={ssh} onSshChange={onSshChange} canRun={canOperate && !blocking}
            disabledReason={!canOperate ? operateHint : '입력 오류를 고치세요'} />
        ) : (
          <EmptyState title="검사를 고르세요" compact />
        )}
      </MacCard>

      <ConfirmDialog open={confirm === 'delete'} danger title={`${check?.checkId ?? ''} ${deleteLabel}`}
        description={check?.clusterId
          ? (check.overridesCommon ? `${clusterName} 의 재정의를 지우고 공통 정의로 되돌립니다.` : `${clusterName} 전용 검사를 지웁니다.`)
          : '공통 직접 추가 검사를 지웁니다. 같은 id 의 클러스터 재정의도 함께 지웁니다.'}
        confirmLabel={deleteLabel} busy={del.isPending} onConfirm={() => { void onDelete(); }} onCancel={() => setConfirm(null)} />
      <ConfirmDialog open={confirm === 'reset'} title={`${check?.checkId ?? ''} 기본값으로 되돌리기`}
        description="공통 정의를 기본 검사 값으로 되돌립니다. 클러스터 재정의는 그대로 둡니다."
        confirmLabel="되돌리기" busy={reset.isPending} onConfirm={() => { void onReset(); }} onCancel={() => setConfirm(null)} />
    </div>
  );
}
