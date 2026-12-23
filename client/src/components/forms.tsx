import { useId } from 'react';
import {
  ANSWER_SECONDS, AVATARS, LANGS, MAX_ROUNDS, MIN_ROUNDS, MODES, NICK_MAX, THEME_NAMES, type Mode, type Settings,
} from '../../../shared/protocol.ts';
import { LANG_NAMES, useT } from '../lib/i18n.ts';
import { Avatar } from './ui.tsx';

export const MODE_ICON: Record<Mode, string> = {
  CLASSIC: '🎉', ALIEN: '👽', ROBOT: '🤖', VILLAIN: '🦹', NO_CONTEXT: '🌀', DOUBLE_TROUBLE: '👯', SPEED: '⚡', SECRET_RULE: '🤫',
};

export function IdentityFields({ nickname, avatar, onChange }: {
  nickname: string; avatar: string; onChange: (p: { nickname?: string; avatar?: string }) => void;
}) {
  const t = useT();
  const id = useId();
  return (
    <>
      <div>
        <label htmlFor={id} className="mb-2 block text-lg font-bold">{t('your_name')}</label>
        <div className="flex items-center gap-3">
          <Avatar emoji={avatar} size="3.5rem" />
          <input id={id} className="field" value={nickname} maxLength={NICK_MAX} placeholder={t('name_ph')} autoComplete="nickname" enterKeyHint="done"
            onChange={(e) => onChange({ nickname: e.target.value })} />
        </div>
      </div>
      <fieldset>
        <legend className="mb-2 text-lg font-bold">{t('your_avatar')}</legend>
        <div className="grid grid-cols-6 gap-2">
          {AVATARS.map((a) => (
            <button key={a} type="button" aria-pressed={a === avatar} aria-label={a} onClick={() => onChange({ avatar: a })}
              className={`grid aspect-square place-items-center rounded-2xl text-3xl transition-transform ${a === avatar ? 'scale-105 bg-yellow' : 'bg-white/12'}`}>{a}</button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

const Chips = <V extends string | number>({ label, value, options, onPick }: {
  label: string; value: V; options: { v: V; text: string }[]; onPick: (v: V) => void;
}) => (
  <fieldset>
    <legend className="mb-2 text-lg font-bold">{label}</legend>
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={o.v === value} className="chip flex-1" onClick={() => onPick(o.v)}>{o.text}</button>
      ))}
    </div>
  </fieldset>
);

function Toggle({ on, title, hint, onChange }: { on: boolean; title: string; hint: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center gap-3 rounded-2xl bg-white/12 p-3.5 text-left">
      <span className="flex-1"><b className="block text-lg">{title}</b><span className="text-white/85">{hint}</span></span>
      <span className={`flex h-9 w-16 flex-none items-center rounded-full p-1 transition-colors ${on ? 'bg-yellow' : 'bg-navy/60'}`}>
        <span className={`h-7 w-7 rounded-full transition-transform ${on ? 'translate-x-7 bg-navy' : 'bg-white'}`} />
      </span>
    </button>
  );
}

export function SettingsFields({ value, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  const t = useT();
  const set = (p: Partial<Settings>) => onChange({ ...value, ...p });
  const id = useId();
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-lg font-bold">{t('mode')}</legend>
        <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t('mode')}>
          {MODES.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={m === value.mode} onClick={() => set({ mode: m })}
              className="chip flex flex-col items-center justify-start gap-1 !px-1 !py-2.5 text-center text-[.8rem] leading-tight">
              <span className="text-3xl leading-none" aria-hidden="true">{MODE_ICON[m]}</span>{t(`mode_${m}`)}
            </button>
          ))}
        </div>
        <p className="mt-2 min-h-12 text-base text-white/85" aria-live="polite">{t(`modeh_${value.mode}`)}</p>
      </fieldset>
      <Chips label={t('theme')} value={value.theme} options={THEME_NAMES.map((v) => ({ v, text: t(`theme_${v}`) }))} onPick={(theme) => set({ theme })} />
      <Chips label={t('language')} value={value.language} options={LANGS.map((v) => ({ v, text: LANG_NAMES[v] }))} onPick={(language) => set({ language })} />
      <div className="flex items-center justify-between gap-3">
        <span id={id} className="text-lg font-bold">{t('rounds')}</span>
        <div className="flex items-center gap-3" role="group" aria-labelledby={id}>
          <button type="button" className="icon-btn text-2xl font-black" aria-label="−1" disabled={value.rounds <= MIN_ROUNDS} onClick={() => set({ rounds: value.rounds - 1 })}>−</button>
          <output className="w-8 text-center text-3xl font-black tabular-nums">{value.rounds}</output>
          <button type="button" className="icon-btn text-2xl font-black" aria-label="+1" disabled={value.rounds >= MAX_ROUNDS} onClick={() => set({ rounds: value.rounds + 1 })}>+</button>
        </div>
      </div>
      {value.mode !== 'SPEED' && (
        <Chips label={t('answer_time')} value={value.answerSeconds} options={ANSWER_SECONDS.map((v) => ({ v, text: t('seconds', { n: v }) }))} onPick={(answerSeconds) => set({ answerSeconds })} />
      )}
      <Toggle on={value.guessAuthor} title={t('guess_on')} hint={t('guess_hint')} onChange={(guessAuthor) => set({ guessAuthor })} />
      <Toggle on={value.chaosEvents} title={t('chaos_on')} hint={t('chaos_hint')} onChange={(chaosEvents) => set({ chaosEvents })} />
    </>
  );
}
