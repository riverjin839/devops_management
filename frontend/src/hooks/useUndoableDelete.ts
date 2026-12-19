import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/common/Toast';

const UNDO_MS = 6000;

/**
 * 삭제 되돌리기(D-268): 지우면 목록에서 바로 숨기고 「되돌리기」 토스트를 띄운 뒤, 그 토스트가 닫히는 시점에 서버에서 지운다.
 * 서버 삭제를 토스트 수명에 묶어 둬야 되돌리기 버튼이 보이는 동안은 언제나 되돌릴 수 있다 — 손으로 닫거나 새 토스트에 밀려나면
 * 그때 지운다. 되돌리면 서버는 손대지 않았으므로 항목이 원래 자리로 돌아온다 — 돌아온 행에 `restoredClass(id)` 를 붙이면 제자리에 스며든다.
 * 화면을 떠나면 기다리던 삭제를 바로 보낸다(되돌리기 기회가 사라진 것뿐 삭제는 그대로 이뤄진다).
 */
export function useUndoableDelete<Id extends string | number>(commit: (id: Id) => Promise<void>) {
  const toast = useToast();
  const [hidden, setHidden] = useState<ReadonlySet<Id>>(new Set());
  const [restored, setRestored] = useState<Id | null>(null);
  // 숨겼지만 아직 서버에 보내지 않은 삭제. 되돌리기·전송 중 먼저 온 쪽이 꺼내 간다.
  const pending = useRef(new Set<Id>());
  const commitRef = useRef(commit);
  useEffect(() => { commitRef.current = commit; });

  const unhide = useCallback((id: Id) => {
    setHidden((s) => { const n = new Set(s); n.delete(id); return n; });
  }, []);

  const flush = useCallback(async (id: Id) => {
    if (!pending.current.delete(id)) return;
    try {
      await commitRef.current(id);
    } catch {
      unhide(id); // 서버 삭제가 실패하면 다시 보인다 — 오류 토스트는 commit 이 띄운다.
    }
  }, [unhide]);

  const undo = useCallback((id: Id) => {
    if (!pending.current.delete(id)) return;
    setRestored(id);
    unhide(id);
  }, [unhide]);

  const remove = useCallback((id: Id, name: string) => {
    pending.current.add(id);
    setHidden((s) => new Set(s).add(id));
    toast.show({
      variant: 'info',
      title: `「${name}」 삭제`,
      durationMs: UNDO_MS,
      action: { label: '되돌리기', onClick: () => undo(id) },
      onClose: () => { void flush(id); },
    });
  }, [flush, toast, undo]);

  useEffect(() => {
    const ids = pending.current;
    return () => {
      ids.forEach((id) => { void commitRef.current(id).catch(() => undefined); });
      ids.clear();
    };
  }, []);

  const restoredClass = useCallback((id: Id) => (id === restored ? 'mi-row-enter' : ''), [restored]);
  return { hidden, remove, restoredClass };
}
