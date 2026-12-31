import { ArrowDown } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** 스크롤 상자를 감싼 ``relative`` 부모 아래쪽 가운데에 뜬다. */
export function JumpToLatest({ show, onClick }: { show: boolean; onClick: () => void }) {
  if (!show) return null;
  return (
    <button type="button" onClick={onClick}
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'absolute bottom-2 left-1/2 z-10 -translate-x-1/2 gap-1 bg-card')}>
      <ArrowDown className="h-3.5 w-3.5" />
      최신
    </button>
  );
}
