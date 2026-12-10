'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { pocketColor, pocketLabel, spots, WHEEL_ORDER, type Wheel } from '@/lib/casino/roulette';
import { fmt } from '../Bits';
import { ChipPicker, Tok, type WalletApi } from './shell';

function WheelSvg({ wheel, wheelDeg, ballDeg, ballIn, moving }: { wheel: Wheel; wheelDeg: number; ballDeg: number; ballIn: boolean; moving: boolean }) {
  const order = WHEEL_ORDER[wheel];
  const n = order.length;
  const a = 360 / n;
  const pt = (deg: number, r: number) => { const t = ((deg - 90) * Math.PI) / 180; return `${(100 + r * Math.cos(t)).toFixed(2)} ${(100 + r * Math.sin(t)).toFixed(2)}`; };
  const tr = moving ? 'transform 4.2s cubic-bezier(.12,.55,.2,1)' : 'none';
  return (
    <svg viewBox="0 0 200 200" className="wheel" aria-label="Roulette wheel">
      <circle cx="100" cy="100" r="99" fill="#3c2413" /><circle cx="100" cy="100" r="93" fill="#1a110a" />
      <g style={{ transform: `rotate(${wheelDeg}deg)`, transformOrigin: '100px 100px', transition: tr }}>
        {order.map((p, i) => (
          <g key={p}>
            <path d={`M ${pt(i * a - a / 2, 86)} A 86 86 0 0 1 ${pt(i * a + a / 2, 86)} L ${pt(i * a + a / 2, 56)} A 56 56 0 0 0 ${pt(i * a - a / 2, 56)} Z`}
              fill={pocketColor(p) === 'red' ? '#c01f2b' : pocketColor(p) === 'black' ? '#15171c' : '#12804f'} stroke="#d9b04f" strokeWidth=".5" />
            <text x="100" y="22" transform={`rotate(${i * a} 100 100)`} textAnchor="middle" fontSize="7.2" fill="#fff" fontWeight="700">{pocketLabel(p)}</text>
          </g>
        ))}
        <circle cx="100" cy="100" r="56" fill="#5a3a1e" stroke="#d9b04f" strokeWidth="1" />
        <circle cx="100" cy="100" r="30" fill="#2c1a0d" stroke="#d9b04f" strokeWidth="1.5" />
        {[0, 45, 90, 135].map((d) => <rect key={d} x="99" y="62" width="2" height="76" fill="#d9b04f" transform={`rotate(${d} 100 100)`} />)}
        <circle cx="100" cy="100" r="7" fill="#f3d27a" />
        <g style={{ transform: `rotate(${ballDeg}deg)`, transformOrigin: '100px 100px', transition: tr }}>
          <circle cx="100" cy={ballIn ? 36 : 11} r="3.6" fill="#fff" stroke="#999" strokeWidth=".4" style={{ transition: moving ? 'cy 1.2s ease-in 3s' : 'none' }} />
        </g>
      </g>
    </svg>
  );
}

export default function Roulette({ api }: { api: WalletApi }) {
  const { w, setW, peek } = api;
  const [wheel, setWheel] = useState<Wheel>('us');
  const [chip, setChip] = useState(25);
  const [bets, setBets] = useState<Record<string, number>>({});
  const [stack, setStack] = useState<[string, number][]>([]);
  const [lastBets, setLastBets] = useState<Record<string, number>>({});
  const [spin, setSpin] = useState({ wheelDeg: 0, ballDeg: 0, ballIn: true, moving: false });
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ result: number; back: number; staked: number; wins: Record<string, number> } | null>(null);
  const all = useMemo(() => spots(wheel), [wheel]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const staked = Object.values(bets).reduce((a, b) => a + b, 0);
  const avail = w!.chips - staked;

  const add = (id: string) => {
    if (busy || chip > avail) return;
    setRes(null);
    setBets((b) => ({ ...b, [id]: (b[id] || 0) + chip }));
    setStack((s) => [...s, [id, chip]]);
  };
  const undo = () => {
    const last = stack[stack.length - 1];
    if (!last || busy) return;
    setStack(stack.slice(0, -1));
    setBets((b) => { const n = { ...b }; n[last[0]] -= last[1]; if (n[last[0]] <= 0) delete n[last[0]]; return n; });
  };
  const go = async () => {
    if (busy || !staked) return;
    setBusy(true); setRes(null);
    const j = await peek({ game: 'roulette', op: 'spin', wheel, bets });
    if (!j) { setBusy(false); return; }
    const r = j.last;
    const order = WHEEL_ORDER[wheel];
    const target = order.indexOf(r.result) * (360 / order.length);
    setSpin((s) => ({ ...s, ballIn: false, moving: false }));
    requestAnimationFrame(() => requestAnimationFrame(() => setSpin((s) => {
      const floor = s.ballDeg - 1440;
      return { wheelDeg: s.wheelDeg + 540 + Math.random() * 180, ballDeg: target - 360 * Math.ceil((target - floor) / 360), ballIn: true, moving: true };
    })));
    timer.current = setTimeout(() => {
      setSpin((s) => ({ ...s, moving: false }));
      setRes(r); setW(j); setLastBets(bets); setBets({}); setStack([]); setBusy(false);
    }, 4400);
  };
  const cell = (x: number, y: number, wd = 1, ht = 1) => ({ left: `calc(var(--c) * ${x + 1})`, top: `calc(var(--r) * ${y})`, width: `calc(var(--c) * ${wd})`, height: `calc(var(--r) * ${ht})` });
  const hist = w!.roulette.slice().reverse();

  return (
    <div className="rl">
      <div className="rl-left">
        <WheelSvg wheel={wheel} {...spin} />
        <div className={`rl-result ${res ? pocketColor(res.result) : ''}`}>{res ? pocketLabel(res.result) : busy ? '…' : '–'}</div>
        <div className="rl-msg">{res ? (res.back > 0 ? `You win ${fmt(res.back - res.staked)} (returned ${fmt(res.back)})` : `No winners — lost ${fmt(res.staked)}`) : busy ? 'No more bets' : 'Place your bets'}</div>
        <div className="rl-hist">{hist.map((n, i) => <span key={i} className={pocketColor(n)}>{pocketLabel(n)}</span>)}</div>
        <div className="seg">
          <button className={wheel === 'us' ? 'on' : ''} disabled={busy} onClick={() => { setWheel('us'); setBets({}); setStack([]); }}>American (0, 00) · 5.26%</button>
          <button className={wheel === 'eu' ? 'on' : ''} disabled={busy} onClick={() => { setWheel('eu'); setBets({}); setStack([]); }}>European (0) · 2.70%</button>
        </div>
      </div>
      <div className="rl-right">
        <div className="rl-scroll">
          <div className="layout">
            {wheel === 'eu' ? <div className="num green" style={cell(-1, 0, 1, 3)}>0</div> : <>
              <div className="num green" style={cell(-1, 0, 1, 1.5)}>00</div><div className="num green" style={cell(-1, 1.5, 1, 1.5)}>0</div></>}
            {Array.from({ length: 36 }, (_, i) => i + 1).map((n) => (
              <div key={n} className={`num ${pocketColor(n)} ${res?.result === n ? 'hit' : ''}`} style={cell(Math.ceil(n / 3) - 1, 2 - ((n - 1) % 3))}>{n}</div>
            ))}
            {all.filter((s) => s.outside).map((s) => {
              const k = s.id.split(':')[0];
              const box = k === 'col' ? cell(12, s.y - 0.5) : k === 'doz' ? cell(s.x - 2, 3, 4) : cell(s.x - 1, 4, 2);
              return <button key={s.id} className={`out ${k} ${res?.wins[s.id] ? 'hit' : ''}`} style={box} onClick={() => add(s.id)} title={`${s.name} — pays ${s.pays} to 1`}>
                {k === 'col' ? '2 to 1' : k === 'red' ? <i className="dia red" /> : k === 'black' ? <i className="dia black" /> : s.name}<Tok n={bets[s.id] || 0} /></button>;
            })}
            {all.filter((s) => !s.outside).map((s) => (
              <button key={s.id} className={`hot ${s.id.startsWith('n:') ? 'big' : ''} ${res?.wins[s.id] ? 'hit' : ''}`} style={{ left: `calc(var(--c) * ${s.x + 1})`, top: `calc(var(--r) * ${s.y})` }}
                onClick={() => add(s.id)} title={`${s.name} — pays ${s.pays} to 1`} aria-label={s.name}><Tok n={bets[s.id] || 0} /></button>
            ))}
          </div>
        </div>
        <div className="actions">
          <div className="bet-row">
            <ChipPicker value={chip} onChange={setChip} />
            <button className="btn ghost" disabled={busy || !stack.length} onClick={undo}>Undo</button>
            <button className="btn ghost" disabled={busy || !staked} onClick={() => { setBets({}); setStack([]); }}>Clear</button>
            <button className="btn ghost" disabled={busy || !Object.keys(lastBets).length || Object.values(lastBets).reduce((a, b) => a + b, 0) > w!.chips} onClick={() => { setBets(lastBets); setStack([]); setRes(null); }}>Rebet</button>
            <span className="bet-amt">On the table <b>{fmt(staked)}</b></span>
            <button className="btn gold" disabled={busy || !staked} onClick={go}>Spin</button>
          </div>
          <p className="muted small">Click a number, a line between numbers (split), a corner, or the bottom edge of a column of three (street / six line). Hover a spot to see what it pays.</p>
        </div>
      </div>
    </div>
  );
}
