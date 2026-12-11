'use client';
import { sfx } from '@/lib/sound';
import { useEffect, useMemo, useRef, useState } from 'react';
import { pocketColor, pocketLabel, spots, WHEEL_ORDER, type Wheel } from '@/lib/casino/roulette';
import type { RouletteView } from '@/lib/casino/tables';
import { fmt } from '../Bits';
import { DragChips } from '../Fx';
import { SocialLayer } from './Social';
import { callout } from './Extras';
import { CHIPS, PlayerStrip, rideAlong, secs, Sign, Tok, Toks, useNow, type CasinoApi } from './shell';

const SPIN_ANIM = 4400;

function WheelSvg({ wheel, wheelDeg, ballDeg, ballIn, moving }: { wheel: Wheel; wheelDeg: number; ballDeg: number; ballIn: boolean; moving: boolean }) {
  const order = WHEEL_ORDER[wheel];
  const n = order.length;
  const a = 360 / n;
  const pt = (deg: number, r: number) => { const t = ((deg - 90) * Math.PI) / 180; return `${(100 + r * Math.cos(t)).toFixed(2)} ${(100 + r * Math.sin(t)).toFixed(2)}`; };
  const tr = moving ? 'transform 4.2s cubic-bezier(.12,.55,.2,1)' : 'none';
  return (
    <svg viewBox="0 0 200 200" className="wheel" aria-label="Roulette wheel">
      <defs>
        <radialGradient id="rlwood" cx=".5" cy=".5" r=".5"><stop offset=".8" stopColor="#4a2c16" /><stop offset=".93" stopColor="#8a5a30" /><stop offset="1" stopColor="#2a180c" /></radialGradient>
        <radialGradient id="rlcone" cx=".4" cy=".35" r=".7"><stop offset="0" stopColor="#8a5a30" /><stop offset="1" stopColor="#2c1a0d" /></radialGradient>
      </defs>
      <circle cx="100" cy="100" r="99.5" fill="url(#rlwood)" /><circle cx="100" cy="100" r="92" fill="#150d07" stroke="#d9b04f" strokeWidth=".8" />
      <g style={{ transform: `rotate(${wheelDeg}deg)`, transformOrigin: '100px 100px', transition: tr }}>
        {order.map((p, i) => (
          <g key={p}>
            <path d={`M ${pt(i * a - a / 2, 86)} A 86 86 0 0 1 ${pt(i * a + a / 2, 86)} L ${pt(i * a + a / 2, 56)} A 56 56 0 0 0 ${pt(i * a - a / 2, 56)} Z`}
              fill={pocketColor(p) === 'red' ? '#c01f2b' : pocketColor(p) === 'black' ? '#15171c' : '#12804f'} stroke="#d9b04f" strokeWidth=".5" />
            <text x="100" y="22" transform={`rotate(${i * a} 100 100)`} textAnchor="middle" fontSize="7.2" fill="#fff" fontWeight="700">{pocketLabel(p)}</text>
          </g>
        ))}
        <circle cx="100" cy="100" r="56" fill="url(#rlcone)" stroke="#d9b04f" strokeWidth="1" />
        <circle cx="100" cy="100" r="30" fill="#2c1a0d" stroke="#d9b04f" strokeWidth="1.5" />
        {[0, 45, 90, 135].map((d) => <rect key={d} x="99" y="62" width="2" height="76" rx="1" fill="#d9b04f" transform={`rotate(${d} 100 100)`} />)}
        <circle cx="100" cy="100" r="8" fill="#f3d27a" stroke="#8f6d10" />
        <g style={{ transform: `rotate(${ballDeg}deg)`, transformOrigin: '100px 100px', transition: tr }}>
          <circle cx="100" cy={ballIn ? 36 : 11} r="3.6" fill="#fff" stroke="#999" strokeWidth=".4" style={{ transition: moving ? 'cy 1.2s ease-in 3s' : 'none' }} />
        </g>
      </g>
    </svg>
  );
}

export default function Roulette({ api, win }: { api: CasinoApi; win: (amount: number, label?: string, stake?: number) => void }) {
  const v = api.table as RouletteView;
  useEffect(() => { if (v.phase === 'spin') { sfx('spin'); document.querySelector('.fit')?.scrollTo({ top: 0, behavior: 'smooth' }); } }, [v.phase, v.round]);
  const w = api.w!;
  const wheel = v.wheel;
  const now = useNow(api);
  const [chip, setChip] = useState(25);
  const [pend, setPend] = useState<Record<string, number>>({});
  const [stack, setStack] = useState<[string, number][]>([]);
  const [spin, setSpin] = useState({ wheelDeg: 0, ballDeg: 0, ballIn: true, moving: false });
  const [landed, setLanded] = useState(true);
  const all = useMemo(() => spots(wheel), [wheel]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animRound = useRef(0);
  const firedRound = useRef(v.last?.round ?? 0);
  const prevBets = useRef<Record<string, number>>({});
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const mine = Object.values(v.bets).reduce((a, b) => a + b, 0);
  const staked = mine + Object.values(pend).reduce((a, b) => a + b, 0);
  if (mine > 0) prevBets.current = v.bets;
  const betting = v.phase === 'bet';

  // the wheel: everyone at the table watches the same spin
  useEffect(() => {
    if (v.phase !== 'spin' || animRound.current === v.round) return;
    animRound.current = v.round;
    setStack([]);
    const order = WHEEL_ORDER[wheel];
    const target = order.indexOf(v.result) * (360 / order.length);
    const elapsed = api.now() - v.spunAt;
    if (elapsed > SPIN_ANIM - 600) { setSpin((s) => ({ ...s, ballDeg: target, ballIn: true, moving: false })); setLanded(true); return; }
    setLanded(false);
    setSpin((s) => ({ ...s, ballIn: false, moving: false }));
    requestAnimationFrame(() => requestAnimationFrame(() => setSpin((s) => {
      const floor = s.ballDeg - 1440;
      return { wheelDeg: s.wheelDeg + 540 + Math.random() * 180, ballDeg: target - 360 * Math.ceil((target - floor) / 360), ballIn: true, moving: true };
    })));
    timer.current = setTimeout(() => { setSpin((s) => ({ ...s, moving: false })); setLanded(true); }, SPIN_ANIM);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.phase, v.round]);

  // celebrate a winning spin once the chips are paid
  useEffect(() => {
    const l = v.last;
    if (!l || l.round === firedRound.current) return;
    firedRound.current = l.round;
    if (l.back > l.staked) win(l.back - l.staked, `${pocketLabel(l.result)} ${pocketColor(l.result)}`, l.staked);
  }, [v.last, win]);
  // the croupier calls the number as the ball drops
  const called = useRef(0);
  useEffect(() => {
    if (v.phase !== 'spin' || !landed || called.current === v.round) return;
    called.current = v.round;
    const c = pocketColor(v.result);
    callout(`${pocketLabel(v.result) === '00' ? 'Double zero' : pocketLabel(v.result)}${c === 'green' ? '!' : `, ${c}!`}`, c === 'red' ? 'bad' : c === 'green' ? 'good' : '');
  }, [landed, v.phase, v.round]); // eslint-disable-line react-hooks/exhaustive-deps
  const ride = (p: { c: number; name: string }) => rideAlong(api, p);

  const add = (id: string, c = chip) => {
    if (!betting || c > w.chips - Object.values(pend).reduce((a, b) => a + b, 0)) { if (betting) api.setErr('Not enough chips'); return; }
    setPend((p) => ({ ...p, [id]: (p[id] || 0) + c }));
    setStack((s) => [...s, [id, c]]);
    api.call({ op: 'bet', spot: id, amount: c }).then((r) => {
      setPend((p) => { const n = { ...p }; n[id] -= c; if (n[id] <= 0) delete n[id]; return n; });
      if (!r) setStack((s) => { const i = s.findIndex((x) => x[0] === id && x[1] === c); return i < 0 ? s : [...s.slice(0, i), ...s.slice(i + 1)]; });
    });
  };
  const undo = () => {
    const last = stack[stack.length - 1];
    if (!last || !betting) return;
    setStack(stack.slice(0, -1));
    api.call({ op: 'unbet', spot: last[0], amount: last[1] });
  };
  const amt = (id: string) => (v.bets[id] || 0) + (pend[id] || 0);
  // positions are handed to the stylesheet, which lays the table out sideways on wide screens and top-to-bottom on phones
  const cell = (x: number, y: number, wd = 1, ht = 1) => ({ '--x': x, '--y': y, '--w': wd, '--h': ht }) as React.CSSProperties;
  const hist = v.history.slice().reverse();
  const shownResult = v.phase === 'spin' ? (landed ? v.result : null) : v.history.length ? v.history[v.history.length - 1] : null;
  const fresh = betting && !staked; // nothing new on the layout yet: keep showing the last result
  const last = fresh && v.last && v.last.round === v.round - 1 ? v.last : null;
  const hitNum = (v.phase === 'spin' && landed) || fresh ? shownResult : null;
  const counts = new Map<number, number>();
  for (const n of v.history) counts.set(n, (counts.get(n) || 0) + 1);
  const hotNums = [...counts.entries()].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const [doubling, setDoubling] = useState(false);
  const double = async () => { setDoubling(true); for (const [spot, amount] of Object.entries(v.bets)) await api.call({ op: 'bet', spot, amount }); setDoubling(false); };
  const bettors = v.players.filter((p) => p.total > 0).length;
  const left = v.deadline ? secs(v.deadline, now) : 0;
  const prevTotal = Object.values(prevBets.current).reduce((a, b) => a + b, 0);
  const msg = v.phase === 'spin' ? (landed ? `${pocketLabel(v.result)} ${pocketColor(v.result)}` : 'No more bets')
    : last ? (last.back > 0 ? `You win ${fmt(last.back - last.staked)} — ${fmt(last.back)} returned` : `No winners — lost ${fmt(last.staked)}`)
    : v.deadline ? `Place your bets — spinning in ${left}s` : 'Place your bets';

  return (
    <>
      <div className="fit">
        <div className={`rl-stage ${v.phase === 'spin' && landed ? 'landed' : ''}`}>
          <PlayerStrip players={v.players} showNet={betting} onRide={betting ? ride : undefined} />
          <div className="rl-wheelbox">
            <div className="rl-wheelwrap">
              <WheelSvg wheel={wheel} {...spin} />
              {shownResult !== null && (v.phase !== 'spin' || landed) && <div key={v.round + v.phase} className={`rl-hub ${pocketColor(shownResult)}`}>{pocketLabel(shownResult)}</div>}
            </div>
            <div className="rl-hist" aria-label="Recent numbers">{hist.slice(0, 12).map((n, i) => <span key={`${v.round}-${i}`} className={pocketColor(n)}>{pocketLabel(n)}</span>)}</div>
            {hotNums.length > 0 && <div className="rl-hot">🔥 Hot{hotNums.map(([n, k]) => <span key={n} className={pocketColor(n)}>{pocketLabel(n)}<i>×{k}</i></span>)}</div>}
          </div>
          <div className="rl-table">
            <div className="rl-head">
              <Sign name="ROULETTE" sub={wheel === 'us' ? 'AMERICAN · 0 & 00' : 'EUROPEAN · SINGLE 0'} />
              <div className={`rl-result ${shownResult !== null ? pocketColor(shownResult) : ''} ${v.phase === 'spin' && landed ? 'pop' : ''}`}>{shownResult !== null ? pocketLabel(shownResult) : v.phase === 'spin' ? '…' : '–'}</div>
              <div className={`rl-msg ${last && last.back > last.staked ? 'good' : ''}`}>{msg}</div>
            </div>
            <div className={`layout ${betting ? '' : 'closed'}`}>
              {wheel === 'eu' ? <div className={`num green ${hitNum === 0 ? 'hit' : ''}`} style={cell(-1, 0, 1, 3)}>0</div> : <>
                <div className={`num green ${hitNum === 37 ? 'hit' : ''}`} style={cell(-1, 0, 1, 1.5)}>00</div><div className={`num green ${hitNum === 0 ? 'hit' : ''}`} style={cell(-1, 1.5, 1, 1.5)}>0</div></>}
              {Array.from({ length: 36 }, (_, i) => i + 1).map((n) => (
                <div key={n} className={`num ${pocketColor(n)} ${hitNum === n ? 'hit' : ''}`} style={cell(Math.ceil(n / 3) - 1, 2 - ((n - 1) % 3))}>{n}</div>
              ))}
              {all.filter((s) => s.outside).map((s) => {
                const k = s.id.split(':')[0];
                const box = k === 'col' ? cell(12, s.y - 0.5) : k === 'doz' ? cell(s.x - 2, 3, 4) : cell(s.x - 1, 4, 2);
                return <button key={s.id} data-spot={s.id} className={`out ${k} ${last?.wins[s.id] ? 'hit' : ''}`} style={box} onClick={() => add(s.id)} title={`${s.name} — pays ${s.pays} to 1`}>
                  {k === 'col' ? '2 to 1' : k === 'red' ? <i className="dia red" /> : k === 'black' ? <i className="dia black" /> : s.name}<Tok n={amt(s.id)} /><Toks list={v.by[s.id]} /></button>;
              })}
              {all.filter((s) => !s.outside).map((s) => (
                <button key={s.id} data-spot={s.id} className={`hot ${s.id.startsWith('n:') ? 'big' : ''} ${last?.wins[s.id] ? 'hit' : ''}`} style={{ '--x': s.x, '--y': s.y } as React.CSSProperties}
                  onClick={() => add(s.id)} title={`${s.name} — pays ${s.pays} to 1`} aria-label={s.name}><Tok n={amt(s.id)} /><Toks list={v.by[s.id]} /></button>
              ))}
            </div>
            <div className="rl-foot">
              <div className="seg">
                <button className={wheel === 'us' ? 'on' : ''} disabled={staked > 0} onClick={() => api.setWheel('us')}>American · 5.26%</button>
                <button className={wheel === 'eu' ? 'on' : ''} disabled={staked > 0} onClick={() => api.setWheel('eu')}>European · 2.70%</button>
              </div>
              <span className="muted">Straight 35:1 · Split 17:1 · Street 11:1 · Corner 8:1 · Six line 5:1 · Dozens/columns 2:1 · Outside 1:1</span>
            </div>
          </div>
        </div>
        <SocialLayer api={api} shift={Math.floor(v.round / 15) + 1} />
      </div>
      <div className="actions">
        <div className="bet-row">
          <DragChips value={chip} onChange={setChip} chips={CHIPS} onDrop={(spot, c) => add(spot, c)} />
          <button className="btn ghost" disabled={!betting || !stack.length} onClick={undo}>Undo</button>
          <button className="btn ghost" disabled={!betting || !mine} onClick={() => { setStack([]); api.call({ op: 'clear' }); }}>Clear</button>
          <button className="btn ghost" disabled={!betting || staked > 0 || !prevTotal || prevTotal > w.chips} onClick={() => api.call({ op: 'rebet', bets: prevBets.current })}>Rebet {prevTotal ? fmt(prevTotal) : ''}</button>
          <button className="btn ghost" disabled={!betting || !mine || doubling || mine > w.chips} onClick={double}>2×</button>
          <span className="bet-amt">On the table <b>{fmt(staked)}</b></span>
          <button className="btn gold deal" disabled={!betting || !mine || v.ready} onClick={() => api.call({ op: 'ready' })}>
            {v.ready ? `Waiting for others… ${left}s` : bettors > 1 ? `Ready to spin (${v.ready_n}/${bettors})` : 'Spin'}
          </button>
        </div>
      </div>
    </>
  );
}
