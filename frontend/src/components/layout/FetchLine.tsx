import { useIsFetching, type Query } from '@tanstack/react-query';

/** 자동 갱신(refetchInterval)은 뺀다 — 넣으면 줄이 계속 깜빡인다. 첫 조회는 자동 갱신 화면이라도 보인다. */
const isUserVisible = (q: Query) =>
  q.state.data === undefined || !q.observers.some((o) => o.options.refetchInterval);

/** 상단바 아래 진행 줄 — 조회가 300ms 를 넘을 때만 보인다(D-335). */
export function FetchLine() {
  const on = useIsFetching({ predicate: isUserVisible }) > 0;
  return (
    <div aria-hidden data-on={on} className="fetch-line pointer-events-none absolute inset-x-0 -bottom-px h-0.5 overflow-hidden">
      <span className="absolute inset-y-0 left-0 w-2/5 bg-primary" />
    </div>
  );
}
