import { Boxes, GitBranch, Hammer, HardDrive, KeyRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ManagerDevopsKind } from '@/types';

/** DevOps 관리 서비스 종류 아이콘. */
export const DEVOPS_ICON: Record<ManagerDevopsKind, LucideIcon> = {
  jenkins: Hammer, argocd: GitBranch, keycloak: KeyRound, isilon: HardDrive, nexus: Boxes,
};
