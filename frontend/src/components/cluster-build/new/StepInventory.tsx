// 3단계 — 만들어진 인벤토리와 변수. 원문이 기준이고, 표에서 바꾼 역할과 추천은 원문의 해당 줄만 고친다.
import { useRef, useState } from 'react';
import { ErrorState, LoadingState, SegTabs, useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { useCheckFiles } from '@/hooks/useClusterBuild';
import { clusterBuildApi } from '@/services/api';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { BuildPlanCheck, BuildSource } from '@/types';
import { SourceEditor, type SourceEditorHandle, type SourceFile } from '../SourceEditor';
import type { Draft } from './draft';

export type PlanCheck = BuildPlanCheck & BuildSource & { forks: number };

export function StepInventory({ draft, check, error, onChange, onRemake }: {
  draft: Draft; check: PlanCheck | undefined; error: unknown; onChange: (s: BuildSource) => void; onRemake: () => void;
}) {
  const [file, setFile] = useState<SourceFile>('inventory');
  const [busy, setBusy] = useState(false);
  const editor = useRef<SourceEditorHandle>(null);
  const toast = useToast();
  const files = useCheckFiles();
  const bad = files.data?.filter((f) => f.ok === false) ?? [];
  const looked = files.data?.filter((f) => f.ok !== null) ?? [];
  const mirrored = (files.data?.length ?? 0) - looked.length;
  const checkFiles = () => files.mutate({ kubesprayVersion: draft.kubespray, k8sVersion: draft.k8s, networkPlugin: draft.cni, pins: draft.pins }, {
    onError: (e) => toast.error('설치 파일 확인 실패', formatApiError(e)),
  });
  const source = draft.source;
  if (error != null && !check) return <ErrorState error={error} />;
  if (!source || !check) return <LoadingState />;
  const fix = async (body: { apply?: string[]; roles?: Record<string, boolean> }) => {
    setBusy(true);
    try {
      const r = (await clusterBuildApi.planCheck({ ...source, kubesprayVersion: draft.kubespray, runner: draft.runner, clusterId: draft.clusterId, ...body })).data;
      onChange({ inventory: r.inventory, extraVars: r.extraVars });
    } catch (e) { toast.error('고치기 실패', formatApiError(e)); } finally { setBusy(false); }
  };
  const goTo = (line: number | null) => {
    if (!line) return;
    setFile('inventory');
    setTimeout(() => editor.current?.goTo(line), 0);
  };
  return (
    <div className="flex flex-col gap-3">
      {check.recommend.length > 0 && (
        <MacCard title="추천" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(check.nodes.length)}대 기준</span>} bodyPadding="p-0"
          actions={<button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void fix({ apply: check.recommend.map((r) => r.key) })}>모두 넣기</button>}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr><th scope="col" className={SHEET_TH}>항목</th><th scope="col" className={SHEET_TH}>지금</th><th scope="col" className={SHEET_TH}>추천</th><th scope="col" className={cn(SHEET_TH, 'w-20')}><span className="sr-only">넣기</span></th></tr></thead>
              <tbody>{check.recommend.map((r) => (
                <tr key={r.key} title={r.why}><td className={SHEET_TD}>{r.title}</td><td className={SHEET_TD}>{r.now}</td><td className={SHEET_TD}>{r.to}</td>
                  <td className={cn(SHEET_TD, 'text-right')}><button type="button" className={cn(BTN, 'h-7')} disabled={busy} aria-label={`${r.title} 넣기`} onClick={() => void fix({ apply: [r.key] })}>넣기</button></td></tr>
              ))}</tbody>
            </table>
          </div>
        </MacCard>
      )}
      <MacCard title="설치 파일" bodyPadding="p-0"
        titleExtra={files.data && <span className={cn('text-xs tabular-nums', bad.length ? 'text-status-critical' : 'text-muted-foreground')}>{formatNumber(looked.length - bad.length)} / {formatNumber(looked.length)}{mirrored > 0 && <span className="ml-2 text-muted-foreground" title="원본 주소로 받는 이미지는 확인하지 않습니다">미러 {formatNumber(mirrored)}</span>}</span>}
        actions={<button type="button" className={BTN} disabled={files.isPending} aria-busy={files.isPending} title="주요 파일·이미지를 저장소 설정의 주소에서 하나씩 조회합니다(PEP 에서)" onClick={checkFiles}><BusyLabel busy={files.isPending}>확인</BusyLabel></button>}>
        {bad.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th scope="col" className={SHEET_TH}>이름</th><th scope="col" className={SHEET_TH}>주소</th><th scope="col" className={SHEET_TH}>사유</th></tr></thead>
              <tbody>{bad.map((f) => (
                <tr key={f.ref}><td className={cn(SHEET_TD, 'font-semibold')}>{f.name}</td><td className={SHEET_TD}><span className="block max-w-96 truncate" title={f.ref}>{f.ref}</span></td>
                  <td className={cn(SHEET_TD, 'text-status-critical')}><span className="block max-w-64 truncate" title={f.error ?? undefined}>{f.error}</span></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </MacCard>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
        <MacCard title="노드" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(check.nodes.length)}</span>} bodyPadding="p-0"
          actions={<button type="button" className={BTN} disabled={busy} title="앞 단계에서 고른 노드로 다시 만듭니다. 직접 고친 내용은 사라집니다" onClick={onRemake}>다시 만들기</button>}>
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10"><tr><th scope="col" className={SHEET_TH}>이름</th><th scope="col" className={SHEET_TH}>IP</th><th scope="col" className={SHEET_TH}>역할</th></tr></thead>
              <tbody>{check.nodes.map((n) => (
                <tr key={n.name} className="cursor-pointer" onClick={() => goTo(n.line)}>
                  <td className={SHEET_TD}>{n.name}</td><td className={cn(SHEET_TD, 'tabular-nums')}>{n.address}</td>
                  <td className={cn(SHEET_TD, 'py-0')} onClick={(e) => e.stopPropagation()}>
                    <SegTabs label={`${n.name} 역할`} disabled={busy} value={n.roles.includes('kube_control_plane') ? 'cp' : 'wk'} onChange={(v) => void fix({ roles: { [n.name]: v === 'cp' } })} options={[['cp', '컨트롤 플레인'], ['wk', '워커']] as const} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </MacCard>
        <SourceEditor ref={editor} file={file} onFile={setFile} text={file === 'inventory' ? source.inventory : source.extraVars} issues={check.issues}
          onText={(t) => onChange(file === 'inventory' ? { ...source, inventory: t } : { ...source, extraVars: t })} />
      </div>
    </div>
  );
}
