// DevOps 관리 서비스 등록·편집 — 종류(Jenkins·ArgoCD·Keycloak·Isilon NAS·Nexus) · 이름 · 호스팅 · 주소 · 접속 정보 ·
// 사용 클러스터 · 담당자. Jenkins·ArgoCD·Keycloak·Nexus 는 공통 서비스 인스턴스로, Isilon 은 Isilon 서버로 저장된다.
// 접속 정보는 쓰기 전용 — 편집에서 비우면 기존 값을 그대로 둔다(서버가 암호화 저장, 화면·로그에 내지 않음).
import { useState } from 'react';
import { BusyLabel } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/common';
import { cn, formatApiError } from '@/lib/utils';
import { useSaveManagerDevops } from '@/hooks/useManager';
import type { ManagerCluster, ManagerDevopsEdit, ManagerDevopsInput, ManagerDevopsKind, ManagerDevopsRow } from '@/types';
import { BTN, BTN_PRIMARY, DEVOPS_KINDS, devopsKind } from './shared';
import { fieldClass } from '@/components/ui/input';

const INPUT = cn(fieldClass, 'h-8 w-full px-2.5');
const LABEL = 'pt-1.5 text-sm text-muted-foreground';
const ROW = 'grid grid-cols-[96px_minmax(0,1fr)] items-start gap-3';
type HostKind = 'k8s' | 'podman' | 'external';
const HOST_LABEL: Record<HostKind, string> = { k8s: 'K8S', podman: 'Podman', external: '외부' };
const PLACEHOLDER: Record<ManagerDevopsKind, string> = {
  jenkins: 'https://jenkins.example.com', argocd: 'https://argocd.example.com', keycloak: 'https://keycloak.example.com',
  nexus: 'http://nexus.example.com:8081', isilon: '',
};
const CRED: Record<ManagerDevopsKind, { user: string | null; secret: string; help: string }> = {
  jenkins: { user: '사용자', secret: 'API 토큰', help: '읽기 권한(Overall/Read) 사용자와 API 토큰' },
  argocd: { user: null, secret: 'API 토큰', help: '읽기 전용 계정 토큰 — 없으면 ConfigMap 만 수집' },
  keycloak: { user: '관리자 계정', secret: '비밀번호', help: '관리 API 조회용 계정' },
  nexus: { user: 'API 계정', secret: '비밀번호', help: 'nx-admin 이 아닌 읽기 권한 계정' },
  isilon: { user: 'SSH 사용자', secret: '비밀번호', help: '읽기 전용 isi 조회 명령을 실행할 SSH 계정' },
};

function Seg<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (v: T) => void; options: [T, string][]; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap rounded-xl border border-border bg-secondary p-0.5">
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={cn('rounded-lg px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          {l}
        </button>
      ))}
    </div>
  );
}

interface Props {
  onClose: () => void;
  clusters: Pick<ManagerCluster, 'id' | 'name' | 'hasKubeconfig'>[];
  /** 새로 등록할 때 처음 고를 종류 */
  kind?: ManagerDevopsKind;
  /** 편집 — 종류는 바꿀 수 없다 */
  edit?: { row: ManagerDevopsRow; values: ManagerDevopsEdit };
  onSaved?: (kind: ManagerDevopsKind, id: string) => void;
}

export function ManagerDevopsDialog({ onClose, clusters, kind: initialKind, edit, onSaved }: Props) {
  const toast = useToast();
  const save = useSaveManagerDevops();
  const v = edit?.values;
  const [kind, setKind] = useState<ManagerDevopsKind>(edit?.row.kind ?? initialKind ?? 'jenkins');
  const meta = devopsKind(kind);
  const [name, setName] = useState(edit?.row.name ?? '');
  const [hostKind, setHostKind] = useState<HostKind>(v?.hostKind ?? meta.hostKinds[0] ?? 'external');
  const [endpoint, setEndpoint] = useState(v?.endpointUrl ?? '');
  const [cid, setCid] = useState(v?.clusterId ?? clusters.find((c) => c.hasKubeconfig)?.id ?? '');
  const [ns, setNs] = useState(v?.namespace ?? '');
  const [wlKind, setWlKind] = useState(v?.workloadKind ?? 'Deployment');
  const [wlName, setWlName] = useState(v?.workloadName ?? '');
  const [sshHost, setSshHost] = useState(v?.sshHost ?? '');
  const [container, setContainer] = useState(v?.containerName ?? '');
  const appCred = v?.credentials?.find((c) => c.purpose === 'app_api');
  const sshCred = v?.credentials?.find((c) => c.purpose === 'ssh');
  const [sshUser, setSshUser] = useState(sshCred?.username ?? '');
  const [sshSecret, setSshSecret] = useState('');
  const [host, setHost] = useState(v?.host ?? '');
  const [port, setPort] = useState(String(v?.port ?? 22));
  const [user, setUser] = useState((kind === 'isilon' ? v?.username : appCred?.username) ?? '');
  const [secret, setSecret] = useState('');
  const [linked, setLinked] = useState<string[]>(v?.clusterIds ?? []);
  const [watch, setWatch] = useState(v?.watchEnabled ?? true);
  const [owner, setOwner] = useState(edit?.row.owner ?? '');
  const [desc, setDesc] = useState(v?.description ?? '');

  const isIsilon = kind === 'isilon';
  const hasSecret = isIsilon ? !!v?.hasSecret : !!appCred?.hasSecret;
  const cred = CRED[kind];
  const pickKind = (k: ManagerDevopsKind) => {
    setKind(k);
    const hk = devopsKind(k).hostKinds;
    if (hk.length && !hk.includes(hostKind)) setHostKind(hk[0]);
  };

  const missing = !name.trim() ? '이름'
    : isIsilon ? (!host.trim() ? '호스트' : null)
      : hostKind === 'k8s' ? (!cid ? '호스팅 클러스터' : !ns.trim() ? '네임스페이스' : !wlName.trim() ? '워크로드 이름' : null)
        : hostKind === 'podman' ? (!sshHost.trim() ? 'SSH 호스트' : !container.trim() ? '컨테이너 이름' : null)
          : !endpoint.trim() ? '주소' : null;

  const submit = async () => {
    const t = (s: string) => s.trim() || null;
    const body: ManagerDevopsInput = isIsilon
      ? { name: name.trim(), description: t(desc), owner: t(owner), cluster_ids: linked, host: host.trim(),
          port: Number(port) || 22, username: t(user), secret: secret || null }
      : {
          name: name.trim(), description: t(desc), owner: t(owner), cluster_ids: linked, host_kind: hostKind,
          endpoint_url: t(endpoint), tls_verify: v?.tlsVerify ?? true, watch_enabled: watch,
          cluster_id: hostKind === 'k8s' ? cid : null, namespace: hostKind === 'k8s' ? t(ns) : null,
          workload_kind: hostKind === 'k8s' ? wlKind : null, workload_name: hostKind === 'k8s' ? t(wlName) : null,
          ssh_host: hostKind === 'podman' ? t(sshHost) : null, ssh_port: v?.sshPort ?? 22,
          container_name: hostKind === 'podman' ? t(container) : null,
          ssh_username: hostKind === 'podman' ? t(sshUser) : null, ssh_secret: hostKind === 'podman' ? sshSecret || null : null,
          username: cred.user ? t(user) : null, secret: secret || null,
        };
    try {
      const r = await save.mutateAsync({ kind, id: edit?.row.id, body });
      toast.success(edit ? 'DevOps 서비스 저장됨' : 'DevOps 서비스 등록됨', name.trim());
      onSaved?.(kind, r.id);
      onClose();
    } catch (e) {
      toast.error(edit ? '저장 실패' : '등록 실패', formatApiError(e));
    }
  };

  const secretPh = hasSecret ? '저장됨 — 바꿀 때만 입력' : '';
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{edit ? `${edit.row.name} 편집` : 'DevOps 서비스 등록'}</DialogTitle>
          <DialogDescription>여러 클러스터가 함께 쓰는 CI·배포·인증·저장소 서비스. 접속 정보는 암호화 저장하고 화면·로그에 내지 않는다.</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[65vh] flex-col gap-3 overflow-y-auto px-5 py-1">
          {!edit && (
            <div className={ROW}>
              <span className={LABEL}>종류</span>
              <Seg label="종류" value={kind} onChange={pickKind} options={DEVOPS_KINDS.map((k) => [k.key, k.short])} />
            </div>
          )}
          <label className={ROW}>
            <span className={LABEL}>이름</span>
            <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder={`${kind}-main`} />
          </label>

          {isIsilon ? (
            <div className={ROW}>
              <span className={LABEL}>SSH 주소</span>
              <div className="grid grid-cols-[minmax(0,1fr)_84px] gap-2">
                <input className={cn(INPUT, 'font-mono')} value={host} onChange={(e) => setHost(e.target.value)} placeholder="isilon.example.com" aria-label="호스트" />
                <input className={cn(INPUT, 'tabular-nums')} value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" aria-label="포트" />
              </div>
            </div>
          ) : (
            <>
              <div className={ROW}>
                <span className={LABEL}>호스팅</span>
                <Seg label="호스팅" value={hostKind} onChange={setHostKind} options={meta.hostKinds.map((h) => [h, HOST_LABEL[h]])} />
              </div>
              {hostKind === 'k8s' && (
                <>
                  <div className={ROW}>
                    <span className={LABEL}>클러스터</span>
                    <div className="grid grid-cols-2 gap-2">
                      <select className={INPUT} value={cid} onChange={(e) => setCid(e.target.value)} aria-label="호스팅 클러스터">
                        {clusters.filter((c) => c.hasKubeconfig).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      <input className={INPUT} value={ns} onChange={(e) => setNs(e.target.value)} placeholder="네임스페이스" aria-label="네임스페이스" />
                    </div>
                  </div>
                  <div className={ROW}>
                    <span className={LABEL}>워크로드</span>
                    <div className="grid grid-cols-[140px_minmax(0,1fr)] gap-2">
                      <select className={INPUT} value={wlKind} onChange={(e) => setWlKind(e.target.value)} aria-label="워크로드 종류">
                        {['Deployment', 'StatefulSet', 'DaemonSet'].map((k) => <option key={k}>{k}</option>)}
                      </select>
                      <input className={INPUT} value={wlName} onChange={(e) => setWlName(e.target.value)} placeholder={kind === 'argocd' ? 'argocd-server' : kind} aria-label="워크로드 이름" />
                    </div>
                  </div>
                </>
              )}
              {hostKind === 'podman' && (
                <>
                  <div className={ROW}>
                    <span className={LABEL}>Podman</span>
                    <div className="grid grid-cols-2 gap-2">
                      <input className={cn(INPUT, 'font-mono')} value={sshHost} onChange={(e) => setSshHost(e.target.value)} placeholder="SSH 호스트" aria-label="SSH 호스트" />
                      <input className={INPUT} value={container} onChange={(e) => setContainer(e.target.value)} placeholder="컨테이너 이름" aria-label="컨테이너 이름" />
                    </div>
                  </div>
                  <div className={ROW}>
                    <span className={LABEL}>SSH 계정</span>
                    <div className="grid grid-cols-2 gap-2">
                      <input className={INPUT} value={sshUser} onChange={(e) => setSshUser(e.target.value)} placeholder="사용자" aria-label="SSH 사용자" autoComplete="off" />
                      <input className={INPUT} type="password" value={sshSecret} onChange={(e) => setSshSecret(e.target.value)}
                        placeholder={sshCred?.hasSecret ? '저장됨 — 바꿀 때만 입력' : '비밀번호'} aria-label="SSH 비밀번호" autoComplete="new-password" />
                    </div>
                  </div>
                </>
              )}
              <label className={ROW}>
                <span className={LABEL}>주소</span>
                <input className={cn(INPUT, 'font-mono')} value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder={PLACEHOLDER[kind]} />
              </label>
            </>
          )}

          <div className={ROW}>
            <span className={LABEL}>접속 정보</span>
            <div className="flex flex-col gap-1">
              <div className={cn('grid gap-2', cred.user ? 'grid-cols-2' : 'grid-cols-1')}>
                {cred.user && <input className={INPUT} value={user} onChange={(e) => setUser(e.target.value)} placeholder={cred.user} aria-label={cred.user} autoComplete="off" />}
                <input className={INPUT} type="password" value={secret} onChange={(e) => setSecret(e.target.value)}
                  placeholder={secretPh || cred.secret} aria-label={cred.secret} autoComplete="new-password" />
              </div>
              <span className="text-xs text-muted-foreground">{cred.help}</span>
            </div>
          </div>

          <div className={ROW}>
            <span className={LABEL}>사용 클러스터</span>
            <div className="grid max-h-40 grid-cols-2 overflow-y-auto rounded-xl border border-border">
              {clusters.length === 0 && <span className="col-span-2 px-3 py-2 text-xs text-muted-foreground">등록된 클러스터 없음</span>}
              {clusters.map((c) => (
                <label key={c.id} className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-sm odd:border-r">
                  <input type="checkbox" checked={linked.includes(c.id)}
                    onChange={(e) => setLinked((l) => (e.target.checked ? [...l, c.id] : l.filter((x) => x !== c.id)))} />
                  <span className="truncate">{c.name}</span>
                </label>
              ))}
            </div>
          </div>
          {!isIsilon && (
            <label className="flex items-center gap-2 pl-[108px] text-sm">
              <input type="checkbox" checked={watch} onChange={(e) => setWatch(e.target.checked)} />
              설정 변경 감지(공통 서비스 주기 수집)
            </label>
          )}
          <label className={ROW}>
            <span className={LABEL}>담당자</span>
            <input className={INPUT} value={owner} onChange={(e) => setOwner(e.target.value)} />
          </label>
          <label className={ROW}>
            <span className={LABEL}>설명</span>
            <input className={INPUT} value={desc} onChange={(e) => setDesc(e.target.value)} />
          </label>
        </div>
        <DialogFooter>
          {missing && <span className="mr-auto self-center text-xs text-muted-foreground">{missing} 필요</span>}
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} disabled={!!missing || save.isPending} onClick={() => void submit()} aria-busy={save.isPending}>
            <BusyLabel busy={save.isPending}>{edit ? '저장' : '등록'}</BusyLabel>
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
