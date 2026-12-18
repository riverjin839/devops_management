import { NavLink } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useNavCatalog } from '@/hooks/useNavCatalog';
import { useDocIndexSummary } from '@/hooks/useDocIndex';
import { useAssistantUiStore } from '@/stores/assistantUiStore';
import { cn } from '@/lib/utils';
import type { ScreenGroup } from './screenGroups';

const NAV_ITEM = 'flex h-8 items-center gap-2 rounded-xl px-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const NAV_ACTIVE = 'bg-secondary text-foreground';

/** 문서 관리 링크 옆 「확인 필요」 건수 — 문제가 있을 때만(정상이면 숫자 없음). */
function DocProblemCount() {
  const { data } = useDocIndexSummary();
  // 「전체」 목록과 같게 트렌드(외부 기사)는 세지 않는다.
  const n = data?.kinds.reduce((sum, k) => sum + (k.kind === 'trend' ? 0 : k.problems), 0) ?? 0;
  if (!n) return null;
  return <span className="ml-auto tabular-nums text-xs text-status-warning" title={`확인 필요 ${n}건`}>{n}</span>;
}

/** 펼친 사이드바의 화면 묶음 — 머리글을 눌러 펼치고 접는다(브라우저에 기억). 링크는 기존 화면으로 간다. */
export function AssistantScreenGroups({ groups }: { groups: ScreenGroup[] }) {
  const { navMap, getLabel } = useNavCatalog();
  const openGroups = useAssistantUiStore((s) => s.openGroups);
  const toggleGroup = useAssistantUiStore((s) => s.toggleGroup);

  return (
    <>
      {groups.map(({ group, label, paths }) => {
        const open = openGroups.includes(group.id);
        const listId = `assistant-group-${group.id}`;
        const Chevron = open ? ChevronDown : ChevronRight;
        return (
          <div key={group.id} className="mb-1">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => toggleGroup(group.id)}
              className="flex h-7 w-full items-center gap-1 rounded-xl px-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Chevron className="h-3.5 w-3.5" aria-hidden />
              <span className="flex-1 text-left">{label}</span>
              <span className="tabular-nums text-faint">{paths.length}</span>
            </button>
            {open && (
              <nav id={listId} aria-label={label} className="space-y-0.5">
                {paths.map((p) => {
                  const Icon = navMap[p].icon;
                  return (
                    <NavLink key={p} to={p} className={({ isActive }) => cn(NAV_ITEM, isActive && NAV_ACTIVE)}>
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{getLabel(p)}</span>
                      {p === '/documents' && <DocProblemCount />}
                    </NavLink>
                  );
                })}
              </nav>
            )}
          </div>
        );
      })}
    </>
  );
}
