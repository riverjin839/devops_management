import { create } from 'zustand';

/**
 * 모서리 모양 — 사용자 설정(D-258).
 * - `square`  : **기본값** — 카드·버튼·입력·칩 모서리 0. 운영 콘솔의 각진 패턴.
 * - `rounded` : 예전 둥근 모서리(테마 `--radius` 기준 rounded-sm~2xl).
 *
 * `<html data-corners="rounded">` 가 index.css 의 `--corner` 를 1 로 바꾸고, Tailwind `rounded-*`(full 제외)가 그 배율을 곱한다.
 * localStorage(`k8s:corners`)는 `k8s:` 접두사라 `lib/localPrefsSync.ts` 가 기기 간 동기화한다 — 백엔드 변경 없음.
 */
export type Corners = 'square' | 'rounded';
export const CORNERS: readonly Corners[] = ['square', 'rounded'];
export const DEFAULT_CORNERS: Corners = 'square';

const CORNERS_KEY = 'k8s:corners';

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
