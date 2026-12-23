import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { ANSWER_MAX, ruleHolds, type RoomView } from '../../../shared/protocol.ts';
import { MODE_ICON } from '../components/forms.tsx';
import { Reactions } from '../components/Reactions.tsx';
import { Mascot, Scene } from '../components/Mascot.tsx';
import { Avatar, Slip, nameOf, playerOf } from '../components/ui.tsx';
import { ruleText, useT, type Key } from '../lib/i18n.ts';
import { actions, useElapsed } from '../lib/net.ts';
import { sfx } from '../lib/sound.ts';

const CHAOS_ICON = {
  DOUBLE_POINTS: '✌️', WORD_RESTRICTION: '🔤', BACKWARDS: '🙃', NO_ENGLISH: '🚫', ONE_WORD: '☝️', SECRET_DUO: '🕵️', CHAOS_BONUS: '🎁',
} as const;

export function ChaosCard({ room }: { room: RoomView }) {
  const t = useT();
  const c = room.chaos;
  if (!c) return null;
  return (
    <motion.div initial={{ scale: 0, rotate: -14 }} animate={{ scale: 1, rotate: -1.5 }} transition={{ type: 'spring', stiffness: 300, damping: 13, delay: 0.15 }}
      className="flex items-center gap-3 rounded-3xl bg-coral p-4 text-navy">
      <span className="text-5xl" aria-hidden="true">{CHAOS_ICON[c.type]}</span>
      <p className="leading-snug"><b className="block text-xl font-black">{t(`ch_${c.type}`)}</b><span className="font-medium">{t(`chh_${c.type}`, { word: c.word ?? '' })}</span></p>
    </motion.div>
  );
}

/** Things only this phone may show. */
function Private({ room }: { room: RoomView }) {
  const t = useT();
  if (!room.secret && !room.duo) return null;
  return (
    <div className="rounded-3xl bg-navy p-4 text-white">
      <p className="mb-1 flex justify-between gap-2 font-semibold text-cyan"><span>🤫 {t(room.duo ? 'ch_SECRET_DUO' : 'secret_title')}</span><span className="text-white/75">{t('secret_hint')}</span></p>
      {room.secret && <p className="text-xl font-extrabold leading-snug">{ruleText(t, room.secret)}</p>}
      {room.duo && <p className="text-lg font-bold leading-snug">{t('duo_you', { name: nameOf(room.players, room.duo.partnerId), word: room.duo.word })}</p>}
    </div>
  );
}

export function Question({ room }: { room: RoomView }) {
  const t = useT();
  const q = room.question!;
  const mode = room.settings.mode;
  return (
    <div className="flex flex-1 flex-col justify-center gap-5 pb-6">
      <motion.div initial={{ y: 60, scale: 0.6 }} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 15 }}>
        <Scene category={q.category} seed={q.seed} />
      </motion.div>
      <h1 className="text-[clamp(1.9rem,9vw,2.7rem)] font-extrabold leading-[1.08] tracking-tight" aria-label={q.text}>
        {q.text.split(' ').map((w, i) => (
          <motion.span key={i} className="inline-block" aria-hidden="true" initial={{ opacity: 0, y: 26, rotate: 8 }} animate={{ opacity: 1, y: 0, rotate: 0 }}
            transition={{ delay: 0.15 + i * 0.07, type: 'spring', stiffness: 380, damping: 18 }}>{w}&nbsp;</motion.span>
        ))}
      </h1>
      {q.fromRoom && <p className="w-fit rounded-2xl bg-yellow px-4 py-2 text-lg font-extrabold text-navy">✍️ {t('own_badge')}</p>}
      <ChaosCard room={room} />
      <Private room={room} />
      {mode !== 'CLASSIC' && !room.secret && <p className="text-lg font-semibold">{MODE_ICON[mode]} {t(`modeh_${mode}`)}</p>}
      {!room.chaos && !room.secret && mode === 'CLASSIC' && <p className="text-lg font-medium text-white/90">{t('get_ready')}</p>}
    </div>
  );
}

export function AnswerForm({ room }: { room: RoomView }) {
  const t = useT();
  const draftKey = `wao:draft:${room.code}:${room.gameNumber}:${room.round}`;
  // A page refresh must not eat a half-written joke
  const [texts, setTexts] = useState<string[]>(() => {
    try { const d = JSON.parse(sessionStorage.getItem(draftKey) ?? '') as string[]; if (d.length === room.answersNeeded) return d; } catch { /* none */ }
    return Array(room.answersNeeded).fill('');
  });
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { try { sessionStorage.setItem(draftKey, JSON.stringify(texts)); } catch { /* private mode */ } }, [texts, draftKey]);

  if (room.submitted) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-10 text-center">
        <motion.div initial={{ scale: 0.3, rotate: -60 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 12 }}>
          <Mascot mood="cool" className="w-44" />
        </motion.div>
        <h1 className="text-4xl font-black">{t('submitted')}</h1>
        <p className="font-hand text-xl font-semibold">{t('submitted_sub')}</p>
        <Progress room={room} />
      </div>
    );
  }
  const ok = texts.every((x) => x.trim()) && room.rules.every((r) => texts.every((x) => ruleHolds(x, r) !== false));
  const send = async () => {
    if (!ok || busy) return;
    setBusy(true);
    await actions.answer(texts);
    setBusy(false);
  };
  const mode = room.settings.mode;
  return (
    <form className="flex flex-1 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h1 className="text-[clamp(1.25rem,5.8vw,1.6rem)] font-extrabold leading-tight">{room.question!.text}</h1>
      {mode !== 'CLASSIC' && mode !== 'SPEED' && mode !== 'SECRET_RULE' && <p className="font-semibold">{MODE_ICON[mode]} {t(`modeh_${mode}`)}</p>}
      {room.chaos && !room.duo && !room.rules.length && <p className="font-semibold">{CHAOS_ICON[room.chaos.type]} <b>{t(`ch_${room.chaos.type}`)}.</b> {t(`chh_${room.chaos.type}`)}</p>}
      {room.duo && <Private room={room} />}
      {room.rules.length > 0 && (
        <ul className="grid gap-1.5">
          {room.rules.map((r, i) => {
            const state = texts.every((x) => x.trim()) ? texts.map((x) => ruleHolds(x, r)) : [null];
            const good = state.every((x) => x === true);
            const bad = state.some((x) => x === false);
            return (
              <li key={i} className={`flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-lg font-bold leading-snug ${good ? 'bg-cyan' : 'bg-navy text-white'}`}>
                <span aria-hidden="true">{good ? '✓' : bad ? '✗' : r === room.secret || room.secret ? '🤫' : '❗'}</span>{ruleText(t, r)}
              </li>
            );
          })}
        </ul>
      )}
      <div className="grid flex-1 content-start gap-3">
        {texts.map((text, i) => (
          <div key={i} className="slip relative">
            <label className="sr-only" htmlFor={`a${i}`}>{t('write_title')} {i + 1}</label>
            <textarea id={`a${i}`} ref={i === 0 ? first : undefined} value={text} maxLength={ANSWER_MAX} style={{ height: `clamp(3.9rem, calc(var(--app-h) * ${texts.length > 1 ? 0.14 : 0.22}), 10rem)` }}
              placeholder={t(i ? 'write_ph2' : 'write_ph')} enterKeyHint={i === texts.length - 1 ? 'send' : 'next'}
              className="block w-full resize-none bg-transparent px-4 pb-6 pt-3 text-[1.35rem] leading-snug outline-none placeholder:text-navy/60"
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                const next = document.getElementById(`a${i + 1}`);
                if (next) next.focus(); else void send();
              }}
              onChange={(e) => setTexts(texts.map((x, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : x)))} />
            <span className={`absolute bottom-1 right-4 font-sans text-sm font-bold tabular-nums ${text.length > 180 ? 'text-[#c02f1f]' : 'text-navy/70'}`}>{text.length}/{ANSWER_MAX}</span>
          </div>
        ))}
      </div>
      <button className="btn btn-coral sticky bottom-3 z-10 flex-none" disabled={!ok || busy}>{t('submit')}</button>
      <Progress room={room} />
    </form>
  );
}

function Progress({ room }: { room: RoomView }) {
  const t = useT();
  return <p className="py-1 text-center text-lg font-bold tabular-nums" aria-live="off">{t('waiting', { done: room.progress.done, all: room.progress.expected })}</p>;
}

/** Everybody's phone turns the same card at the same moment, so the table reads it together. */
export function Reveal({ room }: { room: RoomView }) {
  const t = useT();
  const answers = room.answers!;
  const elapsed = useElapsed(room.phaseStartedAt, 60);
  const i = Math.min(answers.length - 1, Math.floor(elapsed / room.revealStepMs));
  const a = answers[i]!;
  useEffect(() => { sfx.card(); }, [i]);
  const long = a.text.length > 90;
  return (
    <div className="flex flex-1 flex-col pb-4">
      <h1 className="text-xl font-bold leading-tight text-white/90">{room.question!.text}</h1>
      <div className="flex flex-1 items-center justify-center py-5 [perspective:1100px]">
        <AnimatePresence mode="popLayout" initial={true}>
          <motion.div key={a.id} className="slip flex min-h-[38vh] w-full flex-col items-center justify-center p-6 text-center"
            initial={{ rotateY: i % 2 ? 110 : -110, x: i % 2 ? 140 : -140, opacity: 0 }}
            animate={{ rotateY: 0, x: 0, opacity: 1, rotate: [2, -2, 1.2, -1][i % 4] }}
            exit={{ y: -500, rotate: i % 2 ? 24 : -24, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 230, damping: 21 }}>
            <span className="mb-4 grid h-14 min-w-14 place-items-center rounded-full bg-coral px-2 font-sans text-2xl font-black text-navy">{a.label}</span>
            <p className={`${long ? 'text-2xl' : 'text-[clamp(1.8rem,8.4vw,2.5rem)]'} leading-tight`}>{a.text}</p>
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="flex gap-1" role="img" aria-label={t('reveal_count', { n: i + 1, m: answers.length })}>
        {answers.map((x, j) => <span key={x.id} className={`h-2.5 flex-1 rounded-full ${j <= i ? 'bg-yellow' : 'bg-white/20'}`} />)}
      </div>
      <Reactions behind />
    </div>
  );
}

export function Vote({ room }: { room: RoomView }) {
  const t = useT();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = room.myVote ?? picked;
  const voted = !!room.myVote;
  const status: Key | null = voted ? 'voted' : !room.canVote ? 'vote_none' : null;
  return (
    <div className="flex flex-1 flex-col">
      <p className="font-bold leading-tight">{room.question!.text}</p>
      <h1 className="mb-3 mt-1 text-[1.75rem] font-black leading-tight">{t('vote_title')}</h1>
      <div className="grid flex-1 content-start gap-2.5" role="radiogroup" aria-label={t('vote_title')}>
        {room.answers!.map((a, i) => {
          const on = chosen === a.id;
          return (
            <motion.button key={a.id} type="button" role="radio" aria-checked={on} disabled={a.mine || voted}
              initial={{ opacity: 0, y: 30 }} animate={{ opacity: a.mine || (voted && !on) ? 0.62 : 1, y: 0, scale: on ? 1.02 : 1, rotate: on ? 0 : [0.7, -0.6, 0.4, -0.8][i % 4] }}
              transition={{ delay: Math.min(i, 10) * 0.025, type: 'spring', stiffness: 420, damping: 26 }}
              className={`text-left ${on ? 'relative z-10' : ''}`} onClick={() => { sfx.tap(); setPicked(a.id); }}>
              <Slip text={a.text} label={a.label} className={on ? 'outline-[5px] outline-navy outline' : ''}>
                {a.mine && <p className="mt-1 text-right font-sans text-base font-bold">{t('yours')}</p>}
              </Slip>
            </motion.button>
          );
        })}
      </div>
      <div className="sticky bottom-0 -mx-1 bg-gradient-to-t from-coral via-coral to-transparent px-1 pb-2 pt-6">
        {status ? <p className="py-3 text-center text-2xl font-black" role="status">{t(status)}</p> : (
          <button className="btn btn-navy" disabled={!picked || busy}
            onClick={async () => { setBusy(true); await actions.vote(picked!); setBusy(false); }}>{t(picked ? 'vote_btn' : 'vote_pick')}</button>
        )}
        <Progress room={room} />
      </div>
    </div>
  );
}

export function Guess({ room }: { room: RoomView }) {
  const t = useT();
  const g = room.guess!;
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-1 flex-col">
      <h1 className="mb-4 text-[clamp(1.9rem,9vw,2.4rem)] font-black leading-none">🕵️ {t('guess_title')}</h1>
      <motion.div initial={{ scale: 1.6, rotate: 8, opacity: 0 }} animate={{ scale: 1, rotate: -1.5, opacity: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 17 }}>
        <Slip text={g.text} label={g.label}><p className="mt-1 text-right font-sans font-bold">{t('votes_n', { n: g.votes })}</p></Slip>
      </motion.div>
      {g.mine && !g.picked && <p className="mt-4 rounded-2xl bg-coral px-4 py-3 text-lg font-extrabold leading-snug text-navy">🤫 {t('guess_mine')}</p>}
      <div className="mt-4 grid flex-1 grid-cols-2 content-start gap-2.5" role="radiogroup" aria-label={t('guess_title')}>
        {g.candidateIds.map((id) => {
          const p = playerOf(room.players, id);
          const on = g.picked === id;
          return (
            <button key={id} type="button" role="radio" aria-checked={on} disabled={busy || !!g.picked}
              onClick={async () => { sfx.tap(); setBusy(true); await actions.guess(id); setBusy(false); }}
              className={`flex min-h-16 items-center gap-2.5 rounded-2xl p-2 text-left transition-[opacity,transform] active:scale-95 ${on ? 'bg-yellow text-navy' : 'bg-white/15'} ${g.picked && !on ? 'opacity-45' : ''}`}>
              <Avatar emoji={p?.avatar ?? '🦊'} size="2.7rem" /><b className="min-w-0 flex-1 truncate text-lg">{p?.nickname}</b>
            </button>
          );
        })}
      </div>
      {g.picked && <p className="pt-4 text-center text-2xl font-black" role="status">{t(g.mine ? 'guess_decoy_done' : 'guess_done')}</p>}
      <Progress room={room} />
    </div>
  );
}
