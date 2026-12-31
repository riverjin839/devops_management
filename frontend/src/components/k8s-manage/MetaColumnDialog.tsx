// 사용자 열 고르기 — 이 종류의 오브젝트에 달린 라벨·어노테이션 키를 목록의 열로 붙인다.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LoadingState } from '@/components/common';
import { SegTabs } from '@/components/common/SegTabs';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { META_COLUMN_MAX } from '@/hooks/useMetaColumns';
import { cn } from '@/lib/utils';
import { k8sResourcesApi } from '@/services/api';
import { errMsg } from './k8sManageHelpers';

type Source = 'label' | 'annotation';

export function MetaColumnDialog({ clusterId, kind, namespace, columns, onToggle, onClose }: {
  clusterId: string; kind: string; namespace?: string; columns: string[];
  onToggle: (col: string) => void; onClose: () => void;
}) {
  const [source, setSource] = useState<Source>('label');
  const [query, setQuery] = useState('');
  const keysQ = useQuery({
    queryKey: ['k8s-meta-keys', clusterId, kind, namespace ?? ''],
    queryFn: async () => (await k8sResourcesApi.metaKeys(clusterId, kind, namespace)).data,
  });

  const picked = columns.filter((c) => c.startsWith(`${source}:`)).map((c) => c.slice(source.length + 1));
  const found = (source === 'label' ? keysQ.data?.labels : keysQ.data?.annotations) ?? [];
  const typed = query.trim();
  const keys = [...picked.filter((k) => !found.includes(k)), ...found].filter((k) => k.toLowerCase().includes(typed.toLowerCase()));
  // 표본에 없던 키도 직접 적어 추가할 수 있다
  if (typed && !/\s/.test(typed) && !keys.includes(typed)) keys.push(typed);
  const full = columns.length >= META_COLUMN_MAX;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <div className="space-y-3 p-5">
          <DialogTitle>사용자 열 <span className="text-sm font-normal text-muted-foreground tabular-nums">{columns.length}/{META_COLUMN_MAX}</span></DialogTitle>
          <div className="flex items-center gap-2">
            <SegTabs<Source> value={source} onChange={setSource} label="종류" options={[['label', '라벨'], ['annotation', '어노테이션']]} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="키 검색·입력" aria-label="키 검색·입력"
              className={cn(fieldClass, 'h-8 min-w-0 flex-1 px-2 text-sm')} />
          </div>
          {keysQ.isError && <p className="text-sm text-status-critical">조회 실패: {errMsg(keysQ.error)}</p>}
          {keysQ.isLoading ? <LoadingState /> : (
            <ul className="max-h-[50vh] overflow-y-auto rounded-lg border border-border">
              {keys.map((k) => {
                const checked = picked.includes(k);
                const blocked = !checked && full;
                return (
                  <li key={k}>
                    <label title={blocked ? `${META_COLUMN_MAX}개까지 추가할 수 있습니다` : k}
                      className={cn('flex items-center gap-2 px-3 py-1.5 text-sm', blocked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-row-hover')}>
                      <input type="checkbox" checked={checked} disabled={blocked} onChange={() => onToggle(`${source}:${k}`)} />
                      <span className="truncate font-mono text-xs">{k}</span>
                      {!checked && !found.includes(k) && <span className="ml-auto shrink-0 text-xs text-muted-foreground">직접 추가</span>}
                    </label>
                  </li>
                );
              })}
              {keys.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted-foreground">키 없음</li>}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
