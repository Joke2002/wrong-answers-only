import { createHmac, randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { CATEGORIES, LANGS, MODES } from '../../../shared/protocol.ts';
import type { Config } from '../config.ts';
import { DuplicateQuestion, MissingQuestion } from '../db/questions.ts';
import type { QuestionLibrary } from '../game/QuestionLibrary.ts';
import { cleanText } from '../game/moderation.ts';
import { RateLimiter } from '../net/rateLimit.ts';

const text = z.string().transform(cleanText).pipe(z.string().min(5).max(240));
const fields = {
  text,
  category: z.enum(CATEGORIES),
  difficulty: z.number().int().min(1).max(3),
  modes: z.array(z.enum(MODES)).max(MODES.length),
  isActive: z.boolean(),
};
const createBody = z.object({
  ...fields, language: z.enum(LANGS), groupKey: z.string().max(64).regex(/^[\w-]+$/).optional(),
  difficulty: fields.difficulty.default(1), modes: fields.modes.default([]), isActive: fields.isActive.default(true),
});
const patchBody = z.object(fields).partial();
const importBody = z.object({ items: z.array(z.unknown()).min(1).max(2000) });

const digest = (s: string) => createHash('sha256').update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
const SESSION_MS = 8 * 60 * 60_000;

export function adminRoutes(config: Config, library: QuestionLibrary, persistent: boolean) {
  const router = Router();
  const attempts = new RateLimiter(8, 600);
  const sign = (exp: string) => createHmac('sha256', config.adminSecret).update(`admin.${exp}`).digest('base64url');

  router.post('/login', (req, res) => {
    if (!config.adminPassword) return void res.status(503).json({ error: 'ADMIN_OFF' });
    if (!attempts.take(req.ip ?? '')) return void res.status(429).json({ error: 'RATE_LIMITED' });
    const password = (req.body as { password?: unknown } | undefined)?.password;
    if (typeof password !== 'string' || !same(password, config.adminPassword)) return void res.status(401).json({ error: 'WRONG_PASSWORD' });
    const exp = String(Date.now() + SESSION_MS);
    res.json({ token: `${exp}.${sign(exp)}` });
  });

  router.use((req: Request, res: Response, next: NextFunction) => {
    const [exp = '', mac = ''] = (req.headers.authorization ?? '').replace(/^Bearer /, '').split('.');
    if (!config.adminPassword || !same(mac, sign(exp)) || !(Number(exp) > Date.now())) return void res.status(401).json({ error: 'LOGIN' });
    next();
  });

  router.get('/questions', (_req, res) => { res.json({ items: library.rows, persistent }); });

  router.post('/questions', async (req, res) => {
    const body = createBody.parse(req.body);
    res.status(201).json(await library.create({ ...body, groupKey: body.groupKey ?? randomUUID() }));
  });
  router.patch('/questions/:id', async (req, res) => {
    res.json(await library.update(String(req.params.id), patchBody.parse(req.body)));
  });
  router.delete('/questions/:id', async (req, res) => {
    await library.remove(String(req.params.id));
    res.status(204).end();
  });
  /** Good rows go in, bad rows come back with their number. */
  router.post('/import', async (req, res) => {
    const { items } = importBody.parse(req.body);
    const good = [];
    const invalid: number[] = [];
    const known = new Set(library.rows.map((r) => `${r.language}|${r.text.toLowerCase()}`));
    let duplicates = 0;
    for (const [i, item] of items.entries()) {
      const r = createBody.safeParse(item);
      if (!r.success) { invalid.push(i + 1); continue; }
      const key = `${r.data.language}|${r.data.text.toLowerCase()}`;
      if (known.has(key)) { duplicates += 1; continue; }
      known.add(key);
      good.push({ ...r.data, groupKey: r.data.groupKey ?? randomUUID() });
    }
    const added = good.length ? await library.import(good) : 0;
    res.json({ added, duplicates: duplicates + good.length - added, invalid });
  });

  router.use((e: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (e instanceof z.ZodError) return void res.status(400).json({ error: 'BAD_REQUEST', fields: e.issues.map((i) => i.path.join('.')) });
    if (e instanceof DuplicateQuestion) return void res.status(409).json({ error: 'DUPLICATE' });
    if (e instanceof MissingQuestion) return void res.status(404).json({ error: 'NOT_FOUND' });
    console.error('[admin]', e);
    res.status(500).json({ error: 'INTERNAL' });
  });
  return router;
}
