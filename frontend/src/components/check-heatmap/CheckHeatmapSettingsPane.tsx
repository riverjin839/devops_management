import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, RotateCcw } from 'lucide-react';
import { SidePane } from '@/components/common/SidePane';
import { Button } from '@/components/ui/button';
import { useCheckHeatmapStore, type HeatmapColorKey } from '@/stores/checkHeatmapStore';
import type { CheckMatrixItem } from '@/types';
import { COLOR_HINT, STATE_LABEL, isMetricItem } from './heatmapModel';

const TOKEN: Record<HeatmapColorKey, string> = {
  ok: '--status-healthy',
  warn: '--status-warning',
  crit: '--status-critical',
  fail: '--status-critical',
};

/** 테마 토큰(`"142 71% 45%"` 형식 HSL)을 color input 이 받는 hex 로 — 사용자 지정 전 기본값 표시용. */
function tokenHex(token: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  // 토큰을 못 읽으면 --status-unknown 기본값(220 9% 46%)으로.
  const m = raw.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/) ?? [raw, '220', '9', '46'];
  const h = Number(m[1]);
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

interface Props {
  open: boolean;
  onClose: () => void;
  items: CheckMatrixItem[];
}

/** 히트맵 설정 — 상태 색(개인, 이 브라우저) + 지표형 항목 임계치 바로가기(항목 상세에서 편집). */
export function CheckHeatmapSettingsPane({ open, onClose, items }: Props) {
  const colors = useCheckHeatmapStore((s) => s.colors);
  const setColor = useCheckHeatmapStore((s) => s.setColor);
  const resetColors = useCheckHeatmapStore((s) => s.resetColors);
  const metricItems = useMemo(() => items.filter((i) => i.enabled && isMetricItem(i)), [items]);
  const customized = Object.keys(colors).length > 0;

  return (
    <SidePane open={open} onClose={onClose} title="상태 색상 · 임계치" width="400px">
      <section aria-labelledby="hm-colors" className="space-y-3">
        <div>
          <h3 id="hm-colors" className="text-sm font-semibold">상태 색상</h3>
          <p className="text-xs text-muted-foreground mt-0.5">바꾸면 바로 반영되고 이 브라우저에만 저장됩니다.</p>
        </div>
        <ul className="space-y-2">
          {(Object.keys(STATE_LABEL) as (HeatmapColorKey | 'none')[]).filter((k): k is HeatmapColorKey => k !== 'none').map((k) => (
            <li key={k} className="flex items-center gap-3">
              <input
                id={`hm-color-${k}`}
                type="color"
                value={colors[k] ?? tokenHex(TOKEN[k])}
                onChange={(e) => setColor(k, e.target.value)}
                className="h-9 w-11 shrink-0 cursor-pointer rounded-xl border border-border bg-card p-1"
              />
              <label htmlFor={`hm-color-${k}`} className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{STATE_LABEL[k]}</span>
                <span className="block text-xs text-muted-foreground">{COLOR_HINT[k]}{colors[k] ? '' : ' · 테마 기본'}</span>
              </label>
            </li>
          ))}
        </ul>
        <Button variant="outline" size="sm" className="rounded-xl" onClick={resetColors} disabled={!customized}>
          <RotateCcw aria-hidden /> 기본값 복원
        </Button>
      </section>

      <section aria-labelledby="hm-thresholds" className="mt-6 space-y-2">
        <div>
          <h3 id="hm-thresholds" className="text-sm font-semibold">지표형 항목 임계치</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            임계치는 점검 정의에 저장돼 모든 사용자의 판정에 쓰입니다. 항목 상세에서 편집합니다.
          </p>
        </div>
        {metricItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">단위가 있는 지표형 항목이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {metricItems.map((item) => (
              <li key={item.id}>
                <Link
                  to={`/checks/${item.id}`}
                  className="flex items-center gap-2 py-2 text-sm hover:bg-secondary rounded-sm px-1"
                >
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">{item.unit}</span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </SidePane>
  );
}
