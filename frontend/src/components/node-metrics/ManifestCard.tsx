// 노드 메트릭 ▸ 설정 — 에이전트 설치 매니페스트를 보고, 고치고, 복사하거나 파일로 받는다.
import { useRef, useState } from 'react';
import { Copy, Download, RotateCcw } from 'lucide-react';
import { useNodeAgentManifest } from '@/hooks/useNodeMetrics';
import { cn } from '@/lib/utils';
import { InfoHint, LoadingState, useToast } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { INPUT } from '@/components/k8s-inspector/inspectorMeta';
import { downloadBlob } from '@/components/bulk-exec/resultExport';

export function ManifestCard({ clusterId, clusterName }: { clusterId: string; clusterName: string }) {
  const toast = useToast();
  const q = useNodeAgentManifest(clusterId);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  // 수신 토큰을 여기에 붙여 넣을 수 있어 서버·브라우저 저장소에 남기지 않는다
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? q.data ?? '';
  const changed = draft !== null && draft !== q.data;
  const copy = () => {
    // HTTP 로 연 PEP 에는 navigator.clipboard 가 없다 — 보이는 편집 칸을 골라 복사하면 어디서나 된다
    areaRef.current?.select();
    if (document.execCommand('copy')) toast.success('매니페스트 복사', changed ? '고친 내용 그대로 복사했습니다' : undefined);
    else toast.error('매니페스트 복사 실패', '브라우저가 복사를 막았습니다 — 선택된 내용을 Ctrl+C 로 복사하세요');
  };
  return (
    <MacCard title="에이전트 매니페스트" bodyPadding="p-3"
      titleExtra={<InfoHint text={'kubectl apply 로 설치·갱신합니다. 메트릭은 에이전트 2.2.0 이상이 보냅니다.\n파드·etcd 는 2.3.0 이상이 읽고, 파드 목록과 사용량을 볼 권한(ClusterRole)이 이 매니페스트에 들어 있습니다 — 파드 메트릭을 모두 끄면 빠집니다.\n고친 내용은 PEP 에 저장되지 않습니다 — 화면을 벗어나기 전에 복사하거나 받으세요.\nstat -f 명령에 새 경로를 더했으면 다시 적용해야 그 경로를 읽습니다.'} />}
      actions={(
        <>
          <button type="button" className={BTN} onClick={() => setDraft(null)} disabled={!changed} title={changed ? '고친 내용을 버립니다' : '고친 내용이 없습니다'}>
            <RotateCcw className="h-4 w-4" aria-hidden />되돌리기</button>
          <button type="button" className={cn(BTN, 'ml-2')} disabled={!text}
            onClick={() => downloadBlob(text, `pep-node-agent-${clusterName || clusterId}.yaml`, 'application/yaml', false)}>
            <Download className="h-4 w-4" aria-hidden />받기</button>
          <button type="button" className={BTN_PRIMARY} onClick={copy} disabled={!text}><Copy className="h-4 w-4" aria-hidden />복사</button>
        </>
      )}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : q.isLoading ? <LoadingState compact /> : (
        <textarea ref={areaRef} value={text} onChange={(e) => setDraft(e.target.value)} spellCheck={false} wrap="off" aria-label="에이전트 매니페스트"
          className={cn(INPUT, 'block h-[calc(100vh-16rem)] min-h-80 resize-y p-3 font-mono text-xs leading-5')} />
      )}
    </MacCard>
  );
}
