import type { BulkExecResultItem } from '@/services/api';

/** 필터가 있으면 필터에 매칭되는 라인만 join (대소문자 무시). 빈 필터면 원본 그대로.
 *  요약 테이블 / CSV 내보내기에서 공통으로 쓰는 유틸. */
export function filteredText(text: string, filter: string): string {
  if (!filter.trim()) return text;
  const q = filter.toLowerCase();
  return text
    .split('\n')
    .filter((l) => l.toLowerCase().includes(q))
    .join('\n');
}

/** CSV 셀 이스케이프 */
function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** 결과 → CSV 변환.
 *  열: host, status, exit_code, duration_ms, error, stdout_lines, stderr_lines,
 *       stdout (필터 적용 시 매칭 라인만), stderr.
 */
export function resultsToCsv(
  results: BulkExecResultItem[],
  filter: string,
  command: string,
): string {
  const cols = [
    'cluster', 'node', 'host', 'status', 'exit_code', 'duration_ms',
    'error', 'stdout_lines', 'stderr_lines', 'stdout', 'stderr',
  ];
  const lines: string[] = [];
  lines.push(`# command: ${command || '—'}`);
  if (filter.trim()) lines.push(`# filter: ${filter}`);
  lines.push(`# exported_at: ${new Date().toISOString()}`);
  lines.push(cols.join(','));
  for (const r of results) {
    const stdout = filteredText(r.stdout, filter);
    const stderr = filteredText(r.stderr, filter);
    lines.push([
      r.clusterName ?? '',
      r.name ?? '',
      r.host,
      r.status,
      r.exitCode ?? '',
      r.durationMs,
      r.error ?? '',
      stdout.split('\n').filter(Boolean).length,
      stderr.split('\n').filter(Boolean).length,
      stdout,
      stderr,
    ].map(csvCell).join(','));
  }
  return lines.join('\n') + '\n';
}

/** 결과 → 텍스트 (host 마다 섹션). admin 한눈에 보기 좋음. */
export function resultsToTxt(
  results: BulkExecResultItem[],
  filter: string,
  command: string,
): string {
  const lines: string[] = [];
  lines.push(`# command : ${command || '—'}`);
  if (filter.trim()) lines.push(`# filter  : ${filter}`);
  lines.push(`# exported: ${new Date().toISOString()}`);
  lines.push(`# total   : ${results.length} (ok=${results.filter((r) => r.status === 'ok').length})`);
  lines.push('');
  for (const r of results) {
    const label = r.name ? `${r.name}${r.clusterName ? `@${r.clusterName}` : ''} (${r.host})` : r.host;
    lines.push(`========== ${label}  [${r.status}]  exit=${r.exitCode ?? '—'}  ${r.durationMs}ms ==========`);
    if (r.error) lines.push(`!! error: ${r.error}`);
    const stdout = filteredText(r.stdout, filter);
    if (stdout.trim()) {
      lines.push('--- stdout ---');
      lines.push(stdout);
    }
    const stderr = filteredText(r.stderr, filter);
    if (stderr.trim()) {
      lines.push('--- stderr ---');
      lines.push(stderr);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function downloadBlob(text: string, filename: string, mime: string, withBom: boolean = true) {
  // BOM 은 CSV/TXT 를 엑셀에서 열 때 UTF-8 로 정확히 인식시키는 용도 — 스크립트/설정
  // 파일(예: bash 셔뱅 #!/bin/bash)에 붙이면 실행이 깨지므로 그런 용도는 withBom=false.
  const blob = new Blob(withBom ? ['﻿', text] : [text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** 경로 문자열의 마지막 세그먼트 — scpRemotePath 를 로컬 저장 파일명 제안에 재사용 */
export function basenameOf(path: string, fallback: string): string {
  const name = path.split('/').filter(Boolean).pop();
  return name || fallback;
}

export function copyToClipboard(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
}

export const exportTs = () => new Date().toISOString().slice(0, 19).replace(/[:]/g, '-');
