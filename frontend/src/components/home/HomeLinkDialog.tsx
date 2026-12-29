import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SegTabs } from '@/components/common/SegTabs';
import { useToast } from '@/components/common/Toast';
import { useUpdateHomePrefs } from '@/hooks/useHomePrefs';
import { formatApiError } from '@/lib/utils';
import type { HomeLink } from '@/types';

const ROW = 'grid grid-cols-[72px_minmax(0,1fr)] items-start gap-3';
const LABEL = 'pt-1.5 text-sm font-semibold text-foreground';

interface Props {
  /** 없으면 새 링크 */
  link?: HomeLink;
  onClose: () => void;
  onDelete: (link: HomeLink) => void;
}

/** DevOps 홈 링크 카드 추가·수정 — 이름 · URL · 열기 세 줄. */
export function HomeLinkDialog({ link, onClose, onDelete }: Props) {
  const toast = useToast();
  const update = useUpdateHomePrefs();
  const [name, setName] = useState(link?.name ?? '');
  const [url, setUrl] = useState(link?.url ?? '');
  const [openIn, setOpenIn] = useState<HomeLink['openIn']>(link?.openIn ?? 'tab');
  const [urlError, setUrlError] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^https?:\/\/[^\s/]\S*$/i.test(url.trim())) {
      setUrlError(true);
      return;
    }
    update.mutate({ linkSave: { id: link?.id, name: name.trim(), url: url.trim(), openIn } }, {
      onSuccess: onClose,
      onError: (err) => toast.error('링크를 저장하지 못했습니다', formatApiError(err)),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader><DialogTitle>{link ? 'LINK 수정' : 'LINK 추가'}</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3 px-5 pb-4 pt-1">
            <div className={ROW}>
              <label htmlFor="home-link-name" className={LABEL}>이름</label>
              <Input id="home-link-name" className="w-full" value={name} maxLength={40} placeholder="Grafana" onChange={(e) => setName(e.target.value)} />
            </div>
            <div className={ROW}>
              <label htmlFor="home-link-url" className={LABEL}>URL</label>
              <div>
                <Input id="home-link-url" className="w-full" type="url" value={url} maxLength={2000} placeholder="https://grafana.example.com"
                  aria-invalid={urlError || undefined} aria-describedby={urlError ? 'home-link-url-error' : undefined}
                  onChange={(e) => { setUrl(e.target.value); setUrlError(false); }} />
                {urlError && <p id="home-link-url-error" role="alert" className="mt-1 text-xs text-status-critical">http:// 또는 https:// 로 시작하는 주소를 입력하세요</p>}
              </div>
            </div>
            <div className={ROW}>
              <span id="home-link-open" className={LABEL}>링크 옵션</span>
              <SegTabs fill size="md" labelledBy="home-link-open" value={openIn} onChange={setOpenIn}
                options={[['tab', '새 탭'], ['window', '새 창']]} />
            </div>
          </div>
          <DialogFooter>
            {link && (
              <Button type="button" variant="outline" className="text-status-critical" onClick={() => { onDelete(link); onClose(); }}>삭제</Button>
            )}
            <Button type="button" variant="outline" className="ml-auto" onClick={onClose}>취소</Button>
            <Button type="submit" disabled={!name.trim() || !url.trim() || update.isPending} loading={update.isPending}>저장</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
