import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { useCornerStore, CORNERS, type Corners } from '@/stores/cornerStore';

const CORNER_META: Record<Corners, { label: string; hint: string; sample: string }> = {
  square: { label: '각진 모서리', hint: '카드·버튼·입력·칩 모서리를 직각으로 — 운영 콘솔 기본값', sample: 'rounded-none' },
  rounded: { label: '둥근 모서리', hint: '테마의 둥근 모서리(카드 6px · 버튼·입력 12px)', sample: 'rounded-[12px]' },
};

/** 모서리 모양 선택(D-258) — 전 화면의 rounded-* 에 적용되고 기기 간 동기화된다(`k8s:corners`). */
export function CornerSettings() {
  const corners = useCornerStore((s) => s.corners);
  const setCorners = useCornerStore((s) => s.setCorners);

  return (
    <MacCard
      title="모서리"
      titleExtra={<InfoHint label="모서리" text="카드·버튼·입력·칩의 모서리 모양. 점·아바타·스위치 같은 원형은 그대로다. 같은 계정의 다른 기기에도 따라온다." />}
      bodyPadding="p-4"
    >
      <div role="radiogroup" aria-label="모서리" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {CORNERS.map((c) => {
          const meta = CORNER_META[c];
          const active = corners === c;
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={active}
              title={meta.hint}
              aria-label={`${meta.label} — ${meta.hint}`}
              onClick={() => setCorners(c)}
              className={`rounded-lg border p-3 text-left transition-colors ${
                active ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-primary/50'
              }`}
            >
              <div className="text-sm font-medium">
                {meta.label}
                {c === 'square' && <span className="ml-1.5 text-xs font-normal text-muted-foreground">기본값</span>}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className={`${meta.sample} h-8 flex-1 border border-border bg-card px-2.5 text-xs leading-8 text-muted-foreground`}>prod-east-01</span>
                <span className={`${meta.sample} h-8 bg-primary px-3 text-xs leading-8 text-primary-foreground`}>저장</span>
              </div>
            </button>
          );
        })}
      </div>
    </MacCard>
  );
}
