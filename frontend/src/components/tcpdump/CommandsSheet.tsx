// 노드에 나가는 명령 시트 — 지점별 캡처 명령 + 테스트 호출.
import { SHEET_TD_TOP as TD, SHEET_TH as TH } from '@/components/ui/sheet';
import type { TcpdumpPlanCommand } from '@/types';

export function CommandsSheet({ commands }: { commands: TcpdumpPlanCommand[] }) {
  return (
    <table className="w-full">
      <thead><tr><th className={TH}>대상</th><th className={TH}>명령</th></tr></thead>
      <tbody>
        {commands.map((c) => (
          <tr key={`${c.kind}-${c.point}-${c.command}`}>
            <td className={`${TD} whitespace-nowrap`} title={c.host}>{c.point}{c.kind === 'test' ? ' (호출)' : ''}</td>
            <td className={`${TD} break-all font-mono text-xs`} title={c.note || undefined}>{c.command}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
