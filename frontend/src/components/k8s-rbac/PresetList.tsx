/**
 * 권한 프리셋 선택 목록 — 한 줄에 이름·요약·범위·위험을 맞춰 비교하고, 고른 행만 펼쳐 실제 허용 대상을 보여 준다.
 * 펼친 내용은 **원본 프리셋 규칙** 기준이다(아래 "권한 규칙" 에서 고친 값은 그 영역이 알려 준다).
 */
import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RbacPolicyRule, RbacPreset } from '@/types';
import { isClusterWideMode, isWriteVerb, radioArrowKey } from './rbacShared';

/** 컨테이너 안으로 들어가는 하위 리소스 — 쓰기/읽기와 따로 세어 눈에 띄게 한다. */
const ENTRY_RESOURCES = new Set(['pods/exec', 'pods/attach', 'pods/portforward', 'pods/ephemeralcontainers']);
const VISIBLE = 6;

/** 프리셋 규칙을 진입 / 쓰기 / 읽기 대상으로 나눈다. 한 리소스는 한 곳에만 센다. */
function grantTargets(rules: RbacPolicyRule[]) {
  const entry = new Set<string>();
  const write = new Set<string>();
  const read = new Set<string>();
  for (const rule of rules) {
    // metrics.k8s.io 의 pods/nodes 는 지표 조회일 뿐이라 같은 이름의 core 리소스와 섞지 않는다.
    const metrics = rule.apiGroups.length === 1 && rule.apiGroups[0] === 'metrics.k8s.io';
    const writes = rule.verbs.some(isWriteVerb);
    for (const res of rule.resources) {
      const name = res === '*' ? '모든 리소스' : metrics ? 'metrics' : res;
      if (ENTRY_RESOURCES.has(res)) entry.add(name);
      else if (writes) write.add(name);
      else read.add(name);
    }
  }
  // Secret 은 "외 N개" 뒤로 숨으면 안 되는 대상이라 맨 앞에 둔다.
  const ordered = (items: Iterable<string>) => [...items].sort((a, b) => Number(b === 'secrets') - Number(a === 'secrets'));
  return { entry: ordered(entry), write: ordered(write), read: ordered([...read].filter((n) => !write.has(n))) };
}

function TargetLine({ label, items, empty, strong }: { label: string; items: string[]; empty?: string; strong?: boolean }) {
  if (items.length === 0 && !empty) return null;
  const rest = items.length - VISIBLE;
  return (
    <span className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-2">
      <span className="text-muted-foreground">{label}</span>
      {items.length === 0 ? (
        <span className="text-muted-foreground">{empty}</span>
      ) : (
        <span className={cn('break-words', strong && 'font-semibold')} title={rest > 0 ? items.join(', ') : undefined}>
          <span className="font-mono text-xs">{items.slice(0, VISIBLE).join(', ')}</span>
          {rest > 0 && <span className="font-normal text-muted-foreground"> 외 {rest}개</span>}
        </span>
      )}
    </span>
  );
}

interface PresetListProps {
  presets: RbacPreset[];
  value: string;
  onChange: (key: string) => void;
}

export function PresetList({ presets, value, onChange }: PresetListProps) {
  const keys = presets.map((p) => p.key);
  return (
    <div className="divide-y divide-border" role="radiogroup" aria-label="권한 프리셋">
      {presets.map((p) => {
        const on = p.key === value;
        const targets = on ? grantTargets(p.rules) : null;
        return (
          <button
            key={p.key}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || !keys.includes(value) ? 0 : -1}
            onClick={() => onChange(p.key)}
            onKeyDown={(e) => radioArrowKey(e, keys, value, onChange)}
            className={cn(
              'grid w-full grid-cols-[1rem_minmax(0,1fr)] gap-x-3 gap-y-1 px-4 py-2.5 text-left text-sm transition-colors',
              'md:grid-cols-[1rem_minmax(0,1.3fr)_minmax(0,2fr)_8.75rem]',
              'hover:bg-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
              on && 'bg-secondary',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('mt-0.5 flex h-4 w-4 items-center justify-center rounded-full border', on ? 'border-primary' : 'border-muted-foreground')}
            >
              {on && <span className="h-2 w-2 rounded-full bg-primary" />}
            </span>
            <span className="font-semibold">{p.name}</span>
            <span className="col-start-2 text-muted-foreground md:col-start-auto">{p.summary}</span>
            <span className="col-start-2 md:col-start-auto md:text-right">
              <span className="block">{isClusterWideMode(p.recommendedBindingMode) ? '클러스터 전체' : '네임스페이스'}</span>
              {/* 낮음은 표시하지 않는다. 글자는 text-foreground — 작은 상태색 글자는 일부 테마에서 대비가 모자란다. */}
              {p.risk !== 'low' && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold">
                  <AlertTriangle
                    className={cn('h-3 w-3', p.risk === 'high' ? 'text-status-critical' : 'text-status-warning')}
                    aria-hidden="true"
                  />
                  위험 {p.risk === 'high' ? '높음' : '보통'}
                </span>
              )}
            </span>
            {targets && (
              <span className="col-start-2 mt-1 grid gap-1 md:col-end-[-1]">
                <TargetLine label="쓰기" items={targets.write} strong />
                <TargetLine label="읽기" items={targets.read} empty={targets.write.length > 0 ? '쓰기 대상에 포함' : '없음'} />
                <TargetLine label="진입" items={targets.entry} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
