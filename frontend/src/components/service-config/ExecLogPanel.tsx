// 서비스 구성 실행 로그 — 수집·적용 로그를 한 패널·한 「로그 보기」 토글로 보인다.
// 둘 다 내용이 있을 때만 탭을 보이고, 새 실행이 시작되면 상위가 해당 탭으로 옮긴다(SSH 수집은 아직 자기 모달 안에서 돈다).
import { RunLogPanel, SegTabs } from '@/components/common';
import type { RunLog } from '@/hooks/useRunLog';

export type ExecLogTab = 'collect' | 'apply';

interface Props {
  collect: RunLog;
  apply: RunLog;
  tab: ExecLogTab;
  onTabChange: (t: ExecLogTab) => void;
  show: boolean;
  onShowChange: (v: boolean) => void;
}

export function ExecLogPanel({ collect, apply, tab, onTabChange, show, onShowChange }: Props) {
  const hasCollect = collect.running || collect.lines.length > 0;
  const hasApply = apply.running || apply.lines.length > 0;
  if (!hasCollect && !hasApply) return null;
  const active: ExecLogTab = hasCollect && hasApply ? tab : hasApply ? 'apply' : 'collect';
  return (
    <div className="space-y-2">
      {hasCollect && hasApply && (
        <SegTabs mode="tabs" label="실행 로그" value={active} onChange={onTabChange}
          options={[['collect', '수집 로그'], ['apply', '적용 로그']] as const} />
      )}
      <RunLogPanel run={active === 'apply' ? apply : collect} show={show} onShowChange={onShowChange} maxHeight="max-h-56" />
    </div>
  );
}
