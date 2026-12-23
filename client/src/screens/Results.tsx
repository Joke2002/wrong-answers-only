import { animate, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import type { LeaderboardRow, ResultAnswer, RoomView } from '../../../shared/protocol.ts';
import { Confetti } from '../components/Confetti.tsx';
import { Reactions } from '../components/Reactions.tsx';
import { Mascot } from '../components/Mascot.tsx';
import { Avatar, Slip, nameOf, playerOf } from '../components/ui.tsx';
import { ruleText, useT } from '../lib/i18n.ts';
import { serverNow } from '../lib/net.ts';
import { sfx } from '../lib/sound.ts';
import { ChaosCard } from './Round.tsx';

export function Results({ room }: { room: RoomView }) {
  const t = useT();
  const r = room.results!;
  const winners = r.answers.filter((a) => a.place === 1);
  const [shown, setShown] = useState(() => !winners.length || serverNow() - room.phaseStartedAt > 1400);
  useEffect(() => {
    if (shown) { if (!winners.length) sfx.sad(); return; }
    sfx.drumroll();
    const timer = setTimeout(() => { setShown(true); sfx.winner(); }, 1250);
    return () => clearTimeout(timer);
  }, []);

  if (!r.answers.length) return <Nothing title={t('no_answers')} sub={t('no_answers_sub')} />;
  if (!shown) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 pb-16">
        <Mascot mood="shock" className="hop w-44" />
        <h1 className="text-3xl font-black">{t('drum')}</h1>
      </div>
    );
  }
  const rest = r.answers.filter((a) => a.place !== 1);
  return (
    <div className="flex flex-1 flex-col pb-1">
      <div className="flex-1">
      {winners.length ? (
        <>
          <Confetti />
          <h1 className="mb-3 text-[clamp(1.6rem,7.6vw,2.1rem)] font-black leading-[1.02]">🏆 {t(winners.length > 1 ? 'kings' : 'king')}</h1>
          <div className="grid gap-3">{winners.map((a) => <Winner key={a.id} a={a} room={room} compact={winners.length > 1} />)}</div>
        </>
      ) : (
        <div className="flex items-center gap-3"><Mascot mood="sad" className="w-24 flex-none" /><div><h1 className="text-2xl font-black leading-tight">{t('no_votes')}</h1><p className="text-lg">{t('no_votes_sub')}</p></div></div>
      )}
      {r.guess && (r.guess.uncaught || r.guess.correctIds.length > 0) && (
        <motion.p initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.9, type: 'spring', stiffness: 300, damping: 16 }}
          className="mt-3 rounded-2xl bg-yellow px-4 py-3 font-extrabold leading-snug">
          🕵️ {r.guess.correctIds.length ? t('guess_right', { names: r.guess.correctIds.map((id) => nameOf(room.players, id)).join(', ') }) : r.guess.uncaught ? t('guess_none') : ''}
        </motion.p>
      )}
      {r.duo && (
        <p className="mt-3 rounded-2xl bg-navy px-4 py-3 font-bold text-white">
          {t(r.duo.success ? 'duo_win' : 'duo_lose', { word: r.duo.word })} {r.duo.playerIds.map((id) => nameOf(room.players, id)).join(' + ')}
        </p>
      )}
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: winners.length ? 1.1 : 0.2 }}>
        <div className="mb-2 mt-5 flex items-baseline justify-between gap-3 font-bold">
          {rest.length > 0 && <h2 className="text-xl font-extrabold">{t('all_answers')}</h2>}
          <span>{t('turnout', { n: r.totalVotes, m: r.votersExpected })}</span>
        </div>
        <ul className="grid gap-2.5">
          {rest.map((a) => (
            <li key={a.id}><Slip text={a.text} label={a.label}><Footer a={a} room={room} /></Slip></li>
          ))}
        </ul>
        {r.silentPlayerIds.length > 0 && <p className="mt-3 font-medium">{t('silent', { names: r.silentPlayerIds.map((id) => nameOf(room.players, id)).join(', ') })}</p>}
      </motion.div>
      </div>
      <Reactions />
    </div>
  );
}

function Winner({ a, room, compact }: { a: ResultAnswer; room: RoomView; compact: boolean }) {
  const t = useT();
  const author = playerOf(room.players, a.authorId);
  return (
    <motion.div initial={{ scale: 2.2, rotate: -12, opacity: 0 }} animate={{ scale: 1, rotate: -1.2, opacity: 1 }} transition={{ type: 'spring', stiffness: 330, damping: 17 }}
      className="slip relative p-5" data-testid="winner">
      <p className={`${compact || a.text.length > 90 ? 'text-2xl' : 'text-[clamp(1.8rem,8.5vw,2.4rem)]'} pr-10 leading-tight`}>{a.text}</p>
      <motion.div className="absolute -right-2 -top-4 w-16" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.35, type: 'spring', stiffness: 500, damping: 12 }}><Mascot mood="laugh" /></motion.div>
      <motion.div className="mt-4 flex items-center gap-3 font-sans" initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.55 }}>
        <Avatar emoji={author?.avatar ?? '🦊'} size="3.2rem" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="break-words text-lg font-extrabold">{t('written_by', { name: author?.nickname ?? '?' })}</p>
          <p className="font-semibold">{t('votes_n', { n: a.votes })}</p>
          {a.secret && <p className="text-sm">🤫 {ruleText(t, a.secret)}</p>}
        </div>
        <span className="text-3xl font-black tabular-nums">+<Rolling to={a.points} /></span>
      </motion.div>
    </motion.div>
  );
}

function Footer({ a, room }: { a: ResultAnswer; room: RoomView }) {
  const t = useT();
  const author = playerOf(room.players, a.authorId);
  const share = room.results!.totalVotes ? a.votes / room.results!.totalVotes : 0;
  return (
    <div className="mt-2 font-sans">
      <div className="flex items-center gap-2 font-semibold">
        <Avatar emoji={author?.avatar ?? '🦊'} size="1.9rem" /><span className="min-w-0 flex-1 truncate">{author?.nickname}</span>
        <span>{t('votes_n', { n: a.votes })}</span>{a.points > 0 && <b className="tabular-nums">+{a.points}</b>}
      </div>
      {a.secret && <p className="mt-1 text-sm">🤫 {ruleText(t, a.secret)}</p>}
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-navy/10"><motion.div className="h-full rounded-full bg-violet" initial={{ width: 0 }} animate={{ width: `${share * 100}%` }} transition={{ delay: 1.3 }} /></div>
    </div>
  );
}

function Nothing({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-16 text-center">
      <Mascot mood="sad" className="w-44" /><h1 className="text-3xl font-black">{title}</h1><p className="font-hand text-xl font-semibold">{sub}</p>
    </div>
  );
}

export function Rolling({ from = 0, to }: { from?: number; to: number }) {
  const [n, setN] = useState(from);
  useEffect(() => {
    const c = animate(from, to, { duration: 0.9, delay: 0.5, ease: 'easeOut', onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [from, to]);
  return <>{n}</>;
}

export function Rows({ rows, room }: { rows: LeaderboardRow[]; room: RoomView }) {
  const t = useT();
  // Start in last round's order, then let everyone slide to the new one
  const [order, setOrder] = useState(() => [...rows].sort((a, b) => a.previousRank - b.previousRank));
  useEffect(() => { const x = setTimeout(() => setOrder(rows), 700); return () => clearTimeout(x); }, [rows]);
  const top = Math.max(1, ...rows.map((r) => r.score));
  return (
    <ol className="grid gap-2">
      {order.map((r) => {
        const p = playerOf(room.players, r.playerId);
        const me = r.playerId === room.meId;
        const up = r.previousRank - r.rank;
        return (
          <motion.li key={r.playerId} layout transition={{ type: 'spring', stiffness: 260, damping: 26 }}
            className={`relative flex items-center gap-3 overflow-hidden rounded-2xl p-2 pr-4 ${me ? 'bg-yellow text-navy' : 'bg-navy/45 text-white'}`}>
            <span className={`absolute inset-y-0 left-0 ${me ? 'bg-white/35' : 'bg-violet/60'}`} style={{ width: `${(r.score / top) * 100}%` }} aria-hidden="true" />
            <span className="relative w-7 text-center text-xl font-black tabular-nums">{r.rank}</span>
            <span className="relative"><Avatar emoji={p?.avatar ?? '🦊'} size="2.6rem" dim={!p?.connected} /></span>
            <b className="relative min-w-0 flex-1 truncate text-lg">{p?.nickname}{me ? ` (${t('you')})` : ''}</b>
            {up > 0 && room.round > 1 && <span className="relative font-bold" aria-hidden="true">▲{up}</span>}
            {r.gained > 0 && <span className="relative font-bold tabular-nums">+{r.gained}</span>}
            <span className="relative text-2xl font-black tabular-nums"><Rolling from={r.score - r.gained} to={r.score} /></span>
          </motion.li>
        );
      })}
    </ol>
  );
}

export function Board({ room }: { room: RoomView }) {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col gap-4 pb-4">
      {room.chaos && <div><p className="mb-2 text-2xl font-black text-coral">{t('chaos_title')}</p><ChaosCard room={room} /></div>}
      <h1 className="text-3xl font-black">{t('board')}</h1>
      <Rows rows={room.leaderboard!} room={room} />
      <p className="mt-auto pt-3 text-center text-lg font-semibold">{t('next_soon')}</p>
    </div>
  );
}
