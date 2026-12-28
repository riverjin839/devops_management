// 재시작만 — 노드 탭 「롤링 재시작」(전체)·「선택 노드 재시작」(Cloudera Manager 의 Rolling Restart 와 같은 항목).
// 설정 파일·ConfigMap 은 그대로 두고 프로세스만 다시 띄운다: CONTAINERD·KUBELET = 노드 SSH(cordon·drain·Ready 대기),
// CILIUM = DaemonSet 롤링 재시작. 실행 로그는 실시간으로 남는다(로그 보기 선택). 끝나면 '설정 대기 · 재시작 필요' 가 풀린다.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useServiceConfigSettings } from '@/hooks/useServiceConfig';
import { fieldClass } from '@/components/ui/input';
import { cn, formatNumber } from '@/lib/utils';
import { useSshLogin } from '@/hooks/useSshLogin';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';
import { InfoHint } from '@/components/common/InfoHint';

const INPUT = cn(fieldClass, 'h-8 px-2.5 text-sm');

export interface RestartRequest {
  nodes: string[];
  options: {
    batch_size: number; pause_sec: number; stop_on_failure: boolean; cordon: boolean; drain: boolean;
    drain_timeout_sec: number; node_ready_timeout_sec: number | null; rollout_timeout_sec: number | null;
  };
  ssh: { username: string; port: number; password: string | null; private_key: string | null; use_sudo: boolean } | null;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-4 py-3 border-b border-border last:border-0">
      <span className="w-20 shrink-0 pt-1 text-xs font-semibold text-foreground">{label}</span>
      <div className="flex-1 min-w-0 space-y-1.5 text-sm">{children}</div>
    </div>
  );
}

interface Props {
  open: boolean;
  service: string;
  serviceLabel: string;
  /** 고른 노드 — 비면 전체(롤링 재시작). CILIUM 은 무시(DaemonSet 하나). */
  nodes: string[];
  totalNodes: number;
  onClose: () => void;
  onStart: (req: RestartRequest) => void;
}

export function RestartDialog({ open, service, serviceLabel, nodes, totalNodes, onClose, onStart }: Props) {
  const isCilium = service === 'cilium';
  const settingsQ = useServiceConfigSettings(open);
  const [batch, setBatch] = useState(1);
  const [pause, setPause] = useState(30);
  const [stopOnFail, setStopOnFail] = useState(true);
  const [cordon, setCordon] = useState(true);
  const [drain, setDrain] = useState(false);
  const [drainTimeout, setDrainTimeout] = useState(300);
  const [readyTimeout, setReadyTimeout] = useState(300);
  const [rollout, setRollout] = useState(600);
  const { username: user, setUsername: setUser, password, setPassword, resetPassword, account } = useSshLogin();
  const [port, setPort] = useState(22);
  const [authChoice, setAuth] = useState<'password' | 'key' | null>(null);
  const auth = authChoice ?? (account ? 'password' : 'key');
  const [key, setKey] = useState('');
  const [sudo, setSudo] = useState(false);

  useEffect(() => { if (open) { resetPassword(); setKey(''); } }, [open, resetPassword]);
  useEffect(() => {
    const st = settingsQ.data;
    if (!open || !st) return;
    setReadyTimeout(st.nodeReadyTimeoutSec);
    setRollout(st.rolloutTimeoutSec);
  }, [open, settingsQ.data]);

  const count = isCilium ? 1 : (nodes.length || totalNodes);
  const credsOk = isCilium || (auth === 'password' ? !!password : !!key.trim());
  const rolling = !isCilium && nodes.length === 0;
  const start = () => onStart({
    nodes: isCilium ? [] : nodes,
    options: {
      batch_size: batch, pause_sec: pause, stop_on_failure: stopOnFail, cordon, drain: cordon && drain,
      drain_timeout_sec: drainTimeout, node_ready_timeout_sec: isCilium ? null : readyTimeout,
      rollout_timeout_sec: isCilium ? rollout : null,
    },
    ssh: isCilium ? null : { username: user, port, password: auth === 'password' ? password : null, private_key: auth === 'key' ? key : null, use_sudo: sudo },
  });

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isCilium ? '롤링 재시작' : rolling ? '롤링 재시작' : '선택 노드 재시작'}: {serviceLabel}</DialogTitle>
          <DialogDescription>설정은 바꾸지 않고 프로세스만 다시 띄워 &lsquo;설정 대기 · 재시작 필요&rsquo; 인 값을 반영합니다. 실행 로그가 실시간으로 남고 중간에 중지할 수 있습니다.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[62vh] overflow-y-auto px-5">
          <Row label="대상">
            {isCilium ? <p>DaemonSet {settingsQ.data ? `${settingsQ.data.ciliumNamespace}/${settingsQ.data.ciliumDaemonset}` : 'cilium'} — 노드마다 cilium 에이전트를 한 대씩 다시 띄운다(쿠버네티스 롤아웃).</p>
              : rolling ? <p>노드 전체 {formatNumber(totalNodes)}대</p>
                : <p>{formatNumber(nodes.length)}대 — <span className="font-mono text-xs">{nodes.slice(0, 8).join(', ')}{nodes.length > 8 ? ' …' : ''}</span></p>}
          </Row>
          <Row label="방식">
            {isCilium ? (
              <label className="flex items-center gap-1.5">롤아웃 제한 시간 <input type="number" min={30} max={3600} value={rollout} onChange={(e) => setRollout(Number(e.target.value) || 600)} className={`${INPUT} w-24`} aria-label="롤아웃 제한 시간(초)" /> 초</label>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5">한 번에 <input type="number" min={1} max={50} value={batch} onChange={(e) => setBatch(Math.min(50, Number(e.target.value) || 1))} className={`${INPUT} w-20`} aria-label="한 번에 재시작할 노드 수" /> 대씩</label>
                  <label className="flex items-center gap-1.5">배치 사이 대기 <input type="number" min={0} max={600} value={pause} onChange={(e) => setPause(Number(e.target.value) || 0)} className={`${INPUT} w-20`} aria-label="배치 사이 대기(초)" /> 초</label>
                  <label className="flex items-center gap-1.5">Ready 대기 <input type="number" min={30} max={1800} value={readyTimeout} onChange={(e) => setReadyTimeout(Number(e.target.value) || 300)} className={`${INPUT} w-24`} aria-label="노드 Ready 대기 제한 시간(초)" /> 초</label>
                </div>
                <label className="flex items-center gap-2"><input type="checkbox" checked={stopOnFail} onChange={(e) => setStopOnFail(e.target.checked)} /> 실패하면 남은 노드는 건너뛰고 중단</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={cordon} onChange={(e) => setCordon(e.target.checked)} /> 재시작 전 cordon(새 파드 배치 막기), 노드 Ready 확인 뒤 uncordon</label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={drain} disabled={!cordon} onChange={(e) => setDrain(e.target.checked)} /> drain <InfoHint text="DaemonSet·미러 파드를 뺀 파드를 내보낸다. PDB 를 지킨다." /></label>
                  {drain && cordon && <label className="flex items-center gap-1.5">제한 <input type="number" min={30} max={1800} value={drainTimeout} onChange={(e) => setDrainTimeout(Number(e.target.value) || 300)} className={`${INPUT} w-24`} aria-label="drain 제한 시간(초)" /> 초</label>}
                </div>
              </>
            )}
          </Row>
          <Row label="명령">
            <p className="font-mono text-xs text-muted-foreground break-all">
              {isCilium ? 'K8S API: patch daemonset restartedAt → 롤아웃 대기'
                : `cordon(옵션) → ${service === 'containerd' ? settingsQ.data?.containerdRestartCmd ?? 'systemctl restart containerd' : settingsQ.data?.kubeletRestartCmd ?? 'systemctl restart kubelet'} → systemctl is-active → 노드 Ready → uncordon`}
            </p>
          </Row>
          {!isCilium && (
            <Row label="SSH">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5">사용자 <input value={user} onChange={(e) => setUser(e.target.value)} className={`${INPUT} w-28`} aria-label="SSH 사용자" /></label>
                <label className="flex items-center gap-1.5">포트 <input type="number" value={port} onChange={(e) => setPort(Number(e.target.value) || 22)} className={`${INPUT} w-20`} aria-label="SSH 포트" /></label>
                <label className="flex items-center gap-1.5"><input type="radio" name="restart-auth" checked={auth === 'password'} onChange={() => setAuth('password')} /> 비밀번호</label>
                <label className="flex items-center gap-1.5"><input type="radio" name="restart-auth" checked={auth === 'key'} onChange={() => setAuth('key')} /> 개인 키</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={sudo} onChange={(e) => setSudo(e.target.checked)} /> sudo</label>
              </div>
              {auth === 'password' ? (
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="SSH 비밀번호" aria-label="SSH 비밀번호" className={`${INPUT} w-full`} />
              ) : (
                <textarea value={key} onChange={(e) => setKey(e.target.value)} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" aria-label="SSH 개인 키" rows={3} className={cn(INPUT, 'h-auto py-1.5', 'w-full font-mono text-xs')} />
              )}
              <p className="text-xs text-muted-foreground">{SSH_KEEP_NOTE}</p>
            </Row>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button variant="destructive" disabled={!credsOk} onClick={start} title={!credsOk ? 'SSH 비밀번호 또는 개인 키를 입력하세요' : undefined}>
            {isCilium ? 'DaemonSet 롤링 재시작' : `${count}대 재시작`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
