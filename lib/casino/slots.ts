// Classic 3-reel stepper slot. Each reel is a physical strip of 22 stops (symbols separated by blanks);
// like a real machine, every stop has a weight on a "virtual reel" and the RNG picks a virtual stop.
export type Sym = '7' | 'B3' | 'B2' | 'B1' | 'CH' | '--';
export type Rng = (n: number) => number;

export const STRIP: Sym[] = ['7', '--', 'B1', '--', 'CH', '--', 'B2', '--', 'B1', '--', 'B3', '--', 'CH', '--', 'B1', '--', 'B2', '--', 'B3', '--', 'B1', '--'];

// weight of each symbol stop per reel; blanks share whatever is left of the 64 virtual stops
const SYMBOL_WEIGHT: Record<Exclude<Sym, '--'>, number[]> = {
  '7': [3, 2, 1],
  B3: [2, 2, 2],
  B2: [3, 3, 3],
  B1: [3, 3, 4],
  CH: [2, 1, 1],
};
export const VIRTUAL_STOPS = 64;

/** virtual reel: list of physical stop indexes, one entry per virtual stop */
export const VIRTUAL: number[][] = [0, 1, 2].map((r) => {
  const v: number[] = [];
  const blanks: number[] = [];
  STRIP.forEach((s, i) => {
    if (s === '--') blanks.push(i);
    else for (let k = 0; k < SYMBOL_WEIGHT[s][r]; k++) v.push(i);
  });
  // blanks next to the 7 get the extra weight first (the classic near-miss feel is a property of real virtual reels)
  const order = [blanks[blanks.length - 1], blanks[0], ...blanks.slice(1, -1)];
  let k = 0;
  while (v.length < VIRTUAL_STOPS) v.push(order[k++ % order.length]);
  return v;
});

export const PAYTABLE: { label: string; pays: number }[] = [
  { label: '7 7 7', pays: 500 },
  { label: 'BAR³ ×3', pays: 100 },
  { label: 'BAR² ×3', pays: 50 },
  { label: 'BAR ×3', pays: 25 },
  { label: 'Cherry ×3', pays: 25 },
  { label: 'Any 3 bars', pays: 10 },
  { label: 'Any 2 cherries', pays: 5 },
  { label: 'Any 1 cherry', pays: 2 },
];

/** payout multiple (x bet, total returned including nothing else) for the three payline symbols */
export function linePay(a: Sym, b: Sym, c: Sym): { pays: number; label: string } {
  const all = (s: Sym) => a === s && b === s && c === s;
  if (all('7')) return PAYTABLE[0];
  if (all('B3')) return PAYTABLE[1];
  if (all('B2')) return PAYTABLE[2];
  if (all('B1')) return PAYTABLE[3];
  if (all('CH')) return PAYTABLE[4];
  const bar = (s: Sym) => s === 'B1' || s === 'B2' || s === 'B3';
  if (bar(a) && bar(b) && bar(c)) return PAYTABLE[5];
  const ch = [a, b, c].filter((s) => s === 'CH').length;
  if (ch === 2) return PAYTABLE[6];
  if (ch === 1) return PAYTABLE[7];
  return { pays: 0, label: '' };
}

export function spin(rng: Rng) {
  const stops = [0, 1, 2].map((r) => VIRTUAL[r][rng(VIRTUAL_STOPS)]);
  const line = stops.map((s) => STRIP[s]) as [Sym, Sym, Sym];
  return { stops, line, ...linePay(line[0], line[1], line[2]) };
}

/** Exact return-to-player and hit frequency, by enumerating all 64³ virtual stop combinations. */
export function exactOdds() {
  let ret = 0, hits = 0, jackpots = 0;
  const N = VIRTUAL_STOPS ** 3;
  for (const a of VIRTUAL[0]) for (const b of VIRTUAL[1]) for (const c of VIRTUAL[2]) {
    const p = linePay(STRIP[a], STRIP[b], STRIP[c]).pays;
    ret += p;
    if (p > 0) hits++;
    if (p === 500) jackpots++;
  }
  return { rtp: ret / N, hit: hits / N, jackpotOneIn: Math.round(N / jackpots) };
}
