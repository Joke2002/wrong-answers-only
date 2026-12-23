import { getPrefs } from './prefs.ts';

/** Every effect is synthesised here, so there are no audio files to license or download. */
let ctx: AudioContext | null = null;
let master: GainNode;

/** Phones allow audio only after a touch, so the context is born inside the first one. */
export function unlockOnFirstTouch() {
  const unlock = () => {
    if (!ctx) {
      try { ctx = new AudioContext(); } catch { return; }
      const squash = ctx.createDynamicsCompressor();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(squash).connect(ctx.destination);
    }
    if (ctx.state !== 'running') void ctx.resume();
  };
  for (const e of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(e, unlock, { passive: true });
}

interface Note { f: number; to?: number; at?: number; len?: number; type?: OscillatorType; vol?: number }
function play(notes: Note[]) {
  if (!ctx || ctx.state !== 'running' || !getPrefs().sound) return;
  for (const { f, to, at = 0, len = 0.12, type = 'triangle', vol = 0.35 } of notes) {
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + len + 0.03);
  }
}
function noise(at: number, len: number, vol = 0.25, freq = 1800) {
  if (!ctx || ctx.state !== 'running' || !getPrefs().sound) return;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const g = ctx.createGain();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  g.gain.value = vol;
  src.buffer = buf;
  src.connect(filter).connect(g).connect(master);
  src.start(ctx.currentTime + at);
}
const buzz = (pattern: number | number[]) => { if (getPrefs().sound) navigator.vibrate?.(pattern); };
const run = (freqs: number[], gap: number, o: Partial<Note> = {}) => play(freqs.map((f, i) => ({ f, at: i * gap, ...o })));

export const sfx = {
  tap: () => play([{ f: 520, to: 700, len: 0.05, vol: 0.15 }]),
  roomCreated: () => run([392, 523, 659, 784], 0.09, { len: 0.16 }),
  playerJoined: () => play([{ f: 440, to: 880, len: 0.13 }, { f: 1175, at: 0.12, len: 0.09, vol: 0.2 }]),
  tick: (left: number) => play([{ f: left <= 1 ? 1320 : 880, len: 0.06, type: 'square', vol: 0.14 }]),
  submitted: () => { noise(0, 0.09, 0.3, 3200); play([{ f: 330, to: 660, at: 0.05, len: 0.14 }]); buzz(25); },
  newRound: () => { play([{ f: 196, to: 784, len: 0.28, type: 'sawtooth', vol: 0.14 }]); play([{ f: 784, at: 0.26 }, { f: 988, at: 0.36 }]); },
  card: () => noise(0, 0.12, 0.35, 2400),
  votingStarted: () => { run([659, 659, 880], 0.11, { len: 0.1, type: 'square', vol: 0.16 }); buzz([40, 40, 40]); },
  mystery: () => play([{ f: 220, len: 0.3, type: 'sawtooth', vol: 0.12 }, { f: 262, at: 0.22, len: 0.3, type: 'sawtooth', vol: 0.12 }, { f: 311, at: 0.44, len: 0.55, type: 'sawtooth', vol: 0.13 }]),
  votingDone: () => play([{ f: 880, to: 330, len: 0.25, vol: 0.25 }]),
  drumroll: () => { for (let i = 0; i < 16; i++) noise(i * 0.075, 0.07, 0.12 + i * 0.013, 420); },
  winner: () => {
    noise(0, 0.5, 0.3, 6000);
    run([523, 659, 784, 1047], 0.08, { len: 0.3, vol: 0.28 });
    play([{ f: 262, len: 0.6, type: 'sawtooth', vol: 0.1 }]);
    buzz([60, 40, 120]);
  },
  sad: () => play([{ f: 311, to: 294, len: 0.25 }, { f: 294, to: 277, at: 0.27, len: 0.25 }, { f: 277, to: 233, at: 0.54, len: 0.6 }]),
  chaos: () => { play([{ f: 110, to: 660, len: 0.35, type: 'sawtooth', vol: 0.18 }, { f: 660, to: 110, at: 0.35, len: 0.4, type: 'sawtooth', vol: 0.18 }]); buzz([30, 30, 30, 30, 90]); },
  finale: () => {
    run([523, 523, 523, 698, 880], 0.14, { len: 0.22, type: 'square', vol: 0.16 });
    play([698, 880, 1047, 1397].map((f, i) => ({ f, at: 0.7 + i * 0.05, len: 0.9, vol: 0.2 })));
    noise(0.7, 0.9, 0.25, 7000);
    buzz([80, 40, 80, 40, 200]);
  },
  error: () => { play([{ f: 220, to: 160, len: 0.18, type: 'square', vol: 0.16 }]); buzz(60); },
};
