// 한 번에 테스트 창.
import { useState } from 'react';
import { Field, FormDialog, INPUT } from '@/components/cluster-build/Field';
import type { BenchSuite } from '@/types';
import { SuiteFields } from './SuiteForm';
import { useSuiteForm } from './useSuiteForm';

export function SuiteDialog({ clusterId, name, onStarted, onClose }: { clusterId: string; name: string; onStarted: (s: BenchSuite) => void; onClose: () => void }) {
  const form = useSuiteForm(clusterId, onStarted);
  const [confirm, setConfirm] = useState('');
  return (
    <FormDialog wide title="한 번에 테스트" ok="시작" busy={form.busy} disabled={!form.ready || confirm !== name} onClose={onClose} onSubmit={() => form.start(confirm)}>
      <SuiteFields form={form} />
      <Field label="클러스터 이름" hint="실수로 다른 클러스터에 부하를 주지 않게 이름을 그대로 입력합니다"><input className={INPUT} value={confirm} placeholder={name} autoComplete="off" spellCheck={false} onChange={(e) => setConfirm(e.target.value)} /></Field>
    </FormDialog>
  );
}
