'use client';
import { useState } from 'react';
import { Card } from '../Card';
import { Dealer, fmt } from '../Bits';
import { BJ_MAX, BJ_MIN } from '@/lib/casino/blackjack';
import { ChipPicker, Tok, type WalletApi } from './shell';

export default function Blackjack({ api }: { api: WalletApi }) {
  const { w, call, busy } = api;
  const v = w!.bj;
  const [bet, setBet] = useState(v.lastBet || 25);
  const [chip, setChip] = useState(25);
  const betting = v.phase === 'bet' || v.phase === 'done';
  const go = (body: Record<string, unknown>) => call({ game: 'bj', ...body });
  const clamp = (n: number) => Math.max(BJ_MIN, Math.min(BJ_MAX, Math.min(n, Math.max(BJ_MIN, w!.chips))));
  return (
    <div className="bj">
      <div className="bj-felt">
        <div className="bj-dealer"><Dealer /></div>
        <div className="bj-arc">BLACKJACK PAYS 3 TO 2<small>Dealer must stand on all 17s · Insurance pays 2 to 1</small></div>
        <div className="bj-row dealer-row">
          <div className="bj-hand">
            <div className="bj-cards">{v.dealer.map((c, i) => <Card key={`${i}-${c}`} c={c} w="clamp(54px, 9vw, 86px)" className="flip-in" />)}</div>
            {v.dealer.length > 0 && <span className="bj-total">{v.dealerTotal}{v.phase !== 'done' ? ' showing' : ''}</span>}
          </div>
        </div>
        <div className="bj-row">
          {v.hands.map((h, i) => (
            <div key={i} className={`bj-hand ${i === v.active && v.phase === 'play' ? 'active' : ''} ${h.result ? 'res' : ''}`}>
              <div className="bj-cards">{h.cards.map((c, k) => <Card key={`${k}-${c}`} c={c} w="clamp(54px, 9vw, 86px)" className="flip-in" style={h.doubled && k === 2 ? { transform: 'rotate(90deg) translateX(18%)' } : undefined} />)}</div>
              <span className="bj-total">{h.soft && h.total < 21 && !h.done ? `${h.total - 10}/${h.total}` : h.total}</span>
              <span className="bj-bet"><Tok n={h.bet} /></span>
              {h.result && <span className={`bj-res ${h.paid > h.bet ? 'w' : h.paid === h.bet ? 'p' : 'l'}`}>{h.result}{h.paid > h.bet ? ` +${fmt(h.paid - h.bet)}` : ''}</span>}
            </div>
          ))}
          {v.hands.length === 0 && <div className="bj-empty">Place your bet and deal</div>}
        </div>
        {v.shuffled && v.phase !== 'bet' && <div className="bj-note">New shoe — 6 decks shuffled</div>}
        <div className="bj-shoe">Shoe: {v.shoeLeft || 312} cards</div>
      </div>

      <div className="actions">
        {v.phase === 'insurance' && (
          <div className="act-row">
            <button className="btn call" disabled={busy} onClick={() => go({ op: 'insurance', take: true })}>Insurance ({fmt(Math.floor(v.hands[0].bet / 2))})</button>
            <button className="btn fold" disabled={busy} onClick={() => go({ op: 'insurance', take: false })}>No insurance</button>
          </div>
        )}
        {v.phase === 'play' && (
          <div className="act-row">
            <button className="btn call" disabled={busy} onClick={() => go({ op: 'play', move: 'hit' })}>Hit</button>
            <button className="btn fold" disabled={busy} onClick={() => go({ op: 'play', move: 'stand' })}>Stand</button>
            {v.can.double && <button className="btn raise" disabled={busy} onClick={() => go({ op: 'play', move: 'double' })}>Double</button>}
            {v.can.split && <button className="btn raise" disabled={busy} onClick={() => go({ op: 'play', move: 'split' })}>Split</button>}
            {v.can.surrender && <button className="btn ghost" disabled={busy} onClick={() => go({ op: 'play', move: 'surrender' })}>Surrender</button>}
          </div>
        )}
        {betting && (
          <>
            {v.phase === 'done' && <div className={`waiting ${v.net > 0 ? 'good' : v.net < 0 ? 'bad' : ''}`}>{v.net > 0 ? `You won ${fmt(v.net)}` : v.net < 0 ? `You lost ${fmt(-v.net)}` : 'Push — bet returned'}{v.insPaid > 0 ? ' · insurance paid 2:1' : ''}</div>}
            <div className="bet-row">
              <ChipPicker value={chip} onChange={setChip} />
              <button className="btn ghost" onClick={() => setBet(clamp(bet + chip))}>+ {chip}</button>
              <button className="btn ghost" onClick={() => setBet(clamp(bet - chip))}>− {chip}</button>
              <button className="btn ghost" onClick={() => setBet(clamp(bet * 2))}>2×</button>
              <span className="bet-amt">Bet <b>{fmt(bet)}</b></span>
              <button className="btn gold" disabled={busy || bet > w!.chips} onClick={() => go({ op: 'deal', amount: bet })}>Deal</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
