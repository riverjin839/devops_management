import { BookOpen } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';

const QUICK_REF: ReadonlyArray<readonly [string, string, string]> = [
  ['/8', '16.7M', '호스트'],
  ['/16', '65,534', '호스트'],
  ['/20', '4,094', '호스트'],
  ['/22', '1,022', '호스트'],
  ['/24', '254', '호스트'],
  ['/25', '126', '호스트'],
  ['/26', '62', '호스트'],
  ['/27', '30', '호스트'],
  ['/28', '14', '호스트'],
  ['/29', '6', '호스트'],
  ['/30', '2', '호스트'],
  ['/32', '단일', '주소'],
];

/** prefix 빠른 참조 — 누르면 현재 IP 에 그 prefix 를 붙여 계산한다. */
export function QuickRefCard({
  input, handleCalculate,
}: {
  input: string;
  handleCalculate: (value: string) => void;
}) {
  return (
    <MacCard title="prefix 빠른 참조">
      <p className="text-xs text-muted-foreground mb-3 inline-flex items-center gap-1.5">
        <BookOpen className="w-3 h-3" />
        자주 쓰이는 prefix별 호스트 수
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        {QUICK_REF.map(([prefix, count, unit]) => (
          <button
            key={prefix}
            type="button"
            onClick={() => handleCalculate(`${input.split('/')[0] || '192.168.1.0'}${prefix}`)}
            className="group flex items-center justify-between gap-2 px-2.5 py-1.5 bg-secondary/40 hover:bg-secondary hover:border-primary/30 border border-border rounded-xl transition-colors text-left"
            title={`${prefix} 적용`}
          >
            <span className="font-mono tabular-nums text-primary text-sm font-semibold">{prefix}</span>
            <span className="text-xs text-muted-foreground font-mono tabular-nums">
              <span className="text-foreground">{count}</span> {unit}
            </span>
          </button>
        ))}
      </div>
    </MacCard>
  );
}
