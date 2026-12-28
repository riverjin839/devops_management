// 추적 시작 확인 — 노드에 무엇을 띄우는지 보여 준다.
import { ConfirmDialog } from '@/components/common';
import type { DropTraceSettings } from '@/types';

/** 서버와 같은 상한 — 유실이 더 많아도 세 번만 다시 보낸다. */
export const MAX_TRACE_CALLS = 3;

interface Props {
  open: boolean;
  source: string;
  target: string;
  calls: number;
  nodeNames: string[];
  settings?: DropTraceSettings;
  onConfirm: () => void;
  onCancel: () => void;
}

export function TraceConfirm({ open, source, target, calls, nodeNames, settings, onConfirm, onCancel }: Props) {
  const pod = !settings || settings.kernelSource === 'auto' || settings.kernelSource === 'pod';
  return (
    <ConfirmDialog open={open} danger title="드롭 추적" confirmLabel="추적" onConfirm={onConfirm} onCancel={onCancel}
      description={pod ? '노드에 특권 파드를 잠깐 띄웁니다. 노드 설정은 바꾸지 않습니다.' : '노드에서 조회 명령만 실행합니다. 노드 설정은 바꾸지 않습니다.'}>
      <dl className="detail-section">
        <dt>호출</dt><dd className="break-all font-mono">{source} → {target}</dd>
        <dt>다시 보낼 호출</dt><dd>실패한 {Math.min(calls, MAX_TRACE_CALLS)}회</dd>
        <dt>노드</dt><dd title="ECMP 로 다른 노드에 갈 수 있어 캡처에서 고르지 않은 K8S 노드도 함께 본다">{[...nodeNames, '나머지 K8S 노드'].join(' · ')}</dd>
        <dt>특권 파드</dt>
        <dd>{pod ? `${settings?.kernelNodes === 'all' ? '모든 노드' : 'SYN 이 도착한 노드만'} · 최대 ${settings?.maxSec ?? 60}초` : '없음'}</dd>
      </dl>
    </ConfirmDialog>
  );
}
