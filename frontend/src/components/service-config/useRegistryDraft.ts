// CONTAINERD certs.d 초안 — 레지스트리별 편집 폼과 버전에 담을 파일. 설정 탭 초안(draft)과 같은 저장 바·저장 버튼을 쓴다.
// 기본 그룹: 버전에 든 레지스트리 전체가 초안. 노드 그룹: 이 그룹이 재정의한 레지스트리만(편집하면 재정의가 된다).
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RegistryHostForm, RegistryHostsView } from '@/types';
import type { DraftChange } from './SaveVersionDialog';
import { formProblems, renderHostsToml } from './registryToml';

export interface RegistryDraftEntry {
  ns: string;
  form: RegistryHostForm;
  /** 폼을 고쳤는가 — 안 고친 레지스트리는 노드에서 가져온 원문(주석 포함)을 그대로 저장한다. */
  edited: boolean;
  /** 원문 hosts.toml(버전 값) — 없으면 새로 만든 레지스트리. */
  originalText: string | null;
  /** hosts.toml 밖의 버전 파일(인증서) — 그대로 이어서 저장한다. */
  otherFiles: { name: string; content: string }[];
}

function initialEntries(reg: RegistryHostsView | null | undefined, groupMode: boolean): Record<string, RegistryDraftEntry> {
  const out: Record<string, RegistryDraftEntry> = {};
  for (const r of reg?.registries ?? []) {
    if (groupMode ? !r.overridden : !r.inVersion) continue;
    out[r.ns] = {
      ns: r.ns, form: r.form, edited: false, originalText: r.versionText,
      otherFiles: r.versionFiles.filter((f) => f.name !== 'hosts.toml'),
    };
  }
  return out;
}

export function entryText(e: RegistryDraftEntry): string {
  return !e.edited && e.originalText != null ? e.originalText : renderHostsToml(e.form);
}

export function useRegistryDraft(reg: RegistryHostsView | null | undefined, groupMode: boolean, scopeKey: string) {
  const initial = useMemo(() => initialEntries(reg, groupMode), [reg, groupMode]);
  const [entries, setEntries] = useState<Record<string, RegistryDraftEntry>>({});
  const [scope, setScope] = useState('');
  useEffect(() => {
    if (reg !== undefined && scope !== scopeKey) {
      setEntries(initial);
      setScope(scopeKey);
    }
  }, [reg, scopeKey, scope, initial]);

  const changes: DraftChange[] = useMemo(() => {
    const out: DraftChange[] = [];
    for (const ns of [...new Set([...Object.keys(initial), ...Object.keys(entries)])].sort()) {
      const a = initial[ns];
      const b = entries[ns];
      if (a && !b) out.push({ key: `certs.d/${ns}/`, before: groupMode ? '재정의' : '있음', after: groupMode ? '상속으로 되돌림' : '삭제' });
      else if (!a && b) out.push({ key: `certs.d/${ns}/hosts.toml`, before: '', after: groupMode ? '재정의' : '추가' });
      else if (a && b && b.edited && renderHostsToml(a.form) !== renderHostsToml(b.form)) out.push({ key: `certs.d/${ns}/hosts.toml`, before: '버전 값', after: '수정' });
    }
    return out;
  }, [initial, entries, groupMode]);

  const problems = useMemo(() => Object.values(entries).flatMap((e) => (e.edited ? formProblems(e.form).map((p) => `${e.ns}: ${p}`) : [])), [entries]);

  const setForm = useCallback((ns: string, form: RegistryHostForm, base?: Omit<RegistryDraftEntry, 'form' | 'edited'>) => {
    setEntries((cur) => {
      const prev = cur[ns] ?? (base ? { ...base, form, edited: true } : null);
      if (!prev) return cur;
      return { ...cur, [ns]: { ...prev, form, edited: true } };
    });
  }, []);
  const remove = useCallback((ns: string) => setEntries((cur) => {
    const next = { ...cur };
    delete next[ns];
    return next;
  }), []);
  const reset = useCallback(() => setEntries(initial), [initial]);

  /** 저장 본문 — 바뀐 게 없으면 null(직전 버전 파일을 이어받는다). */
  const filesPayload = useMemo(() => {
    if (changes.length === 0) return null;
    return Object.values(entries).flatMap((e) => [
      { path: `${e.ns}/hosts.toml`, content: entryText(e) },
      ...e.otherFiles.map((f) => ({ path: `${e.ns}/${f.name}`, content: f.content })),
    ]);
  }, [changes, entries]);

  return { entries, initial, changes, problems, setForm, remove, reset, filesPayload };
}

export type RegistryDraft = ReturnType<typeof useRegistryDraft>;
