import { useEffect, useRef, useState } from 'react';
import { REACTIONS, type Reaction } from '../../../shared/protocol.ts';
import { useT } from '../lib/i18n.ts';
import { actions, onReactions } from '../lib/net.ts';
import { sfx } from '../lib/sound.ts';

interface Bit { id: number; emoji: string; left: number; delay: number; drift: number; tilt: number }
const MAX_ON_SCREEN = 36;

/** `behind` lets them pass under the answer card, so the joke itself stays readable.
 * Five buttons, and everybody's taps drifting up everybody's screen. */
export function Reactions({ behind = false }: { behind?: boolean }) {
  const t = useT();
  const [bits, setBits] = useState<Bit[]>([]);
  const next = useRef(0);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = onReactions((batch) => {
      const fresh = (Object.entries(batch) as [Reaction, number][]).flatMap(([emoji, n]) =>
        Array.from({ length: Math.min(n, 6) }, (): Bit => ({
          id: next.current++, emoji, left: 6 + Math.random() * 82, delay: Math.random() * 0.25, drift: (Math.random() - 0.5) * 90, tilt: (Math.random() - 0.5) * 50,
        })));
      setBits((old) => [...old, ...fresh].slice(-MAX_ON_SCREEN));
      const ids = new Set(fresh.map((b) => b.id));
      const timer = setTimeout(() => { timers.delete(timer); setBits((old) => old.filter((b) => !ids.has(b.id))); }, 2700);
      timers.add(timer);
    });
    return () => { off(); timers.forEach(clearTimeout); };
  }, []);
  return (
    <>
      <div className={`pointer-events-none fixed inset-0 mx-auto max-w-[30rem] overflow-hidden ${behind ? '-z-[5]' : 'z-20'}`} aria-hidden="true">
        {bits.map((b) => (
          <span key={b.id} className="rise absolute bottom-24 text-5xl"
            style={{ left: `${b.left}%`, animationDelay: `${b.delay}s`, '--drift': `${b.drift}px`, '--tilt': `${b.tilt}deg` } as React.CSSProperties}>{b.emoji}</span>
        ))}
      </div>
      <div className="sticky bottom-3 z-10 mt-4 flex flex-none justify-between gap-1.5 rounded-[1.6rem] bg-navy p-1.5 outline outline-2 outline-white/15">
        {REACTIONS.map((e) => (
          <button key={e} type="button" aria-label={t('react', { e })} onClick={() => { sfx.tap(); actions.react(e); }}
            className="grid h-13 flex-1 place-items-center rounded-[1.2rem] bg-white/10 text-[1.75rem] leading-none transition-transform active:scale-125">{e}</button>
        ))}
      </div>
    </>
  );
}
