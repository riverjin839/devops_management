import { SSH_AUTH_OPTIONS } from '@/components/common/sshAuthOptions';
import { SegTabs } from '@/components/common/SegTabs';
import type React from 'react';
import { ChevronDown, ChevronRight, Key } from 'lucide-react';
import { ErrorState, SelectClusterEmptyState } from '@/components/common';
import type { NodeSummary } from '@/services/api';
import { cn, formatNumber } from '@/lib/utils';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';
import { ClusterNodeGroup } from './ClusterNodeGroup';
import { INPUT, LABEL } from './bulkExecStyles';
import { makeKey } from './nodeKey';
import type { ClusterSection } from './types';
import { InfoHint } from '@/components/common/InfoHint';

/** 대상·인증 — 자주 바꾸지 않으므로 접으면 요약 한 줄만 남는다. */
export function TargetAuthSection({
  f, targetOpen, setTargetOpen, targetSummary,
  selected, totalNodesShown, allSelected, canSelectAll, toggleAllAcrossClusters,
  clustersError, clustersErrorObj, refetchClusters,
  clusterIds, clusterSections, toggleNode, toggleClusterAll,
  username, setUsername, port, setPort,
  authMode, setAuthMode, password, setPassword, privateKey, setPrivateKey,
}: {
  f: (k: string) => string;
  targetOpen: boolean;
  setTargetOpen: React.Dispatch<React.SetStateAction<boolean>>;
  targetSummary: string;
  selected: Set<string>;
  totalNodesShown: number;
  allSelected: boolean;
  canSelectAll: boolean;
  toggleAllAcrossClusters: () => void;
  clustersError: boolean;
  clustersErrorObj: unknown;
  refetchClusters: () => Promise<unknown>;
  clusterIds: string[];
  clusterSections: ClusterSection[];
  toggleNode: (clusterId: string, nodeName: string) => void;
  toggleClusterAll: (clusterId: string, nodes: NodeSummary[]) => void;
  username: string;
  setUsername: (v: string) => void;
  port: number;
  setPort: (v: number) => void;
  authMode: 'password' | 'key';
  setAuthMode: (v: 'password' | 'key') => void;
  password: string;
  setPassword: (v: string) => void;
  privateKey: string;
  setPrivateKey: (v: string) => void;
}) {
  return (
    <section className="border-b border-border">
      <button
        type="button"
        onClick={() => setTargetOpen((v) => !v)}
        aria-expanded={targetOpen}
        aria-controls={f('target')}
        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-left hover:bg-row-hover"
      >
        {targetOpen ? <ChevronDown className="w-3.5 h-3.5" aria-hidden /> : <ChevronRight className="w-3.5 h-3.5" aria-hidden />}
        <span className="shrink-0">대상·인증</span>
        <span className="ml-auto text-xs font-mono font-normal text-muted-foreground truncate">{targetSummary}</span>
      </button>
      {targetOpen && (
        <div id={f('target')} className="px-4 pb-4 space-y-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <p className="text-sm text-muted-foreground">대상 노드 <span className="font-mono">{formatNumber(selected.size)}/{formatNumber(totalNodesShown)}</span></p>
              <button
                type="button"
                onClick={toggleAllAcrossClusters}
                disabled={!canSelectAll}
                className="text-xs text-primary hover:text-primary/80 disabled:opacity-40"
              >
                {allSelected ? '전체 해제' : '전체 선택'}
              </button>
            </div>
            {/* 노드가 수백 개여도 명령 입력이 밀려나지 않게 목록만 제한 높이로 스크롤한다. */}
            <div className="max-h-64 overflow-y-auto rounded-xl border border-border">
              {clustersError ? (
                <ErrorState compact error={clustersErrorObj} title="클러스터 목록을 불러오지 못했습니다" onRetry={() => { void refetchClusters(); }} />
              ) : clusterIds.length === 0 ? (
                <SelectClusterEmptyState compact description="왼쪽 사이드바에서 한 개 이상의 클러스터를 체크하세요." />
              ) : (
                clusterSections.map((sec) => {
                  const allHere = sec.nodes.map((n) => n.name);
                  const selectedHere = allHere.filter((n) => selected.has(makeKey(sec.clusterId, n))).length;
                  return (
                    <ClusterNodeGroup
                      key={sec.clusterId}
                      clusterName={sec.clusterName}
                      nodes={sec.nodes}
                      isLoading={sec.query?.isLoading ?? false}
                      isError={sec.query?.isError ?? false}
                      error={sec.query?.error}
                      onRefetch={() => sec.query?.refetch()}
                      selectedCount={selectedHere}
                      isNodeChecked={(name) => selected.has(makeKey(sec.clusterId, name))}
                      onToggleNode={(name) => toggleNode(sec.clusterId, name)}
                      onToggleAll={() => toggleClusterAll(sec.clusterId, sec.nodes)}
                    />
                  );
                })
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={f('user')} className={LABEL}>사용자</label>
              <input id={f('user')} type="text" value={username} onChange={(e) => setUsername(e.target.value)} className={INPUT} />
            </div>
            <div>
              <label htmlFor={f('port')} className={LABEL}>포트</label>
              <input id={f('port')} type="number" value={port} onChange={(e) => setPort(Number(e.target.value) || 22)} className={INPUT} />
            </div>
          </div>
          <div>
            <p id={f('authMode')} className={LABEL}>인증 방식</p>
            <SegTabs value={authMode} onChange={setAuthMode} options={SSH_AUTH_OPTIONS} labelledBy={f('authMode')} size="md" fill />
          </div>
          {authMode === 'password' ? (
            <div>
              <label htmlFor={f('pw')} className={LABEL}>SSH 비밀번호</label>
              <input
                id={f('pw')}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="off"
                className={INPUT}
              />
              <p className="mt-1 text-xs text-muted-foreground">{SSH_KEEP_NOTE}</p>
            </div>
          ) : (
            <div>
              <label htmlFor={f('pkey')} className={`${LABEL} flex items-center gap-1`}>
                <Key className="w-3 h-3" aria-hidden /> 개인키(PEM) <InfoHint text="RSA / Ed25519 / ECDSA / DSS 지원. 비밀번호로 보호된 키는 지원하지 않습니다. 이 실행에만 쓰이며 저장되지 않습니다." />
              </label>
              <textarea
                id={f('pkey')}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY----- …"
                rows={4}
                className={cn(INPUT, 'h-auto py-2', 'text-xs font-mono resize-none')}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
