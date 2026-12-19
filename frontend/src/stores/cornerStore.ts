import { create } from 'zustand';

/**
 * 모서리 모양 — 사용자 설정(D-263, D-258 의 기본값을 뒤집음).
 * - `rounded` : **기본값** — 버튼·입력 6px, 카드·섹션·대화상자 8px(테마 `--radius` 기준).
 * - `square`  : 각진 모서리(전 단계 0).
 *
 * `<html data-corners="square">` 가 index.css 의 `--corner` 를 0 으로 바꾸고, Tailwind `rounded-*`(full 제외)가 그 배율을 곱한다.
 * localStorage(`k8s:corners`)는 `k8s:` 접두사라 `lib/localPrefsSync.ts` 가 기기 간 동기화한다 — 백엔드 변경 없음.
 */
export type Corners = 'square' | 'rounded';
export const CORNERS: readonly Corners[] = ['rounded', 'square'];
export const DEFAULT_CORNERS: Corners = 'rounded';

const CORNERS_KEY = 'k8s:corners';
// D-258 시절엔 기본값 `square` 도 저장됐다(applyCorners 가 늘 저장) — 고른 값인지 기본값인지 구분할 수 없어 1회 둥근 모서리로 옮긴다(D-262 테마 이전과 같은 방식).
const MIGRATED_KEY = 'k8s:corners-migrated-rounded-default';

function safeGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSet(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

function applyCorners(corners: Corners) {
  const root = document.documentElement;
  // 기본값은 속성을 두지 않는다(index.css :root 가 기본) — data-density 와 같은 규칙.
  if (corners === DEFAULT_CORNERS) root.removeAttribute('data-corners');
  else root.setAttribute('data-corners', corners);
  safeSet(CORNERS_KEY, corners);
}

function resolveInitial(): Corners {
  if (safeGet(MIGRATED_KEY) !== '1') {
    safeSet(MIGRATED_KEY, '1');
    return DEFAULT_CORNERS;
  }
  const stored = safeGet(CORNERS_KEY);
  return stored && (CORNERS as readonly string[]).includes(stored) ? (stored as Corners) : DEFAULT_CORNERS;
}

// 첫 렌더 전에 적용(깜빡임 방지) — main.tsx 가 densityStore 와 함께 불러온다.
const _initial = resolveInitial();
applyCorners(_initial);

interface CornerState {
  corners: Corners;
  setCorners: (corners: Corners) => void;
}

export const useCornerStore = create<CornerState>((set) => ({
  corners: _initial,
  setCorners: (corners) => {
    applyCorners(corners);
    set({ corners });
  },
}));
