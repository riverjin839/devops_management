import { useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import { useModalA11y } from '@/components/common/useModalA11y';
import { llmApi } from '@/services/api';
import { formatApiError, cn } from '@/lib/utils';
import type { LlmProfile } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { GatewayOptionsFields } from '@/components/settings/llm/GatewayOptionsFields';

// ── 프로필 편집 모달 ────────────────────────────────────────────────────

export function ProfileEditModal({
  profile, isNew, credentials, onCancel, onSave,
}: {
  profile: LlmProfile;
  isNew: boolean;
  credentials: string[];
  onCancel: () => void;
  onSave: (p: LlmProfile) => void;
}) {
  const [form, setForm] = useState<LlmProfile>(profile);
  const dialogRef = useModalA11y(true, onCancel);
  const [modelListOpen, setModelListOpen] = useState(false);
  // 편집 중 값(URL·키 참조·고급 옵션)으로 바로 조회 — 새 프로필도 저장 없이 모델을 고를 수 있다.
  const [modelList, setModelList] = useState<{ data: string[]; error?: string | null } | null>(null);
  const [modelsLoading, setModelsLoading] = useState(false);
  const models = modelList?.data;
  const probeModels = async () => {
    setModelListOpen(true);
    setModelsLoading(true);
    try {
      setModelList((await llmApi.probeModels(form)).data);
    } catch (err) {
      setModelList({ data: [], error: formatApiError(err) });
    } finally {
      setModelsLoading(false);
    }
  };
  const hasGatewayOptions = !!(
    (form.apiPath !== undefined && form.apiPath !== '/v1') || form.tlsVerify === false || form.caBundle
    || form.useEnvProxy === false || form.hostHeader
    || (form.authHeader && form.authHeader !== 'Authorization')
    || (form.authScheme !== undefined && form.authScheme !== 'Bearer')
    || (form.extraHeaders?.length ?? 0) > 0
  );
  const [gatewayOpen, setGatewayOpen] = useState(hasGatewayOptions);

  const keyRefKind = form.apiKeyRef.startsWith('credential:')
    ? 'credential'
    : form.apiKeyRef.startsWith('env:') ? 'env' : 'none';

  return (
    <div ref={dialogRef} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" aria-label="LLM 프로필 편집">
      <div className="bg-card border border-border rounded-xl shadow-lg w-full max-w-lg p-5 space-y-4 max-h-[85vh] overflow-y-auto">
        <h3 className="text-base font-semibold flex items-center gap-2">
          <Bot className="w-4 h-4" /> {isNew ? '프로필 추가' : `프로필 편집 — ${profile.name}`}
        </h3>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-foreground col-span-1 font-semibold">
            이름
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="internal-llm"
              className={cn(fieldClass, 'h-8 mt-1 w-full px-3 text-sm')}
            />
          </label>
          <label className="block text-xs text-foreground col-span-1 font-semibold">
            Provider
            <select
              value={form.provider}
              onChange={(e) => setForm({ ...form, provider: e.target.value as LlmProfile['provider'] })}
              className={cn(fieldClass, 'h-8 mt-1 w-full px-2 text-sm')}
            >
              <option value="openai_compat">OpenAI 호환 — LiteLLM·vLLM (권장)</option>
              <option value="ollama">Ollama (인클러스터 자체 LLM)</option>
            </select>
          </label>
          <label className="block text-xs text-foreground col-span-2 font-semibold">
            엔드포인트 URL
            <input
              value={form.baseUrl}
              onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
              placeholder={form.provider === 'ollama' ? 'http://ollama:11434' : 'http://litellm.<namespace>.svc:4000'}
              className="mt-1 w-full bg-secondary border border-border rounded-xl px-3 py-2 text-sm font-mono"
            />
          </label>
          <div className="col-span-2">
            <label className="block text-xs text-foreground font-semibold">
              {form.provider === 'ollama' ? '모델' : '기본 모델 (선택)'}
              <div className="mt-1 flex gap-2">
                <input
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  placeholder={form.provider === 'ollama' ? 'qwen2.5-coder:7b' : '비우면 라우팅 표에서 용도별로 고름'}
                  className={cn(fieldClass, 'h-8 flex-1 px-3 text-sm font-mono')}
                />
                <button
                  type="button"
                  onClick={() => { void probeModels(); }}
                  disabled={!form.baseUrl.trim() || modelsLoading}
                  title="입력한 URL·키로 엔드포인트의 모델 목록 조회"
                  aria-label="모델 목록 조회"
                  className="inline-flex items-center h-8 px-3 rounded-xl text-xs bg-secondary border border-border hover:bg-muted disabled:opacity-50"
                >
                  {modelsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : '목록 조회'}
                </button>
              </div>
            </label>
            {modelListOpen && (models ?? []).length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {(models ?? []).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setForm({ ...form, model: m })}
                    className={`px-2 py-0.5 text-xs rounded border ${form.model === m ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
            {modelListOpen && !modelsLoading && (models ?? []).length === 0 && (
              <p className="mt-1 text-xs text-status-critical break-all">
                모델 목록을 가져오지 못했습니다{modelList?.error ? ` — ${modelList.error}` : ''}.
                {' '}URL·API 키를 확인하거나, 저장 후 '연결 진단' 으로 단계별 원인을 확인하세요.
              </p>
            )}
          </div>

          <div className="col-span-2">
            <p className="text-xs text-muted-foreground mb-1">API 키</p>
            <div className="flex gap-2 items-center">
              <select
                value={keyRefKind}
                onChange={(e) => {
                  const kind = e.target.value;
                  setForm({
                    ...form,
                    apiKeyRef: kind === 'none' ? ''
                      : kind === 'env' ? 'env:LLM_API_KEY'
                        : `credential:${credentials[0] ?? ''}`,
                  });
                }}
                aria-label="API 키 참조 방식"
                className={cn(fieldClass, 'h-8 px-2 text-sm')}
              >
                <option value="none">사용 안 함</option>
                <option value="credential">저장된 자격증명</option>
                <option value="env">환경변수</option>
              </select>
              {keyRefKind === 'credential' && (
                <select
                  value={form.apiKeyRef.slice('credential:'.length)}
                  onChange={(e) => setForm({ ...form, apiKeyRef: `credential:${e.target.value}` })}
                  aria-label="자격증명 선택"
                  className={cn(fieldClass, 'h-8 flex-1 px-2 text-sm')}
                >
                  {credentials.length === 0 && <option value="">— 먼저 API 키를 등록하세요 —</option>}
                  {credentials.length > 0 && !credentials.includes(form.apiKeyRef.slice('credential:'.length)) && (
                    <option value={form.apiKeyRef.slice('credential:'.length)}>
                      {form.apiKeyRef.slice('credential:'.length) ? `${form.apiKeyRef.slice('credential:'.length)} (없음)` : '— 선택 —'}
                    </option>
                  )}
                  {credentials.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              )}
              {keyRefKind === 'env' && (
                <input
                  value={form.apiKeyRef.slice('env:'.length)}
                  onChange={(e) => setForm({ ...form, apiKeyRef: `env:${e.target.value}` })}
                  aria-label="환경변수 이름"
                  placeholder="LLM_API_KEY"
                  className={cn(fieldClass, 'h-8 flex-1 px-3 text-sm font-mono')}
                />
              )}
            </div>
          </div>

          <label className="block text-xs text-foreground font-semibold">
            타임아웃 (초)
            <input
              type="number" min={5} max={600}
              value={form.timeoutSeconds}
              onChange={(e) => setForm({ ...form, timeoutSeconds: Number(e.target.value) || 120 })}
              className={cn(fieldClass, 'h-8 mt-1 w-full px-3 text-sm')}
            />
          </label>
          <label className="block text-xs text-foreground font-semibold">
            최대 동시 호출
            <input
              type="number" min={1} max={32}
              value={form.maxConcurrency}
              onChange={(e) => setForm({ ...form, maxConcurrency: Number(e.target.value) || 1 })}
              className={cn(fieldClass, 'h-8 mt-1 w-full px-3 text-sm')}
            />
          </label>

          <div className="col-span-2 border-t border-border pt-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={gatewayOpen}
                onChange={(e) => setGatewayOpen(e.target.checked)}
                className="rounded"
              />
              HTTPRoute·게이트웨이로 직접 연결
            </label>
            <span className="mt-0.5 block text-xs text-faint">
              LiteLLM·사내 서비스 주소로 붙일 때는 필요 없습니다. 모델 서버를 Gateway API HTTPRoute 로 직접 붙여
              Host 헤더·사내 CA·프록시·인증 헤더를 맞춰야 할 때만 켭니다(꺼도 저장된 값은 유지).
            </span>
            {gatewayOpen && (
              <GatewayOptionsFields form={form} setForm={setForm} />
            )}
          </div>

          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              className="rounded"
            />
            프로필 활성화
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-xl text-sm text-muted-foreground hover:bg-secondary"
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => onSave(form)}
            className="inline-flex items-center h-8 px-3 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:opacity-90"
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
