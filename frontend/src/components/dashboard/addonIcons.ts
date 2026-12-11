import {
  Database, Server, SlidersHorizontal, Globe, Package, Wrench, RefreshCw, ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

/**
 * 기본 애드온 타입 → lucide 아이콘. 카드·추가 모달이 함께 쓴다.
 * DB 의 icon 필드(템플릿 기본값이 이모지)는 사용자가 직접 고른 커스텀 아이콘일 때만 쓴다
 * (DESIGN_SYSTEM §12.12-9, D-126 · D-252).
 */
export const ADDON_TYPE_ICON: Record<string, LucideIcon> = {
  'etcd-leader': Database,
  'node-check': Server,
  'control-plane': SlidersHorizontal,
  'system-pod': Globe,
  nexus: Package,
  jenkins: Wrench,
  argocd: RefreshCw,
  keycloak: ShieldCheck,
};
