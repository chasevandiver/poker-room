// A player's bankroll, lifetime stats and the single entry point for every casino request.
import { randomBytes, randomInt } from 'crypto';
import { getMany, leaderboardRows, put } from '../store';
import { shuffledDeck } from '../cards';
import { VP_MIN, vpRank } from './vpoker';
import { BAC_MIN, bacPay, playBaccarat, type BacSide } from './baccarat';
import { TCP_MIN, tcpSettle } from './tcp';
import { Oops } from '../oops';
import { chatAfter, chatBeat, chatKey, say, type ChatMsg } from '../chat';
import { FREE_MULT, FREE_SPINS, openChests, spin } from './slots';
import { CHIP_COL, DUEL_MIN, LOOK, QUEST_ALL, QUEST_XP, WEEKLY_ROOM, WEEKLY_STACK, WHEEL, WHEEL_TOTAL, levelBonus, levelOf, questProgress, questsFor, streakBonus, unlockedAt, weekEndsAt, weekOfDay, wheelSlot, xpAt, xpFor, type QuestProg } from './meta';
import { SOC_KEY, addBounty, addDuel, addIou, dropDuel, dropIou, fightDuel, payIou, react, rxAfter, rxKey, socOf, socUpdate, socView, type Rx, type SocView } from './social';
import { act, bjHasRoom, bjSeated, blankTally, ledger, newTable, stake, tableView, tick, touch, type CasinoTable, type Kind, type TableViewAny, type Tally } from './tables';
import type { Wheel } from './roulette';
import { BADGES, BIG_WIN, FLAIR, GAME_NAMES, ICONS, REACTION_MAX } from './games';

export const BANKROLL = 10000;
export const ATM_AMOUNTS = [1000, 5000, 25000, 100000, 500000, 1000000];
export const ATM_FEE = 0.0925;
export const atmFee = (amount: number) => Math.ceil(amount * ATM_FEE);
const rng = (n: number) => randomInt(n);

export type GameStats = Tally;
export interface PokerStats { tournaments: number; wins: number; podiums: number; hands: number; handsWon: number; showdowns: number; showdownsWon: number; bigPot: number }
export const STAT_GAMES = ['bj', 'roulette', 'craps', 'bubble', 'slots', 'vpoker', 'baccarat', 'tcp', 'crash', 'race'] as const;
export type StatGame = (typeof STAT_GAMES)[number];
const blankPoker = (): PokerStats => ({ tournaments: 0, wins: 0, podiums: 0, hands: 0, handsWon: 0, showdowns: 0, showdownsWon: 0, bigPot: 0 });

/** What has already been copied from one table's ledger into this bankroll. */
interface Synced { ep: string; at: number; open: boolean; net: number; t: Tally }
/** Level, and this week's tournament stack. Kept inside `stats` so the leaderboard can show it. */
interface Meta { xp: number; lvl?: number; wk?: number; wkChips?: number; wkRounds?: number; pwk?: number; pwkChips?: number; pwkRounds?: number; pwkDone?: boolean; trophies?: number }
export const WEEKLY_PRIZE = 25000;
interface Wallet {
  id: string; token: string; pub: string; name: string; chips: number; rebuys: number; createdAt: number;
  stats: Record<StatGame, GameStats> & { atm?: GameStats; tips?: GameStats; today?: GameStats & { day: number }; meta?: Meta }; poker: PokerStats; synced: Record<string, Synced>;
  giftN?: number; sent?: number; // chips from friends already collected (by sequence number), and chips given away
  daily?: { day: number; streak: number; best: number };
  vp?: { bet: number; cards: number[]; deck: number[]; wk?: boolean }; // a video poker hand waiting for the draw
  tcp?: { ante: number; pp: number; me: number[]; dealer: number[]; wk?: boolean }; // a three card poker hand waiting for play / fold
  fs?: { left: number; bet: number; won: number; wk?: boolean }; pick?: { bet: number; wk?: boolean }; // slots bonus: free spins left, or a prize chest to open
  dq?: QuestProg & { day: number; got: number[] }; // today's challenges
  look?: { felt?: string; dice?: string; chip?: string }; // table looks unlocked by level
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
/** Level and tournament record; older bankrolls get credit for the rounds they have already played. */
function meta(w: Wallet): Meta {
  if (!w.stats.meta) {
    const xp = STAT_GAMES.reduce((a, g) => a + (w.stats[g]?.played || 0), 0) * 10;
    w.stats.meta = { xp, lvl: levelOf(xp) };
  }
  return w.stats.meta;
}
/** A new week: everyone's tournament stack starts over. Returns true when something changed. */
function rollWeek(w: Wallet, now: number): boolean {
  const m = meta(w), wk = weekOfDay(dayOf(now));
  if (m.wk === wk) return false;
  if (m.wk != null) { m.pwk = m.wk; m.pwkChips = m.wkChips; m.pwkRounds = m.wkRounds; m.pwkDone = !(m.wk === wk - 1 && (m.wkRounds || 0) > 0); }
  m.wk = wk; m.wkChips = WEEKLY_STACK; m.wkRounds = 0;
  return true;
}
const isWeekly = (tkey: string) => tkey.split(':')[1] === WEEKLY_ROOM;
/** Swap the bankroll with the tournament stack, so a game played in the tournament room bets and pays in tournament chips. */
function swap(w: Wallet) { const m = meta(w), c = w.chips; w.chips = m.wkChips ?? WEEKLY_STACK; m.wkChips = c; }
function quests(w: Wallet, now: number) {
  const d = dayOf(now);
  if (w.dq?.day !== d) w.dq = { day: d, g: {}, won: 0, wagered: 0, big: 0, got: [] };
  return w.dq;
}
/** Everything a finished round earns besides chips: XP, challenge progress, tournament rounds. */
function earn(w: Wallet, g: StatGame, weekly: boolean, rounds: number, wins: number, wagered: number, returned: number, now: number) {
  if (rounds <= 0) return;
  const m = meta(w), q = quests(w, now);
  m.xp += xpFor(rounds, wagered, wins);
  q.g[g] = (q.g[g] || 0) + rounds; q.won += wins; q.wagered += wagered;
  if (rounds === 1) q.big = Math.max(q.big, returned - wagered);
  if (weekly) m.wkRounds = (m.wkRounds || 0) + rounds;
}
/** Days roll over at midnight US Central (standard time). */
export const dayOf = (now: number) => Math.floor((now - 6 * 3600000) / 86400000);
function today(w: Wallet, now: number) {
  const d = dayOf(now);
  if (w.stats.today?.day !== d) w.stats.today = { ...blankTally(), day: d };
  return w.stats.today;
}
interface Big { amount: number; game: string }
/** Wins worth telling the room about. */
const bigEnough = (wagered: number, returned: number) => returned - wagered >= BIG_WIN && (returned >= 3 * wagered || returned - wagered >= 10 * BIG_WIN);
function record(w: Wallet, g: StatGame, wagered: number, returned: number, now: number, big?: Big[], weekly = false) {
  const s = w.stats[g];
  const net = returned - wagered;
  earn(w, g, weekly, 1, net > 0 ? 1 : 0, wagered, returned, now);
  const d = today(w, now);
  d.played++; d.wagered += wagered; d.returned += returned; if (net > 0) d.won++;
  if (big && bigEnough(wagered, returned)) big.push({ amount: net, game: g });
  s.played++; s.wagered += wagered; s.returned += returned;
  if (net > 0) { s.won++; s.bigWin = Math.max(s.bigWin, net); } else if (net < 0) { s.lost++; s.bigLoss = Math.max(s.bigLoss, -net); } else s.push++;
}
/** Badges this player has earned, best first. */
function badgesOf(w: Wallet): string[] {
  const games = STAT_GAMES.map((g) => w.stats[g]);
  const rounds = games.reduce((a, g) => a + g.played, 0);
  const has: Record<string, boolean> = {
    champ: w.poker.wins > 0, whale: games.some((g) => g.bigWin >= 100000), million: w.chips >= 1000000, grinder: rounds >= 1000,
    tour: games.every((g) => g.played > 0), week: (w.daily?.best || 0) >= 7, santa: (w.sent || 0) >= 10000, flex: (w.own?.length || 0) >= 3,
    atm: (w.stats.atm?.played || 0) >= 10, regular: rounds >= 100, first: rounds >= 1, weekly: (w.stats.meta?.trophies || 0) > 0, vet: levelOf(w.stats.meta?.xp || 0) >= 10,
  };
  return Object.keys(BADGES).filter((k) => has[k]);
}
const badgeIcons = (w: Wallet) => badgesOf(w).slice(0, 3).map((k) => BADGES[k].icon).join('');
const view = (w: Wallet, now = Date.now(), weekly = false) => {
  const d = dayOf(now), streak = w.daily && w.daily.day >= d - 1 ? w.daily.streak : 0;
  const m = meta(w), level = levelOf(m.xp), wk = weekOfDay(d), cur = m.wk === wk;
  const dq = w.dq?.day === d ? w.dq : { g: {}, won: 0, wagered: 0, big: 0, got: [] as number[] };
  const qs = questsFor(d).map((q, i) => ({ text: q.text, goal: q.goal, reward: q.reward, prog: questProgress(q, dq), got: dq.got.includes(i) }));
  return {
    level, xp: m.xp, xpLo: xpAt(level), xpHi: xpAt(level + 1), look: w.look ?? {},
    quests: qs, questAll: { reward: QUEST_ALL, ready: qs.every((q) => q.got) && !dq.got.includes(3), got: dq.got.includes(3) },
    weekly: { on: weekly, chips: cur ? m.wkChips ?? WEEKLY_STACK : WEEKLY_STACK, rounds: cur ? m.wkRounds || 0 : 0, endsAt: weekEndsAt(wk), trophies: m.trophies || 0 },
    bank: w.chips, fs: w.fs ? { left: w.fs.left, bet: w.fs.bet, won: w.fs.won } : null, pick: w.pick ? { bet: w.pick.bet } : null,
    chips: weekly ? (cur ? m.wkChips ?? WEEKLY_STACK : WEEKLY_STACK) : w.chips, rebuys: w.rebuys, name: w.name, pub: w.pub, stats: w.stats, poker: w.poker, rx: w.rx ?? ['', ''], icon: w.icon ?? '', own: w.own ?? [], wear: w.wear ?? {},
    badges: badgesOf(w), daily: { ready: w.daily?.day !== d, streak, next: streakBonus(w.daily?.day === d ? streak : streak + 1) },
    vp: w.vp ? { bet: w.vp.bet, cards: w.vp.cards } : null, tcp: w.tcp ? { ante: w.tcp.ante, pp: w.tcp.pp, me: w.tcp.me } : null,
  };
};
export type WalletView = ReturnType<typeof view>;
export interface CasinoState { wallet: WalletView; table: TableViewAny | null; chat: ChatMsg[]; room: string; now: number; id?: string; token?: string; last?: any; tbl?: number; gifts?: { from: string; amount: number; note?: string }[]; up?: { level: number; bonus: number; unlocks: string[] }; soc?: SocView; rx?: Rx[] }
const cleanLine = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, REACTION_MAX);
const cleanName = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

// ---- rooms and tables
export const DEFAULT_ROOM = 'VEGAS';
export const cleanRoom = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || DEFAULT_ROOM;
const KINDS: Record<string, Kind> = { bj: 'bj', bjhigh: 'bj', roulette: 'roulette', craps: 'craps', bubble: 'bubble', crash: 'crash', race: 'race' };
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
  const pub = cleanPub(pubIn), n = Math.max(-25, Math.min(25, Math.trunc(Number(nIn)) || 0)); // negative = a cold streak
  if (!pub) throw new Oops('Pick a player');
  for (let i = 0; i < 5; i++) {
    const rec = (await getMany([rigKey(pub)])).get(rigKey(pub));
    const doc: Rig = { id: randomBytes(6).toString('base64url'), n, at: Date.now(), left: n };
    if (await put(rigKey(pub), rec ? rec.version : 0, doc)) return { pub, left: n };
  }
  throw new Oops('Busy, try again', 409);
}
/** Winning rounds still owed to each of these players (negative: losing rounds). */
export async function hotLeft(pubs: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const recs = await getMany(pubs.map(rigKey));
  for (const p of pubs) { const r = recs.get(rigKey(p))?.value as Rig | undefined; if (r && r.left) out[p] = r.left; }
  return out;
}

const kindOfKey = (k: string): StatGame => { const g = k.split(':')[2].split('~')[0]; return (g.startsWith('roulette') ? 'roulette' : g === 'bjhigh' ? 'bj' : g) as StatGame; };

/** Copy whatever is new in the table's ledger for this player into the bankroll. Safe to repeat. */
function settle(w: Wallet, tkey: string, t: CasinoTable | null, now: number, big?: Big[]): boolean {
  const m = t ? ledger(t, w.pub) : undefined;
  let s = w.synced[tkey];
  if (!m) { if (s?.open) { s.open = false; return true; } return false; }
  if (!s || s.ep !== m.ep) s = w.synced[tkey] = { ep: m.ep, at: now, open: false, net: 0, t: blankTally() };
  const open = stake(t!, w.pub) > 0;
  if (s.net === m.net && s.t.played === m.st.played && s.open === open) return false;
  const weekly = isWeekly(tkey);
  if (weekly) { const mt = meta(w); mt.wkChips = (mt.wkChips ?? WEEKLY_STACK) + m.net - s.net; } else w.chips += m.net - s.net;
  earn(w, kindOfKey(tkey), weekly, m.st.played - s.t.played, m.st.won - s.t.won, m.st.wagered - s.t.wagered, m.st.returned - s.t.returned, now);
  const g = w.stats[kindOfKey(tkey)];
  for (const f of ['played', 'won', 'lost', 'push', 'wagered', 'returned'] as const) g[f] += m.st[f] - s.t[f];
  const dW = m.st.wagered - s.t.wagered, dR = m.st.returned - s.t.returned, d = today(w, now);
  d.played += m.st.played - s.t.played; d.won += m.st.won - s.t.won; d.wagered += dW; d.returned += dR;
  if (big && m.st.played - s.t.played === 1 && bigEnough(dW, dR)) big.push({ amount: dR - dW, game: kindOfKey(tkey) });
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
  const WALLET_OPS = ['state', 'open', 'chat', 'name', 'atm', 'profile', 'buy', 'wear', 'linkcode', 'gift', 'daily', 'quest', 'look', 'duel', 'duelyes', 'duelno', 'bounty', 'loan', 'repay', 'forgive', 'react'];
  const tableOp = !!kind && !WALLET_OPS.includes(String(body.op));
  const weekly = room === WEEKLY_ROOM && !!body.game; // the tournament room: every game there is played with this week's tournament stack
  const xkey = rxKey(room);
  let soc = socOf(undefined), rx: Rx[] = [], rolled = false;
  const gkey = body.pub ? giftKey(cleanPub(body.pub)) : '';
  let gdoc: GiftDoc | undefined;
  const big: Big[] = [];

  // ---- the table: advance it, apply the player's action, save with compare-and-swap
  let w!: Wallet, wver = 0, t: CasinoTable | null = null, chat: ChatMsg[] = [], now = Date.now(), note: string | void = undefined;
  for (let i = 0; ; i++) {
    const recs = await getMany([wkey, ckey, SOC_KEY, xkey, ...(gkey ? [gkey] : []), ...(rkey ? [rkey] : []), ...(tkey ? [tkey] : [])]);
    const wr = recs.get(wkey);
    if (!wr || (wr.value as Wallet).token !== body.token) throw new Oops('Bankroll not found', 404);
    w = fix(wr.value as Wallet); wver = wr.version;
    // gifts and streaks are filed under the player's public id. A browser that has not told us its id yet (first request, or a page
    // left open from before an update) gets them with one extra read, so nothing waits for a reload.
    const mineRecs = body.pub === w.pub ? recs : await getMany([giftKey(w.pub), ...(kind ? [rigKey(w.pub)] : [])]);
    gdoc = mineRecs.get(giftKey(w.pub))?.value as GiftDoc | undefined;
    chat = chatAfter(await chatBeat(ckey, recs.get(ckey)), body.chatAfter);
    now = Date.now();
    soc = socOf(recs.get(SOC_KEY)); rx = rxAfter(recs.get(xkey), body.rxAfter, now);
    rolled = rollWeek(w, now);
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
    const rr = mineRecs.get(rigKey(w.pub));
    const rig = rr?.value as Rig | undefined;
    const mine = !!rig && (rig.tkey ? rig.tkey === tkey : now - rig.at < RIG_PICKUP_MS); // a streak is used at one table: the first one they sit at
    const riggable = kind !== 'crash' && kind !== 'race' && !weekly; // streaks only work at blackjack, roulette and craps, and are not spent elsewhere
    const grant = rig && riggable ? { id: rig.id, n: mine ? rig.n : 0 } : undefined; // anywhere else, a newer grant just ends an older streak
    let changed = touch(t, w.pub, w.name, now, { rx: w.rx, icon: w.icon, chair: w.wear?.chair, plate: w.wear?.plate, badge: badgeIcons(w), pcol: CHIP_COL[w.look?.chip || ''] }, grant);
    changed = tick(t, now) || changed;
    if (tableOp) {
      const m = ledger(t, w.pub)!;
      const s = w.synced[tkey];
      const avail = (weekly ? meta(w).wkChips ?? WEEKLY_STACK : w.chips) + m.net - (s && s.ep === m.ep ? s.net : 0);
      try { note = act(t, w.pub, body, avail, now); } catch (e) { throw e instanceof Oops ? e : new Oops((e as Error).message); }
      changed = true;
    }
    if (!changed || (await put(tkey, tr ? tr.version : 0, t))) {
      // keep the owner's view of the streak up to date: which table it is being used at and how many wins are left
      const m = ledger(t, w.pub);
      if (rig && rr && mine && m?.rigId === rig.id && (rig.tkey !== tkey || rig.left !== (m.hot || 0) - (m.cold || 0))) await put(rigKey(w.pub), rr.version, { ...rig, tkey, left: (m.hot || 0) - (m.cold || 0) }).catch(() => false);
      break;
    }
    if (i >= 6) throw new Oops('Busy, try again', 409);
  }

  // ---- the bankroll: pick up table results, then wallet-only requests
  let last: unknown, gifts: { from: string; amount: number; note?: string }[] = [], giving: { to: string; amount: number } | null = null;
  let up: CasinoState['up'], after: After | null = null, rows: any[] | null = null;
  const op = String(body.op), solo = ['vpoker', 'baccarat', 'tcp', 'slots'].includes(String(body.game)) && !WALLET_OPS.includes(op);
  const person = async (pubIn: unknown) => {
    const to = cleanPub(pubIn);
    if (to === w.pub) throw new Oops('That is you');
    const them = ((rows ??= await leaderboardRows()) as any[]).find((r) => r.pub === to);
    if (!them) throw new Oops('That player could not be found');
    return { pub: to, name: String(them.name) };
  };
  const amountOf = (min: number, what: string) => {
    const amt = Math.floor(Number(body.amount));
    if (!(amt >= min)) throw new Oops(min > 1 ? `The minimum ${what} is ${min.toLocaleString('en-US')}` : 'Enter how many chips');
    if (amt > w.chips) throw new Oops('You do not have that many chips');
    return amt;
  };
  for (let i = 0; ; i++) {
    big.length = 0; gifts = []; giving = null; up = undefined; after = null;
    if (i > 0) {
      const wr = (await getMany([wkey])).get(wkey);
      if (!wr) throw new Oops('Bankroll not found', 404);
      w = fix(wr.value as Wallet); wver = wr.version;
    }
    let dirty = migrate(w);
    dirty = (i === 0 && rolled) || rollWeek(w, now) || dirty;
    if (tkey) dirty = settle(w, tkey, t, now, big) || dirty;
    // last week's tournament: the biggest stack among everyone who played takes the trophy
    const mt = meta(w);
    if (mt.pwkDone === false) {
      const lastWeek = mt.pwk, all = (rows ??= await leaderboardRows()) as any[];
      const stackOf = (x?: Meta) => (!x ? -1 : x.wk === lastWeek && (x.wkRounds || 0) > 0 ? x.wkChips ?? 0 : x.pwk === lastWeek && (x.pwkRounds || 0) > 0 ? x.pwkChips ?? 0 : -1);
      const best = Math.max(...all.filter((r) => r.pub !== w.pub).map((r) => stackOf(r.stats?.meta)), -1);
      if ((mt.pwkChips ?? 0) >= best && (mt.pwkChips ?? 0) > 0) {
        mt.trophies = (mt.trophies || 0) + 1; w.chips += WEEKLY_PRIZE;
        gifts.push({ from: 'The house', amount: WEEKLY_PRIZE, note: `🏆 You won last week's tournament with ${(mt.pwkChips ?? 0).toLocaleString('en-US')} chips! +${WEEKLY_PRIZE.toLocaleString('en-US')} and the trophy badge.` });
      }
      mt.pwkDone = true; dirty = true;
    }
    const fresh = (gdoc?.items || []).filter((x) => x.n > (w.giftN || 0)); // chips friends have sent since we last looked
    if (fresh.length) {
      for (const x of fresh) w.chips += x.amount;
      w.giftN = Math.max(...fresh.map((x) => x.n));
      gifts.push(...fresh.map((x) => ({ from: x.from, amount: x.amount, note: x.note })));
      dirty = true;
    }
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

    // a game in the tournament room plays with the tournament stack; a hand finishes in the chips it started with
    const inWk = solo && (body.game === 'vpoker' && op === 'draw' ? !!w.vp?.wk : body.game === 'tcp' && op !== 'deal' ? !!w.tcp?.wk : body.game === 'slots' && op === 'pick' ? !!w.pick?.wk : body.game === 'slots' && w.fs ? !!w.fs.wk : weekly);
    if (inWk) swap(w);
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
    } else if (body.op === 'gift') {
      const amt = Math.floor(Number(body.amount)), to = cleanPub(body.to);
      if (!(amt >= 1)) throw new Oops('Enter how many chips to send');
      if (amt > w.chips) throw new Oops('You do not have that many chips');
      if (to === w.pub) throw new Oops('That is you');
      const them = (await leaderboardRows()).find((r) => r.pub === to);
      if (!them) throw new Oops('That player could not be found');
      w.chips -= amt; w.sent = (w.sent || 0) + amt;
      giving = { to, amount: amt };
      last = { to: them.name, amount: amt };
      dirty = true;
    } else if (body.op === 'daily') {
      const d = dayOf(now);
      if (w.daily?.day === d) throw new Oops('You already collected today — come back tomorrow');
      const streak = w.daily?.day === d - 1 ? w.daily.streak + 1 : 1;
      const slot = wheelSlot(rng(WHEEL_TOTAL)), bonus = WHEEL[slot] + streakBonus(streak); // the lucky wheel, plus a little for every day in a row
      w.daily = { day: d, streak, best: Math.max(streak, w.daily?.best || 0) };
      w.chips += bonus;
      last = { bonus, streak, slot, base: WHEEL[slot] };
      dirty = true;
    } else if (op === 'quest') {
      const q = quests(w, now), k = Math.floor(Number(body.i)), list = questsFor(dayOf(now));
      if (q.got.includes(k)) throw new Oops('Already collected');
      if (k === 3) {
        if (![0, 1, 2].every((n) => q.got.includes(n))) throw new Oops('Finish all three challenges first');
        w.chips += QUEST_ALL; last = { reward: QUEST_ALL };
      } else {
        const it = list[k];
        if (!it || questProgress(it, q) < it.goal) throw new Oops('That challenge is not finished yet');
        w.chips += it.reward; meta(w).xp += QUEST_XP; last = { reward: it.reward };
      }
      q.got.push(k);
      dirty = true;
    } else if (op === 'look') {
      const lvl = levelOf(meta(w).xp), next = { ...(w.look || {}) };
      for (const kind of ['felt', 'dice', 'chip'] as const) {
        if (body[kind] == null) continue;
        const l = LOOK[String(body[kind])];
        if (!l || l.kind !== kind) throw new Oops('Unknown look');
        if (l.level > lvl) throw new Oops(`${l.name} unlocks at level ${l.level}`);
        next[kind] = l.level === 1 ? undefined : l.id;
      }
      w.look = next; dirty = true;
    } else if (op === 'duel') {
      const them = await person(body.to), stake = amountOf(DUEL_MIN, 'duel');
      w.chips -= stake; after = { kind: 'duel', to: them.pub, toName: them.name, amount: stake }; dirty = true;
    } else if (op === 'duelyes') {
      const d = soc.duels.find((x) => x.id === String(body.id) && !x.done && x.to === w.pub);
      if (!d) throw new Oops('That duel is no longer open');
      if (d.stake > w.chips) throw new Oops('You do not have enough chips to take that duel');
      w.chips -= d.stake; after = { kind: 'duelyes', id: d.id, amount: d.stake }; dirty = true;
    } else if (op === 'duelno') {
      after = { kind: 'duelno', id: String(body.id), amount: 0 };
    } else if (op === 'bounty') {
      const them = await person(body.to), amt = amountOf(100, 'bounty');
      w.chips -= amt; after = { kind: 'bounty', to: them.pub, toName: them.name, amount: amt }; dirty = true;
    } else if (op === 'loan') {
      const them = await person(body.to), amt = amountOf(1, 'loan');
      w.chips -= amt; after = { kind: 'loan', to: them.pub, toName: them.name, amount: amt }; dirty = true;
    } else if (op === 'repay') {
      const x = soc.iou.find((i) => i.id === String(body.id) && i.to === w.pub);
      if (!x) throw new Oops('That debt is already settled');
      const amt = Math.min(x.amount, Math.max(1, Math.floor(Number(body.amount)) || x.amount));
      if (amt > w.chips) throw new Oops('You do not have that many chips');
      w.chips -= amt; after = { kind: 'repay', id: x.id, amount: amt }; dirty = true;
    } else if (op === 'forgive') {
      after = { kind: 'forgive', id: String(body.id), amount: 0 };
    } else if (body.game === 'vpoker' && body.op === 'deal') {
      const amt = Math.floor(Number(body.amount));
      if (w.vp) throw new Oops('Finish the hand on the screen first');
      if (!(amt >= VP_MIN)) throw new Oops(`The minimum bet is ${VP_MIN}`);
      if (amt > w.chips) throw new Oops('Not enough chips');
      const deck = shuffledDeck(rng);
      w.chips -= amt;
      w.vp = { bet: amt, cards: deck.slice(0, 5), deck: deck.slice(5, 10), wk: inWk || undefined };
      dirty = true;
    } else if (body.game === 'vpoker' && body.op === 'draw') {
      const h = w.vp;
      if (!h) throw new Oops('Deal a hand first');
      const hold = Array.isArray(body.hold) ? body.hold : [];
      const cards = h.cards.map((c, k) => (hold[k] ? c : h.deck[k]));
      const r = vpRank(cards), won = h.bet * r.pays;
      w.chips += won;
      record(w, 'vpoker', h.bet, won, now, big, inWk);
      last = { cards, label: r.label, pays: r.pays, won, bet: h.bet };
      delete w.vp;
      dirty = true;
    } else if (body.game === 'baccarat' && body.op === 'deal') {
      const bets = Object.fromEntries((['player', 'banker', 'tie'] as BacSide[]).map((k) => [k, Math.max(0, Math.floor(Number(body.bets?.[k])) || 0)])) as Record<BacSide, number>;
      const staked = bets.player + bets.banker + bets.tie;
      if (staked < BAC_MIN) throw new Oops(`The minimum bet is ${BAC_MIN}`);
      if (staked > w.chips) throw new Oops('Not enough chips');
      const r = playBaccarat(rng), back = bacPay(bets, r.winner);
      w.chips += back - staked;
      record(w, 'baccarat', staked, back, now, big, inWk);
      last = { ...r, bets, staked, back };
      dirty = true;
    } else if (body.game === 'tcp' && body.op === 'deal') {
      const ante = Math.floor(Number(body.ante)), pp = Math.max(0, Math.floor(Number(body.pp)) || 0);
      if (w.tcp) throw new Oops('Finish the hand on the table first');
      if (!(ante >= TCP_MIN)) throw new Oops(`The minimum ante is ${TCP_MIN}`);
      if (ante * 2 + pp > w.chips) throw new Oops('You need enough chips for the ante and the play bet');
      const deck = shuffledDeck(rng);
      w.chips -= ante + pp;
      w.tcp = { ante, pp, me: deck.slice(0, 3), dealer: deck.slice(3, 6), wk: inWk || undefined };
      dirty = true;
    } else if (body.game === 'tcp' && (body.op === 'play' || body.op === 'fold')) {
      const h = w.tcp;
      if (!h) throw new Oops('Ante up first');
      const played = body.op === 'play';
      if (played && h.ante > w.chips) throw new Oops('Not enough chips to play — you can fold');
      const r = tcpSettle(h.me, h.dealer, h.ante, h.pp, played);
      w.chips += r.back - (played ? h.ante : 0);
      record(w, 'tcp', r.staked, r.back, now, big, inWk);
      last = { me: h.me, dealer: h.dealer, ante: h.ante, pp: h.pp, played, staked: r.staked, back: r.back, outcome: r.outcome, mine: r.mine.label, theirs: r.theirs.label, qualifies: r.qualifies, ppWin: r.ppWin, bonus: r.bonus };
      delete w.tcp;
      dirty = true;
    } else if (body.game === 'slots' && body.op === 'spin' && w.fs) {
      // a free spin from the bonus: nothing to pay, wins are doubled
      const f = w.fs, r = spin(rng, false), won = f.bet * r.pays * FREE_MULT;
      w.chips += won; f.left--; f.won += won;
      record(w, 'slots', 0, won, now, big, inWk);
      last = { ...r, bet: f.bet, won, free: { left: f.left, won: f.won } };
      if (f.left <= 0) delete w.fs;
      dirty = true;
    } else if (body.game === 'slots' && body.op === 'spin') {
      const amt = Math.floor(Number(body.amount));
      if (w.pick) throw new Oops('Open a prize chest first');
      if (!(amt >= 5)) throw new Oops('The minimum bet is 5');
      if (amt > w.chips) throw new Oops('Not enough chips');
      const r = spin(rng);
      w.chips += amt * r.pays - amt;
      record(w, 'slots', amt, amt * r.pays, now, big, inWk);
      if (r.bonus === 'free') w.fs = { left: FREE_SPINS, bet: amt, won: 0, wk: inWk || undefined };
      if (r.bonus === 'pick') w.pick = { bet: amt, wk: inWk || undefined };
      last = { ...r, bet: amt, won: amt * r.pays };
      dirty = true;
    } else if (body.game === 'slots' && body.op === 'pick') {
      const pk = w.pick, k = Math.floor(Number(body.i));
      if (!pk) throw new Oops('There is no prize to pick');
      const chests = openChests(rng, k);
      if (!(k >= 0 && k < chests.length)) throw new Oops('Pick one of the chests');
      const won = pk.bet * chests[k];
      w.chips += won;
      record(w, 'slots', 0, won, now, big, inWk);
      last = { chests, i: k, won, bet: pk.bet };
      delete w.pick;
      dirty = true;
    }
    if (inWk) swap(w);
    // levelling up pays a bonus and may unlock a new look
    const lvl = levelOf(mt.xp);
    if (lvl > (mt.lvl || 1)) {
      let bonus = 0; const unlocks: string[] = [];
      for (let l = (mt.lvl || 1) + 1; l <= lvl; l++) { bonus += levelBonus(l); unlocks.push(...unlockedAt(l).map((x) => x.name)); }
      w.chips += bonus; mt.lvl = lvl; up = { level: lvl, bonus, unlocks }; dirty = true;
    }
    if (!dirty || (await put(wkey, wver, w))) break;
    if (i >= 5) throw new Oops('Busy, try again', 409);
  }

  if (giving) await sendGift(giving.to, w.name || 'A friend', giving.amount);
  if (after) await afterWallet(after, w, room);
  if (op === 'react') { if (!w.name) throw new Oops('Pick a name first'); await react(room, w.pub, w.name, body.e, String(body.game || '')); }
  // a duel nobody answered goes back to the challenger
  for (const d of soc.duels) if (!d.done && d.from === w.pub && now - d.at > 10 * 60000 && (await socUpdate((s) => dropDuel(s, d.id, w.pub)))) await sendGift(w.pub, 'The house', d.stake, `⚔️ ${d.toName} never answered your duel — your ${d.stake.toLocaleString('en-US')} chips are back.`);
  for (const b of big.slice(0, 1)) { // the whole room hears about a big win
    try { await say(`c:${room}`, w.pub, w.name || 'Guest', `🎉 just won ${b.amount.toLocaleString('en-US')} at ${GAME_NAMES[b.game] || 'the tables'}!`, true); } catch { /* chat is busy */ }
  }
  if (big.length && !note && body.op !== 'chat') chat = chatAfter((await getMany([ckey])).get(ckey), body.chatAfter);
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
  const wv = view(w, now, weekly);
  return { wallet: wv, table: t && m ? tableView(t, w.pub, wv.chips, now) : null, chat, room, now, last, tbl: kind === 'bj' ? tbl : undefined, gifts: gifts.length ? gifts : undefined, up, soc: socView(soc, w.pub, now), rx: rx.length ? rx : undefined };
}

// ---- duels, bounties and loans: the chips have already left the bankroll; now the shared board is updated and the other side is paid
interface After { kind: 'duel' | 'duelyes' | 'duelno' | 'bounty' | 'loan' | 'repay' | 'forgive'; to?: string; toName?: string; id?: string; amount: number }
const n0 = (n: number) => n.toLocaleString('en-US');
async function afterWallet(a: After, w: Wallet, room: string) {
  const me = w.name || 'A player', tell = async (text: string) => { try { await say(`c:${room}`, w.pub, me, text, true); } catch { /* chat is busy */ } };
  const refund = (why: string) => sendGift(w.pub, 'The house', a.amount, why);
  try {
    if (a.kind === 'duel') {
      await socUpdate((s, now) => addDuel(s, now, w.pub, me, a.to!, a.toName!, a.amount));
      await tell(`⚔️ challenged ${a.toName} to a ${n0(a.amount)} chip dice duel!`);
    } else if (a.kind === 'duelyes') {
      const d = await socUpdate((s, now) => fightDuel(s, now, a.id!, w.pub));
      if (!d || !d.done) return void (await refund('⚔️ That duel was already gone — your chips are back.'));
      const won = d.done.winner === d.to, sa = d.done.a[0] + d.done.a[1], sb = d.done.b[0] + d.done.b[1], pot = d.stake * 2 + d.done.bounty;
      await sendGift(d.done.winner, won ? d.fromName : d.toName, pot, `⚔️ You beat ${won ? d.fromName : d.toName} ${won ? sb : sa} to ${won ? sa : sb} — ${n0(pot)} chips are yours${d.done.bounty ? ` (including a ${n0(d.done.bounty)} bounty)` : ''}!`);
      await tell(`⚔️ ${won ? `beat ${d.fromName}` : `lost to ${d.fromName}`} in a ${n0(d.stake)} chip duel (${sb} vs ${sa})${d.done.bounty ? ` — and the ${n0(d.done.bounty)} bounty is collected 🎯` : ''}`);
    } else if (a.kind === 'duelno') {
      const r = await socUpdate((s) => { const d = dropDuel(s, a.id!, w.pub); return d ? { d, bounty: s.bounty[w.pub]?.amount || 0 } : null; });
      if (!r) return;
      const mine = r.d.from === w.pub;
      await sendGift(r.d.from, 'The house', r.d.stake, mine ? `⚔️ Duel called off — your ${n0(r.d.stake)} chips are back.` : `⚔️ ${me} turned down your duel — your ${n0(r.d.stake)} chips are back.`);
      if (!mine && r.bounty) await tell(`🐔 ducked ${r.d.fromName}'s duel with a ${n0(r.bounty)} bounty on the line`);
    } else if (a.kind === 'bounty') {
      const total = await socUpdate((s) => addBounty(s, a.to!, a.toName!, a.amount));
      await tell(`🎯 put a ${n0(a.amount)} chip bounty on ${a.toName}${total > a.amount ? ` — it is now ${n0(total)}` : ''}. Beat them in a duel to collect!`);
    } else if (a.kind === 'loan') {
      await socUpdate((s, now) => addIou(s, now, w.pub, me, a.to!, a.toName!, a.amount));
      await sendGift(a.to!, me, a.amount, `🤝 ${me} lent you ${n0(a.amount)} chips. It is on the leaderboard until you pay it back.`);
      await tell(`🤝 lent ${a.toName} ${n0(a.amount)} chips`);
    } else if (a.kind === 'repay') {
      const r = await socUpdate((s) => payIou(s, a.id!, w.pub, a.amount));
      if (!r) return void (await refund('🤝 That debt was already settled — your chips are back.'));
      if (r.paid < a.amount) await sendGift(w.pub, 'The house', a.amount - r.paid, '🤝 You paid more than you owed — the rest is back.');
      await sendGift(r.lender, me, r.paid, `🤝 ${me} paid back ${n0(r.paid)} chips${r.left ? ` (${n0(r.left)} still owed)` : ' — all square'}.`);
      await tell(`🤝 paid back ${n0(r.paid)} chips${r.left ? '' : ' — debt cleared'}`);
    } else if (a.kind === 'forgive') {
      const x = await socUpdate((s) => dropIou(s, a.id!, w.pub));
      if (x) await tell(`🤝 forgave ${x.toName}'s ${n0(x.amount)} chip debt`);
    }
  } catch (e) {
    if (a.amount > 0) await refund(`${e instanceof Oops ? e.message : 'That did not go through'} — your chips are back.`);
    if (e instanceof Oops) throw e;
  }
}

// ---- chips sent by a friend wait in a small inbox until that player's next request picks them up (exactly once)
interface GiftDoc { n: number; items: { n: number; from: string; amount: number; at: number; note?: string }[] }
const giftKey = (pub: string) => `gift:${pub}`;
async function sendGift(to: string, from: string, amount: number, note?: string) {
  for (let i = 0; i < 6; i++) {
    const rec = (await getMany([giftKey(to)])).get(giftKey(to));
    const doc: GiftDoc = rec ? (rec.value as GiftDoc) : { n: 0, items: [] };
    doc.items = [...doc.items, { n: ++doc.n, from, amount, at: Date.now(), note }].slice(-40);
    if (await put(giftKey(to), rec ? rec.version : 0, doc)) return;
  }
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

/** The owner's other devices (bankroll ids, not credentials): Chase's phone, player jlJrVw8l. */
const OWNER_WALLETS = ['vp4cBSSCFOd6'];
/** The room owner sees every stat on the leaderboard; everyone else sees the short public board. */
export async function isOwner(wid: unknown, token: unknown): Promise<boolean> {
  return (wid === (process.env.POKER_TIP_WALLET || TIP_WALLET) || OWNER_WALLETS.includes(String(wid))) && (await ownsWallet(wid, token));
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
