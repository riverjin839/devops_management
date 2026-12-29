import { SegTabs } from '@/components/common/SegTabs';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useAbortableMutation } from '@/hooks/useAbortableMutation';
import {
  Terminal, RefreshCw, Play, Square, Upload,
  FileText, Clock, Download, FolderInput,
} from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useTerminalEnvSync } from '@/hooks/useTerminalEnvSync';
import { useRunLog, runLogged } from '@/hooks/useRunLog';
import {
  ConfirmDialog,
  ClusterSidebar,
  DebugLogPanel,
  EmptyState,
  PageShell,
  useToast,
  RunProgress,
} from '@/components/common';
import { CLUSTER_OPERATE_REQUIRED_HINT, useCanOperate, useMyClusterAccess } from '@/hooks/useCanOperate';
import { MacCard } from '@/components/ui/MacCard';
import { PageHeader } from '@/components/common/PageHeader';
import {
  SavedScriptPanel,
  TargetAuthSection,
  RemoteFetchPanel,
  AdvancedSettings,
  ResultsCard,
  RunConfirmSummary,
  INPUT,
  LABEL,
  downloadBlob,
  basenameOf,
  makeKey,
  splitKey,
  type Action,
  type SelectedHost,
} from '@/components/bulk-exec';
import { useColumnWidths } from '@/hooks/useColumnWidths';
import { bulkExecApi, type BulkExecResponse, type FetchFileResponse, type NodeSummary } from '@/services/api';
import { formatApiError, cn, formatNumber } from '@/lib/utils';
import { judgeCommand, type CommandVerdict } from '@/lib/dangerCommand';
import type { ScriptLanguage } from '@/types';
import { buttonVariants } from '@/components/ui/button';
import { useSshLogin } from '@/hooks/useSshLogin';

const errorStatus = (error: unknown) => (error as { response?: { status?: number } } | null)?.response?.status;

/** 권한 부족(403)만 토스트로 알린다 — 그 밖의 실패는 실행 로그의 error 줄과 실행 바의 알림 한 곳으로 모은다(§12.6.1). */
function toastForbidden(toast: ReturnType<typeof useToast>, title: string, error: unknown) {
  if (errorStatus(error) === 403) toast.error(`${title} — 권한이 없습니다`, formatApiError(error));
}

export function BulkExecPage() {
  const {
    data: clusters = [],
    isError: clustersError,
    error: clustersErrorObj,
    refetch: refetchClusters,
  } = useClusters();
  const toast = useToast();
  // 다중 클러스터 선택 — 사이드바에서 체크박스로 고른다
  const [clusterIds, setClusterIds] = useState<string[]>([]);
  const detailColW = useColumnWidths('bulk-exec-detail-table', {
    defaults: { expand: 28, host: 200, status: 130, exit: 80, dur: 100, summary: 500 },
    min: 60, max: 1200,
  });
  // 첫 진입 시 첫 클러스터를 기본 선택
  useEffect(() => {
    if (clusterIds.length === 0 && clusters.length > 0) setClusterIds([clusters[0].id]);
  }, [clusters, clusterIds.length]);
  // 선택 클러스터 운영등급 → 터미널 Appearance(개발/운영) 자동 적용. 하나라도 운영이면 ops.
  useTerminalEnvSync(clusters, clusterIds);

  // 선택된 클러스터별로 병렬로 노드 목록을 조회
  const nodeQueries = useQueries({
    queries: clusterIds.map((cid) => ({
      queryKey: ['bulk-exec', 'nodes', cid],
      queryFn: () => bulkExecApi.nodeList(cid).then((r) => r.data),
      staleTime: 30_000,
      enabled: !!cid,
    })),
  });
  const refetchAllNodes = () => nodeQueries.forEach((q) => q.refetch());
  const isAnyFetching = nodeQueries.some((q) => q.isFetching);

  // 클러스터 ID -> 메타. 사이드바 순서를 그대로 따라 클러스터 섹션을 그린다.
  const clusterMetaById = useMemo(() => {
    const m = new Map<string, { id: string; name: string }>();
    for (const c of clusters) m.set(c.id, { id: c.id, name: c.name });
    return m;
  }, [clusters]);

  // 노드 선택 — `${clusterId}::${nodeName}` 키 사용
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // 선택 해제된 클러스터에 속한 노드 선택은 잘라낸다
  useEffect(() => {
    setSelected((prev) => {
      const allowed = new Set(clusterIds);
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        const { clusterId } = splitKey(k);
        if (allowed.has(clusterId)) next.add(k);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [clusterIds]);

  // 유지보수 중인 노드(「일괄 작업 기본 제외」)의 키 — 「모두 선택」에서 빼고, 하나씩 체크해야만 들어간다.
  const maintenanceKeys = useMemo(() => {
    const keys = new Set<string>();
    nodeQueries.forEach((q, i) => {
      for (const n of q.data?.nodes ?? []) if (n.maintenance) keys.add(makeKey(clusterIds[i], n.name));
    });
    return keys;
  }, [nodeQueries, clusterIds]);
  // 유지보수 표시를 보고 직접 체크한 키 — 고른 뒤에 유지보수가 걸린 노드와 구분한다(그쪽은 선택에서 뺀다).
  const reincluded = useRef<Set<string>>(new Set());
  useEffect(() => {
    setSelected((prev) => {
      const next = new Set([...prev].filter((k) => !maintenanceKeys.has(k) || reincluded.current.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [maintenanceKeys]);

  const toggleNode = (clusterId: string, nodeName: string) => {
    const key = makeKey(clusterId, nodeName);
    const on = !selected.has(key);
    if (on && maintenanceKeys.has(key)) reincluded.current.add(key);
    else reincluded.current.delete(key);
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  };
  const toggleClusterAll = (clusterId: string, nodes: NodeSummary[]) => setSelected((prev) => {
    const next = new Set(prev);
    const selectable = nodes.filter((n) => !n.maintenance);
    if (selectable.every((n) => next.has(makeKey(clusterId, n.name)))) {
      for (const n of nodes) next.delete(makeKey(clusterId, n.name));
    } else {
      for (const n of selectable) next.add(makeKey(clusterId, n.name));
    }
    return next;
  });
  // 현재 보여지는 모든 클러스터의 노드(유지보수 제외)
  const selectableKeys = nodeQueries.flatMap((q, i) =>
    (q.data?.nodes ?? []).filter((n) => !n.maintenance).map((n) => makeKey(clusterIds[i], n.name)));
  const allSelected = selectableKeys.length > 0 && selectableKeys.every((k) => selected.has(k));
  const toggleAllAcrossClusters = () =>
    setSelected((prev) => (allSelected ? new Set() : new Set([...prev, ...selectableKeys])));

  // 클러스터별 총 노드 수 / 선택 노드 수
  const totalNodesShown = nodeQueries.reduce((acc, q) => acc + (q.data?.nodes?.length ?? 0), 0);

  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;

  // 실행 구성
  const [action, setAction] = useState<Action>('ssh');
  const { username, setUsername, password, setPassword } = useSshLogin();
  const [port, setPort] = useState(22);
  const [authMode, setAuthMode] = useState<'password' | 'key'>('password');
  const [privateKey, setPrivateKey] = useState('');
  const [command, setCommand] = useState('');
  const [language, setLanguage] = useState<ScriptLanguage>('bash');
  const [scpContent, setScpContent] = useState('');
  const [scpRemotePath, setScpRemotePath] = useState('/tmp/uploaded.txt');
  const [mode, setMode] = useState<'sequential' | 'parallel'>('parallel');
  const [parallelism, setParallelism] = useState(10);
  const [connectTimeout, setConnectTimeout] = useState(8);
  const [execTimeout, setExecTimeout] = useState(60);
  const [chunkSize, setChunkSize] = useState(30);
  const [chunkPauseMs, setChunkPauseMs] = useState(200);
  const [targetOpen, setTargetOpen] = useState(true);

  // 선택된 클러스터별로 노드를 그룹화 → 화면 렌더 + 페이로드 빌드 양쪽에서 재사용
  const clusterSections = useMemo(() => {
    return clusterIds.map((cid, i) => {
      const meta = clusterMetaById.get(cid);
      const q = nodeQueries[i];
      return {
        clusterId: cid,
        clusterName: meta?.name ?? cid,
        query: q,
        nodes: q?.data?.nodes ?? [],
      };
    });
  }, [clusterIds, clusterMetaById, nodeQueries]);

  const selectedHosts = useMemo(() => {
    const byKey = new Map<string, SelectedHost>();
    for (const sec of clusterSections) {
      const byName = new Map(sec.nodes.map((n) => [n.name, n]));
      for (const key of selected) {
        const { clusterId, nodeName } = splitKey(key);
        if (clusterId !== sec.clusterId) continue;
        const n = byName.get(nodeName);
        if (!n) continue;     // 노드가 사라졌으면 무시 (UI 가 곧 갱신)
        byKey.set(key, {
          name: nodeName,
          host: n.internalIp || n.name || nodeName,
          clusterId: sec.clusterId,
          clusterName: sec.clusterName,
          inMaintenance: !!n.maintenance,
        });
      }
    }
    return Array.from(byKey.values());
  }, [selected, clusterSections]);

  // SCP "다른 노드에서 불러오기" 원본 후보 — 선택 여부와 무관하게, 현재 화면에 로드된
  // (클러스터 사이드바에서 체크한) 모든 노드를 대상으로 한다. 업로드 대상(selectedHosts)과는
  // 별개 목적이라 굳이 노드 선택 여부에 종속시키지 않는다.
  const knownNodes = useMemo(() => {
    const list: { key: string; label: string; host: string }[] = [];
    for (const sec of clusterSections) {
      for (const n of sec.nodes) {
        list.push({
          key: makeKey(sec.clusterId, n.name),
          label: `${n.name} @ ${sec.clusterName}`,
          host: n.internalIp || n.name,
        });
      }
    }
    return list;
  }, [clusterSections]);

  // 결과는 모드(SSH/SCP)별로 보관한다 — 업로드 탭을 잠깐 보고 돌아와도 방금 받은 명령 결과가 남는다(§12.6.1-3).
  // label 은 내보내기(CSV/TXT) 머리글에 쓰는 "무엇을 실행했나" — 실행 시점 값으로 고정한다.
  const [results, setResults] = useState<Record<Action, { response: BulkExecResponse; label: string } | null>>({ ssh: null, scp: null });
  const current = results[action];
  const runResponse = current?.response ?? null;

  const runMutation = useAbortableMutation({
    mutationFn: async (_: void, signal) => {
      const res = await bulkExecApi.run({
        // 단일 클러스터일 때만 루트 cluster_id 채움 (감사 로그/디버깅 용)
        clusterId: clusterIds.length === 1 ? clusterIds[0] : undefined,
        action,
        targets: selectedHosts.map((t) => ({
          host: t.host,
          // 결과를 노드 이름으로 표시하기 위해 메타를 그대로 전달
          name: t.name,
          clusterId: t.clusterId,
          clusterName: t.clusterName,
          includeMaintenance: t.inMaintenance,
        })),
        username,
        port,
        password: authMode === 'password' ? password : undefined,
        privateKey: authMode === 'key' ? privateKey : undefined,
        command: action === 'ssh' ? command : undefined,
        language: action === 'ssh' ? language : undefined,
        scpContent: action === 'scp' ? scpContent : undefined,
        scpRemotePath: action === 'scp' ? scpRemotePath : undefined,
        mode,
        parallelism,
        connectTimeout,
        execTimeout,
        chunkSize,
        chunkPauseMs,
      }, signal);
      return res.data;
    },
  });

  // SCP "다른 노드에서 불러오기"
  const [remoteFetchOpen, setRemoteFetchOpen] = useState(false);
  const [fetchSourceKey, setFetchSourceKey] = useState('');
  const [fetchRemotePath, setFetchRemotePath] = useState('');
  const [fetchError, setFetchError] = useState<string | null>(null);
  // 마지막 시도의 단계별 trace — 성공/실패 무관하게 "무엇을 시도했는지" 항상 보여준다.
  const [fetchTrace, setFetchTrace] = useState<FetchFileResponse | null>(null);

  const fetchFileMutation = useAbortableMutation({
    mutationFn: async (_: void, signal) => {
      const node = knownNodes.find((n) => n.key === fetchSourceKey);
      if (!node) throw new Error('불러올 노드를 선택하세요.');
      if (!fetchRemotePath.trim()) throw new Error('원격 파일 경로를 입력하세요.');
      const res = await bulkExecApi.fetchFile({
        host: node.host,
        port,
        username,
        password: authMode === 'password' ? password : undefined,
        privateKey: authMode === 'key' ? privateKey : undefined,
        remotePath: fetchRemotePath.trim(),
        connectTimeout,
      }, signal);
      return res.data;
    },
    onSuccess: (data) => {
      setFetchTrace(data);
      if (data.status === 'ok') {
        setScpContent(data.content);
        setFetchError(null);
      } else {
        setFetchError(data.error || '파일을 불러오지 못했습니다.');
      }
    },
    onError: (err) => { setFetchError(formatApiError(err)); setFetchTrace(null); },
  });

  // 실행 수명주기 로그(일괄 실행·파일 가져오기 공유) — 화면의 중심. 호스트별 출력은 결과 패널, 여기는 요청·대기·호스트별 상태·실패 사유.
  const runLog = useRunLog();

  const doRun = async () => {
    const runAction = action;
    const label = runAction === 'ssh' ? command : `scp → ${scpRemotePath}`;
    const r = await runLogged(runLog, {
      title: runAction === 'ssh' ? '노드 일괄 SSH 실행' : '노드 일괄 SCP 업로드',
      fn: () => runMutation.mutateAsync()
    });
    if (r.ok) setResults((prev) => ({ ...prev, [runAction]: { response: r.data, label } }));
    else if (!r.aborted && errorStatus(r.error) === 409) refetchAllNodes(); // 방금 걸린 유지보수 — 목록을 다시 읽으면 선택에서 빠진다
    else if (!r.aborted) toastForbidden(toast, runAction === 'ssh' ? '노드 일괄 SSH 실행' : '노드 일괄 SCP 업로드', r.error);
  };

  // 파일 가져오기 — 단계 trace(ExecutionStepsTimeline)는 그대로 두고, 실행 로그에도 단계·결과를 남긴다.
  const doFetchFile = async () => {
    const r = await runLogged(runLog, {
      title: '다른 노드에서 파일 가져오기',
      fn: () => fetchFileMutation.mutateAsync()
    });
    if (!r.ok && r.aborted) setFetchError(null);
    else if (!r.ok) toastForbidden(toast, '다른 노드에서 파일 가져오기', r.error);
  };

  // 권한(§12.9) — 서버는 operator + 대상 노드가 속한 클러스터마다 테넌트 operate 를 요구한다.
  // 역할은 공통, 바인딩은 클러스터마다 달라 선택 클러스터 중 operate 불가인 것의 이름을 사유에 붙인다.
  const roleAccess = useCanOperate();
  const clusterAccess = useMyClusterAccess(roleAccess.canOperate && roleAccess.role !== 'admin');
  const blockedClusterNames = (ids: string[]) => ids
    .filter((cid) => {
      const level = clusterAccess.data?.[cid];
      return level !== undefined && level !== 'operate';
    })
    .map((cid) => clusterMetaById.get(cid)?.name ?? cid);
  const runTargetClusterIds = selectedHosts.length > 0
    ? Array.from(new Set(selectedHosts.map((t) => t.clusterId)))
    : clusterIds;
  const runBlocked = blockedClusterNames(runTargetClusterIds);
  const runDeniedHint = !roleAccess.canOperate
    ? roleAccess.hint
    : runBlocked.length > 0 ? `${CLUSTER_OPERATE_REQUIRED_HINT}: ${runBlocked.join(', ')}` : undefined;
  const fetchSourceClusterId = fetchSourceKey ? splitKey(fetchSourceKey).clusterId : '';
  const fetchBlocked = fetchSourceClusterId ? blockedClusterNames([fetchSourceClusterId]) : [];
  const fetchDeniedHint = !roleAccess.canOperate
    ? roleAccess.hint
    : fetchBlocked.length > 0 ? `${CLUSTER_OPERATE_REQUIRED_HINT}: ${fetchBlocked.join(', ')}` : undefined;

  const canRun =
    !runDeniedHint &&
    clusterIds.length > 0 &&
    selectedHosts.length > 0 &&
    (authMode === 'password' ? !!password : !!privateKey.trim()) &&
    (action === 'ssh' ? !!command.trim() : !!scpRemotePath.trim());

  // 위험 판정(D-171·§12.6.1-1) — 조회 allowlist(bash) 안의 명령만 확인 없이 바로 실행한다.
  // python 스크립트는 정적으로 조회 여부를 판정할 수 없고, SCP 는 원격 파일을 덮어쓰므로 항상 danger 확인.
  const verdict: CommandVerdict = useMemo(() => {
    if (action === 'scp') return { readOnly: false, subcommand: 'scp', reason: `원격 파일 덮어쓰기 — ${scpRemotePath || '(경로 없음)'}` };
    if (language === 'python') return { readOnly: false, subcommand: 'python', reason: 'python 스크립트는 조회 명령으로 판정할 수 없습니다' };
    return judgeCommand(command, 'shell');
  }, [action, language, command, scpRemotePath]);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const requestRun = () => {
    if (!canRun || runMutation.isPending) return;
    if (verdict.readOnly) void doRun();
    else setConfirmOpen(true);
  };
  const runKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); requestRun(); }
  };

  // 오류 표시는 한 곳(§12.6.1-4) — 일괄 실행 실패가 우선, SCP 탭에서는 파일 가져오기 실패도 같은 자리에.
  const runError = runMutation.error as { response?: { data?: { detail?: string } }; message?: string } | null;
  const alertMessage = runError
    ? formatApiError(runError, '실행 중 오류')
    : action === 'scp' && fetchError ? `파일 가져오기 실패 — ${fetchError}` : null;

  const [globalFilter, setGlobalFilter] = useState('');
  const [resultView, setResultView] = useState<'summary' | 'detail'>('summary');
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const tabs: { key: Action; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'ssh', label: '명령 실행 (SSH)', icon: Terminal },
    { key: 'scp', label: '파일 업로드 (SCP)', icon: Upload },
  ];
  const onTabKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = tabs[(idx + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].key;
    setAction(next);
    document.getElementById(f(`tab-${next}`))?.focus();
  };

  const authLabel = authMode === 'password' ? '비밀번호' : '개인키';
  const targetSummary = selectedHosts.length > 0
    ? `${username}@노드 ${formatNumber(selectedHosts.length)}개:${port} · ${authLabel}`
    : '노드 미선택';
  const advancedSummary = `${mode === 'parallel' ? `병렬 ${parallelism}` : '순차'} · 연결 ${connectTimeout}s · 실행 ${execTimeout}s · 묶음 ${chunkSize}`;
  const runLabel = action === 'ssh' ? `실행 (${formatNumber(selectedHosts.length)} 노드)` : `업로드 (${formatNumber(selectedHosts.length)} 노드)`;

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        {/* 좌측: 클러스터 사이드바 — 다중 선택 모드 */}
        <ClusterSidebar
          clusters={clusters}
          // 단일선택 props 는 multiSelect 가 true 면 무시되지만 인터페이스 호환을 위해 채워둠
          selectedId={clusterIds[0] ?? null}
          onSelect={() => {}}
          iconOnly
          multiSelect
          selectedIds={clusterIds}
          onMultiSelectChange={setClusterIds}
        />

        <div className="flex-1 min-w-0">
        <DebugLogPanel pageKey="bulk-exec" extra={{ clusters: clusterIds.length, selected: selected.size, action, mode, pending: runMutation.isPending }} />
        {/* 헤더 */}
        <PageHeader
          className="mb-3"
          icon={Terminal}
          title="노드 일괄 실행 (SSH / SCP)"
          titleExtra={clusterIds.length > 0 ? (
            <span className="text-sm px-2 py-0.5 rounded bg-secondary text-muted-foreground border border-border">
              클러스터 {clusterIds.length} · 노드 {formatNumber(selected.size)} / {formatNumber(totalNodesShown)}
            </span>
          ) : undefined}
          actions={
            <button
              type="button"
              onClick={refetchAllNodes}
              disabled={clusterIds.length === 0}
              className="p-2 bg-secondary hover:bg-secondary/80 rounded-xl text-muted-foreground disabled:opacity-50"
              title="노드 목록 새로고침"
              aria-label="노드 목록 새로고침"
            >
              <RefreshCw className={`w-4 h-4 ${isAnyFetching ? 'animate-spin' : ''}`} />
            </button>
          }
        />

        <div role="tablist" aria-label="일괄 실행 작업" className="flex items-center gap-1 mb-3 border-b border-border">
          {tabs.map((t, idx) => (
            <button
              key={t.key}
              id={f(`tab-${t.key}`)}
              type="button"
              role="tab"
              aria-selected={action === t.key}
              aria-controls={f('panel')}
              tabIndex={action === t.key ? 0 : -1}
              onClick={() => setAction(t.key)}
              onKeyDown={(e) => onTabKey(e, idx)}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors flex items-center gap-1.5 ${
                action === t.key
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <t.icon className="w-3.5 h-3.5" />{t.label}
            </button>
          ))}
        </div>

        {/* 로그 중심 콘솔(DESIGN_SYSTEM §12.6.1) — 좌: 제어(좁게), 우: 실행 로그(3) + 결과(2). 실행 로그가 화면의 중심이다. */}
        <div
          id={f('panel')}
          role="tabpanel"
          aria-labelledby={f(`tab-${action}`)}
          className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[480px]"
        >
          {/* 좌: 제어 */}
          <MacCard title="제어" rootClassName="min-w-0 flex flex-col lg:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto">
              {/* 대상·인증 — 자주 바꾸지 않으므로 접으면 요약 한 줄만 남는다. */}
              <TargetAuthSection
                f={f}
                targetOpen={targetOpen}
                setTargetOpen={setTargetOpen}
                targetSummary={targetSummary}
                selected={selected}
                totalNodesShown={totalNodesShown}
                allSelected={allSelected}
                canSelectAll={selectableKeys.length > 0}
                toggleAllAcrossClusters={toggleAllAcrossClusters}
                clustersError={clustersError}
                clustersErrorObj={clustersErrorObj}
                refetchClusters={refetchClusters}
                clusterIds={clusterIds}
                clusterSections={clusterSections}
                toggleNode={toggleNode}
                toggleClusterAll={toggleClusterAll}
                username={username}
                setUsername={setUsername}
                port={port}
                setPort={setPort}
                authMode={authMode}
                setAuthMode={setAuthMode}
                password={password}
                setPassword={setPassword}
                privateKey={privateKey}
                setPrivateKey={setPrivateKey}
              />

              <div className="px-4 py-3 space-y-3">
                {/* 명령/파일 */}
                {action === 'ssh' ? (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor={f('cmd')} className="text-sm text-muted-foreground flex items-center gap-1">
                        <Terminal className="w-3 h-3" aria-hidden /> 명령 / 스크립트
                      </label>
                      <SegTabs value={language} onChange={setLanguage} label="스크립트 언어"
                        options={[['bash', 'bash', '원격 기본 셸로 그대로 실행됩니다'], ['python', 'python', '원격 python3 인터프리터로 실행됩니다']] as const} />
                    </div>
                    <textarea
                      id={f('cmd')}
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      onKeyDown={runKeyDown}
                      placeholder={language === 'python' ? 'import os\nprint(os.uname())' : '예: uname -a && free -m && uptime'}
                      rows={4}
                      aria-describedby={f('verdict')}
                      className={cn(INPUT, 'h-auto py-2', 'text-xs font-mono resize-y')}
                    />
                    {/* 입력하는 동안 위험 신호를 보인다(§12.6.1-2) — live 영역은 항상 두고 내용만 바꾼다. */}
                    <p
                      id={f('verdict')}
                      aria-live="polite"
                      className={`mt-1.5 text-xs flex items-start gap-1.5 ${verdict.readOnly ? 'text-muted-foreground' : 'text-status-critical'}`}
                    >
                      {command.trim() ? (
                        <>
                          <span className="shrink-0 rounded border border-current px-2 font-semibold">
                            {verdict.readOnly ? '조회 명령' : '변경 명령'}
                          </span>
                          <span>{verdict.readOnly ? '확인 없이 바로 실행됩니다.' : `실행 전에 확인합니다 — ${verdict.reason ?? ''}`}</span>
                        </>
                      ) : null}
                    </p>
                    <SavedScriptPanel
                      className="mt-2"
                      currentValue={command}
                      currentLanguage={language}
                      onPick={(content, lang) => { setCommand(content); setLanguage(lang); }}
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label htmlFor={f('scpPath')} className={LABEL}>원격 경로</label>
                      <input
                        id={f('scpPath')}
                        type="text"
                        value={scpRemotePath}
                        onChange={(e) => setScpRemotePath(e.target.value)}
                        onKeyDown={runKeyDown}
                        placeholder="/tmp/uploaded.txt"
                        aria-describedby={f('verdict')}
                        className={`${INPUT} font-mono`}
                      />
                      <p id={f('verdict')} aria-live="polite" className="mt-1.5 text-xs flex items-start gap-1.5 text-status-critical">
                        <span className="shrink-0 rounded border border-current px-2 font-semibold">변경 명령</span>
                        <span>같은 경로의 파일을 덮어쓰므로 실행 전에 확인합니다.</span>
                      </p>
                    </div>
                    <div>
                      <label htmlFor={f('scpContent')} className={`${LABEL} flex items-center gap-1`}>
                        <FileText className="w-3 h-3" aria-hidden /> 업로드할 내용
                      </label>
                      <textarea
                        id={f('scpContent')}
                        value={scpContent}
                        onChange={(e) => setScpContent(e.target.value)}
                        onKeyDown={runKeyDown}
                        placeholder="업로드할 파일 내용"
                        rows={5}
                        className={cn(INPUT, 'h-auto py-2', 'text-xs font-mono resize-y')}
                      />
                      <div className="mt-1 flex items-center gap-3 flex-wrap">
                        <label className="flex items-center gap-1 text-xs text-foreground cursor-pointer hover:text-foreground font-semibold">
                          <Upload className="w-3 h-3" aria-hidden /> 파일에서 불러오기
                          <input
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = (ev) => {
                                if (typeof ev.target?.result === 'string') setScpContent(ev.target.result);
                              };
                              reader.readAsText(file);
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setRemoteFetchOpen((v) => !v)}
                          aria-expanded={remoteFetchOpen}
                          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                        >
                          <FolderInput className="w-3 h-3" aria-hidden /> 다른 노드에서 불러오기
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadBlob(
                            scpContent, basenameOf(scpRemotePath, 'scp-content.txt'), 'text/plain', false,
                          )}
                          disabled={!scpContent}
                          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
                          title="현재 업로드 내용을 내 컴퓨터에 파일로 저장"
                        >
                          <Download className="w-3 h-3" aria-hidden /> 로컬에 저장
                        </button>
                      </div>

                      {remoteFetchOpen && (
                        <RemoteFetchPanel
                          f={f}
                          knownNodes={knownNodes}
                          fetchSourceKey={fetchSourceKey}
                          setFetchSourceKey={setFetchSourceKey}
                          fetchRemotePath={fetchRemotePath}
                          setFetchRemotePath={setFetchRemotePath}
                          fetchFileMutation={fetchFileMutation}
                          doFetchFile={doFetchFile}
                          fetchDeniedHint={fetchDeniedHint}
                          fetchTrace={fetchTrace}
                        />
                      )}
                    </div>
                  </>
                )}

                {/* 고급 설정 — 실행 방식·제한 시간·묶음 */}
                <AdvancedSettings
                  f={f}
                  advancedSummary={advancedSummary}
                  mode={mode}
                  setMode={setMode}
                  parallelism={parallelism}
                  setParallelism={setParallelism}
                  connectTimeout={connectTimeout}
                  setConnectTimeout={setConnectTimeout}
                  execTimeout={execTimeout}
                  setExecTimeout={setExecTimeout}
                  chunkSize={chunkSize}
                  setChunkSize={setChunkSize}
                  chunkPauseMs={chunkPauseMs}
                  setChunkPauseMs={setChunkPauseMs}
                />

                {/* 대규모 실행 예상 시간 힌트 */}
                {selected.size >= 50 && (
                  <div className="px-3 py-2 text-xs rounded-xl bg-status-warning/10 border border-status-warning/30 text-status-warning flex items-start gap-2">
                    <Clock className="w-3 h-3 mt-0.5 flex-shrink-0" aria-hidden />
                    <div>
                      선택 {formatNumber(selected.size)}개 호스트 · 동시성 {parallelism} / 묶음 {chunkSize}개 ·
                      예상 소요 시간 <strong className="font-mono">최소 {formatNumber(Math.ceil(selected.size / chunkSize) * Math.ceil(execTimeout / 10))}초 ~ 최대 {formatNumber(Math.ceil(selected.size / chunkSize) * (execTimeout + connectTimeout))}초</strong>.
                      실행 중 버튼이 "중지"로 바뀌며 언제든 취소할 수 있습니다.
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 실행 바 — 스크롤과 무관하게 항상 보인다. */}
            <div className="border-t border-border p-3 space-y-2">
              {alertMessage && (
                <div role="alert" className="px-3 py-2 text-sm rounded-xl bg-status-critical/10 text-status-critical border border-status-critical/30">
                  {alertMessage}
                </div>
              )}
              {runMutation.isPending && <RunProgress />}
              {runMutation.isPending ? (
                <button
                  type="button"
                  onClick={runMutation.abort}
                  className="w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-xl transition-colors"
                >
                  <Square className="w-4 h-4 fill-current" aria-hidden />
                  중지
                </button>
              ) : (
                <button
                  type="button"
                  onClick={requestRun}
                  disabled={!canRun}
                  title={runDeniedHint ?? (canRun
                    ? (verdict.readOnly ? '선택한 노드에 바로 실행(조회 명령)' : '확인 후 선택한 노드에 실행')
                    : '노드·인증 정보·명령(또는 원격 경로)을 입력하세요')}
                  aria-label={runDeniedHint ? `${runLabel} — ${runDeniedHint}` : runLabel}
                  className={cn(buttonVariants(), 'w-full flex gap-2')}
                >
                  {action === 'ssh' ? <Play className="w-4 h-4" aria-hidden /> : <Upload className="w-4 h-4" aria-hidden />}
                  {runLabel}
                </button>
              )}
              <p className="text-center text-xs text-muted-foreground">
                <kbd className="px-1 rounded border border-border bg-secondary">Ctrl</kbd>+<kbd className="px-1 rounded border border-border bg-secondary">Enter</kbd> 로도 실행
              </p>
            </div>
          </MacCard>

          {/* 우: 실행 로그(중심) + 결과 — 항상 같은 위치, 실행 전엔 대기 상태 */}
          <div className="min-w-0 min-h-0 flex flex-col gap-3">

            <div className="flex flex-col min-h-[200px] lg:min-h-0 flex-[2]">
              {!runResponse ? (
                <div className="min-w-0 flex-1 flex items-center justify-center min-h-[120px] rounded-xl border border-border bg-card">
                  <EmptyState
                    compact
                    icon={action === 'ssh' ? Terminal : Upload}
                    title="아직 실행 결과가 없습니다."
                    description={action === 'ssh' ? '명령을 실행하면 노드별 결과가 여기에 표시됩니다.' : '파일을 업로드하면 노드별 결과가 여기에 표시됩니다.'}
                  />
                </div>
              ) : (
              <ResultsCard
                action={action}
                runResponse={runResponse}
                current={current}
                resultView={resultView}
                setResultView={setResultView}
                globalFilter={globalFilter}
                setGlobalFilter={setGlobalFilter}
                copyToast={copyToast}
                setCopyToast={setCopyToast}
                detailColW={detailColW}
              />
              )}
            </div>
          </div>
        </div>
        </div>
      </PageShell>

      {/* 변경 명령 확인 모달 — bash 조회 명령은 확인 없이 실행한다(§12.6.1-1). SCP 는 원격 파일을 덮어쓰므로 항상 danger(D-161). */}
      <ConfirmDialog
        open={confirmOpen}
        title={action === 'ssh' ? '변경 명령 일괄 실행 확인' : '노드 일괄 SCP 업로드 확인'}
        description={action === 'ssh'
          ? `${clusterIds.length}개 클러스터의 ${formatNumber(selectedHosts.length)}개 노드에 ${mode === 'parallel' ? '병렬' : '순차'}로 실행합니다. 조회 명령으로 판정되지 않아 노드 상태를 되돌릴 수 없게 바꿀 수 있습니다.`
          : `${formatNumber(selectedHosts.length)}개 노드의 ${scpRemotePath} 에 업로드합니다. 같은 경로에 파일이 있으면 덮어씁니다.`}
        confirmLabel={action === 'ssh' ? '실행' : '덮어쓰기 업로드'}
        danger
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => { setConfirmOpen(false); void doRun(); }}
      >
        <RunConfirmSummary
          action={action}
          username={username}
          port={port}
          authLabel={authLabel}
          selectedHosts={selectedHosts}
          clusterIds={clusterIds}
          language={language}
          command={command}
          verdict={verdict}
          scpRemotePath={scpRemotePath}
          scpContent={scpContent}
        />
      </ConfirmDialog>
    </div>
  );
}
