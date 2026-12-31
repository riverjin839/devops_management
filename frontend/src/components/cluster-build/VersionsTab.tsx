// K8S 구축 ▸ 버전 — 고를 수 있는 Kubespray, 그 Kubespray·K8S 버전마다 설치되는 컴포넌트와, 올릴 때 바뀌는 것(D-379).
import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN } from '@/components/manager/shared';
import { componentsQuery } from '@/hooks/useClusterBuild';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { BuildComponents, BuildSettings } from '@/types';
import { KubesprayCard } from './KubesprayCard';

const SELECT = cn(fieldClass, 'h-7 px-2 text-sm font-normal');
const rows = (c: BuildComponents) => [{ name: 'Kubernetes', version: c.k8s }, ...c.components];

export function VersionsTab({ settings }: { settings: BuildSettings }) {
  return (
    <div className="flex flex-col gap-3">
      <KubesprayCard settings={settings} />
      <Components versions={settings.versions} />
    </div>
  );
}

function Components({ versions }: { versions: BuildSettings['versions'] }) {
  // 왼쪽이 옛 버전 — 저장한 표는 새 것부터다
  const shown = versions.slice(0, 4).reverse();
  const [k8s, setK8s] = useState<Record<string, string>>({});
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [all, setAll] = useState(false);
  const got = useQueries({ queries: shown.map((v) => componentsQuery(v.kubespray, k8s[v.kubespray] ?? '')) });
  if (!shown.length) return <EmptyState title="등록된 버전 없음" />;
  const ready = got.flatMap((q) => (q.data ? [q.data] : []));
  const failed = got.find((q) => q.error);
  if (!ready.length) return failed ? <ErrorState error={failed.error} onRetry={() => void failed.refetch()} /> : <LoadingState />;
  const names = rows(ready[0]).map((r) => r.name);
  const of = (c: BuildComponents, name: string) => rows(c).find((r) => r.name === name)?.version ?? '—';
  const [fromKs, toKs] = pair ?? [shown[Math.max(0, shown.length - 2)].kubespray, shown[shown.length - 1].kubespray];
  const from = ready.find((c) => c.kubespray === fromKs);
  const to = ready.find((c) => c.kubespray === toKs);
  const diff = from && to ? names.filter((n) => of(from, n) !== of(to, n)) : [];
  const pick = (label: string, value: string, onChange: (v: string) => void) => (
    <label className="flex items-center gap-2 text-sm"><span className="font-semibold">{label}</span>
      <select className={SELECT} value={value} onChange={(e) => onChange(e.target.value)}>{shown.map((v) => <option key={v.kubespray}>{v.kubespray}</option>)}</select></label>
  );
  return (
    <>
      <MacCard title="버전표" bodyPadding="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr><th scope="col" className={SHEET_TH} title="굵은 칸은 왼쪽 버전과 다른 값">컴포넌트</th>
              {shown.map((v, i) => (
                <th key={v.kubespray} scope="col" className={SHEET_TH}>
                  <span className="mr-2">{v.kubespray}</span>
                  {got[i].data ? <select className={SELECT} aria-label={`${v.kubespray} K8S`} value={got[i].data!.k8s} onChange={(e) => setK8s({ ...k8s, [v.kubespray]: e.target.value })}>
                    {got[i].data!.k8sVersions.map((x) => <option key={x} value={x}>K8S {x}</option>)}</select>
                    : <span className={cn('font-normal', got[i].error ? 'text-status-critical' : 'text-muted-foreground')} title={got[i].error ? formatApiError(got[i].error) : undefined}>{got[i].error ? '읽지 못함' : '읽는 중'}</span>}
                </th>
              ))}</tr></thead>
            <tbody>{names.slice(1).map((name) => (
              <tr key={name}><td className={cn(SHEET_TD, 'font-semibold')}>{name}</td>
                {shown.map((v, i) => {
                  const c = got[i].data;
                  const before = i ? got[i - 1].data : undefined;
                  return <td key={v.kubespray} className={cn(SHEET_TD, 'tabular-nums', c && before && of(c, name) !== of(before, name) && 'font-semibold text-status-warning')}>{c ? of(c, name) : '—'}</td>;
                })}</tr>
            ))}</tbody>
          </table>
        </div>
      </MacCard>
      <MacCard title="업그레이드 비교" titleExtra={from && to && <span className="text-xs tabular-nums text-muted-foreground">바뀜 {formatNumber(diff.length)}</span>} bodyPadding="p-0"
        actions={from && to && <button type="button" className={BTN} aria-pressed={all} onClick={() => setAll(!all)}>{all ? '바뀐 것만' : `같음 ${formatNumber(names.length - diff.length)}개`}</button>}>
        <div className="flex flex-wrap gap-4 px-4 py-2">
          {pick('지금', fromKs, (v) => setPair([v, toKs]))}
          {pick('올릴 버전', toKs, (v) => setPair([fromKs, v]))}
        </div>
        {from && to && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th scope="col" className={SHEET_TH}>컴포넌트</th><th scope="col" className={SHEET_TH}>지금</th><th scope="col" className={SHEET_TH}>올릴 버전</th></tr></thead>
              <tbody>{(all ? names : diff).map((name) => (
                <tr key={name}><td className={cn(SHEET_TD, 'font-semibold')}>{name}</td><td className={cn(SHEET_TD, 'tabular-nums')}>{of(from, name)}</td>
                  <td className={cn(SHEET_TD, 'tabular-nums', of(from, name) !== of(to, name) && 'font-semibold text-status-warning')}>{of(to, name)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </MacCard>
    </>
  );
}
