import { useEffect, useRef } from 'react';
import { Search } from 'lucide-react';
import { EmptyState, LoadingState, useToast } from '@/components/common';
import { CopyButton } from '@/components/cidr/CopyButton';
import { LevelSr } from '@/components/manager/badges';
import { BTN, BTN_PRIMARY, LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { useK8sInvestigate, usePartialErrorsToast } from '@/hooks/useK8sAudit';
import { cn, formatApiError } from '@/lib/utils';
import type { K8sInvestigateFinding, K8sInvestigateSource } from '@/types';
import { shortTime } from './shared';

const FINDING_LEVEL = { crit: 'critical', warn: 'warning', info: null } as const;
const SEVERITY = { critical: '위험', warning: '주의', info: '참고' } as const;
const SOURCE_LABEL: Record<K8sInvestigateSource, string> = {
  relations: '파드', events: '이벤트', logs: '로그', changes: '변경', path: '경로',
};

/** 상세 서랍 「조사」 — 파드·이벤트·로그·변경·경로를 읽어 발견을 만들고 분석기가 결론·제안을 쓴다(조회 전용, 조치 없음). */
export function InvestigateView({ clusterId, kind, namespace, name, onOpenSource }: {
  clusterId: string; kind: string; namespace: string; name: string;
  onOpenSource: (source: K8sInvestigateSource) => void;
}) {
  const run = useK8sInvestigate(clusterId, kind, namespace, name);
  const data = run.data;
  usePartialErrorsToast(data?.errors);
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  useEffect(() => {
    if (run.error) toastRef.current.error('조사하지 못했습니다', formatApiError(run.error));
  }, [run.error]);

  const button = (
    <button type="button" className={data ? BTN : BTN_PRIMARY} disabled={run.isPending} onClick={() => run.mutate()}
      title="파드 상태·Warning 이벤트·로그·최근 변경·Service 경로를 읽어 원인을 추정합니다. 클러스터는 바꾸지 않습니다.">
      <Search className="h-3.5 w-3.5" aria-hidden /> {data ? '다시 조사' : '조사'}
    </button>
  );
  if (run.isPending) return <LoadingState compact />;
  if (!data) {
    return (
      <div className="space-y-3">
        {button}
        <EmptyState compact title="아직 조사하지 않았습니다" />
      </div>
    );
  }

  const sev = data.severity && data.severity !== 'info' ? data.severity : null;
  return (
    <div className="max-h-[80vh] space-y-4 overflow-auto">
      <div className="flex items-center gap-2 text-sm">
        {button}
        <span className="ml-auto text-xs text-muted-foreground" title={data.analyzedBy ? `분석기 ${data.analyzedBy}` : undefined}>
          {shortTime(data.investigatedAt)}
        </span>
      </div>

      <section aria-label="결론" className="space-y-1">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-semibold text-foreground">결론</span>
          {data.severity && (
            <span className={cn('text-xs', sev ? LEVEL_TEXT[sev] : 'text-muted-foreground')}
              title={data.confidence != null ? `신뢰도 ${Math.round(data.confidence * 100)}%` : undefined}>
              {SEVERITY[data.severity]}
            </span>
          )}
          {data.degraded && (
            <span className="text-xs text-muted-foreground" title={data.degradedReason ?? undefined}>대체 결과</span>
          )}
        </div>
        <p className="whitespace-pre-wrap text-sm">{data.conclusion || '분석기 결론 없음 — 아래 발견을 근거로 판단하세요.'}</p>
      </section>

      {data.findings.length ? (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={SHEET_TH}>발견</th>
              <th className={SHEET_TH}>근거</th>
              <th className={SHEET_TH}>출처</th>
            </tr>
          </thead>
          <tbody>
            {data.findings.map((f, i) => <FindingRow key={i} f={f} onOpenSource={onOpenSource} />)}
          </tbody>
        </table>
      ) : (
        <EmptyState compact title="이상 근거 없음" />
      )}

      {data.actions.length > 0 && (
        <section aria-label="제안" className="space-y-1">
          <span className="text-sm font-semibold text-foreground" title="분석기가 쓴 제안입니다. 실행하지 않으니 확인 후 직접 쓰세요.">제안</span>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {data.actions.map((a, i) => (
              <li key={i}>
                <span className="inline-flex items-start gap-1">
                  <span className="whitespace-pre-wrap">{a}</span>
                  <CopyButton value={a} />
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function FindingRow({ f, onOpenSource }: { f: K8sInvestigateFinding; onOpenSource: (s: K8sInvestigateSource) => void }) {
  const lv = FINDING_LEVEL[f.level];
  return (
    <tr>
      <td className={cn(SHEET_TD, 'whitespace-nowrap', lv && LEVEL_TEXT[lv])}>{f.title}{lv && <LevelSr level={lv} />}</td>
      <td className={cn(SHEET_TD, 'break-all font-mono text-xs')}>{f.evidence}</td>
      <td className={cn(SHEET_TD, 'whitespace-nowrap')}>
        <button type="button" className="text-primary hover:underline" onClick={() => onOpenSource(f.source)}>
          {SOURCE_LABEL[f.source]}
        </button>
      </td>
    </tr>
  );
}
