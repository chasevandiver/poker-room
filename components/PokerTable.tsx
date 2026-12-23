'use client';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { equityVsRandom, evaluate, handName } from '@/lib/cards';
import type { TableView } from '@/lib/types';
import { Card } from './Card';
import { Chips, Dealer, clock, fmt } from './Bits';

// Seat anchor points in % of the stage, clockwise starting with the viewer.
const POS: [number, number][] = [[24, 90], [9, 66], [9, 27], [30, 10], [70, 10], [91, 27], [91, 66], [76, 90]];
const HERO_CARDS: [number, number] = [50, 82];
const CENTER: [number, number] = [50, 45];
const DEALER: [number, number] = [50, 15];
const toward = (p: [number, number], k: number): [number, number] => [p[0] + (CENTER[0] - p[0]) * k, p[1] + (CENTER[1] - p[1]) * k];
const at = (p: [number, number]): CSSProperties => ({ left: `${p[0]}%`, top: `${p[1]}%` });

export function PokerTable({ v, now, onAct, busy, onWin }: { v: TableView; now: number; onAct: (type: string, amount?: number) => void; busy: boolean; onWin?: (amount: number, label?: string) => void }) {
  const n = v.seats.length;
  const hero = v.hero;
  const posOf = (i: number) => POS[Math.round((((i - Math.max(hero, 0) + n) % n) * 8) / n) % 8];
  const me = hero >= 0 ? v.seats[hero] : null;
  const myTurn = hero >= 0 && v.toAct === hero && v.status === 'active';
  const streetBets = v.seats.reduce((a, s) => a + s.bet, 0);
  const centerPot = v.pot - streetBets;
  const winners = v.result ? Object.keys(v.result.wins).map(Number) : [];
  // lights when the viewer takes down a pot
  const myWin = hero >= 0 && v.result ? v.result.wins[hero] || 0 : 0;
  useEffect(() => { if (myWin > 0 && onWin) onWin(myWin, v.result?.showdown ? v.result.hands[hero] || 'Pot won' : 'Pot won'); /* once per hand */ }, [myWin > 0, v.handNo]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- live odds for the viewer's own hand (Monte Carlo vs. random hands) ----
  const myHole = me && me.hole.length === 2 && me.hole[0] >= 0 ? me.hole : null;
  const opp = v.seats.filter((s, i) => i !== hero && !s.folded).length;
  const holeKey = myHole ? myHole.join(',') : '';
  const boardKey = v.board.join(',');
  const odds = useMemo(() => {
    if (!myHole || opp < 1) return null;
    return {
      win: equityVsRandom(myHole, v.board, opp, 1500),
      made: v.board.length >= 3 ? handName(evaluate([...myHole, ...v.board])) : myHole[0] >> 2 === myHole[1] >> 2 ? 'Pocket pair' : (myHole[0] & 3) === (myHole[1] & 3) ? 'Suited' : 'Offsuit',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holeKey, boardKey, opp]);

  // ---- betting controls ----
  const toCall = me ? Math.max(0, v.curBet - me.bet) : 0;
  const maxTo = me ? me.bet + me.chips : 0;
  const minTo = Math.min(maxTo, v.curBet === 0 ? v.bb : v.curBet + v.minRaise);
  const othersCanAct = v.seats.some((s, i) => i !== hero && !s.folded && !s.allIn);
  const canRaise = myTurn && maxTo > v.curBet && othersCanAct;
  const [raiseTo, setRaiseTo] = useState(0);
  useEffect(() => { if (myTurn) setRaiseTo(minTo); /* reset each turn */ }, [myTurn, v.handNo, v.street, minTo]);
  const clampTo = (x: number) => Math.max(minTo, Math.min(maxTo, Math.round(x / v.sb) * v.sb || minTo));
  const potRaise = (f: number) => clampTo(v.curBet + (v.pot + toCall) * f);
  const amt = Math.max(minTo, Math.min(maxTo, raiseTo || minTo));
  const presets: [string, number][] = [['Min', minTo], ['⅓ Pot', potRaise(1 / 3)], ['½ Pot', potRaise(0.5)], ['¾ Pot', potRaise(0.75)], ['Pot', potRaise(1)], ['2× Pot', potRaise(2)], ['All-in', maxTo]];
  const potOdds = toCall > 0 ? toCall / (v.pot + Math.min(toCall, me?.chips ?? 0)) : 0;

  const turnLeft = v.toAct >= 0 ? Math.max(0, Math.min(1, (v.deadline - now) / Math.max(1, v.deadline - v.turnStart))) : 0;
  const actor = v.toAct >= 0 ? v.seats[v.toAct] : null;
  const order = (i: number) => (i - v.button - 1 + n) % n;

  return (
    <div className="table-area">
      <div className="fit"><div className={`stage ${v.final ? 'final' : ''}`}>
        <div className="rail"><div className="felt"><div className="felt-line" />
          <div className="felt-logo"><b>TEXAS HOLD&apos;EM</b><span>{v.final ? '★ FINAL TABLE ★' : `NO LIMIT · TABLE ${v.idx}`}</span></div>
        </div></div>
        <div className="dealer-spot" style={at([50, 6.5])}><Dealer /></div>
        <div className="shoe" style={at([58.5, 17])}><Card c={-1} w="calc(var(--u) * 2.6)" /></div>

        {/* community cards */}
        <div className="board" style={at([50, 41])}>
          {[0, 1, 2, 3, 4].map((k) => v.board[k] !== undefined
            ? <Card key={`${v.handNo}-${k}`} c={v.board[k]} w="calc(var(--u) * 7.4)" className="flip-in" style={{ animationDelay: `${k < 3 ? k * 140 : 0}ms` }} />
            : <div key={`slot${k}`} className="slot" />)}
        </div>

        {/* pot */}
        {v.status === 'active' && (centerPot > 0 || v.result) && (
          <div className={`pot ${v.result ? 'to-winner' : ''}`} style={at(v.result && winners.length ? toward(posOf(winners[0]), 0.3) : [50, 61.5])}>
            <Chips amount={v.result ? v.pot : centerPot} max={4} />
            {!v.result && <span className="pot-amt">Pot {fmt(v.pot)}</span>}
          </div>
        )}
        {v.status === 'active' && !v.result && centerPot === 0 && v.pot > 0 && <div className="pot" style={at([50, 61.5])}><span className="pot-amt">Pot {fmt(v.pot)}</span></div>}

        {/* seats */}
        {v.seats.map((s, i) => {
          const p = posOf(i);
          const isHero = i === hero;
          const cp: [number, number] = isHero ? HERO_CARDS : toward(p, 0.27);
          const bp = toward(p, isHero ? 0.52 : 0.5);
          const dp = toward([p[0] + (p[0] < 50 ? 5.5 : -5.5), p[1]], 0.36);
          const won = v.result?.wins[i];
          const acting = v.toAct === i;
          const faceUp = s.hole.length === 2 && s.hole[0] >= 0;
          const w = isHero ? 'calc(var(--u) * 8.8)' : faceUp ? 'calc(var(--u) * 5.4)' : 'calc(var(--u) * 3.9)';
          return (
            <div key={s.pid} className="seat">
              {s.hole.length === 2 && (
                <div className={`hole ${isHero ? 'mine' : ''} ${faceUp ? 'up' : ''} ${won ? 'won' : ''}`} style={at(cp)}>
                  {s.hole.map((c, k) => (
                    <Card key={`${v.handNo}-${k}-${c >= 0 ? 'u' : 'd'}`} c={c} w={w}
                      className={c >= 0 && !isHero ? 'flip-in' : 'deal'}
                      style={{
                        ['--dx' as string]: `${DEALER[0] - cp[0]}cqw`, ['--dy' as string]: `${DEALER[1] - cp[1]}cqh`,
                        animationDelay: c >= 0 && !isHero ? '0ms' : `${(order(i) + k * n) * 70}ms`,
                      }} />
                  ))}
                  {v.equities && v.equities[i] !== undefined && <span className="eq">{Math.round(v.equities[i] * 100)}%</span>}
                  {v.result?.showdown && v.result.hands[i] && <span className={`made ${won ? 'w' : ''}`}>{v.result.hands[i]}</span>}
                </div>
              )}
              {s.bet > 0 && <div className="bet" style={at(bp)}><Chips amount={s.bet} /><b>{fmt(s.bet)}</b></div>}
              {v.button === i && v.status === 'active' && <div className="dbtn" style={at(dp)}>D</div>}
              <div className={`pod ${acting ? 'acting' : ''} ${s.folded && !s.out ? 'folded' : ''} ${s.out ? 'out' : ''} ${won ? 'winner' : ''} ${isHero ? 'me' : ''}`} style={at(p)}>
                <div className="avatar" style={{ background: `hsl(${hue(s.pid)} 55% 42%)` }}>{s.bot ? '🤖' : initials(s.name)}</div>
                <div className="plate">
                  <div className="nm">{s.name}{isHero ? ' (you)' : ''}</div>
                  <div className="ch">{s.out ? 'Out' : s.allIn && v.status === 'active' ? 'ALL-IN' : fmt(s.chips)}</div>
                  {acting && <div className="timer"><i style={{ width: `${turnLeft * 100}%` }} className={turnLeft < 0.3 ? 'low' : ''} /></div>}
                </div>
                {won ? <div className="tag win">+{fmt(won)}</div> : s.last && !s.out && v.status === 'active' ? <div className={`tag ${s.last === 'Fold' ? 'fold' : ''}`}>{s.last}</div> : s.away && !s.out ? <div className="tag fold">Away</div> : null}
              </div>
            </div>
          );
        })}

        {v.status === 'pending' && (
          <div className="overlay"><div className="ov-card">
            <h3>{v.final ? 'Final table' : `Round ${v.round} · Table ${v.idx}`}</h3>
            <p>Shuffle up and deal in</p><div className="big">{Math.max(0, Math.ceil((v.startAt - now) / 1000))}</div>
          </div></div>
        )}
        {v.status === 'done' && v.ranking && (
          <div className="overlay"><div className="ov-card">
            <h3>{v.final ? 'Final table results' : `Table ${v.idx} complete`}</h3>
            <ol className="rank">
              {v.ranking.map((r) => (
                <li key={r.pid} className={r.place <= 3 && r.chips > 0 ? 'adv' : ''}>
                  <span>{r.place}. {r.name}</span><span>{fmt(r.chips)}</span>
                </li>
              ))}
            </ol>
            {!v.final && <p className="muted">Top 3 chip counts advance. Waiting for the other tables…</p>}
          </div></div>
        )}
      </div></div>

      {/* action bar */}
      <div className="actions">
        {myTurn && me ? (
          <>
            <div className="act-row">
              <button className="btn fold" disabled={busy} onClick={() => onAct('fold')}>Fold</button>
              {toCall === 0
                ? <button className="btn call" disabled={busy} onClick={() => onAct('check')}>Check</button>
                : <button className="btn call" disabled={busy} onClick={() => onAct('call')}>{toCall >= me.chips ? `Call all-in ${fmt(me.chips)}` : `Call ${fmt(toCall)}`}</button>}
              {canRaise && <button className="btn raise" disabled={busy} onClick={() => onAct('raise', amt)}>{amt >= maxTo ? `All-in ${fmt(maxTo)}` : `${v.curBet === 0 ? 'Bet' : 'Raise to'} ${fmt(amt)}`}</button>}
            </div>
            {canRaise && maxTo > minTo && (
              <div className="raise-row">
                <div className="raise-presets">
                  {presets.map(([label, to]) => (
                    <button key={label} className={amt === to ? 'on' : ''} onClick={() => setRaiseTo(to)}>{label}</button>
                  ))}
                </div>
                <div className="raise-custom">
                  <button onClick={() => setRaiseTo(clampTo(amt - v.bb))} disabled={amt <= minTo} aria-label="Decrease amount">−</button>
                  <input
                    type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" aria-label="Custom amount"
                    placeholder={`${fmt(minTo)} to ${fmt(maxTo)}`}
                    value={raiseTo ? fmt(raiseTo) : ''}
                    onChange={(e) => setRaiseTo(Math.min(maxTo, Number(e.target.value.replace(/\D/g, '').slice(0, 12)) || 0))}
                    onFocus={(e) => e.target.select()}
                    onBlur={() => setRaiseTo(amt)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !busy) onAct('raise', amt); }}
                  />
                  <button onClick={() => setRaiseTo(clampTo(amt + v.bb))} disabled={amt >= maxTo} aria-label="Increase amount">+</button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="waiting">
            {v.status === 'done' ? 'This table has finished.'
              : v.status === 'pending' ? 'Take your seat — cards are in the air shortly.'
              : v.result ? (v.result.showdown ? 'Showdown' : 'Hand over')
              : v.phase === 'runout' ? 'All-in — running out the board'
              : actor ? `Waiting for ${actor.name}…` : 'Dealing…'}
            {hero < 0 && v.status !== 'done' && <span className="muted"> · spectating</span>}
            {me?.out && <span className="muted"> · you are out of chips</span>}
          </div>
        )}
        {odds && v.status === 'active' && (
          <div className="odds">
            <div><span>Win odds</span><b>{Math.round(odds.win * 100)}%</b></div>
            <div><span>Your hand</span><b>{odds.made}</b></div>
            {toCall > 0 && myTurn && <div><span>Pot odds</span><b className={odds.win >= potOdds ? 'good' : 'bad'}>{Math.round(potOdds * 100)}% needed</b></div>}
          </div>
        )}
      </div>
    </div>
  );
}

export function TableHud({ v, now }: { v: TableView; now: number }) {
  const lvlEnd = v.startAt + (v.level + 1) * v.levelMs;
  return (
    <div className="hud">
      <div><span>Table clock</span><b className={v.endAt - now < 60000 && v.status === 'active' ? 'hot' : ''}>{v.status === 'done' ? 'Done' : clock(v.endAt - Math.max(now, v.startAt))}</b></div>
      <div><span>Blinds</span><b>{fmt(v.sb)}/{fmt(v.bb)}</b></div>
      <div><span>Next level</span><b>{v.nextBlinds && v.status !== 'done' ? `${fmt(v.nextBlinds[0])}/${fmt(v.nextBlinds[1])} in ${clock(lvlEnd - Math.max(now, v.startAt))}` : '—'}</b></div>
      <div><span>Hand</span><b>#{v.handNo}</b></div>
    </div>
  );
}

export function Standings({ v }: { v: TableView }) {
  const rows = v.seats.map((s, i) => ({ s, i })).sort((a, b) => Number(a.s.out) - Number(b.s.out) || b.s.chips - a.s.chips);
  const cut = v.final ? 3 : 3;
  return (
    <div className="panel">
      <h4>{v.final ? 'Final table standings' : 'Standings · top 3 advance'}</h4>
      <ol className="stand">
        {rows.map(({ s, i }, k) => (
          <li key={s.pid} className={`${k < cut && !s.out ? 'adv' : ''} ${s.out ? 'gone' : ''} ${i === v.hero ? 'you' : ''} ${k === cut - 1 ? 'cutline' : ''}`}>
            <span className="pl">{v.final && k < 3 && !s.out ? ['🥇', '🥈', '🥉'][k] : k + 1}</span>
            <span className="nm">{s.name}</span>
            <span className="ch">{s.out ? 'out' : fmt(s.chips)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function HandLog({ v }: { v: TableView }) {
  return (
    <div className="panel log">
      <h4>Hand history</h4>
      <div className="log-body">{v.log.slice().reverse().map((l, i) => <div key={v.log.length - i} className={l.startsWith('—') ? 'hd' : ''}>{l}</div>)}</div>
    </div>
  );
}

function initials(name: string) {
  return name.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
}
function hue(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
}
