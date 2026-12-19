import { AlertTriangle, Scissors } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { DIVIDE_MAX, DIVIDE_MIN, formatHosts, parseCidr, type DivisionPlan } from './cidrMath';
import { CopyButton } from './CopyButton';

/** 서브넷 분할 — N개 요청 → 2의 거듭제곱 개로 나눈 결과 목록. */
export function SubnetDividerCard({
  plan, curCidr, subnets, divideCountText, setDivideCountText, commitDivideCount, handleDivide, inputBaseCls,
}: {
  plan: DivisionPlan;
  curCidr: string;
  subnets: string[];
  divideCountText: string;
  setDivideCountText: (v: string) => void;
  commitDivideCount: () => void;
  handleDivide: () => void;
  inputBaseCls: string;
}) {
  return (
    <MacCard title="서브넷 분할">
      <div className="flex items-end gap-3 flex-wrap">
        <div className="flex-shrink-0">
          <label
            htmlFor="cidr-divide-count"
            className="block text-xs font-medium text-muted-foreground mb-1.5"
          >
            분할 개수
          </label>
          <input
            id="cidr-divide-count"
            type="number"
            inputMode="numeric"
            min={DIVIDE_MIN}
            max={DIVIDE_MAX}
            value={divideCountText}
            onChange={(e) => setDivideCountText(e.target.value)}
            onBlur={commitDivideCount}
            aria-invalid={!plan.ok}
            aria-describedby="cidr-divide-plan"
            className={`${inputBaseCls} w-24`}
          />
        </div>
        <button
          type="button"
          onClick={handleDivide}
          disabled={!plan.ok}
          title={plan.ok ? '분할' : plan.reason}
          className="px-4 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors inline-flex h-8 items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Scissors className="w-3.5 h-3.5" />
          분할
        </button>
        <div id="cidr-divide-plan" className="flex-1 min-w-0 text-xs text-muted-foreground">
          {plan.ok ? (
            <>
              {curCidr} · {plan.requested}개 요청 → {plan.actual}개(/{plan.newPrefix})로 분할 · 각{' '}
              {formatHosts(Math.pow(2, 32 - plan.newPrefix))} 주소
            </>
          ) : (
            <span className="text-status-critical inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3 h-3" />
              {plan.reason}
            </span>
          )}
        </div>
      </div>

      {subnets.length > 0 && (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-72 overflow-y-auto pr-1">
          {subnets.map((s, i) => {
            const si = parseCidr(s);
            return (
              <div
                key={i}
                className="group flex items-center gap-2 px-3 py-2 bg-secondary/40 hover:bg-secondary border border-border rounded-md text-sm transition-colors"
              >
                <span className="text-xs text-muted-foreground font-mono tabular-nums w-7 flex-shrink-0">
                  #{String(i + 1).padStart(2, '0')}
                </span>
                <span className="font-mono tabular-nums font-medium flex-shrink-0">{s}</span>
                {si && (
                  <span className="text-xs text-muted-foreground font-mono tabular-nums truncate ml-auto">
                    {si.firstHost}–{si.lastHost}
                  </span>
                )}
                <span className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <CopyButton value={s} />
                </span>
              </div>
            );
          })}
        </div>
      )}
    </MacCard>
  );
}
