import type { DocType, WorkGuideTreeNode } from '@/types';
import { DOC_SERVICES, DOC_TYPE_LABEL, DOC_TYPES, NO_SERVICE, serviceLabel } from './docAxes';

/** 서비스 탭의 묶음 줄 — 문서가 아니라 화면에만 있는 노드다. */
export interface ServiceGroup {
  service: string;
  docType: DocType | '';
  /** 묶음 안 문서 수 */
  count: number;
}

export const groupId = (service: string, docType: string) => `svc:${service}${docType ? `:${docType}` : ''}`;

/**
 * 서비스 → 유형 → 문서 트리. 상위 문서 위계는 쓰지 않고 문서의 서비스·유형 속성만 본다.
 * 하위 문서만 거느린 폴더 문서(서비스·유형 없음)는 분류할 것이 없어 뺀다.
 */
export function buildServiceTree(nodes: WorkGuideTreeNode[]) {
  const parents = new Set(nodes.map((n) => n.parentId));
  const docs = nodes.filter((n) => !parents.has(n.id) || n.serviceKey || n.docType);
  const out: WorkGuideTreeNode[] = [];
  const groups = new Map<string, ServiceGroup>();
  const addGroup = (service: string, docType: DocType | '', parentId: string | null, title: string, count: number) => {
    const id = groupId(service, docType);
    groups.set(id, { service, docType, count });
    out.push({ id, parentId, title, docType: null, serviceKey: null, status: 'active', visibility: 'shared', sortOrder: 0, updatedAt: '' });
    return id;
  };

  // 카탈로그에서 빠진 옛 서비스 key 의 문서도 그 key 묶음으로 보인다.
  const known = DOC_SERVICES.map((s) => s.key as string);
  const extra = [...new Set(docs.map((d) => d.serviceKey).filter((k): k is string => !!k && !known.includes(k)))];
  for (const service of [...known, ...extra, NO_SERVICE]) {
    const mine = docs.filter((d) => (d.serviceKey || NO_SERVICE) === service);
    if (!mine.length) continue;
    const sid = addGroup(service, '', null, service === NO_SERVICE ? '서비스 없음' : serviceLabel(service), mine.length);
    for (const t of DOC_TYPES) {
      const list = mine.filter((d) => d.docType === t);
      if (!list.length) continue;
      const tid = addGroup(service, t, sid, DOC_TYPE_LABEL[t], list.length);
      out.push(...list.map((d) => ({ ...d, parentId: tid })));
    }
    out.push(...mine.filter((d) => !d.docType).map((d) => ({ ...d, parentId: sid })));
  }
  return { nodes: out, groups };
}
