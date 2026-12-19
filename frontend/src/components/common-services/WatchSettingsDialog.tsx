// 공통 서비스 감시 설정(admin) — 주기 수집 켜기·주기.
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { LoadingState, SwitchToggle, useToast } from '@/components/common';
import { useCommonServiceWatchSettings, useUpdateCommonServiceWatchSettings } from '@/hooks/useCommonServices';
import { formatApiError, cn } from '@/lib/utils';
import type { CommonServiceWatchSettings } from '@/types';
import { fieldClass } from '@/components/ui/input';

const INPUT = cn(fieldClass, 'w-full h-8 px-2.5 text-sm disabled:opacity-60');

export function WatchSettingsDialog({ open, isAdmin, onClose }: { open: boolean; isAdmin: boolean; onClose: () => void }) {
  const { data, isLoading } = useCommonServiceWatchSettings();
  const save = useUpdateCommonServiceWatchSettings();
  const toast = useToast();
  const [draft, setDraft] = useState<CommonServiceWatchSettings | null>(null);
  useEffect(() => { if (open && data) setDraft(data); }, [open, data]);
  const set = (patch: Partial<CommonServiceWatchSettings>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const ro = !isAdmin;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !save.isPending) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>감시 설정</DialogTitle>
          <DialogDescription>모든 공통 서비스 인스턴스에 적용됩니다. 인스턴스별로는 편집 화면의 '주기 수집'으로 끕니다.{ro ? ' 변경은 admin 만 할 수 있습니다.' : ''}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 pb-3">
          {isLoading || !draft ? <LoadingState /> : (
            <>
              <SwitchToggle checked={draft.enabled} onChange={(v) => set({ enabled: v })} label="주기 수집 켜기" disabled={ro} />
              <label className="block text-xs">
                <span className="text-muted-foreground">수집 주기(분, 5~1440)</span>
                <input type="number" min={5} max={1440} className={`${INPUT} mt-1`} value={draft.intervalMin} disabled={ro}
                  onChange={(e) => set({ intervalMin: Number(e.target.value) || 30 })} aria-label="수집 주기(분)" />
              </label>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>닫기</Button>
          {isAdmin && (
            <Button disabled={!draft || save.isPending} onClick={() => draft && save.mutate(draft, {
              onSuccess: () => { toast.success('감시 설정을 저장했습니다.'); onClose(); },
              onError: (e) => toast.error(formatApiError(e)),
            })}>{save.isPending ? '저장 중…' : '저장'}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
