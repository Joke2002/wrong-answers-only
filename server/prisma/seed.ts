/** Adds built-in questions that are missing. Safe to run twice; edits made in the admin panel stay. */
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from '../src/config.ts';
import { PrismaQuestionStore } from '../src/db/questions.ts';
import { seedQuestions } from '../src/db/seedData.ts';
import { PrismaClient } from '../src/generated/client.ts';

if (!config.databaseUrl) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
const list = seedQuestions();
const added = await new PrismaQuestionStore(db).createMany(list);
console.log(`${added} questions added, ${list.length - added} already there`);
await db.$disconnect();
