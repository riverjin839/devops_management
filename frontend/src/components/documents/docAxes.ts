import { SERVICE_BY_KEY, SERVICE_CATALOG } from '@/components/services/serviceCatalog';
import type { DocType } from '@/types';

/** 문서 유형(D-287) — 값 원천은 backend services/guide_access.DOC_TYPES */
export const DOC_TYPE_LABEL: Record<DocType, string> = {
  sop: 'SOP', history: '작업 이력', incident: '장애 대응', ops: '운영 작업',
  design: '설계', meeting: '회의', etc: '기타',
};
export const DOC_TYPES = Object.keys(DOC_TYPE_LABEL) as DocType[];

/** 서비스 축 — 서비스 카탈로그(업무 관리와 같은 key) */
export const DOC_SERVICES = SERVICE_CATALOG.filter((s) => s.key !== 'other');
/** 서비스를 정하지 않은 문서를 가리키는 필터·묶음 값 */
export const NO_SERVICE = '_none';
export const serviceLabel = (key: string | null | undefined) =>
  key ? SERVICE_BY_KEY[key]?.label ?? key : '';
