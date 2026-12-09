import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, RotateCcw, Save, Search, ShieldCheck, Users as UsersIcon } from 'lucide-react';
import { authApi } from '@/services/api';
import {
  useClusterGrantSummary,
  useClusterRoleGrants,
  useSaveClusterGrants,
  useSaveClusterRoleGrants,
  useUserClusterAccess,
} from '@/hooks/useClusterAccessGrants';
import { EmptyState, InfoHint, SegTabs, useToast } from '@/components/common';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MacCard } from '@/components/ui/MacCard';
import { formatApiError } from '@/lib/utils';
import type {
  ClusterAccessLevel,
  ClusterAccessRow,
  ClusterGrantLevel,
  ClusterGrantRole,
  RoleGrantClusterRow,
} from '@/types';

import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';
/** 세그먼트 값 — 'inherit' = 지정 없음(다음 규칙에 따름). */
type Choice = 'inherit' | ClusterGrantLevel;

const CHOICES: { id: Choice; label: string }[] = [
  { id: 'inherit', label: '기본' },
  { id: 'none', label: '숨김' },
  { id: 'read', label: '읽기' },
  { id: 'operate', label: '편집' },
];

/** 선택지 hover 설명 — 사용자별/역할별에서 「기본」이 가리키는 다음 규칙만 다르다. */
const CHOICE_HELP: Record<'user' | 'role', Record<Choice, string>> = {
  user: {
    inherit: '직접 지정하지 않음 — 역할 지정 → 테넌트 바인딩 → 기본 규칙 순으로 따른다',
    none: '이 사용자에게 클러스터가 보이지 않는다',
    read: '조회만 할 수 있고 실행·변경은 할 수 없다',
    operate: '조회와 실행·변경을 할 수 있다(전역 역할이 operator 이상일 때)',
  },
  role: {
    inherit: '역할 지정 없음 — 테넌트 바인딩 → 기본 규칙을 따른다',
    none: '이 역할 사용자 전원에게 클러스터가 보이지 않는다',
    read: '이 역할 사용자 전원이 조회만 한다 — 제한된 클러스터여도 열린다',
    operate: '이 역할 사용자 전원이 실행·변경까지 한다(viewer 는 조회만) — 제한된 클러스터여도 열린다',
  },
};

const GRANT_ROLES: ClusterGrantRole[] = ['operator', 'viewer'];
const ROLE_LABEL: Record<string, string> = { admin: 'admin', operator: 'operator', viewer: 'viewer' };

const INPUT = cn(fieldClass, 'w-full h-8 pl-8 pr-3 text-sm');
const BTN = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium disabled:opacity-50';

const toChoice = (g: ClusterGrantLevel | null | undefined): Choice => g ?? 'inherit';

function levelLabel(level: ClusterAccessLevel | null, roleLimited: boolean): string {
  if (level === null) return '숨김';
  if (level === 'read') return '읽기';
  return roleLimited ? '읽기(역할 제한)' : '편집';
}

function sourceLabel(source: string): string {
  if (source === 'admin') return 'admin';
  if (source === 'grant') return '직접 지정';
  if (source === 'restricted') return '지정 없음(제한된 클러스터)';
  if (source === 'open') return '제한 없음';
  if (source.startsWith('role:')) return `역할 ${source.slice('role:'.length)}`;
  if (source.startsWith('tenant:')) return `테넌트 ${source.slice('tenant:'.length)}`;
  return source;
}

const RULE_HINT =
  '적용 순서: admin(항상 편집) → 사용자 직접 지정 → 역할 지정 → 테넌트 바인딩 → 기본 규칙. '
  + '사용자에게 읽기·편집을 지정한 클러스터는 지정 없는 사용자에게 숨겨진다. 「편집」을 줘도 viewer 는 실행할 수 없다.';

type Mode = 'user' | 'role';

/**
 * Settings ▸ 클러스터 권한 — admin 이 클러스터별 숨김/읽기/편집을 사용자 단위 또는 역할(operator·viewer) 단위로 지정한다.
 *
 * 판정(backend `services/cluster_access.py`): admin → 사용자 직접 지정 → 역할 지정 → 제한된 클러스터면 테넌트 판정 →
 * 제한 없음. 사용자 읽기·편집 지정은 클러스터를 제한하지만 역할 지정은 제한하지 않는다(다른 역할엔 영향 없음).
 * 「편집」은 범위만 연다 — viewer 역할은 여전히 실행할 수 없다.
 */
export function ClusterAccessManager() {
  const [mode, setMode] = useState<Mode>('user');
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <SegTabs
          mode="tabs"
          size="md"
          label="클러스터 권한 지정 단위"
          idPrefix="cluster-access"
          value={mode}
          onChange={setMode}
          options={[
            ['user', '사용자별', '사용자 한 명 단위로 지정 — 역할 지정보다 우선'],
            ['role', '역할별', 'operator·viewer 역할 전체에 한 번에 지정'],
          ]}
        />
        <InfoHint label="클러스터 권한" text={RULE_HINT} />
      </div>
      <div role="tabpanel" id={`cluster-access-panel-${mode}`} aria-labelledby={`cluster-access-tab-${mode}`}>
        {mode === 'user' ? <UserMode /> : <RoleGrantEditor />}
      </div>
    </div>
  );
}

function UserMode() {
  const { data: users = [], isLoading: usersLoading } = useQuery({
    queryKey: ['users'],
    queryFn: () => authApi.listUsers().then((r) => r.data),
  });
  const { data: summary = [] } = useClusterGrantSummary();
  const countBy = useMemo(() => new Map(summary.map((s) => [s.userId, s.grants])), [summary]);

  const loginUsers = useMemo(() => users.filter((u) => Boolean(u.username)), [users]);
  const [userQuery, setUserQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return loginUsers;
    return loginUsers.filter((u) =>
      `${u.username} ${u.displayName ?? ''}`.toLowerCase().includes(q));
  }, [loginUsers, userQuery]);
  const selected = loginUsers.find((u) => u.id === selectedId) ?? loginUsers[0] ?? null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
      <MacCard
        title="사용자"
        icon={UsersIcon}
        bodyPadding="p-3"
        titleExtra={<InfoHint label="사용자" text="오른쪽 숫자 = 직접 지정한 클러스터 수" />}
      >
        <div className="relative mb-3">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            className={INPUT}
            placeholder="사용자 검색"
            value={userQuery}
            onChange={(e) => setUserQuery(e.target.value)}
            aria-label="사용자 검색"
          />
        </div>
        {usersLoading && <p className="text-sm text-muted-foreground px-1">불러오는 중…</p>}
        {!usersLoading && filteredUsers.length === 0 && (
          <p className="text-sm text-muted-foreground px-1">일치하는 사용자가 없습니다.</p>
        )}
        <ul className="space-y-1 max-h-[560px] overflow-y-auto">
          {filteredUsers.map((u) => {
            const count = countBy.get(u.id) ?? 0;
            return (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(u.id)}
                  aria-current={selected?.id === u.id ? 'true' : undefined}
                  className={`w-full text-left rounded-xl px-3 py-2 text-sm transition-colors ${
                    selected?.id === u.id ? 'bg-primary/10 text-foreground' : 'hover:bg-secondary text-muted-foreground'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium flex-1">{u.displayName || u.username}</span>
                    <span className="text-xs text-muted-foreground">{ROLE_LABEL[u.role] ?? u.role}</span>
                    <span className="text-xs tabular-nums text-muted-foreground w-8 text-right">
                      {u.role === 'admin' ? '전체' : count > 0 ? count : ''}
                    </span>
                  </span>
                  {u.displayName && (
                    <span className="block text-xs text-muted-foreground mt-0.5 truncate">{u.username}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </MacCard>

      {selected ? (
        <UserGrantEditor key={selected.id} userId={selected.id} />
      ) : (
        <EmptyState
          icon={KeyRound}
          compact
          title="사용자가 없습니다"
          description="로그인 계정이 있는 사용자를 추가하면 클러스터별 권한을 지정할 수 있습니다."
        />
      )}
    </div>
  );
}

/** 4단 세그먼트(기본·숨김·읽기·편집) — 선택지마다 hover 설명. */
function ChoiceSeg({ value, onChange, label, disabled, kind }: {
  value: Choice; onChange: (c: Choice) => void; label: string; disabled?: boolean; kind: 'user' | 'role';
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center bg-secondary rounded-xl p-[3px] gap-px">
      {CHOICES.map((c) => (
        <Tooltip key={c.id}>
          <TooltipTrigger
            type="button"
            role="radio"
            aria-checked={value === c.id}
            disabled={disabled}
            onClick={() => onChange(c.id)}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 ${
              value === c.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {c.label}
          </TooltipTrigger>
          <TooltipContent className="max-w-[320px]">{CHOICE_HELP[kind][c.id]}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

function SaveActions({ count, pending, disabled, onReset, onSave }: {
  count: number; pending: boolean; disabled?: boolean; onReset: () => void; onSave: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={`${BTN} bg-secondary text-foreground`} onClick={onReset} disabled={count === 0 || pending}>
        <RotateCcw className="w-4 h-4" /> 되돌리기
      </button>
      <button
        type="button"
        className={`${BTN} bg-primary text-primary-foreground`}
        onClick={onSave}
        disabled={count === 0 || pending || disabled}
      >
        <Save className="w-4 h-4" /> 저장{count > 0 ? ` (${count})` : ''}
      </button>
    </div>
  );
}

function SearchBar({ query, setQuery, changedOnly, setChangedOnly }: {
  query: string; setQuery: (v: string) => void; changedOnly: boolean; setChangedOnly: (v: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 mb-3">
      <div className="relative flex-1 min-w-[200px] max-w-sm">
        <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          className={INPUT}
          placeholder="클러스터 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="클러스터 검색"
        />
      </div>
      <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
        <input type="checkbox" checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} />
        변경된 항목만
      </label>
    </div>
  );
}

function UserGrantEditor({ userId }: { userId: string }) {
  const toast = useToast();
  const { data, isLoading, isError, error, refetch } = useUserClusterAccess(userId);
  const save = useSaveClusterGrants();
  const [draft, setDraft] = useState<Record<string, Choice>>({});
  const [clusterQuery, setClusterQuery] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);

  useEffect(() => {
    if (!data) return;
    setDraft(Object.fromEntries(data.clusters.map((c) => [c.clusterId, toChoice(c.grant)])));
  }, [data]);

  const rows = useMemo(() => data?.clusters ?? [], [data]);
  const changed = useMemo(
    () => rows.filter((r) => (draft[r.clusterId] ?? toChoice(r.grant)) !== toChoice(r.grant)),
    [rows, draft],
  );
  const changedIds = useMemo(() => new Set(changed.map((r) => r.clusterId)), [changed]);
  const visible = useMemo(() => {
    const q = clusterQuery.trim().toLowerCase();
    return rows.filter((r) =>
      (!q || r.clusterName.toLowerCase().includes(q)) && (!changedOnly || changedIds.has(r.clusterId)));
  }, [rows, clusterQuery, changedOnly, changedIds]);

  if (isLoading) {
    return <MacCard title="클러스터"><p className="text-sm text-muted-foreground">불러오는 중…</p></MacCard>;
  }
  if (isError || !data) {
    return (
      <MacCard title="클러스터">
        <EmptyState
          icon={KeyRound}
          compact
          title="권한 정보를 불러오지 못했습니다"
          description={formatApiError(error)}
          action={{ label: '다시 시도', onClick: () => { void refetch(); } }}
        />
      </MacCard>
    );
  }

  const isAdmin = data.role === 'admin';
  const isViewer = data.role === 'viewer';
  const who = data.displayName ? `${data.displayName} (${data.username})` : (data.username ?? data.userId);
  const roleHint = isAdmin
    ? 'admin 은 항상 모든 클러스터를 편집할 수 있어 지정할 필요가 없다'
    : isViewer
      ? 'viewer 역할 — 「편집」을 지정해도 실행·변경은 할 수 없고 조회만 된다'
      : '';

  /** 저장 전 미리보기 — 바뀐 행은 지정 값으로, 「기본」으로 되돌리면 역할 지정이 있으면 그 값, 없으면 "저장 후 계산". */
  const preview = (r: ClusterAccessRow): { level: string; source: string } => {
    const choice = draft[r.clusterId] ?? toChoice(r.grant);
    if (!changedIds.has(r.clusterId)) {
      return { level: levelLabel(r.effective, r.roleLimited), source: sourceLabel(r.source) };
    }
    if (choice === 'inherit') {
      if (r.roleGrant) {
        const lvl: ClusterAccessLevel | null = r.roleGrant === 'none' ? null : r.roleGrant;
        return { level: levelLabel(lvl, lvl === 'operate' && isViewer), source: `역할 ${data.role}` };
      }
      return { level: '저장 후 계산', source: '기본 규칙' };
    }
    const lvl: ClusterAccessLevel | null = choice === 'none' ? null : choice;
    return { level: levelLabel(lvl, lvl === 'operate' && isViewer), source: '직접 지정' };
  };

  const onSave = () => {
    const changes = changed.map((r) => {
      const c = draft[r.clusterId];
      return { userId, clusterId: r.clusterId, access: c === 'inherit' ? null : c };
    });
    save.mutate(changes, {
      onSuccess: (res) => {
        const { created, updated, removed } = res.data;
        toast.success('클러스터 권한 저장됨', `추가 ${created} · 변경 ${updated} · 해제 ${removed}`);
      },
      onError: (e) => toast.error('저장 실패', formatApiError(e)),
    });
  };

  const reset = () => setDraft(Object.fromEntries(rows.map((c) => [c.clusterId, toChoice(c.grant)])));

  return (
    <MacCard
      title={who}
      icon={KeyRound}
      description={`역할 ${ROLE_LABEL[data.role] ?? data.role}`}
      titleExtra={roleHint ? <InfoHint label="역할" text={roleHint} /> : undefined}
      actions={<SaveActions count={changed.length} pending={save.isPending} disabled={isAdmin} onReset={reset} onSave={onSave} />}
    >
      <SearchBar query={clusterQuery} setQuery={setClusterQuery} changedOnly={changedOnly} setChangedOnly={setChangedOnly} />

      {rows.length === 0 ? (
        <EmptyState icon={KeyRound} compact title="등록된 클러스터가 없습니다" description="클러스터 관리에서 클러스터를 먼저 등록하세요." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 pr-3 font-medium">클러스터</th>
                <th className="py-2 pr-3 font-medium">직접 지정</th>
                <th className="py-2 pr-3 font-medium">역할 지정</th>
                <th className="py-2 pr-3 font-medium">실제 적용</th>
                <th className="py-2 font-medium">근거</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const choice = draft[r.clusterId] ?? toChoice(r.grant);
                const p = preview(r);
                const isChanged = changedIds.has(r.clusterId);
                return (
                  <tr key={r.clusterId} className="border-b border-border/60 last:border-0">
                    <td className="py-2 pr-3 font-medium text-foreground whitespace-nowrap">{r.clusterName}</td>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        <ChoiceSeg
                          kind="user"
                          label={`${r.clusterName} 권한`}
                          value={choice}
                          disabled={isAdmin}
                          onChange={(c) => setDraft((d) => ({ ...d, [r.clusterId]: c }))}
                        />
                        {isChanged && <span className="text-xs text-primary whitespace-nowrap">변경됨</span>}
                      </div>
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">
                      {r.roleGrant ? CHOICES.find((c) => c.id === r.roleGrant)?.label : '—'}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <span
                        className={p.level === '숨김' ? 'text-muted-foreground' : 'text-foreground'}
                        title={p.level.includes('역할 제한') ? 'viewer 역할은 실행·변경을 할 수 없습니다' : undefined}
                      >
                        {p.level}
                      </span>
                    </td>
                    <td className="py-2 text-muted-foreground whitespace-nowrap">{p.source}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 && (
            <p className="text-sm text-muted-foreground py-4">조건에 맞는 클러스터가 없습니다.</p>
          )}
        </div>
      )}
    </MacCard>
  );
}

const cellKey = (clusterId: string, role: ClusterGrantRole) => `${clusterId}:${role}`;

/** 역할별 지정 — 클러스터 × 역할(operator·viewer) 한 표. */
function RoleGrantEditor() {
  const toast = useToast();
  const { data, isLoading, isError, error, refetch } = useClusterRoleGrants();
  const save = useSaveClusterRoleGrants();
  const [draft, setDraft] = useState<Record<string, Choice>>({});
  const [clusterQuery, setClusterQuery] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);

  const rows = useMemo(() => data?.clusters ?? [], [data]);
  const initial = useMemo(() => {
    const out: Record<string, Choice> = {};
    for (const r of rows) for (const role of GRANT_ROLES) out[cellKey(r.clusterId, role)] = toChoice(r.grants[role]);
    return out;
  }, [rows]);
  useEffect(() => { setDraft(initial); }, [initial]);

  const changes = useMemo(() => {
    const out: { role: ClusterGrantRole; clusterId: string; access: ClusterGrantLevel | null }[] = [];
    for (const r of rows) {
      for (const role of GRANT_ROLES) {
        const k = cellKey(r.clusterId, role);
        const c = draft[k] ?? initial[k];
        if (c !== initial[k]) out.push({ role, clusterId: r.clusterId, access: c === 'inherit' ? null : c });
      }
    }
    return out;
  }, [rows, draft, initial]);
  const changedClusters = useMemo(() => new Set(changes.map((c) => c.clusterId)), [changes]);
  const visible = useMemo(() => {
    const q = clusterQuery.trim().toLowerCase();
    return rows.filter((r) =>
      (!q || r.clusterName.toLowerCase().includes(q)) && (!changedOnly || changedClusters.has(r.clusterId)));
  }, [rows, clusterQuery, changedOnly, changedClusters]);

  if (isLoading) {
    return <MacCard title="역할별 클러스터 권한"><p className="text-sm text-muted-foreground">불러오는 중…</p></MacCard>;
  }
  if (isError || !data) {
    return (
      <MacCard title="역할별 클러스터 권한">
        <EmptyState
          icon={ShieldCheck}
          compact
          title="역할 권한을 불러오지 못했습니다"
          description={formatApiError(error)}
          action={{ label: '다시 시도', onClick: () => { void refetch(); } }}
        />
      </MacCard>
    );
  }

  const onSave = () => {
    save.mutate(changes, {
      onSuccess: (res) => {
        const { created, updated, removed } = res.data;
        toast.success('역할별 클러스터 권한 저장됨', `추가 ${created} · 변경 ${updated} · 해제 ${removed}`);
      },
      onError: (e) => toast.error('저장 실패', formatApiError(e)),
    });
  };

  const summary = data.roles.map((r) => `${r.role} ${r.users}명 · 지정 ${r.grants}`).join('  ·  ');

  return (
    <MacCard
      title="역할별 클러스터 권한"
      icon={ShieldCheck}
      description={summary}
      titleExtra={
        <InfoHint
          label="역할별 클러스터 권한"
          text="역할 사용자 전원에게 같은 권한을 준다. 사용자 직접 지정이 있으면 그 사용자는 직접 지정을 따른다. 역할 지정은 다른 역할에 영향을 주지 않는다. admin 은 대상이 아니다(항상 편집)."
        />
      }
      actions={<SaveActions count={changes.length} pending={save.isPending} onReset={() => setDraft(initial)} onSave={onSave} />}
    >
      <SearchBar query={clusterQuery} setQuery={setClusterQuery} changedOnly={changedOnly} setChangedOnly={setChangedOnly} />

      {rows.length === 0 ? (
        <EmptyState icon={ShieldCheck} compact title="등록된 클러스터가 없습니다" description="클러스터 관리에서 클러스터를 먼저 등록하세요." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 pr-3 font-medium">클러스터</th>
                {GRANT_ROLES.map((role) => (
                  <th key={role} className="py-2 pr-3 font-medium">
                    {role}
                    <span className="ml-1 tabular-nums">{data.roles.find((r) => r.role === role)?.users ?? 0}명</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((r: RoleGrantClusterRow) => (
                <tr key={r.clusterId} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <span className="font-medium text-foreground">{r.clusterName}</span>
                    {r.restricted && (
                      <Tooltip>
                        <TooltipTrigger
                          type="button"
                          aria-label="제한 — 테넌트 바인딩 또는 사용자 읽기·편집 지정이 있어 「기본」이면 지정 없는 사용자에게 숨겨진다"
                          className="ml-2 rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                        >
                          제한
                        </TooltipTrigger>
                        <TooltipContent className="max-w-[320px]">
                          테넌트 바인딩 또는 사용자 읽기·편집 지정이 있어 「기본」이면 지정 없는 사용자에게 숨겨진다
                        </TooltipContent>
                      </Tooltip>
                    )}
                    {changedClusters.has(r.clusterId) && <span className="ml-2 text-xs text-primary">변경됨</span>}
                  </td>
                  {GRANT_ROLES.map((role) => {
                    const k = cellKey(r.clusterId, role);
                    return (
                      <td key={role} className="py-2 pr-3">
                        <ChoiceSeg
                          kind="role"
                          label={`${r.clusterName} ${role} 권한`}
                          value={draft[k] ?? initial[k]}
                          onChange={(c) => setDraft((d) => ({ ...d, [k]: c }))}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length === 0 && (
            <p className="text-sm text-muted-foreground py-4">조건에 맞는 클러스터가 없습니다.</p>
          )}
        </div>
      )}
    </MacCard>
  );
}
