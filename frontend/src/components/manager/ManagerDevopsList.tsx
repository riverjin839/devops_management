// 「DevOps 관리 서비스」 — 클러스터 목록 아래. 종류별 묶음(Jenkins·ArgoCD·Keycloak·Isilon NAS·Nexus)마다 가장 나쁜 상태·개수·등록(+),
// 문제 있는 인스턴스만 보이고 정상은 「정상 N개」 한 줄로 접는다. 이름을 누르면 상세(`/manager/devops/:kind/:id`).
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Settings2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/common';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useSaveManagerDevopsSettings } from '@/hooks/useManager';
import { formatApiError } from '@/lib/utils';
import type { ManagerCluster, ManagerDevopsKind, ManagerDevopsList as DevopsList, ManagerDevopsRow, ManagerDevopsSettings } from '@/types';
import { AlarmBadge, LevelIcon } from './badges';
import { ManagerDevopsDialog } from './ManagerDevopsDialog';
import { DEVOPS_ICON } from './devopsIcons';
import { BTN, BTN_PRIMARY, DEVOPS_KINDS, LEVEL_RANK, devopsHref } from './shared';

const ICON_BTN = 'grid h-6 w-6 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

function DevopsLine({ s }: { s: ManagerDevopsRow }) {
  const Icon = DEVOPS_ICON[s.kind];
  return (
    <div className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 py-1 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
      <LevelIcon level={s.level} />
      <Link to={devopsHref(s.kind, s.id)} title={s.reasons.join('\n') || s.endpoint || s.name}
        className="flex min-w-0 items-center gap-1.5 text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="truncate hover:underline">{s.name}</span>
        {s.version && <span className="shrink-0 rounded-md border border-border px-1 text-xs text-muted-foreground">{s.version}</span>}
      </Link>
      <AlarmBadge critical={s.alerts.critical} warning={s.alerts.warning} />
    </div>
  );
}

function worst(list: ManagerDevopsRow[]) {
  return list.reduce<ManagerDevopsRow['level']>((w, s) => (LEVEL_RANK[s.level] < LEVEL_RANK[w] ? s.level : w), 'ok');
}

function KindGroup({ kind, label, items, onAdd, canOperate, hint }: {
  kind: ManagerDevopsKind; label: string; items: ManagerDevopsRow[]; onAdd: () => void; canOperate: boolean; hint: (s: string) => string;
}) {
  const [all, setAll] = useState(false);
  const Icon = DEVOPS_ICON[kind];
  const bad = items.filter((s) => s.level !== 'ok');
  const shown = all ? items : bad;
  const addLabel = `${label} 등록`;
  return (
    <div className="border-b border-border last:border-b-0">
      <div className="flex items-center gap-2 bg-secondary/40 py-1 pl-1.5 pr-2 text-xs text-muted-foreground">
        <LevelIcon level={items.length ? worst(items) : 'ok'} className="h-3.5 w-3.5" />
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="font-semibold text-foreground">{label}</span>
        <span className="tabular-nums">{items.length}</span>
        <button type="button" className={`${ICON_BTN} ml-auto`} onClick={onAdd} disabled={!canOperate}
          title={hint(addLabel)} aria-label={addLabel}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      {items.length === 0 && <div className="py-1 pl-7 pr-2 text-xs text-muted-foreground">등록 없음</div>}
      {shown.map((s) => <DevopsLine key={s.id} s={s} />)}
      {!all && items.length > bad.length && (
        <button type="button" onClick={() => setAll(true)} aria-expanded={false}
          className="flex w-full items-center gap-2 py-1.5 pl-1.5 text-left text-sm hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <LevelIcon level="ok" />
          <span className="text-xs text-muted-foreground">정상 {items.length - bad.length}개</span>
        </button>
      )}
    </div>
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
  const [reg, setReg] = useState<ManagerDevopsKind | null>(null);
  const [settings, setSettings] = useState(false);
  const items = data?.items ?? [];
  return (
    <section aria-label="DevOps 관리 서비스" className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <h2 className="text-sm font-semibold text-muted-foreground">DevOps 관리 서비스</h2>
        <span className="ml-auto flex items-center gap-0.5">
          {isAdmin && data && (
            <button type="button" className={ICON_BTN} onClick={() => setSettings(true)} title="임계치" aria-label="DevOps 서비스 임계치">
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button type="button" className={ICON_BTN} onClick={() => setReg('jenkins')} disabled={!canOperate}
            title={withHint('DevOps 서비스 등록')} aria-label="DevOps 서비스 등록">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="overflow-hidden rounded-md border border-border bg-card">
        {!data ? <div className="h-24 animate-pulse bg-secondary" /> : DEVOPS_KINDS.map((k) => (
          <KindGroup key={k.key} kind={k.key} label={k.label} items={items.filter((s) => s.kind === k.key)}
            onAdd={() => setReg(k.key)} canOperate={canOperate} hint={withHint} />
        ))}
      </div>
      {reg && (
        <ManagerDevopsDialog kind={reg} clusters={clusters} onClose={() => setReg(null)}
          onSaved={(kind, id) => navigate(devopsHref(kind, id))} />
      )}
      {settings && data && <SettingsDialog cur={data.settings} onClose={() => setSettings(false)} />}
    </section>
  );
}
