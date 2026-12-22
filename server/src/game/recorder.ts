import type { AchievementView, ChaosView, Phase, Settings } from '../../../shared/protocol.ts';

/** Where a room writes its history. The game never waits for it. */
export interface Recorder {
  roomCreated(r: { id: string; code: string; settings: Settings; expiresAt: Date }): void;
  roomChanged(r: { id: string; hostId?: string | null; status?: Phase | 'CLOSED'; round?: number; settings?: Settings; expiresAt?: Date }): void;
  playerJoined(p: { id: string; userId: string; roomId: string; nickname: string; avatar: string; tokenHash: string }): void;
  playerChanged(p: { id: string; userId?: string; nickname?: string; avatar?: string; score?: number; ready?: boolean; connected?: boolean }): void;
  playerRemoved(id: string): void;
  roundStarted(r: { id: string; roomId: string; questionId: string; game: number; round: number; chaos: ChaosView | null; duo: unknown }): void;
  roundChanged(r: { id: string; status: Phase; ended?: boolean }): void;
  answersSubmitted(a: { id: string; roundId: string; playerId: string; slot: number; text: string }[]): void;
  answersLabelled(a: { id: string; label: string }[]): void;
  voteCast(v: { roundId: string; voterId: string; answerId: string }): void;
  achievements(r: { roomId: string; game: number; list: AchievementView[] }): void;
}

const noop = () => {};
export const nullRecorder: Recorder = {
  roomCreated: noop, roomChanged: noop, playerJoined: noop, playerChanged: noop, playerRemoved: noop,
  roundStarted: noop, roundChanged: noop, answersSubmitted: noop, answersLabelled: noop, voteCast: noop, achievements: noop,
};
