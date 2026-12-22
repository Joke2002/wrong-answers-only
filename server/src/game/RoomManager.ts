import { createHash, randomBytes, randomInt } from 'node:crypto';
import { CODE_ALPHABET, CODE_LENGTH, type ServerToClient, type Settings } from '../../../shared/protocol.ts';
import { GameError, Room, type RoomDeps } from './Room.ts';

const MAX_ROOMS = 2000;
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

type Send = <E extends keyof ServerToClient>(playerId: string, event: E, ...args: Parameters<ServerToClient[E]>) => void;

export class RoomManager {
  private rooms = new Map<string, Room>();
  private offlineSince = new Map<string, number>();
  private sweeper: NodeJS.Timeout;

  constructor(
    private deps: Omit<RoomDeps, 'send'> & { emptyRoomMs: number; lobbyGraceMs: number },
    private send: Send,
    private onRoomClosed: (room: Room) => void = () => {},
  ) {
    this.sweeper = setInterval(() => this.sweep(), 5_000);
    this.sweeper.unref();
  }

  get count() { return this.rooms.size; }

  create(settings: Settings) {
    if (this.rooms.size >= MAX_ROOMS) throw new GameError('SERVER_BUSY');
    let code: string;
    do code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    while (this.rooms.has(code));
    const room = new Room(code, settings, { ...this.deps, send: this.send });
    this.rooms.set(code, room);
    return room;
  }

  get(code: string) {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) throw new GameError('ROOM_NOT_FOUND');
    return room;
  }

  join(room: Room, nickname: string, avatar: string) {
    const token = randomBytes(32).toString('base64url');
    const player = room.join({ nickname, avatar, tokenHash: hashToken(token) });
    return { token, playerId: player.id };
  }

  resume(code: string, token: string) {
    const room = this.get(code);
    const player = room.findByTokenHash(hashToken(token));
    if (!player) throw new GameError('SESSION_INVALID');
    return { room, playerId: player.id };
  }

  sweep(now = Date.now()) {
    for (const room of this.rooms.values()) {
      const online = new Set(room.online.map((p) => p.id));
      for (const p of room.present) {
        if (online.has(p.id)) this.offlineSince.delete(p.id);
        else if (!this.offlineSince.has(p.id)) this.offlineSince.set(p.id, now);
        else if (room.inLobby && now - this.offlineSince.get(p.id)! > this.deps.lobbyGraceMs) {
          this.offlineSince.delete(p.id);
          room.leave(p.id);
        }
      }
      if (online.size) room.emptySince = null;
      else room.emptySince ??= now;
      const abandoned = room.emptySince !== null && (now - room.emptySince > this.deps.emptyRoomMs || !room.present.length);
      if (abandoned || now - room.lastActivity > this.deps.roomTtlMs) this.close(room);
    }
  }

  private close(room: Room) {
    for (const p of room.present) this.offlineSince.delete(p.id);
    this.rooms.delete(room.code);
    room.close();
    this.onRoomClosed(room);
  }

  stop() {
    clearInterval(this.sweeper);
    for (const room of [...this.rooms.values()]) this.close(room);
  }
}
