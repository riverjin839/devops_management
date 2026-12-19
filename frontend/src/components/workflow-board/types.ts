import type { WorkflowUpdate } from '@/types';

export type WorkflowUpdateMutation = { mutate: (v: { id: string; d: WorkflowUpdate }) => void; isPending: boolean };
