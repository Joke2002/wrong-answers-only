import { motion } from 'framer-motion';
import type { AchievementType, RoomView } from '../../../shared/protocol.ts';
import { Confetti } from '../components/Confetti.tsx';
import { Reactions } from '../components/Reactions.tsx';
import { Mascot } from '../components/Mascot.tsx';
import { Avatar, SoundButton, nameOf, playerOf } from '../components/ui.tsx';
import { useT } from '../lib/i18n.ts';
import { actions } from '../lib/net.ts';
import { Rows } from './Results.tsx';

const ICON: Record<AchievementType, string> = {
  FUNNIEST_PLAYER: '🤣', MOST_CREATIVE: '🎨', MOST_UNEXPECTED: '🫨', COMEDY_MASTER: '🎭', CROWD_FAVORITE: '💛', MOST_CONSISTENT: '🧱',
};

export function Final({ room }: { room: RoomView }) {
  const t = useT();
  const f = room.final!;
  const champions = f.leaderboard.filter((r) => r.rank === 1 && r.score > 0);
  const isHost = room.hostId === room.meId;
  return (
    <>
      {champions.length > 0 && <Confetti pieces={180} />}
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-[clamp(1.9rem,9vw,2.6rem)] font-black leading-[.98] tracking-tight">{t('final_title')}</h1><SoundButton />
      </div>
      <section className="mb-5 mt-14 flex flex-col items-center text-center" data-testid="champion">
        <div className="flex justify-center -space-x-4">
          {(champions.length ? champions : []).slice(0, 3).map((c) => (
            <motion.div key={c.playerId} className="relative" initial={{ y: 200, scale: 0.4 }} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 170, damping: 11 }}>
              <span className="absolute -top-9 left-1/2 z-10 -translate-x-1/2 -rotate-6 text-6xl" aria-hidden="true">👑</span>
              <Avatar emoji={playerOf(room.players, c.playerId)?.avatar ?? '🦊'} size={champions.length > 1 ? '7rem' : '9.5rem'} />
            </motion.div>
          ))}
          {!champions.length && <Mascot mood="sad" className="w-36" />}
        </div>
        <p className="mt-3 text-3xl font-black leading-tight">
          {champions.length ? t('final_winner', { name: champions.map((c) => nameOf(room.players, c.playerId)).join(' + ') }) : t('nobody')}
        </p>
        {champions[0] && <p className="text-xl font-bold">{champions[0].score} {t('points')}</p>}
      </section>

      <div className="rounded-[1.75rem] bg-purple p-3"><Rows rows={f.leaderboard} room={{ ...room, round: 0 }} /></div>

      {f.bestAnswer && (
        <section className="mt-6">
          <h2 className="mb-2 text-2xl font-black">{t('best_answer')}</h2>
          <div className="slip p-5">
            <p className="font-sans font-semibold">{f.bestAnswer.question}</p>
            <p className="my-2 text-[1.7rem] leading-tight">{f.bestAnswer.text}</p>
            <p className="font-sans font-bold">{t('written_by', { name: nameOf(room.players, f.bestAnswer.authorId) })}, {t('votes_n', { n: f.bestAnswer.votes }).toLowerCase()}</p>
          </div>
        </section>
      )}
      {f.achievements.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-2xl font-black">{t('achievements')}</h2>
          <ul className="grid gap-2">
            {f.achievements.map((a, i) => (
              <motion.li key={a.type} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.8 + i * 0.12, type: 'spring', stiffness: 320, damping: 18 }}
                className="flex items-center gap-3 rounded-2xl bg-white p-3">
                <span className="text-4xl" aria-hidden="true">{ICON[a.type]}</span>
                <p className="min-w-0 flex-1 leading-snug"><b className="block text-lg">{t(`ac_${a.type}`)}: {a.playerIds.map((id) => nameOf(room.players, id)).join(', ')}</b>{t(`ach_${a.type}`, { n: a.value })}</p>
              </motion.li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-8 grid gap-4 pb-2">
        {isHost ? <button className="btn btn-coral" onClick={() => void actions.playAgain()}>{t('again')}</button>
          : <p className="text-center text-lg font-bold">{t('again_wait', { name: nameOf(room.players, room.hostId) })}</p>}
        <button className="btn btn-white" onClick={() => void actions.leave()}>{t('go_home')}</button>
      </div>
      <Reactions />
    </>
  );
}
