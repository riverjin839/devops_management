// 「DevOps 서비스」 — 클러스터 시트 옆. Jenkins·ArgoCD·Keycloak·Isilon NAS·Nexus 인스턴스를 한 시트에 — 문제 있는 것이 위,
// 정상은 「정상 N개」 한 줄로 접는다(종류는 아이콘·hover). 이름을 누르면 상세(`/manager/devops/:kind/:id`).
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Plus, Settings2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/common';
import { EmptyState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useSaveManagerDevopsSettings } from '@/hooks/useManager';
import { cn, formatApiError } from '@/lib/utils';
import type { ManagerCluster, ManagerDevopsList as DevopsList, ManagerDevopsRow, ManagerDevopsSettings } from '@/types';
import { LevelIcon } from './badges';
import { ManagerDevopsDialog } from './ManagerDevopsDialog';
import { DEVOPS_ICON } from './devopsIcons';
import { BTN, BTN_PRIMARY, LEVEL_RANK, SHEET_TD, SHEET_TH, devopsHref, devopsKind } from './shared';

const ICON_BTN = 'grid h-6 w-6 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

function DevopsRow({ s }: { s: ManagerDevopsRow }) {
  const Icon = DEVOPS_ICON[s.kind];
  const kind = devopsKind(s.kind).label;
  return (
    <tr className="hover:bg-secondary/40">
      <td className={SHEET_TD}><LevelIcon level={s.level} /></td>
      <th scope="row" className={cn(SHEET_TD, 'text-left font-normal')}>
        <Link to={devopsHref(s.kind, s.id)} title={[kind, s.version, s.endpoint].filter(Boolean).join(' · ')}
          className="flex min-w-0 items-center gap-1.5 font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" role="img" aria-label={kind} />
          <span className="truncate">{s.name}</span>
        </Link>
      </th>
      <td className={cn(SHEET_TD, 'truncate', s.level === 'critical' ? 'text-status-critical' : s.level === 'warning' ? 'text-status-warning' : 'text-muted-foreground')}
        title={s.reasons.join('\n') || undefined}>
        {s.level === 'ok' ? s.version ?? '' : s.reasons[0] ?? '확인 필요'}
      </td>
    </tr>
  );
}

function SettingsDialog({ cur, onClose }: { cur: ManagerDevopsSettings; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveManagerDevopsSettings();
  const [warn, setWarn] = useState(String(cur.quotaWarn));
  const [crit, setCrit] = useState(String(cur.quotaCrit));
  const w = Number(warn);
  const c = Number(crit);
  const valid = Number.isInteger(w) && Number.isInteger(c) && w >= 1 && c <= 100 && w <= c;
  const submit = async () => {
    try {
      await save.mutateAsync({ quota_warn: w, quota_crit: c });
      toast.success('임계치 저장됨');
      onClose();
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };
  const INPUT = 'h-8 w-24 rounded-xl border border-border bg-card px-2.5 text-sm tabular-nums';
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>DevOps 서비스 임계치</DialogTitle>
          <DialogDescription>Isilon NAS 쿼터 사용률이 이 값을 넘으면 경고·위험으로 표시한다.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 px-5 py-1">
          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">쿼터 경고 (%)</span>
            <input className={INPUT} inputMode="numeric" value={warn} onChange={(e) => setWarn(e.target.value)} />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">쿼터 위험 (%)</span>
            <input className={INPUT} inputMode="numeric" value={crit} onChange={(e) => setCrit(e.target.value)} aria-invalid={!valid} />
          </label>
          {!valid && <p role="alert" className="text-sm text-status-critical">1–100, 경고 ≤ 위험</p>}
        </div>
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} disabled={!valid || save.isPending} onClick={() => void submit()}>저장</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ManagerDevopsList({ data, clusters, isAdmin }: {
  data: DevopsList | undefined; clusters: ManagerCluster[]; isAdmin: boolean;
}) {
  const navigate = useNavigate();
  const { canOperate, withHint } = useCanOperate();
  const [reg, setReg] = useState(false);
  const [settings, setSettings] = useState(false);
  const [openOk, setOpenOk] = useState(false);
  const items = data?.items ?? [];
  const bad = items.filter((s) => s.level !== 'ok').sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
  const ok = items.filter((s) => s.level === 'ok');
  return (
    <MacCard title="DevOps 서비스" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>}
      bodyPadding="p-0"
      actions={(
        <span className="flex items-center gap-0.5">
          {isAdmin && data && (
            <button type="button" className={ICON_BTN} onClick={() => setSettings(true)} title="임계치" aria-label="DevOps 서비스 임계치">
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button type="button" className={ICON_BTN} onClick={() => setReg(true)} disabled={!canOperate}
            title={withHint('DevOps 서비스 등록')} aria-label="DevOps 서비스 등록">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
      )}>
      {!data ? <div className="h-24 animate-pulse bg-secondary" /> : items.length === 0 ? <EmptyState compact title="등록된 서비스 없음" /> : (
        <table className="w-full table-fixed border-collapse text-sm">
          <colgroup><col className="w-9" /><col className="w-[42%]" /><col /></colgroup>
          <thead>
            <tr>
              <th scope="col" className={SHEET_TH}><span className="sr-only">상태</span></th>
              <th scope="col" className={SHEET_TH}>서비스</th>
              <th scope="col" className={SHEET_TH}>문제</th>
            </tr>
          </thead>
          <tbody>
            {[...bad, ...(openOk ? ok : [])].map((s) => <DevopsRow key={`${s.kind}:${s.id}`} s={s} />)}
            {ok.length > 0 && (
              <tr>
                <td colSpan={3} className="p-0">
                  <button type="button" aria-expanded={openOk} onClick={() => setOpenOk(!openOk)}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 transition-transform', openOk && 'rotate-90')} aria-hidden="true" />
                    <span className="shrink-0">정상 {ok.length}개</span>
                    {!openOk && <span className="truncate">{ok.map((s) => s.name).join(' · ')}</span>}
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {reg && (
        <ManagerDevopsDialog clusters={clusters} onClose={() => setReg(false)}
          onSaved={(kind, id) => navigate(devopsHref(kind, id))} />
      )}
      {settings && data && <SettingsDialog cur={data.settings} onClose={() => setSettings(false)} />}
    </MacCard>
  );
}
