'use client';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { fmt } from './Bits';
import { sfx } from '@/lib/sound';

// ---------------------------------------------------------------- win celebrations (lights, no sound)
interface Burst { id: number; amount: number; label: string; tier: 1 | 2 | 3 }
const COLORS = ['#f3d27a', '#ff4d5a', '#4ad68f', '#58a6ff', '#ffffff', '#c77dff'];

/** Call fire(amount) whenever the player wins; render `node` once anywhere on the page. */
export function useWinFx() {
  const [burst, setBurst] = useState<Burst | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const n = useRef(0);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const fire = useCallback((amount: number, label = '', stake = 0) => {
    if (!(amount > 0)) return;
    const tier = amount >= 2500 || (stake > 0 && amount >= stake * 10) ? 3 : amount >= 500 || (stake > 0 && amount >= stake * 3) ? 2 : 1;
    setBurst({ id: ++n.current, amount, label, tier });
    sfx(tier === 3 ? 'bigwin' : 'win');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setBurst(null), tier === 3 ? 4200 : tier === 2 ? 3000 : 2200);
  }, []);
  const node = burst ? <WinBurst key={burst.id} b={burst} /> : null;
  return { fire, node };
}

function WinBurst({ b }: { b: Burst }) {
  const count = b.tier === 3 ? 70 : b.tier === 2 ? 40 : 22;
  const bits = useRef(Array.from({ length: count }, (_, i) => {
    const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 55;
    return {
      dx: Math.cos(a) * r, dy: Math.sin(a) * r - 18, rot: Math.random() * 900 - 450, delay: Math.random() * (b.tier === 3 ? 900 : 250),
      color: COLORS[i % COLORS.length], chip: i % 3 === 0, size: 8 + Math.random() * 12,
    };
  })).current;
  return (
    <div className={`winfx t${b.tier}`} aria-live="polite">
      <div className="winfx-flash" />
      <div className="winfx-lights top">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 4) * 90}ms` }} />)}</div>
      <div className="winfx-lights bottom">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 4) * 90}ms` }} />)}</div>
      <div className="winfx-rays" />
      {bits.map((p, i) => (
        <span key={i} className={`winfx-bit ${p.chip ? 'chipbit' : ''}`} style={{ ['--dx' as string]: `${p.dx}vmin`, ['--dy' as string]: `${p.dy}vmin`, ['--rot' as string]: `${p.rot}deg`, animationDelay: `${p.delay}ms`, background: p.color, width: p.size, height: p.chip ? p.size : p.size * 0.5 } as CSSProperties} />
      ))}
      <div className="winfx-text">
        <small>{b.tier === 3 ? '★ JACKPOT WIN ★' : b.tier === 2 ? 'BIG WIN' : 'WINNER'}</small>
        <b>+{fmt(b.amount)}</b>
        {b.label && <span>{b.label}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- real dice
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const FACES: [number, string][] = [[1, 'front'], [6, 'back'], [3, 'right'], [4, 'left'], [2, 'top'], [5, 'bottom']];
const TURN: Record<number, [number, number]> = { 1: [0, 0], 6: [0, 180], 3: [0, -90], 4: [0, 90], 2: [-90, 0], 5: [90, 0] };

/** A six-sided die that really tumbles: every roll adds full turns and lands on the face rolled. */
export function Die3D({ n, roll = 0, i = 0, flat = false }: { n: number; roll?: number; i?: number; flat?: boolean }) {
  const [rx, ry] = TURN[n] || [0, 0];
  const spins = roll * (i ? 2 : 3);
  const style = flat ? undefined : { transform: `rotateX(${rx + 360 * spins}deg) rotateY(${ry + 360 * (roll * (i ? 3 : 2))}deg) rotateZ(${360 * roll}deg)`, transitionDuration: `${1.05 + i * 0.12}s` };
  return (
    <span className={`die3 ${flat ? 'flat' : ''}`} aria-label={`Die showing ${n}`}>
      <span className="cube" style={style}>
        {(flat ? FACES.filter(([v]) => v === n).map(([v]) => [v, 'front'] as [number, string]) : FACES).map(([v, f]) => (
          <span key={f} className={`face3 f-${f}`}>{Array.from({ length: 9 }, (_, k) => <i key={k} className={PIPS[v].includes(k) ? 'on' : ''} />)}</span>
        ))}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------- chips you can drag onto the felt
/** Pick a chip by tapping it, or drag it onto any element that carries a data-spot attribute. */
const chipTier = (n: number) => (n >= 25000 ? 25000 : n >= 5000 ? 5000 : n >= 1000 ? 1000 : n >= 500 ? 500 : n >= 100 ? 100 : n >= 25 ? 25 : n >= 5 ? 5 : 1);
const chipLabel = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K` : String(n));
/** Chip rack. Tap a chip to select it or drag it onto a `[data-spot]`; the box at the end takes any amount typed in. */
export function DragChips({ value, onChange, onDrop, chips, min = 1 }: { value: number; onChange: (n: number) => void; onDrop: (spot: string, chip: number) => void; chips: number[]; min?: number }) {
  const [txt, setTxt] = useState('');
  const custom = Math.floor(Number(txt));
  const hasCustom = txt !== '' && Number.isFinite(custom) && custom >= min;
  const type = (raw: string) => {
    const t = raw.replace(/[^0-9]/g, '').slice(0, 12);
    setTxt(t);
    const n = Math.floor(Number(t));
    if (t !== '' && n >= min) onChange(n);
  };
  const [ghost, setGhost] = useState<{ c: number; x: number; y: number } | null>(null);
  const drag = useRef<{ c: number; x0: number; y0: number; moved: boolean } | null>(null);
  const over = useRef<Element | null>(null);
  const mark = (el: Element | null) => {
    if (over.current === el) return;
    over.current?.classList.remove('drop-over');
    el?.classList.add('drop-over');
    over.current = el;
  };
  const target = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('[data-spot]') ?? null;
  const down = (c: number) => (e: React.PointerEvent) => {
    onChange(c); sfx('chip');
    drag.current = { c, x0: e.clientX, y0: e.clientY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 8) return;
    d.moved = true;
    setGhost({ c: d.c, x: e.clientX, y: e.clientY });
    mark(target(e.clientX, e.clientY));
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    mark(null);
    if (!d || !d.moved) return;
    const el = target(e.clientX, e.clientY);
    const spot = el?.getAttribute('data-spot');
    if (spot) onDrop(spot, d.c);
  };
  return (
    <div className="picker" role="radiogroup" aria-label="Chip value — tap to select or drag onto the table">
      {chips.map((c) => (
        <button key={c} role="radio" aria-checked={c === value} className={`pchipbtn c${c} ${c === value ? 'on' : ''}`}
          onPointerDown={down(c)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={() => onChange(c)}>{c >= 1000 ? `${c / 1000}K` : c}</button>
      ))}
      <label className={`pcustom ${hasCustom && value === custom ? 'on' : ''}`} title="Type any amount to bet">
        <span>Custom</span>
        <input type="text" inputMode="numeric" pattern="[0-9]*" value={txt} placeholder="Amount" aria-label="Custom bet amount" onChange={(e) => type(e.target.value)} onFocus={() => { if (hasCustom) onChange(custom); }} />
      </label>
      {hasCustom && !chips.includes(custom) && (
        <button role="radio" aria-checked={value === custom} className={`pchipbtn c${chipTier(custom)} ${value === custom ? 'on' : ''}`} title="Tap to select or drag onto the table"
          onPointerDown={down(custom)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={() => onChange(custom)}>{chipLabel(custom)}</button>
      )}
      {ghost && <span className={`pchipbtn ghost c${chipTier(ghost.c)}`} style={{ left: ghost.x, top: ghost.y }}>{chipLabel(ghost.c)}</span>}
    </div>
  );
}
