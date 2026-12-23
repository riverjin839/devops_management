import { useState, type MouseEvent } from 'react';
import { AppWindow, ExternalLink, Link2, Pencil, Plus } from 'lucide-react';
import { useToast } from '@/components/common/Toast';
import { useHomePrefs, useUpdateHomePrefs } from '@/hooks/useHomePrefs';
import { useUndoableDelete } from '@/hooks/useUndoableDelete';
import { LANDING_CARD } from '@/lib/landing';
import { cn, formatApiError } from '@/lib/utils';
import type { HomeLink } from '@/types';
import { HomeLinkDialog } from './HomeLinkDialog';

const LINK_CARD = 'flex h-14 w-full items-center gap-2.5 rounded-launcher px-3.5 text-left sm:h-16 sm:gap-3 sm:px-5';

/** 새 창은 크기를 줘야 탭이 아니라 창으로 열린다. Ctrl·Shift·가운데 클릭은 브라우저 기본 동작에 맡긴다. */
function openWindow(e: MouseEvent<HTMLAnchorElement>, url: string) {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  window.open(url, '_blank', 'noopener,noreferrer,width=1280,height=860');
}

/** DevOps 홈 서비스 카드 아래의 개인 링크 카드 + 「LINK」 추가 카드. 내 계정에 저장된다(`home_prefs.links`). */
export function HomeLinks() {
  const toast = useToast();
  const { data } = useHomePrefs();
  const update = useUpdateHomePrefs();
  const [editing, setEditing] = useState<HomeLink | 'new' | null>(null);
  const del = useUndoableDelete<string>(async (id) => {
    try {
      await update.mutateAsync({ linkRemove: id });
    } catch (e) {
      toast.error('링크를 삭제하지 못했습니다', formatApiError(e));
      throw e;
    }
  });
  const links = (data?.links ?? []).filter((l) => !del.hidden.has(l.id));

  return (
    <>
      <ul aria-label="링크" className="grid w-full max-w-[46rem] grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {links.map((l) => {
          const isWindow = l.openIn === 'window';
          const how = isWindow ? '새 창' : '새 탭';
          const HowIcon = isWindow ? AppWindow : ExternalLink;
          return (
            <li key={l.id} className={cn('group relative', del.restoredClass(l.id))}>
              <a href={l.url} target="_blank" rel="noopener noreferrer" title={`${how} — ${l.url}`} aria-label={`${l.name} — ${how}에서 열기`}
                onClick={isWindow ? (e) => openWindow(e, l.url) : undefined} className={cn(LANDING_CARD, LINK_CARD, 'pr-10 sm:pr-11')}>
                <Link2 className="h-5 w-5 shrink-0 text-foreground sm:h-6 sm:w-6" strokeWidth={1.6} aria-hidden="true" />
                <span className="truncate text-sm font-semibold text-foreground sm:text-base">{l.name}</span>
                <HowIcon className="h-3 w-3 shrink-0 text-muted-foreground sm:h-4 sm:w-4" aria-hidden="true" />
              </a>
              <button type="button" onClick={() => setEditing(l)} title="수정" aria-label={`${l.name} 수정`}
                className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground opacity-0 hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          );
        })}
        <li>
          <button type="button" onClick={() => setEditing('new')} aria-label="LINK 추가" title="자주 여는 주소를 카드로 추가 — 내 계정에만 보인다"
            className={cn(LINK_CARD, 'mi-press justify-center border border-dashed border-muted-foreground/40 bg-card/50 text-sm font-semibold text-muted-foreground hover:border-primary/60 hover:bg-card hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-base')}>
            <Plus className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />LINK
          </button>
        </li>
      </ul>
      {editing && (
        <HomeLinkDialog link={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onDelete={(l) => del.remove(l.id, l.name)} />
      )}
    </>
  );
}
