// 홈 차트 「+ 차트 추가」(관리자) — 오른쪽 패널. [PromQL | Grafana 공유].
// Grafana: 패널 「공유」의 링크나 임베드 코드를 붙여넣고 「읽기」 → 백엔드가 주소를 읽고 패널 정의를 분석(종류·데이터소스·쿼리·단위).
// 표시 방식은 기본 「실시간 — PEP 가 그림」(백엔드가 Grafana 조회 API 로 질의), 직접 그릴 수 없는 패널만 「Grafana 임베드」.
// 변수는 클러스터마다($cluster) 또는 고정 값. Grafana 연결(허용 호스트·서비스 계정 토큰)도 여기서 고친다.
import { useEffect, useState } from 'react';
import { Link2, Loader2 } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { SidePane } from '@/components/common/SidePane';
import { InfoHint } from '@/components/common/InfoHint';
import { useToast } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import { cn, formatApiError } from '@/lib/utils';
import {
  useInspectGrafana, useManagerGrafanaSettings, useManagerSettings, useSaveManagerGrafanaSettings, useSaveManagerSettings,
} from '@/hooks/useManager';
import type { ManagerChartDef, ManagerGrafanaInspect, ManagerGrafanaVar } from '@/types';
import { BTN, BTN_PRIMARY } from './shared';

const INPUT = cn(fieldClass, 'h-8 w-full px-2.5 text-sm');
const LABEL = 'text-xs font-semibold text-muted-foreground';
const MAX_CHARTS = 12;
const UNIT_MAP: Record<string, string> = { percent: '%', percentunit: '%', s: '초', ms: 'ms', bytes: 'B', reqps: 'req/s', short: '' };

type Source = 'promql' | 'grafana';
type Mode = 'live' | 'embed';
type VarMode = 'cluster' | 'fixed';

function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xl border border-border bg-secondary p-0.5">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={cn('rounded-lg px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          {text}
        </button>
      ))}
    </div>
  );
}

function Kv({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="detail-section">
      {rows.map(([k, v]) => [
        <dt key={`k-${k}`}>{k}</dt>,
        <dd key={`v-${k}`}>{v}</dd>,
      ])}
    </dl>
  );
}

/** Grafana 연결 — 허용 호스트(한 줄에 하나)·서비스 계정 토큰(저장 후 다시 보이지 않음)·TLS 검증. */
function GrafanaConnection() {
  const toast = useToast();
  const { data } = useManagerGrafanaSettings();
  const save = useSaveManagerGrafanaSettings();
  const [open, setOpen] = useState(false);
  const [hosts, setHosts] = useState('');
  const [token, setToken] = useState('');
  const [verify, setVerify] = useState(true);
  useEffect(() => {
    if (data) { setHosts(data.hosts.join('\n')); setVerify(data.verifyTls); }
  }, [data]);
  const submit = async (clearToken = false) => {
    try {
      await save.mutateAsync({
        hosts: hosts.split(/[\n,]/).map((h) => h.trim()).filter(Boolean), verifyTls: verify,
        ...(clearToken ? { token: '' } : token ? { token } : {}),
      });
      setToken('');
      toast.success('Grafana 연결 저장됨');
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };
  return (
    <div className="rounded-xl border border-border">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="font-semibold">Grafana 연결</span>
        <span className="text-xs text-muted-foreground">
          {data ? `허용 호스트 ${data.hosts.length}개 · 토큰 ${data.hasToken ? '있음' : '없음'}` : '…'}
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t border-border px-3 py-3">
          <label className="flex flex-col gap-1">
            <span className={cn(LABEL, 'flex items-center gap-1')}>허용 호스트
              <InfoHint text="이 목록 밖의 Grafana 주소는 읽지도 저장하지도 않습니다. 한 줄에 하나(host 또는 host:port)." />
            </span>
            <textarea className={cn(fieldClass, 'min-h-[56px] px-2.5 py-1.5 font-mono text-xs')} value={hosts} spellCheck={false}
              onChange={(e) => setHosts(e.target.value)} aria-label="허용 Grafana 호스트" placeholder="grafana.example.internal" />
          </label>
          <label className="flex flex-col gap-1">
            <span className={cn(LABEL, 'flex items-center gap-1')}>서비스 계정 토큰
              <InfoHint text="Viewer 권한 서비스 계정 토큰. 암호화해 저장하고 화면에는 다시 보이지 않습니다. 비워 두면 그대로 둡니다." />
            </span>
            <input type="password" className={INPUT} value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off"
              placeholder={data?.hasToken ? '저장됨 — 바꿀 때만 입력' : 'glsa_…'} aria-label="Grafana 서비스 계정 토큰" />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={verify} onChange={(e) => setVerify(e.target.checked)} />TLS 인증서 검증
          </label>
          <div className="flex justify-end gap-2">
            {data?.hasToken && <button type="button" className={BTN} disabled={save.isPending} onClick={() => void submit(true)}>토큰 지우기</button>}
            <button type="button" className={BTN_PRIMARY} disabled={save.isPending} onClick={() => void submit()} aria-busy={save.isPending}><BusyLabel busy={save.isPending}>연결 저장</BusyLabel></button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ManagerChartAddPane({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const settings = useManagerSettings(open);
  const saveCharts = useSaveManagerSettings();
  const inspect = useInspectGrafana();
  const [source, setSource] = useState<Source>('grafana');
  const [title, setTitle] = useState('');
  const [unit, setUnit] = useState('');
  const [max, setMax] = useState('');
  const [promql, setPromql] = useState('');
  const [url, setUrl] = useState('');
  const [info, setInfo] = useState<ManagerGrafanaInspect | null>(null);
  const [vars, setVars] = useState<(ManagerGrafanaVar & { mode: VarMode })[]>([]);
  const [mode, setMode] = useState<Mode>('live');
  const [followRange, setFollowRange] = useState(true);

  const existing = settings.data?.charts ?? [];
  const full = existing.length >= MAX_CHARTS;
  const panel = info?.panel ?? null;
  const liveOk = !!panel?.supported;

  const read = async () => {
    try {
      const r = await inspect.mutateAsync(url.trim());
      setInfo(r);
      setVars(r.parsed.vars.map((v) => ({ ...v, mode: /cluster/i.test(v.name) ? 'cluster' : 'fixed' })));
      if (r.panel) {
        if (!title.trim()) setTitle(r.panel.title);
        setUnit(UNIT_MAP[r.panel.unit] ?? r.panel.unit.slice(0, 16));
        setMode(r.panel.supported ? 'live' : 'embed');
      }
    } catch (e) {
      setInfo(null);
      toast.error('주소를 읽지 못했습니다', formatApiError(e));
    }
  };

  const uniqueKey = (base: string) => {
    const keys = new Set(existing.map((c) => c.key));
    let k = base.slice(0, 40);
    for (let i = 2; keys.has(k); i += 1) k = `${base.slice(0, 36)}-${i}`;
    return k;
  };

  const build = (): ManagerChartDef | null => {
    const mx = max.trim() === '' ? null : Number(max);
    const common = { title: title.trim(), unit: unit.trim(), max: Number.isFinite(mx) ? mx : null };
    if (!common.title) return null;
    if (source === 'promql') {
      if (!promql.trim()) return null;
      return { ...common, key: uniqueKey(common.title), promql: promql.trim() };
    }
    if (!info?.hostAllowed || !panel) return null;
    if (mode === 'live' && !liveOk) return null;
    const p = info.parsed;
    return {
      ...common, key: uniqueKey(`gf-${p.uid}-${p.panelId}`), source: 'grafana', followRange,
      grafana: {
        base: p.base, uid: p.uid, slug: p.slug, panelId: p.panelId, orgId: p.orgId, mode, panelType: panel.type,
        from: p.from ?? '', to: p.to ?? '',
        vars: vars.map((v) => ({ name: v.name, value: v.mode === 'cluster' ? '$cluster' : v.value })),
        ...(mode === 'live' ? { datasource: panel.datasource, queries: panel.queries } : {}),
      },
    };
  };
  const draft = build();

  const onSave = async () => {
    if (!draft) return;
    try {
      await saveCharts.mutateAsync({ charts: [...existing, draft] });
      toast.success('차트 추가됨');
      onClose();
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{full ? `차트는 ${MAX_CHARTS}개까지` : `${existing.length}/${MAX_CHARTS}`}</span>
      <div className="flex gap-2">
        <button type="button" className={BTN} onClick={onClose} disabled={saveCharts.isPending}>취소</button>
        <button type="button" className={BTN_PRIMARY} onClick={() => void onSave()} disabled={!draft || full || saveCharts.isPending} aria-busy={saveCharts.isPending}><BusyLabel busy={saveCharts.isPending}>저장</BusyLabel></button>
      </div>
    </div>
  );

  return (
    <SidePane open={open} onClose={onClose} title="차트 추가" width="520px" footer={footer} disableBackdropClose={saveCharts.isPending}>
      <div className="flex flex-col gap-4">
        <Seg label="차트 출처" value={source} onChange={setSource} options={[['promql', 'PromQL'], ['grafana', 'Grafana 공유']]} />

        {source === 'promql' ? (
          <label className="flex flex-col gap-1">
            <span className={cn(LABEL, 'flex items-center gap-1')}>PromQL
              <InfoHint text="클러스터마다 그 클러스터의 Prometheus 로 질의합니다. $cluster = 클러스터 이름, $w = 시간 범위에 맞춘 rate 창." />
            </span>
            <textarea className={cn(fieldClass, 'min-h-[88px] px-2.5 py-1.5 font-mono text-xs')} value={promql} spellCheck={false}
              onChange={(e) => setPromql(e.target.value)} aria-label="PromQL" placeholder={'sum(rate(apiserver_request_total[$w]))'} />
          </label>
        ) : (
          <>
            <GrafanaConnection />
            <div className="flex flex-col gap-1">
              <span className={cn(LABEL, 'flex items-center gap-1')}>공유 주소
                <InfoHint text="Grafana 패널 메뉴 › 공유 › 「링크」 주소 또는 「임베드」 iframe 코드를 그대로 붙여넣습니다." />
              </span>
              <textarea className={cn(fieldClass, 'min-h-[72px] px-2.5 py-1.5 font-mono text-xs')} value={url} spellCheck={false}
                onChange={(e) => setUrl(e.target.value)} aria-label="Grafana 공유 주소" placeholder="https://grafana.example/d/abc/node?orgId=1&viewPanel=12" />
              <div className="flex justify-end">
                <button type="button" className={BTN} disabled={!url.trim() || inspect.isPending} onClick={() => void read()}>
                  {inspect.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}읽기
                </button>
              </div>
            </div>

            {info && (
              <>
                {info.error && <div role="alert" className="rounded-xl border border-status-critical/40 px-3 py-2 text-sm text-status-critical">{info.error}</div>}
                <div className="flex flex-col gap-1">
                  <span className={LABEL}>읽은 정보</span>
                  <Kv rows={[
                    ['호스트', <>{info.parsed.host}{!info.hostAllowed && <span className="ml-1.5 text-status-critical">허용 안 됨</span>}</>],
                    ['대시보드', `${info.dashboardTitle || info.parsed.slug || '—'} (${info.parsed.uid})`],
                    ['패널 · 조직', `${info.parsed.panelId} · ${info.parsed.orgId}`],
                    ['시간', info.parsed.from ? `${info.parsed.from} ~ ${info.parsed.to ?? 'now'}` : '—'],
                  ]} />
                </div>
                {panel && (
                  <div className="flex flex-col gap-1">
                    <span className={LABEL}>패널 분석</span>
                    <Kv rows={[
                      ['종류', panel.type],
                      ['데이터소스', panel.datasource ? `${panel.datasource.type} (${panel.datasource.uid})` : '—'],
                      ['쿼리', panel.queries.length ? <code className="font-mono">{panel.queries.map((x) => `${x.refId}: ${x.expr}`).join('\n')}</code> : '—'],
                      ['단위', panel.unit || '—'],
                      ['직접 그리기', panel.supported ? '가능' : <span className="text-status-warning">불가 — {panel.reason}</span>],
                    ]} />
                    {panel.queries.length > 1 && <span className="text-xs text-muted-foreground">첫 쿼리({panel.queries[0].refId})만 그립니다.</span>}
                  </div>
                )}

                {vars.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className={cn(LABEL, 'flex items-center gap-1')}>변수
                      <InfoHint text="「클러스터마다」는 차트의 클러스터 선마다 그 클러스터 이름을 넣습니다(실시간 모드). 임베드는 고정 값만 씁니다." />
                    </span>
                    {vars.map((v, i) => (
                      <div key={v.name} className="grid grid-cols-[7rem_auto_minmax(0,1fr)] items-center gap-2">
                        <code className="truncate font-mono text-xs" title={v.name}>${v.name}</code>
                        <Seg label={`${v.name} 값`} value={v.mode} options={[['cluster', '클러스터마다'], ['fixed', '고정']]}
                          onChange={(m) => setVars((xs) => xs.map((x, j) => (j === i ? { ...x, mode: m } : x)))} />
                        <input className={INPUT} value={v.mode === 'cluster' ? '' : v.value} disabled={v.mode === 'cluster'}
                          placeholder={v.mode === 'cluster' ? '클러스터 이름' : ''} aria-label={`${v.name} 고정 값`}
                          onChange={(e) => setVars((xs) => xs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                      </div>
                    ))}
                  </div>
                )}

                <fieldset className="flex flex-col gap-1.5">
                  <legend className={cn(LABEL, 'mb-1')}>표시 방식</legend>
                  <label className={cn('flex items-start gap-2 rounded-xl border border-border px-3 py-2', !liveOk && 'opacity-60')}>
                    <input type="radio" name="gf-mode" className="mt-1" checked={mode === 'live'} disabled={!liveOk} onChange={() => setMode('live')} />
                    <span className="flex flex-1 items-center gap-1 text-sm">실시간 — PEP 가 그림 (기본)
                      <InfoHint text="Grafana 에서 이 패널의 쿼리만 가져오고, 백엔드가 주기마다 Grafana 조회 API 로 질의해 다른 차트와 같은 모양으로 그립니다. 사용자 Grafana 로그인이 필요 없습니다." />
                    </span>
                  </label>
                  <label className="flex items-start gap-2 rounded-xl border border-border px-3 py-2">
                    <input type="radio" name="gf-mode" className="mt-1" checked={mode === 'embed'} onChange={() => setMode('embed')} />
                    <span className="flex flex-1 flex-wrap items-center gap-1 text-sm">Grafana 임베드 (예비)
                      <InfoHint text="직접 그릴 수 없는 패널(히트맵·표·변환·수식)을 Grafana 화면 그대로 띄우고 refresh 로 갱신합니다. Grafana 의 allow_embedding, 사용자 로그인(또는 익명 보기), PEP 웹 서버 CSP frame-src 에 Grafana 주소가 필요합니다." />
                      {info.embedAllowed === false && <span className="text-xs text-status-warning">Grafana 가 임베드를 막고 있음</span>}
                    </span>
                  </label>
                </fieldset>
              </>
            )}
          </>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)_80px_80px] gap-2">
          <label className="flex flex-col gap-1"><span className={LABEL}>제목</span>
            <input className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} aria-label="차트 제목" />
          </label>
          <label className="flex flex-col gap-1"><span className={LABEL}>단위</span>
            <input className={INPUT} value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={16} aria-label="단위" />
          </label>
          <label className="flex flex-col gap-1"><span className={LABEL}>최대</span>
            <input className={INPUT} value={max} onChange={(e) => setMax(e.target.value)} inputMode="decimal" aria-label="최대값" />
          </label>
        </div>
        {source === 'grafana' && info && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={followRange} onChange={(e) => setFollowRange(e.target.checked)} />화면 시간 범위 따르기
            <InfoHint text="끄면 공유 주소의 from·to(예: now-6h ~ now)를 씁니다. 절대 시각이면 화면 범위를 씁니다." />
          </label>
        )}
      </div>
    </SidePane>
  );
}
