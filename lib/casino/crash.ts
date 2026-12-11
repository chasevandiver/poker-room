// Crash: everyone bets, a multiplier climbs from 1.00x, and you cash out before it crashes.
// Pure rules (no I/O) so the server and the browser draw the same curve.

/** Growth rate of the multiplier per millisecond: 2x after about 7.7 s, 10x after about 25 s. */
export const CRASH_K = 0.00009;
export const CRASH_MAX = 1000;
export const CRASH_BET_MS = 8000; // betting window, starting when the first bet goes down
export const CRASH_SHOW_MS = 4000; // how long the wreck stays on screen
/** The multiplier `ms` after take-off, to the cent. */
export const crashAt = (ms: number) => Math.max(1, Math.floor(Math.exp(CRASH_K * Math.max(0, ms)) * 100) / 100);
/** When the multiplier reaches `x`. */
export const crashMs = (x: number) => Math.log(Math.max(1, x)) / CRASH_K;
/**
 * Where a round crashes, from a uniform random number in [0, 1). The chance of reaching any multiplier x is 0.97 / x,
 * so cashing out anywhere returns 97% on average (3% house edge); 3 rounds in 100 crash at once on 1.00x.
 */
export function crashPoint(u: number): number {
  return Math.min(CRASH_MAX, Math.max(1, Math.floor((0.97 / (1 - Math.min(u, 0.999999999))) * 100) / 100));
}
