import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, Search, Radio } from 'lucide-react';
import { Virtuoso } from 'react-virtuoso';
import { getAuthToken } from '@/stores/authStore';
import { k8sStreamUrls } from '@/services/api';
import { NamespaceMultiSelect } from '@/components/k8s/NamespaceMultiSelect';
import { EmptyState } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface K8sEvent {
  watchType?: string;
  uid?: string | null;
  name?: string | null;
  type?: string; // Normal | Warning
  reason?: string;
  message?: string;
  namespace?: string | null;
  involvedKind?: string | null;
  involvedName?: string | null;
  source?: string | null;
  count?: number | null;
  firstTimestamp?: string | null;
  lastTimestamp?: string | null;
}

// 가상화 + 1s 배칭 도입으로 상향 (이전 1000)
const MAX_EVENTS = 5000;

// coalesce 키 — 같은 이벤트 오브젝트(uid)의 watch MODIFIED 는 최신 1건만 유지
function eventKey(e: K8sEvent): string {
  return e.uid || `${e.namespace}/${e.involvedKind}/${e.involvedName}/${e.reason}`;
}
const COLS = 'grid-cols-[70px_120px_120px_1fr_150px_110px_46px_80px]';

function rel(iso?: string | null): string {
  if (!iso) return '<unknown>';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '<unknown>';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

interface Props {
  clusterId: string;
  selectedNs?: Set<string>;
  onSelectedNsChange?: (s: Set<string>) => void;
  /** 네임스페이스 1개로 고정(NS 대시보드) — 서버에서 그 NS 이벤트만 watch 하고 NS 선택기를 숨긴다.
   *  1만 NS 클러스터에서 전체 스트림을 받아 클라이언트 필터하는 비용을 피한다. */
  fixedNamespace?: string;
}

const EMPTY_NS = new Set<string>();

/** 클러스터 이벤트 SSE 뷰어 — 전체 스트림 + 클라이언트 필터(네임스페이스 멀티셀렉트/타입/검색). */
const END_REASON: Record<string, string> = {
  eof: '스트림이 끝났습니다',
  max_duration: '최대 스트림 시간(30분)이 지나 끊겼습니다',
  truncated: '전송 한도에 도달해 끊겼습니다',
};

export function EventsStream({ clusterId, selectedNs = EMPTY_NS, onSelectedNsChange, fixedNamespace }: Props) {
  const [events, setEvents] = useState<K8sEvent[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [err, setErr] = useState('');
  const [ended, setEnded] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'Normal' | 'Warning'>('all');
  const [search, setSearch] = useState('');
  const acRef = useRef<AbortController | null>(null);
  // 수신 이벤트를 1초 버퍼에 모아 일괄 반영 (freelens 의 debounced buffer 패턴).
  // 이벤트 폭주 시에도 렌더는 초당 1회로 제한된다.
  const bufRef = useRef<K8sEvent[]>([]);

  useEffect(() => {
    if (!streaming) return;
    const iv = setInterval(() => {
      if (bufRef.current.length === 0) return;
      const incoming = bufRef.current;
      bufRef.current = [];
      setEvents((prev) => {
        // 최신 우선(도착 역순) + uid coalesce — 같은 오브젝트의 갱신은 최신만
        const merged = [...incoming.reverse(), ...prev];
        const seen = new Set<string>();
        const out: K8sEvent[] = [];
        for (const e of merged) {
          const k = eventKey(e);
          if (seen.has(k)) continue;
          seen.add(k);
          out.push(e);
          if (out.length >= MAX_EVENTS) break;
        }
        return out;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [streaming]);

  const stop = () => {
    acRef.current?.abort();
    acRef.current = null;
    setStreaming(false);
  };

  const start = () => {
    stop();
    setEvents([]);
    bufRef.current = [];
    setErr('');
    setEnded('');
    const ac = new AbortController();
    acRef.current = ac;
    setStreaming(true);
    const token = getAuthToken();
    fetch(k8sStreamUrls.events(clusterId, fixedNamespace), {
      signal: ac.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (resp) => {
        if (!resp.ok || !resp.body) {
          // 429(동시 스트림 한도) 등은 서버 detail 을 그대로 보여준다.
          const detail = await resp.json().then((b: { detail?: unknown }) => b?.detail).catch(() => null);
          setErr(typeof detail === 'string' && detail ? detail : `서버 오류 ${resp.status}`);
          setStreaming(false);
          return;
        }
        const reader = resp.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            // SSE 블록: `event: end|error` 는 상태로, `: ping` 주석은 무시, 나머지 `data:` 는 이벤트.
            let evName = '';
            for (const ln of block.split('\n')) {
              if (ln.startsWith('event:')) { evName = ln.slice(6).trim(); continue; }
              if (!ln.startsWith('data:')) continue;
              try {
                const obj = JSON.parse(ln.slice(5).trim());
                if (evName === 'end') { setEnded(END_REASON[obj?.reason] ?? '스트림이 끝났습니다'); continue; }
                if (evName === 'error') { setErr(String(obj?.message ?? '스트림 오류')); continue; }
                if (obj.error) { setErr(String(obj.error)); continue; }
                bufRef.current.push(obj as K8sEvent);
              } catch { /* skip malformed */ }
            }
          }
        }
        setStreaming(false);
      })
      .catch((e) => { if (!ac.signal.aborted) { setErr(String(e).slice(0, 200)); setStreaming(false); } });
  };

  useEffect(() => {
    start();
    return () => acRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusterId, fixedNamespace]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      if (!fixedNamespace && selectedNs.size > 0 && !(e.namespace && selectedNs.has(e.namespace))) return false;
      if (typeFilter !== 'all' && e.type !== typeFilter) return false;
      if (q && !`${e.reason ?? ''} ${e.message ?? ''} ${e.involvedKind ?? ''} ${e.involvedName ?? ''} ${e.source ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [events, selectedNs, typeFilter, search, fixedNamespace]);

  return (
    <MacCard
      title="이벤트 (실시간)"
      bodyPadding="p-0"
      titleExtra={<span className="text-xs text-muted-foreground tabular-nums">{filtered.length} / {events.length}건</span>}
      actions={<>
        {streaming ? (
          <button onClick={stop} className="inline-flex items-center gap-1.5 rounded-xl bg-status-critical/10 text-status-critical border border-status-critical/30 px-3 py-1.5 text-sm font-medium">
            <Square className="w-3.5 h-3.5" /> 중지
          </button>
        ) : (
          <button onClick={start} className="inline-flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-3 py-1.5 text-sm font-medium">
            <Play className="w-3.5 h-3.5" /> 재시작
          </button>
        )}

        {!fixedNamespace && onSelectedNsChange && (
          <NamespaceMultiSelect clusterId={clusterId} selected={selectedNs} onChange={onSelectedNsChange} />
        )}

        <div className="inline-flex rounded-xl border border-border overflow-hidden">
          {(['all', 'Normal', 'Warning'] as const).map((t) => (
            <button key={t} onClick={() => setTypeFilter(t)}
              className={`px-2.5 py-1.5 text-sm font-medium ${typeFilter === t ? (t === 'Warning' ? 'bg-status-warning/15 text-status-warning' : 'bg-primary text-primary-foreground') : 'bg-card text-muted-foreground hover:bg-secondary/60'}`}>
              {t === 'all' ? '전체' : t}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="이벤트 검색"
            className={cn(fieldClass, 'pl-7 pr-2 py-1.5 text-sm w-44')} />
        </div>

        {err && <span role="alert" className="text-sm text-status-critical">{err}</span>}
        {!err && ended && !streaming && <span role="status" className="text-sm text-muted-foreground">{ended} — 재시작으로 이어서 받습니다</span>}
      </>}
    >
      <div>
        <div className={`grid ${COLS} gap-2 px-3 py-1.5 text-xs font-semibold text-muted-foreground bg-secondary/30 border-b border-border`}>
          <span>유형</span><span>네임스페이스</span><span>Reason</span><span>메시지</span><span>대상</span><span>Source</span><span className="text-right">횟수</span><span className="text-right">Last Seen</span>
        </div>
        {filtered.length === 0 ? (
          <EmptyState
            compact
            icon={Radio}
            title={streaming ? '조건에 맞는 이벤트 대기 중…' : '이벤트 수신이 멈춰 있습니다'}
            description={streaming ? '새 이벤트가 들어오면 여기에 바로 쌓입니다.' : '헤더의 재시작을 누르면 이벤트를 다시 수신합니다.'}
          />
        ) : (
          <Virtuoso
            style={{ height: '60vh' }}
            data={filtered}
            itemContent={(_i, e) => (
              <div className={`grid ${COLS} gap-2 px-3 py-1.5 text-sm border-b border-border/40 items-center`}>
                <span className={e.type === 'Warning' ? 'text-status-warning font-medium' : 'text-muted-foreground'}>{e.type ?? '—'}</span>
                <span className="truncate text-muted-foreground">{e.namespace ?? '—'}</span>
                <span className="truncate font-medium" title={e.reason ?? ''}>{e.reason ?? '—'}</span>
                <span className="truncate" title={e.message ?? ''}>{e.message}</span>
                <span className="truncate text-muted-foreground" title={`${e.involvedKind}/${e.involvedName}`}>{e.involvedKind}: {e.involvedName}</span>
                <span className="truncate text-muted-foreground" title={e.source ?? ''}>{e.source ?? '—'}</span>
                <span className="text-right text-muted-foreground tabular-nums">{e.count ?? '—'}</span>
                <span className="text-right text-muted-foreground tabular-nums">{rel(e.lastTimestamp)}</span>
              </div>
            )}
          />
        )}
      </div>
    </MacCard>
  );
}
