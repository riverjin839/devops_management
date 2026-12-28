import { useState } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { FolderKanban, MessageSquarePlus, PanelLeftClose, PanelLeftOpen, Pencil, Puzzle, Trash2 } from 'lucide-react';
import { ConfirmDialog, useToast } from '@/components/common';
import { useAssistantConversations, useDeleteConversation, useRenameConversation } from '@/hooks/useAssistant';
import { useAssistantUiStore } from '@/stores/assistantUiStore';
import { cn } from '@/lib/utils';
import { ASSISTANT_BASE, ASSISTANT_NAME, errorText, groupByAge } from './shared';
import { AssistantScreenGroups } from './AssistantScreenGroups';
import { useAssistantScreenGroups } from './screenGroups';

const NAV_ITEM = 'flex h-8 items-center gap-2 rounded-xl px-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const NAV_ACTIVE = 'bg-secondary text-foreground';
const ICON_BTN = 'flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * DEVOPS AI ASSISTANT 보조 사이드바 — 새 대화 · 기능 센터 · 프로젝트 · 업무/지식·문서 화면 묶음 · 채팅(대화 이력).
 * 상단바 앱 제거(2026-12-14) 뒤 업무 도메인 화면의 진입로다 — 묶음은 `AssistantScreenGroups`.
 * 접으면 48px 아이콘 레일(상태는 브라우저에 기억). 메인 사이드바에 flush(좌측 공백 0).
 */
export function AssistantSidebar() {
  const collapsed = useAssistantUiStore((s) => s.collapsed);
  const toggle = useAssistantUiStore((s) => s.toggleCollapsed);
  const expandToGroup = useAssistantUiStore((s) => s.expandToGroup);
  const screenGroups = useAssistantScreenGroups();
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: convs = [] } = useAssistantConversations();
  const rename = useRenameConversation();
  const del = useDeleteConversation();
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);

  const toggleLabel = collapsed ? '사이드바 펼치기' : '사이드바 접기';

  if (collapsed) {
    return (
      <aside aria-label={ASSISTANT_NAME} className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-border bg-card py-2">
        <button type="button" onClick={toggle} title={toggleLabel} aria-label={toggleLabel} className={ICON_BTN}>
          <PanelLeftOpen className="h-4 w-4" />
        </button>
        <Link to={ASSISTANT_BASE} title="새 대화" aria-label="새 대화" className={ICON_BTN}>
          <MessageSquarePlus className="h-4 w-4" />
        </Link>
        <Link to={`${ASSISTANT_BASE}/skills`} title="기능 센터" aria-label="기능 센터" className={ICON_BTN}>
          <Puzzle className="h-4 w-4" />
        </Link>
        <Link to={`${ASSISTANT_BASE}/projects`} title="프로젝트" aria-label="프로젝트" className={ICON_BTN}>
          <FolderKanban className="h-4 w-4" />
        </Link>
        {screenGroups.length > 0 && <div className="my-1 w-6 border-t border-border" aria-hidden />}
        {screenGroups.map(({ group, label }) => {
          const Icon = group.icon;
          return (
            <button key={group.id} type="button" onClick={() => expandToGroup(group.id)} title={label} aria-label={label} className={ICON_BTN}>
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </aside>
    );
  }

  const saveTitle = () => {
    if (!editing) return;
    const title = editing.title.trim();
    setEditing(null);
    if (!title) return;
    rename.mutate({ id: editing.id, title }, { onError: (e) => toast.error('이름 바꾸기 실패', errorText(e)) });
  };

  return (
    <aside aria-label={ASSISTANT_NAME} className="flex w-60 shrink-0 flex-col border-r border-border bg-card">
      <div className="flex h-11 items-center justify-between pl-3 pr-1">
        <span className="truncate text-xs font-semibold tracking-wide text-muted-foreground">{ASSISTANT_NAME}</span>
        <button type="button" onClick={toggle} title={toggleLabel} aria-label={toggleLabel} className={ICON_BTN}>
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>
      <nav aria-label="어시스턴트 메뉴" className="space-y-0.5 px-2">
        <Link to={ASSISTANT_BASE} className={cn(NAV_ITEM, 'text-foreground')}>
          <MessageSquarePlus className="h-4 w-4" />새 대화
        </Link>
        <NavLink to={`${ASSISTANT_BASE}/skills`} className={({ isActive }) => cn(NAV_ITEM, isActive && NAV_ACTIVE)}>
          <Puzzle className="h-4 w-4" />기능 센터
        </NavLink>
        <NavLink to={`${ASSISTANT_BASE}/projects`} className={({ isActive }) => cn(NAV_ITEM, isActive && NAV_ACTIVE)}>
          <FolderKanban className="h-4 w-4" />프로젝트
        </NavLink>
      </nav>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <AssistantScreenGroups groups={screenGroups} />
        <div className="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground">채팅</div>
        {convs.length === 0 && <div className="px-2 py-1 text-xs text-muted-foreground">없음</div>}
        {groupByAge(convs).map((g) => (
          <div key={g.label} className="mb-2">
            <div className="px-2 py-1 text-xs text-faint">{g.label}</div>
            {g.rows.map((c) => (
              <div key={c.id} className="group relative">
                {editing?.id === c.id ? (
                  <input
                    autoFocus
                    aria-label="대화 이름"
                    value={editing.title}
                    onChange={(e) => setEditing({ id: c.id, title: e.target.value })}
                    onBlur={saveTitle}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveTitle();
                      if (e.key === 'Escape') setEditing(null);
                    }}
                    className="h-8 w-full rounded-xl border border-border bg-background px-2 text-sm"
                  />
                ) : (
                  <NavLink
                    to={`${ASSISTANT_BASE}/c/${c.id}`}
                    title={c.title}
                    className={({ isActive }) => cn(NAV_ITEM, 'pr-14', isActive && NAV_ACTIVE)}
                  >
                    <span className="truncate">{c.title || '제목 없음'}</span>
                  </NavLink>
                )}
                {editing?.id !== c.id && (
                  <div className="absolute right-1 top-1/2 hidden -translate-y-1/2 gap-0.5 group-focus-within:flex group-hover:flex">
                    <button type="button" title="이름 바꾸기" aria-label={`${c.title} 이름 바꾸기`}
                      onClick={() => setEditing({ id: c.id, title: c.title })}
                      className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" title="삭제" aria-label={`${c.title} 삭제`}
                      onClick={() => setDeleting({ id: c.id, title: c.title })}
                      className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={!!deleting}
        danger
        title="대화 삭제"
        description={deleting?.title}
        confirmLabel="삭제"
        busy={del.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          const id = deleting.id;
          del.mutate(id, {
            onSuccess: () => {
              setDeleting(null);
              if (conversationId === id) navigate(ASSISTANT_BASE);
            },
            onError: (e) => toast.error('삭제 실패', errorText(e)),
          });
        }}
      />
    </aside>
  );
}
