/**
 * 사용 매뉴얼 — `/manual`(목록), `/manual/:topic`(화면별 매뉴얼).
 * 기본 내용은 `manual/content/*.ts`, operator 이상이 화면에서 고쳐 저장하면 저장본이 우선한다.
 */
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { BookOpen, ExternalLink, Pencil, RotateCcw } from 'lucide-react';
import { ConfirmDialog, useToast } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { PageShell } from '@/components/common/PageShell';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/EmptyState';
import { RichContent } from '@/components/editor/RichContent';
import { ManualEditor } from '@/components/manual/ManualEditor';
import { BTN } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useManuals, useResetManual } from '@/hooks/useManuals';
import { formatApiError } from '@/lib/utils';
import { MANUAL_BY_KEY, MANUAL_GROUPS, MANUALS, defaultDoc, type ManualTopic } from '@/manual/manuals';
import type { ManualDoc } from '@/types';

function ManualIndex({ saved }: { saved: Record<string, ManualDoc> }) {
  return (
    <PageShell density="doc" className="space-y-4">
      <PageHeader icon={BookOpen} title="사용 매뉴얼" />
      {MANUAL_GROUPS.map((group) => (
        <MacCard key={group} title={group}>
          <ul className="divide-y divide-border -my-1">
            {MANUALS.filter((m) => m.group === group).map((m) => (
              <li key={m.key}>
                <Link to={`/manual/${m.key}`} className="flex flex-wrap items-baseline gap-x-3 py-1.5 hover:bg-secondary/40">
                  <span className="text-sm font-medium text-foreground">{saved[m.key]?.title ?? m.title}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{saved[m.key]?.summary ?? m.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
        </MacCard>
      ))}
    </PageShell>
  );
}

function ManualView({ manual, saved }: { manual: ManualTopic; saved?: ManualDoc }) {
  const { hash } = useLocation();
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate();
  const reset = useResetManual(manual.key);
  const [editing, setEditing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const doc = saved ?? defaultDoc(manual);

  // 링크가 섹션 앵커(#id)를 줄 수 있다 — 렌더 뒤에 해당 섹션으로 이동한다.
  useEffect(() => {
    if (!hash) return;
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: 'start' });
  }, [hash]);

  const doReset = async () => {
    try {
      await reset.mutateAsync();
      toast.success('기본 내용으로 되돌림', manual.title);
    } catch (e) {
      toast.error('되돌리기 실패', formatApiError(e));
    }
    setConfirmReset(false);
  };

  return (
    <PageShell density="doc" className="space-y-4">
      <PageHeader
        icon={BookOpen}
        title={`${doc.title} 사용법`}
        description={[doc.summary, doc.updatedBy && `수정 ${doc.updatedBy} · ${doc.updatedAt?.slice(0, 10)}`]
          .filter(Boolean).join(' — ')}
        back={{ to: '/manual', label: '목록' }}
        actions={!editing && (
          <>
            {saved && (
              <button type="button" className={BTN} disabled={!canOperate} title={withHint('저장본을 지우고 기본 내용으로')}
                onClick={() => setConfirmReset(true)}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> 기본값
              </button>
            )}
            <button type="button" className={BTN} disabled={!canOperate} title={withHint('매뉴얼 편집')} onClick={() => setEditing(true)}>
              <Pencil className="h-4 w-4" aria-hidden="true" /> 편집
            </button>
            {manual.route && (
              <Link to={manual.route} className={BTN}>
                <ExternalLink className="h-4 w-4" aria-hidden="true" /> 화면 열기
              </Link>
            )}
          </>
        )}
      />

      {editing ? (
        <ManualEditor topic={manual.key} doc={doc} onClose={() => setEditing(false)} />
      ) : (
        <>
          <nav aria-label="이 매뉴얼의 목차" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {doc.sections.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="text-muted-foreground hover:text-foreground">{s.title}</a>
            ))}
          </nav>
          {doc.sections.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-4">
              <MacCard title={s.title}>
                <RichContent content={s.html} />
              </MacCard>
            </section>
          ))}
        </>
      )}

      <ConfirmDialog
        open={confirmReset}
        title="기본 내용으로 되돌릴까요?"
        description="저장한 편집 내용이 지워집니다."
        confirmLabel="되돌리기"
        danger
        busy={reset.isPending}
        onConfirm={() => { void doReset(); }}
        onCancel={() => setConfirmReset(false)}
      />
    </PageShell>
  );
}

export function ManualPage() {
  const { topic } = useParams<{ topic?: string }>();
  const { data: saved, isLoading, error, refetch } = useManuals();
  const manual = topic ? MANUAL_BY_KEY[topic] : undefined;

  if (topic && !manual) {
    return (
      <PageShell density="doc">
        <PageHeader icon={BookOpen} title="사용 매뉴얼" back={{ to: '/manual', label: '목록' }} />
        <EmptyState title="없는 매뉴얼입니다" description="목록에서 화면을 골라 주세요." />
      </PageShell>
    );
  }
  // 저장본을 모르는 채 기본 내용을 보여 주면 고친 내용이 사라진 것처럼 보이고, 그대로 편집하면 409 가 난다.
  if (!saved) {
    return (
      <PageShell density="doc">
        <PageHeader icon={BookOpen} title="사용 매뉴얼" />
        {isLoading ? <LoadingState /> : <ErrorState error={error} title="매뉴얼을 불러오지 못했습니다" onRetry={() => { void refetch(); }} />}
      </PageShell>
    );
  }
  return manual ? <ManualView key={manual.key} manual={manual} saved={saved[manual.key]} /> : <ManualIndex saved={saved} />;
}
