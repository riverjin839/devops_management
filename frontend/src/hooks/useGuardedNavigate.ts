import type { MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { parseClusterPath } from '@/lib/clusterHref';
import { useClusterSwitchGuardStore } from '@/stores/clusterSwitchGuardStore';

/** 열린 SSH·k9s 세션이 있으면 확인을 거치는 이동(D-244·D-246) — 레일·상단바·운영/점검 전환이 쓴다. */
export function useGuardedNavigate() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const guard = useClusterSwitchGuardStore((s) => s.guard);
  const held = (path: string) => {
    const current = parseClusterPath(pathname).clusterId ?? '';
    return guard?.({ clusterId: parseClusterPath(path).clusterId ?? current, path }) ?? false;
  };
  return {
    go: (path: string) => { if (!held(path)) navigate(path); },
    /** `<Link onClick>` 용 — 새 탭으로 여는 클릭은 막지 않는다. */
    onLinkClick: (path: string) => (e: MouseEvent) => {
      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && held(path)) e.preventDefault();
    },
  };
}
