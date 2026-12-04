// 앱 서비스 등록·편집 — 클러스터 · 네임스페이스 · 이름 · 대상 리소스(라벨 셀렉터 | 직접 고르기) · 정상 기준 · 담당자.
// 라벨 셀렉터는 입력하는 동안 네임스페이스 리소스와 맞춰 일치 여부를 보여준다(서버가 클라이언트 쪽 판정).
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/common';
import { cn, formatApiError } from '@/lib/utils';
import { useManagerAppCandidates, useManagerNamespaces, useSaveManagerApp } from '@/hooks/useManager';
import type { ManagerApp, ManagerAppInput, ManagerCluster, ManagerHealthPolicy, ManagerResourceRef } from '@/types';
import { BTN, BTN_PRIMARY } from './shared';

const INPUT = 'h-8 w-full rounded-xl border border-border bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';
const LABEL = 'pt-1.5 text-sm text-muted-foreground';
const ROW = 'grid grid-cols-[96px_minmax(0,1fr)] items-start gap-3';

function Seg<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (v: T) => void; options: [T, string][]; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xl border border-border bg-secondary p-0.5">
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={cn('rounded-lg px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          {l}
        </button>
      ))}
    </div>
  );
}

function useDebounced<T>(v: T, ms = 400): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

interface Props {
  open: boolean;
  onClose: () => void;
  clusters: Pick<ManagerCluster, 'id' | 'name' | 'hasKubeconfig'>[];
  /** 새로 등록할 때 처음 고를 클러스터 */
  clusterId?: string;
  /** 편집 — 클러스터는 바꿀 수 없다 */
  app?: ManagerApp;
  onSaved?: (app: ManagerApp) => void;
}

export function ManagerAppDialog({ open, onClose, clusters, clusterId, app, onSaved }: Props) {
  const toast = useToast();
  const save = useSaveManagerApp();
  const usable = clusters.filter((c) => c.hasKubeconfig);
  const [cid, setCid] = useState(app?.clusterId ?? clusterId ?? usable[0]?.id ?? '');
  const [ns, setNs] = useState(app?.namespace ?? '');
  const [name, setName] = useState(app?.name ?? '');
  const [mode, setMode] = useState<'label' | 'pick'>(app?.selectorMode ?? 'label');
  const [selector, setSelector] = useState(app?.labelSelector ?? '');
  const [picked, setPicked] = useState<ManagerResourceRef[]>(app?.resources ?? []);
  const [policy, setPolicy] = useState<ManagerHealthPolicy>(app?.healthPolicy ?? 'all');
  const [owner, setOwner] = useState(app?.owner ?? '');
  const [desc, setDesc] = useState(app?.description ?? '');
  const [nameTouched, setNameTouched] = useState(!!app);
  const [selTouched, setSelTouched] = useState(!!app);

  const nsQ = useManagerNamespaces(cid, open);
  const sel = useDebounced(mode === 'label' ? selector.trim() : '');
  const candQ = useManagerAppCandidates(cid, ns, sel, open);
  const cand = candQ.data;

  // 셀렉터·이름을 손대지 않았으면 채운다 — 셀렉터는 추천 첫 번째, 이름은 셀렉터 값(없으면 네임스페이스).
  useEffect(() => {
    if (!selTouched && mode === 'label' && cand?.suggestions.length) setSelector(cand.suggestions[0]);
  }, [cand?.suggestions, selTouched, mode]);
  useEffect(() => {
    if (nameTouched || !ns) return;
    const v = mode === 'label' ? /=\s*([^,]+)$/.exec(selector.trim())?.[1] : undefined;
    setName(v ?? ns);
  }, [ns, nameTouched, selector, mode]);

  const isPicked = (k: string, n: string) => picked.some((p) => p.kind === k && p.name === n);
  const togglePick = (r: ManagerResourceRef) =>
    setPicked((p) => (p.some((x) => x.kind === r.kind && x.name === r.name) ? p.filter((x) => !(x.kind === r.kind && x.name === r.name)) : [...p, r]));
  const matchN = useMemo(() => (cand?.resources ?? []).filter((r) => (mode === 'label' ? r.matched : isPicked(r.kind, r.name))).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cand, mode, picked]);

  const canSave = !!cid && !!ns && !!name.trim() && (mode === 'label' ? !!selector.trim() && !cand?.selectorError : picked.length > 0);

  const onSave = async () => {
    const body: ManagerAppInput = {
      clusterId: cid, namespace: ns, name: name.trim(), selectorMode: mode,
      labelSelector: mode === 'label' ? selector.trim() : null, resources: mode === 'pick' ? picked : [],
      healthPolicy: policy, owner: owner.trim() || null, description: desc.trim() || null,
    };
    try {
      const saved = await save.mutateAsync({ id: app?.id, body });
      toast.success(app ? '앱 서비스 저장됨' : '앱 서비스 등록됨', `${saved.name} (${saved.namespace})`);
      onSaved?.(saved);
      onClose();
    } catch (e) {
      toast.error(app ? '저장 실패' : '등록 실패', formatApiError(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !save.isPending) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{app ? '앱 서비스 편집' : '앱 서비스 등록'}</DialogTitle>
          <DialogDescription>네임스페이스 안의 주요 앱을 하나의 서비스로 묶어 상태·알람·차트를 함께 본다.</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[62vh] flex-col gap-3 overflow-y-auto px-5 py-1">
          <label className={ROW}>
            <span className={LABEL}>클러스터</span>
            <select className={INPUT} value={cid} disabled={!!app}
              onChange={(e) => { setCid(e.target.value); setNs(''); setPicked([]); }}>
              {usable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className={ROW}>
            <span className={LABEL}>네임스페이스</span>
            <span className="flex flex-col gap-1">
              <select className={INPUT} value={ns} onChange={(e) => { setNs(e.target.value); setPicked([]); }} disabled={!cid || nsQ.isLoading}>
                <option value="">{nsQ.isLoading ? '읽는 중…' : '고르기'}</option>
                {(nsQ.data ?? (ns ? [ns] : [])).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              {nsQ.isError && <span role="alert" className="text-xs text-status-critical">{formatApiError(nsQ.error)}</span>}
            </span>
          </label>
          <label className={ROW}>
            <span className={LABEL}>서비스 이름</span>
            <input className={INPUT} value={name} maxLength={120} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} />
          </label>
          <div className={ROW}>
            <span className={LABEL}>대상 리소스</span>
            <div className="flex flex-col gap-2">
              <Seg label="대상 리소스 정하는 방법" value={mode} onChange={setMode} options={[['label', '라벨 셀렉터'], ['pick', '직접 고르기']]} />
              {mode === 'label' && (
                <>
                  <input className={cn(INPUT, 'font-mono')} value={selector} placeholder="app.kubernetes.io/part-of=payment"
                    aria-label="라벨 셀렉터" spellCheck={false}
                    onChange={(e) => { setSelector(e.target.value); setSelTouched(true); }} />
                  {cand?.selectorError && <span role="alert" className="text-xs text-status-critical">{cand.selectorError}</span>}
                  {!!cand?.suggestions.length && (
                    <div className="flex flex-wrap gap-1" aria-label="추천 셀렉터">
                      {cand.suggestions.map((s) => (
                        <button key={s} type="button" onClick={() => { setSelector(s); setSelTouched(true); }}
                          className={cn('rounded-md border px-1.5 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            s === selector.trim() ? 'border-primary/50 bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}>
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="max-h-52 overflow-y-auto rounded-md border border-border">
                {!ns ? (
                  <div className="px-3 py-3 text-xs text-muted-foreground">네임스페이스를 고르면 리소스가 보인다.</div>
                ) : candQ.isError ? (
                  <div role="alert" className="px-3 py-3 text-xs text-status-critical">{formatApiError(candQ.error)}</div>
                ) : !cand ? (
                  <div className="h-20 animate-pulse bg-secondary" />
                ) : cand.resources.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-muted-foreground">리소스 없음</div>
                ) : cand.resources.map((r) => {
                  const on = mode === 'label' ? r.matched : isPicked(r.kind, r.name);
                  return (
                    <label key={`${r.kind}/${r.name}`} title={r.labels.join('\n')}
                      className={cn('grid grid-cols-[20px_92px_minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-2.5 py-1 text-sm last:border-b-0',
                        mode === 'label' && !on && 'text-muted-foreground')}>
                      <input type="checkbox" checked={on} disabled={mode === 'label'} onChange={() => togglePick({ kind: r.kind, name: r.name })}
                        aria-label={`${r.kindLabel} ${r.name}`} />
                      <span className="text-xs text-muted-foreground">{r.kindLabel}</span>
                      <span className="truncate">{r.name}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">{r.status}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          <div className={ROW}>
            <span className={LABEL}>정상 기준</span>
            <Seg label="정상 기준" value={policy} onChange={setPolicy} options={[['all', '모든 레플리카 Ready'], ['half', '최소 50% Ready']]} />
          </div>
          <label className={ROW}>
            <span className={LABEL}>담당자</span>
            <input className={INPUT} value={owner} maxLength={128} onChange={(e) => setOwner(e.target.value)} />
          </label>
          <label className={ROW}>
            <span className={LABEL}>설명</span>
            <textarea className="min-h-[52px] w-full rounded-xl border border-border bg-card px-2.5 py-1.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={desc} maxLength={2000} onChange={(e) => setDesc(e.target.value)} />
          </label>
        </div>
        <DialogFooter className="items-center sm:justify-between">
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {ns ? `일치 리소스 ${matchN}개 · 알람은 이 리소스 이름으로 연결` : ''}
          </span>
          <div className="flex gap-2">
            <button type="button" className={BTN} onClick={onClose} disabled={save.isPending}>취소</button>
            <button type="button" className={BTN_PRIMARY} onClick={() => void onSave()} disabled={!canSave || save.isPending}>
              {app ? '저장' : '등록'}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
