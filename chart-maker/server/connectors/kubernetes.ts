/**
 * kube-apiserver 연동. 요청자의 토큰으로 호출하면 K8s RBAC 가 그대로 적용된다.
 */
import * as k8s from '@kubernetes/client-node';
import type { ArgoAppLike, EventLike, JobLike } from '../../src/transforms/intervals';
import type { OwnedLike, PodLike } from '../../src/transforms/tree';
import type { NetworkPolicyLike } from '../../src/transforms/flows';
import type { NodeLike } from '../../src/transforms/regions';

export interface VpaLike {
  metadata?: { name?: string; namespace?: string };
  spec?: { targetRef?: { kind?: string; name?: string } };
  status?: { recommendation?: { containerRecommendations?: { containerName?: string; target?: Record<string, string> }[] } };
}

export interface ClusterSource {
  /** 'all' = 클러스터 전체 조회 권한 있음 */
  allowedNamespaces(requested: string[]): Promise<string[] | 'all'>;
  listJobs(namespaces: string[] | 'all', labelSelector?: string): Promise<JobLike[]>;
  listNodeEvents(): Promise<EventLike[]>;
  listArgoApps(): Promise<ArgoAppLike[]>;
  listVpas(namespaces: string[] | 'all'): Promise<VpaLike[]>;
  listPods(namespaces: string[] | 'all'): Promise<PodLike[]>;
  listReplicaSets(namespaces: string[] | 'all'): Promise<OwnedLike[]>;
  listNetworkPolicies(namespaces: string[] | 'all'): Promise<NetworkPolicyLike[]>;
  /** 클러스터 범위 자원 — 호출 전에 allowedNamespaces 가 'all' 인지 확인할 것 */
  listNodes(): Promise<NodeLike[]>;
  /** 토큰의 K8s 사용자 이름 (SelfSubjectReview, K8s 1.28+). 알 수 없으면 null */
  whoami?(): Promise<string | null>;
}

export function kubeConfigFor(userToken?: string): k8s.KubeConfig {
  const kc = new k8s.KubeConfig();
  kc.loadFromDefault(); // in-cluster 또는 ~/.kube/config
  if (!userToken) return kc;
  const cluster = kc.getCurrentCluster();
  if (!cluster) throw new Error('kubeconfig 에 현재 cluster 가 없습니다');
  const user = { name: 'request-user', token: userToken };
  const ctx = { name: 'request-ctx', cluster: cluster.name, user: user.name };
  const scoped = new k8s.KubeConfig();
  scoped.loadFromOptions({ clusters: [cluster], users: [user], contexts: [ctx], currentContext: ctx.name });
  return scoped;
}

export class KubernetesClient implements ClusterSource {
  private core: k8s.CoreV1Api;
  private apps: k8s.AppsV1Api;
  private batch: k8s.BatchV1Api;
  private custom: k8s.CustomObjectsApi;
  private authz: k8s.AuthorizationV1Api;
  private net: k8s.NetworkingV1Api;
  private authn: k8s.AuthenticationV1Api;

  constructor(
    kc: k8s.KubeConfig,
    private readonly opts: { argoNamespace?: string } = {},
  ) {
    this.core = kc.makeApiClient(k8s.CoreV1Api);
    this.batch = kc.makeApiClient(k8s.BatchV1Api);
    this.apps = kc.makeApiClient(k8s.AppsV1Api);
    this.custom = kc.makeApiClient(k8s.CustomObjectsApi);
    this.authz = kc.makeApiClient(k8s.AuthorizationV1Api);
    this.net = kc.makeApiClient(k8s.NetworkingV1Api);
    this.authn = kc.makeApiClient(k8s.AuthenticationV1Api);
  }

  async whoami(): Promise<string | null> {
    try {
      const r = await this.authn.createSelfSubjectReview({ body: { apiVersion: 'authentication.k8s.io/v1', kind: 'SelfSubjectReview' } });
      return r.status?.userInfo?.username ?? null;
    } catch {
      // 1.28 미만 클러스터 등 — 호출자가 다른 방법으로 구분
      return null;
    }
  }

  private async can(verb: string, resource: string, namespace?: string): Promise<boolean> {
    const r = await this.authz.createSelfSubjectAccessReview({
      body: { apiVersion: 'authorization.k8s.io/v1', kind: 'SelfSubjectAccessReview', spec: { resourceAttributes: { verb, resource, namespace } } },
    });
    return r.status?.allowed === true;
  }

  async allowedNamespaces(requested: string[]): Promise<string[] | 'all'> {
    if (requested.length === 0) {
      if (await this.can('list', 'pods')) return 'all';
      throw Object.assign(new Error('클러스터 전체 조회 권한이 없습니다. namespaces 를 지정하세요'), { status: 403 });
    }
    const checks = await Promise.all(requested.map(async (ns) => ((await this.can('list', 'pods', ns)) ? ns : null)));
    const ok = checks.filter((n): n is string => n != null);
    const denied = requested.filter((n) => !ok.includes(n));
    if (denied.length) throw Object.assign(new Error(`권한 없는 네임스페이스: ${denied.join(', ')}`), { status: 403 });
    return ok;
  }

  async listJobs(namespaces: string[] | 'all', labelSelector?: string): Promise<JobLike[]> {
    if (namespaces === 'all') return (await this.batch.listJobForAllNamespaces({ labelSelector })).items;
    const lists = await Promise.all(namespaces.map((namespace) => this.batch.listNamespacedJob({ namespace, labelSelector })));
    return lists.flatMap((l) => l.items);
  }

  async listNodeEvents(): Promise<EventLike[]> {
    const res = await this.core.listEventForAllNamespaces({ fieldSelector: 'involvedObject.kind=Node' });
    return res.items.filter((e) => e.reason === 'NodeNotSchedulable' || e.reason === 'NodeSchedulable');
  }

  async listArgoApps(): Promise<ArgoAppLike[]> {
    const res = (await this.custom.listNamespacedCustomObject({
      group: 'argoproj.io',
      version: 'v1alpha1',
      namespace: this.opts.argoNamespace ?? 'argocd',
      plural: 'applications',
    })) as { items?: ArgoAppLike[] };
    return res.items ?? [];
  }

  async listPods(namespaces: string[] | 'all'): Promise<PodLike[]> {
    if (namespaces === 'all') return (await this.core.listPodForAllNamespaces()).items;
    return (await Promise.all(namespaces.map((namespace) => this.core.listNamespacedPod({ namespace })))).flatMap((l) => l.items);
  }

  async listReplicaSets(namespaces: string[] | 'all'): Promise<OwnedLike[]> {
    if (namespaces === 'all') return (await this.apps.listReplicaSetForAllNamespaces()).items;
    return (await Promise.all(namespaces.map((namespace) => this.apps.listNamespacedReplicaSet({ namespace })))).flatMap((l) => l.items);
  }

  async listNetworkPolicies(namespaces: string[] | 'all'): Promise<NetworkPolicyLike[]> {
    if (namespaces === 'all') return (await this.net.listNetworkPolicyForAllNamespaces()).items;
    return (await Promise.all(namespaces.map((namespace) => this.net.listNamespacedNetworkPolicy({ namespace })))).flatMap((l) => l.items);
  }

  async listNodes(): Promise<NodeLike[]> {
    return (await this.core.listNode()).items;
  }

  async listVpas(namespaces: string[] | 'all'): Promise<VpaLike[]> {
    const base = { group: 'autoscaling.k8s.io', version: 'v1', plural: 'verticalpodautoscalers' };
    if (namespaces === 'all') return ((await this.custom.listClusterCustomObject(base)) as { items?: VpaLike[] }).items ?? [];
    const lists = await Promise.all(namespaces.map((namespace) => this.custom.listNamespacedCustomObject({ ...base, namespace }) as Promise<{ items?: VpaLike[] }>));
    return lists.flatMap((l) => l.items ?? []);
  }
}

/** K8s quantity → 숫자 (memory=bytes, cpu=cores) */
export function parseQuantity(q: string): number {
  const m = /^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/.exec(q.trim());
  if (!m) throw new Error(`잘못된 quantity: ${q}`);
  const n = Number(m[1]);
  const mult: Record<string, number> = {
    '': 1, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18,
    Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, Pi: 2 ** 50, Ei: 2 ** 60,
  };
  const k = mult[m[2]!];
  if (k === undefined) throw new Error(`알 수 없는 단위: ${q}`);
  return n * k;
}
