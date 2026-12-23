import type { ReactNode } from 'react';
import { CalendarRange, Save, Search, UserRound, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FilterSelect, type FilterOption } from './FilterSelect';
import { KANBAN_COLUMNS, MODULE_CONFIG, WORK_ITEM_TYPE_CONFIG, WORK_ITEM_TYPE_ORDER } from './workItemKanbanUtils';
import type { WorkItemModule } from '@/types';
import { fieldClass } from '@/components/ui/input';

/** 업무 관리 게시판 필터 줄 — 모든 조건을 한 줄에 인라인으로 노출한다("필터 더보기" 로 묶지 않음).
 *  선택형 필터는 전부 `FilterSelect` 하나, 입력·토글은 같은 높이(34px)·`rounded-xl` 로 맞춘다.
 *  상태는 부모(URL 쿼리)가 들고 있고 이 컴포넌트는 표시만 한다. */
interface WorkItemFilterBarProps {
  typeFilter: string;
  onTypeChange: (v: string) => void;
  statusFilter: string;
  onStatusChange: (v: string) => void;
  searchTitle: string;
  onSearchChange: (v: string) => void;
  /** 로그인 사용자 표시명 — 없으면 "내 업무" 토글을 숨긴다. */
  myName: string;
  onlyMine: boolean;
  onToggleOnlyMine: () => void;
  assignee: string;
  onAssigneeChange: (v: string) => void;
  priority: string;
  onPriorityChange: (v: string) => void;
  /** 지금까지 걸려든 Jira 이슈 종류 — 비어 있으면 필터를 숨긴다. */
  jiraTypes: string[];
  jiraType: string;
  onJiraTypeChange: (v: string) => void;
  moduleFilter: string;
  onModuleChange: (v: string) => void;
  sprints: { id: string; name: string; status?: string }[];
  sprintId: string;
  onSprintChange: (v: string) => void;
  /** 기간 순환 버튼 — 이번주 → 2주 → 이번달 → 해제. */
  dateModeActive: boolean;
  dateModeLabel: string;
  dateModeTitle: string;
  onCycleDate: () => void;
  from: string;
  to: string;
  onFromChange: (v: string) => void;
  onToChange: (v: string) => void;
  hasFilters: boolean;
  onClear: () => void;
  onSave: () => void;
  /** 우측 끝 영역 — 컬럼 설정 메뉴. */
  trailing?: ReactNode;
}

const PRIORITY_OPTIONS: FilterOption[] = [
  { value: 'high', label: '높음' },
  { value: 'medium', label: '보통' },
  { value: 'low', label: '낮음' },
];

const FIELD = cn(fieldClass, 'h-8 px-3 text-sm');
const TOGGLE = 'inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-xl border px-3 text-sm transition-colors';
const TOGGLE_OFF = 'border-border bg-secondary text-muted-foreground hover:text-foreground';
const TOGGLE_ON = 'border-primary/40 bg-primary/10 text-primary';

export function WorkItemFilterBar(p: WorkItemFilterBarProps) {
  const typeOptions: FilterOption[] = WORK_ITEM_TYPE_ORDER.map((key) => {
    const cfg = WORK_ITEM_TYPE_CONFIG[key];
    return { value: key, label: cfg.label, leading: <cfg.Icon className="h-3.5 w-3.5" aria-hidden="true" /> };
  });
  const statusOptions: FilterOption[] = KANBAN_COLUMNS.map((c) => ({
    value: c.key,
    label: c.label,
    leading: <span className={cn('h-2 w-2 rounded-full', c.dotCls)} aria-hidden="true" />,
  }));
  const moduleOptions: FilterOption[] = (Object.entries(MODULE_CONFIG) as [WorkItemModule, { label: string }][])
    .map(([key, cfg]) => ({ value: key, label: cfg.label }));
  const sprintOptions: FilterOption[] = p.sprints.map((s) => ({
    value: s.id,
    label: `${s.name}${s.status === 'active' ? ' (진행중)' : ''}`,
  }));

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <FilterSelect label="분류" value={p.typeFilter === 'all' ? '' : p.typeFilter} onChange={(v) => p.onTypeChange(v || 'all')} options={typeOptions} allLabel="전체 유형" />
      <FilterSelect label="상태" value={p.statusFilter === 'all' ? '' : p.statusFilter} onChange={(v) => p.onStatusChange(v || 'all')} options={statusOptions} />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          type="text"
          value={p.searchTitle}
          onChange={(e) => p.onSearchChange(e.target.value)}
          placeholder="제목 검색"
          aria-label="제목 검색"
          className={cn(FIELD, 'w-36 pl-8')}
        />
      </div>
      {p.myName && (
        <button
          type="button"
          onClick={p.onToggleOnlyMine}
          aria-pressed={p.onlyMine}
          title={p.onlyMine ? `내 업무(${p.myName})만 보는 중 — 눌러서 전체 보기` : '내 업무만 보기'}
          className={cn(TOGGLE, p.onlyMine ? TOGGLE_ON : TOGGLE_OFF)}
        >
          <UserRound className="h-3.5 w-3.5" aria-hidden="true" /> 내 업무
        </button>
      )}
      <input
        type="text"
        value={p.assignee}
        onChange={(e) => p.onAssigneeChange(e.target.value)}
        placeholder={p.onlyMine && p.myName ? p.myName : '담당자'}
        aria-label="담당자"
        className={cn(FIELD, 'w-24')}
      />
      <FilterSelect label="우선순위" value={p.priority} onChange={p.onPriorityChange} options={PRIORITY_OPTIONS} />
      {p.jiraTypes.length > 0 && (
        <FilterSelect label="등록 타입" value={p.jiraType} onChange={p.onJiraTypeChange} options={p.jiraTypes.map((t) => ({ value: t, label: t }))} />
      )}
      <FilterSelect label="모듈" value={p.moduleFilter} onChange={p.onModuleChange} options={moduleOptions} />
      {sprintOptions.length > 0 && (
        <FilterSelect label="스프린트" value={p.sprintId} onChange={p.onSprintChange} options={sprintOptions} />
      )}
      {/* 기간 — 순환 버튼과 from ~ to 는 한 덩어리로 줄바꿈한다(시작·끝이 다른 줄로 갈라지지 않게). */}
      <div className="flex flex-shrink-0 items-center gap-1.5" role="group" aria-label="시작일 기간">
        <button
          type="button"
          onClick={p.onCycleDate}
          aria-pressed={p.dateModeActive}
          title={p.dateModeTitle}
          className={cn(TOGGLE, p.dateModeActive ? TOGGLE_ON : TOGGLE_OFF)}
        >
          <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" /> {p.dateModeLabel}
        </button>
        <input
          type="date"
          value={p.from}
          onChange={(e) => p.onFromChange(e.target.value)}
          aria-label="시작일 (이후)"
          title="시작일 (이후)"
          className={cn(FIELD, 'w-[124px] px-2 tabular-nums')}
        />
        <span className="text-sm text-muted-foreground" aria-hidden="true">~</span>
        <input
          type="date"
          value={p.to}
          onChange={(e) => p.onToChange(e.target.value)}
          aria-label="시작일 (이전)"
          title="시작일 (이전)"
          className={cn(FIELD, 'w-[124px] px-2 tabular-nums')}
        />
      </div>
      {/* 조건이 아니라 필터 자체를 다루는 동작 — 오른쪽 끝에 한 덩어리로 모은다. */}
      <div className="ml-auto flex flex-shrink-0 items-center gap-1.5">
        {p.hasFilters && (
          <button type="button" onClick={p.onClear} aria-label="필터 초기화" className={cn(TOGGLE, TOGGLE_OFF)}>
            <X className="h-3 w-3" aria-hidden="true" /> 초기화
          </button>
        )}
        <button
          type="button"
          onClick={p.onSave}
          title="필터 저장 — 다음 방문에도 그대로 사용"
          aria-label="필터 저장"
          className={cn(TOGGLE, TOGGLE_OFF, 'w-8 justify-center px-0')}
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        {p.trailing && (
          <div className="flex items-center gap-1.5 border-l border-border pl-1.5">{p.trailing}</div>
        )}
      </div>
    </div>
  );
}
