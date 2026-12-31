// 내보내기 — 서버가 만든 보고서를 받는다. PDF 는 그 HTML 을 인쇄 창으로 보내 글자 그대로 저장한다.
import { useState } from 'react';
import { FileDown } from 'lucide-react';
import { useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { BTN } from '@/components/manager/shared';
import { downloadBlob } from '@/lib/download';
import { formatApiError } from '@/lib/utils';
import { loadTestApi } from '@/services/api';
import type { BenchSubject } from '@/types';

const FORMATS = [['html', 'HTML', '브라우저로 여는 파일 하나. 로그까지 들어 있습니다'], ['pdf', 'PDF', '인쇄 창에서 「PDF로 저장」을 고릅니다. 로그는 빠집니다'], ['csv', 'CSV', '엑셀에서 여는 결과표']] as const;

async function printHtml(html: string): Promise<void> {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  // 보고서에는 스크립트가 없다 — 혹시 섞여도 돌지 않게 막는다
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.srcdoc = html;
  await new Promise((done) => { frame.onload = done; document.body.appendChild(frame); });
  const win = frame.contentWindow!;
  win.onafterprint = () => frame.remove();
  win.print();
}

export function ReportMenu({ clusterId, subject, subjectId, name }: { clusterId: string; subject: BenchSubject; subjectId: string; name: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (format: (typeof FORMATS)[number][0]) => {
    setOpen(false);
    setBusy(true);
    try {
      const { data } = await loadTestApi.exportReport(clusterId, subject, subjectId, format === 'csv' ? 'csv' : 'html');
      if (format === 'pdf') await printHtml(await data.text());
      else downloadBlob(`load-test-${name}.${format}`, data);
    } catch (e) {
      toast.error('내보내기 실패', formatApiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={BTN} disabled={busy} aria-busy={busy}><BusyLabel busy={busy}><FileDown className="h-4 w-4" aria-hidden />내보내기</BusyLabel></PopoverTrigger>
      <PopoverContent className="flex w-28 flex-col p-1">
        <PopoverTitle className="sr-only">보고서 형식</PopoverTitle>
        {FORMATS.map(([f, label, hint]) => <button key={f} type="button" title={hint} className="h-8 rounded-lg px-2 text-left text-sm hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void save(f)}>{label}</button>)}
      </PopoverContent>
    </Popover>
  );
}
