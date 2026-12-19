// 호출 × 지점 시트 — 행 = 테스트 호출(출발 포트), 열 = 지점. 문제 호출 먼저, 정상은 「정상 N개」로 접는다.
import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { TcpdumpCallRow, TcpdumpMultiResult } from '@/types';
import type { ManagerLevel } from '@/types';
import { LEVEL_TEXT } from '@/components/manager/shared';
import { LevelSr } from '@/components/manager/badges';
import { InfoHint, LogViewer } from '@/components/common';
import { cn } from '@/lib/utils';

const LEVEL: Record<TcpdumpCallRow['verdict']['level'], ManagerLevel> = { ok: 'ok', warn: 'warning', error: 'critical' };

const OUTCOME: Record<TcpdumpCallRow['outcome'], string> = {
  ok: '연결', rst: 'RST', no_response: '응답 없음', http_error: 'HTTP 오류', test_error: '테스트 오류',
};

const TH = 'border-b border-border px-2 py-1.5 text-left text-xs font-semibold text-foreground whitespace-nowrap';
const TD = 'border-b border-border px-2 py-1.5 align-top';

export function CallsSheet({ result }: { result: TcpdumpMultiResult }) {
  const [openOk, setOpenOk] = useState(false);
  const [cell, setCell] = useState<{ sport: number; point: string } | null>(null);
  const bad = result.calls.filter((c) => c.verdict.level !== 'ok');
  const ok = result.calls.filter((c) => c.verdict.level === 'ok');
  const rows = [...bad, ...(openOk ? ok : [])];
  const cols = result.points.length + 3;
  const t0 = result.calls[0]?.ts ?? 0;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={TH}>출발 포트<InfoHint text="호출마다 출발 포트를 고정해 지점별 패킷을 이 호출에 묶는다" /></th>
            <th className={TH}>결과</th>
            {result.points.map((p) => (
              <th key={p.name} className={TH} title={`${p.host} · 패킷 ${p.packets}`}>
                <span className={p.error ? 'text-status-critical' : ''}>{p.name}</span>
                {p.error && <InfoHint text={`캡처 실패 — ${p.error}`} />}
              </th>
            ))}
            <th className={TH}>판정</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const lv = LEVEL[c.verdict.level];
            return (
              <Fragment key={c.sport}>
                <tr>
                  <td className={cn(TD, 'font-mono tabular-nums')} title={`+${(c.ts - t0).toFixed(1)}초 · rc ${c.rc}`}>{c.sport}</td>
                  <td className={cn(TD, 'whitespace-nowrap', LEVEL_TEXT[lv])} title={c.message}>{OUTCOME[c.outcome]}</td>
                  {c.cells.map((x) => {
                    const sel = cell?.sport === c.sport && cell.point === x.point;
                    return (
                      <td key={x.point} className={TD}>
                        {x.lines.length > 0 ? (
                          <button type="button" aria-expanded={sel}
                            onClick={() => setCell(sel ? null : { sport: c.sport, point: x.point })}
                            title={x.byTime ? '출발 포트가 바뀐 지점 — 호출 시각으로 묶음' : '패킷 보기'}
                            className={cn('rounded-xl px-1 font-mono text-xs hover:bg-secondary', sel && 'bg-secondary')}>
                            {x.text}{x.byTime ? ' *' : ''}
                          </button>
                        ) : (
                          <span className="font-mono text-xs text-muted-foreground">{x.text}</span>
                        )}
                      </td>
                    );
                  })}
                  <td className={cn(TD, LEVEL_TEXT[lv])}>{c.verdict.text}<LevelSr level={lv} /></td>
                </tr>
                {cell?.sport === c.sport && (
                  <tr>
                    <td colSpan={cols} className="border-b border-border px-2 py-1.5">
                      <LogViewer text={c.cells.find((x) => x.point === cell.point)?.lines.join('\n') ?? ''}
                        maxHeight="max-h-48" allowPopout={false} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {ok.length > 0 && (
            <tr>
              <td colSpan={cols} className="border-b border-border p-0">
                <button type="button" aria-expanded={openOk} onClick={() => setOpenOk((v) => !v)}
                  className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', openOk && 'rotate-90')} aria-hidden="true" />
                  <span>정상 {ok.length}개</span>
                </button>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
