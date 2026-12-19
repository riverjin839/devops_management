import { useEffect, useMemo, useState } from 'react';
import {
  Bot, Plus, Trash2, Pencil, Loader2, PlugZap, KeyRound, RefreshCw,
  AlertTriangle, Activity, Stethoscope,
} from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { LlmOpsSettingsSection } from './LlmOpsSettingsSection';
import { useToast, ConfirmDialog, InfoHint } from '@/components/common';
import { useModalA11y } from '@/components/common/useModalA11y';
import { llmApi } from '@/services/api';
import { formatApiError, cn } from '@/lib/utils';
import { useRunLog, streamLogged } from '@/hooks/useRunLog';
import {
  useLlmSettings, useUpdateLlmSettings, useLlmHealth, useLlmUsage,
  useLlmCredentials, useCreateLlmCredential, useDeleteLlmCredential,
} from '@/hooks/useLlmSettings';
import type {
  LlmDiagnoseResult, LlmHealthEntry, LlmProfile, LlmRagMode,
  LlmRagSettings, LlmRoute, LlmSettings, LlmTestResult,
} from '@/types';
import { fieldClass } from '@/components/ui/input';
import {
  PURPOSE_LABELS, RAG_MODE_LABELS, DEFAULT_RAG, stableJson, ANALYZER_LABELS, EMPTY_PROFILE,
} from '@/components/settings/llm/constants';
import { AnalysisScopePanel } from '@/components/settings/llm/AnalysisScopePanel';
import { RouteModelInput } from '@/components/settings/llm/RouteModelInput';
import { ProfileEditModal } from '@/components/settings/llm/ProfileEditModal';

/**
 * Settings → AI/LLM 탭 — 폐쇄망 LLM 이중 운용(사내 LLM + 인클러스터 Ollama)의
 * 운영자 편집 화면. 프로필(엔드포인트) CRUD, 용도별 라우팅, 분석기 선택,
 * API 키(암호화 저장) 관리, K8S 이벤트 자동 분석 범위, health/사용량 가시화를 담당한다.
 */
export function LlmSettingsTab() {
  const toast = useToast();
  const { data: settingsResp, isLoading } = useLlmSettings();
  const { data: health } = useLlmHealth();
  const { data: usage } = useLlmUsage();
  const { data: credentials } = useLlmCredentials();
  const updateMut = useUpdateLlmSettings();
  const createCredMut = useCreateLlmCredential();
  const deleteCredMut = useDeleteLlmCredential();

  const [draft, setDraft] = useState<LlmSettings | null>(null);
  const [editing, setEditing] = useState<LlmProfile | null>(null);
  const [editingOriginalName, setEditingOriginalName] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ profile: string; result: LlmTestResult } | null>(null);
  const diagLog = useRunLog();
  const [diagName, setDiagName] = useState<string | null>(null);
  const [credModalOpen, setCredModalOpen] = useState(false);
  const credModalRef = useModalA11y(credModalOpen, () => setCredModalOpen(false));
  const [credName, setCredName] = useState('');
  const [credKey, setCredKey] = useState('');

  const purposes = Object.keys(PURPOSE_LABELS);

  useEffect(() => {
    if (settingsResp?.data && draft === null) setDraft(settingsResp.data);
  }, [settingsResp, draft]);

  const healthByProfile = useMemo(() => {
    const map: Record<string, LlmHealthEntry> = {};
    (health ?? []).forEach((h) => { map[h.profile] = h; });
    return map;
  }, [health]);

  const usageSummary = useMemo(() => {
    const agg: Record<string, { count: number; errors: number; latencySum: number; tokens: number }> = {};
    (usage ?? []).forEach((u) => {
      const key = `${u.profile}|${u.purpose}`;
      const cur = agg[key] ?? { count: 0, errors: 0, latencySum: 0, tokens: 0 };
      cur.count += u.count;
      cur.errors += u.errors;
      cur.latencySum += u.avgLatencyMs * u.count;
      cur.tokens += u.promptTokens + u.completionTokens;
      agg[key] = cur;
    });
    return Object.entries(agg)
      .map(([key, v]) => {
        const [profile, purpose] = key.split('|');
        return {
          profile, purpose,
          count: v.count, errors: v.errors,
          avgLatency: v.count ? Math.round(v.latencySum / v.count) : 0,
          tokens: v.tokens,
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [usage]);

  if (isLoading || !draft) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground py-12 justify-center">
        <Loader2 className="w-4 h-4 animate-spin" /> LLM 설정을 불러오는 중…
      </div>
    );
  }

  const save = async (next: LlmSettings) => {
    try {
      const res = await updateMut.mutateAsync(next);
      setDraft(res.data);
      if (res.warnings?.length) {
        res.warnings.forEach((w) => toast.warning('저장됨 (주의)', w));
      } else {
        toast.success('저장됨', 'LLM 설정이 저장되었습니다.');
      }
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };

  const upsertProfile = (profile: LlmProfile) => {
    const name = profile.name.trim();
    if (!name || !profile.baseUrl.trim()) {
      toast.error('입력 오류', '프로필 이름과 엔드포인트 URL 은 필수입니다.');
      return;
    }
    const credName = profile.apiKeyRef.startsWith('credential:') ? profile.apiKeyRef.slice('credential:'.length).trim() : null;
    if (credName === '') {
      toast.error('입력 오류', '자격증명을 고르세요 — 목록이 비어 있으면 「API 키 등록」 으로 먼저 저장합니다.');
      return;
    }
    if (credName && credentials && !credentials.some((c) => c.name === credName)) {
      toast.error('입력 오류', `자격증명 '${credName}' 이 없습니다 — 목록에서 다시 고르세요.`);
      return;
    }
    const others = draft.profiles.filter((p) => p.name !== (editingOriginalName ?? name));
    if (others.some((p) => p.name === name)) {
      toast.error('입력 오류', `프로필 이름 '${name}' 이 이미 존재합니다.`);
      return;
    }
    let routing = draft.routing;
    if (editingOriginalName && editingOriginalName !== name) {
      // 이름 변경 시 라우팅 참조 함께 갱신
      // ...v 로 용도별 모델(primaryModel·fallbackModel)을 지킨다 — 빠뜨리면 이름만 바꿔도 모델 지정이 지워진다.
      routing = Object.fromEntries(Object.entries(draft.routing).map(([k, v]) => [k, {
        ...v,
        primary: v.primary === editingOriginalName ? name : v.primary,
        fallback: v.fallback === editingOriginalName ? name : v.fallback,
      }]));
    }
    const next = {
      ...draft,
      profiles: [...others, { ...profile, name }],
      routing,
    };
    setEditing(null);
    setEditingOriginalName(null);
    void save(next);
  };

  const removeProfile = (name: string) => {
    if (draft.profiles.length <= 1) {
      toast.error('삭제 불가', '프로필은 최소 1개 필요합니다.');
      return;
    }
    const used = Object.entries(draft.routing)
      .filter(([, r]) => r.primary === name)
      .map(([p]) => PURPOSE_LABELS[p] ?? p);
    if (used.length) {
      toast.error('삭제 불가', `이 프로필이 primary 로 지정된 용도가 있습니다: ${used.join(', ')}`);
      return;
    }
    const next = {
      ...draft,
      profiles: draft.profiles.filter((p) => p.name !== name),
      routing: Object.fromEntries(Object.entries(draft.routing).map(([k, v]) => [k, v.fallback === name
        ? { ...v, fallback: null, fallbackModel: '' }
        : v])),
    };
    void save(next);
  };

  const runTest = async (name: string) => {
    setTesting(name);
    setTestResult(null);
    try {
      const res = await llmApi.testProfile(name);
      setTestResult({ profile: name, result: res.data });
      if (res.data.status === 'ok') {
        toast.success('연결 확인됨', `${name}: ${res.data.latencyMs}ms`);
      } else {
        toast.error('연결 실패', `${name}: ${res.data.error ?? res.data.status}`);
      }
    } catch (e) {
      // 요청 자체가 실패해도 사유가 인라인에 남게 한다(§12.9.1 예외 ① — 연결 테스트는 인라인 결과가 기준).
      setTestResult({ profile: name, result: { status: 'error', latencyMs: 0, model: '', answerPreview: '', error: formatApiError(e) } });
      toast.error('연결 테스트 실패', formatApiError(e));
    } finally {
      setTesting(null);
    }
  };

  // 계층별 연결 진단 — 설정 원천 → DNS → TCP → 서버 → 모델 → 생성. 단계·조치 힌트는 서버가 흘린다.
  const runDiagnose = async (name: string) => {
    setDiagName(name);
    const res = await streamLogged<LlmDiagnoseResult>(diagLog, {
      title: `${name} 연결 진단`,
      url: llmApi.diagnoseStreamUrl(),
      body: { profile: name }
    });
    setDiagName(null);
    if (res.ok) {
      const bad = res.data.checks.find((c) => c.status === 'fail');
      if (res.data.ok) toast.success('진단 완료', `${name}: 챗봇이 응답할 수 있습니다.`);
      else toast.error('진단 실패', bad ? `${name} · ${bad.label}: ${bad.detail}${bad.hint ? ` — ${bad.hint}` : ''}` : name);
    } else if (!res.aborted) {
      toast.error('진단 실행 실패', formatApiError(res.error));
    }
  };

  // 프로필을 바꾸면 그 칸의 모델은 비운다(모델 목록은 프로필마다 다르다). 같은 프로필을 primary·fallback
  // 에 두고 모델만 다르게 둘 수 있다(LiteLLM 한 주소에 여러 모델) — 둘 다 같은 조합은 서버가 저장 시 버린다.
  const setRoute = (
    purpose: string, field: 'primary' | 'fallback' | 'primaryModel' | 'fallbackModel', value: string,
  ) => {
    const cur: LlmRoute = draft.routing[purpose] ?? { primary: draft.profiles[0]?.name ?? '', fallback: null };
    const nextRoute: LlmRoute = { ...cur };
    if (field === 'primary') {
      nextRoute.primary = value;
      nextRoute.primaryModel = '';
    } else if (field === 'fallback') {
      nextRoute.fallback = value === '' ? null : value;
      nextRoute.fallbackModel = '';
    } else {
      nextRoute[field] = value;
    }
    setDraft({ ...draft, routing: { ...draft.routing, [purpose]: nextRoute } });
  };
  const profileModel = (name: string | null) => draft.profiles.find((p) => p.name === name)?.model ?? '';
  const dirty = !!settingsResp?.data && stableJson(settingsResp.data) !== stableJson(draft);
  const rag = draft.rag ?? DEFAULT_RAG;
  const setRag = (patch: Partial<LlmRagSettings>) => setDraft({ ...draft, rag: { ...rag, ...patch } });
  const saveBar = (label: string) => (
    <div className="px-4 py-3 border-t border-border flex items-center justify-end gap-3">
      {dirty && (
        <span className="text-xs text-status-warning" role="status">저장하지 않은 변경이 있습니다</span>
      )}
      <button
        type="button"
        onClick={() => save(draft)}
        disabled={updateMut.isPending || !dirty}
        className="flex h-8 items-center gap-1.5 px-4 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {updateMut.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
        {label}
      </button>
    </div>
  );

  const statusPill = (name: string, enabled: boolean) => {
    const h = healthByProfile[name];
    if (!enabled) {
      return <span className="px-2 py-0.5 text-xs rounded bg-muted text-muted-foreground">비활성</span>;
    }
    if (!h) {
      return <span className="px-2 py-0.5 text-xs rounded bg-secondary text-muted-foreground">확인 중…</span>;
    }
    if (h.status === 'online' && h.detail) {
      return <span className="px-2 py-0.5 text-xs rounded bg-status-warning/15 text-status-warning" title={h.detail}>모델 미준비</span>;
    }
    if (h.status === 'online' && h.resolvedModel) {
      return (
        <span className="px-2 py-0.5 text-xs rounded bg-secondary text-muted-foreground" title={h.hint}>
          온라인 · {h.resolvedModel} 로 자동 해석
        </span>
      );
    }
    if (h.status === 'online') {
      return <span className="px-2 py-0.5 text-xs rounded bg-secondary text-muted-foreground">온라인 · {h.latencyMs}ms</span>;
    }
    return <span className="px-2 py-0.5 text-xs rounded bg-status-critical/15 text-status-critical" title={h.detail}>오프라인</span>;
  };

  return (
    <div className="space-y-6 mb-6">
      {/* ── LLM 엔드포인트 프로필 ── */}
      <MacCard
        title="LLM 엔드포인트 프로필"
        titleExtra={<InfoHint label="LLM 엔드포인트 프로필" text="사내 LLM 서비스(OpenAI 호환)와 인클러스터 Ollama 를 프로필로 등록하고, 아래 용도별 라우팅에서 어느 LLM 을 쓸지 지정한다." />}
        bodyPadding="p-0"
        actions={
          <button
            type="button"
            onClick={() => { setEditing({ ...EMPTY_PROFILE }); setEditingOriginalName(null); }}
            className="flex h-7 items-center gap-1 px-2.5 rounded-xl text-xs font-medium bg-primary text-primary-foreground hover:opacity-90 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> 프로필 추가
          </button>
        }
      >
        <div className="divide-y divide-border">
          {draft.profiles.map((p) => (
            <div key={p.name} className="px-4 py-3 flex items-center gap-3">
              <Bot className="w-4 h-4 text-muted-foreground shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{p.name}</span>
                  <span className="px-1.5 py-0.5 text-xs rounded bg-secondary text-muted-foreground">
                    {p.provider === 'ollama' ? 'Ollama' : 'OpenAI 호환'}
                  </span>
                  {statusPill(p.name, p.enabled)}
                </div>
                <p className="text-xs text-muted-foreground truncate">
                  {p.baseUrl} · 기본 모델 {p.model || '(없음 — 라우팅에서 용도별 지정)'} · 동시 {p.maxConcurrency} · {p.timeoutSeconds}s
                  {p.apiKeyRef ? ` · 키 ${p.apiKeyRef}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => runTest(p.name)}
                disabled={testing !== null}
                title="연결 테스트"
                aria-label={`${p.name} 연결 테스트`}
                className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                {testing === p.name ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => void runDiagnose(p.name)}
                disabled={diagLog.running}
                title="연결 진단 실행 — DNS·포트·모델·응답을 단계별로 확인"
                aria-label={`${p.name} 연결 진단 실행`}
                className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                {diagName === p.name
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <Stethoscope className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => { setEditing({ ...p }); setEditingOriginalName(p.name); }}
                title="편집"
                aria-label={`${p.name} 편집`}
                className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(p.name)}
                title="삭제"
                aria-label={`${p.name} 삭제`}
                className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground hover:text-status-critical"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
        {testResult && (
          <div className="px-4 py-2 border-t border-border text-xs">
            <span className="font-medium">{testResult.profile}</span>{' '}
            {testResult.result.status === 'ok' ? (
              <span className="text-status-healthy">
                응답 {testResult.result.latencyMs}ms — “{testResult.result.answerPreview}”
              </span>
            ) : (
              <span className="text-status-critical">
                실패: {testResult.result.error ?? testResult.result.status}
              </span>
            )}
          </div>
        )}

      </MacCard>

      {/* ── 용도별 라우팅 ── */}
      <MacCard
        title="용도별 LLM 라우팅"
        titleExtra={<InfoHint label="용도별 LLM 라우팅" text="각 기능이 어떤 LLM 프로필·모델을 쓸지 지정한다. primary 실패 시 fallback 으로 자동 전환된다. LiteLLM 은 프로필 하나로 등록하고 여기서 용도별 모델을 고른다(모델을 비우면 프로필 기본 모델)." />}
        bodyPadding="p-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground border-b border-border">
                <th className="text-left px-4 py-2 font-medium">용도</th>
                <th className="text-left px-4 py-2 font-medium">Primary</th>
                <th className="text-left px-4 py-2 font-medium">Fallback</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {purposes.map((purpose) => {
                const route = draft.routing[purpose] ?? { primary: draft.profiles[0]?.name ?? '', fallback: null };
                return (
                  <tr key={purpose}>
                    <td className="px-4 py-2">
                      {PURPOSE_LABELS[purpose] ?? purpose}
                      {purpose === 'embedding' && (
                        <InfoHint label="임베딩" text="모델은 아래 임베딩 모델 설정을 따른다" className="ml-1" />
                      )}
                    </td>
                    <td className="px-4 py-2 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        <select
                          value={route.primary}
                          onChange={(e) => setRoute(purpose, 'primary', e.target.value)}
                          aria-label={`${PURPOSE_LABELS[purpose] ?? purpose} primary 프로필`}
                          className={cn(fieldClass, 'h-8 px-2 text-sm')}
                        >
                          {draft.profiles.map((p) => (
                            <option key={p.name} value={p.name}>{p.name}</option>
                          ))}
                        </select>
                        {purpose !== 'embedding' && (
                          <RouteModelInput
                            id={`llm-route-${purpose}-primary`}
                            profile={route.primary}
                            profileDefault={profileModel(route.primary)}
                            value={route.primaryModel ?? ''}
                            onChange={(v) => setRoute(purpose, 'primaryModel', v)}
                            label={`${PURPOSE_LABELS[purpose] ?? purpose} primary 모델`}
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        <select
                          value={route.fallback ?? ''}
                          onChange={(e) => setRoute(purpose, 'fallback', e.target.value)}
                          aria-label={`${PURPOSE_LABELS[purpose] ?? purpose} fallback 프로필`}
                          className={cn(fieldClass, 'h-8 px-2 text-sm')}
                        >
                          <option value="">(없음)</option>
                          {draft.profiles.map((p) => (
                            <option key={p.name} value={p.name}>{p.name}</option>
                          ))}
                        </select>
                        {purpose !== 'embedding' && route.fallback && (
                          <RouteModelInput
                            id={`llm-route-${purpose}-fallback`}
                            profile={route.fallback}
                            profileDefault={profileModel(route.fallback)}
                            value={route.fallbackModel ?? ''}
                            onChange={(v) => setRoute(purpose, 'fallbackModel', v)}
                            label={`${PURPOSE_LABELS[purpose] ?? purpose} fallback 모델`}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {saveBar('라우팅 저장')}
      </MacCard>

      {/* ── 일반 설정 ── */}
      <MacCard title="분석기 · 언어 · 임베딩" bodyPadding="p-0">
        <div className="divide-y divide-border">
          <div className="px-4 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-1">
              <p className="text-sm">장애 분석 백엔드</p>
              <InfoHint label="장애 분석 백엔드" text="AI 장애 분석(수동 + K8S 이벤트 자동 분석)이 사용할 분석기. LLM 분석을 켜기 전에 프로필 연결을 먼저 확인하세요." />
            </div>
            <select
              value={draft.analyzerBackend}
              onChange={(e) => setDraft({ ...draft, analyzerBackend: e.target.value as LlmSettings['analyzerBackend'] })}
              aria-label="장애 분석 백엔드"
              className={cn(fieldClass, 'h-8 px-2 text-sm')}
            >
              {Object.entries(ANALYZER_LABELS).map(([v, label]) => (
                <option key={v} value={v}>{label}</option>
              ))}
            </select>
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-1">
              <p className="text-sm">응답 언어</p>
              <InfoHint label="응답 언어" text="시스템 프롬프트 언어 — 챗봇/분석/요약 응답 언어의 기본값" />
            </div>
            <select
              value={draft.language}
              onChange={(e) => setDraft({ ...draft, language: e.target.value as LlmSettings['language'] })}
              aria-label="응답 언어"
              className={cn(fieldClass, 'h-8 px-2 text-sm')}
            >
              <option value="ko">한국어</option>
              <option value="en">English</option>
            </select>
          </div>
          <div className="px-4 py-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-1">
                <p className="text-sm">임베딩 모델</p>
                <InfoHint label="임베딩 모델" text="유사 업무/가이드 검색용 임베딩 모델 (768차원)" />
              </div>
              <input
                value={draft.embeddingModel}
                onChange={(e) => setDraft({ ...draft, embeddingModel: e.target.value })}
                aria-label="임베딩 모델"
                className={cn(fieldClass, 'h-8 px-3 text-sm w-56')}
              />
            </div>
            {settingsResp?.data.embeddingModel !== draft.embeddingModel && (
              <p className="mt-2 text-xs text-status-warning flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                임베딩 모델을 바꾸면 기존 저장 임베딩과 비교할 수 없어 전체 재계산이 필요합니다.
              </p>
            )}
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-1">
              <p className="text-sm">근거 검색 방식</p>
              <InfoHint label="근거 검색 방식" text="챗봇·장애 분석·AI 진단이 사내 지식(가이드·업무·운영 노트·LLM 위키)에서 근거를 찾는 방식. 하이브리드는 의미가 비슷한 문서(벡터)와 같은 단어가 든 문서(키워드 — 명령어·오류 이름에 강함)를 순위로 합친다. 임베딩 서버가 꺼져 있어도 키워드로 찾는다." />
            </div>
            <select
              value={rag.mode}
              onChange={(e) => setRag({ mode: e.target.value as LlmRagMode })}
              aria-label="근거 검색 방식"
              className={cn(fieldClass, 'h-8 px-2 text-sm')}
            >
              {(Object.keys(RAG_MODE_LABELS) as LlmRagMode[]).map((m) => (
                <option key={m} value={m}>{RAG_MODE_LABELS[m]}</option>
              ))}
            </select>
          </div>
          <label className="px-4 py-3 flex items-center justify-between gap-4 cursor-pointer">
            <span className="flex items-center gap-1">
              <span className="text-sm">이어지는 질문 재작성</span>
              <InfoHint label="이어지는 질문 재작성" text="챗봇에서 「그거 왜 그래?」 같은 이어지는 질문을 이전 대화로 완결된 검색어로 바꿔 근거를 찾는다. 대화 기록이 있을 때만 「질문 재작성」 용도의 LLM 을 한 번 더 부른다." />
            </span>
            <input type="checkbox" checked={rag.queryRewrite} onChange={(e) => setRag({ queryRewrite: e.target.checked })}
              aria-label="이어지는 질문 재작성" className="h-4 w-4 accent-primary" />
          </label>
          <label className="px-4 py-3 flex items-center justify-between gap-4 cursor-pointer">
            <span className="flex items-center gap-1">
              <span className="text-sm">검색 결과 재순위</span>
              <InfoHint label="검색 결과 재순위" text="후보를 넉넉히 뽑아 「검색 재순위」 용도의 LLM 이 질문과 관련 깊은 순으로 다시 고른다. 근거가 더 정확해지지만 응답이 한 번 더 늦어진다." />
            </span>
            <input type="checkbox" checked={rag.rerank} onChange={(e) => setRag({ rerank: e.target.checked })}
              aria-label="검색 결과 재순위" className="h-4 w-4 accent-primary" />
          </label>
          <label className="px-4 py-3 flex items-center justify-between gap-4 cursor-pointer">
            <span className="flex items-center gap-1">
              <span className="text-sm">긴 대화 요약 기억</span>
              <InfoHint label="긴 대화 요약 기억" text="챗봇은 최근 12개 메시지만 기억한다. 켜면 그보다 오래된 대화를 LLM 이 요약해 두고 함께 넘긴다(메시지 6개가 쌓일 때마다 한 번 요약)." />
            </span>
            <input type="checkbox" checked={draft.chatMemory?.summarize ?? false}
              onChange={(e) => setDraft({ ...draft, chatMemory: { summarize: e.target.checked } })}
              aria-label="긴 대화 요약 기억" className="h-4 w-4 accent-primary" />
          </label>
        </div>
        {saveBar('일반 설정 저장')}
      </MacCard>

      {/* ── K8S 이벤트 자동 분석 범위 ── */}
      <AnalysisScopePanel />

      {/* ── LLM OPS (AI 진단·운영 점검 리포트·위키 환류) ── */}
      <LlmOpsSettingsSection />

      {/* ── API 키 (자격증명) ── */}
      <MacCard
        title="API 키 (자격증명)"
        titleExtra={<InfoHint label="API 키" text="사내 LLM 서비스의 API 키를 암호화 저장한다. 프로필에서 credential:<이름> 으로 참조한다. 키 원문은 다시 표시되지 않는다." />}
        bodyPadding="p-0"
        actions={
          <button
            type="button"
            onClick={() => { setCredName(''); setCredKey(''); setCredModalOpen(true); }}
            className="flex h-7 items-center gap-1 px-2.5 rounded-xl text-xs font-medium bg-primary text-primary-foreground hover:opacity-90 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> 키 등록
          </button>
        }
      >
        {(credentials ?? []).length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted-foreground">등록된 키가 없습니다.</p>
        ) : (
          <div className="divide-y divide-border">
            {(credentials ?? []).map((c) => (
              <div key={c.name} className="px-4 py-2.5 flex items-center gap-3">
                <KeyRound className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="text-sm font-medium">{c.name}</span>
                <span className="text-xs text-muted-foreground font-mono">{c.hint}</span>
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await deleteCredMut.mutateAsync(c.name);
                      toast.success('삭제됨', `자격증명 '${c.name}' 을 삭제했습니다.`);
                    } catch (e) {
                      toast.error('삭제 실패', formatApiError(e));
                    }
                  }}
                  title="삭제"
                  aria-label={`자격증명 ${c.name} 삭제`}
                  className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground hover:text-status-critical"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </MacCard>

      {/* ── 사용량 (최근 24h) ── */}
      <MacCard
        title="LLM 사용량 (최근 24시간)"
        titleExtra={<InfoHint label="LLM 사용량" text="프로필 × 용도별 호출량·오류·평균 지연. 분석 범위를 넓히기 전에 부하를 확인한다." />}
        bodyPadding="p-0"
      >
        {usageSummary.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted-foreground flex items-center gap-2">
            <Activity className="w-4 h-4" /> 아직 집계된 호출이 없습니다.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground border-b border-border">
                  <th className="text-left px-4 py-2 font-medium">프로필</th>
                  <th className="text-left px-4 py-2 font-medium">용도</th>
                  <th className="text-right px-4 py-2 font-medium">호출</th>
                  <th className="text-right px-4 py-2 font-medium">오류</th>
                  <th className="text-right px-4 py-2 font-medium">평균 지연</th>
                  <th className="text-right px-4 py-2 font-medium">토큰</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {usageSummary.map((row) => (
                  <tr key={`${row.profile}-${row.purpose}`}>
                    <td className="px-4 py-2">{row.profile}</td>
                    <td className="px-4 py-2">{PURPOSE_LABELS[row.purpose] ?? row.purpose}</td>
                    <td className="px-4 py-2 text-right">{row.count.toLocaleString()}</td>
                    <td className={`px-4 py-2 text-right ${row.errors > 0 ? 'text-status-critical' : ''}`}>
                      {row.errors.toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-right">{row.avgLatency.toLocaleString()}ms</td>
                    <td className="px-4 py-2 text-right">{row.tokens.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MacCard>

      {/* ── 프로필 편집 모달 ── */}
      {editing && (
        <ProfileEditModal
          profile={editing}
          isNew={editingOriginalName === null}
          credentials={(credentials ?? []).map((c) => c.name)}
          onCancel={() => { setEditing(null); setEditingOriginalName(null); }}
          onSave={upsertProfile}
        />
      )}

      {/* ── 자격증명 등록 모달 ── */}
      {credModalOpen && (
        <div ref={credModalRef} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="dialog" aria-modal="true" aria-label="API 키 등록">
          <div className="bg-card border border-border rounded-md shadow-lg w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-semibold flex items-center gap-2"><KeyRound className="w-4 h-4" /> API 키 등록</h3>
            <div className="space-y-3">
              <label className="block text-xs text-muted-foreground">
                이름 (프로필에서 credential:이름 으로 참조)
                <input
                  value={credName}
                  onChange={(e) => setCredName(e.target.value)}
                  placeholder="internal-llm-key"
                  className={cn(fieldClass, 'h-8 mt-1 w-full px-3 text-sm')}
                />
              </label>
              <label className="block text-xs text-muted-foreground">
                API 키
                <input
                  value={credKey}
                  onChange={(e) => setCredKey(e.target.value)}
                  type="password"
                  placeholder="sk-…"
                  className={cn(fieldClass, 'h-8 mt-1 w-full px-3 text-sm font-mono')}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCredModalOpen(false)}
                className="px-3 py-1.5 rounded-xl text-sm text-muted-foreground hover:bg-secondary"
              >
                취소
              </button>
              <button
                type="button"
                disabled={!credName.trim() || !credKey.trim() || createCredMut.isPending}
                onClick={async () => {
                  try {
                    await createCredMut.mutateAsync({ name: credName.trim(), apiKey: credKey.trim() });
                    toast.success('등록됨', `자격증명 '${credName.trim()}' 을 저장했습니다.`);
                    setCredModalOpen(false);
                  } catch (e) {
                    toast.error('등록 실패', formatApiError(e));
                  }
                }}
                className="inline-flex items-center h-8 px-3 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                저장
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="프로필 삭제"
        description={`프로필 '${deleteTarget ?? ''}' 을 삭제할까요? 이 프로필을 fallback 으로 쓰는 라우팅은 (없음) 으로 바뀝니다.`}
        confirmLabel="삭제"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) removeProfile(deleteTarget);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
