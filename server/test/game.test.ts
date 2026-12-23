import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { ChaosType, RoomView } from '../../shared/protocol.ts';
import { sleep, startServer, table, type Phone, type TestServer } from './helpers.ts';

let server: TestServer;
before(async () => { server = await startServer(); });
after(async () => { await server.stop(); });

const err = (r: { ok: boolean; error?: string }) => (r.ok ? 'OK' : r.error);
const others = (p: Phone) => p.state.answers!.filter((a) => !a.mine);
const by = (p: Phone, text: string) => p.state.answers!.find((a) => a.text === text)!;

describe('rooms', () => {
  test('creating, joining by code, validation, capacity', async () => {
    const { phones, host, code } = await table(server, 4);
    assert.match(code, /^[A-HJKMNP-Z2-9]{6}$/);
    assert.equal(host.state.players.length, 4);
    assert.equal(host.state.hostId, host.state.meId);
    assert.ok(host.events.some((e) => e.name === 'player_joined'));
    const x = server.phone('player1');
    assert.equal(err(await x.send('join_room', { code: 'ZZZZZZ', nickname: 'x', avatar: '🦊' })), 'ROOM_NOT_FOUND');
    assert.equal(err(await x.send('join_room', { code, nickname: 'player1', avatar: '🦊' })), 'NICK_TAKEN');
    assert.equal(err(await x.send('join_room', { code, nickname: 'fuck', avatar: '🦊' })), 'NICK_BAD');
    assert.equal(err(await x.send('join_room', { code, nickname: 'ok', avatar: '<b>' })), 'BAD_REQUEST');
    assert.equal(err(await x.send('join_room', { code, nickname: 'a'.repeat(17), avatar: '🦊' })), 'BAD_REQUEST');
    for (let i = 5; i <= 20; i++) { const p = server.phone(`Player${i}`); await p.join(code.toLowerCase()); phones.push(p); }
    assert.equal(err(await x.send('join_room', { code, nickname: 'late', avatar: '🦊' })), 'ROOM_FULL');
    await phones[19]!.must('leave_room');
    await host.until((p) => p.state.players.length === 19);
    assert.ok(host.events.some((e) => e.name === 'player_left'));
  });

  test('ready flag, host-only actions, minimum players, kicking', async () => {
    const { phones, host } = await table(server, 4);
    const [, b, c] = phones as [Phone, Phone, Phone, Phone];
    await b.must('player_ready', { ready: true });
    await host.until((p) => p.state.players[1]!.ready);
    assert.equal(err(await b.send('start_game')), 'NOT_HOST');
    assert.equal(err(await b.send('update_settings', { ...host.state.settings, rounds: 7 })), 'NOT_HOST');
    assert.equal(err(await b.send('kick_player', { playerId: c.state.meId })), 'NOT_HOST');
    await host.must('kick_player', { playerId: c.state.meId });
    await c.until((p) => p.events.some((e) => (e.data as { error?: string })?.error === 'KICKED'));
    assert.equal(err(await c.send('player_ready', { ready: true })), 'NOT_IN_ROOM');
    await host.phase('WAITING_FOR_PLAYERS');
    assert.equal(err(await host.send('start_game')), 'NOT_ENOUGH_PLAYERS');
  });

  test('the crown moves when the host leaves or stays away, not on a short blip', async () => {
    const { phones, host } = await table(server, 5);
    const b = phones[1]!;
    await host.drop();
    await sleep(40);
    await host.resume();
    await sleep(200);
    assert.equal(b.state.hostId, host.state.meId);
    await host.drop();
    await b.until((p) => p.state.hostId === p.state.meId, 'new host');
    await b.must('leave_room');
    await phones[2]!.until((p) => p.state.hostId === p.state.meId, 'third host');
  });
});

describe('a round', () => {
  test('answers stay secret and anonymous, votes are guarded, scores are right', async () => {
    const { phones, host } = await table(server, 4);
    const [a, b, c, d] = phones as [Phone, Phone, Phone, Phone];
    assert.equal(err(await a.answer('too early')), 'WRONG_PHASE');
    await host.must('start_game');
    await Promise.all(phones.map((p) => p.phase('QUESTION_REVEAL')));
    assert.equal(new Set(phones.map((p) => p.state.question!.text)).size, 1);
    assert.equal(err(await a.answer('too early')), 'WRONG_PHASE');
    await Promise.all(phones.map((p) => p.phase('ANSWER_SUBMISSION')));
    assert.equal(new Set(phones.map((p) => p.state.phaseEndsAt)).size, 1);

    assert.equal(err(await a.answer('   ')), 'ANSWER_EMPTY');
    assert.equal(err(await a.answer('x'.repeat(201))), 'ANSWER_TOO_LONG');
    assert.equal(err(await a.answer('visit www.spam.com')), 'ANSWER_LINK');
    assert.equal(err(await a.answer('one', 'two')), 'BAD_REQUEST');
    assert.equal(err(await a.answer('answer A')), 'OK');
    assert.equal(err(await a.answer('answer A again')), 'ALREADY_SUBMITTED');
    await b.until((p) => p.events.some((e) => e.name === 'round_progress'));
    assert.ok(!JSON.stringify(b.events).includes('answer A'), 'nobody sees an answer before the reveal');
    // Three phones send at the very same moment
    const rest = await Promise.all([b.answer('<img src=x onerror=1>'), c.answer('answer C'), d.answer('answer D')]);
    assert.deepEqual(rest.map(err), ['OK', 'OK', 'OK']);

    await Promise.all(phones.map((p) => p.phase('ANSWER_REVEAL')));
    assert.ok(a.events.some((e) => e.name === 'submission_closed'));
    assert.equal(new Set(phones.map((p) => p.state.answers!.map((x) => x.label + x.text).join('|'))).size, 1, 'same cards, same order');
    assert.equal(err(await a.vote(others(a)[0]!.id)), 'WRONG_PHASE');
    await Promise.all(phones.map((p) => p.phase('VOTING')));
    for (const p of phones) {
      // Until the results no packet links an answer to its author
      const wire = JSON.stringify(p.events.filter((e) => ['answers_revealed', 'voting_started'].includes(e.name)));
      assert.ok(!wire.includes('authorId') && !wire.includes('playerId":"' ), 'no author on the wire');
      assert.equal(p.state.answers!.filter((x) => x.mine).length, 1);
    }
    assert.equal(err(await a.vote(by(a, 'answer A').id)), 'OWN_ANSWER');
    assert.equal(err(await a.vote('00000000-0000-4000-8000-000000000000')), 'ANSWER_NOT_FOUND');
    assert.equal(err(await a.vote('nonsense')), 'BAD_REQUEST');
    const targetC = by(a, 'answer C').id;
    assert.equal(err(await a.vote(targetC)), 'OK');
    assert.equal(err(await a.vote(by(a, 'answer D').id)), 'ALREADY_VOTED');
    // Two copies of the same vote in one burst: only one counts
    const twice = await Promise.all([b.vote(targetC), b.vote(targetC)]);
    assert.deepEqual(twice.map(err).sort(), ['ALREADY_VOTED', 'OK']);
    await c.vote(by(c, 'answer A').id);
    await d.vote(targetC);
    await Promise.all(phones.map((p) => p.phase('RESULTS')));

    const r = b.state.results!;
    assert.equal(r.totalVotes, 4);
    assert.deepEqual(r.answers.slice(0, 2).map((x) => [x.text, x.votes, x.place, x.points, x.authorId]), [
      ['answer C', 3, 1, 100, c.state.meId], ['answer A', 1, 2, 60, a.state.meId],
    ]);
    assert.deepEqual(r.answers.slice(2).map((x) => x.points), [0, 0]);
    assert.ok(!JSON.stringify(b.events).includes('voterId'), 'who voted for whom is never sent');
    await b.phase('NEXT_ROUND');
    assert.deepEqual(b.state.leaderboard!.map((x) => [x.score, x.rank]), [[100, 1], [60, 2], [0, 3], [0, 3]]);
    const q1 = r && b.events.find((e) => e.name === 'question_started')!.data as RoomView;
    await b.phase('QUESTION_REVEAL', 2);
    assert.notEqual(b.state.question!.text, q1.question!.text);
  });

  test('tie: both winners take first place', async () => {
    const { phones, host } = await table(server, 4);
    const [a, b, c, d] = phones as [Phone, Phone, Phone, Phone];
    await host.must('start_game');
    await d.phase('ANSWER_SUBMISSION');
    await Promise.all(phones.map((p) => p.answer(`from ${p.name}`)));
    await Promise.all(phones.map((p) => p.phase('VOTING')));
    await Promise.all([
      a.vote(by(a, 'from Player2').id), b.vote(by(b, 'from Player1').id),
      c.vote(by(c, 'from Player2').id), d.vote(by(d, 'from Player1').id),
    ]);
    await a.phase('RESULTS');
    assert.deepEqual(a.state.results!.answers.map((x) => [x.votes, x.points]), [[2, 100], [2, 100], [0, 0], [0, 0]]);
  });

  test('timers: silent players score nothing, an empty round skips voting', async () => {
    const { phones, host } = await table(server, 4);
    const [a, b] = phones as [Phone, Phone];
    await host.must('start_game');
    await a.phase('ANSWER_SUBMISSION');
    const { phaseStartedAt, phaseEndsAt } = a.state;
    assert.equal(phaseEndsAt! - phaseStartedAt, 1000); // 20 s at test speed
    await a.answer('only one');
    await a.phase('VOTING');
    assert.ok(Date.now() >= phaseEndsAt! - 5);
    assert.equal(a.state.canVote, false);
    await b.vote(others(b)[0]!.id);
    await a.phase('RESULTS'); // the other two let the clock run out
    assert.equal(a.state.results!.totalVotes, 1);
    assert.equal(a.state.results!.silentPlayerIds.length, 3);
    await a.phase('ANSWER_SUBMISSION', 2);
    assert.equal(err(await a.vote(a.state.meId)), 'WRONG_PHASE');
    await a.phase('RESULTS', 2);
    assert.deepEqual(a.state.results!.answers, []);
    assert.ok(!a.events.some((e) => e.name === 'answers_revealed' && (e.data as RoomView).round === 2));
  });

  test('disconnect and reconnect: identity, answer, score and round survive', async () => {
    const { phones, host, code } = await table(server, 5);
    const [a, b, c, d, e] = phones as [Phone, Phone, Phone, Phone, Phone];
    await host.must('start_game');
    await b.phase('ANSWER_SUBMISSION');
    await b.answer('written before the tunnel');
    const id = b.state.meId;
    await b.drop();
    await a.until((p) => p.state.players.some((x) => x.id === id && !x.connected));
    await Promise.all([a.answer('1'), c.answer('2'), d.answer('3'), e.answer('4')]);
    await a.phase('ANSWER_REVEAL');
    await b.resume();
    assert.equal(b.state.meId, id);
    assert.equal(b.state.round, 1);
    assert.equal(b.state.phase, 'ANSWER_REVEAL');
    assert.equal(b.state.answers!.find((x) => x.mine)!.text, 'written before the tunnel');
    const thief = server.phone('Thief');
    assert.equal(err(await thief.send('request_game_state', { code, token: 'x'.repeat(43) })), 'SESSION_INVALID');
    await Promise.all(phones.map((p) => p.phase('VOTING')));
    // Someone who drops during the vote does not hold the table up
    await e.drop();
    await a.until((p) => p.state.players.some((x) => !x.connected));
    await a.vote(by(a, 'written before the tunnel').id);
    await Promise.all([b, c, d].map((p) => p.vote(others(p)[0]!.id)));
    await b.phase('RESULTS');
    await e.resume();
    assert.equal(e.state.phase, 'RESULTS');
    assert.ok(b.state.players.find((x) => x.id === id)!.score > 0);
  });

  test('host drops mid-round: the game goes on under a new host', async () => {
    const { phones, host } = await table(server, 4);
    await host.must('start_game');
    await phones[1]!.phase('ANSWER_SUBMISSION');
    await host.drop();
    await phones[1]!.until((p) => p.state.hostId === p.state.meId);
    assert.equal(phones[1]!.state.phase, 'ANSWER_SUBMISSION');
    await Promise.all(phones.slice(1).map((p) => p.answer(p.name)));
    await phones[1]!.phase('ANSWER_REVEAL');
  });

  test('a phase never moves backwards or sideways', async () => {
    const { host, phones } = await table(server, 4);
    await host.must('start_game');
    assert.equal(err(await host.send('start_game')), 'WRONG_PHASE');
    assert.equal(err(await host.send('play_again')), 'WRONG_PHASE');
    assert.equal(err(await host.send('update_settings', host.state.settings)), 'WRONG_PHASE');
    assert.equal(err(await phones[1]!.send('set_player_nickname', { nickname: 'New', avatar: '🦊' })), 'WRONG_PHASE');
  });
});

describe('modes', () => {
  test('double trouble: two answers, neither can be your own vote', async () => {
    const { phones, host } = await table(server, 4, { mode: 'DOUBLE_TROUBLE' });
    const a = phones[1]!;
    await host.must('start_game');
    await a.phase('ANSWER_SUBMISSION');
    assert.equal(a.state.answersNeeded, 2);
    assert.equal(err(await a.answer('single')), 'BAD_REQUEST');
    assert.equal(err(await a.answer('Same', 'same')), 'ANSWERS_SAME');
    await Promise.all(phones.map((p) => p.answer(`${p.name} x`, `${p.name} y`)));
    await a.phase('VOTING');
    assert.equal(a.state.answers!.length, 8);
    for (const mine of a.state.answers!.filter((x) => x.mine)) assert.equal(err(await a.vote(mine.id)), 'OWN_ANSWER');
    assert.equal(err(await a.vote(others(a)[0]!.id)), 'OK');
  });

  test('speed chaos: 10 and 8 seconds', async () => {
    const { phones, host } = await table(server, 4, { mode: 'SPEED', answerSeconds: 60 });
    await host.must('start_game');
    await host.phase('ANSWER_SUBMISSION');
    assert.equal(host.state.phaseEndsAt! - host.state.phaseStartedAt, 500);
    await Promise.all(phones.map((p) => p.answer(p.name)));
    await host.phase('VOTING');
    assert.equal(host.state.phaseEndsAt! - host.state.phaseStartedAt, 400);
  });

  test('secret rule: only its owner sees it, the server checks it, results reveal it', async () => {
    const { phones, host } = await table(server, 8, { mode: 'SECRET_RULE' });
    await host.must('start_game');
    await Promise.all(phones.map((p) => p.phase('ANSWER_SUBMISSION')));
    for (const p of phones) {
      const s = p.state.secret!;
      assert.ok(s);
      let good = `${p.name} plain`;
      if (s.type === 'CONTAINS_WORD') good = `big ${s.word}s`;
      if (s.type === 'EXACT_WORDS') good = Array(s.count).fill('la').join(' ');
      if (s.type === 'IS_QUESTION') good = 'why not?';
      if (s.type === 'HAS_NUMBER') good = '42 reasons';
      if (['CONTAINS_WORD', 'EXACT_WORDS', 'IS_QUESTION', 'HAS_NUMBER'].includes(s.type)) {
        const r = await p.answer('nope');
        assert.equal(err(r), 'RULE_BROKEN');
        assert.deepEqual((r as { rule: unknown }).rule, s);
      }
      await p.must('submit_answer', { texts: [good] });
    }
    await host.phase('RESULTS');
    assert.ok(host.state.results!.answers.every((x) => x.secret));
  });
});

describe('chaos events', () => {
  /** Forces one event by filtering the server's own dice. */
  async function forced(type: ChaosType, run: (phones: Phone[], s: TestServer) => Promise<void>) {
    const s = await startServer({ eventChance: 1, timeScale: 0.02 });
    try {
      for (let attempt = 0; attempt < 90; attempt++) {
        const { phones, host } = await table(s, 4, { language: 'ky', chaosEvents: true });
        await host.must('start_game');
        await host.phase('NEXT_ROUND', 1);
        assert.ok(host.state.chaos, 'an event was announced between rounds');
        if (host.state.chaos.type !== type) { for (const p of phones) await p.must('leave_room'); continue; }
        await host.until((p) => p.events.some((e) => e.name === 'chaos_event'));
        await Promise.all(phones.map((p) => p.phase('ANSWER_SUBMISSION', 2)));
        await run(phones, s);
        return;
      }
      assert.fail(`${type} never came up`);
    } finally { await s.stop(); }
  }
  const play = async (phones: Phone[], text: (p: Phone) => string) => {
    const written = phones.map(text);
    for (const [i, p] of phones.entries()) await p.must('submit_answer', { texts: [written[i]!] });
    await Promise.all(phones.map((p) => p.phase('VOTING', 2)));
    const target = by(phones[1]!, written[0]!).id;
    for (const p of phones.slice(1)) await p.vote(target);
    await phones[0]!.phase('RESULTS', 2);
    return phones[0]!.state.results!;
  };

  test('double points', () => forced('DOUBLE_POINTS', async (ph) => {
    assert.equal((await play(ph, (p) => `жооп ${p.name}`)).answers[0]!.points, 200);
  }));
  test('chaos bonus', () => forced('CHAOS_BONUS', async (ph) => {
    assert.equal((await play(ph, (p) => `жооп ${p.name}`)).answers[0]!.points, 150);
  }));
  test('one word', () => forced('ONE_WORD', async (ph) => {
    assert.equal(err(await ph[0]!.answer('эки сөз')), 'RULE_BROKEN');
    assert.equal(err(await ph[0]!.answer('сөз')), 'OK');
  }));
  test('word restriction', () => forced('WORD_RESTRICTION', async (ph) => {
    const word = ph[0]!.state.chaos!.word!;
    assert.equal(err(await ph[0]!.answer('жок')), 'RULE_BROKEN');
    assert.equal(err(await ph[0]!.answer(`менин ${word}ым`)), 'OK');
  }));
  test('no english', () => forced('NO_ENGLISH', async (ph) => {
    assert.equal(err(await ph[0]!.answer('hello болду')), 'RULE_BROKEN');
    assert.equal(err(await ph[0]!.answer('салам болду')), 'OK');
  }));
  test('secret duo: two people know, both must use the word', () => forced('SECRET_DUO', async (ph) => {
    const pair = ph.filter((p) => p.state.duo);
    assert.equal(pair.length, 2);
    assert.equal(pair[0]!.state.duo!.partnerId, pair[1]!.state.meId);
    assert.equal(pair[0]!.state.duo!.word, pair[1]!.state.duo!.word);
    const r = await play(ph, (p) => `${p.name.slice(-1)} ${p.state.duo?.word ?? 'эч нерсе'}`);
    assert.equal(r.duo!.success, true);
    const winner = r.answers[0]!.authorId;
    for (const p of pair) assert.equal(r.gains[p.state.meId], p.state.meId === winner ? 130 : 30);
  }));

  test('switched off by the host: none ever', async () => {
    const s = await startServer({ eventChance: 1, timeScale: 0.01 });
    const { host } = await table(s, 4, { chaosEvents: false });
    await host.must('start_game');
    await host.until((p) => p.state.phase === 'GAME_FINISHED', 'the end', 15000);
    assert.ok(!host.events.some((e) => e.name === 'chaos_event'));
    await s.stop();
  });
});

describe('whole games', () => {
  async function fullGame(s: TestServer, phones: Phone[], rounds: number) {
    await phones[0]!.must('start_game');
    const totals = new Map<string, number>();
    for (let r = 1; r <= rounds; r++) {
      await Promise.all(phones.map((p) => p.phase('ANSWER_SUBMISSION', r)));
      const sent = await Promise.all(phones.map((p) => p.answer(`${p.name} round ${r}`)));
      assert.ok(sent.every((x) => x.ok));
      await Promise.all(phones.map((p) => p.phase('VOTING', r)));
      const orders = new Set(phones.map((p) => p.state.answers!.map((a) => a.id).join()));
      assert.equal(orders.size, 1);
      const votes = await Promise.all(phones.map((p) => p.vote(others(p)[(r * 7 + phones.indexOf(p)) % Math.min(4, others(p).length)]!.id)));
      assert.ok(votes.every((x) => x.ok));
      await Promise.all(phones.map((p) => p.phase('RESULTS', r)));
      const res = phones[0]!.state.results!;
      assert.equal(res.totalVotes, phones.length);
      assert.equal(res.answers.reduce((n, a) => n + a.votes, 0), phones.length);
      for (const [id, g] of Object.entries(res.gains)) totals.set(id, (totals.get(id) ?? 0) + g);
    }
    await Promise.all(phones.map((p) => p.phase('GAME_FINISHED')));
    for (const row of phones[0]!.state.final!.leaderboard) assert.equal(row.score, totals.get(row.playerId) ?? 0);
    assert.ok(phones[0]!.state.final!.achievements.length >= 4);
    assert.ok(phones[0]!.state.final!.bestAnswer);
  }

  test('4 players, start to finish, then a rematch; everything reaches PostgreSQL', async () => {
    const { phones, host, code } = await table(server, 4);
    await fullGame(server, phones, 5);
    assert.equal(err(await phones[1]!.send('play_again')), 'NOT_HOST');
    await host.must('play_again');
    await host.phase('READY');
    assert.ok(host.state.players.every((p) => p.score === 0));
    await fullGame(server, phones, 5);
    if (!server.db) return;
    await server.recorder!.flush();
    const room = await server.db.gameRoom.findUniqueOrThrow({
      where: { roomCode: code },
      include: { players: true, achievements: true, rounds: { include: { answers: true, votes: true } } },
    });
    assert.equal(room.hostId, host.state.meId);
    assert.equal(room.status, 'GAME_FINISHED');
    assert.equal(room.rounds.length, 10);
    assert.ok(room.rounds.every((r) => r.answers.length === 4 && r.votes.length === 4 && r.endedAt && r.questionId));
    assert.ok(room.players.every((p) => p.sessionTokenHash.length === 64));
    assert.ok(room.achievements.length >= 8);
    const v = room.rounds[0]!.votes[0]!;
    // The database itself refuses a second vote
    await assert.rejects(server.db.vote.create({ data: { roundId: v.roundId, voterId: v.voterId, answerId: v.answerId } }), /Unique constraint/);
    assert.equal(server.recorder!.failures, 0);
  });

  test('20 players in one room and three more rooms at the same time', { timeout: 90_000 }, async () => {
    const big = await table(server, 20, { mode: 'CLASSIC' });
    const small = await Promise.all([table(server, 4, { language: 'ky' }), table(server, 6, { language: 'ru' }), table(server, 5)]);
    await Promise.all([fullGame(server, big.phones, 5), ...small.map((t) => fullGame(server, t.phones, 5))]);
    assert.match(small[0]!.phones[0]!.events.map((e) => (e.data as RoomView)?.question?.text ?? '').join(), /[а-яөүң]/);
  });

  test('abandoned rooms are swept away', async () => {
    const s = await startServer({ emptyRoomMs: 100 });
    const { phones } = await table(s, 4);
    for (const p of phones) await p.drop();
    await sleep(50);
    s.manager.sweep();
    assert.equal(s.manager.count, 1);
    s.manager.sweep(Date.now() + 200);
    assert.equal(s.manager.count, 0);
    await s.stop();
  });

  test('flooding is cut off', async () => {
    const s = await startServer({ rateLimits: true });
    const p = s.phone('Spammer');
    const r = await Promise.all(Array.from({ length: 80 }, () => p.send('player_ready', { ready: true })));
    assert.ok(r.filter((x) => err(x) === 'RATE_LIMITED').length >= 35);
    await s.stop();
  });
});

describe('admin API', () => {
  const call = (path: string, init: RequestInit = {}, token = '') =>
    fetch(`${server.url}/api/admin${path}`, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` } });
  test('login, create, edit, translate, import, delete', async () => {
    assert.equal((await call('/questions')).status, 401);
    assert.equal((await call('/questions', {}, `${Date.now() + 1e6}.forged`)).status, 401);
    assert.equal((await call('/login', { method: 'POST', body: '{"password":"no"}' })).status, 401);
    const { token } = await (await call('/login', { method: 'POST', body: '{"password":"test-password"}' })).json() as { token: string };
    const stamp = Date.now();
    const made = await call('/questions', { method: 'POST', body: JSON.stringify({ text: `Why test ${stamp}?`, language: 'en', category: 'random' }) }, token);
    assert.equal(made.status, 201);
    const q = await made.json() as { id: string; groupKey: string };
    const tr = { text: `Эмне үчүн ${stamp}?`, language: 'ky', category: 'random', groupKey: q.groupKey };
    const t = await call('/questions', { method: 'POST', body: JSON.stringify(tr) }, token);
    assert.equal(t.status, 201);
    assert.equal((await call('/questions', { method: 'POST', body: JSON.stringify(tr) }, token)).status, 409);
    const patched = await (await call(`/questions/${q.id}`, { method: 'PATCH', body: '{"isActive":false,"modes":["ALIEN"]}' }, token)).json() as { isActive: boolean };
    assert.equal(patched.isActive, false);
    const imp = await (await call('/import', { method: 'POST', body: JSON.stringify({ items: [
      { text: `Import ${stamp}?`, language: 'en', category: 'food' }, { text: `Import ${stamp}?`, language: 'en', category: 'food' }, { text: 'x', language: 'en', category: 'food' },
    ] }) }, token)).json();
    assert.deepEqual(imp, { added: 1, duplicates: 1, invalid: [3] });
    const { items } = await (await call('/questions', {}, token)).json() as { items: { id: string; text: string }[] };
    for (const i of items.filter((x) => x.text.includes(String(stamp)))) assert.equal((await call(`/questions/${i.id}`, { method: 'DELETE' }, token)).status, 204);
    assert.equal((await call(`/questions/${q.id}`, { method: 'DELETE' }, token)).status, 404);
  });
});

describe('who wrote it, reactions, own questions, themes', () => {
  const toGuess = async (guessers: number) => {
    const { phones, host } = await table(server, 4, { guessAuthor: true });
    await host.must('start_game');
    await Promise.all(phones.map((p) => p.phase('ANSWER_SUBMISSION')));
    for (const p of phones.slice(0, guessers)) await p.must('submit_answer', { texts: [`by ${p.name}`] });
    return phones as [Phone, Phone, Phone, Phone];
  };
  const crown = async ([a, b, c, d]: [Phone, Phone, Phone, Phone]) => {
    await Promise.all([a, b, c, d].map((p) => p.phase('VOTING')));
    const target = by(b, 'by Player1').id;
    for (const p of [b, c, d]) await p.vote(target);
    await a.vote(by(a, 'by Player2').id);
  };

  test('right guesses earn 20, the author stays hidden and cannot profit from a decoy', async () => {
    const phones = await toGuess(4);
    const [a, b, c, d] = phones;
    await crown(phones);
    await Promise.all(phones.map((p) => p.phase('GUESS_AUTHOR')));
    assert.equal(a.state.guess!.mine, true);
    for (const p of phones) {
      assert.equal(p.state.guess!.text, 'by Player1');
      assert.equal(p.state.guess!.candidateIds.length, 3);
      assert.ok(!p.state.guess!.candidateIds.includes(p.state.meId));
      assert.ok(!JSON.stringify(p.events.filter((e) => e.name === 'guess_started')).includes('authorId'));
    }
    const author = a.state.meId;
    assert.equal(err(await b.send('submit_guess', { playerId: b.state.meId })), 'BAD_REQUEST');
    assert.equal(err(await b.send('submit_guess', { playerId: author })), 'OK');
    assert.equal(err(await b.send('submit_guess', { playerId: author })), 'ALREADY_GUESSED');
    await c.must('submit_guess', { playerId: b.state.meId });
    await d.must('submit_guess', { playerId: author });
    await a.must('submit_guess', { playerId: b.state.meId });
    await b.phase('RESULTS');
    const r = b.state.results!;
    assert.deepEqual([...r.guess!.correctIds].sort(), [b.state.meId, d.state.meId].sort());
    assert.equal(r.guess!.uncaught, false);
    assert.deepEqual([a, b, c, d].map((p) => r.gains[p.state.meId] ?? 0), [100, 80, 0, 20]);
  });

  test('an author nobody finds earns 50; idle players only cost time', async () => {
    const phones = await toGuess(4);
    const [a, b, c] = phones;
    await crown(phones);
    await b.phase('GUESS_AUTHOR');
    await b.must('submit_guess', { playerId: c.state.meId });
    await a.phase('RESULTS');
    assert.equal(a.state.results!.guess!.uncaught, true);
    assert.equal(a.state.results!.gains[a.state.meId], 150);
  });

  test('two authors: no guessing', async () => {
    const phones = await toGuess(2);
    const [a, b] = phones;
    await b.phase('VOTING');
    await b.vote(by(b, 'by Player1').id);
    await a.phase('RESULTS');
    assert.equal(a.state.results!.guess, null);
  });

  test('reactions are pooled, nameless and ignored outside the show', async () => {
    const phones = await toGuess(3);
    const [a, b, , d] = phones;
    a.socket.emit('react', { emoji: '😂' });
    await a.must('request_game_state');
    await d.must('submit_answer', { texts: ['last one'] });
    await a.phase('ANSWER_REVEAL');
    for (let i = 0; i < 3; i++) a.socket.emit('react', { emoji: '🍅' });
    a.socket.emit('react', { emoji: '<b>' as never });
    await b.until((p) => p.events.some((e) => e.name === 'reactions'), 'reactions');
    const all = b.events.filter((e) => e.name === 'reactions').map((e) => e.data as Record<string, number>);
    assert.deepEqual([...new Set(all.flatMap((x) => Object.keys(x)))], ['🍅']);
    assert.equal(all.reduce((n, x) => n + x['🍅']!, 0), 3);
  });

  test('own questions: limits, moderation, privacy, and they really get asked', async () => {
    const { phones, host } = await table(server, 4);
    const [, b, c] = phones as [Phone, Phone, Phone, Phone];
    const add = async (p: Phone, text: string) => err(await p.send('add_question', { text }));
    assert.equal(await add(b, 'hm'), 'QUESTION_BAD');
    assert.equal(await add(b, 'what the fuck is this?'), 'QUESTION_BAD');
    assert.equal(await add(b, 'see www.spam.com now?'), 'QUESTION_BAD');
    assert.equal(await add(b, 'Own question one?'), 'OK');
    assert.equal(await add(c, 'own question ONE?'), 'QUESTION_BAD');
    assert.equal(await add(b, 'Own question two?'), 'OK');
    assert.equal(await add(b, 'Own question three?'), 'QUESTION_LIMIT');
    assert.equal(await add(c, 'Own question bad?'), 'OK');
    await host.until((p) => p.state.ownQuestions.total === 3);
    assert.equal(host.state.ownQuestions.all!.length, 3);
    assert.equal(c.state.ownQuestions.all, null);
    assert.ok(!JSON.stringify(c.events).includes('Own question two?'));
    const target = host.state.ownQuestions.all!.find((q) => q.text.includes('bad'))!.id;
    assert.equal(err(await b.send('remove_question', { id: target })), 'BAD_REQUEST');
    await host.must('remove_question', { id: target });
    await host.must('start_game');
    const seen: string[] = [];
    for (let r = 1; r <= 5; r++) {
      await host.phase('QUESTION_REVEAL', r);
      if (host.state.question!.fromRoom) seen.push(host.state.question!.text);
      for (const p of phones) await p.phase('ANSWER_SUBMISSION', r);
      await host.phase('RESULTS', r);
    }
    assert.deepEqual(seen.sort(), ['Own question one?', 'Own question two?']);
    if (server.recorder) { await server.recorder.flush(); assert.equal(server.recorder.failures, 0); }
  });

  test('themes draw only from their categories; New Year stays out of the mix', () => {
    const draw = (theme: 'MIX' | 'NEW_YEAR' | 'STUDENT') => {
      const used = new Set<string>();
      return Array.from({ length: 60 }, () => {
        const q = server.library.next({ language: 'ky', mode: 'CLASSIC', rounds: 5, chaosEvents: true, answerSeconds: 20, guessAuthor: true, theme }, used, null)!;
        used.add(q.groupKey);
        return q.category;
      });
    };
    assert.ok(draw('NEW_YEAR').every((c) => c === 'newyear'));
    assert.ok(!draw('MIX').includes('newyear'));
    assert.ok(draw('STUDENT').every((c) => ['school', 'social', 'technology', 'relationships'].includes(c)));
  });
});
