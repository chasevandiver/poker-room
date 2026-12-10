// Roulette. Pocket 37 is the double zero. Every legal bet on the layout is generated here and shared by
// the browser (to draw the betting spots) and the server (to validate and pay).
import type { Rng } from './slots';

export type Wheel = 'us' | 'eu';
export const WHEEL_ORDER: Record<Wheel, number[]> = {
  us: [0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 37, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2],
  eu: [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26],
};
export const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const pocketLabel = (n: number) => (n === 37 ? '00' : String(n));
export const pocketColor = (n: number) => (n === 0 || n === 37 ? 'green' : REDS.has(n) ? 'red' : 'black');

export interface Spot { id: string; nums: number[]; pays: number; name: string; x: number; y: number; outside?: boolean }

const PAYS: Record<number, number> = { 1: 35, 2: 17, 3: 11, 4: 8, 5: 6, 6: 5, 12: 2, 18: 1 };
// layout coordinates in cells: column 1..12 left to right, row 0 (top, the 3s) to row 2 (bottom, the 1s)
const cx = (n: number) => Math.ceil(n / 3) - 0.5;
const cy = (n: number) => 2 - ((n - 1) % 3) + 0.5;

export function spots(wheel: Wheel): Spot[] {
  const out: Spot[] = [];
  const add = (kind: string, nums: number[], x: number, y: number, name: string, outside = false) =>
    out.push({ id: `${kind}:${nums.join('-')}`, nums, pays: PAYS[nums.length], name, x, y, outside });
  for (let n = 1; n <= 36; n++) {
    add('n', [n], cx(n), cy(n), `Straight ${n}`);
    if (n % 3 !== 0) add('split', [n, n + 1], cx(n), cy(n) - 0.5, `Split ${n}/${n + 1}`);
    if (n <= 33) add('split', [n, n + 3], cx(n) + 0.5, cy(n), `Split ${n}/${n + 3}`);
    if (n % 3 !== 0 && n <= 32) add('corner', [n, n + 1, n + 3, n + 4], cx(n) + 0.5, cy(n) - 0.5, `Corner ${n}-${n + 4}`);
    if (n % 3 === 1) {
      add('street', [n, n + 1, n + 2], cx(n), 3, `Street ${n}-${n + 2}`);
      if (n <= 31) add('line', [n, n + 1, n + 2, n + 3, n + 4, n + 5], cx(n) + 0.5, 3, `Six line ${n}-${n + 5}`);
    }
  }
  if (wheel === 'eu') {
    add('n', [0], -0.5, 1.5, 'Straight 0');
    add('split', [0, 1], 0, 2.5, 'Split 0/1'); add('split', [0, 2], 0, 1.5, 'Split 0/2'); add('split', [0, 3], 0, 0.5, 'Split 0/3');
    add('street', [0, 1, 2], 0, 2, 'Trio 0-1-2'); add('street', [0, 2, 3], 0, 1, 'Trio 0-2-3');
    add('corner', [0, 1, 2, 3], 0, 3, 'First four');
  } else {
    add('n', [0], -0.5, 2.25, 'Straight 0'); add('n', [37], -0.5, 0.75, 'Straight 00');
    add('split', [0, 37], -0.5, 1.5, 'Split 0/00');
    add('split', [0, 1], 0, 2.5, 'Split 0/1'); add('split', [0, 2], 0, 1.72, 'Split 0/2');
    add('split', [2, 37], 0, 1.28, 'Split 00/2'); add('split', [3, 37], 0, 0.5, 'Split 00/3');
    add('street', [0, 1, 2], 0, 2.08, 'Trio 0-1-2'); add('street', [0, 2, 37], 0, 1.5, 'Trio 0-00-2'); add('street', [2, 3, 37], 0, 0.92, 'Trio 00-2-3');
    add('top', [0, 1, 2, 3, 37], 0, 3, 'Top line (0-00-1-2-3)');
  }
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const all = range(1, 36);
  for (let c = 0; c < 3; c++) add('col', all.filter((n) => (n - 1) % 3 === 2 - c), 12.5, c + 0.5, `Column (2 to 1)`, true);
  for (let d = 0; d < 3; d++) add('doz', range(d * 12 + 1, d * 12 + 12), d * 4 + 2, 3.5, ['1st 12', '2nd 12', '3rd 12'][d], true);
  add('low', range(1, 18), 1, 4.5, '1 to 18', true);
  add('even', all.filter((n) => n % 2 === 0), 3, 4.5, 'Even', true);
  add('red', all.filter((n) => REDS.has(n)), 5, 4.5, 'Red', true);
  add('black', all.filter((n) => !REDS.has(n)), 7, 4.5, 'Black', true);
  add('odd', all.filter((n) => n % 2 === 1), 9, 4.5, 'Odd', true);
  add('high', range(19, 36), 11, 4.5, '19 to 36', true);
  return out;
}

const cache: Partial<Record<Wheel, Map<string, Spot>>> = {};
export function spotMap(wheel: Wheel) {
  return (cache[wheel] ??= new Map(spots(wheel).map((s) => [s.id, s])));
}

export const RL_MAX_TOTAL = 20000;

/** Returns the winning pocket and, for each bet, the chips returned (stake + winnings, 0 if lost). */
export function spinWheel(wheel: Wheel, bets: Record<string, number>, rng: Rng) {
  const map = spotMap(wheel);
  let staked = 0;
  for (const [id, amt] of Object.entries(bets)) {
    if (!map.has(id)) throw new Error('That is not a bet on this layout');
    if (!Number.isInteger(amt) || amt < 1) throw new Error('Bad bet amount');
    staked += amt;
  }
  if (staked === 0) throw new Error('Place a bet first');
  if (staked > RL_MAX_TOTAL) throw new Error(`Table maximum is ${RL_MAX_TOTAL} per spin`);
  const pockets = wheel === 'us' ? 38 : 37;
  const result = rng(pockets); // 0..36, 37 = 00
  const wins: Record<string, number> = {};
  let back = 0;
  for (const [id, amt] of Object.entries(bets)) {
    const s = map.get(id)!;
    if (s.nums.includes(result)) { wins[id] = amt * (s.pays + 1); back += wins[id]; }
  }
  return { result, staked, back, wins };
}
