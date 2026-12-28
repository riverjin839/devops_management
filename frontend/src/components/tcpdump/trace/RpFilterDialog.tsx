// rp_filter 판정의 다음 행동 — 지금 값과 고치는 명령. 실행하지 않고 보여만 준다(노드 설정 변경은 운영자가 한다).
import { InfoHint, LogViewer } from '@/components/common';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { DropTraceNode } from '@/types';

export function RpFilterDialog({ node, onClose }: { node: DropTraceNode; onClose: () => void }) {
  const [all, dev] = (node.cells.rpFilter?.text ?? '').split(' / ');
  const iface = node.iface || '<인터페이스>';
  // 점이 든 이름(bond0.100)은 점 표기로 쓰면 다른 키가 된다
  const key = `net/ipv4/conf/${iface}/rp_filter`;
  const commands = [
    `sysctl -w ${key}=2`,
    `echo '${key} = 2' > /etc/sysctl.d/99-rp-filter-${iface}.conf`,
  ].join('\n');
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <div className="space-y-4 p-5">
          <DialogTitle>{node.name} rp_filter</DialogTitle>
          <dl className="detail-section">
            <dt>all</dt><dd className="font-mono">{all || '—'}</dd>
            <dt>{iface}</dt><dd className="font-mono">{dev || '—'}</dd>
          </dl>
          <div className="space-y-1">
            <span className="block text-xs font-semibold">느슨하게(2)
              <InfoHint text="둘 중 큰 값이 적용되므로 수신 인터페이스만 2 로 두면 된다. 2 = 어느 경로로든 돌아갈 수 있는 출발지면 받는다. 첫 줄은 바로 적용, 둘째 줄은 재부팅 뒤에도 유지. 돌아가는 경로가 틀린 것이라면 라우팅을 고치는 편이 맞다" />
            </span>
            <LogViewer text={commands} allowPopout={false} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
