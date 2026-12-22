import { CHAOS_BONUS_POINTS, PLACE_POINTS } from '../../../shared/protocol.ts';

export interface Scored { id: string; votes: number; place: number | null; points: number }

/**
 * Standard competition ranking: two answers tied for first both take 100, the
 * next one is third. Answers without votes have no place and no points.
 */
export function scoreAnswers(
  answers: { id: string; votes: number }[],
  opts: { double?: boolean; chaosBonus?: boolean } = {},
): Scored[] {
  return answers.map(({ id, votes }) => {
    if (votes === 0) return { id, votes, place: null, points: 0 };
    const place = 1 + answers.filter((o) => o.votes > votes).length;
    let points: number = PLACE_POINTS[place - 1] ?? 0;
    if (opts.double) points *= 2;
    if (opts.chaosBonus && place === 1) points += CHAOS_BONUS_POINTS;
    return { id, votes, place, points };
  });
}

/** 1-based ranks with ties sharing a rank. */
export function rankBy<T extends { id: string; score: number }>(rows: T[]): Map<string, number> {
  return new Map(rows.map((r) => [r.id, 1 + rows.filter((o) => o.score > r.score).length]));
}
