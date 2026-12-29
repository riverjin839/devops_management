// 구성 ▸ 원문 고치기 — 인벤토리와 extra vars 를 고쳐 MR 로 올린다. 설치한 클러스터의 컨트롤 플레인과 노드 삭제는 서버가 막는다.
import { useState } from 'react';
import { ConfirmDialog, ErrorState, LoadingState, useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { useBuildSource, useSaveBuildSource } from '@/hooks/useClusterBuild';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { clusterBuildApi } from '@/services/api';
import type { BuildCluster, BuildSource } from '@/types';
import { SourceEditor, type SourceFile } from './SourceEditor';
import { useSourceCheck } from './useSourceCheck';

/** 더해지거나 빠진 줄 수. 줄을 옮긴 것은 세지 않는다. */
function changedLines(before: string, after: string): number {
  const left = new Map<string, number>();
  before.split('\n').forEach((l) => left.set(l, (left.get(l) ?? 0) + 1));
  after.split('\n').forEach((l) => left.set(l, (left.get(l) ?? 0) - 1));
  return [...left.values()].reduce((n, v) => n + Math.abs(v), 0);
}

export function SourceEdit({ build, onClose }: { build: BuildCluster; onClose: () => void }) {
  const q = useBuildSource(build.clusterId);
  const save = useSaveBuildSource(build.clusterId);
  const toast = useToast();
  const [draft, setDraft] = useState<BuildSource | null>(null);
  const [file, setFile] = useState<SourceFile>('inventory');
  const [leaving, setLeaving] = useState(false);
  const check = useSourceCheck([build.clusterId, q.data?.head], draft, async (s) => (await clusterBuildApi.checkSource(build.clusterId, { head: q.data!.head, ...s })).data);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const base: BuildSource = { inventory: q.data.inventory, extraVars: q.data.extraVars ?? '' };
  const text = draft ?? base;
  const lines = changedLines(base.inventory, text.inventory) + changedLines(base.extraVars, text.extraVars);
  const dirty = base.inventory !== text.inventory || base.extraVars !== text.extraVars;
  const issues = dirty ? check.data?.issues ?? [] : [];
  const status = !dirty ? '바뀐 것 없음' : check.error ? formatApiError(check.error) : check.checking ? '검사 중' : issues.length ? `고칠 곳 ${formatNumber(issues.length)}` : `바뀐 줄 ${formatNumber(lines)}`;
  const submit = () => save.mutate({ head: q.data.head, ...text }, {
    onSuccess: (m) => { toast.success(`MR !${m.iid} 만듦`); onClose(); }, onError: (e) => toast.error('MR 만들기 실패', formatApiError(e)),
  });
  return (
    <div className="flex flex-col gap-3">
      <SourceEditor file={file} onFile={setFile} text={file === 'inventory' ? text.inventory : text.extraVars} issues={issues}
        names={{ inventory: build.inventoryPath, extra_vars: build.extraVarsPath ?? '' }} only={build.extraVarsPath ? undefined : 'inventory'}
        onText={(t) => setDraft(file === 'inventory' ? { ...text, inventory: t } : { ...text, extraVars: t })} />
      <div className="flex items-center gap-3">
        <span role="status" className={cn('mr-auto text-sm', issues.length || (dirty && check.error) ? 'text-status-critical' : 'text-muted-foreground')}>{status}</span>
        <button type="button" className={BTN} disabled={save.isPending} onClick={() => (dirty ? setLeaving(true) : onClose())}>닫기</button>
        <button type="button" className={BTN_PRIMARY} disabled={!dirty || check.checking || !!check.error || issues.length > 0 || save.isPending} aria-busy={save.isPending} onClick={submit}><BusyLabel busy={save.isPending}>MR 만들기</BusyLabel></button>
      </div>
      <ConfirmDialog open={leaving} title="고친 내용 버리기" description="MR 로 올리지 않은 변경이 사라집니다." confirmLabel="버리기" onConfirm={onClose} onCancel={() => setLeaving(false)} />
    </div>
  );
}
