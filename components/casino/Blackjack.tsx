'use client';
import { useEffect, useRef, useState } from 'react';
import { Card } from '../Card';
import { Dealer, DEALERS, fmt } from '../Bits';
import { DragChips } from '../Fx';
import { createPortal } from 'react-dom';
import { callout } from './Extras';
import { BJ_MAX, PP_PAYS, T3_PAYS, total } from '@/lib/casino/blackjack';
import { ANTICS, DRINKS } from '@/lib/casino/games';
import { sfx } from '@/lib/sound';
import { Bar } from './Social';
import type { BJView } from '@/lib/casino/tables';
import { CHIPS, secs, Sign, Tok, useNow, type CasinoApi } from './shell';

// Table geometry in table units (1 unit = 1% of the table width on desktop).
const XS = [12.8, 21.9, 34.8, 50, 65.2, 78.1, 87.2];
const GEO = {
  desk: { W: 100, H: 54, ys: [20.5, 31.3, 38.3, 41, 38.3, 31.3, 20.5], dealer: 11, arc: 19.5 },
  mob: { W: 55.56, H: 62, ys: [25, 37, 45.5, 48.5, 45.5, 37, 25], dealer: 13, arc: 23.5 },
};
export function useMobile() {
  const [m, setM] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 720px)');
    const on = () => setM(q.matches);
    on(); q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return m;
}

// ---- the dealer's pace: the server deals a whole step at once, the table shows it one card at a time
type Shown = { round: number; d: number; hole: boolean; res: boolean; h: Record<string, number> };
const RTL = [6, 5, 4, 3, 2, 1, 0]; // cards and turns go from the right-hand seat to the left
const full = (v: BJView): Shown => {
  const h: Record<string, number> = {};
  v.seats.forEach((s, i) => s?.hands.forEach((x, k) => { h[`${i}:${k}`] = x.cards.length; }));
  return { round: v.round, d: v.dealer.length, hole: v.phase === 'done', res: v.phase === 'done', h };
};
const got = (sh: Shown, i: number, k: number, n: number) => Math.min(n, sh.h[`${i}:${k}`] ?? (k > 0 ? 1 : 0));
/** The next thing the dealer does, and how long to wait before it. */
function step(v: BJView, sh: Shown): { next: Shown; delay: number } | null {
  const give = (i: number, k: number, n: number, delay: number) => ({ next: { ...sh, h: { ...sh.h, [`${i}:${k}`]: got(sh, i, k, n) + 1 } }, delay });
  const open = v.phase === 'done';
  for (let pass = 1; pass <= 2; pass++) { // one card each, then the dealer, twice round
    for (const i of RTL) { const x = v.seats[i]?.hands[0]; if (x && got(sh, i, 0, x.cards.length) < Math.min(pass, x.cards.length)) return give(i, 0, x.cards.length, 480); }
    if (sh.d < Math.min(pass, v.dealer.length)) return { next: { ...sh, d: sh.d + 1 }, delay: 480 };
  }
  for (const i of RTL) { const hs = v.seats[i]?.hands ?? []; for (let k = 0; k < hs.length; k++) if (got(sh, i, k, hs[k].cards.length) < hs[k].cards.length) return give(i, k, hs[k].cards.length, 320); }
  if (!open) return null;
  if (!sh.hole && v.dealer.length > 1) return { next: { ...sh, hole: true }, delay: 900 };
  if (sh.d < v.dealer.length) return { next: { ...sh, d: sh.d + 1 }, delay: sh.d >= 3 ? 2400 : 1100 };
  if (!sh.res) return { next: { ...sh, res: true }, delay: v.dealer.length >= 4 ? 1800 : v.dealer.length ? 800 : 0 };
  return null;
}

function Felt({ W, H, arc, small, high }: { W: number; H: number; arc: number; small: boolean; high: boolean }) {
  const k = 10;
  const shape = (i: number) => {
    const l = i, r = W - i, t = i, b = H - i, top = H * 0.3, c = 3;
    return `M ${(l + c) * k} ${t * k} H ${(r - c) * k} Q ${r * k} ${t * k} ${r * k} ${(t + c) * k} V ${top * k} C ${r * k} ${H * 0.8 * k} ${W * 0.78 * k} ${b * k} ${(W / 2) * k} ${b * k} C ${W * 0.22 * k} ${b * k} ${l * k} ${H * 0.8 * k} ${l * k} ${top * k} V ${(t + c) * k} Q ${l * k} ${t * k} ${(l + c) * k} ${t * k} Z`;
  };
  const curve = (y: number, dip: number, a = 0.2) => `M ${W * a * k} ${y * k} Q ${(W / 2) * k} ${(y + dip) * k} ${W * (1 - a) * k} ${y * k}`;
  return (
    <svg className={`bj-svg ${small ? 'small' : ''}`} viewBox={`0 0 ${W * k} ${H * k}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="bjwood" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor={high ? '#3a3d47' : '#7a4f2b'} /><stop offset=".5" stopColor={high ? '#15161b' : '#3c2413'} /><stop offset="1" stopColor={high ? '#050506' : '#1d1008'} /></linearGradient>
        <linearGradient id="bjpad" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2a2d35" /><stop offset="1" stopColor="#0c0d11" /></linearGradient>
        <radialGradient id="bjfelt" cx=".5" cy=".25" r=".85"><stop offset="0" stopColor={high ? '#8a1f33' : '#1fa56e'} /><stop offset=".55" stopColor={high ? '#4f0d1c' : '#0f6d47'} /><stop offset="1" stopColor={high ? '#1f040a' : '#07402a'} /></radialGradient>
        <pattern id="bjweave" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill="rgba(0,0,0,.22)" /></pattern>
        <path id="bjarc1" d={curve(arc, 7)} /><path id="bjarc2" d={curve(arc + 3.4, 7, 0.26)} /><path id="bjarc3" d={curve(arc + 7, 6.4, 0.3)} />
      </defs>
      <path d={shape(0.6)} fill="url(#bjwood)" />
      <path d={shape(1.5)} fill="url(#bjpad)" />
      <path d={shape(3)} fill="url(#bjfelt)" />
      <path d={shape(3)} fill="url(#bjweave)" />
      <path d={shape(3)} fill="none" stroke={high ? '#d9b04f' : '#052a1b'} strokeWidth={high ? 3 : 5} />
      <path d={shape(4.3)} fill="none" stroke={high ? 'rgba(243,210,122,.75)' : 'rgba(243,210,122,.35)'} strokeWidth="1.6" />
      {high && <path d={shape(5)} fill="none" stroke="rgba(243,210,122,.3)" strokeWidth="1" strokeDasharray="2 7" />}
      <text className="bj-print big"><textPath href="#bjarc1" startOffset="50%" textAnchor="middle">BLACKJACK PAYS 3 TO 2</textPath></text>
      <text className="bj-print"><textPath href="#bjarc2" startOffset="50%" textAnchor="middle">Dealer must stand on all 17s</textPath></text>
      <path d={curve(arc + 7, 6.4, 0.3)} fill="none" stroke={high ? 'rgba(10,10,14,.7)' : 'rgba(176,30,42,.6)'} strokeWidth={small ? 12 : 19} strokeLinecap="round" transform={`translate(0 ${small ? -3 : -4.5})`} />
      <text className="bj-print ins"><textPath href="#bjarc3" startOffset="50%" textAnchor="middle">INSURANCE PAYS 2 TO 1</textPath></text>
    </svg>
  );
}

export default function Blackjack({ api, win, high = false }: { api: CasinoApi; win: (amount: number, label?: string, stake?: number) => void; high?: boolean }) {
  const raw = api.table as BJView;
  const w = api.w!;
  const [shown, setShown] = useState<Shown>(() => full(raw));
  const sh = shown.round === raw.round ? shown : { round: raw.round, d: 0, hole: false, res: false, h: {} };
  const sig = `${raw.round}|${raw.phase}|${raw.dealer.join(',')}|${raw.seats.map((s) => (s ? s.hands.map((x) => x.cards.join(',')).join('/') : '')).join(';')}`;
  const rawRef = useRef(raw); rawRef.current = raw;
  const shRef = useRef(sh); shRef.current = sh;
  const busy = !!step(raw, sh);
  useEffect(() => {
    const st = step(rawRef.current, shRef.current);
    if (!st) return;
    const t = setTimeout(() => setShown(st.next), st.delay);
    return () => clearTimeout(t);
  }, [sig, shown]);
  // what is on the felt right now: only the cards the dealer has got to
  const dealerCards = raw.dealer.slice(0, sh.d).map((c, i) => (i === 1 && !sh.hole ? -1 : c));
  const faceUp = dealerCards.filter((c) => c >= 0);
  const v: BJView = {
    ...raw, dealer: dealerCards, dealerTotal: faceUp.length ? total(faceUp).total : 0,
    seats: raw.seats.map((s, i) => s && ({
      ...s, turn: s.turn && !busy, say: sh.res ? s.say : '',
      hands: s.hands.map((x, k) => {
        const cards = x.cards.slice(0, got(sh, i, k, x.cards.length));
        return { ...x, cards, ...total(cards), result: sh.res ? x.result : '', done: x.done && cards.length === x.cards.length };
      }).filter((x) => x.cards.length > 0),
    })),
  };
  const dealerTurn = raw.phase === 'done' && raw.dealer.length > 0 && !sh.res && !step({ ...raw, phase: 'play' } as BJView, sh);
  const climax = dealerTurn && sh.hole && (sh.d >= 4 || (sh.d === 3 && raw.dealer.length > 3));
  const drawn = dealerTurn && sh.hole && sh.d === raw.dealer.length && sh.d >= 4;
  const now = useNow(api);
  const mobile = useMobile();
  const g = mobile ? GEO.mob : GEO.desk;
  const shoe = { x: g.W * 0.8, y: g.dealer - 1 };
  const from = (x: number, y: number) => ({ ['--fx' as string]: `calc(var(--u) * ${(shoe.x - x).toFixed(2)})`, ['--fy' as string]: `calc(var(--u) * ${(shoe.y - y).toFixed(2)})` });
  const [bet, setBet] = useState(0);
  const [chip, setChip] = useState(high ? 500 : 25);
  const [bar, setBar] = useState(false);
  const [side, setSide] = useState({ pp: 0, t3: 0 });
  // antics bought by anyone at the table: play each one once
  const [live, setLive] = useState<BJView['fx']>([]);
  const played = useRef<Set<number> | null>(null);
  const fxSig = raw.fx.map((f) => f.id).join();
  useEffect(() => {
    const t = api.now();
    if (!played.current) played.current = new Set(raw.fx.filter((f) => t - f.at > 3000).map((f) => f.id));
    for (const f of raw.fx) {
      if (played.current.has(f.id)) continue;
      played.current.add(f.id);
      setLive((l) => [...l, f]);
      setTimeout(() => setLive((l) => l.filter((x) => x.id !== f.id)), f.kind === 'rain' ? 6500 : 4800);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fxSig]);
  const MIN = raw.min;
  const rack = high ? [100, 500, 1000, 5000, 25000] : CHIPS;
  const roster = high ? DEALERS.salon : DEALERS.floor;
  const dealer = roster[Math.floor(raw.round / 12) % roster.length];
  const fired = useRef(0);
  const mine = v.seats.find((s) => s?.me) ?? null;
  const ncards = v.dealer.length + v.seats.reduce((a, s) => a + (s ? s.hands.reduce((x, h) => x + h.cards.length, 0) : 0), 0);
  const heard = useRef(ncards);
  useEffect(() => { if (ncards > heard.current) sfx('card'); heard.current = ncards; }, [ncards]);
  const betting = (v.phase === 'bet' || v.phase === 'done') && !busy;
  const placed = mine?.bet ?? 0;

  // celebrate when a round I played ends in profit
  useEffect(() => {
    if (v.phase !== 'done' || !sh.res || !mine || !mine.hands.length || fired.current === v.round) return;
    fired.current = v.round;
    if (mine.net > 0) win(mine.net, mine.hands.some((h) => h.result === 'Blackjack!') ? 'Blackjack!' : mine.hands[0].result, mine.hands.reduce((a, h) => a + h.bet, 0));
    if (mine.hands.some((h) => h.result === 'Blackjack!')) callout('Blackjack!', 'good'); else if (v.dealerTotal > 21) callout('Dealer busts! Pay the table!', 'good'); else if (v.dealer.length === 2 && v.dealerTotal === 21) callout('Dealer has blackjack', 'bad');
  }, [v.phase, v.round, sh.res, mine, win]);

  const room = Math.max(0, Math.min(BJ_MAX, w.chips));
  const add = (n: number) => { if (betting && !placed && v.seat >= 0) setBet((b) => Math.min(room, b + n)); };
  const sides = side.pp + side.t3;
  const addSide = (k: 'pp' | 't3', c = chip) => { if (betting && !placed && v.seat >= 0) { setSide((s) => ({ ...s, [k]: s[k] + Math.max(0, Math.min(c, w.chips - bet - s.pp - s.t3)) })); sfx('chip'); } };
  const [odds, setOdds] = useState(false);
  const [seatPick, setSeatPick] = useState(false);
  const canMove = !mine?.inHand && !busy;
  const sit = (seat: number) => { if (canMove) api.call({ op: 'sit', seat }).then(() => setSeatPick(false)); };
  const fresh = betting && !placed && (bet > 0 || side.pp + side.t3 > 0); // building the next bet: last hand's chips are cleared away
  /** Where a seat is drawn. On a phone your own seat is large in the middle and everyone else sits small down the two sides, so nothing covers your cards. */
  const place = (i: number) => {
    const xy = (x: number, y: number) => ({ x, y });
    if (!mobile) {
      const sx = (XS[i] / 100) * g.W, sy = g.ys[i];
      const dx = g.W / 2 - sx, dy = g.dealer + 1 - sy, len = Math.hypot(dx, dy);
      const me = !!v.seats[i]?.me, reach = me ? 10.6 : 9.4;
      const cx = sx + (dx / len) * reach, cy = sy + (dy / len) * reach;
      return { mini: false, circ: xy(sx, sy), plate: xy(sx, sy + 4.5), cards: xy(cx, cy), ins: xy(sx + (dx / len) * 4.2, sy + (dy / len) * 4.2), drink: xy(sx + (sx < g.W / 2 ? -4.4 : 4.4), sy + 0.6),
        say: cy - (me ? 6.6 : 5.2) - (i % 2 ? 2.6 : 0), spot: 5, spotY: -1.3, cw: (n: number) => (me ? (n > 2 ? 4 : n > 1 ? 4.8 : 6.4) : n > 2 ? 3 : n > 1 ? 3.6 : 4.6) };
    }
    if (i === v.seat) {
      const x = g.W / 2, y = 48.2;
      return { mini: false, circ: xy(x, y), plate: xy(x, y + 5.4), cards: xy(x, y - 13.2), ins: xy(x, y - 5), drink: xy(x - 15.5, y + 0.4), say: y - 22.5, spot: 9.6, spotY: -1.4, cw: (n: number) => (n > 2 ? 5 : n > 1 ? 6.4 : 9.4) };
    }
    const here = v.seats.map((x, k) => (x && k !== v.seat ? k : -1)).filter((k) => k >= 0);
    const k = here.indexOf(i);
    if (k < 0) return null; // empty seats are not drawn on a phone
    const nl = Math.ceil(here.length / 2), left = k < nl, row = left ? k : k - nl, rows = left ? nl : here.length - nl;
    const x = left ? 8.6 : g.W - 8.6, y = 26 + row * (rows > 3 ? 7.4 : 9.4);
    return { mini: true, circ: xy(x + (left ? 5.6 : -5.6), y - 1.4), plate: xy(x, y + 2.5), cards: xy(x - (left ? 1 : -1), y - 1.6), ins: xy(x, y), drink: xy(x + (left ? 5.6 : -5.6), y + 2.4), say: y - 5.2, spot: 0, spotY: 0, cw: (n: number) => (n > 1 ? 2.5 : 3.5) };
  };
  const deal = (amount: number, sd = side) => { if (amount >= MIN) api.call({ op: 'bet', amount, pp: sd.pp, t3: sd.t3 }).then((r) => { if (r) { setBet(0); setSide({ pp: 0, t3: 0 }); } }); };
  const lastSide = mine?.lastSide ?? { pp: 0, t3: 0 };
  const pct = (x: number, y: number) => ({ left: `${(x / g.W) * 100}%`, top: `${(y / g.H) * 100}%` });
  const turnSeat = v.seats.find((s) => s?.turn);
  const left = v.deadline ? secs(v.deadline, now) : 0;
  const others = v.seats.filter((s) => s && !s.me).length;

  return (
    <>
      <div className="fit">
        <div className={`bj-stage ${high ? 'high' : ''} ${dealerTurn ? 'zoom' : ''} ${climax ? 'climax' : ''}`} style={{ ['--ar' as string]: `${g.W / g.H}`, aspectRatio: `${g.W} / ${g.H}` }}>
          <Felt W={g.W} H={g.H} arc={g.arc} small={mobile} high={high} />
          <Sign name={high ? 'HIGH ROLLER' : 'BLACKJACK'} sub={`${api.tbl > 1 ? `TABLE ${api.tbl} · ` : ''}${high ? `BLACKJACK SALON · ${fmt(MIN)} MIN · NO MAX` : `${MIN} MIN · NO MAX`}`} className="bj-sign" />
          <div className="bj-dealer" style={pct(g.W / 2, 4.4)}><Dealer key={dealer.id} look={dealer} /></div>
          <div className="bj-dealername" style={pct(g.W / 2 + 9.5, 5.2)}><span>Your dealer</span><b>{dealer.name}</b></div>
          {v.tip && <div key={v.tip.at} className="bj-bubble dealer" style={pct(mobile ? g.W / 2 - 12 : g.W / 2 + 21, mobile ? 3 : 4.6)}>Thank you, {v.tip.name}! <i>+{fmt(v.tip.amount)}</i></div>}
          {mobile && <button className="bj-barbtn bj-seatbtn" style={pct(g.W * 0.1, 4)} onClick={() => setSeatPick(true)} title="Choose your seat">💺 {v.seat >= 0 ? v.seat + 1 : '–'}</button>}
          <button className="bj-barbtn" style={pct(g.W * (mobile ? 0.93 : 0.915), mobile ? 4 : 4.6)} onClick={() => setBar(true)} title="Drinks, tips, antics and flair">🍸 <span>Bar &amp; Shop</span></button>
          {live.map((f) => {
            const a = ANTICS[f.kind];
            if (!a) return null;
            if (f.kind === 'rain') return (
              <div key={f.id} className="bj-rain" aria-hidden>
                {Array.from({ length: 44 }, (_, i) => <i key={i} style={{ left: `${(i * 37 + 11) % 100}%`, animationDelay: `${((i * 0.173) % 2.6).toFixed(2)}s`, animationDuration: `${(2.2 + (i % 5) * 0.35).toFixed(2)}s`, fontSize: `calc(var(--u) * ${2.2 + (i % 4) * 0.6})` }}>{i % 7 === 0 ? '💰' : '💵'}</i>)}
                <b>{f.from} makes it rain!</b>
              </div>
            );
            const sx = f.seat >= 0 ? (XS[f.seat] / 100) * g.W : g.W / 2, sy = f.seat >= 0 ? g.ys[f.seat] : g.H;
            return (
              <div key={f.id} className="bj-seat">
                <span className={`bj-throw ${f.kind}`} style={{ ...pct(g.W / 2, 3.4), ['--fx' as string]: `calc(var(--u) * ${(sx - g.W / 2).toFixed(2)})`, ['--fy' as string]: `calc(var(--u) * ${(sy - 3.4).toFixed(2)})` }}>{a.icon}</span>
                {f.kind !== 'rose' && <span className={`bj-splat ${f.kind}`} style={pct(g.W / 2, 3.2)} />}
                {a.dealer && <div className="bj-bubble dealer late" style={pct(mobile ? g.W / 2 - 12 : g.W / 2 + 21, mobile ? 3 : 4.6)}>{a.dealer.replace('{name}', f.from)}</div>}
              </div>
            );
          })}
          <div className="bj-tray" style={pct(g.W / 2, g.dealer - 1.6)}>{(high ? [25000, 5000, 1000, 500, 100, 100, 500, 1000, 5000, 25000] : [1000, 500, 100, 25, 5, 5, 25, 100, 500, 1000]).map((c, i) => <i key={i} className={`c${c}`} />)}</div>
          <div className="bj-shoe" style={pct(g.W * 0.8, g.dealer - 1)} title={`${v.shoeLeft || 311} cards left in the shoe`}><Card c={-1} w="calc(var(--u) * 3)" /><span>{v.shoeLeft || 311}</span></div>
          <div className="bj-discard" style={pct(g.W * 0.3, g.dealer - 1.4)} />
          <div className="bj-drama" aria-hidden />
          <div className="bj-dealerhand" style={{ ...pct(g.W / 2, g.dealer + 5.2), ...from(g.W / 2, g.dealer + 5.2) }}>
            <div className="bj-cards">{v.dealer.map((c, i) => <Card key={`${v.round}-${i}-${c}`} c={c} w={`calc(var(--u) * ${mobile ? 7.6 : 5.4})`} className={i === 1 && c >= 0 ? 'flip-in' : i >= 3 ? 'slam' : 'deal-in'} />)}</div>
            {v.dealer.length > 0 && <span key={v.dealerTotal} className={`bj-total ${dealerTurn ? 'pop' : ''}`}>{v.dealerTotal}{sh.hole && v.dealerTotal > 21 ? ' bust' : ''}</span>}
          </div>
          {climax && !drawn && <div className="bj-callout wait" style={pct(g.W / 2, g.dealer + 11.5)}>Dealer draws…</div>}
          {drawn && <div className={`bj-callout ${v.dealerTotal > 21 ? 'bust' : ''}`} style={pct(g.W / 2, g.dealer + 11.5)}>{v.dealerTotal > 21 ? 'Dealer busts!' : `Dealer makes ${v.dealerTotal}`}</div>}
          {v.shuffled && v.phase !== 'bet' && <div className="bj-note" style={pct(g.W * 0.8, g.dealer + 3.4)}>New shoe</div>}

          {XS.map((_, i) => {
            const s = v.seats[i];
            const P = place(i);
            if (!P) return null;
            const many = s ? s.hands.length : 0;
            const cw = P.cw(many);
            const showBet = s ? (s.me && betting && !placed ? bet : s.hands.length ? 0 : s.bet) : 0;
            const res = sh.d >= 2 && !(s?.me && fresh) ? s?.sideRes : null;
            return (
              <div key={i} className={`bj-seat ${P.mini ? 'mini' : ''} ${s?.me ? 'mine' : ''}`}>
                <button className={`bj-circle ${s?.turn ? 'turn' : ''} ${s?.me ? 'me' : ''} ${s ? '' : 'empty'}`} style={pct(P.circ.x, P.circ.y)} data-spot={s?.me ? 'bj' : undefined}
                  onClick={() => (s?.me ? add(chip) : !s && sit(i))} title={!s && canMove ? 'Sit here' : undefined} aria-label={s?.me ? 'Your betting circle' : s ? `${s.name}'s betting circle` : `Open seat ${i + 1} — sit here`}>
                  <Tok n={showBet} />
                  {/* chips on a finished hand: what it paid, so a losing bet is swept away */}
                  {s && s.hands.length > 0 && !(s.me && fresh) && <Tok n={s.hands.reduce((a, h) => a + (h.result ? h.paid : h.bet), 0)} />}
                </button>
                {s && !P.mini && ([['pp', 'PAIRS', -1], ['t3', '21+3', 1]] as const).map(([key, label, dir]) => {
                  // side bet spots: always there for you, and for anyone else who has chips on them
                  const wait = s.me && betting && !placed ? side[key] : s.side?.[key] ?? 0;
                  const r = res?.[key];
                  if (!s.me && !wait && !r) return null;
                  return (
                    <button key={key} className={`bj-spot ${s.me ? 'me' : ''} ${r ? (r.paid ? 'w' : 'l') : ''}`} style={pct(P.circ.x + dir * P.spot, P.circ.y + P.spotY)} data-spot={s.me ? key : undefined}
                      onClick={() => s.me && addSide(key)} aria-label={`${label} side bet`}>
                      <Tok n={r ? (r.paid ? r.bet : 0) : wait} other={!s.me} />
                      <em>{label}</em>
                      {r && <i>{r.paid ? `${r.label} +${fmt(r.paid - r.bet)}` : '✗'}</i>}
                    </button>
                  );
                })}
                {s && s.ins > 0 && !P.mini && <span className="bj-ins" style={pct(P.ins.x, P.ins.y)}><Tok n={s.ins} /></span>}
                {s ? (
                  <div className={`bj-plate ${s.me ? 'me' : ''} ${s.away ? 'away' : ''} ${s.turn ? 'turn' : ''} ${s.plate}`} style={pct(P.plate.x, P.plate.y)}>
                    <b>{s.plate === 'plate-diamond' ? '💎 ' : ''}{s.icon ? `${s.icon} ` : ''}{s.name}{s.me && !mobile ? ' (you)' : ''}{s.badge && !P.mini ? ` ${s.badge}` : ''}</b>
                    {s.turn && <i className="bj-clock" style={{ width: `${Math.max(0, Math.min(100, ((v.deadline - now) / 25000) * 100))}%` }} />}
                  </div>
                ) : <div className="bj-plate open" style={pct(P.plate.x, P.plate.y)}>{canMove ? 'Sit here' : 'Open seat'}</div>}
                {s?.chair && !P.mini && <span className={`bj-chair ${s.chair}`} style={pct(P.plate.x, P.plate.y + 0.8)} aria-hidden>{s.chair === 'chair-throne' ? <i>👑</i> : null}</span>}
                {s?.drink && DRINKS[s.drink.item] && <span className="bj-drink" style={pct(P.drink.x, P.drink.y)} title={`${DRINKS[s.drink.item].name} — from ${s.drink.from}`}>{DRINKS[s.drink.item].icon}</span>}
                {s?.say && <div key={`${v.round}-say`} className={`bj-bubble ${s.net > 0 ? 'w' : 'l'}`} style={pct(Math.max(11, Math.min(g.W - 11, P.cards.x)), P.say)}>{s.say}</div>}
                {s && s.hands.length > 0 && (
                  <div className={`bj-hands n${Math.min(many, 3)}`} style={{ ...pct(P.cards.x, P.cards.y), ...from(P.cards.x, P.cards.y) }}>
                    {s.hands.map((h, k) => (
                      <div key={k} className={`bj-hand ${s.turn && k === s.active ? 'active' : ''}`}>
                        <div className="bj-cards">{h.cards.map((c, q) => <Card key={`${v.round}-${q}-${c}`} c={c} w={`calc(var(--u) * ${cw})`} className="deal-in" style={h.doubled && q === 2 ? { ['--rest' as string]: 'rotate(90deg) translateX(14%)', transform: 'rotate(90deg) translateX(14%)' } : undefined} />)}</div>
                        <span className="bj-total">{h.soft && h.total < 21 && !h.done ? `${h.total - 10}/${h.total}` : h.total}</span>
                        {h.result && <span className={`bj-res ${h.paid > h.bet ? 'w' : h.paid === h.bet ? 'p' : 'l'}`}>{h.result}{h.paid > h.bet ? ` +${fmt(h.paid - h.bet)}` : ''}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {v.seat >= 0 && betting && !placed && !bet && !(mobile && mine && mine.hands.length > 0) && <div className="bj-hint" style={pct(place(v.seat)!.circ.x, place(v.seat)!.circ.y - (mobile ? 5 : 3.8))}>Drag or tap chips here</div>}
        </div>
      </div>

      {seatPick && createPortal(
        <div className="atm-back" onClick={() => setSeatPick(false)}>
          <div className="pcard seatpick" role="dialog" aria-label="Choose your seat" onClick={(e) => e.stopPropagation()}>
            <h3>Choose your seat</h3>
            <p className="muted small0">Cards are dealt from the right-hand seat to the left, so seat 7 acts first and seat 1 acts last.{canMove ? '' : ' You can move once this hand is over.'}</p>
            <div className="seatpick-row">{v.seats.map((s, i) => (
              <button key={i} className={s?.me ? 'me' : s ? 'taken' : ''} disabled={!!s || !canMove} onClick={() => sit(i)}><b>{i + 1}</b><span>{s ? (s.me ? 'You' : s.name) : 'Open'}</span></button>
            ))}</div>
            <button className="btn ghost wide" onClick={() => setSeatPick(false)}>Close</button>
          </div>
        </div>, document.body)}
      {odds && createPortal(
        <div className="atm-back" onClick={() => setOdds(false)}>
          <div className="pcard sideodds" role="dialog" aria-label="Side bet odds" onClick={(e) => e.stopPropagation()}>
            <h3>Side bets</h3>
            <p className="muted small0">Put chips on the small <b>PAIRS</b> or <b>21+3</b> spot next to your betting circle before the deal (tap the spot, or drag a chip onto it). They are paid as soon as the cards are out, whatever happens to your hand.</p>
            <h4>Pairs <span className="muted">— your first two cards</span></h4>
            <table><tbody>{PP_PAYS.map(([l, x]) => <tr key={l}><td>{l}<i>{l === 'Perfect pair' ? 'same rank, same suit' : l === 'Colored pair' ? 'same rank, same colour' : 'same rank, red and black'}</i></td><td>{x} to 1</td></tr>)}</tbody></table>
            <h4>21+3 <span className="muted">— your two cards and the dealer’s up card</span></h4>
            <table><tbody>{T3_PAYS.map(([l, x]) => <tr key={l}><td>{l}<i>{l === 'Suited trips' ? 'three identical cards' : l === 'Straight flush' ? 'in a row, same suit' : l === 'Three of a kind' ? 'same rank' : l === 'Straight' ? 'three in a row' : 'same suit'}</i></td><td>{x} to 1</td></tr>)}</tbody></table>
            <button className="btn gold wide" onClick={() => setOdds(false)}>Got it</button>
          </div>
        </div>, document.body)}
      {bar && <Bar api={api} people={v.seats.filter((x) => x && (x.me || !x.away)).map((x) => ({ id: x!.id, name: x!.name, icon: x!.icon, me: x!.me }))} high={high} dealer={dealer.name} onClose={() => setBar(false)} />}
      <div className="actions">
        {v.seat < 0 ? <div className="waiting">Every seat is taken — you are watching. A seat opens as soon as someone leaves.</div>
          : busy && raw.phase !== 'bet' ? <div className="waiting">{dealerTurn ? (climax ? 'Dealer draws…' : 'Dealer plays…') : raw.phase === 'done' && sh.hole ? 'Paying the table…' : 'Dealing…'}</div>
          : v.phase === 'insurance' ? (v.can.insurance ? (
            <div className="act-row">
              <button className="btn call" onClick={() => api.call({ op: 'insurance', take: true })}>Insurance ({fmt(Math.floor((mine?.hands[0]?.bet ?? 0) / 2))})</button>
              <button className="btn fold" onClick={() => api.call({ op: 'insurance', take: false })}>No insurance</button>
              <span className="clock">{left}s</span>
            </div>
          ) : <div className="waiting">Dealer shows an ace — insurance is open ({left}s)</div>)
          : v.phase === 'play' ? (mine?.turn ? (
            <div className="act-row">
              <button className="btn call" onClick={() => api.call({ op: 'play', move: 'hit' })}>Hit</button>
              <button className="btn fold" onClick={() => api.call({ op: 'play', move: 'stand' })}>Stand</button>
              {v.can.double && <button className="btn raise" onClick={() => api.call({ op: 'play', move: 'double' })}>Double</button>}
              {v.can.split && <button className="btn raise" onClick={() => api.call({ op: 'play', move: 'split' })}>Split</button>}
              {v.can.surrender && <button className="btn ghost" onClick={() => api.call({ op: 'play', move: 'surrender' })}>Surrender</button>}
              <span className={`clock ${left <= 5 ? 'low' : ''}`}>{left}s</span>
            </div>
          ) : <div className="waiting">{turnSeat ? `${turnSeat.name} is playing… (${left}s)` : 'Dealer plays…'}</div>)
          : placed ? (
            <div className="bet-row">
              <span className="waiting inline">Bet {fmt(placed)} is down — {v.deadline ? `dealing in ${left}s, waiting for the other players` : 'dealing…'}</span>
              <button className="btn ghost" onClick={() => api.call({ op: 'unbet' })}>Take it back</button>
            </div>
          ) : (
            <div className="bet-row">
              <DragChips value={chip} min={MIN} onChange={(c) => { setChip(c); if (!rack.includes(c) && betting && !placed && v.seat >= 0) setBet(Math.min(room, c)); }} chips={rack} onDrop={(spot, c) => { if (spot === 'bj') add(c); else if (spot === 'pp' || spot === 't3') addSide(spot, c); }} />
              <button className="btn ghost" disabled={!bet && !sides} onClick={() => { setBet(0); setSide({ pp: 0, t3: 0 }); }}>Clear</button>
              <button className="btn ghost" disabled={!bet} onClick={() => setBet(Math.min(room, bet * 2))}>2×</button>
              <button className="btn ghost sidebet" onClick={() => setOdds(true)}>Side bets <b>ⓘ</b></button>
              <button className="btn ghost" disabled={Math.max(MIN, v.lastBet) + lastSide.pp + lastSide.t3 > room} onClick={() => deal(Math.max(MIN, v.lastBet), lastSide)}>Rebet {fmt(Math.max(MIN, v.lastBet) + lastSide.pp + lastSide.t3)}</button>
              {v.phase === 'done' && mine && mine.hands.length > 0 && <span className={`res-note ${mine.net > 0 ? 'good' : mine.net < 0 ? 'bad' : ''}`}>{mine.net > 0 ? `Won ${fmt(mine.net)}` : mine.net < 0 ? `Lost ${fmt(-mine.net)}` : 'Push'}{mine.insPaid > 0 ? ' · insurance paid' : ''}</span>}
              <span className="bet-amt">{others > 0 && v.deadline ? `Dealing in ${left}s · ` : ''}Bet <b>{fmt(bet)}</b>{sides ? <> + side <b>{fmt(sides)}</b></> : null}</span>
              <button className="btn gold deal" disabled={bet < MIN || bet + sides > w.chips} onClick={() => deal(bet)}>Deal</button>
            </div>
          )}
      </div>
    </>
  );
}
