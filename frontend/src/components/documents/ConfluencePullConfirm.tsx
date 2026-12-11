import { ConfirmDialog } from '@/components/common';
import { useConfluenceDocRemote } from '@/hooks/useConfluenceDocs';
import type { WorkGuide } from '@/types';

interface Props {
  /** 확인할 문서 — null 이면 닫힘 */
  guide: WorkGuide | null;
  busy?: boolean;
  onCancel: () => void;
  onOverwrite: () => void;
  /** 「먼저 게시」 — 게시 대화상자로 넘긴다 */
  onPublishFirst: (guide: WorkGuide) => void;
}

const fmt = (iso?: string | null) => (iso ? iso.replace('T', ' ').slice(0, 16) : '—');

/**
 * 게시하지 않은 PEP 수정본이 있는 문서를 Confluence 내용으로 덮어쓰기 전 확인.
 * 기본 포커스는 수정본을 살리는 「먼저 게시」다 (ConfirmDialog secondary).
 */
export function ConfluencePullConfirm({ guide, busy = false, onCancel, onOverwrite, onPublishFirst }: Props) {
  const remote = useConfluenceDocRemote(guide?.id, Boolean(guide));
  const info = remote.data;
  const base = guide?.confluenceVersion;
  const remoteLine = remote.isLoading
    ? '조회 중…'
    : info?.status === 'ok'
      ? `v${base ?? '?'} → v${info.version ?? '?'}`
        + (info.updatedAt || info.updatedBy ? ` (${[fmt(info.updatedAt), info.updatedBy].filter((v) => v && v !== '—').join(' · ')})` : '')
      : `v${base ?? '?'} · 지금 버전 조회 실패${info?.detail ? ` — ${info.detail}` : ''}`;

  return (
    <ConfirmDialog
      open={Boolean(guide)}
      danger
      title="Confluence 내용으로 덮어쓰기"
      description="게시하지 않은 PEP 수정본이 있습니다. 덮어쓰면 되돌릴 수 없습니다."
      confirmLabel="덮어쓰기"
      secondaryLabel="먼저 게시"
      onSecondary={() => { if (guide) onPublishFirst(guide); }}
      onConfirm={onOverwrite}
      onCancel={onCancel}
      busy={busy}
    >
      {guide && (
        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">문서</dt>
          <dd className="truncate">{guide.title}</dd>
          <dt className="text-muted-foreground">PEP 마지막 수정</dt>
          <dd className="tabular-nums">{fmt(guide.updatedAt)}{guide.author ? ` · ${guide.author}` : ''}</dd>
          <dt className="text-muted-foreground">Confluence</dt>
          <dd className="tabular-nums">{remoteLine}</dd>
        </dl>
      )}
    </ConfirmDialog>
  );
}
