/** 편집기 블록 보조(D-288) — Mermaid 렌더(번들이 커서 처음 쓸 때만 불러온다, securityLevel strict)·draw.io 파일 읽기. */
let seq = 0;
let ready: Promise<typeof import('mermaid').default> | null = null;

function load() {
  ready ??= import('mermaid').then((m) => {
    m.default.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral' });
    return m.default;
  });
  return ready;
}

export async function renderMermaid(code: string): Promise<{ ok: true; svg: string } | { ok: false; error: string }> {
  if (!code.trim()) return { ok: false, error: '코드가 비어 있습니다' };
  try {
    const mermaid = await load();
    seq += 1;
    const { svg } = await mermaid.render(`mmd-${seq}`, code);
    return { ok: true, svg };
  } catch (e) {
    // 렌더 실패 시 mermaid 가 body 에 남기는 오류 노드를 치운다.
    document.getElementById(`dmmd-${seq}`)?.remove();
    return { ok: false, error: e instanceof Error ? e.message.split('\n')[0] : String(e) };
  }
}

/** .drawio(XML) 또는 draw.io 가 내보낸 SVG(content 속성에 원본 XML)를 읽는다. 일반 SVG 는 그림만. */
export async function readDrawioFile(f: File): Promise<{ xml: string; svg: string }> {
  const text = await f.text();
  if (f.name.endsWith('.svg') || text.trimStart().startsWith('<svg') || text.includes('<svg')) {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const content = doc.documentElement.getAttribute('content') ?? '';
    const svg = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`;
    return { xml: content, svg };
  }
  return { xml: text, svg: '' };
}
