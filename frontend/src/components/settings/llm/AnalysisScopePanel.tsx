import { useEffect, useState } from 'react';
import { Loader2, Plus, Radar, RefreshCw, Trash2 } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { useToast, InfoHint, LoadingState } from '@/components/common';
import { formatApiError, cn } from '@/lib/utils';
import { useLlmAnalysisScope, useUpdateLlmAnalysisScope } from '@/hooks/useLlmSettings';
import { useClusters } from '@/hooks/useCluster';
import type { LlmAnalysisScope, LlmAnalysisScopeRule } from '@/types';
import { fieldClass } from '@/components/ui/input';

// ── K8S 이벤트 자동 분석 범위 패널 ────────────────────────────────────────────

const EMPTY_RULE: Omit<LlmAnalysisScopeRule, 'id'> = {
  priority: 100,
  enabled: true,
  sources: ['k8s_event'],
  clusterId: null,
  namespacePattern: '*',
  alertnamePattern: '*',
  severityMin: 'warning',
  maxPerHour: 10,
  notifyAnalysis: false,
  includeLogs: false,
};

export function AnalysisScopePanel() {
  const toast = useToast();
  const { data: scope } = useLlmAnalysisScope();
  const updateMut = useUpdateLlmAnalysisScope();
  const { data: clusters } = useClusters();
  const [draft, setDraft] = useState<LlmAnalysisScope | null>(null);

  useEffect(() => {
    if (scope && draft === null) setDraft(scope);
  }, [scope, draft]);

  if (!draft) {
    return (
      <LoadingState compact />
    );
  }

  const save = async (next: LlmAnalysisScope) => {
    try {
      const res = await updateMut.mutateAsync(next);
      setDraft(res.data);
      if (res.warnings?.length) {
        res.warnings.forEach((w) => toast.warning('저장됨 (주의)', w));
      } else {
        toast.success('저장됨', '자동 분석 범위가 저장되었습니다. (반영까지 최대 1분)');
      }
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };

  const setRule = (idx: number, patch: Partial<LlmAnalysisScopeRule>) => {
    const rules = draft.rules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    setDraft({ ...draft, rules });
  };

  return (
    <MacCard
      title="자동 분석 범위 (K8S 이벤트)"
      titleExtra={<InfoHint label="자동 분석 범위" text="K8S 이벤트(kubewatch) 수신 시 규칙(클러스터·네임스페이스·reason·심각도)에 매칭되면 AI 분석을 자동 실행한다. 규칙은 priority 오름차순 first-match, 같은 대상은 디바운스로 중복 분석되지 않는다. 시간당 상한·디바운스로 부하를 제한하며, 사용량 표를 보면서 점진적으로 넓힌다." />}
      bodyPadding="p-0"
      actions={
        <label className="flex items-center gap-2 text-sm shrink-0">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            className="rounded"
          />
          자동 분석 활성화
        </label>
      }
    >

      <div className="px-4 py-3 flex flex-wrap items-center gap-4 border-b border-border text-sm">
        <label className="flex items-center gap-2 text-xs text-foreground font-semibold">
          디바운스(초)
          <input
            type="number" min={0} max={86400}
            value={draft.debounceSeconds}
            onChange={(e) => setDraft({ ...draft, debounceSeconds: Number(e.target.value) || 0 })}
            className={cn(fieldClass, 'w-24 h-8 px-2 text-sm')}
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-foreground font-semibold">
          전역 시간당 최대 분석
          <input
            type="number" min={1} max={1000}
            value={draft.globalMaxPerHour}
            onChange={(e) => setDraft({ ...draft, globalMaxPerHour: Number(e.target.value) || 1 })}
            className={cn(fieldClass, 'w-24 h-8 px-2 text-sm')}
          />
        </label>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setDraft({
            ...draft,
            rules: [...draft.rules, { ...EMPTY_RULE, id: `r${Date.now().toString(36)}` }],
          })}
          className="h-7 flex items-center gap-1 px-2.5 rounded-xl text-xs font-medium bg-secondary border border-border hover:bg-muted"
        >
          <Plus className="w-3.5 h-3.5" /> 규칙 추가
        </button>
      </div>

      {draft.rules.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground flex items-center gap-2">
          <Radar className="w-4 h-4" /> 규칙이 없습니다 — 활성화해도 아무 이벤트도 분석되지 않습니다.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground border-b border-border">
                <th className="text-left px-3 py-2 font-medium">on</th>
                <th className="text-left px-3 py-2 font-medium">우선순위</th>
                <th className="text-left px-3 py-2 font-medium">클러스터</th>
                <th className="text-left px-3 py-2 font-medium">네임스페이스</th>
                <th className="text-left px-3 py-2 font-medium">Reason 패턴</th>
                <th className="text-left px-3 py-2 font-medium">심각도≥</th>
                <th className="text-left px-3 py-2 font-medium">시간당</th>
                <th className="text-left px-3 py-2 font-medium">로그</th>
                <th className="text-left px-3 py-2 font-medium">알림</th>
                <th className="px-3 py-2">
                  <span className="sr-only">삭제</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {draft.rules.map((rule, idx) => (
                <tr key={rule.id}>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox" checked={rule.enabled}
                      onChange={(e) => setRule(idx, { enabled: e.target.checked })}
                      aria-label="규칙 활성화" className="rounded"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number" value={rule.priority}
                      onChange={(e) => setRule(idx, { priority: Number(e.target.value) || 100 })}
                      aria-label="우선순위"
                      className={cn(fieldClass, 'w-16 h-7 px-2 text-sm')}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={rule.clusterId ?? ''}
                      onChange={(e) => setRule(idx, { clusterId: e.target.value || null })}
                      aria-label="클러스터"
                      className={cn(fieldClass, 'h-7 px-2 text-sm max-w-[140px]')}
                    >
                      <option value="">(전체)</option>
                      {(clusters ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      value={rule.namespacePattern}
                      onChange={(e) => setRule(idx, { namespacePattern: e.target.value })}
                      aria-label="네임스페이스 패턴" placeholder="prod-*"
                      className={cn(fieldClass, 'w-24 h-7 px-2 text-sm font-mono')}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      value={rule.alertnamePattern}
                      onChange={(e) => setRule(idx, { alertnamePattern: e.target.value })}
                      aria-label="Reason 패턴" placeholder="BackOff*"
                      className={cn(fieldClass, 'w-28 h-7 px-2 text-sm font-mono')}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={rule.severityMin}
                      onChange={(e) => setRule(idx, { severityMin: e.target.value as LlmAnalysisScopeRule['severityMin'] })}
                      aria-label="최소 심각도"
                      className={cn(fieldClass, 'h-7 px-2 text-sm')}
                    >
                      <option value="info">info</option>
                      <option value="warning">warning</option>
                      <option value="critical">critical</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number" min={1} value={rule.maxPerHour}
                      onChange={(e) => setRule(idx, { maxPerHour: Number(e.target.value) || 1 })}
                      aria-label="시간당 최대"
                      className={cn(fieldClass, 'w-16 h-7 px-2 text-sm')}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox" checked={rule.includeLogs}
                      onChange={(e) => setRule(idx, { includeLogs: e.target.checked })}
                      aria-label="파드 로그 포함" title="분석 시 파드 로그 수집 (read-only)"
                      className="rounded"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox" checked={rule.notifyAnalysis}
                      onChange={(e) => setRule(idx, { notifyAnalysis: e.target.checked })}
                      aria-label="분석 완료 알림" title="분석 완료 시 인앱 알림 발송"
                      className="rounded"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, rules: draft.rules.filter((_, i) => i !== idx) })}
                      title="규칙 삭제" aria-label="규칙 삭제"
                      className="p-1 rounded-xl hover:bg-secondary text-muted-foreground hover:text-status-critical"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="px-4 py-3 border-t border-border flex justify-end">
        <button
          type="button"
          onClick={() => save(draft)}
          disabled={updateMut.isPending}
          className="flex h-8 items-center gap-1.5 px-4 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          {updateMut.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          분석 범위 저장
        </button>
      </div>
    </MacCard>
  );
}
