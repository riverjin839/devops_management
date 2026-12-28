import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/services/api';
import { SESSION_SSH_PASSWORD, typedOverSession } from '@/lib/sshSession';
import { hasRole, useAuthStore } from '@/stores/authStore';

const KEY = ['auth', 'ssh-session'] as const;

/** 이 로그인 세션에 보관된 SSH 계정 이름(없으면 null). */
export function useSessionSshAccount(): string | null {
  const user = useAuthStore((s) => s.user);
  const { data } = useQuery({
    queryKey: [...KEY, user?.id],
    queryFn: async () => (await authApi.openSshSession()).data.username,
    enabled: hasRole(user, 'admin', 'operator'),
    // 다른 화면에서 방금 접속에 성공해 보관됐을 수 있다 — 화면을 열 때마다 다시 본다.
    refetchOnMount: 'always',
    gcTime: 0,
    retry: false,
  });
  return data ?? null;
}

export function useForgetSshSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => authApi.forgetSshSession(),
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/**
 * SSH 사용자·비밀번호 입력 상태. 세션에 보관된 계정이 있으면 자동으로 채운다 — 비밀번호 칸에는 표식이 들어가고
 * 그대로 요청에 실으면 서버가 보관된 비밀번호를 쓴다. 사용자명을 다른 계정으로 바꾸면 비밀번호 칸은 빈다.
 *
 * @param username 처음 사용자명(잡 기본값 등). 없으면 보관된 계정 → root.
 * @param enabled false 면 자동으로 채우지 않는다(저장된 자격증명을 먼저 써야 하는 화면).
 * @param open 닫혀 있어도 마운트돼 있는 모달의 열림 여부 — 열 때마다 보관된 계정을 다시 조회한다.
 */
export function useSshLogin({ username: initial, enabled = true, open = false }: {
  username?: string; enabled?: boolean; open?: boolean;
} = {}) {
  const qc = useQueryClient();
  const session = useSessionSshAccount();
  const account = enabled ? session : null;
  const [typedUser, setUsername] = useState<string | null>(initial ?? null);
  const [typedPassword, setTypedPassword] = useState<string | null>(null);

  useEffect(() => {
    if (open) void qc.invalidateQueries({ queryKey: KEY });
  }, [open, qc]);

  const username = typedUser ?? account ?? 'root';
  const autofilled = typedPassword === null && !!account && username.trim() === account;
  const setPassword = (v: string) => setTypedPassword(autofilled ? typedOverSession(v) : v);
  /** 입력한 비밀번호를 비우고 자동 입력으로 되돌린다 — 방금 보관됐을 수 있으니 다시 조회한다. */
  const resetPassword = useCallback(() => {
    setTypedPassword(null);
    void qc.invalidateQueries({ queryKey: KEY });
  }, [qc]);

  return {
    /** 보관된 계정 이름 — 자동 입력을 쓸 수 있으면 있다. */
    account,
    username,
    setUsername,
    password: typedPassword ?? (autofilled ? SESSION_SSH_PASSWORD : ''),
    setPassword,
    resetPassword,
  };
}
