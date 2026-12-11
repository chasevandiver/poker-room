// Horse racing: a fresh field every race, fixed odds, win / place / show / exacta.
// Pure rules (no I/O): the server draws the result, every browser replays the same race from it.

export type Surface = 'turf' | 'dirt';
export interface Track { name: string; surface: Surface; going: string; furlongs: number }
export interface Horse {
  no: number; name: string; breed: string; coat: string; silk: string; pref: Surface | 'any'; mud: boolean;
  /** Running style: above 0 breaks fast and fades, below 0 comes from behind. */
  style: number;
  /** Chance of winning, and fixed odds (to 1) for win, place (first two) and show (first three). */
  p: number; win: number; place: number; show: number;
}
export interface Result { order: number[]; times: number[] }

export const COATS: Record<string, { name: string; body: string; mane: string; mark?: 'spots' | 'patches' | 'dapple' | 'blaze' }> = {
  bay: { name: 'Bay', body: '#7a4424', mane: '#1c120b' },
  chestnut: { name: 'Chestnut', body: '#a4552a', mane: '#8a4320', mark: 'blaze' },
  black: { name: 'Black', body: '#23201f', mane: '#0c0b0b' },
  grey: { name: 'Dapple grey', body: '#a9aeb5', mane: '#5d646e', mark: 'dapple' },
  palomino: { name: 'Palomino', body: '#d9a94e', mane: '#f6ecd2' },
  buckskin: { name: 'Buckskin', body: '#c79a5a', mane: '#1f1610' },
  roan: { name: 'Blue roan', body: '#6f7f93', mane: '#22262e' },
  white: { name: 'White', body: '#eceae4', mane: '#cfcac0' },
  appaloosa: { name: 'Leopard appaloosa', body: '#e6ddd0', mane: '#4a3628', mark: 'spots' },
  pinto: { name: 'Pinto', body: '#8a4a26', mane: '#f1ebe0', mark: 'patches' },
  liver: { name: 'Liver chestnut', body: '#5a2f1c', mane: '#43220f', mark: 'blaze' },
  cremello: { name: 'Cremello', body: '#f0dfbd', mane: '#fbf5e6' },
};
/** Breeds, the coats they come in, and how they like to run. */
export const BREEDS: { name: string; coats: string[]; style: number; pref: Surface | 'any' }[] = [
  { name: 'Thoroughbred', coats: ['bay', 'chestnut', 'black', 'grey', 'liver'], style: 0, pref: 'any' },
  { name: 'Quarter Horse', coats: ['chestnut', 'buckskin', 'palomino', 'bay', 'roan'], style: 0.55, pref: 'dirt' },
  { name: 'Arabian', coats: ['grey', 'bay', 'chestnut', 'black', 'white'], style: -0.45, pref: 'turf' },
  { name: 'Appaloosa', coats: ['appaloosa', 'roan'], style: 0.2, pref: 'dirt' },
  { name: 'Paint', coats: ['pinto'], style: 0.3, pref: 'dirt' },
  { name: 'Akhal-Teke', coats: ['cremello', 'palomino', 'buckskin', 'black'], style: -0.3, pref: 'turf' },
  { name: 'Standardbred', coats: ['bay', 'black', 'liver'], style: -0.1, pref: 'any' },
  { name: 'Mustang', coats: ['buckskin', 'roan', 'pinto', 'bay'], style: 0.1, pref: 'dirt' },
  { name: 'Andalusian', coats: ['grey', 'white', 'bay'], style: -0.2, pref: 'turf' },
];
export const SILKS = ['#e11d48', '#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#0891b2', '#f472b6', '#111827'];
const TRACKS: Track[] = [
  { name: 'Card Room Downs', surface: 'dirt', going: 'Fast', furlongs: 6 },
  { name: 'Card Room Downs', surface: 'dirt', going: 'Muddy', furlongs: 6 },
  { name: 'Desert Mile', surface: 'dirt', going: 'Fast', furlongs: 8 },
  { name: 'Bayou Park', surface: 'dirt', going: 'Sloppy', furlongs: 7 },
  { name: 'Royal Meadow', surface: 'turf', going: 'Firm', furlongs: 8 },
  { name: 'Royal Meadow', surface: 'turf', going: 'Soft', furlongs: 8 },
  { name: 'Emerald Chase', surface: 'turf', going: 'Good', furlongs: 10 },
  { name: 'Coastal Turf Club', surface: 'turf', going: 'Yielding', furlongs: 9 },
];
const N1 = ['Lucky', 'Midnight', 'Thunder', 'Velvet', 'Golden', 'Whiskey', 'Royal', 'Silver', 'Dusty', 'Crimson', 'Wild', 'Lazy', 'Dixie', 'Electric', 'Sneaky', 'Big', 'Little', 'Smoky', 'Diamond', 'Rusty', 'Sweet', 'Reckless', 'Double', 'Atomic', 'Moonlit', 'Fancy', 'Salty', 'Gentleman', 'Captain', 'Hot'];
const N2 = ['Seven', 'Flush', 'Bandit', 'Biscuit', 'Comet', 'Dealer', 'River', 'Ace', 'Gambit', 'Tornado', 'Jackpot', 'Rumor', 'Sundae', 'Outlaw', 'Bluff', 'Parlay', 'Rocket', 'Pretzel', 'Whisper', 'Dynamite', 'Kicker', 'Fortune', 'Mirage', 'Noodle', 'Ransom', 'Stardust', 'Pickle', 'Longshot', 'Encore', 'Potato'];

/** Standard price ladder (odds to 1). */
const LADDER = [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.2, 1.4, 1.5, 1.6, 1.8, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 99];
const FRACTION: Record<string, string> = { '0.05': '1-20', '0.1': '1-10', '0.2': '1-5', '0.3': '3-10', '0.4': '2-5', '0.5': '1-2', '0.6': '3-5', '0.8': '4-5', '1': 'EVEN', '1.2': '6-5', '1.4': '7-5', '1.5': '3-2', '1.6': '8-5', '1.8': '9-5', '2.5': '5-2', '3.5': '7-2', '4.5': '9-2' };
export const oddsText = (o: number) => FRACTION[String(o)] ?? `${o}-1`;
const TAKE = 0.95; // the track keeps a slice of every pool (prices then round down to the ladder)
const price = (prob: number) => { const fair = TAKE / prob - 1; let o = LADDER[0]; for (const x of LADDER) if (x <= fair) o = x; return o; };

/** Chance of finishing in the first two / first three when the order is drawn horse by horse in proportion to `p`. */
export function inFirst(p: number[], i: number, places: 2 | 3): number {
  let q = p[i];
  for (let j = 0; j < p.length; j++) {
    if (j === i) continue;
    q += (p[j] * p[i]) / (1 - p[j]);
    if (places === 3) for (let k = 0; k < p.length; k++) if (k !== i && k !== j) q += (p[j] * p[k]) / (1 - p[j]) * p[i] / (1 - p[j] - p[k]);
  }
  return q;
}
/** Exacta: `a` first and `b` second, exactly. Odds to 1. */
export function exactaOdds(h: Horse[], a: number, b: number): number {
  const prob = (h[a].p * h[b].p) / (1 - h[a].p);
  return Math.max(2, Math.min(999, Math.floor(0.92 / prob - 1)));
}

/** A new race: pick a track, draw a field of 6 to 8, and price it. `rnd` returns a uniform number in [0, 1). */
export function newRace(rnd: () => number): { track: Track; horses: Horse[] } {
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const track = pick(TRACKS);
  const wet = ['Muddy', 'Sloppy', 'Soft', 'Yielding'].includes(track.going);
  const n = 6 + Math.floor(rnd() * 3);
  const names = new Set<string>();
  const silks = SILKS.slice().sort(() => rnd() - 0.5);
  const raw: (Omit<Horse, 'p' | 'win' | 'place' | 'show'> & { s: number })[] = [];
  for (let i = 0; i < n; i++) {
    let name = '';
    do name = `${pick(N1)} ${pick(N2)}`; while (names.has(name));
    names.add(name);
    const b = pick(BREEDS);
    const mud = rnd() < 0.3;
    let s = Math.exp(gauss() * 0.55);
    if (b.pref !== 'any') s *= b.pref === track.surface ? 1.25 : 0.8;
    if (wet) s *= mud ? 1.35 : 0.9;
    raw.push({ no: i + 1, name, breed: b.name, coat: pick(b.coats), silk: silks[i], pref: b.pref, mud, style: Math.max(-0.7, Math.min(0.7, b.style + gauss() * 0.25)), s });
  }
  const tot = raw.reduce((a, h) => a + h.s, 0);
  const p = raw.map((h) => h.s / tot);
  const horses = raw.map(({ s, ...h }, i) => ({ ...h, p: p[i], win: price(p[i]), place: price(inFirst(p, i, 2)), show: price(inFirst(p, i, 3)) }));
  return { track, horses };
}

/** Run it: the finishing order (indexes into `horses`) and each horse's time in milliseconds. Never longer than 27 seconds. */
export function runRace(horses: Horse[], rnd: () => number): Result {
  const left = horses.map((_, i) => i);
  const order: number[] = [];
  while (left.length) {
    const tot = left.reduce((a, i) => a + horses[i].p, 0);
    let x = rnd() * tot, k = 0;
    while (k < left.length - 1 && (x -= horses[left[k]].p) > 0) k++;
    order.push(left.splice(k, 1)[0]);
  }
  const times = horses.map(() => 0);
  let t = 20500 + rnd() * 1500;
  order.forEach((i, k) => { if (k) t += rnd() < 0.18 ? 25 + rnd() * 40 : 110 + rnd() * 520; times[i] = Math.round(t); });
  return { order, times };
}
/** How far round a horse is (0 = gate, 1 = wire) `t` ms into the race, given its finishing time. */
export function progress(h: Horse, time: number, t: number): number {
  const u = Math.max(0, t / time);
  if (u >= 1) return Math.min(1.06, 1 + (u - 1) * 0.9);
  return u + h.style * 0.3 * Math.sin(Math.PI * u) + ((h.no % 3) - 1) * 0.02 * Math.sin(3 * Math.PI * u);
}

/** Is this a bet the window takes? `w:2` win, `p:2` place, `s:2` show (horse numbers), `x:2-5` exacta. */
export function validBet(horses: Horse[], id: string): boolean {
  const m = /^([wps]):(\d+)$/.exec(id);
  if (m) return +m[2] >= 1 && +m[2] <= horses.length;
  const x = /^x:(\d+)-(\d+)$/.exec(id);
  return !!x && +x[1] !== +x[2] && +x[1] >= 1 && +x[1] <= horses.length && +x[2] >= 1 && +x[2] <= horses.length;
}
/** Odds to 1 for a bet id. */
export function betOdds(horses: Horse[], id: string): number {
  const [k, v] = id.split(':');
  if (k === 'x') { const [a, b] = v.split('-').map(Number); return exactaOdds(horses, a - 1, b - 1); }
  const h = horses[+v - 1];
  return k === 'w' ? h.win : k === 'p' ? h.place : h.show;
}
/** What each bet pays back (stake included) for a finishing order. */
export function settle(horses: Horse[], order: number[], bets: Record<string, number>): { wins: Record<string, number>; back: number } {
  const pos = (no: number) => order.indexOf(no - 1);
  const wins: Record<string, number> = {};
  let back = 0;
  for (const [id, amt] of Object.entries(bets)) {
    const [k, v] = id.split(':');
    let hit = false;
    if (k === 'x') { const [a, b] = v.split('-').map(Number); hit = pos(a) === 0 && pos(b) === 1; }
    else hit = pos(+v) <= (k === 'w' ? 0 : k === 'p' ? 1 : 2);
    if (hit) { wins[id] = Math.floor(amt * (betOdds(horses, id) + 1)); back += wins[id]; }
  }
  return { wins, back };
}
export const betName = (horses: Horse[], id: string) => {
  const [k, v] = id.split(':');
  if (k === 'x') { const [a, b] = v.split('-').map(Number); return `Exacta ${a}-${b}`; }
  return `#${v} ${horses[+v - 1]?.name ?? ''} to ${k === 'w' ? 'win' : k === 'p' ? 'place' : 'show'}`;
};
