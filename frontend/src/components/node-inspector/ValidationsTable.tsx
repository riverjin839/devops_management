// 검사 결과 표 — CM Inspect Hosts 처럼 「상태 | 결과」 2열(D3~D6). 통과 행도 결과 문장으로 남고, 검사 ID 는 문장 hover.
// 경고·실패 행: 배경 강조 + 해당 노드 + 인라인 조치 명령 1줄 + 「자세히 보기」(기준·노드별 근거·전체 조치·명령 복사).
// 결과 문장은 서버가 만든다(보고서와 같은 문장) — 여기서 문구를 조립하지 않는다.
import { cn, formatNumber } from '@/lib/utils';
import { SHEET_TH } from '@/components/ui/sheet';
import { useState } from 'react';
import { ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { EmptyState } from '@/components/common';
import type { InspectFinding } from '@/types';
import { ValidationStatusIcon } from './ValidationStatusIcon';

const PROBLEM = new Set(['fail', 'warn', 'error']);

const ROW_BG: Record<string, string> = {
  fail: 'bg-status-critical/5',
  warn: 'bg-status-warning/5',
  error: 'bg-status-info/5',
};

const TONE_TEXT: Record<string, string> = {
  bad: 'text-status-critical', warn: 'text-status-warning', err: 'text-status-info', ok: 'text-muted-foreground',
};

function copy(text: string) {
  void navigator.clipboard?.writeText(text).catch(() => { /* 보안 컨텍스트 밖 — 무시 */ });
}

function CommandLine({ cmd }: { cmd: string }) {
  return (
    <span className="flex items-center gap-1 min-w-0">
      <code className="min-w-0 truncate rounded-xl bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground" title={cmd}>{cmd}</code>
      <button type="button" onClick={() => copy(cmd)} title="명령 복사" aria-label="명령 복사"
        className="shrink-0 rounded-xl p-1 text-muted-foreground hover:bg-secondary hover:text-foreground">
        <Copy className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
}

function Detail({ f }: { f: InspectFinding }) {
  const rem = f.remediation ?? {};
  return (
    <div className="mt-2 space-y-2 text-xs">
      {f.rule && (
        <p><span className="text-muted-foreground">기준</span> <span className="font-mono text-foreground">{f.rule}</span>
          <span className="text-muted-foreground"> · 판정 {formatNumber(f.evaluated)}대</span></p>
      )}
      {f.evidence.length > 0 && (
        <table className="w-full max-w-2xl text-left">
          <thead>
            <tr><th className={cn(SHEET_TH, 'pl-0 pr-3')}>노드</th><th className={cn(SHEET_TH, 'pl-0 pr-3')}>값</th><th className={cn(SHEET_TH, 'px-0')}>판정</th></tr>
          </thead>
          <tbody>
            {f.evidence.map((e, i) => (
              <tr key={`${e.node}-${i}`} className="border-t border-border/60">
                <td className="py-0.5 pr-3 font-mono">{e.node}</td>
                <td className="py-0.5 pr-3 font-mono break-all">{e.value}</td>
                <td className={`py-0.5 ${TONE_TEXT[e.tone] ?? ''}`}>{e.verdict}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(rem.commands?.length || rem.persist?.length) ? (
        <div className="space-y-1">
          {(rem.commands ?? []).map((c) => (
            <div key={`c-${c}`} className="flex items-center gap-2"><span className="w-10 shrink-0 text-muted-foreground">조치</span><CommandLine cmd={c} /></div>
          ))}
          {(rem.persist ?? []).map((c) => (
            <div key={`p-${c}`} className="flex items-center gap-2"><span className="w-10 shrink-0 text-muted-foreground">영구</span><CommandLine cmd={c} /></div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Row({ f }: { f: InspectFinding }) {
  const [open, setOpen] = useState(false);
  const problem = f.status === 'warn' || f.status === 'fail';
  const inline = problem ? (f.remediation?.inline || f.remediation?.commands?.[0]) : undefined;
  const nodes = f.status === 'error' ? f.errorNodes : f.nodes;
  const fresh = f.newNodes ?? [];
  const expandable = PROBLEM.has(f.status) || f.evidence.length > 0;
  return (
    <tr className={`border-t border-border align-top ${ROW_BG[f.status] ?? ''}`}>
      <td className="py-2 pl-3 pr-2"><ValidationStatusIcon status={f.status} /></td>
      <td className="py-2 pr-3">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm text-foreground" title={`${f.checkId} — ${f.title}`}>{f.message}</span>
          {fresh.length > 0 && fresh[0] !== '*' && (
            <span className="rounded border border-status-warning/40 px-1.5 text-xs text-status-warning" title={`직전 실행에 없던 노드: ${fresh.join(', ')}`}>
              새로 {fresh.length}
            </span>
          )}
          {fresh[0] === '*' && <span className="rounded border border-status-warning/40 px-1.5 text-xs text-status-warning">새로</span>}
        </div>
        {PROBLEM.has(f.status) && nodes.length > 0 && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            해당 노드: <span className="font-mono text-foreground">{nodes.join(', ')}</span>
          </p>
        )}
        {inline && <div className="mt-1 max-w-xl"><CommandLine cmd={inline} /></div>}
        {expandable && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
            className="mt-1 inline-flex items-center gap-0.5 text-xs text-primary hover:underline">
            {open ? <ChevronDown className="h-3 w-3" aria-hidden /> : <ChevronRight className="h-3 w-3" aria-hidden />}
            자세히 보기
          </button>
        )}
        {open && <Detail f={f} />}
      </td>
    </tr>
  );
}

/** 「문제만 보기」 토글은 화면이 탭 줄에 둔다(URL `?filter=problem`). */
export function ValidationsTable({ findings, problemsOnly }: { findings: InspectFinding[]; problemsOnly: boolean }) {
  const rows = problemsOnly ? findings.filter((f) => PROBLEM.has(f.status)) : findings;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-card">
            <tr><th className={cn(SHEET_TH, 'w-14 pl-3 pr-2')}>상태</th><th className={cn(SHEET_TH, 'pl-0 pr-3')}>결과</th></tr>
          </thead>
          <tbody>
            {rows.map((f) => <Row key={f.checkId} f={f} />)}
          </tbody>
        </table>
        {rows.length === 0 && <EmptyState compact title={problemsOnly ? '문제 없음' : '검사 결과 없음'} />}
      </div>
    </div>
  );
}
