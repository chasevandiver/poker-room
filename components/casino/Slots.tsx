'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CHESTS, exactOdds, FREE_MULT, FREE_SPINS, PAYTABLE, STRIP, type Sym } from '@/lib/casino/slots';
import { callout } from './Extras';
import { fmt } from '../Bits';
import { sfx } from '@/lib/sound';
import { DragChips } from '../Fx';
import { Sign, type CasinoApi } from './shell';

const N = STRIP.length;
const REPS = 6;

function Symbol({ s }: { s: Sym }) {
  if (s === '7') return <span className="sym seven">7</span>;
  if (s === 'CH') return <span className="sym cherry">🍒</span>;
  if (s === '--') return <span className="sym blank" />;
  const n = Number(s[1]);
  return <span className="sym bars">{Array.from({ length: n }, (_, i) => <i key={i}>BAR</i>)}</span>;
}

export default function Slots({ api, win }: { api: CasinoApi; win: (amount: number, label?: string, stake?: number) => void }) {
  const { w, busy } = api;
  const [chip, setChip] = useState(25);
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
  const fs = w!.fs, pick = w!.pick;
  const [chests, setChests] = useState<{ list: number[]; i: number; won: number } | null>(null);
  const [opening, setOpening] = useState(false);
  const [hello, setHello] = useState(''); // the bonus that just lit up
  const open = async (i: number) => {
    if (opening || chests) return;
    setOpening(true);
    const j = await api.send({ op: 'pick', i });
    setOpening(false);
    if (!j?.last?.chests) return;
    setChests({ list: j.last.chests, i, won: j.last.won });
    sfx('bigwin'); win(j.last.won, `Prize chest ×${j.last.chests[i]}`, j.last.bet);
  };

  const spin = async () => {
    const free = !!fs;
    if (spinning || pick || (!free && bet > w!.chips)) return;
    setSpinning(true); setRes(null); setHello(''); api.setErr('');
    setShown(w!.chips - (free ? 0 : bet));
    api.hold(2700); // keep the bankroll display where it is until the reels stop
    const j = await api.send({ op: 'spin', amount: bet });
    if (!j || !j.last) { setSpinning(false); setShown(null); api.hold(0); return; }
    const stops: number[] = j.last.stops;
    setAnim(true); sfx('spin');
    setPos((p) => p.map((cur, r) => cur + N * (2 + r) + ((stops[r] - (cur % N) + N) % N)));
    timers.current.push(setTimeout(() => {
      setAnim(false);
      setPos((p) => p.map((x) => (x % N) + N));
      setRes({ won: j.last.won, label: j.last.label });
      setShown(null); setSpinning(false);
      if (j.last.won > 0) win(j.last.won, j.last.free ? `${j.last.label} ×${FREE_MULT}` : j.last.label, j.last.bet);
      if (j.last.bonus === 'free') { setHello(`BONUS! ${FREE_SPINS} FREE SPINS — every win pays double`); callout('Bonus! Free spins!', 'good'); sfx('bigwin'); }
      if (j.last.bonus === 'pick') { setHello('BONUS! Pick a prize chest'); callout('Bonus! Pick a chest!', 'good'); sfx('bigwin'); }
      if (j.last.free && j.last.free.left === 0) setHello(`Free spins finished — they won you ${fmt(j.last.free.won)}`);
    }, 2500));
  };

  return (
    <div className="fit slots-fit">
    <div className="slots">
      <div className={`cabinet ${res && res.won > 0 ? 'win' : ''} ${spinning ? 'spinning' : ''} ${fs ? 'free' : ''}`}>
        <div className={`bonus-lamp ${fs || pick || hello ? 'lit' : ''}`}>{fs ? `FREE SPINS · ${fs.left} LEFT · WINS ×${FREE_MULT}` : 'BONUS'}</div>
        {(pick || chests) && !spinning && (
          <div className="chests" role="dialog" aria-label="Pick a prize chest">
            <b>{chests ? `×${chests.list[chests.i]} — you won ${fmt(chests.won)}!` : 'Pick a chest'}</b>
            <div>{CHESTS.map((_, i) => (
              <button key={i} className={chests ? (i === chests.i ? 'mine' : 'miss') : ''} disabled={opening || !!chests} onClick={() => open(i)}>
                <i>{chests ? '💰' : '🎁'}</i>{chests && <em>×{chests.list[i]}</em>}
              </button>
            ))}</div>
            {chests ? <button className="btn gold" onClick={() => setChests(null)}>Collect</button> : <span>One of them is yours: ×{CHESTS.join(', ×')} your bet of {fmt(pick?.bet || 0)}</span>}
          </div>
        )}
        <div className="bulbs">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 4) * 120}ms` }} />)}</div>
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
        <div className={`slot-msg ${hello && !spinning ? 'hello' : ''}`}>{hello && !spinning ? hello : spinning ? 'Good luck!' : res ? (res.won ? `${res.label} pays ${fmt(res.won)}!` : 'No win — spin again') : 'Pick a bet and spin'}</div>
        <div className="slot-ctl">
          <DragChips value={chip} min={5} chips={[5, 25, 100, 500, 1000]} onChange={(c) => { setChip(c); if (!spinning) setBet(c); }} onDrop={(spot, c) => { if (spot === 'slot' && !spinning) setBet(c); }} />
          <div className="coin-slot" data-spot="slot" title="Drop a chip here to set your bet">BET<b>{fmt(bet)}</b></div>
          <button className="btn ghost" disabled={spinning || bet < 10} onClick={() => setBet(Math.max(5, Math.floor(bet / 2)))}>½</button>
          <button className="btn ghost" disabled={spinning || bet * 2 > w!.chips} onClick={() => setBet(bet * 2)}>2×</button>
          <button className="btn ghost" disabled={spinning || w!.chips < 5} onClick={() => setBet(w!.chips)}>All in</button>
          <button className={`btn spin ${fs ? 'freebtn' : ''}`} disabled={spinning || busy || !!pick || !!chests || (!fs && bet > w!.chips)} onClick={spin}>{fs ? `FREE SPIN` : 'SPIN'}</button>
        </div>
      </div>
      <div className="panel paytable">
        <Sign name="LUCKY SEVENS" sub={`3-REEL STEPPER · ${(odds.rtp * 100).toFixed(1)}% RETURN`} />
        <h4>Paytable (× bet, centre line)</h4>
        <table><tbody>{PAYTABLE.map((p) => <tr key={p.label}><td>{p.label}</td><td>{p.pays}×</td></tr>)}</tbody></table>
        <h4>Bonus</h4>
        <p className="muted">Any spin can light the BONUS lamp (about 1 spin in {Math.round(1 / (3 / 320))}): either {FREE_SPINS} free spins with every win doubled, or a prize chest worth ×{CHESTS[0]} to ×{CHESTS[CHESTS.length - 1]} your bet.</p>
        <h4>The maths</h4>
        <p className="muted">Each reel has 22 physical stops mapped onto 64 weighted virtual stops, exactly like a casino stepper. Computed over all 262,144 combinations:</p>
        <table><tbody>
          <tr><td>Return to player</td><td>{(odds.rtp * 100).toFixed(2)}% <small>({(odds.base * 100).toFixed(1)}% reels + bonus)</small></td></tr>
          <tr><td>Hit frequency</td><td>{(odds.hit * 100).toFixed(1)}%</td></tr>
          <tr><td>Jackpot odds</td><td>1 in {fmt(odds.jackpotOneIn)}</td></tr>
        </tbody></table>
      </div>
    </div>
    </div>
  );
}
