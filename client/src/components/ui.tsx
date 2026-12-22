import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AVATARS, type PlayerView } from '../../../shared/protocol.ts';
import { ruleText, useT } from '../lib/i18n.ts';
import { useElapsed, useStore } from '../lib/net.ts';
import { setPrefs, usePrefs } from '../lib/prefs.ts';
import { sfx } from '../lib/sound.ts';

const BLOBS = ['#ffd21f', '#ff6b57', '#27e0ee', '#b79bff', '#8df0a4', '#ff9ed2'];

export function Avatar({ emoji, size = '3rem', dim = false }: { emoji: string; size?: string; dim?: boolean }) {
  const i = (AVATARS as readonly string[]).indexOf(emoji);
  return (
    <span className="grid flex-none place-items-center rounded-[38%_44%_40%_46%] leading-none"
      style={{ width: size, height: size, fontSize: `calc(${size} * .6)`, background: BLOBS[(i + 6) % 6], filter: dim ? 'grayscale(1)' : undefined, opacity: dim ? 0.55 : 1 }}>
      {emoji}
    </span>
  );
}

export function TopBar({ title, onBack, right }: { title?: string; onBack?: () => void; right?: ReactNode }) {
  const t = useT();
  return (
    <div className="mb-4 flex min-h-12 items-center gap-3">
      {onBack && <button className="icon-btn" onClick={onBack} aria-label={t('back')}>←</button>}
      <h1 className="min-w-0 flex-1 text-2xl font-extrabold leading-tight">{title}</h1>
      {right}
    </div>
  );
}

export function SoundButton() {
  const { sound } = usePrefs();
  const t = useT();
  return (
    <button className="icon-btn" aria-pressed={sound} aria-label={`${t('sound')}: ${t(sound ? 'on' : 'off')}`}
      onClick={() => { setPrefs({ sound: !sound }); if (!sound) sfx.tap(); }}>
      {sound ? '🔊' : '🔇'}
    </button>
  );
}

/** Counts by the server's clock and beeps through the last five seconds. */
export function Countdown({ startedAt, endsAt, quiet = false }: { startedAt: number; endsAt: number; quiet?: boolean }) {
  const elapsed = useElapsed(startedAt);
  const total = endsAt - startedAt;
  const left = Math.max(0, Math.ceil((total - elapsed) / 1000));
  const said = useRef(99);
  const hurry = left <= 5 && !quiet;
  useEffect(() => { said.current = 99; }, [startedAt]);
  useEffect(() => {
    if (hurry && left > 0 && left < said.current) { said.current = left; sfx.tick(left); }
  }, [left, hurry]);
  return (
    <div className="flex flex-1 items-center gap-3" role="timer" aria-label={String(left)}>
      <div className="h-4 flex-1 overflow-hidden rounded-full bg-navy/35">
        <div className="h-full origin-left rounded-full transition-transform duration-150 ease-linear"
          style={{ transform: `scaleX(${Math.max(0, 1 - elapsed / total)})`, background: hurry ? 'var(--color-coral)' : 'white' }} />
      </div>
      <motion.span key={hurry ? left : 'calm'} initial={hurry ? { scale: 1.7 } : false} animate={{ scale: 1 }}
        className="min-w-9 text-right text-3xl font-black tabular-nums">{left}</motion.span>
    </div>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, [open]);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-40 flex items-end justify-center bg-navy/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <motion.div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
            className="max-h-[92%] w-full max-w-[30rem] overflow-y-auto rounded-t-[2rem] bg-purple p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-white outline-none"
            initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
            <h2 className="mb-4 text-2xl font-extrabold">{title}</h2>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>, document.body);
}

export function Confirm({ open, title, text, yes, no, onYes, onNo }: {
  open: boolean; title: string; text?: string; yes: string; no: string; onYes: () => void; onNo: () => void;
}) {
  return (
    <Sheet open={open} onClose={onNo} title={title}>
      {text && <p className="mb-5 text-lg">{text}</p>}
      <div className="grid gap-4">
        <button className="btn" onClick={onNo}>{no}</button>
        <button className="btn btn-coral" onClick={onYes}>{yes}</button>
      </div>
    </Sheet>
  );
}

export function Toasts() {
  const { toast, online, room } = useStore();
  const t = useT();
  let text = '';
  if (toast?.error) text = t(`e_${toast.error}`, { rule: toast.rule ? ruleText(t, toast.rule) : '' });
  else if (toast?.joined) text = t('joined', { name: toast.joined });
  else if (toast?.left) text = t('left', { name: toast.left });
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(.8rem,env(safe-area-inset-top))] z-50 mx-auto grid max-w-[28rem] gap-2 px-4" role="status" aria-live="polite">
      {room && !online && <div className="rounded-2xl bg-navy px-4 py-3 text-center font-semibold text-white">{t('reconnecting')}</div>}
      <AnimatePresence mode="popLayout">
        {toast && (
          <motion.div key={toast.id} initial={{ y: -60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0, scale: 0.9 }}
            className={`rounded-2xl px-4 py-3 text-center font-bold text-navy shadow-[0_.35rem_0_rgb(23_11_63/.45)] ${toast.error ? 'bg-coral' : 'bg-white'}`}>
            {text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Slip({ text, label, className = '', children }: { text: string; label?: string; className?: string; children?: ReactNode }) {
  return (
    <div className={`slip px-4 py-3 ${className}`}>
      <div className="flex items-start gap-3">
        {label && <span className="mt-0.5 grid h-8 min-w-8 flex-none place-items-center rounded-full bg-navy px-1.5 font-sans text-base font-extrabold text-white">{label}</span>}
        <p className="min-w-0 flex-1 text-xl leading-snug">{text}</p>
      </div>
      {children}
    </div>
  );
}

export const nameOf = (players: PlayerView[], id: string | null | undefined) => players.find((p) => p.id === id)?.nickname ?? '?';
export const playerOf = (players: PlayerView[], id: string) => players.find((p) => p.id === id);
