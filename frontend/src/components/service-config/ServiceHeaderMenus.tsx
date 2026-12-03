// 서비스 구성 헤더 메뉴 — 「현재 값 수집 ▾」(방식 선택)과 「⋯」(적용 설정·항목 관리).
// 헤더 한 줄에 조작이 10개까지 늘어서던 것을 주 행동(적용) + 메뉴 둘로 줄인다. 수집은 방식마다 "노드 설정은 바꾸지 않는다"를 함께 보여 준다.
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, ListTree, MoreHorizontal, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ServiceConfigCollectKind } from '@/types';

const MENU = 'z-[60] min-w-[240px] rounded-md border border-border bg-card p-1 shadow-card';
const ITEM = 'flex flex-col gap-0.5 px-2.5 py-1.5 rounded-lg text-sm cursor-pointer outline-none data-[highlighted]:bg-secondary data-[disabled]:opacity-50 data-[disabled]:cursor-not-allowed';

interface CollectMenuProps {
  kinds: ServiceConfigCollectKind[];
  /** 수집 방식 이름("K8S API 로 수집" 등). */
  labels: Record<ServiceConfigCollectKind, string>;
  /** 이미 수집 중인 방식 — 중복 실행을 막는다. */
  isPending: (kind: ServiceConfigCollectKind) => boolean;
  canOperate: boolean;
  withHint: (title: string) => string;
  ariaWithHint: (label: string) => string;
  onCollect: (kind: ServiceConfigCollectKind) => void;
}

/** 현재 값 수집 — 방식이 하나면 바로 실행, 둘 이상이면 메뉴. 읽기만 하며 실행 로그가 남는다. */
export function CollectMenu({ kinds, labels, isPending, canOperate, withHint, ariaWithHint, onCollect }: CollectMenuProps) {
  if (kinds.length === 0) return null;
  const anyPending = kinds.some(isPending);
  if (kinds.length === 1) {
    const k = kinds[0];
    return (
      <Button size="sm" variant="outline" disabled={!canOperate || anyPending} onClick={() => onCollect(k)}
        title={withHint(`현재 값 수집 — ${labels[k]} (노드 설정은 바꾸지 않는다)`)} aria-label={ariaWithHint(`현재 값 ${labels[k]}`)}>
        {anyPending ? '수집 중…' : '현재 값 수집'}
      </Button>
    );
  }
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button size="sm" variant="outline" disabled={!canOperate}
          title={withHint('현재 값 수집 — 방식을 고른다 (노드 설정은 바꾸지 않는다)')} aria-label={ariaWithHint('현재 값 수집')}>
          {anyPending ? '수집 중…' : '현재 값 수집'} <ChevronDown aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={MENU}>
          {kinds.map((k) => (
            <DropdownMenu.Item key={k} disabled={isPending(k)} onSelect={() => onCollect(k)} className={ITEM}>
              <span className="font-medium text-foreground">{labels[k]}</span>
              <span className="text-xs text-muted-foreground">읽기만 한다 · 실행 로그가 남는다</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** ⋯ — 자주 쓰지 않는 서비스 설정. 수정은 관리자만 가능하다(그 외는 읽기). */
export function MoreMenu({ serviceLabel, onSettings, onCatalog }: { serviceLabel: string; onSettings: () => void; onCatalog: () => void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button size="sm" variant="outline" title={`${serviceLabel} 적용 설정 · 항목 관리`} aria-label={`${serviceLabel} 더보기 메뉴`}>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={MENU}>
          <DropdownMenu.Item onSelect={onSettings} className={ITEM}>
            <span className="inline-flex items-center gap-2 font-medium text-foreground"><Settings2 className="w-3.5 h-3.5" aria-hidden />적용 설정</span>
            <span className="text-xs text-muted-foreground">경로·리소스 이름·확인 명령 (수정은 관리자)</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={onCatalog} className={ITEM}>
            <span className="inline-flex items-center gap-2 font-medium text-foreground"><ListTree className="w-3.5 h-3.5" aria-hidden />항목 관리</span>
            <span className="text-xs text-muted-foreground">컴포넌트 버전별 키·값 위치 (수정은 관리자)</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
