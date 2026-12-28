import { Globe, Lock, Repeat } from 'lucide-react';
import type { IpScope } from './cidrMath';

export const SCOPE_BADGE: Record<IpScope, { label: string; cls: string; icon: typeof Lock }> = {
  private: { label: '사설', cls: 'bg-chart-1/10 text-chart-1-text border-chart-1/30', icon: Lock },
  loopback: { label: '루프백', cls: 'bg-secondary text-muted-foreground border-border', icon: Repeat },
  public: { label: '공인', cls: 'bg-chart-3/10 text-chart-3-text border-chart-3/30', icon: Globe },
};

export const HUE_TOKENS = {
  amber:   { bg: 'bg-chart-3/10', border: 'border-chart-3/30', dot: 'bg-chart-3', text: 'text-chart-3-text' },
  rose:    { bg: 'bg-chart-5/10', border: 'border-chart-5/30', dot: 'bg-chart-5', text: 'text-chart-5-text' },
  fuchsia: { bg: 'bg-chart-4/10', border: 'border-chart-4/30', dot: 'bg-chart-4', text: 'text-chart-4-text' },
  orange:  { bg: 'bg-chart-7/10', border: 'border-chart-7/30', dot: 'bg-chart-7', text: 'text-chart-7-text' },
  cyan:    { bg: 'bg-chart-6/10', border: 'border-chart-6/30', dot: 'bg-chart-6', text: 'text-chart-6-text' },
} as const;
