import { create } from 'zustand';

const COLLAPSED_KEY = 'pep:assistant-sidebar-collapsed';
const OPEN_GROUPS_KEY = 'pep:assistant-sidebar-open-groups';

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** 처음엔 「업무」(collab) 를 펼쳐 둔다 — 상단바 업무 앱 버튼이 있던 자리를 대신하므로 바로 보여야 한다. */
const DEFAULT_OPEN_GROUPS = ['collab'];

function loadOpenGroups(): string[] {
  try {
    const raw = localStorage.getItem(OPEN_GROUPS_KEY);
    if (raw === null) return DEFAULT_OPEN_GROUPS;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return DEFAULT_OPEN_GROUPS;
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 저장 실패는 무시 — 이번 탭에서만 유지 */
  }
}

interface AssistantUiState {
  /** DEVOPS AI ASSISTANT 보조 사이드바 접힘(아이콘 레일) — 브라우저에 기억 */
  collapsed: boolean;
  toggleCollapsed: () => void;
  /** 펼친 화면 묶음(업무·지식·문서 — navConfig GROUPS id) — 브라우저에 기억 */
  openGroups: string[];
  toggleGroup: (id: string) => void;
  /** 접힌 레일에서 묶음 아이콘을 누르면 — 사이드바를 펴고 그 묶음을 연다 */
  expandToGroup: (id: string) => void;
}

export const useAssistantUiStore = create<AssistantUiState>((set) => ({
  collapsed: loadCollapsed(),
  toggleCollapsed: () =>
    set((s) => {
      const next = !s.collapsed;
      save(COLLAPSED_KEY, next ? '1' : '0');
      return { collapsed: next };
    }),
  openGroups: loadOpenGroups(),
  toggleGroup: (id) =>
    set((s) => {
      const next = s.openGroups.includes(id) ? s.openGroups.filter((g) => g !== id) : [...s.openGroups, id];
      save(OPEN_GROUPS_KEY, JSON.stringify(next));
      return { openGroups: next };
    }),
  expandToGroup: (id) =>
    set((s) => {
      const next = s.openGroups.includes(id) ? s.openGroups : [...s.openGroups, id];
      save(COLLAPSED_KEY, '0');
      save(OPEN_GROUPS_KEY, JSON.stringify(next));
      return { collapsed: false, openGroups: next };
    }),
}));
