'use client';
import { useEffect, useRef, useState } from 'react';
import { BAC_MIN, BAC_PAYS, type BacSide } from '@/lib/casino/baccarat';
import { sfx } from '@/lib/sound';
import { Card } from '../Card';
import { fmt } from '../Bits';
import { DragChips } from '../Fx';
import { CHIPS, Sign, Tok, type CasinoApi } from './shell';

type Out = { player: number[]; banker: number[]; pt: number; bt: number; winner: BacSide; staked: number; back: number };
const NAMES: Record<BacSide, string> = { player: 'Player', tie: 'Tie', banker: 'Banker' };
const STEP = 520;
export default function Baccarat({ api, win }: { api: CasinoApi; win: (amount: number, label?: string, stake?: number) => void }) {
  const w = api.w!;
  const [chip, setChip] = useState(25);
  const [bets, setBets] = useState<Record<BacSide, number>>({ player: 0, banker: 0, tie: 0 });
  const [out, setOut] = useState<Out | null>(null);
  const [n, setN] = useState(0);
  const [busy, setBusy] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const total = bets.player + bets.banker + bets.tie;
  const add = (k: string, c = chip) => { if (!busy && k in bets) { setBets((b) => ({ ...b, [k]: b[k as BacSide] + Math.max(0, Math.min(c, w.chips - total)) })); sfx('chip'); } };
  const deal = async () => {
    setBusy(true); setOut(null); setN(0);
    api.hold(STEP * 6 + 500); // the bankroll changes when the cards are out, not before
    const r = await api.send({ op: 'deal', bets });
    if (!r?.last) { setBusy(false); api.hold(0); return; }
    const L = r.last as Out, steps = L.player.length + L.banker.length;
    setOut(L);
    for (let i = 1; i <= steps; i++) timers.current.push(setTimeout(() => { setN(i); sfx('card'); }, i * STEP));
    timers.current.push(setTimeout(() => {
      setBusy(false); api.hold(0);
      if (L.back > L.staked) win(L.back - L.staked, `${NAMES[L.winner]} wins`, L.staked);
    }, steps * STEP + 400));
  };
  const done = !!out && !busy;
  // deal order: player, banker, player, banker, then any third cards
  const seen = (side: 'player' | 'banker', i: number) => !!out && n > (i < 2 ? i * 2 + (side === 'banker' ? 1 : 0) : side === 'player' ? 4 : out.player.length > 2 ? 5 : 4);
  const hand = (side: 'player' | 'banker') => {
    const cs = out ? out[side].filter((_, i) => seen(side, i)) : [];
    const t = cs.reduce((a, c) => { const r = c >> 2; return a + (r === 12 ? 1 : r >= 8 ? 0 : r + 2); }, 0) % 10;
    return (
      <div className={`bac-hand ${done && out!.winner === side ? 'won' : ''}`}>
        <h5>{NAMES[side]} {cs.length > 0 && <b>{t}</b>}</h5>
        <div className="cg-cards">{cs.length ? cs.map((c, i) => <Card key={`${i}-${c}`} c={c} w="var(--cw)" className="deal-in" />) : <><Card c={-1} w="var(--cw)" /><Card c={-1} w="var(--cw)" /></>}</div>
      </div>
    );
  };
  return (
    <div className="fit cg-fit">
      <div className="cg one">
        <div className="cg-felt bac">
          <Sign name="BACCARAT" sub="PUNTO BANCO · TIE PAYS 8 TO 1" />
          <div className="bac-hands">{hand('player')}{hand('banker')}</div>
          <div className={`cg-msg ${done && out!.back > out!.staked ? 'good' : ''}`}>{busy ? 'Cards are coming out…' : out ? `${NAMES[out.winner]}${out.winner === 'tie' ? '' : ' wins'} · ${out.pt} to ${out.bt} — ${out.back > out.staked ? `you win ${fmt(out.back - out.staked)}` : out.back === out.staked ? 'push' : `you lose ${fmt(out.staked - out.back)}`}` : 'Bet on the player, the banker or a tie'}</div>
          <div className="cg-spots">
            {(['player', 'tie', 'banker'] as BacSide[]).map((k) => (
              <button key={k} className={`cg-spot ${k} ${done && out!.winner === k ? 'hit' : ''}`} data-spot={k} disabled={busy} onClick={() => add(k)}>
                <b>{NAMES[k]}</b><span>pays {BAC_PAYS[k]}</span><Tok n={bets[k]} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="actions cg-actions">
        <div className="bet-row">
          <DragChips value={chip} min={1} chips={CHIPS} onChange={setChip} onDrop={(spot, c) => add(spot, c)} />
          <button className="btn ghost" disabled={busy || !total} onClick={() => setBets({ player: 0, banker: 0, tie: 0 })}>Clear</button>
          <span className="bet-amt">Bet <b>{fmt(total)}</b></span>
          <button className="btn gold deal" disabled={busy || total < BAC_MIN || total > w.chips} onClick={deal}>Deal</button>
        </div>
      </div>
    </div>
  );
}
