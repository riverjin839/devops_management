// 검사 편집기 — 무엇을 읽나(사실·명령·해석) / 판정(연산자·기준·실패 기준·params) / 대상(노드·모드·켜기) / 문장 / 조치.
// 제어형 — 폼 상태는 ChecksManager 가 갖는다(시험 실행이 저장 전 편집 내용을 쓴다).
// 기본 검사는 읽는 방식(사실·명령·해석·범위·연산자·그룹)이 잠겨 있고, SSH 명령 원문은 관리자만 보고 정한다.
import { useId } from 'react';
import type { ReactNode } from 'react';
import { InfoHint, SegTabs, SwitchToggle } from '@/components/common';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { NodeInspectCheck } from '@/types';
import type { CheckForm } from './checkForm';
import {
  EXTRACT_OPTIONS, FAIL_OP_OPTIONS, MODE_OPTIONS, OP_OPTIONS, OPS_NEED_EXPECTED, isLocked,
} from './checkForm';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// 권한·잠김 사유는 문단이 아니라 짧은 태그 + hover(DESIGN_SYSTEM.md §12.12.1).
function ReasonTag({ tag, reason }: { tag: string; reason: string }) {
  return (
    <Tooltip>
      <TooltipTrigger type="button" aria-label={`${tag}: ${reason}`}
        className="inline-flex items-center rounded-xl border border-border px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-primary">
        {tag}
      </TooltipTrigger>
      <TooltipContent className="max-w-[320px]">{reason}</TooltipContent>
    </Tooltip>
  );
}

const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm disabled:opacity-60 disabled:cursor-not-allowed');

function Field({ id, label, hint, error, children, className = '' }: {
  id?: string; label: string; hint?: string; error?: string; children: ReactNode; className?: string;
}) {
  return (
    <div className={className}>
      <div className="mb-1 flex items-center gap-1">
        <label htmlFor={id} className="text-xs text-foreground font-semibold">{label}</label>
        {hint && <InfoHint text={hint} />}
      </div>
      {children}
      {error && <p className="mt-1 text-xs text-status-critical" role="alert">{error}</p>}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="border-t border-border pt-3 first:border-t-0 first:pt-0">
      <fieldset className="space-y-3">
        <legend className="mb-3 flex items-center gap-1 text-sm font-medium text-foreground">{title}{hint && <InfoHint text={hint} />}</legend>
        {children}
      </fieldset>
    </div>
  );
}

export function CheckEditor({ form, onChange, check, isNew, isAdmin, errors, commandReasons, readOnly }: {
  form: CheckForm;
  onChange: (f: CheckForm) => void;
  /** 고치는 검사(새 검사면 null) */
  check: NodeInspectCheck | null;
  isNew: boolean;
  isAdmin: boolean;
  /** 서버 검증 오류 — 필드 이름(camelCase) → 사유 */
  errors: Record<string, string>;
  /** 입력 중인 명령의 금지 사유(쓰기 명령) */
  commandReasons: string[];
  /** 권한이 없으면 전체 읽기 전용 */
  readOnly: boolean;
}) {
  const id = useId();
  const set = (patch: Partial<CheckForm>) => onChange({ ...form, ...patch });
  const locked = (f: keyof CheckForm) => readOnly || isLocked(check, f);
  const ssh = form.fact.startsWith('ssh.');
  const clock = form.extract === 'clock_offset';
  const commandHidden = !isAdmin && !!check?.hasCommand;
  const needsExpected = OPS_NEED_EXPECTED.has(form.op);

  return (
    <div className="space-y-4">
      <Section title="무엇을 읽나" hint={(check?.lockedFields?.length
        ? '기본 검사는 읽는 방식(사실·명령·해석·범위·연산자·그룹)을 바꿀 수 없다. 다르게 읽어야 하면 직접 추가 검사를 만들고 기본 검사를 끈다.'
        : '사실 경로: api.<키>(K8S 노드 정보) · agent.<키>(노드 에이전트) · sysctl:<파라미터>(에이전트 보고) · ssh.<검사 id>(SSH 조회 명령 출력)')
        + (clock ? '\n시계 차이는 조회 명령 없이 수집기가 SSH 접속 때 직접 잰다.' : '')}>
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${id}-cid`} label="검사 id" error={errors.checkId}
            hint="소문자·숫자·밑줄을 점으로 이은 형식(예: custom.my_check). 만든 뒤에는 바꿀 수 없다.">
            <input id={`${id}-cid`} value={form.checkId} disabled={!isNew || readOnly} spellCheck={false}
              onChange={(e) => {
                const v = e.target.value;
                set({ checkId: v, fact: form.fact.startsWith('ssh.') ? `ssh.${v}` : form.fact });
              }} className={`${INPUT} font-mono`} />
          </Field>
          <Field id={`${id}-grp`} label="그룹" error={errors.group} hint="검사 그룹 칩·보고서 묶음(예: os, disk, name, time)">
            <input id={`${id}-grp`} value={form.group} disabled={locked('group')} spellCheck={false}
              onChange={(e) => set({ group: e.target.value })} className={`${INPUT} font-mono`} />
          </Field>
        </div>
        <Field label="범위" error={errors.scope}>
          <SegTabs label="검사 범위" value={form.scope}
            onChange={(v) => !locked('scope') && set({ scope: v, op: v === 'cross' ? 'majority' : (form.op === 'majority' ? 'eq' : form.op) })}
            options={[['local', '노드 단독', '노드마다 기준과 비교'], ['cross', '노드 간', '같은 역할 노드끼리 다수결로 다른 노드를 찾음']] as const} />
        </Field>
        <Field id={`${id}-fact`} label="사실 경로" error={errors.fact}
          hint="SSH 검사는 ssh.<검사 id>. 예: api.kernel · agent.version · sysctl:vm.swappiness">
          <div className="flex gap-2">
            <input id={`${id}-fact`} value={form.fact} disabled={locked('fact')} spellCheck={false}
              onChange={(e) => set({ fact: e.target.value })} className={`${INPUT} font-mono`} />
            {!locked('fact') && !ssh && (
              <button type="button" onClick={() => set({ fact: `ssh.${form.checkId}`, extract: form.extract || 'first_line' })}
                className="shrink-0 rounded-xl border border-border px-2.5 text-xs text-muted-foreground hover:bg-secondary">
                SSH 로 읽기
              </button>
            )}
          </div>
        </Field>
        {ssh && !clock && (
          <>
            <Field id={`${id}-cmd`} label="조회 명령 (SSH)" error={commandReasons.length > 0 ? undefined : errors.command}
              hint="노드마다 묶음 스크립트의 한 구간으로 실행된다. 조회 전용 — 파일 쓰기 리다이렉트(> >>)·rm·systemctl start/stop/restart·sysctl -w·kubeadm 등은 저장할 수 없다. 자리표시자 {peers}(다른 노드 이름) · {paths} · {packages}(params 목록). awk 비교는 < · == 로 쓴다.">
              {commandHidden ? (
                <ReasonTag tag="관리자 전용" reason="SSH 명령 원문은 관리자만 보고 고친다." />
              ) : (
                <textarea id={`${id}-cmd`} value={form.command} disabled={locked('command') || !isAdmin} rows={4}
                  spellCheck={false} onChange={(e) => set({ command: e.target.value })}
                  className={cn(INPUT, 'h-auto py-2', 'font-mono text-xs resize-y')} />
              )}
            </Field>
            {commandReasons.length > 0 && (
              <p role="alert" className="rounded-xl border border-status-critical/30 bg-status-critical/10 px-3 py-2 text-xs text-status-critical">
                쓰기 명령 포함 — 저장 불가: {commandReasons.join(', ')}
              </p>
            )}
            {!isAdmin && isNew && <ReasonTag tag="관리자 전용" reason="새 검사의 SSH 명령은 관리자만 정한다." />}
            <Field id={`${id}-ext`} label="출력 해석" error={errors.extract} hint="명령 출력에서 비교할 값을 뽑는 방식">
              <select id={`${id}-ext`} value={form.extract} disabled={locked('extract')}
                onChange={(e) => set({ extract: e.target.value })} className={INPUT}>
                {EXTRACT_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
          </>
        )}
      </Section>

      <Section title="판정">
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${id}-op`} label="연산자" error={errors.op}>
            <select id={`${id}-op`} value={form.op} disabled={locked('op')} onChange={(e) => set({ op: e.target.value })} className={INPUT}>
              {OP_OPTIONS.filter(([k]) => (form.scope === 'cross') === (k === 'majority'))
                .map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field id={`${id}-exp`} label={form.op === 'glob_deny' ? '금지 목록' : '기준값'} error={errors.expected}
            hint={form.op === 'in' ? '| 로 구분 (예: never|madvise)' : form.op === 'glob_deny' ? '쉼표로 여러 glob (예: 4.18.0-305*, 5.14.0-70*). 비우면 검사하지 않음' : undefined}>
            <input id={`${id}-exp`} value={form.expected} disabled={readOnly || (!needsExpected && form.op !== 'glob_deny')}
              onChange={(e) => set({ expected: e.target.value })} className={`${INPUT} font-mono`} />
          </Field>
        </div>
        <Field label="심각도" error={errors.severity}>
          <SegTabs label="심각도" value={form.severity} onChange={(v) => !readOnly && set({ severity: v })}
            options={[['warn', '경고'], ['fail', '실패']] as const} />
        </Field>
        {form.scope === 'local' && (
          <div className="grid grid-cols-2 gap-3">
            <Field id={`${id}-fop`} label="실패 기준" hint="경고 기준과 별도로 이 조건에 걸리면 실패(예: 디스크 여유 ≤ 5)">
              <select id={`${id}-fop`} value={form.failOp} disabled={readOnly}
                onChange={(e) => set({ failOp: e.target.value })} className={INPUT}>
                {FAIL_OP_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
            <Field id={`${id}-fexp`} label="실패 기준값">
              <input id={`${id}-fexp`} value={form.failExpected} disabled={readOnly || !form.failOp}
                onChange={(e) => set({ failExpected: e.target.value })} className={`${INPUT} font-mono`} />
            </Field>
          </div>
        )}
        <Field id={`${id}-params`} label="params (JSON)" error={errors.params}
          hint="검사별 보조 값 — paths(경로 목록) · packages(명령 목록) · slow_ms(이름 해석 느림 ms) · skew_minor(kubelet 허용 minor 차이) · reference(median|server)·max_uncertainty_ms(시계 차이) · missing:flag · empty_skip">
          <textarea id={`${id}-params`} value={form.paramsText} disabled={readOnly} rows={3} spellCheck={false}
            onChange={(e) => set({ paramsText: e.target.value })} className={cn(INPUT, 'h-auto py-2', 'font-mono text-xs resize-y')} />
        </Field>
      </Section>

      <Section title="대상">
        <Field id={`${id}-glob`} label="대상 노드" error={errors.nodeGlob} hint="비우면 모든 노드. glob, 쉼표로 여러 개 (예: gpu-*)">
          <input id={`${id}-glob`} value={form.nodeGlob} disabled={readOnly} placeholder="전체"
            onChange={(e) => set({ nodeGlob: e.target.value })} className={`${INPUT} font-mono`} />
        </Field>
        <Field label="모드" error={errors.modes}>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="검사할 모드">
            {MODE_OPTIONS.map(([k, l]) => {
              const on = form.modes.includes(k);
              return (
                <button key={k} type="button" aria-pressed={on} disabled={readOnly}
                  onClick={() => set({ modes: on ? form.modes.filter((m) => m !== k) : [...form.modes, k] })}
                  className={`inline-flex items-center h-7 rounded-xl border px-2.5 text-xs disabled:opacity-60 ${on ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-secondary'}`}>
                  {l}
                </button>
              );
            })}
          </div>
        </Field>
        <SwitchToggle checked={form.enabled} onChange={(v) => set({ enabled: v })} label="사용" disabled={readOnly} />
      </Section>

      <Section title="결과 문장" hint="자리표시자: {count} 해당 노드 수 · {nodes} 해당 노드 · {total} 판정 노드 수 · {majority} 다수 값 · {values} 값 목록 · {expected} 기준값 · {value} 모두 같을 때 그 값">
        <Field id={`${id}-title`} label="무엇을 확인하나" error={errors.title}>
          <input id={`${id}-title`} value={form.title} disabled={readOnly} onChange={(e) => set({ title: e.target.value })} className={INPUT} />
        </Field>
        <Field id={`${id}-pass`} label="통과 문장" error={errors.msgPass}>
          <input id={`${id}-pass`} value={form.msgPass} disabled={readOnly} onChange={(e) => set({ msgPass: e.target.value })} className={INPUT} />
        </Field>
        <Field id={`${id}-fail`} label="위반 문장" error={errors.msgFail}>
          <input id={`${id}-fail`} value={form.msgFail} disabled={readOnly} onChange={(e) => set({ msgFail: e.target.value })} className={INPUT} />
        </Field>
      </Section>

      <Section title="조치" hint="화면에 보여 주고 복사만 한다 — 인스펙터는 실행하지 않는다.">
        <Field id={`${id}-inl`} label="한 줄 조치" error={errors.remediation}>
          <input id={`${id}-inl`} value={form.remInline} disabled={readOnly} spellCheck={false}
            onChange={(e) => set({ remInline: e.target.value })} className={`${INPUT} font-mono text-xs`} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${id}-cmds`} label="조치 명령 (줄마다)">
            <textarea id={`${id}-cmds`} value={form.remCommands} disabled={readOnly} rows={3} spellCheck={false}
              onChange={(e) => set({ remCommands: e.target.value })} className={cn(INPUT, 'h-auto py-2', 'font-mono text-xs resize-y')} />
          </Field>
          <Field id={`${id}-pers`} label="영구 설정 (줄마다)">
            <textarea id={`${id}-pers`} value={form.remPersist} disabled={readOnly} rows={3} spellCheck={false}
              onChange={(e) => set({ remPersist: e.target.value })} className={cn(INPUT, 'h-auto py-2', 'font-mono text-xs resize-y')} />
          </Field>
        </div>
      </Section>
    </div>
  );
}
