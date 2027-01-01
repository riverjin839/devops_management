import { ChatMarkdown } from '@/components/common/ChatMarkdown';

/** 문서·위키 마크다운 본문 — 채팅 답과 같은 렌더러. */
export function Markdown({ text }: { text: string }) {
  return <ChatMarkdown content={text} />;
}
