// 노드 메트릭 ▸ 설정 — 에이전트 매니페스트에 채울 기본값(이미지·네임스페이스·PEP 주소·인증서 검증). 모든 클러스터 공통.
import { useState } from 'react';
import { Save } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import type { NodeAgentDefaults } from '@/types';
import { useNodeAgentDefaults, useSaveNodeAgentDefaults } from '@/hooks/useNodeMetrics';
import { formatApiError } from '@/lib/utils';
import { InfoHint, LoadingState, SwitchToggle, useToast } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN_PRIMARY } from '@/components/manager/shared';
import { INPUT, LABEL } from '@/components/k8s-inspector/inspectorMeta';
import { ADMIN_HINT } from './EditorBar';

const NAMESPACE_RE = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;
const API_URL_RE = /^https?:\/\/[^\s/]+(\/\S*)?\/api\/v1\/?$/;

export function AgentDefaultsCard({ isAdmin }: { isAdmin: boolean }) {
  const q = useNodeAgentDefaults();
  return (
    <MacCard title="에이전트 기본값" titleExtra={<InfoHint text={'매니페스트에 채워지는 값입니다. 모든 클러스터가 함께 씁니다.\n이미 설치한 에이전트는 매니페스트를 다시 적용해야 바뀝니다.'} />}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        : !q.data ? <LoadingState compact />
          : <DefaultsForm key={JSON.stringify(q.data)} saved={q.data} isAdmin={isAdmin} />}
    </MacCard>
  );
}

function DefaultsForm({ saved, isAdmin }: { saved: NodeAgentDefaults; isAdmin: boolean }) {
  const toast = useToast();
  const saveM = useSaveNodeAgentDefaults();
  const [d, setD] = useState(saved);
  const [image, namespace, url] = [d.agentImage.trim(), d.agentNamespace.trim(), d.ingestBaseUrl.trim()];
  const errors = {
    image: /\s/.test(image) ? '공백을 넣을 수 없습니다' : '',
    namespace: namespace && !NAMESPACE_RE.test(namespace) ? '소문자·숫자·- 로 63자까지' : '',
    url: url && !API_URL_RE.test(url) ? 'http(s)://…/api/v1 형식' : '',
  };
  const save = () => saveM.mutate({ agentImage: image, agentNamespace: namespace, ingestBaseUrl: url, tlsVerify: d.tlsVerify }, {
    onSuccess: () => toast.success('에이전트 기본값 저장', '매니페스트를 고치던 중이면 「되돌리기」를 눌러야 새 값이 보입니다'),
    onError: (e) => toast.error('에이전트 기본값 저장 실패', formatApiError(e)),
  });
  const field = (label: string, hint: string, key: 'agentImage' | 'agentNamespace' | 'ingestBaseUrl', error: string, max: number, placeholder: string) => (
    <label className="block space-y-1"><span className={LABEL}>{label} <InfoHint text={hint} /></span>
      <input className={INPUT} value={d[key]} maxLength={max} placeholder={placeholder} spellCheck={false} title={d[key] || undefined} aria-invalid={!!error}
        onChange={(e) => setD({ ...d, [key]: e.target.value })} />
      {error && <span className="block text-xs text-status-critical" role="alert">{error}</span>}</label>
  );
  return (
    <fieldset disabled={!isAdmin} className="space-y-3">
      {field('이미지', '처음 값은 매니페스트에 PEP 와 같은 버전 태그가 붙습니다.\n폐쇄망이면 사내 레지스트리 경로와 태그로 바꿉니다. 비우면 처음 값으로 돌아갑니다.', 'agentImage', errors.image, 500, '처음 값')}
      {field('네임스페이스', '에이전트를 설치할 네임스페이스. 비우면 처음 값으로 돌아갑니다.\n이미 설치했다면 이전 네임스페이스의 에이전트는 직접 지워야 합니다.', 'agentNamespace', errors.namespace, 63, '처음 값')}
      {field('PEP 주소', '노드에서 닿는 PEP 주소 + /api/v1. 비우면 화면을 연 주소가 들어갑니다.', 'ingestBaseUrl', errors.url, 500, '화면을 연 주소')}
      <div className="flex items-center justify-between">
        <SwitchToggle checked={d.tlsVerify} onChange={(tlsVerify) => setD({ ...d, tlsVerify })} label="인증서 검증" disabled={!isAdmin} hint={ADMIN_HINT}
          title="PEP 주소의 TLS 인증서를 확인합니다 — 사설 인증서면 끕니다" />
        <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!isAdmin || Object.values(errors).some(Boolean) || saveM.isPending} title={isAdmin ? undefined : ADMIN_HINT} aria-busy={saveM.isPending}>
          <BusyLabel busy={saveM.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button>
      </div>
    </fieldset>
  );
}
