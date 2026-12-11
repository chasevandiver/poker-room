// Jacks or Better video poker, full-pay "9/6" table: five cards, hold what you like, draw once.
import type { Rng } from './slots';

export const VP_MIN = 5;
export const VP_PAYS: [string, number][] = [
  ['Royal flush', 800], ['Straight flush', 50], ['Four of a kind', 25], ['Full house', 9], ['Flush', 6],
  ['Straight', 4], ['Three of a kind', 3], ['Two pair', 2], ['Jacks or better', 1],
];
export function freshDeck(rng: Rng): number[] {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = rng(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
/** What a final five-card hand pays, per chip bet (0 = nothing). */
export function vpRank(cards: number[]): { label: string; pays: number } {
  const r = cards.map((c) => c >> 2).sort((a, b) => a - b);
  const flush = cards.every((c) => (c & 3) === (cards[0] & 3));
  const counts = Object.values(r.reduce<Record<number, number>>((o, x) => { o[x] = (o[x] || 0) + 1; return o; }, {})).sort((a, b) => b - a);
  const distinct = counts.length === 5;
  const straight = distinct && (r[4] - r[0] === 4 || (r[4] === 12 && r[3] === 3)); // A-2-3-4-5 counts
  const hit = (i: number) => ({ label: VP_PAYS[i][0], pays: VP_PAYS[i][1] });
  if (straight && flush) return hit(r[0] === 8 ? 0 : 1);
  if (counts[0] === 4) return hit(2);
  if (counts[0] === 3 && counts[1] === 2) return hit(3);
  if (flush) return hit(4);
  if (straight) return hit(5);
  if (counts[0] === 3) return hit(6);
  if (counts[0] === 2 && counts[1] === 2) return hit(7);
  if (counts[0] === 2 && r.find((x, k) => r[k + 1] === x)! >= 9) return hit(8);
  return { label: '', pays: 0 };
}
