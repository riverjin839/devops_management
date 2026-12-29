/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { AlertCircle, AlertTriangle, CheckCircle2, Copy, Info, SearchCode, X } from 'lucide-react';
import { extractRequestId, serverErrorsPath } from '@/lib/requestId';
import { useAuthStore } from '@/stores/authStore';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;      // 0 = 수동 dismiss
  action?: { label: string; onClick: () => void };
  /** 「상세」를 누르면 펴지는 줄 — 여러 대상의 결과를 토스트 하나로 모을 때. */
  details?: string[];
  leaving?: boolean;
}

interface ToastInput extends Omit<Toast, 'id' | 'leaving'> {
  id?: string;
  /** 토스트가 어떤 길로든(시간 만료·닫기·액션·밀려남·전체 닫기) 사라질 때 한 번 불린다. */
  onClose?: () => void;
}

interface ToastContextValue {
  toasts: Toast[];
  show: (t: ToastInput) => string;
  success: (title: string, desc?: string) => string;
  error: (title: string, desc?: string) => string;
  warning: (title: string, desc?: string) => string;
  info: (title: string, desc?: string) => string;
  dismiss: (id: string) => void;
  dismissAll: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const DEFAULT_DURATION: Record<ToastVariant, number> = {
  success: 3000,
  info:    4000,
  warning: 6000,
  error:   7000,
};

// D-119/D-132: 카드 면은 중립(bg-card + border-border), 상태 신호는 아이콘 색 하나.
// 성공 아이콘의 녹색은 "방금 한 행동의 결과"(예외 ①)라 유지한다.
const VARIANT_META: Record<ToastVariant, { iconCls: string; icon: typeof CheckCircle2 }> = {
  success: { iconCls: 'text-status-healthy', icon: CheckCircle2 },
  error: { iconCls: 'text-status-critical', icon: AlertCircle },
  warning: { iconCls: 'text-status-warning', icon: AlertTriangle },
  info: { iconCls: 'text-status-info', icon: Info },
};

const MAX_STACK = 5;
// index.css .toast-exit 과 같은 값 — 나가는 동작은 들어오는 동작(--motion-base 200ms)보다 짧다.
const EXIT_MS = 140;

// 남은 시간을 들고 있어야 hover 로 멈췄다가 이어서 셀 수 있다.
type DismissTimer = { handle?: ReturnType<typeof setTimeout>; deadline: number; remaining: number };

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<Map<string, DismissTimer>>(new Map());
  // 토스트 위에 마우스·포커스가 있는 동안 자동 닫기를 멈춘다 — 요청 ID 복사 중에 사라지지 않게.
  const paused = useRef(false);
  const closers = useRef<Map<string, () => void>>(new Map());

  const runCloser = useCallback((id: string) => {
    const f = closers.current.get(id);
    if (!f) return;
    closers.current.delete(id);
    f();
  }, []);

  const dismiss = useCallback((id: string) => {
    runCloser(id);
    const t = timers.current.get(id);
    if (t) {
      clearTimeout(t.handle);
      timers.current.delete(id);
    }
    setToasts((xs) => xs.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), EXIT_MS);
  }, [runCloser]);

  const pause = useCallback(() => {
    paused.current = true;
    timers.current.forEach((t) => {
      if (!t.handle) return;
      clearTimeout(t.handle);
      t.handle = undefined;
      t.remaining = Math.max(0, t.deadline - Date.now());
    });
  }, []);

  const resume = useCallback(() => {
    paused.current = false;
    timers.current.forEach((t, id) => {
      if (t.handle) return;
      t.deadline = Date.now() + t.remaining;
      t.handle = setTimeout(() => dismiss(id), t.remaining);
    });
  }, [dismiss]);

  const show = useCallback((input: ToastInput): string => {
    const id = input.id ?? `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const t: Toast = {
      id,
      variant: input.variant,
      title: input.title,
      description: input.description,
      durationMs: input.durationMs ?? DEFAULT_DURATION[input.variant],
      action: input.action,
      details: input.details,
    };
    if (input.onClose) closers.current.set(id, input.onClose);
    setToasts((xs) => {
      const next = [...xs, t];
      // 넘치면 오래된 것 제거 (FIFO) — 밀려난 토스트도 닫힌 것이므로 onClose 를 부른다(updater 밖에서, 한 번만).
      while (next.length > MAX_STACK) {
        const evicted = next.shift()!;
        queueMicrotask(() => runCloser(evicted.id));
      }
      return next;
    });
    if (t.durationMs && t.durationMs > 0) {
      const ms = t.durationMs;
      timers.current.set(id, {
        handle: paused.current ? undefined : setTimeout(() => dismiss(id), ms),
        deadline: Date.now() + ms,
        remaining: ms,
      });
    }
    return id;
  }, [dismiss, runCloser]);

  const success = useCallback((title: string, description?: string) => show({ variant: 'success', title, description }), [show]);
  const error   = useCallback((title: string, description?: string) => show({ variant: 'error',   title, description }), [show]);
  const warning = useCallback((title: string, description?: string) => show({ variant: 'warning', title, description }), [show]);
  const info    = useCallback((title: string, description?: string) => show({ variant: 'info',    title, description }), [show]);

  const dismissAll = useCallback(() => {
    timers.current.forEach((t) => clearTimeout(t.handle));
    timers.current.clear();
    [...closers.current.keys()].forEach(runCloser);
    setToasts([]);
  }, [runCloser]);

  // 언마운트 시 타이머 정리
  useEffect(() => () => {
    timers.current.forEach((t) => clearTimeout(t.handle));
    timers.current.clear();
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, show, success, error, warning, info, dismiss, dismissAll }),
    [toasts, show, success, error, warning, info, dismiss, dismissAll],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} onPause={pause} onResume={resume} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within <ToastProvider>');
  return ctx;
}

/** ToastProvider 미설치 환경에서도 죽지 않는 safe 버전 — fallback console.log */
export function useToastSafe(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (ctx) return ctx;
  const noop = () => '';
  const warn = (title: string, desc?: string) => {
    console.warn('[toast fallback]', title, desc);
    return '';
  };
  return {
    toasts: [],
    show: warn as unknown as ToastContextValue['show'],
    success: warn,
    error: warn,
    warning: warn,
    info: warn,
    dismiss: noop,
    dismissAll: noop,
  };
}

// ── Viewport (포털로 body 끝에 렌더) ───────────────────────────────────
function ToastViewport({ toasts, onDismiss, onPause, onResume }: {
  toasts: Toast[]; onDismiss: (id: string) => void; onPause: () => void; onResume: () => void;
}) {
  // 눌러서 닫은 토스트는 마우스 밑에서 사라져 mouseleave·blur 가 오지 않는다 — 다 닫히면 멈춤을 푼다(다음 토스트가 안 닫히지 않게).
  const empty = toasts.length === 0;
  useEffect(() => { if (empty) onResume(); }, [empty, onResume]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed top-4 right-4 z-[70] flex flex-col gap-2 pointer-events-none"
      aria-live="polite"
      aria-atomic="true"
      onMouseEnter={onPause}
      onMouseLeave={onResume}
      onFocus={onPause}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onResume(); }}
    >
      {toasts.map((t) => <ToastCard key={t.id} toast={t} onDismiss={onDismiss} />)}
    </div>,
    document.body,
  );
}

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const meta = VARIANT_META[toast.variant];
  const Icon = meta.icon;
  const rid = extractRequestId(toast.description);
  const [open, setOpen] = useState(false);
  return (
    <div
      className={`${toast.leaving ? 'toast-exit' : 'toast-enter'} pointer-events-auto w-[360px] max-w-[calc(100vw-2rem)] shadow-lg rounded-xl border border-border overflow-hidden bg-card`}
      role="status"
    >
      <div className="flex items-start gap-2 px-3 py-2.5">
        <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${meta.iconCls}`} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-foreground leading-snug">{toast.title}</p>
          {toast.description && (
            <p className="text-xs text-foreground/70 mt-0.5 break-words whitespace-pre-wrap">
              {toast.description}
            </p>
          )}
          {rid && <RequestIdActions requestId={rid} onNavigate={() => onDismiss(toast.id)} />}
          {open && (
            <ul className="mt-1 max-h-48 overflow-auto text-xs text-foreground/70">
              {toast.details?.map((l) => <li key={l} className="break-words py-0.5">{l}</li>)}
            </ul>
          )}
          <div className="flex gap-3">
            {!!toast.details?.length && (
              <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 text-xs font-medium underline hover:no-underline">
                {open ? '접기' : '상세'}
              </button>
            )}
            {toast.action && (
              <button
                onClick={() => { toast.action?.onClick(); onDismiss(toast.id); }}
                className="mt-1 text-xs font-medium underline hover:no-underline"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        </div>
        <button
          onClick={() => onDismiss(toast.id)}
          className="p-0.5 rounded hover:bg-foreground/10 text-foreground/60 hover:text-foreground flex-shrink-0"
          aria-label="닫기"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

/**
 * 오류 문구에 "요청 ID" 가 있으면 복사·원인 보기를 붙인다. 원인 보기는 admin 만(서버 오류 화면이 admin 전용).
 * 토스트는 Router 밖이라 history 에 넣고 popstate 로 라우터를 깨운다.
 */
function RequestIdActions({ requestId, onNavigate }: { requestId: string; onNavigate: () => void }) {
  const { t } = useTranslation();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(requestId).then(() => setCopied(true), () => setCopied(false));
  };
  const open = () => {
    window.history.pushState({}, '', serverErrorsPath(requestId));
    window.dispatchEvent(new PopStateEvent('popstate'));
    onNavigate();
  };
  return (
    <div className="mt-1 flex items-center gap-2 text-xs">
      <button type="button" onClick={copy} className="inline-flex items-center gap-1 underline hover:no-underline" title={t('common.requestId.copy')} aria-label={t('common.requestId.copy')}>
        <Copy className="w-3 h-3" aria-hidden="true" />{copied ? t('common.requestId.copied') : t('common.requestId.copy')}
      </button>
      {isAdmin && (
        <button type="button" onClick={open} className="inline-flex items-center gap-1 underline hover:no-underline">
          <SearchCode className="w-3 h-3" aria-hidden="true" />{t('common.requestId.openCause')}
        </button>
      )}
    </div>
  );
}
