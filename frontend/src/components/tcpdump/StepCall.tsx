// 1단계 — 테스트 호출의 명령·위치와 접속 정보.
import { useId, useState } from 'react';
import { InfoHint, SegTabs } from '@/components/common';
import { Input, Select, Textarea } from '@/components/ui/input';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';
import type { NodeSummary } from '@/services/api';
import type { TcpdumpOptions, TcpdumpTestSpec } from '@/types';
import { LABEL, minDuration, nodeIp, targetError, type SshLogin, type TcpdumpSetup } from './setup';
import { formatNumber } from '@/lib/utils';

const METHODS = [['nc', 'nc'], ['curl', 'curl'], ['custom', '직접']] as const;
const TARGET: Record<TcpdumpTestSpec['method'], { label: string; placeholder: string; hint: string }> = {
  nc: { label: '주소:포트', placeholder: '10.0.0.10:443', hint: 'nc -vz 로 연결만 확인한다' },
  curl: { label: 'URL', placeholder: 'https://10.0.0.10:443/healthz', hint: '응답 코드까지 확인한다' },
  custom: {
    label: '명령', placeholder: 'curl --local-port {sport} https://api.shop.svc/healthz',
    hint: '{sport} 는 호출마다 고정한 출발 포트로 바뀐다 — 넣으면 지점마다 패킷을 정확히 찾는다',
  },
};
const DIRECT = '__direct';

interface NumberInputProps { id: string; min: number; max: number; step?: number; value: number; onChange: (n: number) => void }

/** 치는 동안에는 비우거나 범위를 벗어나도 그대로 두고, 칸을 떠날 때 범위 안으로 맞춘다. */
function NumberInput({ id, min, max, step, value, onChange }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input id={id} type="number" min={min} max={max} step={step} value={draft ?? value} className="h-8 w-full text-sm"
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value && n >= min && n <= max) onChange(n);
      }}
      onBlur={() => {
        if (draft) onChange(Math.min(max, Math.max(min, Number(draft))));
        setDraft(null);
      }} />
  );
}

interface Props {
  setup: TcpdumpSetup;
  login: SshLogin;
  nodes: NodeSummary[];
  nodesLoading: boolean;
  onChange: (patch: Partial<TcpdumpSetup>) => void;
}

export function StepCall({ setup, login, nodes, nodesLoading, onChange }: Props) {
  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;
  const { spec, senderHost } = setup;
  const { test, options } = spec;
  const setTest = (patch: Partial<TcpdumpTestSpec>) => {
    const next = { ...test, ...patch };
    onChange({ spec: { ...spec, test: next, options: { ...options, duration: Math.max(options.duration, minDuration(next)) } } });
  };
  const setOpt = (patch: Partial<TcpdumpOptions>) => onChange({ spec: { ...spec, options: { ...options, ...patch } } });
  const setSender = (name: string, host: string) => onChange({ senderHost: host, spec: { ...spec, test: { ...test, sender: name } } });

  const picked = nodes.find((n) => n.name === test.sender && nodeIp(n) === senderHost);
  const direct = !picked && (!!senderHost || test.sender === DIRECT);
  const target = TARGET[test.method];
  const [checked, setChecked] = useState(false);
  const error = checked ? targetError(test) : '';

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={f('sender')} className={LABEL}>위치<InfoHint text="이 노드에 SSH 로 붙어 테스트 호출을 보낸다" /></label>
          <Select id={f('sender')} value={direct ? DIRECT : picked?.name ?? ''} className="h-8 w-full text-sm"
            onChange={(e) => {
              const n = nodes.find((x) => x.name === e.target.value);
              if (n) setSender(n.name, nodeIp(n));
              else setSender(e.target.value, '');
            }}>
            <option value="">{nodesLoading ? '노드 불러오는 중…' : '노드 고르기'}</option>
            {nodes.map((n) => <option key={n.name} value={n.name}>{n.name} ({nodeIp(n)})</option>)}
            <option value={DIRECT}>직접 입력</option>
          </Select>
        </div>
        {direct && (
          <div className="space-y-1">
            <label htmlFor={f('host')} className={LABEL}>주소</label>
            <Input id={f('host')} value={senderHost} placeholder="10.0.0.5" className="h-8 w-full font-mono text-sm"
              onChange={(e) => { const v = e.target.value.trim(); setSender(v || DIRECT, v); }} />
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label htmlFor={f('target')} className={LABEL}>{target.label}<InfoHint text={target.hint} /></label>
          <SegTabs label="호출 방식" value={test.method} options={METHODS} onChange={(method) => setTest({ method })} />
        </div>
        {test.method === 'custom' ? (
          <Textarea id={f('target')} rows={2} spellCheck={false} value={test.target} placeholder={target.placeholder}
            onChange={(e) => setTest({ target: e.target.value })} className="w-full font-mono text-sm" />
        ) : (
          <Input id={f('target')} spellCheck={false} value={test.target} placeholder={target.placeholder}
            aria-invalid={!!error} aria-describedby={error ? f('target-error') : undefined} onBlur={() => setChecked(true)}
            onChange={(e) => setTest({ target: e.target.value })} className="h-8 w-full font-mono text-sm" />
        )}
        {error && <p id={f('target-error')} role="alert" className="text-xs text-status-critical">{error}</p>}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1">
          <label htmlFor={f('count')} className={LABEL}>횟수</label>
          <NumberInput id={f('count')} min={1} max={50} value={test.count} onChange={(count) => setTest({ count })} />
        </div>
        <div className="space-y-1">
          <label htmlFor={f('gap')} className={LABEL}>간격(초)</label>
          <NumberInput id={f('gap')} min={0} max={30} step={0.5} value={test.gap} onChange={(gap) => setTest({ gap })} />
        </div>
        <div className="space-y-1">
          <label htmlFor={f('sport')} className={LABEL}>출발 포트<InfoHint text="이 포트부터 호출마다 하나씩 쓴다 — 지점별 패킷을 호출에 묶는 기준" /></label>
          <NumberInput id={f('sport')} min={1024} max={65000} value={test.sport} onChange={(sport) => setTest({ sport })} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_80px_auto_1.5fr] sm:items-start">
        <div className="space-y-1">
          <label htmlFor={f('user')} className={LABEL}>SSH 사용자<InfoHint text="모든 노드에 같은 계정으로 붙는다 — tcpdump 를 비밀번호 없는 sudo 로 실행할 수 있어야 한다" /></label>
          <Input id={f('user')} value={login.username} className="h-8 w-full font-mono text-sm"
            onChange={(e) => login.setUsername(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor={f('port')} className={LABEL}>포트</label>
          <NumberInput id={f('port')} min={1} max={65535} value={setup.sshPort} onChange={(sshPort) => onChange({ sshPort })} />
        </div>
        <div className="space-y-1">
          <span id={f('auth')} className={LABEL}>인증</span>
          <SegTabs labelledBy={f('auth')} size="md" value={setup.authMode} onChange={(authMode) => onChange({ authMode })}
            options={[['password', '비밀번호'], ['key', '개인키']]} />
        </div>
        <div className="space-y-1">
          <label htmlFor={f('cred')} className={LABEL}>{setup.authMode === 'password' ? '비밀번호' : '개인키'}<InfoHint text={SSH_KEEP_NOTE} /></label>
          {setup.authMode === 'password' ? (
            <Input id={f('cred')} type="password" autoComplete="off" value={login.password} className="h-8 w-full font-mono text-sm"
              onChange={(e) => login.setPassword(e.target.value)} />
          ) : (
            <Textarea id={f('cred')} rows={2} spellCheck={false} value={setup.privateKey} className="w-full font-mono text-xs"
              placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" onChange={(e) => onChange({ privateKey: e.target.value })} />
          )}
        </div>
      </div>

      <details>
        <summary className="cursor-pointer text-xs font-semibold text-foreground">
          캡처 옵션 <span className="font-normal text-muted-foreground">
            {options.proto.toUpperCase()} · {options.duration}초 · {formatNumber(options.packets)}패킷{options.extraFilter ? ` · ${options.extraFilter}` : ''}
          </span>
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor={f('proto')} className={LABEL}>프로토콜</label>
            <Select id={f('proto')} value={options.proto} className="h-8 w-full text-sm"
              onChange={(e) => setOpt({ proto: e.target.value as TcpdumpOptions['proto'] })}>
              <option value="tcp">TCP</option>
              <option value="udp">UDP</option>
              <option value="any">전체</option>
            </Select>
          </div>
          <div className="space-y-1">
            <label htmlFor={f('dur')} className={LABEL}>시간(초)<InfoHint text={`종료하지 않으면 이 시간에 멈춘다 — 최소 ${minDuration(test)}초`} /></label>
            <NumberInput id={f('dur')} min={minDuration(test)} max={300} value={options.duration} onChange={(duration) => setOpt({ duration })} />
          </div>
          <div className="space-y-1">
            <label htmlFor={f('pkts')} className={LABEL}>패킷 수</label>
            <NumberInput id={f('pkts')} min={1} max={20000} value={options.packets} onChange={(packets) => setOpt({ packets })} />
          </div>
          <div className="space-y-1">
            <label htmlFor={f('filter')} className={LABEL}>필터 추가<InfoHint text="포트 필터 뒤에 and 로 붙는다 — 예: host 10.0.0.5 · not port 22" /></label>
            <Input id={f('filter')} value={options.extraFilter} placeholder="host 10.0.0.5" className="h-8 w-full font-mono text-sm"
              onChange={(e) => setOpt({ extraFilter: e.target.value })} />
          </div>
          <div className="space-y-1">
            <label htmlFor={f('snap')} className={LABEL}>저장 길이</label>
            <NumberInput id={f('snap')} min={64} max={65535} value={options.snaplen} onChange={(snaplen) => setOpt({ snaplen })} />
          </div>
          <div className="space-y-1">
            <label htmlFor={f('max')} className={LABEL}>탐색 노드<InfoHint text="추천할 때 동시에 캡처할 K8S 노드 상한 — 넘으면 테스트 위치·목적지·백엔드 노드를 먼저 본다" /></label>
            <NumberInput id={f('max')} min={1} max={200} value={setup.maxNodes} onChange={(maxNodes) => onChange({ maxNodes })} />
          </div>
        </div>
      </details>
    </div>
  );
}
