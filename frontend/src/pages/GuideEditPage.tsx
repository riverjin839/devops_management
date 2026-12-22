import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { workGuidesApi } from '@/services/api';
import { useToast, EmptyState, LoadingState, ErrorState, PageShell, ConfirmDialog } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { GuideForm } from '@/components/work-guides';
import { Button } from '@/components/ui/button';
import { formatApiError } from '@/lib/utils';

/**
 * 문서(작업 가이드) 작성·수정 — `/documents/guide/new`(`?parentId=`)·`/documents/guide/:id/edit`.
 * 옛 표준 작업 가이드 화면(트리)을 걷어내고 작성·수정·삭제만 문서 관리 쪽으로 옮겼다.
 */
export function GuideEditPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { id } = useParams<{ id: string }>();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['work-guides'],
    queryFn: () => workGuidesApi.getAll().then((r) => r.data),
    staleTime: 1000 * 30,
  });
  const allGuides = data?.data ?? [];
  const guide = id ? allGuides.find((g) => g.id === id) ?? null : null;
  const childCount = guide ? allGuides.filter((g) => g.parentId === guide.id).length : 0;

  const readerUrl = (gid: string) => `/documents/guide/${gid}`;
  const back = { to: id ? readerUrl(id) : '/documents', label: id ? '문서' : '문서 관리' };

  if (isLoading) return <PageShell density="doc"><LoadingState /></PageShell>;
  if (isError) {
    return (
      <PageShell density="doc" className="space-y-4">
        <PageHeader title="문서" back={back} />
        <ErrorState error={error} title="문서를 불러오지 못했습니다" onRetry={() => { void refetch(); }} />
      </PageShell>
    );
  }
  if (id && !guide) {
    return (
      <PageShell density="doc" className="space-y-4">
        <PageHeader title="문서" back={{ to: '/documents', label: '문서 관리' }} />
        <EmptyState title="문서를 찾을 수 없습니다." action={{ label: '문서 관리로', onClick: () => navigate('/documents') }} />
      </PageShell>
    );
  }

  const confirmDelete = async () => {
    if (!guide) return;
    setDeleting(true);
    try {
      await workGuidesApi.delete(guide.id);
      await qc.invalidateQueries({ queryKey: ['work-guides'] });
      toast.success('문서 삭제됨', guide.title);
      navigate('/documents');
    } catch (e) {
      // 하위 페이지가 있으면 서버가 409 + 사유("하위 페이지 N개…")를 돌려준다(D-158).
      toast.error('삭제 실패', formatApiError(e));
    } finally {
      setDeleting(false);
      setConfirmOpen(false);
    }
  };

  return (
    // 문서 작성은 편집기 + 속성 패널 두 단이라 문서 폭(doc) 대신 허브 폭을 쓰고, 위 막대가 맨 위에 붙도록 위 여백을 뺀다.
    // 왼쪽 사이드바와 본문 사이는 허브보다 조금 넓게 두고, 넓은 화면에서도 폭을 막지 않는다(D-304).
    <PageShell density="hub" className="max-w-none px-8 pt-0">
      <GuideForm
        key={guide?.id ?? 'new'}
        initial={guide}
        allGuides={allGuides}
        defaultParentId={guide ? null : searchParams.get('parentId')}
        backTo={back.to}
        onSaved={(savedId) => navigate(savedId ? readerUrl(savedId) : back.to)}
        dangerAction={guide && (
          <Button type="button" variant="ghost" onClick={() => setConfirmOpen(true)}>
            <Trash2 /> 삭제
          </Button>
        )}
      />
      <ConfirmDialog
        open={confirmOpen}
        danger
        busy={deleting}
        title="문서 삭제"
        confirmLabel="삭제"
        description={guide ? `「${guide.title}」 문서를 삭제합니다. 삭제하면 되돌릴 수 없습니다.` : undefined}
        onConfirm={() => { void confirmDelete(); }}
        onCancel={() => setConfirmOpen(false)}
      >
        {childCount > 0 && (
          <p className="text-sm text-status-critical">
            하위 문서 {childCount}개가 있어 삭제할 수 없습니다. 하위 문서를 다른 상위로 옮기거나 먼저 삭제하세요.
          </p>
        )}
      </ConfirmDialog>
    </PageShell>
  );
}
