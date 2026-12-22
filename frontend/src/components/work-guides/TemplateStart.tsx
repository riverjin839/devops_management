import { ChevronDown } from 'lucide-react';
import type { DocType } from '@/types';
import { useDocTemplates } from '@/hooks/useDocHub';
import { docHubApi } from '@/services/api';
import { DOC_TEMPLATES, normalizeTemplateHtml } from '@/components/editor/docTemplates';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface StartItem { key: string; label: string; hint?: string | null; html: string; docType?: DocType | null; partId?: string }

/** 바로 보이는 템플릿 수 — 나머지는 「더보기」. */
const SHOWN = 4;

/**
 * 빈 새 문서에서 「템플릿」으로 시작하기 — 파트 템플릿(많이 쓴 순)을 먼저, 그 뒤 실무 템플릿.
 * 고르면 본문을 템플릿으로 채우고, 파트 템플릿에 유형이 있으면 유형도 넘긴다.
 */
export function TemplateStart({ onPick }: { onPick: (html: string, docType?: DocType | null) => void }) {
  const part = useDocTemplates().data ?? [];
  const items: StartItem[] = [
    ...[...part].sort((a, b) => b.useCount - a.useCount)
      .map((t) => ({ key: t.id, label: t.name, hint: t.description, html: t.html, docType: t.docType, partId: t.id })),
    ...DOC_TEMPLATES.map((t) => ({ key: t.id, label: t.label, hint: t.description, html: t.html })),
  ];
  const pick = (it: StartItem) => {
    onPick(normalizeTemplateHtml(it.html), it.docType);
    if (it.partId) void docHubApi.useTemplate(it.partId).catch(() => undefined);  // 사용 횟수 — 실패해도 시작은 끝났다
  };
  const chip = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'font-normal');

  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5 px-3">
      <span className="mr-1 text-xs font-semibold text-muted-foreground" title="본문을 템플릿으로 채워 시작한다">템플릿</span>
      {items.slice(0, SHOWN).map((it) => (
        <button key={it.key} type="button" title={it.hint ?? undefined} onClick={() => pick(it)} className={chip}>
          {it.label}
        </button>
      ))}
      {items.length > SHOWN && (
        <Popover>
          <PopoverTrigger className={cn(chip, 'gap-1')}>
            더보기 <ChevronDown className="h-3.5 w-3.5" />
          </PopoverTrigger>
          <PopoverContent align="start" className="max-h-96 w-64 overflow-y-auto py-1">
            {items.slice(SHOWN).map((it) => (
              <button
                key={it.key}
                type="button"
                title={it.hint ?? undefined}
                onClick={() => pick(it)}
                className="flex h-8 w-full items-center truncate px-3 text-left text-sm hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none"
              >
                {it.label}
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
