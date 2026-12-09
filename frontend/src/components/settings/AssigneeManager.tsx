import { useId, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  UserCheck, UserPlus, Check, X as XIcon, Trash2, Download, ClipboardCopy,
  KeyRound, Loader2, Pencil, Lock,
} from 'lucide-react';
import { useAssignees, useUpdateAssignees } from '@/hooks/useAssignees';
import { MacCard } from '@/components/ui/MacCard';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  useToast, ConfirmDialog, useModalA11y, EmptyState, ErrorState, LoadingState, InfoHint, RunLogPanel,
} from '@/components/common';
import { useRunLog, runLogged } from '@/hooks/useRunLog';
import { useLogPref } from '@/hooks/useLogPref';
import { authApi, type UserRoleApi } from '@/services/api';
import { useAuthStore } from '@/stores/authStore';
import { formatApiError, cn } from '@/lib/utils';
import { Assignee } from '@/types';
import { fieldClass } from '@/components/ui/input';

const ASSIGNEE_COLUMNS: { key: keyof Assignee; label: string }[] = [
  { key: 'employeeId', label: '사번' },
  { key: 'name', label: '이름' },
  { key: 'email', label: '이메일' },
  { key: 'ip', label: 'IP 주소' },
  { key: 'seatLocation', label: '좌석 위치' },
  { key: 'duty', label: '담당 업무' },
];

const ACCOUNT_ROLES: { value: UserRoleApi; label: string; short: string; desc: string }[] = [
  { value: 'viewer', label: '조회(viewer)', short: '조회', desc: '조회 전용' },
  { value: 'operator', label: '운영(operator)', short: '운영', desc: '쓰기·실행' },
  { value: 'admin', label: '관리자(admin)', short: '관리자', desc: '전체 권한·계정 관리' },
];

const roleLabel = (role: UserRoleApi | undefined) =>
  ACCOUNT_ROLES.find((r) => r.value === role)?.label ?? role ?? '—';

// 역할 변경 확인창의 영향 문구 — 승격·강등이 즉시 효력을 가지므로 무엇이 바뀌는지 적는다(D-161).
function roleChangeImpact(from: UserRoleApi | undefined, to: UserRoleApi): string {
  if (to === 'admin') return '계정 관리 권한(계정 추가·삭제·역할 변경·비밀번호 재설정)과 전체 설정 권한이 포함됩니다.';
  if (from === 'admin') return '관리자 권한(계정 관리·전체 설정)이 즉시 회수됩니다.';
  if (to === 'viewer') return '쓰기·실행 권한이 즉시 회수되고 조회만 가능해집니다.';
  return '쓰기·실행 권한이 부여됩니다.';
}

// PUT /ui-settings/assignees 응답의 계정 발급·해제 건수를 토스트 문구로(D-156).
function accountSummary(accounts?: { created?: string[]; revoked?: string[] }): string | undefined {
  const created = accounts?.created?.length ?? 0;
  const revoked = accounts?.revoked?.length ?? 0;
  const parts: string[] = [];
  if (created) parts.push(`로그인 계정 발급 ${created}건`);
  if (revoked) parts.push(`로그인 해제 ${revoked}건`);
  return parts.length ? parts.join(' · ') : undefined;
}

// CSV 필드 이스케이프 — 콤마/따옴표/개행이 있으면 큰따옴표로 감싸고 내부 따옴표는 두 배로.
function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function assigneesToCsv(assignees: Assignee[]): string {
  const header = ASSIGNEE_COLUMNS.map((c) => csvEscape(c.label)).join(',');
  const rows = assignees.map((a) => ASSIGNEE_COLUMNS.map((c) => csvEscape((a[c.key] as string) || '')).join(','));
  return [header, ...rows].join('\n');
}

function assigneesToMarkdown(assignees: Assignee[]): string {
  const header = `| ${ASSIGNEE_COLUMNS.map((c) => c.label).join(' | ')} |`;
  const divider = `| ${ASSIGNEE_COLUMNS.map(() => '---').join(' | ')} |`;
  const rows = assignees.map((a) => `| ${ASSIGNEE_COLUMNS.map((c) => (a[c.key] as string) || '').join(' | ')} |`);
  return [header, divider, ...rows].join('\n');
}


const CARD_HINT = [
  '작업·이슈 등록 시 담당자 자동완성 · 행 클릭(또는 수정 버튼)으로 수정 · 로그인 계정 겸용',
  '사번으로 등록하면 로그인 계정이 생깁니다(아이디·초기 비밀번호 = 사번). 역할은 추가할 때 고르고 표에서 언제든 바꿀 수 있습니다.',
  '사번을 지우면 확인 후 로그인 계정이 해제됩니다.',
  '비밀번호를 연속으로 틀리면 계정이 잠깁니다(등록 IP 에서 온 요청은 제외). 잠금 아이콘으로 풉니다.',
].join('\n');

const fmtLockTime = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

/** 잠금 아이콘 툴팁 문구 — 표에 상태 배지를 따로 두지 않고 아이콘 hover 로만 보인다. */
function lockTip(a: Assignee, maxFailures?: number): string {
  const n = a.failedLoginCount ?? 0;
  if (a.lockedAt) {
    return `잠김 — ${fmtLockTime(a.lockedAt)} · ${a.lockedIp || '알 수 없는 IP'} 에서 ${n}회 실패 (눌러서 잠금 해제)`;
  }
  if (n > 0) return `정상 — 연속 실패 ${n}${maxFailures ? `/${maxFailures}` : ''}회 (잠겨 있지 않음)`;
  return '정상 — 잠겨 있지 않음';
}

type AddForm = Assignee & { role: UserRoleApi };
const EMPTY_ADD: AddForm = { name: '', role: 'operator' };

// 계정 추가 — 예전 "담당자 추가"(명부 행) + "관리자 계정 추가"(로그인 전용) 두 버튼을 하나로 합쳤다.
// 사번을 넣으면 로그인 계정(아이디·초기 비밀번호 = 사번)이 함께 생기고, 역할은 여기서 고르거나 표에서 바꾼다.
function AddAccountModal({ open, busy, onClose, onSubmit }: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (form: AddForm) => void;
}) {
  const [form, setForm] = useState<AddForm>(EMPTY_ADD);
  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;
  const close = () => { setForm(EMPTY_ADD); onClose(); };
  const dialogRef = useModalA11y(open, close);
  if (!open) return null;

  const hasEmp = !!form.employeeId?.trim();
  const set = (k: keyof AddForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((s) => ({ ...s, [k]: e.target.value }));
  const field = (k: keyof Assignee, label: string, placeholder: string, extra?: { required?: boolean; type?: string; hint?: string }) => (
    <div>
      <div className="flex items-center gap-1 mb-1">
        <label htmlFor={f(k)} className="block text-sm">{label}{extra?.required ? ' *' : ''}</label>
        {extra?.hint && <InfoHint label={label} text={extra.hint} />}
      </div>
      <input id={f(k)} type={extra?.type ?? 'text'} autoComplete="off" value={(form[k] as string) ?? ''} onChange={set(k)}
        placeholder={placeholder} required={extra?.required}
        className={cn(fieldClass, 'w-full h-8 px-3 text-sm')} />
    </div>
  );
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || busy) return;
    onSubmit(form);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={f('title')}
        className="w-full max-w-md bg-card border border-border rounded-md p-5 shadow-card">
      <form onSubmit={submit}>
        <h3 id={f('title')} className="text-base font-semibold mb-4">계정 추가</h3>
        <div className="grid grid-cols-2 gap-3">
          {field('employeeId', '사번 (로그인 아이디)', 'EMP0190')}
          {field('name', '이름', '홍길동', { required: true })}
          {field('email', '이메일', 'user@company.co.kr', { type: 'email', hint: '계정 잠금 해제 인증번호를 받는 주소' })}
          {field('ip', 'IP 주소', '10.1.4.50')}
          {field('seatLocation', '좌석 위치', '3층 A-12')}
          {field('duty', '담당 업무', 'K8s 운영, CI/CD')}
          <div className="col-span-2">
            <div className="flex items-center gap-1 mb-1">
              <label htmlFor={f('role')} className="block text-sm">역할</label>
              <InfoHint
                label="역할"
                text={hasEmp ? '아이디·초기 비밀번호는 사번이다. 첫 로그인 때 비밀번호 변경을 요구한다.' : '사번이 없으면 로그인 계정 없이 명부에만 올라간다.'}
              />
            </div>
            <select id={f('role')} value={form.role} onChange={set('role')} disabled={!hasEmp}
              title={hasEmp ? undefined : '사번이 없으면 로그인 계정 없이 명부에만 올라갑니다'}
              className={cn(fieldClass, 'w-full h-8 px-3 text-sm disabled:opacity-50')}>
              {ACCOUNT_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label} — {r.desc}</option>)}
            </select>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button type="button" onClick={close} disabled={busy}
            className="inline-flex items-center h-8 px-3 text-sm bg-secondary border border-border rounded-xl hover:bg-muted">취소</button>
          <button type="submit" disabled={busy || !form.name.trim()}
            className="px-3 text-sm bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 disabled:opacity-50 flex h-8 items-center gap-1">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
            추가
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}

function ResetPasswordModal({ target, onClose }: { target: Assignee | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useModalA11y(!!target, onClose);
  const titleId = useId();
  const inputId = useId();

  if (!target) return null;

  const submit = async () => {
    if (submitting || !target.id) return;
    if (newPassword.length < 4) { setError('4자 이상 입력하세요.'); return; }
    setSubmitting(true);
    try {
      await authApi.resetPassword(target.id, newPassword);
      toast.success(`${target.username} 비밀번호가 재설정됨`);
      qc.invalidateQueries({ queryKey: ['assignees'] });
      setNewPassword('');
      onClose();
    } catch (err) {
      setError(formatApiError(err) ?? '비밀번호 재설정에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-sm bg-card border border-border rounded-md p-5 shadow-card">
        <h3 id={titleId} className="text-base font-semibold mb-2">{target.username} 비밀번호 재설정</h3>
        <div className="flex items-center gap-1 mb-3">
          <label htmlFor={inputId} className="block text-sm text-muted-foreground">새 비밀번호</label>
          <InfoHint label="새 비밀번호" text="4자 이상 — 변경 즉시 적용된다" />
        </div>
        <input id={inputId} type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
          minLength={4} className={cn(fieldClass, 'w-full h-8 px-3 text-sm')} />
        {error && <p role="alert" className="text-sm text-status-critical mt-2">{error}</p>}
        <div className="flex justify-end gap-2 mt-4">
          <button type="button" onClick={onClose} disabled={submitting}
            className="inline-flex items-center h-8 px-3 text-sm bg-secondary border border-border rounded-xl hover:bg-muted">취소</button>
          <button type="button" onClick={submit} disabled={submitting || newPassword.length < 4}
            className="px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1">
            {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
            재설정
          </button>
        </div>
      </div>
    </div>
  );
}


// 담당자 명부 겸 로그인 계정 관리 — Settings ▸ 시스템 담당자 탭 (admin 전용).
// users 테이블 자체가 명부라 이 표 하나가 명부·로그인 계정 두 화면 몫을 다 한다.
// 한 화면에 들어오게: 고정 비율 열(가로 스크롤 없음) · 말줄임 + 전체 값 title · 좌석은 이름 아래 보조 줄 ·
// 사번과 로그인 아이디는 한 열 · 설명 문구는 제목 옆 정보 아이콘 hover 로.
export function AssigneeManager() {
  const { data: assignees = [], isLoading, isError, error, refetch } = useAssignees();
  const updateAssignees = useUpdateAssignees();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useAuthStore((s) => s.user);
  const { data: lockPolicy } = useQuery({
    queryKey: ['auth', 'lockout-settings'],
    queryFn: async () => (await authApi.lockoutSettings()).data,
    staleTime: 60_000,
    retry: false,
  });
  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('settings-assignee');

  const showAssigneeError = (err: unknown) => {
    const resp = (err as { response?: { data?: { detail?: unknown } } })?.response;
    const detail = resp?.data?.detail;
    const msg =
      typeof detail === 'string'
        ? detail
        : (detail as { message?: string })?.message ?? '담당자 저장 중 오류가 발생했습니다.';
    toast.error('담당자 저장 실패', msg);
  };

  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<Assignee>({ name: '' });
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [resetTarget, setResetTarget] = useState<Assignee | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Assignee | null>(null);
  const [unlockTarget, setUnlockTarget] = useState<Assignee | null>(null);
  const [unlockAlsoReset, setUnlockAlsoReset] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [roleUpdatingId, setRoleUpdatingId] = useState<string | null>(null);
  // 역할 변경은 select 값을 바로 반영하지 않고 확인창을 거친다 — 취소하면 select 는 서버 값 그대로(D-161).
  const [roleConfirm, setRoleConfirm] = useState<{ target: Assignee; role: UserRoleApi } | null>(null);
  // 사번이 있던 행의 사번을 비우는 저장은 로그인 해제라 확인을 받는다(D-156).
  const [revokeConfirmIdx, setRevokeConfirmIdx] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  // 조회가 끝나기 전·실패 시에는 명부 저장(전체 목록 PUT)을 막는다 — 빈 목록 기준 저장 방지.
  const rosterReady = !isLoading && !isError;

  const saveAssignee = (idx: number) => {
    const updated = assignees.map((a, i) => (i === idx ? { ...a, ...editForm, name: editForm.name.trim() } : a));
    updateAssignees.mutate(updated, {
      onSuccess: (res) => {
        setEditingIdx(null);
        setRevokeConfirmIdx(null);
        toast.success('담당자 저장됨', accountSummary(res.data.accounts));
      },
      onError: (err) => { setRevokeConfirmIdx(null); showAssigneeError(err); },
    });
  };

  const handleSaveAssignee = (idx: number) => {
    if (!editForm.name.trim() || !rosterReady || updateAssignees.isPending) return;
    const original = assignees[idx];
    const clearsEmployeeId = !!original?.employeeId?.trim() && !editForm.employeeId?.trim();
    if (clearsEmployeeId) {
      if (original?.id && original.id === me?.id) {
        toast.error('담당자 저장 실패', '본인 계정의 사번은 비울 수 없습니다 — 로그인이 해제됩니다.');
        return;
      }
      setRevokeConfirmIdx(idx);
      return;
    }
    saveAssignee(idx);
  };

  // 계정 추가 — 명부 PUT(사번이 있으면 운영 권한 계정이 자동 발급) → 다른 역할을 골랐으면 역할 변경.
  const handleAddAccount = async (form: Assignee & { role: UserRoleApi }) => {
    if (!rosterReady || adding) return;
    const name = form.name.trim();
    const emp = form.employeeId?.trim() ?? '';
    if (assignees.some((a) => (a.name || '').trim().toLowerCase() === name.toLowerCase())) {
      toast.error('중복된 담당자', `"${name}" 이름이 이미 있습니다. 담당자 이름과 사번은 고유해야 합니다.`);
      return;
    }
    const { role, ...row } = form;
    setAdding(true);
    try {
      const res = await updateAssignees.mutateAsync([
        ...assignees,
        { ...row, name, employeeId: emp || undefined },
      ]);
      let roleNote = '';
      if (emp && role !== 'operator') {
        const created = res.data.data.find((a) => a.employeeId === emp);
        if (created?.id) {
          await authApi.updateUserRole(created.id, role);
          roleNote = ` · 역할 ${roleLabel(role)}`;
          void qc.invalidateQueries({ queryKey: ['assignees'] });
        }
      }
      toast.success('계정 추가됨', `${accountSummary(res.data.accounts) ?? '명부에 추가'}${roleNote}`);
      setAddOpen(false);
    } catch (err) {
      showAssigneeError(err);
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget?.id || deleting) return;
    setDeleting(true);
    try {
      await authApi.deleteUser(deleteTarget.id);
      toast.success(`${deleteTarget.name} 삭제됨`);
      qc.invalidateQueries({ queryKey: ['assignees'] });
      if (editingIdx !== null && assignees[editingIdx]?.id === deleteTarget.id) setEditingIdx(null);
    } catch (err) {
      toast.error('삭제 실패', formatApiError(err) ?? undefined);
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleUnlockConfirmed = async () => {
    const target = unlockTarget;
    if (!target?.id || unlocking) return;
    setUnlocking(true);
    const r = await runLogged(runLog, {
      title: '잠금 해제',
      first: `${target.name} (${target.username ?? '—'}) — POST /auth/users/${target.id}/unlock`,
      fn: async () => (await authApi.unlockUser(target.id as string)).data,
      summarize: () => [
        ['info', `잠금 해제 완료 — 잠긴 시각 ${fmtLockTime(target.lockedAt) || '—'} · 요청 IP ${target.lockedIp || '—'}`],
        ['info', `연속 실패 ${target.failedLoginCount ?? 0}회 → 0 · 발급된 인증번호 무효`],
      ],
    });
    setUnlocking(false);
    if (r.ok) {
      toast.success(`${target.name} 잠금 해제됨`);
      void qc.invalidateQueries({ queryKey: ['assignees'] });
      setUnlockTarget(null);
      if (unlockAlsoReset) setResetTarget(target);
    } else if (!r.aborted) {
      toast.error('잠금 해제 실패', formatApiError(r.error) ?? undefined);
    }
  };

  const handleRoleChangeConfirmed = async () => {
    if (!roleConfirm?.target.id || roleUpdatingId) return;
    const { target, role } = roleConfirm;
    setRoleUpdatingId(target.id ?? null);
    try {
      await authApi.updateUserRole(target.id as string, role);
      toast.success('역할이 변경됨', `${target.name}: ${roleLabel(target.accountRole)} → ${roleLabel(role)}`);
      qc.invalidateQueries({ queryKey: ['assignees'] });
    } catch (err) {
      toast.error('역할 변경 실패', formatApiError(err) ?? undefined);
    } finally {
      setRoleUpdatingId(null);
      setRoleConfirm(null);
    }
  };

  const startEdit = (idx: number) => {
    setEditingIdx(idx);
    setEditForm({ ...assignees[idx] });
  };

  const handleExportCsv = () => {
    if (assignees.length === 0) return;
    const blob = new Blob(['﻿' + assigneesToCsv(assignees)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `assignees-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyMarkdown = async () => {
    if (assignees.length === 0) return;
    try {
      await navigator.clipboard.writeText(assigneesToMarkdown(assignees));
      toast.success('마크다운 표 복사됨', '클립보드에 복사했습니다.');
    } catch {
      toast.error('복사 실패', '클립보드 접근 권한을 확인하세요.');
    }
  };

  const sortedAssignees = useMemo(() => assignees, [assignees]);
  const headBtn = 'px-3 py-1.5 text-sm font-medium bg-secondary hover:bg-muted border border-border rounded-xl transition-colors flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed';
  const iconBtn = 'p-1.5 rounded-xl hover:bg-secondary text-muted-foreground transition-colors';

  return (
    <MacCard
      bodyPadding="p-0"
      title="담당자 관리"
      icon={UserCheck}
      titleExtra={<InfoHint text={CARD_HINT} label="담당자 관리" side="bottom" />}
      actions={
        <>
          <button onClick={handleCopyMarkdown} disabled={assignees.length === 0} title="마크다운 표로 클립보드에 복사" className={headBtn}>
            <ClipboardCopy className="w-4 h-4" />
            .md 복사
          </button>
          <button onClick={handleExportCsv} disabled={assignees.length === 0} title="CSV 파일로 내보내기" className={headBtn}>
            <Download className="w-4 h-4" />
            CSV
          </button>
          <button
            onClick={() => { setAddOpen(true); setEditingIdx(null); }}
            disabled={!rosterReady}
            title={rosterReady ? '담당자·로그인 계정 추가 — 역할은 추가 창이나 표에서 고릅니다' : '담당자 목록을 불러온 뒤에 추가할 수 있습니다'}
            className="px-3 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors flex h-8 items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <UserPlus className="w-4 h-4" />
            계정 추가
          </button>
        </>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full table-fixed text-sm min-w-[760px]">
          <colgroup>
            <col className="w-[12%]" />
            <col className="w-[17%]" />
            <col className="w-[21%]" />
            <col className="w-[12%]" />
            <col className="w-[14%]" />
            <col className="w-[11%]" />
            <col className="w-[13%]" />
          </colgroup>
          <thead>
            <tr className="bg-secondary/40 border-b border-border text-sm text-muted-foreground">
              <th className="text-left px-3 py-2 font-medium">사번 / 아이디</th>
              <th className="text-left px-3 py-2 font-medium">이름 · 좌석</th>
              <th className="text-left px-3 py-2 font-medium">이메일</th>
              <th className="text-left px-3 py-2 font-medium">IP 주소</th>
              <th className="text-left px-3 py-2 font-medium">담당 업무</th>
              <th className="text-left px-3 py-2 font-medium">역할</th>
              <th className="text-left px-3 py-2 font-medium">동작</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sortedAssignees.map((a, idx) => {
              const isEditing = editingIdx === idx;
              const isSelf = !!a.id && a.id === me?.id;
              const isLocked = !!a.lockedAt;
              const rowName = a.name || '이름 없는 담당자';
              const cellInput = (field: keyof Assignee, placeholder: string, required?: boolean) => (
                <input
                  type="text"
                  aria-label={`${ASSIGNEE_COLUMNS.find((c) => c.key === field)?.label ?? field} (${rowName})`}
                  value={(editForm[field] as string) ?? ''}
                  onChange={(e) => setEditForm((f) => ({ ...f, [field]: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSaveAssignee(idx); if (e.key === 'Escape') setEditingIdx(null); }}
                  placeholder={placeholder}
                  required={required}
                  className="w-full px-2 py-1 bg-background border border-primary/40 rounded-xl text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                  autoFocus={field === 'name'}
                />
              );
              const text = (v: string | undefined, cls = 'text-muted-foreground') => (
                <span className={`block truncate ${cls}`} title={v || undefined}>{v || '—'}</span>
              );
              // 사번 없는 로그인 전용 계정(예: 초기 admin)은 아이디를 보조 줄로 보여 준다.
              const showUsername = a.hasLogin && a.username && a.username !== a.employeeId;
              const tip = lockTip(a, lockPolicy?.maxFailures);
              return (
                <tr
                  key={a.id ?? idx}
                  // 마우스 사용자용 빠른 진입 — 키보드는 행 끝의 "수정" 버튼으로 같은 동작(D-165).
                  onClick={() => !isEditing && startEdit(idx)}
                  className={`transition-colors ${isEditing ? 'bg-primary/5' : isLocked ? 'bg-status-critical/5 hover:bg-status-critical/10 cursor-pointer' : 'hover:bg-muted/30 cursor-pointer'}`}
                >
                  <td className="px-3 py-1.5">
                    {isEditing ? cellInput('employeeId', 'EMP001') : (
                      <>
                        {text(a.employeeId, 'text-muted-foreground font-mono text-sm')}
                        {showUsername && <span className="block truncate text-xs text-muted-foreground font-mono" title={`로그인 아이디 ${a.username}`}>{a.username}</span>}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {isEditing ? (
                      <div className="space-y-1">
                        {cellInput('name', '이름', true)}
                        {cellInput('seatLocation', '좌석 위치')}
                      </div>
                    ) : (
                      <>
                        <span className="block truncate font-medium" title={a.name}>
                          {a.name || '(이름없음)'}{isSelf && <span className="ml-1 text-xs font-normal text-muted-foreground">(나)</span>}
                        </span>
                        {a.seatLocation && <span className="block truncate text-xs text-muted-foreground" title={a.seatLocation}>{a.seatLocation}</span>}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-1.5">{isEditing ? cellInput('email', 'user@company.com') : text(a.email)}</td>
                  <td className="px-3 py-1.5">{isEditing ? cellInput('ip', '10.0.0.1') : text(a.ip, 'font-mono text-sm text-muted-foreground')}</td>
                  <td className="px-3 py-1.5">{isEditing ? cellInput('duty', 'K8s 운영, CI/CD') : text(a.duty, 'text-foreground')}</td>
                  <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
                    {a.hasLogin ? (
                      <select
                        value={a.accountRole ?? 'viewer'}
                        onChange={(e) => {
                          const next = e.target.value as UserRoleApi;
                          if (next !== (a.accountRole ?? 'viewer')) setRoleConfirm({ target: a, role: next });
                        }}
                        disabled={isSelf || roleUpdatingId === a.id}
                        aria-label={`${rowName} 계정 역할`}
                        title={isSelf ? '자기 자신의 역할은 변경할 수 없습니다' : undefined}
                        className="w-full px-1.5 py-0.5 bg-background border border-border rounded-xl text-sm disabled:opacity-50"
                      >
                        {ACCOUNT_ROLES.map((r) => <option key={r.value} value={r.value}>{r.short}</option>)}
                      </select>
                    ) : (
                      <span className="text-xs text-muted-foreground" title="사번을 입력하면 로그인 계정이 생깁니다">로그인 없음</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5">
                    {isEditing ? (
                      <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => handleSaveAssignee(idx)} disabled={!editForm.name.trim() || updateAssignees.isPending}
                          title="저장" aria-label={`${rowName} 저장`}
                          className="p-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary transition-colors disabled:opacity-40">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => setEditingIdx(null)} title="편집 취소" aria-label={`${rowName} 편집 취소`} className={iconBtn}>
                          <XIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => startEdit(idx)} disabled={!rosterReady}
                          title="수정" aria-label={`${rowName} 수정`} className={`${iconBtn} disabled:opacity-40`}>
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {a.hasLogin && (
                          <>
                            <button onClick={() => setResetTarget(a)} title="비밀번호 재설정" aria-label={`${rowName} 비밀번호 재설정`} className={iconBtn}>
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                            {/* 잠금 상태는 배지 없이 이 아이콘의 색과 hover 툴팁으로만 보인다. 잠기지 않은 행은
                                aria-disabled — disabled 면 hover 가 막혀 상태 툴팁이 뜨지 않는다. */}
                            <Tooltip>
                              <TooltipTrigger
                                type="button"
                                aria-disabled={!isLocked}
                                aria-label={`${rowName} 잠금 해제 — ${tip}`}
                                onClick={() => { if (isLocked) { setUnlockAlsoReset(false); setUnlockTarget(a); } }}
                                className={isLocked
                                  ? 'p-1.5 rounded-xl border border-status-critical/40 bg-card text-status-critical hover:bg-status-critical/10 transition-colors'
                                  : 'p-1.5 rounded-xl text-faint cursor-default focus:outline-none focus-visible:ring-1 focus-visible:ring-primary'}
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-[320px]">{tip}</TooltipContent>
                            </Tooltip>
                          </>
                        )}
                        <button onClick={() => setDeleteTarget(a)} disabled={isSelf || !a.id}
                          title={isSelf ? '자기 자신은 삭제할 수 없습니다' : '삭제'}
                          aria-label={isSelf ? `${rowName} 삭제 — 자기 자신은 삭제할 수 없습니다` : `${rowName} 삭제`}
                          className="p-1.5 rounded-xl hover:bg-status-critical/10 text-muted-foreground hover:text-status-critical transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}

            {/* 분기 순서: 로딩 → 실패(ErrorState) → 빈 목록 — 실패를 "담당자 없음"으로 보이지 않는다(D-153). */}
            {isLoading ? (
              <tr><td colSpan={7}><LoadingState compact /></td></tr>
            ) : isError ? (
              <tr>
                <td colSpan={7}>
                  <ErrorState error={error} title="담당자 목록을 불러오지 못했습니다" onRetry={() => void refetch()} compact />
                </td>
              </tr>
            ) : assignees.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    icon={UserCheck}
                    title="등록된 담당자가 없습니다"
                    description="계정 추가 버튼으로 첫 담당자를 등록하세요."
                    compact
                  />
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="px-3 py-2 border-t border-border">
        <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog} maxHeight="max-h-40" />
      </div>

      <AddAccountModal open={addOpen} busy={adding} onClose={() => setAddOpen(false)} onSubmit={(f) => void handleAddAccount(f)} />
      <ResetPasswordModal target={resetTarget} onClose={() => setResetTarget(null)} />
      <ConfirmDialog
        open={!!unlockTarget}
        title="잠금 해제"
        description={unlockTarget
          ? `"${unlockTarget.name}"(${unlockTarget.username ?? '—'}) 계정의 잠금을 풉니다. 연속 실패 횟수는 0 으로, 메일로 보낸 인증번호는 무효가 됩니다.`
          : ''}
        confirmLabel="잠금 해제"
        busy={unlocking}
        onConfirm={() => void handleUnlockConfirmed()}
        onCancel={() => setUnlockTarget(null)}
      >
        {unlockTarget && (
          <div className="space-y-2 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted-foreground">
              <dt>잠긴 시각</dt><dd className="text-foreground">{fmtLockTime(unlockTarget.lockedAt) || '—'}</dd>
              <dt>요청 IP</dt><dd className="text-foreground font-mono">{unlockTarget.lockedIp || '—'}</dd>
              <dt>등록 IP</dt><dd className="text-foreground font-mono">{unlockTarget.ip || '—'}</dd>
              <dt>연속 실패</dt><dd className="text-foreground">{unlockTarget.failedLoginCount ?? 0}회</dd>
            </dl>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={unlockAlsoReset} onChange={(e) => setUnlockAlsoReset(e.target.checked)} />
              해제 후 비밀번호도 재설정
            </label>
          </div>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={!!deleteTarget}
        title="담당자 삭제"
        description={deleteTarget ? `"${deleteTarget.name}"${deleteTarget.hasLogin ? ' (로그인 계정 포함)' : ''}을(를) 정말 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.` : ''}
        confirmLabel="삭제"
        danger
        onConfirm={handleDeleteConfirmed}
        onCancel={() => setDeleteTarget(null)}
        busy={deleting}
      />
      <ConfirmDialog
        open={!!roleConfirm}
        title="계정 역할 변경"
        description={roleConfirm
          ? `"${roleConfirm.target.name}"(${roleConfirm.target.username ?? '—'})의 역할을 ${roleLabel(roleConfirm.target.accountRole)}에서 ${roleLabel(roleConfirm.role)}(으)로 바꿉니다. ${roleChangeImpact(roleConfirm.target.accountRole, roleConfirm.role)}`
          : ''}
        confirmLabel="역할 변경"
        danger={roleConfirm?.role === 'admin' || roleConfirm?.target.accountRole === 'admin'}
        busy={!!roleUpdatingId}
        onConfirm={handleRoleChangeConfirmed}
        onCancel={() => setRoleConfirm(null)}
      />
      <ConfirmDialog
        open={revokeConfirmIdx !== null}
        title="로그인 계정 해제"
        description={revokeConfirmIdx !== null
          ? `"${assignees[revokeConfirmIdx]?.name ?? ''}"의 사번(${assignees[revokeConfirmIdx]?.employeeId ?? ''})을 비우면 로그인 계정(${assignees[revokeConfirmIdx]?.username ?? '—'})이 해제되어 다음 로그인부터 접속할 수 없습니다. 다시 사번을 입력하면 초기 비밀번호(사번)로 새로 발급됩니다.`
          : ''}
        confirmLabel="해제하고 저장"
        danger
        busy={updateAssignees.isPending}
        onConfirm={() => { if (revokeConfirmIdx !== null) saveAssignee(revokeConfirmIdx); }}
        onCancel={() => setRevokeConfirmIdx(null)}
      />
    </MacCard>
  );
}
