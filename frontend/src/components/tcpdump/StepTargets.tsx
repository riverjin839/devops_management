// 3단계 — 캡처할 대상 고르기. 추천이 위, 그 아래 탐색한 K8S 노드 전부. 행 전체가 눌린다.
import { EmptyState } from '@/components/common';
import { SHEET_TD as TD, SHEET_TH as TH } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import type { TcpdumpCandidate, TcpdumpPoint } from '@/types';
import { MAX_POINTS, ROLE_LABEL } from './setup';

interface Props {
  candidates: TcpdumpCandidate[];
  points: TcpdumpPoint[];
  sender: string;
  onToggle: (c: TcpdumpCandidate) => void;
}

export function StepTargets({ candidates, points, sender, onToggle }: Props) {
  const picked = new Set(points.map((p) => p.name));
  const full = points.length >= MAX_POINTS;
  const groups = [
    { label: '추천', rows: candidates.filter((c) => c.recommended) },
    { label: 'K8S 노드', rows: candidates.filter((c) => !c.recommended && c.role !== 'pod') },
    { label: '백엔드 파드', rows: candidates.filter((c) => !c.recommended && c.role === 'pod') },
  ].filter((g) => g.rows.length > 0);

  if (!groups.length) return <EmptyState compact title="고를 노드가 없습니다." description="다음 단계에서 직접 추가하세요." />;

  return (
    <div className="max-h-[52vh] overflow-auto">
      <table className="w-full">
        <thead className="sticky top-0 z-10">
          <tr>
            <th className={cn(TH, 'w-8')}><span className="sr-only">선택</span></th>
            <th className={TH}>대상</th>
            <th className={TH}>구분</th>
            <th className={TH}>주소</th>
            <th className={cn(TH, 'text-right')} title="탐색하는 동안 이 호출의 SYN·RST 로 본 패킷 수">패킷</th>
            <th className={TH}>근거</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.label}>
            <tr><th colSpan={6} scope="rowgroup" className={cn(TH, 'pt-3')}>{g.label} {g.rows.length}</th></tr>
            {g.rows.map((c) => {
              const on = picked.has(c.name);
              const locked = c.name === sender;
              const disabled = locked || (full && !on);
              const toggle = () => { if (!disabled) onToggle(c); };
              return (
                <tr key={c.name} onClick={toggle} className={disabled ? 'cursor-not-allowed' : 'cursor-pointer'}
                  title={locked ? '테스트를 보내는 노드는 판정 기준이라 뺄 수 없다' : full && !on ? `대상은 ${MAX_POINTS}개까지` : undefined}>
                  <td className={TD}>
                    <input type="checkbox" checked={on} disabled={disabled} aria-label={`${c.name} 캡처`} className="h-4 w-4 align-middle accent-primary"
                      onChange={toggle} onClick={(e) => e.stopPropagation()} />
                  </td>
                  <td className={cn(TD, 'whitespace-nowrap font-medium')}>{c.name}</td>
                  <td className={cn(TD, 'whitespace-nowrap')}>{ROLE_LABEL[c.role]}</td>
                  <td className={cn(TD, 'whitespace-nowrap font-mono text-xs')}>{c.ip}{c.port ? `:${c.port}` : ''}</td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{c.packets || ''}</td>
                  <td className={cn(TD, 'text-xs', c.error && 'text-status-critical')}>{c.error ?? c.reason}</td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
