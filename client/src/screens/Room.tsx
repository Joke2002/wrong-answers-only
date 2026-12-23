import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Phase, RoomView } from '../../../shared/protocol.ts';
import { Confirm, Countdown, SoundButton } from '../components/ui.tsx';
import { useT } from '../lib/i18n.ts';
import { actions } from '../lib/net.ts';
import { sfx } from '../lib/sound.ts';
import { Final } from './Final.tsx';
import { Lobby } from './Lobby.tsx';
import { AnswerForm, Guess, Question, Reveal, Vote } from './Round.tsx';
import { Board, Results } from './Results.tsx';

/** The colour of every phone tells the table what is going on, even upside down. */
const FLOOD: Record<Phase, [color: string, light: boolean]> = {
  WAITING_FOR_PLAYERS: ['#3b12a8', false], READY: ['#3b12a8', false],
  QUESTION_REVEAL: ['#6d28f0', false], ANSWER_SUBMISSION: ['#ffd21f', true], ANSWER_REVEAL: ['#170b3f', false],
  VOTING: ['#ff6b57', true], GUESS_AUTHOR: ['#170b3f', false], RESULTS: ['#27e0ee', true], NEXT_ROUND: ['#3b12a8', false], GAME_FINISHED: ['#ffd21f', true],
};

export function RoomScreen({ room }: { room: RoomView }) {
  const { phase } = room;
  const [color, light] = FLOOD[phase];
  const lobby = phase === 'WAITING_FOR_PLAYERS' || phase === 'READY';
  const previous = useRef<Phase | null>(null);

  useEffect(() => {
    if (previous.current !== null && previous.current !== phase) {
      if (phase === 'QUESTION_REVEAL') sfx.newRound();
      if (phase === 'VOTING') sfx.votingStarted();
      if (phase === 'GUESS_AUTHOR') sfx.mystery();
      if (phase === 'GAME_FINISHED') sfx.finale();
    }
    previous.current = phase;
    window.scrollTo(0, 0);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', color);
    document.documentElement.style.background = color;
  }, [phase, color]);
  useEffect(() => () => { document.documentElement.style.background = ''; }, []);

  // Keep the screen awake while people think
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const grab = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {}); };
    grab();
    document.addEventListener('visibilitychange', grab);
    return () => { document.removeEventListener('visibilitychange', grab); void lock?.release(); };
  }, []);

  const key = lobby ? 'lobby' : `${room.round}-${phase}`;
  let body: ReactNode;
  if (lobby) body = <Lobby room={room} />;
  else if (phase === 'QUESTION_REVEAL') body = <Question room={room} />;
  else if (phase === 'ANSWER_SUBMISSION') body = <AnswerForm room={room} />;
  else if (phase === 'ANSWER_REVEAL') body = <Reveal room={room} />;
  else if (phase === 'VOTING') body = <Vote room={room} />;
  else if (phase === 'GUESS_AUTHOR') body = <Guess room={room} />;
  else if (phase === 'RESULTS') body = <Results room={room} />;
  else if (phase === 'NEXT_ROUND') body = <Board room={room} />;
  else body = <Final room={room} />;

  return (
    <div className={light ? 'on-light text-navy' : ''} data-phase={phase}>
      <AnimatePresence initial={false}>
        <motion.div key={color} className="fixed inset-0 -z-10" style={{ background: color }} aria-hidden="true"
          initial={{ clipPath: 'circle(0% at 50% 100%)' }} animate={{ clipPath: 'circle(150% at 50% 100%)' }}
          exit={{ zIndex: -20 }} transition={{ duration: 0.55, ease: [0.3, 0, 0.2, 1] }} />
      </AnimatePresence>
      <main key={key} className="screen">
        {!lobby && phase !== 'GAME_FINISHED' && <GameBar room={room} />}
        {body}
      </main>
    </div>
  );
}

function GameBar({ room }: { room: RoomView }) {
  const t = useT();
  const [leaving, setLeaving] = useState(false);
  const timed = room.phase === 'ANSWER_SUBMISSION' || room.phase === 'VOTING' || room.phase === 'GUESS_AUTHOR';
  return (
    <header className="mb-3 flex flex-none items-center gap-2.5">
      {timed && room.phaseEndsAt
        ? <Countdown startedAt={room.phaseStartedAt} endsAt={room.phaseEndsAt} quiet={room.submitted && room.phase === 'ANSWER_SUBMISSION'} />
        : <span className="flex-1 text-lg font-extrabold">{t('round', { n: room.round, m: room.settings.rounds })}</span>}
      <SoundButton />
      <button className="icon-btn" aria-label={t('leave')} onClick={() => setLeaving(true)}>✕</button>
      <Confirm open={leaving} title={t('leave_q')} text={t('leave_warn')} yes={t('leave')} no={t('stay')} onNo={() => setLeaving(false)} onYes={() => void actions.leave()} />
    </header>
  );
}
