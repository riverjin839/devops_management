/* eslint-disable react-refresh/only-export-components */
import { memo, type ComponentType } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type StatusVariant =
  | 'healthy'
  | 'warning'
  | 'critical'
  | 'pending'
  | 'info'
  | 'neutral'
  | 'loading';

interface StatusBadgeProps {
  variant: StatusVariant;
  label?: string;
  /** 아이콘 표시 여부 (기본 true) — 상태 원은 그리지 않는다(D-266). 로딩 스피너·iconOverride 만 */
  icon?: boolean;
  /** 아이콘 덮어쓰기 */
  iconOverride?: ComponentType<{ className?: string }>;
  size?: 'sm' | 'md';
  className?: string;
  title?: string;
}

const DEFAULT_LABEL: Record<StatusVariant, string> = {
  healthy: '정상', warning: '경고', critical: '위험', pending: '미연결', info: 'Info', neutral: '—', loading: '로딩',
};

/**
 * 상태 원 색 — 모든 상태가 같은 채운 원, 상태는 색으로만 구분한다. 글자 없는 아이콘 자리 전용(D-266 — 글자가 있는 배지·표는 원 없이 색 글자).
 * 경고·위험은 면 채우기용 상태색, 정상은 중립(Manager 클래식 테마만 `.status-ok` 로 녹색), 중립·미연결은 회색.
 */
const CIRCLE: Record<StatusVariant, { svg: string; fill: string; faded?: boolean }> = {
  healthy:  { svg: 'text-muted-foreground status-ok', fill: 'fill-current' },
  warning:  { svg: '', fill: 'fill-status-warning' },
  critical: { svg: '', fill: 'fill-status-critical' },
  pending:  { svg: '', fill: 'fill-status-unknown' },
  info:     { svg: '', fill: 'fill-status-info' },
  neutral:  { svg: 'text-muted-foreground', fill: 'fill-current', faded: true },
  loading:  { svg: '', fill: 'fill-status-info' },
};

/** 상태 원(장식) — 이름은 감싸는 요소의 `title`/`aria-label` 로 준다. 기본 16px 칸에 지름 10px. */
export function StatusCircle({ variant, className }: { variant: StatusVariant; className?: string }) {
  const c = CIRCLE[variant];
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={cn('h-4 w-4 shrink-0', c.svg, className)}>
      <circle cx="8" cy="8" r="5" className={c.fill} fillOpacity={c.faded ? 0.45 : 1} />
    </svg>
  );
}

// 상태 토큰 — 글자는 4.5:1 대비를 보장하는 text-status-*(→ --status-*-text), 면은 bg/border-status-*/N.
// 정상(healthy)·중립은 색을 쓰지 않는다 — 상태색은 비정상에만 (DESIGN_SYSTEM §12.12-3, D-119·D-132).
const VARIANT_CLS: Record<StatusVariant, string> = {
  healthy:  'bg-secondary text-muted-foreground border-border',
  warning:  'bg-status-warning/10 text-status-warning border-status-warning/30',
  critical: 'bg-status-critical/10 text-status-critical border-status-critical/30',
  pending:  'bg-status-unknown/10 text-status-unknown border-status-unknown/30',
  info:     'bg-status-info/10 text-status-info border-status-info/30',
  neutral:  'bg-secondary text-muted-foreground border-border',
  loading:  'bg-status-info/10 text-status-info border-status-info/30',
};

function StatusBadgeBase({
  variant, label, icon = true, iconOverride, size = 'sm', className = '', title,
}: StatusBadgeProps) {
  const displayLabel = label ?? DEFAULT_LABEL[variant];
  const sizeCls = size === 'md'
    ? 'text-sm px-2 py-0.5'
    : 'text-xs px-1.5 py-0.5';
  const iconCls = size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-medium ${sizeCls} ${VARIANT_CLS[variant]} ${className}`}
      title={title ?? displayLabel}
    >
      {icon && (iconOverride ? <IconOverride Icon={iconOverride} className={iconCls} />
        : variant === 'loading' ? <Loader2 className={`${iconCls} animate-spin`} aria-hidden="true" /> : null)}
      {displayLabel}
    </span>
  );
}

function IconOverride({ Icon, className }: { Icon: ComponentType<{ className?: string }>; className: string }) {
  return <Icon className={className} />;
}

export const StatusBadge = memo(StatusBadgeBase);

/**
 * lucide 아이콘 자리에 그대로 끼우는 상태 원 — `{ Icon: CIRCLE_ICON.warning }` 처럼 상태 → 아이콘 맵이나
 * `ok ? <CIRCLE_ICON.healthy … /> : …` 에 쓴다. 넘어온 `text-*` 색은 무시되고 상태 색만 쓰인다(크기 클래스는 반영).
 */
function circleIcon(variant: StatusVariant) {
  const C = ({ className }: { className?: string }) => <StatusCircle variant={variant} className={className} />;
  C.displayName = `CircleIcon(${variant})`;
  return C;
}
export const CIRCLE_ICON = {
  healthy: circleIcon('healthy'),
  warning: circleIcon('warning'),
  critical: circleIcon('critical'),
  pending: circleIcon('pending'),
  info: circleIcon('info'),
  neutral: circleIcon('neutral'),
} satisfies Record<Exclude<StatusVariant, 'loading'>, ComponentType<{ className?: string }>>;

// ── 아이콘만 (글자 라벨 없이 색으로 구분) ────────────────────────
// 상태 이름은 툴팁·스크린리더(`title`/`aria-label`)로만 전한다.
export function StatusIcon({ variant, title, className = '' }: { variant: StatusVariant; title?: string; className?: string }) {
  const label = title ?? DEFAULT_LABEL[variant];
  return (
    <span role="img" aria-label={label} title={label} className={`inline-flex items-center ${className}`}>
      {variant === 'loading'
        ? <Loader2 className="h-4 w-4 animate-spin text-status-info" aria-hidden="true" />
        : <StatusCircle variant={variant} />}
    </span>
  );
}

// ── 더 작은 dot (테이블 셀 왼쪽 등) ─────────────────────────────────
interface StatusDotProps {
  variant: StatusVariant;
  pulse?: boolean;
  className?: string;
  title?: string;
}

export function StatusDot({ variant, pulse = false, className = '', title }: StatusDotProps) {
  const colorMap: Record<StatusVariant, string> = {
    healthy:  'bg-muted-foreground/40',
    warning:  'bg-status-warning',
    critical: 'bg-status-critical',
    pending:  'bg-status-unknown',
    info:     'bg-status-info',
    neutral:  'bg-muted-foreground/40',
    loading:  'bg-status-info',
  };
  return (
    <span
      className={`inline-block w-2 h-2 rounded-full ${colorMap[variant]} ${pulse ? 'animate-pulse-slow' : ''} ${className}`}
      title={title}
      aria-hidden="true"
    />
  );
}

/** cluster.status 같은 string 에서 variant 로 매핑 */
export function statusToVariant(status: string | null | undefined): StatusVariant {
  switch (status) {
    case 'healthy': return 'healthy';
    case 'warning': return 'warning';
    case 'critical': return 'critical';
    case 'pending': return 'pending';
    case 'ok': return 'healthy';
    case 'error': return 'critical';
    case 'timeout': return 'warning';
    case 'auth_error':
    case 'connect_error': return 'critical';
    default: return 'neutral';
  }
}
