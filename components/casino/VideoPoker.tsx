'use client';
import { useState } from 'react';
import { VP_MIN, VP_PAYS } from '@/lib/casino/vpoker';
import { sfx } from '@/lib/sound';
import { Card } from '../Card';
import { fmt } from '../Bits';
import { DragChips } from '../Fx';
import { CHIPS, Sign, type CasinoApi } from './shell';

type Res = { cards: number[]; label: string; won: number; bet: number };
export default function VideoPoker({ api, win }: { api: CasinoApi; win: (amount: number, label?: string, stake?: number) => void }) {
  const w = api.w!;
  const [chip, setChip] = useState(25);
  const [bet, setBet] = useState(25);
  const [hold, setHold] = useState([false, false, false, false, false]);
  const [res, setRes] = useState<Res | null>(null);
  const [busy, setBusy] = useState(false);
  const hand = w.vp;
  const cards = hand ? hand.cards : res ? res.cards : [-1, -1, -1, -1, -1];
  const stake = hand ? hand.bet : res ? res.bet : bet;
  const deal = async () => {
    setBusy(true); setRes(null); setHold([false, false, false, false, false]);
    if (await api.call({ op: 'deal', amount: bet })) sfx('card');
    setBusy(false);
  };
  const draw = async () => {
    setBusy(true);
    const r = await api.call({ op: 'draw', hold });
    setBusy(false);
    if (!r?.last) return;
    setRes(r.last); sfx('card');
    if (r.last.won > r.last.bet) win(r.last.won - r.last.bet, r.last.label, r.last.bet);
  };
  return (
    <div className="fit cg-fit">
      <div className="cg">
        <div className="cg-felt vp">
          <Sign name="VIDEO POKER" sub="JACKS OR BETTER · 9/6 FULL PAY" />
          <div className="cg-cards big">
            {cards.map((c, i) => (
              <button key={`${i}-${c}-${hand ? 'h' : 'r'}`} className={`cg-hold ${hand && hold[i] ? 'on' : ''}`} disabled={!hand || busy} onClick={() => setHold((h) => h.map((x, k) => (k === i ? !x : x)))}>
                <Card c={c} w="var(--cw)" className="deal-in" />
                <span>{hand ? (hold[i] ? 'HELD' : 'tap to hold') : ' '}</span>
              </button>
            ))}
          </div>
          <div className={`cg-msg ${res && res.won > 0 ? 'good' : ''}`}>{hand ? 'Tap the cards you want to keep, then draw' : res ? (res.won ? `${res.label} — pays ${fmt(res.won)}` : 'No win — deal again') : 'Pick a bet and deal'}</div>
        </div>
        <div className="panel paytable cg-side">
          <h4>Pays (for a bet of {fmt(stake)})</h4>
          <table><tbody>{VP_PAYS.map(([l, p]) => <tr key={l} className={res && res.label === l ? 'hit' : ''}><td>{l}</td><td>{fmt(p * stake)}</td></tr>)}</tbody></table>
          <p className="muted">One deck, shuffled every hand. Played perfectly this machine returns 99.5%.</p>
        </div>
      </div>
      <div className="actions cg-actions">
        {hand ? (
          <div className="bet-row"><span className="bet-amt">Bet <b>{fmt(hand.bet)}</b></span><button className="btn gold deal" disabled={busy} onClick={draw}>Draw</button></div>
        ) : (
          <div className="bet-row">
            <DragChips value={chip} min={VP_MIN} chips={CHIPS} onChange={(c) => { setChip(c); setBet(Math.min(c, Math.max(VP_MIN, w.chips))); }} onDrop={() => {}} />
            <button className="btn ghost" disabled={bet < VP_MIN * 2} onClick={() => setBet(Math.max(VP_MIN, Math.floor(bet / 2)))}>½</button>
            <button className="btn ghost" disabled={bet * 2 > w.chips} onClick={() => setBet(bet * 2)}>2×</button>
            <span className="bet-amt">Bet <b>{fmt(bet)}</b></span>
            <button className="btn gold deal" disabled={busy || bet < VP_MIN || bet > w.chips} onClick={deal}>Deal</button>
          </div>
        )}
      </div>
    </div>
  );
}
