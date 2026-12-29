import { useState } from 'react';
import { X, ArrowRight, ChevronRight, Loader2, AlertTriangle } from 'lucide-react';
import { EmptyState, InfoHint, useModalA11y } from '@/components/common';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { cn } from '@/lib/utils';
import { diffFieldLabel, renderDiffValue } from './diffFormat';

export interface DiffRow {
  field: string;
  current: unknown;
  proposed: unknown;
  changed: boolean;
}

interface Props {
  open: boolean;
  clusterName: string;
  diff: DiffRow[];
  warnings: string[];
  applying: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ClusterUpdateDiffDialog({
  open, clusterName, diff, warnings, applying, onCancel, onConfirm,
}: Props) {
  // ESC 닫기(적용 중엔 무시) · 포커스 트랩 · 초점 복원 (공용 훅)
  const dialogRef = useModalA11y(open, () => { if (!applying) onCancel(); });
  const [showSame, setShowSame] = useState(false);

  if (!open) return null;

  const changed = diff.filter((d) => d.changed);
  const unchanged = diff.filter((d) => !d.changed);

  return (
    <div ref={dialogRef} className="fixed inset-0 z-50 flex items-center justify-center" role="dialog" aria-modal="true" aria-label={`재수집 미리보기 — ${clusterName}`}>
      <div className="absolute inset-0 bg-black/50" onClick={() => !applying && onCancel()} />
      <div className="relative bg-card border border-border rounded-xl shadow-2xl w-full max-w-3xl mx-4 overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-3 border-b border-border">
          <h2 className="text-base font-semibold">재수집 미리보기 — {clusterName}</h2>
          <span className="text-xs tabular-nums text-muted-foreground">변경 {changed.length}</span>
          <InfoHint text="적용하면 서버가 한 번 더 수집해 반영한다. 미리보기와 달라진 값은 결과 알림에 따로 표시된다." />
          <span className="flex-1" />
          <button onClick={onCancel} disabled={applying} title="닫기" aria-label="닫기"
            className="p-1 rounded-xl hover:bg-secondary text-muted-foreground disabled:opacity-40">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto">
          {warnings.length > 0 && (
            <ul className="border-b border-border px-5 py-2 text-sm">
              {warnings.map((w, i) => (
                <li key={i} className="flex items-center gap-1.5 text-status-warning">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />{w}
                </li>
              ))}
            </ul>
          )}

          {diff.length > 0 && (
            // 값은 자르지 않는다 — ciliumConfig 같은 긴 값을 tooltip 으로만 보여주면 검토할 수 없다.
            // 칸마다 높이 상한 + 내부 스크롤로 표 전체 높이만 제한한다. 바뀌지 않는 필드는 「변경 없음 N」 한 줄로 접는다.
            <table className="w-full table-fixed border-collapse text-sm">
              <colgroup>
                <col className="w-40" />
                <col />
                <col className="w-8" />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={cn(SHEET_TH, 'pl-5')}>필드</th>
                  <th scope="col" className={SHEET_TH}>지금</th>
                  <th scope="col" className={SHEET_TH}><span className="sr-only">변경 방향</span></th>
                  <th scope="col" className={cn(SHEET_TH, 'pl-0 pr-5')}>수집값</th>
                </tr>
              </thead>
              <tbody>
                {[...changed, ...(showSame ? unchanged : [])].map((d) => (
                  <tr key={d.field} className={cn('align-top', !d.changed && 'text-muted-foreground')}>
                    <td className={cn(SHEET_TD, 'pl-5')}>{diffFieldLabel(d.field)}</td>
                    <td className={SHEET_TD}>
                      <div className="max-h-32 overflow-y-auto whitespace-pre-wrap break-all font-mono text-xs text-muted-foreground">
                        {renderDiffValue(d.current, d.field)}
                      </div>
                    </td>
                    <td className={SHEET_TD}>{d.changed && <ArrowRight className="h-3 w-3 text-muted-foreground" aria-hidden />}</td>
                    <td className={cn(SHEET_TD, 'pr-5')}>
                      <div className={cn('max-h-32 overflow-y-auto whitespace-pre-wrap break-all font-mono text-xs', d.changed ? 'text-foreground' : 'text-muted-foreground')}>
                        {d.changed ? renderDiffValue(d.proposed, d.field) : '같음'}
                      </div>
                    </td>
                  </tr>
                ))}
                {unchanged.length > 0 && !showSame && (
                  <tr>
                    <td colSpan={4} className={cn(SHEET_TD, 'pl-5')}>
                      <button type="button" onClick={() => setShowSame(true)} aria-expanded={false}
                        className="inline-flex items-center gap-1.5 rounded px-1 py-0.5 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden />변경 없음 {unchanged.length}
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {diff.length === 0 && (
            <EmptyState compact title="수집값 없음" description="kubeconfig 접근은 성공했으나 추출 가능한 필드가 없다." />
          )}
        </div>


        <div className="flex justify-end gap-2 px-5 py-3 border-t border-border">
          <button type="button" onClick={onCancel} disabled={applying} className={BTN}>취소</button>
          <button type="button" onClick={onConfirm} disabled={applying || changed.length === 0} className={BTN_PRIMARY}>
            {applying && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
            적용
          </button>
        </div>
      </div>
    </div>
  );
}
