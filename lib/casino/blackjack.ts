// Las Vegas rules: 6-deck shoe, blackjack pays 3:2, dealer stands on all 17s and peeks for blackjack,
// double on any two cards (also after a split), split to four hands, split aces get one card each,
// late surrender, insurance pays 2:1. One shoe and one dealer hand are shared by every player at the table.
import type { Rng } from './slots';

export const BJ_DECKS = 6;
export const BJ_MIN = 5;
export const BJ_MAX = Infinity; // no table maximum: bet as much as your bankroll holds
export const BJ_SEATS = 7;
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
/** One player's betting spot. */
export interface BJBox {
  bet: number; // chips in the circle for the next deal
  hands: BJHand[];
  active: number;
  ins: number; // -1 = not decided yet, 0 = declined, >0 = insurance stake
  insPaid: number;
  inHand: boolean;
  lastBet: number;
  staked: number; // totals of the last finished round
  back: number;
  net: number;
  side?: Side; // side bets riding on the next deal
  lastSide?: Side;
  sideStake?: number; // side bets of the current / last round, already settled when the cards came out
  sidePaid?: number;
  sideRes?: { pp?: SideRes; t3?: SideRes };
}
/** Side bets: Perfect Pairs (your first two cards) and 21+3 (your two cards and the dealer's up card). */
export interface Side { pp: number; t3: number }
export interface SideRes { label: string; bet: number; paid: number }
export const PP_PAYS: [string, number][] = [['Perfect pair', 25], ['Colored pair', 12], ['Mixed pair', 6]];
export const T3_PAYS: [string, number][] = [['Suited trips', 100], ['Straight flush', 40], ['Three of a kind', 30], ['Straight', 10], ['Flush', 5]];
const red = (c: number) => (c & 3) === 1 || (c & 3) === 2;
export function perfectPair(a: number, b: number): [string, number] | null {
  if (a >> 2 !== b >> 2) return null;
  return (a & 3) === (b & 3) ? PP_PAYS[0] : red(a) === red(b) ? PP_PAYS[1] : PP_PAYS[2];
}
export function twentyOnePlus3(a: number, b: number, up: number): [string, number] | null {
  const r = [a >> 2, b >> 2, up >> 2].sort((x, y) => x - y);
  const flush = (a & 3) === (b & 3) && (b & 3) === (up & 3);
  const trips = r[0] === r[2];
  const straight = (r[0] + 1 === r[1] && r[1] + 1 === r[2]) || (r[0] === 0 && r[1] === 1 && r[2] === 12);
  if (trips) return flush ? T3_PAYS[0] : T3_PAYS[2];
  if (straight) return flush ? T3_PAYS[1] : T3_PAYS[3];
  return flush ? T3_PAYS[4] : null;
}
/** The shared part of the table. */
export interface BJCore {
  shoe: number[];
  phase: 'bet' | 'insurance' | 'play' | 'done';
  dealer: number[];
  order: string[]; // players in the current round, in seat order
  turn: number; // index into order, -1 when nobody is to act
  shuffled: boolean;
  round: number;
  rig?: string[]; // players in this round on an owner-granted hot streak
  cold?: string[]; // ...and on a cold streak
}
export type Boxes = Record<string, BJBox>;
/** Chip movements are reported through this callback: negative = chips put on the table. */
export type Pay = (id: string, amount: number) => void;

export const newCore = (): BJCore => ({ shoe: [], phase: 'bet', dealer: [], order: [], turn: -1, shuffled: false, round: 0 });
export const newBox = (): BJBox => ({ bet: 0, hands: [], active: 0, ins: -1, insPaid: 0, inHand: false, lastBet: 25, staked: 0, back: 0, net: 0 });

const pip = (c: number) => { const r = c >> 2; return r === 12 ? 11 : r >= 8 ? 10 : r + 2; };
export function total(cards: number[]): { total: number; soft: boolean } {
  let t = 0, aces = 0;
  for (const c of cards) { t += pip(c); if (c >> 2 === 12) aces++; }
  while (t > 21 && aces > 0) { t -= 10; aces--; }
  return { total: t, soft: aces > 0 };
}
export const natural = (cards: number[]) => cards.length === 2 && total(cards).total === 21;

function freshShoe(rng: Rng): number[] {
  const s: number[] = [];
  for (let d = 0; d < BJ_DECKS; d++) for (let c = 0; c < 52; c++) s.push(c);
  for (let i = s.length - 1; i > 0; i--) { const j = rng(i + 1); [s[i], s[j]] = [s[j], s[i]]; }
  s.pop(); // burn card
  return s;
}
const hand = (bet: number): BJHand => ({ cards: [], bet, doubled: false, done: false, surrendered: false, split: false, splitAces: false, result: '', paid: 0 });

/** Take the nearest card in the shoe that passes; earlier tests are preferred. Only used for a hot streak the room owner granted. */
function take(core: BJCore, ...tests: ((c: number) => boolean)[]): number {
  for (const ok of tests) for (let i = core.shoe.length - 1; i >= 0; i--) if (ok(core.shoe[i])) return core.shoe.splice(i, 1)[0];
  return core.shoe.pop()!;
}
/** The next card for a player's hand. On a hot streak it never busts them and tends to make a strong hand. */
function card(core: BJCore, id: string, h: BJHand): number {
  const after = (c: number) => total([...h.cards, c]).total;
  if (core.cold?.includes(id)) { // a stiff hand that breaks when it is hit
    if (!h.cards.length) return take(core, (c) => pip(c) === 10);
    return h.cards.length === 1 && !h.split ? take(core, (c) => pip(c) >= 2 && pip(c) <= 6) : take(core, (c) => after(c) > 21);
  }
  if (!core.rig?.includes(id)) return core.shoe.pop()!;
  if (!h.cards.length) return take(core, (c) => pip(c) === 10);
  return take(core, (c) => after(c) >= 19 && after(c) <= 21, (c) => after(c) <= 21);
}

/** Deal a round to every box listed in `order` (their bets are already on the table). */
export function dealRound(core: BJCore, boxes: Boxes, order: string[], rng: Rng, pay: Pay, rig: string[] = [], cold: string[] = []) {
  core.rig = rig.length ? rig : undefined;
  core.cold = cold.length ? cold : undefined;
  const stiff = !core.rig && !!core.cold; // the dealer makes 17 to 20 against a cold streak
  core.shuffled = core.shoe.length < RESHUFFLE_AT;
  if (core.shuffled) core.shoe = freshShoe(rng);
  core.dealer = [];
  core.order = order;
  core.round++;
  for (const id of order) {
    const b = boxes[id];
    b.hands = [hand(b.bet)];
    b.active = 0; b.ins = -1; b.insPaid = 0; b.inHand = true; b.lastBet = b.bet; b.net = 0; b.staked = 0; b.back = 0;
    b.lastSide = b.side; b.sideStake = (b.side?.pp || 0) + (b.side?.t3 || 0); b.sidePaid = 0; b.sideRes = undefined;
  }
  // one card to each player, one to the dealer, then again; the dealer's second card is the hole card
  // (with a hot streak at the table the dealer shows a small card over a stiff hand, and will bust)
  for (const id of order) boxes[id].hands[0].cards.push(card(core, id, boxes[id].hands[0]));
  core.dealer.push(core.rig ? take(core, (c) => c >> 2 <= 4) : stiff ? take(core, (c) => pip(c) === 10) : core.shoe.pop()!);
  for (const id of order) boxes[id].hands[0].cards.push(card(core, id, boxes[id].hands[0]));
  core.dealer.push(core.rig ? take(core, (c) => { const t = total([core.dealer[0], c]).total; return c >> 2 !== 12 && t >= 12 && t <= 16; }) : stiff ? take(core, (c) => pip(c) >= 7 && pip(c) <= 10) : core.shoe.pop()!);
  // side bets are settled as soon as the cards are out
  for (const id of order) {
    const b = boxes[id], s = b.side, [c1, c2] = b.hands[0].cards;
    b.side = undefined;
    if (!s || !b.sideStake) continue;
    const res = (bet: number, hit: [string, number] | null): SideRes | undefined => (bet ? { label: hit ? hit[0] : '', bet, paid: hit ? bet * (hit[1] + 1) : 0 } : undefined);
    b.sideRes = { pp: res(s.pp, perfectPair(c1, c2)), t3: res(s.t3, twentyOnePlus3(c1, c2, core.dealer[0])) };
    b.sidePaid = (b.sideRes.pp?.paid || 0) + (b.sideRes.t3?.paid || 0);
    if (b.sidePaid) pay(id, b.sidePaid);
  }
  for (const id of order) if (natural(boxes[id].hands[0].cards)) boxes[id].hands[0].done = true;
  const up = core.dealer[0] >> 2;
  if (up === 12) core.phase = 'insurance';
  else if (up >= 8 && natural(core.dealer)) settleAll(core, boxes, pay);
  else startPlay(core, boxes, pay);
}

function startPlay(core: BJCore, boxes: Boxes, pay: Pay) {
  core.phase = 'play';
  core.turn = 0;
  advance(core, boxes, pay);
}
/** Move to the next unfinished hand; when there is none the dealer plays and everyone is paid. */
function advance(core: BJCore, boxes: Boxes, pay: Pay) {
  for (let i = Math.max(0, core.turn); i < core.order.length; i++) {
    const b = boxes[core.order[i]];
    while (b.active < b.hands.length && b.hands[b.active].done) b.active++;
    if (b.active < b.hands.length) { core.turn = i; return; }
  }
  settleAll(core, boxes, pay);
}

export function insure(core: BJCore, boxes: Boxes, id: string, take: boolean, chips: number, pay: Pay) {
  const b = boxes[id];
  if (core.phase !== 'insurance' || !b || !b.inHand || b.ins !== -1) throw new Error('Insurance is not open');
  if (take) {
    const cost = Math.floor(b.hands[0].bet / 2);
    if (cost > chips) throw new Error('Not enough chips for insurance');
    b.ins = cost;
    pay(id, -cost);
  } else b.ins = 0;
  if (core.order.every((x) => boxes[x].ins !== -1)) closeInsurance(core, boxes, pay);
}
/** Everyone has answered (or the clock ran out): the dealer checks the hole card. */
export function closeInsurance(core: BJCore, boxes: Boxes, pay: Pay) {
  if (core.phase !== 'insurance') return;
  for (const id of core.order) if (boxes[id].ins === -1) boxes[id].ins = 0;
  if (natural(core.dealer)) {
    for (const id of core.order) {
      const b = boxes[id];
      if (b.ins > 0) { b.insPaid = b.ins * 3; pay(id, b.insPaid); }
    }
    settleAll(core, boxes, pay);
  } else startPlay(core, boxes, pay);
}

export function options(core: BJCore, boxes: Boxes, id: string, chips: number) {
  const b = boxes[id];
  const h = b?.hands[b.active];
  const live = core.phase === 'play' && core.order[core.turn] === id && !!h && !h.done;
  const two = live && h.cards.length === 2;
  return {
    hit: live, stand: live,
    double: two && !h.splitAces && chips >= h.bet,
    split: two && pip(h.cards[0]) === pip(h.cards[1]) && b.hands.length < 4 && !h.splitAces && chips >= h.bet,
    surrender: two && b.hands.length === 1,
    insurance: core.phase === 'insurance' && !!b && b.inHand && b.ins === -1,
  };
}

export function move(core: BJCore, boxes: Boxes, id: string, mv: string, chips: number, pay: Pay) {
  const can = options(core, boxes, id, chips);
  const b = boxes[id];
  const h = b?.hands[b.active];
  if (mv === 'hit' && can.hit) {
    h.cards.push(card(core, id, h));
    if (total(h.cards).total >= 21) h.done = true;
  } else if (mv === 'stand' && can.stand) h.done = true;
  else if (mv === 'double' && can.double) {
    pay(id, -h.bet); h.bet *= 2; h.doubled = true;
    h.cards.push(card(core, id, h));
    h.done = true;
  } else if (mv === 'split' && can.split) {
    pay(id, -h.bet);
    const aces = h.cards[0] >> 2 === 12;
    const n = hand(h.bet);
    n.cards.push(h.cards.pop()!);
    h.cards.push(card(core, id, h));
    n.cards.push(card(core, id, n));
    for (const x of [h, n]) {
      x.split = true; x.splitAces = aces;
      x.done = aces || total(x.cards).total === 21;
    }
    b.hands.splice(b.active + 1, 0, n);
  } else if (mv === 'surrender' && can.surrender) { h.surrendered = true; h.done = true; }
  else throw new Error('That move is not available');
  advance(core, boxes, pay);
}

/** The player to act ran out of time: their hand stands. */
export function timeoutMove(core: BJCore, boxes: Boxes, pay: Pay) {
  if (core.phase !== 'play' || core.turn < 0) return;
  move(core, boxes, core.order[core.turn], 'stand', 0, pay);
}

function settleAll(core: BJCore, boxes: Boxes, pay: Pay) {
  const dealerBJ = natural(core.dealer);
  const all = core.order.flatMap((id) => boxes[id].hands);
  const needDraw = all.some((h) => !h.surrendered && total(h.cards).total <= 21 && !(natural(h.cards) && !h.split));
  if (!dealerBJ && needDraw) while (total(core.dealer).total < 17) core.dealer.push(core.rig ? take(core, (c) => total([...core.dealer, c]).total > 21) : core.shoe.pop()!);
  const d = total(core.dealer).total;
  for (const id of core.order) {
    const b = boxes[id];
    let back = 0, staked = Math.max(0, b.ins) + (b.sideStake || 0);
    for (const h of b.hands) {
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
    if (back) pay(id, back);
    b.active = b.hands.length;
    b.inHand = false;
    b.bet = 0;
    b.staked = staked;
    b.back = back + b.insPaid + (b.sidePaid || 0);
    b.net = b.back - staked;
  }
  core.phase = 'done';
  core.turn = -1;
}
