/**
 * 문서 작성 화면(`layout="page"`)의 고정 위치 — 앱 상단바(`--topbar-h`) 아래 위 막대(`DOC_BAR_H`, h-14),
 * 그 아래 편집기 툴바·속성 패널이 붙는다. 막대 높이(3.5rem)를 바꾸면 아래 값을 모두 함께 바꾼다.
 */
export const DOC_BAR_H = 'h-14';
export const DOC_BAR_TOP = 'sticky top-[var(--topbar-h)]';
export const DOC_BAR_STICKY = 'sticky top-[calc(var(--topbar-h)+3.5rem)]';
/** 속성 패널 — 넓은 화면(lg)에서만 툴바와 같은 높이에 붙고 남은 높이 안에서 스크롤한다. */
export const DOC_PANEL_STICKY = 'lg:sticky lg:top-[calc(var(--topbar-h)+3.5rem)] lg:max-h-[calc(100vh-var(--topbar-h)-3.5rem)]';
