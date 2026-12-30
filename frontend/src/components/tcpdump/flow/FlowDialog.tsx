// TCPDUMP 흐름 도해 — 셋팅 4단계·실행 4단계·드롭 추적 3단계를 구슬(테스트 호출)이 굴러가는 시험대로 보여 준다. 예시 값이며 실제 캡처와 이어지지 않는다.
import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { SegTabs } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import flowSvg from './flow.svg?raw';
import { STARTS, stateAt, STEPS, TOTAL, type StepId } from './flowModel';
import { mountFlow } from './flowScene';

const GROUPS = ['셋팅', '실행', '드롭 추적'] as const;

export default function FlowDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-5xl"><FlowPlayer /></DialogContent>
    </Dialog>
  );
}

/** 팝업 내용은 포털에 늦게 붙는다 — 그림을 넣는 effect 는 내용 안쪽에 있어야 한다. */
function FlowPlayer() {
  const still = usePrefersReducedMotion();
  const [playing, setPlaying] = useState(true);
  const [step, setStep] = useState(0);
  const hostRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<(t: number) => void>(() => undefined);
  const clock = useRef(0);

  const seek = (t: number) => {
    clock.current = t;
    drawRef.current(t);
    setStep(stateAt(t).step);
  };
  // 움직임을 줄인 화면은 단계마다 끝 장면 한 장만 보여 준다.
  const go = (id: StepId) => {
    const i = STEPS.findIndex((s) => s.id === id);
    seek(still ? STARTS[i + 1] - 0.05 : STARTS[i]);
    setPlaying(true);
  };

  useEffect(() => { drawRef.current = mountFlow(hostRef.current!, flowSvg); }, []);
  useEffect(() => {
    if (still) { seek(STARTS[stateAt(clock.current).step + 1] - 0.05); return; }
    if (!playing) return;
    let last = 0;
    let frame = requestAnimationFrame(function tick(now) {
      seek((clock.current + (last ? Math.min((now - last) / 1000, 0.05) : 0)) % TOTAL);
      last = now;
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, still]);

  const { id, say } = STEPS[step];
  return (
    <div className="space-y-3 p-5">
      <DialogTitle>캡처 흐름 <span className="text-sm font-normal text-muted-foreground">예시</span></DialogTitle>
      <div ref={hostRef} role="img" aria-label="테스트 호출이 client, lb, 노드, 파드를 지나는 시험대. 지점마다 tcpdump 탐침이 호출을 세고, node-b 와 api-b 사이에서 유실된다. 드롭 추적은 유실된 호출을 다시 보내 node-b 커널의 rp_filter 가 버린 것을 찾는다." />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {GROUPS.map((group) => (
          <div key={group} className="flex items-center gap-2">
            <span className="text-xs font-semibold">{group}</span>
            <SegTabs<StepId> label={group} size="md" value={id} onChange={go}
              options={STEPS.filter((s) => s.group === group).map((s) => [s.id, s.name] as const)} />
          </div>
        ))}
        {!still && (
          <Button type="button" variant="outline" size="icon" title={playing ? '멈춤' : '재생'} aria-label={playing ? '멈춤' : '재생'}
            onClick={() => setPlaying((v) => !v)}>{playing ? <Pause aria-hidden /> : <Play aria-hidden />}</Button>
        )}
      </div>
      <p className="text-sm" aria-live="polite">{say}</p>
      <p className="text-xs text-muted-foreground">구슬 = 테스트 호출 · 내려온 탐침 = tcpdump · 빨간 선 = 유실 구간 · 확대경 = 커널 추적(pwru)</p>
    </div>
  );
}
