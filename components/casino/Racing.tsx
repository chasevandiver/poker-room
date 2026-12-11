'use client';
import { useEffect, useRef, useState } from 'react';
import { betName, betOdds, COATS, exactaOdds, oddsText, progress, type Horse } from '@/lib/casino/race';
import type { RaceView } from '@/lib/casino/tables';
import { sfx } from '@/lib/sound';
import { fmt } from '../Bits';
import { DragChips } from '../Fx';
import { CHIPS, PlayerStrip, rideAlong, secs, short, Sign, Toks, type CasinoApi } from './shell';

const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
const styleName = (s: number) => (s > 0.3 ? 'Front-runner' : s < -0.25 ? 'Closer' : 'Stalker');

/** A horse and jockey, drawn from the side. Coat, mane, markings and silks all come from the horse. */
export function HorseSvg({ h, run = false }: { h: Horse; run?: boolean }) {
  const c = COATS[h.coat] || COATS.bay;
  const leg = (cls: string, x: number, far: boolean) => (
    <g className={`leg ${cls}`} style={{ transformOrigin: `${x + 2.5}px 44px` }}>
      <rect x={x} y={42} width={5} height={27} rx={2.2} fill={c.body} filter={far ? 'brightness(.62)' : undefined} />
      <rect x={x - 0.4} y={66} width={5.8} height={4.6} rx={1.4} fill="#1a1512" />
    </g>
  );
  return (
    <svg viewBox="0 0 122 78" className={`hs ${run ? 'run' : ''}`} aria-hidden>
      <g className="hs-bob">
        <path className="tail" d="M31 35 C19 31 11 42 6 56 C15 51 23 48 33 43 Z" fill={c.mane} />
        {leg('l1', 37, true)}{leg('l2', 79, true)}
        <ellipse cx="60" cy="40" rx="30" ry="13.5" fill={c.body} />
        <path d="M76 31 L95 11 L107 16 L93 43 Z" fill={c.body} />
        <path d="M95 11 L113 20 L115.5 27 L109 30 L100 23 Z" fill={c.body} />
        <path d="M97 11.5 l.6 -6.5 l4.6 5.6 z" fill={c.body} />
        <circle cx="105.5" cy="18.6" r="1.25" fill="#0d0a08" />
        <path d="M78 30 L94.5 11 L98 13.5 L86 33 Z" fill={c.mane} />
        {c.mark === 'blaze' && <path d="M103.5 14.5 L112.5 22 L111 24 L101.5 16.5 Z" fill="#fbf7ee" />}
        {c.mark === 'spots' && [[40, 36], [46, 43], [36, 44], [52, 34], [44, 30], [58, 45], [33, 38], [64, 33]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 3 ? 1.7 : 2.4} fill="#3b2a20" />)}
        {c.mark === 'patches' && <><ellipse cx="44" cy="37" rx="11" ry="8" fill="#f4efe6" /><ellipse cx="74" cy="44" rx="8" ry="6" fill="#f4efe6" /><ellipse cx="90" cy="28" rx="5" ry="7" fill="#f4efe6" transform="rotate(35 90 28)" /></>}
        {c.mark === 'dapple' && [[42, 38], [50, 33], [50, 44], [68, 45], [36, 43], [74, 36], [60, 47]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3.1" fill="#fff" opacity=".28" />)}
        {leg('l3', 43, false)}{leg('l4', 73, false)}
        <rect x="51" y="27" width="19" height="13" rx="2.2" fill="#fbf7ee" stroke={h.silk} strokeWidth="1.6" />
        <text x="60.5" y="37.4" textAnchor="middle" fontSize="10" fontWeight="800" fill="#16120f">{h.no}</text>
        <path d="M55 27 Q60 9 77 15 L73 24 Q65 20 64 28 Z" fill={h.silk} stroke="rgba(0,0,0,.35)" strokeWidth=".6" />
        <circle cx="79" cy="12.6" r="4.6" fill="#f1c9a5" />
        <path d="M74.2 12 a4.9 4.9 0 0 1 9.7 -.4 l3.4 1.5 h-13 z" fill={h.silk} stroke="rgba(0,0,0,.35)" strokeWidth=".5" />
      </g>
    </svg>
  );
}

/** Horse racing: a new field on a new track every race; the whole room bets and watches the same race. */
export default function Racing({ api, win }: { api: CasinoApi; win: (amount: number, label?: string, stake?: number) => void }) {
  const v = api.table as RaceView;
  const w = api.w!;
  const [chip, setChip] = useState(25);
  const [, frame] = useState(0);
  const [ex, setEx] = useState<{ a: number; b: number }>({ a: 0, b: 0 });
  const running = v.phase === 'run';

  useEffect(() => {
    if (!running) { const t = setInterval(() => frame((n) => n + 1), 250); return () => clearInterval(t); }
    let raf = 0;
    const loop = () => { frame((n) => n + 1); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    document.querySelector('.fit')?.scrollTo({ top: 0, behavior: 'smooth' });
    sfx('spin');
    const hooves = setInterval(() => sfx('card'), 260);
    return () => { cancelAnimationFrame(raf); clearInterval(hooves); };
  }, [running]);
  useEffect(() => { setEx({ a: 0, b: 0 }); }, [v.round]);
  useEffect(() => { if (v.phase === 'done') setTimeout(() => document.querySelector('.hr-result')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 900); }, [v.phase]);

  const paid = useRef(v.last?.round ?? 0);
  useEffect(() => {
    const l = v.last;
    if (!l || l.round === paid.current) return;
    paid.current = l.round;
    if (l.back > l.staked) win(l.back - l.staked, 'At the races', l.staked);
  }, [v.last, win]);

  const now = api.now();
  const t = running ? Math.max(0, now - v.startAt) : v.phase === 'done' ? 1e9 : 0;
  const pos = v.horses.map((h, i) => (v.times.length ? progress(h, v.times[i], t) : 0));
  const rank = v.horses.map((_, i) => i).sort((a, b) => pos[b] - pos[a] || (v.times[a] || 0) - (v.times[b] || 0));
  const lead = rank[0], second = rank[1];
  const finished = v.times.length > 0 && t >= Math.min(...v.times);
  const winner = v.order.length ? v.horses[v.order[0]] : null;
  const photo = v.order.length > 1 && v.times[v.order[1]] - v.times[v.order[0]] < 80;
  const gap = (pos[lead] - pos[second]) * 40;
  const call = v.phase === 'bet' ? (v.deadline ? `Post time in ${secs(v.deadline, now)}s — get your bets down` : 'The horses are in the paddock. Place a bet to call them to the post.')
    : finished && winner ? `${photo ? 'Photo finish! ' : ''}#${winner.no} ${winner.name} wins it!`
    : t < 1800 ? 'And they’re off!'
    : pos[lead] > 0.74 ? `Down the stretch they come! ${v.horses[lead].name} ${gap < 0.4 ? 'and ' + v.horses[second].name + ' neck and neck' : 'in front'}!`
    : `${v.horses[lead].name} leads${gap < 0.5 ? ` by a nose from ${v.horses[second].name}` : gap < 1.5 ? ' by a length' : ` by ${Math.round(gap)} lengths`}`;

  const mineTotal = Object.values(v.bets).reduce((a, b) => a + b, 0);
  const betting = v.phase === 'bet';
  const ride = (p: { c: number; name: string }) => rideAlong(api, p);
  const bet = (spot: string) => { if (!betting) return; api.call({ op: 'bet', spot, amount: chip }).then((r) => { if (r) sfx('chip'); }); };
  const bettors = v.players.filter((p) => p.total > 0 && !p.away).length;
  const left = v.deadline ? secs(v.deadline, now) : 0;
  const last = v.phase === 'done' && v.last?.round === v.round ? v.last : null;
  const pickEx = (no: number) => setEx((e) => (!e.a ? { a: no, b: 0 } : e.a === no ? { a: 0, b: 0 } : { a: e.a, b: no }));
  const exId = ex.a && ex.b ? `x:${ex.a}-${ex.b}` : '';

  return (
    <>
      <div className="fit">
        <div className={`hr-stage ph-${v.phase}`}>
          <div className="hr-head">
            <Sign name="THE RACES" sub={`RACE ${v.round} · ${v.track.name.toUpperCase()}`} />
            <div className="hr-info"><span className="m-only">Race {v.round} · {v.track.name}</span><b className={v.track.surface}>{v.track.surface === 'turf' ? '🌱 Turf' : '🟤 Dirt'}</b><span>{v.track.going}</span><span>{v.track.furlongs} furlongs</span><span>{v.horses.length} runners</span></div>
            {v.history.length > 0 && <div className="hr-hist" aria-label="Recent winners">{v.history.slice().reverse().slice(0, 6).map((x, i) => <span key={`${v.round}-${i}`} style={{ borderColor: x.silk }} title={`${x.name} at ${oddsText(x.win)}`}><i style={{ background: x.silk }}>{x.no}</i>{oddsText(x.win)}</span>)}</div>}
          </div>
          <PlayerStrip players={v.players} showNet={!running} onRide={betting ? ride : undefined} />
          <div className={`hr-track ${v.track.surface} ${['Muddy', 'Sloppy', 'Soft', 'Yielding'].includes(v.track.going) ? 'wet' : ''} ${running && !finished ? 'moving' : ''}`}>
            <div className="hr-call" role="status">{call}</div>
            {running && <div className="hr-order">{rank.slice(0, 4).map((i, k) => <span key={v.horses[i].no}><b>{k + 1}</b><i style={{ background: v.horses[i].silk }}>{v.horses[i].no}</i>{v.horses[i].name}</span>)}</div>}
            <div className="hr-rail" aria-hidden />
            <div className="hr-lanes">
              {v.horses.map((h, i) => (
                <div key={h.no} className="hr-lane">
                  <i className="hr-no" style={{ background: h.silk }}>{h.no}</i>
                  <div className="hr-run" style={{ left: `${(Math.min(pos[i], 1.04) * 82).toFixed(2)}%` }}>
                    <HorseSvg h={h} run={running && pos[i] < 1.03} />
                    {(running || v.phase === 'done') && <em>{h.name}</em>}
                  </div>
                  {v.phase === 'done' && <b className="hr-place">{ORD[v.order.indexOf(i)]}</b>}
                </div>
              ))}
              <div className="hr-post" aria-hidden />
            </div>
            <div className="hr-rail" aria-hidden />

          </div>

          {v.phase === 'done' && winner && (
            <div className="hr-result">
              <h4>{photo ? '📸 Photo finish — official result' : '🏁 Official result'}</h4>
              <div className="hr-podium">
                {v.order.slice(0, 3).map((i, k) => { const h = v.horses[i]; return (
                  <div key={h.no} className={`p${k + 1}`}><span>{['🥇', '🥈', '🥉'][k]}</span><HorseSvg h={h} /><b>#{h.no} {h.name}</b>
                    <small>{k === 0 ? `Win ${oddsText(h.win)} · ` : ''}{k <= 1 ? `Place ${oddsText(h.place)} · ` : ''}Show {oddsText(h.show)}</small></div>
                ); })}
              </div>
              <p className="muted">Exacta {v.horses[v.order[0]].no}-{v.horses[v.order[1]].no} paid {exactaOdds(v.horses, v.order[0], v.order[1])}-1</p>
              {last ? <p className={last.back > last.staked ? 'good' : last.back ? '' : 'bad'}><b>{last.back > last.staked ? `You won ${fmt(last.back - last.staked)}` : last.back ? `You got ${fmt(last.back)} back of ${fmt(last.staked)}` : `No winning tickets — lost ${fmt(last.staked)}`}</b>{Object.keys(last.wins).length > 0 && <> · {Object.entries(last.wins).map(([id, amt]) => `${betName(v.horses, id)} paid ${fmt(amt)}`).join(' · ')}</>}</p> : <p className="muted">You sat this one out. The next field is on its way to the paddock.</p>}
            </div>
          )}

          {v.phase !== 'done' && (
            <div className={`hr-card ${betting ? '' : 'closed'}`}>
              <div className="hr-cardhead"><b>The field</b><span className="muted">Tap WIN, PLACE or SHOW to bet your {fmt(chip)} chip · place = first two · show = first three</span></div>
              {v.horses.map((h, i) => (
                <div key={h.no} className="hr-horse">
                  <i className="hr-no big" style={{ background: h.silk }}>{h.no}</i>
                  <div className="hr-pic"><HorseSvg h={h} /></div>
                  <div className="hr-id"><b>{h.name}</b><small>{h.breed} · {COATS[h.coat]?.name}</small><small>{styleName(h.style)}{h.pref !== 'any' ? ` · likes ${h.pref}` : ''}{h.mud ? ' · mudder' : ''}{running ? ` · ${ORD[rank.indexOf(i)]}` : ''}</small></div>
                  <div className="hr-bets">
                    {(['w', 'p', 's'] as const).map((k) => { const id = `${k}:${h.no}`; return (
                      <button key={k} data-spot={id} className={`hr-bet ${v.bets[id] ? 'on' : ''}`} disabled={!betting} onClick={() => bet(id)} title={betName(v.horses, id)}>
                        <small>{k === 'w' ? 'WIN' : k === 'p' ? 'PLACE' : 'SHOW'}</small><b>{oddsText(k === 'w' ? h.win : k === 'p' ? h.place : h.show)}</b>
                        {v.bets[id] ? <em>{short(v.bets[id])}</em> : null}<Toks list={v.by[id]} />
                      </button>
                    ); })}
                  </div>
                </div>
              ))}
              {betting && (
                <div className="hr-exacta">
                  <b>Exacta</b><span className="muted">Pick the first two home, in order — the big payer.</span>
                  <div className="hr-expick">
                    {v.horses.map((h) => <button key={h.no} className={ex.a === h.no ? 'a' : ex.b === h.no ? 'b' : ''} style={{ ['--silk' as string]: h.silk }} onClick={() => pickEx(h.no)}><i style={{ background: h.silk }}>{h.no}</i>{ex.a === h.no ? '1st' : ex.b === h.no ? '2nd' : ''}</button>)}
                  </div>
                  {exId ? <button className="btn gold" onClick={() => { bet(exId); setEx({ a: 0, b: 0 }); }}>Bet {fmt(chip)} on {ex.a}-{ex.b} · pays {betOdds(v.horses, exId)}-1</button> : <span className="muted">{ex.a ? 'Now pick who runs second' : 'Tap the winner, then the runner-up'}</span>}
                </div>
              )}
              {mineTotal > 0 && (
                <div className="hr-tickets"><b>Your tickets</b>
                  {Object.entries(v.bets).map(([id, amt]) => <span key={id}>{betName(v.horses, id)} · {fmt(amt)} to win {fmt(Math.floor(amt * betOdds(v.horses, id)))}{betting && <button aria-label="Tear up this ticket" onClick={() => api.call({ op: 'unbet', spot: id })}>✕</button>}</span>)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="actions">
        <div className="bet-row">
          <DragChips value={chip} onChange={setChip} chips={CHIPS} onDrop={(spot) => bet(spot)} />
          <button className="btn ghost" disabled={!betting || !mineTotal} onClick={() => api.call({ op: 'clear' })}>Clear</button>
          <span className="bet-amt">Tickets <b>{fmt(mineTotal)}</b></span>
          <button className="btn gold deal" disabled={!betting || !mineTotal || v.ready || chip > w.chips + mineTotal} onClick={() => api.call({ op: 'ready' })}>
            {running ? 'They’re running…' : v.phase === 'done' ? 'Next race loading…' : v.ready ? `Waiting for others… ${left}s` : !mineTotal ? 'Pick a horse' : bettors > 1 ? `Ready (${v.ready_n}/${bettors}) · post in ${left}s` : 'Start the race'}
          </button>
        </div>
      </div>
    </>
  );
}
