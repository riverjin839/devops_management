import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FolderOpen, Settings } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, LogViewer, useToast } from '@/components/common';
import { BTN, BTN_ICON, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { formatBytes } from '@/components/node-images/utils';
import { BusyLabel } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { useImageContainers, useImageFile, useImageScan } from '@/hooks/useImageFiles';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { ImageFilesResult } from '@/types';
import { buildTree, resolveLink, type FileNode } from './imageFileTree';
import { ImageFilesSettingsDialog } from './ImageFilesSettingsDialog';

const MAX_ROWS = 300;
const FIELD = cn(fieldClass, 'h-8 min-w-0 px-2 text-sm');

/** 상세 서랍 「이미지 파일」 — 파드가 쓰는 이미지 안을 폴더로 넘겨 본다. 컨테이너에 들어가지 않고 레지스트리에서 읽는다. */
export function ImageFilesView({ clusterId, namespace, pod, active }: {
  clusterId: string; namespace: string; pod: string; active: boolean;
}) {
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const containers = useImageContainers(clusterId, namespace, pod, active);
  const { scan, progress } = useImageScan(clusterId, namespace, pod);
  const [picked, setPicked] = useState('');
  const [showSettings, setShowSettings] = useState(false);

  if (containers.isError) return <ErrorState error={containers.error} onRetry={() => { void containers.refetch(); }} />;
  if (!containers.data) return <LoadingState compact />;
  const container = picked || containers.data[0].name;
  const open = () => scan.mutate(container, { onError: (e) => toast.error('이미지를 읽지 못했습니다', formatApiError(e)) });

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <select className={cn(FIELD, 'flex-1')} aria-label="컨테이너" value={container} disabled={scan.isPending}
          onChange={(e) => { setPicked(e.target.value); scan.reset(); }}>
          {containers.data.map((c) => <option key={c.name} value={c.name}>{c.name}{c.init ? ' (init)' : ''} · {c.image}</option>)}
        </select>
        <button type="button" className={scan.data ? BTN : BTN_PRIMARY} disabled={scan.isPending} aria-busy={scan.isPending} onClick={open}
          title="레지스트리에서 이미지를 읽어 파일 목록을 만듭니다. PEP 에 저장하지 않습니다.">
          <FolderOpen className="h-3.5 w-3.5" aria-hidden /> <BusyLabel busy={scan.isPending}>{scan.data ? '다시 열기' : '열기'}</BusyLabel>
        </button>
        {isAdmin && (
          <button type="button" className={BTN_ICON} title="레지스트리 설정" aria-label="레지스트리 설정" onClick={() => setShowSettings(true)}>
            <Settings className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      {scan.isPending && (
        <div className="text-sm tabular-nums text-muted-foreground" role="status">
          읽는 중{progress && ` · ${formatBytes(progress.done)} / ${formatBytes(progress.total)}`}
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full w-full origin-left bg-primary transition-transform duration-300"
              style={{ transform: `scaleX(${progress?.total ? progress.done / progress.total : 0})` }} />
          </div>
        </div>
      )}
      {scan.data && <Browser key={scan.submittedAt} data={scan.data} container={container} clusterId={clusterId} namespace={namespace} pod={pod} />}
      {!scan.data && !scan.isPending && <EmptyState compact title="아직 열지 않았습니다" />}
      {showSettings && <ImageFilesSettingsDialog onClose={() => setShowSettings(false)} />}
    </div>
  );
}

function Browser({ data, container, clusterId, namespace, pod }: {
  data: ImageFilesResult; container: string; clusterId: string; namespace: string; pod: string;
}) {
  const toast = useToast();
  const tree = useMemo(() => buildTree(data.files), [data.files]);
  const [dir, setDir] = useState('');
  const [query, setQuery] = useState('');
  const [file, setFile] = useState<FileNode | null>(null);
  const { preview, download } = useImageFile(clusterId, namespace, pod);
  const previewRef = useRef<HTMLElement>(null);
  useEffect(() => { if (file) previewRef.current?.scrollIntoView({ block: 'nearest' }); }, [file, preview.data]);

  const needle = query.trim().toLowerCase();
  const rows = useMemo(
    () => (needle ? [...tree.nodes.values()].filter((n) => n.path.toLowerCase().includes(needle)) : tree.children.get(dir) ?? []),
    [tree, dir, needle],
  );
  const skipped = data.layers.filter((l) => l.unsupported);
  const refOf = (n: FileNode) => ({ container, layer: data.layers[n.layer!].digest, path: n.path });

  const openNode = (n: FileNode) => {
    const at = n.kind === 'l' ? resolveLink(tree, n.path) : n;
    if (!at) {
      toast.error('링크 대상이 이미지에 없습니다', `${n.path} → ${n.link}`);
    } else if (at.kind === 'd') {
      setDir(at.path);
      setQuery('');
      setFile(null);
    } else if (at.kind !== 'o') {
      setFile(at);
      preview.mutate(refOf(at), { onError: (e) => toast.error(`${at.name} 을(를) 읽지 못했습니다`, formatApiError(e)) });
    }
  };

  const crumbs = dir ? dir.split('/') : [];
  return (
    <>
      <div className="flex items-center gap-3">
        <nav aria-label="폴더" className="min-w-0 flex-1 break-all font-mono text-sm">
          <Crumb label="/" last={!crumbs.length} onClick={() => { setDir(''); setFile(null); }} />
          {crumbs.map((c, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="text-muted-foreground"> / </span>}
              {i === 0 && ' '}
              <Crumb label={c} last={i === crumbs.length - 1}
                onClick={() => { setDir(crumbs.slice(0, i + 1).join('/')); setFile(null); }} />
            </Fragment>
          ))}
        </nav>
        <input className={cn(FIELD, 'w-56')} placeholder="파일 이름" aria-label="파일 이름" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {(!data.exact || skipped.length > 0) && (
        <p className="m-0 text-xs text-status-warning">
          {!data.exact && <span title="실행 중인 이미지의 digest 를 찾지 못해 태그로 읽었습니다.">태그 기준 — 실행 중인 이미지와 다를 수 있음</span>}
          {!data.exact && skipped.length > 0 && ' · '}
          {skipped.length > 0 && <span title={[...new Set(skipped.map((l) => l.unsupported))].join(', ')}>못 읽은 레이어 {skipped.length}개</span>}
        </p>
      )}
      {rows.length === 0 ? <EmptyState compact title={needle ? '찾는 파일 없음' : '빈 폴더'} /> : (
        <div className="max-h-[42vh] overflow-auto">
          <table className="w-full table-fixed">
            <thead className="sticky top-0">
              <tr>
                <th className={SHEET_TH}>이름</th>
                <th className={cn(SHEET_TH, 'w-28 text-right')} title="폴더는 안에 든 항목 수">크기</th>
                <th className={cn(SHEET_TH, 'w-32')} title="파일을 마지막으로 바꾼 레이어와 빌드 명령">레이어</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, MAX_ROWS).map((n) => (
                <Row key={n.path} n={n} full={!!needle} selected={file?.path === n.path} onOpen={() => openNode(n)}
                  count={tree.children.get(n.path)?.length ?? 0} command={n.layer === null ? '' : data.layers[n.layer].command} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="m-0 text-xs text-muted-foreground">
        {rows.length > MAX_ROWS ? `${formatNumber(rows.length)}개 중 ${MAX_ROWS}개 표시` : `${formatNumber(rows.length)}개`}
        {' · '}<span title={`${data.registry} · linux/${data.arch}`}>이미지 {formatBytes(data.size)}</span>
      </p>
      {file && (
        <section ref={previewRef} aria-label={file.name} className="overflow-hidden rounded-xl border border-border">
          <div className="flex items-center gap-2 border-b border-border bg-surface-container-high px-3 py-1.5">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={`/${file.path}`}>{file.name}</span>
            <button type="button" className={BTN} disabled={download.isPending} aria-busy={download.isPending}
              onClick={() => download.mutate(refOf(file), { onError: (e) => toast.error(`${file.name} 을(를) 받지 못했습니다`, formatApiError(e)) })}>
              <Download className="h-3.5 w-3.5" aria-hidden /> <BusyLabel busy={download.isPending}>받기</BusyLabel>
            </button>
          </div>
          <div className="p-3">
            {preview.isPending ? <LoadingState compact />
              : !preview.data ? <EmptyState compact title="읽지 못함" />
              : preview.data.text === null ? <EmptyState compact title="글자로 볼 수 없는 파일" />
              : preview.data.text === '' ? <EmptyState compact title="빈 파일" />
              : (
                <>
                  <LogViewer text={preview.data.text} maxHeight="max-h-[40vh]" />
                  {preview.data.truncated && <p className="m-0 mt-1 text-xs text-status-warning">{formatBytes(preview.data.size)} 중 앞 512 KB</p>}
                </>
              )}
          </div>
        </section>
      )}
    </>
  );
}

function Crumb({ label, last, onClick }: { label: string; last: boolean; onClick: () => void }) {
  if (last) return <span className="text-muted-foreground" aria-current="location">{label}</span>;
  return <button type="button" className="text-primary hover:underline" onClick={onClick}>{label}</button>;
}

function Row({ n, full, selected, count, command, onOpen }: {
  n: FileNode; full: boolean; selected: boolean; count: number; command: string; onOpen: () => void;
}) {
  const verb = /^[A-Z]+/.exec(command)?.[0] ?? '';
  return (
    <tr className={cn('cursor-pointer', selected && 'bg-row-hover')} onClick={onOpen}>
      <td className={cn(SHEET_TD, 'truncate')} title={`/${n.path}${n.link ? ` → ${n.link}` : ''}`}>
        <button type="button" className="text-primary hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(); }}>
          {full ? `/${n.path}` : n.name}{n.kind === 'd' && '/'}
        </button>
        {n.kind === 'l' && <span className="text-muted-foreground"> → {n.link}</span>}
      </td>
      <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>
        {n.kind === 'd' ? formatNumber(count) : n.kind === 'f' || n.kind === 'h' ? formatBytes(n.size) : '—'}
      </td>
      <td className={cn(SHEET_TD, 'truncate text-muted-foreground')} title={command || undefined}>
        {n.layer === null ? '—' : `#${n.layer + 1} ${verb}`}
      </td>
    </tr>
  );
}
