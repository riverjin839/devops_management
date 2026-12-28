import { useLlmProfileModels } from '@/hooks/useLlmSettings';
import { cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

// ── 라우팅 표의 용도별 모델 입력 ─────────────────────────────────────────
// 후보는 그 프로필의 /v1/models(LiteLLM 이면 model_list 별칭). 목록에 없는 이름도 직접 입력할 수 있다.

export function RouteModelInput({
  id, profile, profileDefault, value, onChange, label,
}: {
  id: string;
  profile: string;
  profileDefault: string;
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const { data } = useLlmProfileModels(profile, true);
  const models = data?.data ?? [];
  const missing = !value && !profileDefault;
  return (
    <div className="min-w-0">
      <input
        list={`${id}-models`}
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        placeholder={profileDefault ? `기본: ${profileDefault}` : '모델 선택'}
        aria-label={label}
        title={data?.error ? `모델 목록 조회 실패: ${data.error}` : profileDefault ? `${label} — 비우면 ${profileDefault}` : label}
        // 비워 두면 실제로 쓰는 값이라 일반 자리표시자보다 진하게 보인다
        className={cn(fieldClass, 'w-56 px-2 text-sm font-mono h-8 placeholder:text-muted-foreground placeholder:opacity-100', missing ? 'border-destructive' : 'border-border')}
      />
      <datalist id={`${id}-models`}>
        {models.map((m) => <option key={m} value={m}>{m}</option>)}
      </datalist>
      {missing && <p className="mt-0.5 text-xs text-status-critical">모델을 골라야 합니다</p>}
    </div>
  );
}
