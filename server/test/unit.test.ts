import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATEGORIES, LANGS, countWords, firstBrokenRule, ruleHolds } from '../../shared/protocol.ts';
import { seedQuestions } from '../src/db/seedData.ts';
import { computeAchievements, emptyStats } from '../src/game/achievements.ts';
import { possibleEvents, rollEvent } from '../src/game/chaos.ts';
import { cleanText, hasLink, isCrude, maskText } from '../src/game/moderation.ts';
import { scoreAnswers } from '../src/game/scoring.ts';

const points = (votes: number[], o = {}) => scoreAnswers(votes.map((v, i) => ({ id: String(i), votes: v })), o).map((s) => s.points);

test('scoring: places, ties, zero votes, bonuses', () => {
  assert.deepEqual(points([5, 3, 1, 0]), [100, 60, 30, 0]);
  assert.deepEqual(points([4, 4, 2, 1]), [100, 100, 30, 0]); // two firsts, then third
  assert.deepEqual(points([4, 2, 2, 1]), [100, 60, 60, 0]);
  assert.deepEqual(points([0, 0]), [0, 0]);
  assert.deepEqual(points([5, 3, 1], { double: true }), [200, 120, 60]);
  assert.deepEqual(points([5, 3, 0], { chaosBonus: true }), [150, 60, 0]);
});

test('achievements follow the statistics', () => {
  const a = { id: 'a', score: 300, stats: { ...emptyStats(), votes: 9, wins: 3, voters: new Set(['b', 'c']), roundsWithVotes: 3 } };
  const b = { id: 'b', score: 100, stats: { ...emptyStats(), votes: 2, wins: 1, voters: new Set(['a', 'c', 'd']), roundsWithVotes: 2, winFromRank: 4, words: new Set(['x', 'y', 'z']) } };
  const got = Object.fromEntries(computeAchievements([a, b]).map((x) => [x.type, x.playerIds]));
  assert.deepEqual(got, {
    FUNNIEST_PLAYER: ['a'], COMEDY_MASTER: ['a'], CROWD_FAVORITE: ['b'], MOST_CONSISTENT: ['a'], MOST_CREATIVE: ['b'], MOST_UNEXPECTED: ['b'],
  });
  assert.deepEqual(computeAchievements([{ id: 'z', score: 0, stats: emptyStats() }]), []);
});

test('rules', () => {
  assert.equal(countWords('It’s a well-known fact, ok?'), 5);
  assert.equal(countWords('Өмүр бою уктай берет'), 4);
  assert.equal(ruleHolds('Ал бананды жеп койгон', { type: 'CONTAINS_WORD', word: 'банан' }), true);
  assert.equal(ruleHolds('Wi-Fi жок', { type: 'NO_LATIN' }), false);
  assert.equal(ruleHolds('anything', { type: 'NEWS_HEADLINE' }), null);
  assert.deepEqual(firstBrokenRule('two words', [{ type: 'EXACT_WORDS', count: 1 }]), { type: 'EXACT_WORDS', count: 1 });
});

test('chaos events respect language and mode', () => {
  assert.ok(!possibleEvents('CLASSIC', 'en', 8).includes('NO_ENGLISH'));
  assert.ok(possibleEvents('CLASSIC', 'ky', 8).includes('NO_ENGLISH'));
  assert.ok(!possibleEvents('SECRET_RULE', 'ky', 8).includes('ONE_WORD'));
  assert.equal(rollEvent({ mode: 'CLASSIC', lang: 'ky', players: 4, previous: null, chance: 0, rng: Math.random }), null);
  for (let i = 0; i < 200; i++) {
    const e = rollEvent({ mode: 'CLASSIC', lang: 'ky', players: 4, previous: 'ONE_WORD', chance: 1, rng: Math.random })!;
    assert.notEqual(e.type, 'ONE_WORD');
    assert.equal(!!e.word, e.type === 'WORD_RESTRICTION');
  }
});

test('moderation stars out crude words and leaves ordinary ones alone', () => {
  assert.ok(isCrude('what the fuck') && isCrude('сука') && isCrude('иди нахуй') && isCrude('ebать сука'));
  assert.match(maskText('oh shit!'), /^oh s\*+!$/);
  for (const ok of [
    'Мен чуркап баратам', 'Суукка тоңдум', 'Көтөрүп кел', 'хачапури менен чай', 'худеть и похудеть', 'требовать хлеба для ребёнка',
    'себестоимость', 'педикюр', 'команда', 'хлебать суп', 'небоскрёб', 'Scunthorpe assassin', 'Dickens', 'Себеби акылдуу', 'мандарин', 'сукно', 'употреблять',
  ]) assert.equal(maskText(ok), ok);
  // None of our own questions trips the filter
  for (const q of seedQuestions()) assert.equal(maskText(q.text), q.text);
  assert.ok(hasLink('go to casino.com') && hasLink('https://x.y') && !hasLink('Привет.Как дела') && !hasLink('3.5 сом'));
  assert.equal(cleanText('  a\u202Eb\n\n c\u200B '), 'a b c');
  assert.equal(cleanText('йөңү'), 'йөңү');
});

test('question library: 200+ per language, every category, no repeats', () => {
  const all = seedQuestions();
  for (const lang of LANGS) {
    const list = all.filter((q) => q.language === lang);
    assert.ok(list.length >= 200);
    assert.equal(new Set(list.map((q) => q.text.toLowerCase())).size, list.length);
    assert.equal(new Set(list.map((q) => q.category)).size, CATEGORIES.length);
  }
});
