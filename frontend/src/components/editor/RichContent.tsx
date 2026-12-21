import { useEffect, useMemo, useRef } from 'react';
import DOMPurify from 'dompurify';
import { HTML_EMBED_SANDBOX } from './embedBlocks';
import { renderMermaid } from './blockUtils';

interface RichContentProps {
  content: string;
  className?: string;
}

// G-I7: XSS 방어 — RichTextEditor 가 만든 HTML 을 렌더하기 전 DOMPurify 로 sanitize.
// 화이트리스트 기반 (script/iframe/onerror 등 차단). 일반 텍스트 콘텐츠는 fallback 으로
// 안전하게 표시.
const ALLOWED_TAGS = [
  'p', 'br', 'hr', 'b', 'strong', 'i', 'em', 'u', 's', 'code', 'pre',
  'a', 'img', 'ul', 'ol', 'li', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'colgroup', 'col',
  'div', 'span', 'details', 'summary',
];
const ALLOWED_ATTR = [
  'href', 'title', 'alt', 'src', 'target', 'rel', 'class', 'style', 'data-checked', 'colwidth', 'colspan', 'rowspan', 'data-callout', 'open',
  // 삽입 블록(D-289) — 값은 그대로 두고 아래 hydrateEmbeds 가 안전한 방식으로 그린다
  'data-html-embed', 'data-html', 'data-mermaid', 'data-code', 'data-drawio', 'data-xml', 'data-svg', 'data-width', 'data-height',
];

const px = (v: string | null) => (v && /^\d+$/.test(v) ? `${v}px` : '');

/**
 * 블록 원본(Mermaid 코드·HTML)을 정화 전에 빼 둔다 — DOMPurify 는 `-->`·`</style` 이 든 속성을 통째로 지워
 * (SAFE_FOR_XML) 화살표 있는 Mermaid·주석 있는 HTML 이 빈 블록이 된다. 빼 둔 값은 HTML 로 넣지 않고
 * Mermaid strict 렌더·sandbox iframe srcdoc 으로만 쓴다. 속성에는 순번만 남긴다.
 */
const STASHED = ['data-code', 'data-html'] as const;
function stashPayloads(content: string): { html: string; payloads: string[] } {
  const doc = new DOMParser().parseFromString(content, 'text/html');
  const payloads: string[] = [];
  doc.body.querySelectorAll<HTMLElement>('div[data-mermaid], div[data-html-embed]').forEach((el) => {
    for (const attr of STASHED) {
      const v = el.getAttribute(attr);
      if (v == null) continue;
      el.setAttribute(attr, String(payloads.length));
      payloads.push(v);
    }
  });
  return { html: payloads.length ? doc.body.innerHTML : content, payloads };
}

/** 삽입 블록 그리기 — HTML 은 sandbox iframe(같은 출처 아님), Mermaid 는 strict 렌더 SVG, draw.io 는 SVG data URL 이미지. */
function hydrateEmbeds(root: HTMLElement, payloads: string[]) {
  const payload = (el: HTMLElement, attr: (typeof STASHED)[number]) => payloads[Number(el.getAttribute(attr))] ?? '';
  root.querySelectorAll<HTMLElement>('div[data-html-embed]').forEach((el) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', HTML_EMBED_SANDBOX);
    frame.title = 'HTML 임베드';
    frame.srcdoc = payload(el, 'data-html');
    frame.className = 'block max-w-full rounded-lg border border-border bg-card';
    frame.style.width = px(el.getAttribute('data-width')) || '100%';
    frame.style.height = px(el.getAttribute('data-height')) || '240px';
    el.replaceChildren(frame);
  });
  root.querySelectorAll<HTMLElement>('div[data-drawio]').forEach((el) => {
    const svg = el.getAttribute('data-svg') ?? '';
    if (!svg.startsWith('data:image/svg+xml')) return;
    const img = document.createElement('img');
    img.src = svg;
    img.alt = 'draw.io 다이어그램';
    img.className = 'block max-w-full object-contain';
    img.style.width = px(el.getAttribute('data-width')) || '100%';
    if (px(el.getAttribute('data-height'))) img.style.height = px(el.getAttribute('data-height'));
    el.replaceChildren(img);
  });
  root.querySelectorAll<HTMLElement>('div[data-mermaid]').forEach((el) => {
    el.style.width = px(el.getAttribute('data-width'));
    void renderMermaid(payload(el, 'data-code')).then((res) => {
      if (res.ok) el.innerHTML = res.svg;
      else el.textContent = `Mermaid 오류 — ${res.error}`;
    });
  });
}

// style/target 값은 API 로 직접 주입 가능(다른 사용자가 저장)해서 "에디터가 안전한
// 값만 emit 한다"는 전제가 항상 성립하진 않는다. DOMPurify 훅으로 후처리해 방어를
// 한 겹 더 둔다 — 스크립트 실행 자체는 이미 FORBID_ATTR/FORBID_TAGS 로 막혀 있으니
// 여기서 막는 건 (a) target=_blank 의 reverse-tabnabbing, (b) style 을 이용한
// UI 위장(예: position:fixed 오버레이로 피싱 배너 흉내).
const ALLOWED_STYLE_PROPS = new Set([
  'color', 'background-color', 'background',
  'text-align', 'font-weight', 'font-style', 'text-decoration',
  'width', 'min-width', 'max-width', 'height',
]);

let hooksRegistered = false;
function ensureHooks() {
  if (hooksRegistered) return;
  hooksRegistered = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.getAttribute('target') === '_blank') {
      node.setAttribute('rel', 'noopener noreferrer');
    }
    if (node.hasAttribute('style')) {
      const raw = node.getAttribute('style') || '';
      const safe = raw
        .split(';')
        .map((decl) => decl.trim())
        .filter((decl) => {
          const prop = decl.split(':')[0]?.trim().toLowerCase();
          return prop && ALLOWED_STYLE_PROPS.has(prop);
        })
        .join('; ');
      if (safe) {
        node.setAttribute('style', safe);
      } else {
        node.removeAttribute('style');
      }
    }
  });
}

/**
 * Renders HTML content produced by RichTextEditor — DOMPurify sanitized.
 * Falls back gracefully for plain-text legacy content.
 */
export function RichContent({ content, className = '' }: RichContentProps) {
  const ref = useRef<HTMLDivElement>(null);
  const isHtml = /<[a-z][\s\S]*>/i.test(content ?? '');
  const { sanitized, payloads } = useMemo(() => {
    if (!content || !isHtml) return { sanitized: '', payloads: [] };
    ensureHooks();
    const { html, payloads } = stashPayloads(content);
    return { payloads, sanitized: DOMPurify.sanitize(html, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input'],
      FORBID_ATTR: ['onerror', 'onclick', 'onload', 'onmouseover'],
    }) };
  }, [content, isHtml]);
  useEffect(() => {
    if (ref.current && sanitized) hydrateEmbeds(ref.current, payloads);
  }, [sanitized, payloads]);

  if (!content) return null;

  if (isHtml) {
    return (
      <div
        ref={ref}
        className={`rich-content text-sm leading-relaxed ${className}`}
        dangerouslySetInnerHTML={{ __html: sanitized }}
      />
    );
  }

  // Plain-text legacy content
  return (
    <p className={`text-sm whitespace-pre-wrap break-words ${className}`}>{content}</p>
  );
}
