import { create } from 'zustand';

// Sidebar width is fixed in the new design — no resize handle, no icon-only.
// The resize-related localStorage keys (k8s:sidebar-width-v2) are ignored.
const CLUSTER_KEY = 'k8s:cluster-sidebar-width';
const ICON_RAIL_WIDTH_KEY = 'k8s:cluster-icon-rail-width';

// 아이콘 전용 레일 — 호버 툴팁 + 클릭 popover 디자인. 패널은 클릭한 아이콘 우측에 컴팩트하게 떠서 폭/높이 자동.
export const NAV_WIDTH = 56;
/** 레일은 화면 가장자리에서 떨어진 떠 있는 바다 — 왼쪽·위·아래 여백(px). */
export const NAV_GAP = 8;
/** 본문이 시작하는 x — 왼쪽 여백 + 레일 폭 + 레일과 본문 사이 여백(접힌 레일 기준). */
export const NAV_OFFSET = NAV_WIDTH + NAV_GAP * 2;
/** 펼친 레일 폭 — 클러스터 아이콘 + 이름·버전. 펼침 여부는 사용자 브라우저에 기억한다(기본 접힘). */
export const NAV_WIDTH_EXPANDED = 220;
const RAIL_EXPANDED_KEY = 'pep:rail-expanded';

export const CLUSTER_DEFAULT = 240;
export const CLUSTER_MIN = 180;
export const CLUSTER_MAX = 380;

function loadInt(key: string, fallback: number, min: number, max: number): number {
  try {
    const v = localStorage.getItem(key);
    if (!v) return fallback;
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  } catch {
    return fallback;
  }
}

// 아이콘 전용 레일(ClusterSidebar iconOnly) 폭 — 드래그로 자유 조절, 아이콘은 이 폭에서
// 고정 여백만 뺀 크기로 꽉 채워 그린다(ClusterSidebar.tsx 의 ICON_RAIL_PADDING 참고).
export const ICON_RAIL_DEFAULT = 64;
export const ICON_RAIL_MIN = 48;
export const ICON_RAIL_MAX = 120;

// 문서 열람 「어시스턴트」 사이드바 폭 — 화면 절반까지만 쓰는 제한은 화면 쪽(DocumentReaderPage)이 더한다.
const DOC_ASSISTANT_WIDTH_KEY = 'pep:doc-assistant-width';
const DOC_ASSISTANT_DEFAULT = 340;
const DOC_ASSISTANT_MIN = 280;
const DOC_ASSISTANT_MAX = 1200;

interface SidebarState {
  /** 메인 레일 펼침 — 접힘(아이콘 + hover 이름) / 펼침(아이콘 + 클러스터명). */
  railExpanded: boolean;
  toggleRail: () => void;

  clusterSidebarWidth: number;
  setClusterSidebarWidth: (w: number) => void;
  resetClusterSidebar: () => void;

  /** ClusterSidebar iconOnly 레일 폭(px) — 드래그로 조절, 아이콘 크기는 여기서 파생. */
  clusterIconRailWidth: number;
  setClusterIconRailWidth: (w: number) => void;
  resetClusterIconRailWidth: () => void;

  docAssistantWidth: number;
  setDocAssistantWidth: (w: number) => void;
  resetDocAssistantWidth: () => void;
}

function loadRailExpanded(): boolean {
  try { return localStorage.getItem(RAIL_EXPANDED_KEY) === '1'; } catch { return false; }
}

export const useSidebarStore = create<SidebarState>()((set) => ({
  railExpanded: loadRailExpanded(),
  toggleRail: () => set((st) => {
    const next = !st.railExpanded;
    try { localStorage.setItem(RAIL_EXPANDED_KEY, next ? '1' : '0'); } catch { /* ignore */ }
    return { railExpanded: next };
  }),

  clusterSidebarWidth: loadInt(CLUSTER_KEY, CLUSTER_DEFAULT, CLUSTER_MIN, CLUSTER_MAX),
  setClusterSidebarWidth: (w) => {
    const clamped = Math.max(CLUSTER_MIN, Math.min(CLUSTER_MAX, Math.round(w)));
    try { localStorage.setItem(CLUSTER_KEY, String(clamped)); } catch { /* ignore */ }
    set({ clusterSidebarWidth: clamped });
  },
  resetClusterSidebar: () => {
    try { localStorage.setItem(CLUSTER_KEY, String(CLUSTER_DEFAULT)); } catch { /* ignore */ }
    set({ clusterSidebarWidth: CLUSTER_DEFAULT });
  },

  clusterIconRailWidth: loadInt(ICON_RAIL_WIDTH_KEY, ICON_RAIL_DEFAULT, ICON_RAIL_MIN, ICON_RAIL_MAX),
  setClusterIconRailWidth: (w) => {
    const clamped = Math.max(ICON_RAIL_MIN, Math.min(ICON_RAIL_MAX, Math.round(w)));
    try { localStorage.setItem(ICON_RAIL_WIDTH_KEY, String(clamped)); } catch { /* ignore */ }
    set({ clusterIconRailWidth: clamped });
  },
  resetClusterIconRailWidth: () => {
    try { localStorage.setItem(ICON_RAIL_WIDTH_KEY, String(ICON_RAIL_DEFAULT)); } catch { /* ignore */ }
    set({ clusterIconRailWidth: ICON_RAIL_DEFAULT });
  },

  docAssistantWidth: loadInt(DOC_ASSISTANT_WIDTH_KEY, DOC_ASSISTANT_DEFAULT, DOC_ASSISTANT_MIN, DOC_ASSISTANT_MAX),
  setDocAssistantWidth: (w) => {
    const clamped = Math.max(DOC_ASSISTANT_MIN, Math.min(DOC_ASSISTANT_MAX, Math.round(w)));
    try { localStorage.setItem(DOC_ASSISTANT_WIDTH_KEY, String(clamped)); } catch { /* ignore */ }
    set({ docAssistantWidth: clamped });
  },
  resetDocAssistantWidth: () => {
    try { localStorage.removeItem(DOC_ASSISTANT_WIDTH_KEY); } catch { /* ignore */ }
    set({ docAssistantWidth: DOC_ASSISTANT_DEFAULT });
  },
}));

/** 지금 레일 폭과 본문 시작 x — 레일을 펼치면 본문·flyout·채팅 패널이 함께 밀린다. */
export function useNavMetrics(): { width: number; offset: number } {
  const expanded = useSidebarStore((st) => st.railExpanded);
  const width = expanded ? NAV_WIDTH_EXPANDED : NAV_WIDTH;
  return { width, offset: width + NAV_GAP * 2 };
}
