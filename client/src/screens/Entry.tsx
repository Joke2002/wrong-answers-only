import { motion } from 'framer-motion';
import { useState, type FormEvent } from 'react';
import { CODE_LENGTH, LANGS, type Settings } from '../../../shared/protocol.ts';
import { IdentityFields, SettingsFields } from '../components/forms.tsx';
import { Mascot } from '../components/Mascot.tsx';
import { SoundButton, TopBar } from '../components/ui.tsx';
import { LANG_NAMES, useT } from '../lib/i18n.ts';
import { actions, useStore } from '../lib/net.ts';
import { setPrefs, usePrefs } from '../lib/prefs.ts';
import { go } from '../lib/router.ts';
import { sfx } from '../lib/sound.ts';

function LangSwitch() {
  const { lang } = usePrefs();
  const t = useT();
  return (
    <div className="flex gap-1 rounded-2xl bg-navy/40 p-1" role="radiogroup" aria-label={t('interface_lang')}>
      {LANGS.map((l) => (
        <button key={l} role="radio" aria-checked={l === lang} aria-label={LANG_NAMES[l]} onClick={() => setPrefs({ lang: l })}
          className={`min-h-10 min-w-11 rounded-xl px-2 font-bold uppercase ${l === lang ? 'bg-white text-navy' : ''}`}>{l}</button>
      ))}
    </div>
  );
}

export function Landing() {
  const t = useT();
  const { room } = useStore();
  const { avatar } = usePrefs();
  return (
    <main className="screen">
      <div className="flex items-center justify-between">
        <LangSwitch />
        <div className="flex gap-2">
          <SoundButton />
          <button className="icon-btn" aria-label={t('profile')} onClick={() => go('/profile')}>{avatar}</button>
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-center py-5">
        <motion.div initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 240, damping: 13 }}>
          <Mascot mood="laugh" className="wobble mx-auto w-[min(48vw,30vh)]" />
        </motion.div>
        <h1 className="mt-3 text-[clamp(3rem,15.5vw,4.6rem)] font-black leading-[.88] tracking-[-.035em]">
          <span className="block text-coral [text-shadow:0_.06em_0_#7d1c12]">WRONG</span>
          <span className="block">ANSWERS</span>
          <span className="block text-yellow">ONLY</span>
        </h1>
        <p className="mt-4 font-hand text-2xl font-semibold leading-snug">{t('tagline')}</p>
        <p className="mt-2 text-lg text-white/85">{t('landing_pitch')}</p>
      </div>
      <div className="grid gap-4">
        {room && <button className="btn btn-cyan" onClick={() => go('/room')}>{t('continue_game')} {room.code}</button>}
        <button className="btn" onClick={() => { sfx.tap(); go('/games'); }}>{t('play')}</button>
        <button className="btn btn-violet" onClick={() => { sfx.tap(); go('/join'); }}>{t('join')}</button>
      </div>
    </main>
  );
}

export function Games() {
  const t = useT();
  return (
    <main className="screen">
      <TopBar title={t('games_title')} onBack={() => go('/')} />
      <div className="flex-1">
        <section className="on-light overflow-hidden rounded-[2rem] bg-yellow p-5 text-navy">
          <div className="flex items-center gap-4">
            <Mascot mood="sly" className="w-28 flex-none" />
            <div>
              <h2 className="text-[1.7rem] font-black leading-[.95] tracking-tight">WRONG ANSWERS ONLY</h2>
              <p className="mt-2 font-semibold">{t('games_players')}</p>
            </div>
          </div>
          <ol className="mt-5 grid gap-3">
            {([['❓', 'how1'], ['✍️', 'how2'], ['🗳️', 'how3']] as const).map(([icon, k]) => (
              <li key={k} className="flex items-center gap-3 text-lg font-semibold leading-snug">
                <span className="grid h-11 w-11 flex-none place-items-center rounded-2xl bg-white text-2xl" aria-hidden="true">{icon}</span>{t(k)}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <div className="mt-5 grid gap-4">
        <button className="btn btn-coral" onClick={() => { sfx.tap(); go('/create'); }}>{t('create')}</button>
        <button className="btn btn-violet" onClick={() => { sfx.tap(); go('/join'); }}>{t('join')}</button>
      </div>
    </main>
  );
}

export function Create() {
  const t = useT();
  const prefs = usePrefs();
  const [busy, setBusy] = useState(false);
  const settings: Settings = prefs.settings ?? { language: prefs.lang, mode: 'CLASSIC', rounds: 5, chaosEvents: true, answerSeconds: 20 };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await actions.create(prefs.nickname.trim(), prefs.avatar, settings);
    setBusy(false);
  };
  return (
    <main className="screen">
      <TopBar title={t('create')} onBack={() => go('/games')} />
      <form className="grid gap-6" onSubmit={submit}>
        <IdentityFields nickname={prefs.nickname} avatar={prefs.avatar} onChange={setPrefs} />
        <SettingsFields value={settings} onChange={(s) => setPrefs({ settings: s })} />
        <div className="sticky bottom-0 -mx-1 bg-gradient-to-t from-purple via-purple to-transparent px-1 pb-3 pt-6">
          <button className="btn btn-coral" disabled={busy || !prefs.nickname.trim()}>{t('create')}</button>
        </div>
      </form>
    </main>
  );
}

export function Join({ initialCode }: { initialCode: string }) {
  const t = useT();
  const prefs = usePrefs();
  const { room, restoring } = useStore();
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (room?.code === code) go('/room');
    else await actions.join(code, prefs.nickname.trim(), prefs.avatar);
    setBusy(false);
  };
  return (
    <main className="screen">
      <TopBar title={initialCode ? t('joining_room', { code: initialCode }) : t('join')} onBack={() => go('/')} />
      <form className="flex flex-1 flex-col gap-6" onSubmit={submit}>
        {!initialCode && (
          <div>
            <label htmlFor="code" className="mb-2 block text-lg font-bold">{t('room_code')}</label>
            <input id="code" className="field text-center !text-4xl !font-black uppercase tracking-[.18em]" value={code} placeholder={t('code_ph')}
              autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={CODE_LENGTH} autoFocus
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            <p className="mt-2 text-white/85">{t('scan_hint')}</p>
          </div>
        )}
        <IdentityFields nickname={prefs.nickname} avatar={prefs.avatar} onChange={setPrefs} />
        <div className="sticky bottom-0 mt-auto bg-gradient-to-t from-purple via-purple to-transparent pb-3 pt-6">
          <button className="btn" disabled={busy || restoring || code.length !== CODE_LENGTH || !prefs.nickname.trim()}>
            {room?.code === code ? t('continue_game') : t('enter')}
          </button>
        </div>
      </form>
    </main>
  );
}

export function Profile() {
  const t = useT();
  const prefs = usePrefs();
  const s = prefs.stats;
  return (
    <main className="screen">
      <TopBar title={t('profile')} onBack={() => go('/')} right={<SoundButton />} />
      <div className="grid gap-6">
        <IdentityFields nickname={prefs.nickname} avatar={prefs.avatar} onChange={setPrefs} />
        <div className="flex items-center justify-between gap-3">
          <span className="text-lg font-bold">{t('interface_lang')}</span><LangSwitch />
        </div>
        <section className="panel">
          <dl className="grid gap-2 text-lg">
            {([['p_games', s.games], ['p_crowns', s.crowns], ['p_wins', s.roundWins], ['p_votes', s.votes], ['p_best', s.bestScore]] as const).map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-3"><dt>{t(k)}</dt><dd className="text-2xl font-black tabular-nums text-yellow">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-3 text-white/80">{t('p_note')}</p>
        </section>
      </div>
    </main>
  );
}
