'use client';
import { useEffect, useRef, useState } from 'react';
import { POINTS, PROPS, tableTotal, type CrapsEvent } from '@/lib/casino/craps';
import { fmt } from '../Bits';
import { ChipPicker, Tok, type WalletApi } from './shell';

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
export function Die({ n, rolling, i = 0 }: { n: number; rolling?: boolean; i?: number }) {
  return <span className={`die ${rolling ? `rolling r${i}` : ''}`} aria-label={`Die showing ${n}`}>{Array.from({ length: 9 }, (_, k) => <i key={k} className={PIPS[n].includes(k) ? 'on' : ''} />)}</span>;
}
const WORDS: Record<number, string> = { 4: 'FOUR', 5: 'FIVE', 6: 'SIX', 8: 'EIGHT', 9: 'NINE', 10: 'TEN' };

export default function Craps({ api, variant }: { api: WalletApi; variant: 'craps' | 'bubble' }) {
  const { w, setW, call, peek } = api;
  const s = w![variant];
  const [chip, setChip] = useState(variant === 'bubble' ? 5 : 25);
  const [takeDown, setTakeDown] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [dice, setDice] = useState<[number, number]>(s.history.length ? s.history[s.history.length - 1] : [3, 4]);
  const [out, setOut] = useState<{ text: string; events: CrapsEvent[]; net: number } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const click = (spot: string) => {
    if (rolling) return;
    if (takeDown) call({ game: variant, op: 'remove', spot: spot.replace(/^come:/, 'comeOdds:') });
    else call({ game: variant, op: 'bet', spot: spot.replace(/^come:/, 'comeOdds:').replace(/^dc:/, 'dcOdds:'), amount: chip });
  };
  const roll = async () => {
    if (rolling) return;
    setRolling(true); setOut(null); setTakeDown(false);
    const shuffle = setInterval(() => setDice([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]), 90);
    const j = await peek({ game: variant, op: 'roll' });
    timers.current.push(setTimeout(() => {
      clearInterval(shuffle);
      setRolling(false);
      if (!j) return;
      const r = j.last;
      setDice([r.d1, r.d2]);
      setOut({ text: r.text, events: r.events, net: r.events.reduce((a: number, e: CrapsEvent) => a + e.delta, 0) });
      setW(j);
    }, variant === 'bubble' ? 1500 : 1100));
  };
  const Spot = ({ id, className = '', amt, children, title }: { id: string; className?: string; amt: number; children: React.ReactNode; title?: string }) => (
    <button className={`cspot ${className} ${out?.events.some((e) => e.spot === id && e.delta > 0) ? 'hit' : ''}`} onClick={() => click(id)} title={title}>{children}<Tok n={amt} /></button>
  );
  const onTable = tableTotal(s);

  return (
    <div className={`craps ${variant}`}>
      <div className="craps-top">
        {variant === 'bubble' ? (
          <div className="dome"><div className="dome-glass" /><div className={`dome-dice ${rolling ? 'pop' : ''}`}><Die n={dice[0]} rolling={rolling} /><Die n={dice[1]} rolling={rolling} i={1} /></div><div className="dome-base" /></div>
        ) : (
          <div className="dice-tray"><Die n={dice[0]} rolling={rolling} /><Die n={dice[1]} rolling={rolling} i={1} /></div>
        )}
        <div className="call">
          <div className={`puck ${s.point ? 'on' : 'off'}`}>{s.point ? 'ON' : 'OFF'}</div>
          <div>
            <b>{rolling ? 'Dice are out…' : out ? out.text : s.point ? `Point is ${s.point}` : 'Come-out roll'}</b>
            <span className={out && out.net > 0 ? 'good' : out && out.net < 0 ? 'bad' : 'muted'}>{out ? (out.net > 0 ? `You won ${fmt(out.net)}` : out.net < 0 ? `You lost ${fmt(-out.net)}` : 'No change') : s.point ? 'Shooter needs the point before a 7' : '7 or 11 wins the pass line · 2, 3, 12 loses'}</span>
          </div>
          <button className="btn gold roll" disabled={rolling || onTable === 0} onClick={roll}>{variant === 'bubble' ? 'POP THE DICE' : 'ROLL'}</button>
        </div>
        <div className="rollhist">{s.history.slice().reverse().slice(0, 14).map(([a, b], i) => <span key={i} className={a + b === 7 ? 'seven' : ''}>{a + b}</span>)}</div>
      </div>

      <div className="craps-scroll"><div className="craps-felt">
        <div className="nums">
          <div className="dc-bar"><Spot id="dontCome" amt={s.dontCome} title="Don't Come: 2 or 3 wins, 12 pushes, 7 or 11 loses, then wins if 7 comes before the number">DON&apos;T COME<small>BAR 12</small></Spot></div>
          {POINTS.map((n) => (
            <div key={n} className={`numbox ${s.point === n ? 'point' : ''}`}>
              {s.point === n && <span className="puck on mini">ON</span>}
              <Spot id={`dc:${n}`} className="lay" amt={(s.dcPts[n]?.flat || 0) + (s.dcPts[n]?.odds || 0)} title={`Don't come on ${n} — click to lay odds`}>{s.dcPts[n] ? 'lay odds' : ''}</Spot>
              <Spot id={`place:${n}`} className="place" amt={s.place[n] || 0} title={`Place ${n} — pays ${n === 4 || n === 10 ? '9 to 5' : n === 5 || n === 9 ? '7 to 5' : '7 to 6'}`}>{n === 6 || n === 9 ? WORDS[n] : n}</Spot>
              <Spot id={`come:${n}`} className="cpt" amt={(s.comePts[n]?.flat || 0) + (s.comePts[n]?.odds || 0)} title={`Come bet on ${n} — click to add odds`}>{s.comePts[n] ? 'come + odds' : ''}</Spot>
            </div>
          ))}
        </div>
        <Spot id="come" className="come" amt={s.come} title="Come: works like a pass line bet made after the point is set">COME</Spot>
        <Spot id="field" className="field" amt={s.field} title="Field: one roll. 3, 4, 9, 10, 11 pay even money; 2 pays double; 12 pays triple">
          <span><em>2</em> · 3 · 4 · 9 · 10 · 11 · <em>12</em></span><small>FIELD — 2 pays double, 12 pays triple</small>
        </Spot>
        <div className="line-row">
          <Spot id="dont" className="dont" amt={s.dont} title="Don't Pass: 2 or 3 wins, 12 pushes, 7 or 11 loses on the come-out; then wins if 7 comes before the point">DON&apos;T PASS BAR <em>12</em></Spot>
          <Spot id="dontOdds" className="odds" amt={s.dontOdds} title="Lay odds behind the don't pass (up to 6x)">LAY ODDS</Spot>
        </div>
        <div className="line-row">
          <Spot id="pass" className="pass" amt={s.pass} title="Pass Line: 7 or 11 wins, 2, 3 or 12 loses on the come-out; then wins if the point comes before a 7">PASS LINE</Spot>
          <Spot id="passOdds" className="odds" amt={s.passOdds} title="Odds behind the pass line: 3x on 4/10, 4x on 5/9, 5x on 6/8, paid at true odds">ODDS</Spot>
        </div>
        <div className="center-bets">
          <h5>HARDWAYS</h5>
          <div className="grid4">
            {[4, 6, 8, 10].map((n) => <Spot key={n} id={`hard:${n}`} amt={s.hard[n] || 0} title={`Hard ${n}: wins on ${n / 2}-${n / 2}, loses on 7 or an easy ${n}`}><span className="minidice"><Die n={n / 2} /><Die n={n / 2} /></span><small>{n === 4 || n === 10 ? '7 to 1' : '9 to 1'}</small></Spot>)}
          </div>
          <h5>ONE ROLL</h5>
          <div className="grid3">
            {Object.entries(PROPS).map(([k, p]) => <Spot key={k} id={k} amt={s.props[k] || 0} title={`${p.name}: one roll, pays ${p.pays} to 1`}>{p.name}<small>{p.pays} to 1</small></Spot>)}
          </div>
        </div>
      </div></div>

      <div className="actions">
        <div className="bet-row">
          <ChipPicker value={chip} onChange={setChip} chips={variant === 'bubble' ? [1, 5, 25, 100, 500] : undefined} />
          <button className={`btn ghost ${takeDown ? 'on' : ''}`} onClick={() => setTakeDown(!takeDown)}>{takeDown ? 'Tap a bet to take it down' : 'Take bets down'}</button>
          <span className="bet-amt">On the table <b>{fmt(onTable)}</b></span>
        </div>
        {out && out.events.length > 0 && <div className="cevents">{out.events.map((e, i) => <span key={i} className={e.delta > 0 ? 'good' : e.delta < 0 ? 'bad' : ''}>{e.text}{e.delta ? ` ${e.delta > 0 ? '+' : '−'}${fmt(Math.abs(e.delta))}` : ''}</span>)}</div>}
      </div>
    </div>
  );
}
