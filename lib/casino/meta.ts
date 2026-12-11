// Things that sit on top of the games: levels, daily challenges, the lucky wheel, the weekly tournament and table looks.
// Pure rules only (no storage), so the browser can use them too.

// ---- levels
export const XP_ROUND = 10;
/** XP for one round: a little for playing, more for betting bigger (capped), a touch for winning. */
export const xpFor = (rounds: number, wagered: number, wins: number) => rounds * XP_ROUND + Math.min(100 * Math.max(1, rounds), Math.floor(wagered / 100)) + wins * 5;
/** Total XP needed to reach a level (level 1 = 0). */
export const xpAt = (level: number) => Math.round(200 * Math.pow(Math.max(0, level - 1), 1.6));
export const MAX_LEVEL = 50;
export function levelOf(xp: number): number {
  let l = 1;
  while (l < MAX_LEVEL && xp >= xpAt(l + 1)) l++;
  return l;
}
export const levelBonus = (level: number) => 250 * level;

// ---- looks unlocked by level
export interface Look { id: string; name: string; level: number; kind: 'felt' | 'dice' | 'chip' }
export const LOOKS: Look[] = [
  { id: 'felt-green', name: 'Classic green', level: 1, kind: 'felt' },
  { id: 'felt-blue', name: 'Midnight blue', level: 2, kind: 'felt' },
  { id: 'felt-red', name: 'Crimson', level: 4, kind: 'felt' },
  { id: 'felt-purple', name: 'Royal purple', level: 7, kind: 'felt' },
  { id: 'felt-black', name: 'Black diamond', level: 10, kind: 'felt' },
  { id: 'felt-rose', name: 'Rose gold', level: 15, kind: 'felt' },
  { id: 'dice-red', name: 'Casino red', level: 1, kind: 'dice' },
  { id: 'dice-ivory', name: 'Ivory', level: 3, kind: 'dice' },
  { id: 'dice-green', name: 'Emerald', level: 5, kind: 'dice' },
  { id: 'dice-blue', name: 'Sapphire', level: 8, kind: 'dice' },
  { id: 'dice-black', name: 'Blackout', level: 12, kind: 'dice' },
  { id: 'dice-gold', name: 'Solid gold', level: 18, kind: 'dice' },
  { id: 'chip-auto', name: 'House pick', level: 1, kind: 'chip' },
  { id: 'chip-gold', name: 'Gold', level: 6, kind: 'chip' },
  { id: 'chip-pink', name: 'Hot pink', level: 9, kind: 'chip' },
  { id: 'chip-neon', name: 'Neon', level: 13, kind: 'chip' },
  { id: 'chip-diamond', name: 'Diamond', level: 20, kind: 'chip' },
];
export const LOOK: Record<string, Look> = Object.fromEntries(LOOKS.map((l) => [l.id, l]));
/** The table colour number for an unlocked chip colour (8 and up; 0–7 are handed out by the house). */
export const CHIP_COL: Record<string, number> = { 'chip-gold': 8, 'chip-pink': 9, 'chip-neon': 10, 'chip-diamond': 11 };
export const unlockedAt = (level: number) => LOOKS.filter((l) => l.level === level);

// ---- daily challenges: the same three for everyone, new every day
export type QuestKind = 'play' | 'win' | 'wager' | 'big' | 'games';
export interface Quest { kind: QuestKind; game?: string; goal: number; text: string; reward: number }
export interface QuestProg { g: Record<string, number>; won: number; wagered: number; big: number }
const PLAY: [string, number, string][] = [
  ['bj', 10, 'Play 10 hands of blackjack'], ['roulette', 8, 'Play 8 spins of roulette'], ['craps', 15, 'Bet on 15 rolls at the craps table'], ['slots', 25, 'Spin the slots 25 times'],
  ['vpoker', 10, 'Play 10 hands of video poker'], ['baccarat', 10, 'Play 10 hands of baccarat'], ['tcp', 10, 'Play 10 hands of three card poker'], ['crash', 6, 'Ride the Crash rocket 6 times'], ['race', 3, 'Bet on 3 horse races'],
];
function seeded(seed: number) { let s = (seed * 2654435761) >>> 0; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
export function questsFor(day: number): Quest[] {
  const r = seeded(day + 77);
  r(); r();
  const a = PLAY[Math.floor(r() * PLAY.length)];
  let b = PLAY[Math.floor(r() * PLAY.length)];
  if (b === a) b = PLAY[(PLAY.indexOf(a) + 1) % PLAY.length];
  const mid: Quest[] = [
    { kind: 'win', goal: 10, text: 'Win 10 rounds at any game', reward: 1000 },
    { kind: 'wager', goal: 5000, text: 'Bet 5,000 chips in total', reward: 1000 },
    { kind: 'win', goal: 5, text: 'Win 5 rounds at any game', reward: 750 },
    { kind: 'wager', goal: 15000, text: 'Bet 15,000 chips in total', reward: 1500 },
  ];
  const last: Quest[] = [
    { kind: 'big', goal: 1000, text: 'Win 1,000 or more on a single round', reward: 1500 },
    { kind: 'games', goal: 3, text: 'Play three different games', reward: 1500 },
    { kind: 'play', game: b[0], goal: b[1], text: b[2], reward: 1000 },
    { kind: 'big', goal: 2500, text: 'Win 2,500 or more on a single round', reward: 2000 },
  ];
  return [{ kind: 'play', game: a[0], goal: a[1], text: a[2], reward: 750 }, mid[Math.floor(r() * mid.length)], last[Math.floor(r() * last.length)]];
}
export const QUEST_ALL = 2500; // bonus for finishing all three
export const QUEST_XP = 100;
export function questProgress(q: Quest, p: QuestProg): number {
  const g = (k: string) => (k === 'craps' ? (p.g.craps || 0) + (p.g.bubble || 0) : p.g[k] || 0);
  switch (q.kind) {
    case 'play': return Math.min(q.goal, g(q.game!));
    case 'win': return Math.min(q.goal, p.won);
    case 'wager': return Math.min(q.goal, p.wagered);
    case 'big': return p.big >= q.goal ? q.goal : 0;
    case 'games': return Math.min(q.goal, Object.entries(p.g).filter(([k, n]) => n > 0 && k !== 'bubble').length + (p.g.bubble && !p.g.craps ? 1 : 0));
  }
}

// ---- the lucky wheel: the daily bonus
export const WHEEL = [500, 1000, 750, 2500, 500, 1500, 1000, 5000, 750, 2000, 500, 10000];
const WHEEL_W = [16, 12, 14, 6, 16, 9, 12, 3, 14, 7, 16, 1];
export const WHEEL_TOTAL = WHEEL_W.reduce((a, b) => a + b, 0);
/** Which slice a number in [0, WHEEL_TOTAL) lands on. */
export function wheelSlot(n: number): number { for (let i = 0; i < WHEEL.length; i++) { n -= WHEEL_W[i]; if (n < 0) return i; } return 0; }
export const streakBonus = (streak: number) => 250 * Math.min(7, streak);

// ---- the weekly tournament: everyone gets the same stack, biggest stack on Sunday night wins
export const WEEKLY_ROOM = 'WEEKLY';
export const WEEKLY_STACK = 10000;
/** Weeks run Monday to Sunday (US Central standard time). */
export const weekOfDay = (day: number) => Math.floor((day - 4) / 7);
export const weekEndsAt = (week: number) => ((week + 1) * 7 + 4) * 86400000 + 6 * 3600000;

// ---- reactions: emojis and shouts that float over the table for everyone
export const REACTS = ['👏', '🔥', '😂', '😱', '💀', '🍀', '🤑', '😭'];
export const SHOUTS = ['Let’s go!', 'Shooter!', 'One more time!', 'Pay me!', 'Ouch…', 'Boo!', 'Rigged!', 'Nice hit!'];

// ---- duels: a dice-off between two players for a side pot
export const DUEL_MIN = 100;
export const DUEL_OPEN_MS = 10 * 60000;
