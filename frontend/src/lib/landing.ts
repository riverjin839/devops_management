/** 랜딩 패턴(DevOps 홈 `/`)의 유리판 뒤 빛 번짐 — 테마 `--chart-*` 만 쓴다.
 *  Tailwind 는 소스의 글자 그대로를 찾으므로 한 문자열로 둔다. */
export const LANDING_GLOW_BG = 'bg-[radial-gradient(40%_55%_at_22%_40%,hsl(var(--chart-6)/0.35),transparent_70%),radial-gradient(40%_55%_at_78%_65%,hsl(var(--chart-4)/0.3),transparent_70%),radial-gradient(35%_50%_at_55%_20%,hsl(var(--chart-3)/0.22),transparent_70%)]';

/** K8S MANAGER ▸ NIC 탭 빛 번짐 — 랜딩과 같은 결에서 바이올렛(`--chart-4`)을 뺀 파랑(`--chart-1`)·청록(`--chart-6`) 두 겹(2026-12-19 캔버스). */
export const NIC_GLOW_BG = 'bg-[radial-gradient(40%_60%_at_78%_45%,hsl(var(--chart-1)/0.22),transparent_70%),radial-gradient(35%_55%_at_55%_90%,hsl(var(--chart-6)/0.26),transparent_70%)]';

/** 홈 카드(서비스·링크)의 유리판 면 — 크기·모서리·배치는 카드마다 따로 준다. */
export const LANDING_CARD = 'border border-card/80 bg-card/90 dark:bg-card/50 backdrop-blur-lg backdrop-saturate-150 shadow-[inset_0_1px_0_hsl(var(--card)/0.9),inset_0_-4px_0_hsl(var(--foreground)/0.03),0_7px_14px_-7px_hsl(var(--foreground)/0.14)] mi-neon hover:bg-card dark:hover:bg-card/75 focus-visible:outline-none';
