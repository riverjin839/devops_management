import { useNavigate } from 'react-router-dom';
import { SegTabs } from '@/components/common/SegTabs';
import { useHubTabShortcuts } from './useHubTabShortcuts';
import { useClusterSwitchGuardStore } from '@/stores/clusterSwitchGuardStore';
import { HUB_CATEGORIES, type HubCategory, type HubView } from './hubViews';

interface HubTabsProps {
  clusterId: string;
  /** 접근 제어를 통과한 뷰만. */
  views: readonly HubView[];
  active: HubView;
  /** 2행 세그먼트 바로 옆 자리 — 화면이 포털로 컨트롤을 꽂는다(`K8sHubEmbed.toolbarSlot`). */
  slotRef?: (el: HTMLDivElement | null) => void;
}

/**
 * 허브 탭바 — 1행 카테고리, 2행은 그 카테고리에 뷰가 둘 이상일 때만 세그먼트.
 * 뷰 전환은 **path** 이동(`/k8s/:clusterId/:view`)이라 뒤로가기가 이전 뷰로 돌아온다.
 * 쿼리는 넘기지 않는다 — 뷰마다 `?tab=`·`?view=` 같은 자기 키를 쓰므로 새지 않게.
 * `[` `]` 단축키로 이전/다음 화면(`useHubTabShortcuts`).
 * 허브 헤더·탭바는 sticky 가 아니다(K8s 상세 관리의 2차 사이드바, 자원 관리의 sticky 탭바와 겹치지 않게).
 */
export function HubTabs({ clusterId, views, active, slotRef }: HubTabsProps) {
  const navigate = useNavigate();
  // 열린 터미널 세션이 있는 뷰(k9s·노드 SSH)는 탭을 떠나기 전에 확인한다(D-246) — 클릭·단축키 모두 여기를 지난다.
  const switchGuard = useClusterSwitchGuardStore((s) => s.guard);
  const go = (id: string) => {
    if (id === active.id) return;
    const path = `/k8s/${clusterId}/${id}`;
    if (switchGuard?.({ clusterId, path })) return;
    navigate(path);
  };
  // [ ] 로 이전/다음 화면 — 카테고리 순서대로 이어 붙인 순서
  const order = HUB_CATEGORIES.flatMap((c) => views.filter((v) => v.category === c.id).map((v) => v.id));
  useHubTabShortcuts(order, active.id, go);

  const categories = HUB_CATEGORIES.filter((c) => views.some((v) => v.category === c.id));
  const siblings = views.filter((v) => v.category === active.category);
  const catOptions = categories.map((c) => [c.id, c.label] as const);
  const subOptions = siblings.map((v) => {
    const Icon = v.icon;
    return [v.id, <><Icon className="w-3.5 h-3.5" aria-hidden="true" />{v.label}</>] as const;
  });

  return (
    <div className="flex items-center gap-2 flex-wrap" aria-keyshortcuts="[ ]">
      <SegTabs<HubCategory>
        mode="tabs" size="md" label="허브 카테고리"
        value={active.category} options={catOptions}
        onChange={(cat) => { const first = views.find((v) => v.category === cat); if (first) go(first.id); }}
      />
      {siblings.length > 1 && (
        <SegTabs
          mode="tabs" size="md" label={`${categories.find((c) => c.id === active.category)?.label ?? ''} 화면`}
          value={active.id} options={subOptions}
          onChange={go}
        />
      )}
      {slotRef && <div ref={slotRef} className="contents" />}
      <span className="text-xs text-muted-foreground" title="입력창 밖에서 [ 는 이전 화면, ] 는 다음 화면으로 이동합니다">
        <kbd className="font-mono">[</kbd> <kbd className="font-mono">]</kbd>
        <span aria-hidden="true"> <span className="md:hidden">이동</span><span className="hidden md:inline">화면 이동</span></span>
        <span className="sr-only"> 입력창 밖에서 왼쪽 대괄호는 이전 화면, 오른쪽 대괄호는 다음 화면으로 이동합니다.</span>
      </span>
    </div>
  );
}
