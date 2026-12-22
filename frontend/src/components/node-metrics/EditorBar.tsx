// 메트릭·읽기 명령 편집기 공통 — 저장·기본값으로·삭제(확인 대화상자). 관리자만 누를 수 있다.
import { useState, type ReactNode } from 'react';
import { Copy, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useDeleteNodeMetric, useResetNodeMetric } from '@/hooks/useNodeMetrics';
import { cn, formatApiError } from '@/lib/utils';
import { ConfirmDialog, useToast } from '@/components/common';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';

export const ADMIN_HINT = '관리자만 고칠 수 있습니다';
export const KEY_RE = /^[a-z][a-z0-9_]{1,63}$/;

export function EditorBar({ kind, item, isAdmin, valid, saving, deleteBlocked, onSave, onDeleted, onCopy, result }: {
  kind: 'metrics' | 'sources';
  item: { key: string; name: string; builtin: boolean; changed: boolean } | null;
  isAdmin: boolean; valid: boolean; saving: boolean;
  deleteBlocked?: string;
  onSave: () => void; onDeleted: () => void; onCopy?: () => void;
  /** 고치는 중인 정의의 결과 한 줄 — 편집기를 내리지 않아도 보이게 버튼 위에 둔다. */
  result?: ReactNode;
}) {
  const toast = useToast();
  const resetM = useResetNodeMetric();
  const delM = useDeleteNodeMetric();
  const [ask, setAsk] = useState<'reset' | 'delete' | null>(null);
  const busy = saving || resetM.isPending || delM.isPending;
  const act = ask === 'reset' ? '기본값으로' : '삭제';
  const confirm = () => {
    if (!item) return;
    (ask === 'reset' ? resetM : delM).mutate({ kind, key: item.key }, {
      onSuccess: () => { toast.success(`${item.name} ${ask === 'reset' ? '기본값으로 되돌림' : '삭제'}`); if (ask === 'delete') onDeleted(); },
      onError: (e) => toast.error(`${item.name} ${act} 실패`, formatApiError(e)),
      onSettled: () => setAsk(null),
    });
  };
  return (
    <div className="space-y-2 border-t border-border px-4 py-3">
      {result}
      <div className="flex gap-1.5">
        {item?.builtin && (
          <button type="button" className={BTN} onClick={() => setAsk('reset')} disabled={busy || !isAdmin || !item.changed}
            title={!isAdmin ? ADMIN_HINT : item.changed ? undefined : '기본값 그대로입니다'}><RotateCcw className="h-4 w-4" aria-hidden />기본값</button>
        )}
        {item && !item.builtin && (
          <button type="button" className={cn(BTN, 'text-status-critical')} onClick={() => setAsk('delete')} disabled={busy || !isAdmin || !!deleteBlocked}
            title={!isAdmin ? ADMIN_HINT : deleteBlocked}><Trash2 className="h-4 w-4" aria-hidden />삭제</button>
        )}
        {item && onCopy && (
          <button type="button" className={BTN} onClick={onCopy} disabled={busy || !isAdmin} title={isAdmin ? '이 정의로 새 메트릭 만들기' : ADMIN_HINT}>
            <Copy className="h-4 w-4" aria-hidden />복제</button>
        )}
        <button type="button" className={cn(BTN_PRIMARY, 'ml-auto')} onClick={onSave} disabled={busy || !valid || !isAdmin}
          title={isAdmin ? undefined : ADMIN_HINT}><Save className="h-4 w-4" aria-hidden />저장</button>
      </div>
      <ConfirmDialog open={!!ask} title={`${item?.name} ${act}`} danger={ask === 'delete'} busy={busy} confirmLabel={act}
        description={ask === 'reset' ? '고친 내용을 버리고 처음 값으로 되돌립니다.' : '모든 클러스터에서 수집이 멈춥니다. 되돌릴 수 없습니다.'}
        onConfirm={confirm} onCancel={() => setAsk(null)} />
    </div>
  );
}
