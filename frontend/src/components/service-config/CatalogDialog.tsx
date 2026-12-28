// 항목 관리(admin, 모든 클러스터 공통) — 컴포넌트 버전마다 다른 설정 키를 코드가 아니라 화면에서 다룬다(UI-First).
// 왼쪽 항목 목록(버전 규칙 요약) / 오른쪽 편집: 값 위치(source_keys) · 버전 규칙(이상·제거·대체 키·메모·버전별 위치) · 표시 정보.
// 새 버전에 생긴 키는 「새 항목」으로 더한다. viewer·operator 는 읽기 전용.
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { EmptyState, ExpandButton, LoadingState, useToast } from '@/components/common';
import { useSaveServiceConfigCatalogItem, useServiceConfigCatalog } from '@/hooks/useServiceConfig';
import { formatApiError, cn } from '@/lib/utils';
import type { ServiceConfigCatalogItem, ServiceConfigVersionRule } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { InfoHint } from '@/components/common/InfoHint';

const INPUT = cn(fieldClass, 'w-full h-8 px-2.5 text-sm disabled:opacity-60');
const MONO = `${INPUT} font-mono`;

/** 서비스별 값 위치 필드 — 백엔드 `view.SOURCE_KEY_FIELDS` 와 같다. */
const SOURCE_FIELDS: Record<string, { name: string; label: string }[]> = {
  etcd: [{ name: 'flag', label: '플래그(--없이)' }, { name: 'env', label: 'systemd 환경변수' }],
  containerd: [{ name: 'paths', label: 'config.toml 평탄화 경로(한 줄에 하나, 위에서부터 찾는다)' }],
  cilium: [{ name: 'key', label: 'cilium-config 키' }],
  linux: [{ name: 'key', label: 'sysctl 이름' }],
  nic: [{ name: 'key', label: 'NIC 스냅샷 평탄화 키' }],
  'kube-apiserver': [{ name: 'flag', label: '플래그(--없이)' }],
  'kube-controller-manager': [{ name: 'flag', label: '플래그(--없이)' }],
  'kube-scheduler': [{ name: 'flag', label: '플래그(--없이)' }],
  kubelet: [{ name: 'path', label: 'KubeletConfiguration 평탄화 경로' }],
};
const VALUE_TYPES = ['string', 'int', 'bool', 'enum', 'size', 'duration', 'int_or_max'];

interface Form {
  key: string;
  section: string;
  label: string;
  help: string;
  defaultValue: string;
  valueType: string;
  options: string;
  enabled: boolean;
  source: Record<string, string>;
  since: string;
  removedIn: string;
  replacedBy: string;
  note: string;
  /** 버전별 위치 — JSON 배열 텍스트(고급). */
  byVersion: string;
}

function toForm(it: ServiceConfigCatalogItem | null, service: string): Form {
  const sk = (it?.sourceKeys ?? {}) as Record<string, unknown>;
  const source: Record<string, string> = {};
  for (const f of SOURCE_FIELDS[service] ?? []) {
    const v = sk[f.name];
    source[f.name] = Array.isArray(v) ? v.join('\n') : typeof v === 'string' ? v : '';
  }
  const v = it?.versions ?? {};
  return {
    key: it?.key ?? '', section: it?.section ?? '', label: it?.label ?? '', help: it?.help ?? '',
    defaultValue: it?.defaultValue ?? '', valueType: it?.valueType ?? 'string', options: (it?.options ?? []).join(', '),
    enabled: it?.enabled ?? true, source,
    since: v.since ?? '', removedIn: v.removedIn ?? '', replacedBy: v.replacedBy ?? '', note: v.note ?? '',
    byVersion: v.sourceKeysByVersion?.length ? JSON.stringify(v.sourceKeysByVersion, null, 2) : '',
  };
}

function buildSourceKeys(service: string, f: Form): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const fd of SOURCE_FIELDS[service] ?? []) {
    const raw = f.source[fd.name]?.trim() ?? '';
    if (!raw) continue;
    out[fd.name] = fd.name === 'paths' ? raw.split('\n').map((p) => p.trim()).filter(Boolean) : raw;
  }
  return out;
}

/** 폼 → versions. JSON 이 틀리면 오류 문장을 던진다. */
function buildVersions(f: Form): ServiceConfigVersionRule {
  const out: ServiceConfigVersionRule = {};
  if (f.since.trim()) out.since = f.since.trim();
  if (f.removedIn.trim()) out.removedIn = f.removedIn.trim();
  if (f.replacedBy.trim()) out.replacedBy = f.replacedBy.trim();
  if (f.note.trim()) out.note = f.note.trim();
  if (f.byVersion.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(f.byVersion);
    } catch {
      throw new Error('버전별 위치는 JSON 배열이어야 합니다.');
    }
    if (!Array.isArray(parsed)) throw new Error('버전별 위치는 JSON 배열이어야 합니다.');
    out.sourceKeysByVersion = parsed as ServiceConfigVersionRule['sourceKeysByVersion'];
  }
  return out;
}

function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <label className="block text-xs">
      <span className="text-muted-foreground">{label}{help && <InfoHint text={help} />}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

interface Props {
  open: boolean;
  isAdmin: boolean;
  service: string;
  serviceLabel: string;
  /** 화면이 감지한 실행 버전(안내용). */
  detectedVersion?: string | null;
  onClose: () => void;
}

export function CatalogDialog({ open, isAdmin, service, serviceLabel, detectedVersion, onClose }: Props) {
  const toast = useToast();
  const q = useServiceConfigCatalog(service, open);
  const save = useSaveServiceConfigCatalogItem(service);
  const [selected, setSelected] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState<Form>(() => toForm(null, service));
  const [filter, setFilter] = useState('');
  const items = useMemo(() => q.data ?? [], [q.data]);
  const current = selected && selected !== 'new' ? items.find((i) => i.id === selected) ?? null : null;

  useEffect(() => { if (!open) { setSelected(null); setFilter(''); } }, [open]);
  useEffect(() => {
    if (selected === null && items.length) setSelected(items[0].id);
  }, [items, selected]);
  useEffect(() => { setForm(toForm(selected === 'new' ? null : current, service)); }, [selected, current, service]);
  const set = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));
  const shown = items.filter((i) => !filter || i.key.toLowerCase().includes(filter.toLowerCase())
    || (i.label ?? '').toLowerCase().includes(filter.toLowerCase()));
  const readOnly = !isAdmin;
  const isNew = selected === 'new';

  const onSave = async () => {
    try {
      const versions = buildVersions(form);
      const sourceKeys = buildSourceKeys(service, form);
      if (isNew) {
        const out = await save.mutateAsync({
          id: null,
          body: {
            key: form.key.trim(), section: form.section.trim() || null, label: form.label.trim() || null,
            help: form.help.trim() || null, valueType: form.valueType, defaultValue: form.defaultValue.trim() || null,
            options: form.valueType === 'enum' ? form.options.split(',').map((o) => o.trim()).filter(Boolean) : null,
            sourceKeys: Object.keys(sourceKeys).length ? sourceKeys : null, versions,
          },
        });
        setSelected(out.id);
        toast.success(`${out.key} 항목을 추가했습니다`);
      } else if (current) {
        await save.mutateAsync({
          id: current.id,
          body: {
            section: form.section.trim(), label: form.label.trim() || null, help: form.help.trim() || null,
            defaultValue: form.defaultValue.trim() || null, enabled: form.enabled, sourceKeys, versions,
          },
        });
        toast.success(`${current.key} 항목을 저장했습니다`);
      }
    } catch (e) {
      toast.error('저장 실패', e instanceof Error && !('response' in e) ? e.message : formatApiError(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !save.isPending) onClose(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{serviceLabel} 항목 관리</DialogTitle>
          <DialogDescription>
            모든 클러스터 공통 · 버전마다 다른 키는 버전 규칙으로 표시하고 적용 때 뺀다
            {detectedVersion ? ` · 이 클러스터 실행 버전 ${detectedVersion}` : ''}
            {readOnly ? ' · 관리자만 바꿀 수 있습니다(읽기 전용)' : ''}
          </DialogDescription>
        </DialogHeader>
        {q.isLoading ? <LoadingState /> : (
          <div className="flex gap-3 px-5 pb-3 min-h-[420px] max-h-[64vh]">
            <div className="w-64 shrink-0 flex flex-col gap-2 min-h-0">
              <div className="flex gap-1.5">
                <input className={INPUT} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="키 검색" aria-label="항목 검색" />
                <ExpandButton variant="outline" icon={<Plus />} label="새 항목" disabled={readOnly} onClick={() => setSelected('new')}
                  title={readOnly ? '관리자만 항목을 추가할 수 있습니다' : '새 항목'} />
              </div>
              <ul className="flex-1 overflow-y-auto border border-border rounded-xl divide-y divide-border">
                {shown.map((i) => (
                  <li key={i.id}>
                    <button type="button" onClick={() => setSelected(i.id)} aria-current={selected === i.id}
                      className={`w-full text-left px-2.5 py-1.5 hover:bg-secondary ${selected === i.id ? 'bg-secondary' : ''}`}>
                      <span className={`block font-mono text-xs break-all ${i.enabled ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{i.key}</span>
                      {i.versionRule && <span className="block text-xs text-muted-foreground">{i.versionRule}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex-1 min-w-0 overflow-y-auto space-y-3 pr-1">
              {!isNew && !current ? <EmptyState compact title="항목을 고르세요" /> : (
                <>
                  {isNew ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="설정 키" help="화면에 보이는 키. 값 위치를 비우면 이 키 그대로 읽는다.">
                        <input className={MONO} value={form.key} onChange={(e) => set({ key: e.target.value })} aria-label="설정 키" />
                      </Field>
                      <Field label="값 형식">
                        <select className={INPUT} value={form.valueType} onChange={(e) => set({ valueType: e.target.value })} aria-label="값 형식">
                          {VALUE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </Field>
                      {form.valueType === 'enum' && (
                        <Field label="선택지(쉼표)">
                          <input className={MONO} value={form.options} onChange={(e) => set({ options: e.target.value })} aria-label="선택지" />
                        </Field>
                      )}
                    </div>
                  ) : current && (
                    <p className="text-sm"><span className="font-mono">{current.key}</span>
                      <span className="text-muted-foreground"> · {current.valueType}{current.options?.length ? ` (${current.options.join(' | ')})` : ''}</span></p>
                  )}

                  <p className="text-xs font-semibold text-foreground">컴포넌트 버전 규칙</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="이 버전부터 있음(이상)" help="예: 1.27 — 비우면 하한 없음">
                      <input className={MONO} disabled={readOnly} value={form.since} onChange={(e) => set({ since: e.target.value })} aria-label="있는 버전 하한" />
                    </Field>
                    <Field label="이 버전부터 없음(제거)" help="예: 1.15 — 이 버전 이상에서는 적용 때 뺀다">
                      <input className={MONO} disabled={readOnly} value={form.removedIn} onChange={(e) => set({ removedIn: e.target.value })} aria-label="제거된 버전" />
                    </Field>
                    <Field label="대체 키">
                      <input className={MONO} disabled={readOnly} value={form.replacedBy} onChange={(e) => set({ replacedBy: e.target.value })} aria-label="대체 키" />
                    </Field>
                    <Field label="메모">
                      <input className={INPUT} disabled={readOnly} value={form.note} onChange={(e) => set({ note: e.target.value })} aria-label="버전 메모" />
                    </Field>
                  </div>
                  <Field label="버전별 값 위치(선택, JSON)"
                    help={'버전 구간마다 키 이름·경로가 다를 때. 처음 일치한 구간을 쓰고, 없으면 아래 기본 값 위치. 예: [{"since": null, "removedIn": "1.14", "sourceKeys": {"key": "tunnel"}}]'}>
                    <textarea className={`${MONO} min-h-[72px]`} disabled={readOnly} value={form.byVersion}
                      onChange={(e) => set({ byVersion: e.target.value })} aria-label="버전별 값 위치" />
                  </Field>

                  <p className="text-xs font-semibold text-foreground">기본 값 위치</p>
                  {(SOURCE_FIELDS[service] ?? []).map((fd) => (
                    <Field key={fd.name} label={fd.label}>
                      {fd.name === 'paths' ? (
                        <textarea className={`${MONO} min-h-[56px]`} disabled={readOnly} value={form.source[fd.name] ?? ''}
                          onChange={(e) => set({ source: { ...form.source, [fd.name]: e.target.value } })} aria-label={fd.label} />
                      ) : (
                        <input className={MONO} disabled={readOnly} value={form.source[fd.name] ?? ''}
                          onChange={(e) => set({ source: { ...form.source, [fd.name]: e.target.value } })} aria-label={fd.label} />
                      )}
                    </Field>
                  ))}

                  <p className="text-xs font-semibold text-foreground">표시</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="섹션"><input className={INPUT} disabled={readOnly} value={form.section} onChange={(e) => set({ section: e.target.value })} aria-label="섹션" /></Field>
                    <Field label="설명(한 줄)"><input className={INPUT} disabled={readOnly} value={form.label} onChange={(e) => set({ label: e.target.value })} aria-label="설명" /></Field>
                    <Field label="제품 기본값"><input className={MONO} disabled={readOnly} value={form.defaultValue} onChange={(e) => set({ defaultValue: e.target.value })} aria-label="제품 기본값" /></Field>
                  </div>
                  <Field label="도움말">
                    <textarea className={cn(INPUT, 'h-auto py-1.5', 'min-h-[56px]')} disabled={readOnly} value={form.help} onChange={(e) => set({ help: e.target.value })} aria-label="도움말" />
                  </Field>
                  {!isNew && (
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" disabled={readOnly} checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
                      관리 대상 <InfoHint text="끄면 화면·적용에서 빠진다." />
                    </label>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>닫기</Button>
          <Button onClick={onSave} disabled={readOnly || save.isPending || (!isNew && !current) || (isNew && !form.key.trim())}
            title={readOnly ? '관리자만 바꿀 수 있습니다' : undefined}>
            {save.isPending ? '저장 중…' : isNew ? '추가' : '저장'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
