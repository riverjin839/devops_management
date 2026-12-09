// 설정 버전의 보이는 이름 — 저장 시각 YYYYMMDD-HH:MM(백엔드 `services/service_config/version_label.py`).
// 내부 키(API 경로·비교·적용 요청)는 순번 versionNo 그대로 쓰고, 화면에는 이 이름만 보인다. 이름이 없는(마이그레이션 전) 행은 V{n}.

/** 순번·이름 → 보이는 이름. 둘 다 없으면 fallback. */
export function versionName(versionNo: number | null | undefined, label?: string | null, fallback = '—'): string {
  if (label) return label;
  return versionNo ? `V${versionNo}` : fallback;
}

/** 버전 객체(versionNo + versionLabel) → 보이는 이름. */
export function nameOf(v: { versionNo: number; versionLabel?: string | null } | null | undefined, fallback = '—'): string {
  return v ? versionName(v.versionNo, v.versionLabel, fallback) : fallback;
}

/** URL `?version=` 값(날짜 이름 또는 옛 숫자) → 순번. 목록에서 못 찾으면 undefined. */
export function resolveVersionParam(
  param: string | null | undefined, versions: { versionNo: number; versionLabel?: string | null }[] | undefined,
): number | undefined {
  if (!param) return undefined;
  const byLabel = versions?.find((v) => v.versionLabel === param);
  if (byLabel) return byLabel.versionNo;
  return /^\d+$/.test(param) ? Number(param) : undefined;
}
