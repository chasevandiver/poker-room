// Three Card Poker: ante, look at your three cards, then play (a second bet equal to the ante) or fold.
// The dealer needs queen-high to qualify. Optional Pair Plus pays on your own hand whatever the dealer has.
export const TCP_MIN = 5;
export const TCP_PP: [string, number][] = [['Straight flush', 40], ['Three of a kind', 30], ['Straight', 6], ['Flush', 4], ['Pair', 1]];
export const TCP_BONUS: [string, number][] = [['Straight flush', 5], ['Three of a kind', 4], ['Straight', 1]];
const CATS = ['High card', 'Pair', 'Flush', 'Straight', 'Three of a kind', 'Straight flush'];

export function tcpRank(cards: number[]): { cat: number; score: number; label: string } {
  const r = cards.map((c) => c >> 2).sort((a, b) => b - a);
  const flush = (cards[0] & 3) === (cards[1] & 3) && (cards[1] & 3) === (cards[2] & 3);
  const wheel = r[0] === 12 && r[1] === 1 && r[2] === 0; // A-2-3
  const straight = (r[0] - r[1] === 1 && r[1] - r[2] === 1) || wheel;
  const trips = r[0] === r[2];
  const pair = !trips && (r[0] === r[1] || r[1] === r[2]);
  const cat = straight && flush ? 5 : trips ? 4 : straight ? 3 : flush ? 2 : pair ? 1 : 0;
  let tie = r[0] * 169 + r[1] * 13 + r[2];
  if (straight) tie = wheel ? 1 : r[0];
  if (pair) tie = r[1] * 13 + (r[0] === r[1] ? r[2] : r[0]); // the middle card is always part of the pair
  return { cat, score: cat * 10000 + tie, label: CATS[cat] };
}
export const dealerQualifies = (cards: number[]) => tcpRank(cards).score >= 10 * 169; // queen-high or better

/** Settle a finished hand. Returns the chips paid back (stakes included) and what happened. */
export function tcpSettle(me: number[], dealer: number[], ante: number, pp: number, played: boolean) {
  const mine = tcpRank(me), theirs = tcpRank(dealer);
  const staked = ante + pp + (played ? ante : 0);
  if (!played) return { staked, back: 0, outcome: 'Folded', mine, theirs, qualifies: dealerQualifies(dealer), ppWin: 0, bonus: 0 };
  const ppHit = TCP_PP.find(([l]) => l === mine.label);
  const ppWin = pp && ppHit ? pp * (ppHit[1] + 1) : 0;
  const bonusHit = TCP_BONUS.find(([l]) => l === mine.label);
  const bonus = bonusHit ? ante * bonusHit[1] : 0;
  const qualifies = dealerQualifies(dealer);
  let main = 0, outcome = '';
  if (!qualifies) { main = ante * 3; outcome = 'Dealer does not qualify — ante pays, play pushes'; }
  else if (mine.score > theirs.score) { main = ante * 4; outcome = 'You beat the dealer'; }
  else if (mine.score === theirs.score) { main = ante * 2; outcome = 'Push'; }
  else outcome = 'Dealer wins';
  return { staked, back: main + ppWin + bonus, outcome, mine, theirs, qualifies, ppWin, bonus };
}
