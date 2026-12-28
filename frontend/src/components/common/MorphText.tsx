import { useLayoutEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

const TIMING: KeyframeAnimationOptions = { duration: 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'both' };

const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const unitOf = (s: string) => s.replace(/[\d.,]/g, '');
const numberOf = (s: string) => parseFloat(s.replace(/,/g, ''));
/** 일의 자리 바로 뒤 위치 — 소수 자릿수나 정수부 길이가 달라도 같은 자리끼리 맞춘다. */
const pointOf = (s: string) => s.match(/^[^\d]*[\d,]*/)![0].length;

const onScreen = (el: Element) => {
  const { top, bottom } = el.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
};

interface Job { el: Element; play: () => void; skip: () => void }
let jobs: Job[] = [];

/**
 * 한 번에 갱신된 칸을 모아 그리기 전에 처리한다 — 위치를 모두 읽은 뒤 움직인다.
 * 칸마다 읽고 움직이면 레이아웃을 칸 수만큼 다시 계산해 노드 100대에서 화면이 멈춘다.
 */
function enqueue(job: Job) {
  if (!jobs.length) {
    queueMicrotask(() => {
      const batch = jobs;
      jobs = [];
      const visible = batch.map((j) => onScreen(j.el));
      batch.forEach((j, i) => (visible[i] ? j.play() : j.skip()));
    });
  }
  jobs.push(job);
}

/**
 * 주기적으로 갱신되는 수치 글자(`73.4%`·`342 MiB/s`)에서 바뀐 자리만 밀려 바뀐다 — 오르면 위로, 내리면 아래로(D-328).
 * 단위가 바뀌거나(MiB → GiB) 값이 없던 자리(`—`), 화면 밖, 동작 줄이기에서는 바로 바뀐다. 멈춰 있을 때는 평범한 글자다.
 */
export function MorphText({ text }: { text: string }) {
  const reduced = usePrefersReducedMotion();
  const [{ from, to }, setPair] = useState({ from: text, to: text });
  const root = useRef<HTMLSpanElement>(null);
  const morph = !reduced && from !== to && unitOf(from) === unitOf(to);
  // 움직이는 도중 온 값은 바로 보인다 — 실행 진행처럼 몰아서 바뀔 때 다시 굴리면 계속 흐려 읽을 수 없다.
  if (to !== text) setPair({ from: morph ? text : to, to: text });

  useLayoutEffect(() => {
    const el = root.current;
    if (!morph || !el) return;
    let live = true;
    let animations: Animation[] = [];
    const settle = () => { if (live) setPair({ from: to, to }); };
    const play = () => {
      if (!live) return;
      const shift = numberOf(to) >= numberOf(from) ? 100 : -100;
      const rest = { transform: 'none', opacity: 1 };
      animations = [...el.querySelectorAll('[data-digit]')].map((d) => (d.getAttribute('data-digit') === 'in'
        ? d.animate([{ transform: `translateY(${shift}%)`, opacity: 0 }, rest], TIMING)
        : d.animate([rest, { transform: `translateY(${-shift}%)`, opacity: 0 }], TIMING)));
      // 도중에 값이 또 바뀌면 cancel 이 finished 를 거절한다 — 새 값은 이미 보이므로 할 일이 없다.
      void Promise.all(animations.map((a) => a.finished)).then(settle, () => undefined);
    };
    enqueue({ el, play, skip: settle });
    return () => {
      live = false;
      animations.forEach((a) => a.cancel());
    };
  }, [morph, from, to]);

  if (!morph) return <span>{to}</span>;
  const offset = pointOf(from) - pointOf(to);
  return (
    <span ref={root}>
      <span className="sr-only">{to}</span>
      <span aria-hidden="true" className="whitespace-pre">
        {[...to].map((c, i) => {
          const old = from[i + offset];
          if (c === old || !isDigit(c)) return <span key={i}>{c}</span>;
          return (
            <span key={i} className="relative inline-block overflow-hidden align-bottom">
              <span data-digit="in" className="inline-block">{c}</span>
              {isDigit(old) && <span data-digit="out" className="absolute inset-0">{old}</span>}
            </span>
          );
        })}
      </span>
    </span>
  );
}
