/**
 * 화면별 사용 매뉴얼 원천 — `/manual/:topic` 이 렌더하고 상단바 「사용법」이 현재 라우트로 찾는다.
 *
 * 화면 안에는 "무엇을 하는 곳인지"를 설명하는 문장을 두지 않는다.
 * 새 화면은 `content/*.ts` 에 토픽을 더한다(`paths` 에 라우트 패턴). 화면에서 고친 내용이 있으면 그쪽이 우선한다.
 */
import { matchPath } from 'react-router-dom';
import type { ManualDoc } from '@/types';
import type { ManualSection, ManualTopic } from './types';
import { DEV_TOPICS } from './content/dev';
import { INFRA_TOPICS } from './content/infra';
import { K8S_TOPICS } from './content/k8s';
import { KNOWLEDGE_TOPICS } from './content/knowledge';
import { WORK_TOPICS } from './content/work';

export { MANUAL_GROUPS, type ManualTopic } from './types';

export const MANUALS: ManualTopic[] = [...K8S_TOPICS, ...INFRA_TOPICS, ...WORK_TOPICS, ...KNOWLEDGE_TOPICS, ...DEV_TOPICS];

export const MANUAL_BY_KEY: Record<string, ManualTopic> = Object.fromEntries(
  MANUALS.map((m) => [m.key, m]),
);

/** 현재 화면의 매뉴얼 — 파라미터가 적은(더 구체적인) 패턴이 이긴다(`/tasks-mgmt/new` > `/tasks-mgmt/:id`). */
export function manualForPath(pathname: string): ManualTopic | undefined {
  let best: { topic: ManualTopic; params: number } | undefined;
  for (const topic of MANUALS) {
    for (const path of topic.paths) {
      const m = matchPath(path, pathname);
      if (!m) continue;
      const params = Object.keys(m.params).length;
      if (!best || params < best.params) best = { topic, params };
    }
  }
  return best?.topic;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const list = (tag: 'ol' | 'ul', rows?: string[]) =>
  rows?.length ? `<${tag}>${rows.map((t) => `<li><p>${esc(t)}</p></li>`).join('')}</${tag}>` : '';

function sectionHtml(s: ManualSection): string {
  return [
    ...(s.body ?? []).map((p) => `<p>${esc(p)}</p>`),
    list('ol', s.steps),
    s.code ? `<pre><code>${esc(s.code)}</code></pre>` : '',
    list('ul', s.items),
    ...(s.notes ?? []).map(
      (n) => `<blockquote><p><strong>${n.kind === 'warn' ? '주의' : '참고'}</strong> ${esc(n.text)}</p></blockquote>`,
    ),
  ].join('');
}

/** 기본 내용을 화면에서 고칠 수 있는 형식(HTML 섹션)으로. */
export function defaultDoc(topic: ManualTopic): ManualDoc {
  return {
    title: topic.title,
    summary: topic.summary,
    sections: topic.sections.map((s) => ({ id: s.id, title: s.title, html: sectionHtml(s) })),
  };
}
