import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Network, Save } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint, useToast } from '@/components/common';
import { SHEET_TH as TH, SHEET_TD as TD } from '@/components/ui/sheet';
import { authApi } from '@/services/api';
import { formatApiError, cn } from '@/lib/utils';

const HINT = [
  '로그인·가입 신청 횟수 제한, 계정 잠금의 등록 IP 예외, 감사 로그 IP 가 모두 이 판정을 씁니다.',
  'X-Forwarded-For 를 오른쪽 끝에서부터 읽습니다. 앞단 프록시는 자기가 본 접속 IP 를 맨 뒤에 붙이므로, 신뢰하는 프록시가 N 단계면 오른쪽에서 N 번째 값이 실제 클라이언트입니다.',
  '실제보다 크게 잡으면 요청자가 헤더로 넣은 값이 다시 채택되고, 작게 잡으면 모든 사용자가 앞단 프록시 IP 하나로 묶입니다.',
  '표의 「판정 IP」가 지금 이 화면을 연 내 PC 의 IP 가 되는 단계를 고르세요.',
].join('\n');

const HOP_TITLE: Record<number, string> = {
  0: '헤더를 무시하고 TCP 접속 IP 만 씁니다 — 백엔드를 프록시 없이 직접 노출할 때',
  1: 'Ingress → backend, 또는 frontend nginx → backend (기본)',
  2: '앞에 L4/L7 로드밸런서가 하나 더 있을 때',
};

/** Settings → 접근 제어 — 클라이언트 IP 판정(AppSetting `auth.client_ip`). 판정은 backend `services/client_ip.py`. */
export function ClientIpSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error } = useQuery({
    queryKey: ['auth', 'client-ip-settings'],
    queryFn: async () => (await authApi.clientIpSettings()).data,
  });
  const [hops, setHops] = useState<number | null>(null);
  useEffect(() => { if (data) setHops(data.trustedProxyHops); }, [data]);

  const save = useMutation({
    mutationFn: async (n: number) => (await authApi.updateClientIpSettings(n)).data,
    onSuccess: (res) => {
      qc.setQueryData(['auth', 'client-ip-settings'], res);
      toast.success('클라이언트 IP 판정 저장됨');
    },
    onError: (e) => toast.error('저장 실패', formatApiError(e)),
  });

  const dirty = !!data && hops !== null && hops !== data.trustedProxyHops;
  const chainLen = data?.forwardedFor.length ?? 0;

  return (
    <MacCard
      title="클라이언트 IP"
      icon={Network}
      titleExtra={<InfoHint text={HINT} label="클라이언트 IP" side="bottom" />}
      actions={
        <button
          type="button"
          onClick={() => hops !== null && save.mutate(hops)}
          disabled={!dirty || save.isPending}
          className="inline-flex h-8 items-center gap-1.5 px-3 text-sm rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
        >
          <Save className="w-4 h-4" aria-hidden />
          저장
        </button>
      }
    >
      {error ? (
        <p role="alert" className="text-sm text-status-critical">{formatApiError(error, '설정을 불러오지 못했습니다.')}</p>
      ) : isLoading || !data || hops === null ? (
        <p className="text-sm text-muted-foreground">불러오는 중…</p>
      ) : (
        <div className="space-y-3">
          <dl className="detail-section">
            <dt title="백엔드에 직접 연결한 쪽의 IP — 보통 바로 앞 프록시">접속 IP</dt>
            <dd className="font-mono">{data.peerIp}</dd>
            <dt title="프록시가 덧붙인 X-Forwarded-For, 왼쪽부터. 맨 왼쪽은 요청자가 보낸 값일 수 있다">X-Forwarded-For</dt>
            <dd className="font-mono break-all">{chainLen ? data.forwardedFor.join(' → ') : '없음'}</dd>
          </dl>

          <div className="overflow-x-auto">
            <table className="w-full" aria-label="신뢰 프록시 단계별 판정">
              <thead>
                <tr>
                  <th className={cn(TH, 'w-10')}><span className="sr-only">선택</span></th>
                  <th className={cn(TH, 'text-right w-24')} title="신뢰하는 프록시 단계 수">신뢰 프록시</th>
                  <th className={TH} title="이 단계 수로 판정했을 때 지금 이 요청의 클라이언트 IP">판정 IP</th>
                </tr>
              </thead>
              <tbody>
                {data.candidates.map((c) => {
                  const selected = c.hops === hops;
                  return (
                    <tr
                      key={c.hops}
                      onClick={() => setHops(c.hops)}
                      title={HOP_TITLE[c.hops]}
                      className={cn('cursor-pointer', selected && 'font-semibold')}
                    >
                      <td className={TD}>
                        <input
                          type="radio"
                          name="client-ip-hops"
                          checked={selected}
                          onChange={() => setHops(c.hops)}
                          aria-label={`신뢰 프록시 ${c.hops}단계`}
                        />
                      </td>
                      <td className={cn(TD, 'text-right tabular-nums')}>{c.hops}</td>
                      <td className={cn(TD, 'font-mono')}>{c.ip}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {hops === 0 && chainLen > 0 && (
            <p role="status" className="text-sm text-status-warning">
              프록시 뒤인데 0단계면 모든 사용자가 접속 IP {data.peerIp} 하나로 묶입니다.
            </p>
          )}
          {hops > 0 && chainLen > 0 && hops > chainLen && (
            <p role="status" className="text-sm text-status-warning">
              헤더 값({chainLen}개)보다 단계가 많습니다 — 실제 프록시 수보다 크면 요청자가 넣은 값이 채택됩니다.
            </p>
          )}
        </div>
      )}
    </MacCard>
  );
}
