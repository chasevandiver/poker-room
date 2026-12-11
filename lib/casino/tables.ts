// Shared casino tables. Everyone in a room sits at the same blackjack, roulette and craps tables:
// one shoe, one wheel, one pair of dice. Each player's chip movements are kept in a running ledger on
// the table (net + tally) and copied into their bankroll exactly once (see wallet.ts).
import { randomBytes, randomInt } from 'crypto';
import * as bj from './blackjack';
import * as craps from './craps';
import { spotMap, type Wheel } from './roulette';
import * as crash from './crash';
import * as race from './race';
import { ANTICS, BJ_HIGH_MIN, DRINKS, DRINK_MS } from './games';

export type Kind = 'bj' | 'roulette' | 'craps' | 'bubble' | 'crash' | 'race';
export interface Tally { played: number; won: number; lost: number; push: number; wagered: number; returned: number; bigWin: number; bigLoss: number }
export const blankTally = (): Tally => ({ played: 0, won: 0, lost: 0, push: 0, wagered: 0, returned: 0, bigWin: 0, bigLoss: 0 });

export interface Profile { rx?: [string, string]; icon?: string; chair?: string; plate?: string; badge?: string; pcol?: number }
export interface TableFx { id: number; kind: string; from: string; seat: number; at: number }
interface Base extends Profile { ep: string; name: string; seen: number; net: number; st: Tally; drink?: { item: string; from: string; at: number }; hot?: number; cold?: number; rigId?: string; col?: number }
/** A streak granted by the room owner: the player's next `n` decided rounds at this table are wins (losses when `n` is negative). */
export interface Grant { id: string; n: number }
interface RMember extends Base { bets: Record<string, number>; ready: boolean; last?: { round: number; result: number; staked: number; back: number; wins: Record<string, number> } }
interface CMember extends Base { s: craps.CrapsState; ready: boolean; last?: { rollNo: number; events: craps.CrapsEvent[]; net: number } }
interface BMember extends Base { seat: number; box: bj.BJBox }
interface XMember extends Base { bet: number; auto: number; out: number; last?: { round: number; bet: number; out: number; point: number } }
interface HMember extends Base { bets: Record<string, number>; ready: boolean; last?: { round: number; staked: number; back: number; wins: Record<string, number> } }

interface Social { tip?: { name: string; amount: number; at: number }; fx?: TableFx[]; fxN?: number }
interface RTable extends Social { kind: 'roulette'; wheel: Wheel; phase: 'bet' | 'spin'; round: number; deadline: number; spunAt: number; result: number; history: number[]; members: Record<string, RMember> }
interface CTable extends Social { kind: 'craps' | 'bubble'; ref: craps.CrapsState; rollNo: number; dice: [number, number]; text: string; shooter: string | null; deadline: number; rolledAt: number; streak?: number; history: [number, number][]; members: Record<string, CMember> }
interface BTable extends Social { kind: 'bj'; high?: boolean; core: bj.BJCore; deadline: number; doneAt: number; recorded: boolean; members: Record<string, BMember> }
/** Crash: `point` and `bustAt` stay on the server until the round is over. */
interface XTable extends Social { kind: 'crash'; phase: 'bet' | 'fly' | 'bust'; round: number; betUntil: number; startAt: number; point: number; bustAt: number; bustedAt: number; history: number[]; members: Record<string, XMember> }
interface HTable extends Social { kind: 'race'; phase: 'bet' | 'run' | 'done'; round: number; deadline: number; startAt: number; endAt: number; track: race.Track; horses: race.Horse[]; order: number[]; times: number[]; history: { no: number; name: string; silk: string; win: number }[]; members: Record<string, HMember> }
export type CasinoTable = RTable | CTable | BTable | XTable | HTable;
const rnd = () => randomInt(2 ** 30) / 2 ** 30;
const RACE_BET_MS = 25000, RACE_SHOW_MS = 8000;

const rng = (n: number) => randomInt(n);
const ACTIVE_MS = 15000; // a player who has not been heard from for this long is treated as away
const PURGE_MS = 3 * 24 * 3600 * 1000;
export const SPIN_MS = 7000; // wheel spin, bets are paid when it ends
const BET_CLOCK = 20000; // with two or more players betting, the wheel / dice go on a clock
const BJ_BET_CLOCK = 15000;
const BJ_TURN = 25000;
const BJ_INS = 12000;
const ROLL_GAP = 1600;
const CRAPS_ABSENT = 5 * 60000;

const active = (m: Base, now: number) => now - m.seen < ACTIVE_MS;
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
function record(m: Base, wagered: number, returned: number) {
  const s = m.st, net = returned - wagered;
  s.played++; s.wagered += wagered; s.returned += returned;
  if (net > 0) { s.won++; s.bigWin = Math.max(s.bigWin, net); } else if (net < 0) { s.lost++; s.bigLoss = Math.max(s.bigLoss, -net); } else s.push++;
}

export function newTable(kind: Kind, wheel: Wheel, high = false): CasinoTable {
  if (kind === 'roulette') return { kind, wheel, phase: 'bet', round: 1, deadline: 0, spunAt: 0, result: -1, history: [], members: {} };
  if (kind === 'bj') return { kind, high, core: bj.newCore(), deadline: 0, doneAt: 0, recorded: true, members: {} };
  if (kind === 'crash') return { kind, phase: 'bet', round: 1, betUntil: 0, startAt: 0, point: 1, bustAt: 0, bustedAt: 0, history: [], members: {} };
  if (kind === 'race') return { kind, phase: 'bet', round: 1, deadline: 0, startAt: 0, endAt: 0, ...race.newRace(rnd), order: [], times: [], history: [], members: {} };
  return { kind, ref: craps.newCraps(), rollNo: 0, dice: [3, 4], text: '', shooter: null, deadline: 0, rolledAt: 0, history: [], members: {} };
}

/** Chips a player currently has riding on the table. */
export function stake(t: CasinoTable, id: string): number {
  const m = t.members[id];
  if (!m) return 0;
  if (t.kind === 'roulette' || t.kind === 'race') return sum((m as RMember).bets);
  if (t.kind === 'crash') { const x = m as XMember; return x.out ? 0 : x.bet; }
  if (t.kind === 'bj') { const b = (m as BMember).box; return b.inHand ? b.hands.reduce((a, h) => a + h.bet, 0) + Math.max(0, b.ins) : b.bet + sideOf(b); }
  return craps.tableTotal((m as CMember).s);
}
const sideOf = (b: bj.BJBox) => (b.side?.pp || 0) + (b.side?.t3 || 0);
export const ledger = (t: CasinoTable, id: string): Base | undefined => t.members[id];
/** Can this player sit at this blackjack table (they already do, or a seat is free)? */
export function bjHasRoom(t: CasinoTable | null, id: string): boolean {
  if (!t || t.kind !== 'bj') return true;
  return (t.members[id]?.seat ?? -1) >= 0 || Object.values(t.members).filter((m) => m.seat >= 0).length < bj.BJ_SEATS;
}
export const bjSeated = (t: CasinoTable | null, id: string) => !!t && t.kind === 'bj' && (t.members[id]?.seat ?? -1) >= 0;

/** Make sure the caller is at the table and mark them as present. Returns true when the table changed. */
export function touch(t: CasinoTable, id: string, name: string, now: number, prof: Profile = {}, grant?: Grant): boolean {
  let ch = false;
  let m = t.members[id] as Base | undefined;
  if (m && now - m.seen > PURGE_MS) { delete t.members[id]; m = undefined; }
  if (!m) {
    const base: Base = { ep: randomBytes(5).toString('base64url'), name, seen: now, net: 0, st: blankTally() };
    if (t.kind === 'roulette' || t.kind === 'race') t.members[id] = { ...base, bets: {}, ready: false };
    else if (t.kind === 'crash') t.members[id] = { ...base, bet: 0, auto: 0, out: 0 };
    else if (t.kind === 'bj') t.members[id] = { ...base, seat: -1, box: bj.newBox() };
    else { const s = craps.newCraps(); s.point = t.ref.point; t.members[id] = { ...base, s, ready: false }; }
    m = t.members[id];
    ch = true;
  }
  if (m.name !== name) { m.name = name; ch = true; }
  if (prof.pcol != null ? m.col !== prof.pcol : m.col == null || m.col >= 8) { // a chip colour of their own (or the one they unlocked), so everyone can see whose bet is whose
    const used = new Set(Object.values(t.members).map((x) => (x as Base).col));
    m.col = prof.pcol ?? [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !used.has(c)) ?? Object.keys(t.members).length % 8;
    ch = true;
  }
  if ((m.icon || '') !== (prof.icon || '')) { m.icon = prof.icon || undefined; ch = true; }
  if ((m.chair || '') !== (prof.chair || '')) { m.chair = prof.chair || undefined; ch = true; }
  if ((m.plate || '') !== (prof.plate || '')) { m.plate = prof.plate || undefined; ch = true; }
  if ((m.badge || '') !== (prof.badge || '')) { m.badge = prof.badge || undefined; ch = true; }
  if ((m.rx || []).join('\n') !== (prof.rx || []).join('\n')) { m.rx = prof.rx; ch = true; }
  if (now - m.seen > 4000) { m.seen = now; ch = true; }
  if (grant && m.rigId !== grant.id) { m.rigId = grant.id; m.hot = Math.max(0, grant.n); m.cold = Math.max(0, -grant.n); ch = true; }
  if (t.kind === 'bj') {
    const me = m as BMember;
    if (me.seat < 0) {
      const taken = new Set(Object.values(t.members).map((x) => x.seat));
      // fill from the middle of the table outwards, as players naturally do
      for (const s of [3, 2, 4, 1, 5, 0, 6]) if (!taken.has(s)) { me.seat = s; ch = true; break; }
    }
  }
  return ch;
}

/** Advance clocks: spin the wheel, roll the dice, deal the cards. Returns true when the table changed. */
export function tick(t: CasinoTable, now: number): boolean {
  let ch = false;
  for (const [id, m] of Object.entries(t.members)) if (now - m.seen > PURGE_MS && stake(t, id) === 0) { delete t.members[id]; ch = true; }
  if (t.kind === 'roulette') return rouletteTick(t, now) || ch;
  if (t.kind === 'bj') return bjTick(t, now) || ch;
  if (t.kind === 'crash') return crashTick(t, now) || ch;
  if (t.kind === 'race') return raceTick(t, now) || ch;
  return crapsTick(t, now) || ch;
}

/** Drinks, tips and antics work the same at every table. Returns the chat announcement, or null when `b` is a game action. */
function socialAct(t: CasinoTable, id: string, b: any, chips: number, now: number): string | null {
  const m = t.members[id] as Base;
  switch (b.op) {
    case 'drink': { // send a drink to another player, yourself, or the whole table
      const d = DRINKS[String(b.item)];
      if (!d) throw new Error('The bar does not serve that');
      const seated = (Object.values(t.members) as Base[]).filter((x) => x === m || (active(x, now) && (t.kind !== 'bj' || (x as BMember).seat >= 0)));
      const to = b.to === 'all' ? seated.filter((x) => x !== m) : seated.filter((x) => x.ep === b.to);
      if (!to.length) throw new Error(b.to === 'all' ? 'Nobody else is at the table' : 'That player has left the table');
      const cost = d.price * to.length;
      if (cost > chips) throw new Error('Not enough chips for that');
      m.net -= cost;
      for (const x of to) x.drink = { item: String(b.item), from: m.name || 'Guest', at: now };
      if (b.to === 'all') return `${d.icon} bought the table a round — ${d.name} for everyone!`;
      return to[0] === m ? `${d.icon} ordered a ${d.name}` : `${d.icon} bought ${to[0].name || 'Guest'} a ${d.name}`;
    }
    case 'fx': { // cause a scene: throw something at the dealer, make it rain
      const a = ANTICS[String(b.item)];
      if (!a) throw new Error('The house does not sell that');
      if (a.price > chips) throw new Error('Not enough chips for that');
      m.net -= a.price;
      t.fxN = (t.fxN || 0) + 1;
      t.fx = [...(t.fx || []).filter((x) => now - x.at < 10000), { id: t.fxN, kind: String(b.item), from: m.name || 'Guest', seat: t.kind === 'bj' ? (m as BMember).seat : -1, at: now }].slice(-8);
      return `${a.icon} ${a.note}`;
    }
    case 'tip': {
      const amt = Math.floor(Number(b.amount));
      if (!(amt >= 1)) throw new Error('Pick a tip');
      if (amt > chips) throw new Error('Not enough chips for that');
      m.net -= amt;
      t.tip = { name: m.name || 'Guest', amount: amt, at: now };
      return `💰 tipped the dealer ${amt.toLocaleString('en-US')}`;
    }
    default: return null;
  }
}

/** A player's action. Throws Error with a message for the player when it is not allowed. */
export function act(t: CasinoTable, id: string, b: any, chips: number, now: number): string | void {
  const social = socialAct(t, id, b, chips, now);
  if (social !== null) return social;
  let note: string | void = undefined;
  if (t.kind === 'roulette') rouletteAct(t, id, b, chips);
  else if (t.kind === 'bj') note = bjAct(t, id, b, chips, now);
  else if (t.kind === 'crash') crashAct(t, id, b, chips, now);
  else if (t.kind === 'race') raceAct(t, id, b, chips);
  else crapsAct(t, id, b, chips, now);
  tick(t, now);
  return note; // something for the room chat, e.g. "bought the table a round"
}

// ------------------------------------------------------------------ crash
function crashTick(t: XTable, now: number): boolean {
  let ch = false;
  if (t.phase === 'bet') {
    const any = Object.values(t.members).some((m) => m.bet > 0);
    if (!any) { if (t.betUntil) { t.betUntil = 0; ch = true; } return ch; }
    if (!t.betUntil) { t.betUntil = now + crash.CRASH_BET_MS; return true; }
    if (now < t.betUntil) return ch;
    t.phase = 'fly'; t.startAt = now; t.point = crash.crashPoint(rnd()); t.bustAt = now + crash.crashMs(t.point); t.betUntil = 0;
    ch = true;
  }
  if (t.phase === 'fly') {
    for (const m of Object.values(t.members)) { // automatic cash-outs go the moment the multiplier gets there
      if (m.bet > 0 && !m.out && m.auto >= 1.01 && m.auto <= t.point && now >= t.startAt + crash.crashMs(m.auto)) { m.out = m.auto; m.net += Math.floor(m.bet * m.auto); ch = true; }
    }
    if (now < t.bustAt) return ch;
    for (const m of Object.values(t.members)) {
      if (!m.bet) continue;
      record(m, m.bet, m.out ? Math.floor(m.bet * m.out) : 0);
      m.last = { round: t.round, bet: m.bet, out: m.out, point: t.point };
      m.bet = 0; m.out = 0;
    }
    t.history.push(t.point);
    if (t.history.length > 24) t.history.shift();
    t.phase = 'bust'; t.bustedAt = now;
    return true;
  }
  if (t.phase === 'bust' && now >= t.bustedAt + crash.CRASH_SHOW_MS) { t.phase = 'bet'; t.round++; return true; }
  return ch;
}
function crashAct(t: XTable, id: string, b: any, chips: number, now: number) {
  const m = t.members[id];
  const auto = (v: unknown) => { const x = Math.round(Number(v) * 100) / 100; return x >= 1.01 && x <= crash.CRASH_MAX ? x : 0; };
  switch (b.op) {
    case 'bet': {
      if (t.phase !== 'bet') throw new Error('Wait for the next round');
      const amt = Math.floor(Number(b.amount));
      if (!Number.isInteger(amt) || amt < 1) throw new Error('Pick a chip first');
      if (amt > chips) throw new Error('Not enough chips');
      m.bet += amt; m.net -= amt;
      if (b.auto !== undefined) m.auto = auto(b.auto);
      break;
    }
    case 'unbet': if (t.phase !== 'bet') throw new Error('Too late — it has taken off'); m.net += m.bet; m.bet = 0; break;
    case 'auto': if (t.phase === 'fly' && m.bet > 0) throw new Error('Set it before take-off'); m.auto = auto(b.x); break;
    case 'cashout': {
      if (t.phase !== 'fly' || !m.bet) throw new Error('Nothing to cash out');
      if (m.out) throw new Error('Already cashed out');
      if (now >= t.bustAt) throw new Error('Too late — it crashed');
      m.out = crash.crashAt(now - t.startAt); m.net += Math.floor(m.bet * m.out);
      break;
    }
    default: throw new Error('Unknown request');
  }
}

// ------------------------------------------------------------------ horse racing
function raceTick(t: HTable, now: number): boolean {
  let ch = false;
  if (t.phase === 'bet') {
    const bettors = Object.values(t.members).filter((m) => sum(m.bets) > 0);
    if (!bettors.length) { if (t.deadline) { t.deadline = 0; ch = true; } return ch; }
    if (!t.deadline) { t.deadline = now + RACE_BET_MS; ch = true; }
    const here = bettors.filter((m) => active(m, now));
    if (here.length && !here.every((m) => m.ready) && now < t.deadline) return ch;
    const r = race.runRace(t.horses, rnd);
    t.order = r.order; t.times = r.times; t.phase = 'run'; t.startAt = now; t.endAt = now + Math.max(...r.times) + 700; t.deadline = 0;
    return true;
  }
  if (t.phase === 'run') {
    if (now < t.endAt) return false;
    for (const m of Object.values(t.members)) {
      const staked = sum(m.bets);
      if (!staked) continue;
      const { wins, back } = race.settle(t.horses, t.order, m.bets);
      m.net += back;
      record(m, staked, back);
      m.last = { round: t.round, staked, back, wins };
      m.bets = {}; m.ready = false;
    }
    const w = t.horses[t.order[0]];
    t.history.push({ no: w.no, name: w.name, silk: w.silk, win: w.win });
    if (t.history.length > 10) t.history.shift();
    t.phase = 'done';
    return true;
  }
  if (now >= t.endAt + RACE_SHOW_MS) { // next race: new track, new field
    Object.assign(t, race.newRace(rnd), { phase: 'bet', round: t.round + 1, order: [], times: [], deadline: 0 });
    return true;
  }
  return ch;
}
function raceAct(t: HTable, id: string, b: any, chips: number) {
  const m = t.members[id];
  if (t.phase !== 'bet') throw new Error(t.phase === 'run' ? 'The windows are closed — they are running' : 'The next race is being loaded');
  switch (b.op) {
    case 'bet': {
      const spot = String(b.spot), amt = Math.floor(Number(b.amount));
      if (!race.validBet(t.horses, spot)) throw new Error('That is not a bet on this race');
      if (!Number.isInteger(amt) || amt < 1) throw new Error('Pick a chip first');
      if (amt > chips) throw new Error('Not enough chips');
      if (Object.keys(m.bets).length >= 60 && !m.bets[spot]) throw new Error('Too many tickets');
      m.bets[spot] = (m.bets[spot] || 0) + amt; m.net -= amt;
      break;
    }
    case 'unbet': { const spot = String(b.spot); if (m.bets[spot]) { m.net += m.bets[spot]; delete m.bets[spot]; } if (!sum(m.bets)) m.ready = false; break; }
    case 'clear': m.net += sum(m.bets); m.bets = {}; m.ready = false; break;
    case 'ready': if (!sum(m.bets)) throw new Error('Place a bet first'); m.ready = true; break;
    default: throw new Error('Unknown request');
  }
}

// ------------------------------------------------------------------ roulette
function rouletteTick(t: RTable, now: number): boolean {
  let ch = false;
  if (t.phase === 'spin') {
    if (now < t.spunAt + SPIN_MS) return false;
    const map = spotMap(t.wheel);
    for (const m of Object.values(t.members)) {
      const staked = sum(m.bets);
      if (!staked) continue;
      const wins: Record<string, number> = {};
      let back = 0;
      for (const [spot, amt] of Object.entries(m.bets)) if (map.get(spot)!.nums.includes(t.result)) { wins[spot] = amt * (map.get(spot)!.pays + 1); back += wins[spot]; }
      m.net += back;
      record(m, staked, back);
      if (m.hot && back > staked) m.hot--;
      if (m.cold && back < staked) m.cold--;
      m.last = { round: t.round, result: t.result, staked, back, wins };
      m.bets = {};
      m.ready = false;
    }
    t.history.push(t.result);
    if (t.history.length > 18) t.history.shift();
    t.phase = 'bet'; t.round++; t.deadline = 0;
    return true;
  }
  const bettors = Object.values(t.members).filter((m) => sum(m.bets) > 0);
  if (!bettors.length) { if (t.deadline) { t.deadline = 0; ch = true; } return ch; }
  const here = bettors.filter((m) => active(m, now));
  if (here.length >= 2 && !t.deadline) { t.deadline = now + BET_CLOCK; ch = true; }
  if (here.length < 2 && t.deadline) { t.deadline = 0; ch = true; }
  if (!here.length || here.every((m) => m.ready) || (t.deadline && now >= t.deadline)) {
    t.result = luckyPocket(t) ?? rng(t.wheel === 'us' ? 38 : 37); // 0..36, 37 = 00
    t.phase = 'spin'; t.spunAt = now; t.deadline = 0;
    ch = true;
  }
  return ch;
}

/** With a hot streak at the table the ball finds a pocket that pays those players (as many of them as it can). */
function luckyPocket(t: RTable): number | null {
  const betting = Object.values(t.members).filter((m) => sum(m.bets) > 0);
  const hot = betting.filter((m) => (m.hot || 0) > 0), cold = betting.filter((m) => (m.cold || 0) > 0);
  if (!hot.length && !cold.length) return null;
  const map = spotMap(t.wheel);
  const net = (m: RMember, p: number) => Object.entries(m.bets).reduce((a, [spot, amt]) => a + (map.get(spot)!.nums.includes(p) ? amt * (map.get(spot)!.pays + 1) : 0), 0) - sum(m.bets);
  const pockets = Array.from({ length: t.wheel === 'us' ? 38 : 37 }, (_, p) => ({ p, n: hot.filter((m) => net(m, p) > 0).length + cold.filter((m) => net(m, p) < 0).length }));
  const best = Math.max(...pockets.map((x) => x.n));
  if (!best) return null;
  const pick = pockets.filter((x) => x.n === best);
  return pick[rng(pick.length)].p;
}

function rouletteAct(t: RTable, id: string, b: any, chips: number) {
  const m = t.members[id];
  const map = spotMap(t.wheel);
  if (t.phase !== 'bet') throw new Error('No more bets — the ball is rolling');
  const put = (spot: string, amt: number) => {
    if (!map.has(spot)) throw new Error('That is not a bet on this layout');
    if (!Number.isInteger(amt) || amt < 1) throw new Error('Pick a chip first');
    if (amt > chips) throw new Error('Not enough chips');
    m.bets[spot] = (m.bets[spot] || 0) + amt; m.net -= amt; chips -= amt;
  };
  switch (b.op) {
    case 'bet': put(String(b.spot), Math.floor(Number(b.amount))); break;
    case 'unbet': {
      const spot = String(b.spot);
      const amt = Math.min(m.bets[spot] || 0, Math.floor(Number(b.amount)) || 0);
      if (amt > 0) { m.bets[spot] -= amt; if (!m.bets[spot]) delete m.bets[spot]; m.net += amt; }
      if (!sum(m.bets)) m.ready = false;
      break;
    }
    case 'clear': m.net += sum(m.bets); m.bets = {}; m.ready = false; break;
    case 'rebet': {
      if (sum(m.bets)) throw new Error('Clear your bets first');
      const bets = (b.bets && typeof b.bets === 'object' ? b.bets : {}) as Record<string, number>;
      if (Object.keys(bets).length > 200) throw new Error('Too many bets');
      for (const [spot, amt] of Object.entries(bets)) put(spot, Number(amt));
      break;
    }
    case 'ready': if (!sum(m.bets)) throw new Error('Place a bet first'); m.ready = true; break;
    default: throw new Error('Unknown request');
  }
}

// ------------------------------------------------------------------ craps
function crapsSpots(s: craps.CrapsState): Record<string, number> {
  const o: Record<string, number> = {};
  const add = (k: string, v: number) => { if (v) o[k] = (o[k] || 0) + v; };
  add('pass', s.pass); add('passOdds', s.passOdds); add('dont', s.dont); add('dontOdds', s.dontOdds);
  add('come', s.come); add('dontCome', s.dontCome); add('field', s.field);
  for (const [n, b] of Object.entries(s.comePts)) add(`come:${n}`, b.flat + b.odds);
  for (const [n, b] of Object.entries(s.dcPts)) add(`dc:${n}`, b.flat + b.odds);
  for (const [n, a] of Object.entries(s.place)) add(`place:${n}`, a);
  for (const [n, a] of Object.entries(s.hard)) add(`hard:${n}`, a);
  for (const [k, a] of Object.entries(s.props)) add(k, a);
  for (const [k, b] of Object.entries(s.side || {})) add(k, b?.a || 0);
  return o;
}

/** With a hot streak at the table the dice land on a roll that pays those players, or at least costs them nothing. */
function luckyDice(t: CTable): [number, number] | null {
  const on = Object.values(t.members).filter((m) => craps.tableTotal(m.s) > 0);
  const hot = on.filter((m) => (m.hot || 0) > 0), cold = on.filter((m) => (m.cold || 0) > 0 && !(m.hot || 0));
  if (!hot.length && !cold.length) return null;
  const rolls: { d: [number, number]; win: number; safe: number }[] = [];
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
    const net = (m: CMember) => craps.roll(structuredClone(m.s), a, b).events.reduce((x, e) => x + e.delta, 0);
    const nets = [...hot.map(net), ...cold.map((m) => -net(m))]; // for a cold streak a losing roll is the "good" one
    rolls.push({ d: [a, b], win: nets.filter((n) => n > 0).length, safe: nets.filter((n) => n >= 0).length });
  }
  const score = (r: { win: number; safe: number }) => (r.safe === hot.length + cold.length ? 100 : 0) + r.win * 10 + r.safe;
  const best = Math.max(...rolls.map(score));
  const pick = rolls.filter((r) => score(r) === best);
  return pick[rng(pick.length)].d;
}

function doRoll(t: CTable, now: number) {
  const [d1, d2] = luckyDice(t) ?? [rng(6) + 1, rng(6) + 1];
  const sevenOut = t.ref.point > 0 && d1 + d2 === 7;
  t.text = craps.roll(t.ref, d1, d2).text;
  t.ref.history = [];
  t.rollNo++;
  for (const m of Object.values(t.members)) {
    const r = craps.roll(m.s, d1, d2);
    m.s.history = [];
    m.ready = false;
    if (!r.events.length) continue;
    m.net += r.back;
    const staked = r.events.reduce((a, e) => a + e.stake, 0);
    const net = r.events.reduce((a, e) => a + e.delta, 0);
    if (staked > 0) record(m, staked, staked + net);
    if (m.hot && net > 0) m.hot--;
    if (m.cold && net < 0) m.cold--;
    m.last = { rollNo: t.rollNo, events: r.events, net };
  }
  t.dice = [d1, d2];
  t.history.push([d1, d2]);
  if (t.history.length > 20) t.history.shift();
  t.rolledAt = now; t.deadline = 0;
  t.streak = sevenOut ? 0 : (t.streak || 0) + 1; // how long this shooter has held the dice
  if (sevenOut && t.shooter) { // the dice pass to the next player
    const ids = Object.keys(t.members).filter((id) => active(t.members[id], now)).sort();
    t.shooter = ids.length ? ids[(ids.indexOf(t.shooter) + 1) % ids.length] : null;
  }
}

/** The shooter keeps the dice while they are at the table and betting (with a short grace after each roll). */
function holdsDice(t: CTable, now: number): boolean {
  const m = t.shooter ? t.members[t.shooter] : undefined;
  return !!m && active(m, now) && (craps.tableTotal(m.s) > 0 || now - t.rolledAt < 12000);
}

function crapsTick(t: CTable, now: number): boolean {
  let ch = false;
  for (const m of Object.values(t.members)) {
    const on = craps.tableTotal(m.s);
    if (on && now - m.seen > CRAPS_ABSENT) { // walked away: the dealer returns their chips
      m.net += on;
      m.s = craps.newCraps(); m.s.point = t.ref.point;
      ch = true;
    }
  }
  const here = Object.entries(t.members).filter(([, m]) => active(m, now) && craps.tableTotal(m.s) > 0);
  if (t.kind === 'craps' && !holdsDice(t, now)) {
    const next = here.length ? here[0][0] : null;
    if (next !== t.shooter) { t.shooter = next; ch = true; }
  }
  if (here.length >= 2 && !t.deadline) { t.deadline = Math.max(now, t.rolledAt + ROLL_GAP) + BET_CLOCK; ch = true; }
  if (here.length < 2 && t.deadline) { t.deadline = 0; ch = true; }
  const settled = now - t.rolledAt >= ROLL_GAP;
  if (settled && here.length && ((t.deadline && now >= t.deadline) || (t.kind === 'bubble' && here.every(([, m]) => m.ready)))) { doRoll(t, now); ch = true; }
  return ch;
}

function crapsAct(t: CTable, id: string, b: any, chips: number, now: number) {
  const m = t.members[id];
  switch (b.op) {
    case 'bet': m.net += craps.bet(m.s, String(b.spot), Math.floor(Number(b.amount)), chips); break;
    case 'remove': m.net += craps.remove(m.s, String(b.spot)); break;
    case 'roll': {
      if (!craps.tableTotal(m.s)) throw new Error('Place a bet before the dice go out');
      if (now - t.rolledAt < ROLL_GAP) throw new Error('The dice are still settling');
      if (t.kind === 'bubble') { m.ready = true; break; } // the machine pops when every player is ready
      if (t.shooter !== id && holdsDice(t, now)) throw new Error(`${t.members[t.shooter!].name || 'Another player'} has the dice`);
      t.shooter = id;
      doRoll(t, now);
      break;
    }
    default: throw new Error('Unknown request');
  }
}

// ------------------------------------------------------------------ blackjack
const boxesOf = (t: BTable): bj.Boxes => Object.fromEntries(Object.entries(t.members).map(([id, m]) => [id, m.box]));
function bjClock(t: BTable, now: number) {
  const c = t.core;
  if (c.phase === 'insurance') t.deadline = now + BJ_INS;
  else if (c.phase === 'play') t.deadline = now + BJ_TURN;
  else if (c.phase === 'done' && !t.recorded) {
    for (const id of c.order) { const m = t.members[id]; if (m) { record(m, m.box.staked, m.box.back); if (m.hot && m.box.net > 0) m.hot--; if (m.cold && m.box.net < 0) m.cold--; } }
    c.rig = undefined; c.cold = undefined;
    t.recorded = true; t.doneAt = now; t.deadline = 0;
  }
}

/** What a player has chosen to say after a big win or a big loss. */
function bjReaction(m: BMember, big: number): string {
  const b = m.box, base = Math.max(1, b.lastBet);
  const bjack = b.hands.some((h) => h.result === 'Blackjack!');
  if (b.net > 0 && (bjack || b.net >= 2 * base || b.net >= big)) return m.rx?.[0] || '';
  if (b.net < 0 && (-b.net >= 2 * base || -b.net >= big)) return m.rx?.[1] || '';
  return '';
}
const BJ_DEAL_CARD = 480;
/** How long the table shows the dealer drawing out and the results before the next hand may be dealt. */
function bjShowMs(c: bj.BJCore): number {
  if (c.phase !== 'done') return 0;
  const extra = Math.max(0, c.dealer.length - 2);
  return 4500 + Math.min(1, extra) * 1100 + Math.max(0, extra - 1) * 2400 + (extra >= 2 ? 1800 : 0);
}

function bjTick(t: BTable, now: number): boolean {
  let ch = false;
  const c = t.core;
  const pay: bj.Pay = (id, amt) => { t.members[id].net += amt; };
  for (const m of Object.values(t.members)) {
    if (m.seat >= 0 && !m.box.inHand && now - m.seen > 45000) { // left the table: free the seat
      if (m.box.bet) { m.net += m.box.bet + sideOf(m.box); m.box.bet = 0; m.box.side = undefined; }
      m.seat = -1; ch = true;
    }
  }
  if (c.phase === 'bet' || c.phase === 'done') {
    const seated = Object.entries(t.members).filter(([, m]) => m.seat >= 0).sort((a, b) => b[1].seat - a[1].seat); // first base is the right-hand seat: play runs right to left
    const bettors = seated.filter(([, m]) => m.box.bet > 0);
    if (!bettors.length) { if (t.deadline) { t.deadline = 0; ch = true; } return ch; }
    const waiting = seated.filter(([, m]) => m.box.bet === 0 && active(m, now));
    if (waiting.length && !t.deadline) { t.deadline = now + BJ_BET_CLOCK; ch = true; }
    if ((!waiting.length || now >= t.deadline) && now >= t.doneAt + bjShowMs(c)) {
      const order = bettors.map(([id]) => id);
      for (const [id, m] of Object.entries(t.members)) if (!order.includes(id)) { m.box.hands = []; m.box.net = 0; m.box.insPaid = 0; m.box.ins = -1; m.box.sideRes = undefined; m.box.sideStake = 0; m.box.sidePaid = 0; }
      t.recorded = false;
      bj.dealRound(c, boxesOf(t), order, rng, pay, order.filter((id) => (t.members[id].hot || 0) > 0), order.filter((id) => (t.members[id].cold || 0) > 0 && !(t.members[id].hot || 0)));
      bjClock(t, now);
      if (t.deadline) t.deadline += BJ_DEAL_CARD * (order.length * 2 + 2); // the clock starts once the cards are out
      ch = true;
    }
  } else if (now >= t.deadline) {
    if (c.phase === 'insurance') bj.closeInsurance(c, boxesOf(t), pay);
    else bj.timeoutMove(c, boxesOf(t), pay);
    bjClock(t, now);
    ch = true;
  }
  return ch;
}

function bjAct(t: BTable, id: string, b: any, chips: number, now: number): string | void {
  const m = t.members[id];
  const c = t.core;
  const pay: bj.Pay = (who, amt) => { t.members[who].net += amt; };
  switch (b.op) {
    case 'bet': {
      if (c.phase !== 'bet' && c.phase !== 'done') throw new Error('Wait for the next hand');
      if (m.seat < 0) throw new Error('The table is full — a seat will open up shortly');
      const amt = Math.floor(Number(b.amount));
      const min = t.high ? BJ_HIGH_MIN : bj.BJ_MIN;
      if (!(amt >= min)) throw new Error(`The minimum bet at this table is ${min}`);
      const side = { pp: Math.max(0, Math.floor(Number(b.pp)) || 0), t3: Math.max(0, Math.floor(Number(b.t3)) || 0) };
      const cost = amt + side.pp + side.t3 - m.box.bet - sideOf(m.box);
      if (cost > chips) throw new Error('Not enough chips');
      m.net -= cost;
      m.box.bet = amt;
      m.box.side = side.pp + side.t3 ? side : undefined;
      break;
    }
    case 'sit': { // move to an open seat of your choice, between hands
      const seat = Math.floor(Number(b.seat));
      if (!(seat >= 0 && seat < bj.BJ_SEATS)) throw new Error('That is not a seat');
      if (m.box.inHand) throw new Error('Finish this hand before you move');
      if (m.seat === seat) break;
      if (Object.values(t.members).some((x) => x.seat === seat)) throw new Error('That seat is taken');
      if (m.box.bet) { m.net += m.box.bet + sideOf(m.box); m.box.bet = 0; m.box.side = undefined; }
      m.seat = seat;
      break;
    }
    case 'unbet':
      if (c.phase !== 'bet' && c.phase !== 'done') throw new Error('The hand is in play');
      m.net += m.box.bet + sideOf(m.box); m.box.bet = 0; m.box.side = undefined;
      break;
    case 'insurance':
      bj.insure(c, boxesOf(t), id, !!b.take, chips, pay);
      if (c.phase !== 'insurance') bjClock(t, now);
      break;
    case 'play':
      bj.move(c, boxesOf(t), id, String(b.move), chips, pay);
      bjClock(t, now);
      break;
    default: throw new Error('Unknown request');
  }
}

// ------------------------------------------------------------------ what each player sees
/** What the last spin or roll did to a player's chips (0 when it did not involve them). */
function lastNet(t: CasinoTable, m: Base): number {
  if (t.kind === 'roulette') { const l = (m as RMember).last; return l && t.phase === 'bet' && l.round === t.round - 1 ? l.back - l.staked : 0; }
  if (t.kind === 'bj') return 0;
  if (t.kind === 'crash') { const l = (m as XMember).last; return l && t.phase !== 'fly' && l.round === t.round - (t.phase === 'bet' ? 1 : 0) ? (l.out ? Math.floor(l.bet * l.out) : 0) - l.bet : 0; }
  if (t.kind === 'race') { const l = (m as HMember).last; return l && l.round === t.round - (t.phase === 'bet' ? 1 : 0) && t.phase !== 'run' ? l.back - l.staked : 0; }
  const l = (m as CMember).last;
  return l && l.rollNo === t.rollNo ? l.net : 0;
}
export function tableView(t: CasinoTable, id: string, chips: number, now: number) {
  const players = Object.entries(t.members)
    .filter(([pid, m]) => pid === id || active(m, now) || stake(t, pid) > 0)
    .map(([pid, m]) => ({
      id: m.ep, name: m.name || 'Guest', me: pid === id, away: !active(m, now), total: stake(t, pid),
      c: m.col ?? 0, ready: !!(m as RMember).ready, net: lastNet(t, m),
      icon: m.icon || '', chair: m.chair || '', plate: m.plate || '', badge: m.badge || '', drink: m.drink && now - m.drink.at < DRINK_MS ? { item: m.drink.item, from: m.drink.from } : null,
    }));
  const social = { tip: t.tip && now - t.tip.at < 9000 ? t.tip : null, fx: (t.fx || []).filter((x) => now - x.at < 8000) };
  /** Other players' chips on each spot, by player colour, biggest first. */
  const by = (spots: (m: any) => Record<string, number>) => {
    const o: Record<string, { c: number; n: number }[]> = {};
    for (const [pid, m] of Object.entries(t.members)) if (pid !== id) for (const [k, v] of Object.entries(spots(m))) if (v > 0) (o[k] ||= []).push({ c: m.col ?? 0, n: v });
    for (const l of Object.values(o)) l.sort((a, b) => b.n - a.n);
    return o;
  };
  const others = (spots: (m: any) => Record<string, number>) => {
    const o: Record<string, number> = {};
    for (const [pid, m] of Object.entries(t.members)) if (pid !== id) for (const [k, v] of Object.entries(spots(m))) o[k] = (o[k] || 0) + v;
    return o;
  };
  if (t.kind === 'roulette') {
    const m = t.members[id];
    return {
      ...social, kind: t.kind, wheel: t.wheel, phase: t.phase, round: t.round, deadline: t.deadline, spunAt: t.spunAt,
      result: t.phase === 'spin' ? t.result : -1, history: t.history, players,
      bets: m.bets, ready: m.ready, last: m.last ?? null, others: others((x: RMember) => x.bets), by: by((x: RMember) => x.bets),
      ready_n: Object.values(t.members).filter((x) => x.ready).length,
    };
  }
  if (t.kind === 'crash') {
    const m = t.members[id];
    const over = t.phase === 'bust';
    const list = Object.entries(t.members).map(([pid, x]) => {
      const l = over && x.last?.round === t.round ? x.last : null;
      return { id: x.ep, name: x.name || 'Guest', me: pid === id, c: x.col ?? 0, icon: x.icon || '', bet: l ? l.bet : x.bet, out: l ? l.out : x.out, auto: x.auto };
    }).filter((x) => x.bet > 0).sort((a, b) => b.bet - a.bet);
    return {
      ...social, kind: t.kind, phase: t.phase, round: t.round, betUntil: t.betUntil, startAt: t.startAt, bustedAt: t.bustedAt,
      point: over ? t.point : 0, history: t.history, players, list,
      bet: m.bet, auto: m.auto, out: m.out, last: m.last ?? null,
    };
  }
  if (t.kind === 'race') {
    const m = t.members[id];
    const shown = t.phase !== 'bet';
    return {
      ...social, kind: t.kind, phase: t.phase, round: t.round, deadline: t.deadline, startAt: t.startAt, endAt: t.endAt,
      track: t.track, horses: t.horses, order: shown ? t.order : [], times: shown ? t.times : [], history: t.history, players,
      bets: m.bets, ready: m.ready, last: m.last ?? null, by: by((x: HMember) => x.bets),
      ready_n: Object.values(t.members).filter((x) => x.ready).length,
    };
  }
  if (t.kind === 'bj') {
    const c = t.core;
    const open = c.phase === 'done';
    const boxes = boxesOf(t);
    const seats = Array.from({ length: bj.BJ_SEATS }, (_, s) => {
      const e = Object.entries(t.members).find(([, m]) => m.seat === s);
      if (!e) return null;
      const [pid, m] = e;
      const b = m.box;
      return {
        id: m.ep, name: m.name || 'Guest', me: pid === id, away: !active(m, now), bet: b.bet, inHand: b.inHand, active: b.active,
        ins: b.ins, insPaid: b.insPaid, net: b.net, turn: c.phase === 'play' && c.order[c.turn] === pid,
        icon: m.icon || '', chair: m.chair || '', plate: m.plate || '', drink: m.drink && now - m.drink.at < DRINK_MS ? { item: m.drink.item, from: m.drink.from } : null,
        badge: m.badge || '', side: b.side ?? null, sideRes: b.sideRes ?? null, lastSide: b.lastSide ?? null,
        say: open && c.order.includes(pid) ? bjReaction(m, t.high ? 5000 : 500) : '',
        hands: b.hands.map((h) => ({ ...h, ...bj.total(h.cards) })),
      };
    });
    const me = t.members[id];
    return {
      kind: t.kind, high: !!t.high, min: t.high ? BJ_HIGH_MIN : bj.BJ_MIN, ...social,
      phase: c.phase, round: c.round, deadline: t.deadline, players,
      dealer: c.dealer.map((x, i) => (i === 1 && !open ? -1 : x)),
      dealerTotal: c.dealer.length ? (open ? bj.total(c.dealer).total : bj.total([c.dealer[0]]).total) : 0,
      shoeLeft: c.shoe.length, shuffled: c.shuffled, seats, seat: me.seat, lastBet: me.box.lastBet,
      can: bj.options(c, boxes, id, chips),
    };
  }
  const m = t.members[id];
  const sh = t.shooter ? t.members[t.shooter] : null;
  return {
    ...social, kind: t.kind, point: t.ref.point, rollNo: t.rollNo, dice: t.dice, text: t.text, deadline: t.deadline, history: t.history, players,
    shooter: sh ? { id: sh.ep, name: sh.name || 'Guest', me: t.shooter === id } : null,
    streak: t.streak || 0,
    s: m.s, ready: m.ready, last: m.last && m.last.rollNo === t.rollNo ? m.last : null, others: others((x: CMember) => crapsSpots(x.s)), by: by((x: CMember) => crapsSpots(x.s)),
  };
}
export type TableViewAny = ReturnType<typeof tableView>;
export type RouletteView = Extract<TableViewAny, { kind: 'roulette' }>;
export type BJView = Extract<TableViewAny, { kind: 'bj' }>;
export type CrapsView = Extract<TableViewAny, { kind: 'craps' | 'bubble' }>;
export type CrashView = Extract<TableViewAny, { kind: 'crash' }>;
export type RaceView = Extract<TableViewAny, { kind: 'race' }>;
