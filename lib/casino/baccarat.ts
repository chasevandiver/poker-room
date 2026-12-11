// Punto banco baccarat with the standard third-card rules. Banker pays 19:20 (5% commission), tie pays 8:1.
import type { Rng } from './slots';

export const BAC_MIN = 5;
export type BacSide = 'player' | 'banker' | 'tie';
export const BAC_PAYS: Record<BacSide, string> = { player: '1 : 1', banker: '0.95 : 1', tie: '8 : 1' };
const val = (c: number) => { const r = c >> 2; return r === 12 ? 1 : r >= 8 ? 0 : r + 2; };
export const bacTotal = (cards: number[]) => cards.reduce((a, c) => a + val(c), 0) % 10;

export function playBaccarat(rng: Rng): { player: number[]; banker: number[]; pt: number; bt: number; winner: BacSide } {
  const used = new Map<number, number>(); // eight decks: each card can appear up to eight times
  const draw = () => { for (;;) { const c = rng(52); if ((used.get(c) || 0) < 8) { used.set(c, (used.get(c) || 0) + 1); return c; } } };
  const player = [draw()], banker = [draw()];
  player.push(draw()); banker.push(draw());
  if (bacTotal(player) < 8 && bacTotal(banker) < 8) {
    let third = -1;
    if (bacTotal(player) <= 5) { player.push(draw()); third = val(player[2]); }
    const b = bacTotal(banker);
    const hit = third < 0 ? b <= 5 : b <= 2 || (b === 3 && third !== 8) || (b === 4 && third >= 2 && third <= 7) || (b === 5 && third >= 4 && third <= 7) || (b === 6 && third >= 6 && third <= 7);
    if (hit) banker.push(draw());
  }
  const pt = bacTotal(player), bt = bacTotal(banker);
  return { player, banker, pt, bt, winner: pt > bt ? 'player' : bt > pt ? 'banker' : 'tie' };
}
/** Chips returned (stakes included) for a set of bets. */
export function bacPay(bets: Record<BacSide, number>, winner: BacSide): number {
  if (winner === 'tie') return bets.tie * 9 + bets.player + bets.banker; // player and banker bets push
  return winner === 'player' ? bets.player * 2 : bets.banker + Math.floor(bets.banker * 0.95);
}
