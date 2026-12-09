// 서비스 구성 — K8S 허브 ▸ 구성 ▸ 서비스 구성(`/manager/clusters/:clusterId/services?service=&group=&version=`).
// 서비스(ETCD·CONTAINERD·CILIUM·LINUX)별 설정을 편집 → 의존 변경 즉시 표시 → 저장 전 확인 → 새 버전(저장됨·미적용).
// 버전 비교·되돌리기, 노드 그룹 재정의. 저장은 노드에 아무것도 하지 않고, 별도의 적용(LINUX·CILIUM·ETCD·CONTAINERD)이 실제로 반영한다.
// 「수집」 하나가 서비스별 수집 방식(K8S API·SSH)으로 갈라 노드 설정을 읽기만 하며 실시간 실행 로그를 남긴다.
// 첫 수집 값은 자동으로 기준 버전(V1 · 가져옴)이 된다. 탭: 설정 / 노드(적용·재시작 — CM Instances 처럼) / 수집 이력(날짜별 diff·원복) / 요약.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useEffect, useMemo, useState } from 'react';
import { GitCompare, Layers, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { useUrlParams } from '@/hooks/useUrlParams';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useLogPref } from '@/hooks/useLogPref';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { applyRunEvent, runLogged, useRunLog, type RunLogEntry } from '@/hooks/useRunLog';
import { postSse } from '@/lib/sse';
import { useAuthStore } from '@/stores/authStore';
import { useAbortableMutation } from '@/hooks/useAbortableMutation';
import {
  useDeleteServiceConfigGroup, useInvalidateServiceConfig, useRevertServiceConfig,
  useSaveServiceConfigGroup, useSaveServiceConfigVersion, useServiceConfigEvaluate, useServiceConfigServices,
  useServiceConfigStatus, useServiceConfigStatusAll, useComponentVersions, useComponentVersionsAll,
  useServiceConfigView, useServiceConfigApplyRun, useStopServiceConfigApply,
} from '@/hooks/useServiceConfig';
import { useNicWatchSummary } from '@/hooks/useNicWatch';
import {
  ClusterSidebar, ConfirmDialog, EmptyState, ErrorState, InfoHint, LoadingState, PageShell, SegTabs,
  SelectClusterEmptyState, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import {
  ApplyDialog, ApplyHistoryDialog, ApplyRunPanel, ApplySettingsDialog, CatalogDialog, CollectHistoryView, ComponentVersionsView, DriftBanner, hasVersionIssue, GroupDialog, NicStatusView, NodesView,
  RestartDialog, SaveVersionDialog, ServiceConfigRail, ServiceSummary, VersionChip, MoreMenu, ExecLogPanel, type ExecLogTab,
  ServiceConfigSections, VersionCompareDialog, type ApplyRequest, type DraftChange, type RestartRequest,
} from '@/components/service-config';
import { afterModalClose } from '@/components/service-config/afterModalClose';
import { RegistryHostsPanel } from '@/components/service-config/RegistryHostsPanel';
import { useRegistryDraft } from '@/components/service-config/useRegistryDraft';
import { RUN_STATUS } from '@/components/service-config/runStatus';
import { nameOf, versionName } from '@/components/service-config/versionName';
import { ContainerdConfigCollectModal, EtcdSystemdModal, KernelParamsCollectModal, KubeletConfigCollectModal, NicCollectModal } from '@/components/versions';
import { camelizeKeys, serviceConfigApi, versionsApi } from '@/services/api';
import { formatApiError, formatRelativeTime } from '@/lib/utils';
import type { ServiceConfigApplyRun, ServiceConfigCollectKind, ServiceConfigRow, ServiceConfigRuleResult, ServiceConfigView } from '@/types';

const API_COLLECT = new Set<ServiceConfigCollectKind>(['versions', 'static-pods']);
const COLLECT_LABEL: Record<ServiceConfigCollectKind, string> = {
  versions: 'K8S API 로 수집',
  'etcd-systemd': 'SSH 로 수집 (systemd)',
  'containerd-config': 'SSH 로 수집',
  'kernel-params': 'SSH 로 수집',
  'static-pods': 'K8S API 로 수집',
  'kubelet-config': 'SSH 로 수집',
  nic: 'SSH 로 수집',
};
const STATUS_LABEL: Record<string, string> = { imported: '가져옴', saved: '저장됨·미적용', applied: '적용됨', superseded: '대체됨' };

type Filter = 'all' | 'flagged' | 'edited';
function notSupported(label: string): string {
  return `${label} 은(는) 적용을 지원하지 않습니다`;
}
/** 버전 탭 「버전 수집」 — 컨트롤 플레인 정적 파드 서비스는 노드별 정적 파드 수집, 그 외는 K8S API 버전 수집(nodeInfo·cilium). */
const STATIC_POD_SERVICES = new Set(['etcd', 'kube-apiserver', 'kube-controller-manager', 'kube-scheduler']);
const APPLY_SUPPORTED = new Set(['linux', 'cilium', 'etcd', 'containerd', 'kube-apiserver', 'kube-controller-manager', 'kube-scheduler', 'kubelet', 'nic']);

function sourceSummary(view: ServiceConfigView | undefined): string {
  if (!view || view.sources.length === 0) return '아직 수집된 값이 없다';
  const bySource = new Map<string, number>();
  let latest = '';
  for (const s of view.sources) {
    bySource.set(s.source, (bySource.get(s.source) ?? 0) + 1);
    if (s.collectedAt && s.collectedAt > latest) latest = s.collectedAt;
  }
  const parts = [...bySource.entries()].map(([src, n]) => (n > 1 ? `${src} ${n}` : src));
  return `${parts.join(' · ')}${latest ? ` · 마지막 수집 ${formatRelativeTime(latest)}` : ''}`;
}

/** 툴바 「수집」 옆 — 마지막 수집 시각만(출처는 본문 한 줄에). */
function lastCollectedText(view: ServiceConfigView | undefined): string {
  if (!view) return '';
  const latest = view.sources.reduce((m, s) => (s.collectedAt && s.collectedAt > m ? s.collectedAt : m), '');
  return latest ? `마지막 수집 ${formatRelativeTime(latest)}` : '수집 기록 없음';
}

/** 서버 422 의 {message, violations} 상세까지 한 줄로. */
function saveError(e: unknown): string {
  const detail = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (detail && typeof detail === 'object' && 'violations' in detail) {
    const d = detail as { message?: string; violations?: { targetKey?: string; reason?: string }[] };
    return `${d.message ?? ''} ${(d.violations ?? []).map((v) => `${v.targetKey}: ${v.reason}`).join(' / ')}`.trim();
  }
  return formatApiError(e);
}

export function ServiceConfigPage() {
  const toast = useToast();
  const { data: clusters = [], isLoading: clustersLoading } = useClusters();
  const hub = useK8sHub();
  const [selectedCluster, setSelectedCluster] = useState('');
  const clusterId = hub ? hub.clusterId : (selectedCluster || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';

  const servicesQ = useServiceConfigServices();
  const services = useMemo(() => servicesQ.data ?? [], [servicesQ.data]);
  const [params, setParams] = useUrlParams({ service: 'etcd', version: '', group: '' });
  const service = services.some((s) => s.key === params.service) ? params.service : (services[0]?.key ?? 'etcd');
  const groupId = params.group || null;
  // ?version= 은 날짜 이름(20261209-14:32) — 옛 링크의 순번(?version=3)도 백엔드가 받는다.
  const versionRef = params.version || undefined;
  // 편집 중이 아니면 현재 값을 60초마다 다시 읽는다(노드 파라미터 에이전트 보고 주기). 편집 중엔 초안이 흔들리지 않게 멈춘다.
  const [liveView, setLiveView] = useState(true);
  const viewQ = useServiceConfigView(clusterId, service, versionRef, groupId, liveView);
  const view = viewQ.data;
  const statusQ = useServiceConfigStatus(clusterId, service);
  const status = statusQ.data;
  const statusAllQ = useServiceConfigStatusAll(clusterId);
  const nicQ = useNicWatchSummary(clusterId);
  const versionsQ = useComponentVersions(clusterId, service);
  const versionsAllQ = useComponentVersionsAll(clusterId);
  const railLevels = useMemo(() => {
    // NIC 는 서비스 상태(드리프트·변경 알람)에 상태 판정(본딩·드롭 등) 경고를 더한다 — 더 나쁜 쪽 수준.
    const base = { ...(statusAllQ.data?.services ?? {}) };
    // 구성 요소 버전 혼재·버전 차이 정책 위반도 같은 점에 합친다(새 장식 없이 사유만 더한다).
    for (const [key, v] of Object.entries(versionsAllQ.data?.services ?? {})) {
      if (v.level === 'ok') continue;
      const prev = base[key];
      const level = prev?.level === 'critical' || v.level === 'critical' ? 'critical' : 'warning';
      base[key] = { level, reasons: [...(prev?.reasons ?? []), ...v.reasons] };
    }
    const sum = nicQ.data?.summary;
    if (sum && (sum.level === 'critical' || sum.level === 'warning')) {
      const top = (nicQ.data?.findings ?? []).filter((f) => f.level === sum.level).slice(0, 3).map((f) => `${f.node}${f.iface ? ` ${f.iface}` : ''} ${f.title}`);
      const prev = base.nic;
      const level = prev?.level === 'critical' || sum.level === 'critical' ? 'critical' : 'warning';
      base.nic = { level, reasons: [...(prev?.reasons ?? []), ...top] };
    }
    return base;
  }, [statusAllQ.data, nicQ.data, versionsAllQ.data]);
  /** 적용 대상 — 드리프트 '다시 적용'(drift: 기준 버전·다른 노드) 또는 노드 탭에서 고른 노드. */
  const [applyTarget, setApplyTarget] = useState<{ versionNo: number; groupId: string | null; nodes: string[]; drift?: boolean } | null>(null);
  /** 노드 탭 재시작 — 빈 배열 = 전체 롤링 재시작. */
  const [restartNodes, setRestartNodes] = useState<string[] | null>(null);

  const versionLine = useMemo(() => {
    const c = versionsQ.data?.components[0];
    if (!c?.primary) return null;
    const n = c.nodes.length;
    return c.mixed ? `${c.label} ${c.versions.map((v) => `${v.version} ×${v.count}`).join(' · ')}` : `${c.label} ${c.primary}${n > 1 ? ` (노드 ${n}개 동일)` : ''}`;
  }, [versionsQ.data]);
  const [tab, setTab] = useState<'config' | 'nodes' | 'history' | 'state' | 'registry' | 'versions' | 'summary'>('config');
  // 상태 탭은 NIC 만 있다 — 다른 서비스로 가면 설정 탭으로
  useEffect(() => {
    if ((service !== 'nic' && tab === 'state') || (service !== 'containerd' && tab === 'registry')) setTab('config');
  }, [service, tab]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [modal, setModal] = useState<ServiceConfigCollectKind | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [revertNo, setRevertNo] = useState<number | null>(null);
  const [groupDialog, setGroupDialog] = useState<'new' | 'edit' | null>(null);
  const [deleteGroupOpen, setDeleteGroupOpen] = useState(false);
  const [discard, setDiscard] = useState<(() => void) | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [applyRunId, setApplyRunId] = useState<string | null>(null);
  const [applyStreaming, setApplyStreaming] = useState(false);
  const [applyTitle, setApplyTitle] = useState('');
  const [applyResult, setApplyResult] = useState<ServiceConfigApplyRun | null>(null);
  const isAdmin = useAuthStore((st) => st.user?.role === 'admin');

  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId);
  const invalidate = useInvalidateServiceConfig();
  const saveMut = useSaveServiceConfigVersion(clusterId, service);
  const revertMut = useRevertServiceConfig(clusterId, service);
  const groupMut = useSaveServiceConfigGroup(clusterId, service);
  const deleteGroupMut = useDeleteServiceConfigGroup(clusterId, service);
  const stopMut = useStopServiceConfigApply(clusterId, service);
  const applyRunQ = useServiceConfigApplyRun(clusterId, service, applyRunId);
  const applyRun = applyRunQ.data ?? applyResult ?? undefined;

  // ── 초안 ── 기본 그룹은 전체 값, 노드 그룹은 재정의 값만(빈 칸 = 기본 상속).
  const groupMode = !!view?.group.id;
  const initial = useMemo(() => {
    const out: Record<string, string> = {};
    for (const sec of view?.sections ?? []) {
      for (const r of sec.items) out[r.key] = (groupMode ? r.overrideValue : r.versionValue) ?? '';
    }
    return out;
  }, [view, groupMode]);
  const scopeKey = `${clusterId}|${service}|${groupId ?? ''}|${view?.version?.id ?? 'none'}|${view?.defaultVersionNo ?? ''}`;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [draftScope, setDraftScope] = useState('');
  useEffect(() => {
    if (view && draftScope !== scopeKey) {
      setDraft(initial);
      setDraftScope(scopeKey);
    }
  }, [view, scopeKey, draftScope, initial]);
  const changes: DraftChange[] = useMemo(() => Object.keys(initial)
    .filter((k) => (draft[k] ?? '') !== (initial[k] ?? ''))
    .map((k) => ({ key: k, before: initial[k] ?? '', after: draft[k] ?? '' })), [draft, initial]);
  const valuesDirty = changes.length > 0;
  // CONTAINERD certs.d 초안 — 같은 저장 바·저장 버튼으로 새 버전에 담긴다.
  const regDraft = useRegistryDraft(service === 'containerd' ? view?.registry : null, groupMode, scopeKey);
  const allChanges: DraftChange[] = useMemo(() => [...changes, ...regDraft.changes], [changes, regDraft.changes]);
  const dirty = allChanges.length > 0;
  useEffect(() => { setLiveView(!dirty); }, [dirty]);
  const signalMap = useMemo(() => Object.fromEntries((status?.keySignals ?? []).map((sg) => [sg.key, sg])), [status]);
  const changesHref = (key?: string) => `${CLUSTER_BASE}/${clusterId}/os-param-watch?tab=changes${key ? `&param=${encodeURIComponent(key)}` : ''}`;
  const reapply = (gid: string | null, nodes: string[]) => {
    const row = status?.drift.rows.find((r) => (r.groupId ?? null) === gid);
    const vno = row?.baselineVersionNo ?? status?.drift.baselineVersionNo;
    if (!vno) return;
    setApplyTarget({ versionNo: vno, groupId: gid, nodes, drift: true });
    setApplyOpen(true);
  };
  const draftValues = useMemo(() => {
    const out: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(draft)) if (v.trim()) out[k] = v.trim();
    return out;
  }, [draft]);
  const debounced = useDebouncedValue(draftValues, 300);
  const evalQ = useServiceConfigEvaluate(clusterId, service, groupId, debounced, valuesDirty);
  const results: ServiceConfigRuleResult[] = useMemo(() => (valuesDirty ? evalQ.data?.results ?? [] : []), [valuesDirty, evalQ.data]);
  const hints = useMemo(() => {
    const out: Record<string, ServiceConfigRuleResult[]> = {};
    for (const r of results) {
      const key = r.targetService === service && r.targetKey ? r.targetKey : r.sourceKey;
      (out[key] ??= []).push(r);
    }
    return out;
  }, [results, service]);
  const unplaced = results.filter((r) => r.sourceKey === '*' && !(r.targetService === service && r.targetKey));
  const blocking = results.filter((r) => r.blocking).length;
  const recommends = results.filter((r) => r.kind === 'recommend').length;

  /** 저장하지 않은 편집이 있으면 버릴지 묻고 진행한다(서비스·그룹·버전 전환). */
  const guard = (action: () => void) => { if (dirty) setDiscard(() => action); else action(); };

  // ── K8S API 수집(etcd 정적 파드 플래그·cilium-config) — 실시간 실행 로그 + 로그 보기 토글(CLAUDE.md 실행 버튼 규칙).
  const runLog = useRunLog();
  // 수집·적용 로그는 한 패널·한 토글(`service-config-run`)로 보인다 — 새 실행이 시작되면 해당 탭으로 옮긴다.
  const [showLog, setShowLog] = useLogPref('service-config-run');
  const [logTab, setLogTab] = useState<ExecLogTab>('collect');
  const collectApi = useAbortableMutation({
    mutationFn: (_: void, signal) => versionsApi.collect(clusterId, signal),
    onSuccess: () => { void invalidate(); },
    onError: (e: unknown) => toast.error('수집 실패', formatApiError(e)),
  });
  const runApiCollect = () => {
    setLogTab('collect');
    return runLogged(runLog, {
      title: 'K8S API 로 현재 값 수집',
      first: `${clusterName || clusterId} — kubeconfig 로 정적 파드 플래그(etcd 등)·cilium-config 수집 요청`,
      fn: () => collectApi.mutateAsync(),
      summarize: (res) => {
        const { changed, errors, components } = res.data;
        const out: RunLogEntry[] = (components ?? []).map((c): RunLogEntry => ['info', `${c.component}${c.version ? ` ${c.version}` : ''} · ${c.changed ? '변경 저장' : '변경 없음'}`]);
        errors.forEach((e) => out.push(['warn', `경고 — ${e}`]));
        out.push([errors.length ? 'warn' : 'info', `완료 — 변경 ${changed}건 · 경고 ${errors.length}건`]);
        return out;
      },
    });
  };
  // ── 적용 — SSE 실시간 실행 로그(통합 로그 패널 `service-config-run`), 진행·노드 결과는 실행 이력 행을 다시 읽는다.
  const applyLog = useRunLog();
  const startApply = (req: ApplyRequest) => {
    setApplyOpen(false);
    const label = `${meta?.label ?? service} · ${view?.group.name ?? '기본'} ${versionName(req.version_no, view?.versions.find((v) => v.versionNo === req.version_no)?.versionLabel)}`;
    void runStream(serviceConfigApi.applyStreamUrl(clusterId, service), req, '적용', label,
      `${label} 적용 요청 (${req.target_mode === 'nodes' ? `고른 노드 ${req.nodes.length}개` : '범위 전체'}${req.options.restart === false ? ' · 재시작 안 함' : ''})`);
  };
  const startRestart = (req: RestartRequest) => {
    setRestartNodes(null);
    const label = `${meta?.label ?? service} 재시작`;
    void runStream(serviceConfigApi.restartStreamUrl(clusterId, service), req, '재시작', label,
      `${label} 요청 (${service === 'cilium' ? 'DaemonSet 롤링' : req.nodes.length ? `고른 노드 ${req.nodes.length}개` : '전체 롤링'} · ${req.options.batch_size}대씩)`);
  };
  /** 적용·재시작 공용 SSE 실행 — 실시간 실행 로그 + 실행 이력 행(노드별 결과)을 화면에 붙인다. */
  const runStream = async (url: string, body: unknown, verb: string, label: string, first: string) => {
    setApplyResult(null);
    setApplyRunId(null);
    setApplyStreaming(true);
    setApplyTitle(`${verb} — ${label}`);
    setLogTab('apply');
    applyLog.clear();
    const run = applyLog.begin(`${verb} — ${label}`, `${clusterName || clusterId} — ${first}`);
    let failed: string | null = null;
    let final: ServiceConfigApplyRun | null = null;
    try {
      await postSse(url, body, (evt) => {
        if (evt.type === 'run') setApplyRunId(String(evt.runId ?? evt.run_id ?? ''));
        else if (evt.type === 'result') { final = camelizeKeys<ServiceConfigApplyRun>(evt.result); setApplyResult(final); }
        else if (evt.type === 'error') failed = String(evt.message ?? '실패');
        else applyRunEvent(run, evt);
      });
    } catch (e) {
      failed = formatApiError(e);
    }
    if (failed) {
      run.log('error', failed);
      toast.error(`${verb} 실패`, failed);
    }
    run.end();
    setApplyStreaming(false);
    void invalidate();
    const done = final as ServiceConfigApplyRun | null;
    if (done) {
      const pending = done.nodeResults.filter((r) => r.restartPending).length;
      if (done.status === 'succeeded') toast.success(`${verb}을 마쳤습니다`, `대상 ${done.nodeResults.length}개 모두 성공${pending ? ` · 재시작 필요 ${pending}개(노드 탭)` : ''}`);
      else toast.warning(`${verb} 결과: ${RUN_STATUS[done.status].label}`, '노드별 결과와 실행 로그를 확인하세요');
    }
  };

  // 컨트롤 플레인 정적 파드 — 노드별 플래그(K8S API). 실행 로그는 화면 안 RunLogPanel.
  const staticCollect = useAbortableMutation({
    mutationFn: (_: void) => serviceConfigApi.collectStaticPods(clusterId),
    onSuccess: () => { void invalidate(); },
    onError: (e: unknown) => toast.error('수집 실패', formatApiError(e)),
  });
  const runStaticCollect = () => {
    setLogTab('collect');
    return runLogged(runLog, {
      title: 'K8S API 로 정적 파드 현재 값 수집',
      first: `${clusterName || clusterId} — kube-system 컨트롤 플레인 파드(etcd·kube-apiserver·kube-controller-manager·kube-scheduler) 플래그를 노드별로 읽기`,
      fn: () => staticCollect.mutateAsync(undefined),
      summarize: (res) => {
        const { changed, errors, components } = res.data;
        const out: RunLogEntry[] = components.map((c): RunLogEntry => ['info', `${c.component} @ ${c.node}${c.version ? ` ${c.version}` : ''} · ${c.changed ? '변경 저장' : '변경 없음'}`]);
        errors.forEach((e) => out.push(['warn', `경고 — ${e}`]));
        out.push([errors.length ? 'warn' : 'info', `완료 — 파드 ${components.length}개 · 변경 ${changed}건 · 경고 ${errors.length}건`]);
        return out;
      },
    });
  };
  /** 「수집」 하나 — 서비스의 수집 방식으로 가른다: K8S API 는 바로(화면 안 실행 로그), SSH 는 수집 모달(자격증명·노드·실행 로그). */
  const collectKinds = useMemo(() => (services.find((x) => x.key === service)?.collectKinds ?? []), [services, service]);
  const collectPlan = collectKinds.map((k) => COLLECT_LABEL[k]).join(' → ');
  const collecting = collectApi.isPending || staticCollect.isPending;
  const onCollect = async () => {
    const sshKind = collectKinds.find((k) => !API_COLLECT.has(k));
    if (sshKind) setModal(sshKind);  // SSH 모달을 먼저 띄우고 K8S API 수집은 뒤에서 진행(로그는 화면 안)
    for (const k of collectKinds) {
      if (k === 'versions') await runApiCollect();
      else if (k === 'static-pods') await runStaticCollect();
    }
  };
  const closeModal = () => { setModal(null); void invalidate(); };

  const latestNo = view?.versions[0]?.versionNo ?? 0;
  const revertName = versionName(revertNo, view?.versions.find((v) => v.versionNo === revertNo)?.versionLabel);
  const onSave = async (note: string, accepted: Record<string, string>) => {
    try {
      const r = await saveMut.mutateAsync({
        baseVersionNo: latestNo, groupId, values: { ...draftValues, ...accepted }, note: note || undefined,
        files: regDraft.filesPayload,
      });
      setSaveOpen(false);
      setDraftScope('');  // 새 버전 기준으로 초안을 다시 잡는다
      setParams({ version: '' });
      toast.success(`${nameOf(r.version)} 로 저장했습니다`, `변경 ${r.changes.length}건 · 노드에는 아직 반영되지 않았습니다`);
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        toast.error('다른 사람이 먼저 저장했습니다', '화면을 새로 읽었습니다. 편집 내용을 확인하고 다시 저장하세요.');
        void viewQ.refetch();
      } else {
        toast.error('저장 실패', saveError(e));
      }
    }
  };

  const onRevert = async () => {
    if (revertNo == null) return;
    try {
      const r = await revertMut.mutateAsync({ versionNo: revertNo, groupId });
      setRevertNo(null);
      setCompareOpen(false);
      setDraftScope('');
      setParams({ version: '' });
      toast.success(`${revertName} 값으로 ${nameOf(r.version)} 을 저장했습니다`, '노드 반영은 적용으로 따로 합니다');
    } catch (e) {
      toast.error('되돌리기 실패', saveError(e));
    }
  };

  const currentGroup = view?.groups.find((g) => g.id === groupId) ?? null;
  const onSaveGroup = async (body: { name: string; nodePattern: string; description: string | null }) => {
    try {
      const g = await groupMut.mutateAsync({ id: groupDialog === 'edit' ? currentGroup?.id : undefined, body });
      setGroupDialog(null);
      if (groupDialog === 'new') afterModalClose(() => setParams({ group: g.id, version: '' }));
      toast.success('노드 그룹을 저장했습니다');
    } catch (e) {
      toast.error('그룹 저장 실패', formatApiError(e));
    }
  };
  const onDeleteGroup = async () => {
    if (!currentGroup) return;
    try {
      await deleteGroupMut.mutateAsync(currentGroup.id);
      setDeleteGroupOpen(false);
      setDraftScope('');
      afterModalClose(() => setParams({ group: '', version: '' }));
      toast.success(`${currentGroup.name} 그룹을 지웠습니다`, '그 노드들은 기본 그룹 값을 따릅니다');
    } catch (e) {
      toast.error('그룹 삭제 실패', formatApiError(e));
    }
  };

  // '확인 필요' = 노드 값이 버전과 다르거나 노드마다 다르거나 의존 규칙 결과가 붙은 항목. '값 없음'만인 항목은 빼고 집계에만 센다.
  const filterCounts = useMemo(() => {
    const all = (view?.sections ?? []).flatMap((sec) => sec.items);
    return {
      all: all.length,
      flagged: all.filter((r) => r.status === 'differs' || r.status === 'mixed' || hasVersionIssue(r) || (hints[r.key]?.length ?? 0) > 0).length,
      edited: all.filter((r) => (draft[r.key] ?? '') !== (initial[r.key] ?? '')).length,
    };
  }, [view, hints, draft, initial]);
  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const isFlagged = (r: ServiceConfigRow) => r.status === 'differs' || r.status === 'mixed' || hasVersionIssue(r) || (hints[r.key]?.length ?? 0) > 0;
    return (view?.sections ?? []).map((s) => ({
      ...s,
      items: s.items.filter((r) => (filter === 'all'
          || (filter === 'flagged' && isFlagged(r))
          || (filter === 'edited' && (draft[r.key] ?? '') !== (initial[r.key] ?? '')))
        && (!q || r.key.toLowerCase().includes(q) || (r.label ?? '').toLowerCase().includes(q))),
    })).filter((s) => s.items.length > 0);
  }, [view, query, filter, hints, draft, initial]);

  const meta = view?.service ?? services.find((s) => s.key === service);
  const counts = view?.counts;
  const isLatest = !view?.version || view.version.versionNo === latestNo;
  const hasBase = groupMode ? view?.defaultVersionNo != null : !!view?.version;
  const editable = canOperate && isLatest && hasBase;
  const lockReason = !canOperate ? withHint('편집')
    : !hasBase ? '아직 수집된 현재 값이 없습니다 — 「수집」으로 읽어 오면 기준 버전(가져옴)이 자동으로 생깁니다'
      : !isLatest ? '이전 버전을 보는 중입니다 — 최신 버전에서 편집하세요' : undefined;
  const scopeLabel = `${meta?.label ?? service} · ${view?.group.name ?? '기본'}`;
  const groupOptions = useMemo(() => {
    if (!view || !view.service.groupSupported) return null;
    return [['', `기본 (${view.defaultNodes.length})`] as const, ...view.groups.map((g) => [g.id, `${g.name} (${g.nodes.length})`] as const)];
  }, [view]);

  const groupBar = view && groupOptions ? (
<div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center text-xs text-muted-foreground">노드 그룹
                          <InfoHint text="노드는 위쪽 그룹부터 처음 일치한 그룹 하나에만 속한다. 어느 그룹에도 없으면 기본 그룹. 그룹 화면에서는 재정의할 값만 저장하고 나머지는 기본 그룹 값을 따른다." label="노드 그룹" />
                        </span>
                        <SegTabs label="노드 그룹" value={groupId ?? ''} options={groupOptions}
                          onChange={(g) => guard(() => setParams({ group: g, version: '' }))} />
                        <Button size="sm" variant="outline" disabled={!canOperate} onClick={() => setGroupDialog('new')}
                          title={withHint('노드 그룹 추가')} aria-label={ariaWithHint('노드 그룹 추가')}>
                          <Plus /> 그룹
                        </Button>
                        {currentGroup && (
                          <>
                            <Button size="sm" variant="outline" disabled={!canOperate} onClick={() => setGroupDialog('edit')}
                              title={withHint('그룹 편집')} aria-label={ariaWithHint(`${currentGroup.name} 그룹 편집`)}><Pencil /></Button>
                            <Button size="sm" variant="outline" disabled={!canOperate} onClick={() => setDeleteGroupOpen(true)}
                              title={withHint('그룹 삭제')} aria-label={ariaWithHint(`${currentGroup.name} 그룹 삭제`)}><Trash2 /></Button>
                            <span className="text-xs text-muted-foreground font-mono">{currentGroup.nodePattern}</span>
                          </>
                        )}
                      </div>
  ) : null;

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => guard(() => setSelectedCluster(id ?? ''))} iconOnly />
        <div className="flex-1 min-w-0">
          <PageHeader
            icon={Layers}
            title="서비스 구성"
            titleExtra={clusterName ? <span className="text-sm text-muted-foreground">— <span className="font-medium text-foreground">{clusterName}</span></span> : undefined}
            className="mb-3"
          />
          {clustersLoading || servicesQ.isLoading ? <LoadingState /> : !clusterId ? <SelectClusterEmptyState /> : (
            <MacCard bodyPadding="p-0" className="flex gap-0 min-h-[480px]">
              <ServiceConfigRail services={services} selected={service} levels={railLevels}
                onSelect={(key) => guard(() => { setParams({ service: key, version: '', group: '' }); setQuery(''); })} />
              <main className="flex-1 min-w-0 p-4 pb-0 space-y-3 flex flex-col">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="inline-flex items-center gap-1 text-lg font-semibold text-foreground">
                    {meta?.label ?? service}
                    {meta?.description && <InfoHint text={meta.description} label={`${meta.label} 설명`} side="bottom" />}
                  </h2>
                  <VersionChip data={versionsQ.data} />
                  <SegTabs mode="tabs" label="서비스 보기" value={tab} onChange={setTab}
                    options={[
                      ['config', '설정'] as const,
                      ['nodes', service === 'cilium' ? '적용' : '노드'] as const,
                      ['history', '수집 이력'] as const,
                      ...(service === 'nic' ? [['state', '상태'] as const] : []),
                      ...(service === 'containerd' ? [['registry', '레지스트리', '/etc/containerd/certs.d 아래 레지스트리별 hosts.toml(미러·인증서) — 수집·비교·버전·적용'] as const] : []),
                      ['versions', '버전'] as const,
                      ['summary', '요약'] as const,
                    ]} />
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {view && view.versions.length > 0 && (
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">버전
                        <select value={view.version?.versionNo ?? ''} aria-label="설정 버전"
                          onChange={(e) => {
                            const no = Number(e.target.value);
                            const picked = view.versions.find((v) => v.versionNo === no);
                            guard(() => setParams({ version: no === latestNo ? '' : (picked?.versionLabel ?? String(no)) }));
                          }}
                          className="px-2 py-1 text-sm rounded-xl border border-border bg-card text-foreground">
                          {view.versions.map((v) => (
                            <option key={v.id} value={v.versionNo}>{nameOf(v)} · {STATUS_LABEL[v.status] ?? v.status}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {view && view.versions.length > 1 && (
                      <Button size="sm" variant="outline" onClick={() => setCompareOpen(true)} title="두 버전의 값 차이" aria-label="버전 비교">
                        <GitCompare /> 비교
                      </Button>
                    )}
                    <Button size="sm" disabled={!canOperate || collecting || collectKinds.length === 0} onClick={() => { void onCollect(); }}
                      title={withHint(`현재 값 수집 — ${collectPlan || '수집 방식 없음'} (노드 설정은 바꾸지 않는다)`)}
                      aria-label={ariaWithHint('수집')}>
                      <RefreshCw className={collecting ? 'animate-spin' : undefined} /> {collecting ? '수집 중…' : '수집'}
                    </Button>
                    <span className="text-xs text-muted-foreground whitespace-nowrap">{lastCollectedText(view)}</span>
                    <MoreMenu serviceLabel={meta?.label ?? service} onSettings={() => setSettingsOpen(true)} onCatalog={() => setCatalogOpen(true)} />
                  </div>
                </div>

                <ExecLogPanel collect={runLog} apply={applyLog} tab={logTab} onTabChange={setLogTab} show={showLog} onShowChange={setShowLog} />

                {(applyStreaming || applyRunId || applyResult) && (
                  <ApplyRunPanel hideLog title={applyTitle} runLog={applyLog} showLog={showLog} onShowLogChange={setShowLog}
                    run={applyRun} streaming={applyStreaming} canStop={canOperate} stopHint={withHint('중지')}
                    stopping={stopMut.isPending}
                    onStop={() => { if (applyRunId) stopMut.mutate(applyRunId, { onError: (e) => toast.error('중지 요청 실패', formatApiError(e)) }); }}
                    onClose={() => { setApplyRunId(null); setApplyResult(null); applyLog.clear(); }} />
                )}

                {(tab === 'history' || tab === 'config' || tab === 'registry') && groupBar}

                {tab === 'nodes' ? (
                  <NodesView clusterId={clusterId} service={service} serviceLabel={meta?.label ?? service}
                    groupId={groupId} groupName={view?.group.name ?? '기본'}
                    latestVersionNo={view?.versions[0]?.versionNo ?? null}
                    latestVersionLabel={view?.versions[0] ? nameOf(view.versions[0]) : null}
                    canOperate={canOperate} operateHint={withHint} busy={applyStreaming}
                    disabledReason={!APPLY_SUPPORTED.has(service) ? notSupported(meta?.label ?? service)
                      : dirty ? '설정 탭에 저장하지 않은 편집이 있습니다 — 먼저 저장하세요' : undefined}
                    onApply={(nodes) => {
                      const vno = view?.versions[0]?.versionNo;
                      if (!vno) return;
                      setApplyTarget(nodes ? { versionNo: vno, groupId, nodes } : null);
                      setApplyOpen(true);
                    }}
                    onRestart={(nodes) => setRestartNodes(nodes)}
                    onSwitchGroup={(g) => guard(() => setParams({ group: g ?? '', version: '' }))} />
                ) : tab === 'history' ? (
                  <CollectHistoryView clusterId={clusterId} service={service} serviceLabel={meta?.label ?? service}
                    groupId={groupId} groupName={view?.group.name ?? '기본'} canOperate={canOperate} operateHint={withHint('원복')}
                    onRestored={() => { setDraftScope(''); setParams({ version: '' }); setTab('nodes'); }} />
                ) : tab === 'state' && service === 'nic' ? (
                  <NicStatusView clusterId={clusterId} isAdmin={isAdmin} embedded />
                ) : tab === 'versions' ? (
                  <ComponentVersionsView data={versionsQ.data} isLoading={versionsQ.isLoading} error={versionsQ.error}
                    onRetry={() => { void versionsQ.refetch(); }}
                    onCollect={() => { if (service === 'nic') setModal('nic'); else void (STATIC_POD_SERVICES.has(service) ? runStaticCollect() : runApiCollect()); }}
                    collectLabel={service === 'nic' ? 'SSH' : STATIC_POD_SERVICES.has(service) ? 'K8S API · 정적 파드' : 'K8S API'}
                    collecting={collectApi.isPending || staticCollect.isPending}
                    canCollect={canOperate}
                    collectHint={withHint('구성 요소 버전을 다시 수집 — 노드 설정은 바꾸지 않는다')} />
                ) : tab === 'summary' ? (
                  statusQ.isLoading && !status ? <LoadingState /> : statusQ.isError ? (
                    <ErrorState error={statusQ.error} title="서비스 상태를 불러오지 못했습니다" onRetry={() => { void statusQ.refetch(); }} />
                  ) : status ? (
                    <ServiceSummary status={status} clusterId={clusterId}
                      hasAgentData={(view?.sources ?? []).some((src) => src.component.startsWith('node_params:'))}
                      canApply={canOperate && APPLY_SUPPORTED.has(service) && !applyStreaming && !dirty}
                      applyHint={dirty ? '저장하지 않은 편집이 있습니다 — 먼저 저장하세요' : withHint('기준 버전 다시 적용')}
                      changesHref={changesHref} onReapply={reapply} onOpenHistory={() => setHistoryOpen(true)}
                      versionLine={versionLine} />
                  ) : null
                ) : viewQ.isLoading && !view ? <LoadingState /> : viewQ.isError ? (
                  <ErrorState error={viewQ.error} title="설정을 불러오지 못했습니다" onRetry={() => { void viewQ.refetch(); }} />
                ) : view ? (
                  <>
                    <p className="text-xs text-muted-foreground">
                      {groupMode ? `이 그룹 노드 ${view.nodes.length}개` : `기본 그룹 노드 ${view.nodes.length}개`} · 현재 값 출처: {sourceSummary(view)}
                    </p>

                    {!groupMode && !view.version && (
                      <EmptyState
                        title="아직 수집된 현재 값이 없습니다"
                        description={`「수집」으로 ${meta?.label ?? service} 현재 값을 읽어 오면 그 값이 기준 버전(가져옴)이 됩니다. 노드 설정은 바꾸지 않습니다.`}
                      >
                        <Button size="sm" disabled={!canOperate || collecting || collectKinds.length === 0} onClick={() => { void onCollect(); }}
                          title={withHint(collectPlan)} aria-label={ariaWithHint('수집')}><RefreshCw /> 수집</Button>
                      </EmptyState>
                    )}

                    {status && (
                      <DriftBanner status={status} groupId={groupId}
                        canApply={canOperate && APPLY_SUPPORTED.has(service) && !applyStreaming && !dirty}
                        applyHint={dirty ? '저장하지 않은 편집이 있습니다 — 먼저 저장하세요' : withHint('기준 버전 다시 적용')}
                        onShowSummary={() => setTab('summary')} onReapply={(nodes) => reapply(groupId, nodes)} />
                    )}

                    {view.pending && view.pending.count > 0 && (
                      <MacCard
                        title={`저장됨 · 미적용 ${view.pending.count}건`}
                        titleExtra={<InfoHint label="미적용" text={`저장된 값은 아직 노드에 반영되지 않았다. 노드 상태는 '버전과 다름' 으로 보이고, ${service === 'cilium' ? '적용' : '노드'} 탭에서 대상을 골라 반영한다.${!APPLY_SUPPORTED.has(service) ? ` ${meta?.label ?? service} 은(는) 적용을 지원하지 않는다.` : ''}`} />}
                        actions={(
                          <>
                            <Button size="sm" variant="outline" onClick={() => setCompareOpen(true)}>변경 보기</Button>
                            <Button size="sm" disabled={!APPLY_SUPPORTED.has(service)} onClick={() => setTab('nodes')}
                              title={!APPLY_SUPPORTED.has(service) ? notSupported(meta?.label ?? service) : `${service === 'cilium' ? '적용' : '노드'} 탭에서 대상을 골라 적용`}>
                              {service === 'cilium' ? '적용 탭으로' : '노드 탭에서 적용'}
                            </Button>
                          </>
                        )}
                      >
                        <p className="text-sm text-muted-foreground">
                          {versionName(view.pending.versionNo, view.pending.versionLabel)}{view.pending.createdBy ? ` · ${view.pending.createdBy}` : ''}{view.pending.createdAt ? ` · ${formatRelativeTime(view.pending.createdAt)}` : ''}{view.pending.note ? ` · ${view.pending.note}` : ''}
                        </p>
                      </MacCard>
                    )}

                    {view.version && view.version.versionNo !== latestNo && (
                      <p className="text-xs text-status-warning">{nameOf(view.version)} 을(를) 보는 중 — 편집은 최신 {nameOf(view.versions[0])} 에서 한다.</p>
                    )}

                    {tab === 'registry' ? (
                      <RegistryHostsPanel registry={view.registry} draft={regDraft} groupMode={groupMode} editable={editable}
                        lockReason={lockReason ?? null} versionLabel={view.version ? nameOf(view.version) : '버전'} nodeCount={view.nodes.length} />
                    ) : (<>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="키·설명 검색" aria-label="설정 키 검색"
                          className="pl-8 pr-2.5 py-1 text-sm rounded-xl border border-border bg-card focus:outline-none focus:ring-1 focus:ring-primary" />
                      </div>
                      <SegTabs label="표시 범위" value={filter} onChange={setFilter}
                        options={[
                          ['all', `전체 ${filterCounts.all}`, '이 범위의 관리 대상 설정 전부.'],
                          ['flagged', filterCounts.flagged ? `확인 필요 ${filterCounts.flagged}` : '확인 필요',
                            "노드 값이 버전과 다르거나 노드마다 다르거나, 의존 규칙(권장·필수·영향)이 걸린 항목. 아무 노드도 보고하지 않은 '값 없음' 은 오른쪽 집계에만 센다."],
                          ['edited', filterCounts.edited ? `편집 항목 ${filterCounts.edited}` : '편집 항목',
                            '아직 저장하지 않은 초안에서 값을 바꾼 항목. 저장하거나 변경을 취소하면 비워진다.'],
                        ] as const} />
                      {counts && (
                        <span className="text-xs text-muted-foreground">
                          항목 {counts.items}
                          {' · '}<span className={counts.mixed ? 'font-semibold text-status-warning' : undefined}>노드 간 다름 {counts.mixed}</span>
                          {' · '}<span className={counts.differs ? 'font-semibold text-status-warning' : undefined}>버전과 다름 {counts.differs}</span>
                          {' · '}값 없음 {counts.unknown}
                          {counts.notApplicable ? ` · 이 버전에 없음 ${counts.notApplicable}` : ''}
                        </span>
                      )}
                    </div>

                    {unplaced.length > 0 && (
                      <ul className="text-xs text-muted-foreground list-disc pl-5">
                        {unplaced.map((r) => <li key={r.ruleId}>{r.reason}</li>)}
                      </ul>
                    )}

                    {sections.length === 0 ? (
                      <EmptyState compact title={filter === 'flagged' ? '확인 필요 항목 없음' : filter === 'edited' ? '편집 항목 없음' : '조건에 맞는 설정 없음'} />
                    ) : (
                      <ServiceConfigSections sections={sections} groupMode={groupMode}
                        versionLabel={view.version ? nameOf(view.version) : '버전 없음'}
                        editable={editable} lockReason={lockReason} initial={initial} draft={draft} hints={hints}
                        onChange={(k, v) => setDraft((d) => ({ ...d, [k]: v }))}
                        signals={signalMap} signalHref={service === 'linux' ? (k) => changesHref(k) : undefined} />
                    )}
                    </>)}

                    <div className="sticky bottom-0 -mx-4 mt-auto flex flex-wrap items-center gap-3 px-4 py-3 border-t border-border bg-card">
                      {dirty ? (
                        <>
                          <span className="text-sm font-semibold text-foreground">변경 {allChanges.length}건</span>
                          <span className="text-xs text-muted-foreground">
                            {regDraft.changes.length > 0 && `certs.d ${regDraft.changes.length}건 · `}
                            {evalQ.isFetching ? '의존 관계 확인 중…' : `의존 제안 ${recommends}건${blocking ? ` · 필수 조건 위반 ${blocking}건` : ''}`} · {scopeLabel}
                          </span>
                          {regDraft.problems.length > 0 && (
                            <span className="text-xs text-status-critical" role="alert">{regDraft.problems[0]}{regDraft.problems.length > 1 ? ` 외 ${regDraft.problems.length - 1}건` : ''}</span>
                          )}
                          <Button size="sm" variant="outline" className="ml-auto" onClick={() => { setDraft(initial); regDraft.reset(); }}>변경 취소</Button>
                          <Button size="sm" disabled={!editable || regDraft.problems.length > 0} onClick={() => setSaveOpen(true)}
                            title={regDraft.problems.length ? 'certs.d 입력을 먼저 고치세요' : withHint('저장 전 확인')} aria-label={ariaWithHint('저장')}>저장…</Button>
                        </>
                      ) : (
                        editable ? (
                          <span className="inline-flex items-center text-xs text-muted-foreground">저장
                            <InfoHint label="저장" text="값을 바꾸면 여기에 변경 건수와 저장 버튼이 나온다. 저장은 새 설정 버전을 만들 뿐 노드는 그대로이고, 노드 반영은 적용으로 따로 한다." />
                          </span>
                        ) : <span className="text-xs text-muted-foreground">{lockReason ?? ''}</span>
                      )}
                    </div>
                  </>
                ) : null}
              </main>
            </MacCard>
          )}
        </div>
      </PageShell>

      <EtcdSystemdModal open={modal === 'etcd-systemd'} clusterId={clusterId} clusterName={clusterName} onClose={closeModal} />
      <KubeletConfigCollectModal open={modal === 'kubelet-config'} clusterId={clusterId} clusterName={clusterName} onClose={closeModal} />
      <KernelParamsCollectModal open={modal === 'kernel-params'} clusterId={clusterId} clusterName={clusterName} onClose={closeModal} />
      <NicCollectModal open={modal === 'nic'} clusterId={clusterId} clusterName={clusterName} onClose={closeModal} />
      <ContainerdConfigCollectModal open={modal === 'containerd-config'} clusterId={clusterId} clusterName={clusterName}
        onClose={closeModal} onCollected={() => { void invalidate(); }} />
      <SaveVersionDialog
        open={saveOpen}
        scopeLabel={scopeLabel}
        changes={allChanges}
        results={results}
        evaluating={evalQ.isFetching}
        busy={saveMut.isPending}
        onClose={() => setSaveOpen(false)}
        onSave={(note, accepted) => { void onSave(note, accepted); }}
      />
      {view && (
        <VersionCompareDialog
          open={compareOpen}
          clusterId={clusterId}
          service={service}
          groupId={groupId}
          versions={view.versions}
          initialA={view.pending?.baselineVersionNo ?? view.versions[1]?.versionNo ?? view.versions[0]?.versionNo ?? null}
          initialB={view.versions[0]?.versionNo ?? null}
          canRevert={canOperate}
          revertHint={withHint('되돌리기')}
          onClose={() => setCompareOpen(false)}
          onRevert={(no) => setRevertNo(no)}
        />
      )}
      <ConfirmDialog
        open={revertNo != null}
        title={`${revertName} 값으로 되돌리기`}
        description={`${revertName} 의 값으로 새 버전(이름은 저장 시각)을 저장합니다. 편집 중인 내용은 버려지고, 노드 반영은 적용으로 따로 합니다.`}
        confirmLabel="새 버전으로 저장"
        busy={revertMut.isPending}
        onConfirm={() => { void onRevert(); }}
        onCancel={() => setRevertNo(null)}
      />
      {view && (
        <GroupDialog
          open={groupDialog != null}
          group={groupDialog === 'edit' ? currentGroup : null}
          allNodes={view.allNodes}
          busy={groupMut.isPending}
          onClose={() => setGroupDialog(null)}
          onSave={(body) => { void onSaveGroup(body); }}
        />
      )}
      <ConfirmDialog
        open={deleteGroupOpen}
        danger
        title={`${currentGroup?.name ?? ''} 그룹 삭제`}
        description="그룹과 그 그룹의 재정의 버전을 지웁니다. 그 노드들은 기본 그룹 값을 따르게 됩니다(노드 반영은 적용으로 따로)."
        confirmLabel="삭제"
        busy={deleteGroupMut.isPending}
        onConfirm={() => { void onDeleteGroup(); }}
        onCancel={() => setDeleteGroupOpen(false)}
      />
      {view && (
        <ApplyDialog open={applyOpen} clusterId={clusterId} service={service} serviceLabel={meta?.label ?? service}
          groupId={applyTarget ? applyTarget.groupId : groupId} versionNo={applyTarget?.versionNo ?? view.version?.versionNo ?? null}
          initialNodes={applyTarget?.nodes ?? null}
          driftRows={applyTarget?.drift ? (status?.drift.rows ?? []).filter((r) => (r.groupId ?? null) === applyTarget.groupId) : null}
          showLog={showLog} onShowLogChange={setShowLog}
          onClose={() => { setApplyOpen(false); setApplyTarget(null); }} onStart={(req) => { setApplyTarget(null); startApply(req); }} />
      )}
      <RestartDialog open={restartNodes != null} service={service} serviceLabel={meta?.label ?? service}
        nodes={restartNodes ?? []} totalNodes={view?.allNodes.length ?? 0}
        showLog={showLog} onShowLogChange={setShowLog}
        onClose={() => setRestartNodes(null)} onStart={startRestart} />
      <ApplyHistoryDialog open={historyOpen} clusterId={clusterId} service={service} serviceLabel={meta?.label ?? service}
        onClose={() => setHistoryOpen(false)} />
      <CatalogDialog open={catalogOpen} isAdmin={isAdmin} service={service} serviceLabel={meta?.label ?? service}
        detectedVersion={view?.componentVersion?.cluster} onClose={() => setCatalogOpen(false)} />
      <ApplySettingsDialog open={settingsOpen} isAdmin={isAdmin} service={service} serviceLabel={meta?.label ?? service} onClose={() => setSettingsOpen(false)} />
      <ConfirmDialog
        open={discard != null}
        title="저장하지 않은 변경을 버릴까요?"
        description={`편집한 ${allChanges.length}건이 사라집니다.`}
        confirmLabel="버리고 이동"
        onConfirm={() => { const go = discard; setDiscard(null); setDraftScope(''); if (go) afterModalClose(go); }}
        onCancel={() => setDiscard(null)}
      />
    </div>
  );
}
