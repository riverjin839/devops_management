import { Link } from 'react-router-dom';
import { BookOpen, ExternalLink, FileText, StickyNote, Share2, Library, FileCode } from 'lucide-react';
import { InfoHint } from '@/components/common/InfoHint';
import type { RagCitation } from '@/types';

const SOURCE_META: Record<RagCitation['sourceType'], { label: string; icon: typeof BookOpen }> = {
  work_guide: { label: '작업 가이드', icon: BookOpen },
  work_item: { label: '업무 이력', icon: FileText },
  ops_note: { label: '운영 노트', icon: StickyNote },
  ontology_event: { label: '구성변경 영향분석', icon: Share2 },
  wiki_page: { label: 'LLM 위키', icon: Library },
  wiki_chunk: { label: '내부 문서', icon: FileCode },
};

/**
 * RAG 근거 인용 목록 — AI 분석/챗 응답의 출처를 클릭 가능한 사내 딥링크로 렌더.
 * AlertAnalysisPanel 과 AgentChat 이 공용으로 사용한다.
 */
export function CitationList({ citations, searchQuery }: { citations: RagCitation[]; searchQuery?: string }) {
  if (!citations?.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground flex items-center gap-1">
        근거 자료
        {searchQuery && <InfoHint label="검색어" text={`이어지는 질문을 다시 써서 찾았다: ${searchQuery}`} />}
      </p>
      <ol className="space-y-1">
        {citations.map((c, i) => {
          const meta = SOURCE_META[c.sourceType] ?? SOURCE_META.work_guide;
          const Icon = meta.icon;
          return (
            <li key={`${c.sourceType}-${c.refId}`} className="text-xs">
              <Link
                to={c.route}
                className="inline-flex items-start gap-1.5 text-primary hover:underline"
                title={c.snippet}
              >
                <span className="shrink-0 text-muted-foreground">[{i + 1}]</span>
                <Icon className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
                <span>
                  {c.title}
                  <span className="text-muted-foreground">
                    {' '}· {meta.label} · {c.match === 'keyword'
                      ? '키워드 일치'
                      : `유사도 ${(c.similarity * 100).toFixed(0)}%${c.match === 'both' ? ' · 키워드 일치' : ''}`}
                  </span>
                </span>
              </Link>
              {c.url && (
                <a href={c.url} target="_blank" rel="noreferrer noopener"
                  className="ml-1.5 inline-flex items-center gap-0.5 text-muted-foreground hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring rounded"
                  title="원문 열기" aria-label={`${c.title} 원문 열기`}>
                  <ExternalLink className="w-3 h-3" aria-hidden /> 원문
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
