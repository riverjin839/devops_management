import { useState } from 'react';
import { useToast } from '@/components/common';
import { EmptyState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { PageShell } from '@/components/common/PageShell';
import { Button } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useCanOperate } from '@/hooks/useCanOperate';
import { cn, formatApiError } from '@/lib/utils';
import { useAssetNotes, useCreateAssetNote } from './assetNotesApi';

export function AssetNotesPage() {
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate();
  const { data: rows = [], error } = useAssetNotes();
  const create = useCreateAssetNote();
  const [title, setTitle] = useState('');

  const submit = async () => {
    try {
      await create.mutateAsync(title.trim());
      setTitle('');
    } catch (e) {
      toast.error('등록 실패', formatApiError(e));
    }
  };

  return (
    <PageShell density="hub">
      <PageHeader title="자산 메모" />
      <MacCard title="메모" bodyPadding="p-0" actions={(
        <div className="flex items-center gap-2">
          <input className={cn(fieldClass, 'h-8 w-64 px-2.5')} aria-label="제목" placeholder="제목" maxLength={200}
            value={title} onChange={(e) => setTitle(e.target.value)} />
          <Button size="sm" disabled={!canOperate || !title.trim() || create.isPending} title={withHint('등록')}
            onClick={() => void submit()}>등록</Button>
        </div>
      )}>
        {error || rows.length === 0 ? (
          <EmptyState title={error ? `조회 실패: ${formatApiError(error)}` : '메모 없음'} />
        ) : (
          <table className="w-full">
            <thead><tr>{['제목', '작성자', '등록일'].map((h) => <th key={h} className={SHEET_TH}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.id}>
                  <td className={SHEET_TD}>{n.title}</td>
                  <td className={SHEET_TD}>{n.author}</td>
                  <td className={cn(SHEET_TD, 'tabular-nums')}>{n.createdAt.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </MacCard>
    </PageShell>
  );
}
