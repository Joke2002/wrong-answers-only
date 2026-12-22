import type { ChaosType, ChaosView, Lang, Mode, Rule } from '../../../shared/protocol.ts';

export type Rng = () => number;
export const pick = <T>(list: readonly T[], rng: Rng): T => list[Math.floor(rng() * list.length)]!;

export function shuffle<T>(list: readonly T[], rng: Rng): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Kyrgyz and Russian words are chosen so that case endings keep the stem intact. */
const WORDS: Record<Lang, string[]> = {
  ky: ['банан', 'телефон', 'трактор', 'пингвин', 'самса', 'ракета', 'тапочка', 'робот', 'диван', 'шляпа', 'акула', 'арбуз', 'балкон', 'лифт', 'космос', 'кактус'],
  ru: ['банан', 'телефон', 'трактор', 'пингвин', 'чемодан', 'ракет', 'кефир', 'робот', 'диван', 'унитаз', 'арбуз', 'балкон', 'лифт', 'космос', 'кактус', 'самовар'],
  en: ['banana', 'phone', 'tractor', 'penguin', 'sock', 'rocket', 'potato', 'robot', 'sofa', 'toilet', 'shark', 'cheese', 'elevator', 'pancake', 'cactus', 'spoon'],
};
export const randomWord = (lang: Lang, rng: Rng) => pick(WORDS[lang], rng);

export function randomSecret(lang: Lang, rng: Rng): Rule {
  return pick<() => Rule>([
    () => ({ type: 'CONTAINS_WORD', word: randomWord(lang, rng) }),
    () => ({ type: 'CONTAINS_WORD', word: randomWord(lang, rng) }),
    () => ({ type: 'EXACT_WORDS', count: 3 + Math.floor(rng() * 4) }),
    () => ({ type: 'IS_QUESTION' }),
    () => ({ type: 'HAS_NUMBER' }),
    () => ({ type: 'NEWS_HEADLINE' }),
    () => ({ type: 'MENTION_MONEY' }),
    () => ({ type: 'INCLUDE_ANIMAL' }),
    () => ({ type: 'MENTION_FOOD' }),
    () => ({ type: 'LIKE_GRANDMA' }),
  ], rng)();
}

/** Events that would contradict the mode or the room language never come up. */
export function possibleEvents(mode: Mode, lang: Lang, players: number): ChaosType[] {
  const events: ChaosType[] = ['DOUBLE_POINTS', 'CHAOS_BONUS'];
  if (mode === 'SECRET_RULE') return events;
  if (mode !== 'NO_CONTEXT') events.push('BACKWARDS');
  if (lang !== 'en') events.push('NO_ENGLISH');
  events.push('WORD_RESTRICTION', 'ONE_WORD');
  if (mode !== 'DOUBLE_TROUBLE' && players >= 4) events.push('SECRET_DUO');
  return events;
}

export function rollEvent(o: {
  mode: Mode; lang: Lang; players: number; previous: ChaosType | null; chance: number; rng: Rng;
}): ChaosView | null {
  if (o.rng() >= o.chance) return null;
  const type = pick(possibleEvents(o.mode, o.lang, o.players).filter((t) => t !== o.previous), o.rng);
  return type === 'WORD_RESTRICTION' ? { type, word: randomWord(o.lang, o.rng) } : { type };
}

/** What an event demands from every answer. */
export function eventRules(event: ChaosView | null): Rule[] {
  switch (event?.type) {
    case 'WORD_RESTRICTION': return [{ type: 'CONTAINS_WORD', word: event.word! }];
    case 'ONE_WORD': return [{ type: 'EXACT_WORDS', count: 1 }];
    case 'NO_ENGLISH': return [{ type: 'NO_LATIN' }];
    default: return [];
  }
}
