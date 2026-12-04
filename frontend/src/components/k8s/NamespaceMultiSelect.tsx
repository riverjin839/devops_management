import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Search } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Virtuoso } from 'react-virtuoso';
import { k8sResourcesApi } from '@/services/api';
import { NsRecentChips } from '@/components/k8s/NsRecentChips';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface Props {
  clusterId: string;
  selected: Set<string>;            // 비어있으면 전체
  onChange: (next: Set<string>) => void;
  /** true 면 항목 클릭 시 그 하나만 선택(다른 선택을 대체)하고 드롭다운을 바로 닫는다 — 다시
   *  클릭하면 해제. 네임스페이스가 정확히 0개 또는 1개만 필요한 화면(예: NS 대시보드)에서 사용.
   *  기본 false(기존 다중 토글 동작 그대로, 하위 호환). */
  singleSelect?: boolean;
}

const PANEL_W = 240;
const ROW_H = 32;          // 항목 1줄 높이(py-1.5 + text-sm) — Virtuoso fixedItemHeight
const PANEL_CHROME_H = 88; // 검색창 + "전체 네임스페이스" + 구분선

/** OpenLens 식 네임스페이스 멀티셀렉트 드롭다운. 빈 선택 = 전체. 여러 리소스 뷰에서 공용.
 *  패널은 createPortal 로 body 에 fixed 렌더 — 부모 MacCard 의 overflow-hidden 에 잘리지 않음. */
export function NamespaceMultiSelect({ clusterId, selected, onChange, singleSelect = false }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  // 쿼리 키는 Namespaces → 목록 화면(ResourceTablePanel)과 같다 — 한쪽에서 받은 목록을 다른 쪽이 재사용.
  const { data } = useQuery({
    queryKey: ['k8s-mng-list', clusterId, 'namespaces', 'all'],
    queryFn: async () => (await k8sResourcesApi.list(clusterId, 'namespaces')).data,
    enabled: !!clusterId,
    staleTime: 60_000,
    retry: false,
  });
  const namespaces = useMemo(() => (data?.items ?? []).map((r) => r.name).sort(), [data]);
  // 입력은 즉시 반영하고 필터링은 뒤따르게 — 1만 NS 에서도 타이핑이 끊기지 않는다.
  const deferredQ = useDeferredValue(q);
  const shown = useMemo(() => {
    const s = deferredQ.trim().toLowerCase();
    return s ? namespaces.filter((n) => n.toLowerCase().includes(s)) : namespaces;
  }, [namespaces, deferredQ]);

  // 열릴 때 버튼 위치 기준으로 패널 좌표 계산(viewport clamp).
  useLayoutEffect(() => {
    if (!open) return;
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.min(r.left, window.innerWidth - PANEL_W - 8);
    const top = r.bottom + 4;
    setPos({ top, left: Math.max(8, left), maxHeight: window.innerHeight - top - 12 });
  }, [open]);

  const toggle = (ns: string) => {
    if (singleSelect) {
      onChange(selected.has(ns) ? new Set() : new Set([ns]));
      setOpen(false);
      return;
    }
    const next = new Set(selected);
    if (next.has(ns)) next.delete(ns); else next.add(ns);
    onChange(next);
  };

  const label = selected.size === 0
    ? '전체 네임스페이스'
    : singleSelect ? [...selected][0] : `${selected.size}개 네임스페이스`;

  return (
    <>
      <button ref={btnRef} type="button" onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-sm hover:bg-secondary/60 whitespace-nowrap">
        {label} <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {/* 최근 선택 NS(기본 3개) — 천 개 단위 목록에서 검색 없이 한 번에 다시 고른다 */}
      <NsRecentChips clusterId={clusterId} selected={selected} onPick={(ns) => onChange(new Set([ns]))} />
      {open && pos && createPortal(
        <>
          <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} aria-hidden />
          <div
            style={{ top: pos.top, left: pos.left, width: PANEL_W, maxHeight: pos.maxHeight }}
            className="fixed z-[61] rounded-md border border-border bg-card shadow-lg py-1 flex flex-col"
          >
            <div className="px-2 pb-1">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="네임스페이스 검색" autoFocus
                  className={cn(fieldClass, 'w-full pl-7 pr-2 py-1 text-sm')} />
              </div>
            </div>
            <div>
              <button onClick={() => onChange(new Set())}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-secondary/60">
                <span className={`w-3.5 h-3.5 flex items-center justify-center ${selected.size === 0 ? 'text-primary' : 'text-transparent'}`}><Check className="w-3 h-3" /></span>
                전체 네임스페이스
              </button>
              <div className="my-1 border-t border-border" />
              {/* 가상 스크롤 — 보이는 항목만 DOM 에 둔다(1만 NS 를 전부 그리면 열 때마다 수 초 멈춤). */}
              {shown.length > 0 && (
                <Virtuoso
                  style={{ height: Math.min(shown.length * ROW_H, Math.max(ROW_H * 3, pos.maxHeight - PANEL_CHROME_H)) }}
                  data={shown}
                  fixedItemHeight={ROW_H}
                  itemContent={(_i, ns) => (
                    <button onClick={() => toggle(ns)}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-secondary/60">
                      <span className={`w-3.5 h-3.5 flex items-center justify-center ${selected.has(ns) ? 'text-primary' : 'text-transparent'}`}>{selected.has(ns) && <Check className="w-3 h-3" />}</span>
                      <span className="truncate">{ns}</span>
                    </button>
                  )}
                />
              )}
              {shown.length === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">결과 없음</div>}
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
