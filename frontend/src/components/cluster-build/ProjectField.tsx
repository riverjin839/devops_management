// 설정에 GitLab 그룹이 있을 때만 보이는 프로젝트 고르기. 빈 값은 설정의 프로젝트.
import { useBuildProjects, useBuildSettings } from '@/hooks/useClusterBuild';
import { formatApiError } from '@/lib/utils';
import { Field, INPUT } from './Field';

export function ProjectField({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (v: string) => void }) {
  const settings = useBuildSettings().data;
  const q = useBuildProjects(!!settings?.group);
  if (!settings?.group) return null;
  const options = [...new Set([...(value ? [value] : []), ...(q.data ?? [])])];
  return (
    <Field label="프로젝트" hint="이 클러스터 구성을 담는 GitLab 프로젝트">
      <select className={INPUT} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">{settings.project ? `기본 · ${settings.project}` : '고르기'}</option>{options.map((p) => <option key={p}>{p}</option>)}
      </select>
      {q.isError && <p className="text-sm text-status-critical">{formatApiError(q.error)}</p>}
    </Field>
  );
}
