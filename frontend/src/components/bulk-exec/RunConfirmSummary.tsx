import { AlertTriangle } from 'lucide-react';
import type { CommandVerdict } from '@/lib/dangerCommand';
import type { ScriptLanguage } from '@/types';
import type { Action, SelectedHost } from './types';
import { formatNumber } from '@/lib/utils';

/** 변경 명령 확인 모달 본문 — 접속 정보·실행할 명령(또는 업로드 대상)·대상 호스트. */
export function RunConfirmSummary({
  action, username, port, authLabel, selectedHosts, clusterIds,
  language, command, verdict, scpRemotePath, scpContent,
}: {
  action: Action;
  username: string;
  port: number;
  authLabel: string;
  selectedHosts: SelectedHost[];
  clusterIds: string[];
  language: ScriptLanguage;
  command: string;
  verdict: CommandVerdict;
  scpRemotePath: string;
  scpContent: string;
}) {
  const inMaintenance = selectedHosts.filter((t) => t.inMaintenance);
  return (
    <div className="space-y-3">
      {inMaintenance.length > 0 && (
        <p className="text-sm text-status-critical flex items-start gap-1.5">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          유지보수 중인 노드 {formatNumber(inMaintenance.length)}개 포함 — {inMaintenance.map((t) => t.name).join(', ')}
        </p>
      )}
      <div>
        <p className="text-xs font-medium text-muted-foreground mb-1">접속 정보</p>
        <p className="font-mono">
          <span className="text-foreground">{username}</span>
          <span className="text-muted-foreground">@</span>
          <span className="text-foreground">(선택된 {formatNumber(selectedHosts.length)}개 host, {clusterIds.length}개 클러스터)</span>
          <span className="text-muted-foreground">:{port}</span>
          <span className="ml-2 text-xs px-1.5 py-0.5 rounded border border-border bg-secondary">
            {authLabel}
          </span>
        </p>
      </div>
      {action === 'ssh' ? (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-1 flex items-center gap-1.5">
            실행할 명령
            <span className="text-xs px-1.5 py-0.5 rounded border border-border bg-secondary">{language}</span>
          </p>
          <pre className="text-xs font-mono bg-background border border-border rounded p-2 max-h-28 overflow-auto whitespace-pre-wrap break-all">
            {command}
          </pre>
          {verdict.reason && (
            <p className="mt-2 text-sm text-status-critical flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              {verdict.reason}
            </p>
          )}
        </div>
      ) : (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-1">업로드 대상(덮어쓰기)</p>
          <p className="font-mono font-semibold text-status-critical break-all">{scpRemotePath}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            크기: {formatNumber(new Blob([scpContent]).size)} bytes · 기존 파일은 백업 없이 교체됩니다.
          </p>
        </div>
      )}
      <div>
        <p className="text-xs font-medium text-muted-foreground mb-1">대상 호스트 (클러스터별)</p>
        <div className="text-xs font-mono max-h-40 overflow-auto bg-background border border-border rounded p-2 space-y-1.5">
          {Object.entries(
            selectedHosts.reduce<Record<string, typeof selectedHosts>>((acc, t) => {
              const k = t.clusterName || t.clusterId || '-';
              (acc[k] = acc[k] || []).push(t);
              return acc;
            }, {})
          ).map(([cname, items]) => (
            <div key={cname}>
              <p className="text-xs font-medium text-muted-foreground">
                {cname} <span className="text-muted-foreground">({items.length})</span>
              </p>
              {items.slice(0, 8).map((t) => (
                <div key={`${t.clusterId}::${t.name}`} className="pl-2">
                  <span className="text-foreground">{t.name}</span>
                  {t.host !== t.name && <span className="text-muted-foreground"> ({t.host})</span>}
                </div>
              ))}
              {items.length > 8 && (
                <div className="pl-2 text-muted-foreground">외 {items.length - 8}개</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
