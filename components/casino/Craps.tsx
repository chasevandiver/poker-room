'use client';
import { sfx } from '@/lib/sound';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { FIRE_PAYS, POINTS, PROPS, SIDE_NEED, tableTotal } from '@/lib/casino/craps';
import { callout, crapsCall } from './Extras';
import type { CrapsView } from '@/lib/casino/tables';
import { fmt } from '../Bits';
import { Die3D, DragChips } from '../Fx';
import { SocialLayer } from './Social';
import { CHIPS, PlayerStrip, rideAlong, secs, Sign, Tok, Toks, useNow, type CasinoApi } from './shell';

const WORDS: Record<number, string> = { 4: '4', 5: '5', 6: 'SIX', 8: '8', 9: 'NINE', 10: '10' };
const PROP_DICE: Record<string, [number, number]> = { three: [1, 2], yo: [5, 6], two: [1, 1], twelve: [6, 6] };
const ROLL_MS = 1250;

type SpotInfo = { rolling: boolean; hits: Set<string>; by: Record<string, { c: number; n: number }[]>; click: (id: string) => void };
const SpotCtx = createContext<SpotInfo>({ rolling: false, hits: new Set(), by: {}, click: () => {} });
/** One betting area on the felt. Lives outside the table component so chips keep their place between refreshes. */
function Spot({ id, className = '', amt, children, title, noTok }: { id: string; className?: string; amt: number; children?: React.ReactNode; title?: string; noTok?: boolean }) {
  const x = useContext(SpotCtx);
  return (
    <button data-spot={id} className={`cspot ${className} ${!x.rolling && x.hits.has(id) ? 'hit' : ''}`} onClick={() => x.click(id)} title={title}>
      {children}{!noTok && <Tok n={amt} />}{!noTok && <Toks list={x.by[id]} />}
    </button>
  );
}

export default function Craps({ api, variant, win }: { api: CasinoApi; variant: 'craps' | 'bubble'; win: (amount: number, label?: string, stake?: number) => void }) {
  const v = api.table as CrapsView;
  const s = v.s;
  const now = useNow(api);
  const [chip, setChip] = useState(variant === 'bubble' ? 5 : 25);
  const [takeDown, setTakeDown] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [dice, setDice] = useState<[number, number]>(v.dice);
  const [rollN, setRollN] = useState(0);
  const fired = useRef(v.last?.rollNo ?? v.rollNo);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // when new dice arrive, tumble them first and only then show what they paid
  useEffect(() => {
    api.gate.current = (next, cur) => {
      const a = next.table as CrapsView | null, b = cur.table as CrapsView | null;
      if (!a || !b || a.kind !== b.kind || !('rollNo' in a) || a.rollNo === b.rollNo) return 0;
      setDice(a.dice); setRollN((n) => n + 1); setRolling(true); setTakeDown(false);
      timers.current.push(setTimeout(() => setRolling(false), ROLL_MS - 50));
      return ROLL_MS;
    };
    const t = timers.current;
    return () => { api.gate.current = null; t.forEach(clearTimeout); };
  }, [api.gate]);

  const heard = useRef(v.rollNo);
  useEffect(() => { if (heard.current !== v.rollNo) { heard.current = v.rollNo; sfx('dice'); const [say, tone] = crapsCall(v.dice, v.text); setTimeout(() => callout(say, tone), 150); } }, [v.rollNo]); // eslint-disable-line react-hooks/exhaustive-deps
  const ride = (p: { c: number; name: string }) => rideAlong(api, p);
  const out = v.last;
  useEffect(() => {
    if (!out || out.rollNo === fired.current) return;
    fired.current = out.rollNo;
    if (out.net > 0) win(out.net, v.text, out.events.reduce((a, e) => a + e.stake, 0));
  }, [out, v.text, win]);

  const click = (spot: string, c = chip) => {
    if (rolling) return;
    if (takeDown) api.call({ op: 'remove', spot: spot.replace(/^come:/, 'comeOdds:') });
    else api.call({ op: 'bet', spot: spot.replace(/^come:/, 'comeOdds:').replace(/^dc:/, 'dcOdds:'), amount: c });
  };
  const onTable = tableTotal(s);
  const ctx: SpotInfo = { rolling, hits: new Set((out?.events || []).filter((e) => e.delta > 0).map((e) => e.spot)), by: v.by, click: (id) => click(id) };
  // remember the simple bets so they can go straight back up after a seven-out
  const prev = useRef<[string, number][]>([]);
  const flat: [string, number][] = [['pass', s.pass], ['dont', s.dont], ['field', s.field], ...POINTS.map((n) => [`place:${n}`, s.place[n] || 0] as [string, number]), ...[4, 6, 8, 10].map((n) => [`hard:${n}`, s.hard[n] || 0] as [string, number]), ...Object.entries(s.props)];
  const live = flat.filter(([, a]) => a > 0);
  if (live.length) prev.current = live;
  const prevTotal = prev.current.reduce((a, [, n]) => a + n, 0);
  const [rebetting, setRebetting] = useState(false);
  const rebet = async () => {
    setRebetting(true);
    for (const [spot, amount] of prev.current) { if ((spot === 'pass' || spot === 'dont') && v.point) continue; await api.call({ op: 'bet', spot, amount }); }
    api.setErr(''); setRebetting(false);
  };
  const [fly, setFly] = useState(false);
  useEffect(() => { if (!rolling) return; setFly(true); const t = setTimeout(() => setFly(false), ROLL_MS + 1100); return () => clearTimeout(t); }, [rollN]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = v.deadline ? secs(v.deadline, now) : 0;
  const bettors = v.players.filter((p) => p.total > 0 && !p.away).length;
  const mineDice = !v.shooter || v.shooter.me;
  const rollLabel = variant === 'bubble'
    ? (v.ready ? `Ready — waiting ${left ? `${left}s` : ''}` : bettors > 1 ? 'READY TO POP' : 'POP THE DICE')
    : mineDice ? 'ROLL' : `${v.shooter!.name} shoots${left ? ` · ${left}s` : ''}`;
  const headline = rolling ? 'Dice are out…' : v.text && out ? v.text : v.point ? `Point is ${v.point}` : v.text || 'Come-out roll';
  const sub = rolling ? '' : out ? (out.net > 0 ? `You won ${fmt(out.net)}` : out.net < 0 ? `You lost ${fmt(-out.net)}` : 'No change')
    : v.point ? 'Shooter needs the point before a 7' : '7 or 11 wins the pass line · 2, 3, 12 loses';

  return (
    <>
      <div className="fit">
        <SpotCtx.Provider value={ctx}>
        <div className={`cr-stage ${variant}`}>
          <div className="cr-top">
            <Sign name={variant === 'bubble' ? 'BUBBLE CRAPS' : 'CRAPS'} sub="3-4-5× ODDS · FIELD PAYS 2× & 3×" />
            {variant === 'bubble' ? (
              <div className={`dome ${rolling ? 'pop' : ''}`}><div className="dome-dice"><Die3D n={dice[0]} roll={rollN} /><Die3D n={dice[1]} roll={rollN} i={1} /></div><div className="dome-glass" /><div className="dome-base" /></div>
            ) : (
              <div className={`dice-tray ${rolling ? 'pop' : ''}`}><Die3D n={dice[0]} roll={rollN} /><Die3D n={dice[1]} roll={rollN} i={1} /></div>
            )}
            <div className="call">
              <div className={`puck ${v.point ? 'on' : 'off'}`}>{v.point ? 'ON' : 'OFF'}</div>
              <div>
                <b>{headline}</b>
                <span className={!rolling && out && out.net > 0 ? 'good' : !rolling && out && out.net < 0 ? 'bad' : 'muted'}>{sub}</span>
                {variant === 'craps' && v.shooter && <span className="muted">{v.streak >= 3 && <i className="streak">🔥 {v.streak} rolls </i>}Shooter: {v.shooter.me ? 'you' : v.shooter.name}{v.deadline && mineDice ? ` · auto-roll in ${left}s` : ''}</span>}
              </div>
            </div>
            <div className="rollhist">{v.history.slice().reverse().slice(0, 10).map(([a, b], i) => <span key={`${v.rollNo}-${i}`} className={a + b === 7 ? 'seven' : ''}>{a + b}</span>)}</div>
            <button className="btn gold roll" disabled={rolling || onTable === 0 || (variant === 'craps' && !mineDice) || (variant === 'bubble' && v.ready)} onClick={() => api.call({ op: 'roll' })}>{rollLabel}</button>
          </div>
          <PlayerStrip players={v.players} shooter={variant === 'craps' ? v.shooter?.id : undefined} showNet={!rolling} onRide={ride} />

          <div className="cr-felt">
            <Spot id="pass" className="passL" amt={0} noTok title="Pass Line"><span className="vtext">PASS LINE</span></Spot>
            <Spot id="dont" className="dontL" amt={0} noTok title="Don't Pass Bar"><span className="vtext">DON&apos;T PASS <em>BAR 12</em></span></Spot>
            <div className="nums">
              <Spot id="dontCome" className="dcbox" amt={s.dontCome} title="Don't Come: 2 or 3 wins, 12 pushes, 7 or 11 loses, then wins if 7 comes before the number">DON&apos;T<br />COME<small>BAR 12</small></Spot>
              {POINTS.map((n) => (
                <div key={n} className={`numbox ${v.point === n ? 'point' : ''}`}>
                  {v.point === n && <span className="puck on mini">ON</span>}
                  <Spot id={`dc:${n}`} className="lay" amt={(s.dcPts[n]?.flat || 0) + (s.dcPts[n]?.odds || 0)} title={`Don't come on ${n} — click to lay odds`}>{s.dcPts[n] ? 'lay odds' : ''}</Spot>
                  <Spot id={`place:${n}`} className="place" amt={s.place[n] || 0} title={`Place ${n} — pays ${n === 4 || n === 10 ? '9 to 5' : n === 5 || n === 9 ? '7 to 5' : '7 to 6'}`}><span className="wd">{WORDS[n]}</span><span className="nm">{n}</span></Spot>
                  <Spot id={`come:${n}`} className="cpt" amt={(s.comePts[n]?.flat || 0) + (s.comePts[n]?.odds || 0)} title={`Come bet on ${n} — click to add odds`}>{s.comePts[n] ? 'come + odds' : ''}</Spot>
                </div>
              ))}
            </div>
            <Spot id="come" className="come" amt={s.come} title="Come: works like a pass line bet made after the point is set">COME</Spot>
            <Spot id="field" className="field" amt={s.field} title="Field: one roll. 3, 4, 9, 10, 11 pay even money; 2 pays double; 12 pays triple">
              <span><em>2</em> · 3 · 4 · 9 · 10 · 11 · <em>12</em></span><small>FIELD — 2 PAYS DOUBLE · 12 PAYS TRIPLE</small>
            </Spot>
            <div className="line-row dontrow">
              <Spot id="dont" className="dont" amt={s.dont} title="Don't Pass: 2 or 3 wins, 12 pushes, 7 or 11 loses on the come-out; then wins if 7 comes before the point">DON&apos;T PASS BAR <em>12</em></Spot>
              <Spot id="dontOdds" className="odds" amt={s.dontOdds} title="Lay odds behind the don't pass (up to 6x)">LAY ODDS</Spot>
            </div>
            <div className="line-row passrow">
              <Spot id="pass" className="pass" amt={s.pass} title="Pass Line: 7 or 11 wins, 2, 3 or 12 loses on the come-out; then wins if the point comes before a 7">PASS LINE</Spot>
              <Spot id="passOdds" className="odds" amt={s.passOdds} title="Odds behind the pass line: 3x on 4/10, 4x on 5/9, 5x on 6/8, paid at true odds">ODDS</Spot>
            </div>
            <div className="center-bets">
              <Spot id="any7" className="bar seven" amt={s.props.any7 || 0} title="Any Seven: one roll, pays 4 to 1">SEVEN<small>4 TO 1</small></Spot>
              <h5>HARDWAYS</h5>
              <div className="grid2">
                {[6, 10, 8, 4].map((n) => <Spot key={n} id={`hard:${n}`} amt={s.hard[n] || 0} title={`Hard ${n}: wins on ${n / 2}-${n / 2}, loses on 7 or an easy ${n}`}><span className="minidice"><Die3D n={n / 2} flat /><Die3D n={n / 2} flat /></span><small>{n === 4 || n === 10 ? '7 TO 1' : '9 TO 1'}</small></Spot>)}
              </div>
              <h5>ONE ROLL</h5>
              <div className="grid2">
                {Object.entries(PROP_DICE).map(([k, d]) => <Spot key={k} id={k} amt={s.props[k] || 0} title={`${PROPS[k].name}: one roll, pays ${PROPS[k].pays} to 1`}><span className="minidice"><Die3D n={d[0]} flat /><Die3D n={d[1]} flat /></span><small>{PROPS[k].pays} TO 1</small></Spot>)}
              </div>
              <Spot id="anyCraps" className="bar anycraps" amt={s.props.anyCraps || 0} title="Any Craps (2, 3 or 12): one roll, pays 7 to 1">ANY CRAPS<small>7 TO 1</small></Spot>
            </div>
          </div>
          <div className="cr-sides" aria-label="Long shots">
            <Spot id="fire" className="lshot ls-fire" amt={s.side?.fire?.a || 0} title="Fire bet: goes down before a come-out. Pays for the number of different points the shooter makes before a seven-out — 4 points 24 to 1, 5 points 249 to 1, all 6 points 999 to 1">
              <b>🔥 FIRE BET</b><span className="lpips">{POINTS.map((n) => <i key={n} className={s.side?.fire?.hit.includes(n) ? 'on' : ''}>{n}</i>)}</span><small>{Object.values(FIRE_PAYS).join(' · ')} TO 1</small>
            </Spot>
            {(['small', 'tall', 'all'] as const).map((kd) => (
              <Spot key={kd} id={kd} className={`lshot ls-${kd}`} amt={s.side?.[kd]?.a || 0} title={`${kd === 'small' ? 'All Small: roll 2, 3, 4, 5 and 6' : kd === 'tall' ? 'All Tall: roll 8, 9, 10, 11 and 12' : "Make 'Em All: roll every number except 7"} before a seven — pays ${kd === 'all' ? 175 : 34} to 1`}>
                <b>{kd === 'small' ? 'ALL SMALL' : kd === 'tall' ? 'ALL TALL' : 'MAKE ’EM ALL'}</b><span className="lpips">{SIDE_NEED[kd].map((n) => <i key={n} className={s.side?.[kd]?.hit.includes(n) ? 'on' : ''}>{n}</i>)}</span><small>{kd === 'all' ? 175 : 34} TO 1</small>
              </Spot>
            ))}
          </div>
        </div>
        </SpotCtx.Provider>
        <SocialLayer api={api} shift={Math.floor(v.rollNo / 25) + 2} />
      </div>
      <div className={`dice-fly ${fly ? 'on' : ''} ${fly && !rolling ? 'land' : ''} ${dice[0] + dice[1] === 7 ? 'seven' : ''}`} aria-hidden>
        <span><Die3D n={dice[0]} roll={rollN} /><Die3D n={dice[1]} roll={rollN} i={1} /></span>
        <b>{dice[0] + dice[1]}</b>
      </div>
      <div className="actions">
        <div className="bet-row">
          <DragChips value={chip} onChange={setChip} chips={variant === 'bubble' ? [1, 5, 25, 100, 500] : CHIPS} onDrop={(spot, c) => { if (!takeDown) click(spot, c); }} />
          <button className={`btn ghost ${takeDown ? 'on' : ''}`} onClick={() => setTakeDown(!takeDown)}>{takeDown ? 'Tap a bet to take it down' : 'Take bets down'}</button>
          {onTable === 0 && prevTotal > 0 && <button className="btn ghost" disabled={rolling || rebetting || prevTotal > api.w!.chips} onClick={rebet}>↻ Same bets {fmt(prevTotal)}</button>}
          {!rolling && out && out.events.length > 0 && <div className="cevents">{out.events.slice(0, 6).map((e, i) => <span key={i} className={e.delta > 0 ? 'good' : e.delta < 0 ? 'bad' : ''}>{e.text}{e.delta ? ` ${e.delta > 0 ? '+' : '−'}${fmt(Math.abs(e.delta))}` : ''}</span>)}</div>}
          <span className="bet-amt">On the table <b>{fmt(onTable)}</b></span>
          <button className="btn gold roll m-only" disabled={rolling || onTable === 0 || (variant === 'craps' && !mineDice) || (variant === 'bubble' && v.ready)} onClick={() => api.call({ op: 'roll' })}>{rollLabel}</button>
        </div>
      </div>
    </>
  );
}
