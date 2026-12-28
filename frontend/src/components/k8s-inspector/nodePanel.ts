// K8S 인스펙터 ▸ 노드 보기 모드 — 쿼리(`?panel=checks` · `?mode=prejoin`)에서 고른다. 페이지 머리 버튼과 본문이 함께 쓴다.

/** 노드 검사 보기 모드 — 실행 화면 · 노드 추가 전 마법사 · 검사 관리. */
export type NodeInspectorPanel = 'run' | 'prejoin' | 'checks';

export function nodeInspectorPanelOf(p: { panel: string; mode: string }): NodeInspectorPanel {
  return p.panel === 'checks' ? 'checks' : p.mode === 'prejoin' ? 'prejoin' : 'run';
}
