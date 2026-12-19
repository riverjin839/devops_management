import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { useClusters } from '@/hooks/useCluster';
import { useWorkItems } from '@/hooks/useWorkItems';
import { usePlaybooks } from '@/hooks/usePlaybook';
import { useWorkGuides } from '@/hooks/useWorkGuide';
import { useMetricCards } from '@/hooks/useMetricCards';
import { fieldClass } from '@/components/ui/input';

// ─── Reference 항목 드롭다운 ───────────────────────────────────────────────────
// type 별로 적합한 hook 을 호출해 실제 항목 목록을 보여준다. 사용자가 UUID 를
// 직접 외워서 입력하지 않아도 되게 함.
interface ReferenceSelectProps {
  type: string;
  value: string;
  onChange: (id: string) => void;
}

export function ReferenceSelect({ type, value, onChange }: ReferenceSelectProps) {
  const { data: clusters } = useClusters();
  const { data: workItemsData } = useWorkItems();
  const { data: playbooksData } = usePlaybooks();
  const { data: workGuidesData } = useWorkGuides();
  const { data: metricCardsData } = useMetricCards();

  // 각 hook 의 반환 형태가 제각각이라 분기로 정규화한다.
  // - useClusters / usePlaybooks / useMetricCards 는 배열 자체를 돌려줌
  // - useWorkItems / useWorkGuides 는 { data: [...] } 형태. WorkItem 은 type 으로 issue/task 구분.
  const options = useMemo<{ id: string; label: string }[]>(() => {
    const allWorkItems = workItemsData?.data ?? [];
    switch (type) {
      case 'cluster':
        return (clusters ?? []).map((c) => ({ id: c.id, label: c.name }));
      case 'issue':
        return allWorkItems.filter((w) => w.type === 'issue').map((i) => ({ id: i.id, label: i.content }));
      case 'task':
        return allWorkItems.filter((w) => w.type === 'task').map((t) => ({ id: t.id, label: t.content }));
      case 'playbook':
        return (playbooksData ?? []).map((p) => ({ id: p.id, label: p.name }));
      case 'work_guide':
        return (workGuidesData?.data ?? []).map((w) => ({ id: w.id, label: w.title }));
      case 'metric_card':
        return (metricCardsData ?? []).map((m) => ({ id: m.id, label: m.title }));
      default:
        return [];
    }
  }, [type, clusters, workItemsData, playbooksData, workGuidesData, metricCardsData]);

  return (
    <select
      value={value}
      aria-label="연계 항목"
      onChange={(e) => onChange(e.target.value)}
      className={cn(fieldClass, 'w-full h-7 text-xs px-2')}
    >
      <option value="">— 항목 선택 —</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.label}</option>
      ))}
      {/* 현재 ID 가 목록에 없으면(삭제됐거나 아직 로드 안 됨) 그대로 보여줘 잃지 않도록 */}
      {value && !options.some((o) => o.id === value) && (
        <option value={value}>(존재 확인 안됨) {value}</option>
      )}
    </select>
  );
}
