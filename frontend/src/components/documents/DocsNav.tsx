import { useLocation, useNavigate } from 'react-router-dom';
import { SegTabs } from '@/components/common';

const DOCS_TABS = [
  ['/documents', '문서', '문서 트리·서비스 × 유형·전체 문서 표'],
  ['/documents/templates', '템플릿', '파트가 함께 고쳐 쓰는 문서 틀'],
  ['/documents/work', '작업·장애', '업무·장애 기록을 문서로 정리'],
  ['/documents/proposals', 'AI 정리', 'LLM 이 여러 문서를 묶어 만든 새 페이지 초안 — 승인해야 문서가 된다'],
  ['/documents/settings', '연동', '내보내기·가져오기·메신저 알림·draw.io 주소'],
] as const;

type DocsPath = (typeof DOCS_TABS)[number][0];

/** 문서 허브 하위 화면 전환 — 모든 /documents/* 화면 헤더 아래 같은 자리. */
export function DocsNav() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const value = (DOCS_TABS.find(([p]) => p !== '/documents' && pathname.startsWith(p))?.[0] ?? '/documents') as DocsPath;
  return <SegTabs<DocsPath> mode="tabs" size="md" label="문서 화면" value={value} options={DOCS_TABS} onChange={(p) => navigate(p)} />;
}
