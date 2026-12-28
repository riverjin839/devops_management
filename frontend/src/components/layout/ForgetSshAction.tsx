import { KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/common';
import { useForgetSshSession, useSessionSshAccount } from '@/hooks/useSshLogin';
import { formatApiError } from '@/lib/utils';
import { FlyoutAction } from './NavFlyout';

/** 사용자 메뉴 — 이 세션에 보관된 SSH 계정 지우기. 보관된 것이 없으면 보이지 않는다. */
export function ForgetSshAction({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const account = useSessionSshAccount();
  const forget = useForgetSshSession();
  if (!account) return null;
  return (
    <FlyoutAction
      label={t('shell.user.forgetSsh', { account })}
      title={t('shell.user.forgetSshHint')}
      Icon={KeyRound}
      disabled={forget.isPending}
      onSelect={() => forget.mutate(undefined, {
        onSuccess: () => { toast.success(t('shell.user.forgetSshDone')); onDone(); },
        onError: (e) => toast.error(t('shell.user.forgetSshFailed'), formatApiError(e)),
      })}
    />
  );
}
