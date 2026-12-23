import { randomInt, randomUUID } from 'node:crypto';
import {
  ANSWER_MAX, DUO_BONUS_POINTS, GUESS_MIN_AUTHORS, GUESS_POINTS, MAX_PLAYERS, MIN_PLAYERS, OWN_QUESTIONS_MAX,
  OWN_QUESTION_MAX_LENGTH, OWN_QUESTION_MIN_LENGTH, UNCAUGHT_POINTS, firstBrokenRule,
  type AnswerView, type Category, type ChaosType, type ChaosView, type ErrorCode, type FinalResults, type GuessView, type LeaderboardRow,
  type Phase, type PlayerView, type Reaction, type RoomView, type RoundResults, type Rule, type ServerToClient, type Settings,
  type StateEvent,
} from '../../../shared/protocol.ts';
import { computeAchievements, emptyStats, type PlayerStats } from './achievements.ts';
import { eventRules, pick, randomSecret, randomWord, rollEvent, shuffle, type Rng } from './chaos.ts';
import { cleanText, hasLink, isCrude, maskText } from './moderation.ts';
import type { Recorder } from './recorder.ts';
import { rankBy, scoreAnswers } from './scoring.ts';

export class GameError extends Error {
  constructor(readonly code: ErrorCode, readonly rule?: Rule) { super(code); }
}

export interface PickedQuestion { id: string; groupKey: string; text: string; category: Category; fromRoom?: boolean }

export interface RoomDeps {
  /** Sends one event to one player's phone, if it is connected. */
  send<E extends keyof ServerToClient>(playerId: string, event: E, ...args: Parameters<ServerToClient[E]>): void;
  nextQuestion(settings: Settings, usedKeys: Set<string>, lastCategory: string | null): PickedQuestion | null;
  recorder: Recorder;
  /** Multiplies every phase length; tests use small values. */
  timeScale: number;
  eventChance: number;
  hostGraceMs: number;
  roomTtlMs: number;
  rng?: Rng;
}

interface Player {
  id: string; userId: string; tokenHash: string; nickname: string; avatar: string;
  score: number; ready: boolean; connected: boolean; left: boolean; stats: PlayerStats;
}

interface Answer { id: string; playerId: string; slot: number; text: string; label: string }

interface Round {
  id: string;
  question: PickedQuestion;
  seed: number;
  chaos: ChaosView | null;
  secrets: Map<string, Rule>;
  duo: { ids: [string, string]; word: string } | null;
  answers: Answer[];
  votes: Map<string, string>;
  /** The winning answer whose author the table is looking for */
  guessAnswer: Answer | null;
  guesses: Map<string, string>;
  results: RoundResults | null;
}

const TRANSITIONS: Record<Phase, Phase[]> = {
  WAITING_FOR_PLAYERS: ['READY'],
  READY: ['WAITING_FOR_PLAYERS', 'QUESTION_REVEAL'],
  QUESTION_REVEAL: ['ANSWER_SUBMISSION', 'GAME_FINISHED'],
  ANSWER_SUBMISSION: ['ANSWER_REVEAL', 'RESULTS', 'GAME_FINISHED'],
  ANSWER_REVEAL: ['VOTING', 'GAME_FINISHED'],
  VOTING: ['GUESS_AUTHOR', 'RESULTS', 'GAME_FINISHED'],
  GUESS_AUTHOR: ['RESULTS', 'GAME_FINISHED'],
  RESULTS: ['NEXT_ROUND', 'GAME_FINISHED'],
  NEXT_ROUND: ['QUESTION_REVEAL', 'GAME_FINISHED'],
  GAME_FINISHED: ['WAITING_FOR_PLAYERS'],
};

const cryptoRng: Rng = () => randomInt(2 ** 40) / 2 ** 40;
const labelFor = (i: number) => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));

/** One table of players and one game at a time. All rules live here. */
export class Room {
  readonly id = randomUUID();
  readonly createdAt = Date.now();
  phase: Phase = 'WAITING_FOR_PLAYERS';
  hostId: string | null = null;
  lastActivity = Date.now();
  closed = false;
  emptySince: number | null = null;

  private players = new Map<string, Player>();
  private rev = 0;
  private gameNumber = 0;
  private roundNo = 0;
  private round: Round | null = null;
  private nextChaos: ChaosView | null = null;
  private lastChaos: ChaosType | null = null;
  private lastCategory: string | null = null;
  private usedKeys = new Set<string>();
  private own: { id: string; playerId: string; text: string }[] = [];
  /** Rounds of this game that will use a question written by the players */
  private ownRounds = new Set<number>();
  private pendingReactions: Partial<Record<Reaction, number>> = {};
  private reactionTimer: NodeJS.Timeout | null = null;
  private leaderboard: LeaderboardRow[] | null = null;
  private final: Omit<FinalResults, 'myStats'> | null = null;
  private best: FinalResults['bestAnswer'] = null;
  private revealStepMs = 0;
  private phaseStartedAt = Date.now();
  private phaseEndsAt: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private hostTimer: NodeJS.Timeout | null = null;
  private readonly rng: Rng;

  constructor(readonly code: string, public settings: Settings, private readonly deps: RoomDeps) {
    this.rng = deps.rng ?? cryptoRng;
    deps.recorder.roomCreated({ id: this.id, code, settings, expiresAt: this.expiresAt });
  }

  get expiresAt() { return new Date(this.lastActivity + this.deps.roomTtlMs); }
  get present() { return [...this.players.values()].filter((p) => !p.left); }
  get online() { return this.present.filter((p) => p.connected); }
  get inLobby() { return this.phase === 'WAITING_FOR_PLAYERS' || this.phase === 'READY'; }
  get inRound() { return !this.inLobby && this.phase !== 'GAME_FINISHED'; }

  // ------------------------------------------------------------- membership

  join(p: { nickname: string; avatar: string; tokenHash: string }): Player {
    if (this.present.length >= MAX_PLAYERS) throw new GameError('ROOM_FULL');
    const nickname = this.checkNick(p.nickname);
    const player: Player = {
      id: randomUUID(), userId: randomUUID(), tokenHash: p.tokenHash, nickname, avatar: p.avatar,
      score: 0, ready: false, connected: true, left: false, stats: emptyStats(),
    };
    this.players.set(player.id, player);
    this.deps.recorder.playerJoined({ id: player.id, userId: player.userId, roomId: this.id, nickname, avatar: p.avatar, tokenHash: p.tokenHash });
    if (!this.hostId) this.setHost(player.id);
    for (const other of this.online) {
      if (other.id !== player.id) this.deps.send(other.id, 'player_joined', { playerId: player.id, nickname, avatar: player.avatar });
    }
    this.membershipChanged();
    return player;
  }

  findByTokenHash(hash: string) { return this.present.find((p) => p.tokenHash === hash); }

  setConnected(playerId: string, connected: boolean) {
    const p = this.players.get(playerId);
    if (!p || p.left || p.connected === connected) return;
    p.connected = connected;
    this.deps.recorder.playerChanged({ id: p.id, connected });
    if (!connected && playerId === this.hostId) this.scheduleHostTransfer();
    if (connected && (!this.hostId || !this.players.get(this.hostId)?.connected)) this.scheduleHostTransfer();
    this.membershipChanged();
  }

  /** Leaving on purpose: gone from the lobby, or marked as left while a game runs. */
  leave(playerId: string) {
    const p = this.players.get(playerId);
    if (!p || p.left) return;
    p.connected = false;
    p.left = true;
    if (this.inLobby) {
      this.players.delete(playerId);
      this.deps.recorder.playerRemoved(playerId);
    } else {
      this.deps.recorder.playerChanged({ id: playerId, connected: false });
    }
    if (this.hostId === playerId) {
      this.hostId = null;
      this.promoteHost();
    }
    for (const other of this.online) this.deps.send(other.id, 'player_left', { playerId, nickname: p.nickname });
    this.membershipChanged();
  }

  kick(byId: string, targetId: string) {
    this.requireHost(byId);
    if (byId === targetId || !this.players.has(targetId)) throw new GameError('BAD_REQUEST');
    this.own = this.own.filter((q) => q.playerId !== targetId);
    this.leave(targetId);
  }

  // ------------------------------------------------------------- questions from the players

  addQuestion(playerId: string, raw: string) {
    this.mustGet(playerId);
    if (!this.inLobby) throw new GameError('WRONG_PHASE');
    if (this.own.filter((q) => q.playerId === playerId).length >= OWN_QUESTIONS_MAX) throw new GameError('QUESTION_LIMIT');
    const text = cleanText(raw);
    const same = this.own.some((q) => q.text.toLocaleLowerCase('ru') === text.toLocaleLowerCase('ru'));
    if (text.length < OWN_QUESTION_MIN_LENGTH || text.length > OWN_QUESTION_MAX_LENGTH || same || isCrude(text) || hasLink(text)) {
      throw new GameError('QUESTION_BAD');
    }
    this.own.push({ id: randomUUID(), playerId, text });
    this.touch();
    this.broadcast('lobby_updated');
  }

  removeQuestion(playerId: string, id: string) {
    this.mustGet(playerId);
    if (!this.inLobby) throw new GameError('WRONG_PHASE');
    const q = this.own.find((x) => x.id === id);
    if (!q || (q.playerId !== playerId && this.hostId !== playerId)) throw new GameError('BAD_REQUEST');
    this.own = this.own.filter((x) => x !== q);
    this.broadcast('lobby_updated');
  }

  /** Taps are pooled, so twenty excited thumbs cost five small packets a second. */
  react(playerId: string, emoji: Reaction) {
    this.mustGet(playerId);
    if (!['ANSWER_REVEAL', 'GUESS_AUTHOR', 'RESULTS', 'GAME_FINISHED'].includes(this.phase)) return;
    this.pendingReactions[emoji] = (this.pendingReactions[emoji] ?? 0) + 1;
    this.reactionTimer ??= setTimeout(() => {
      this.reactionTimer = null;
      const batch = this.pendingReactions;
      this.pendingReactions = {};
      if (!this.closed) for (const p of this.online) this.deps.send(p.id, 'reactions', batch);
    }, 200);
  }

  rename(playerId: string, nickname: string, avatar: string) {
    const p = this.mustGet(playerId);
    if (!this.inLobby) throw new GameError('WRONG_PHASE');
    p.nickname = this.checkNick(nickname, playerId);
    p.avatar = avatar;
    this.deps.recorder.playerChanged({ id: p.id, userId: p.userId, nickname: p.nickname, avatar });
    this.broadcast('lobby_updated');
  }

  setReady(playerId: string, ready: boolean) {
    const p = this.mustGet(playerId);
    if (!this.inLobby) throw new GameError('WRONG_PHASE');
    p.ready = ready;
    this.deps.recorder.playerChanged({ id: p.id, ready });
    this.broadcast('lobby_updated');
  }

  private checkNick(raw: string, selfId?: string) {
    const nick = cleanText(raw);
    if (!/[\p{L}\p{N}]/u.test(nick) || isCrude(nick) || hasLink(nick)) throw new GameError('NICK_BAD');
    const same = (s: string) => s.toLocaleLowerCase('ru');
    if (this.present.some((p) => p.id !== selfId && same(p.nickname) === same(nick))) throw new GameError('NICK_TAKEN');
    return nick;
  }

  private mustGet(playerId: string) {
    const p = this.players.get(playerId);
    if (!p || p.left) throw new GameError('NOT_IN_ROOM');
    return p;
  }

  private requireHost(playerId: string) {
    this.mustGet(playerId);
    if (this.hostId !== playerId) throw new GameError('NOT_HOST');
  }

  private setHost(id: string | null) {
    this.hostId = id;
    this.deps.recorder.roomChanged({ id: this.id, hostId: id });
  }

  /** A locked phone drops for a second or two; the crown moves only if it stays away. */
  private scheduleHostTransfer() {
    if (this.hostTimer) return;
    this.hostTimer = setTimeout(() => {
      this.hostTimer = null;
      if (this.closed || (this.hostId && this.players.get(this.hostId)?.connected)) return;
      if (this.promoteHost()) this.broadcast('lobby_updated');
    }, this.deps.hostGraceMs);
  }

  private promoteHost() {
    const next = this.online[0];
    if (!next || next.id === this.hostId) return false;
    this.setHost(next.id);
    return true;
  }

  private membershipChanged() {
    this.touch();
    if (this.inLobby) {
      const enough = this.online.length >= MIN_PLAYERS;
      if (enough && this.phase === 'WAITING_FOR_PLAYERS') this.go('READY', null);
      else if (!enough && this.phase === 'READY') this.go('WAITING_FOR_PLAYERS', null);
    }
    this.broadcast('lobby_updated');
    if (this.inRound) {
      // One person cannot play a voting game
      if (this.present.length < 2) this.finish();
      else this.advanceIfEveryoneIsDone();
    }
  }

  touch() { this.lastActivity = Date.now(); }

  // ------------------------------------------------------------- host actions

  updateSettings(playerId: string, settings: Settings) {
    this.requireHost(playerId);
    if (!this.inLobby) throw new GameError('WRONG_PHASE');
    this.settings = settings;
    this.deps.recorder.roomChanged({ id: this.id, settings });
    this.broadcast('lobby_updated');
  }

  start(playerId: string) {
    this.requireHost(playerId);
    if (!this.inLobby) throw new GameError('WRONG_PHASE');
    if (this.online.length < MIN_PLAYERS) throw new GameError('NOT_ENOUGH_PLAYERS');
    // Own questions fill up to 60% of the rounds, in random places; the rest wait for the rematch
    const { rounds } = this.settings;
    const share = Math.min(this.own.length, Math.ceil(rounds * 0.6));
    this.ownRounds = new Set(shuffle(Array.from({ length: rounds }, (_, i) => i + 1), this.rng).slice(0, share));
    this.roundNo = 0;
    const question = this.drawQuestion();
    if (!question) throw new GameError('NO_QUESTIONS');
    this.touch();
    this.gameNumber += 1;
    this.nextChaos = null;
    this.lastChaos = null;
    this.best = null;
    this.final = null;
    this.leaderboard = null;
    for (const p of this.players.values()) {
      p.score = 0;
      p.stats = emptyStats();
      this.deps.recorder.playerChanged({ id: p.id, score: 0 });
    }
    this.beginRound(question, 'game_started');
  }

  playAgain(playerId: string) {
    this.requireHost(playerId);
    if (this.phase !== 'GAME_FINISHED') throw new GameError('WRONG_PHASE');
    this.touch();
    for (const p of [...this.players.values()]) {
      if (p.left) this.players.delete(p.id);
      p.ready = false;
      p.score = 0;
    }
    this.round = null;
    this.final = null;
    this.leaderboard = null;
    this.roundNo = 0;
    this.go('WAITING_FOR_PLAYERS', null);
    this.membershipChanged();
  }

  // ------------------------------------------------------------- state machine

  /** The only place where the phase changes. Unknown moves throw. */
  private go(to: Phase, seconds: number | null, then?: () => void) {
    if (!TRANSITIONS[this.phase].includes(to)) throw new Error(`Illegal transition ${this.phase} -> ${to}`);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = to;
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = null;
    this.deps.recorder.roomChanged({ id: this.id, status: to, round: this.roundNo, expiresAt: this.expiresAt });
    if (this.round && this.inRound && to !== 'NEXT_ROUND') {
      this.deps.recorder.roundChanged({ id: this.round.id, status: to, ended: to === 'RESULTS' });
    }
    if (seconds !== null && then) {
      const ms = Math.round(seconds * 1000 * this.deps.timeScale);
      this.phaseEndsAt = this.phaseStartedAt + ms;
      this.timer = setTimeout(() => {
        if (this.closed || this.phase !== to) return;
        try { then(); } catch (e) { console.error(`[room ${this.code}]`, e); }
      }, ms);
    }
  }

  private get speed() { return this.settings.mode === 'SPEED'; }

  private drawQuestion(): PickedQuestion | null {
    if (this.ownRounds.has(this.roundNo + 1) && this.own.length) {
      const own = pick(this.own, this.rng);
      this.own = this.own.filter((x) => x !== own);
      return { id: own.id, groupKey: own.id, text: own.text, category: 'random', fromRoom: true };
    }
    const q = this.deps.nextQuestion(this.settings, this.usedKeys, this.lastCategory);
    if (q) {
      this.usedKeys.add(q.groupKey);
      this.lastCategory = q.category;
    }
    return q;
  }

  private beginRound(question: PickedQuestion | null, event: StateEvent) {
    if (!question) return this.finish();
    this.roundNo += 1;
    const chaos = this.nextChaos;
    const online = this.online;
    this.round = {
      id: randomUUID(), question, seed: Math.floor(this.rng() * 1e6), chaos,
      secrets: new Map(), duo: null, answers: [], votes: new Map(), guessAnswer: null, guesses: new Map(), results: null,
    };
    if (this.settings.mode === 'SECRET_RULE') for (const p of online) this.secretOf(p.id);
    if (chaos?.type === 'SECRET_DUO' && online.length >= 2) {
      const [a, b] = shuffle(online, this.rng);
      this.round.duo = { ids: [a!.id, b!.id], word: randomWord(this.settings.language, this.rng) };
    }
    const seconds = (this.speed ? 3 : 5) + (chaos ? 3 : 0) + (this.settings.mode === 'SECRET_RULE' ? 2 : 0);
    this.go('QUESTION_REVEAL', seconds, () => this.openSubmissions());
    this.deps.recorder.roundStarted({
      id: this.round.id, roomId: this.id, questionId: question.id, game: this.gameNumber, round: this.roundNo,
      chaos, duo: this.round.duo,
    });
    if (event === 'game_started') this.broadcast('game_started');
    this.broadcast('question_started');
  }

  /** Someone who joins mid-round still gets a secret rule. */
  private secretOf(playerId: string): Rule {
    const r = this.round!;
    if (!r.secrets.has(playerId)) r.secrets.set(playerId, randomSecret(this.settings.language, this.rng));
    return r.secrets.get(playerId)!;
  }

  private openSubmissions() {
    const base = this.speed ? 10 : this.settings.answerSeconds;
    this.go('ANSWER_SUBMISSION', this.settings.mode === 'DOUBLE_TROUBLE' ? base * 1.5 : base, () => this.closeSubmissions());
    this.broadcast('submission_started');
  }

  submit(playerId: string, texts: string[]) {
    this.mustGet(playerId);
    const r = this.round;
    if (this.phase !== 'ANSWER_SUBMISSION' || !r) throw new GameError('WRONG_PHASE');
    if (r.answers.some((a) => a.playerId === playerId)) throw new GameError('ALREADY_SUBMITTED');
    if (texts.length !== this.answersNeeded) throw new GameError('BAD_REQUEST');
    const rules = this.rulesFor(playerId);
    const clean = texts.map((raw) => {
      const text = cleanText(raw);
      if (!text) throw new GameError('ANSWER_EMPTY');
      if (text.length > ANSWER_MAX) throw new GameError('ANSWER_TOO_LONG');
      if (hasLink(text)) throw new GameError('ANSWER_LINK');
      const broken = firstBrokenRule(text, rules);
      if (broken) throw new GameError('RULE_BROKEN', broken);
      return maskText(text);
    });
    if (new Set(clean.map((t) => t.toLowerCase())).size !== clean.length) throw new GameError('ANSWERS_SAME');
    const added = clean.map((text, slot) => ({ id: randomUUID(), playerId, slot, text, label: '' }));
    r.answers.push(...added);
    this.touch();
    this.deps.recorder.answersSubmitted(added.map((a) => ({ ...a, roundId: r.id })));
    this.deps.send(playerId, 'lobby_updated', this.viewFor(playerId));
    this.sendProgress();
    this.advanceIfEveryoneIsDone();
  }

  private closeSubmissions() {
    const r = this.round!;
    for (const p of this.online) this.deps.send(p.id, 'submission_closed', { round: this.roundNo });
    if (r.answers.length === 0) return this.showResults();
    r.answers = shuffle(r.answers, this.rng).map((a, i) => ({ ...a, label: labelFor(i) }));
    this.deps.recorder.answersLabelled(r.answers);
    const n = r.answers.length;
    const step = Math.min(2.8, Math.max(1.1, 28 / n)) * (this.speed ? 0.65 : 1);
    this.revealStepMs = Math.round(step * 1000 * this.deps.timeScale);
    this.go('ANSWER_REVEAL', step * n + 0.8, () => this.openVoting());
    this.broadcast('answers_revealed');
  }

  private openVoting() {
    // Long lists take longer to scroll through: one more second for every answer past twelve
    const extra = Math.max(0, this.round!.answers.length - 12);
    this.go('VOTING', (this.speed ? 8 : 15) + extra, () => this.closeVoting());
    this.broadcast('voting_started');
    this.advanceIfEveryoneIsDone();
  }

  vote(playerId: string, answerId: string) {
    this.mustGet(playerId);
    const r = this.round;
    if (this.phase !== 'VOTING' || !r) throw new GameError('WRONG_PHASE');
    if (r.votes.has(playerId)) throw new GameError('ALREADY_VOTED');
    const answer = r.answers.find((a) => a.id === answerId);
    if (!answer) throw new GameError('ANSWER_NOT_FOUND');
    if (answer.playerId === playerId) throw new GameError('OWN_ANSWER');
    r.votes.set(playerId, answerId);
    this.touch();
    this.deps.recorder.voteCast({ roundId: r.id, voterId: playerId, answerId });
    this.deps.send(playerId, 'lobby_updated', this.viewFor(playerId));
    this.sendProgress();
    this.advanceIfEveryoneIsDone();
  }

  private closeVoting() {
    const r = this.round!;
    for (const p of this.online) this.deps.send(p.id, 'voting_closed', { round: this.roundNo });
    const authors = new Set(r.answers.map((a) => a.playerId));
    const count = (a: Answer) => [...r.votes.values()].filter((v) => v === a.id).length;
    const best = Math.max(0, ...r.answers.map(count));
    if (!this.settings.guessAuthor || best === 0 || authors.size < GUESS_MIN_AUTHORS) return this.showResults();
    r.guessAnswer = pick(r.answers.filter((a) => count(a) === best), this.rng);
    this.go('GUESS_AUTHOR', this.speed ? 7 : 12, () => this.showResults());
    this.broadcast('guess_started');
  }

  guess(playerId: string, suspectId: string) {
    this.mustGet(playerId);
    const r = this.round;
    if (this.phase !== 'GUESS_AUTHOR' || !r) throw new GameError('WRONG_PHASE');
    if (r.guesses.has(playerId)) throw new GameError('ALREADY_GUESSED');
    if (suspectId === playerId || !r.answers.some((a) => a.playerId === suspectId)) throw new GameError('BAD_REQUEST');
    r.guesses.set(playerId, suspectId);
    this.touch();
    this.deps.send(playerId, 'lobby_updated', this.viewFor(playerId));
    this.sendProgress();
    this.advanceIfEveryoneIsDone();
  }

  private canVote(playerId: string) {
    return !!this.round?.answers.some((a) => a.playerId !== playerId);
  }

  /** Who the current phase is still waiting for. */
  private get progress() {
    const r = this.round;
    if (!r) return { done: 0, expected: 0 };
    if (this.phase === 'ANSWER_SUBMISSION') {
      const has = (id: string) => r.answers.some((a) => a.playerId === id);
      const group = this.present.filter((p) => p.connected || has(p.id));
      return { done: group.filter((p) => has(p.id)).length, expected: group.length };
    }
    if (this.phase === 'VOTING') {
      const group = this.present.filter((p) => (p.connected && this.canVote(p.id)) || r.votes.has(p.id));
      return { done: group.filter((p) => r.votes.has(p.id)).length, expected: group.length };
    }
    if (this.phase === 'GUESS_AUTHOR') {
      const group = this.present.filter((p) => p.connected || r.guesses.has(p.id));
      return { done: group.filter((p) => r.guesses.has(p.id)).length, expected: group.length };
    }
    return { done: 0, expected: 0 };
  }

  private get waiting() { return ['ANSWER_SUBMISSION', 'VOTING', 'GUESS_AUTHOR'].includes(this.phase); }

  private advanceIfEveryoneIsDone() {
    if (!this.waiting) return;
    if (this.online.length === 0) return; // nobody is looking: let the timer run
    const { done, expected } = this.progress;
    if (done < expected) return;
    if (this.phase === 'ANSWER_SUBMISSION') this.closeSubmissions();
    else if (this.phase === 'VOTING') this.closeVoting();
    else this.showResults();
  }

  private showResults() {
    const r = this.round!;
    const expected = this.present.filter((p) => (p.connected && this.canVote(p.id)) || r.votes.has(p.id)).length;
    const tally = r.answers.map((a) => ({ id: a.id, votes: [...r.votes.values()].filter((v) => v === a.id).length }));
    const scored = new Map(scoreAnswers(tally, {
      double: r.chaos?.type === 'DOUBLE_POINTS', chaosBonus: r.chaos?.type === 'CHAOS_BONUS',
    }).map((s) => [s.id, s]));

    const gains: Record<string, number> = {};
    for (const a of r.answers) gains[a.playerId] = (gains[a.playerId] ?? 0) + scored.get(a.id)!.points;

    let duo: RoundResults['duo'] = null;
    if (r.duo) {
      const { ids, word } = r.duo;
      const did = (id: string) => r.answers.some((a) => a.playerId === id && !firstBrokenRule(a.text, [{ type: 'CONTAINS_WORD', word }]));
      duo = { playerIds: ids, word, success: ids.every(did) };
      if (duo.success) for (const id of ids) gains[id] = (gains[id] ?? 0) + DUO_BONUS_POINTS;
    }

    let guess: RoundResults['guess'] = null;
    if (r.guessAnswer) {
      const author = r.guessAnswer.playerId;
      const real = [...r.guesses].filter(([id]) => id !== author);
      const correctIds = real.filter(([, suspect]) => suspect === author).map(([id]) => id);
      guess = { answerId: r.guessAnswer.id, correctIds, uncaught: real.length > 0 && !correctIds.length };
      for (const id of correctIds) gains[id] = (gains[id] ?? 0) + GUESS_POINTS;
      if (guess.uncaught) gains[author] = (gains[author] ?? 0) + UNCAUGHT_POINTS;
    }

    const roster = [...this.players.values()];
    const before = rankBy(roster);
    for (const a of r.answers) {
      const p = this.players.get(a.playerId);
      if (!p) continue;
      const s = scored.get(a.id)!;
      p.stats.answers += 1;
      p.stats.votes += s.votes;
      for (const w of a.text.toLocaleLowerCase('ru').match(/\p{L}{3,}/gu) ?? []) p.stats.words.add(w);
      for (const [voter, id] of r.votes) if (id === a.id) p.stats.voters.add(voter);
      if (s.votes > (this.best?.votes ?? 0)) {
        this.best = { text: a.text, question: r.question.text, authorId: a.playerId, votes: s.votes };
      }
    }
    for (const p of roster) {
      const mine = r.answers.filter((a) => a.playerId === p.id).map((a) => scored.get(a.id)!);
      if (mine.some((s) => s.votes > 0)) p.stats.roundsWithVotes += 1;
      if (mine.some((s) => s.place === 1)) {
        p.stats.wins += 1;
        // In round one everybody is level, so nobody climbs from anywhere
        if (this.roundNo > 1) p.stats.winFromRank = Math.max(p.stats.winFromRank, before.get(p.id)!);
      }
      if (gains[p.id]) {
        p.score += gains[p.id]!;
        this.deps.recorder.playerChanged({ id: p.id, score: p.score });
      }
    }
    const after = rankBy(roster);
    this.leaderboard = this.present
      .map((p) => ({ playerId: p.id, score: p.score, gained: gains[p.id] ?? 0, rank: after.get(p.id)!, previousRank: before.get(p.id)! }))
      .sort((a, b) => a.rank - b.rank);

    r.results = {
      answers: r.answers
        .map((a) => ({
          id: a.id, label: a.label, text: a.text, authorId: a.playerId, votes: scored.get(a.id)!.votes,
          place: scored.get(a.id)!.place, points: scored.get(a.id)!.points, secret: r.secrets.get(a.playerId) ?? null,
        }))
        .sort((a, b) => b.votes - a.votes),
      totalVotes: r.votes.size,
      votersExpected: expected,
      silentPlayerIds: this.present.filter((p) => !r.answers.some((a) => a.playerId === p.id)).map((p) => p.id),
      duo,
      gains,
      guess,
    };
    const last = this.roundNo >= this.settings.rounds;
    const seconds = r.answers.length === 0 ? 4 : Math.min(15, 9 + r.answers.length * 0.3) * (this.speed ? 0.65 : 1);
    this.go('RESULTS', seconds, () => (last ? this.finish() : this.betweenRounds()));
    this.broadcast('results_revealed');
  }

  private betweenRounds() {
    this.nextChaos = this.settings.chaosEvents
      ? rollEvent({
        mode: this.settings.mode, lang: this.settings.language, players: this.online.length,
        previous: this.lastChaos, chance: this.deps.eventChance, rng: this.rng,
      })
      : null;
    if (this.nextChaos) this.lastChaos = this.nextChaos.type;
    this.go('NEXT_ROUND', (this.speed ? 3 : 5) + (this.nextChaos ? 2 : 0), () => this.beginRound(this.drawQuestion(), 'question_started'));
    this.broadcast('leaderboard_updated');
    if (this.nextChaos) for (const p of this.online) this.deps.send(p.id, 'chaos_event', this.nextChaos);
  }

  private finish() {
    if (this.phase === 'GAME_FINISHED') return;
    const roster = this.present;
    const ranks = rankBy(roster);
    const leaderboard = roster
      .map((p) => ({ playerId: p.id, score: p.score, gained: 0, rank: ranks.get(p.id)!, previousRank: ranks.get(p.id)! }))
      .sort((a, b) => a.rank - b.rank);
    const achievements = computeAchievements(roster);
    this.final = { leaderboard, achievements, bestAnswer: this.best };
    this.leaderboard = leaderboard;
    this.go('GAME_FINISHED', null);
    this.deps.recorder.achievements({ roomId: this.id, game: this.gameNumber, list: achievements });
    this.broadcast('game_finished');
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.hostTimer) clearTimeout(this.hostTimer);
    if (this.reactionTimer) clearTimeout(this.reactionTimer);
    this.deps.recorder.roomChanged({ id: this.id, status: 'CLOSED' });
  }

  // ------------------------------------------------------------- what phones see

  private get answersNeeded() { return this.settings.mode === 'DOUBLE_TROUBLE' ? 2 : 1; }

  private rulesFor(playerId: string): Rule[] {
    const rules = eventRules(this.round?.chaos ?? null);
    if (this.settings.mode === 'SECRET_RULE') rules.push(this.secretOf(playerId));
    return rules;
  }

  private sendProgress() {
    if (!this.waiting) return;
    const progress = this.progress;
    for (const p of this.online) this.deps.send(p.id, 'round_progress', { rev: this.rev, ...progress });
  }

  broadcast(event: StateEvent) {
    this.rev += 1;
    for (const p of this.online) this.deps.send(p.id, event, this.viewFor(p.id));
  }

  private guessView(playerId: string): GuessView | null {
    const r = this.round;
    const a = r?.guessAnswer;
    if (this.phase !== 'GUESS_AUTHOR' || !r || !a) return null;
    const authors = new Set(r.answers.map((x) => x.playerId));
    return {
      label: a.label, text: a.text, votes: [...r.votes.values()].filter((v) => v === a.id).length,
      // Join order, which says nothing about who wrote what
      candidateIds: [...this.players.keys()].filter((id) => authors.has(id) && id !== playerId),
      mine: a.playerId === playerId, picked: r.guesses.get(playerId) ?? null,
    };
  }

  /** Authors, votes and other people's secrets are added only when the phase allows it. */
  viewFor(playerId: string): RoomView {
    const r = this.round;
    const phase = this.phase;
    const playing = this.inRound && r;
    const writing = playing && (phase === 'QUESTION_REVEAL' || phase === 'ANSWER_SUBMISSION');
    const showAnswers = playing && (phase === 'ANSWER_REVEAL' || phase === 'VOTING');
    const duo = writing && r.duo?.ids.includes(playerId) ? r.duo : null;
    const stats = this.players.get(playerId)?.stats;
    return {
      code: this.code,
      rev: this.rev,
      phase,
      settings: this.settings,
      hostId: this.hostId,
      meId: playerId,
      players: [...this.players.values()].map((p): PlayerView => ({
        id: p.id, nickname: p.nickname, avatar: p.avatar, score: p.score, ready: p.ready, connected: p.connected, left: p.left,
      })),
      gameNumber: this.gameNumber,
      round: this.roundNo,
      serverNow: Date.now(),
      phaseStartedAt: this.phaseStartedAt,
      phaseEndsAt: this.phaseEndsAt,
      progress: this.progress,
      question: playing ? { text: r.question.text, category: r.question.category, seed: r.seed, fromRoom: !!r.question.fromRoom } : null,
      chaos: phase === 'NEXT_ROUND' ? this.nextChaos : playing ? r.chaos : null,
      rules: writing ? this.rulesFor(playerId) : [],
      secret: writing && this.settings.mode === 'SECRET_RULE' ? this.secretOf(playerId) : null,
      duo: duo ? { partnerId: duo.ids.find((id) => id !== playerId)!, word: duo.word } : null,
      answersNeeded: this.answersNeeded,
      submitted: !!playing && r.answers.some((a) => a.playerId === playerId),
      answers: showAnswers
        ? r.answers.map((a): AnswerView => ({ id: a.id, label: a.label, text: a.text, mine: a.playerId === playerId }))
        : null,
      revealStepMs: this.revealStepMs,
      myVote: showAnswers ? r.votes.get(playerId) ?? null : null,
      canVote: phase === 'VOTING' && this.canVote(playerId),
      guess: this.guessView(playerId),
      ownQuestions: {
        total: this.own.length,
        mine: this.own.filter((q) => q.playerId === playerId).map(({ id, text }) => ({ id, text })),
        all: this.inLobby && playerId === this.hostId ? this.own.map(({ id, text }) => ({ id, text })) : null,
      },
      results: phase === 'RESULTS' && r ? r.results : null,
      leaderboard: phase === 'RESULTS' || phase === 'NEXT_ROUND' ? this.leaderboard : null,
      final: phase === 'GAME_FINISHED' && this.final
        ? { ...this.final, myStats: { votes: stats?.votes ?? 0, wins: stats?.wins ?? 0, answers: stats?.answers ?? 0 } }
        : null,
    };
  }
}

