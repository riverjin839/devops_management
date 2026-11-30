// 버전 탭 — 서비스 구성 요소(COMPONENT)의 노드별 버전. 값은 기존 수집 스냅샷에서 파생(노드에는 아무것도 하지 않는다).
// 버전 차이 경고(Kubernetes 버전 차이 정책·노드 간 혼재) 카드 → 구성 요소별 카드(모두 같으면 접힘). 정상은 중립색, 혼재·skew 만 상태색.
import { useState } from 'react';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InfoHint, LoadingState, StatusBadge } from '@/components/common';
import { formatDateTime, formatRelativeTime } from '@/lib/utils';
import type { ServiceComponentVersion, ServiceComponentVersions } from '@/types';

const TH = 'text-left px-3 py-2 text-xs font-medium text-muted-foreground border-b border-border';
const TD = 'px-3 py-2 border-b border-border align-top text-sm';

interface Props {
  data: ServiceComponentVersions | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  /** 「버전 수집」 — 서비스별 수집 경로(K8S API·정적 파드·NIC SSH)를 페이지가 정한다. */
  onCollect: () => void;
  collectLabel: string;
  collecting: boolean;
  canCollect: boolean;
  collectHint: string;
}

/** 서비스 헤더 옆 대표 버전 칩 — 버전이 여러 가지면 경고색. */
export function VersionChip({ data }: { data: ServiceComponentVersions | undefined }) {
  if (!data?.primary) return null;
  const warn = data.level !== 'ok';
  const text = data.distinct > 1 ? `${data.primary} · ${data.distinct}가지 버전` : data.primary;
  return (
    <span title={warn ? data.skew.map((s) => s.message).join('\n') : `대표 버전 ${data.primary}`}
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-mono ${warn
        ? 'border-status-warning text-status-warning' : 'border-border text-muted-foreground'}`}>
      {text}
    </span>
  );
}

function ComponentCard({ c }: { c: ServiceComponentVersion }) {
  const uniform = !c.mixed && c.missing === 0 && c.nodes.length > 1;
  const [open, setOpen] = useState(!uniform);
  const summary = c.versions.length === 0 ? '버전 없음' : c.versions.map((v) => `${v.version} ×${v.count}`).join(' · ');
  return (
    <MacCard title={c.label} bodyPadding="p-0"
      titleExtra={(
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <span className={`font-mono ${c.mixed ? 'text-status-warning' : ''}`}>{summary}</span>
          {c.missing > 0 && <span>· 값 없음 {c.missing}</span>}
          <InfoHint label={`${c.label} 출처`} text={`출처: ${c.source}. 수집은 값이 바뀐 때만 기록하므로 시각은 '마지막으로 바뀐 때'다.`} />
        </span>
      )}
      actions={uniform ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          aria-label={`${c.label} 노드 ${c.nodes.length}개 ${open ? '접기' : '펼치기'}`}>
          {open ? '접기' : `노드 ${c.nodes.length}개 보기`}
        </Button>
      ) : undefined}>
      {open ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead><tr><th className={TH}>노드</th><th className={TH}>버전</th><th className={TH}>출처</th><th className={TH}>기록 시각</th></tr></thead>
            <tbody>
              {c.nodes.slice(0, 500).map((n) => {
                const odd = c.mixed && n.version !== c.primary;
                return (
                  <tr key={n.node}>
                    <td className={`${TD} text-xs`}>{n.node}</td>
                    <td className={`${TD} font-mono text-xs break-all ${odd || !n.version ? 'text-status-warning' : 'text-foreground'}`}>
                      {n.version ?? '값 없음'}{n.detail ? <span className="ml-1 text-muted-foreground">({n.detail})</span> : null}
                    </td>
                    <td className={`${TD} text-xs text-muted-foreground`}>{n.source}</td>
                    <td className={`${TD} text-xs text-muted-foreground`} title={n.recordedAt ? formatDateTime(n.recordedAt) : undefined}>
                      {n.recordedAt ? formatRelativeTime(n.recordedAt) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-4 py-2 text-xs text-muted-foreground">노드 {c.nodes.length}개 모두 <span className="font-mono text-foreground">{c.primary}</span></p>
      )}
    </MacCard>
  );
}

export function ComponentVersionsView({ data, isLoading, error, onRetry, onCollect, collectLabel, collecting, canCollect, collectHint }: Props) {
  if (isLoading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState error={error} title="버전을 불러오지 못했습니다" onRetry={onRetry} />;
  const collectBtn = (
    <Button size="sm" variant="outline" disabled={!canCollect || collecting} onClick={onCollect}
      title={collectHint} aria-label={`버전 수집 — ${collectLabel}`}>
      {collecting ? '수집 중…' : `버전 수집 (${collectLabel})`}
    </Button>
  );
  if (!data || data.components.length === 0) {
    return (
      <MacCard title="구성 요소 버전" actions={collectBtn}>
        <EmptyState compact title="버전을 아직 수집하지 않았습니다" />
        {data?.errors.map((e) => <p key={e} className="text-xs text-status-warning">{e}</p>)}
      </MacCard>
    );
  }
  const worst = data.skew.some((s) => s.level === 'critical') ? 'critical' : 'warning';
  return (
    <div className="space-y-3">
      {data.skew.length > 0 && (
        <MacCard title="버전 차이"
          titleExtra={(
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">{data.skew.length}건
              <InfoHint label="버전 차이 기준" text={`Kubernetes 버전 차이 정책 — kubelet 은 API 서버보다 높을 수 없고 3 minor 까지 낮을 수 있다, controller-manager·scheduler 는 1 minor 까지, HA API 서버끼리는 1 minor 까지. 기준 API 서버: ${data.apiReference ?? '수집 안 됨'}. 노드 간 버전이 섞이면 함께 표시한다.`} />
            </span>
          )}
          actions={<StatusBadge variant={worst} label={worst === 'critical' ? '정책 위반' : '확인 필요'} />}>
          <ul className="space-y-1 text-sm">
            {data.skew.map((s) => (
              <li key={`${s.component}|${s.node ?? ''}|${s.message}`} className={s.level === 'critical' ? 'text-status-critical' : 'text-status-warning'}>
                {s.message}
              </li>
            ))}
          </ul>
        </MacCard>
      )}
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">구성 요소 {data.components.length}개{data.apiReference ? ` · 기준 API 서버 ${data.apiReference}` : ''}</span>
        <div className="ml-auto">{collectBtn}</div>
      </div>
      {data.errors.map((e) => <p key={e} className="text-xs text-status-warning">{e}</p>)}
      {data.components.map((c) => <ComponentCard key={c.key} c={c} />)}
    </div>
  );
}
