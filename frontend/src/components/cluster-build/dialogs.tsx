// K8S 구축 대화상자 — 등록, 첫 구성 파일, 새 작업, 점검·시작, 변수 고치기. Git 을 바꾸는 것은 모두 MR 로 올라간다.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SegTabs, useToast } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import {
  useBuildAction, useBuildConfig, useBuildProjects, useBuildSettings, useCreateBuildFiles, useCreateBuildRun, useEditBuildConfig, useRegisterBuild, useUpdateBuild, useUpgradePath,
} from '@/hooks/useClusterBuild';
import { buildHref } from '@/lib/clusterHref';
import { cn, formatApiError } from '@/lib/utils';
import type { BuildCluster, BuildKind, BuildRun, BuildRunInput } from '@/types';
import { Field, FormDialog, INPUT } from './Field';
import { SshFields } from './SshFields';
import { useSshForm } from './useSshForm';
import { KIND_META, editFor, target } from './buildMeta';
import { parseHosts } from './parse';

const AREA = cn(fieldClass, 'w-full px-2 py-1 font-mono text-xs');

/** 설정에 GitLab 그룹이 있을 때만 보인다. 빈 값은 설정의 프로젝트. */
function ProjectField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const settings = useBuildSettings().data;
  const q = useBuildProjects(!!settings?.group);
  if (!settings?.group) return null;
  const options = [...new Set([...(value ? [value] : []), ...(q.data ?? [])])];
  return (
    <Field label="프로젝트" hint="이 클러스터 구성을 담는 GitLab 프로젝트">
      <select className={INPUT} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{settings.project ? `기본 · ${settings.project}` : '고르기'}</option>{options.map((p) => <option key={p}>{p}</option>)}
      </select>
      {q.isError && <p className="text-sm text-status-critical">{formatApiError(q.error)}</p>}
    </Field>
  );
}

export function RegisterDialog({ existing, clusterId, onClose }: { existing: { id: string; name: string }[]; clusterId?: string; onClose: () => void }) {
  const settings = useBuildSettings().data;
  const reg = useRegisterBuild();
  const toast = useToast();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'new' | 'old'>(clusterId ? 'old' : 'new');
  const [id, setId] = useState(clusterId ?? '');
  const [name, setName] = useState('');
  const [api, setApi] = useState('');
  const [version, setVersion] = useState('');
  const [project, setProject] = useState('');
  const [branch, setBranch] = useState<string | null>(null);
  const [inv, setInv] = useState<string | null>(null);
  const [extra, setExtra] = useState<string | null>(null);
  const cluster = mode === 'new' ? name : existing.find((c) => c.id === id)?.name ?? '';
  const fill = (tpl = '') => tpl.replaceAll('{cluster}', cluster);
  const ver = version || settings?.versions[0]?.kubespray || '';
  const submit = () => reg.mutate({
    ...(mode === 'new' ? { name, apiEndpoint: /^https?:/.test(api) ? api : `https://${api}` } : { clusterId: id }),
    project, kubesprayVersion: ver, branch: branch ?? fill(settings?.branch), inventoryPath: inv ?? fill(settings?.inventoryPath), extraVarsPath: extra ?? fill(settings?.extraVarsPath),
  }, { onSuccess: (c) => { onClose(); navigate(buildHref(c.clusterId)); }, onError: (e) => toast.error('구축 등록 실패', formatApiError(e)) });
  return (
    <FormDialog title="구축 등록" ok="등록" busy={reg.isPending} disabled={!cluster || !ver || (mode === 'new' && !api.trim()) || (!project && !settings?.project)} onSubmit={submit} onClose={onClose}>
      <SegTabs label="종류" value={mode} onChange={setMode} fill options={[['new', '신규 클러스터'], ['old', '기존 클러스터', 'Kubespray 로 설치해 이미 쓰고 있는 클러스터']] as const} />
      {mode === 'new' ? (
        <>
          <Field label="이름"><input className={INPUT} value={name} autoFocus spellCheck={false} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="API 주소" hint="컨트롤 플레인이나 로드밸런서 주소. 설치가 끝나면 이 주소로 접속합니다"><input className={INPUT} value={api} spellCheck={false} placeholder="https://10.0.0.10:6443" onChange={(e) => setApi(e.target.value)} /></Field>
        </>
      ) : (
        <Field label="클러스터">
          <select className={INPUT} value={id} onChange={(e) => setId(e.target.value)}><option value="">고르기</option>{existing.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </Field>
      )}
      <Field label="Kubespray" hint={mode === 'new' ? '이 클러스터는 이 버전으로 고정됩니다' : '이 클러스터를 설치한 버전. 다르게 고르면 설정이 바뀔 수 있습니다'}>
        <select className={INPUT} value={ver} onChange={(e) => setVersion(e.target.value)}>{settings?.versions.map((v) => <option key={v.kubespray} value={v.kubespray}>{v.kubespray} · K8S {v.k8sMin}–{v.k8sMax}</option>)}</select>
      </Field>
      <ProjectField value={project} onChange={setProject} />
      <Field label="브랜치" hint="이 클러스터 구성을 담는 GitLab 브랜치. 없으면 구성 파일을 만들 때 생깁니다"><input className={INPUT} value={branch ?? fill(settings?.branch)} spellCheck={false} onChange={(e) => setBranch(e.target.value)} /></Field>
      <Field label="인벤토리"><input className={INPUT} value={inv ?? fill(settings?.inventoryPath)} spellCheck={false} onChange={(e) => setInv(e.target.value)} /></Field>
      <Field label="extra vars" hint="비우면 인벤토리 옆 group_vars 만 씁니다"><input className={INPUT} value={extra ?? fill(settings?.extraVarsPath)} spellCheck={false} onChange={(e) => setExtra(e.target.value)} /></Field>
    </FormDialog>
  );
}

/** 등록할 때 잘못 넣은 브랜치·경로·버전을 고친다. Git 파일은 그대로다. */
export function BuildEditDialog({ build, onClose }: { build: BuildCluster; onClose: () => void }) {
  const save = useUpdateBuild(build.clusterId);
  const toast = useToast();
  const [v, setV] = useState({ project: build.project, branch: build.branch, inventoryPath: build.inventoryPath, extraVarsPath: build.extraVarsPath ?? '', kubesprayVersion: build.kubesprayVersion });
  const text = (k: 'branch' | 'inventoryPath' | 'extraVarsPath') => <input className={INPUT} value={v[k]} spellCheck={false} onChange={(e) => setV({ ...v, [k]: e.target.value })} />;
  return (
    <FormDialog title="등록 정보" ok="저장" busy={save.isPending} disabled={!v.branch || !v.inventoryPath} onClose={onClose}
      onSubmit={() => save.mutate(v, { onSuccess: onClose, onError: (e) => toast.error('저장 실패', formatApiError(e)) })}>
      <ProjectField value={v.project} onChange={(project) => setV({ ...v, project })} />
      <Field label="브랜치">{text('branch')}</Field>
      <Field label="인벤토리">{text('inventoryPath')}</Field>
      <Field label="extra vars">{text('extraVarsPath')}</Field>
      <Field label="Kubespray" hint="이 클러스터를 설치한 버전. 업그레이드하면 자동으로 바뀝니다">
        <select className={INPUT} value={v.kubesprayVersion} onChange={(e) => setV({ ...v, kubesprayVersion: e.target.value })}>{build.versions.map((x) => <option key={x.kubespray}>{x.kubespray}</option>)}</select>
      </Field>
    </FormDialog>
  );
}

export function FilesDialog({ build, onClose }: { build: BuildCluster; onClose: () => void }) {
  const create = useCreateBuildFiles(build.clusterId);
  const toast = useToast();
  const [cp, setCp] = useState('');
  const [workers, setWorkers] = useState('');
  const [k8s, setK8s] = useState(build.versions.find((v) => v.kubespray === build.kubesprayVersion)?.k8sMax ?? '');
  const [cni, setCni] = useState('calico');
  const [pods, setPods] = useState('10.233.64.0/18');
  const [svc, setSvc] = useState('10.233.0.0/18');
  const a = parseHosts(cp);
  const b = parseHosts(workers);
  const bad = a.bad ?? b.bad;
  return (
    <FormDialog wide title="구성 파일 만들기" ok="MR 만들기" busy={create.isPending} disabled={!!bad || a.hosts.length === 0 || !k8s} onClose={onClose}
      onSubmit={() => create.mutate({ controlPlane: a.hosts, workers: b.hosts, k8sVersion: k8s, networkPlugin: cni, podsSubnet: pods, serviceSubnet: svc }, {
        onSuccess: (m) => { toast.success(`MR !${m.iid} 만듦`); onClose(); }, onError: (e) => toast.error('구성 파일 만들기 실패', formatApiError(e)),
      })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="컨트롤 플레인 · etcd" hint="한 줄에 이름과 IP. 홀수로 둡니다"><textarea className={cn(AREA, 'h-24')} spellCheck={false} placeholder="node-m01 10.0.0.11" value={cp} onChange={(e) => setCp(e.target.value)} /></Field>
        <Field label="워커" hint="비우면 컨트롤 플레인이 워커를 겸합니다"><textarea className={cn(AREA, 'h-24')} spellCheck={false} placeholder="node-w01 10.0.0.21" value={workers} onChange={(e) => setWorkers(e.target.value)} /></Field>
        <Field label="K8S 버전"><input className={INPUT} value={k8s} spellCheck={false} onChange={(e) => setK8s(e.target.value)} /></Field>
        <Field label="CNI"><select className={INPUT} value={cni} onChange={(e) => setCni(e.target.value)}>{['calico', 'cilium', 'flannel', 'kube-ovn'].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="파드 대역" hint="다른 클러스터·사내망과 겹치지 않아야 합니다"><input className={INPUT} value={pods} spellCheck={false} onChange={(e) => setPods(e.target.value)} /></Field>
        <Field label="서비스 대역"><input className={INPUT} value={svc} spellCheck={false} onChange={(e) => setSvc(e.target.value)} /></Field>
      </div>
      {bad && <p className="text-sm text-status-critical">읽을 수 없는 줄 — {bad}</p>}
    </FormDialog>
  );
}

export function VariableDialog({ clusterId, name: initial = '', value: before = '', onClose }: { clusterId: string; name?: string; value?: string; onClose: () => void }) {
  const edit = useEditBuildConfig(clusterId);
  const toast = useToast();
  const [name, setName] = useState(initial);
  const [value, setValue] = useState(before);
  return (
    <FormDialog title={initial || '변수 추가'} ok="MR 만들기" busy={edit.isPending} disabled={!name || !value || value === before} onClose={onClose}
      onSubmit={() => edit.mutate({ variable: name, value }, { onSuccess: (m) => { toast.success(`MR !${m.iid} 만듦`); onClose(); }, onError: (e) => toast.error('MR 만들기 실패', formatApiError(e)) })}>
      {!initial && <Field label="변수"><input className={INPUT} value={name} autoFocus spellCheck={false} onChange={(e) => setName(e.target.value)} /></Field>}
      <Field label="값" hint="YAML 값. 비밀값은 넣을 수 없습니다"><input className={INPUT} value={value} autoFocus={!!initial} spellCheck={false} onChange={(e) => setValue(e.target.value)} /></Field>
    </FormDialog>
  );
}

const KINDS = ['add_node', 'upgrade', 'remove_node', 'install'] as const;

export function NewRunDialog({ build, onClose }: { build: BuildCluster; onClose: () => void }) {
  const [kind, setKind] = useState<BuildKind>(build.preparing ? 'install' : 'add_node');
  const [hosts, setHosts] = useState('');
  const [node, setNode] = useState('');
  const [ungraceful, setUngraceful] = useState(false);
  const [serial, setSerial] = useState(1);
  const [note, setNote] = useState('');
  const config = useBuildConfig(build.clusterId).data;
  const path = useUpgradePath(build.clusterId, kind === 'upgrade');
  const create = useCreateBuildRun(build.clusterId);
  const edit = useEditBuildConfig(build.clusterId);
  const toast = useToast();
  const next = path.data?.steps[0];
  // 인벤토리에 이미 있는 서버는 이름만 적어도 된다
  const known = new Map(config?.hosts.map((h) => [h.name, h.address]));
  const parsed = parseHosts(hosts.split('\n').map((l) => (known.has(l.trim()) ? `${l.trim()} ${known.get(l.trim())}` : l)).join('\n'));
  const workers = config?.hosts.filter((h) => h.roles.length === 1 && h.roles[0] === 'kube_node') ?? [];
  const ready = kind === 'install' || (kind === 'add_node' ? parsed.hosts.length > 0 && !parsed.bad : kind === 'upgrade' ? !!next : !!node);
  const submit = async () => {
    const body: BuildRunInput = {
      kind, note: note.trim() || undefined,
      ...(kind === 'add_node' && { nodes: parsed.hosts.map((h) => h.name) }),
      ...(kind === 'upgrade' && next && { kubesprayVersion: next.kubespray, k8sVersion: next.k8s, serial }),
      ...(kind === 'remove_node' && { nodes: [node], ungraceful }),
    };
    let run: BuildRun;
    try {
      run = await create.mutateAsync(body);
    } catch (e) {
      toast.error('작업 만들기 실패', formatApiError(e));
      return;
    }
    onClose();
    const change = kind === 'install' ? null : editFor(kind, run.params, parsed.hosts.filter((h) => !known.has(h.name)));
    if (!change) return;
    try {
      toast.success(`MR !${(await edit.mutateAsync(change)).iid} 만듦`);
    } catch (e) {
      toast.error('MR 만들기 실패', formatApiError(e));
    }
  };
  return (
    <FormDialog title="새 작업" ok="만들기" busy={create.isPending} disabled={!ready} onSubmit={() => void submit()} onClose={onClose}>
      {!build.preparing && <SegTabs label="작업" value={kind} onChange={setKind} fill options={KINDS.filter((k) => k !== 'install').map((k) => [k, KIND_META[k].label] as const)} />}
      {kind === 'add_node' && (
        <>
          <Field label="새 워커" hint="한 줄에 이름과 IP. 인벤토리에 이미 적었으면 이름만"><textarea className={cn(AREA, 'h-24')} autoFocus spellCheck={false} placeholder="node-w04 10.0.0.24" value={hosts} onChange={(e) => setHosts(e.target.value)} /></Field>
          {parsed.bad && <p className="text-sm text-status-critical">읽을 수 없는 줄 — {parsed.bad}</p>}
        </>
      )}
      {kind === 'upgrade' && (path.isError ? <p className="text-sm text-status-critical">{formatApiError(path.error)}</p> : path.data && !next ? <p className="text-sm">더 올릴 버전이 없습니다</p> : next && (
        <>
          <dl className="detail-section">
            <dt>Kubespray</dt><dd>{path.data?.kubespray === next.kubespray ? next.kubespray : `${path.data?.kubespray} → ${next.kubespray}`}</dd><dt>K8S</dt><dd>{path.data?.k8s} → {next.k8s}</dd>
            <dt title="한 번에 한 단계만 올립니다">남은 단계</dt><dd>{path.data?.steps.slice(1).map((s) => s.k8s).join(' → ') || '없음'}</dd>
          </dl>
          <Field label="동시 노드" hint="한꺼번에 비우고 올릴 노드 수"><input className={cn(INPUT, 'max-w-24')} type="number" min={1} max={50} value={serial} onChange={(e) => setSerial(Math.min(50, Math.max(1, Number(e.target.value) || 1)))} /></Field>
        </>
      ))}
      {kind === 'remove_node' && (
        <>
          <Field label="워커"><select className={INPUT} value={node} onChange={(e) => setNode(e.target.value)}><option value="">고르기</option>{workers.map((h) => <option key={h.name} value={h.name}>{h.name} · {h.address}</option>)}</select></Field>
          <label className="inline-flex items-center gap-2 text-sm" title="접속할 수 없는 서버를 클러스터에서만 뺍니다. 서버의 K8S 설정은 남습니다">
            <input type="checkbox" className="accent-primary" checked={ungraceful} onChange={(e) => setUngraceful(e.target.checked)} />꺼진 서버
          </label>
        </>
      )}
      {kind === 'install' && <p className="text-sm">{build.name} · {build.kubesprayVersion}</p>}
      <Field label="메모"><input className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </FormDialog>
  );
}

export function CheckDialog({ run, onClose }: { run: BuildRun; onClose: () => void }) {
  const form = useSshForm();
  const act = useBuildAction(run.clusterId!, run.id);
  const toast = useToast();
  return (
    <FormDialog title={KIND_META[run.kind].pre} ok="점검 시작" busy={act.isPending} disabled={!form.ready} onClose={onClose}
      onSubmit={() => act.mutate({ action: 'check', body: { ssh: form.value } }, { onSuccess: onClose, onError: (e) => toast.error('점검 시작 실패', formatApiError(e)) })}>
      <SshFields form={form} />
    </FormDialog>
  );
}

export function StartDialog({ run, onClose }: { run: BuildRun; onClose: () => void }) {
  const form = useSshForm();
  const act = useBuildAction(run.clusterId!, run.id);
  const toast = useToast();
  const [vault, setVault] = useState('');
  const [confirm, setConfirm] = useState('');
  const word = run.kind === 'remove_node' ? run.params.nodes![0] : run.clusterName;
  return (
    <FormDialog title={`${KIND_META[run.kind].start} — ${target(run)}`} ok={KIND_META[run.kind].start} busy={act.isPending} disabled={!form.ready || confirm !== word} onClose={onClose}
      onSubmit={() => act.mutate({ action: 'start', body: { ssh: form.value, vaultPassword: vault || undefined, confirm } }, { onSuccess: onClose, onError: (e) => toast.error('시작 실패', formatApiError(e)) })}>
      <SshFields form={form} />
      <Field label="Vault 비밀번호" hint="ansible-vault 로 암호화한 값이 있을 때만. 저장하지 않습니다"><input className={INPUT} type="password" autoComplete="off" value={vault} onChange={(e) => setVault(e.target.value)} /></Field>
      <Field label={`확인 — ${word} 입력`}><input className={INPUT} value={confirm} spellCheck={false} autoComplete="off" onChange={(e) => setConfirm(e.target.value)} /></Field>
    </FormDialog>
  );
}
