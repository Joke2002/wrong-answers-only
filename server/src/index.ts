import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { config } from './config.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = await createApp(config, path.resolve(here, '../../client/dist'));

app.http.listen(config.port, '0.0.0.0', () => {
  console.log(`WRONG ANSWERS ONLY: http://localhost:${config.port}`);
  if (!config.databaseUrl) console.log('No DATABASE_URL: playing from the built-in questions, nothing is saved.');
  if (!config.adminPassword) console.log('No ADMIN_PASSWORD: the admin panel is off.');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    setTimeout(() => process.exit(1), 8_000).unref();
    void app.stop().then(() => process.exit(0));
  });
}
