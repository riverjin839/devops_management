import { useProjects } from '@/hooks/useProjects';

/** 업무의 프로젝트 고르기 — WBS 가 이 값으로 묶는다. 프로젝트가 없으면 그리지 않는다. */
export function ProjectSelect({ id, value, onChange, labelClassName, selectClassName }: {
  id: string;
  value: string;
  onChange: (projectId: string) => void;
  labelClassName: string;
  selectClassName: string;
}) {
  const { data } = useProjects();
  const projects = data?.data ?? [];
  // 끝난 프로젝트는 새로 고를 수 없고, 이미 연결된 것만 남긴다.
  const options = projects.filter((p) => p.status !== 'completed' || p.id === value);
  if (options.length === 0 && !value) return null;
  return (
    <div>
      <label htmlFor={id} className={labelClassName}>프로젝트</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={selectClassName}>
        <option value="">선택 안 함</option>
        {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        {value && !options.some((p) => p.id === value) && <option value={value}>현재 프로젝트</option>}
      </select>
    </div>
  );
}
