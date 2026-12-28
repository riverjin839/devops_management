import { Play } from 'lucide-react';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';

interface StatusMeta {
  label: string;
  cls: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const STATUS_META: Record<string, StatusMeta> = {
  ok:            { label: '정상',      cls: 'bg-secondary text-muted-foreground border-border', Icon: CIRCLE_ICON.healthy },
  error:         { label: '에러',      cls: 'bg-status-critical/10 text-status-critical border-status-critical/30',             Icon: CIRCLE_ICON.critical },
  timeout:       { label: '타임아웃',  cls: 'bg-status-warning/10 text-status-warning border-status-warning/30',       Icon: CIRCLE_ICON.warning },
  auth_error:    { label: '인증 실패', cls: 'bg-status-warning/10 text-status-warning border-status-warning/30', Icon: CIRCLE_ICON.warning },
  connect_error: { label: '연결 실패', cls: 'bg-status-unknown/10 text-status-unknown border-status-unknown/30',       Icon: CIRCLE_ICON.pending },
  running:       { label: '실행 중',   cls: 'bg-status-info/10 text-status-info border-status-info/30',    Icon: Play },
  unknown:       { label: '미실행',    cls: 'bg-muted text-muted-foreground border-border',             Icon: CIRCLE_ICON.neutral },
};

interface StatusPillProps {
  status: string;
  /** 기본 사이즈 mini(text-xs) — 표 / 슬라이드오버용. */
  size?: 'mini' | 'sm';
  className?: string;
}

export function StatusPill({ status, size = 'mini', className = '' }: StatusPillProps) {
  const meta = STATUS_META[status] ?? STATUS_META.unknown;
  const { Icon } = meta;
  const sizeCls = size === 'mini' ? 'text-xs px-2 py-0.5' : 'text-sm px-2.5 py-1';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border font-medium ${sizeCls} ${meta.cls} ${className}`}>
      <Icon className="w-3 h-3" />
      {meta.label}
    </span>
  );
}
