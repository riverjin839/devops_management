import { useCallback, useState } from 'react';

export const META_COLUMN_MAX = 8;

const isMetaColumn = (v: unknown): v is string => typeof v === 'string' && /^(label|annotation):./.test(v);

/** 열 머리글 — 접두사(`app.kubernetes.io/`)를 뗀 이름. 전체 키는 hover 로 보인다. */
export function metaColumnLabel(col: string): string {
  const key = col.slice(col.indexOf(':') + 1);
  return key.slice(key.lastIndexOf('/') + 1);
}

export function metaColumnTitle(col: string): string {
  const at = col.indexOf(':');
  return `${col.slice(0, at) === 'label' ? '라벨' : '어노테이션'} ${col.slice(at + 1)}`;
}

/** 종류별 사용자 열(`label:<키>` · `annotation:<키>`) — localStorage `pep:k8s:metacols:{종류}`. */
export function useMetaColumns(tableKey: string) {
  const storageKey = `pep:k8s:metacols:${tableKey}`;
  const [columns, setColumns] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(saved) ? saved.filter(isMetaColumn).slice(0, META_COLUMN_MAX) : [];
    } catch { return []; }
  });
  const toggle = useCallback((col: string) => {
    setColumns((prev) => {
      const next = prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col].slice(0, META_COLUMN_MAX);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* 저장 못 해도 이번 화면에는 반영 */ }
      return next;
    });
  }, [storageKey]);
  return { columns, toggle };
}
