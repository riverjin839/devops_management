import { useId, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Database, Square } from 'lucide-react';
import { SearchableSelect, EmptyState, ErrorState } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { agentLabel } from './api';
import type { AgentsState } from './types';
import { LABEL, RUN_BTN } from './constants';

/** 좌측 제어 카드 — 본문은 스크롤, 실행 바는 하단 고정(스크롤과 무관하게 항상 보인다). */
export function ControlCard({ titleExtra, runBar, children }: { titleExtra?: React.ReactNode; runBar: React.ReactNode; children: React.ReactNode }) {
  return (
    <MacCard title="제어" titleExtra={titleExtra} rootClassName="min-w-0 flex flex-col lg:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
      <div className="border-t border-border p-3 space-y-2">{runBar}</div>
    </MacCard>
  );
}

/** 우측 열 — 결과. */
export function RightColumn({ children }: { children: React.ReactNode }) {
  return <div className="min-w-0 min-h-0 flex flex-col">{children}</div>;
}

/** 실행 전 결과 자리 — 같은 위치에 플레이스홀더로 존재해 결과가 나와도 레이아웃이 흔들리지 않는다. */
export function ResultPlaceholder({ icon, title, description }: { icon: typeof Database; title: string; description: string }) {
  return (
    <div className="min-w-0 flex-1 flex items-center justify-center min-h-[120px] rounded-md border border-border">
      <EmptyState compact icon={icon} title={title} description={description} />
    </div>
  );
}

/** 실행 바 위 오류 한 곳(§12.6.1-4) — 같은 내용은 실행 로그에도 error 줄로 남는다. */
export function RunAlert({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <div role="alert" className="px-3 py-2 text-sm rounded-md bg-status-critical/10 text-status-critical border border-status-critical/30 flex items-start gap-2 break-all">
      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" aria-hidden />
      <span>{message}</span>
    </div>
  );
}

export function StopButton({ onClick, label = '중지' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className={`${RUN_BTN} bg-secondary hover:bg-secondary/80 text-foreground border border-border`}>
      <Square className="w-4 h-4 fill-current" aria-hidden />
      {label}
    </button>
  );
}

/** 접히는 "대상 에이전트" 섹션 — 자주 안 바꾸는 값이라 접어 두고 요약 한 줄만 보인다. */
export function AgentSection({ podName, setPodName, agentsState, disabled }: {
  podName: string;
  setPodName: (v: string) => void;
  agentsState: AgentsState;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sid = useId();
  const a = agentsState.agents.find((x) => x.podName === podName);
  const summary = podName ? (a?.nodeName ?? podName) : '에이전트 미선택';
  return (
    <section className="border-b border-border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={`${sid}-body`}
        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-left hover:bg-secondary/50"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" aria-hidden /> : <ChevronRight className="w-3.5 h-3.5" aria-hidden />}
        대상 에이전트
        <span className="ml-auto text-xs font-mono font-normal text-muted-foreground truncate" title={a ? agentLabel(a) : undefined}>
          {summary}
        </span>
      </button>
      {open && (
        <div id={`${sid}-body`} className="px-4 pb-4">
          <label htmlFor={`${sid}-pod`} className={LABEL}>에이전트 파드</label>
          <SearchableSelect
            id={`${sid}-pod`}
            value={podName}
            onChange={setPodName}
            options={agentsState.agents}
            getKey={(x) => x.podName}
            getLabel={agentLabel}
            placeholder="에이전트 파드 검색 (호스트 번호 등)"
            emptyText={agentsState.error ? '목록을 불러오지 못했습니다' : '에이전트 파드가 없습니다'}
            clearable={false}
            disabled={disabled}
            menuPortal
            className="w-full"
          />
          <p className="mt-1 text-xs text-muted-foreground">선택한 노드의 cilium-agent 파드에서 명령·스트림이 실행됩니다.</p>
        </div>
      )}
      {agentsState.error != null && (
        <div className="px-4 pb-3">
          <AgentsError state={agentsState} />
        </div>
      )}
    </section>
  );
}

/** 에이전트 선택 아래 실패 사유 — select 는 비워 두고 "agent 없음"으로 오인하지 않게 한다(D-173). */
function AgentsError({ state }: { state: AgentsState }) {
  if (!state.error) return null;
  return (
    <ErrorState compact error={state.error} title="에이전트 파드 목록을 불러오지 못했습니다" onRetry={state.retry} />
  );
}
