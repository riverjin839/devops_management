// 설정 ▸ MCP — MCP 서버 켜기·도구 허용(관리자)과 접속 토큰 발급·폐기(각자, 관리자는 전체).
import { useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog, EmptyState, ErrorState, InfoHint, LoadingState, useToast } from '@/components/common';
import { LevelSr } from '@/components/manager/badges';
import { BTN, BTN_PRIMARY, LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { useCreateMcpToken, useMcpSettings, useMcpTokens, useRevokeMcpToken, useSaveMcpSettings } from '@/hooks/useK8sAudit';
import { useCanOperate } from '@/hooks/useCanOperate';
import { cn, formatApiError, formatRelativeTime } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { McpToken } from '@/types';

const ENDPOINT = `${window.location.origin}/api/v1/mcp`;
const SOON_MS = 7 * 24 * 3600 * 1000;

function useCopy() {
  const toast = useToast();
  return (text: string) => navigator.clipboard.writeText(text).then(
    () => toast.success('복사했습니다'),
    (e: unknown) => toast.error('복사 실패', e instanceof Error ? e.message : String(e)),
  );
}

export function McpSettingsTab() {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const sq = useMcpSettings();
  const saveM = useSaveMcpSettings();
  const toast = useToast();
  const copy = useCopy();
  if (sq.isLoading) return <LoadingState />;
  if (sq.isError || !sq.data) return <ErrorState error={sq.error} onRetry={() => void sq.refetch()} />;
  const s = sq.data;
  const save = (body: Parameters<typeof saveM.mutate>[0]) =>
    saveM.mutate(body, { onError: (e) => toast.error('MCP 설정 저장 실패', formatApiError(e)) });
  const adminHint = isAdmin ? undefined : '관리자 전용';
  const areas = ['운영 점검', '운영 모니터링', '운영 대응', '운영 작업'];
  const tools = [...s.toolList].sort((a, b) => areas.indexOf(a.area) - areas.indexOf(b.area) || Number(a.write) - Number(b.write));

  return (
    <div className="space-y-3">
      <MacCard title="MCP" bodyPadding="p-0"
        titleExtra={<InfoHint text="AI 클라이언트나 로컬 LLM 이 PEP 의 점검·모니터링·대응·작업 기능을 씁니다. 토큰 소유자의 역할과 클러스터 권한을 그대로 따르고, 호출은 감사 로그에 남습니다." />}
        actions={(
          <label className="inline-flex items-center gap-2 text-sm" title={adminHint}>
            <input type="checkbox" className="accent-primary" checked={s.enabled} disabled={!isAdmin || saveM.isPending}
              onChange={(e) => save({ enabled: e.target.checked })} />사용
          </label>
        )}>
        <table className="w-full border-collapse text-sm">
          <tbody>
            <tr>
              <th scope="row" className={cn(SHEET_TD, 'w-40 text-left font-normal text-muted-foreground')}>엔드포인트</th>
              <td className={SHEET_TD}>
                <span className="inline-flex items-center gap-2 font-mono text-xs">{ENDPOINT}
                  <button type="button" className="rounded-xl p-1 text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title="복사" aria-label="엔드포인트 복사" onClick={() => void copy(ENDPOINT)}><Copy className="h-3.5 w-3.5" /></button>
                </span>
              </td>
            </tr>
            <tr>
              <th scope="row" className={cn(SHEET_TD, 'text-left font-normal text-muted-foreground')}>인증</th>
              <td className={cn(SHEET_TD, 'font-mono text-xs')}>Authorization: Bearer pep_mcp_…</td>
            </tr>
            <tr>
              <th scope="row" className={cn(SHEET_TD, 'text-left font-normal text-muted-foreground')}>토큰 최대 기간</th>
              <td className={SHEET_TD}>
                <span className="inline-flex items-center gap-2">
                  <input type="number" min={1} max={730} key={s.maxTokenDays} defaultValue={s.maxTokenDays} disabled={!isAdmin}
                    title={adminHint} aria-label="토큰 최대 기간(일)" className={cn(fieldClass, 'h-8 w-24')}
                    onBlur={(e) => { const v = Number(e.target.value); if (v && v !== s.maxTokenDays) save({ maxTokenDays: v }); }} />일
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </MacCard>

      <TokensCard maxDays={s.maxTokenDays} />

      <MacCard title="도구" bodyPadding="p-0"
        titleExtra={<InfoHint text="「실행」 도구는 기본으로 꺼져 있습니다. 여기서 켜고, 운영자 이상이 실행 허용으로 발급한 토큰이어야 쓸 수 있습니다." />}>
        <table className="w-full border-collapse text-sm">
          <thead><tr><th className={SHEET_TH}>영역</th><th className={SHEET_TH}>도구</th><th className={SHEET_TH}>내용</th><th className={cn(SHEET_TH, 'w-16')}>구분</th><th className={cn(SHEET_TH, 'w-16')}>허용</th></tr></thead>
          <tbody>
            {tools.map((t) => (
              <tr key={t.name} className="hover:bg-row-hover">
                <td className={cn(SHEET_TD, 'whitespace-nowrap text-muted-foreground')}>{t.area}</td>
                <td className={cn(SHEET_TD, 'font-mono text-xs')}>{t.name}</td>
                <td className={SHEET_TD}>{t.description}</td>
                <td className={SHEET_TD}>{t.write ? '실행' : '조회'}</td>
                <td className={SHEET_TD}>
                  <input type="checkbox" className="accent-primary" checked={t.allowed} disabled={!isAdmin || saveM.isPending}
                    title={adminHint} aria-label={`${t.name} 허용`} onChange={(e) => save({ tools: { [t.name]: e.target.checked } })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </MacCard>
    </div>
  );
}

function TokensCard({ maxDays }: { maxDays: number }) {
  const q = useMcpTokens();
  const revokeM = useRevokeMcpToken();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<McpToken | null>(null);

  const revoke = () => {
    if (!revoking) return;
    revokeM.mutate(revoking.id, {
      onSuccess: () => setRevoking(null),
      onError: (e) => { toast.error('토큰 폐기 실패', formatApiError(e)); setRevoking(null); },
    });
  };

  return (
    <MacCard title="토큰" bodyPadding="p-0"
      actions={<button type="button" className={BTN_PRIMARY} onClick={() => setCreating(true)}><Plus className="h-4 w-4" aria-hidden />발급</button>}>
      {q.isLoading ? <LoadingState compact />
        : q.isError || !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        : q.data.length === 0 ? <EmptyState compact title="토큰 없음" />
        : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse whitespace-nowrap text-sm">
              <thead>
                <tr>
                  <th className={SHEET_TH}>이름</th><th className={SHEET_TH}>소유자</th><th className={SHEET_TH}>앞자리</th><th className={SHEET_TH}>권한</th>
                  <th className={SHEET_TH}>마지막 사용</th><th className={SHEET_TH}>만료</th><th className={cn(SHEET_TH, 'w-16')} aria-label="조치" />
                </tr>
              </thead>
              <tbody>
                {q.data.map((t) => {
                  const left = t.expiresAt ? new Date(t.expiresAt).getTime() - Date.now() : Infinity;
                  return (
                    <tr key={t.id} className="hover:bg-row-hover">
                      <td className={SHEET_TD}>{t.name}</td>
                      <td className={SHEET_TD}>{t.owner}</td>
                      <td className={cn(SHEET_TD, 'font-mono text-xs')}>{t.prefix}…</td>
                      <td className={SHEET_TD}>{t.canWrite ? '실행 허용' : '조회만'}</td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground')}>{t.lastUsedAt ? formatRelativeTime(t.lastUsedAt) : '없음'}</td>
                      <td className={SHEET_TD}>
                        <span className={cn('tabular-nums', left < SOON_MS && LEVEL_TEXT[left < 0 ? 'critical' : 'warning'])}>
                          {t.expiresAt ? t.expiresAt.slice(0, 10) : '없음'}
                          {left < SOON_MS && <LevelSr level={left < 0 ? 'critical' : 'warning'} />}
                        </span>
                      </td>
                      <td className={SHEET_TD}>
                        <button type="button" className="text-sm text-destructive hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => setRevoking(t)}>폐기</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      {creating && <IssueDialog maxDays={maxDays} onClose={() => setCreating(false)} />}
      <ConfirmDialog open={!!revoking} danger busy={revokeM.isPending} title="토큰 폐기" confirmLabel="폐기"
        description={`${revoking?.name ?? ''} 토큰을 폐기합니다. 이 토큰을 쓰는 클라이언트는 바로 접속이 끊깁니다.`}
        onConfirm={revoke} onCancel={() => setRevoking(null)} />
    </MacCard>
  );
}

function IssueDialog({ maxDays, onClose }: { maxDays: number; onClose: () => void }) {
  const createM = useCreateMcpToken();
  const toast = useToast();
  const copy = useCopy();
  const [name, setName] = useState('');
  const [days, setDays] = useState(Math.min(90, maxDays));
  const [canWrite, setCanWrite] = useState(false);
  const [raw, setRaw] = useState<string | null>(null);
  const { canOperate, hint } = useCanOperate();

  const issue = () => createM.mutate({ name: name.trim(), days, canWrite }, {
    onSuccess: (t) => setRaw(t.token ?? null),
    onError: (e) => toast.error('토큰 발급 실패', formatApiError(e)),
  });

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{raw ? '발급한 토큰' : '토큰 발급'}</DialogTitle>
          <DialogDescription className="sr-only">MCP 접속 토큰</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 pb-3">
          {raw ? (
            <>
              <p className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                지금만 보입니다<InfoHint text="PEP 는 해시만 저장합니다. 잃어버리면 폐기하고 새로 발급하세요." />
              </p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-xl border border-border bg-secondary/40 px-2 py-1.5 font-mono text-xs">{raw}</code>
                <button type="button" className={BTN} onClick={() => void copy(raw)}><Copy className="h-4 w-4" aria-hidden />복사</button>
              </div>
            </>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <label className="text-sm"><span className="mb-1 block text-muted-foreground">이름</span>
                <input className={cn(fieldClass, 'h-8 w-full')} value={name} maxLength={64} onChange={(e) => setName(e.target.value)} placeholder="예: claude-desktop" />
              </label>
              <label className="text-sm"><span className="mb-1 block text-muted-foreground">기간(일)</span>
                <input type="number" className={cn(fieldClass, 'h-8 w-full')} min={1} max={maxDays} value={days} onChange={(e) => setDays(Number(e.target.value))} />
              </label>
              <label className="inline-flex items-center gap-2 text-sm" title={hint}>
                <input type="checkbox" className="accent-primary" checked={canWrite} disabled={!canOperate}
                  onChange={(e) => setCanWrite(e.target.checked)} />실행 허용
                <InfoHint text="점검 실행, JOB 등록, 업무 기록 같은 실행 도구까지 씁니다. 끄면 조회만 합니다." />
              </label>
            </div>
          )}
        </div>
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>닫기</button>
          {!raw && (
            <button type="button" className={BTN_PRIMARY} onClick={issue}
              disabled={!name.trim() || days < 1 || days > maxDays || createM.isPending} aria-busy={createM.isPending}><BusyLabel busy={createM.isPending}>발급</BusyLabel></button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
