import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { MIN_PLAYERS, OWN_QUESTIONS_MAX, OWN_QUESTION_MAX_LENGTH, OWN_QUESTION_MIN_LENGTH, type OwnQuestion, type PlayerView, type RoomView } from '../../../shared/protocol.ts';
import { IdentityFields, MODE_ICON, SettingsFields } from '../components/forms.tsx';
import { QR, useJoinUrl } from '../components/QR.tsx';
import { Avatar, Confirm, Sheet, SoundButton, nameOf } from '../components/ui.tsx';
import { LANG_NAMES, useT } from '../lib/i18n.ts';
import { actions } from '../lib/net.ts';
import { setPrefs, usePrefs } from '../lib/prefs.ts';
import { sfx } from '../lib/sound.ts';

export function Lobby({ room }: { room: RoomView }) {
  const t = useT();
  const prefs = usePrefs();
  const url = useJoinUrl(room.code);
  const [sheet, setSheet] = useState<'settings' | 'leave' | 'me' | 'questions' | null>(null);
  const [kicking, setKicking] = useState<PlayerView | null>(null);
  const [copied, setCopied] = useState(false);
  const me = room.players.find((p) => p.id === room.meId)!;
  const isHost = room.hostId === room.meId;
  const online = room.players.filter((p) => p.connected).length;
  const missing = Math.max(0, MIN_PLAYERS - online);
  const s = room.settings;

  const toggleReady = () => { sfx.tap(); void actions.ready(!me.ready); };
  const share = async () => {
    sfx.tap();
    try {
      if (navigator.share) return await navigator.share({ title: 'WRONG ANSWERS ONLY', text: room.code, url });
    } catch { return; }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Plain-http pages have no clipboard API
      const box = document.createElement('textarea');
      box.value = url;
      document.body.append(box);
      box.select();
      document.execCommand('copy');
      box.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <div className="mb-3 flex items-center gap-2.5">
        <button className="icon-btn" aria-label={t('leave')} onClick={() => setSheet('leave')}>✕</button>
        <span className="flex-1" />
        <SoundButton />
      </div>

      <section className="on-light rounded-[2rem] bg-white p-4 text-navy">
        <div className="flex items-center gap-4">
          <QR url={url} className="w-[42%] flex-none rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold leading-tight">{t('lobby_scan')}</p>
            <p className="mt-1 text-[clamp(1.8rem,9.4vw,2.75rem)] font-black leading-none tracking-[.02em]" data-testid="code">{room.code}</p>
            <p className="mt-2 break-all text-sm font-medium text-navy/75">{url.replace(/^https?:\/\//, '').replace(/\/[^/]*$/, '')}</p>
          </div>
        </div>
        <button className="btn btn-cyan btn-sm mt-3 !w-full" onClick={share}>{copied ? t('copied') : t('share')}</button>
      </section>

      <button disabled={!isHost} onClick={() => setSheet('settings')} aria-label={isHost ? t('change_settings') : undefined}
        className="panel mt-3 flex w-full items-center gap-3 text-left">
        <span className="text-3xl" aria-hidden="true">{MODE_ICON[s.mode]}</span>
        <span className="min-w-0 flex-1 leading-snug">
          <b className="text-lg">{t(`mode_${s.mode}`)}</b>
          <span className="block text-white/85">
            {t(`theme_${s.theme}`)}, {LANG_NAMES[s.language]}, {t('rounds').toLowerCase()}: {s.rounds}{s.chaosEvents ? `, ${t('chaos_on').toLowerCase()}` : ''}
          </span>
        </span>
        {isHost && <span className="text-2xl" aria-hidden="true">⚙️</span>}
      </button>

      <button onClick={() => setSheet('questions')} className="mt-3 flex w-full items-center gap-3 rounded-3xl bg-yellow p-4 text-left text-navy">
        <span className="text-3xl" aria-hidden="true">✍️</span>
        <span className="min-w-0 flex-1 leading-snug"><b className="text-lg font-extrabold">{t('own_title')}</b>
          <span className="block font-medium">{room.ownQuestions.total ? t('own_count', { n: room.ownQuestions.total }) : t('own_hint')}</span></span>
        <span className="text-3xl font-black" aria-hidden="true">+</span>
      </button>

      <div className="mb-2 mt-5 flex items-baseline justify-between">
        <h2 className="text-xl font-extrabold">{t('players')}</h2>
        <span className="text-xl font-black tabular-nums">{t('of_max', { n: room.players.length })}</span>
      </div>
      <ul className="grid flex-1 content-start gap-2">
        <AnimatePresence initial={false}>
          {room.players.map((p) => (
            <motion.li key={p.id} layout initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              className={`flex items-center gap-3 rounded-2xl p-2 pr-3 ${p.ready ? 'bg-violet' : 'bg-navy/40'}`}>
              <Avatar emoji={p.avatar} size="2.8rem" dim={!p.connected} />
              <span className="min-w-0 flex-1 leading-tight">
                <b className="block truncate text-lg">{p.nickname}{p.id === room.meId ? ` (${t('you')})` : ''}</b>
                {!p.connected ? <span className="text-white/80">{t('offline')}</span>
                  : p.id === room.hostId ? <span className="font-semibold text-yellow">👑 {t('host')}</span> : null}
              </span>
              {p.ready && <span className="font-bold">✓ {t('is_ready')}</span>}
              {p.id === room.meId && <button className="icon-btn !h-11 !w-11 text-base" aria-label={t('profile')} onClick={() => setSheet('me')}>✏️</button>}
              {isHost && p.id !== room.meId && <button className="icon-btn !h-11 !w-11 text-base" aria-label={t('kick_q', { name: p.nickname })} onClick={() => setKicking(p)}>✕</button>}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      <div className="sticky bottom-0 grid gap-3.5 bg-gradient-to-t from-purple via-purple to-transparent pb-2 pt-7">
        {isHost ? (
          <div className="flex gap-3">
            <button className={`btn !w-auto !px-4 ${me.ready ? 'btn-violet' : 'btn-white'}`} aria-pressed={me.ready} aria-label={t(me.ready ? 'not_ready' : 'ready')} onClick={toggleReady}>
              {me.ready ? '✓ ' : ''}{t('is_ready')}
            </button>
            <button className="btn btn-coral min-w-0 flex-1" disabled={missing > 0} onClick={() => void actions.start()}>
              {missing > 0 ? t('need_more', { n: missing }) : t('start')}
            </button>
          </div>
        ) : (
          <>
            <button className={`btn ${me.ready ? 'btn-violet' : ''}`} aria-pressed={me.ready} onClick={toggleReady}>{t(me.ready ? 'not_ready' : 'ready')}</button>
            <p className="text-center font-semibold">{missing > 0 ? t('need_more', { n: missing }) : t('wait_host', { name: nameOf(room.players, room.hostId) })}</p>
          </>
        )}
      </div>

      <Sheet open={sheet === 'settings' && isHost} onClose={() => setSheet(null)} title={t('change_settings')}>
        <div className="grid gap-6">
          <SettingsFields value={s} onChange={(n) => { setPrefs({ settings: n }); void actions.settings(n); }} />
          <button className="btn" onClick={() => setSheet(null)}>{t('close')}</button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'questions'} onClose={() => setSheet(null)} title={t('own_title')}><OwnQuestions room={room} onClose={() => setSheet(null)} /></Sheet>
      <Sheet open={sheet === 'me'} onClose={() => setSheet(null)} title={t('profile')}>
        <div className="grid gap-6">
          <IdentityFields nickname={prefs.nickname} avatar={prefs.avatar} onChange={setPrefs} />
          <button className="btn" disabled={!prefs.nickname.trim()} onClick={async () => { if (await actions.rename(prefs.nickname.trim(), prefs.avatar)) setSheet(null); }}>{t('save')}</button>
        </div>
      </Sheet>
      <Confirm open={sheet === 'leave'} title={t('leave_q')} yes={t('leave')} no={t('stay')} onNo={() => setSheet(null)} onYes={() => void actions.leave()} />
      <Confirm open={!!kicking} title={t('kick_q', { name: kicking?.nickname ?? '' })} yes={t('kick')} no={t('cancel')} onNo={() => setKicking(null)}
        onYes={() => { void actions.kick(kicking!.id); setKicking(null); }} />
    </>
  );
}

function OwnQuestions({ room, onClose }: { room: RoomView; onClose: () => void }) {
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const { mine, all } = room.ownQuestions;
  const full = mine.length >= OWN_QUESTIONS_MAX;
  const add = async () => {
    setBusy(true);
    if (await actions.addQuestion(text)) { sfx.submitted(); setText(''); }
    setBusy(false);
  };
  const others = all?.filter((q) => !mine.some((m) => m.id === q.id)) ?? [];
  return (
    <div className="grid gap-4">
      <p className="text-lg">{t('own_hint')}</p>
      {full ? <p className="rounded-2xl bg-violet px-4 py-3 text-lg font-bold">✓ {t('own_full')}</p> : (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <textarea className="field" rows={2} maxLength={OWN_QUESTION_MAX_LENGTH} value={text} placeholder={t('own_ph')} aria-label={t('own_add')}
            onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))} />
          <button className="btn btn-coral" disabled={busy || text.trim().length < OWN_QUESTION_MIN_LENGTH}>{t('own_add')}</button>
        </form>
      )}
      {mine.length > 0 && <QuestionList title={t('own_mine')} list={mine} />}
      {others.length > 0 && <QuestionList title={t('own_all')} hint={t('own_all_hint')} list={others} />}
      <button className="btn btn-violet" onClick={onClose}>{t('close')}</button>
    </div>
  );
}

function QuestionList({ title, hint, list }: { title: string; hint?: string; list: OwnQuestion[] }) {
  const t = useT();
  return (
    <section>
      <h3 className="text-lg font-extrabold">{title}</h3>
      {hint && <p className="text-white/85">{hint}</p>}
      <ul className="mt-2 grid gap-2">
        {list.map((q) => (
          <li key={q.id} className="flex items-center gap-3 rounded-2xl bg-white/12 p-2.5 pl-4">
            <span className="min-w-0 flex-1 break-words font-medium">{q.text}</span>
            <button className="icon-btn !h-11 !w-11 text-base" aria-label={t('own_delete', { text: q.text })} onClick={() => void actions.removeQuestion(q.id)}>✕</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
