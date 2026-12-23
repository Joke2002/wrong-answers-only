import { THEMES, type Category, type Settings } from '../../../shared/protocol.ts';
import type { QuestionInput, QuestionRow, QuestionStore } from '../db/questions.ts';
import type { PickedQuestion } from './Room.ts';
import { pick } from './chaos.ts';

/** Keeps every question in memory, so drawing one never waits for the database. */
export class QuestionLibrary {
  rows: QuestionRow[] = [];
  constructor(private store: QuestionStore) {}

  async refresh() { this.rows = await this.store.load(); }

  async seedIfEmpty(seed: () => QuestionInput[]) {
    await this.refresh();
    if (this.rows.length) return 0;
    const added = await this.store.createMany(seed());
    await this.refresh();
    return added;
  }

  async create(q: QuestionInput) {
    const row = await this.store.create(q);
    this.rows = [...this.rows, row];
    return row;
  }
  async update(id: string, q: Partial<QuestionInput>) {
    const row = await this.store.update(id, q);
    this.rows = this.rows.map((r) => (r.id === id ? row : r));
    return row;
  }
  async remove(id: string) {
    await this.store.remove(id);
    this.rows = this.rows.filter((r) => r.id !== id);
  }
  async import(list: QuestionInput[]) {
    const added = await this.store.createMany(list);
    await this.refresh();
    return added;
  }

  /** No repeats in a room until everything suitable has been asked, and no category twice in a row. */
  next({ language, mode, theme }: Settings, used: Set<string>, lastCategory: string | null): PickedQuestion | null {
    const themed: readonly Category[] = THEMES[theme];
    const suitable = this.rows.filter((r) => r.isActive && themed.includes(r.category) && r.language === language && (!r.modes.length || r.modes.includes(mode)));
    if (!suitable.length) return null;
    let fresh = suitable.filter((r) => !used.has(r.groupKey));
    if (!fresh.length) {
      used.clear();
      fresh = suitable;
    }
    const varied = fresh.filter((r) => r.category !== lastCategory);
    const pool = varied.length ? varied : fresh;
    // Category first, question second: small categories get equal airtime
    const category = pick([...new Set(pool.map((r) => r.category))], Math.random);
    return pick(pool.filter((r) => r.category === category), Math.random);
  }
}
