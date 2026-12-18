import {
  useEffect, useId, useMemo, useRef, useState,
  type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode,
} from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, RefreshCw, Server } from 'lucide-react';
import type { Cluster, ClusterManageUpdate } from '@/types';
import { clustersApi } from '@/services/api';
import { useClusters } from '@/hooks/useCluster';
import { useClusterStore } from '@/stores/clusterStore';
import { useQueryClient } from '@tanstack/react-query';
import { useOperationLevels } from '@/hooks/useOperationLevels';
import { ConfirmDialog, Skeleton, useToast, EmptyState, InfoHint, PageHeader, PageShell } from '@/components/common';
import { SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { formatApiError, cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

const TABS = [
  { id: 'node',    label: '노드' },
  { id: 'network', label: '네트워크' },
  { id: 'extra',   label: '기타' },
] as const;

type TabId = 'node' | 'network' | 'extra';

// ── 입력 형식 검증 (D-033) ───────────────────────────────────────────────────
// 전부 "값이 있을 때만" 검사한다 — 빈 값은 해제(null)로 정상 처리되므로 통과시킨다.
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const MAC_RE = /^(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/;

function isIpv4(v: string): boolean {
  return IPV4_RE.test(v) && v.split('.').every((o) => Number(o) <= 255);
}
function isCidr(v: string): boolean {
  const parts = v.split('/');
  if (parts.length !== 2) return false;
  const [ip, prefix] = parts;
  return /^\d{1,2}$/.test(prefix) && Number(prefix) <= 32 && isIpv4(ip);
}
/** bond NIC 는 `10.0.0.1` 과 `10.0.0.1/24` 를 모두 허용한다. */
function isIpOrCidr(v: string): boolean {
  return v.includes('/') ? isCidr(v) : isIpv4(v);
}

/** 검증 대상 필드 → 소속 탭. 오류 시 해당 탭으로 자동 전환하기 위한 맵. */
const FIELD_TAB: Record<string, TabId> = {
  bond0Ip: 'node', bond0Mac: 'node', bond1Ip: 'node', bond1Mac: 'node', asNumber: 'node',
  cidr: 'network', firstHost: 'network', lastHost: 'network',
  podCidr: 'network', podFirstHost: 'network', podLastHost: 'network',
  svcCidr: 'network', svcFirstHost: 'network', svcLastHost: 'network',
  trendNodeLabel: 'extra',
};

/** Prometheus 라벨 이름 형식 — 서버 `TREND_NODE_LABEL_PATTERN` 과 같다 (D-185). */
const TREND_NODE_LABEL_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export function ClusterMetaFormPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // D-032: 이전엔 반환값을 버려 isLoading/isError 를 쓰지 않아, 목록이 도착하기 전에
  // 빈 폼이 그대로 렌더되고(입력 시 hydration 이 덮어씀) 저장은 무반응이었다.
  const { isLoading: clustersLoading, isError: clustersError, refetch: refetchClusters } = useClusters();
  const { clusters } = useClusterStore();
  const cluster: Cluster | undefined = clusters.find((c) => c.id === id);
  const { data: opsLevels = [] } = useOperationLevels();

  const [region, setRegion]             = useState('');
  const [operationLevel, setLevel]      = useState('');
  const [nodeCount, setNodeCount]       = useState('');
  const [maxPod, setMaxPod]             = useState('');
  const [hostname, setHostname]         = useState('');
  const [cidr, setCidr]                 = useState('');
  const [internalIps, setInternalIps]   = useState('');
  const [firstHost, setFirstHost]       = useState('');
  const [lastHost, setLastHost]         = useState('');
  const [podCidr, setPodCidr]           = useState('');
  const [podFirstHost, setPodFirstHost] = useState('');
  const [podLastHost, setPodLastHost]   = useState('');
  const [svcCidr, setSvcCidr]           = useState('');
  const [svcFirstHost, setSvcFirst]     = useState('');
  const [svcLastHost, setSvcLast]       = useState('');
  const [bond0Ip, setBond0Ip]           = useState('');
  const [bond0Mac, setBond0Mac]         = useState('');
  const [bond1Ip, setBond1Ip]           = useState('');
  const [bond1Mac, setBond1Mac]         = useState('');
  const [ciliumConfig, setCilium]       = useState('');
  const [description, setDescription]   = useState('');
  const [bgpEnabled, setBgpEnabled]     = useState(false);
  const [asNumber, setAsNumber]         = useState('');
  const [prometheusUrl, setPrometheusUrl] = useState('');
  const [prometheusEnabled, setPrometheusEnabled] = useState(false);
  const [trendNodeLabel, setTrendNodeLabel] = useState('');
  const [alertmanagerUrl, setAlertmanagerUrl] = useState('');
  const [observabilityMode, setObservabilityMode] = useState<'pull' | 'push'>('pull');
  const [observabilityEnabled, setObservabilityEnabled] = useState(false);
  const [saving, setSaving]             = useState(false);
  const [error, setError]               = useState('');
  const [fieldErrors, setFieldErrors]   = useState<Record<string, string>>({});
  // D-039: 이전엔 boolean 이라, 라우트 재사용(`/A/edit` → `/B/edit`)시 재하이드레이션이
  // 일어나지 않아 A 의 값으로 B 를 저장할 수 있었다. 하이드레이션한 클러스터 id 를 기억한다.
  const [hydratedId, setHydratedId]     = useState<string | null>(null);
  const toast = useToast();

  // D-038: 활성 탭을 URL(`?tab=`)에 보존 — 새로고침·공유·저장 실패 후에도 작업 탭 유지.
  // `replace: true` 로 써서 탭 전환이 히스토리에 쌓이지 않게 한다(전역 뒤로가기가
  // 탭 이동을 되짚지 않도록 — D-029 연계).
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tab: TabId = TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : 'node';
  const setTab = (next: TabId) => {
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', next);
    setSearchParams(sp, { replace: true });
  };

  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;

  // D-037: 미저장 변경 감지용 기준 스냅샷. 키 순서에 의존하지 않도록 정렬 후 직렬화.
  const baselineRef = useRef<string | null>(null);
  const serialize = (o: Record<string, string | boolean>) =>
    JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));

  useEffect(() => {
    if (!cluster || hydratedId === cluster.id) return;
    // 폼 상태와 기준 스냅샷을 같은 객체 하나에서 만들어 둘이 어긋나지 않게 한다.
    const next = {
      region: cluster.region ?? '',
      operationLevel: cluster.operationLevel ?? '',
      nodeCount: cluster.nodeCount?.toString() ?? '',
      maxPod: cluster.maxPod?.toString() ?? '',
      hostname: cluster.hostname ?? '',
      cidr: cluster.cidr ?? '',
      internalIps: cluster.internalIps ?? '',
      firstHost: cluster.firstHost ?? '',
      lastHost: cluster.lastHost ?? '',
      podCidr: cluster.podCidr ?? '',
      podFirstHost: cluster.podFirstHost ?? '',
      podLastHost: cluster.podLastHost ?? '',
      svcCidr: cluster.svcCidr ?? '',
      svcFirstHost: cluster.svcFirstHost ?? '',
      svcLastHost: cluster.svcLastHost ?? '',
      bond0Ip: cluster.bond0Ip ?? '',
      bond0Mac: cluster.bond0Mac ?? '',
      bond1Ip: cluster.bond1Ip ?? '',
      bond1Mac: cluster.bond1Mac ?? '',
      ciliumConfig: cluster.ciliumConfig ?? '',
      description: cluster.description ?? '',
      bgpEnabled: cluster.bgpEnabled ?? false,
      asNumber: cluster.asNumber ?? '',
      prometheusUrl: cluster.prometheusUrl ?? '',
      prometheusEnabled: cluster.prometheusEnabled ?? false,
      trendNodeLabel: cluster.trendNodeLabel ?? '',
      alertmanagerUrl: cluster.alertmanagerUrl ?? '',
      observabilityMode: (cluster.observabilityMode ?? 'pull') as 'pull' | 'push',
      observabilityEnabled: cluster.observabilityEnabled ?? false,
    };
    setRegion(next.region);
    setLevel(next.operationLevel);
    setNodeCount(next.nodeCount);
    setMaxPod(next.maxPod);
    setHostname(next.hostname);
    setCidr(next.cidr);
    setInternalIps(next.internalIps);
    setFirstHost(next.firstHost);
    setLastHost(next.lastHost);
    setPodCidr(next.podCidr);
    setPodFirstHost(next.podFirstHost);
    setPodLastHost(next.podLastHost);
    setSvcCidr(next.svcCidr);
    setSvcFirst(next.svcFirstHost);
    setSvcLast(next.svcLastHost);
    setBond0Ip(next.bond0Ip);
    setBond0Mac(next.bond0Mac);
    setBond1Ip(next.bond1Ip);
    setBond1Mac(next.bond1Mac);
    setCilium(next.ciliumConfig);
    setDescription(next.description);
    setBgpEnabled(next.bgpEnabled);
    setAsNumber(next.asNumber);
    setPrometheusUrl(next.prometheusUrl);
    setPrometheusEnabled(next.prometheusEnabled);
    setTrendNodeLabel(next.trendNodeLabel);
    setAlertmanagerUrl(next.alertmanagerUrl);
    setObservabilityMode(next.observabilityMode);
    setObservabilityEnabled(next.observabilityEnabled);
    baselineRef.current = serialize(next);
    setFieldErrors({});
    setError('');
    setHydratedId(cluster.id);
  }, [cluster, hydratedId]);

  // ── D-037: 미저장 변경 감지 ────────────────────────────────────────────────
  const snapshot = useMemo(() => ({
    region, operationLevel, nodeCount, maxPod, hostname, cidr, internalIps,
    firstHost, lastHost, podCidr, podFirstHost, podLastHost,
    svcCidr, svcFirstHost, svcLastHost,
    bond0Ip, bond0Mac, bond1Ip, bond1Mac,
    ciliumConfig, description, bgpEnabled, asNumber, prometheusUrl, prometheusEnabled,
    trendNodeLabel, alertmanagerUrl, observabilityMode, observabilityEnabled,
  }), [
    region, operationLevel, nodeCount, maxPod, hostname, cidr, internalIps,
    firstHost, lastHost, podCidr, podFirstHost, podLastHost,
    svcCidr, svcFirstHost, svcLastHost,
    bond0Ip, bond0Mac, bond1Ip, bond1Mac,
    ciliumConfig, description, bgpEnabled, asNumber, prometheusUrl, prometheusEnabled,
    trendNodeLabel, alertmanagerUrl, observabilityMode, observabilityEnabled,
  ]);
  const isDirty = baselineRef.current !== null && serialize(snapshot) !== baselineRef.current;

  // 새로고침·탭 닫기는 브라우저 기본 경고로 막는다. (앱 내 사이드바 이동은 선언형
  // BrowserRouter 라 `useBlocker` 를 쓸 수 없어 차단 대상이 아니다 — DESIGN.md D-037 참고)
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const [leaveOpen, setLeaveOpen] = useState(false);
  /** 목록으로 나가기 — 미저장 변경이 있으면 확인을 받는다. */
  const requestLeave = () => {
    if (isDirty) setLeaveOpen(true);
    else navigate('/cluster-manage');
  };

  // ── D-032: 로딩/에러/미발견 3분기 — 데이터가 확정되기 전엔 폼을 렌더하지 않는다 ──
  const shell = (children: ReactNode) => (
    <div className="app-min-h-screen bg-background">
      <PageShell density="doc">{children}</PageShell>
    </div>
  );

  // `clusters.length === 0` 를 로딩 신호로 쓰면 "등록된 클러스터 0개"일 때 skeleton 이
  // 영원히 남는다. 로딩 여부는 쿼리 상태(isLoading)만 신뢰한다.
  if (!cluster && clustersLoading && !clustersError) {
    // 아직 목록을 못 받은 상태. 빈 폼 대신 실제 폼 구조를 흉내낸 skeleton 을 보여 준다.
    return shell(
      <div aria-busy="true" aria-label="클러스터 정보 불러오는 중">
        <div className="flex items-center gap-3 mb-6">
          <Skeleton height={32} width={32} />
          <div className="space-y-1.5">
            <Skeleton height={18} width={180} />
            <Skeleton height={12} width={120} />
          </div>
        </div>
        <MacCard title="클러스터 정보" bodyPadding="p-6" className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[...Array(3)].map((_, i) => <Skeleton key={i} height={38} />)}
          </div>
          <Skeleton height={34} width="45%" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[...Array(4)].map((_, i) => <Skeleton key={i} height={38} />)}
          </div>
        </MacCard>
      </div>,
    );
  }

  if (!cluster && clustersError) {
    return shell(
      <div className="text-center py-20">
        <AlertTriangle className="w-12 h-12 mx-auto mb-4 text-status-critical" />
        <p className="font-medium mb-1">클러스터 목록을 불러오지 못했습니다.</p>
        <p className="text-sm text-muted-foreground mb-4">
          네트워크 또는 서버 상태를 확인한 뒤 다시 시도해 주세요.
        </p>
        <div className="flex items-center justify-center gap-2">
          <Button type="button" onClick={() => refetchClusters()}>
            <RefreshCw className="w-3.5 h-3.5" /> 다시 시도
          </Button>
          <Button type="button" variant="secondary" onClick={() => navigate('/cluster-manage')}>
            클러스터 목록으로
          </Button>
        </div>
      </div>,
    );
  }

  if (!cluster) {
    return shell(
      <EmptyState
        icon={Server}
        title="클러스터를 찾을 수 없습니다."
        description="삭제됐거나 주소가 잘못됐을 수 있습니다."
        action={{ label: '클러스터 목록으로', onClick: () => navigate('/cluster-manage') }}
      />,
    );
  }

  // 입력은 표준 라운딩 `rounded-xl` (버튼/입력 규격, CLAUDE.md UI 컨벤션) — D-035
  const ic = cn(fieldClass, 'w-full h-8 px-3 text-sm');

  // 탭 좌우/Home/End 키 이동 — WAI-ARIA tabs 패턴 (D-036)
  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    const n = TABS.length;
    let next: number;
    if (e.key === 'ArrowRight') next = (idx + 1) % n;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    else return;
    e.preventDefault();
    setTab(TABS[next].id);
    document.getElementById(f(`tab-${TABS[next].id}`))?.focus();
  };

  // 검증 실패 필드 강조 + 인라인 사유 (D-033)
  const invalidCls = (k: string) =>
    fieldErrors[k] ? ' border-status-critical focus:ring-status-critical' : '';
  const fieldMsg = (k: string) =>
    fieldErrors[k] ? <p className="mt-1 text-xs text-status-critical">{fieldErrors[k]}</p> : null;

  /** 빈 입력을 `null` 로 — 값 해제가 서버에 반영되도록 (D-031). */
  const orNull = (v: string) => v.trim() || null;

  /** 값이 있을 때만 형식 검증. 반환값이 비어 있으면 통과. (D-033) */
  const validate = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    const checkAll = (
      entries: [string, string][],
      ok: (v: string) => boolean,
      message: string,
    ) => {
      for (const [key, raw] of entries) {
        const v = raw.trim();
        if (v && !ok(v)) errs[key] = message;
      }
    };

    checkAll(
      [['cidr', cidr], ['podCidr', podCidr], ['svcCidr', svcCidr]],
      isCidr,
      'CIDR 형식이 아닙니다 (예: 10.244.0.0/16)',
    );
    checkAll(
      [
        ['firstHost', firstHost], ['lastHost', lastHost],
        ['podFirstHost', podFirstHost], ['podLastHost', podLastHost],
        ['svcFirstHost', svcFirstHost], ['svcLastHost', svcLastHost],
      ],
      isIpv4,
      'IPv4 주소 형식이 아닙니다 (예: 10.244.0.1)',
    );
    checkAll(
      [['bond0Ip', bond0Ip], ['bond1Ip', bond1Ip]],
      isIpOrCidr,
      'IPv4 주소 또는 CIDR 형식이 아닙니다 (예: 192.168.0.10 또는 192.168.0.10/24)',
    );
    checkAll(
      [['bond0Mac', bond0Mac], ['bond1Mac', bond1Mac]],
      (v) => MAC_RE.test(v),
      'MAC 주소 형식이 아닙니다 (예: aa:bb:cc:dd:ee:ff)',
    );
    checkAll(
      [['trendNodeLabel', trendNodeLabel]],
      (v) => v.toLowerCase() === 'auto' || TREND_NODE_LABEL_RE.test(v),
      '라벨 이름은 영문·숫자·밑줄만 쓸 수 있고 숫자로 시작할 수 없습니다 (예: node, kubernetes_node, instance)',
    );
    if (bgpEnabled) {
      const v = asNumber.trim();
      if (v && (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 4294967295)) {
        errs.asNumber = 'AS Number 는 1~4294967295 사이 숫자여야 합니다';
      }
    }
    return errs;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cluster || saving) return;

    const errs = validate();
    setFieldErrors(errs);
    const keys = Object.keys(errs);
    if (keys.length > 0) {
      // 오류가 있는 첫 필드의 탭으로 이동시켜, 다른 탭에 숨은 오류로 막히지 않게 한다.
      const firstTab = FIELD_TAB[keys[0]];
      if (firstTab) setTab(firstTab);
      setError(`입력값 ${keys.length}건을 확인해 주세요.`);
      return;
    }

    setSaving(true);
    setError('');
    try {
      // 빈 값은 `null` 로 보내야 실제로 해제된다 — `undefined` 는 직렬화에서 사라지고
      // 백엔드가 `exclude_unset=True` 라 "미전송 = 기존 값 유지"가 된다. (D-031)
      const payload: ClusterManageUpdate = {
        region: orNull(region),
        operationLevel: operationLevel || null,
        nodeCount: nodeCount.trim() ? Number(nodeCount) : null,
        maxPod: maxPod.trim() ? Number(maxPod) : null,
        hostname: orNull(hostname),
        cidr: orNull(cidr),
        internalIps: orNull(internalIps),
        firstHost: orNull(firstHost),
        lastHost: orNull(lastHost),
        podCidr: orNull(podCidr),
        podFirstHost: orNull(podFirstHost),
        podLastHost: orNull(podLastHost),
        svcCidr: orNull(svcCidr),
        svcFirstHost: orNull(svcFirstHost),
        svcLastHost: orNull(svcLastHost),
        bond0Ip: orNull(bond0Ip),
        bond0Mac: orNull(bond0Mac),
        bond1Ip: orNull(bond1Ip),
        bond1Mac: orNull(bond1Mac),
        ciliumConfig: orNull(ciliumConfig),
        description: orNull(description),
        bgpEnabled,
        asNumber: orNull(asNumber),
        prometheusUrl: orNull(prometheusUrl),
        prometheusEnabled,
        trendNodeLabel: orNull(trendNodeLabel),
        alertmanagerUrl: orNull(alertmanagerUrl),
        observabilityMode,
        observabilityEnabled,
      };
      await clustersApi.update(cluster.id, payload as Record<string, unknown>);
      queryClient.invalidateQueries({ queryKey: ['clusters'] });
      // 저장 성공을 명시적으로 알린다 — 이전엔 목록으로 튕기기만 해 반영 여부가 불확실했다 (D-037)
      toast.success('클러스터 정보 저장됨', cluster.name);
      baselineRef.current = serialize(snapshot);   // 이탈 경고가 뜨지 않도록 기준 갱신
      navigate('/cluster-manage');
    } catch (err) {
      // 실제 API 오류(422 검증 실패 등)를 그대로 노출 — 이전엔 고정 문구로 덮여 있었다.
      setError(formatApiError(err, '저장에 실패했습니다. 다시 시도해 주세요.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="doc">
        {/* 뒤로가기는 미저장 변경 확인(requestLeave)을 거쳐야 해서 PageHeader 의 Link 형 back 대신 버튼을 둔다. */}
        <div className="mb-4 flex items-center gap-2">
          <Button type="button" variant="ghost" size="icon" onClick={requestLeave} title="목록으로" aria-label="목록으로">
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <PageHeader className="flex-1" title={cluster?.name ?? '클러스터'} titleExtra={<span className="text-sm text-muted-foreground">수정</span>} />
        </div>

        {/* 대상 하나의 속성 = 키=값 블록(§12.12.4). 왼쪽 라벨 · 오른쪽 입력 한 줄씩, 같은 묶음의 여러 값은 작은 시트로. */}
        <form onSubmit={handleSubmit}>
          <MacCard bodyPadding="p-0">
          <div className="divide-y divide-border">
            <FormRow label="지역" htmlFor={f('region')}>
              <input id={f('region')} type="text" value={region} onChange={(e) => setRegion(e.target.value)} placeholder="서울" className={ic} />
            </FormRow>
            <FormRow label="운영레벨" htmlFor={f('opsLevel')}>
              <select id={f('opsLevel')} value={operationLevel} onChange={(e) => setLevel(e.target.value)} className={ic}>
                <option value="">—</option>
                {opsLevels.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </FormRow>
            <FormRow label="호스트명" htmlFor={f('hostname')}>
              <input id={f('hostname')} type="text" value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="k8s-prod-master.example.com" className={ic} />
            </FormRow>
          </div>

          {/* 탭 — WAI-ARIA tabs 패턴(roving tabindex + 좌우/Home/End 이동), D-036 */}
          <div role="tablist" aria-label="클러스터 정보 항목" className="flex gap-1 border-y border-border px-4">
            {TABS.map((t, idx) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  id={f(`tab-${t.id}`)}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={f(`panel-${t.id}`)}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setTab(t.id)}
                  onKeyDown={(e) => onTabKeyDown(e, idx)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* 저장 실패·검증 오류는 스크린리더에도 즉시 고지 (D-036) */}
          {error && (
            <p role="alert" className="flex items-center gap-1.5 border-b border-border px-6 py-2 text-sm text-status-critical">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />{error}
            </p>
          )}

          <div role="tabpanel" id={f(`panel-${tab}`)} aria-labelledby={f(`tab-${tab}`)} className="divide-y divide-border">
            {tab === 'node' && (
              <>
                <FormRow label="노드 수" htmlFor={f('nodeCount')}>
                  <input id={f('nodeCount')} type="number" min="0" value={nodeCount} onChange={(e) => setNodeCount(e.target.value)} placeholder="5" className={cn(ic, 'max-w-40')} />
                </FormRow>
                <FormRow label="최대 파드" htmlFor={f('maxPod')} hint="노드당 최대 파드 수(allocatable.pods)">
                  <input id={f('maxPod')} type="number" min="0" value={maxPod} onChange={(e) => setMaxPod(e.target.value)} placeholder="110" className={cn(ic, 'max-w-40')} />
                </FormRow>
                <FormRow label="NIC" hint="마스터 노드 ifconfig 기준 bond0·bond1. 노드 전체는 목록 더보기 → NIC 수집(SSH).">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr>
                        <th scope="col" className={cn(SHEET_TH, 'w-20')}>NIC</th>
                        <th scope="col" className={SHEET_TH}>IP</th>
                        <th scope="col" className={SHEET_TH}>MAC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {([
                        ['bond0', bond0Ip, setBond0Ip, 'bond0Ip', '192.168.0.10/24', bond0Mac, setBond0Mac, 'bond0Mac', 'aa:bb:cc:dd:ee:ff'],
                        ['bond1', bond1Ip, setBond1Ip, 'bond1Ip', '172.16.0.10/24', bond1Mac, setBond1Mac, 'bond1Mac', 'aa:bb:cc:dd:ee:f0'],
                      ] as const).map(([nic, ip, setIp, ipKey, ipPh, mac, setMac, macKey, macPh]) => (
                        <tr key={nic}>
                          <th scope="row" className={cn(SHEET_TD, 'text-left font-mono font-normal')}>{nic}</th>
                          <td className={SHEET_TD}>
                            <input id={f(ipKey)} aria-label={`${nic} IP`} type="text" value={ip} onChange={(e) => setIp(e.target.value)}
                              aria-invalid={!!fieldErrors[ipKey]} placeholder={ipPh} className={cn(ic, 'font-mono', invalidCls(ipKey))} />
                            {fieldMsg(ipKey)}
                          </td>
                          <td className={SHEET_TD}>
                            <input id={f(macKey)} aria-label={`${nic} MAC`} type="text" value={mac} onChange={(e) => setMac(e.target.value)}
                              aria-invalid={!!fieldErrors[macKey]} placeholder={macPh} className={cn(ic, 'font-mono', invalidCls(macKey))} />
                            {fieldMsg(macKey)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </FormRow>
                <FormRow label="BGP" htmlFor={f('asNumber')}>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex cursor-pointer select-none items-center gap-2 text-sm">
                      <input type="checkbox" checked={bgpEnabled} onChange={(e) => setBgpEnabled(e.target.checked)} className="h-4 w-4 rounded accent-primary" />
                      사용
                    </label>
                    <input id={f('asNumber')} type="text" value={asNumber} onChange={(e) => setAsNumber(e.target.value)}
                      disabled={!bgpEnabled} aria-label="AS 번호" aria-invalid={!!fieldErrors.asNumber}
                      placeholder="AS 64512" className={cn(ic, 'max-w-40 font-mono disabled:opacity-40', invalidCls('asNumber'))} />
                  </div>
                  {fieldMsg('asNumber')}
                </FormRow>
              </>
            )}

            {tab === 'network' && (
              <>
                <FormRow label="내부 IP" htmlFor={f('internalIps')}
                  hint={'수동 IP 리스트 — 한 줄에 한 그룹, 마지막 옥텟은 [5-7,10] 형태로 압축.\n표시 순서: 자동 수집(kubectl) > 이 리스트 > 아래 내부 IP CIDR.'}>
                  <textarea id={f('internalIps')} value={internalIps} onChange={(e) => setInternalIps(e.target.value)}
                    placeholder={`10.0.1.[5-7,10]\n10.0.2.[1-3]`} rows={3} spellCheck={false}
                    className={cn(ic, 'h-auto resize-none py-2 font-mono')} />
                </FormRow>
                <FormRow label="CIDR" hint="내부 IP CIDR 은 IP 리스트가 비었을 때 표시하고 CIDR 계산기 겹침 검사에 쓴다.">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr>
                        <th scope="col" className={cn(SHEET_TH, 'w-24')}>대역</th>
                        <th scope="col" className={SHEET_TH}>CIDR</th>
                        <th scope="col" className={SHEET_TH}>첫 호스트</th>
                        <th scope="col" className={SHEET_TH}>끝 호스트</th>
                      </tr>
                    </thead>
                    <tbody>
                      {([
                        ['내부 IP', ['cidr', cidr, setCidr, '192.168.0.0/24'], ['firstHost', firstHost, setFirstHost, '192.168.0.1'], ['lastHost', lastHost, setLastHost, '192.168.0.254']],
                        ['파드', ['podCidr', podCidr, setPodCidr, '10.244.0.0/16'], ['podFirstHost', podFirstHost, setPodFirstHost, '10.244.0.1'], ['podLastHost', podLastHost, setPodLastHost, '10.244.255.254']],
                        ['Service', ['svcCidr', svcCidr, setSvcCidr, '10.96.0.0/12'], ['svcFirstHost', svcFirstHost, setSvcFirst, '10.96.0.1'], ['svcLastHost', svcLastHost, setSvcLast, '10.111.255.254']],
                      ] as const).map(([name, ...cells]) => (
                        <tr key={name}>
                          <th scope="row" className={cn(SHEET_TD, 'text-left font-normal')}>{name}</th>
                          {cells.map(([key, value, set, ph]) => (
                            <td key={key} className={SHEET_TD}>
                              <input id={f(key)} aria-label={`${name} ${key.endsWith('Cidr') || key === 'cidr' ? 'CIDR' : key.toLowerCase().includes('first') ? '첫 호스트' : '끝 호스트'}`}
                                type="text" value={value} onChange={(e) => set(e.target.value)}
                                aria-invalid={!!fieldErrors[key]} placeholder={ph} className={cn(ic, 'font-mono', invalidCls(key))} />
                              {fieldMsg(key)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </FormRow>
              </>
            )}

            {tab === 'extra' && (
              <>
                <FormRow label="Cilium" htmlFor={f('cilium')} hint="주요 Cilium 설정(키: 값 한 줄씩). 목록의 Cilium 버전을 누르면 실시간 설정을 본다.">
                  <textarea id={f('cilium')} value={ciliumConfig} onChange={(e) => setCilium(e.target.value)}
                    placeholder={`tunnel: vxlan\nkubeProxyReplacement: strict`} rows={4} className={cn(ic, 'h-auto resize-none py-2 font-mono')} />
                </FormRow>
                <FormRow label="메모" htmlFor={f('desc')}>
                  <textarea id={f('desc')} value={description} onChange={(e) => setDescription(e.target.value)}
                    rows={3} className={cn(ic, 'h-auto resize-none py-2')} />
                </FormRow>
                <FormRow label="추이" htmlFor={f('prometheusUrl')} hint="클러스터 추이(Prometheus). URL 을 비우면 전역 PROMETHEUS_URL.">
                  <div className="flex items-center gap-3">
                    <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-sm">
                      <input type="checkbox" className="accent-primary" checked={prometheusEnabled} onChange={(e) => setPrometheusEnabled(e.target.checked)} />
                      사용
                    </label>
                    <input id={f('prometheusUrl')} type="text" value={prometheusUrl} onChange={(e) => setPrometheusUrl(e.target.value)}
                      aria-label="Prometheus URL" placeholder="전역값" className={ic} />
                  </div>
                </FormRow>
                <FormRow label="노드 라벨" htmlFor={f('trendNodeLabel')}
                  hint={'node-exporter 시리즈에서 노드 이름이 든 라벨(node · kubernetes_node · instance).\n이 값이 K8S 노드 이름과 같아야 노드별 추이가 나온다. 비우거나 auto 면 위 순서로 첫 라벨.'}>
                  <input id={f('trendNodeLabel')} type="text" value={trendNodeLabel} onChange={(e) => setTrendNodeLabel(e.target.value)}
                    aria-invalid={!!fieldErrors.trendNodeLabel} placeholder="auto" className={cn(ic, 'max-w-60 font-mono', invalidCls('trendNodeLabel'))} />
                  {fieldMsg('trendNodeLabel')}
                </FormRow>
                <FormRow label="Observability" htmlFor={f('alertmanagerUrl')} hint="Observability 대시보드. URL 을 비우면 전역 ALERTMANAGER_URL.">
                  <div className="flex items-center gap-3">
                    <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-sm">
                      <input type="checkbox" className="accent-primary" checked={observabilityEnabled} onChange={(e) => setObservabilityEnabled(e.target.checked)} />
                      사용
                    </label>
                    <input id={f('alertmanagerUrl')} type="text" value={alertmanagerUrl} onChange={(e) => setAlertmanagerUrl(e.target.value)}
                      aria-label="Alertmanager URL" placeholder="전역값" className={ic} />
                  </div>
                </FormRow>
                <FormRow label="수집 모드" htmlFor={f('observabilityMode')}
                  hint={'pull — PEP 가 Prometheus/Alertmanager 를 직접 조회.\npush — PEP 에서 닿지 않을 때. 클러스터 안에 수집기 CronJob(deploy/k8s/base/observability/pep-collector-cronjob.yaml)을 배포한다.'}>
                  <select id={f('observabilityMode')} value={observabilityMode} onChange={(e) => setObservabilityMode(e.target.value as 'pull' | 'push')} className={cn(ic, 'max-w-40')}>
                    <option value="pull">pull</option>
                    <option value="push">push</option>
                  </select>
                </FormRow>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-border px-6 py-3">
            <Button type="button" variant="secondary" onClick={requestLeave}>취소</Button>
            <Button type="submit" disabled={saving}>{saving ? '저장 중…' : '저장'}</Button>
          </div>
          </MacCard>
        </form>

        {/* 미저장 변경 이탈 확인 (D-037) */}
        <ConfirmDialog
          open={leaveOpen}
          title="저장하지 않고 나갈까요?"
          description="입력한 내용이 저장되지 않고 사라집니다."
          confirmLabel="나가기"
          cancelLabel="계속 편집"
          danger
          onConfirm={() => { setLeaveOpen(false); navigate('/cluster-manage'); }}
          onCancel={() => setLeaveOpen(false)}
        />
      </PageShell>
    </div>
  );
}

/** 키=값 한 줄 — 왼쪽 라벨(설명은 ⓘ hover), 오른쪽 입력. */
function FormRow({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] items-start gap-4 px-6 py-2.5">
      <div className="flex h-8 items-center gap-0.5 text-sm text-muted-foreground">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
        {hint && <InfoHint text={hint} label={label} />}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
