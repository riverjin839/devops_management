import { useEffect, useId, useState } from 'react';
import { Save, Play, Loader2, RotateCcw, Trash2, Pencil, FileQuestion } from 'lucide-react';
import type { ScriptTestRunResponse } from '@/types';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, useToast } from '@/components/common';
import { useRunLog, runLogged } from '@/hooks/useRunLog';
import { CommandTraceList } from '@/components/common/CommandTraceList';
import { ExecutionStepsTimeline } from '@/components/daily-check/ExecutionStepsTimeline';
import { formatApiError, cn } from '@/lib/utils';
import {
  useScript, useScriptVersions, useCreateScriptVersion, useSetCurrentScriptVersion,
  useUpdateScript, useDeleteScript, useTestRunScript, useCanEditScripts,
} from '@/hooks/useScripts';
import { ScriptKindBadge } from './ScriptListPanel';
import { fieldClass } from '@/components/ui/input';
import { BusyLabel, buttonVariants } from '@/components/ui/button';
import { useSshLogin } from '@/hooks/useSshLogin';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';

type Tab = 'edit' | 'versions' | 'test-run';
const TABS: { value: Tab; label: string }[] = [
  { value: 'edit', label: '편집' },
  { value: 'versions', label: '버전 이력' },
  { value: 'test-run', label: '테스트 실행' },
];

interface Props {
  scriptId: string;
  /** 삭제 성공 또는 "찾을 수 없음"에서 "목록으로" — 선택 해제. */
  onDeleted: () => void;
  /** 본문 편집본이 저장되지 않았는지 — 상위가 다른 스크립트로 옮기기 전에 확인한다(D-146). */
  onDirtyChange?: (dirty: boolean) => void;
}

/** Python 은 테스트 실행 미지원(서버 501) — 버튼 비활성 사유(D-146). */
const PYTHON_TEST_RUN_HINT = 'Python 스크립트 테스트 실행은 아직 지원하지 않습니다 (서버 미구현)';

export function ScriptDetailPanel({ scriptId, onDeleted, onDirtyChange }: Props) {
  const toast = useToast();
  const { data: script, isLoading, isError, error, refetch } = useScript(scriptId);
  // §12.9 — 저장·롤백·삭제·테스트 실행은 operator 이상(관리자 전용 설정 시 admin). 숨기지 않고 비활성+사유(D-145).
  const { canEdit, withHint, ariaWithHint } = useCanEditScripts();
  const { data: versions } = useScriptVersions(scriptId);
  const createVersion = useCreateScriptVersion(scriptId);
  const setCurrentVersion = useSetCurrentScriptVersion(scriptId);
  const updateScript = useUpdateScript(scriptId);
  const deleteScript = useDeleteScript();
  const testRun = useTestRunScript(scriptId);

  const [tab, setTab] = useState<Tab>('edit');
  const tabIdBase = useId();
  const [draft, setDraft] = useState('');
  const [changelog, setChangelog] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');

  // 스크립트를 바꾸거나(선택 변경) 버전이 바뀌면(롤백) 편집 초안을 현재 버전 내용으로 리셋.
  useEffect(() => {
    if (script?.currentVersion) {
      setDraft(script.currentVersion.content);
      setChangelog('');
    }
  }, [scriptId, script?.currentVersionId, script?.currentVersion]);

  const [target, setTarget] = useState({
    host: '', port: 22, authMethod: 'password' as 'password' | 'privateKey', privateKey: '',
  });
  const { username, setUsername, password, setPassword } = useSshLogin();
  const [inventoryContent, setInventoryContent] = useState('');
  const [runResult, setRunResult] = useState<ScriptTestRunResponse | null>(null);
  // 테스트 실행 로그(D-089/D-135) — 요청·대기·단계별 결과·실패 사유. 펼침 여부는 사용자가 정한다.
  const runLog = useRunLog();
  const { clear: clearRunLog } = runLog;
  // 다른 스크립트를 고르면 이전 스크립트의 실행 결과·로그를 들고 있지 않는다.
  useEffect(() => {
    setRunResult(null);
    clearRunLog();
  }, [scriptId, clearRunLog]);

  const dirty = !!script?.currentVersion && draft !== script.currentVersion.content;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // 로딩·실패·없음을 분리한다(D-138) — 예전엔 `isLoading || !script` 하나라 실패·삭제된 스크립트에서
  // "불러오는 중…" 이 끝나지 않았다.
  if (isLoading) return <LoadingState compact />;
  const errStatus = (error as { response?: { status?: number } } | null)?.response?.status;
  if ((isError && errStatus === 404) || (!isError && !script)) {
    return (
      <div className="h-full flex items-center justify-center">
        <EmptyState
          icon={FileQuestion}
          title="스크립트를 찾을 수 없습니다"
          description="다른 사용자가 삭제했거나 주소가 잘못됐을 수 있습니다."
          action={{ label: '목록으로', onClick: onDeleted, variant: 'secondary' }}
        />
      </div>
    );
  }
  if (isError || !script) {
    return (
      <div className="h-full flex items-center justify-center">
        <ErrorState error={error} title="스크립트를 불러오지 못했습니다" onRetry={() => void refetch()} />
      </div>
    );
  }

  const isPython = script.kind === 'python';

  const handleSaveVersion = async () => {
    try {
      await createVersion.mutateAsync({ content: draft, changelog: changelog.trim() || undefined });
      toast.success('새 버전 저장됨');
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };

  const handleRollback = async (versionId: string) => {
    try {
      await setCurrentVersion.mutateAsync(versionId);
      toast.success('해당 버전으로 되돌렸습니다.');
      setTab('edit');
    } catch (e) {
      toast.error('롤백 실패', formatApiError(e));
    }
  };

  const startEditMeta = () => {
    setNameDraft(script.name);
    setDescDraft(script.description ?? '');
    setTagsDraft((script.tags ?? []).join(', '));
    setEditingMeta(true);
  };

  const saveMeta = async () => {
    try {
      await updateScript.mutateAsync({
        name: nameDraft.trim(),
        // 지운 설명은 null 로 보내 서버가 비우게 한다(D-144) — undefined 는 "변경 없음".
        description: descDraft.trim() || null,
        tags: tagsDraft.split(',').map((t) => t.trim()).filter(Boolean),
      });
      setEditingMeta(false);
      toast.success('스크립트 정보 수정됨');
    } catch (e) {
      toast.error('수정 실패', formatApiError(e));
    }
  };

  const handleDelete = async () => {
    try {
      await deleteScript.mutateAsync(script.id);
      toast.success('스크립트 삭제됨');
      setDeleteConfirm(false);
      onDeleted();
    } catch (e) {
      toast.error('삭제 실패', formatApiError(e));
      setDeleteConfirm(false);
    }
  };

  const handleTestRun = async () => {
    setRunResult(null);
    if (target.host.trim() === '' && script.kind !== 'ansible_playbook') {
      toast.error('대상 호스트를 입력해주세요.');
      return;
    }
    const r = await runLogged(runLog, {
      title: '스크립트 테스트 실행',
      fn: () => testRun.mutateAsync({
        content: draft,
        inventoryContent: script.kind === 'ansible_playbook' ? (inventoryContent || undefined) : undefined,
        target: {
          kind: 'ssh',
          host: target.host || undefined,
          port: target.port,
          username,
          password: target.authMethod === 'password' ? password : undefined,
          privateKey: target.authMethod === 'privateKey' ? target.privateKey : undefined,
        },
      })
    });
    if (r.ok) setRunResult(r.data);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-shrink-0 px-4 pt-3 pb-2 border-b border-border">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {editingMeta ? (
              <input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                aria-label="스크립트 이름"
                placeholder="이름"
                className={cn(fieldClass, 'h-7 text-sm font-semibold px-2 w-full')}
              />
            ) : (
              <h2 className="text-sm font-semibold truncate">{script.name}</h2>
            )}
            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <ScriptKindBadge kind={script.kind} />
              {script.isSystem && (
                <span className="text-xs px-1.5 py-0.5 rounded border border-border text-muted-foreground">시스템 제공</span>
              )}
              {script.currentVersion && (
                <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">v{script.currentVersion.version}</span>
              )}
              {(script.tags ?? []).map((t) => (
                <span key={t} className="text-xs px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">{t}</span>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {editingMeta ? (
              <>
                <button
                  onClick={saveMeta}
                  disabled={!canEdit || updateScript.isPending || !nameDraft.trim()}
                  title={withHint(nameDraft.trim() ? '이름/설명/태그 저장' : '이름은 비울 수 없습니다')}
                  aria-label={ariaWithHint('저장')}
                  className={cn(buttonVariants({ size: 'sm' }), 'h-7')}
                  aria-busy={updateScript.isPending}
                >
                  <BusyLabel busy={updateScript.isPending}>저장</BusyLabel>
                </button>
                <button onClick={() => setEditingMeta(false)} className="inline-flex items-center h-7 px-2 text-xs border border-border rounded-lg hover:bg-secondary">취소</button>
              </>
            ) : (
              <button
                onClick={startEditMeta}
                disabled={!canEdit}
                title={withHint('이름/설명/태그 수정')}
                aria-label={ariaWithHint('이름/설명/태그 수정')}
                className="p-1.5 rounded-lg hover:bg-secondary disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {!script.isSystem && (
              <button
                onClick={() => setDeleteConfirm(true)}
                disabled={!canEdit}
                title={withHint('삭제')}
                aria-label={ariaWithHint('삭제')}
                className="p-1.5 rounded-lg hover:bg-secondary text-status-critical disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        {editingMeta && (
          <div className="mt-2 space-y-1.5">
            <input
              value={descDraft} onChange={(e) => setDescDraft(e.target.value)} placeholder="설명" aria-label="스크립트 설명"
              className={cn(fieldClass, 'w-full h-7 px-2 text-xs')}
            />
            <input
              value={tagsDraft} onChange={(e) => setTagsDraft(e.target.value)} placeholder="태그 (콤마 구분)" aria-label="스크립트 태그 (콤마 구분)"
              className={cn(fieldClass, 'w-full h-7 px-2 text-xs')}
            />
          </div>
        )}
        {!editingMeta && script.description && (
          <p className="mt-1.5 text-xs text-muted-foreground">{script.description}</p>
        )}
      </div>

      <div role="tablist" aria-label="스크립트 상세" className="flex-shrink-0 flex items-center gap-1 px-4 pt-2 border-b border-border">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            id={`${tabIdBase}-tab-${t.value}`}
            aria-selected={tab === t.value}
            aria-controls={`${tabIdBase}-panel`}
            onClick={() => setTab(t.value)}
            className={`px-3 py-1.5 text-xs font-medium rounded-t-lg border-b-2 transition-colors ${
              tab === t.value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`${tabIdBase}-panel`}
        aria-labelledby={`${tabIdBase}-tab-${tab}`}
        className="flex-1 min-h-0 overflow-y-auto p-4"
      >
        {tab === 'edit' && (
          <div className="space-y-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="스크립트 본문"
              rows={18}
              spellCheck={false}
              className={cn(fieldClass, 'w-full px-3 py-2 text-xs font-mono resize-y')}
            />
            <div className="flex items-center gap-2">
              <input
                value={changelog}
                onChange={(e) => setChangelog(e.target.value)}
                aria-label="변경 메모"
                placeholder="변경 메모 (선택 — 예: 타임아웃 값 조정)"
                className={cn(fieldClass, 'h-8 flex-1 px-2.5 text-xs')}
              />
              <button
                onClick={() => void handleSaveVersion()}
                disabled={!canEdit || !dirty || createVersion.isPending}
                title={withHint(dirty ? '새 버전으로 저장' : '변경사항이 없습니다')}
                aria-label={ariaWithHint('저장 (새 버전)')}
                className="inline-flex h-7 items-center gap-1.5 px-3 text-xs font-medium bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {createVersion.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                저장 (새 버전)
              </button>
            </div>
            {script.kind === 'ansible_playbook' && (
              <div className="pt-2 border-t border-border">
                <label className="text-xs text-foreground block mb-1 space-y-1 font-semibold">
                  <span className="block">인벤토리 (선택 — 비워두면 테스트 실행 시 대상 호스트 1개로 자동 생성)</span>
                  <textarea
                    value={inventoryContent}
                    onChange={(e) => setInventoryContent(e.target.value)}
                    rows={4}
                    spellCheck={false}
                    placeholder={'[all]\n10.0.0.5'}
                    className={cn(fieldClass, 'w-full px-2.5 py-1.5 text-xs font-mono resize-y')}
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {tab === 'versions' && (
          <div className="space-y-1.5">
            {(versions ?? []).map((v) => (
              <div key={v.id} className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border ${v.id === script.currentVersionId ? 'border-primary bg-primary/5' : 'border-border'}`}>
                <span className="text-xs font-mono font-medium flex-shrink-0">v{v.version}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs truncate">{v.changelog || '(메모 없음)'}</p>
                  <p className="text-xs text-muted-foreground">{v.createdBy ?? '—'} · {new Date(v.createdAt).toLocaleString('ko-KR')}</p>
                </div>
                {v.id === script.currentVersionId ? (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-primary/15 text-primary flex-shrink-0">현재</span>
                ) : (
                  <button
                    onClick={() => void handleRollback(v.id)}
                    disabled={!canEdit || setCurrentVersion.isPending}
                    title={withHint('이 버전으로 롤백')}
                    aria-label={ariaWithHint(`v${v.version} 으로 롤백`)}
                    className="h-7 inline-flex items-center gap-1 px-2 text-xs rounded-xl border border-border hover:bg-secondary flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-3 h-3" /> 롤백
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'test-run' && (
          <div className="space-y-3">
            {isPython && (
              <div className="px-3 py-2 rounded-xl border border-status-warning/40 bg-status-warning-soft text-xs text-status-warning">
                Python 스크립트는 화면에서 테스트 실행을 아직 지원하지 않습니다(서버 미구현) — 실행 버튼이 비활성입니다.
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs space-y-1">
                <span className="text-muted-foreground">대상 호스트</span>
                <input
                  value={target.host} onChange={(e) => setTarget((t) => ({ ...t, host: e.target.value }))}
                  placeholder="10.0.0.5"
                  className={cn(fieldClass, 'w-full h-8 px-2.5 text-xs')}
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="text-muted-foreground">포트</span>
                <input
                  type="number" value={target.port}
                  onChange={(e) => setTarget((t) => ({ ...t, port: Number(e.target.value) || 22 }))}
                  className={cn(fieldClass, 'w-full h-8 px-2.5 text-xs')}
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="text-muted-foreground">사용자</span>
                <input
                  value={username} onChange={(e) => setUsername(e.target.value)}
                  className={cn(fieldClass, 'w-full h-8 px-2.5 text-xs')}
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="text-muted-foreground">인증 방식</span>
                <select
                  value={target.authMethod}
                  onChange={(e) => setTarget((t) => ({ ...t, authMethod: e.target.value as 'password' | 'privateKey' }))}
                  className={cn(fieldClass, 'w-full h-8 px-2.5 text-xs')}
                >
                  <option value="password">비밀번호</option>
                  <option value="privateKey">개인키</option>
                </select>
              </label>
              <label className="text-xs space-y-1 col-span-2">
                <span className="text-muted-foreground">{target.authMethod === 'password' ? '비밀번호' : '개인키 (PEM)'}</span>
                {target.authMethod === 'password' ? (
                  <input
                    type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                    className={cn(fieldClass, 'w-full h-8 px-2.5 text-xs')}
                  />
                ) : (
                  <textarea
                    value={target.privateKey} onChange={(e) => setTarget((t) => ({ ...t, privateKey: e.target.value }))}
                    rows={3} spellCheck={false}
                    className={cn(fieldClass, 'w-full px-2.5 py-1.5 text-xs font-mono resize-y')}
                  />
                )}
              </label>
            </div>
            <p className="text-xs text-muted-foreground">{SSH_KEEP_NOTE}</p>
            <button
              onClick={handleTestRun}
              disabled={!canEdit || isPython || testRun.isPending}
              title={withHint(isPython ? PYTHON_TEST_RUN_HINT : '현재 편집 중인 내용으로 테스트 실행')}
              aria-label={ariaWithHint(isPython ? `테스트 실행 — ${PYTHON_TEST_RUN_HINT}` : '테스트 실행')}
              className={cn(buttonVariants({ size: 'sm' }), 'h-7')}
            >
              {testRun.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              테스트 실행 (현재 편집 중인 내용 기준)
            </button>


            {runResult && (
              <div className="space-y-3 pt-2 border-t border-border">
                <ExecutionStepsTimeline steps={runResult.steps} />
                <CommandTraceList commands={runResult.commands} />
              </div>
            )}
          </div>
        )}
      </div>

      {deleteConfirm && (
        <ConfirmDialog
          open={deleteConfirm}
          title="스크립트 삭제"
          description={`"${script.name}" 스크립트를 삭제할까요? 모든 버전 이력이 함께 삭제되며 되돌릴 수 없습니다.`}
          danger
          confirmLabel="삭제"
          busy={deleteScript.isPending}
          onConfirm={handleDelete}
          onCancel={() => setDeleteConfirm(false)}
        />
      )}
    </div>
  );
}
