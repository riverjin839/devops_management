import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Lock, Mail, Unlock } from 'lucide-react';
import { authApi } from '@/services/api';
import type { AccountLockedDetail } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const DIGITS = 6;

function apiDetail(err: unknown): string | null {
  const d = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof d === 'string' ? d : null;
}

/**
 * 로그인 화면 — 잠긴 계정(POST /auth/login 423)의 잠금 해제. 등록 메일로 6자리 인증번호를 받아 입력하면
 * 잠금이 풀리고, 사용자는 평소처럼 비밀번호로 다시 로그인한다(이 화면은 로그인시키지 않는다).
 */
export function AccountUnlockPanel({ username, detail, onDone }: {
  username: string;
  detail: AccountLockedDetail;
  /** unlocked=true 면 해제 완료 — 로그인 폼으로 돌아가 안내 문구를 띄운다. */
  onDone: (unlocked: boolean) => void;
}) {
  const { t } = useTranslation();
  const [digits, setDigits] = useState<string[]>(() => Array(DIGITS).fill(''));
  const [sentTo, setSentTo] = useState<{ email: string; minutes: number } | null>(null);
  const [wait, setWait] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const send = async () => {
    if (sending || wait > 0) return;
    setSending(true);
    setError(null);
    try {
      const res = (await authApi.requestUnlockCode(username)).data;
      setSentTo({ email: res.emailMasked ?? detail.emailMasked ?? '', minutes: Math.round(res.expiresInSeconds / 60) });
      setWait(res.resendAfterSeconds);
      setDigits(Array(DIGITS).fill(''));
      setTimeout(() => refs.current[0]?.focus(), 0);
    } catch (err) {
      setError(apiDetail(err) ?? t('login.unlock.failed'));
    } finally {
      setSending(false);
    }
  };

  const code = digits.join('');
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying || code.length !== DIGITS) return;
    setVerifying(true);
    setError(null);
    try {
      await authApi.verifyUnlockCode(username, code);
      onDone(true);
    } catch (err) {
      setError(apiDetail(err) ?? t('login.unlock.failed'));
      setDigits(Array(DIGITS).fill(''));
      refs.current[0]?.focus();
    } finally {
      setVerifying(false);
    }
  };

  const setDigit = (i: number, raw: string) => {
    const v = raw.replace(/\D/g, '');
    if (v.length > 1) {
      // 붙여넣기 — 앞에서부터 채운다.
      const next = Array(DIGITS).fill('');
      v.slice(0, DIGITS).split('').forEach((c, k) => { next[k] = c; });
      setDigits(next);
      refs.current[Math.min(v.length, DIGITS) - 1]?.focus();
      return;
    }
    setDigits((d) => d.map((x, k) => (k === i ? v : x)));
    if (v && i < DIGITS - 1) refs.current[i + 1]?.focus();
  };

  return (
    <div className="space-y-4">
      <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground">
        <Lock className="w-4 h-4 mt-0.5 flex-shrink-0 text-status-critical" aria-hidden="true" />
        <div>
          <p className="font-semibold">{t('login.unlock.title')}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{detail.message}</p>
        </div>
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">
        {detail.canEmail && detail.emailMasked
          ? t('login.unlock.mailHint', { email: detail.emailMasked })
          : t('login.unlock.noMail')}
      </p>

      {detail.canEmail && (
        <button
          type="button"
          onClick={send}
          disabled={sending || wait > 0}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold bg-secondary text-foreground border border-border rounded-md hover:bg-secondary/80 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Mail className="w-4 h-4" aria-hidden="true" />}
          {wait > 0 ? t('login.unlock.resendWait', { seconds: wait }) : sentTo ? t('login.unlock.resend') : t('login.unlock.send')}
        </button>
      )}

      {sentTo && (
        <form onSubmit={verify} className="space-y-3">
          <p role="status" className="text-xs text-foreground">{t('login.unlock.sent', { email: sentTo.email, minutes: sentTo.minutes })}</p>
          <fieldset>
            <legend className="block text-sm font-medium mb-1">{t('login.unlock.codeLabel')}</legend>
            <div className="grid grid-cols-6 gap-1.5">
              {digits.map((d, i) => (
                <input
                  key={i}
                  ref={(el) => { refs.current[i] = el; }}
                  value={d}
                  onChange={(e) => setDigit(i, e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Backspace' && !d && i > 0) refs.current[i - 1]?.focus(); }}
                  inputMode="numeric"
                  autoComplete={i === 0 ? 'one-time-code' : 'off'}
                  maxLength={i === 0 ? DIGITS : 1}
                  aria-label={t('login.unlock.digitAria', { n: i + 1 })}
                  disabled={verifying}
                  className={cn(fieldClass, 'w-full h-8 text-center text-lg font-semibold tabular-nums')}
                />
              ))}
            </div>
          </fieldset>
          <button
            type="submit"
            disabled={verifying || code.length !== DIGITS}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {verifying ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Unlock className="w-4 h-4" aria-hidden="true" />}
            {verifying ? t('login.unlock.verifying') : t('login.unlock.verify')}
          </button>
        </form>
      )}

      {error && <p role="alert" className="text-sm text-status-critical">{error}</p>}

      <p className="text-center">
        <button
          type="button"
          onClick={() => onDone(false)}
          className="text-xs font-medium text-primary hover:underline rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
        >
          {t('login.unlock.back')}
        </button>
      </p>
    </div>
  );
}
