// 수집 모달의 실행 로그 — 기본은 모달 자기 로그, 상위 화면이 `sharedLog` 를 주면 그 로그·「로그 보기」 토글을 함께 쓴다.
// 공유하면 모달을 닫아도 수집 로그가 상위 화면의 로그 패널에 남는다. 상위는 모달이 열린 동안 자기 패널을 숨긴다
// (같은 로그를 보는 패널이 둘이면 「창」 보기에서 창이 두 개 열린다).
import { useRunLog, type RunLog } from '@/hooks/useRunLog';
import { useLogPref } from '@/hooks/useLogPref';

export interface SharedRunLog {
  run: RunLog;
  show: boolean;
  onShowChange: (v: boolean) => void;
}

export function useCollectLog(prefKey: string, shared?: SharedRunLog): SharedRunLog {
  const own = useRunLog();
  const [ownShow, setOwnShow] = useLogPref(prefKey);
  return shared ?? { run: own, show: ownShow, onShowChange: setOwnShow };
}
