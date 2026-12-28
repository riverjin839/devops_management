import type { ReactElement } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/** 접힌 레일의 이름 상자 — 진한 회색 불투명 바탕 + 흰 글자(라이트·다크 공통). */
export function RailTooltip({ label, disabled = false, children }: { label: string; disabled?: boolean; children: ReactElement }) {
  return (
    <Tooltip disabled={disabled}>
      <TooltipTrigger render={children} />
      <TooltipContent side="right" sideOffset={10} className="rounded-home border-transparent bg-zinc-700 px-3 text-sm text-white">{label}</TooltipContent>
    </Tooltip>
  );
}
