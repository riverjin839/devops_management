import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Loader2, PlugZap, Save } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint, useToast } from '@/components/common';
import { useRunLog, runLogged } from '@/hooks/useRunLog';
import { authApi } from '@/services/api';
import type { TokenSsoSettings } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { cn, formatApiError } from '@/lib/utils';

type TestResult = Awaited<ReturnType<typeof authApi.testTokenSsoSettings>>['data'];
type Draft = Omit<TokenSsoSettings, 'hasServiceKey' | 'callbackUrl'> & { serviceKey: string; clearServiceKey: boolean };

function toDraft(s: TokenSsoSettings): Draft {
  return {
    enabled: s.enabled,
    autoRedirect: s.autoRedirect,
    displayName: s.displayName,
    loginUrl: s.loginUrl,
    returnParam: s.returnParam,
    tokenCookie: s.tokenCookie,
    verifyUrl: s.verifyUrl,
    bodyFormat: s.bodyFormat,
    requestTemplate: s.requestTemplate,
    clientId: s.clientId,
    serviceKeyHeader: s.serviceKeyHeader,
    successPath: s.successPath,
    successValues: s.successValues,
    usernamePath: s.usernamePath,
    displayNamePath: s.displayNamePath,
    emailPath: s.emailPath,
    autoProvision: s.autoProvision,
    defaultRole: s.defaultRole,
    publicBaseUrl: s.publicBaseUrl,
    caBundle: s.caBundle,
    timeoutSeconds: s.timeoutSeconds,
    serviceKey: '',
    clearServiceKey: false,
  };
}

const inputCls = cn(fieldClass, 'w-full h-8 px-3 text-sm disabled:opacity-60');
const monoCls = `${inputCls} font-mono`;

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-1 mb-1">
        <label htmlFor={id} className="block text-xs font-medium">{label}</label>
        {hint && <InfoHint label={label} text={hint} />}
      </div>
      {children}
    </div>
  );
}

/** Settings ▸ 접근 제어 — 사내 토큰 SSO 로그인 (D-264).
 *  SSO 로그인 페이지 → 브라우저 토큰 쿠키 → 사내 IAM 검증 API 로 확인하는 사내 통합로그인용. 설정 원천은
 *  AppSetting `auth.token_sso`(admin 전용 API). service key 는 암호화 저장되고 화면에는 저장 여부만 보인다. */
export function TokenSsoSettingsPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;
  const { data, isLoading, error } = useQuery({
    queryKey: ['auth', 'token-sso-settings'],
    queryFn: async () => (await authApi.tokenSsoSettings()).data,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => { if (data) setDraft(toDraft(data)); }, [data]);

  const save = useMutation({
    mutationFn: ({ serviceKey, clearServiceKey, ...d }: Draft) => authApi.updateTokenSsoSettings({
      ...d,
      ...(serviceKey.trim() ? { serviceKey: serviceKey.trim() } : {}),
      ...(clearServiceKey ? { clearServiceKey: true } : {}),
    }),
    onSuccess: () => {
      toast.success('사내 토큰 SSO 설정 저장됨');
      void qc.invalidateQueries({ queryKey: ['auth', 'token-sso-settings'] });
      void qc.invalidateQueries({ queryKey: ['auth', 'token-sso-config'] });
    },
    onError: (e) => toast.error('저장 실패', formatApiError(e)),
  });

  const runLog = useRunLog();
  const [testing, setTesting] = useState(false);
  const [testToken, setTestToken] = useState('');
  const [result, setResult] = useState<TestResult | null>(null);

  const runTest = async () => {
    if (testing) return;
    setTesting(true);
    const r = await runLogged<TestResult>(runLog, {
      title: '사내 토큰 SSO 연결 확인',
      fn: async () => (await authApi.testTokenSsoSettings(testToken.trim())).data,
    });
    if (r.ok) {
      setResult(r.data);
      if (r.data.ok) toast.success('검증 API 확인 완료', `사번 ${r.data.username}`);
      else toast.error('검증 API 확인 실패', r.data.steps.find((s) => !s.ok)?.detail);
    } else if (!r.aborted) {
      toast.error('연결 확인 실패', formatApiError(r.error));
    }
    setTesting(false);
  };

  const copyCallback = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.callbackUrl);
      toast.success('복귀 주소 복사됨');
    } catch {
      toast.error('복사 실패', data.callbackUrl);
    }
  };

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const dirty = !!(data && draft) && JSON.stringify(toDraft(data)) !== JSON.stringify(draft);

  return (
    <MacCard
      title="사내 토큰 SSO 로그인"
      icon={KeyRound}
      titleExtra={<InfoHint label="사내 토큰 SSO" text="OIDC 가 아닌 사내 통합로그인용. SSO 로그인 페이지를 거친 뒤 브라우저에 남은 토큰 쿠키를 PEP 서버가 IAM 검증 API 로 확인한다. PEP 주소가 SSO 쿠키 도메인 아래여야 쿠키가 전달된다." />}
    >
      {isLoading || !draft ? (
        error ? (
          <p role="alert" className="text-sm text-status-critical">{formatApiError(error, '사내 토큰 SSO 설정을 불러오지 못했습니다.')}</p>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> 불러오는 중…
          </p>
        )
      ) : (
        <div className="space-y-4">
          <div className="space-y-1 text-xs text-muted-foreground">
            <p className="flex items-center gap-1">
              복귀 주소
              <InfoHint label="복귀 주소" text="SSO 인증 후 돌아올 PEP 주소. 복귀 파라미터로 SSO 에 넘기며, IAM 에 등록이 필요하면 이 값을 등록한다. 프록시 뒤라 주소가 다르게 보이면 공개 주소를 채운다." />
            </p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-secondary px-2 py-1 font-mono text-foreground">
                {data?.callbackUrl}
              </code>
              <button
                type="button"
                onClick={copyCallback}
                title="복귀 주소 복사"
                aria-label="복귀 주소 복사"
                className="h-7 inline-flex items-center rounded-xl border border-border px-2 hover:bg-secondary"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.enabled} onChange={(e) => set('enabled', e.target.checked)} />
              <span>SSO 버튼 표시</span>
              <InfoHint label="SSO 버튼 표시" text="로그인 URL·검증 URL·토큰 쿠키·사번 경로가 있어야 켤 수 있다" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.autoRedirect} onChange={(e) => set('autoRedirect', e.target.checked)} />
              <span>자동 진입</span>
              <InfoHint label="자동 진입" text="로그인 안 된 사용자를 로그인 폼 없이 바로 SSO 로그인 페이지로 보낸다. SSO 에 이미 로그인돼 있으면 그대로 통과한다. 비밀번호 로그인은 /login?local=1" />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field id={f('display')} label="버튼 표시 이름">
              <input id={f('display')} className={inputCls} value={draft.displayName}
                onChange={(e) => set('displayName', e.target.value)} placeholder="사내 SSO" />
            </Field>
            <Field id={f('login')} label="로그인 URL" hint="SSO 로그인 페이지 주소. DEV·PROD 는 설치마다 이 값만 다르게 넣는다. query 를 붙여도 된다">
              <input id={f('login')} className={monoCls} value={draft.loginUrl}
                onChange={(e) => set('loginUrl', e.target.value)} placeholder="https://sso.corp/sso/am/login.jsp" />
            </Field>
            <Field id={f('rparam')} label="복귀 파라미터" hint="로그인 URL 에 복귀 주소를 실을 query 이름. 비우면 붙이지 않는다(IAM 에 등록된 복귀 주소 사용)">
              <input id={f('rparam')} className={monoCls} value={draft.returnParam}
                onChange={(e) => set('returnParam', e.target.value)} placeholder="returnUrl" />
            </Field>
            <Field id={f('cookie')} label="토큰 쿠키" hint="SSO 인증 후 브라우저에 설정되는 토큰 쿠키 이름">
              <input id={f('cookie')} className={monoCls} value={draft.tokenCookie}
                onChange={(e) => set('tokenCookie', e.target.value)} placeholder="AMTOKEN" />
            </Field>
            <Field id={f('base')} label="공개 주소" hint="브라우저가 여는 PEP 주소(선택). 비우면 요청 기준">
              <input id={f('base')} className={monoCls} value={draft.publicBaseUrl}
                onChange={(e) => set('publicBaseUrl', e.target.value)} placeholder="https://pep.corp" />
            </Field>
          </div>

          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-1 text-xs font-medium">검증 API</legend>
            <Field id={f('verify')} label="검증 URL" hint="PEP 서버가 토큰을 POST 하는 IAM 주소">
              <input id={f('verify')} className={monoCls} value={draft.verifyUrl}
                onChange={(e) => set('verifyUrl', e.target.value)} placeholder="https://iam.corp/verifyToken.jsp" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field id={f('format')} label="요청 형식">
                <select id={f('format')} value={draft.bodyFormat}
                  onChange={(e) => set('bodyFormat', e.target.value === 'form' ? 'form' : 'json')}
                  className={cn(fieldClass, 'h-8 w-full px-2 text-sm')}>
                  <option value="json">JSON</option>
                  <option value="form">form</option>
                </select>
              </Field>
              <Field id={f('timeout')} label="타임아웃(초)">
                <input id={f('timeout')} type="number" min={1} max={60} className={inputCls} value={draft.timeoutSeconds}
                  onChange={(e) => set('timeoutSeconds', Number(e.target.value) || 10)} />
              </Field>
            </div>
            <Field id={f('client')} label="Client ID" hint="IAM 이 이 앱에 발급한 식별자. 템플릿의 {client_id} 자리에 들어간다">
              <input id={f('client')} className={monoCls} value={draft.clientId}
                onChange={(e) => set('clientId', e.target.value)} />
            </Field>
            <Field id={f('skey')} label="Service Key" hint="필요할 때만. 템플릿의 {service_key} 자리 또는 아래 헤더로 보낸다. 암호화 저장">
              <input id={f('skey')} type="password" autoComplete="new-password" className={monoCls}
                value={draft.serviceKey} disabled={draft.clearServiceKey}
                onChange={(e) => set('serviceKey', e.target.value)}
                placeholder={data?.hasServiceKey ? '저장됨 — 바꿀 때만 입력' : '없으면 비워 둠'} />
              {data?.hasServiceKey && (
                <label className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={draft.clearServiceKey}
                    onChange={(e) => set('clearServiceKey', e.target.checked)} />
                  저장된 key 삭제
                </label>
              )}
            </Field>
            <Field id={f('skeyh')} label="Service Key 헤더" hint="비우면 헤더로 보내지 않는다">
              <input id={f('skeyh')} className={monoCls} value={draft.serviceKeyHeader}
                onChange={(e) => set('serviceKeyHeader', e.target.value)} placeholder="X-Service-Key" />
            </Field>
            <Field id={f('ca')} label="CA 번들" hint="사내 CA 인증서 파일 경로(파드 안, 선택). 비우면 시스템 기본 신뢰 저장소">
              <input id={f('ca')} className={monoCls} value={draft.caBundle}
                onChange={(e) => set('caBundle', e.target.value)} placeholder="/etc/pep/corp-ca.pem" />
            </Field>
            <div className="sm:col-span-2">
              <Field id={f('tpl')} label="요청 본문" hint="JSON 객체. 문자열 값 안의 {token}·{client_ip}·{client_id}·{service_key}·{cookie:이름} 을 바꿔 보낸다">
                <textarea id={f('tpl')} rows={5} value={draft.requestTemplate}
                  onChange={(e) => set('requestTemplate', e.target.value)}
                  className={cn(inputCls, 'h-auto py-2 font-mono')} spellCheck={false} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="grid gap-3 sm:grid-cols-3">
            <legend className="mb-1 flex items-center gap-1 text-xs font-medium">
              응답 매핑
              <InfoHint label="응답 매핑" text="점 경로(data.employeeId). 연결 확인의 응답 미리보기를 보고 정한다" />
            </legend>
            <Field id={f('upath')} label="사번 경로" hint="이 값이 PEP username 이 된다. 같은 이름의 기존 PEP 계정(관리자 포함)으로 로그인된다">
              <input id={f('upath')} className={monoCls} value={draft.usernamePath}
                onChange={(e) => set('usernamePath', e.target.value)} placeholder="employeeId" />
            </Field>
            <Field id={f('npath')} label="이름 경로">
              <input id={f('npath')} className={monoCls} value={draft.displayNamePath}
                onChange={(e) => set('displayNamePath', e.target.value)} />
            </Field>
            <Field id={f('epath')} label="이메일 경로">
              <input id={f('epath')} className={monoCls} value={draft.emailPath}
                onChange={(e) => set('emailPath', e.target.value)} />
            </Field>
            <Field id={f('spath')} label="성공 판정 경로" hint="비우면 HTTP 200 + 사번 값이 있으면 성공">
              <input id={f('spath')} className={monoCls} value={draft.successPath}
                onChange={(e) => set('successPath', e.target.value)} placeholder="resultCode" />
            </Field>
            <Field id={f('svals')} label="성공 값" hint="쉼표로 여러 개. 비우면 값이 비거나 false·0 이 아니면 성공">
              <input id={f('svals')} className={monoCls} value={draft.successValues}
                onChange={(e) => set('successValues', e.target.value)} placeholder="S,SUCCESS" />
            </Field>
          </fieldset>

          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.autoProvision}
                onChange={(e) => set('autoProvision', e.target.checked)} />
              <span>계정 자동 생성</span>
              <InfoHint label="계정 자동 생성" text="끄면 PEP 에 같은 username(사번)이 이미 있어야 로그인된다. 자동 생성 계정은 비밀번호가 없어 SSO 로만 로그인한다" />
            </label>
            <div className="flex items-center gap-2">
              <label htmlFor={f('role')} className="text-xs font-medium">역할</label>
              <select id={f('role')} value={draft.defaultRole} disabled={!draft.autoProvision}
                onChange={(e) => set('defaultRole', e.target.value === 'operator' ? 'operator' : 'viewer')}
                className={cn(fieldClass, 'h-8 px-2 text-sm disabled:opacity-60')}>
                <option value="viewer">viewer</option>
                <option value="operator">operator</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <input
              type="password"
              autoComplete="off"
              aria-label="시험 토큰"
              title="비우면 이 브라우저의 토큰 쿠키로 확인한다"
              value={testToken}
              onChange={(e) => setTestToken(e.target.value)}
              placeholder="시험 토큰 (비우면 내 쿠키)"
              className={cn(fieldClass, 'h-8 w-56 px-3 text-sm font-mono')}
            />
            <button
              type="button"
              onClick={runTest}
              disabled={testing || dirty || !data?.verifyUrl}
              title={dirty ? '저장한 뒤 확인한다' : undefined}
              className="h-8 inline-flex items-center gap-1.5 px-3 text-sm rounded-xl border border-border hover:bg-secondary disabled:opacity-50 transition-colors"
            >
              {testing ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <PlugZap className="w-4 h-4" aria-hidden />}
              연결 확인
            </button>
            <button
              type="button"
              onClick={() => save.mutate(draft)}
              disabled={!dirty || save.isPending}
              className="h-8 inline-flex items-center gap-1.5 px-3 text-sm rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Save className="w-4 h-4" aria-hidden />}
              저장
            </button>
          </div>

          {result?.responsePreview && (
            <div className="space-y-1">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                응답 미리보기{result.username ? ` · 사번 ${result.username}` : ''}
                <InfoHint label="응답 미리보기" text="IAM 응답 원문(키 이름 그대로). 토큰처럼 보이는 값과 32자 넘는 문자열은 가렸다" />
              </p>
              <pre className="max-h-64 overflow-auto rounded-xl bg-secondary p-2 font-mono text-xs text-foreground">
                {result.responsePreview}
              </pre>
            </div>
          )}
        </div>
      )}
    </MacCard>
  );
}
