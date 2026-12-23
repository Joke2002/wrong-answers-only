import { useEffect, useState, useSyncExternalStore } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  STATE_EVENTS, type Ack, type ClientToServer, type ErrorCode, type JoinData, type Reaction, type RoomView, type Rule, type ServerToClient, type Settings,
} from '../../../shared/protocol.ts';
import { getPrefs, read, setPrefs, write } from './prefs.ts';
import { go } from './router.ts';
import { sfx } from './sound.ts';

export const API = (import.meta.env.VITE_SERVER_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export interface Toast { id: number; error?: ErrorCode; rule?: Rule; joined?: string; left?: string }
interface Store {
  room: RoomView | null;
  online: boolean;
  /** True while a saved session is being restored, so the join form does not flash. */
  restoring: boolean;
  toast: Toast | null;
}

const SESSION = 'wao:session';
type Session = { code: string; token: string };

let store: Store = { room: null, online: false, restoring: !!read<Session>(SESSION), toast: null };
const listeners = new Set<() => void>();
const set = (p: Partial<Store>) => { store = { ...store, ...p }; listeners.forEach((l) => l()); };
export const useStore = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => store);

let toastId = 0;
export function toast(t: Omit<Toast, 'id'>) {
  const id = ++toastId;
  set({ toast: { ...t, id } });
  setTimeout(() => { if (store.toast?.id === id) set({ toast: null }); }, t.error ? 3800 : 2000);
}
export function fail(error: ErrorCode, rule?: Rule) { sfx.error(); toast({ error, rule }); }

// ---------------------------------------------------------------- socket

const socket: Socket<ServerToClient, ClientToServer> = io(API || undefined, {
  // Polling first, then an upgrade: some school and office networks block WebSockets
  autoConnect: false, transports: ['polling', 'websocket'], reconnectionDelay: 400, reconnectionDelayMax: 3000,
});

/** Server clock minus phone clock, taken from the fastest of a few round trips. */
let offset = 0;
export const serverNow = () => Date.now() + offset;
async function syncClock() {
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const t0 = Date.now();
    const server = await new Promise<number>((r) => { socket.timeout(2000).emit('time_sync', null, (e, n) => r(e ? NaN : n)); });
    const rtt = Date.now() - t0;
    if (server && rtt < best) { best = rtt; offset = server + rtt / 2 - Date.now(); }
  }
}

function accept(room: RoomView) {
  const old = store.room;
  if (old && old.code === room.code && old.meId === room.meId && room.rev < old.rev) return;
  set({ room });
}

function forget() {
  write(SESSION, null);
  set({ room: null, restoring: false });
}

function call<T>(event: keyof ClientToServer, data: unknown = null): Promise<Ack<T>> {
  if (!socket.connected) socket.connect();
  return new Promise((resolve) => {
    (socket as unknown as Socket).timeout(8000).emit(event, data, (e: Error | null, r: Ack<T>) => {
      resolve(e ? { ok: false, error: 'SERVER_BUSY' } : r);
    });
  });
}

socket.on('connect', () => {
  set({ online: true });
  void syncClock();
  const s = read<Session>(SESSION);
  if (!s) return set({ restoring: false });
  void call<{ state: RoomView }>('request_game_state', s).then((r) => {
    if (r.ok) { accept(r.data.state); set({ restoring: false }); return; }
    if (r.error === 'SERVER_BUSY' || r.error === 'RATE_LIMITED') return set({ restoring: false });
    const wasPlaying = !!store.room;
    forget();
    if (wasPlaying) { fail(r.error); go('/', true); }
  });
});
socket.on('disconnect', () => set({ online: false }));
socket.on('connect_error', () => set({ online: false, restoring: false }));

for (const e of STATE_EVENTS) socket.on(e, ((room: RoomView) => accept(room)) as never);
socket.on('round_progress', ({ rev, done, expected }) => {
  if (store.room && store.room.rev === rev) set({ room: { ...store.room, progress: { done, expected } } });
});
socket.on('player_joined', (p) => { sfx.playerJoined(); toast({ joined: `${p.avatar} ${p.nickname}` }); });
socket.on('player_left', (p) => toast({ left: p.nickname }));
/** Reactions skip the store: they are confetti, not state. */
const reactionListeners = new Set<(batch: Partial<Record<Reaction, number>>) => void>();
export const onReactions = (l: (batch: Partial<Record<Reaction, number>>) => void) => { reactionListeners.add(l); return () => { reactionListeners.delete(l); }; };
socket.on('reactions', (batch) => reactionListeners.forEach((l) => l(batch)));
socket.on('voting_closed', () => sfx.votingDone());
socket.on('chaos_event', () => sfx.chaos());
socket.on('error_message', ({ error }) => {
  if (['KICKED', 'ROOM_NOT_FOUND', 'SESSION_INVALID'].includes(error)) { forget(); go('/', true); }
  fail(error);
});
socket.on('game_finished', (room) => {
  const { stats } = getPrefs();
  const key = `${room.code}-${room.gameNumber}`;
  if (stats.last === key || !room.final) return;
  const me = room.final.leaderboard.find((r) => r.playerId === room.meId);
  setPrefs({ stats: {
    games: stats.games + 1, crowns: stats.crowns + (me?.rank === 1 && me.score > 0 ? 1 : 0),
    roundWins: stats.roundWins + room.final.myStats.wins, votes: stats.votes + room.final.myStats.votes,
    bestScore: Math.max(stats.bestScore, me?.score ?? 0), last: key,
  } });
});

export const connect = () => { if (!socket.connected) socket.connect(); };
// A phone that wakes up should not wait for the next retry
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && read<Session>(SESSION) && !socket.connected) { socket.disconnect().connect(); }
});

// ---------------------------------------------------------------- actions

async function enter(event: 'create_room' | 'join_room', data: unknown) {
  const r = await call<JoinData>(event, data);
  if (!r.ok) { fail(r.error); return false; }
  write(SESSION, { code: r.data.state.code, token: r.data.token });
  store.room = null;
  accept(r.data.state);
  go('/room');
  return true;
}
const act = async (event: keyof ClientToServer, data: unknown = null) => {
  const r = await call(event, data);
  if (!r.ok) fail(r.error, r.rule);
  return r.ok;
};

export const actions = {
  async create(nickname: string, avatar: string, settings: Settings) {
    const ok = await enter('create_room', { nickname, avatar, settings });
    if (ok) sfx.roomCreated();
  },
  join: (code: string, nickname: string, avatar: string) => enter('join_room', { code, nickname, avatar }),
  async leave() { await call('leave_room'); forget(); go('/', true); },
  ready: (ready: boolean) => act('player_ready', { ready }),
  rename: (nickname: string, avatar: string) => act('set_player_nickname', { nickname, avatar }),
  settings: (s: Settings) => act('update_settings', s),
  kick: (playerId: string) => act('kick_player', { playerId }),
  start: () => act('start_game'),
  playAgain: () => act('play_again'),
  guess: (playerId: string) => act('submit_guess', { playerId }),
  addQuestion: (text: string) => act('add_question', { text }),
  removeQuestion: (id: string) => act('remove_question', { id }),
  react: (emoji: Reaction) => { if (socket.connected) socket.emit('react', { emoji }); },
  async answer(texts: string[]) { const ok = await act('submit_answer', { texts }); if (ok) sfx.submitted(); return ok; },
  async vote(answerId: string) { const ok = await act('submit_vote', { answerId }); if (ok) sfx.submitted(); return ok; },
};

/** Milliseconds since the phase began, by the server's clock. Re-renders every `step`. */
export function useElapsed(startedAt: number, step = 100) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    setNow(serverNow());
    const t = setInterval(() => setNow(serverNow()), step);
    return () => clearInterval(t);
  }, [startedAt, step]);
  return Math.max(0, now - startedAt);
}
