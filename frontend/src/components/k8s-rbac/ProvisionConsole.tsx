/**
 * 권한 발급 실행 결과 패널 — 진행 단계 + 발급 결과(kubeconfig).
 * 실행 로그 화면은 두지 않고 오류는 토스트로 띄운다(CLAUDE.md riverjin839 custom 요청).
 */
import { useEffect } from 'react';
import { Check, Loader2, ShieldCheck, ShieldX, Square, Trash2, X } from 'lucide-react';
import { EmptyState, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { useCanOperate } from '@/hooks/useCanOperate';
import { PROVISION_STEPS, type ProvisionStream } from '@/hooks/useK8sRbac';

interface ProvisionConsoleProps {
  clusterId: string;
  stream: ProvisionStream;
  /** 발급 결과의 ServiceAccount 를 권한 점검 탭에서 바로 확인 */
  onReview: (namespace: string, serviceAccount: string) => void;
  /** 발급 결과의 ServiceAccount 를 ServiceAccount 탭에서 열어 회수 */
  onRevoke: (namespace: string, serviceAccount: string) => void;
}

const STEP_STATUS_TEXT: Record<string, string> = { done: '완료', running: '진행 중', pending: '대기', error: '실패' };

function StepChips({ steps, running }: { steps: ProvisionStream['steps']; running: boolean }) {
  // 라이브 영역은 "지금 진행 중인 단계" 한 줄만 낭독한다 — 칩 전체를 live 로 두면 단계가 바뀔 때마다 전부 다시 읽힌다.
  const current = PROVISION_STEPS.find(({ key }) => steps[key] === 'running');
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="발급 진행 단계">
      <span role="status" className="sr-only">
        {current ? `${current.label} 단계 진행 중` : ''}
      </span>
      {PROVISION_STEPS.map(({ key, label }) => {
        const status = steps[key] ?? 'pending';
        const cls =
          status === 'done'
            ? 'bg-secondary border-border text-foreground font-medium'
            : status === 'running'
              ? 'bg-primary/10 border-primary text-primary font-semibold'
              : 'bg-secondary border-border text-muted-foreground';
        return (
          <span
            key={key}
            className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded border ${cls}`}
          >
            {status === 'done' && <Check className="w-3 h-3" aria-hidden="true" />}
            {status === 'running' && running && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
            {label}
            <span className="sr-only">{STEP_STATUS_TEXT[status] ?? status}</span>
          </span>
        );
      })}
    </div>
  );
}

export function ProvisionConsole({ clusterId, stream, onReview, onRevoke }: ProvisionConsoleProps) {
  const { running, steps, result, error, abort } = stream;
  const { canOperate, withHint } = useCanOperate(clusterId);

  const toast = useToast();
  useEffect(() => {
    if (!error) return;
    const hint = /403|forbidden|권한/i.test(error)
      ? ' — 이 클러스터에 operator 이상 권한(테넌트 바인딩 클러스터는 operate 멤버)이 있는지 확인하세요.'
      : '';
    toast.error('권한 발급 실패', `${error}${hint}`);
  }, [error]); // eslint-disable-line react-hooks/exhaustive-deps

  const denied = result?.accessReview.filter((r) => !r.allowed) ?? [];
  const allowedCount = (result?.accessReview.length ?? 0) - denied.length;

  if (!running && !result && !error) {
    return (
      <MacCard title="발급 진행">
        <EmptyState icon={ShieldCheck} title="아직 발급을 실행하지 않았습니다."
          description="왼쪽에서 대상과 권한을 정한 뒤 '권한 발급 실행'을 누르면 진행 단계와 발급된 kubeconfig 가 여기에 나옵니다." />
      </MacCard>
    );
  }

  return (
    <div className="space-y-3">
      <MacCard
        title="발급 진행"
        actions={(
          <>
            {running && (<>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> 실행 중
            </span>
            <button
              type="button"
              onClick={abort}
              title="실행 중단 (이미 만들어진 오브젝트는 남습니다)"
              aria-label="실행 중단"
              className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-xl border border-border text-xs hover:border-destructive hover:text-destructive"
            >
              <Square className="w-3 h-3" /> 중단
            </button>
            </>)}
          </>
        )}
      >
        <div className="space-y-3">
          <StepChips steps={steps} running={running} />

        </div>
      </MacCard>

      {result && (
        <MacCard title={result.dryRun ? '모의 실행 결과 (변경 없음)' : '발급 결과'}>
          <div className="space-y-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-xs text-muted-foreground">ServiceAccount</dt>
              <dd className="font-mono text-xs">
                {result.namespace}/{result.serviceAccount}
              </dd>
              <dt className="text-xs text-muted-foreground">적용 네임스페이스</dt>
              <dd className="font-mono text-xs">{result.namespaces.join(', ')}</dd>
              <dt className="text-xs text-muted-foreground">권한 오브젝트</dt>
              <dd className="font-mono text-xs">{result.roleName}</dd>
              <dt className="text-xs text-muted-foreground">토큰 만료</dt>
              <dd className="font-mono text-xs">
                {result.tokenExpiresAt ? result.tokenExpiresAt.replace('T', ' ').slice(0, 16) : '만료 없음'}
              </dd>
              <dt className="text-xs text-muted-foreground">소요</dt>
              <dd className="text-xs tabular-nums">{result.elapsedSeconds}초</dd>
            </dl>

            {result.created.length > 0 && (
              <div className="text-xs">
                <div className="text-muted-foreground mb-1">생성·갱신 {result.created.length}개</div>
                <div className="flex flex-wrap gap-1">
                  {result.created.map((c, i) => (
                    <span
                      key={`${c.kind}-${c.namespace}-${c.name}-${i}`}
                      className="font-mono text-xs px-1.5 py-0.5 rounded-xl border border-border bg-secondary"
                    >
                      {c.kind} {c.namespace ? `${c.namespace}/` : ''}
                      {c.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {result.accessReview.length > 0 && (
              <div className="text-xs">
                <div className="flex items-center gap-2 mb-1">
                  {denied.length === 0 ? (
                    <ShieldCheck className="w-4 h-4 text-status-healthy" aria-hidden="true" />
                  ) : (
                    <ShieldX className="w-4 h-4 text-status-critical" aria-hidden="true" />
                  )}
                  <span className="text-muted-foreground">
                    권한 점검 {allowedCount}/{result.accessReview.length} 통과
                  </span>
                </div>
                {denied.length > 0 && (
                  <ul className="space-y-0.5">
                    {denied.map((d, i) => (
                      <li key={i} className="flex items-start gap-1 text-foreground">
                        <X className="w-3 h-3 mt-0.5 flex-shrink-0 text-status-critical" aria-hidden />
                        <span>[{d.namespace}] {d.label}
                        {d.reason ? ` — ${d.reason}` : ''}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {result.kubeconfig && (
              <p className="text-xs text-muted-foreground">
                kubeconfig 는 화면 위쪽 <span className="text-foreground">발급된 kubeconfig</span> 카드에 있습니다 — 닫기 전까지
                탭이나 클러스터를 옮겨도 남습니다.
              </p>
            )}

            {!result.dryRun && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onReview(result.namespace, result.serviceAccount)}
                  title="권한 점검 탭에서 이 ServiceAccount 를 바로 확인합니다"
                  aria-label="이 ServiceAccount 권한 점검"
                  className="h-7 inline-flex items-center gap-1.5 px-3 rounded-xl border border-border bg-secondary text-xs font-medium hover:border-primary/40"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> 권한 점검
                </button>
                <button
                  type="button"
                  onClick={() => onRevoke(result.namespace, result.serviceAccount)}
                  disabled={!canOperate}
                  title={withHint('ServiceAccount 탭에서 이 권한을 회수합니다')}
                  aria-label="이 ServiceAccount 권한 회수"
                  className="h-7 inline-flex items-center gap-1.5 px-3 rounded-xl border border-border text-xs hover:border-destructive hover:text-destructive disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> 회수
                </button>
              </div>
            )}
          </div>
        </MacCard>
      )}
    </div>
  );
}
