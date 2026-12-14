/**
 * 간트용 구간 변환.
 * kube-apiserver·Argo CD·Event 원본을 GanttTask 로 정규화한다.
 * 입력 타입은 필요한 필드만 구조적으로 선언해 클라이언트 라이브러리 버전에 묶이지 않게 한다.
 */
import type { GanttTask } from '../core/spec';

const ms = (v: string | Date | undefined | null): number | null => {
  if (v == null) return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/* ───────── Job / CronJob ───────── */

export interface JobLike {
  metadata?: {
    name?: string;
    namespace?: string;
    uid?: string;
    ownerReferences?: { kind?: string; name?: string }[];
  };
  status?: {
    startTime?: string | Date;
    completionTime?: string | Date;
    conditions?: { type?: string; status?: string; lastTransitionTime?: string | Date }[];
  };
}

export function tasksFromJobs(jobs: JobLike[]): GanttTask[] {
  const out: GanttTask[] = [];
  for (const job of jobs) {
    const start = ms(job.status?.startTime);
    if (start == null) continue; // 아직 시작 안 한 Job
    const failed = job.status?.conditions?.find((c) => c.type === 'Failed' && c.status === 'True');
    const complete = ms(job.status?.completionTime);
    const end = complete ?? (failed ? ms(failed.lastTransitionTime) : null);
    const cron = job.metadata?.ownerReferences?.find((o) => o.kind === 'CronJob')?.name;
    const name = job.metadata?.name ?? 'job';
    out.push({
      id: `job/${job.metadata?.namespace ?? ''}/${job.metadata?.uid ?? name}`,
      label: cron ? `${cron} (CronJob)` : name,
      category: 'job',
      status: failed ? 'failed' : end != null ? 'succeeded' : 'running',
      start,
      end,
      namespace: job.metadata?.namespace,
      detail: cron ? `Job ${name}` : undefined,
    });
  }
  return out;
}

/* ───────── Argo CD 동기화 이력 ───────── */

export interface ArgoAppLike {
  metadata?: { name?: string; namespace?: string };
  spec?: { destination?: { namespace?: string } };
  status?: {
    history?: { id?: number; revision?: string; deployStartedAt?: string; deployedAt?: string }[];
    operationState?: { phase?: string; startedAt?: string; finishedAt?: string; syncResult?: { revision?: string } };
  };
}

export function tasksFromArgoApps(apps: ArgoAppLike[]): GanttTask[] {
  const out: GanttTask[] = [];
  for (const app of apps) {
    const name = app.metadata?.name ?? 'app';
    const ns = app.spec?.destination?.namespace;
    for (const h of app.status?.history ?? []) {
      const end = ms(h.deployedAt);
      const start = ms(h.deployStartedAt) ?? end;
      if (start == null) continue;
      out.push({
        id: `argo/${name}/${h.id ?? start}`,
        label: `${name} 배포`,
        category: 'deploy',
        status: 'succeeded',
        start,
        end,
        namespace: ns,
        detail: h.revision ? `revision ${h.revision.slice(0, 8)}` : undefined,
      });
    }
    // 현재 진행 중이거나 실패한 동기화 (history 에는 성공만 남는다)
    const op = app.status?.operationState;
    const opStart = ms(op?.startedAt);
    if (op && opStart != null && op.phase !== 'Succeeded') {
      const running = op.phase === 'Running' || op.phase === 'Terminating';
      out.push({
        id: `argo/${name}/op-${opStart}`,
        label: `${name} 배포`,
        category: 'deploy',
        status: running ? 'running' : 'failed',
        start: opStart,
        end: running ? null : ms(op.finishedAt),
        namespace: ns,
        detail: `sync ${op.phase ?? ''}`.trim(),
      });
    }
  }
  return out;
}

/* ───────── Event 쌍 → 구간 (노드 cordon ~ uncordon 등) ───────── */

export interface EventLike {
  reason?: string;
  involvedObject?: { kind?: string; name?: string };
  eventTime?: string | Date | null;
  lastTimestamp?: string | Date | null;
  firstTimestamp?: string | Date | null;
  metadata?: { creationTimestamp?: string | Date };
}

const eventTime = (e: EventLike): number | null =>
  ms(e.eventTime ?? null) ?? ms(e.lastTimestamp ?? null) ?? ms(e.firstTimestamp ?? null) ?? ms(e.metadata?.creationTimestamp);

/**
 * 같은 대상(involvedObject)의 startReason 이벤트와 그 다음 endReason 이벤트를 하나의 구간으로 묶는다.
 * 끝 이벤트가 없으면 진행 중(end=null).
 * 시작 없이 끝만 있으면(이벤트 보존 기간이 지나 시작 이벤트가 사라진 경우 등) 시작 시각을 지어내지 않고
 * 막대에서 빼서 unknownStart 로 돌려준다.
 */
export function pairEvents(
  events: EventLike[],
  opts: {
    startReason: string;
    endReason: string;
    category: GanttTask['category'];
    label: (objectName: string) => string;
  },
): { tasks: GanttTask[]; unknownStart: string[] } {
  const byObj = new Map<string, { t: number; kind: 'start' | 'end' }[]>();
  for (const e of events) {
    const kind = e.reason === opts.startReason ? 'start' : e.reason === opts.endReason ? 'end' : null;
    const t = eventTime(e);
    const name = e.involvedObject?.name;
    if (!kind || t == null || !name) continue;
    const list = byObj.get(name) ?? [];
    list.push({ t, kind });
    byObj.set(name, list);
  }
  const out: GanttTask[] = [];
  const unknownStart: string[] = [];
  for (const [name, list] of byObj) {
    list.sort((a, b) => a.t - b.t);
    let open: number | null = null;
    for (const ev of list) {
      if (ev.kind === 'start') {
        if (open == null) open = ev.t; // 중복 시작은 첫 시각 유지
      } else if (open == null) {
        if (!unknownStart.includes(name)) unknownStart.push(name);
      } else {
        out.push({ id: `${opts.category}/${name}/${open}`, label: opts.label(name), category: opts.category, status: 'succeeded', start: open, end: ev.t });
        open = null;
      }
    }
    if (open != null) {
      out.push({ id: `${opts.category}/${name}/${open}`, label: opts.label(name), category: opts.category, status: 'running', start: open, end: null });
    }
  }
  return { tasks: out, unknownStart };
}

/** 기간과 겹치는 작업만 남기고 정렬 */
export function clipToRange(tasks: GanttTask[], start: number, end: number, sort: 'start' | 'category' = 'start'): GanttTask[] {
  const order: Record<GanttTask['category'], number> = { maintenance: 0, deploy: 1, job: 2 };
  return tasks
    .filter((t) => t.start <= end && (t.end ?? Infinity) >= start)
    .sort((a, b) => (sort === 'category' ? order[a.category] - order[b.category] : 0) || a.start - b.start || a.label.localeCompare(b.label));
}

export interface Conflict {
  start: number;
  end: number;
  maintenance: GanttTask;
  deploy: GanttTask;
}

/** 유지보수 구간과 배포 구간이 겹치는 시간대 (진행 중 작업은 now 까지로 본다) */
export function findConflicts(tasks: readonly GanttTask[], now: number): Conflict[] {
  const maint = tasks.filter((t) => t.category === 'maintenance');
  const deploys = tasks.filter((t) => t.category === 'deploy');
  const out: Conflict[] = [];
  for (const m of maint) {
    const mEnd = m.end ?? now;
    for (const d of deploys) {
      const s = Math.max(m.start, d.start);
      const e = Math.min(mEnd, d.end ?? now);
      if (e > s) out.push({ start: s, end: e, maintenance: m, deploy: d });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
