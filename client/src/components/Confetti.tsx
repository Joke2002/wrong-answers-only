import { useEffect, useRef } from 'react';

const COLORS = ['#ffd21f', '#ff6b57', '#27e0ee', '#7c3aff', '#ffffff'];

/** Falling crosses and paper scraps. Stops by itself and takes no part in taps. */
export function Confetti({ pieces = 110 }: { pieces?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext('2d');
    if (!g || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = (canvas.width = innerWidth * dpr);
    const h = (canvas.height = innerHeight * dpr);
    const bits = Array.from({ length: pieces }, (_, i) => ({
      x: w * (i % 2 ? 0.02 : 0.98), y: h * 0.55,
      vx: (i % 2 ? 1 : -1) * (0.2 + Math.random() * 0.9) * w * 0.02, vy: -(0.5 + Math.random()) * h * 0.02,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, s: (5 + Math.random() * 7) * dpr, c: COLORS[i % 5]!, cross: i % 3 === 0,
    }));
    let raf = 0;
    let last = performance.now();
    const end = last + 4500;
    const frame = (now: number) => {
      const k = Math.min(3, (now - last) / 16.7);
      last = now;
      g.clearRect(0, 0, w, h);
      for (const b of bits) {
        b.vy += h * 0.00045 * k; b.vx *= 0.985 ** k; b.x += b.vx * k; b.y += b.vy * k; b.r += b.vr * k;
        g.save();
        g.translate(b.x, b.y); g.rotate(b.r); g.fillStyle = g.strokeStyle = b.c;
        if (b.cross) {
          g.lineWidth = b.s * 0.55; g.lineCap = 'round';
          g.beginPath(); g.moveTo(-b.s, -b.s); g.lineTo(b.s, b.s); g.moveTo(b.s, -b.s); g.lineTo(-b.s, b.s); g.stroke();
        } else g.fillRect(-b.s / 2, -b.s, b.s, b.s * 1.6);
        g.restore();
      }
      if (now < end) raf = requestAnimationFrame(frame);
      else g.clearRect(0, 0, w, h);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [pieces]);
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 z-30 h-full w-full" aria-hidden="true" />;
}
