/** 랜딩 패턴(DevOps 홈 `/`)의 유리판 뒤 빛 번짐 — 테마 `--chart-*` 만 쓴다. K8S MANAGER ▸ NIC 탭도 같은 배경을 깐다.
 *  Tailwind 는 소스의 글자 그대로를 찾으므로 한 문자열로 둔다. */
export const LANDING_GLOW_BG = 'bg-[radial-gradient(40%_55%_at_22%_40%,hsl(var(--chart-6)/0.35),transparent_70%),radial-gradient(40%_55%_at_78%_65%,hsl(var(--chart-4)/0.3),transparent_70%),radial-gradient(35%_50%_at_55%_20%,hsl(var(--chart-3)/0.22),transparent_70%)]';
