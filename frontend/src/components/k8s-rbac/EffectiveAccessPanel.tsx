/** 실효 권한 — ServiceAccount 마다 직접 바인딩과 그룹 상속을 합친 권한과 영향 반경(조회 전용). 위험한 계정만 먼저 보이고 나머지는 접는다. */
import { useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { EmptyState, ErrorState, InfoHint, LoadingState } from '@/components/common';
import { BTN, LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { LevelSr } from '@/components/manager/badges';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { usePartialErrorsToast } from '@/hooks/useK8sAudit';
import { useRbacEffective } from '@/hooks/useK8sRbac';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatNumber, formatRelativeTime } from '@/lib/utils';
import type {
  RbacBindingSummary, RbacEffective, RbacEffectiveAccount, RbacEffectiveGrant, RbacEffectiveRisk,
  RbacEffectiveRole, RbacEffectiveRule, RbacRiskLevel, RbacRiskType,
} from '@/types';
import { groupLabel } from './rbacShared';

interface Props {
  clusterId: string;
  includeSystem: boolean;
  onIncludeSystemChange: (on: boolean) => void;
  onSelectRole: (binding: RbacBindingSummary) => void;
  onReview: (namespace: string, name: string) => void;
}

type RiskTypes = Map<string, RbacRiskType>;

const saKey = (a: RbacEffectiveAccount) => `${a.namespace}/${a.name}`;

function scopeText(risk: RbacEffectiveRisk): string {
  if (risk.cluster) return '전역';
  const [first, ...rest] = risk.namespaces;
  return rest.length ? `${first} 외 ${rest.length}` : first;
}

export function EffectiveAccessPanel({ clusterId, includeSystem, onIncludeSystemChange, onSelectRole, onReview }: Props) {
  const q = useRbacEffective(clusterId);
  const [params, setParams] = useUrlParams({ effSa: '' });
  const [text, setText] = useState('');
  const [showOk, setShowOk] = useState(false);
  const data = q.data;
  usePartialErrorsToast(data?.errors);

  const riskTypes: RiskTypes = useMemo(() => new Map((data?.riskTypes ?? []).map((r) => [r.key, r])), [data]);
  const needle = text.trim().toLowerCase();
  const rows = (data?.serviceAccounts ?? []).filter((a) => (includeSystem || !a.system) && saKey(a).toLowerCase().includes(needle));
  const risky = rows.filter((a) => a.level !== 'ok');
  const ok = rows.filter((a) => a.level === 'ok');
  const critical = risky.filter((a) => a.level === 'critical').length;
  const selected = data?.serviceAccounts.find((a) => saKey(a) === params.effSa);
  const toggle = (key: string) => setParams({ effSa: key === params.effSa ? '' : key });

  const table = (list: RbacEffectiveAccount[]) => (
    <AccountTable rows={list} riskTypes={riskTypes} selected={params.effSa} onToggle={toggle} />
  );

  return (
    <div className={cn('grid items-start gap-3', selected && 'xl:grid-cols-2')}>
      <MacCard title="실효 권한" bodyPadding="p-0"
        titleExtra={(
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <InfoHint text="직접 바인딩과 그룹 상속을 합쳐 계산합니다. 클러스터에 쓰지 않습니다. 한 동작이 실제로 허용되는지는 「권한 점검」에서 확인합니다." />
            {data && <span>{formatRelativeTime(data.scannedAt)}</span>}
          </span>
        )}
        actions={(
          <span className="flex items-center gap-2">
            <button type="button" className={cn(BTN, includeSystem && 'border-primary bg-primary/10')} aria-pressed={includeSystem}
              title="쿠버네티스가 만든 바인딩만 가진 kube-system 계정도 보기" onClick={() => onIncludeSystemChange(!includeSystem)}>
              시스템 포함
            </button>
            <button type="button" className={BTN} onClick={() => void q.refetch()} disabled={q.isFetching}>
              <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden />새로고침
            </button>
          </span>
        )}>
        {q.isLoading ? <LoadingState />
          : q.isError || !data ? <ErrorState error={q.error} title="실효 권한을 불러오지 못했습니다" onRetry={() => void q.refetch()} />
          : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                <input className={cn(fieldClass, 'h-8 w-64 px-2.5')} value={text} onChange={(e) => setText(e.target.value)}
                  placeholder="네임스페이스·이름 검색" aria-label="ServiceAccount 검색" />
                <span className="ml-auto text-sm tabular-nums text-muted-foreground">
                  위험 {formatNumber(critical)} · 주의 {formatNumber(risky.length - critical)} · 정상 {formatNumber(ok.length)}
                </span>
              </div>
              {risky.length > 0 ? table(risky)
                : <EmptyState compact title={rows.length ? '위험한 권한 없음' : '맞는 ServiceAccount 없음'} />}
              {ok.length > 0 && <Fold open={showOk} onToggle={() => setShowOk((v) => !v)} label={`정상 ${formatNumber(ok.length)}개`} />}
              {showOk && ok.length > 0 && table(ok)}
            </>
          )}
      </MacCard>
      {selected && data && (
        <AccountDetail key={saKey(selected)} account={selected} roles={data.roles} riskTypes={riskTypes}
          onSelectRole={onSelectRole} onReview={onReview} />
      )}
    </div>
  );
}

function Fold({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle}
      className="w-full border-t border-border px-3 py-2 text-left text-sm text-muted-foreground hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      {open ? `${label} 접기` : label}
    </button>
  );
}

function AccountTable({ rows, riskTypes, selected, onToggle }: {
  rows: RbacEffectiveAccount[]; riskTypes: RiskTypes; selected: string; onToggle: (key: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-sm">
        <thead>
          <tr>
            <th className={SHEET_TH}>ServiceAccount</th>
            <th className={SHEET_TH} title="이 계정이 뚫렸을 때 할 수 있는 위험한 동작과 범위">영향 반경</th>
            <th className={cn(SHEET_TH, 'text-right')} title="이 계정에 직접 붙은 바인딩 수(그룹 상속 제외)">바인딩</th>
            <th className={cn(SHEET_TH, 'text-right')} title="이 계정을 쓰는 파드 수">파드</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const key = saKey(a);
            return (
              <tr key={key} onClick={() => onToggle(key)} data-state={key === selected ? 'selected' : undefined}
                className={cn('cursor-pointer', key === selected && 'bg-row-hover')}>
                <td className={SHEET_TD}>
                  <button type="button" aria-expanded={key === selected} onClick={(e) => { e.stopPropagation(); onToggle(key); }}
                    className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {key}
                  </button>
                </td>
                <td className={cn(SHEET_TD, selected ? 'max-w-[18rem] truncate' : 'max-w-[40rem] truncate')}
                  title={a.risks.map((r) => `${riskTypes.get(r.key)?.label} (${r.cluster ? '전역' : r.namespaces.join(', ')}) — ${riskTypes.get(r.key)?.help}`).join('\n')}>
                  {a.risks.map((r, i) => (
                    <span key={r.key}>
                      {i > 0 && ' · '}
                      <span className={LEVEL_TEXT[r.level]}>{riskTypes.get(r.key)?.label} ({scopeText(r)})<LevelSr level={r.level} /></span>
                    </span>
                  ))}
                </td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(a.bindingCount)}</td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')} title={a.pods.join('\n')}>
                  {a.podCount === null ? '—' : formatNumber(a.podCount)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface RuleRow {
  key: string;
  grant: RbacEffectiveGrant;
  role: RbacEffectiveRole;
  rule: RbacEffectiveRule | null;
  risks: { type: RbacRiskType; level: RbacRiskLevel }[];
}

const RANK: Record<RbacRiskLevel, number> = { critical: 0, warning: 1, ok: 2 };
const rowLevel = (r: RuleRow): RbacRiskLevel =>
  r.risks.reduce<RbacRiskLevel>((worst, x) => (RANK[x.level] < RANK[worst] ? x.level : worst), 'ok');

function ruleRows(account: RbacEffectiveAccount, roles: RbacEffective['roles'], riskTypes: RiskTypes): RuleRow[] {
  const byRef = new Map(roles.map((r) => [r.ref, r]));
  return account.grants.flatMap((grant, gi): RuleRow[] => {
    const role = byRef.get(grant.role);
    if (!role) return [];
    if (role.missing) return [{ key: `${gi}`, grant, role, rule: null, risks: [] }];
    return role.rules
      // URL 규칙은 ClusterRoleBinding 으로 걸렸을 때만 효력이 있다.
      .filter((rule) => !grant.namespace || rule.resources.length > 0)
      .map((rule, ri) => ({
        key: `${gi}-${ri}`, grant, role, rule,
        risks: (grant.namespace ? rule.namespaceRisks : rule.clusterRisks).flatMap((k) => {
          const type = riskTypes.get(k);
          const level = grant.namespace ? type?.namespaceLevel : type?.clusterLevel;
          return type && level ? [{ type, level }] : [];
        }),
      }));
  }).sort((a, b) => RANK[rowLevel(a)] - RANK[rowLevel(b)]);
}

function resourceText(rule: RbacEffectiveRule): string {
  if (!rule.resources.length) return `URL ${rule.nonResourceUrls.join(', ')}`;
  const names = rule.resourceNames.length ? ` (${rule.resourceNames.join(', ')})` : '';
  const groups = rule.apiGroups.filter((g) => g !== '').map(groupLabel);
  return `${rule.resources.join(', ')}${groups.length ? `.${groups.join('|')}` : ''}${names}`;
}

function AccountDetail({ account, roles, riskTypes, onSelectRole, onReview }: {
  account: RbacEffectiveAccount; roles: RbacEffective['roles']; riskTypes: RiskTypes;
  onSelectRole: Props['onSelectRole']; onReview: Props['onReview'];
}) {
  const [showInherited, setShowInherited] = useState(false);
  const rows = useMemo(() => ruleRows(account, roles, riskTypes), [account, roles, riskTypes]);
  // 모든 계정이 똑같이 상속받는 기본 규칙이 섞이면 정작 볼 권한이 묻힌다 — 위험하지 않은 상속만 접는다.
  const isQuiet = (r: RuleRow) => !!r.grant.via && r.risks.length === 0;
  const main = rows.filter((r) => !isQuiet(r));
  const inherited = rows.filter(isQuiet);
  const table = (list: RuleRow[]) => <RuleTable rows={list} onSelectRole={onSelectRole} />;

  return (
    <MacCard title={saKey(account)} bodyPadding="p-0"
      actions={(
        <button type="button" className={BTN} onClick={() => onReview(account.namespace, account.name)}>
          <ShieldCheck className="h-4 w-4" aria-hidden />권한 점검
        </button>
      )}>
      {main.length > 0 ? table(main) : <EmptyState compact title="직접 받은 권한 없음" />}
      {inherited.length > 0 && (
        <Fold open={showInherited} onToggle={() => setShowInherited((v) => !v)} label={`그룹 상속 ${formatNumber(inherited.length)}개`} />
      )}
      {showInherited && table(inherited)}
    </MacCard>
  );
}

function RuleTable({ rows, onSelectRole }: { rows: RuleRow[]; onSelectRole: Props['onSelectRole'] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-sm">
        <thead>
          <tr>
            <th className={SHEET_TH}>리소스</th><th className={SHEET_TH}>동작</th><th className={SHEET_TH}>범위</th>
            <th className={SHEET_TH} title="이 권한을 준 롤. 마우스를 올리면 바인딩 이름">근거</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const { key, grant, role, rule, risks } = row;
            return (
            <tr key={key}>
              <td className={cn(SHEET_TD, 'max-w-[14rem] truncate', LEVEL_TEXT[rowLevel(row)])}
                title={rule ? [resourceText(rule), ...risks.map((r) => `${r.type.label} — ${r.type.help}`)].join('\n') : undefined}>
                {rule ? resourceText(rule) : <span className="text-status-warning">롤 없음</span>}
              </td>
              <td className={cn(SHEET_TD, 'max-w-[9rem] truncate')} title={rule?.verbs.join(', ')}>{rule?.verbs.join(', ')}</td>
              <td className={SHEET_TD}>{grant.namespace ?? '전역'}</td>
              <td className={cn(SHEET_TD, 'max-w-[12rem] truncate')}
                title={`${grant.bindingKind} ${grant.bindingName}${grant.via ? `\n그룹 ${grant.via}` : ''}`}>
                {role.missing ? role.name : (
                  <button type="button" className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => onSelectRole({ kind: grant.bindingKind, name: grant.bindingName, namespace: grant.namespace, roleKind: role.kind, roleName: role.name })}>
                    {role.name}
                  </button>
                )}
                {grant.via && <span className="text-muted-foreground"> · 상속</span>}
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
