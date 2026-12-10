import { equityVsRandom } from './cards';
import type { Action, Table } from './types';

export const BOT_NAMES = [
  'Ace Ventura', 'Lady Luck', 'Doc Holliday', 'Maverick', 'Queenie', 'Big Slick', 'River Rat', 'Wild Bill',
  'Duchess', 'Snake Eyes', 'Lucky Lou', 'The Professor', 'Diamond Jim', 'Calamity', 'Bluff Daddy', 'Rounder',
  'Kid Poker', 'Stonewall', 'Madame Flush', 'Texas Dolly', 'Nitro', 'Sharkbait', 'Cool Hand', 'Velvet',
  'High Roller', 'Smokey', 'Jackpot Jane', 'Brunson Jr', 'Card Shark', 'Pocket Rocket', 'Slow Roll', 'The Grinder',
  'Mississippi', 'Trips', 'Gutshot', 'Moneymaker', 'Suited Sam', 'Check Raise', 'Fishhook', 'Cowboy',
];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** A simple but sane bot: plays its real equity against pot odds, with some personality and bluffing. */
export function botDecide(t: Table, i: number): Action {
  const s = t.seats[i];
  const opp = t.seats.filter((o, k) => k !== i && !o.folded).length;
  const eq = equityVsRandom(s.hole, t.board, Math.min(opp, 4), 350);
  const ratio = eq * (Math.min(opp, 4) + 1); // 1.0 = average hand for this many players
  const aggro = 0.8 + hash(s.pid) * 0.5; // per-bot temperament
  const toCall = Math.max(0, t.curBet - s.bet);
  const pot = t.seats.reduce((a, o) => a + o.total, 0);
  const stack = s.chips;
  const r = Math.random();
  const othersCanAct = t.seats.some((o, k) => k !== i && !o.folded && !o.allIn);
  const sizeTo = (frac: number) => {
    const base = t.curBet === 0 ? Math.max(t.bb, Math.round((pot * frac) / t.bb) * t.bb) : t.curBet + Math.max(t.minRaise, Math.round((pot + toCall) * frac / t.bb) * t.bb);
    return base;
  };

  // short stack: push or fold
  if (t.street === 0 && stack + s.bet <= t.bb * 8 && othersCanAct) {
    if (ratio > 1.2 || eq > 0.5) return { type: 'raise', amount: s.bet + stack };
    return toCall === 0 ? { type: 'check' } : toCall <= t.bb / 2 ? { type: 'call' } : { type: 'fold' };
  }

  if (toCall === 0) {
    if (othersCanAct && ratio > 1.3 / aggro && r < 0.75) return { type: 'raise', amount: sizeTo(t.street === 0 ? 0.9 : 0.5 + r * 0.3) };
    if (othersCanAct && t.street > 0 && r < 0.07 * aggro) return { type: 'raise', amount: sizeTo(0.5) }; // bluff
    return { type: 'check' };
  }

  const potOdds = toCall / (pot + toCall);
  const commit = toCall / Math.max(1, stack + s.bet); // share of our stack this call costs
  if (othersCanAct && ratio > 1.75 / aggro && r < 0.55) {
    if (eq > 0.7 && commit > 0.3) return { type: 'raise', amount: s.bet + stack };
    return { type: 'raise', amount: sizeTo(0.7) };
  }
  let need = potOdds * 1.08;
  if (commit > 0.35) need = Math.max(need, t.street === 0 ? 0.52 : 0.45) / Math.sqrt(aggro);
  else if (t.street === 0 && toCall <= t.bb * 3) need *= 0.85; // see cheap flops
  if (eq >= need) return { type: 'call' };
  return { type: 'fold' };
}
