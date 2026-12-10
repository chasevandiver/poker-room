import { randomBytes, randomInt } from 'crypto';
import { getMany, put } from '../store';
import { Oops } from '../oops';
import * as bj from './blackjack';
import * as craps from './craps';
import { spinWheel, type Wheel } from './roulette';
import { spin } from './slots';

export const BANKROLL = 10000;
const rng = (n: number) => randomInt(n);

export interface GameStats { played: number; won: number; lost: number; push: number; wagered: number; returned: number; bigWin: number; bigLoss: number }
export interface PokerStats { tournaments: number; wins: number; podiums: number; hands: number; handsWon: number; showdowns: number; showdownsWon: number; bigPot: number }
export const STAT_GAMES = ['bj', 'roulette', 'craps', 'bubble', 'slots'] as const;
export type StatGame = (typeof STAT_GAMES)[number];
const blank = (): GameStats => ({ played: 0, won: 0, lost: 0, push: 0, wagered: 0, returned: 0, bigWin: 0, bigLoss: 0 });
const blankPoker = (): PokerStats => ({ tournaments: 0, wins: 0, podiums: 0, hands: 0, handsWon: 0, showdowns: 0, showdownsWon: 0, bigPot: 0 });

interface Wallet {
  id: string; token: string; pub: string; name: string; chips: number; rebuys: number; createdAt: number;
  bj: bj.BJState; craps: craps.CrapsState; bubble: craps.CrapsState; roulette: number[];
  stats: Record<StatGame, GameStats>; poker: PokerStats;
}

const key = (id: string) => `w:${id}`;
/** fill in fields that older saved bankrolls do not have */
function fix(w: Wallet): Wallet {
  w.pub ??= randomBytes(6).toString('base64url');
  w.name ??= '';
  w.createdAt ??= Date.now();
  w.stats ??= {} as Wallet['stats'];
  for (const g of STAT_GAMES) w.stats[g] ??= blank();
  w.poker ??= blankPoker();
  return w;
}
function record(w: Wallet, g: StatGame, wagered: number, returned: number) {
  const s = w.stats[g];
  const net = returned - wagered;
  s.played++; s.wagered += wagered; s.returned += returned;
  if (net > 0) { s.won++; s.bigWin = Math.max(s.bigWin, net); } else if (net < 0) { s.lost++; s.bigLoss = Math.max(s.bigLoss, -net); } else s.push++;
}
const view = (w: Wallet, extra: Record<string, unknown> = {}) => ({
  chips: w.chips, rebuys: w.rebuys, name: w.name, pub: w.pub, stats: w.stats, poker: w.poker,
  bj: bj.bjView(w.bj, w.chips), craps: w.craps, bubble: w.bubble, roulette: w.roulette, ...extra,
});
export type WalletView = ReturnType<typeof view> & { id?: string; token?: string; last?: any };
const cleanName = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

export async function casino(body: any): Promise<WalletView> {
  if (body.op === 'open' && !body.wid) {
    const w = fix({
      id: randomBytes(9).toString('base64url'), token: randomBytes(12).toString('base64url'), chips: BANKROLL, rebuys: 0,
      name: cleanName(body.name), bj: bj.newBJ(), craps: craps.newCraps(), bubble: craps.newCraps(), roulette: [],
    } as unknown as Wallet);
    if (!(await put(key(w.id), 0, w))) throw new Oops('Could not open a bankroll, try again', 500);
    return view(w, { id: w.id, token: w.token });
  }
  for (let i = 0; i < 5; i++) {
    const rec = (await getMany([key(String(body.wid))])).get(key(String(body.wid)));
    if (!rec) throw new Oops('Bankroll not found', 404);
    const w = fix(rec.value as Wallet);
    if (w.token !== body.token) throw new Oops('Bankroll not found', 404);
    let last: unknown;
    try {
      last = apply(w, body);
    } catch (e) {
      if (e instanceof Oops) throw e;
      throw new Oops((e as Error).message);
    }
    if (w.chips < 0) throw new Oops('Not enough chips');
    if (body.op === 'open') return view(w);
    if (await put(key(w.id), rec.version, w)) return view(w, { last });
  }
  throw new Oops('Busy, try again', 409);
}

/** Is this a real bankroll owned by the caller? Used to attach poker results to a player. */
export async function ownsWallet(wid: unknown, token: unknown): Promise<boolean> {
  if (typeof wid !== 'string' || !wid) return false;
  const rec = (await getMany([key(wid)])).get(key(wid));
  return !!rec && (rec.value as Wallet).token === token;
}

/** Add poker results to players' lifetime stats. */
export async function recordPoker(updates: { wid: string; add: Partial<PokerStats> }[]) {
  await Promise.all(updates.map(async (u) => {
    for (let i = 0; i < 4; i++) {
      const rec = (await getMany([key(u.wid)])).get(key(u.wid));
      if (!rec) return;
      const w = fix(rec.value as Wallet);
      for (const [k, v] of Object.entries(u.add) as [keyof PokerStats, number][]) {
        w.poker[k] = k === 'bigPot' ? Math.max(w.poker[k], v) : w.poker[k] + v;
      }
      if (await put(key(u.wid), rec.version, w)) return;
    }
  }));
}

function apply(w: Wallet, b: any): unknown {
  const amt = Math.floor(Number(b.amount));
  switch (`${b.game}.${b.op}`) {
    case 'undefined.open': case 'wallet.open': return;
    case 'wallet.name': {
      const n = cleanName(b.name);
      if (!n) throw new Error('Enter a name');
      w.name = n; return;
    }
    case 'wallet.rebuy': {
      const onTable = craps.tableTotal(w.craps) + craps.tableTotal(w.bubble) + (w.bj.phase === 'play' || w.bj.phase === 'insurance' ? 1 : 0);
      if (w.chips >= 100 || onTable > 0) throw new Error('Rebuys are for when you are down to your last chips');
      w.chips = BANKROLL; w.rebuys++; return;
    }
    case 'bj.deal': case 'bj.insurance': case 'bj.play': {
      if (b.op === 'deal') w.chips += bj.deal(w.bj, amt, w.chips, rng);
      else if (b.op === 'insurance') w.chips += bj.insurance(w.bj, !!b.take, w.chips);
      else w.chips += bj.play(w.bj, String(b.move), w.chips);
      if (w.bj.phase === 'done') {
        const staked = w.bj.hands.reduce((a, h) => a + h.bet, 0) + w.bj.insurance;
        record(w, 'bj', staked, staked + w.bj.net);
      }
      return;
    }
    case 'slots.spin': {
      if (![5, 25, 100, 500].includes(amt)) throw new Error('Pick a bet');
      if (amt > w.chips) throw new Error('Not enough chips');
      const r = spin(rng);
      w.chips += amt * r.pays - amt;
      record(w, 'slots', amt, amt * r.pays);
      return { ...r, bet: amt, won: amt * r.pays };
    }
    case 'roulette.spin': {
      const wheel: Wheel = b.wheel === 'eu' ? 'eu' : 'us';
      const bets = (b.bets && typeof b.bets === 'object' ? b.bets : {}) as Record<string, number>;
      const staked = Object.values(bets).reduce((a, x) => a + (Number(x) || 0), 0);
      if (staked > w.chips) throw new Error('Not enough chips');
      const r = spinWheel(wheel, bets, rng);
      w.chips += r.back - r.staked;
      record(w, 'roulette', r.staked, r.back);
      w.roulette.push(r.result);
      if (w.roulette.length > 18) w.roulette.shift();
      return r;
    }
    case 'craps.bet': case 'bubble.bet': w.chips += craps.bet(w[b.game as 'craps' | 'bubble'], String(b.spot), amt, w.chips); return;
    case 'craps.remove': case 'bubble.remove': w.chips += craps.remove(w[b.game as 'craps' | 'bubble'], String(b.spot)); return;
    case 'craps.roll': case 'bubble.roll': {
      const s = w[b.game as 'craps' | 'bubble'];
      if (craps.tableTotal(s) === 0) throw new Error('Place a bet before the dice go out');
      const d1 = rng(6) + 1, d2 = rng(6) + 1;
      const r = craps.roll(s, d1, d2);
      w.chips += r.back;
      const staked = r.events.reduce((a, e) => a + e.stake, 0);
      if (staked > 0) record(w, b.game, staked, staked + r.events.reduce((a, e) => a + e.delta, 0));
      return { d1, d2, ...r };
    }
    default: throw new Error('Unknown request');
  }
}
