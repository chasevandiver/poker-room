'use client';
import { useState } from 'react';
import { TCP_BONUS, TCP_MIN, TCP_PP } from '@/lib/casino/tcp';
import { sfx } from '@/lib/sound';
import { Card } from '../Card';
import { fmt } from '../Bits';
import { DragChips } from '../Fx';
import { CHIPS, Sign, Tok, type CasinoApi } from './shell';

type Out = { me: number[]; dealer: number[]; ante: number; pp: number; played: boolean; staked: number; back: number; outcome: string; mine: string; theirs: string; qualifies: boolean; ppWin: number; bonus: number };
export default function ThreeCard({ api, win }: { api: CasinoApi; win: (amount: number, label?: string, stake?: number) => void }) {
  const w = api.w!;
  const [chip, setChip] = useState(25);
  const [ante, setAnte] = useState(0);
  const [pp, setPp] = useState(0);
  const [out, setOut] = useState<Out | null>(null);
  const [busy, setBusy] = useState(false);
  const hand = w.tcp;
  const add = (k: string, c = chip) => {
    if (hand || busy) return;
    const room = Math.max(0, w.chips - ante * 2 - pp);
    if (k === 'ante') setAnte(ante + Math.min(c, Math.floor(room / 2)));
    else if (k === 'pp') setPp(pp + Math.min(c, room));
    else return;
    sfx('chip');
  };
  const deal = async () => { setBusy(true); setOut(null); if (await api.call({ op: 'deal', ante, pp })) sfx('card'); setBusy(false); };
  const finish = async (op: 'play' | 'fold') => {
    setBusy(true);
    const r = await api.call({ op });
    setBusy(false);
    if (!r?.last) return;
    setOut(r.last); sfx('card');
    if (r.last.back > r.last.staked) win(r.last.back - r.last.staked, r.last.mine, r.last.staked);
  };
  const mine = hand ? hand.me : out ? out.me : [-1, -1, -1];
  const theirs = !hand && out ? out.dealer : [-1, -1, -1];
  const a = hand ? hand.ante : out ? out.ante : ante, p = hand ? hand.pp : out ? out.pp : pp;
  return (
    <div className="fit cg-fit">
      <div className="cg">
        <div className="cg-felt tcp">
          <Sign name="THREE CARD POKER" sub="DEALER PLAYS WITH QUEEN HIGH OR BETTER" />
          <div className="bac-hand"><h5>Dealer {!hand && out && <b>{out.theirs}{out.qualifies ? '' : ' · does not qualify'}</b>}</h5>
            <div className="cg-cards">{theirs.map((c, i) => <Card key={`${i}-${c}`} c={c} w="var(--cw)" className={c >= 0 ? 'flip-in' : ''} />)}</div></div>
          <div className={`cg-msg ${out && !hand && out.back > out.staked ? 'good' : ''}`}>{hand ? 'Play (bet the ante again) or fold?' : out ? `${out.outcome} — ${out.back > out.staked ? `you win ${fmt(out.back - out.staked)}` : out.back === out.staked ? 'even' : `you lose ${fmt(out.staked - out.back)}`}${out.ppWin ? ` · Pair Plus paid ${fmt(out.ppWin - out.pp)}` : ''}${out.bonus ? ` · ante bonus ${fmt(out.bonus)}` : ''}` : 'Put chips on the ante (and Pair Plus if you like), then deal'}</div>
          <div className="bac-hand"><h5>You {!hand && out && <b>{out.mine}</b>}</h5>
            <div className="cg-cards">{mine.map((c, i) => <Card key={`${i}-${c}`} c={c} w="var(--cw)" className="deal-in" />)}</div></div>
          <div className="cg-spots">
            <button className="cg-spot" data-spot="pp" disabled={!!hand || busy} onClick={() => add('pp')}><b>Pair Plus</b><span>optional</span><Tok n={p} /></button>
            <button className="cg-spot" data-spot="ante" disabled={!!hand || busy} onClick={() => add('ante')}><b>Ante</b><span>min {TCP_MIN}</span><Tok n={a} /></button>
            <div className="cg-spot still"><b>Play</b><span>= ante</span><Tok n={!hand && out?.played ? out.ante : 0} /></div>
          </div>
        </div>
        <div className="panel paytable cg-side">
          <h4>Pair Plus (your hand only)</h4>
          <table><tbody>{TCP_PP.map(([l, x]) => <tr key={l} className={!hand && out?.ppWin && out.mine === l ? 'hit' : ''}><td>{l}</td><td>{x} to 1</td></tr>)}</tbody></table>
          <h4>Ante bonus (win or lose)</h4>
          <table><tbody>{TCP_BONUS.map(([l, x]) => <tr key={l} className={!hand && out?.bonus && out.mine === l ? 'hit' : ''}><td>{l}</td><td>{x} to 1</td></tr>)}</tbody></table>
          <p className="muted">Beat the dealer and both the ante and the play bet pay even money. If the dealer has less than queen high, the ante pays and the play bet comes back. Tip: play queen-six-four or better.</p>
        </div>
      </div>
      <div className="actions cg-actions">
        {hand ? (
          <div className="bet-row">
            <span className="bet-amt">Ante <b>{fmt(hand.ante)}</b></span>
            <button className="btn fold" disabled={busy} onClick={() => finish('fold')}>Fold</button>
            <button className="btn gold deal" disabled={busy || hand.ante > w.chips} onClick={() => finish('play')}>Play {fmt(hand.ante)}</button>
          </div>
        ) : (
          <div className="bet-row">
            <DragChips value={chip} min={1} chips={CHIPS} onChange={setChip} onDrop={(spot, c) => add(spot, c)} />
            <button className="btn ghost" disabled={!ante && !pp} onClick={() => { setAnte(0); setPp(0); }}>Clear</button>
            <span className="bet-amt">Ante <b>{fmt(ante)}</b>{pp ? <> · Pair Plus <b>{fmt(pp)}</b></> : null}</span>
            <button className="btn gold deal" disabled={busy || ante < TCP_MIN || ante * 2 + pp > w.chips} onClick={deal}>Deal</button>
          </div>
        )}
      </div>
    </div>
  );
}
