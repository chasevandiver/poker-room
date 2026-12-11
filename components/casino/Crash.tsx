'use client';
import { useEffect, useRef, useState } from 'react';
import { crashAt, CRASH_K } from '@/lib/casino/crash';
import type { CrashView } from '@/lib/casino/tables';
import { sfx } from '@/lib/sound';
import { fmt } from '../Bits';
import { DragChips } from '../Fx';
import { CHIPS, secs, Sign, type CasinoApi } from './shell';

const tone = (x: number) => (x < 1.5 ? 'low' : x < 3 ? 'mid' : x < 10 ? 'high' : 'moon');
const AUTOS = [1.5, 2, 3, 5, 10];

/** Crash: one rocket for the whole room. Bet before take-off, cash out before it blows. */
export default function Crash({ api, win }: { api: CasinoApi; win: (amount: number, label?: string, stake?: number) => void }) {
  const v = api.table as CrashView;
  const w = api.w!;
  const [chip, setChip] = useState(25);
  const [, frame] = useState(0);
  const [autoTxt, setAutoTxt] = useState('');
  const flying = v.phase === 'fly';

  // redraw every frame while the rocket is up, and ask the server more often so the crash shows the moment it happens
  useEffect(() => {
    if (!flying) return;
    let raf = 0;
    const loop = () => { frame((n) => n + 1); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    const t = setInterval(() => api.send({ op: 'state' }, true), 350);
    return () => { cancelAnimationFrame(raf); clearInterval(t); };
  }, [flying, api.send]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (v.phase !== 'bet') return; const t = setInterval(() => frame((n) => n + 1), 250); return () => clearInterval(t); }, [v.phase]);

  // sounds and the win celebration, once per round
  const heard = useRef({ round: v.round, phase: v.phase });
  const paid = useRef(v.last?.round ?? 0);
  useEffect(() => {
    const h = heard.current;
    if (h.round === v.round && h.phase === v.phase) return;
    heard.current = { round: v.round, phase: v.phase };
    if (v.phase === 'fly') sfx('spin');
    if (v.phase === 'bust') sfx('dice');
  }, [v.phase, v.round]);
  useEffect(() => {
    const l = v.last;
    if (!l || l.round === paid.current) return;
    paid.current = l.round;
    if (l.out) win(Math.floor(l.bet * l.out) - l.bet, `Cashed out at ${l.out.toFixed(2)}×`, l.bet);
  }, [v.last, win]);
  const outNow = useRef(0);
  useEffect(() => { if (v.out && v.out !== outNow.current) sfx('win'); outNow.current = v.out; }, [v.out]);

  const now = api.now();
  const ms = flying ? Math.max(0, now - v.startAt) : 0;
  const x = flying ? crashAt(ms) : v.phase === 'bust' ? v.point : 1;
  const mine = v.phase === 'bust' && v.last?.round === v.round ? v.last : null;
  const left = v.betUntil ? secs(v.betUntil, now) : 0;

  // the curve: time runs left to right, the multiplier climbs; both axes stretch as the round goes on
  const W = 100, H = 56;
  const span = Math.max(8000, flying ? ms : v.phase === 'bust' ? Math.log(v.point) / CRASH_K : 0);
  const top = Math.max(2, x * 1.15);
  const px = (t: number) => (t / span) * (W - 14) + 2;
  const py = (m: number) => H - 3 - ((m - 1) / (top - 1)) * (H - 12);
  const end = flying ? ms : v.phase === 'bust' ? Math.log(v.point) / CRASH_K : 0;
  const pts = Array.from({ length: 41 }, (_, i) => { const t = (end * i) / 40; return `${px(t).toFixed(2)},${py(Math.exp(CRASH_K * t)).toFixed(2)}`; });
  const tip = { x: px(end), y: py(Math.exp(CRASH_K * end)) };

  const setAuto = (val: number) => { setAutoTxt(val ? String(val) : ''); api.call({ op: 'auto', x: val }); };
  const bet = (c = chip) => api.call({ op: 'bet', amount: c, ...(v.auto ? {} : autoTxt && Number(autoTxt) >= 1.01 ? { auto: Number(autoTxt) } : {}) }).then((r) => { if (r) sfx('chip'); });
  const canBet = v.phase === 'bet';
  const riding = flying && v.bet > 0 && !v.out;

  return (
    <>
      <div className="fit">
        <div className={`cx-stage ph-${v.phase} ${tone(x)}`}>
          <div className="cx-head">
            <Sign name="CRASH" sub="CASH OUT BEFORE IT BLOWS · 3% EDGE" />
            <div className="cx-hist" aria-label="Recent rounds">{v.history.slice().reverse().slice(0, 14).map((p, i) => <span key={`${v.round}-${i}`} className={tone(p)}>{p.toFixed(2)}×</span>)}</div>
          </div>
          <div className="cx-sky">
            <div className="cx-stars" aria-hidden style={{ backgroundPositionX: `${-(end / 40) % 400}px` }} />
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="cx-graph" aria-hidden>
              {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="grid" />)}
              {end > 0 && <><polygon points={`${px(0)},${H - 3} ${pts.join(' ')} ${tip.x},${H - 3}`} className="fill" /><polyline points={pts.join(' ')} className="line" /></>}
            </svg>
            {v.phase !== 'bet' && <div className={`cx-rocket ${v.phase === 'bust' ? 'boom' : ''}`} style={{ left: `${tip.x}%`, top: `${(tip.y / H) * 100}%` }}>{v.phase === 'bust' ? '💥' : '🚀'}</div>}
            <div className="cx-mult">
              {v.phase === 'bet' ? (
                <><small>{v.betUntil ? 'TAKE-OFF IN' : 'WAITING FOR BETS'}</small><b>{v.betUntil ? `${left}s` : '🚀'}</b><span>{v.betUntil ? 'Last call for bets' : 'Place a bet to start the countdown'}</span></>
              ) : (
                <><small>{v.phase === 'bust' ? 'CRASHED AT' : v.out ? `YOU CASHED OUT AT ${v.out.toFixed(2)}×` : ' '}</small><b>{x.toFixed(2)}×</b>
                  <span>{v.phase === 'bust' ? (mine ? (mine.out ? `You got out at ${mine.out.toFixed(2)}× — won ${fmt(Math.floor(mine.bet * mine.out) - mine.bet)}` : `You rode it down — lost ${fmt(mine.bet)}`) : 'Next round in a moment') : riding ? `Your ${fmt(v.bet)} is worth ${fmt(Math.floor(v.bet * x))}` : v.out ? `Banked ${fmt(Math.floor(v.bet * v.out))}` : 'Watching this one'}</span></>
              )}
            </div>
          </div>
          <div className="cx-list" aria-label="Players this round">
            {v.list.length === 0 && <p className="muted">Nobody is on this rocket yet. Everyone in the room rides the same one.</p>}
            {v.list.map((p) => {
              const state = p.out ? 'out' : v.phase === 'bust' ? 'lost' : flying ? 'up' : 'in';
              return (
                <span key={p.id} className={`cx-p ${state} ${p.me ? 'me' : ''}`}>
                  <i className={`pdot ${p.me ? 'mine' : `pc${p.c}`}`}>{p.icon || (p.name[0] || '?').toUpperCase()}</i>
                  <b>{p.me ? 'You' : p.name}</b>
                  <em>{fmt(p.bet)}</em>
                  <u>{p.out ? `${p.out.toFixed(2)}× +${fmt(Math.floor(p.bet * p.out) - p.bet)}` : state === 'lost' ? '💥' : state === 'up' ? (p.auto ? `auto ${p.auto}×` : 'riding…') : p.auto ? `auto ${p.auto}×` : 'in'}</u>
                </span>
              );
            })}
          </div>
        </div>
      </div>
      <div className="actions">
        <div className="bet-row">
          <DragChips value={chip} onChange={setChip} chips={CHIPS} onDrop={() => { if (canBet) bet(); }} />
          <button className="btn ghost" disabled={!canBet || !v.bet} onClick={() => api.call({ op: 'unbet' })}>Clear</button>
          <span className="bet-amt">Your bet <b>{fmt(v.bet)}</b></span>
        </div>
        <div className="bet-row cx-auto">
          <span className="muted">Auto cash-out</span>
          <button className={`btn ghost ${!v.auto ? 'on' : ''}`} disabled={riding} onClick={() => setAuto(0)}>Off</button>
          {AUTOS.map((a) => <button key={a} className={`btn ghost ${v.auto === a ? 'on' : ''}`} disabled={riding} onClick={() => setAuto(a)}>{a}×</button>)}
          <input inputMode="decimal" placeholder="1.25" aria-label="Auto cash-out multiplier" value={autoTxt} disabled={riding} onChange={(e) => setAutoTxt(e.target.value.replace(/[^0-9.]/g, '').slice(0, 6))} onBlur={() => { const n = Number(autoTxt); if (n >= 1.01 && n !== v.auto) setAuto(Math.round(n * 100) / 100); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        </div>
        {riding
          ? <button className="btn gold deal cx-cash" onClick={() => api.call({ op: 'cashout' })}>CASH OUT {fmt(Math.floor(v.bet * x))}</button>
          : <button className="btn gold deal" disabled={!canBet || chip > w.chips} onClick={() => bet()}>{canBet ? (v.bet ? `Add ${fmt(chip)} · take-off in ${left}s` : `Bet ${fmt(chip)}`) : v.out ? `Banked at ${v.out.toFixed(2)}×` : v.phase === 'bust' ? 'Next round…' : 'In flight — bet next round'}</button>}
      </div>
    </>
  );
}
