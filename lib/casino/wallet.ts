// A player's bankroll, lifetime stats and the single entry point for every casino request.
import { randomBytes, randomInt } from 'crypto';
import { getMany, put } from '../store';
import { Oops } from '../oops';
import { chatAfter, chatBeat, chatKey, say, type ChatMsg } from '../chat';
import { spin } from './slots';
import { act, bjHasRoom, bjSeated, blankTally, ledger, newTable, stake, tableView, tick, touch, type CasinoTable, type Kind, type TableViewAny, type Tally } from './tables';
import type { Wheel } from './roulette';
import { FLAIR, ICONS, REACTION_MAX } from './games';

export const BANKROLL = 10000;
export const ATM_AMOUNTS = [1000, 5000, 25000, 100000, 500000, 1000000];
export const ATM_FEE = 0.0925;
export const atmFee = (amount: number) => Math.ceil(amount * ATM_FEE);
const rng = (n: number) => randomInt(n);

export type GameStats = Tally;
export interface PokerStats { tournaments: number; wins: number; podiums: number; hands: number; handsWon: number; showdowns: number; showdownsWon: number; bigPot: number }
export const STAT_GAMES = ['bj', 'roulette', 'craps', 'bubble', 'slots'] as const;
export type StatGame = (typeof STAT_GAMES)[number];
const blankPoker = (): PokerStats => ({ tournaments: 0, wins: 0, podiums: 0, hands: 0, handsWon: 0, showdowns: 0, showdownsWon: 0, bigPot: 0 });

/** What has already been copied from one table's ledger into this bankroll. */
interface Synced { ep: string; at: number; open: boolean; net: number; t: Tally }
interface Wallet {
  id: string; token: string; pub: string; name: string; chips: number; rebuys: number; createdAt: number;
  stats: Record<StatGame, GameStats> & { atm?: GameStats; tips?: GameStats }; poker: PokerStats; synced: Record<string, Synced>;
  own?: string[]; wear?: { chair?: string; plate?: string }; // flair bought with chips, and what is on show
  rx?: [string, string]; icon?: string; // player card: what they say after big wins / losses, and their lucky charm
  bj?: any; craps?: any; bubble?: any; roulette?: any; // left over from the single-player version
}

const key = (id: string) => `w:${id}`;
/** fill in fields that older saved bankrolls do not have */
function fix(w: Wallet): Wallet {
  w.pub ??= randomBytes(6).toString('base64url');
  w.name ??= '';
  w.createdAt ??= Date.now();
  w.stats ??= {} as Wallet['stats'];
  for (const g of STAT_GAMES) w.stats[g] ??= blankTally();
  w.poker ??= blankPoker();
  w.synced ??= {};
  return w;
}
/** Chips that were sitting on a single-player table when the shared tables arrived go back to the rack. */
function migrate(w: Wallet): boolean {
  if (!w.bj && !w.craps && !w.bubble && !w.roulette) return false;
  const total = (s: any): number => {
    if (!s) return 0;
    const sum = (o: any) => Object.values(o || {}).reduce((a: number, b: any) => a + (typeof b === 'number' ? b : (b.flat || 0) + (b.odds || 0)), 0);
    return (s.pass || 0) + (s.passOdds || 0) + (s.dont || 0) + (s.dontOdds || 0) + (s.come || 0) + (s.dontCome || 0) + (s.field || 0) + sum(s.comePts) + sum(s.dcPts) + sum(s.place) + sum(s.hard) + sum(s.props);
  };
  w.chips += total(w.craps) + total(w.bubble);
  if (w.bj && (w.bj.phase === 'play' || w.bj.phase === 'insurance')) w.chips += (w.bj.hands || []).reduce((a: number, h: any) => a + (h.bet || 0), 0) + (w.bj.insurance || 0);
  delete w.bj; delete w.craps; delete w.bubble; delete w.roulette;
  return true;
}
function record(w: Wallet, g: StatGame, wagered: number, returned: number) {
  const s = w.stats[g];
  const net = returned - wagered;
  s.played++; s.wagered += wagered; s.returned += returned;
  if (net > 0) { s.won++; s.bigWin = Math.max(s.bigWin, net); } else if (net < 0) { s.lost++; s.bigLoss = Math.max(s.bigLoss, -net); } else s.push++;
}
const view = (w: Wallet) => ({ chips: w.chips, rebuys: w.rebuys, name: w.name, pub: w.pub, stats: w.stats, poker: w.poker, rx: w.rx ?? ['', ''], icon: w.icon ?? '', own: w.own ?? [], wear: w.wear ?? {} });
export type WalletView = ReturnType<typeof view>;
export interface CasinoState { wallet: WalletView; table: TableViewAny | null; chat: ChatMsg[]; room: string; now: number; id?: string; token?: string; last?: any; tbl?: number }
const cleanLine = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, REACTION_MAX);
const cleanName = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

// ---- rooms and tables
export const DEFAULT_ROOM = 'VEGAS';
export const cleanRoom = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || DEFAULT_ROOM;
const KINDS: Record<string, Kind> = { bj: 'bj', bjhigh: 'bj', roulette: 'roulette', craps: 'craps', bubble: 'bubble' };
/** A room opens another blackjack table whenever every seat at the ones before it is taken. */
export const BJ_TABLES = 8;
const tableKey = (room: string, kind: Kind, wheel: Wheel, high: boolean, n = 1) => `ct:${room}:${kind === 'roulette' ? `roulette-${wheel}` : high ? 'bjhigh' : kind}${n > 1 ? `~${n}` : ''}`;
/** The table this player is already seated at, else the first one with a free seat. */
async function pickBjTable(room: string, high: boolean, pub: string): Promise<number> {
  const keys = Array.from({ length: BJ_TABLES }, (_, i) => tableKey(room, 'bj', 'us', high, i + 1));
  const recs = await getMany(keys);
  const ts = keys.map((k) => (recs.get(k)?.value ?? null) as CasinoTable | null);
  const mine = ts.findIndex((t) => bjSeated(t, pub));
  if (mine >= 0) return mine + 1;
  const free = ts.findIndex((t) => bjHasRoom(t, pub));
  return free >= 0 ? free + 1 : BJ_TABLES;
}

// ---- hot streaks: the room owner can make a player's next few rounds at the table games winners
interface Rig { id: string; n: number; at: number; left: number; tkey?: string }
const RIG_PICKUP_MS = 24 * 3600 * 1000;
const rigKey = (pub: string) => `rig:${pub}`;
const cleanPub = (s: unknown) => String(s ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
/** Owner only: give the player with this Player ID `n` winning rounds (0 takes the streak away). */
export async function grantHot(wid: unknown, token: unknown, pubIn: unknown, nIn: unknown): Promise<{ pub: string; left: number }> {
  if (!(await isOwner(wid, token))) throw new Oops('Only the room owner can do that', 403);
  const pub = cleanPub(pubIn), n = Math.max(0, Math.min(25, Math.floor(Number(nIn)) || 0));
  if (!pub) throw new Oops('Pick a player');
  for (let i = 0; i < 5; i++) {
    const rec = (await getMany([rigKey(pub)])).get(rigKey(pub));
    const doc: Rig = { id: randomBytes(6).toString('base64url'), n, at: Date.now(), left: n };
    if (await put(rigKey(pub), rec ? rec.version : 0, doc)) return { pub, left: n };
  }
  throw new Oops('Busy, try again', 409);
}
/** Winning rounds still owed to each of these players. */
export async function hotLeft(pubs: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const recs = await getMany(pubs.map(rigKey));
  for (const p of pubs) { const r = recs.get(rigKey(p))?.value as Rig | undefined; if (r && r.left > 0) out[p] = r.left; }
  return out;
}

const kindOfKey = (k: string): StatGame => { const g = k.split(':')[2].split('~')[0]; return (g.startsWith('roulette') ? 'roulette' : g === 'bjhigh' ? 'bj' : g) as StatGame; };

/** Copy whatever is new in the table's ledger for this player into the bankroll. Safe to repeat. */
function settle(w: Wallet, tkey: string, t: CasinoTable | null, now: number): boolean {
  const m = t ? ledger(t, w.pub) : undefined;
  let s = w.synced[tkey];
  if (!m) { if (s?.open) { s.open = false; return true; } return false; }
  if (!s || s.ep !== m.ep) s = w.synced[tkey] = { ep: m.ep, at: now, open: false, net: 0, t: blankTally() };
  const open = stake(t!, w.pub) > 0;
  if (s.net === m.net && s.t.played === m.st.played && s.open === open) return false;
  w.chips += m.net - s.net;
  const g = w.stats[kindOfKey(tkey)];
  for (const f of ['played', 'won', 'lost', 'push', 'wagered', 'returned'] as const) g[f] += m.st[f] - s.t[f];
  g.bigWin = Math.max(g.bigWin, m.st.bigWin);
  g.bigLoss = Math.max(g.bigLoss, m.st.bigLoss);
  w.synced[tkey] = { ep: m.ep, at: now, open, net: m.net, t: { ...m.st } };
  return true;
}

// ---- moving to another device: a short one-time code stands in for the bankroll's id and token
const LINK_MS = 10 * 60000;
const LINK_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const linkKey = (code: string) => `link:${code}`;
const cleanCode = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
async function useLink(codeIn: unknown, room: string): Promise<CasinoState> {
  const code = cleanCode(codeIn);
  const bad = () => new Oops('That code is not valid — get a fresh one on your other device', 404);
  if (code.length !== 6) throw bad();
  const rec = (await getMany([linkKey(code)])).get(linkKey(code));
  const doc = rec?.value as { wid?: string; exp?: number } | undefined;
  if (!rec || !doc?.wid || Date.now() > (doc.exp ?? 0)) throw bad();
  if (!(await put(linkKey(code), rec.version, { used: Date.now() }))) throw bad(); // one use only
  const wr = (await getMany([key(doc.wid)])).get(key(doc.wid));
  if (!wr) throw bad();
  const w = fix(wr.value as Wallet);
  return { wallet: view(w), table: null, chat: [], room, now: Date.now(), id: w.id, token: w.token };
}

export async function casino(body: any): Promise<CasinoState> {
  const room = cleanRoom(body.room);
  if (body.op === 'linkuse') return useLink(body.code, room);
  if (body.op === 'open' && !body.wid) {
    const w = fix({ id: randomBytes(9).toString('base64url'), token: randomBytes(12).toString('base64url'), chips: BANKROLL, rebuys: 0, name: cleanName(body.name) } as Wallet);
    if (!(await put(key(w.id), 0, w))) throw new Oops('Could not open a bankroll, try again', 500);
    return { wallet: view(w), table: null, chat: [], room, now: Date.now(), id: w.id, token: w.token };
  }
  const wkey = key(String(body.wid));
  const kind = KINDS[String(body.game)];
  const wheel: Wheel = body.wheel === 'eu' ? 'eu' : 'us';
  const high = body.game === 'bjhigh';
  let tbl = kind === 'bj' ? Math.max(0, Math.min(BJ_TABLES, Math.floor(Number(body.tbl)) || 0)) : 1; // 0 = seat me wherever there is room
  let tkey = kind ? tableKey(room, kind, wheel, high, tbl || 1) : '';
  let picked = false;
  const rkey = kind && body.pub ? rigKey(cleanPub(body.pub)) : '';
  const ckey = chatKey(`c:${room}`);
  const tableOp = !!kind && !['state', 'open', 'chat', 'name', 'atm', 'profile', 'buy', 'wear', 'linkcode'].includes(String(body.op));

  // ---- the table: advance it, apply the player's action, save with compare-and-swap
  let w!: Wallet, wver = 0, t: CasinoTable | null = null, chat: ChatMsg[] = [], now = Date.now(), note: string | void = undefined;
  for (let i = 0; ; i++) {
    const recs = await getMany([wkey, ckey, ...(rkey ? [rkey] : []), ...(tkey ? [tkey] : [])]);
    const wr = recs.get(wkey);
    if (!wr || (wr.value as Wallet).token !== body.token) throw new Oops('Bankroll not found', 404);
    w = fix(wr.value as Wallet); wver = wr.version;
    chat = chatAfter(await chatBeat(ckey, recs.get(ckey)), body.chatAfter);
    now = Date.now();
    if (!kind) break;
    const tr = recs.get(tkey);
    if (kind === 'bj' && !picked && (!tbl || !bjHasRoom(tr ? (tr.value as CasinoTable) : null, w.pub))) {
      // no table chosen yet, or the chosen one is full: sit where there is room (a new table opens when all are full)
      picked = true;
      tbl = await pickBjTable(room, high, w.pub);
      tkey = tableKey(room, kind, wheel, high, tbl);
      continue;
    }
    t = tr ? (tr.value as CasinoTable) : newTable(kind, wheel, high);
    const rr = rkey && body.pub === w.pub ? recs.get(rkey) : undefined;
    const rig = rr?.value as Rig | undefined;
    const mine = !!rig && (rig.tkey ? rig.tkey === tkey : now - rig.at < RIG_PICKUP_MS); // a streak is used at one table: the first one they sit at
    const grant = rig ? { id: rig.id, n: mine ? rig.n : 0 } : undefined; // anywhere else, a newer grant just ends an older streak
    let changed = touch(t, w.pub, w.name, now, { rx: w.rx, icon: w.icon, chair: w.wear?.chair, plate: w.wear?.plate }, grant);
    changed = tick(t, now) || changed;
    if (tableOp) {
      const m = ledger(t, w.pub)!;
      const s = w.synced[tkey];
      const avail = w.chips + m.net - (s && s.ep === m.ep ? s.net : 0);
      try { note = act(t, w.pub, body, avail, now); } catch (e) { throw e instanceof Oops ? e : new Oops((e as Error).message); }
      changed = true;
    }
    if (!changed || (await put(tkey, tr ? tr.version : 0, t))) {
      // keep the owner's view of the streak up to date: which table it is being used at and how many wins are left
      const m = ledger(t, w.pub);
      if (rig && rr && mine && m?.rigId === rig.id && (rig.tkey !== tkey || rig.left !== (m.hot || 0))) await put(rkey, rr.version, { ...rig, tkey, left: m.hot || 0 }).catch(() => false);
      break;
    }
    if (i >= 6) throw new Oops('Busy, try again', 409);
  }

  // ---- the bankroll: pick up table results, then wallet-only requests
  let last: unknown;
  for (let i = 0; ; i++) {
    if (i > 0) {
      const wr = (await getMany([wkey])).get(wkey);
      if (!wr) throw new Oops('Bankroll not found', 404);
      w = fix(wr.value as Wallet); wver = wr.version;
    }
    let dirty = migrate(w);
    if (tkey) dirty = settle(w, tkey, t, now) || dirty;
    // tables the player walked away from with chips still riding
    const others = Object.entries(w.synced).filter(([k, s]) => k !== tkey && s.open).map(([k]) => k);
    if (others.length) {
      const recs = await getMany(others);
      for (const k of others) {
        const r = recs.get(k);
        const ot = r ? (r.value as CasinoTable) : null;
        if (ot && tick(ot, now)) await put(k, r!.version, ot).catch(() => false);
        dirty = settle(w, k, ot, now) || dirty;
      }
    }
    for (const [k, s] of Object.entries(w.synced)) if (!s.open && now - s.at > 5 * 24 * 3600 * 1000) { delete w.synced[k]; dirty = true; }

    if (body.op === 'name') {
      const n = cleanName(body.name);
      if (!n) throw new Oops('Enter a name');
      w.name = n; dirty = true;
    } else if (body.op === 'profile') {
      // the player card: name, lucky charm, and what to say after a big win or a big loss
      const n = cleanName(body.name);
      if (!n) throw new Oops('Enter a name');
      w.name = n;
      w.rx = [cleanLine(body.win), cleanLine(body.loss)];
      w.icon = ICONS.includes(String(body.icon)) ? String(body.icon) : '';
      dirty = true;
    } else if (body.op === 'linkcode') {
      for (let n = 0; n < 5 && !last; n++) {
        const code = Array.from({ length: 6 }, () => LINK_ABC[rng(LINK_ABC.length)]).join('');
        const old = (await getMany([linkKey(code)])).get(linkKey(code));
        if (old && !(old.value as { used?: number }).used && Date.now() < ((old.value as { exp?: number }).exp ?? 0)) continue; // someone else's live code
        if (await put(linkKey(code), old ? old.version : 0, { wid: w.id, exp: now + LINK_MS })) last = { code, minutes: LINK_MS / 60000 };
      }
      if (!last) throw new Oops('Busy, try again', 409);
    } else if (body.op === 'buy') {
      // flair is bought once, kept for good and put on straight away
      const item = String(body.item), f = FLAIR[item];
      if (!f) throw new Oops('The house does not sell that');
      if ((w.own ??= []).includes(item)) throw new Oops('You already own that');
      if (f.price > w.chips) throw new Oops('Not enough chips for that');
      w.chips -= f.price;
      w.own.push(item);
      (w.wear ??= {})[f.slot] = item;
      dirty = true;
    } else if (body.op === 'wear') {
      const slot = body.slot === 'chair' ? 'chair' : 'plate', item = String(body.item || '');
      if (item && !(w.own?.includes(item) && FLAIR[item]?.slot === slot)) throw new Oops('You do not own that');
      (w.wear ??= {})[slot] = item || undefined;
      dirty = true;
    } else if (body.op === 'atm') {
      // The ATM by the cage: chips on demand, for a 9.25% "convenience" fee. Every trip is on the leaderboard.
      const amt = Math.floor(Number(body.amount));
      if (!ATM_AMOUNTS.includes(amt)) throw new Oops('The machine only dispenses the amounts on the buttons');
      const fee = atmFee(amt);
      const a = (w.stats.atm ??= blankTally());
      w.chips += amt - fee;
      a.played++; a.wagered += amt; a.returned += amt - fee; a.lost += fee; a.bigLoss = Math.max(a.bigLoss, fee);
      last = { amount: amt, fee, got: amt - fee, trips: a.played, fees: a.lost };
      dirty = true;
    } else if (body.game === 'slots' && body.op === 'spin') {
      const amt = Math.floor(Number(body.amount));
      if (!(amt >= 5)) throw new Oops('The minimum bet is 5');
      if (amt > w.chips) throw new Oops('Not enough chips');
      const r = spin(rng);
      w.chips += amt * r.pays - amt;
      record(w, 'slots', amt, amt * r.pays);
      last = { ...r, bet: amt, won: amt * r.pays };
      dirty = true;
    }
    if (!dirty || (await put(wkey, wver, w))) break;
    if (i >= 5) throw new Oops('Busy, try again', 409);
  }

  if (note && body.op === 'tip') await creditTipJar(Math.floor(Number(body.amount)));
  if (note) { // drinks and tips are announced to the room
    try {
      await say(`c:${room}`, w.pub, w.name || 'Guest', note);
      chat = chatAfter((await getMany([ckey])).get(ckey), body.chatAfter);
    } catch { /* chatting too fast: the drink still arrives */ }
  }
  if (body.op === 'chat') {
    if (!w.name) throw new Oops('Pick a name first');
    await say(`c:${room}`, w.pub, w.name, body.text);
    chat = chatAfter((await getMany([ckey])).get(ckey), body.chatAfter);
  }
  const m = t ? ledger(t, w.pub) : undefined;
  return { wallet: view(w), table: t && m ? tableView(t, w.pub, w.chips, now) : null, chat, room, now, last, tbl: kind === 'bj' ? tbl : undefined };
}

/** Dealer tips are paid into the room owner's bankroll (player A3nsCwT2); POKER_TIP_WALLET overrides which bankroll that is. */
const TIP_WALLET = '1VcDm8hEqiFY'; // a bankroll id, not a credential: nothing can be done with it without that bankroll's token
async function creditTipJar(amount: number) {
  const wid = process.env.POKER_TIP_WALLET || TIP_WALLET;
  if (!wid || !(amount > 0)) return;
  try {
    for (let i = 0; i < 5; i++) {
      const rec = (await getMany([key(wid)])).get(key(wid));
      if (!rec) return;
      const w = fix(rec.value as Wallet);
      const s = (w.stats.tips ??= blankTally());
      w.chips += amount;
      s.played++; s.returned += amount; s.bigWin = Math.max(s.bigWin, amount);
      if (await put(key(wid), rec.version, w)) return;
    }
  } catch { /* the tip was still taken from the tipper; it just stays with the house */ }
}

/** The room owner sees every stat on the leaderboard; everyone else sees the short public board. */
export async function isOwner(wid: unknown, token: unknown): Promise<boolean> {
  return wid === (process.env.POKER_TIP_WALLET || TIP_WALLET) && (await ownsWallet(wid, token));
}

/** Is this a real bankroll owned by the caller? Used to attach poker results to a player. */
export async function ownsWallet(wid: unknown, token: unknown): Promise<boolean> {
  if (typeof wid !== 'string' || !wid) return false;
  const rec = (await getMany([key(wid)])).get(key(wid));
  return !!rec && (rec.value as Wallet).token === token;
}

/** Add poker results to players' lifetime stats. */
export async function recordPoker(updates: { wid: string; add: Partial<PokerStats> }[]) {
  await Promise.all(updates.map(async (u) => {
    for (let i = 0; i < 4; i++) {
      const rec = (await getMany([key(u.wid)])).get(key(u.wid));
      if (!rec) return;
      const w = fix(rec.value as Wallet);
      for (const [k, v] of Object.entries(u.add) as [keyof PokerStats, number][]) {
        w.poker[k] = k === 'bigPot' ? Math.max(w.poker[k], v) : w.poker[k] + v;
      }
      if (await put(key(u.wid), rec.version, w)) return;
    }
  }));
}
