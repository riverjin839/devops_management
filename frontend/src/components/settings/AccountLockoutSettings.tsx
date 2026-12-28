import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Save } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint, useToast } from '@/components/common';
import { authApi } from '@/services/api';
import { formatApiError, cn } from '@/lib/utils';
import type { LockoutSettings } from '@/types';
import { fieldClass } from '@/components/ui/input';

type Draft = Omit<LockoutSettings, 'bounds' | 'mailReady'>;
type NumKey = 'maxFailures' | 'codeTtlMinutes' | 'resendSeconds' | 'codeMaxAttempts';

const NUM_FIELDS: { key: NumKey; label: string; unit: string }[] = [
  { key: 'maxFailures', label: '잠금까지 연속 실패', unit: '회' },
  { key: 'codeTtlMinutes', label: '인증번호 유효 시간', unit: '분' },
  { key: 'resendSeconds', label: '인증번호 재발송 간격', unit: '초' },
  { key: 'codeMaxAttempts', label: '인증번호 입력 허용', unit: '회' },
];

const HINT = [
  '로컬 비밀번호 계정이 연속으로 틀리면 잠기고, 풀어 줄 때까지 유지됩니다(LDAP·SSO 전용 계정 제외).',
  '잠긴 사용자는 로그인 화면에서 등록 메일로 6자리 인증번호를 받아 직접 풀거나, 관리자가 시스템 담당자 표의 잠금 아이콘으로 풉니다.',
  '등록 IP 예외: 요청 IP 가 담당자 표에 등록된 그 사람의 IP 와 같으면 실패를 세지 않고, 이미 잠긴 계정도 비밀번호 확인을 받습니다.',
  '인증번호 메일은 개인 알림 발송 설정의 메일 채널(없으면 켜진 메일 채널·환경변수 SMTP)로 보냅니다.',
].join('\n');

/** Settings → 접근 제어 — 계정 잠금 정책(AppSetting `auth.lockout`). 판정은 backend `services/account_lockout.py`. */
export function AccountLockoutSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const fid = useId();
  const { data, isLoading, error } = useQuery({
    queryKey: ['auth', 'lockout-settings'],
    queryFn: async () => (await authApi.lockoutSettings()).data,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    if (data) {
      const { bounds: _b, mailReady: _m, ...rest } = data;
      void _b; void _m;
      setDraft(rest);
    }
  }, [data]);

  const save = useMutation({
    mutationFn: async (d: Draft) => (await authApi.updateLockoutSettings(d)).data,
    onSuccess: (res) => {
      qc.setQueryData(['auth', 'lockout-settings'], res);
      toast.success('계정 잠금 정책 저장됨');
    },
    onError: (e) => toast.error('저장 실패', formatApiError(e)),
  });

  const dirty = !!(data && draft) && (Object.keys(draft) as (keyof Draft)[]).some((k) => draft[k] !== data[k]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  return (
    <MacCard
      title="계정 잠금 정책"
      icon={Lock}
      titleExtra={<InfoHint text={HINT} label="계정 잠금 정책" side="bottom" />}
      actions={
        <button
          type="button"
          onClick={() => draft && save.mutate(draft)}
          disabled={!dirty || save.isPending}
          className="inline-flex h-8 items-center gap-1.5 px-3 text-sm rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
          aria-busy={save.isPending}
        >
          <BusyLabel busy={save.isPending}><Save className="w-4 h-4" aria-hidden />
          저장</BusyLabel>
        </button>
      }
    >
      {error ? (
        <p role="alert" className="text-sm text-status-critical">{formatApiError(error, '정책을 불러오지 못했습니다.')}</p>
      ) : isLoading || !draft || !data ? (
        <p className="text-sm text-muted-foreground">불러오는 중…</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={draft.enabled} onChange={(e) => set('enabled', e.target.checked)} />
              계정 잠금 사용
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={draft.sameIpExempt} onChange={(e) => set('sameIpExempt', e.target.checked)}
                disabled={!draft.enabled} />
              등록 IP 에서 온 요청은 잠그지 않음
            </label>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {NUM_FIELDS.map(({ key, label, unit }) => {
              const [lo, hi] = data.bounds[key] ?? [1, 999];
              return (
                <div key={key}>
                  <label htmlFor={`${fid}-${key}`} className="block text-sm text-muted-foreground mb-1">{label}</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id={`${fid}-${key}`}
                      type="number"
                      min={lo}
                      max={hi}
                      value={draft[key]}
                      disabled={!draft.enabled}
                      onChange={(e) => set(key, Math.max(lo, Math.min(hi, Number(e.target.value) || lo)))}
                      className={cn(fieldClass, 'w-20 h-8 px-2 text-sm tabular-nums disabled:opacity-60')}
                    />
                    <span className="text-sm text-muted-foreground">{unit}</span>
                  </div>
                </div>
              );
            })}
          </div>
          {!data.mailReady && (
            <p role="status" className="text-sm text-status-warning">
              인증번호를 보낼 메일 채널이 없습니다 — 잠긴 계정은 관리자만 풀 수 있습니다. 알림 설정에서 메일 채널을 등록하세요.
            </p>
          )}
        </div>
      )}
    </MacCard>
  );
}
