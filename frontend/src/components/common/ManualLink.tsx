import { Link, useLocation } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { manualForPath } from '@/manual/manuals';

/**
 * 상단바의 「사용법」 — 현재 라우트의 매뉴얼(`/manual/:topic`)을 연다.
 * 새 탭으로 열어 작업 중인 화면(터미널 세션·입력 중인 폼)을 잃지 않게 한다.
 */
export function ManualLink() {
  const { pathname } = useLocation();
  const manual = manualForPath(pathname);
  if (!manual) return null;
  return (
    <Link
      to={`/manual/${manual.key}`}
      target="_blank"
      rel="noopener"
      title={`${manual.title} 사용법 (새 탭)`}
      aria-label={`${manual.title} 사용법 (새 탭에서 열림)`}
      className="flex items-center justify-center w-8 h-8 rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-transparent dark:hover:bg-secondary"
    >
      <BookOpen className="w-4 h-4" aria-hidden="true" />
    </Link>
  );
}
