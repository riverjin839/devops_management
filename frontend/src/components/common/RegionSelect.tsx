import { useClusterRegions } from '@/hooks/useZones';
import { NO_ZONE } from '@/lib/zones';

/** 클러스터 지역 고르기 — 목록은 설정 ▸ 운영레벨·지역. 목록에 없는 기존 값도 지우지 않고 보인다. */
export function RegionSelect({ id, value, onChange, onBlur, autoFocus, className }: {
  id?: string;
  value: string;
  onChange: (region: string) => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  className?: string;
}) {
  const { data: regions = [] } = useClusterRegions();
  const options = value && !regions.includes(value) ? [value, ...regions] : regions;
  return (
    <select id={id} aria-label={id ? undefined : '지역'} title="지역 추가는 설정 ▸ 운영레벨·지역" className={className}
      value={value} autoFocus={autoFocus} onBlur={onBlur} onChange={(e) => onChange(e.target.value)}>
      <option value="">{NO_ZONE}</option>
      {options.map((r) => <option key={r} value={r}>{r}</option>)}
    </select>
  );
}
