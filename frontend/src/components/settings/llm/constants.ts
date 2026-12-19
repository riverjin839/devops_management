import type { LlmProfile, LlmRagMode, LlmRagSettings } from '@/types';

// axios 인터셉터가 응답 키를 camelCase 로 변환하므로 purpose 키도 camelCase 로 다룬다
// (요청 시 자동으로 snake_case 로 역변환되어 백엔드 PURPOSES 와 일치).
export const PURPOSE_LABELS: Record<string, string> = {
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

export const RAG_MODE_LABELS: Record<LlmRagMode, string> = {
  hybrid: '하이브리드 (벡터 + 키워드)',
  vector: '벡터만',
  keyword: '키워드만',
};

export const DEFAULT_RAG: LlmRagSettings = { mode: 'hybrid', queryRewrite: true, rerank: false };

/** 저장된 설정과 편집 중 값이 다른가 — 키 순서와 무관하게 비교한다. */
export function stableJson(v: unknown): string {
  return JSON.stringify(v, (_k, val: unknown) => (val && typeof val === 'object' && !Array.isArray(val)
    ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
    : val));
}

export const ANALYZER_LABELS: Record<string, string> = {
  rule_based: '규칙 기반 (LLM 미사용)',
  local_llm: 'LLM 분석 (라우팅된 프로필 사용)',
  claude: 'Claude (외부망 전용)',
};

export const EMPTY_PROFILE: LlmProfile = {
  name: '',
  provider: 'openai_compat',
  baseUrl: '',
  model: '',
  apiKeyRef: '',
  timeoutSeconds: 120,
  maxConcurrency: 2,
  enabled: true,
};
