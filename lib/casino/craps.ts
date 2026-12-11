// Bank craps with standard Las Vegas rules and payouts. The same engine drives the felt table and bubble craps.
// - Pass / Don't Pass (bar 12), Come / Don't Come, 3x-4x-5x odds (lay up to 6x)
// - Place bets pay 9:5, 7:5, 7:6 and are off on the come-out roll
// - Come odds are off on the come-out roll; don't-come odds always work
// - Field pays double on 2, triple on 12; hardways always work
// - Fractions of a chip are not paid (winnings round down, as at a real table)
export interface PointBet { flat: number; odds: number }
export interface CrapsState {
  point: number;
  pass: number; passOdds: number;
  dont: number; dontOdds: number;
  come: number; dontCome: number;
  comePts: Record<string, PointBet>;
  dcPts: Record<string, PointBet>;
  place: Record<string, number>;
  hard: Record<string, number>;
  field: number;
  props: Record<string, number>;
  history: [number, number][];
  rolls: number;
  side?: Sides;
}
/** Long-shot side bets. Fire: how many different points the shooter makes before sevening out.
 *  All Small (2-6), All Tall (8-12) and Make 'Em All: roll every one of those numbers before a seven. */
export interface SideBet { a: number; hit: number[]; n: number }
export type SideKind = 'fire' | 'small' | 'tall' | 'all';
export type Sides = Partial<Record<SideKind, SideBet>>;
export const SIDE_NAMES: Record<SideKind, string> = { fire: 'Fire bet', small: 'All Small', tall: 'All Tall', all: "Make 'Em All" };
export const SIDE_NEED: Record<Exclude<SideKind, 'fire'>, number[]> = { small: [2, 3, 4, 5, 6], tall: [8, 9, 10, 11, 12], all: [2, 3, 4, 5, 6, 8, 9, 10, 11, 12] };
export const SIDE_PAYS: Record<Exclude<SideKind, 'fire'>, number> = { small: 34, tall: 34, all: 175 };
/** Fire bet pays (to 1) for 4, 5 and 6 different points made. */
export const FIRE_PAYS: Record<number, number> = { 4: 24, 5: 249, 6: 999 };
const isSide = (k: string): k is SideKind => k === 'fire' || k === 'small' || k === 'tall' || k === 'all';
export interface CrapsEvent { spot: string; text: string; delta: number; stake: number }

export const POINTS = [4, 5, 6, 8, 9, 10];
export const PROPS: Record<string, { name: string; pays: number; wins: number[] }> = {
  any7: { name: 'Any Seven', pays: 4, wins: [7] },
  anyCraps: { name: 'Any Craps', pays: 7, wins: [2, 3, 12] },
  yo: { name: 'Yo (11)', pays: 15, wins: [11] },
  three: { name: 'Ace-Deuce (3)', pays: 15, wins: [3] },
  two: { name: 'Snake Eyes (2)', pays: 30, wins: [2] },
  twelve: { name: 'Boxcars (12)', pays: 30, wins: [12] },
};
export const CRAPS_MAX = Infinity; // no table maximum; odds are still limited to 3-4-5× the flat bet

export const newCraps = (): CrapsState => ({
  point: 0, pass: 0, passOdds: 0, dont: 0, dontOdds: 0, come: 0, dontCome: 0, comePts: {}, dcPts: {},
  place: {}, hard: {}, field: 0, props: {}, history: [], rolls: 0,
});

const oddsMult = (n: number) => (n === 4 || n === 10 ? 3 : n === 5 || n === 9 ? 4 : 5);
export const oddsWin = (n: number, a: number) => Math.floor(n === 4 || n === 10 ? a * 2 : n === 5 || n === 9 ? (a * 3) / 2 : (a * 6) / 5);
export const layWin = (n: number, a: number) => Math.floor(n === 4 || n === 10 ? a / 2 : n === 5 || n === 9 ? (a * 2) / 3 : (a * 5) / 6);
export const placeWin = (n: number, a: number) => Math.floor(n === 4 || n === 10 ? (a * 9) / 5 : n === 5 || n === 9 ? (a * 7) / 5 : (a * 7) / 6);
export const hardWin = (n: number, a: number) => a * (n === 4 || n === 10 ? 7 : 9);

export function tableTotal(s: CrapsState): number {
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const pts = (o: Record<string, PointBet>) => Object.values(o).reduce((a, b) => a + b.flat + b.odds, 0);
  const side = Object.values(s.side || {}).reduce((a, b) => a + (b?.a || 0), 0);
  return s.pass + s.passOdds + s.dont + s.dontOdds + s.come + s.dontCome + pts(s.comePts) + pts(s.dcPts) + sum(s.place) + sum(s.hard) + s.field + sum(s.props) + side;
}

/** Put chips on a spot. Returns the chip-balance change (negative). Spot ids: pass, dont, passOdds, dontOdds,
 *  come, dontCome, comeOdds:N, dcOdds:N, place:N, hard:N, field, any7, anyCraps, yo, three, two, twelve. */
export function bet(s: CrapsState, spot: string, amt: number, chips: number): number {
  amt = Math.floor(amt);
  if (!(amt >= 1)) throw new Error('Pick a chip first');
  if (amt > chips) throw new Error('Not enough chips');
  const [kind, arg] = spot.split(':');
  const n = Number(arg);
  const cap = (cur: number, max: number, what: string) => { if (cur + amt > max) throw new Error(`${what} maximum is ${max}`); };
  switch (kind) {
    case 'pass':
      if (s.point) throw new Error('Pass line bets go down before the come-out roll');
      cap(s.pass, CRAPS_MAX, 'Pass line'); s.pass += amt; break;
    case 'dont':
      if (s.point) throw new Error("Don't pass bets go down before the come-out roll");
      cap(s.dont, CRAPS_MAX, "Don't pass"); s.dont += amt; break;
    case 'passOdds':
      if (!s.point || !s.pass) throw new Error('Odds need a pass line bet and a point');
      cap(s.passOdds, s.pass * oddsMult(s.point), `Odds on ${s.point}`); s.passOdds += amt; break;
    case 'dontOdds':
      if (!s.point || !s.dont) throw new Error("Laying odds needs a don't pass bet and a point");
      cap(s.dontOdds, s.dont * 6, 'Lay odds'); s.dontOdds += amt; break;
    case 'come':
      if (!s.point) throw new Error('Come bets open once a point is set');
      cap(s.come, CRAPS_MAX, 'Come'); s.come += amt; break;
    case 'dontCome':
      if (!s.point) throw new Error("Don't come bets open once a point is set");
      cap(s.dontCome, CRAPS_MAX, "Don't come"); s.dontCome += amt; break;
    case 'comeOdds': {
      const b = s.comePts[n];
      if (!b) throw new Error('No come bet on that number');
      cap(b.odds, b.flat * oddsMult(n), `Odds on ${n}`); b.odds += amt; break;
    }
    case 'dcOdds': {
      const b = s.dcPts[n];
      if (!b) throw new Error("No don't come bet on that number");
      cap(b.odds, b.flat * 6, 'Lay odds'); b.odds += amt; break;
    }
    case 'place':
      if (!POINTS.includes(n)) throw new Error('Unknown number');
      cap(s.place[n] || 0, CRAPS_MAX, `Place ${n}`); s.place[n] = (s.place[n] || 0) + amt; break;
    case 'hard':
      if (![4, 6, 8, 10].includes(n)) throw new Error('Unknown hardway');
      cap(s.hard[n] || 0, CRAPS_MAX, `Hard ${n}`); s.hard[n] = (s.hard[n] || 0) + amt; break;
    case 'field': cap(s.field, CRAPS_MAX, 'Field'); s.field += amt; break;
    case 'fire': case 'small': case 'tall': case 'all': {
      const sd = (s.side ??= {});
      if (sd[kind]) throw new Error(`Your ${SIDE_NAMES[kind]} is already working`);
      if (kind === 'fire' && s.point) throw new Error('The Fire bet goes down before a come-out roll');
      sd[kind] = { a: amt, hit: [], n: 0 };
      break;
    }
    default:
      if (!PROPS[kind]) throw new Error('Unknown bet');
      cap(s.props[kind] || 0, CRAPS_MAX, PROPS[kind].name); s.props[kind] = (s.props[kind] || 0) + amt;
  }
  return -amt;
}

/** Take a bet down. Pass and come bets are contracts once they have a point and cannot be removed. */
export function remove(s: CrapsState, spot: string): number {
  const [kind, arg] = spot.split(':');
  const n = Number(arg);
  let back = 0;
  switch (kind) {
    case 'pass': if (s.point) throw new Error('The pass line bet stays until it wins or loses'); back = s.pass; s.pass = 0; break;
    case 'dont': back = s.dont + s.dontOdds; s.dont = 0; s.dontOdds = 0; break;
    case 'passOdds': back = s.passOdds; s.passOdds = 0; break;
    case 'dontOdds': back = s.dontOdds; s.dontOdds = 0; break;
    case 'come': back = s.come; s.come = 0; break;
    case 'dontCome': back = s.dontCome; s.dontCome = 0; break;
    case 'comeOdds': if (s.comePts[n]) { back = s.comePts[n].odds; s.comePts[n].odds = 0; } break;
    case 'dcOdds': if (s.dcPts[n]) { back = s.dcPts[n].odds; s.dcPts[n].odds = 0; } break;
    case 'dc': if (s.dcPts[n]) { back = s.dcPts[n].flat + s.dcPts[n].odds; delete s.dcPts[n]; } break;
    case 'place': back = s.place[n] || 0; delete s.place[n]; break;
    case 'hard': back = s.hard[n] || 0; delete s.hard[n]; break;
    case 'field': back = s.field; s.field = 0; break;
    default:
      if (isSide(kind)) {
        const b = s.side?.[kind];
        if (b) { if (b.n) throw new Error(`${SIDE_NAMES[kind]} stays up once the dice have rolled`); back = b.a; delete s.side![kind]; }
      } else if (PROPS[kind]) { back = s.props[kind] || 0; delete s.props[kind]; } else throw new Error('Unknown bet');
  }
  return back;
}

/** Resolve one roll. Returns chips returned to the player's rack and a description of every bet that moved. */
export function roll(s: CrapsState, d1: number, d2: number): { back: number; events: CrapsEvent[]; text: string } {
  const t = d1 + d2;
  const hardRoll = d1 === d2;
  const comeOut = s.point === 0;
  const ev: CrapsEvent[] = [];
  let back = 0;
  const win = (spot: string, text: string, stake: number, profit: number) => { back += stake + profit; ev.push({ spot, text, delta: profit, stake }); };
  const lose = (spot: string, text: string, stake: number) => ev.push({ spot, text, delta: -stake, stake });
  const push = (spot: string, text: string, stake: number) => { back += stake; ev.push({ spot, text, delta: 0, stake }); };

  // one-roll bets
  if (s.field) {
    if ([3, 4, 9, 10, 11].includes(t)) win('field', 'Field wins', s.field, s.field);
    else if (t === 2) win('field', 'Field pays double', s.field, s.field * 2);
    else if (t === 12) win('field', 'Field pays triple', s.field, s.field * 3);
    else lose('field', 'Field loses', s.field);
    s.field = 0;
  }
  for (const [k, a] of Object.entries(s.props)) {
    if (PROPS[k].wins.includes(t)) win(k, `${PROPS[k].name} wins`, a, a * PROPS[k].pays);
    else lose(k, `${PROPS[k].name} loses`, a);
  }
  s.props = {};
  // hardways
  for (const [k, a] of Object.entries(s.hard)) {
    const n = Number(k);
    if (t === n && hardRoll) { win(`hard:${n}`, `Hard ${n} wins`, a, hardWin(n, a)); delete s.hard[k]; }
    else if (t === 7 || t === n) { lose(`hard:${n}`, `Hard ${n} loses`, a); delete s.hard[k]; }
  }
  // come bets that already have a number
  for (const [k, b] of Object.entries(s.comePts)) {
    const n = Number(k);
    if (t === n) {
      win(`come:${n}`, `Come ${n} wins`, b.flat, b.flat);
      if (b.odds) { if (comeOut) push(`comeOdds:${n}`, `Come odds on ${n} off (returned)`, b.odds); else win(`comeOdds:${n}`, `Come odds on ${n} win`, b.odds, oddsWin(n, b.odds)); }
      delete s.comePts[k];
    } else if (t === 7) {
      lose(`come:${n}`, `Come ${n} loses`, b.flat);
      if (b.odds) { if (comeOut) push(`comeOdds:${n}`, `Come odds on ${n} off (returned)`, b.odds); else lose(`comeOdds:${n}`, `Come odds on ${n} lose`, b.odds); }
      delete s.comePts[k];
    }
  }
  for (const [k, b] of Object.entries(s.dcPts)) {
    const n = Number(k);
    if (t === 7) {
      win(`dc:${n}`, `Don't come ${n} wins`, b.flat, b.flat);
      if (b.odds) win(`dcOdds:${n}`, `Lay odds on ${n} win`, b.odds, layWin(n, b.odds));
      delete s.dcPts[k];
    } else if (t === n) { lose(`dc:${n}`, `Don't come ${n} loses`, b.flat + b.odds); delete s.dcPts[k]; }
  }
  // place bets work only when a point is on
  if (!comeOut) {
    for (const [k, a] of Object.entries(s.place)) {
      const n = Number(k);
      if (t === n) { back += placeWin(n, a); ev.push({ spot: `place:${n}`, text: `Place ${n} wins`, delta: placeWin(n, a), stake: a }); }
      else if (t === 7) { lose(`place:${n}`, `Place ${n} loses`, a); delete s.place[k]; }
    }
  }
  // bets in the come / don't come boxes
  if (s.come) {
    if (t === 7 || t === 11) win('come', 'Come wins', s.come, s.come);
    else if (t === 2 || t === 3 || t === 12) lose('come', 'Come loses (craps)', s.come);
    else { const b = (s.comePts[t] ??= { flat: 0, odds: 0 }); b.flat += s.come; ev.push({ spot: 'come', text: `Come bet moves to ${t}`, delta: 0, stake: 0 }); }
    s.come = 0;
  }
  if (s.dontCome) {
    if (t === 2 || t === 3) win('dontCome', "Don't come wins", s.dontCome, s.dontCome);
    else if (t === 12) push('dontCome', "Don't come pushes on 12", s.dontCome);
    else if (t === 7 || t === 11) lose('dontCome', "Don't come loses", s.dontCome);
    else { const b = (s.dcPts[t] ??= { flat: 0, odds: 0 }); b.flat += s.dontCome; ev.push({ spot: 'dontCome', text: `Don't come moves behind ${t}`, delta: 0, stake: 0 }); }
    s.dontCome = 0;
  }
  // long shots: all small / all tall / make 'em all lose on any seven
  for (const k of ['small', 'tall', 'all'] as const) {
    const b = s.side?.[k];
    if (!b) continue;
    b.n++;
    if (t === 7) { lose(k, `${SIDE_NAMES[k]} loses`, b.a); delete s.side![k]; continue; }
    if (SIDE_NEED[k].includes(t) && !b.hit.includes(t)) b.hit.push(t);
    if (b.hit.length === SIDE_NEED[k].length) { win(k, `${SIDE_NAMES[k]} — every number rolled!`, b.a, b.a * SIDE_PAYS[k]); delete s.side![k]; }
  }
  const fire = s.side?.fire;
  if (fire) {
    fire.n++;
    if (!comeOut && t === s.point && !fire.hit.includes(t)) {
      fire.hit.push(t);
      if (fire.hit.length === 6) { win('fire', 'Fire bet — all six points!', fire.a, fire.a * FIRE_PAYS[6]); delete s.side!.fire; }
      else ev.push({ spot: 'fire', text: `Fire bet: ${fire.hit.length} point${fire.hit.length > 1 ? 's' : ''} made`, delta: 0, stake: 0 });
    } else if (!comeOut && t === 7) {
      const pays = FIRE_PAYS[fire.hit.length];
      if (pays) win('fire', `Fire bet pays for ${fire.hit.length} points`, fire.a, fire.a * pays); else lose('fire', 'Fire bet loses', fire.a);
      delete s.side!.fire;
    }
  }
  // the line
  let text: string;
  if (comeOut) {
    if (t === 7 || t === 11) {
      text = t === 7 ? 'Seven — front line winner!' : 'Yo-leven — front line winner!';
      if (s.pass) { win('pass', 'Pass line wins', s.pass, s.pass); s.pass = 0; }
      if (s.dont) { lose('dont', "Don't pass loses", s.dont); s.dont = 0; }
    } else if (t === 2 || t === 3 || t === 12) {
      text = `Craps ${t} — line away`;
      if (s.pass) { lose('pass', 'Pass line loses', s.pass); s.pass = 0; }
      if (s.dont) { if (t === 12) ev.push({ spot: 'dont', text: "Don't pass bars 12 (push)", delta: 0, stake: 0 }); else { win('dont', "Don't pass wins", s.dont, s.dont); s.dont = 0; } }
    } else { s.point = t; text = `The point is ${t}${hardRoll ? ' the hard way' : ''}`; }
  } else if (t === s.point) {
    text = `${t} — winner! Pay the line`;
    if (s.pass) { win('pass', 'Pass line wins', s.pass, s.pass); if (s.passOdds) win('passOdds', 'Pass odds win', s.passOdds, oddsWin(t, s.passOdds)); }
    if (s.dont) lose('dont', "Don't pass loses", s.dont + s.dontOdds);
    s.pass = s.passOdds = s.dont = s.dontOdds = 0; s.point = 0;
  } else if (t === 7) {
    text = 'Seven out — line away';
    if (s.pass) lose('pass', 'Pass line loses', s.pass + s.passOdds);
    if (s.dont) { win('dont', "Don't pass wins", s.dont, s.dont); if (s.dontOdds) win('dontOdds', 'Lay odds win', s.dontOdds, layWin(s.point, s.dontOdds)); }
    s.pass = s.passOdds = s.dont = s.dontOdds = 0; s.point = 0;
  } else text = `${t}${hardRoll ? ' the hard way' : t === 11 ? ' — yo' : ''}`;
  s.history.push([d1, d2]);
  if (s.history.length > 20) s.history.shift();
  s.rolls++;
  return { back, events: ev, text };
}
