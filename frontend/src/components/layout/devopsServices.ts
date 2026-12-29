// DevOps 홈(`/`)과 메인 레일이 함께 쓰는 서비스 7종 — 이름·한 줄 설명·진입 경로·아이콘·구분색(--chart-N).
// 진입 화면은 이미 있는 화면이다: K8S 운영 = `/manager`, K8S 점검 = `/inspect`, K8S 구축 = `/build`, CI/CD·Nexus·Keycloak = 공통 서비스(`?service=`),
// 문서 = 문서함. 홈의 NEXUS 카드는 등록된 Nexus 웹 화면을 새 탭으로 연다(`webService`). 관측(OBSERVABILITY)은 관측 지표 화면을 지우며 뺐다(2026-12-19).
import {
  Check, ClipboardCheck, Download, FileText, GitBranch, Hammer, KeyRound, Package, Play, Plus, Search, ShipWheel, User, type LucideIcon,
} from 'lucide-react';

export interface DevopsService {
  key: string;
  title: string;
  desc: string;
  to: string;
  Icon: LucideIcon;
  /** 카드 미니 배지 색 — 카테고리 색 토큰(`--chart-N`)만 */
  tone: string;
  /** 홈 카드 대표 아이콘 오른쪽 아래에 걸치는 미니 배지 — 대표 기능 기호와 그 이름 */
  Badge: LucideIcon;
  badgeLabel: string;
  /** 홈 카드가 이 공통 서비스 인스턴스의 주소(`endpointUrl`)를 새 탭으로 연다 — 등록된 주소가 없으면 `to` */
  webService?: string;
  /** 이 경로 아래에 있으면 레일에서 활성 */
  match: (pathname: string, search: string) => boolean;
}

const commonService = (service: string) => (p: string, s: string) =>
  p === '/common-services' && new URLSearchParams(s).get('service') === service;

export const DEVOPS_SERVICES: DevopsService[] = [
  { key: 'k8s', title: 'K8S 운영', desc: '클러스터 상태·자원·콘솔', to: '/manager', Icon: ShipWheel,
    tone: 'bg-chart-1/55', Badge: Play, badgeLabel: '운영', match: (p) => p === '/manager' || p.startsWith('/manager/') },
  { key: 'inspect', title: 'K8S 점검', desc: '인스펙터·AI 진단·장애 분석', to: '/inspect', Icon: ClipboardCheck,
    tone: 'bg-chart-5/55', Badge: Check, badgeLabel: '점검', match: (p) => p === '/inspect' || p.startsWith('/inspect/') },
  { key: 'build', title: 'K8S 구축', desc: '신규 구축·업그레이드·노드', to: '/build', Icon: Hammer,
    tone: 'bg-chart-3/55', Badge: Plus, badgeLabel: '구축', match: (p) => p === '/build' || p.startsWith('/build/') },
  { key: 'cicd', title: 'CICD', desc: 'Jenkins·ArgoCD 빌드와 배포', to: '/common-services?service=jenkins', Icon: GitBranch,
    tone: 'bg-chart-2/55', Badge: Play, badgeLabel: '배포 실행', match: (p, s) => commonService('jenkins')(p, s) || commonService('argocd')(p, s) },
  { key: 'nexus', title: 'NEXUS', desc: '이미지·패키지 저장소', to: '/common-services?service=nexus', Icon: Package,
    tone: 'bg-chart-3/55', Badge: Download, badgeLabel: '받기', webService: 'nexus', match: commonService('nexus') },
  { key: 'keycloak', title: 'KEYCLOAK', desc: '인증·SSO 계정 관리', to: '/common-services?service=keycloak', Icon: KeyRound,
    tone: 'bg-chart-4/55', Badge: User, badgeLabel: '계정', match: commonService('keycloak') },
  { key: 'document', title: 'DOCUMENT', desc: '운영 문서·가이드', to: '/documents', Icon: FileText,
    tone: 'bg-chart-6/55', Badge: Search, badgeLabel: '검색', match: (p) => p === '/documents' || p.startsWith('/documents/') },
];
