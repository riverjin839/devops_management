/** `/k8s-rbac` 의 작은 표시 컴포넌트 — 리소스·verb 태그. */

/**
 * 리소스·verb 를 작은 태그로. `write` 는 쓰기·전역처럼 **눈여겨볼 값**을 진한 테두리·굵기로만 가른다 —
 * 상태색(경고)은 실제 위험 판정(grantRiskReasons)에만 쓴다(§12.12-3).
 * `onClick` 을 주면 `<button>` 로 렌더돼 다른 탭의 대상(예: 연결된 롤)으로 바로 이동하는
 * 링크처럼 동작한다 — hover 밑줄 + focus 링으로 눌리는 요소임을 드러낸다.
 */
export function Tag({
  children,
  tone = 'default',
  onClick,
  title,
}: {
  children: React.ReactNode;
  tone?: 'default' | 'write' | 'muted';
  onClick?: () => void;
  title?: string;
}) {
  const cls =
    tone === 'write'
      ? 'bg-secondary border-foreground/30 text-foreground font-semibold'
      : tone === 'muted'
        ? 'bg-secondary border-border text-muted-foreground italic'
        : 'bg-secondary border-border text-foreground';
  const base = `inline-block font-mono text-xs px-1.5 py-px rounded-md border mr-1 mb-1 ${cls}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        className={`${base} hover:underline hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 cursor-pointer`}
      >
        {children}
      </button>
    );
  }
  return <span className={base}>{children}</span>;
}

