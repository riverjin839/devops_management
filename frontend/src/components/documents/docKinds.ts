import type { DocKind } from '@/types';

export const KIND_LABEL: Record<DocKind, string> = {
  guide: '문서', sheet: '시트', ops_note: '운영 노트', command: '명령어', mindmap: '마인드맵',
  wiki_page: '위키', wiki_doc: '위키 원본', arch_doc: '아키텍처', ops_report: '운영 리포트', trend: '트렌드',
};
export const KINDS = Object.keys(KIND_LABEL) as DocKind[];

/** 「새 문서」 — 종류마다 원래 작성 화면으로 보낸다. 위키·아키텍처·리포트는 자동 생성이라 없다. */
export const NEW_DOC_TARGETS: ReadonlyArray<{ kind: DocKind; to: string }> = [
  { kind: 'guide', to: '/work-guides/new' },
  { kind: 'ops_note', to: '/ops-notes/new' },
  { kind: 'command', to: '/commands/new' },
  { kind: 'sheet', to: '/sheets' },
  { kind: 'mindmap', to: '/mindmap' },
];
