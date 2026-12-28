// EXECUTOR — 4종 시트 + 고른 EXECUTOR 설정(관리자 저장) + 기능 확인(접속·권한만 조회).
import { useState } from 'react';
import { ErrorState, LoadingState, useToast } from '@/components/common';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useCheckInjectorExecutor, useInjectorMeta, useInjectorNodes, useSaveInjectorExecutor } from '@/hooks/useInjector';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { InjectorExecutor, InjectorMeta } from '@/types';
import { NODE_EXECUTORS } from './injectorMeta';
import { SshFields } from './SshFields';
import { useSshAuth } from './useSshAuth';

const INPUT = cn(fieldClass, 'h-8 w-full max-w-md px-2.5');
const WHERE: Record<InjectorExecutor, string> = { bash: '노드 (SSH)', ansible: 'PEP → 노드', pod_exec: '파드 컨테이너', k8s_api: 'api-server 쓰기' };
const FIELD_LABEL: Record<string, [string, string]> = {
  address: ['접속 주소', 'internal_ip 또는 name'], connectTimeout: ['접속 제한(초)', '1~60'], binary: ['실행 파일', 'ansible-playbook 경로·이름'],
  forks: ['forks', '1~50'], namespaces: ['허용 네임스페이스', '쉼표로 여러 개. 여기 있는 네임스페이스의 파드에만 실행합니다.'],
};

function Settings({ info, isAdmin }: { info: InjectorMeta['executors'][number]; isAdmin: boolean }) {
  const [draft, setDraft] = useState(info.settings);
  const saveM = useSaveInjectorExecutor();
  const toast = useToast();
  const save = () => saveM.mutate({ key: info.value, body: draft }, {
    onSuccess: () => toast.success(`${info.label} 설정 저장`),
    onError: (e) => toast.error(`${info.label} 설정 저장 실패`, formatApiError(e)),
  });
  return (
    <MacCard title={info.label} bodyPadding="p-0"
      actions={<button type="button" className={BTN} onClick={save} disabled={!isAdmin || saveM.isPending} title={isAdmin ? undefined : '관리자 전용'}>저장</button>}>
      <dl className="detail-section px-3 py-2">
        <dt>켜짐</dt>
        <dd><input type="checkbox" className="h-4 w-4 accent-primary" checked={!!draft.enabled} disabled={!isAdmin} aria-label="켜짐" onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /></dd>
        {Object.entries(draft).filter(([k]) => k !== 'enabled').map(([k, v]) => {
          const [label, hint] = FIELD_LABEL[k] ?? [k, ''];
          return (
            <div key={k} className="contents">
              <dt title={hint}>{label}</dt>
              <dd><input className={INPUT} type={typeof v === 'number' ? 'number' : 'text'} value={String(v)} disabled={!isAdmin} aria-label={label}
                onChange={(e) => setDraft({ ...draft, [k]: typeof v === 'number' ? Number(e.target.value) : e.target.value })} /></dd>
            </div>
          );
        })}
      </dl>
    </MacCard>
  );
}

function Check({ clusterId, executor }: { clusterId: string; executor: InjectorExecutor }) {
  const onNodes = NODE_EXECUTORS.includes(executor);
  const nodes = useInjectorNodes(clusterId, onNodes);
  const ssh = useSshAuth();
  const [node, setNode] = useState('');
  const checkM = useCheckInjectorExecutor(clusterId);
  const canOperate = useCanOperate(clusterId);
  const toast = useToast();
  const target = node || nodes.data?.[0]?.name;
  const run = () => checkM.mutate({ executor, body: onNodes ? { node: target, ssh: ssh.auth } : {} }, {
    onError: (e) => toast.error('기능 확인 실패', formatApiError(e)),
  });
  return (
    <MacCard title="기능 확인" bodyPadding="p-0"
      actions={<button type="button" className={BTN_PRIMARY} onClick={run} disabled={!canOperate.canOperate || checkM.isPending || (onNodes && !ssh.auth)} title={canOperate.hint ?? '접속·권한만 조회합니다'}>{checkM.isPending ? '확인 중' : '확인'}</button>}>
      {onNodes && (
        <div className="max-w-md space-y-2 p-3">
          <label className="block text-sm"><span className="mb-1 block font-semibold">노드</span>
            <input className={INPUT} list="injector-check-nodes" aria-label="노드" value={node} onChange={(e) => setNode(e.target.value)} placeholder={target ?? '노드 이름'} />
            <datalist id="injector-check-nodes">{nodes.data?.map((n) => <option key={n.name} value={n.name}>{n.name}</option>)}</datalist>
          </label>
          {nodes.isError && <p className="text-sm text-status-critical" role="alert">{formatApiError(nodes.error)}</p>}
          <SshFields state={ssh} />
        </div>
      )}
      {checkM.data && (
        <table className="w-full">
          <thead><tr><th className={SHEET_TH}>대상</th><th className={SHEET_TH}>항목</th><th className={SHEET_TH}>결과</th><th className={cn(SHEET_TH, 'text-right')}>소요</th></tr></thead>
          <tbody>
            {checkM.data.map((r) => (
              <tr key={`${r.target}-${r.label}`}>
                <td className={SHEET_TD}>{r.target}</td><td className={SHEET_TD}>{r.label}</td>
                <td className={cn(SHEET_TD, 'break-all', !r.ok && 'text-status-critical')}>{r.value}</td>
                <td className={cn(SHEET_TD, 'whitespace-nowrap text-right tabular-nums')}>{formatNumber(r.ms)}ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </MacCard>
  );
}

export function ExecutorsTab({ clusterId }: { clusterId: string }) {
  const q = useInjectorMeta();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [cur, setCur] = useState<InjectorExecutor>('bash');
  if (q.isLoading) return <LoadingState />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const sel = q.data.executors.find((e) => e.value === cur) ?? q.data.executors[0];
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
      <MacCard title="EXECUTOR" bodyPadding="p-0">
        <table className="w-full">
          <thead><tr><th className={SHEET_TH}>EXECUTOR</th><th className={SHEET_TH}>실행 위치</th><th className={SHEET_TH}>켜짐</th></tr></thead>
          <tbody>
            {q.data.executors.map((e) => (
              <tr key={e.value} className={cn('cursor-pointer', e.value === sel.value && 'bg-primary/5')} onClick={() => setCur(e.value)}>
                <td className={SHEET_TD}><button type="button" className="font-semibold">{e.label}</button></td>
                <td className={SHEET_TD}>{WHERE[e.value]}</td>
                <td className={cn(SHEET_TD, !e.settings.enabled && 'text-muted-foreground')}>{e.settings.enabled ? '켬' : '끔'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </MacCard>
      <div className="min-w-0 space-y-3">
        <Settings key={sel.value + JSON.stringify(sel.settings)} info={sel} isAdmin={isAdmin} />
        <Check key={sel.value} clusterId={clusterId} executor={sel.value} />
      </div>
    </div>
  );
}
