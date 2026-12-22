import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { adminRoutes } from './admin/routes.ts';
import type { Config } from './config.ts';
import { PrismaRecorder } from './db/PrismaRecorder.ts';
import { MemoryQuestionStore, PrismaQuestionStore } from './db/questions.ts';
import { seedQuestions } from './db/seedData.ts';
import { QuestionLibrary } from './game/QuestionLibrary.ts';
import { nullRecorder } from './game/recorder.ts';
import { PrismaClient } from './generated/client.ts';
import { attachSockets } from './net/sockets.ts';

/** The address phones on the same Wi-Fi can reach while developing. */
function lanAddress() {
  const all = Object.entries(networkInterfaces())
    .filter(([name]) => !/virtual|vmware|vethernet|docker|wsl|loopback/i.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => i.address);
  return all.find((a) => a.startsWith('192.168.')) ?? all[0] ?? null;
}

export async function createApp(config: Config, clientDir?: string) {
  const db = config.databaseUrl ? new PrismaClient({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) }) : null;
  const library = new QuestionLibrary(db ? new PrismaQuestionStore(db) : new MemoryQuestionStore());
  const seeded = await library.seedIfEmpty(seedQuestions);
  if (seeded) console.log(`Loaded ${seeded} built-in questions`);
  const recorder = db ? new PrismaRecorder(db) : null;
  recorder?.closeOrphans();
  recorder?.purge();
  const housekeeping = setInterval(() => {
    recorder?.purge();
    library.refresh().catch((e) => console.error('[db] refresh:', (e as Error).message));
  }, 60 * 60_000);
  housekeeping.unref();

  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], connectSrc: ["'self'", 'ws:', 'wss:'], imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"], scriptSrc: ["'self'"], fontSrc: ["'self'"],
        // Phones reach a local server over plain http
        upgradeInsecureRequests: null,
      },
    },
    strictTransportSecurity: config.production,
  }));
  if (config.clientOrigins.length) app.use('/api', cors({ origin: config.clientOrigins }));
  app.use('/api', express.json({ limit: '1mb' }));

  const http = createServer(app);
  const { io, manager } = attachSockets(http, config, {
    nextQuestion: (s, used, last) => library.next(s, used, last),
    recorder: recorder ?? nullRecorder,
    timeScale: config.timeScale, eventChance: config.eventChance,
    hostGraceMs: config.hostGraceMs, roomTtlMs: config.roomTtlMs,
  });

  app.get('/api/health', (_req, res) => { res.json({ ok: true, rooms: manager.count, questions: library.rows.length, database: !!db }); });
  app.get('/api/config', (_req, res) => { res.json({ lanHost: config.production ? null : lanAddress() }); });
  app.use('/api/admin', adminRoutes(config, library, !!db));
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'NOT_FOUND' }); });

  if (clientDir && existsSync(path.join(clientDir, 'index.html'))) {
    app.use(express.static(clientDir, {
      index: false,
      setHeaders: (res, file) => {
        res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }));
    app.get(/^\/(?!assets\/)/, (_req, res) => { res.setHeader('Cache-Control', 'no-cache').sendFile(path.join(clientDir, 'index.html')); });
  }

  return {
    http, io, manager, library, recorder, db,
    async stop() {
      clearInterval(housekeeping);
      manager.stop();
      await io.close();
      await recorder?.flush();
      await db?.$disconnect();
    },
  };
}
