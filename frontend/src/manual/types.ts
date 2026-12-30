/** 사용 매뉴얼 데이터 형식 — 기본 내용은 `content/*.ts`, 화면에서 고친 내용은 서버(`/manuals`)가 덮어쓴다. */
export interface ManualNote {
  kind: 'tip' | 'warn';
  text: string;
}

export interface ManualSection {
  id: string;
  title: string;
  /** 문단 */
  body?: string[];
  /** 번호 순서가 있는 절차 */
  steps?: string[];
  /** 복사해 쓰는 명령 */
  code?: string;
  /** 순서 없는 목록 */
  items?: string[];
  notes?: ManualNote[];
}

export const MANUAL_GROUPS = [
  '홈·시스템',
  'K8S 운영',
  'K8S 점검',
  '인프라·네트워크·스토리지',
  'DevOps·업무',
  '지식·문서',
  '개발',
] as const;

export interface ManualTopic {
  key: string;
  group: (typeof MANUAL_GROUPS)[number];
  title: string;
  /** 「화면 열기」 링크 — 파라미터 없는 실제 주소. 화면이 아닌 절차면 비운다 */
  route?: string;
  /** 상단바 「사용법」이 이 매뉴얼을 여는 라우트 패턴(react-router `matchPath`) */
  paths: string[];
  /** 목차·헤더 한 줄 요약 */
  summary: string;
  sections: ManualSection[];
}
