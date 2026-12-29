// 작업 편집 — EXECUTOR 별 입력, 기준 값({이름}), 대상 범위, 사전·사후 점검(인스펙터 항목).
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { SegTabs, useToast } from '@/components/common';
import { BTN, BTN_ICON, BTN_PRIMARY } from '@/components/manager/shared';
import { fieldClass } from '@/components/ui/input';
import { useSaveInjectorJob } from '@/hooks/useInjector';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { InjectorExecutor, InjectorJobInput, InjectorMeta, InjectorRisk, InjectorRole, InjectorSpec } from '@/types';
import { NODE_EXECUTORS, RISK_LABEL, ROLE_LABEL } from './injectorMeta';
import { NodePicker } from './NodePicker';

// 보기 상태(disabled)에서도 명령·값이 읽혀야 한다.
const INPUT = cn(fieldClass, 'h-8 px-2.5 disabled:opacity-100');
const WIDE = cn(INPUT, 'w-full');
const MONO = cn(fieldClass, 'w-full p-2 font-mono text-xs leading-5 disabled:opacity-100');

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (<><dt title={hint}>{label}</dt><dd className="min-w-0">{children}</dd></>);
}

function Checks({ label, hint, value, checks, onChange, disabled }: {
  label: string; hint: string; value: string[]; checks: InjectorMeta['checks']; onChange: (v: string[]) => void; disabled: boolean;
}) {
  const title = (k: string) => checks.find((c) => c.key === k)?.title ?? k;
  return (
    <Row label={label} hint={hint}>
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((k) => (
          <span key={k} className="inline-flex h-7 items-center gap-1 rounded-xl border border-border px-2 text-sm">
            {title(k)}
            {!disabled && <button type="button" aria-label={`${title(k)} 빼기`} onClick={() => onChange(value.filter((x) => x !== k))}><X className="h-3.5 w-3.5" aria-hidden /></button>}
          </span>
        ))}
        {!disabled && (
          <select className={cn(INPUT, 'max-w-56')} value="" aria-label={`${label} 추가`} onChange={(e) => onChange([...value, e.target.value])}>
            <option value="">+ 항목</option>
            {checks.filter((c) => !value.includes(c.key)).map((c) => <option key={c.key} value={c.key}>{c.title}</option>)}
          </select>
        )}
      </div>
    </Row>
  );
}

export function JobForm({ clusterId, jobId, initial, meta, editable, onSaved, onCancel }: {
  clusterId: string; jobId?: string; initial: InjectorJobInput; meta: InjectorMeta; editable: boolean;
  onSaved: (id: string) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [picking, setPicking] = useState(false);
  const saveM = useSaveInjectorJob(clusterId);
  const toast = useToast();
  const set = (patch: Partial<InjectorJobInput>) => setDraft((d) => ({ ...d, ...patch }));
  const spec = (patch: Partial<InjectorSpec>) => set({ spec: { ...draft.spec, ...patch } });
  const onNodes = NODE_EXECUTORS.includes(draft.executor);
  const text = (key: 'namespace' | 'selector' | 'container' | 'name', label: string) => (
    <Row label={label}><input className={WIDE} value={draft.spec[key] ?? ''} onChange={(e) => spec({ [key]: e.target.value })} disabled={!editable} aria-label={label} /></Row>
  );
  const save = () => saveM.mutate({ id: jobId, body: draft }, {
    onSuccess: (j) => { toast.success(`${j.name} 저장`); onSaved(j.id); },
    onError: (e) => toast.error(`${draft.name || '작업'} 저장 실패`, formatApiError(e)),
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }}>
      <dl className="detail-section px-3 py-2">
        <Row label="작업명"><input className={WIDE} value={draft.name} onChange={(e) => set({ name: e.target.value })} disabled={!editable} required maxLength={100} aria-label="작업명" /></Row>
        <Row label="EXECUTOR">
          <select className={INPUT} value={draft.executor} disabled={!editable} aria-label="EXECUTOR"
            onChange={(e) => set({ executor: e.target.value as InjectorExecutor, spec: e.target.value === 'k8s_api' ? { kind: 'daemonset' } : {} })}>
            {meta.executors.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </Row>
        {onNodes && (
          <Row label="대상">
            <div className="flex flex-wrap items-center gap-2">
              <SegTabs label="대상 범위" value={draft.targetMode} onChange={(v) => { if (editable) set({ targetMode: v, targetRole: v === 'role' ? draft.targetRole ?? 'control-plane' : null }); }}
                options={[['all', '전체 노드', '실행 시점의 모든 노드'], ['role', '역할'], ['pick', '노드 선택']] as const} />
              {draft.targetMode === 'role' && (
                <select className={INPUT} value={draft.targetRole ?? 'control-plane'} disabled={!editable} aria-label="역할" onChange={(e) => set({ targetRole: e.target.value as InjectorRole })}>
                  <option value="control-plane">{ROLE_LABEL['control-plane']}</option><option value="worker">{ROLE_LABEL.worker}</option>
                </select>
              )}
              {draft.targetMode === 'pick' && (
                <>
                  <span className="text-sm font-semibold tabular-nums" title={draft.targetNodes.join(', ')}>{formatNumber(draft.targetNodes.length)}대</span>
                  <span className="truncate font-mono text-xs">{draft.targetNodes.slice(0, 3).join(', ')}{draft.targetNodes.length > 3 ? ' …' : ''}</span>
                  {editable && <button type="button" className={BTN} onClick={() => setPicking(true)}>노드 고르기</button>}
                </>
              )}
            </div>
          </Row>
        )}
        {draft.executor === 'k8s_api' && (
          <>
            <Row label="워크로드" hint="롤링 재시작합니다. server dry-run 이 통과해야 보냅니다.">
              <select className={INPUT} value={draft.spec.kind ?? 'daemonset'} disabled={!editable} aria-label="워크로드 종류" onChange={(e) => spec({ kind: e.target.value })}>
                <option value="daemonset">DaemonSet</option><option value="deployment">Deployment</option><option value="statefulset">StatefulSet</option>
              </select>
            </Row>
            {text('namespace', '네임스페이스')}{text('name', '이름')}
          </>
        )}
        {draft.executor === 'pod_exec' && <>{text('namespace', '네임스페이스')}{text('selector', '라벨 셀렉터')}{text('container', '컨테이너')}</>}
        {draft.executor !== 'k8s_api' && (
          <Row label={draft.executor === 'ansible' ? '작업 YAML' : '명령'} hint="{이름} 은 기준 값으로 바뀝니다. 중간 명령이 실패하면 멈춥니다.">
            <textarea className={MONO} rows={7} disabled={!editable} spellCheck={false} aria-label="명령"
              value={(draft.executor === 'ansible' ? draft.spec.tasks : draft.spec.command) ?? ''}
              onChange={(e) => spec(draft.executor === 'ansible' ? { tasks: e.target.value } : { command: e.target.value })} />
          </Row>
        )}
        {draft.executor !== 'k8s_api' && (
          <Row label="기준 값" hint="명령의 {이름} 자리에 셸 인용해 넣습니다. 비밀번호·토큰은 넣지 않습니다.">
            <div className="space-y-1">
              {draft.params.map((p, i) => (
                <div key={i} className="flex gap-1">
                  <input className={cn(INPUT, 'w-40 font-mono text-xs')} value={p.name} disabled={!editable} aria-label="기준 값 이름"
                    onChange={(e) => set({ params: draft.params.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)) })} />
                  <input className={cn(INPUT, 'min-w-0 flex-1 font-mono text-xs')} value={p.value} disabled={!editable} aria-label={`${p.name} 값`}
                    onChange={(e) => set({ params: draft.params.map((x, n) => (n === i ? { ...x, value: e.target.value } : x)) })} />
                  {editable && <button type="button" className={BTN_ICON} aria-label={`${p.name} 삭제`} onClick={() => set({ params: draft.params.filter((_, n) => n !== i) })}><X className="h-4 w-4" aria-hidden /></button>}
                </div>
              ))}
              {editable && <button type="button" className={BTN} onClick={() => set({ params: [...draft.params, { name: '', value: '' }] })}><Plus className="h-4 w-4" aria-hidden />값</button>}
            </div>
          </Row>
        )}
        {onNodes && (
          <Row label="동시 실행" hint="한 번에 실행할 노드 수. Ansible 은 1대씩 실행합니다.">
            <div className="flex flex-wrap items-center gap-3">
              <input className={cn(INPUT, 'w-20')} type="number" min={1} max={50} value={draft.parallel} disabled={!editable || draft.executor === 'ansible'} onChange={(e) => set({ parallel: Number(e.target.value) || 1 })} aria-label="동시 실행" />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={draft.stopOnFail} disabled={!editable} onChange={(e) => set({ stopOnFail: e.target.checked })} />실패하면 중단</label>
            </div>
          </Row>
        )}
        <Row label="제한 시간" hint="대상 1개 기준(10~7200초)">
          <input className={cn(INPUT, 'w-28')} type="number" min={10} max={7200} value={draft.timeout} disabled={!editable} onChange={(e) => set({ timeout: Number(e.target.value) || 600 })} aria-label="제한 시간" />
        </Row>
        <Row label="위험" hint="정기 실행은 「낮음」만 됩니다.">
          <select className={INPUT} value={draft.risk} disabled={!editable} aria-label="위험" onChange={(e) => set({ risk: e.target.value as InjectorRisk })}>
            {(Object.keys(RISK_LABEL) as InjectorRisk[]).map((r) => <option key={r} value={r}>{RISK_LABEL[r]}</option>)}
          </select>
        </Row>
        <Checks label="사전 점검" hint="하나라도 실패하면 실행하지 않습니다(인스펙터 항목)." value={draft.preChecks} checks={meta.checks} disabled={!editable} onChange={(preChecks) => set({ preChecks })} />
        <Checks label="사후 확인" hint="실행 뒤 대상에 돌립니다(인스펙터 항목)." value={draft.postChecks} checks={meta.checks} disabled={!editable} onChange={(postChecks) => set({ postChecks })} />
        <Row label="켜짐"><input type="checkbox" className="h-4 w-4 accent-primary" checked={draft.enabled} disabled={!editable} onChange={(e) => set({ enabled: e.target.checked })} aria-label="켜짐" /></Row>
      </dl>
      {editable && (
        <div className="flex justify-end gap-2 px-3 pb-3">
          <button type="button" className={BTN} onClick={onCancel}>취소</button>
          <button type="submit" className={BTN_PRIMARY} disabled={saveM.isPending}>저장</button>
        </div>
      )}
      {picking && <NodePicker clusterId={clusterId} initial={draft.targetNodes} onClose={() => setPicking(false)} onApply={(targetNodes) => set({ targetNodes })} />}
    </form>
  );
}
