import type { AchievementType, AchievementView } from '../../../shared/protocol.ts';

/** Collected by the server while the game runs; achievements are read from here and nowhere else. */
export interface PlayerStats {
  votes: number;
  wins: number;
  answers: number;
  roundsWithVotes: number;
  voters: Set<string>;
  words: Set<string>;
  /** Lowest leaderboard rank from which this player won a round */
  winFromRank: number;
}

export const emptyStats = (): PlayerStats => ({
  votes: 0, wins: 0, answers: 0, roundsWithVotes: 0, voters: new Set(), words: new Set(), winFromRank: 0,
});

const METRICS: [AchievementType, (s: PlayerStats) => number, number][] = [
  // type, statistic, smallest value that deserves it
  ['FUNNIEST_PLAYER', (s) => s.votes, 1],
  ['COMEDY_MASTER', (s) => s.wins, 1],
  ['CROWD_FAVORITE', (s) => s.voters.size, 2],
  ['MOST_CONSISTENT', (s) => s.roundsWithVotes, 2],
  ['MOST_CREATIVE', (s) => s.words.size, 3],
  ['MOST_UNEXPECTED', (s) => s.winFromRank, 2],
];

/** Best statistic wins; total score breaks ties; players still level share it. */
export function computeAchievements(players: { id: string; score: number; stats: PlayerStats }[]): AchievementView[] {
  const out: AchievementView[] = [];
  for (const [type, metric, min] of METRICS) {
    const best = Math.max(0, ...players.map((p) => metric(p.stats)));
    if (best < min) continue;
    let holders = players.filter((p) => metric(p.stats) === best);
    const topScore = Math.max(...holders.map((p) => p.score));
    holders = holders.filter((p) => p.score === topScore);
    out.push({ type, playerIds: holders.map((p) => p.id), value: best });
  }
  return out;
}
