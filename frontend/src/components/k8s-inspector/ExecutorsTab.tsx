// K8S 인스펙터 ▸ 실행기 — 실행기 4종 시트(실행 위치·연결·항목 수·켜짐) + 고른 실행기 설정(관리자 저장).
// 값은 AppSetting `inspector.executors`. 자격증명은 저장하지 않는다(SSH 접속 정보는 실행 요청에만).
import { useState } from 'react';
import { Save } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useInspectorExecutors, useSaveInspectorExecutors } from '@/hooks/useInspector';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint, LoadingState, useToast } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { LevelIcon } from '@/components/manager/badges';
import { BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import type { InspectorExecutor, InspectorExecutorInfo } from '@/types';
import { EX_LABEL, INPUT, LAYOUT, ROW, TABLE } from './inspectorMeta';

const WHERE: Record<InspectorExecutor, [string, string]> = {
  bash: ['노드(SSH)', '실행 때 입력 · 저장 안 함'],
  ansible: ['PEP 워커 → 노드', '인벤토리 자동(노드 InternalIP) · SSH 접속 정보'],
  python: ['PEP 워커', '격리 하위 프로세스 · import 허용 목록'],
  k8s_api: ['PEP → api-server', '클러스터 kubeconfig · GET 만'],
};
type Field = { key: string; label: string; hint: string; kind: 'number' | 'text' | 'select'; options?: [string, string][] };
const FIELDS: Record<InspectorExecutor, Field[]> = {
  bash: [
    { key: 'address', label: '접속 주소', hint: 'K8S InternalIP 또는 노드 이름(DNS)', kind: 'select', options: [['internal_ip', 'InternalIP'], ['name', '노드 이름']] },
    { key: 'parallel', label: '동시 접속', hint: '동시에 접속할 노드 수(1~50)', kind: 'number' },
    { key: 'connectTimeout', label: '접속 제한(초)', hint: '1~60', kind: 'number' },
    { key: 'execTimeout', label: '노드 제한(초)', hint: '노드 1대 묶음 스크립트 전체(10~900)', kind: 'number' },
    { key: 'sectionTimeout', label: '명령 제한(초)', hint: '항목 명령 1개(5~300, 노드에 timeout 명령이 있을 때)', kind: 'number' },
  ],
  ansible: [
    { key: 'binary', label: '실행 파일', hint: 'PEP 워커의 ansible-playbook 경로·이름', kind: 'text' },
    { key: 'forks', label: 'forks', hint: '동시 노드 수(1~50)', kind: 'number' },
    { key: 'timeout', label: '제한(초)', hint: '항목 1개 플레이북 전체(10~1800)', kind: 'number' },
  ],
  python: [
    { key: 'interpreter', label: '인터프리터', hint: 'PEP 워커의 python 실행 파일', kind: 'text' },
    { key: 'timeout', label: '제한(초)', hint: '사용자 코드 1회(1~300)', kind: 'number' },
  ],
  k8s_api: [{ key: 'timeout', label: '제한(초)', hint: 'GET 1회(1~120)', kind: 'number' }],
};

function SettingsForm({ info, isAdmin }: { info: InspectorExecutorInfo; isAdmin: boolean }) {
  const [draft, setDraft] = useState(info.settings);
  const saveM = useSaveInspectorExecutors();
  const toast = useToast();
  const save = () => saveM.mutate({ [info.key]: draft }, {
    onSuccess: () => toast.success(`${info.label} 설정 저장`),
    onError: (e) => toast.error(`${info.label} 설정 저장 실패`, formatApiError(e)),
  });
  return (
    <MacCard title={`${info.label} 설정`} rootClassName="flex min-h-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-y-auto"
      actions={<button type="button" className={BTN_PRIMARY} onClick={save} disabled={!isAdmin || saveM.isPending} title={isAdmin ? undefined : '관리자 전용'}>
        <Save className="h-4 w-4" aria-hidden />저장</button>}>
      <table className={TABLE}>
        <tbody>
          <tr>
            <td className="w-48 border-b border-border px-4 py-2 text-sm text-muted-foreground">켜짐</td>
            <td className="border-b border-border px-4 py-1.5">
              <input type="checkbox" className="accent-primary" checked={!!draft.enabled} disabled={!isAdmin} aria-label={`${info.label} 켜짐`}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
            </td>
          </tr>
          {FIELDS[info.key].map((f) => (
            <tr key={f.key}>
              <td className="w-48 border-b border-border px-4 py-2 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1">{f.label}<InfoHint text={f.hint} /></span></td>
              <td className="border-b border-border px-4 py-1.5">
                {f.kind === 'select' ? (
                  <select className={cn(INPUT, 'max-w-md')} value={String(draft[f.key] ?? '')} disabled={!isAdmin} aria-label={f.label}
                    onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}>
                    {f.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                ) : (
                  <input className={cn(INPUT, 'max-w-md')} type={f.kind} value={String(draft[f.key] ?? '')} disabled={!isAdmin} aria-label={f.label}
                    onChange={(e) => setDraft({ ...draft, [f.key]: f.kind === 'number' ? Number(e.target.value) : e.target.value })} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </MacCard>
  );
}

export function ExecutorsTab() {
  const q = useInspectorExecutors();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [cur, setCur] = useState<InspectorExecutor>('bash');
  if (q.isLoading) return <LoadingState />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const sel = q.data.find((e) => e.key === cur) ?? q.data[0];
  return (
    <div className={cn(LAYOUT, 'lg:grid-rows-[auto_minmax(0,1fr)]')}>
      <MacCard title="실행기" titleExtra={<InfoHint text="항목이 명령을 보내는 길. 실행기마다 한 번 설정하면 그 실행기를 쓰는 모든 항목이 따릅니다. 모든 실행기는 조회 전용입니다." />} bodyPadding="p-0">
        <table className={TABLE}>
          <thead>
            <tr>
              <th className={cn(SHEET_TH, 'w-8')} aria-label="상태" />
              <th className={SHEET_TH}>실행기</th><th className={SHEET_TH}>실행 위치</th><th className={SHEET_TH}>연결</th>
              <th className={cn(SHEET_TH, 'text-right')}>항목</th><th className={SHEET_TH}>켜짐</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((e) => (
              <tr key={e.key} className={cn(ROW, 'cursor-pointer', e.key === sel.key && 'bg-primary/5')} onClick={() => setCur(e.key)}>
                <td className={SHEET_TD}><LevelIcon level={e.settings.enabled ? 'ok' : 'unknown'} /></td>
                <td className={cn(SHEET_TD, 'font-medium')}>{EX_LABEL[e.key]}</td>
                <td className={SHEET_TD}>{WHERE[e.key][0]}</td>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{WHERE[e.key][1]}</td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{e.items}</td>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{e.settings.enabled ? '켬' : '끔'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </MacCard>
      <SettingsForm key={sel.key + JSON.stringify(sel.settings)} info={sel} isAdmin={isAdmin} />
    </div>
  );
}
