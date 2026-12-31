import type { BuildSettings, BuildSettingsInput } from '@/types';

/** 저장할 값 — 읽기 전용 필드를 뺀다. 설정은 통째로 저장하므로 표 하나만 고칠 때도 쓴다. */
export function toSettingsInput(s: BuildSettings): BuildSettingsInput {
  const input: Partial<BuildSettings> = { ...s };
  delete input.tokenSaved;
  delete input.tokenExpiresAt;
  delete input.configured;
  delete input.nexusPasswordSaved;
  // 준비 결과는 저장하는 값이 아니다 — 남기면 확인할 때마다 「바뀜」이 된다
  input.runners = s.runners.map((r) => ({ ...r, ready: null }));
  return input as BuildSettingsInput;
}
