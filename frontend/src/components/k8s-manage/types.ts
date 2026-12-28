export interface DetailTarget {
  kind: 'k8s' | 'crd' | 'helm';
  resourceKind?: string;
  group?: string; version?: string; plural?: string;
  namespace: string;
  name: string;
  editable?: boolean;
}
