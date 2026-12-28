import { useMemo, useRef, useState } from 'react';
import { useClusters } from '@/hooks/useCluster';
import { useClusterRegions } from '@/hooks/useZones';
import { groupByZone, NO_ZONE } from '@/lib/zones';
import { useModalLayer } from './modalStack';

const NEW_REGION = '\u0000new';

/** 클러스터 지역 고르기 — 설정 목록(운영레벨·지역) 순서, 그 뒤에 다른 클러스터가 쓰는 지역, 맨 아래 「+ 새 지역」은 직접 입력.
 *  직접 입력은 Enter·포커스 이동에 확정하고 Esc 로 취소한다. */
export function RegionSelect({ id, value, onChange, onBlur, autoFocus, disabled, className }: {
  id?: string;
  value: string;
  onChange: (region: string) => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const { data: regions } = useClusterRegions();
  const { data: clusters } = useClusters();
  // null = 목록에서 고르는 중
  const [draft, setDraft] = useState<string | null>(null);
  // 입력 중 Esc 는 입력만 취소한다 — 아래 등록·수정 창이 함께 닫히지 않게 층을 하나 차지한다.
  useModalLayer(draft !== null);
  // 키보드로 입력을 끝냈을 때만 목록으로 포커스를 돌려준다 — 다른 곳을 눌러 끝냈으면 뺏지 않는다.
  const refocus = useRef(false);

  const options = useMemo(() => {
    const listed = regions ?? [];
    const used = groupByZone(clusters ?? [], listed).map(([z]) => z).filter((z) => z !== NO_ZONE);
    return [...new Set([...listed, ...used, ...(value ? [value] : [])])];
  }, [regions, clusters, value]);

  const label = id ? undefined : '지역';

  const commit = (text: string) => {
    const name = text.trim();
    setDraft(null);
    // 대소문자만 다른 이름은 있던 지역으로 — 같은 지역이 둘로 갈라지지 않게.
    const next = options.find((r) => r.toLowerCase() === name.toLowerCase()) ?? name;
    if (next && next !== value) onChange(next);
  };

  if (draft !== null) {
    return (
      <input id={id} aria-label={label} className={className} value={draft} autoFocus maxLength={100} disabled={disabled}
        placeholder="새 지역" title="Enter 확정 · Esc 취소"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { refocus.current = false; commit(draft); onBlur?.(); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
          e.preventDefault(); // 폼 제출로 번지지 않게
          refocus.current = true;
          if (e.key === 'Enter') commit(draft);
          else setDraft(null);
        }} />
    );
  }

  return (
    <select id={id} aria-label={label} title="지역 순서는 설정 ▸ 운영레벨·지역" className={className} disabled={disabled}
      value={value} autoFocus={autoFocus || refocus.current} onBlur={onBlur}
      onChange={(e) => (e.target.value === NEW_REGION ? setDraft('') : onChange(e.target.value))}>
      <option value="">{NO_ZONE}</option>
      {options.map((r) => <option key={r} value={r}>{r}</option>)}
      <option value={NEW_REGION}>+ 새 지역</option>
    </select>
  );
}
