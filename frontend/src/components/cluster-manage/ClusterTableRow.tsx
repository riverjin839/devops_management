import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Trash2, AlertTriangle, RefreshCw, Loader2, ArrowUpRight, Cable, GripVertical, ShieldCheck, MoreHorizontal } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Cluster, ClusterCustomField, ClusterManageUpdate } from '@/types';
import { useUpdateCluster } from '@/hooks/useCluster';
import { InlineEdit, RegionSelect, useToast } from '@/components/common';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { useCanOperate } from '@/hooks/useCanOperate';
import { formatApiError, formatRelativeTime, cn, formatNumber } from '@/lib/utils';
import { useManagerClusterMap } from '@/hooks/useManager';
import { ClusterLevelCell } from './ClusterLevelCell';
import { useOperationLevels, levelLabel } from '@/hooks/useOperationLevels';
import { ClusterCustomCell } from './ClusterCustomCell';
import { extractInterfaceIps, extractInternalIps, groupInternalIps, parseNodeIps } from './internalIp';
import { fieldClass } from '@/components/ui/input';

interface ClusterTableRowProps {
  cluster: Cluster;
  onEdit: (c: Cluster) => void;
  onDelete: (c: Cluster) => void;
  deletingId: string | null;
  overlapGroupIdx: number | undefined;
  /** CIDR 겹침 배지 툴팁용 — 실제로 직접 겹치는 상대 클러스터명 */
  overlapPeers?: string[];
  onCilium: (c: Cluster) => void;
  onAutoUpdate: (c: Cluster) => void;
  /** 연결 검증(API server · kubeconfig 인증 · kubectl) 실행 — 단계별 결과는 페이지 실행 로그에 쌓인다 */
  onVerify?: (c: Cluster) => void;
  verifying?: boolean;
  /** 이 클러스터의 auto-update 진행 여부 — per-cluster 동시 진행 지원 (D-047) */
  autoUpdating: boolean;
  customFields?: ClusterCustomField[];
  /** 수동 정렬 모드에서 행 드래그 허용 — 이름 셀 좌측에 그립 노출 (D-045) */
  sortable?: boolean;
  /** 노드 IP 만 수집 (diff 다이얼로그 없이 즉시 적용) */
  onCollectNodeIps?: (c: Cluster) => void;
  collectingNodeIpsId?: string | null;
  /** SSH 기반 NIC 수집(bond0/bond1 채움) 모달 열기 */
  onCollectNics?: (c: Cluster) => void;
  /** viewer 역할은 조회만 — 인라인 편집·수집·삭제 진입점을 노출하지 않는다 */
  canEdit?: boolean;
  /** 페이지의 표시 컬럼 토글과 동기 — 숨긴 컬럼의 셀은 렌더하지 않는다(헤더/colgroup 과 열 수 일치). */
  hiddenCols?: Set<string>;
}

type EditField = null | 'region' | 'operationLevel' | 'cidr' | 'podCidr' | 'svcCidr';

/** 편집 가능 셀 wrapper — 더블클릭 OR hover 시 나타나는 연필 아이콘 클릭으로 진입.
 *  text 선택을 막아 dblclick 이 안정적으로 발화되게 함. `canEdit=false`(viewer)면
 *  더블클릭·연필 버튼 없이 순수 읽기 전용 셀로 렌더한다.
 *  `label` 은 연필 버튼의 접근 가능한 이름 — 행마다 같은 "수정" 이 수십 개 읽히지 않게
 *  "{클러스터} {필드} 수정" 으로 붙인다.
 */
function EditableCell({
  isEditing, onEnter, children, label, className = '', canEdit = true,
}: {
  isEditing: boolean;
  onEnter: () => void;
  children: React.ReactNode;
  label: string;
  className?: string;
  canEdit?: boolean;
}) {
  if (!canEdit) {
    return <td className={`px-3 py-1.5 overflow-hidden ${className}`}>{children}</td>;
  }
  if (isEditing) {
    return <td className={`px-3 py-1.5 overflow-hidden ${className}`}>{children}</td>;
  }
  return (
    <td
      className={`px-3 py-1.5 overflow-hidden select-none cursor-pointer relative group hover:bg-primary/5 focus-within:bg-primary/5 transition-colors ${className}`}
      onDoubleClick={(e) => { e.preventDefault(); onEnter(); }}
      onClick={(e) => {
        // 더블클릭 안전망 — detail===2 가 dblclick 보다 먼저 들어오므로 무시
        if (e.detail === 2) return;
      }}
      title="더블클릭 또는 연필 아이콘 클릭으로 수정"
    >
      {children}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onEnter(); }}
        className="absolute top-1 right-1 p-0.5 rounded-xl opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-primary text-muted-foreground hover:text-primary hover:bg-secondary/80 transition-opacity"
        title={label}
        aria-label={label}
      >
        <Pencil className="w-3 h-3" />
      </button>
    </td>
  );
}

export function ClusterTableRow({ cluster, onEdit, onDelete, deletingId, overlapGroupIdx, overlapPeers, onCilium, onAutoUpdate, onVerify, verifying = false, autoUpdating, customFields = [], onCollectNodeIps, collectingNodeIpsId, onCollectNics, sortable = false, canEdit = true, hiddenCols }: ClusterTableRowProps) {
  const colVisible = (key: string) => key === 'name' || !hiddenCols?.has(key);
  const updateCluster = useUpdateCluster();
  // 테이블 뷰 행 드래그 — 페이지의 DndContext/SortableContext 안에서만 렌더된다.
  // sortable=false(수동 정렬 아님)면 비활성 + 그립 미노출 (D-045).
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: cluster.id, disabled: !sortable || !canEdit });
  const toast = useToast();
  const [editingField, setEditingField] = useState<EditField>(null);
  // 역할(canEdit)은 페이지가 판정해 진입점을 숨기고(§12.9 기존 화면 예외), 테넌트 바인딩은
  // 클러스터마다 다르므로 행에서 판정해 비활성 + 사유로 보여준다 — 눌러보고서야 403 을 알지 않게.
  const { canOperate, withHint, ariaWithHint } = useCanOperate(cluster.id);
  const editable = canEdit && canOperate;
  const editLabel = (field: string) => `${cluster.name} ${field} 수정`;

  // 빈 입력은 `null` 로 보내야 값 해제가 저장된다 — `undefined` 는 JSON 직렬화에서
  // 사라져 백엔드 `exclude_unset=True` 가 기존 값을 유지한다. (D-041)
  // 실패는 토스트로 고지 — 422/403 이어도 조용히 원복되지 않게. (D-042)
  // 편집기는 성공했을 때만 닫는다 — 실패 시 입력한 값을 그대로 두어 고쳐서 다시 저장할 수 있게.
  const quickUpdate = (patch: ClusterManageUpdate) => {
    updateCluster.mutate(
      { id: cluster.id, data: patch },
      {
        onSuccess: () => setEditingField(null),
        onError: (e) => toast.error('저장 실패 — 입력값은 그대로 남겨 두었습니다', formatApiError(e)),
      },
    );
  };

  // 상태는 DevOps Manager 판정이 원천 — 상태 원 · 열린 알람 · 구성 문제, 문제 행은 옅은 상태색.
  const mc = useManagerClusterMap().get(cluster.id);
  const { data: opsLevels } = useOperationLevels();
  const ipBuckets = useMemo(() => {
    const entries = parseNodeIps(cluster.nodeIps);
    const internalIps = extractInternalIps(entries);
    const bond0Ips = extractInterfaceIps(entries, 'bond0');
    const bond1Ips = extractInterfaceIps(entries, 'bond1');
    return {
      internal: { ips: internalIps, groups: groupInternalIps(internalIps) },
      bond0:    { ips: bond0Ips,    groups: groupInternalIps(bond0Ips) },
      bond1:    { ips: bond1Ips,    groups: groupInternalIps(bond1Ips) },
    };
  }, [cluster.nodeIps]);

  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      className="border-b border-border transition-colors group/row hover:bg-row-hover"
    >
      {colVisible('status') && (
      <td className="px-3 py-1.5 overflow-hidden">
        <ClusterLevelCell clusterId={cluster.id} mc={mc} />
      </td>
      )}
      <td className="px-3 py-1.5 overflow-hidden">
        <div className="flex items-center gap-2">
          {sortable && canEdit && (
            <button
              type="button"
              {...attributes} {...listeners}
              className="p-0.5 -ml-1 rounded-xl cursor-grab active:cursor-grabbing text-faint opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 hover:text-muted-foreground hover:bg-secondary transition-colors flex-shrink-0"
              title="드래그하여 순서 변경 (정렬: 수동 모드)"
              aria-label="순서 변경 핸들"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          )}
          {/* 상태 컬럼을 숨겨도 이름 옆 아이콘으로 읽힌다(모양·툴팁으로 전달 — 색만으로 전달하지 않음) */}
          {!colVisible('status') && <ClusterLevelCell clusterId={cluster.id} mc={mc} />}
          {/* 한 줄 — 마스터 호스트명·마지막 갱신(값이 스냅샷이라 "언제 것인지")은 이름 hover */}
          <Link to={`/cluster-manage/${cluster.id}/edit`}
            title={[cluster.name, cluster.hostname, cluster.updatedAt && `갱신 ${formatRelativeTime(cluster.updatedAt)}`].filter(Boolean).join('\n')}
            className="truncate text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded">
            {cluster.name}
          </Link>
        </div>
      </td>

      {/* 지역 — 인라인 편집 */}
      {colVisible('region') && (
      <EditableCell
        isEditing={editingField === 'region'}
        onEnter={() => setEditingField('region')}
        label={editLabel('지역')}
        canEdit={editable}
        className="text-sm text-muted-foreground"
      >
        {editingField === 'region' ? (
          <RegionSelect autoFocus value={cluster.region ?? ''} onChange={(v) => quickUpdate({ region: v || null })}
            onBlur={() => setEditingField(null)} className={cn(fieldClass, 'w-full min-w-0 text-sm px-1.5 py-0.5')} />
        ) : (cluster.region || <span className="text-muted-foreground">—</span>)}
      </EditableCell>
      )}

      {/* 운영레벨 — select 인라인 */}
      {colVisible('level') && (
      <EditableCell
        isEditing={editingField === 'operationLevel'}
        onEnter={() => setEditingField('operationLevel')}
        label={editLabel('운영레벨')}
        canEdit={editable}
      >
        {editingField === 'operationLevel' ? (
          <select
            autoFocus
            value={cluster.operationLevel ?? ''}
            onChange={(e) => quickUpdate({ operationLevel: e.target.value || null })}
            onBlur={() => setEditingField(null)}
            className={cn(fieldClass, 'text-sm px-1.5 py-0.5')}
          >
            <option value="">—</option>
            {(opsLevels ?? []).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        ) : cluster.operationLevel ? (
<span className="text-sm text-foreground">{levelLabel(opsLevels, cluster.operationLevel)}</span>
        ) : <span className="text-muted-foreground text-sm">—</span>}
      </EditableCell>
      )}

      {colVisible('bgp') && (
      <td className="px-3 py-1.5 overflow-hidden">
        {cluster.bgpEnabled
          ? <span className="font-mono text-sm tabular-nums" title="BGP 사용">{cluster.asNumber ? `AS${cluster.asNumber}` : 'BGP'}</span>
          : <span className="text-muted-foreground text-sm">—</span>}
      </td>
      )}

      {/* INTERNAL_IP — kubectl InternalIP 들을 정규식/Glob 형식으로 묶어 표시 */}
      {colVisible('cidr') && (
      <EditableCell
        isEditing={editingField === 'cidr'}
        onEnter={() => setEditingField('cidr')}
        label={editLabel('내부 IP (대체 CIDR)')}
        canEdit={editable}
      >
        {editingField === 'cidr' ? (
          <InlineEdit
            value={cluster.cidr ?? ''}
            onSave={(v) => quickUpdate({ cidr: v.trim() || null })}
            onCancel={() => setEditingField(null)}
            placeholder="192.168.0.0/24 (fallback)"
            inputClassName="text-sm font-mono"
          />
        ) : (() => {
          const manualGroups = (cluster.internalIps ?? '')
            .split(/[\n,]/)
            .map((s) => s.trim())
            .filter(Boolean);
          const hasAuto = ipBuckets.internal.groups.length > 0;
          const hasManual = manualGroups.length > 0;
          const hasContent = hasAuto || hasManual || Boolean(cluster.cidr);
          if (!hasContent) return <span className="text-muted-foreground text-sm">—</span>;
          // 한 줄 — 출처(자동 수집 · 수동 입력 · 수동 CIDR)와 묶음 전체는 hover
          const groups = hasAuto ? ipBuckets.internal.groups : hasManual ? manualGroups : [cluster.cidr ?? ''];
          const source = hasAuto ? `자동 수집 · 노드 ${formatNumber(ipBuckets.internal.ips.length)}대` : hasManual ? '수동 입력(정규식)' : '수동 CIDR';
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="truncate font-mono text-sm tabular-nums" title={`${groups.join('\n')}\n${source}`}>
                {groups[0]}{groups.length > 1 && <span className="text-muted-foreground"> +{groups.length - 1}</span>}
              </span>
              {overlapGroupIdx !== undefined && (
                // 겹치는 상대는 title 전용이면 키보드·스크린리더가 닿지 못한다 — 포커스로도 열리는 Tooltip
                <Tooltip>
                  <TooltipTrigger
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    aria-label={overlapPeers?.length ? `CIDR 겹침 — 겹치는 클러스터: ${overlapPeers.join(', ')}` : 'CIDR 겹침'}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-xl px-0.5 text-xs text-status-warning focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                  >
                    <AlertTriangle className="h-3 w-3" aria-hidden />겹침
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-72 whitespace-normal text-left">
                    {overlapPeers?.length ? `겹치는 클러스터: ${overlapPeers.join(', ')}` : '다른 클러스터와 CIDR 이 겹칩니다'}
                  </TooltipContent>
                </Tooltip>
              )}
              {cluster.cidr && (
                <Link
                  to={`/cidr?cidr=${encodeURIComponent(cluster.cidr)}`}
                  onClick={(e) => e.stopPropagation()}
                  className="ml-auto shrink-0 rounded-xl p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-primary/10 hover:text-primary focus-visible:opacity-100 group-hover/row:opacity-100"
                  title={`CIDR 계산기 — ${cluster.cidr}`}
                  aria-label={`${cluster.name} CIDR 계산기`}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              )}
            </div>
          );
        })()}
      </EditableCell>
      )}

      {/* bond0 — 모든 노드 bond0 IP 들 정규식/Glob 그룹화 (기본 숨김 — 도구 → 표시 컬럼) */}
      {colVisible('bond0') && (
      <td className="px-3 py-1.5 align-top overflow-hidden">
        {ipBuckets.bond0.groups.length > 0 ? (
          <div>
            {ipBuckets.bond0.groups.map((g, i) => (
              <p key={i} className="text-sm font-mono text-chart-6-text tabular-nums" title="모든 노드 bond0 IP /24 묶음">{g}</p>
            ))}
            <p className="text-xs text-muted-foreground mt-0.5">{formatNumber(ipBuckets.bond0.ips.length)}개 IP</p>
          </div>
        ) : <span className="text-muted-foreground text-sm" title="NIC 수집(SSH) 후 채워짐">—</span>}
      </td>
      )}

      {/* bond1 (기본 숨김 — 도구 → 표시 컬럼) */}
      {colVisible('bond1') && (
      <td className="px-3 py-1.5 align-top overflow-hidden">
        {ipBuckets.bond1.groups.length > 0 ? (
          <div>
            {ipBuckets.bond1.groups.map((g, i) => (
              <p key={i} className="text-sm font-mono text-chart-3-text tabular-nums" title="모든 노드 bond1 IP /24 묶음">{g}</p>
            ))}
            <p className="text-xs text-muted-foreground mt-0.5">{formatNumber(ipBuckets.bond1.ips.length)}개 IP</p>
          </div>
        ) : <span className="text-muted-foreground text-sm" title="NIC 수집(SSH) 후 채워짐">—</span>}
      </td>
      )}

      {/* 파드 CIDR */}
      {colVisible('pod') && (
      <EditableCell
        isEditing={editingField === 'podCidr'}
        onEnter={() => setEditingField('podCidr')}
        label={editLabel('파드 CIDR')}
        canEdit={editable}
      >
        {editingField === 'podCidr' ? (
          <InlineEdit
            value={cluster.podCidr ?? ''}
            onSave={(v) => quickUpdate({ podCidr: v.trim() || null })}
            onCancel={() => setEditingField(null)}
            placeholder="10.244.0.0/16"
            inputClassName="text-sm font-mono"
          />
        ) : cluster.podCidr ? (
          <span className="font-mono text-sm tabular-nums"
            title={cluster.podFirstHost || cluster.podLastHost ? `${cluster.podFirstHost ?? ''} ~ ${cluster.podLastHost ?? ''}` : undefined}>
            {cluster.podCidr}
          </span>
        ) : <span className="text-muted-foreground text-sm">—</span>}
      </EditableCell>
      )}

      {/* Service CIDR */}
      {colVisible('svc') && (
      <EditableCell
        isEditing={editingField === 'svcCidr'}
        onEnter={() => setEditingField('svcCidr')}
        label={editLabel('Service CIDR')}
        canEdit={editable}
      >
        {editingField === 'svcCidr' ? (
          <InlineEdit
            value={cluster.svcCidr ?? ''}
            onSave={(v) => quickUpdate({ svcCidr: v.trim() || null })}
            onCancel={() => setEditingField(null)}
            placeholder="10.96.0.0/12"
            inputClassName="text-sm font-mono"
          />
        ) : cluster.svcCidr ? (
          <span className="font-mono text-sm tabular-nums"
            title={cluster.svcFirstHost || cluster.svcLastHost ? `${cluster.svcFirstHost ?? ''} ~ ${cluster.svcLastHost ?? ''}` : undefined}>
            {cluster.svcCidr}
          </span>
        ) : <span className="text-muted-foreground text-sm">—</span>}
      </EditableCell>
      )}

      {colVisible('maxpod') && (
      <td className="px-3 py-1.5 text-right text-sm tabular-nums overflow-hidden">
        {cluster.maxPod
          ? <span className="text-foreground">{formatNumber(cluster.maxPod)}</span>
          : <span className="text-muted-foreground text-sm">—</span>}
      </td>
      )}
      {colVisible('k8s') && (
      <td className="px-3 py-1.5 overflow-hidden">
        {cluster.k8sVersion
          ? <span className="font-mono text-sm tabular-nums">{cluster.k8sVersion}</span>
          : <span className="text-sm text-muted-foreground" title="K8S 버전 미수집">—</span>}
      </td>
      )}
      {colVisible('cilium') && (
      <td className="px-3 py-1.5 overflow-hidden">
        <button
          type="button"
          onClick={() => onCilium(cluster)}
          title={cluster.ciliumVersion ? 'Cilium 설정 보기' : 'Cilium 버전 미수집 — 설정 보기'}
          aria-label={`${cluster.name} Cilium 설정 보기`}
          className="rounded font-mono text-sm tabular-nums text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
        >
          {cluster.ciliumVersion ?? '설정'}
        </button>
      </td>
      )}

      {/* 노드 IP 목록 — 노드당 여러 IP (bond0/bond1) + public/private 스코프 표시 */}
      {colVisible('nodeip') && (
      <td className="px-3 py-1.5 overflow-hidden">
        {(() => {
          if (!cluster.nodeIps) {
            const isCollecting = collectingNodeIpsId === cluster.id;
            return (
              <div className="flex items-center gap-2 text-xs">
                {cluster.nodeCount
                  ? <span className="text-muted-foreground">노드 {formatNumber(cluster.nodeCount)}개</span>
                  : <span className="text-muted-foreground">—</span>}
                {onCollectNodeIps && canEdit && (
                  <button
                    type="button"
                    onClick={() => onCollectNodeIps(cluster)}
                    disabled={isCollecting || !canOperate}
                    className="px-1.5 py-0.5 rounded-xl bg-secondary text-foreground border border-border hover:bg-secondary/80 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                    title={withHint('재수집 — 미리보기 없이 바로 반영 (실행 전 확인). 노드 IP 와 함께 호스트명·CIDR·버전·노드당 최대 파드도 갱신됩니다')}
                    aria-label={ariaWithHint(`${cluster.name} 재수집 (미리보기 없이 반영)`)}
                  >
                    {isCollecting
                      ? <><Loader2 className="w-3 h-3 animate-spin" aria-hidden /> 재수집 중</>
                      : <><RefreshCw className="w-3 h-3" aria-hidden /> 재수집</>}
                  </button>
                )}
              </div>
            );
          }
          try {
            const arr = JSON.parse(cluster.nodeIps) as {
              name: string;
              ip?: string;
              ips?: string[];
              externalIp?: string;
              external_ip?: string;
              master?: boolean;
              interfaces?: { name: string; ips: string[]; scopes?: string[]; operstate?: string | null }[];
            }[];
            const multiCount = arr.filter((n) => (n.ips?.length ?? 0) > 1).length;
            const hasIfaces = arr.some((n) => (n.interfaces?.length ?? 0) > 0);
            const pubCount = arr.reduce((s, n) =>
              s + (n.interfaces ?? []).reduce((s2, ifc) =>
                s2 + (ifc.scopes ?? []).filter((sc) => sc === 'public').length, 0), 0);
            // 한 줄 요약 — 노드별 IP·NIC 목록은 칸 hover(압축 IP 범위는 「내부 IP」 열)
            const detail = arr.map((n) => {
              const ifaces = n.interfaces ?? [];
              const ips = ifaces.length > 0
                ? ifaces.map((ifc) => `${ifc.name} ${(ifc.ips ?? []).join(', ')}`).join(' · ')
                : (n.ips?.length ? n.ips : n.ip ? [n.ip] : []).join(', ') || '?';
              const ext = n.externalIp ?? n.external_ip;
              return `${n.master ? '* ' : ''}${n.name}  ${ips}${ext ? ` · ext ${ext}` : ''}`;
            }).join('\n');
            return (
              <div className="flex items-center justify-end gap-2 whitespace-nowrap text-sm"
                title={[detail, multiCount > 0 && `다중 IP ${formatNumber(multiCount)}`, !hasIfaces && 'NIC 미수집 — 더보기 → NIC 수집'].filter(Boolean).join('\n')}>
                {pubCount > 0 && <span className="text-xs text-status-warning" title="공인(public) IP 를 가진 NIC 수">공인 IP {formatNumber(pubCount)}</span>}
                <span className="tabular-nums text-foreground">{formatNumber(arr.length)}</span>
              </div>
            );
          } catch {
            return <p className="text-xs font-mono text-muted-foreground truncate">{cluster.nodeIps}</p>;
          }
        })()}
      </td>
      )}

      {customFields.map((f) => (
        <td key={f.id} className="px-3 py-1.5 border-l border-border align-middle overflow-hidden">
          <ClusterCustomCell cluster={cluster} field={f} canEdit={editable} />
        </td>
      ))}

      <td className="px-3 py-1.5 overflow-hidden">
        {canEdit ? (
          // 기본 컬럼 폭(페이지 columnDefaults.actions)은 이 5개 버튼이 잘리지 않는 폭에 맞춘다.
          <div className="flex items-center gap-1 flex-nowrap">
            {onVerify && (
              <button onClick={() => onVerify(cluster)}
                disabled={!canOperate}
                className={`p-1.5 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  verifying
                    ? 'bg-status-critical/10 text-status-critical hover:bg-status-critical/20'
                    : 'text-muted-foreground hover:bg-primary/10 hover:text-primary'
                }`}
                title={withHint(verifying
                  ? '검증 중지 — 남은 단계는 실행하지 않고 상태도 바꾸지 않습니다'
                  : '연결 검증 — API 서버 · kubeconfig 인증 · kubectl 을 단계별로 점검하고 진행 상황을 실행 로그에 실시간으로 남깁니다 (상태 갱신됨)')}
                aria-label={ariaWithHint(verifying ? `${cluster.name} 검증 중지` : `${cluster.name} 연결 검증`)}>
                {verifying
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  : <ShieldCheck className="w-3.5 h-3.5" />}
              </button>
            )}
            <button onClick={() => onAutoUpdate(cluster)}
              disabled={!canOperate}
              className={`p-1.5 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                autoUpdating
                  ? 'bg-status-critical/10 text-status-critical hover:bg-status-critical/20'
                  : 'text-muted-foreground hover:bg-primary/10 hover:text-primary'
              }`}
              title={withHint(autoUpdating
                ? '재수집 중지'
                : '재수집 (미리보기) — kubeconfig 로 노드 · 버전 · CIDR 등을 다시 조회해 변경분을 먼저 보여줍니다')}
              aria-label={ariaWithHint(autoUpdating ? `${cluster.name} 재수집 중지` : `${cluster.name} 재수집 (미리보기)`)}>
              {autoUpdating
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <RefreshCw className="w-3.5 h-3.5" />}
            </button>
            {/* 상시 버튼은 검증·재수집만 — 수정·NIC 수집·삭제는 더보기(이름을 눌러도 수정 화면) */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button type="button"
                  className="p-1.5 hover:bg-secondary rounded-xl text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                  title="더보기 — 수정 · NIC 수집 · 삭제"
                  aria-label={`${cluster.name} 더보기 메뉴`}>
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content align="end" sideOffset={4}
                  className="z-[60] min-w-[200px] rounded-xl border border-border bg-card p-1 shadow-lg">
                  <DropdownMenu.Item
                    disabled={!canOperate}
                    onSelect={() => onEdit(cluster)}
                    title={withHint('수정 — 이름 · 지역 · 운영레벨 · 메타데이터')}
                    className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-xl cursor-pointer outline-none data-[highlighted]:bg-secondary data-[disabled]:opacity-50 data-[disabled]:cursor-not-allowed">
                    <Pencil className="w-3.5 h-3.5 text-muted-foreground" aria-hidden /> 수정
                  </DropdownMenu.Item>
                  {onCollectNics && (
                    <DropdownMenu.Item
                      disabled={!canOperate}
                      onSelect={() => onCollectNics(cluster)}
                      title={withHint('NIC 수집 (SSH) — bond0/bond1 IP·MAC 을 채웁니다. kubectl 만으로는 인터페이스 이름을 알 수 없어 SSH 로 따로 수집합니다')}
                      className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-xl cursor-pointer outline-none data-[highlighted]:bg-secondary data-[disabled]:opacity-50 data-[disabled]:cursor-not-allowed">
                      <Cable className="w-3.5 h-3.5 text-muted-foreground" aria-hidden /> NIC 수집 (SSH)
                    </DropdownMenu.Item>
                  )}
                  <DropdownMenu.Item
                    disabled={deletingId === cluster.id || !canOperate}
                    onSelect={() => onDelete(cluster)}
                    title={withHint('삭제 — 클러스터와 연관된 Addon · Playbook · 점검 이력이 함께 제거됩니다')}
                    className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-xl cursor-pointer outline-none text-status-critical data-[highlighted]:bg-status-critical/10 data-[disabled]:opacity-50 data-[disabled]:cursor-not-allowed">
                    <Trash2 className="w-3.5 h-3.5" aria-hidden /> 삭제
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground" title="조회 전용 계정입니다">조회 전용</span>
        )}
      </td>
    </tr>
  );
}
