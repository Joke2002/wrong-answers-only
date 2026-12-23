/** Everything the phone and the server must agree on. */

export const LANGS = ['ky', 'ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];

export const MODES = [
  'CLASSIC', 'ALIEN', 'ROBOT', 'VILLAIN', 'NO_CONTEXT', 'DOUBLE_TROUBLE', 'SPEED', 'SECRET_RULE',
] as const;
export type Mode = (typeof MODES)[number];

export const CHAOS_TYPES = [
  'DOUBLE_POINTS', 'WORD_RESTRICTION', 'BACKWARDS', 'NO_ENGLISH', 'ONE_WORD', 'SECRET_DUO', 'CHAOS_BONUS',
] as const;
export type ChaosType = (typeof CHAOS_TYPES)[number];

export const PHASES = [
  'WAITING_FOR_PLAYERS', 'READY', 'QUESTION_REVEAL', 'ANSWER_SUBMISSION', 'ANSWER_REVEAL',
  'VOTING', 'GUESS_AUTHOR', 'RESULTS', 'NEXT_ROUND', 'GAME_FINISHED',
] as const;
export type Phase = (typeof PHASES)[number];

export const CATEGORIES = [
  'everyday', 'school', 'work', 'animals', 'technology', 'relationships',
  'food', 'absurd', 'superpowers', 'fantasy', 'social', 'random', 'newyear',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Which categories a room draws from. Seasonal questions stay out of the mix. */
export const THEMES = {
  MIX: CATEGORIES.filter((c) => c !== 'newyear'),
  NEW_YEAR: ['newyear'],
  STUDENT: ['school', 'social', 'technology', 'relationships'],
  WILD: ['absurd', 'superpowers', 'fantasy', 'random'],
} as const satisfies Record<string, readonly Category[]>;
export type Theme = keyof typeof THEMES;
export const THEME_NAMES = Object.keys(THEMES) as [Theme, ...Theme[]];

export const REACTIONS = ['😂', '🔥', '💀', '🍅', '👏'] as const;
export type Reaction = (typeof REACTIONS)[number];

export const ACHIEVEMENTS = [
  'FUNNIEST_PLAYER', 'MOST_CREATIVE', 'MOST_UNEXPECTED', 'COMEDY_MASTER', 'CROWD_FAVORITE', 'MOST_CONSISTENT',
] as const;
export type AchievementType = (typeof ACHIEVEMENTS)[number];

export const AVATARS = [
  '🦊', '🐸', '🐼', '🐯', '🦄', '🐙', '🦖', '🐔', '🐧', '🦉', '🐮', '🐷',
  '🐵', '🦁', '🐨', '🐺', '🦥', '🦩', '👽', '🤖', '👻', '🤡', '🎃', '🧟',
] as const;

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 20;
export const MIN_ROUNDS = 5;
export const MAX_ROUNDS = 10;
export const ANSWER_MAX = 200;
export const NICK_MAX = 16;
export const ANSWER_SECONDS = [20, 30, 45, 60] as const;
export const PLACE_POINTS = [100, 60, 30] as const;
export const CHAOS_BONUS_POINTS = 50;
export const DUO_BONUS_POINTS = 30;
export const GUESS_POINTS = 20;
export const UNCAUGHT_POINTS = 50;
/** Fewer authors than this and the guess is a coin toss. */
export const GUESS_MIN_AUTHORS = 3;
export const OWN_QUESTIONS_MAX = 2;
export const OWN_QUESTION_MIN_LENGTH = 5;
export const OWN_QUESTION_MAX_LENGTH = 120;
/** No 0/O, 1/I/L: codes get shouted across a room. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

export interface Settings {
  language: Lang;
  mode: Mode;
  rounds: number;
  chaosEvents: boolean;
  /** Ignored by SPEED, which always gives 10 seconds. */
  answerSeconds: number;
  theme: Theme;
  /** "Who wrote it?" after every vote */
  guessAuthor: boolean;
}

/** A writing condition. The first five are checked by the server, the rest are on the player's honour. */
export type Rule =
  | { type: 'CONTAINS_WORD'; word: string }
  | { type: 'EXACT_WORDS'; count: number }
  | { type: 'NO_LATIN' }
  | { type: 'IS_QUESTION' }
  | { type: 'HAS_NUMBER' }
  | { type: 'NEWS_HEADLINE' }
  | { type: 'MENTION_MONEY' }
  | { type: 'INCLUDE_ANIMAL' }
  | { type: 'MENTION_FOOD' }
  | { type: 'LIKE_GRANDMA' };

export interface PlayerView {
  id: string;
  nickname: string;
  avatar: string;
  score: number;
  ready: boolean;
  connected: boolean;
  /** Left for good in the middle of a game; kept so results still have names. */
  left: boolean;
}

export interface ChaosView {
  type: ChaosType;
  /** WORD_RESTRICTION only */
  word?: string;
}

export interface AnswerView {
  id: string;
  label: string;
  text: string;
  mine: boolean;
}

export interface ResultAnswer {
  id: string;
  label: string;
  text: string;
  authorId: string;
  votes: number;
  /** 1-based placement, or null when nobody voted for it */
  place: number | null;
  points: number;
  secret: Rule | null;
}

export interface RoundResults {
  answers: ResultAnswer[];
  totalVotes: number;
  votersExpected: number;
  silentPlayerIds: string[];
  duo: { playerIds: string[]; word: string; success: boolean } | null;
  gains: Record<string, number>;
  /** correctIds: players who recognised the author. uncaught: somebody guessed and nobody was right. */
  guess: { answerId: string; correctIds: string[]; uncaught: boolean } | null;
}

export interface GuessView {
  label: string;
  text: string;
  votes: number;
  /** Everybody who wrote something, minus the player looking at it */
  candidateIds: string[];
  /** The author taps a name too, so the table cannot spot who is idle. It never counts. */
  mine: boolean;
  picked: string | null;
}

export interface OwnQuestion { id: string; text: string }

export interface LeaderboardRow {
  playerId: string;
  score: number;
  gained: number;
  rank: number;
  previousRank: number;
}

export interface AchievementView {
  type: AchievementType;
  playerIds: string[];
  /** The statistic that earned it */
  value: number;
}

export interface FinalResults {
  leaderboard: LeaderboardRow[];
  achievements: AchievementView[];
  bestAnswer: { text: string; question: string; authorId: string; votes: number } | null;
  myStats: { votes: number; wins: number; answers: number };
}

/** The room as one particular player is allowed to see it. */
export interface RoomView {
  code: string;
  /** Increases with every change, so a late packet never overwrites a newer one. */
  rev: number;
  phase: Phase;
  settings: Settings;
  hostId: string | null;
  meId: string;
  players: PlayerView[];
  gameNumber: number;
  round: number;
  serverNow: number;
  phaseStartedAt: number;
  phaseEndsAt: number | null;
  progress: { done: number; expected: number };
  question: { text: string; category: Category; seed: number; fromRoom: boolean } | null;
  chaos: ChaosView | null;
  /** Rules this player must follow this round; private ones included. */
  rules: Rule[];
  secret: Rule | null;
  duo: { partnerId: string; word: string } | null;
  answersNeeded: number;
  submitted: boolean;
  answers: AnswerView[] | null;
  revealStepMs: number;
  myVote: string | null;
  canVote: boolean;
  guess: GuessView | null;
  ownQuestions: {
    total: number;
    mine: OwnQuestion[];
    /** Only the host gets the full list, without names, to remove what should not be there. */
    all: OwnQuestion[] | null;
  };
  results: RoundResults | null;
  leaderboard: LeaderboardRow[] | null;
  final: FinalResults | null;
}

export type ErrorCode =
  | 'BAD_REQUEST' | 'RATE_LIMITED' | 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'NICK_TAKEN' | 'NICK_BAD'
  | 'SESSION_INVALID' | 'NOT_IN_ROOM' | 'NOT_HOST' | 'NOT_ENOUGH_PLAYERS' | 'WRONG_PHASE'
  | 'ALREADY_SUBMITTED' | 'ALREADY_VOTED' | 'OWN_ANSWER' | 'ANSWER_NOT_FOUND' | 'ANSWER_EMPTY'
  | 'ANSWER_TOO_LONG' | 'ANSWER_LINK' | 'ANSWERS_SAME' | 'RULE_BROKEN' | 'NO_QUESTIONS' | 'KICKED'
  | 'QUESTION_BAD' | 'QUESTION_LIMIT' | 'ALREADY_GUESSED'
  | 'SERVER_BUSY' | 'INTERNAL';

export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: ErrorCode; rule?: Rule };

export interface JoinData { token: string; state: RoomView }

export interface ClientToServer {
  create_room: (p: { nickname: string; avatar: string; settings: Settings }, ack: (r: Ack<JoinData>) => void) => void;
  join_room: (p: { code: string; nickname: string; avatar: string }, ack: (r: Ack<JoinData>) => void) => void;
  /** With a token it also restores a dropped session. */
  request_game_state: (p: { code: string; token: string } | null, ack: (r: Ack<{ state: RoomView }>) => void) => void;
  leave_room: (p: null, ack: (r: Ack) => void) => void;
  player_ready: (p: { ready: boolean }, ack: (r: Ack) => void) => void;
  set_player_nickname: (p: { nickname: string; avatar: string }, ack: (r: Ack) => void) => void;
  update_settings: (p: Settings, ack: (r: Ack) => void) => void;
  kick_player: (p: { playerId: string }, ack: (r: Ack) => void) => void;
  start_game: (p: null, ack: (r: Ack) => void) => void;
  submit_answer: (p: { texts: string[] }, ack: (r: Ack) => void) => void;
  submit_vote: (p: { answerId: string }, ack: (r: Ack) => void) => void;
  submit_guess: (p: { playerId: string }, ack: (r: Ack) => void) => void;
  add_question: (p: { text: string }, ack: (r: Ack) => void) => void;
  remove_question: (p: { id: string }, ack: (r: Ack) => void) => void;
  /** Nothing to answer: extra taps are simply dropped. */
  react: (p: { emoji: Reaction }) => void;
  play_again: (p: null, ack: (r: Ack) => void) => void;
  time_sync: (p: null, ack: (serverNow: number) => void) => void;
}

/** Events that carry a fresh personal snapshot. */
export const STATE_EVENTS = [
  'room_created', 'lobby_updated', 'game_started', 'question_started', 'submission_started',
  'answers_revealed', 'voting_started', 'guess_started', 'results_revealed', 'leaderboard_updated', 'game_finished',
] as const;
export type StateEvent = (typeof STATE_EVENTS)[number];

export type ServerToClient = { [K in StateEvent]: (state: RoomView) => void } & {
  player_joined: (p: { playerId: string; nickname: string; avatar: string }) => void;
  player_left: (p: { playerId: string; nickname: string }) => void;
  submission_closed: (p: { round: number }) => void;
  voting_closed: (p: { round: number }) => void;
  chaos_event: (p: ChaosView) => void;
  round_progress: (p: { rev: number; done: number; expected: number }) => void;
  /** Taps from the last fifth of a second, without names. */
  reactions: (p: Partial<Record<Reaction, number>>) => void;
  error_message: (p: { error: ErrorCode }) => void;
};

// ---------------------------------------------------------------- rule checks

export const countWords = (text: string) => (text.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) ?? []).length;

const fold = (s: string) => s.toLocaleLowerCase('ru').replace(/ё/g, 'е');

/** Rules the server can verify return true/false; honour rules return null. */
export function ruleHolds(text: string, rule: Rule): boolean | null {
  switch (rule.type) {
    case 'CONTAINS_WORD': return fold(text).includes(fold(rule.word));
    case 'EXACT_WORDS': return countWords(text) === rule.count;
    case 'NO_LATIN': return !/\p{Script=Latin}/u.test(text);
    case 'IS_QUESTION': return /\?\s*$/.test(text);
    case 'HAS_NUMBER': return /\d/.test(text);
    default: return null;
  }
}

export const firstBrokenRule = (text: string, rules: Rule[]) => rules.find((r) => ruleHolds(text, r) === false) ?? null;
