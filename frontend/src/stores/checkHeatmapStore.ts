import { create } from 'zustand';

/** 점검 히트맵 셀 상태 — `components/check-heatmap/heatmapModel.ts` `cellState()` 가 판정한다. */
export type HeatmapColorKey = 'ok' | 'warn' | 'crit' | 'fail';

/** 사용자 지정 상태 색(hex). 키가 없으면 테마의 상태 토큰(--status-*)을 쓴다. */
export type HeatmapColors = Partial<Record<HeatmapColorKey, string>>;

const STORAGE_KEY = 'pep:checkHeatmapColors';
const HEX = /^#[0-9a-f]{6}$/i;

function loadColors(): HeatmapColors {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    const out: HeatmapColors = {};
    for (const k of ['ok', 'warn', 'crit', 'fail'] as const) {
      const v = raw[k];
      if (typeof v === 'string' && HEX.test(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function saveColors(colors: HeatmapColors) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(colors));
  } catch { /* ignore persistence failure */ }
}

interface CheckHeatmapStore {
  colors: HeatmapColors;
  setColor: (key: HeatmapColorKey, hex: string) => void;
  resetColors: () => void;
}

/** 점검 히트맵 화면의 개인 표시 설정(상태 색). 서버 상태가 아니라 이 브라우저에만 저장한다. */
export const useCheckHeatmapStore = create<CheckHeatmapStore>((set, get) => ({
  colors: loadColors(),
  setColor: (key, hex) => {
    if (!HEX.test(hex)) return;
    const next = { ...get().colors, [key]: hex };
    saveColors(next);
    set({ colors: next });
  },
  resetColors: () => {
    saveColors({});
    set({ colors: {} });
  },
}));
