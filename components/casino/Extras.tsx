'use client';
// Everything that sits on top of the games: reactions, dealer call-outs, the rewards panel (level, daily challenges,
// table looks, weekly tournament), the lucky wheel, duel pop-ups and the level-up card.
import { useEffect, useRef, useState } from 'react';
import { fmt } from '../Bits';
import { Die3D } from '../Fx';
import { isMuted, sfx } from '@/lib/sound';
import { LOOKS, REACTS, SHOUTS, WEEKLY_ROOM, WEEKLY_STACK, WHEEL, streakBonus } from '@/lib/casino/meta';
import type { CasinoApi } from './shell';

const k = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.0', '')}k` : String(n));

// ---- dealer call-outs: a big line over the table, spoken aloud when sound is on
export const voiceOn = () => typeof localStorage !== 'undefined' && localStorage.getItem('casino:voice') !== '0';
export const setVoice = (on: boolean) => { try { localStorage.setItem('casino:voice', on ? '1' : '0'); } catch { /* private mode */ } };
export function callout(text: string, tone: 'good' | 'bad' | '' = '') {
  if (typeof window === 'undefined' || !text) return;
  window.dispatchEvent(new CustomEvent('callout', { detail: { text, tone } }));
  if (isMuted() || !voiceOn() || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[—…]/g, ', '));
    u.rate = 1.1; u.pitch = 0.85; u.volume = 0.9;
    window.speechSynthesis.speak(u);
  } catch { /* no voice on this device */ }
}
export function Callout() {
  const [c, setC] = useState<{ id: number; text: string; tone: string } | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>, id = 0;
    const on = (e: Event) => { const d = (e as CustomEvent).detail; setC({ id: ++id, text: d.text, tone: d.tone }); clearTimeout(t); t = setTimeout(() => setC(null), 2300); };
    window.addEventListener('callout', on);
    return () => { window.removeEventListener('callout', on); clearTimeout(t); };
  }, []);
  if (!c) return null;
  return <div key={c.id} className={`callout ${c.tone}`} role="status">{c.text}</div>;
}
/** What the stickman shouts for a roll. */
export function crapsCall(d: [number, number], text: string): [string, 'good' | 'bad' | ''] {
  const t = d[0] + d[1], hard = d[0] === d[1];
  if (/Seven out/.test(text)) return ['Seven out! Line away!', 'bad'];
  if (/front line winner/.test(text)) return [t === 7 ? 'Seven! Front line winner!' : 'Yo-leven! Front line winner!', 'good'];
  if (/winner/.test(text)) return [`${t}! Winner! Pay the line!`, 'good'];
  if (/Craps/.test(text)) return [t === 2 ? 'Snake eyes! Craps!' : t === 12 ? 'Boxcars! Craps!' : 'Ace-deuce! Craps!', 'bad'];
  if (/point is/.test(text)) return [`The point is ${t}${hard ? ', the hard way' : ''}`, ''];
  const odd: Record<number, string> = { 2: 'Snake eyes!', 3: 'Ace-deuce!', 11: 'Yo-leven!', 12: 'Boxcars!' };
  if (odd[t]) return [odd[t], ''];
  if (hard) return [`Hard ${{ 4: 'four', 6: 'six', 8: 'eight', 10: 'ten' }[t]}!`, 'good'];
  return [{ 4: 'Four, easy four', 5: 'Five, no field five', 6: 'Six, easy six', 8: 'Eight, easy eight', 9: 'Nine, center field', 10: 'Ten, easy ten' }[t] || String(t), ''];
}

// ---- reactions: tap an emoji or a shout and it floats up over the table for everyone in the room
export function Reactions({ api }: { api: CasinoApi }) {
  const [open, setOpen] = useState(false);
  const send = (e: string) => { api.react(e); setOpen(false); };
  return (
    <>
      <div className="rx-float" aria-hidden>
        {api.rxs.map((x) => <span key={x.n} className={x.e.length > 3 ? 'say' : ''} style={{ '--x': `${((Math.abs(x.n) * 37) % 64) + 10}%` } as React.CSSProperties}><b>{x.e}</b><small>{x.name}</small></span>)}
      </div>
      <div className={`rx-bar ${open ? 'open' : ''}`}>
        {open && (
          <div className="rx-tray" role="menu" aria-label="Reactions">
            <div>{REACTS.map((e) => <button key={e} onClick={() => send(e)}>{e}</button>)}</div>
            <div className="rx-says">{SHOUTS.map((e) => <button key={e} onClick={() => send(e)}>{e}</button>)}</div>
          </div>
        )}
        <button className="rx-btn" onClick={() => setOpen(!open)} aria-label="React" aria-expanded={open} title="Cheer, heckle or react — everyone at the table sees it">{open ? '✕' : '😀'}</button>
      </div>
    </>
  );
}

// ---- the lucky wheel
export function WheelModal({ api, onClose }: { api: CasinoApi; onClose: () => void }) {
  const w = api.w!;
  const [rot, setRot] = useState(0);
  const [res, setRes] = useState<{ bonus: number; base: number; streak: number } | null>(null);
  const [spinning, setSpinning] = useState(false);
  const n = WHEEL.length, slice = 360 / n;
  const spin = async () => {
    if (spinning || res) return;
    setSpinning(true);
    const r = await api.call({ op: 'daily' });
    if (!r?.last) { setSpinning(false); return; }
    sfx('spin');
    setRot(360 * 6 - (r.last.slot + 0.5) * slice);
    setTimeout(() => { setRes(r.last); setSpinning(false); sfx('bigwin'); }, 4300);
  };
  const cols = ['#7c3aed', '#1d4ed8', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#1d4ed8', '#ca8a04', '#0f766e', '#be123c', '#7c3aed', '#f3d27a'];
  const next = streakBonus(w.daily.streak + (w.daily.ready ? 1 : 0));
  return (
    <div className="atm-back" onClick={spinning ? undefined : onClose}>
      <div className="wheel-card" role="dialog" aria-label="Lucky wheel" onClick={(e) => e.stopPropagation()}>
        <h3>🎡 Lucky Wheel</h3>
        <p className="muted">One free spin every day. Come back tomorrow and the streak bonus grows — up to 7 days.</p>
        <div className="wheel-wrap">
          <i className="wheel-pin" />
          <svg viewBox="-105 -105 210 210" className="lwheel" style={{ transform: `rotate(${rot}deg)` }}>
            {WHEEL.map((v, i) => {
              const a0 = ((i * slice - 90) * Math.PI) / 180, a1 = (((i + 1) * slice - 90) * Math.PI) / 180;
              const mid = (i + 0.5) * slice;
              return (
                <g key={i}>
                  <path d={`M0 0 L${100 * Math.cos(a0)} ${100 * Math.sin(a0)} A100 100 0 0 1 ${100 * Math.cos(a1)} ${100 * Math.sin(a1)} Z`} fill={cols[i]} stroke="#0b0f17" strokeWidth="1.2" />
                  <text transform={`rotate(${mid}) translate(0 -68)`} textAnchor="middle" dominantBaseline="middle" fontSize={v >= 10000 ? 13 : 12} fontWeight="800" fill={i === 11 ? '#1a1408' : '#fff'}>{k(v)}</text>
                </g>
              );
            })}
            <circle r="16" fill="#0b0f17" stroke="#f3d27a" strokeWidth="3" /><text textAnchor="middle" dominantBaseline="middle" fontSize="13">🎁</text>
          </svg>
        </div>
        {res ? (
          <div className="wheel-res"><b>+{fmt(res.bonus)} chips</b><span>{fmt(res.base)} from the wheel + {fmt(res.bonus - res.base)} for day {res.streak} of your streak</span></div>
        ) : (
          <div className="wheel-res"><span>{w.daily.ready ? `Today's streak bonus: +${fmt(next)} on top of whatever you land on` : 'You have already spun today — come back tomorrow.'}</span></div>
        )}
        <button className="btn gold wide" disabled={spinning || (!res && !w.daily.ready)} onClick={res ? onClose : spin}>{res ? 'Collect' : spinning ? 'Spinning…' : 'SPIN'}</button>
      </div>
    </div>
  );
}

// ---- rewards: level, today's challenges, looks, the weekly tournament
const left = (ms: number) => { const h = Math.max(0, Math.floor(ms / 3600000)); return h >= 48 ? `${Math.floor(h / 24)} days` : h >= 1 ? `${h} hours` : `${Math.max(1, Math.floor(ms / 60000))} minutes`; };
export function Rewards({ api, onClose, onWheel }: { api: CasinoApi; onClose: () => void; onWheel: () => void }) {
  const w = api.w!;
  const claim = async (i: number) => { const r = await api.call({ op: 'quest', i }); if (r?.last?.reward) { sfx('bonus'); api.flash(`✅ Challenge complete: +${fmt(r.last.reward)} chips`); } };
  const pick = (kind: 'felt' | 'dice' | 'chip', id: string) => api.call({ op: 'look', [kind]: id });
  const inWeekly = api.room === WEEKLY_ROOM;
  const xpPct = Math.max(0, Math.min(100, ((w.xp - w.xpLo) / Math.max(1, w.xpHi - w.xpLo)) * 100));
  const worn = (kind: string) => (w.look as Record<string, string | undefined>)[kind] || `${kind}-${kind === 'felt' ? 'green' : kind === 'dice' ? 'red' : 'auto'}`;
  return (
    <div className="atm-back" onClick={onClose}>
      <div className="pcard rewards" role="dialog" aria-label="Rewards" onClick={(e) => e.stopPropagation()}>
        <div className="rw-level">
          <b className="rw-star">{w.level}</b>
          <div><h3>Level {w.level}</h3><div className="rw-bar"><i style={{ width: `${xpPct}%` }} /></div><span className="muted">{fmt(w.xp - w.xpLo)} / {fmt(w.xpHi - w.xpLo)} XP to level {w.level + 1} · every round you play earns XP</span></div>
        </div>

        <h4>Today&apos;s challenges <span className="muted">new ones at midnight</span></h4>
        <div className="rw-quests">
          {w.quests.map((q, i) => (
            <div key={i} className={`rw-q ${q.got ? 'got' : q.prog >= q.goal ? 'ready' : ''}`}>
              <div><b>{q.text}</b><div className="rw-bar"><i style={{ width: `${Math.min(100, (q.prog / q.goal) * 100)}%` }} /></div><span className="muted">{q.goal > 100 ? `${fmt(q.prog)} / ${fmt(q.goal)}` : `${q.prog} / ${q.goal}`}</span></div>
              {q.got ? <em>✓ Done</em> : <button className="btn gold" disabled={q.prog < q.goal || api.busy} onClick={() => claim(i)}>+{k(q.reward)}</button>}
            </div>
          ))}
          <div className={`rw-q all ${w.questAll.got ? 'got' : w.questAll.ready ? 'ready' : ''}`}>
            <div><b>🎁 Finish all three</b><span className="muted">A bonus chest on top</span></div>
            {w.questAll.got ? <em>✓ Done</em> : <button className="btn gold" disabled={!w.questAll.ready || api.busy} onClick={() => claim(3)}>+{k(w.questAll.reward)}</button>}
          </div>
        </div>
        {w.daily.ready && <button className="btn daily-btn wide" onClick={onWheel}>🎡 Your free Lucky Wheel spin is ready</button>}

        <h4>🏆 Weekly tournament <span className="muted">ends in {left(w.weekly.endsAt - api.now())}</span></h4>
        <div className="rw-weekly">
          <p className="muted">Everyone starts the week with the same {fmt(WEEKLY_STACK)} tournament chips. Play any game in the tournament room — the biggest stack on Sunday night wins the 🥇 trophy badge and a 25,000 chip prize. Your normal bankroll is not touched, and there are no rebuys.</p>
          <div className="rw-wk"><span>Your stack<b>{fmt(w.weekly.chips)}</b></span><span>Rounds<b>{w.weekly.rounds}</b></span><span>Trophies<b>{w.weekly.trophies}</b></span></div>
          <button className="btn gold wide" onClick={() => { api.setRoom(inWeekly ? 'VEGAS' : WEEKLY_ROOM); onClose(); }}>{inWeekly ? 'Back to the main floor' : 'Enter the tournament room'}</button>
        </div>

        <h4>Looks <span className="muted">unlocked as you level up</span></h4>
        {(['felt', 'dice', 'chip'] as const).map((kind) => (
          <div key={kind} className="rw-looks">
            <span>{kind === 'felt' ? 'Table felt' : kind === 'dice' ? 'Dice' : 'Your chip colour'}</span>
            <div>{LOOKS.filter((l) => l.kind === kind).map((l) => (
              <button key={l.id} className={`rw-look ${l.id} ${worn(kind) === l.id ? 'on' : ''}`} disabled={l.level > w.level} onClick={() => pick(kind, l.id)} title={l.level > w.level ? `Unlocks at level ${l.level}` : l.name}>
                <i />{l.name}{l.level > w.level && <em>Lv {l.level}</em>}
              </button>
            ))}</div>
          </div>
        ))}
        <div className="pcard-row"><button className="btn ghost" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

export function LevelUp({ api }: { api: CasinoApi }) {
  const up = api.up;
  useEffect(() => { if (!up) return; sfx('bigwin'); const t = setTimeout(api.clearUp, 7000); return () => clearTimeout(t); }, [up]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!up) return null;
  return (
    <div className="levelup" role="status" onClick={api.clearUp}>
      <b className="rw-star">{up.level}</b>
      <div><strong>Level {up.level}!</strong><span>+{fmt(up.bonus)} chips{up.unlocks.length ? ` · Unlocked: ${up.unlocks.join(', ')}` : ''}</span></div>
    </div>
  );
}

// ---- duels: challenges waiting for an answer, and the dice-off when one is fought
export function DuelLayer({ api }: { api: CasinoApi }) {
  const duels = api.soc?.duels || [];
  const [show, setShow] = useState<(typeof duels)[number] | null>(null);
  const [landed, setLanded] = useState(false);
  const [roll, setRoll] = useState(0);
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    const old = (() => { try { return sessionStorage.getItem('casino:duels') || ''; } catch { return ''; } })();
    const d = duels.find((x) => x.done && !seen.current.has(x.id) && !old.includes(x.id));
    if (!d) return;
    seen.current.add(d.id);
    try { sessionStorage.setItem('casino:duels', `${old},${d.id}`.slice(-400)); } catch { /* private mode */ }
    setShow(d); setLanded(false); setRoll((n) => n + 1); sfx('dice');
    const a = setTimeout(() => { setLanded(true); sfx(d.done!.won ? 'bigwin' : 'card'); }, 1500);
    const b = setTimeout(() => setShow(null), 7500);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [duels.map((d) => d.id + (d.done ? '!' : '')).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = duels.filter((d) => !d.done);
  if (!open.length && !show) return null;
  const sum = (x: [number, number]) => x[0] + x[1];
  return (
    <div className="duels">
      {show && show.done && (
        <div className={`duel-fight ${landed ? (show.done.won ? 'won' : 'lost') : ''}`} onClick={() => setShow(null)}>
          <h4>⚔️ Dice duel · {fmt(show.stake)} each</h4>
          <div className="duel-sides">
            <div className={landed && sum(show.done.a) > sum(show.done.b) ? 'win' : ''}><span>{show.mine ? 'You' : show.from}</span><p><Die3D n={show.done.a[0]} roll={roll} /><Die3D n={show.done.a[1]} roll={roll} i={1} /></p><b>{landed ? sum(show.done.a) : '…'}</b></div>
            <em>vs</em>
            <div className={landed && sum(show.done.b) > sum(show.done.a) ? 'win' : ''}><span>{show.mine ? show.to : 'You'}</span><p><Die3D n={show.done.b[0]} roll={roll} /><Die3D n={show.done.b[1]} roll={roll} i={1} /></p><b>{landed ? sum(show.done.b) : '…'}</b></div>
          </div>
          {landed && <strong>{show.done.won ? `You win ${fmt(show.stake * 2 + show.done.bounty)}!${show.done.bounty ? ' Bounty collected 🎯' : ''}` : `You lose ${fmt(show.stake)}${show.done.bounty ? ` — and the ${fmt(show.done.bounty)} bounty on your head` : ''}`}</strong>}
        </div>
      )}
      {open.map((d) => d.mine ? (
        <div key={d.id} className="duel-card mine"><span>⚔️ Waiting for <b>{d.to}</b> · {fmt(d.stake)}</span><button className="btn ghost" onClick={() => api.call({ op: 'duelno', id: d.id })}>Cancel</button></div>
      ) : (
        <div key={d.id} className="duel-card">
          <span>⚔️ <b>{d.from}</b> challenges you to a dice duel — {fmt(d.stake)} each, winner takes {fmt(d.stake * 2)}{api.soc?.bounty ? ` (and the ${fmt(api.soc.bounty)} bounty on you is on the line)` : ''}</span>
          <div><button className="btn gold" disabled={d.stake > (api.w?.bank ?? 0)} onClick={() => api.call({ op: 'duelyes', id: d.id })}>Accept</button><button className="btn ghost" onClick={() => api.call({ op: 'duelno', id: d.id })}>Decline</button></div>
        </div>
      ))}
    </div>
  );
}
