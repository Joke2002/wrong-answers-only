import { useSyncExternalStore } from 'react';
import { AVATARS, LANGS, type Lang, type Settings } from '../../../shared/protocol.ts';

/** Kept on this phone only. */
export interface Prefs {
  nickname: string;
  avatar: string;
  lang: Lang;
  sound: boolean;
  settings: Settings | null;
  stats: { games: number; crowns: number; roundWins: number; votes: number; bestScore: number; last: string };
}

export const defaultSettings = (lang: Lang): Settings => ({
  language: lang, mode: 'CLASSIC', rounds: 5, chaosEvents: true, answerSeconds: 20, theme: 'MIX', guessAuthor: true,
});

const KEY = 'wao:prefs';
export const read = <T,>(key: string): T | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; }
};
export const write = (key: string, value: unknown) => {
  try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
};

const guessLang = (): Lang => LANGS.find((l) => navigator.languages?.some((n) => n.toLowerCase().startsWith(l))) ?? 'ky';

let prefs: Prefs = {
  nickname: '', avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)]!, lang: guessLang(), sound: true, settings: null,
  stats: { games: 0, crowns: 0, roundWins: 0, votes: 0, bestScore: 0, last: '' },
  ...read<Partial<Prefs>>(KEY),
};
const listeners = new Set<() => void>();
export const getPrefs = () => prefs;
export function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p };
  write(KEY, prefs);
  listeners.forEach((l) => l());
}
export const usePrefs = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getPrefs);
