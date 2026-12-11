import { useCallback, useState } from 'react';
import { useToast } from '@/components/common';
import { useConfluenceDocPull } from '@/hooks/useConfluenceDocs';
import { runLogged, type RunLogEntry, type useRunLog } from '@/hooks/useRunLog';
import type { WorkGuide } from '@/types';

type RunLog = ReturnType<typeof useRunLog>;

/**
 * 「Confluence 에서 다시 가져오기」 흐름 — 게시 안 한 PEP 수정본을 지키는 확인 단계 포함.
 *
 * - 동기화 상태가 `modified` 인 문서는 바로 실행하지 않고 확인 대상(`pending`)으로 둔다.
 *   화면은 `ConfluencePullConfirm` 으로 먼저 게시 / 덮어쓰기 / 취소를 묻는다.
 * - 그 밖의 문서는 바로 실행한다. 서버가 그래도 `conflict` 를 돌려주면(목록이 오래된 경우)
 *   같은 확인 단계로 넘어간다.
 * - 실행 경과는 호출 화면의 실행 로그(`runLog`)에 남긴다.
 */
export function useGuardedPull(runLog: RunLog) {
  const toast = useToast();
  const pullMut = useConfluenceDocPull();
  const [pending, setPending] = useState<WorkGuide | null>(null);
  const [pullingId, setPullingId] = useState<string | null>(null);

  const run = useCallback(async (guide: WorkGuide, force: boolean) => {
    const prevVersion = guide.confluenceVersion;
    setPullingId(guide.id);
    const r = await runLogged(runLog, {
      title: 'Confluence 다시 가져오기',
      first: `「${guide.title}」 — 페이지 ${guide.confluencePageId ?? '?'}(현재 v${prevVersion ?? '?'}) 최신본 가져오기 요청`
        + (force ? ' · PEP 수정본 덮어쓰기 확인됨' : ''),
      fn: () => pullMut.mutateAsync({ guideId: guide.id, force }),
      summarize: (res) => {
        const out: RunLogEntry[] = [];
        if (res.status === 'conflict') {
          out.push(['warn', `중단 · 게시하지 않은 PEP 수정본이 있어 덮어쓰지 않았습니다 — 확인 필요`]);
        } else if (res.status !== 'ok') {
          const soft = res.status === 'partial' || res.status === 'missing';
          out.push([soft ? 'warn' : 'error', `다시 가져오기 실패 · 상태 ${res.status}${res.detail ? ` — ${res.detail}` : ''}`]);
        } else {
          out.push(['info', `갱신 완료 · v${prevVersion ?? '?'} → v${res.version ?? '?'}`]);
        }
        for (const w of res.warnings ?? []) out.push(['warn', `변환 경고 — ${w}`]);
        return out;
      },
    });
    setPullingId(null);
    if (!r.ok) {
      if (!r.aborted) toast.error('다시 가져오기 실패', '실행 로그에서 사유를 확인하세요.');
      return;
    }
    const res = r.data;
    if (res.status === 'conflict' && !force) {
      setPending(guide);
      return;
    }
    if (res.status !== 'ok') {
      toast.error('다시 가져오기 실패', res.detail);
      return;
    }
    setPending(null);
    const warn = res.warnings?.length ? ` · 변환 경고 ${res.warnings.length}건(실행 로그 참고)` : '';
    toast.success('다시 가져옴', `「${guide.title}」 v${res.version ?? '?'} 로 갱신했습니다.${warn}`);
  }, [runLog, pullMut, toast]);

  /** 행·헤더의 「다시 가져오기」 버튼 */
  const start = useCallback((guide: WorkGuide) => {
    if (guide.confluenceSyncStatus === 'modified') setPending(guide);
    else void run(guide, false);
  }, [run]);

  /** 확인 창의 「덮어쓰기」 */
  const overwrite = useCallback(() => {
    if (pending) void run(pending, true);
  }, [pending, run]);

  const cancel = useCallback(() => setPending(null), []);

  return { start, overwrite, cancel, pending, pullingId, busy: pullMut.isPending };
}
