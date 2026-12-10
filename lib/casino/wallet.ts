import { randomBytes, randomInt } from 'crypto';
import { getMany, put } from '../store';
import { Oops } from '../tournament';
import * as bj from './blackjack';
import * as craps from './craps';
import { spinWheel, type Wheel } from './roulette';
import { spin } from './slots';

export const BANKROLL = 10000;
const rng = (n: number) => randomInt(n);

interface Wallet {
  id: string; token: string; chips: number; rebuys: number;
  bj: bj.BJState; craps: craps.CrapsState; bubble: craps.CrapsState;
  roulette: number[];
}

const key = (id: string) => `w:${id}`;
const view = (w: Wallet, extra: Record<string, unknown> = {}) => ({
  chips: w.chips, rebuys: w.rebuys, bj: bj.bjView(w.bj, w.chips), craps: w.craps, bubble: w.bubble, roulette: w.roulette, ...extra,
});
export type WalletView = ReturnType<typeof view> & { id?: string; token?: string; last?: any };

export async function casino(body: any): Promise<WalletView> {
  if (body.op === 'open' && !body.wid) {
    const w: Wallet = {
      id: randomBytes(9).toString('base64url'), token: randomBytes(12).toString('base64url'), chips: BANKROLL, rebuys: 0,
      bj: bj.newBJ(), craps: craps.newCraps(), bubble: craps.newCraps(), roulette: [],
    };
    if (!(await put(key(w.id), 0, w))) throw new Oops('Could not open a bankroll, try again', 500);
    return view(w, { id: w.id, token: w.token });
  }
  for (let i = 0; i < 5; i++) {
    const rec = (await getMany([key(String(body.wid))])).get(key(String(body.wid)));
    if (!rec) throw new Oops('Bankroll not found', 404);
    const w = rec.value as Wallet;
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

function apply(w: Wallet, b: any): unknown {
  const amt = Math.floor(Number(b.amount));
  switch (`${b.game}.${b.op}`) {
    case 'undefined.open': case 'wallet.open': return;
    case 'wallet.rebuy': {
      const onTable = craps.tableTotal(w.craps) + craps.tableTotal(w.bubble) + (w.bj.phase === 'play' || w.bj.phase === 'insurance' ? 1 : 0);
      if (w.chips >= 100 || onTable > 0) throw new Error('Rebuys are for when you are down to your last chips');
      w.chips = BANKROLL; w.rebuys++; return;
    }
    case 'bj.deal': w.chips += bj.deal(w.bj, amt, w.chips, rng); return;
    case 'bj.insurance': w.chips += bj.insurance(w.bj, !!b.take, w.chips); return;
    case 'bj.play': w.chips += bj.play(w.bj, String(b.move), w.chips); return;
    case 'slots.spin': {
      if (![5, 25, 100, 500].includes(amt)) throw new Error('Pick a bet');
      if (amt > w.chips) throw new Error('Not enough chips');
      const r = spin(rng);
      w.chips += amt * r.pays - amt;
      return { ...r, bet: amt, won: amt * r.pays };
    }
    case 'roulette.spin': {
      const wheel: Wheel = b.wheel === 'eu' ? 'eu' : 'us';
      const bets = (b.bets && typeof b.bets === 'object' ? b.bets : {}) as Record<string, number>;
      const staked = Object.values(bets).reduce((a, x) => a + (Number(x) || 0), 0);
      if (staked > w.chips) throw new Error('Not enough chips');
      const r = spinWheel(wheel, bets, rng);
      w.chips += r.back - r.staked;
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
      return { d1, d2, ...r };
    }
    default: throw new Error('Unknown request');
  }
}
