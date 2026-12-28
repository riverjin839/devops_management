import {
  Boxes,
  Server,
  Settings as SettingsIcon,
  Network,
  Database,
  Layers,
  ScrollText,
  Package,
  ShieldCheck,
  Puzzle,
} from 'lucide-react';

// ── Lens 식 카테고리 내비 모델 ────────────────────────────────────────────────
type LeafMode = 'kind' | 'overview' | 'events' | 'helm' | 'crd' | 'nsdash';
export interface NavLeaf { id: string; label: string; mode: LeafMode; kind?: string }
interface NavCat { id: string; label: string; icon: React.ComponentType<{ className?: string }>; leaves: NavLeaf[] }

export const NAV: NavCat[] = [
  { id: 'cluster', label: 'Cluster', icon: Layers, leaves: [{ id: 'overview', label: '개요', mode: 'overview' }] },
  { id: 'nodes', label: 'Nodes', icon: Server, leaves: [{ id: 'nodes', label: 'Nodes', mode: 'kind', kind: 'nodes' }] },
  {
    id: 'namespaces', label: 'Namespaces', icon: Layers, leaves: [
      { id: 'namespaces', label: '목록', mode: 'kind', kind: 'namespaces' },
      { id: 'ns-dashboard', label: '대시보드', mode: 'nsdash' },
    ],
  },
  {
    id: 'workloads', label: 'Workloads', icon: Boxes, leaves: [
      { id: 'pods', label: 'Pods', mode: 'kind', kind: 'pods' },
      { id: 'deployments', label: 'Deployments', mode: 'kind', kind: 'deployments' },
      { id: 'daemonsets', label: 'DaemonSets', mode: 'kind', kind: 'daemonsets' },
      { id: 'statefulsets', label: 'StatefulSets', mode: 'kind', kind: 'statefulsets' },
      { id: 'replicasets', label: 'ReplicaSets', mode: 'kind', kind: 'replicasets' },
      { id: 'replicationcontrollers', label: 'Replication Controllers', mode: 'kind', kind: 'replicationcontrollers' },
      { id: 'jobs', label: 'Jobs', mode: 'kind', kind: 'jobs' },
      { id: 'cronjobs', label: 'CronJobs', mode: 'kind', kind: 'cronjobs' },
    ],
  },
  {
    id: 'config', label: 'Config', icon: SettingsIcon, leaves: [
      { id: 'configmaps', label: 'ConfigMaps', mode: 'kind', kind: 'configmaps' },
      { id: 'secrets', label: 'Secrets', mode: 'kind', kind: 'secrets' },
      { id: 'resourcequotas', label: 'Resource Quotas', mode: 'kind', kind: 'resourcequotas' },
      { id: 'limitranges', label: 'Limit Ranges', mode: 'kind', kind: 'limitranges' },
      { id: 'horizontalpodautoscalers', label: 'HPA', mode: 'kind', kind: 'horizontalpodautoscalers' },
      { id: 'poddisruptionbudgets', label: 'Pod Disruption Budgets', mode: 'kind', kind: 'poddisruptionbudgets' },
      { id: 'priorityclasses', label: 'Priority Classes', mode: 'kind', kind: 'priorityclasses' },
      { id: 'runtimeclasses', label: 'Runtime Classes', mode: 'kind', kind: 'runtimeclasses' },
      { id: 'leases', label: 'Leases', mode: 'kind', kind: 'leases' },
      { id: 'mutatingwebhookconfigurations', label: 'Mutating Webhooks', mode: 'kind', kind: 'mutatingwebhookconfigurations' },
      { id: 'validatingwebhookconfigurations', label: 'Validating Webhooks', mode: 'kind', kind: 'validatingwebhookconfigurations' },
      { id: 'validatingadmissionpolicies', label: 'Validating Admission Policies', mode: 'kind', kind: 'validatingadmissionpolicies' },
      { id: 'validatingadmissionpolicybindings', label: 'VAP Bindings', mode: 'kind', kind: 'validatingadmissionpolicybindings' },
    ],
  },
  {
    id: 'network', label: 'Network', icon: Network, leaves: [
      { id: 'services', label: 'Services', mode: 'kind', kind: 'services' },
      { id: 'endpoints', label: 'Endpoints', mode: 'kind', kind: 'endpoints' },
      { id: 'endpointslices', label: 'Endpoint Slices', mode: 'kind', kind: 'endpointslices' },
      { id: 'ingresses', label: 'Ingresses', mode: 'kind', kind: 'ingresses' },
      { id: 'ingressclasses', label: 'Ingress Classes', mode: 'kind', kind: 'ingressclasses' },
      { id: 'networkpolicies', label: 'Network Policies', mode: 'kind', kind: 'networkpolicies' },
    ],
  },
  {
    id: 'storage', label: 'Storage', icon: Database, leaves: [
      { id: 'pvc', label: 'Persistent Volume Claims', mode: 'kind', kind: 'persistentvolumeclaims' },
      { id: 'persistentvolumes', label: 'Persistent Volumes', mode: 'kind', kind: 'persistentvolumes' },
      { id: 'storageclasses', label: 'Storage Classes', mode: 'kind', kind: 'storageclasses' },
    ],
  },
  { id: 'events', label: 'Events', icon: ScrollText, leaves: [{ id: 'events', label: 'Events', mode: 'events' }] },
  { id: 'helm', label: 'Helm', icon: Package, leaves: [{ id: 'helm', label: 'Releases', mode: 'helm' }] },
  {
    id: 'accesscontrol', label: 'Access Control', icon: ShieldCheck, leaves: [
      { id: 'serviceaccounts', label: 'ServiceAccounts', mode: 'kind', kind: 'serviceaccounts' },
      { id: 'roles', label: 'Roles', mode: 'kind', kind: 'roles' },
      { id: 'rolebindings', label: 'RoleBindings', mode: 'kind', kind: 'rolebindings' },
      { id: 'clusterroles', label: 'ClusterRoles', mode: 'kind', kind: 'clusterroles' },
      { id: 'clusterrolebindings', label: 'ClusterRoleBindings', mode: 'kind', kind: 'clusterrolebindings' },
    ],
  },
  { id: 'customresources', label: 'Custom Resources', icon: Puzzle, leaves: [{ id: 'crd', label: 'CRDs', mode: 'crd' }] },
];

export const ALL_LEAVES = NAV.flatMap((c) => c.leaves);
