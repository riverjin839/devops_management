// 서비스 구성 ▸ CONTAINERD ▸ 레지스트리(certs.d) — 좌 레지스트리 목록 / 우 hosts.toml 편집 폼·미리보기·노드 현재 값·파일.
// 편집은 설정 탭과 같은 초안·저장 바로 새 설정 버전에 담기고, 노드 반영은 적용으로 따로 한다(hosts.toml 만 바뀌면 재시작 없음).
import { useMemo, useState } from 'react';
import { Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { EmptyState, ExpandButton, InfoHint } from '@/components/common';
import type { RegistryFileRow, RegistryHostEntry, RegistryHostForm, RegistryHostsEntry, RegistryHostsView, ServiceConfigLevel } from '@/types';
import { emptyForm, emptyHost, lineDiff, renderHostsToml } from './registryToml';
import { entryText, type RegistryDraft } from './useRegistryDraft';
import { fieldClass } from '@/components/ui/input';
import { SHEET_HEAD } from '@/components/ui/sheet';
import { cn, formatNumber } from '@/lib/utils';

const INPUT = cn(fieldClass, 'w-full h-7 px-2.5 text-sm font-mono disabled:bg-secondary disabled:cursor-not-allowed');
const TH = `px-2 py-1.5 whitespace-nowrap ${SHEET_HEAD}`;
const TD = 'px-2 py-1.5 border-b border-border align-top text-xs';
const CAPS = ['pull', 'resolve', 'push'] as const;
const KIND_LABEL: Record<RegistryFileRow['kind'], string> = {
  hosts: '설정', ca: 'CA 인증서', client_cert: '클라이언트 인증서', key: '개인 키', other: '기타',
};
const NS_RE = /^[A-Za-z0-9_.:-]+$/;

function levelChip(level: ServiceConfigLevel): string {
  if (level === 'critical') return 'bg-status-critical/15 text-status-critical';
  if (level === 'warning') return 'bg-status-warning/15 text-status-warning';
  return 'bg-secondary text-muted-foreground';
}

interface RowStatus { level: ServiceConfigLevel; label: string }

function rowStatus(r: RegistryHostsEntry | undefined, edited: 'add' | 'edit' | 'remove' | null): RowStatus {
  if (edited === 'add') return { level: 'ok', label: '추가' };
  if (edited === 'remove') return { level: 'warning', label: '삭제 예정' };
  if (edited === 'edit') return { level: 'ok', label: '편집됨' };
  if (!r) return { level: 'ok', label: '' };
  const exp = r.files.find((f) => f.expiryLevel !== 'ok');
  if (exp) return { level: exp.expiryLevel, label: exp.daysLeft != null && exp.daysLeft < 0 ? '인증서 만료' : `인증서 D-${exp.daysLeft}` };
  if (r.inVersion && r.driftNodes.length) return { level: 'warning', label: `버전과 다름 ${r.driftNodes.length}` };
  if (!r.inVersion) return { level: 'ok', label: '버전에 없음' };
  if (r.nodeGroups.length > 1) return { level: 'warning', label: `노드 간 다름 ${r.nodeGroups.length}` };
  return { level: 'ok', label: '정상' };
}

interface Props {
  registry: RegistryHostsView | null | undefined;
  draft: RegistryDraft;
  groupMode: boolean;
  editable: boolean;
  lockReason: string | null;
  versionLabel: string;
  nodeCount: number;
}

export function RegistryHostsPanel({ registry, draft, groupMode, editable, lockReason, versionLabel, nodeCount }: Props) {
  const regs = useMemo(() => registry?.registries ?? [], [registry]);
  const names = useMemo(() => {
    const set = new Set([...regs.map((r) => r.ns), ...Object.keys(draft.entries)]);
    return [...set].sort((a, b) => (a === '_default' ? -1 : b === '_default' ? 1 : a.localeCompare(b)));
  }, [regs, draft.entries]);
  const [selected, setSelected] = useState<string | null>(null);
  const [newNs, setNewNs] = useState('');
  const current = selected && names.includes(selected) ? selected : names[0] ?? null;

  if (!registry) return null;
  if (registry.collectedNodes.length === 0 && names.length === 0) {
    return (
      <EmptyState compact title="certs.d 를 아직 수집하지 않았습니다"
        description={'오른쪽 위 \'SSH 로 수집\' 에서 \'certs.d 함께 수집\' 을 켜고 수집하면 레지스트리별 hosts.toml·인증서가 보입니다.'} />
    );
  }

  const editState = (ns: string): 'add' | 'edit' | 'remove' | null => {
    const inInit = !!draft.initial[ns];
    const inDraft = !!draft.entries[ns];
    if (!inInit && inDraft) return 'add';
    if (inInit && !inDraft) return 'remove';
    if (inDraft && draft.entries[ns].edited && draft.changes.some((c) => c.key === `certs.d/${ns}/hosts.toml`)) return 'edit';
    return null;
  };

  const addRegistry = () => {
    const ns = newNs.trim();
    if (!NS_RE.test(ns) || names.includes(ns)) return;
    draft.setForm(ns, { ...emptyForm(), server: ns === '_default' ? null : `https://${ns}` }, { ns, originalText: null, otherFiles: [] });
    setSelected(ns);
    setNewNs('');
  };

  return (
    <div className="grid gap-3 lg:grid-cols-[16rem_minmax(0,1fr)] items-start">
      <MacCard title="레지스트리" bodyPadding="p-0"
        titleExtra={<span className="text-xs text-muted-foreground">{names.length}개 · 노드 {formatNumber(registry.collectedNodes.length)}/{formatNumber(nodeCount)}</span>}>
        <ul role="listbox" aria-label="레지스트리" className="divide-y divide-border">
          {names.map((ns) => {
            const r = regs.find((x) => x.ns === ns);
            const st = rowStatus(r, editState(ns));
            const nodesWith = r ? registry.collectedNodes.length - r.missingNodes.length : 0;
            return (
              <li key={ns}>
                <button type="button" role="option" aria-selected={ns === current} onClick={() => setSelected(ns)}
                  className={`w-full text-left px-3 py-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 hover:bg-secondary focus:outline-none focus-visible:ring-1 focus-visible:ring-primary ${ns === current ? 'bg-accent shadow-[inset_3px_0_0_hsl(var(--primary))]' : ''}`}>
                  <span className="text-sm font-semibold text-foreground break-all">{ns}</span>
                  {st.label && <span className={`self-start text-xs px-1.5 rounded-xl whitespace-nowrap ${levelChip(st.level)}`}>{st.label}</span>}
                  <span className="col-span-2 text-xs text-muted-foreground break-all">
                    {ns === '_default' ? '모든 레지스트리 기본값' : (draft.entries[ns]?.form.server ?? r?.form.server ?? '서버 주소 없음')} · 노드 {formatNumber(nodesWith)}/{formatNumber(registry.collectedNodes.length)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-1.5 p-2 border-t border-border">
          <input value={newNs} onChange={(e) => setNewNs(e.target.value)} disabled={!editable} placeholder="레지스트리 (예 harbor.local:5000)"
            aria-label="새 레지스트리 이름" className={INPUT}
            onKeyDown={(e) => { if (e.key === 'Enter') addRegistry(); }} />
          <ExpandButton variant="outline" icon={<Plus />} label="레지스트리 추가" disabled={!editable || !NS_RE.test(newNs.trim()) || names.includes(newNs.trim())}
            onClick={addRegistry} title={lockReason ?? '레지스트리 추가'} />
        </div>
        {registry.dirs.length > 0 && <p className="px-3 pb-2 text-xs text-muted-foreground font-mono break-all">{registry.dirs.join(' · ')}</p>}
      </MacCard>

      {current ? (
        <RegistryDetail key={current} ns={current} reg={regs.find((x) => x.ns === current)} draft={draft} groupMode={groupMode}
          editable={editable} lockReason={lockReason} versionLabel={versionLabel} uncollected={registry.uncollectedNodes} />
      ) : (
        <EmptyState compact title="레지스트리가 없습니다" description="왼쪽 아래에서 레지스트리를 추가하세요." />
      )}
    </div>
  );
}

interface DetailProps {
  ns: string;
  reg: RegistryHostsEntry | undefined;
  draft: RegistryDraft;
  groupMode: boolean;
  editable: boolean;
  lockReason: string | null;
  versionLabel: string;
  uncollected: string[];
}

function RegistryDetail({ ns, reg, draft, groupMode, editable, lockReason, versionLabel, uncollected }: DetailProps) {
  const entry = draft.entries[ns];
  const inherited = groupMode && !entry;
  const form: RegistryHostForm = entry?.form ?? reg?.form ?? emptyForm();
  const canEdit = editable && !form.parseError;
  const base = { ns, originalText: reg?.versionText ?? null, otherFiles: (reg?.versionFiles ?? []).filter((f) => f.name !== 'hosts.toml') };
  const update = (next: RegistryHostForm) => draft.setForm(ns, next, base);
  const setHost = (i: number, patch: Partial<RegistryHostEntry>) =>
    update({ ...form, hosts: form.hosts.map((h, j) => (j === i ? { ...h, ...patch } : h)) });
  const preview = entry ? entryText(entry) : reg?.versionText ?? renderHostsToml(form);
  const versionText = reg?.versionText ?? null;
  const removed = !!draft.initial[ns] && !entry;

  return (
    <div className="space-y-3 min-w-0">
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start">
        <MacCard title={`${ns} · 호스트 설정`}
          titleExtra={<InfoHint label="hosts.toml" text={`${ns === '_default' ? '모든 레지스트리에 걸리는 기본 설정이다. ' : ''}containerd 는 이미지를 받을 때마다 hosts.toml 을 다시 읽어 재시작이 필요 없다. 위쪽 호스트부터 차례로 시도하고, 모두 실패하면 server 로 간다.${groupMode ? ' 그룹 화면에서 고치면 이 레지스트리를 그룹이 통째로 재정의한다.' : ''}`} />}
          actions={(
            <>
              {groupMode && entry && (
                <Button size="sm" variant="outline" disabled={!editable} onClick={() => draft.remove(ns)}
                  title={lockReason ?? '기본 그룹 값으로 되돌림'} aria-label={`${ns} 상속으로 되돌리기`}><RotateCcw /> 상속</Button>
              )}
              {!groupMode && entry && (
                <Button size="sm" variant="outline" disabled={!editable} onClick={() => draft.remove(ns)}
                  title={lockReason ?? '버전에서 이 레지스트리 빼기 — 적용하면 노드의 디렉터리를 .pep-bak 으로 옮긴다'} aria-label={`${ns} 레지스트리 삭제`}><Trash2 /></Button>
              )}
            </>
          )}>
          {form.parseError && <p className="mb-2 text-xs text-status-critical">hosts.toml 을 해석하지 못해 폼으로 고칠 수 없습니다: {form.parseError}</p>}
          {removed && <p className="mb-2 text-xs text-status-warning">저장하면 버전에서 빠집니다. 적용하면 노드의 디렉터리를 <span className="font-mono">{ns}.pep-bak-v{'{n}'}</span> 으로 옮깁니다.</p>}
          {inherited && <p className="mb-2 text-xs text-muted-foreground">기본 그룹 값을 상속 중 — 고치면 이 그룹의 재정의가 됩니다.</p>}
          {!entry && !inherited && !removed && reg && !reg.inVersion && (
            <p className="mb-2 text-xs text-muted-foreground">노드에만 있고 {versionLabel} 에는 없는 레지스트리 — 고치면 버전에 추가됩니다(인증서 파일은 담기지 않음).</p>
          )}
          <label className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 mb-2 text-xs text-foreground font-semibold">
            server
            <input className={INPUT} value={form.server ?? ''} disabled={!canEdit || removed} placeholder="비우면 레지스트리 이름에서 유도"
              onChange={(e) => update({ ...form, server: e.target.value || null })} aria-label="server" />
          </label>
          {form.hosts.map((h, i) => (
            <fieldset key={i} className="border border-border rounded-xl p-2.5 mb-2 space-y-2">
              <legend className="sr-only">호스트 {i + 1}</legend>
              <div className="flex items-center gap-1.5">
                <input className={INPUT} value={h.url} disabled={!canEdit || removed} onChange={(e) => setHost(i, { url: e.target.value })}
                  aria-label={`호스트 ${i + 1} 주소`} placeholder="https://mirror.local:5000" />
                <Button size="sm" variant="outline" disabled={!canEdit || removed} onClick={() => update({ ...form, hosts: form.hosts.filter((_, j) => j !== i) })}
                  title="호스트 삭제" aria-label={`호스트 ${i + 1} 삭제`}><X /></Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="text-muted-foreground">capabilities</span>
                {CAPS.map((c) => (
                  <label key={c} className="inline-flex items-center gap-1 text-foreground">
                    <input type="checkbox" disabled={!canEdit || removed} checked={(h.capabilities ?? []).includes(c)}
                      onChange={(e) => {
                        const cur = h.capabilities ?? [];
                        setHost(i, { capabilities: e.target.checked ? CAPS.filter((x) => x === c || cur.includes(x)) : cur.filter((x) => x !== c) });
                      }} />
                    {c}
                  </label>
                ))}
              </div>
              <label className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 text-xs text-foreground font-semibold">
                CA 경로
                <input className={INPUT} disabled={!canEdit || removed} placeholder="비우면 시스템 CA"
                  value={Array.isArray(h.ca) ? h.ca.join(', ') : h.ca ?? ''}
                  onChange={(e) => {
                    const parts = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
                    setHost(i, { ca: parts.length === 0 ? null : parts.length === 1 && !e.target.value.includes(',') ? e.target.value.trim() : parts });
                  }} aria-label={`호스트 ${i + 1} CA 경로`} />
              </label>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <label className="inline-flex items-center gap-1 text-foreground">
                  <input type="checkbox" disabled={!canEdit || removed} checked={!!h.overridePath} onChange={(e) => setHost(i, { overridePath: e.target.checked || null })} /> override_path
                </label>
                <label className="inline-flex items-center gap-1 text-foreground">
                  <input type="checkbox" disabled={!canEdit || removed} checked={!!h.skipVerify} onChange={(e) => setHost(i, { skipVerify: e.target.checked || null })} /> skip_verify
                </label>
                {h.skipVerify && <span className="px-1.5 rounded-xl bg-status-critical/15 text-status-critical">TLS 검증 끔</span>}
                {h.client != null && <span className="px-1.5 rounded-xl bg-secondary text-muted-foreground">클라이언트 인증서 사용</span>}
                {h.header.length > 0 && <span className="px-1.5 rounded-xl bg-secondary text-muted-foreground">헤더 {h.header.length}</span>}
              </div>
            </fieldset>
          ))}
          <Button size="sm" variant="outline" disabled={!canEdit || removed} onClick={() => update({ ...form, hosts: [...form.hosts, emptyHost()] })}
            title={lockReason ?? '미러 호스트 추가'} aria-label="호스트 추가"><Plus /> 호스트(미러)</Button>
        </MacCard>

        <MacCard title="hosts.toml 미리보기" titleExtra={<span className="text-xs text-muted-foreground">저장될 내용</span>}>
          <pre className="text-xs font-mono bg-secondary rounded-xl p-2.5 overflow-x-auto whitespace-pre">{removed ? '(버전에서 빠짐)' : preview}</pre>
          {entry?.edited && entry.originalText && (
            <p className="mt-2 text-xs text-muted-foreground">폼으로 고친 레지스트리는 다시 만들어 저장하므로 원문 주석은 빠집니다.</p>
          )}
        </MacCard>
      </div>

      <MacCard title="노드 현재 값"
        titleExtra={<span className="text-xs text-muted-foreground">SSH · {versionText != null ? `${versionLabel} 과 비교` : '버전에 없음'}</span>}>
        {(reg?.nodeGroups.length ?? 0) === 0 && (reg?.missingNodes.length ?? 0) === 0 ? (
          <p className="text-xs text-muted-foreground">이 레지스트리를 가진 노드가 없습니다{uncollected.length ? ` · certs.d 미수집 노드 ${uncollected.length}개` : ''}.</p>
        ) : (
          <div className="divide-y divide-border">
            {reg?.nodeGroups.map((g, i) => (
              <NodeGroupRow key={i} nodes={g.nodes} text={g.text} same={g.sameAsVersion} versionText={versionText} />
            ))}
            {reg && reg.missingNodes.length > 0 && (
              <div className="py-2 text-xs flex flex-wrap gap-2 items-center">
                <span className={`px-1.5 rounded-xl ${versionText != null ? levelChip('warning') : levelChip('ok')}`}>없음</span>
                <span className="font-semibold text-foreground">{reg.missingNodes.length}대</span>
                <span className="text-muted-foreground break-all">{reg.missingNodes.join(', ')}</span>
              </div>
            )}
            {uncollected.length > 0 && (
              <p className="pt-2 text-xs text-muted-foreground">certs.d 미수집 노드 {uncollected.length}개 — SSH 수집에서 'certs.d 함께 수집' 을 켜세요.</p>
            )}
          </div>
        )}
      </MacCard>

      <MacCard title="파일" bodyPadding="p-0" titleExtra={<span className="text-xs text-muted-foreground">{reg?.files.length ?? 0}개</span>}>
        {(reg?.files.length ?? 0) === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">수집된 파일이 없습니다.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className={TH}>파일</th><th className={TH}>종류</th><th className={TH}>크기·권한</th><th className={TH}>인증서 · 만료</th><th className={TH}>노드 간</th><th className={TH}>버전</th></tr></thead>
              <tbody>
                {reg?.files.map((f) => (
                  <tr key={f.name}>
                    <td className={`${TD} font-mono`}>{f.name}</td>
                    <td className={TD}>{KIND_LABEL[f.kind]}</td>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>{f.size != null ? `${f.size} B` : '—'}{f.mode ? ` · ${f.mode}` : ''}</td>
                    <td className={TD}>
                      {f.private ? <span className="text-muted-foreground">내용 가져오지 않음 — 존재·권한만</span>
                        : f.cert?.error ? <span className="text-status-warning">{f.cert.error}</span>
                          : f.cert ? (
                            <>
                              <span className="break-all">{f.cert.subject}</span>
                              <br />
                              <span className={`tabular-nums whitespace-nowrap ${f.expiryLevel === 'critical' ? 'text-status-critical font-semibold' : f.expiryLevel === 'warning' ? 'text-status-warning font-semibold' : 'text-muted-foreground'}`}>
                                {f.cert.notAfter?.slice(0, 10)} · {f.daysLeft != null && f.daysLeft < 0 ? `${-f.daysLeft}일 지남` : `D-${f.daysLeft}`}
                              </span>
                            </>
                          ) : f.parseError ? <span className="text-status-critical">해석 실패: {f.parseError}</span> : ''}
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      {f.nodes.length === 0 ? <span className="text-status-warning">노드에 없음</span>
                        : f.variantCount > 1 ? <span className="text-status-warning">{formatNumber(f.variantCount)}가지</span> : `${formatNumber(f.nodes.length)}대 같음`}
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      {f.kind === 'key' ? '감시만' : !f.inVersion ? <span className="text-muted-foreground">없음</span>
                        : f.sameAsVersion ? '같음' : <span className="text-status-warning">다름</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MacCard>
    </div>
  );
}

function NodeGroupRow({ nodes, text, same, versionText }: { nodes: string[]; text: string | null; same: boolean; versionText: string | null }) {
  const differs = versionText != null && !same;
  const [open, setOpen] = useState(differs);
  const diff = useMemo(() => (differs && open ? lineDiff(versionText ?? '', text ?? '') : []), [differs, open, versionText, text]);
  return (
    <div className="py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`px-1.5 rounded-xl ${differs ? levelChip('warning') : levelChip('ok')}`}>{versionText == null ? '수집 값' : differs ? '다름' : '같음'}</span>
        <span className="font-semibold text-foreground">{formatNumber(nodes.length)}대</span>
        <span className="text-muted-foreground break-all">{nodes.join(', ')}</span>
        {text == null && <span className="text-status-warning">hosts.toml 없음(인증서만)</span>}
        {differs && text != null && (
          <button type="button" className="ml-auto text-primary hover:underline" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? '차이 접기' : '차이 보기'}
          </button>
        )}
      </div>
      {differs && open && text != null && (
        <div className="mt-1.5 rounded-xl border border-border overflow-x-auto font-mono">
          {diff.map((l, i) => (
            <div key={i} className={`px-2.5 whitespace-pre ${l.kind === 'add' ? 'bg-status-healthy/15' : l.kind === 'del' ? 'bg-status-critical/15' : ''}`}>
              {l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
