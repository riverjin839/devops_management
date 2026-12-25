import { formatNumber } from '@/lib/utils';
import { computeOverlap } from './cidrMath';
import { HUE_TOKENS } from './cidrStyles';

/**
 * 한 쌍의 겹침을 "A ↔ B + 겹치는 IP 구간" 형태로 보여준다.
 * 가독성 개선의 핵심: 좌/우 어느 쪽이 어느 CIDR 인지, 그리고 *어디까지* 겹치는지를
 * 한 줄 카드 안에서 즉시 파악할 수 있게 한다.
 */
export interface OverlapPairProps {
  leftLabel: string;
  leftCidr: string;
  rightLabel: string;
  rightCidr: string;
  /** 두 노드의 색상 그룹 (같은 충돌 그룹은 같은 색) */
  hue?: 'amber' | 'rose' | 'fuchsia' | 'orange' | 'cyan';
}
export function OverlapPair({ leftLabel, leftCidr, rightLabel, rightCidr, hue = 'amber' }: OverlapPairProps) {
  const overlap = computeOverlap(leftCidr, rightCidr);
  const tone = HUE_TOKENS[hue];
  return (
    <div className={`px-2.5 py-2 border rounded-xl ${tone.bg} ${tone.border}`}>
      <div className="flex items-center gap-2 text-sm">
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${tone.dot}`} />
        <div className="flex-1 min-w-0 grid grid-cols-[1fr,auto,1fr] items-center gap-1.5">
          <div className="min-w-0 text-right">
            <div className="font-medium truncate" title={leftLabel}>{leftLabel}</div>
            <div className="font-mono tabular-nums text-xs text-muted-foreground truncate">{leftCidr}</div>
          </div>
          <span className={`text-xs font-semibold ${tone.text}`}>↔</span>
          <div className="min-w-0">
            <div className="font-medium truncate" title={rightLabel}>{rightLabel}</div>
            <div className="font-mono tabular-nums text-xs text-muted-foreground truncate">{rightCidr}</div>
          </div>
        </div>
      </div>
      {overlap && (
        <div className="mt-1.5 pt-1.5 border-t border-border/40 flex items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">겹침 구간</span>
          <span className="font-mono tabular-nums text-foreground truncate">
            {overlap.start} – {overlap.end}
          </span>
          <span className="font-mono tabular-nums text-muted-foreground ml-auto flex-shrink-0">
            {formatNumber(overlap.size)} 주소
          </span>
        </div>
      )}
    </div>
  );
}
