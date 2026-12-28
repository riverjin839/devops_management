import { useEffect, useMemo, useRef } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/common/EmptyState';
import { useDocHubSettings } from '@/hooks/useDocHub';

interface Props {
  xml: string;
  onClose: () => void;
  onSave: (next: { xml: string; svg: string }) => void;
}

/**
 * draw.io 편집기(embed 모드 · JSON 프로토콜) — 주소는 문서 허브 연동 설정(`drawio_url`, 폐쇄망 자체 호스팅).
 * 저장하면 원본 XML 과 그림(xmlsvg)을 같이 받아 블록에 넣는다. 메시지는 설정한 주소의 출처에서 온 것만 받는다.
 */
export function DrawioEditorDialog({ xml, onClose, onSave }: Props) {
  const { data: settings, isLoading } = useDocHubSettings();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const pendingXml = useRef(xml);
  const base = settings?.drawioUrl?.trim() ?? '';
  const origin = useMemo(() => { try { return new URL(base).origin; } catch { return ''; } }, [base]);
  const src = origin ? `${base}${base.includes('?') ? '&' : '?'}embed=1&proto=json&spin=1&saveAndExit=1&noExitBtn=0&lang=ko` : '';

  useEffect(() => {
    if (!origin) return undefined;
    const post = (msg: object) => frameRef.current?.contentWindow?.postMessage(JSON.stringify(msg), origin);
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || typeof e.data !== 'string') return;
      let msg: { event?: string; xml?: string; data?: string; exit?: boolean };
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.event === 'init') post({ action: 'load', xml: pendingXml.current, autosave: 0 });
      else if (msg.event === 'save' && msg.xml) {
        pendingXml.current = msg.xml;
        post({ action: 'export', format: 'xmlsvg', xml: msg.xml, spinKey: 'saving' });
      } else if (msg.event === 'export' && msg.data) {
        onSave({ xml: pendingXml.current, svg: msg.data });
      } else if (msg.event === 'exit') onClose();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [origin, onClose, onSave]);

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="flex h-[90vh] w-[95vw] max-w-none flex-col p-0">
        <DialogTitle className="sr-only">draw.io 편집</DialogTitle>
        {src ? (
          <iframe ref={frameRef} title="draw.io 편집기" src={src} className="h-full w-full rounded-lg border-0" />
        ) : (
          <div className="m-auto">
            <EmptyState
              title={isLoading ? '설정 확인 중' : 'draw.io 주소 없음'}
              description="문서 관리 › 연동 › draw.io 주소에 사내 draw.io(embed) 주소를 넣으면 여기서 편집합니다. 지금은 .drawio·.svg 가져오기만 됩니다."
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
