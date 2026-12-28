/**
 * 색·글꼴 토큰. 색각 이상 검증을 통과한 범주 팔레트 순서를 고정으로 쓴다 (순환 금지).
 * 상태색(good/warning/serious/critical)은 범주색과 섞어 쓰지 않고 항상 아이콘·라벨과 함께 쓴다.
 */
export const series = ['--cm-s1', '--cm-s2', '--cm-s3', '--cm-s4', '--cm-s5', '--cm-s6', '--cm-s7', '--cm-s8'] as const;
export const v = (name: string) => `var(${name})`;
export const seriesColor = (i: number) => v(series[Math.min(i, series.length - 1)]!);

/** 순차(크기) 색: 한 색상, 낮음→높음. 다크 모드에서는 낮은 값이 배경 쪽(어두움) */
export function sequentialColors(n: 2 | 3 | 4 | number): string[] {
  const idx = n <= 2 ? [1, 3] : n === 3 ? [1, 2, 3] : [1, 2, 3, 4];
  return idx.map((i) => v(`--cm-q${i}`));
}
/** sequentialColors(n)[k] 위에 올릴 글자색 */
export function sequentialInk(n: number): string[] {
  const idx = n <= 2 ? [1, 3] : n === 3 ? [1, 2, 3] : [1, 2, 3, 4];
  return idx.map((i) => v(`--cm-q${i}-ink`));
}

const light = `
  --cm-surface:#ffffff; --cm-surface-2:#f6f7f9; --cm-text:#191919; --cm-text-2:#5f6368;
  --cm-grid:#eceef1; --cm-axis:#b9bdc3; --cm-border:#e3e5e8;
  --cm-s1:#257de0; --cm-s2:#f47230; --cm-s3:#00b894; --cm-s4:#f2a600;
  --cm-s5:#ee7fac; --cm-s6:#008a17; --cm-s7:#6a4ce2; --cm-s8:#ec4647;
  --cm-good:#0aac23; --cm-warning:#fbb315; --cm-serious:#f18a59; --cm-critical:#dc3c3d;
  --cm-missing:#c4c7cc;
  --cm-q1:#9dc8f7; --cm-q2:#519ced; --cm-q3:#1b64be; --cm-q4:#0e3d7e;
  --cm-q1-ink:#0b2a52; --cm-q2-ink:#0b2a52; --cm-q3-ink:#ffffff; --cm-q4-ink:#ffffff;`;
const dark = `
  --cm-surface:#191919; --cm-surface-2:#232425; --cm-text:#efefef; --cm-text-2:#9c9c9c;
  --cm-grid:#2c2d2f; --cm-axis:#55585c; --cm-border:#333436;
  --cm-s1:#338ced; --cm-s2:#e76624; --cm-s3:#00a888; --cm-s4:#d28e05;
  --cm-s5:#e24d8b; --cm-s6:#0aac23; --cm-s7:#9887ef; --cm-s8:#eb6263;
  --cm-missing:#55585c;
  --cm-q1:#0f4a96; --cm-q2:#2370cd; --cm-q3:#6aabf1; --cm-q4:#b6d5f8;
  --cm-q1-ink:#ffffff; --cm-q2-ink:#ffffff; --cm-q3-ink:#0b2a52; --cm-q4-ink:#0b2a52;`;

const css = `
/* 색 변수는 명시도 0(:where) — 차트를 넣는 화면(PEP 등)이 .host .cm-root{--cm-*} 로 자기 테마 토큰을 덮어쓸 수 있게 */
:where(.cm-root){${light} color-scheme:light}
@media (prefers-color-scheme: dark){ :where(:root:not([data-theme="light"]) .cm-root){${dark} color-scheme:dark} }
:where(:root[data-theme="dark"] .cm-root){${dark} color-scheme:dark}
.cm-root{position:relative; font:13px/1.45 Inter,"Noto Sans KR",system-ui,sans-serif;
  color:var(--cm-text); background:var(--cm-surface); border:1px solid var(--cm-border); border-radius:12px; padding:16px 18px 12px}
.cm-head{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start}
.cm-title{margin:0;font-size:16px;font-weight:600}
.cm-sub{color:var(--cm-text-2);font-size:12px;margin-top:2px}
.cm-actions{display:flex;gap:6px;flex-wrap:wrap}
.cm-btn{font:inherit;font-size:12px;height:30px;padding:0 10px;border:1px solid var(--cm-border);border-radius:6px;background:var(--cm-surface);color:var(--cm-text);cursor:pointer}
.cm-btn:hover{background:var(--cm-surface-2)}
.cm-btn:focus-visible{outline:2px solid var(--cm-s1);outline-offset:1px}
.cm-btn[aria-pressed="true"]{border-color:var(--cm-s1);color:var(--cm-s1);font-weight:600}
.cm-body{margin-top:10px}
.cm-scroll{overflow-y:auto}
.cm-hscroll{overflow-x:auto}
.cm-root .cm-dim{opacity:.15}
.cm-root .cm-click{cursor:pointer}
.cm-root svg{display:block;overflow:visible}
.cm-root text{fill:var(--cm-text-2);font-size:11px}
.cm-root .cm-label{fill:var(--cm-text);font-size:12px}
.cm-root .cm-strong{fill:var(--cm-text);font-weight:600}
.cm-axis path,.cm-axis line{stroke:var(--cm-axis)}
.cm-grid line{stroke:var(--cm-grid)}
.cm-grid path{display:none}
.cm-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px;padding-top:8px;border-top:1px solid var(--cm-border);font-size:12px}
.cm-legend span{display:inline-flex;align-items:center;gap:6px}
.cm-note{margin-top:6px;font-size:12px;color:var(--cm-text)}
.cm-note .cm-warn .cm-icon{color:var(--cm-critical)}
.cm-note .cm-icon{display:inline-block;vertical-align:-2px;margin-right:4px}
.cm-note .cm-hint{text-decoration:underline dotted;text-underline-offset:3px;cursor:help}
.cm-tip{position:absolute;pointer-events:none;z-index:10;min-width:160px;max-width:320px;padding:8px 10px;border-radius:8px;
  background:var(--cm-surface);border:1px solid var(--cm-border);box-shadow:0 4px 16px rgba(0,0,0,.12);font-size:12px;opacity:0;transition:opacity .08s}
.cm-tip b{display:block;margin-bottom:4px;font-size:12px}
.cm-tip div{display:flex;justify-content:space-between;gap:12px}
.cm-tip div span:first-child{color:var(--cm-text-2)}
.cm-table{width:100%;border-collapse:collapse;margin-top:8px;font-size:12px}
.cm-table th,.cm-table td{text-align:left;padding:5px 6px;border-bottom:1px solid var(--cm-border)}
.cm-table th{color:var(--cm-text-2);font-weight:600}
.cm-table td.num{text-align:right;font-variant-numeric:tabular-nums}
@media (forced-colors: active){ .cm-root{forced-color-adjust:none} }
`;

let injected = false;
export function ensureStyles(doc: Document = document): void {
  if (injected && doc.getElementById('cm-styles')) return;
  if (!doc.getElementById('cm-styles')) {
    const s = doc.createElement('style');
    s.id = 'cm-styles';
    s.textContent = css;
    doc.head.appendChild(s);
  }
  injected = true;
}
