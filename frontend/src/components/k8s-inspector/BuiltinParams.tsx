// K8S 인스펙터 ▸ 항목 상세 ▸ 내장 판정기 기준 값 — 판정기가 선언한 칸(라벨·도움말)으로 그린다. 선언이 없으면 JSON.
// 「이 클러스터」는 공통 값과 다른 칸만 저장해 그 클러스터에서만 덮어쓴다.
import { useState } from 'react';
import { InfoHint, SegTabs } from '@/components/common';
import { cn } from '@/lib/utils';
import type { InspectorField, InspectorSpec } from '@/types';
import { INPUT, MONO, SUBTITLE } from './inspectorMeta';

type Params = Record<string, unknown>;

/** API 계층이 응답 키를 camelCase 로 바꾸므로 선언된 이름도 같은 규칙으로 바꿔 찾는다. */
const keyOf = (name: string) => name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function FieldInput({ f, value, className, onChange }: { f: InspectorField; value: unknown; className: string; onChange: (v: unknown) => void }) {
  if (f.type === 'boolean') {
    return <label className="flex h-8 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={!!value} onChange={(e) => onChange(e.target.checked)} aria-label={f.label} />켜짐</label>;
  }
  if (f.type === 'list') {
    const lines = Array.isArray(value) ? value.map(String) : [];
    return <textarea className={cn(MONO, className, 'h-auto')} rows={Math.min(5, Math.max(2, lines.length + 1))} value={lines.join('\n')} placeholder="한 줄에 하나" spellCheck={false} aria-label={f.label}
      onChange={(e) => onChange(e.target.value ? e.target.value.split('\n') : [])} />;
  }
  const num = f.type === 'int' || f.type === 'float';
  return <input className={className} type={num ? 'number' : 'text'} step={f.type === 'float' ? 'any' : undefined} value={value === null || value === undefined ? '' : String(value)} aria-label={f.label}
    onChange={(e) => onChange(!num ? e.target.value : e.target.value === '' ? null : Number(e.target.value))} />;
}

function JsonParams({ value, onChange, className }: { value: Params; onChange: (v: Params) => void; className: string }) {
  const [text, setText] = useState(JSON.stringify(value, null, 2));
  const [bad, setBad] = useState(false);
  return (
    <textarea className={cn(className, bad && 'border-status-critical')} rows={3} value={text} spellCheck={false} aria-invalid={bad} aria-label="기준 값 JSON"
      onChange={(e) => {
        setText(e.target.value);
        try { onChange(JSON.parse(e.target.value || '{}') as Params); setBad(false); } catch { setBad(true); }
      }} />
  );
}

export function BuiltinParams({ spec, fields, clusterId, onChange, inputClass, codeClass, segClass }: {
  spec: InspectorSpec; fields: InspectorField[]; clusterId: string; onChange: (spec: InspectorSpec) => void;
  inputClass: string; codeClass: string; segClass: string;
}) {
  const own = spec.clusterParams?.find((c) => c.clusterId === clusterId)?.params;
  const [mode, setMode] = useState<'all' | 'one'>(own ? 'one' : 'all');
  const common = spec.params ?? {};
  if (!fields.length) {
    return (
      <div className="space-y-1">
        <span className={SUBTITLE}>기준 값(JSON)</span>
        <JsonParams value={common} className={codeClass} onChange={(params) => onChange({ ...spec, params })} />
      </div>
    );
  }
  const values = mode === 'one' ? { ...common, ...own } : common;
  const setOwn = (params: Params) => {
    const rest = (spec.clusterParams ?? []).filter((c) => c.clusterId !== clusterId);
    onChange({ ...spec, clusterParams: Object.keys(params).length ? [...rest, { clusterId, params }] : rest });
  };
  const set = (name: string, v: unknown) => {
    const k = keyOf(name);
    if (mode === 'all') { onChange({ ...spec, params: { ...common, [k]: v } }); return; }
    const next = { ...own, [k]: v };
    if (JSON.stringify(v) === JSON.stringify(common[k])) delete next[k];
    setOwn(next);
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <span className={SUBTITLE}>기준 값 <InfoHint text="「이 클러스터」에서 고친 칸만 이 클러스터에 따로 적용되고, 나머지는 공통 값을 따릅니다." /></span>
        {clusterId && <SegTabs label="기준 값 범위" className={cn('ml-auto', segClass)} value={mode} onChange={setMode} options={[['all', '공통'], ['one', '이 클러스터']] as const} />}
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
        {fields.map((f) => {
          const k = keyOf(f.name);
          const changed = mode === 'one' && own !== undefined && k in own;
          return (
            <div key={f.name} className={cn('min-w-0 space-y-0.5', f.type === 'list' && 'col-span-2')}>
              <span className={cn('block truncate text-xs', changed ? 'font-medium text-primary' : 'text-muted-foreground')} title={[f.label, f.help, f.name].filter(Boolean).join('\n')}>{f.label}</span>
              <FieldInput f={f} value={k in values ? values[k] : f.default} className={cn(INPUT, inputClass)} onChange={(v) => set(f.name, v)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
