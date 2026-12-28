// CONTAINERD certs.d — hosts.toml 렌더(편집 폼 → 저장할 TOML)와 줄 단위 비교.
// 서버는 받은 TOML 을 다시 해석해 검사한다(registry_hosts.validate_files) — 여기는 미리보기·저장 본문을 만든다.
import type { RegistryHostEntry, RegistryHostForm } from '@/types';

/** TOML 값 — 문자열·불리언·숫자·배열(중첩 포함). 그 밖은 JSON 문자열(서버 extra 가 JSON 으로 준 값). */
export function tomlValue(v: unknown): string {
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return `[${v.map(tomlValue).join(', ')}]`;
  return JSON.stringify(String(v ?? ''));
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function hostLines(h: RegistryHostEntry): string[] {
  const head = `host.${JSON.stringify(h.url)}`;
  const out = [`[${head}]`];
  if (h.capabilities) out.push(`  capabilities = ${tomlValue(h.capabilities)}`);
  if (h.skipVerify != null) out.push(`  skip_verify = ${h.skipVerify}`);
  if (h.ca != null && h.ca !== '' && !(Array.isArray(h.ca) && h.ca.length === 0)) out.push(`  ca = ${tomlValue(h.ca)}`);
  if (h.client != null && !(Array.isArray(h.client) && h.client.length === 0)) out.push(`  client = ${tomlValue(h.client)}`);
  if (h.overridePath != null) out.push(`  override_path = ${h.overridePath}`);
  for (const e of h.extra) {
    // dict 값(예 다른 하위 표)은 서버 to_form 이 JSON 으로 넘긴다 — 인라인 표로 되돌리지 않고 그대로 둔다.
    const v = parseJson(e.value);
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) continue;
    out.push(`  ${e.key} = ${tomlValue(v)}`);
  }
  const headers = h.header.filter((x) => x.name.trim());
  if (headers.length) {
    out.push('', `  [${head}.header]`);
    for (const x of headers) out.push(`    ${JSON.stringify(x.name.trim())} = ${tomlValue(x.values.filter((s) => s !== ''))}`);
  }
  return out;
}

/** 폼 → hosts.toml 본문(끝 줄바꿈 포함). */
export function renderHostsToml(form: RegistryHostForm): string {
  const out: string[] = [];
  if (form.server && form.server.trim()) out.push(`server = ${JSON.stringify(form.server.trim())}`);
  for (const e of form.extra) {
    const v = parseJson(e.value);
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) continue;
    out.push(`${e.key} = ${tomlValue(v)}`);
  }
  for (const h of form.hosts) {
    if (out.length) out.push('');
    out.push(...hostLines(h));
  }
  return `${out.join('\n')}\n`;
}

/** 폼 입력 검사 — 서버와 같은 규칙(주소는 http(s)://, capabilities 는 pull·resolve·push). 문제 목록. */
export function formProblems(form: RegistryHostForm): string[] {
  const out: string[] = [];
  if (form.server && form.server.trim() && !/^https?:\/\//.test(form.server.trim())) out.push('server 는 http:// 또는 https:// 로 시작해야 합니다');
  const seen = new Set<string>();
  for (const h of form.hosts) {
    if (!/^https?:\/\/\S+$/.test(h.url)) out.push(`호스트 주소가 올바르지 않습니다: ${h.url || '(빈 값)'}`);
    if (seen.has(h.url)) out.push(`같은 호스트가 두 번 있습니다: ${h.url}`);
    seen.add(h.url);
  }
  return out;
}

export function emptyHost(url = 'https://'): RegistryHostEntry {
  return { url, capabilities: ['pull', 'resolve'], skipVerify: null, ca: null, client: null, overridePath: null, header: [], extra: [] };
}

export function emptyForm(): RegistryHostForm {
  return { server: null, hosts: [emptyHost()], extra: [], parseError: null };
}

export type DiffLine = { kind: 'same' | 'add' | 'del'; text: string };

/** 줄 단위 비교(LCS) — hosts.toml 은 수십 줄이라 O(n·m) 로 충분하다. */
export function lineDiff(a: string, b: string): DiffLine[] {
  const x = a.replace(/\n$/, '').split('\n');
  const y = b.replace(/\n$/, '').split('\n');
  const n = x.length;
  const m = y.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ kind: 'same', text: x[i] }); i += 1; j += 1; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ kind: 'del', text: x[i] }); i += 1; }
    else { out.push({ kind: 'add', text: y[j] }); j += 1; }
  }
  while (i < n) { out.push({ kind: 'del', text: x[i] }); i += 1; }
  while (j < m) { out.push({ kind: 'add', text: y[j] }); j += 1; }
  return out;
}
