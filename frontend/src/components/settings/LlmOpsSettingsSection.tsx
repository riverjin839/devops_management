// Settings ▸ AI·LLM ▸ LLM OPS — 자동 분석·운영 점검 리포트·LLM 위키 환류 설정(AppSetting `llm_ops.settings`, admin 저장).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { useLlmOpsSettings, useSaveLlmOpsSettings } from '@/hooks/useLlmOps';
import { formatApiError } from '@/lib/utils';
import { ErrorState, InfoHint, LoadingState, SegTabs, SwitchToggle, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import type { LlmOpsSettings } from '@/types';

const INPUT = 'w-28 px-2 py-1 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-1 focus:ring-primary tabular-nums';
const ADMIN_ONLY = '관리자만 바꿀 수 있습니다';
const NUM_LABEL = {
  autoDebounceMinutes: '디바운스(분)', windowHours: '수집 기간(시간)', maxSignals: '최대 신호 수', ragK: '위키 근거 개수', carryoverDays: '이월 기준(일)',
} as const;

function Row({ label, hint, children }: { label?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
      <span className="flex items-center gap-1 text-sm text-foreground">{label}{hint && <InfoHint text={hint} />}</span>
      <span className="flex items-center gap-2">{children}</span>
    </div>
  );
}

export function LlmOpsSettingsSection() {
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const q = useLlmOpsSettings();
  const save = useSaveLlmOpsSettings();
  const [draft, setDraft] = useState<LlmOpsSettings | null>(null);

  const saved = q.data?.settings;
  useEffect(() => { if (saved) setDraft(saved); }, [saved]);

  const set = <K extends keyof LlmOpsSettings>(k: K, v: LlmOpsSettings[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const num = (k: 'autoDebounceMinutes' | 'windowHours' | 'maxSignals' | 'ragK' | 'carryoverDays') => (
    <input type="number" min={1} aria-label={NUM_LABEL[k]} value={draft?.[k] ?? 0} disabled={!isAdmin} title={isAdmin ? undefined : ADMIN_ONLY}
      onChange={(e) => set(k, Number(e.target.value))} className={INPUT} />
  );

  const submit = async () => {
    if (!draft) return;
    try {
      await save.mutateAsync(draft);
      toast.success('LLM OPS 설정을 저장했습니다');
    } catch (e) {
      toast.error('저장하지 못했습니다', formatApiError(e));
    }
  };

  return (
    <MacCard title="LLM OPS" bodyPadding="p-0"
      titleExtra={<InfoHint text="AI 진단(허브 ▸ 점검 ▸ AI 진단)·운영 점검 리포트(DevOps Manager ▸ AI 운영)·LLM 위키 환류 설정. 사용하는 LLM 은 위 「용도별 LLM 라우팅」의 ops_findings·ops_daily_report·wiki_compile 이 정한다. 분석은 추천만 하고 클러스터를 바꾸지 않는다." />}
      actions={(
        <button type="button" disabled={!isAdmin || !dirty || save.isPending} onClick={() => { void submit(); }}
          title={isAdmin ? '저장' : ADMIN_ONLY}
          className="rounded-xl bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          저장
        </button>
      )}>
      {q.isError ? <ErrorState compact error={q.error} title="설정을 불러오지 못했습니다" onRetry={() => { void q.refetch(); }} />
        : !draft ? <LoadingState /> : (
          <div className="divide-y divide-border">
            <p className="px-4 pt-3 text-xs text-muted-foreground">AI 진단</p>
            <Row label="자동 분석" hint="점검 매트릭스 실행 결과가 이 수준 이상이면 그 클러스터를 자동 분석한다(디바운스 안에서는 한 번).">
              <SegTabs label="자동 분석" value={draft.autoAnalyze} onChange={(v) => isAdmin && set('autoAnalyze', v)}
                options={[['off', '끔'], ['critical', '심각 시'], ['warning', '경고 이상']] as const} />
            </Row>
            <Row label="디바운스(분)">{num('autoDebounceMinutes')}</Row>
            <Row label="수집 기간(시간)">{num('windowHours')}</Row>
            <Row label="최소 심각도">
              <SegTabs label="최소 심각도" value={draft.minSeverity} onChange={(v) => isAdmin && set('minSeverity', v)}
                options={[['info', '정보'], ['warning', '경고'], ['critical', '심각']] as const} />
            </Row>
            <Row label="최대 신호 수" hint="LLM 에 넣는 점검 신호 상한. 넘치면 심각도 높은 순으로 자른다.">{num('maxSignals')}</Row>
            <Row>
              <SwitchToggle label="위키 근거 사용" checked={draft.useWiki} disabled={!isAdmin} hint={ADMIN_ONLY} onChange={(v) => set('useWiki', v)} />
              {num('ragK')}<span className="text-xs text-muted-foreground">개</span>
            </Row>

            <p className="px-4 pt-3 text-xs text-muted-foreground">운영 점검 리포트</p>
            <Row>
              <SwitchToggle label="자동 생성" checked={draft.reportEnabled} disabled={!isAdmin} hint={ADMIN_ONLY} onChange={(v) => set('reportEnabled', v)} />
            </Row>
            <Row label="cron · 시간대">
              <input aria-label="리포트 cron" value={draft.reportCron} disabled={!isAdmin} onChange={(e) => set('reportCron', e.target.value)}
                className="w-32 rounded-xl border border-border bg-background px-2 py-1 font-mono text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
              <input aria-label="리포트 시간대" value={draft.reportTimezone} disabled={!isAdmin} onChange={(e) => set('reportTimezone', e.target.value)}
                className="w-36 rounded-xl border border-border bg-background px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            </Row>
            <Row>
              <SwitchToggle label="클러스터별 리포트도 만들기" checked={draft.reportPerCluster} disabled={!isAdmin} hint={ADMIN_ONLY} onChange={(v) => set('reportPerCluster', v)} />
            </Row>
            <Row hint="리포트를 만들기 전에 클러스터마다 AI 진단을 먼저 돌려 이슈를 최신으로 맞춘다. LLM 호출이 클러스터 수만큼 늘어난다.">
              <SwitchToggle label="생성 전에 AI 진단" checked={draft.reportAnalyzeFirst} disabled={!isAdmin} hint={ADMIN_ONLY} onChange={(v) => set('reportAnalyzeFirst', v)} />
            </Row>
            <Row label="이월 기준(일)" hint="이 일수 이상 열려 있는 이슈를 리포트의 「이월」로 따로 보인다.">{num('carryoverDays')}</Row>
            <Row>
              <SwitchToggle label="관리자 앱 알림" checked={draft.notifyInApp} disabled={!isAdmin} hint={ADMIN_ONLY} onChange={(v) => set('notifyInApp', v)} />
            </Row>

            <p className="px-4 pt-3 text-xs text-muted-foreground">LLM 위키 · <Link to="/llm-wiki?tab=sources" className="text-primary hover:underline">소스 관리</Link></p>
            <Row hint="문서가 바뀐 위키 페이지(최대 5개)의 LLM 초안을 변경 제안으로 만든다. 승인해야 반영된다.">
              <SwitchToggle label="동기화 뒤 초안 만들기" checked={draft.wikiCompileOnSync} disabled={!isAdmin} hint={ADMIN_ONLY} onChange={(v) => set('wikiCompileOnSync', v)} />
            </Row>
            <Row hint="AI 진단 이슈를 해결됨으로 바꾸면 원인·조치를 「운영 사례」로 위키에 넣자는 변경 제안을 만든다.">
              <SwitchToggle label="해결 이슈 환류" checked={draft.wikiFeedbackOnResolve} disabled={!isAdmin} hint={ADMIN_ONLY} onChange={(v) => set('wikiFeedbackOnResolve', v)} />
            </Row>
          </div>
        )}
    </MacCard>
  );
}
