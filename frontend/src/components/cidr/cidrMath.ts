// ── Pure CIDR logic ───────────────────────────────────────────────────────────

export function ipToNum(ip: string): number {
  return ip.split('.').reduce((acc, octet) => (acc << 8) | parseInt(octet, 10), 0) >>> 0;
}

export function numToIp(n: number): string {
  return [
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
  ].join('.');
}

export function maskFromPrefix(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

export interface CidrInfo {
  network: string;
  broadcast: string;
  mask: string;
  wildcard: string;
  firstHost: string;
  lastHost: string;
  totalHosts: number;
  usableHosts: number;
  prefix: number;
  ipClass: string;
}

export function parseCidr(cidr: string): CidrInfo | null {
  const match = cidr.trim().match(/^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\/(\d{1,2})$/);
  if (!match) return null;

  const [, ipStr, prefixStr] = match;
  const prefix = parseInt(prefixStr, 10);
  if (prefix < 0 || prefix > 32) return null;

  const octets = ipStr.split('.').map(Number);
  if (octets.some((o) => o < 0 || o > 255)) return null;

  const ipNum = ipToNum(ipStr);
  const mask = maskFromPrefix(prefix);
  const networkNum = (ipNum & mask) >>> 0;
  const broadcastNum = (networkNum | (~mask >>> 0)) >>> 0;

  const totalHosts = Math.pow(2, 32 - prefix);
  const usableHosts = prefix >= 31 ? totalHosts : Math.max(totalHosts - 2, 0);
  const firstHost = prefix >= 31 ? networkNum : networkNum + 1;
  const lastHost = prefix >= 31 ? broadcastNum : broadcastNum - 1;

  // IP class
  const firstOctet = octets[0];
  let ipClass = 'A';
  if (firstOctet >= 128 && firstOctet <= 191) ipClass = 'B';
  else if (firstOctet >= 192 && firstOctet <= 223) ipClass = 'C';
  else if (firstOctet >= 224 && firstOctet <= 239) ipClass = 'D (멀티캐스트)';
  else if (firstOctet >= 240) ipClass = 'E (예약)';

  return {
    network: numToIp(networkNum),
    broadcast: numToIp(broadcastNum),
    mask: numToIp(mask),
    wildcard: numToIp(~mask >>> 0),
    firstHost: numToIp(firstHost),
    lastHost: numToIp(lastHost),
    totalHosts,
    usableHosts,
    prefix,
    ipClass,
  };
}

export const DIVIDE_MIN = 2;
export const DIVIDE_MAX = 256;

export type DivisionPlan =
  | { ok: true; requested: number; actual: number; newPrefix: number }
  | { ok: false; reason: string };

/**
 * N개 분할 계획. 서브넷은 2의 거듭제곱으로만 나뉘므로 실제 개수(actual)는 N 이상인 가장 작은 2^k 다.
 * 범위 오류(개수)와 prefix 초과(/32 넘음)는 서로 다른 문구로 알린다.
 */
export function planDivision(info: CidrInfo, count: number): DivisionPlan {
  if (!Number.isFinite(count)) {
    return { ok: false, reason: `분할 개수를 입력하세요 (${DIVIDE_MIN}~${DIVIDE_MAX})` };
  }
  if (count < DIVIDE_MIN || count > DIVIDE_MAX) {
    return { ok: false, reason: `분할 개수는 ${DIVIDE_MIN}~${DIVIDE_MAX} 사이여야 합니다 (입력: ${count})` };
  }
  const bits = Math.ceil(Math.log2(count));
  const newPrefix = info.prefix + bits;
  if (newPrefix > 32) {
    return {
      ok: false,
      reason: `${info.network}/${info.prefix} 블록을 ${count}개로 나누면 /${newPrefix}가 되어 /32를 넘습니다`,
    };
  }
  return { ok: true, requested: count, actual: Math.pow(2, bits), newPrefix };
}

export function divideSubnets(info: CidrInfo, newPrefix: number, actual: number): string[] {
  const base = ipToNum(info.network);
  const step = Math.pow(2, 32 - newPrefix);
  const result: string[] = [];
  for (let i = 0; i < actual; i++) {
    result.push(`${numToIp((base + i * step) >>> 0)}/${newPrefix}`);
  }
  return result;
}

export interface OverlapRange {
  start: string;
  end: string;
  size: number;
}

/**
 * 두 CIDR 의 실제 겹치는 IP 구간을 반환. 안 겹치면 null.
 * 가독성 개선용 — "어디까지 겹치는지" 를 사용자에게 명확히 보여주기 위함.
 */
export function computeOverlap(cidr1: string, cidr2: string): OverlapRange | null {
  const r1 = parseCidr(cidr1);
  const r2 = parseCidr(cidr2);
  if (!r1 || !r2) return null;
  const start1 = ipToNum(r1.network);
  const end1 = ipToNum(r1.broadcast);
  const start2 = ipToNum(r2.network);
  const end2 = ipToNum(r2.broadcast);
  if (start1 > end2 || start2 > end1) return null;
  const start = Math.max(start1, start2);
  const end = Math.min(end1, end2);
  return { start: numToIp(start), end: numToIp(end), size: end - start + 1 };
}

export function cidrsOverlap(cidr1: string, cidr2: string): boolean {
  return computeOverlap(cidr1, cidr2) !== null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export type IpScope = 'private' | 'loopback' | 'public';

export function ipScope(ip: string): IpScope {
  const [a, b] = ip.split('.').map(Number);
  if (a === 127) return 'loopback';
  if (a === 10) return 'private';
  if (a === 172 && b >= 16 && b <= 31) return 'private';
  if (a === 192 && b === 168) return 'private';
  return 'public';
}

export function maskBinary(mask: string): string[] {
  return mask.split('.').map((o) => parseInt(o, 10).toString(2).padStart(8, '0'));
}

export function formatHosts(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}
