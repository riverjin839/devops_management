import { create } from 'zustand';

const COLLAPSED_KEY = 'pep:assistant-sidebar-collapsed';

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

interface AssistantUiState {
  /** DEVOPS AI ASSISTANT 보조 사이드바 접힘(아이콘 레일) — 브라우저에 기억 */
  collapsed: boolean;
  toggleCollapsed: () => void;
}

export const useAssistantUiStore = create<AssistantUiState>((set) => ({
  collapsed: loadCollapsed(),
  toggleCollapsed: () =>
    set((s) => {
      const next = !s.collapsed;
      try {
        localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        /* 저장 실패는 무시 — 이번 탭에서만 유지 */
      }
      return { collapsed: next };
    }),
}));
