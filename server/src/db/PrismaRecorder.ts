import type { PrismaClient } from '../generated/client.ts';
import type { Recorder } from '../game/recorder.ts';

type P<K extends keyof Recorder> = Parameters<Recorder[K]>[0];

/**
 * Writes in order, one after another, in the background. A slow or failing
 * database is logged but never stops a round.
 */
export class PrismaRecorder implements Recorder {
  private tail: Promise<unknown> = Promise.resolve();
  failures = 0;
  constructor(private db: PrismaClient) {}

  private push(what: string, job: () => Promise<unknown>) {
    this.tail = this.tail.then(job).catch((e) => {
      this.failures += 1;
      console.error(`[db] ${what}: ${(e as Error).message.split('\n').pop()}`);
    });
  }
  flush() { return this.tail; }

  roomCreated({ id, code, settings, expiresAt }: P<'roomCreated'>) {
    this.push('roomCreated', () => this.db.gameRoom.create({
      data: { id, roomCode: code, language: settings.language, gameMode: settings.mode, totalRounds: settings.rounds, expiresAt },
    }));
  }
  roomChanged({ id, hostId, status, round, settings, expiresAt }: P<'roomChanged'>) {
    this.push('roomChanged', () => this.db.gameRoom.updateMany({
      where: { id },
      data: {
        hostId, status, currentRound: round, expiresAt,
        ...(settings && { language: settings.language, gameMode: settings.mode, totalRounds: settings.rounds }),
      },
    }));
  }
  playerJoined({ id, userId, roomId, nickname, avatar, tokenHash }: P<'playerJoined'>) {
    this.push('playerJoined', () => this.db.roomPlayer.create({
      data: {
        id, sessionTokenHash: tokenHash,
        room: { connect: { id: roomId } },
        user: { create: { id: userId, nickname, avatar } },
      },
    }));
  }
  playerChanged({ id, userId, nickname, avatar, score, ready, connected }: P<'playerChanged'>) {
    this.push('playerChanged', async () => {
      if (userId) await this.db.user.updateMany({ where: { id: userId }, data: { nickname, avatar } });
      else await this.db.roomPlayer.updateMany({ where: { id }, data: { score, isReady: ready, isConnected: connected } });
    });
  }
  playerRemoved(id: string) {
    this.push('playerRemoved', async () => {
      const p = await this.db.roomPlayer.findUnique({ where: { id }, include: { _count: { select: { answers: true, votes: true } } } });
      if (!p) return;
      // Someone who has already played stays in the history
      if (p._count.answers || p._count.votes) await this.db.roomPlayer.update({ where: { id }, data: { isConnected: false } });
      else await this.db.user.delete({ where: { id: p.userId } });
    });
  }
  roundStarted({ id, roomId, questionId, game, round, chaos, duo }: P<'roundStarted'>) {
    this.push('roundStarted', async () => {
      const known = await this.db.question.count({ where: { id: questionId } });
      await this.db.gameRound.create({
        data: {
          id, roomId, questionId: known ? questionId : null, gameNumber: game, roundNumber: round, status: 'QUESTION_REVEAL',
          ...(chaos && { chaosEvent: { create: { eventType: chaos.type, eventData: { word: chaos.word ?? null, duo: (duo ?? null) as never } } } }),
        },
      });
    });
  }
  roundChanged({ id, status, ended }: P<'roundChanged'>) {
    this.push('roundChanged', () => this.db.gameRound.updateMany({ where: { id }, data: { status, ...(ended && { endedAt: new Date() }) } }));
  }
  answersSubmitted(list: P<'answersSubmitted'>) {
    this.push('answersSubmitted', () => this.db.answer.createMany({
      data: list.map(({ id, roundId, playerId, slot, text }) => ({ id, roundId, playerId, slot, text })),
    }));
  }
  answersLabelled(list: P<'answersLabelled'>) {
    this.push('answersLabelled', () => this.db.$transaction(
      list.map((a) => this.db.answer.updateMany({ where: { id: a.id }, data: { anonymousDisplayId: a.label } })),
    ));
  }
  voteCast(v: P<'voteCast'>) {
    this.push('voteCast', () => this.db.vote.create({ data: v }));
  }
  achievements({ roomId, game, list }: P<'achievements'>) {
    this.push('achievements', () => this.db.achievement.createMany({
      data: list.flatMap((a) => a.playerIds.map((playerId) => ({ roomId, gameNumber: game, playerId, type: a.type }))),
    }));
  }

  /** Rooms live in memory, so whatever was open before a restart is over. */
  closeOrphans() {
    this.push('closeOrphans', () => this.db.gameRoom.updateMany({ where: { status: { not: 'CLOSED' } }, data: { status: 'CLOSED' } }));
  }
  /** History is kept for 30 days, then removed together with its nicknames. */
  purge() {
    this.push('purge', async () => {
      const old = new Date(Date.now() - 30 * 24 * 60 * 60_000);
      await this.db.gameRoom.deleteMany({ where: { expiresAt: { lt: old } } });
      await this.db.user.deleteMany({ where: { createdAt: { lt: old }, players: { none: {} } } });
    });
  }
}
