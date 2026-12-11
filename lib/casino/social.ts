// Things players do to each other away from the tables: dice duels for a side pot, bounties and loans.
// One small shared document holds all of it; reactions (emojis over the table) live in one document per room.
import { randomBytes, randomInt } from 'crypto';
import { getMany, put, type Rec } from '../store';
import { Oops } from '../oops';
import { DUEL_OPEN_MS, REACTS, SHOUTS } from './meta';

export interface Duel {
  id: string; from: string; fromName: string; to: string; toName: string; stake: number; at: number;
  done?: { at: number; a: [number, number]; b: [number, number]; winner: string; bounty: number };
}
export interface Iou { id: string; from: string; fromName: string; to: string; toName: string; amount: number; at: number }
export interface Soc { duels: Duel[]; bounty: Record<string, { amount: number; name: string }>; iou: Iou[] }
export const SOC_KEY = 'soc';
const blank = (): Soc => ({ duels: [], bounty: {}, iou: [] });
export const socOf = (rec: Rec | undefined): Soc => ({ ...blank(), ...((rec?.value as Soc | undefined) || {}) });
const newId = () => randomBytes(5).toString('base64url');

/** Change the shared document with compare-and-swap. `fn` may throw to refuse; whatever it returns is handed back. */
export async function socUpdate<T>(fn: (s: Soc, now: number) => T): Promise<T> {
  for (let i = 0; ; i++) {
    const rec = (await getMany([SOC_KEY])).get(SOC_KEY);
    const s = socOf(rec), now = Date.now();
    const out = fn(s, now);
    s.duels = s.duels.filter((d) => !d.done || now - d.done.at < 60000).slice(-60); // finished duels are only kept long enough to be watched
    if (await put(SOC_KEY, rec ? rec.version : 0, s)) return out;
    if (i >= 6) throw new Oops('Busy, try again', 409);
  }
}

/** What one player needs to see. */
export function socView(s: Soc, pub: string, now: number) {
  return {
    duels: s.duels.filter((d) => (d.from === pub || d.to === pub) && (d.done ? now - d.done.at < 20000 : true))
      .map((d) => ({ id: d.id, from: d.fromName, to: d.toName, mine: d.from === pub, stake: d.stake, left: Math.max(0, d.at + DUEL_OPEN_MS - now), done: d.done ? { a: d.done.a, b: d.done.b, won: d.done.winner === pub, bounty: d.done.bounty } : null })),
    bounty: s.bounty[pub]?.amount || 0,
    owe: s.iou.filter((x) => x.to === pub).map((x) => ({ id: x.id, name: x.fromName, amount: x.amount })),
    owed: s.iou.filter((x) => x.from === pub).map((x) => ({ id: x.id, name: x.toName, amount: x.amount })),
  };
}
export type SocView = ReturnType<typeof socView>;
/** For the leaderboard: who has a price on their head and who owes whom. */
export async function socPublic() {
  const s = socOf((await getMany([SOC_KEY])).get(SOC_KEY));
  return { bounty: Object.fromEntries(Object.entries(s.bounty).map(([k, v]) => [k, v.amount])), iou: s.iou.map((x) => ({ from: x.from, fromName: x.fromName, to: x.to, toName: x.toName, amount: x.amount })) };
}

export function addDuel(s: Soc, now: number, from: string, fromName: string, to: string, toName: string, stake: number): Duel {
  if (s.duels.some((d) => !d.done && d.from === from && d.to === to)) throw new Oops(`You already have a duel waiting on ${toName}`);
  if (s.duels.filter((d) => !d.done && d.from === from).length >= 3) throw new Oops('You have three duels waiting already');
  const d: Duel = { id: newId(), from, fromName, to, toName, stake, at: now };
  s.duels.push(d);
  return d;
}
/** Two dice each, highest total wins; ties roll again. The loser's bounty, if any, goes to the winner. */
export function fightDuel(s: Soc, now: number, id: string, pub: string): Duel | null {
  const d = s.duels.find((x) => x.id === id && !x.done && x.to === pub);
  if (!d) return null;
  const two = (): [number, number] => [randomInt(6) + 1, randomInt(6) + 1];
  let a = two(), b = two();
  while (a[0] + a[1] === b[0] + b[1]) { a = two(); b = two(); }
  const winner = a[0] + a[1] > b[0] + b[1] ? d.from : d.to, loser = winner === d.from ? d.to : d.from;
  const bounty = s.bounty[loser]?.amount || 0;
  if (bounty) delete s.bounty[loser];
  d.done = { at: now, a, b, winner, bounty };
  return d;
}
/** Take an open duel off the board: the target declining, or the challenger backing out. */
export function dropDuel(s: Soc, id: string, pub: string): Duel | null {
  const i = s.duels.findIndex((x) => x.id === id && !x.done && (x.to === pub || x.from === pub));
  return i < 0 ? null : s.duels.splice(i, 1)[0];
}
export function addBounty(s: Soc, to: string, name: string, amount: number): number {
  const b = (s.bounty[to] ??= { amount: 0, name });
  b.amount += amount; b.name = name;
  return b.amount;
}
export function addIou(s: Soc, now: number, from: string, fromName: string, to: string, toName: string, amount: number) {
  const x = s.iou.find((i) => i.from === from && i.to === to);
  if (x) { x.amount += amount; x.fromName = fromName; x.toName = toName; } else s.iou.push({ id: newId(), from, fromName, to, toName, amount, at: now });
  // debts in both directions cancel out
  const back = s.iou.find((i) => i.from === to && i.to === from), mine = s.iou.find((i) => i.from === from && i.to === to)!;
  if (back) { const k = Math.min(back.amount, mine.amount); back.amount -= k; mine.amount -= k; s.iou = s.iou.filter((i) => i.amount > 0); }
}
/** Pay down a debt. Returns who gets the chips and how many were actually owed. */
export function payIou(s: Soc, id: string, pub: string, amount: number): { lender: string; paid: number; left: number } | null {
  const x = s.iou.find((i) => i.id === id && i.to === pub);
  if (!x) return null;
  const paid = Math.min(amount, x.amount);
  x.amount -= paid;
  const out = { lender: x.from, paid, left: x.amount };
  s.iou = s.iou.filter((i) => i.amount > 0);
  return out;
}
export function dropIou(s: Soc, id: string, pub: string): Iou | null {
  const i = s.iou.findIndex((x) => x.id === id && x.from === pub);
  return i < 0 ? null : s.iou.splice(i, 1)[0];
}

// ---- reactions
export interface Rx { n: number; who: string; name: string; e: string; at: number; g: string }
interface RxDoc { n: number; items: Rx[] }
export const rxKey = (room: string) => `rx:${room}`;
export const rxAfter = (rec: Rec | undefined, after: unknown, now: number): Rx[] => ((rec?.value as RxDoc | undefined)?.items || []).filter((x) => x.n > (Number(after) || 0) && now - x.at < 6000);
export async function react(room: string, who: string, name: string, e: unknown, g: string): Promise<void> {
  const text = String(e);
  if (!REACTS.includes(text) && !SHOUTS.includes(text)) throw new Oops('Pick a reaction from the tray');
  for (let i = 0; i < 4; i++) {
    const rec = (await getMany([rxKey(room)])).get(rxKey(room));
    const doc: RxDoc = (rec?.value as RxDoc | undefined) || { n: 0, items: [] };
    const now = Date.now();
    if (doc.items.some((x) => x.who === who && now - x.at < 350)) return; // one at a time
    doc.items = [...doc.items, { n: ++doc.n, who, name, e: text, at: now, g }].slice(-24);
    if (await put(rxKey(room), rec ? rec.version : 0, doc)) return;
  }
}
