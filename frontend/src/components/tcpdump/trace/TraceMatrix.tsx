// 노드 × 계층 매트릭스 — 칸을 누르면 아래에 원본 출력. SYN 이 안 온 노드는 접는다. 판정 규칙은 서버(services/drop_trace/parse.py).
import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { InfoHint, LogViewer } from '@/components/common';
import { SHEET_TD as TD, SHEET_TH as TH } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import type { DropTraceColumn, DropTraceNode, DropTraceSource, DropTraceVerdict } from '@/types';

const COLS: { id: DropTraceColumn; label: string; hint: string; source: DropTraceSource }[] = [
  { id: 'syn', label: 'SYN 도착', hint: '다시 보낸 호출 중 이 노드의 tcpdump 에 SYN 이 찍힌 수', source: 'tcpdump' },
  { id: 'synack', label: 'SYN-ACK', hint: '이 노드를 지나 돌아간 응답 수', source: 'tcpdump' },
  { id: 'cilium', label: 'Cilium', hint: 'cilium-dbg monitor 가 남긴 드롭 사유', source: 'cilium' },
  { id: 'func', label: '커널 함수', hint: 'pwru 가 본 마지막 커널 함수 — 버렸다면 여기서 끝났다', source: 'pwru' },
  { id: 'reason', label: '드롭 사유', hint: '커널이 남긴 이유(skb drop reason). 커널 5.17 미만은 이유 이름이 없다', source: 'pwru' },
  { id: 'counter', label: '카운터', hint: '추적 앞뒤로 늘어난 커널 드롭 카운터(nstat) 중 가장 큰 값', source: 'nstat' },
  { id: 'rpFilter', label: 'rp_filter', hint: 'all / 수신 인터페이스 — 큰 값이 적용된다. 1 = 엄격', source: 'rpFilter' },
  { id: 'ct', label: 'CT', hint: '이 호출의 Cilium 연결 추적 항목 수', source: 'ct' },
];
const TONE = { '': '', muted: 'text-muted-foreground', warn: 'text-status-warning', bad: 'text-status-critical' };

/** 처음 펼칠 칸 — 판정의 근거. */
function evidence(nodes: DropTraceNode[], v: DropTraceVerdict | null): string {
  const node = v?.level === 'error' && nodes.find((n) => n.name === v.node);
  if (!node) return '';
  const col: DropTraceColumn = v.layer === 'cilium' && node.raw.cilium ? 'cilium'
    : node.raw.pwru ? 'reason' : v.layer === 'rp_filter' ? 'counter' : 'syn';
  return `${node.name}:${col}`;
}

interface Props { nodes: DropTraceNode[]; verdict: DropTraceVerdict | null; running: boolean }

export function TraceMatrix({ nodes, verdict, running }: Props) {
  const [sel, setSel] = useState(() => evidence(nodes, verdict));
  const [showFar, setShowFar] = useState(false);
  const rank = (n: DropTraceNode) => (n.name === verdict?.node ? 0 : 1);
  // 아직 도착을 모르는 동안에는 접지 않는다
  const far = nodes.filter((n) => !n.arrived && n.cells.syn);
  const near = nodes.filter((n) => !far.includes(n)).sort((a, b) => rank(a) - rank(b));

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr>
            <th className={TH}>노드</th>
            {COLS.map((c) => <th key={c.id} className={TH}>{c.label}<InfoHint text={c.hint} /></th>)}
          </tr>
        </thead>
        <tbody>
          {[...near, ...(showFar ? far : [])].map((n) => {
            const col = COLS.find((c) => sel === `${n.name}:${c.id}`);
            const error = col && n.errors[col.source];
            return (
              <Fragment key={n.name}>
                <tr>
                  <td className={cn(TD, 'whitespace-nowrap font-medium')} title={n.host || undefined}>{n.name}</td>
                  {COLS.map((c) => {
                    const id = `${n.name}:${c.id}`;
                    const cell = n.cells[c.id];
                    return (
                      <td key={c.id} className={TD}>
                        {cell ? (
                          <button type="button" aria-expanded={sel === id} title={n.errors[c.source]} onClick={() => setSel(sel === id ? '' : id)}
                            className={cn('min-h-6 min-w-6 whitespace-nowrap rounded-xl px-1.5 text-left font-mono text-xs tabular-nums hover:bg-secondary',
                              TONE[cell.tone], sel === id && 'bg-secondary')}>{cell.text}</button>
                        ) : (
                          <span className="px-1.5 font-mono text-xs text-muted-foreground" title={running ? '수집 중' : '수집 안 됨'}>{running ? '…' : '—'}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
                {col && (
                  <tr>
                    <td colSpan={COLS.length + 1} className="px-3 py-2">
                      <LogViewer text={error || n.raw[col.source] || '출력 없음'} asError={!!error} maxHeight="max-h-56" allowPopout={false} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {far.length > 0 && (
            <tr>
              <td colSpan={COLS.length + 1} className="p-0">
                <button type="button" aria-expanded={showFar} onClick={() => setShowFar(!showFar)}
                  className="flex min-h-8 w-full items-center gap-2 px-3 text-left text-xs text-muted-foreground hover:bg-row-hover">
                  <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', showFar && 'rotate-90')} aria-hidden />도착 안 함 {far.length}개
                </button>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
