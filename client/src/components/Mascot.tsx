import type { Category } from '../../../shared/protocol.ts';

export type Mood = 'idle' | 'think' | 'laugh' | 'shock' | 'cool' | 'sad' | 'sly';

/** Iks: the red-pen cross that is proud of being wrong. Drawn for this game. */
export function Mascot({ mood = 'idle', className = '' }: { mood?: Mood; className?: string }) {
  const look = { idle: [0, 1], think: [3, -4], laugh: [0, 0], shock: [0, 0], cool: [0, 0], sad: [0, 4], sly: [4, 1] }[mood];
  const wide = mood === 'shock' ? 13 : 11;
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <g strokeLinecap="round" fill="none">
        <path d="M27 25C45 44 74 72 95 97" stroke="#b93527" strokeWidth="27" transform="translate(0 5)" />
        <path d="M94 23C76 45 45 73 25 95" stroke="#b93527" strokeWidth="27" transform="translate(0 5)" />
        <path d="M27 25C45 44 74 72 95 97" stroke="#ff6b57" strokeWidth="26" />
        <path d="M94 23C76 45 45 73 25 95" stroke="#ff6b57" strokeWidth="26" />
      </g>
      {mood === 'laugh' ? (
        <g stroke="#170b3f" strokeWidth="5" strokeLinecap="round" fill="none">
          <path d="M38 52q9-11 18 0M65 52q9-11 18 0" />
        </g>
      ) : (
        <g className="blink">
          <circle cx="48" cy="50" r={wide} fill="#fff" />
          <circle cx="72" cy="48" r={wide + 1} fill="#fff" />
          <circle cx={48 + look![0]!} cy={50 + look![1]!} r="5" fill="#170b3f" />
          <circle cx={72 + look![0]!} cy={48 + look![1]!} r="5" fill="#170b3f" />
        </g>
      )}
      {mood === 'cool' && <path d="M33 43h26l3 4 3-4h24l-3 12q-9 7-18 0l-4-7h-5l-4 7q-9 7-18 0z" fill="#170b3f" />}
      {mood === 'laugh' && <path d="M43 64h34q-2 20-17 20T43 64z" fill="#170b3f" />}
      {mood === 'laugh' && <path d="M50 78q10-8 20 0-4 6-10 6t-10-6z" fill="#ffd21f" />}
      {mood === 'shock' && <ellipse cx="60" cy="75" rx="7" ry="9" fill="#170b3f" />}
      {(mood === 'idle' || mood === 'cool') && <path d="M48 69q13 11 25-2" stroke="#170b3f" strokeWidth="5" strokeLinecap="round" fill="none" />}
      {mood === 'sly' && <path d="M50 72q14 4 22-6" stroke="#170b3f" strokeWidth="5" strokeLinecap="round" fill="none" />}
      {mood === 'think' && <path d="M52 73h15" stroke="#170b3f" strokeWidth="5" strokeLinecap="round" />}
      {mood === 'sad' && <path d="M49 76q11-10 23 0" stroke="#170b3f" strokeWidth="5" strokeLinecap="round" fill="none" />}
    </svg>
  );
}

const PROPS: Record<Category, string[]> = {
  everyday: ['🧦', '🔑', '☂️', '🛋️', '⏰', '🚿'], school: ['📚', '✏️', '🎒', '🧮', '☕', '📐'],
  work: ['💼', '🖨️', '📎', '☕', '📈', '🪴'], animals: ['🐔', '🐈', '🐑', '🦒', '🐄', '🪰'],
  technology: ['📱', '🔌', '🤖', '📡', '🖱️', '🔋'], relationships: ['💌', '💍', '💐', '💔', '🎁', '👀'],
  food: ['🥟', '🍕', '🧅', '🧀', '🌶️', '🥦'], absurd: ['🛸', '🫖', '🌙', '🥄', '🧲', '🩴'],
  superpowers: ['🦸', '⚡', '🧲', '💥', '🦹', '🔮'], fantasy: ['🐉', '🧙', '🏰', '🧞', '👻', '🪄'],
  social: ['🎉', '💬', '🥂', '📸', '👋', '🎂'], random: ['🎲', '🗿', '🌋', '🪂', '🎻', '🧭'],
  newyear: ['🎄', '🎁', '⛄', '🍊', '🎆', '🦌'],
};
const MOODS: Mood[] = ['think', 'shock', 'sly', 'idle', 'cool'];

/** A small scene for each question: Iks with things from its category, different every round. */
export function Scene({ category, seed }: { category: Category; seed: number }) {
  const list = PROPS[category];
  const [a, b, c] = [0, 1, 2].map((i) => list[(seed + i * (1 + (seed % 2) * 4)) % list.length]!);
  return (
    <div className="relative mx-auto aspect-[5/4] w-full max-w-64" aria-hidden="true">
      <span className="absolute left-[2%] top-[34%] -rotate-12 text-[3.6rem]">{a}</span>
      <span className="absolute right-[1%] top-[6%] rotate-12 text-[3.2rem]">{b}</span>
      <Mascot mood={MOODS[seed % MOODS.length]!} className="wobble absolute inset-x-[20%] bottom-0 w-[60%]" />
      <span className="absolute bottom-0 right-[6%] rotate-6 text-[2.8rem]">{c}</span>
    </div>
  );
}
