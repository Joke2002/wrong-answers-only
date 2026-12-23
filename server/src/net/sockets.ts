import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import {
  ANSWER_SECONDS, AVATARS, LANGS, MAX_ROUNDS, MIN_ROUNDS, MODES, NICK_MAX, OWN_QUESTION_MAX_LENGTH, REACTIONS, THEME_NAMES,
  type Ack, type ClientToServer, type ServerToClient,
} from '../../../shared/protocol.ts';
import type { Config } from '../config.ts';
import { GameError, type Room, type RoomDeps } from '../game/Room.ts';
import { RoomManager } from '../game/RoomManager.ts';
import { RateLimiter } from './rateLimit.ts';

const nickname = z.string().trim().min(1).max(NICK_MAX);
const avatar = z.enum(AVATARS);
const code = z.string().trim().length(6);
const settings = z.object({
  language: z.enum(LANGS),
  mode: z.enum(MODES),
  rounds: z.number().int().min(MIN_ROUNDS).max(MAX_ROUNDS),
  chaosEvents: z.boolean(),
  answerSeconds: z.number().refine((n) => (ANSWER_SECONDS as readonly number[]).includes(n)),
  // Defaults keep phones with yesterday's page working
  theme: z.enum(THEME_NAMES).default('MIX'),
  guessAuthor: z.boolean().default(true),
});
const nothing = z.null();

interface Session { room: Room; playerId: string }
type GameSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, { session?: Session }>;

export function attachSockets(http: HttpServer, config: Config, deps: Omit<RoomDeps, 'send'>) {
  const io = new Server<ClientToServer, ServerToClient, Record<string, never>, { session?: Session }>(http, {
    cors: config.clientOrigins.length ? { origin: config.clientOrigins } : undefined,
    maxHttpBufferSize: 16_384,
    pingInterval: 10_000,
    pingTimeout: 8_000,
    serveClient: false,
  });

  /** One phone, one live socket: a second tab takes over from the first. */
  const sockets = new Map<string, GameSocket>();
  const manager = new RoomManager(
    { ...deps, emptyRoomMs: config.emptyRoomMs, lobbyGraceMs: config.lobbyGraceMs },
    (playerId, event, ...args) => { sockets.get(playerId)?.emit(event, ...args); },
    (room) => {
      for (const p of room.present) {
        const s = sockets.get(p.id);
        if (!s) continue;
        s.emit('error_message', { error: 'ROOM_NOT_FOUND' });
        sockets.delete(p.id);
        s.data.session = undefined;
      }
    },
  );

  // A whole classroom can share one IP address, so per-address limits are roomy.
  const perSocket = new RateLimiter(40, 10);
  const taps = new RateLimiter(12, 4);
  const creations = new RateLimiter(20, 300);
  const badCodes = new RateLimiter(40, 300);
  const ipOf = (s: GameSocket) => {
    const chain = String(s.handshake.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    return (config.trustProxy && chain[chain.length - config.trustProxy]) || s.handshake.address;
  };

  io.on('connection', (socket) => {
    const ip = ipOf(socket);

    const bind = (room: Room, playerId: string) => {
      const old = sockets.get(playerId);
      if (old && old !== socket) {
        old.data.session = undefined;
        old.emit('error_message', { error: 'SESSION_INVALID' });
        old.disconnect(true);
      }
      sockets.set(playerId, socket);
      socket.data.session = { room, playerId };
      room.setConnected(playerId, true);
    };
    const unbind = () => {
      const s = socket.data.session;
      socket.data.session = undefined;
      if (s && sockets.get(s.playerId) === socket) sockets.delete(s.playerId);
      return s;
    };
    const session = () => {
      const s = socket.data.session;
      if (!s || s.room.closed) throw new GameError('NOT_IN_ROOM');
      return s;
    };

    /** Rate limit, validate, run, answer. Nothing a phone sends reaches the game any other way. */
    function on<S extends z.ZodType, R>(event: keyof ClientToServer, schema: S, handler: (data: z.output<S>) => R) {
      const listener = (raw: unknown, ack?: unknown) => {
        const reply = (r: Ack<R>) => {
          if (typeof ack === 'function') ack(r);
          else if (!r.ok) socket.emit('error_message', { error: r.error });
        };
        if (config.rateLimits && !perSocket.take(socket.id)) return reply({ ok: false, error: 'RATE_LIMITED' });
        const parsed = schema.safeParse(raw ?? null);
        if (!parsed.success) return reply({ ok: false, error: 'BAD_REQUEST' });
        try {
          reply({ ok: true, data: handler(parsed.data) });
        } catch (e) {
          if (e instanceof GameError) return reply({ ok: false, error: e.code, rule: e.rule });
          console.error(`[socket] ${event}`, e);
          reply({ ok: false, error: 'INTERNAL' });
        }
      };
      socket.on(event, listener as never);
    }

    const findRoom = (c: string) => {
      if (config.rateLimits && !badCodes.has(ip)) throw new GameError('RATE_LIMITED');
      try {
        return manager.get(c);
      } catch (e) {
        badCodes.take(ip);
        throw e;
      }
    };
    const abandonCurrent = () => {
      const s = unbind();
      if (s && !s.room.closed) s.room.leave(s.playerId);
    };

    on('create_room', z.object({ nickname, avatar, settings }), (d) => {
      if (config.rateLimits && !creations.take(ip)) throw new GameError('RATE_LIMITED');
      abandonCurrent();
      const room = manager.create(d.settings);
      try {
        const { token, playerId } = manager.join(room, d.nickname, d.avatar);
        bind(room, playerId);
        const state = room.viewFor(playerId);
        socket.emit('room_created', state);
        return { token, state };
      } catch (e) {
        manager.sweep(); // a refused nickname leaves an empty room behind
        throw e;
      }
    });

    on('join_room', z.object({ code, nickname, avatar }), (d) => {
      const room = findRoom(d.code);
      if (socket.data.session?.room === room) throw new GameError('BAD_REQUEST');
      const { token, playerId } = manager.join(room, d.nickname, d.avatar);
      abandonCurrent();
      bind(room, playerId);
      return { token, state: room.viewFor(playerId) };
    });

    on('request_game_state', z.object({ code, token: z.string().min(20).max(100) }).nullable(), (d) => {
      if (d) {
        findRoom(d.code);
        const { room, playerId } = manager.resume(d.code, d.token);
        if (socket.data.session?.playerId !== playerId) bind(room, playerId);
      }
      const s = session();
      return { state: s.room.viewFor(s.playerId) };
    });

    on('leave_room', nothing, () => { abandonCurrent(); return undefined; });
    on('player_ready', z.object({ ready: z.boolean() }), (d) => { const s = session(); s.room.setReady(s.playerId, d.ready); return undefined; });
    on('set_player_nickname', z.object({ nickname, avatar }), (d) => { const s = session(); s.room.rename(s.playerId, d.nickname, d.avatar); return undefined; });
    on('update_settings', settings, (d) => { const s = session(); s.room.updateSettings(s.playerId, d); return undefined; });
    on('start_game', nothing, () => { const s = session(); s.room.start(s.playerId); return undefined; });
    on('play_again', nothing, () => { const s = session(); s.room.playAgain(s.playerId); return undefined; });
    on('submit_answer', z.object({ texts: z.array(z.string().max(400)).min(1).max(2) }), (d) => { const s = session(); s.room.submit(s.playerId, d.texts); return undefined; });
    on('submit_vote', z.object({ answerId: z.uuid() }), (d) => { const s = session(); s.room.vote(s.playerId, d.answerId); return undefined; });
    on('submit_guess', z.object({ playerId: z.uuid() }), (d) => { const s = session(); s.room.guess(s.playerId, d.playerId); return undefined; });
    on('add_question', z.object({ text: z.string().max(OWN_QUESTION_MAX_LENGTH * 2) }), (d) => { const s = session(); s.room.addQuestion(s.playerId, d.text); return undefined; });
    on('remove_question', z.object({ id: z.uuid() }), (d) => { const s = session(); s.room.removeQuestion(s.playerId, d.id); return undefined; });
    socket.on('react', (raw) => {
      const d = z.object({ emoji: z.enum(REACTIONS) }).safeParse(raw);
      const s = socket.data.session;
      if (!d.success || !s || s.room.closed || (config.rateLimits && !taps.take(socket.id))) return;
      s.room.react(s.playerId, d.data.emoji);
    });
    on('kick_player', z.object({ playerId: z.uuid() }), (d) => {
      const s = session();
      s.room.kick(s.playerId, d.playerId);
      const target = sockets.get(d.playerId);
      if (target) {
        target.data.session = undefined;
        sockets.delete(d.playerId);
        target.emit('error_message', { error: 'KICKED' });
      }
      return undefined;
    });
    socket.on('time_sync', (_p, ack) => { if (typeof ack === 'function') ack(Date.now()); });

    socket.on('disconnect', () => {
      const s = unbind();
      if (s && !s.room.closed) s.room.setConnected(s.playerId, false);
    });
  });

  return { io, manager };
}
