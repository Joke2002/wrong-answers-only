import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import type { Ack, ClientToServer, JoinData, Phase, RoomView, ServerToClient, Settings } from '../../shared/protocol.ts';
import { AVATARS, STATE_EVENTS } from '../../shared/protocol.ts';
import { createApp } from '../src/app.ts';
import { config, type Config } from '../src/config.ts';

export const SETTINGS: Settings = { language: 'en', mode: 'CLASSIC', rounds: 5, chaosEvents: false, answerSeconds: 20, theme: 'MIX', guessAuthor: false };

export async function startServer(overrides: Partial<Config> = {}) {
  const app = await createApp({
    ...config, databaseUrl: process.env.TEST_DATABASE_URL ?? '', adminPassword: 'test-password', production: false,
    timeScale: 0.05, eventChance: 0, hostGraceMs: 150, rateLimits: false, trustProxy: 0, ...overrides,
  });
  await new Promise<void>((r) => { app.http.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${(app.http.address() as AddressInfo).port}`;
  const phones: Phone[] = [];
  return {
    ...app, url,
    phone: (name: string) => { const p = new Phone(url, name); phones.push(p); return p; },
    async stop() { for (const p of phones) p.socket.disconnect(); await app.stop(); },
  };
}
export type TestServer = Awaited<ReturnType<typeof startServer>>;

/** A real Socket.IO client over a real WebSocket, like the one in the browser. */
export class Phone {
  socket: Socket<ServerToClient, ClientToServer>;
  state!: RoomView;
  token = '';
  events: { name: string; data: unknown }[] = [];
  private waiters = new Set<() => void>();

  constructor(private url: string, readonly name: string) { this.socket = this.connect(); }

  private connect() {
    const s: Socket<ServerToClient, ClientToServer> = io(this.url, { transports: ['websocket'], forceNew: true, reconnection: false });
    s.onAny((name: string, data: unknown) => {
      this.events.push({ name, data });
      if ((STATE_EVENTS as readonly string[]).includes(name)) {
        const st = data as RoomView;
        if (!this.state || st.code !== this.state.code || st.rev >= this.state.rev) this.state = st;
      }
      for (const w of [...this.waiters]) w();
    });
    return s;
  }
  send<T>(event: keyof ClientToServer, data: unknown = null): Promise<Ack<T>> {
    return (this.socket as unknown as Socket).timeout(3000).emitWithAck(event, data) as Promise<Ack<T>>;
  }
  async must<T>(event: keyof ClientToServer, data: unknown = null): Promise<T> {
    const r = await this.send<T>(event, data);
    if (!r.ok) throw new Error(`${this.name} ${event}: ${r.error}`);
    return r.data;
  }
  async create(settings: Partial<Settings> = {}) {
    const d = await this.must<JoinData>('create_room', { nickname: this.name, avatar: AVATARS[0], settings: { ...SETTINGS, ...settings } });
    this.token = d.token; this.state = d.state;
    return d.state.code;
  }
  async join(code: string) {
    const d = await this.must<JoinData>('join_room', { code, nickname: this.name, avatar: AVATARS[1] });
    this.token = d.token;
    if (!this.state || d.state.rev >= this.state.rev) this.state = d.state;
  }
  async drop() { this.socket.disconnect(); }
  async resume() {
    this.socket = this.connect();
    const d = await this.must<{ state: RoomView }>('request_game_state', { code: this.state.code, token: this.token });
    this.state = d.state;
  }
  until(test: (p: Phone) => boolean, what = 'condition', ms = 6000): Promise<void> {
    if (this.state && test(this)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const done = () => { if (test(this)) { clearTimeout(t); this.waiters.delete(done); resolve(); } };
      const t = setTimeout(() => {
        this.waiters.delete(done);
        reject(new Error(`${this.name}: timed out waiting for ${what}; phase ${this.state?.phase} round ${this.state?.round}`));
      }, ms);
      this.waiters.add(done);
    });
  }
  phase(phase: Phase, round?: number) {
    return this.until((p) => p.state.phase === phase && (round === undefined || p.state.round === round), `${phase} ${round ?? ''}`);
  }
  answer(...texts: string[]) { return this.send('submit_answer', { texts }); }
  vote(answerId: string) { return this.send('submit_vote', { answerId }); }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function table(server: TestServer, n: number, settings: Partial<Settings> = {}) {
  const phones = Array.from({ length: n }, (_, i) => server.phone(`Player${i + 1}`));
  const code = await phones[0]!.create(settings);
  for (const p of phones.slice(1)) await p.join(code);
  await phones[0]!.phase('READY');
  return { phones, host: phones[0]!, code };
}
