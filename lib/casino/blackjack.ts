// Las Vegas rules: 6-deck shoe, blackjack pays 3:2, dealer stands on all 17s and peeks for blackjack,
// double on any two cards (also after a split), split to four hands, split aces get one card each,
// late surrender, insurance pays 2:1.
import type { Rng } from './slots';

export const BJ_DECKS = 6;
export const BJ_MIN = 10;
export const BJ_MAX = 5000;
const RESHUFFLE_AT = 78; // cut card: about 1.5 decks from the end

export interface BJHand {
  cards: number[];
  bet: number;
  doubled: boolean;
  done: boolean;
  surrendered: boolean;
  split: boolean;
  splitAces: boolean;
  result: string;
  paid: number; // chips returned for this hand at settlement
}
export interface BJState {
  shoe: number[];
  phase: 'bet' | 'insurance' | 'play' | 'done';
  dealer: number[];
  hands: BJHand[];
  active: number;
  insurance: number;
  insPaid: number;
  lastBet: number;
  net: number;
  shuffled: boolean;
}

export const newBJ = (): BJState => ({ shoe: [], phase: 'bet', dealer: [], hands: [], active: 0, insurance: 0, insPaid: 0, lastBet: 25, net: 0, shuffled: false });

const pip = (c: number) => { const r = c >> 2; return r === 12 ? 11 : r >= 8 ? 10 : r + 2; };
export function total(cards: number[]): { total: number; soft: boolean } {
  let t = 0, aces = 0;
  for (const c of cards) { t += pip(c); if (c >> 2 === 12) aces++; }
  while (t > 21 && aces > 0) { t -= 10; aces--; }
  return { total: t, soft: aces > 0 };
}
const natural = (cards: number[]) => cards.length === 2 && total(cards).total === 21;

function freshShoe(rng: Rng): number[] {
  const s: number[] = [];
  for (let d = 0; d < BJ_DECKS; d++) for (let c = 0; c < 52; c++) s.push(c);
  for (let i = s.length - 1; i > 0; i--) { const j = rng(i + 1); [s[i], s[j]] = [s[j], s[i]]; }
  s.pop(); // burn card
  return s;
}
const hand = (bet: number): BJHand => ({ cards: [], bet, doubled: false, done: false, surrendered: false, split: false, splitAces: false, result: '', paid: 0 });

/** Every function returns the change to the player's chip balance (negative = chips put on the table). */
export function deal(st: BJState, bet: number, chips: number, rng: Rng): number {
  if (st.phase !== 'bet' && st.phase !== 'done') throw new Error('Finish the current hand first');
  bet = Math.floor(bet);
  if (!(bet >= BJ_MIN && bet <= BJ_MAX)) throw new Error(`Bets are ${BJ_MIN} to ${BJ_MAX}`);
  if (bet > chips) throw new Error('Not enough chips');
  st.shuffled = st.shoe.length < RESHUFFLE_AT;
  if (st.shuffled) st.shoe = freshShoe(rng);
  const h = hand(bet);
  st.dealer = [];
  h.cards.push(st.shoe.pop()!);
  st.dealer.push(st.shoe.pop()!);
  h.cards.push(st.shoe.pop()!);
  st.dealer.push(st.shoe.pop()!); // hole card
  st.hands = [h];
  st.active = 0; st.insurance = 0; st.insPaid = 0; st.lastBet = bet; st.net = 0;
  let delta = -bet;
  const up = st.dealer[0] >> 2;
  if (up === 12) st.phase = 'insurance';
  else if (up >= 8 && natural(st.dealer)) delta += settle(st);
  else if (natural(h.cards)) delta += settle(st);
  else st.phase = 'play';
  return delta;
}

export function insurance(st: BJState, take: boolean, chips: number): number {
  if (st.phase !== 'insurance') throw new Error('Insurance is not open');
  let delta = 0;
  if (take) {
    const cost = Math.floor(st.hands[0].bet / 2);
    if (cost > chips) throw new Error('Not enough chips for insurance');
    st.insurance = cost;
    delta -= cost;
  }
  if (natural(st.dealer)) {
    if (st.insurance) { st.insPaid = st.insurance * 3; delta += st.insPaid; }
    delta += settle(st);
  } else if (natural(st.hands[0].cards)) delta += settle(st);
  else st.phase = 'play';
  return delta;
}

export function options(st: BJState, chips: number) {
  const h = st.hands[st.active];
  const live = st.phase === 'play' && !!h && !h.done;
  const two = live && h.cards.length === 2;
  return {
    hit: live, stand: live,
    double: two && !h.splitAces && chips >= h.bet,
    split: two && pip(h.cards[0]) === pip(h.cards[1]) && st.hands.length < 4 && !h.splitAces && chips >= h.bet,
    surrender: two && st.hands.length === 1,
    insurance: st.phase === 'insurance',
  };
}

export function play(st: BJState, move: string, chips: number): number {
  const can = options(st, chips);
  const h = st.hands[st.active];
  let delta = 0;
  if (move === 'hit' && can.hit) {
    h.cards.push(st.shoe.pop()!);
    if (total(h.cards).total >= 21) h.done = true;
  } else if (move === 'stand' && can.stand) h.done = true;
  else if (move === 'double' && can.double) {
    delta -= h.bet; h.bet *= 2; h.doubled = true;
    h.cards.push(st.shoe.pop()!);
    h.done = true;
  } else if (move === 'split' && can.split) {
    delta -= h.bet;
    const aces = h.cards[0] >> 2 === 12;
    const b = hand(h.bet);
    b.cards.push(h.cards.pop()!);
    h.cards.push(st.shoe.pop()!);
    b.cards.push(st.shoe.pop()!);
    for (const x of [h, b]) {
      x.split = true; x.splitAces = aces;
      x.done = aces || total(x.cards).total === 21;
    }
    st.hands.splice(st.active + 1, 0, b);
  } else if (move === 'surrender' && can.surrender) { h.surrendered = true; h.done = true; }
  else throw new Error('That move is not available');
  while (st.active < st.hands.length && st.hands[st.active].done) st.active++;
  if (st.active >= st.hands.length) delta += settle(st);
  return delta;
}

function settle(st: BJState): number {
  const dealerBJ = natural(st.dealer);
  const needDraw = st.hands.some((h) => !h.surrendered && total(h.cards).total <= 21 && !(natural(h.cards) && !h.split));
  if (!dealerBJ && needDraw) while (total(st.dealer).total < 17) st.dealer.push(st.shoe.pop()!);
  const d = total(st.dealer).total;
  let back = 0, staked = st.insurance;
  for (const h of st.hands) {
    const p = total(h.cards).total;
    const bj = natural(h.cards) && !h.split;
    staked += h.bet;
    if (h.surrendered) { h.paid = Math.floor(h.bet / 2); h.result = 'Surrender'; }
    else if (p > 21) { h.paid = 0; h.result = 'Bust'; }
    else if (bj && !dealerBJ) { h.paid = h.bet + Math.floor(h.bet * 1.5); h.result = 'Blackjack!'; }
    else if (dealerBJ) { h.paid = bj ? h.bet : 0; h.result = bj ? 'Push' : 'Dealer blackjack'; }
    else if (d > 21) { h.paid = h.bet * 2; h.result = 'Dealer busts — win'; }
    else if (p > d) { h.paid = h.bet * 2; h.result = 'Win'; }
    else if (p === d) { h.paid = h.bet; h.result = 'Push'; }
    else { h.paid = 0; h.result = 'Lose'; }
    h.done = true;
    back += h.paid;
  }
  st.phase = 'done';
  st.active = st.hands.length;
  st.net = back + st.insPaid - staked;
  return back;
}

export function bjView(st: BJState, chips: number) {
  const open = st.phase === 'done';
  return {
    phase: st.phase,
    dealer: st.dealer.map((c, i) => (i === 1 && !open ? -1 : c)),
    dealerTotal: st.dealer.length ? (open ? total(st.dealer).total : total([st.dealer[0]]).total) : 0,
    hands: st.hands.map((h) => ({ ...h, ...total(h.cards) })),
    active: st.active, insurance: st.insurance, insPaid: st.insPaid, lastBet: st.lastBet, net: st.net,
    shuffled: st.shuffled, shoeLeft: st.shoe.length, can: options(st, chips),
  };
}
export type BJView = ReturnType<typeof bjView>;
