// 4단계 — 내용을 확인하고 등록한다. 중간에 실패하면 그 단계에서 멈추고, 이어서 하면 거기부터 다시 한다.
import { MacCard } from '@/components/ui/MacCard';
import { formatNumber } from '@/lib/utils';
import type { BuildApiMode } from '@/types';
import { StepDot } from '../BuildStepper';
import { API_MODE_NAME } from './ApiAddress';
import { cpsOf, workersOf, type Draft } from './draft';
import type { PlanCheck } from './StepInventory';

export const REGISTER_STEPS = [['클러스터 등록', 'PEP 에 설치 전 클러스터로 등록'], ['구성 올리기', '구성을 검사하고 브랜치에 MR 을 만듭니다'], ['신규 구축 작업', 'MR 이 병합되면 점검을 시작할 수 있습니다']] as const;
export interface Progress { at: number; failed: boolean; notes: string[] }

export function StepRegister({ draft, check, runnerName, api, progress }: { draft: Draft; check: PlanCheck | undefined; runnerName: string; api: { mode: BuildApiMode | null; address: string }; progress: Progress | null }) {
  const cps = cpsOf(draft);
  const pods = /^kube_pods_subnet:\s*(\S+)/m.exec(draft.source?.extraVars ?? '')?.[1];
  const rows: [string, string][] = [
    ['클러스터', draft.name], ['실행 클러스터', runnerName], ['버전', `Kubespray ${draft.kubespray} · K8S ${draft.k8s}`],
    ['노드', `컨트롤 플레인 ${formatNumber(cps.length)} · 워커 ${formatNumber(workersOf(draft).length)}`],
    ['컨트롤 플레인', cps.map((n) => (n.rack ? `${n.name} (${n.rack})` : n.name)).join(', ')],
    ['API 주소', api.mode ? `${api.address} · ${API_MODE_NAME(api.mode)}` : '—'], ['CNI · 파드 대역', [draft.cni, pods].filter(Boolean).join(' · ')], ['동시 작업', check ? `${formatNumber(check.forks)}대씩` : '—'],
  ];
  return (
    <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
      <dl className="detail-section">{rows.map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <MacCard title="등록">
        <ol className="flex flex-col gap-3">
          {REGISTER_STEPS.map(([label, hint], i) => {
            const mark = !progress || i > progress.at ? 'wait' : i < progress.at ? 'done' : progress.failed ? 'fail' : 'now';
            return <li key={label} className="flex items-center gap-3 text-sm" title={hint}><StepDot mark={mark} no={i + 1} small /><span>{label}</span><span className="text-xs text-muted-foreground">{progress?.notes[i]}</span></li>;
          })}
        </ol>
      </MacCard>
    </div>
  );
}
