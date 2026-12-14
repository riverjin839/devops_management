import { useEffect, useMemo, useState } from 'react';
import {
  Bot, Plus, Trash2, Pencil, Loader2, PlugZap, KeyRound, RefreshCw,
  AlertTriangle, Activity, Radar, Stethoscope, X,
} from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { LlmOpsSettingsSection } from './LlmOpsSettingsSection';
import { useToast, ConfirmDialog, InfoHint, LoadingState, RunLogPanel } from '@/components/common';
import { useModalA11y } from '@/components/common/useModalA11y';
import { llmApi } from '@/services/api';
import { formatApiError, cn } from '@/lib/utils';
import { useRunLog, streamLogged, type RunLogEntry } from '@/hooks/useRunLog';
import { useLogPref } from '@/hooks/useLogPref';
import {
  useLlmSettings, useUpdateLlmSettings, useLlmHealth, useLlmUsage,
  useLlmCredentials, useCreateLlmCredential, useDeleteLlmCredential,
  useLlmProfileModels, useLlmAnalysisScope, useUpdateLlmAnalysisScope,
} from '@/hooks/useLlmSettings';
import { useClusters } from '@/hooks/useCluster';
import type {
  LlmAnalysisScope, LlmAnalysisScopeRule, LlmDiagnoseResult, LlmExtraHeader, LlmHealthEntry, LlmProfile, LlmRagMode,
  LlmRagSettings, LlmRoute, LlmSettings, LlmTestResult,
} from '@/types';
import { fieldClass } from '@/components/ui/input';

// axios 인터셉터가 응답 키를 camelCase 로 변환하므로 purpose 키도 camelCase 로 다룬다
// (요청 시 자동으로 snake_case 로 역변환되어 백엔드 PURPOSES 와 일치).
const PURPOSE_LABELS: Record<string, string> = {
  chat: 'AI 챗봇',
  incidentAnalysis: '장애 분석',
  reviewSummary: '점검 리뷰/요약',
  archDoc: '아키텍처 문서',
  trends: '기술 트렌드 요약',
  opsFindings: 'AI 진단 (이슈·조치 가이드)',
  opsDailyReport: '운영 점검 리포트',
  wikiCompile: 'LLM 위키 페이지 작성',
  queryRewrite: '질문 재작성 (이어지는 질문 → 검색어)',
  rerank: '검색 재순위',
  embedding: '임베딩 (유사 검색)',
};

const RAG_MODE_LABELS: Record<LlmRagMode, string> = {
  hybrid: '하이브리드 (벡터 + 키워드)',
  vector: '벡터만',
  keyword: '키워드만',
};

const DEFAULT_RAG: LlmRagSettings = { mode: 'hybrid', queryRewrite: true, rerank: false };

/** 저장된 설정과 편집 중 값이 다른가 — 키 순서와 무관하게 비교한다. */
function stableJson(v: unknown): string {
  return JSON.stringify(v, (_k, val: unknown) => (val && typeof val === 'object' && !Array.isArray(val)
    ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
    : val));
}

const ANALYZER_LABELS: Record<string, string> = {
  rule_based: '규칙 기반 (LLM 미사용)',
  local_llm: 'LLM 분석 (라우팅된 프로필 사용)',
  claude: 'Claude (외부망 전용)',
};

const EMPTY_PROFILE: LlmProfile = {
  name: '',
  provider: 'openai_compat',
  baseUrl: '',
  model: '',
  apiKeyRef: '',
  timeoutSeconds: 120,
  maxConcurrency: 2,
  enabled: true,
};

/**
 * Settings → AI/LLM 탭 — 폐쇄망 LLM 이중 운용(사내 LLM + 인클러스터 Ollama)의
 * 운영자 편집 화면. 프로필(엔드포인트) CRUD, 용도별 라우팅, 분석기 선택,
 * API 키(암호화 저장) 관리, 알람 자동 분석 범위, health/사용량 가시화를 담당한다.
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
  const [showDiagLog, setShowDiagLog] = useLogPref('llm-diagnose');
  const [diagResult, setDiagResult] = useState<LlmDiagnoseResult | null>(null);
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
    setDiagResult(null);
    const res = await streamLogged<LlmDiagnoseResult>(diagLog, {
      title: `${name} 연결 진단`,
      first: `${name} 프로필 연결 진단 시작`,
      url: llmApi.diagnoseStreamUrl(),
      body: { profile: name },
      summarize: (r): RunLogEntry[] => {
        const fails = r.checks.filter((c) => c.status === 'fail').length;
        const warns = r.checks.filter((c) => c.status === 'warn').length;
        return [[fails ? 'error' : warns ? 'warn' : 'info', `단계 ${r.checks.length} · 실패 ${fails} · 확인 필요 ${warns}`]];
      },
    });
    if (res.ok) {
      setDiagResult(res.data);
      if (res.data.ok) toast.success('진단 완료', `${name}: 챗봇이 응답할 수 있습니다.`);
      else toast.error('진단 실패', `${name}: 실행 로그에서 막힌 단계를 확인하세요.`);
    } else if (!res.aborted) {
      toast.error('진단 실행 실패', formatApiError(res.error));
    }
  };

  // 진단이 찾아낸 실제 모델명으로 프로필을 고친다(자동 해석 재시도 없이 바로 호출되게).
  const applyResolvedModel = () => {
    if (!diagResult?.resolvedModel) return;
    const target = diagResult.resolvedModel;
    void save({
      ...draft,
      profiles: draft.profiles.map((p) => (p.name === diagResult.profile ? { ...p, model: target } : p)),
    });
    setDiagResult({ ...diagResult, model: target });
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
                {diagLog.running && diagLog.title === `${p.name} 연결 진단`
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
        {(diagLog.running || diagLog.lines.length > 0) && (
          <div className="px-4 py-3 border-t border-border">
            <RunLogPanel
              run={diagLog}
              show={showDiagLog}
              onShowChange={setShowDiagLog}
              actions={
                diagResult?.resolvedModel && diagResult.resolvedModel !== diagResult.model ? (
                  <button
                    type="button"
                    onClick={applyResolvedModel}
                    disabled={updateMut.isPending}
                    title={`프로필 모델명을 '${diagResult.resolvedModel}' 로 저장`}
                    className="inline-flex items-center h-7 text-xs px-2 rounded-xl border border-border bg-background hover:bg-secondary disabled:opacity-50"
                  >
                    모델명을 {diagResult.resolvedModel} 로 저장
                  </button>
                ) : undefined
              }
            />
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
              <InfoHint label="장애 분석 백엔드" text="AI 장애 분석(수동 + 알람 자동 분석)이 사용할 분석기. LLM 분석을 켜기 전에 프로필 연결을 먼저 확인하세요." />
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

      {/* ── 알람 자동 분석 범위 ── */}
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

// ── 알람 자동 분석 범위 패널 ────────────────────────────────────────────

const EMPTY_RULE: Omit<LlmAnalysisScopeRule, 'id'> = {
  priority: 100,
  enabled: true,
  sources: ['alert', 'k8s_event'],
  clusterId: null,
  namespacePattern: '*',
  alertnamePattern: '*',
  severityMin: 'warning',
  maxPerHour: 10,
  notifyAnalysis: false,
  includeLogs: false,
};

function AnalysisScopePanel() {
  const toast = useToast();
  const { data: scope } = useLlmAnalysisScope();
  const updateMut = useUpdateLlmAnalysisScope();
  const { data: clusters } = useClusters();
  const [draft, setDraft] = useState<LlmAnalysisScope | null>(null);

  useEffect(() => {
    if (scope && draft === null) setDraft(scope);
  }, [scope, draft]);

  if (!draft) {
    return (
      <LoadingState compact />
    );
  }

  const save = async (next: LlmAnalysisScope) => {
    try {
      const res = await updateMut.mutateAsync(next);
      setDraft(res.data);
      if (res.warnings?.length) {
        res.warnings.forEach((w) => toast.warning('저장됨 (주의)', w));
      } else {
        toast.success('저장됨', '자동 분석 범위가 저장되었습니다. (반영까지 최대 1분)');
      }
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };

  const setRule = (idx: number, patch: Partial<LlmAnalysisScopeRule>) => {
    const rules = draft.rules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    setDraft({ ...draft, rules });
  };

  const toggleRuleSource = (idx: number, source: 'alert' | 'k8s_event') => {
    const rule = draft.rules[idx];
    const has = rule.sources.includes(source);
    // 최소 1개는 항상 선택돼 있어야 한다 — 둘 다 해제하면 어느 쪽에도 적용되지 않아
    // 규칙이 조용히 죽은 것처럼 보이므로, 마지막 하나는 해제되지 않게 막는다.
    if (has && rule.sources.length <= 1) return;
    const sources = has ? rule.sources.filter((s) => s !== source) : [...rule.sources, source];
    setRule(idx, { sources });
  };

  return (
    <MacCard
      title="자동 분석 범위 (알람 · K8S 이벤트)"
      titleExtra={<InfoHint label="자동 분석 범위" text="알람 또는 K8S 이벤트(kubewatch) 수신 시 규칙(소스·클러스터·네임스페이스·알람명·reason·심각도)에 매칭되면 AI 분석을 자동 실행한다. 규칙은 priority 오름차순 first-match, 같은 대상은 디바운스로 중복 분석되지 않는다. 시간당 상한·디바운스로 부하를 제한하며, 사용량 표를 보면서 점진적으로 넓힌다." />}
      bodyPadding="p-0"
      actions={
        <label className="flex items-center gap-2 text-sm shrink-0">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            className="rounded"
          />
          자동 분석 활성화
        </label>
      }
    >

      <div className="px-4 py-3 flex flex-wrap items-center gap-4 border-b border-border text-sm">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          디바운스(초)
          <input
            type="number" min={0} max={86400}
            value={draft.debounceSeconds}
            onChange={(e) => setDraft({ ...draft, debounceSeconds: Number(e.target.value) || 0 })}
            className={cn(fieldClass, 'w-24 h-8 px-2 text-sm')}
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          전역 시간당 최대 분석
          <input
            type="number" min={1} max={1000}
            value={draft.globalMaxPerHour}
            onChange={(e) => setDraft({ ...draft, globalMaxPerHour: Number(e.target.value) || 1 })}
            className={cn(fieldClass, 'w-24 h-8 px-2 text-sm')}
          />
        </label>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setDraft({
            ...draft,
            rules: [...draft.rules, { ...EMPTY_RULE, id: `r${Date.now().toString(36)}` }],
          })}
          className="h-7 flex items-center gap-1 px-2.5 rounded-xl text-xs font-medium bg-secondary border border-border hover:bg-muted"
        >
          <Plus className="w-3.5 h-3.5" /> 규칙 추가
        </button>
      </div>

      {draft.rules.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground flex items-center gap-2">
          <Radar className="w-4 h-4" /> 규칙이 없습니다 — 활성화해도 아무 알람도 분석되지 않습니다.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground border-b border-border">
                <th className="text-left px-3 py-2 font-medium">on</th>
                <th className="text-left px-3 py-2 font-medium">우선순위</th>
                <th className="text-left px-3 py-2 font-medium">소스</th>
                <th className="text-left px-3 py-2 font-medium">클러스터</th>
                <th className="text-left px-3 py-2 font-medium">네임스페이스</th>
                <th className="text-left px-3 py-2 font-medium" title="K8S 이벤트는 reason 필드에 매칭">알람명/Reason 패턴</th>
                <th className="text-left px-3 py-2 font-medium">심각도≥</th>
                <th className="text-left px-3 py-2 font-medium">시간당</th>
                <th className="text-left px-3 py-2 font-medium">로그</th>
                <th className="text-left px-3 py-2 font-medium">알림</th>
                <th className="px-3 py-2">
                  <span className="sr-only">삭제</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {draft.rules.map((rule, idx) => (
                <tr key={rule.id}>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox" checked={rule.enabled}
                      onChange={(e) => setRule(idx, { enabled: e.target.checked })}
                      aria-label="규칙 활성화" className="rounded"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number" value={rule.priority}
                      onChange={(e) => setRule(idx, { priority: Number(e.target.value) || 100 })}
                      aria-label="우선순위"
                      className={cn(fieldClass, 'w-16 h-7 px-2 text-sm')}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <label className="flex items-center gap-1.5 whitespace-nowrap text-xs">
                      <input
                        type="checkbox" checked={rule.sources.includes('alert')}
                        onChange={() => toggleRuleSource(idx, 'alert')}
                        aria-label="알람 소스 적용" className="rounded"
                      />
                      알람
                    </label>
                    <label className="flex items-center gap-1.5 whitespace-nowrap text-xs">
                      <input
                        type="checkbox" checked={rule.sources.includes('k8s_event')}
                        onChange={() => toggleRuleSource(idx, 'k8s_event')}
                        aria-label="K8S 이벤트 소스 적용" className="rounded"
                      />
                      K8S 이벤트
                    </label>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={rule.clusterId ?? ''}
                      onChange={(e) => setRule(idx, { clusterId: e.target.value || null })}
                      aria-label="클러스터"
                      className={cn(fieldClass, 'h-7 px-2 text-sm max-w-[140px]')}
                    >
                      <option value="">(전체)</option>
                      {(clusters ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      value={rule.namespacePattern}
                      onChange={(e) => setRule(idx, { namespacePattern: e.target.value })}
                      aria-label="네임스페이스 패턴" placeholder="prod-*"
                      className={cn(fieldClass, 'w-24 h-7 px-2 text-sm font-mono')}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      value={rule.alertnamePattern}
                      onChange={(e) => setRule(idx, { alertnamePattern: e.target.value })}
                      aria-label="알람명 패턴" placeholder="KubePod*"
                      className={cn(fieldClass, 'w-28 h-7 px-2 text-sm font-mono')}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={rule.severityMin}
                      onChange={(e) => setRule(idx, { severityMin: e.target.value as LlmAnalysisScopeRule['severityMin'] })}
                      aria-label="최소 심각도"
                      className={cn(fieldClass, 'h-7 px-2 text-sm')}
                    >
                      <option value="info">info</option>
                      <option value="warning">warning</option>
                      <option value="critical">critical</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number" min={1} value={rule.maxPerHour}
                      onChange={(e) => setRule(idx, { maxPerHour: Number(e.target.value) || 1 })}
                      aria-label="시간당 최대"
                      className={cn(fieldClass, 'w-16 h-7 px-2 text-sm')}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox" checked={rule.includeLogs}
                      onChange={(e) => setRule(idx, { includeLogs: e.target.checked })}
                      aria-label="파드 로그 포함" title="분석 시 파드 로그 수집 (read-only)"
                      className="rounded"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox" checked={rule.notifyAnalysis}
                      onChange={(e) => setRule(idx, { notifyAnalysis: e.target.checked })}
                      aria-label="분석 완료 알림" title="분석 완료 시 인앱 알림 발송"
                      className="rounded"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, rules: draft.rules.filter((_, i) => i !== idx) })}
                      title="규칙 삭제" aria-label="규칙 삭제"
                      className="p-1 rounded-xl hover:bg-secondary text-muted-foreground hover:text-status-critical"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="px-4 py-3 border-t border-border flex justify-end">
        <button
          type="button"
          onClick={() => save(draft)}
          disabled={updateMut.isPending}
          className="flex h-8 items-center gap-1.5 px-4 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          {updateMut.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          분석 범위 저장
        </button>
      </div>
    </MacCard>
  );
}

// ── 라우팅 표의 용도별 모델 입력 ─────────────────────────────────────────
// 후보는 그 프로필의 /v1/models(LiteLLM 이면 model_list 별칭). 목록에 없는 이름도 직접 입력할 수 있다.

function RouteModelInput({
  id, profile, profileDefault, value, onChange, label,
}: {
  id: string;
  profile: string;
  profileDefault: string;
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const { data } = useLlmProfileModels(profile, true);
  const models = data?.data ?? [];
  const missing = !value && !profileDefault;
  return (
    <div className="min-w-0">
      <input
        list={`${id}-models`}
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        placeholder={profileDefault ? `기본: ${profileDefault}` : '모델 선택'}
        aria-label={label}
        title={data?.error ? `모델 목록 조회 실패: ${data.error}` : label}
        className={cn(fieldClass, 'w-48 px-2 text-sm font-mono h-8', missing ? 'border-destructive' : 'border-border')}
      />
      <datalist id={`${id}-models`}>
        {models.map((m) => <option key={m} value={m}>{m}</option>)}
      </datalist>
      {missing && <p className="mt-0.5 text-xs text-status-critical">모델을 골라야 합니다</p>}
    </div>
  );
}

// ── 게이트웨이 고급 옵션 ────────────────────────────────────────────────
// GPU 클러스터의 모델 서버를 Gateway API HTTPRoute 로 노출한 경우, DNS·포트는 열려도
// 경로(prefix/URLRewrite)·Host 매칭·사내 CA·프록시·인증 헤더 형태 때문에 HTTP 단계에서 막힌다.
// 코드 수정 없이 화면에서 맞출 수 있게 노출한다(UI-First). 진단 로그가 어느 옵션을 볼지 알려준다.

function GatewayOptionsFields({
  form, setForm,
}: {
  form: LlmProfile;
  setForm: (p: LlmProfile) => void;
}) {
  const headers = form.extraHeaders ?? [];
  const setHeaders = (next: LlmExtraHeader[]) => setForm({ ...form, extraHeaders: next });
  const inputCls = cn(fieldClass, 'h-8 mt-1 w-full px-3 text-sm font-mono');
  const helpCls = 'mt-0.5 block text-xs text-faint';
  const isOpenAi = form.provider === 'openai_compat';

  return (
    <div className="mt-3 grid grid-cols-2 gap-3">
      {isOpenAi && (
        <label className="block text-xs text-muted-foreground col-span-2">
          API 경로
          <input
            value={form.apiPath ?? '/v1'}
            onChange={(e) => setForm({ ...form, apiPath: e.target.value })}
            placeholder="/v1"
            className={inputCls}
          />
          <span className={helpCls}>
            엔드포인트 URL 뒤에 붙는 OpenAI 호환 접두사. 호출 URL = URL + API 경로 + /models·/chat/completions.
            URL 이 이미 /v1 로 끝나면 중복으로 붙이지 않는다. 게이트웨이가 경로를 다시 쓴다면 비운다.
          </span>
        </label>
      )}
      <label className="block text-xs text-muted-foreground col-span-2">
        Host 헤더
        <input
          value={form.hostHeader ?? ''}
          onChange={(e) => setForm({ ...form, hostHeader: e.target.value })}
          placeholder="qwen3.llm.gpu.example.internal"
          className={inputCls}
        />
        <span className={helpCls}>
          Gateway IP 나 다른 이름으로 붙을 때 HTTPRoute 의 hostnames 값을 넣는다. 비우면 URL 의 호스트를 쓴다.
        </span>
      </label>
      <label className="flex items-center gap-2 text-sm col-span-1">
        <input
          type="checkbox"
          checked={form.tlsVerify ?? true}
          onChange={(e) => setForm({ ...form, tlsVerify: e.target.checked })}
          className="rounded"
        />
        TLS 인증서 검증
      </label>
      <label className="flex items-center gap-2 text-sm col-span-1">
        <input
          type="checkbox"
          checked={form.useEnvProxy ?? true}
          onChange={(e) => setForm({ ...form, useEnvProxy: e.target.checked })}
          className="rounded"
        />
        환경 프록시 사용
      </label>
      <span className={`${helpCls} col-span-2 -mt-2`}>
        검증을 끄는 것은 임시 조치다 — 사내 CA 는 아래 CA 번들 경로로 지정한다. 프록시는 파드의 HTTP(S)_PROXY·NO_PROXY 를
        따른다. 내부 GPU 게이트웨이가 프록시 밖이면 끈다.
      </span>
      <label className="block text-xs text-muted-foreground col-span-2">
        CA 번들 경로
        <input
          value={form.caBundle ?? ''}
          onChange={(e) => setForm({ ...form, caBundle: e.target.value })}
          placeholder="/etc/ssl/certs/corp-ca.pem"
          disabled={form.tlsVerify === false}
          className={`${inputCls} disabled:opacity-50`}
        />
        <span className={helpCls}>backend·celery 파드 안 경로(Secret/ConfigMap 마운트). 비우면 기본 CA 를 쓴다.</span>
      </label>
      <label className="block text-xs text-muted-foreground col-span-1">
        인증 헤더 이름
        <input
          value={form.authHeader ?? 'Authorization'}
          onChange={(e) => setForm({ ...form, authHeader: e.target.value })}
          placeholder="Authorization"
          className={inputCls}
        />
      </label>
      <label className="block text-xs text-muted-foreground col-span-1">
        인증 스킴
        <input
          value={form.authScheme ?? 'Bearer'}
          onChange={(e) => setForm({ ...form, authScheme: e.target.value })}
          placeholder="Bearer"
          className={inputCls}
        />
      </label>
      <span className={`${helpCls} col-span-2 -mt-2`}>
        API 키가 있을 때만 붙는다. 게이트웨이가 api-key: 키 형태를 요구하면 이름을 api-key, 스킴을 비운다.
      </span>
      <div className="col-span-2">
        <p className="text-xs text-muted-foreground">추가 헤더</p>
        <span className={helpCls}>HTTPRoute 헤더 매칭(x-model 등)용. 비밀 값은 넣지 않는다 — 키는 위 'API 키' 로만.</span>
        <div className="mt-1 space-y-1.5">
          {headers.map((h, i) => (
            <div key={i} className="flex gap-2">
              <input
                value={h.name}
                onChange={(e) => setHeaders(headers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                placeholder="x-model"
                aria-label={`추가 헤더 ${i + 1} 이름`}
                className={cn(fieldClass, 'w-2/5 h-8 px-3 text-sm font-mono')}
              />
              <input
                value={h.value}
                onChange={(e) => setHeaders(headers.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                placeholder="qwen3-32b"
                aria-label={`추가 헤더 ${i + 1} 값`}
                className={cn(fieldClass, 'h-8 flex-1 px-3 text-sm font-mono')}
              />
              <button
                type="button"
                onClick={() => setHeaders(headers.filter((_, j) => j !== i))}
                title="헤더 삭제"
                aria-label={`추가 헤더 ${i + 1} 삭제`}
                className="px-2 rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setHeaders([...headers, { name: '', value: '' }])}
            className="h-7 inline-flex items-center gap-1 px-2 rounded-xl text-xs bg-secondary border border-border hover:bg-muted"
          >
            <Plus className="w-3 h-3" /> 헤더 추가
          </button>
        </div>
      </div>
    </div>
  );
}

// ── 프로필 편집 모달 ────────────────────────────────────────────────────

function ProfileEditModal({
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
    <div ref={dialogRef} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="dialog" aria-modal="true" aria-label="LLM 프로필 편집">
      <div className="bg-card border border-border rounded-md shadow-lg w-full max-w-lg p-5 space-y-4 max-h-[85vh] overflow-y-auto">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Bot className="w-4 h-4" /> {isNew ? '프로필 추가' : `프로필 편집 — ${profile.name}`}
        </h3>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-muted-foreground col-span-1">
            이름
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="internal-llm"
              className={cn(fieldClass, 'h-8 mt-1 w-full px-3 text-sm')}
            />
          </label>
          <label className="block text-xs text-muted-foreground col-span-1">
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
          <label className="block text-xs text-muted-foreground col-span-2">
            엔드포인트 URL
            <input
              value={form.baseUrl}
              onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
              placeholder={form.provider === 'ollama' ? 'http://ollama:11434' : 'http://litellm.<namespace>.svc:4000'}
              className="mt-1 w-full bg-secondary border border-border rounded-xl px-3 py-2 text-sm font-mono"
            />
          </label>
          <div className="col-span-2">
            <label className="block text-xs text-muted-foreground">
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

          <label className="block text-xs text-muted-foreground">
            타임아웃 (초)
            <input
              type="number" min={5} max={600}
              value={form.timeoutSeconds}
              onChange={(e) => setForm({ ...form, timeoutSeconds: Number(e.target.value) || 120 })}
              className={cn(fieldClass, 'h-8 mt-1 w-full px-3 text-sm')}
            />
          </label>
          <label className="block text-xs text-muted-foreground">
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
