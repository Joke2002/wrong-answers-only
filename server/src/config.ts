import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

for (const file of ['.env', '../.env']) if (existsSync(file)) process.loadEnvFile(file);

const env = process.env;
const production = env.NODE_ENV === 'production';

export interface Config {
  port: number;
  production: boolean;
  databaseUrl: string;
  adminPassword: string;
  adminSecret: string;
  clientOrigins: string[];
  trustProxy: number;
  timeScale: number;
  eventChance: number;
  hostGraceMs: number;
  roomTtlMs: number;
  emptyRoomMs: number;
  lobbyGraceMs: number;
  rateLimits: boolean;
}

export const config: Config = {
  port: Number(env.PORT) || 3000,
  production,
  databaseUrl: env.DATABASE_URL ?? '',
  adminPassword: env.ADMIN_PASSWORD ?? '',
  adminSecret: env.ADMIN_SECRET || randomBytes(32).toString('hex'),
  clientOrigins: (env.CLIENT_ORIGIN ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
  trustProxy: Number(env.TRUST_PROXY ?? 0) || 0,
  timeScale: 1,
  eventChance: 0.4,
  hostGraceMs: 5_000,
  roomTtlMs: 2 * 60 * 60_000,
  emptyRoomMs: 10 * 60_000,
  lobbyGraceMs: 60_000,
  rateLimits: true,
};
