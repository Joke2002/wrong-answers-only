import { CATEGORIES, LANGS, type Category } from '../../../shared/protocol.ts';
import raw from '../../prisma/questions.json' with { type: 'json' };
import type { QuestionInput } from './questions.ts';

/** questions.json: { "<category>": [[difficulty, "ky", "ru", "en"], ...] } */
export function seedQuestions(): QuestionInput[] {
  const data = raw as unknown as Record<Category, [number, string, string, string][]>;
  return CATEGORIES.flatMap((category) =>
    data[category].flatMap(([difficulty, ...texts], i) =>
      LANGS.map((language, l) => ({
        groupKey: `${category}-${String(i + 1).padStart(2, '0')}`,
        text: texts[l]!, language, category, difficulty, modes: [], isActive: true,
      }))));
}
