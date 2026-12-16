// DevOps 랜딩(`/`)과 메인 레일이 함께 쓰는 서비스 6종 — 이름·한 줄 설명·진입 경로·아이콘·구분색(--chart-N).
// 진입 화면은 이미 있는 화면이다: K8S = DevOps Manager(`/manager`), CI/CD·Nexus·Keycloak = 공통 서비스(`?service=`),
// 관측 = Observability, 문서 = 문서함.
import { Activity, FileText, GitBranch, KeyRound, Package, ShipWheel, type LucideIcon } from 'lucide-react';

export interface DevopsService {
  key: string;
  title: string;
  desc: string;
  to: string;
  Icon: LucideIcon;
  /** 3D 카드 면 색 — 카테고리 색 토큰(`--chart-N`)만 */
  tone: string;
  /** 이 경로 아래에 있으면 레일에서 활성 */
  match: (pathname: string, search: string) => boolean;
}

const commonService = (service: string) => (p: string, s: string) =>
  p === '/common-services' && new URLSearchParams(s).get('service') === service;

export const DEVOPS_SERVICES: DevopsService[] = [
  { key: 'k8s', title: 'K8S MANAGEMENT', desc: '클러스터 상태·점검·운영', to: '/manager', Icon: ShipWheel,
    tone: 'bg-chart-1 [--deep:var(--chart-1)]', match: (p) => p === '/manager' || p.startsWith('/manager/') },
  { key: 'cicd', title: 'CICD', desc: 'Jenkins·ArgoCD 빌드와 배포', to: '/common-services?service=jenkins', Icon: GitBranch,
    tone: 'bg-chart-2 [--deep:var(--chart-2)]', match: (p, s) => commonService('jenkins')(p, s) || commonService('argocd')(p, s) },
  { key: 'nexus', title: 'NEXUS', desc: '이미지·패키지 저장소', to: '/common-services?service=nexus', Icon: Package,
    tone: 'bg-chart-3 [--deep:var(--chart-3)]', match: commonService('nexus') },
  { key: 'keycloak', title: 'KEYCLOAK', desc: '인증·SSO 계정 관리', to: '/common-services?service=keycloak', Icon: KeyRound,
    tone: 'bg-chart-4 [--deep:var(--chart-4)]', match: commonService('keycloak') },
  { key: 'observability', title: 'OBSERVABILITY', desc: '메트릭·로그 대시보드', to: '/observability', Icon: Activity,
    tone: 'bg-chart-5 [--deep:var(--chart-5)]', match: (p) => p === '/observability' || p.startsWith('/observability/') },
  { key: 'document', title: 'DOCUMENT', desc: '운영 문서·가이드', to: '/documents', Icon: FileText,
    tone: 'bg-chart-6 [--deep:var(--chart-6)]', match: (p) => p === '/documents' || p.startsWith('/documents/') },
];
