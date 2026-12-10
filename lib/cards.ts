// Card = integer 0..51. rank = card >> 2 (0 = Two ... 12 = Ace), suit = card & 3.
export const RANK_CHARS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const SUIT_CHARS = ['♠', '♥', '♦', '♣'];
const RANK_NAMES = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
const RANK_PLURALS = ['Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines', 'Tens', 'Jacks', 'Queens', 'Kings', 'Aces'];

export const rankOf = (c: number) => c >> 2;
export const suitOf = (c: number) => c & 3;
export const cardLabel = (c: number) => RANK_CHARS[c >> 2] + SUIT_CHARS[c & 3];

/** Unbiased Fisher–Yates shuffle of a fresh 52-card deck. `rnd(n)` must return a uniform integer in [0, n). */
export function shuffledDeck(rnd: (n: number) => number): number[] {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = rnd(i + 1);
    const t = d[i];
    d[i] = d[j];
    d[j] = t;
  }
  return d;
}

function straightHigh(mask: number): number {
  for (let h = 12; h >= 4; h--) if (((mask >> (h - 4)) & 31) === 31) return h;
  if ((mask & 0x100f) === 0x100f) return 3; // wheel: A-2-3-4-5
  return -1;
}

const P = [13 ** 4, 13 ** 3, 13 ** 2, 13, 1];
const CAT = 13 ** 5;

/** Best 5-card hand value from 5–7 cards. Higher is better; equal means a tie. */
export function evaluate(cards: number[]): number {
  const rc = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const sc = [0, 0, 0, 0];
  const sm = [0, 0, 0, 0];
  let rm = 0;
  for (let i = 0; i < cards.length; i++) {
    const r = cards[i] >> 2;
    const s = cards[i] & 3;
    rc[r]++;
    sc[s]++;
    sm[s] |= 1 << r;
    rm |= 1 << r;
  }
  let fs = -1;
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) fs = s;
  if (fs >= 0) {
    const sh = straightHigh(sm[fs]);
    if (sh >= 0) return 8 * CAT + sh * P[0];
  }
  let quads = -1;
  let t0 = -1, t1 = -1, p0 = -1, p1 = -1, p2 = -1;
  for (let r = 12; r >= 0; r--) {
    const n = rc[r];
    if (n === 4) quads = r;
    else if (n === 3) {
      if (t0 < 0) t0 = r;
      else if (t1 < 0) t1 = r;
    } else if (n === 2) {
      if (p0 < 0) p0 = r;
      else if (p1 < 0) p1 = r;
      else if (p2 < 0) p2 = r;
    }
  }
  if (quads >= 0) {
    let k = -1;
    for (let r = 12; r >= 0; r--) if (rc[r] > 0 && r !== quads) { k = r; break; }
    return 7 * CAT + quads * P[0] + Math.max(k, 0) * P[1];
  }
  if (t0 >= 0 && (t1 >= 0 || p0 >= 0)) {
    return 6 * CAT + t0 * P[0] + Math.max(t1, p0) * P[1];
  }
  if (fs >= 0) {
    let v = 5 * CAT, n = 0;
    for (let r = 12; r >= 0 && n < 5; r--) if (sm[fs] & (1 << r)) v += r * P[n++];
    return v;
  }
  const sh = straightHigh(rm);
  if (sh >= 0) return 4 * CAT + sh * P[0];
  if (t0 >= 0) {
    let v = 3 * CAT + t0 * P[0], n = 1;
    for (let r = 12; r >= 0 && n < 3; r--) if (rc[r] > 0 && r !== t0) v += r * P[n++];
    return v;
  }
  if (p1 >= 0) {
    let k = -1;
    for (let r = 12; r >= 0; r--) if (rc[r] > 0 && r !== p0 && r !== p1) { k = r; break; }
    return 2 * CAT + p0 * P[0] + p1 * P[1] + Math.max(k, 0) * P[2];
  }
  if (p0 >= 0) {
    let v = CAT + p0 * P[0], n = 1;
    for (let r = 12; r >= 0 && n < 4; r--) if (rc[r] > 0 && r !== p0) v += r * P[n++];
    return v;
  }
  let v = 0, n = 0;
  for (let r = 12; r >= 0 && n < 5; r--) if (rc[r] > 0) v += r * P[n++];
  return v;
}

export function handName(score: number): string {
  const cat = Math.floor(score / CAT);
  const rest = score % CAT;
  const a = Math.floor(rest / P[0]);
  const b = Math.floor((rest % P[0]) / P[1]);
  switch (cat) {
    case 8: return a === 12 ? 'Royal Flush' : `Straight Flush, ${RANK_NAMES[a]} high`;
    case 7: return `Four of a Kind, ${RANK_PLURALS[a]}`;
    case 6: return `Full House, ${RANK_PLURALS[a]} full of ${RANK_PLURALS[b]}`;
    case 5: return `Flush, ${RANK_NAMES[a]} high`;
    case 4: return `Straight, ${RANK_NAMES[a]} high`;
    case 3: return `Three of a Kind, ${RANK_PLURALS[a]}`;
    case 2: return `Two Pair, ${RANK_PLURALS[a]} and ${RANK_PLURALS[b]}`;
    case 1: return `Pair of ${RANK_PLURALS[a]}`;
    default: return `${RANK_NAMES[a]} High`;
  }
}

/**
 * Win probability for each known hand given the board so far (ties split).
 * Exact enumeration when the remaining board combinations are few, Monte Carlo otherwise.
 */
export function showdownEquity(hands: number[][], board: number[], rand: () => number = Math.random): number[] {
  const used = new Set<number>(board);
  hands.forEach((h) => h.forEach((c) => used.add(c)));
  const rest: number[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  const need = 5 - board.length;
  const wins = hands.map(() => 0);
  let total = 0;
  const full = board.slice();
  const tally = () => {
    let best = -1, cnt = 0;
    const sc = hands.map((h) => evaluate([...h, ...full]));
    for (const s of sc) {
      if (s > best) { best = s; cnt = 1; } else if (s === best) cnt++;
    }
    sc.forEach((s, i) => { if (s === best) wins[i] += 1 / cnt; });
    total++;
  };
  if (need === 0) tally();
  else if (need === 1) {
    for (const c of rest) { full[4] = c; tally(); }
  } else if (need === 2) {
    for (let i = 0; i < rest.length; i++)
      for (let j = i + 1; j < rest.length; j++) { full[3] = rest[i]; full[4] = rest[j]; tally(); }
  } else {
    const N = 2500;
    for (let n = 0; n < N; n++) {
      for (let k = 0; k < need; k++) {
        const j = k + Math.floor(rand() * (rest.length - k));
        const t = rest[k]; rest[k] = rest[j]; rest[j] = t;
        full[board.length + k] = rest[k];
      }
      tally();
    }
  }
  return wins.map((w) => w / total);
}

/** Monte Carlo chance that `hole` wins at showdown against `opponents` unknown random hands. */
export function equityVsRandom(hole: number[], board: number[], opponents: number, iters = 1200, rand: () => number = Math.random): number {
  if (opponents < 1) return 1;
  const used = new Set<number>([...hole, ...board]);
  const rest: number[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  const need = 5 - board.length;
  const draw = need + opponents * 2;
  let win = 0;
  const full = board.slice();
  for (let n = 0; n < iters; n++) {
    for (let k = 0; k < draw; k++) {
      const j = k + Math.floor(rand() * (rest.length - k));
      const t = rest[k]; rest[k] = rest[j]; rest[j] = t;
    }
    for (let k = 0; k < need; k++) full[board.length + k] = rest[k];
    const mine = evaluate([hole[0], hole[1], ...full]);
    let best = true, ties = 1;
    for (let o = 0; o < opponents; o++) {
      const s = evaluate([rest[need + o * 2], rest[need + o * 2 + 1], ...full]);
      if (s > mine) { best = false; break; }
      if (s === mine) ties++;
    }
    if (best) win += 1 / ties;
  }
  return win / iters;
}
