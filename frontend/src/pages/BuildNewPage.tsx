// K8S 신규 구축(`/build/new`) — 클러스터 정보 → 설치할 노드 → 인벤토리 확인 → 등록. `?cluster=` 면 등록만 해 둔 클러스터를 이어서 한다.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState, PageHeader, PageShell, StepSlide, useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { StepDot } from '@/components/cluster-build/BuildStepper';
import { useSourceCheck } from '@/components/cluster-build/useSourceCheck';
import { cpsOf, nodesFrom, signature, toHosts, useDraft, workersOf, type Draft } from '@/components/cluster-build/new/draft';
import { StepCluster } from '@/components/cluster-build/new/StepCluster';
import { StepInventory } from '@/components/cluster-build/new/StepInventory';
import { StepNodes } from '@/components/cluster-build/new/StepNodes';
import { REGISTER_STEPS, StepRegister, type Progress } from '@/components/cluster-build/new/StepRegister';
import { useApiChoice } from '@/components/cluster-build/new/useApiChoice';
import { useNodeCheck } from '@/components/cluster-build/new/useNodeCheck';
import { useBuildCluster, useBuildRunners, useBuildSettings, useCreateBuildFiles, useCreateBuildRun, useRegisterBuild } from '@/hooks/useClusterBuild';
import { useCanOperate } from '@/hooks/useCanOperate';
import { buildHref } from '@/lib/clusterHref';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { clusterBuildApi } from '@/services/api';
import { useAuthStore } from '@/stores/authStore';
import type { BuildCluster, BuildRunnerRow, BuildSettings } from '@/types';

const STEPS = ['클러스터 정보', '설치할 노드', '인벤토리 확인', '등록'] as const;

function Wizard({ settings, runners, build }: { settings: BuildSettings; runners: BuildRunnerRow[]; build: BuildCluster | null }) {
  const first = settings.versions[0];
  const range = (v: string) => settings.versions.find((x) => x.kubespray === v);
  const { draft: saved, patch, clear } = useDraft(build?.clusterId ?? null, build ? { clusterId: build.clusterId, name: build.name, project: build.project, kubespray: build.kubesprayVersion, runner: build.runner } : {});
  // 저장된 초안의 버전이 설정에서 빠졌으면 첫 버전으로 되돌린다
  const kubespray = build || range(saved.kubespray) ? saved.kubespray : first?.kubespray ?? '';
  const draft: Draft = { ...saved, kubespray, k8s: saved.k8s || range(kubespray)?.k8sMax || '' };
  const step = draft.step;
  const [progress, setProgress] = useState<Progress | null>(null);
  const failToast = useRef('');
  const [making, setMaking] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();
  const { canOperate, withHint } = useCanOperate();
  const register = useRegisterBuild();
  const files = useCreateBuildFiles();
  const createRun = useCreateBuildRun();
  const runner = runners.find((r) => (draft.runner === null ? r.preferred : r.clusterId === draft.runner));
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const api = useApiChoice(draft);
  const nodeCheck = useNodeCheck(runner?.clusterId ?? '', patch);
  const plan = useSourceCheck([draft.kubespray, draft.runner, draft.clusterId], step >= 2 ? draft.source : null, async (s) =>
    (await clusterBuildApi.planCheck({ ...s, kubesprayVersion: draft.kubespray, runner: draft.runner, clusterId: draft.clusterId })).data);
  const choice = api.mode && api.address ? { mode: api.mode, address: api.address } : null;
  // 원문이나 표에서 노드·역할을 고치면 앞 단계의 선택에도 옮긴다
  const checked = plan.checking ? undefined : plan.data;
  useEffect(() => {
    if (step === 2 && checked?.nodes.length) patch((d) => nodesFrom(checked.nodes, d));
  }, [checked, step, patch]);

  const cps = cpsOf(draft).length;
  const bad = draft.nodes.filter((n) => nodeCheck.state[n.name]?.error).length;
  const why = [
    () => (!draft.name ? '이름을 넣으세요' : !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(draft.name) ? '이름에 쓸 수 없는 글자가 있습니다' : !draft.k8s ? 'K8S 버전을 넣으세요' : !draft.project && !settings.project ? 'GitLab 프로젝트를 고르세요' : runner?.ready?.ok ? null
      : !isAdmin ? '관리자에게 실행 클러스터 준비 확인을 요청하세요' : runner && !runner.ready ? '실행 클러스터 준비 확인 전' : '준비된 실행 클러스터가 없습니다'),
    () => (!draft.nodes.length ? '노드를 고르세요' : !cps ? '컨트롤 플레인을 정하세요 — 「역할 추천」' : cps % 2 === 0 ? '컨트롤 플레인은 홀수여야 합니다' : nodeCheck.busy ? '접속 확인 중' : bad ? `접속에 실패한 서버 ${formatNumber(bad)}대` : api.error ? 'API 주소를 추천하지 못했습니다' : api.busy ? 'API 주소를 찾는 중' : api.problem),
    () => (!checked ? '검사 중' : checked.issues.length ? `고칠 곳 ${formatNumber(checked.issues.length)}` : null),
    () => null,
  ][step]();

  const make = async (force: boolean) => {
    const sig = signature(draft, choice);
    if (!force && draft.source && draft.madeFrom === sig) { patch({ step: 2 }); return; }
    setMaking(true);
    try {
      const source = (await clusterBuildApi.planDraft({
        pins: draft.pins, kubesprayVersion: draft.kubespray, k8sVersion: draft.k8s, networkPlugin: draft.cni, controlPlane: toHosts(cpsOf(draft)), workers: toHosts(workersOf(draft)), api: choice!,
      })).data;
      patch({ source, madeFrom: sig, step: 2 });
    } catch (e) { toast.error('인벤토리 만들기 실패', formatApiError(e)); } finally { setMaking(false); }
  };
  const next = () => {
    if (step === 1) { void make(false); return; }
    // 이 단계에서 고친 노드로는 다시 만들지 않는다 — 돌아왔다 가도 고친 원문이 남는다
    patch({ step: step + 1, kubespray: draft.kubespray, k8s: draft.k8s, ...(step === 2 && { madeFrom: signature(draft, choice) }) });
  };
  const back = () => patch({ step: step - 1, ...(step === 2 && { madeFrom: signature(draft, choice) }) });

  const submit = async () => {
    let id = draft.clusterId;
    let at = progress?.failed ? progress.at : id ? 1 : 0;
    toast.dismiss(failToast.current);
    const notes = [...(progress?.notes ?? [])];
    setProgress({ at, failed: false, notes });
    const address = `https://${choice!.address.includes(':') ? choice!.address : `${choice!.address}:6443`}`;
    try {
      if (at === 0) {
        id = (await register.mutateAsync({ name: draft.name, project: draft.project, apiEndpoint: address, kubesprayVersion: draft.kubespray, runner: draft.runner })).clusterId;
        patch({ clusterId: id });
        setProgress({ at: ++at, failed: false, notes });
      }
      if (at === 1) {
        const mr = await files.mutateAsync({ id: id!, ...draft.source!, apiEndpoint: address });
        notes[1] = `!${mr.iid}`;
        setProgress({ at: ++at, failed: false, notes });
      }
      const run = await createRun.mutateAsync({ id: id!, kind: 'install' });
      setProgress({ at: 3, failed: false, notes });
      clear();
      toast.success(`${draft.name} 등록 완료`, `신규 구축 #${run.seq} — MR 이 병합되면 점검을 시작할 수 있습니다`);
      navigate(buildHref(id!));
    } catch (e) {
      setProgress({ at, failed: true, notes });
      const message = formatApiError(e);
      failToast.current = toast.show({ variant: 'error', title: `${REGISTER_STEPS[at][0]} 실패`, description: message, durationMs: 0, details: REGISTER_STEPS.map(([label], i) => `${label} — ${i < at ? '완료' : i === at ? '실패' : '시작 전'}`) });
    }
  };
  const running = !!progress && !progress.failed;
  const branch = build?.branch ?? settings.branch.replaceAll('{cluster}', draft.name);
  const sub = [draft.name, draft.nodes.length ? `${formatNumber(draft.nodes.length)}대` : '', '검사 통과', ''];
  return (
    <>
      <ol aria-label="단계" className="flex overflow-x-auto">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === step ? 'step' : undefined} className="relative min-w-28 flex-1">
            {i > 0 && <span aria-hidden className={cn('absolute right-1/2 top-[22px] h-0.5 w-full', i <= step ? 'bg-primary' : 'bg-border')} />}
            {/* disabled 를 쓰지 않는다 — 지금 단계까지 흐려진다 */}
            <button type="button" aria-disabled={i >= step || running} onClick={() => { if (i < step && !running) patch({ step: i }); }}
              className={cn('relative z-10 grid w-full justify-items-center gap-1 rounded-xl py-1', i < step && !running ? 'hover:bg-row-hover' : 'cursor-default')}>
              <StepDot mark={i < step ? 'done' : i === step ? 'next' : 'wait'} no={i + 1} />
              <span className={cn('text-sm', i === step ? 'font-semibold' : i > step && 'text-muted-foreground')}>{label}</span>
              <span className="min-h-[18px] text-xs tabular-nums text-muted-foreground">{i < step && sub[i]}</span>
            </button>
          </li>
        ))}
      </ol>
      <StepSlide step={step}>
        {step === 0 ? <StepCluster draft={draft} patch={patch} versions={settings.versions} runners={runners} branch={branch} />
          : step === 1 ? <StepNodes draft={draft} patch={patch} check={nodeCheck} api={api} />
            : step === 2 ? <StepInventory draft={draft} check={plan.data} error={plan.error} onChange={(source) => patch({ source })} onRemake={() => void make(true)} />
              : <StepRegister draft={draft} check={plan.data} runnerName={runner?.name ?? '—'} api={api} progress={progress} />}
      </StepSlide>
      <div className="sticky bottom-0 z-20 flex items-center gap-3 border-t border-border bg-background py-3 [&>button]:shrink-0">
        <span role="status" className={cn('mr-auto text-sm', step === 2 && checked?.issues.length ? 'text-status-critical' : 'text-muted-foreground')}>{why}</span>
        {step > 0 && <button type="button" className={BTN} disabled={running} onClick={back}>이전</button>}
        {step < 3 ? <button type="button" className={BTN_PRIMARY} disabled={!!why || making} aria-busy={making} onClick={next}><BusyLabel busy={making}>다음</BusyLabel></button>
          : <button type="button" className={BTN_PRIMARY} disabled={!canOperate || running || !choice} title={withHint('등록하고 구성을 MR 로 올립니다')} aria-busy={running} onClick={() => void submit()}><BusyLabel busy={running}>{progress?.failed ? '이어서 하기' : '등록'}</BusyLabel></button>}
      </div>
    </>
  );
}

function Existing({ clusterId, ...rest }: { clusterId: string; settings: BuildSettings; runners: BuildRunnerRow[] }) {
  const build = useBuildCluster(clusterId);
  if (build.isError) return <ErrorState error={build.error} onRetry={() => void build.refetch()} />;
  return build.data ? <Wizard {...rest} build={build.data} /> : <LoadingState />;
}

export function BuildNewPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const clusterId = params.get('cluster');
  const settings = useBuildSettings();
  const runners = useBuildRunners();
  const error = settings.error ?? runners.error;
  return (
    <PageShell density="hub" className="flex flex-col gap-3">
      <PageHeader title="신규 구축" />
      {error ? <ErrorState error={error} onRetry={() => { void settings.refetch(); void runners.refetch(); }} />
        : !settings.data || !runners.data ? <LoadingState />
          : !settings.data.configured ? <EmptyState title="GitLab 연결 전" action={{ label: '설정', onClick: () => navigate('/build?tab=settings') }} />
            : clusterId ? <Existing key={clusterId} clusterId={clusterId} settings={settings.data} runners={runners.data} />
              : <Wizard settings={settings.data} runners={runners.data} build={null} />}
    </PageShell>
  );
}
