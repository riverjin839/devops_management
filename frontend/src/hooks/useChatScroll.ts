import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const TOP_GAP = 16;

/**
 * 채팅 스크롤 — 보낸 질문(``data-q``)을 화면 위에 고정하고 답은 아래로 자란다(자동으로 따라가지 않는다).
 * 대화를 불러오면 맨 끝으로. 스크롤 상자·내용·빈 칸(spacer) 세 ref 를 붙이고, 내용이 넘치면 ``behind`` 가 참이다.
 */
export function useChatScroll(messages: unknown[], visible = true) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const pinned = useRef(false);
  const needEnd = useRef(true);
  const [behind, setBehind] = useState(false);
  const hasMessages = messages.length > 0;

  const lastQuestion = () => Array.from(contentRef.current?.querySelectorAll('[data-q]') ?? []).pop();

  const measure = useCallback(() => {
    const box = scrollRef.current;
    const content = contentRef.current;
    const spacer = spacerRef.current;
    if (!box || !content || !spacer) return;
    const bottom = content.getBoundingClientRect().bottom;
    const q = pinned.current ? lastQuestion() : undefined;
    // 질문을 위까지 올릴 수 있게 모자란 높이만 채운다 — 답이 자라면 그만큼 줄어든다.
    spacer.style.height = `${q ? Math.max(0, box.clientHeight - (bottom - q.getBoundingClientRect().top) - TOP_GAP) : 0}px`;
    setBehind(bottom > box.getBoundingClientRect().bottom + 8);
  }, []);

  const toEnd = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const box = scrollRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    const gap = content.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    box.scrollTo({ top: box.scrollTop + gap + TOP_GAP, behavior });
  }, []);

  useLayoutEffect(() => {
    if (!visible) {
      needEnd.current = true;
      pinned.current = false;
      return;
    }
    if (!hasMessages) return;
    if (pending.current) {
      pending.current = false;
      needEnd.current = false;
      pinned.current = true;
      measure();
      const box = scrollRef.current;
      const q = lastQuestion();
      if (box && q) {
        const offset = q.getBoundingClientRect().top - box.getBoundingClientRect().top;
        box.scrollTo({ top: box.scrollTop + offset - TOP_GAP, behavior: 'smooth' });
      }
      return;
    }
    if (needEnd.current) {
      needEnd.current = false;
      toEnd('auto');
    }
    measure();
  }, [messages, visible, hasMessages, measure, toEnd]);

  useEffect(() => {
    const box = scrollRef.current;
    const content = contentRef.current;
    if (!visible || !box || !content) return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, [visible, hasMessages, measure]);

  /** 질문을 보내기 직전에 부른다. */
  const pin = useCallback(() => { pending.current = true; }, []);
  /** 다른 대화로 옮길 때 — 다음에 채워지는 내용은 맨 끝부터 보인다. */
  const reset = useCallback(() => {
    pending.current = false;
    pinned.current = false;
    needEnd.current = true;
    setBehind(false);
  }, []);

  return { scrollRef, contentRef, spacerRef, behind, onScroll: measure, toEnd, pin, reset };
}
