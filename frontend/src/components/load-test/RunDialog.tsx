// 부하 테스트 실행 창 — 대상과 강도를 고르면 실제 명령·예상 시간을 보여 준다. 세부 값은 「고급」에서 이번 실행만 바꾼다.
import { useState } from 'react';
import { ErrorState, LoadingState, SegTabs, useToast } from '@/components/common';
import { Field, FormDialog, INPUT } from '@/components/cluster-build/Field';
import { duration } from '@/components/cluster-build/buildMeta';
import { useBenchOptions, useBenchPreview, useBenchSettings, useStartBench } from '@/hooks/useLoadTest';
import { formatApiError } from '@/lib/utils';
import type { BenchKindRow, BenchLevel, BenchOptions, BenchPlanInput, BenchRun, BenchSettings } from '@/types';
import { LEVELS, LEVEL_NAME } from './benchMeta';

function Form({ clusterId, name, kind, options, settings, onStarted, onClose }: {
  clusterId: string; name: string; kind: BenchKindRow; options: BenchOptions; settings: BenchSettings; onStarted: (run: BenchRun) => void; onClose: () => void;
}) {
  const start = useStartBench(clusterId);
  const toast = useToast();
  const usable = options.nodes.filter((n) => n.ready && (kind.target !== 'control_plane' || n.controlPlane));
  const single = kind.kind === 'etcd_perf';
  const [level, setLevel] = useState<BenchLevel>('light');
  const [sc, setSc] = useState(options.storageClasses[0]?.name ?? '');
  const defaults = settings.levels.filter((v) => v.kind === kind.kind && v.level === level);
  const maxNodes = Number(defaults.find((v) => v.key === 'max_nodes')?.value ?? usable.length);
  const [picked, setPicked] = useState<string[] | null>(null);
  const nodes = picked ?? usable.slice(0, single ? 1 : maxNodes).map((n) => n.name);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState('');
  const byClass = kind.target === 'storage_class';
  const whole = kind.target === 'cluster';
  const plan: BenchPlanInput | null = (byClass ? !sc : !whole && nodes.length === 0) ? null : {
    kind: kind.kind, level, ...(byClass ? { storageClass: sc } : whole ? {} : { nodes }), params: defaults.filter((v) => edits[v.key] !== undefined && edits[v.key] !== v.value).map((v) => ({ key: v.key, value: edits[v.key] })),
  };
  const preview = useBenchPreview(clusterId, plan);
  const toggle = (n: string) => setPicked(single ? [n] : nodes.includes(n) ? nodes.filter((x) => x !== n) : [...nodes, n]);
  return (
    <FormDialog wide title={`${kind.title} 테스트`} ok="시작" busy={start.isPending} disabled={!plan || preview.isError || !preview.data || confirm !== name} onClose={onClose}
      onSubmit={() => start.mutate({ ...plan!, confirm }, { onSuccess: onStarted, onError: (e) => toast.error('테스트 시작 실패', formatApiError(e)) })}>
      {whole ? null : byClass ? (
        <Field label="StorageClass">
          <select className={INPUT} value={sc} onChange={(e) => setSc(e.target.value)}>
            {options.storageClasses.length === 0 && <option value="">없음</option>}
            {options.storageClasses.map((s) => <option key={s.name} value={s.name}>{s.name} · {s.provisioner}{s.default ? ' · 기본' : ''}</option>)}
          </select>
        </Field>
      ) : (
        <fieldset className="min-w-0 text-sm">
          <legend className="mb-1 font-semibold" title={single ? 'etcdctl 을 돌릴 컨트롤 플레인 1대' : kind.target === 'nodes' ? '고른 노드를 고리로 이어 한 쌍씩 잽니다' : '한 대씩 차례로 잽니다'}>노드</legend>
          {usable.length === 0 ? <p className="text-status-critical">Ready 인 {kind.target === 'control_plane' ? '컨트롤 플레인이' : '노드가'} 없습니다</p> : (
            <div className="flex max-h-40 flex-wrap gap-x-4 overflow-y-auto">
              {usable.map((n) => (
                <label key={n.name} className="flex min-h-7 cursor-pointer items-center gap-1.5">
                  <input type={single ? 'radio' : 'checkbox'} name="bench-node" checked={nodes.includes(n.name)} onChange={() => toggle(n.name)} />{n.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}
      <div className="text-sm">
        <span className="mb-1 block font-semibold">강도</span>
        <SegTabs label="강도" value={level} onChange={(v) => { setLevel(v); setEdits({}); }} options={LEVELS.map((l) => [l, LEVEL_NAME[l]] as const)} />
      </div>
      <details className="text-sm">
        <summary className="min-h-6 cursor-pointer font-semibold" title="이번 실행만 바꿉니다. 기본값은 구축 ▸ 설정에서 고칩니다">고급</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {defaults.map((v) => <Field key={v.key} label={v.label}><input className={INPUT} value={edits[v.key] ?? v.value} spellCheck={false} onChange={(e) => setEdits({ ...edits, [v.key]: e.target.value })} /></Field>)}
        </div>
      </details>
      {preview.isError ? <p role="alert" className="text-sm text-status-critical">{formatApiError(preview.error)}</p> : preview.data && (
        <>
          <dl className="detail-section"><dt>예상</dt><dd>약 {duration(preview.data.seconds)}</dd><dt>영향</dt><dd>{preview.data.impact}</dd></dl>
          <div className="text-sm">
            <span className="mb-1 block font-semibold">명령</span>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border bg-secondary p-2 font-mono text-xs">{preview.data.steps.map((s) => s.command).join('\n\n')}</pre>
          </div>
        </>
      )}
      <Field label="클러스터 이름" hint="실수로 다른 클러스터에 부하를 주지 않게 이름을 그대로 입력합니다"><input className={INPUT} value={confirm} placeholder={name} autoComplete="off" spellCheck={false} onChange={(e) => setConfirm(e.target.value)} /></Field>
    </FormDialog>
  );
}

export function RunDialog(props: { clusterId: string; name: string; kind: BenchKindRow; onStarted: (run: BenchRun) => void; onClose: () => void }) {
  const options = useBenchOptions(props.clusterId);
  const settings = useBenchSettings();
  if (options.data && settings.data) return <Form {...props} options={options.data} settings={settings.data} />;
  const failed = options.isError ? options : settings.isError ? settings : null;
  return (
    <FormDialog title={`${props.kind.title} 테스트`} ok="시작" busy={false} disabled onSubmit={() => undefined} onClose={props.onClose}>
      {failed ? <ErrorState error={failed.error} onRetry={() => void failed.refetch()} /> : <LoadingState />}
    </FormDialog>
  );
}
