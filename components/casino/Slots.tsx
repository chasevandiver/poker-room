'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { exactOdds, PAYTABLE, STRIP, type Sym } from '@/lib/casino/slots';
import { fmt } from '../Bits';
import type { WalletApi } from './shell';

const N = STRIP.length;
const REPS = 6;

function Symbol({ s }: { s: Sym }) {
  if (s === '7') return <span className="sym seven">7</span>;
  if (s === 'CH') return <span className="sym cherry">🍒</span>;
  if (s === '--') return <span className="sym blank" />;
  const n = Number(s[1]);
  return <span className="sym bars">{Array.from({ length: n }, (_, i) => <i key={i}>BAR</i>)}</span>;
}

export default function Slots({ api }: { api: WalletApi }) {
  const { w, setW, busy } = api;
  const [bet, setBet] = useState(25);
  const [pos, setPos] = useState([N, N + 6, N + 12]);
  const [anim, setAnim] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [res, setRes] = useState<{ won: number; label: string } | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const odds = useMemo(() => exactOdds(), []);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const chips = shown ?? w!.chips;

  const spin = async () => {
    if (spinning || bet > w!.chips) return;
    setSpinning(true); setRes(null); api.setErr('');
    setShown(w!.chips - bet);
    // fetch without touching the shared wallet state until the reels stop, so the result is not spoiled
    const ident = JSON.parse(localStorage.getItem('casino:wallet') || '{}');
    let j: any;
    try {
      const r = await fetch('/api/casino', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ game: 'slots', op: 'spin', amount: bet, ...ident }) });
      j = await r.json();
      if (!r.ok) throw new Error(j.error);
    } catch (e) { api.setErr((e as Error).message || 'Spin failed'); setSpinning(false); setShown(null); return; }
    const stops: number[] = j.last.stops;
    setAnim(true);
    setPos((p) => p.map((cur, r) => cur + N * (2 + r) + ((stops[r] - (cur % N) + N) % N)));
    timers.current.push(setTimeout(() => {
      setAnim(false);
      setPos((p) => p.map((x) => (x % N) + N));
      setRes({ won: j.last.won, label: j.last.label });
      setW(j); setShown(null); setSpinning(false);
    }, 2500));
  };

  return (
    <div className="slots">
      <div className={`cabinet ${res && res.won > 0 ? 'win' : ''}`}>
        <div className="marquee">LUCKY <b>7</b>s</div>
        <div className="reels">
          {[0, 1, 2].map((r) => (
            <div className="reel" key={r}>
              <div className="strip" style={{ transform: `translateY(calc(var(--cell) * ${-(pos[r] - 1)}))`, transition: anim ? `transform ${1.5 + r * 0.45}s cubic-bezier(.15,.6,.25,1)` : 'none' }}>
                {Array.from({ length: N * REPS }, (_, i) => <div className="cell" key={i}><Symbol s={STRIP[i % N]} /></div>)}
              </div>
            </div>
          ))}
          <div className="payline" />
        </div>
        <div className="slot-read">
          <div><span>Credits</span><b>{fmt(chips)}</b></div>
          <div><span>Bet</span><b>{fmt(bet)}</b></div>
          <div><span>Win</span><b className={res && res.won ? 'good' : ''}>{res ? fmt(res.won) : '—'}</b></div>
        </div>
        <div className="slot-msg">{spinning ? 'Good luck!' : res ? (res.won ? `${res.label} pays ${fmt(res.won)}!` : 'No win — spin again') : 'Pick a bet and spin'}</div>
        <div className="slot-ctl">
          {[5, 25, 100, 500].map((b) => <button key={b} className={`btn ghost ${b === bet ? 'on' : ''}`} disabled={spinning} onClick={() => setBet(b)}>{b}</button>)}
          <button className="btn spin" disabled={spinning || busy || bet > w!.chips} onClick={spin}>SPIN</button>
        </div>
      </div>
      <div className="panel paytable">
        <h4>Paytable (× bet, centre line)</h4>
        <table><tbody>{PAYTABLE.map((p) => <tr key={p.label}><td>{p.label}</td><td>{p.pays}×</td></tr>)}</tbody></table>
        <h4>The maths</h4>
        <p className="muted">Each reel has 22 physical stops mapped onto 64 weighted virtual stops, exactly like a casino stepper. Computed over all 262,144 combinations:</p>
        <table><tbody>
          <tr><td>Return to player</td><td>{(odds.rtp * 100).toFixed(2)}%</td></tr>
          <tr><td>Hit frequency</td><td>{(odds.hit * 100).toFixed(1)}%</td></tr>
          <tr><td>Jackpot odds</td><td>1 in {fmt(odds.jackpotOneIn)}</td></tr>
        </tbody></table>
      </div>
    </div>
  );
}
