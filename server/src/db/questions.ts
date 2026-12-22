import { randomUUID } from 'node:crypto';
import type { Category, Lang, Mode } from '../../../shared/protocol.ts';
import type { PrismaClient } from '../generated/client.ts';

export interface QuestionInput {
  groupKey: string;
  text: string;
  language: Lang;
  category: Category;
  difficulty: number;
  modes: Mode[];
  isActive: boolean;
}
export interface QuestionRow extends QuestionInput { id: string }

/** Storage only. Everything clever happens in QuestionLibrary. */
export interface QuestionStore {
  load(): Promise<QuestionRow[]>;
  create(q: QuestionInput): Promise<QuestionRow>;
  update(id: string, q: Partial<QuestionInput>): Promise<QuestionRow>;
  remove(id: string): Promise<void>;
  /** Returns how many rows were new. */
  createMany(list: QuestionInput[]): Promise<number>;
}

export class DuplicateQuestion extends Error {}
export class MissingQuestion extends Error {}

export class MemoryQuestionStore implements QuestionStore {
  private rows = new Map<string, QuestionRow>();
  private taken(q: QuestionInput, exceptId?: string) {
    return [...this.rows.values()].some((r) => r.id !== exceptId && r.groupKey === q.groupKey && r.language === q.language);
  }
  async load() { return [...this.rows.values()]; }
  async create(q: QuestionInput) {
    if (this.taken(q)) throw new DuplicateQuestion();
    const row = { ...q, id: randomUUID() };
    this.rows.set(row.id, row);
    return row;
  }
  async update(id: string, q: Partial<QuestionInput>) {
    const old = this.rows.get(id);
    if (!old) throw new MissingQuestion();
    const row = { ...old, ...q };
    if (this.taken(row, id)) throw new DuplicateQuestion();
    this.rows.set(id, row);
    return row;
  }
  async remove(id: string) { if (!this.rows.delete(id)) throw new MissingQuestion(); }
  async createMany(list: QuestionInput[]) {
    const seen = new Set([...this.rows.values()].map((r) => `${r.groupKey}|${r.language}`));
    let added = 0;
    for (const q of list) {
      const key = `${q.groupKey}|${q.language}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const id = randomUUID();
      this.rows.set(id, { ...q, id });
      added += 1;
    }
    return added;
  }
}

const SELECT = {
  id: true, groupKey: true, text: true, language: true, category: true, difficulty: true, modes: true, isActive: true,
} as const;

export class PrismaQuestionStore implements QuestionStore {
  constructor(private db: PrismaClient) {}
  async load() { return (await this.db.question.findMany({ select: SELECT, orderBy: { createdAt: 'asc' } })) as QuestionRow[]; }
  async create(q: QuestionInput) {
    return this.wrap(() => this.db.question.create({ data: q, select: SELECT }));
  }
  async update(id: string, q: Partial<QuestionInput>) {
    return this.wrap(() => this.db.question.update({ where: { id }, data: q, select: SELECT }));
  }
  async remove(id: string) {
    const { count } = await this.db.question.deleteMany({ where: { id } });
    if (!count) throw new MissingQuestion();
  }
  async createMany(list: QuestionInput[]) {
    return (await this.db.question.createMany({ data: list, skipDuplicates: true })).count;
  }
  private async wrap(run: () => Promise<unknown>): Promise<QuestionRow> {
    try {
      return (await run()) as QuestionRow;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'P2002') throw new DuplicateQuestion();
      if (code === 'P2025') throw new MissingQuestion();
      throw e;
    }
  }
}
