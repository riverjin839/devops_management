// 함께 편집 — 편집기 상태(WorkbookStore) ↔ Yjs 문서 ↔ WebSocket 중계(backend routers/sheets_collab.py).
// 저장은 각자 자기 변경만 한다(남의 변경은 dirty 로 만들지 않음) — 같은 내용이 여러 버전으로 겹쳐 쌓이지 않게.
// AFFiNE·y-websocket 과 같은 피어 동기화: 서버는 메시지를 중계만 하고, 브라우저끼리 sync step1/2·update·awareness 로 수렴한다.
//
// Yjs 구조(탭은 고정 uid 로 가리킨다 — 이름·순서가 바뀌어도 셀이 섞이지 않게)
//   book  : order → JSON [uid…], names → JSON [{name, ref}]
//   meta  : uid → JSON {name, hidden, colWidths, rowHeights, merges, freeze, extras}
//   c:uid : "r:c" → JSON {v?, f?, t?, st?} — 서식은 번호가 아니라 스타일 객체(st)로 둔다(동시에 늘어나는 스타일 표 번호가 엇갈리지 않게)
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import type { SheetCell, SheetName, SheetStyle } from '@/types';
import { cellKey, keyCol, keyRow } from './addr';
import { styleIndex, type WorkTab } from './model';
import type { LocalChange, WorkbookStore } from './store';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const MSG_QUERY_AWARENESS = 3;
const LOCAL = 'local';
const REMOTE = 'remote';
const SEED_WAIT_MS = 1200;

export type CollabState = 'connecting' | 'live' | 'offline';
export interface Peer {
  id: number;
  name: string;
  color: number;
  tab?: string;
  sel?: { r0: number; c0: number; r1: number; c1: number };
}

interface YCell { v?: SheetCell['v']; f?: string; t?: 'e'; st?: SheetStyle }

const rcKey = (r: number, c: number) => `${r}:${c}`;
const parseRc = (k: string) => { const i = k.indexOf(':'); return [Number(k.slice(0, i)), Number(k.slice(i + 1))] as const; };

function toY(t: WorkTab, cell: SheetCell | undefined): string | null {
  if (!cell || (cell.v === undefined && !cell.f && cell.s === undefined)) return null;
  const y: YCell = {};
  if (cell.v !== undefined && cell.v !== null) y.v = cell.v;
  if (cell.f) y.f = cell.f;
  if (cell.t) y.t = cell.t;
  if (cell.s !== undefined && t.styles[cell.s]) y.st = t.styles[cell.s];
  return JSON.stringify(y);
}

function fromY(t: WorkTab, r: number, c: number, raw: string | undefined): SheetCell | undefined {
  if (!raw) return undefined;
  try {
    const y = JSON.parse(raw) as YCell;
    const cell: SheetCell = { r, c };
    if (y.v !== undefined) cell.v = y.v;
    if (y.f) cell.f = y.f;
    if (y.t) cell.t = y.t;
    if (y.st) { const s = styleIndex(t, y.st); if (s !== undefined) cell.s = s; }
    return cell;
  } catch {
    return undefined;
  }
}

function metaOf(t: WorkTab): string {
  return JSON.stringify({
    name: t.name, hidden: t.hidden, colWidths: t.colWidths, rowHeights: t.rowHeights, merges: t.merges, freeze: t.freeze, extras: t.extras,
  });
}

export class SheetCollab {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  state: CollabState = 'connecting';
  peers: Peer[] = [];
  private ws: WebSocket | null = null;
  private ready = false;
  private closed = false;
  private retry = 0;
  private timer: number | undefined;
  private seedTimer: number | undefined;
  private unsubStore: () => void;
  private listeners = new Set<() => void>();
  private gotRemoteContent = false;

  constructor(
    private readonly url: () => string,
    private readonly store: WorkbookStore,
    me: { name: string },
  ) {
    this.awareness.setLocalStateField('user', { name: me.name, color: this.doc.clientID % 8 });
    this.unsubStore = store.onLocalChange((c) => this.pushLocal(c));
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this.send(encoding.toUint8Array(enc));
    });
    this.doc.on('afterTransaction', (tr: Y.Transaction) => { if (tr.origin === REMOTE) this.pullRemote(tr); });
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === LOCAL) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_AWARENESS);
        encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]));
        this.send(encoding.toUint8Array(enc));
      }
      this.refreshPeers();
    });
    this.connect();
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private notify() { this.listeners.forEach((l) => l()); }

  /** 함께 편집에 붙어 맞춰진 상태 — 저장 충돌(409)이 나도 내용은 이미 수렴했으니 서버 현재 버전 위에 다시 저장해도 된다 */
  get synced() { return this.state === 'live' && this.ready; }

  setSelection(tabUid: string, sel: { r0: number; c0: number; r1: number; c1: number }) {
    const cur = this.awareness.getLocalState() as { tab?: string; sel?: unknown } | null;
    if (cur?.tab === tabUid && JSON.stringify(cur?.sel) === JSON.stringify(sel)) return;
    this.awareness.setLocalStateField('tab', tabUid);
    this.awareness.setLocalStateField('sel', sel);
  }

  destroy() {
    this.closed = true;
    window.clearTimeout(this.timer);
    window.clearTimeout(this.seedTimer);
    this.unsubStore();
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], LOCAL);
    this.ws?.close();
    this.awareness.destroy();
    this.doc.destroy();
  }

  // ── 연결 ─────────────────────────────────────────────────────────────────
  private connect() {
    if (this.closed) return;
    this.setState('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url());
    } catch {
      this.scheduleReconnect();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setState('live');
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeSyncStep1(enc, this.doc);
      this.send(encoding.toUint8Array(enc));
      const q = encoding.createEncoder();
      encoding.writeVarUint(q, MSG_QUERY_AWARENESS);
      this.send(encoding.toUint8Array(q));
      const st = this.awareness.getLocalState();
      if (st) this.awareness.setLocalState(st);
      if (this.ready) {
        // 다시 붙음 — 끊긴 동안 고친 내용을 통째로 보낸다(같은 갱신은 받는 쪽에서 무시된다)
        const all = encoding.createEncoder();
        encoding.writeVarUint(all, MSG_SYNC);
        syncProtocol.writeUpdate(all, Y.encodeStateAsUpdate(this.doc));
        this.send(encoding.toUint8Array(all));
      } else {
        this.seedTimer = window.setTimeout(() => this.seed(), SEED_WAIT_MS);
      }
    };
    ws.onmessage = (ev) => this.receive(new Uint8Array(ev.data as ArrayBuffer));
    ws.onclose = (ev) => {
      this.ws = null;
      awarenessProtocol.removeAwarenessStates(this.awareness, [...this.awareness.getStates().keys()].filter((k) => k !== this.doc.clientID), REMOTE);
      if (this.closed) return;
      // 4401(토큰)·4404(문서 없음/권한 없음)는 다시 붙어도 같다 — 혼자 편집으로 계속
      if (ev.code === 4401 || ev.code === 4404) { this.setState('offline'); return; }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    this.setState('offline');
    this.retry += 1;
    this.timer = window.setTimeout(() => this.connect(), Math.min(30_000, 1000 * 2 ** Math.min(this.retry, 5)));
  }

  private setState(s: CollabState) {
    if (this.state === s) return;
    this.state = s;
    this.notify();
  }

  private send(buf: Uint8Array) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(buf);
  }

  private receive(buf: Uint8Array) {
    const dec = decoding.createDecoder(buf);
    const type = decoding.readVarUint(dec);
    if (type === MSG_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      const kind = syncProtocol.readSyncMessage(dec, enc, this.doc, REMOTE);
      if (encoding.length(enc) > 1) this.send(encoding.toUint8Array(enc));
      if (kind !== syncProtocol.messageYjsSyncStep1 && this.doc.getMap('book').has('order')) {
        this.gotRemoteContent = true;
        if (!this.ready) this.adopt();
      }
    } else if (type === MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), REMOTE);
    } else if (type === MSG_QUERY_AWARENESS) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]));
      this.send(encoding.toUint8Array(enc));
    }
  }

  // ── 처음 맞추기 ──────────────────────────────────────────────────────────
  /** 아무도 없었다 — 내 내용(서버에서 막 읽은 문서)으로 Yjs 문서를 채운다. */
  private seed() {
    if (this.ready || this.closed) return;
    if (this.gotRemoteContent) { this.adopt(); return; }
    this.ready = true;
    this.pushLocal({ kind: 'full' });
    this.notify();
  }

  /** 먼저 편집 중인 사람이 있다 — 그쪽 내용(아직 저장 안 된 변경 포함)을 따른다. */
  private adopt() {
    window.clearTimeout(this.seedTimer);
    this.ready = true;
    this.rebuildTabs(true);
    this.notify();
  }

  // ── 로컬 → Yjs ───────────────────────────────────────────────────────────
  private pushLocal(c: LocalChange) {
    if (!this.ready) return; // 맞추기 전 변경은 seed() 의 전체 쓰기에 들어간다
    const tabs = this.store.tabs;
    this.doc.transact(() => {
      if (c.kind === 'cells') {
        const t = tabs[c.ti];
        if (!t) return;
        const ym = this.doc.getMap<string>(`c:${t.extras.uid}`);
        for (const k of c.keys) {
          const r = keyRow(k);
          const col = keyCol(k);
          const v = toY(t, t.cells.get(k));
          if (v === null) ym.delete(rcKey(r, col)); else if (ym.get(rcKey(r, col)) !== v) ym.set(rcKey(r, col), v);
        }
        return;
      }
      const book = this.doc.getMap<string>('book');
      const meta = this.doc.getMap<string>('meta');
      const order = JSON.stringify(tabs.map((t) => t.extras.uid));
      if (book.get('order') !== order) book.set('order', order);
      const names = JSON.stringify(this.store.names);
      if (book.get('names') !== names) book.set('names', names);
      for (const t of tabs) {
        const m = metaOf(t);
        if (meta.get(t.extras.uid) !== m) meta.set(t.extras.uid, m);
        const ym = this.doc.getMap<string>(`c:${t.extras.uid}`);
        const seen = new Set<string>();
        for (const cell of t.cells.values()) {
          const key = rcKey(cell.r, cell.c);
          seen.add(key);
          const v = toY(t, cell);
          if (v === null) { if (ym.has(key)) ym.delete(key); } else if (ym.get(key) !== v) ym.set(key, v);
        }
        for (const key of [...ym.keys()]) if (!seen.has(key)) ym.delete(key);
      }
    }, LOCAL);
  }

  // ── Yjs → 로컬 ───────────────────────────────────────────────────────────
  private pullRemote(tr: Y.Transaction) {
    if (!this.ready) return;
    let structural = false;
    const cellChanges = new Map<string, Set<string>>();
    tr.changed.forEach((keys, type) => {
      const name = this.rootName(type);
      if (name === 'book' || name === 'meta') structural = true;
      else if (name?.startsWith('c:')) {
        const set = cellChanges.get(name.slice(2)) ?? new Set<string>();
        keys.forEach((k) => { if (k) set.add(k); });
        cellChanges.set(name.slice(2), set);
      }
    });
    if (structural) { this.rebuildTabs(false); return; }
    for (const [uid, keys] of cellChanges) {
      const ti = this.store.tabs.findIndex((t) => t.extras.uid === uid);
      if (ti < 0) continue;
      const t = this.store.tabs[ti];
      const ym = this.doc.getMap<string>(`c:${uid}`);
      const entries: [number, SheetCell | undefined][] = [...keys].map((k) => {
        const [r, c] = parseRc(k);
        return [cellKey(r, c), fromY(t, r, c, ym.get(k))];
      });
      this.store.applyRemoteCells(ti, entries, false);
    }
  }

  private rootName(type: unknown): string | null {
    for (const [name, t] of this.doc.share) if (t === type) return name;
    return null;
  }

  /** 탭 목록·속성을 Yjs 에서 다시 짓는다. full=true 면 셀도 전부(처음 따라갈 때). */
  private rebuildTabs(full: boolean) {
    const book = this.doc.getMap<string>('book');
    const meta = this.doc.getMap<string>('meta');
    let order: string[] = [];
    let names: SheetName[] = this.store.names;
    try { order = JSON.parse(book.get('order') ?? '[]') as string[]; } catch { order = []; }
    try { names = JSON.parse(book.get('names') ?? '[]') as SheetName[]; } catch { /* 그대로 */ }
    if (!order.length) return;
    const byUid = new Map(this.store.tabs.map((t) => [t.extras.uid, t]));
    const tabs: WorkTab[] = order.flatMap((uid) => {
      let m: Partial<WorkTab> = {};
      try { m = JSON.parse(meta.get(uid) ?? '{}') as Partial<WorkTab>; } catch { /* 빈 속성 */ }
      const prev = byUid.get(uid);
      const t: WorkTab = {
        id: prev?.id, name: m.name ?? prev?.name ?? 'Sheet', hidden: !!m.hidden,
        cells: prev && !full ? prev.cells : new Map(), styles: prev && !full ? prev.styles : [],
        colWidths: m.colWidths ?? {}, rowHeights: m.rowHeights ?? {}, merges: m.merges ?? [],
        freeze: m.freeze ?? { rows: 0, cols: 0 }, extras: { ...(m.extras ?? {}), uid },
      };
      if (full || !prev) {
        this.doc.getMap<string>(`c:${uid}`).forEach((raw, key) => {
          const [r, c] = parseRc(key);
          const cell = fromY(t, r, c, raw);
          if (cell) t.cells.set(cellKey(r, c), cell);
        });
      }
      return [t];
    });
    if (!tabs.length || tabs.every((t) => t.hidden)) return;
    this.store.applyRemoteTabs(tabs, names, false);
  }

  private refreshPeers() {
    const out: Peer[] = [];
    this.awareness.getStates().forEach((st, id) => {
      if (id === this.doc.clientID) return;
      const s = st as { user?: { name: string; color: number }; tab?: string; sel?: Peer['sel'] };
      if (!s.user) return;
      out.push({ id, name: s.user.name, color: s.user.color, tab: s.tab, sel: s.sel });
    });
    this.peers = out;
    this.notify();
  }
}
