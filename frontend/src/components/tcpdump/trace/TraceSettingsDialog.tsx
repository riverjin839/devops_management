// 추적 설정(클러스터별) — 명령 틀은 다른 사람의 SSH 계정·특권 파드로 돌아 관리자만 저장한다.
import { useState, type ReactNode } from 'react';
import { ErrorState, InfoHint, useToast } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { SHEET_TD as TD, SHEET_TH as TH } from '@/components/ui/sheet';
import { useDropTraceSettings, useSaveDropTraceSettings } from '@/hooks/useDropTrace';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { DropTraceSettings } from '@/types';
import { LABEL } from '../setup';

const COMMANDS = [
  ['tcpdumpCmd', 'tcpdump', '노드에 SYN 이 왔는지 본다'],
  ['ciliumCmd', 'Cilium', '에이전트 파드 안에서 실행한다. 1.14 이하는 cilium 으로 바꿔 부른다'],
  ['pwruCmd', '커널', 'SSH 로 실행할 때 PATH 에 없으면 /경로/pwru 로 적는다. 파드는 이미지 안의 pwru 를 쓴다'],
  ['nstatCmd', '카운터', '앞뒤로 두 번 읽어 차이를 본다. TcpExtIPReversePathFilter 는 rp_filter 판정에 쓴다'],
] as const;

function Field({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return <label className="block space-y-1"><span className={LABEL}>{label}<InfoHint text={hint} /></span>{children}</label>;
}

function Form({ clusterId, initial, onClose }: { clusterId: string; initial: DropTraceSettings; onClose: () => void }) {
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const save = useSaveDropTraceSettings(clusterId);
  const [form, setForm] = useState(initial);
  const set = (patch: Partial<DropTraceSettings>) => setForm((f) => ({ ...f, ...patch }));
  const text = (key: 'pwruImage' | 'podNamespace' | 'ciliumNamespace' | 'ciliumDaemonset') => (
    <Input value={form[key]} spellCheck={false} onChange={(e) => set({ [key]: e.target.value })} className="h-8 w-full font-mono text-sm" />
  );
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      save.mutate(form, { onSuccess: onClose, onError: (err) => toast.error('추적 설정 저장 실패', formatApiError(err)) });
    }}>
      <fieldset disabled={!isAdmin} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="커널 추적" hint="자동 = 파드로 하고, 파드를 못 띄우면 SSH 로 바꾼다">
            <Select value={form.kernelSource} className="h-8 w-full text-sm"
              onChange={(e) => set({ kernelSource: e.target.value as DropTraceSettings['kernelSource'] })}>
              <option value="auto">자동</option><option value="pod">파드</option><option value="ssh">SSH</option><option value="off">끔</option>
            </Select>
          </Field>
          <Field label="대상 노드" hint="커널 추적을 걸 노드">
            <Select value={form.kernelNodes} className="h-8 w-full text-sm"
              onChange={(e) => set({ kernelNodes: e.target.value as DropTraceSettings['kernelNodes'] })}>
              <option value="arrived">SYN 도착한 노드</option><option value="all">전부</option>
            </Select>
          </Field>
          <Field label="최대 시간(초)" hint="40~120. 이 시간이 지나면 노드의 추적이 끝나고 파드가 멈춘다">
            <Input type="number" min={40} max={120} required value={form.maxSec || ''} className="h-8 w-full text-sm"
              onChange={(e) => set({ maxSec: Number(e.target.value) })} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <Field label="pwru 이미지" hint="폐쇄망이면 사내 레지스트리 주소">{text('pwruImage')}</Field>
          <Field label="네임스페이스" hint="추적 파드를 띄울 곳 — 특권 파드가 허용돼야 한다">{text('podNamespace')}</Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cilium 네임스페이스" hint="Cilium 에이전트가 있는 곳">{text('ciliumNamespace')}</Field>
          <Field label="Cilium DaemonSet" hint="에이전트 DaemonSet 이름. 없으면 Cilium 단계를 건너뛴다">{text('ciliumDaemonset')}</Field>
        </div>
        <table className="w-full">
          <thead><tr><th className={cn(TH, 'w-24')}>단계</th><th className={TH}>명령<InfoHint text="{client_ip} {port} {iface} 는 실행할 때 채운다" /></th></tr></thead>
          <tbody>
            {COMMANDS.map(([key, label, hint]) => (
              <tr key={key}>
                <td className={cn(TD, 'whitespace-nowrap')}>{label}<InfoHint text={hint} /></td>
                <td className={TD}>
                  <Input aria-label={`${label} 명령`} value={form[key]} spellCheck={false} onChange={(e) => set({ [key]: e.target.value })}
                    className="h-8 w-full font-mono text-xs" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>취소</Button>
        <Button type="submit" disabled={!isAdmin || save.isPending} title={isAdmin ? undefined : '관리자만 저장할 수 있습니다'} loading={save.isPending}>저장</Button>
      </div>
    </form>
  );
}

export function TraceSettingsDialog({ clusterId, onClose }: { clusterId: string; onClose: () => void }) {
  const { data, error, refetch } = useDropTraceSettings(clusterId, true);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-4xl">
        <div className="space-y-4 p-5">
          <DialogTitle>추적 설정</DialogTitle>
          {data ? <Form clusterId={clusterId} initial={data} onClose={onClose} />
            : error ? <ErrorState error={error} title="설정을 불러오지 못했습니다" onRetry={() => void refetch()} />
              : <p className="text-sm text-muted-foreground">불러오는 중…</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
