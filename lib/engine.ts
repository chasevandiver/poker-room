import { randomInt } from 'crypto';
import { evaluate, handName, showdownEquity, shuffledDeck, cardLabel } from './cards';
import type { Action, HandResult, RankRow, Seat, Table, TableView, TableSummary } from './types';
import { botDecide } from './bots';

export const START_STACK = 5000;
export const TURN_MS = 20000;
export const LEVELS: [number, number][] = [
  [25, 50],
  [50, 100],
  [100, 200],
  [150, 300],
  [250, 500],
];

const rnd = (n: number) => randomInt(n);
const canAct = (s: Seat) => !s.folded && !s.allIn;
const stat = (s: Seat) => (s.st ??= { hands: 0, won: 0, sd: 0, sdWon: 0, bigPot: 0 });

function nextSeat(t: Table, from: number, pred: (s: Seat) => boolean): number {
  const n = t.seats.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (pred(t.seats[i])) return i;
  }
  return -1;
}

function say(t: Table, msg: string) {
  t.log.push(msg);
  if (t.log.length > 40) t.log.splice(0, t.log.length - 40);
}

function put(s: Seat, amt: number) {
  amt = Math.min(amt, s.chips);
  s.chips -= amt;
  s.bet += amt;
  s.total += amt;
  if (s.chips === 0) s.allIn = true;
}

export function blindsAt(t: Table, now: number): { level: number; sb: number; bb: number } {
  const level = Math.max(0, Math.min(LEVELS.length - 1, Math.floor((now - t.startAt) / t.levelMs)));
  return { level, sb: LEVELS[level][0] * t.mult, bb: LEVELS[level][1] * t.mult };
}

export function newTable(o: {
  id: string; code: string; round: number; idx: number; final: boolean; startAt: number; minutes: number;
  players: { pid: string; name: string; bot: boolean; chips: number }[];
}): Table {
  const dur = o.minutes * 60000;
  const mult = Math.min(16, 2 ** (o.round - 1));
  return {
    id: o.id, code: o.code, round: o.round, idx: o.idx, final: o.final,
    seats: o.players.map((p) => ({
      pid: p.pid, name: p.name, bot: p.bot, chips: p.chips, hole: [], folded: true, allIn: false, bet: 0, total: 0,
      acted: false, out: false, bustHand: 0, startStack: p.chips, last: '', timeouts: 0, away: false,
    })),
    status: 'pending', startAt: o.startAt, endAt: o.startAt + dur, levelMs: dur / LEVELS.length, mult,
    handNo: 0, button: rnd(o.players.length), phase: 'idle', street: 0, deck: [], board: [], curBet: 0,
    minRaise: 0, toAct: -1, deadline: 0, turnStart: 0, nextAt: 0, sb: LEVELS[0][0] * mult, bb: LEVELS[0][1] * mult,
    level: 0, reveal: false, result: null, equities: null, log: [], ranking: null, seq: 0,
  };
}

function finishTable(t: Table) {
  const alive = t.seats.filter((s) => !s.out && s.chips > 0).sort((a, b) => b.chips - a.chips || b.startStack - a.startStack);
  const gone = t.seats.filter((s) => s.out || s.chips === 0).sort((a, b) => b.bustHand - a.bustHand || b.startStack - a.startStack);
  t.ranking = [...alive, ...gone].map<RankRow>((s, i) => ({ pid: s.pid, name: s.name, bot: s.bot, chips: s.chips, place: i + 1, st: stat(s) }));
  t.status = 'done';
  t.phase = 'idle';
  t.toAct = -1;
  t.result = null;
  t.reveal = false;
  for (const s of t.seats) { s.hole = []; s.bet = 0; s.last = ''; s.folded = true; }
  t.board = [];
  t.deck = [];
  say(t, t.final ? `Final table complete — ${t.ranking[0].name} wins!` : `Table complete. Advancing: ${t.ranking.filter((r) => r.chips > 0).slice(0, 3).map((r) => r.name).join(', ')}`);
  t.seq++;
}

function setActor(t: Table, i: number, now: number) {
  const s = t.seats[i];
  t.toAct = i;
  t.phase = 'bet';
  t.turnStart = now;
  t.deadline = s.bot || s.away ? now + 900 + rnd(1500) : now + TURN_MS;
}

export function startHand(t: Table, now: number) {
  const alive = t.seats.filter((s) => !s.out && s.chips > 0).length;
  const minAlive = t.final ? 1 : 3;
  if (now >= t.endAt || alive <= minAlive) return finishTable(t);

  t.handNo++;
  const b = blindsAt(t, now);
  if (b.level !== t.level && t.handNo > 1) say(t, `Blinds up: ${b.sb}/${b.bb}`);
  t.level = b.level; t.sb = b.sb; t.bb = b.bb;
  t.button = nextSeat(t, t.button, (s) => !s.out);
  t.deck = shuffledDeck(rnd);
  t.board = [];
  t.result = null;
  t.equities = null;
  t.reveal = false;
  t.street = 0;
  for (const s of t.seats) {
    s.hole = []; s.bet = 0; s.total = 0; s.acted = false; s.allIn = false; s.last = '';
    s.folded = s.out; s.startStack = s.chips;
  }
  // deal one card at a time, starting left of the button
  for (let pass = 0; pass < 2; pass++) {
    let i = t.button;
    for (let k = 0; k < alive; k++) {
      i = nextSeat(t, i, (s) => !s.out);
      t.seats[i].hole.push(t.deck.pop()!);
      if (pass === 0) stat(t.seats[i]).hands++;
    }
  }
  const sbI = alive === 2 ? t.button : nextSeat(t, t.button, (s) => !s.out);
  const bbI = nextSeat(t, sbI, (s) => !s.out);
  put(t.seats[sbI], t.sb);
  put(t.seats[bbI], t.bb);
  t.seats[sbI].last = `SB ${t.seats[sbI].bet}`;
  t.seats[bbI].last = `BB ${t.seats[bbI].bet}`;
  t.curBet = t.bb;
  t.minRaise = t.bb;
  say(t, `— Hand #${t.handNo} · blinds ${t.sb}/${t.bb} —`);
  t.seq++;
  advance(t, bbI, now);
}

function advance(t: Table, from: number, now: number) {
  const live = t.seats.filter((s) => !s.folded);
  if (live.length === 1) return awardFold(t, now);
  const actors = t.seats.filter(canAct).length;
  const next = nextSeat(t, from, (s) => canAct(s) && (!s.acted || s.bet < t.curBet));
  if (next === -1) return endBettingRound(t, now);
  if (actors === 1 && t.seats[next].bet >= t.curBet) return endBettingRound(t, now);
  setActor(t, next, now);
}

function refundUncalled(t: Table) {
  let max = 0, second = 0, maxI = -1;
  t.seats.forEach((s, i) => {
    if (s.bet > max) { second = max; max = s.bet; maxI = i; } else if (s.bet > second) second = s.bet;
  });
  if (maxI >= 0 && max > second) {
    const s = t.seats[maxI];
    const diff = max - second;
    s.chips += diff; s.bet -= diff; s.total -= diff;
    if (s.allIn && s.chips > 0) s.allIn = false;
  }
}

function dealStreet(t: Table) {
  t.street++;
  t.deck.pop(); // burn
  const n = t.street === 1 ? 3 : 1;
  const dealt: number[] = [];
  for (let k = 0; k < n; k++) { const c = t.deck.pop()!; t.board.push(c); dealt.push(c); }
  say(t, `${['', 'Flop', 'Turn', 'River'][t.street]}: ${dealt.map(cardLabel).join(' ')}`);
  for (const s of t.seats) if (!s.folded && !s.allIn) s.last = '';
  t.seq++;
}

function computeEquities(t: Table) {
  const idx: number[] = [];
  t.seats.forEach((s, i) => { if (!s.folded) idx.push(i); });
  const eq = showdownEquity(idx.map((i) => t.seats[i].hole), t.board);
  t.equities = {};
  idx.forEach((i, k) => { t.equities![i] = eq[k]; });
}

function endBettingRound(t: Table, now: number) {
  refundUncalled(t);
  for (const s of t.seats) { s.bet = 0; s.acted = false; }
  t.curBet = 0;
  t.minRaise = t.bb;
  t.toAct = -1;
  if (t.street === 3) return showdown(t, now);
  if (t.seats.filter(canAct).length <= 1) {
    // everyone (but at most one) is all-in: cards on their backs, run the board out
    t.phase = 'runout';
    t.reveal = true;
    computeEquities(t);
    t.nextAt = now + 2000;
    t.seq++;
    return;
  }
  dealStreet(t);
  setActor(t, nextSeat(t, t.button, canAct), now);
}

function awardFold(t: Table, now: number) {
  refundUncalled(t);
  const w = t.seats.findIndex((s) => !s.folded);
  const pot = t.seats.reduce((a, s) => a + s.total, 0);
  for (const s of t.seats) s.bet = 0;
  t.seats[w].chips += pot;
  const ws = stat(t.seats[w]); ws.won++; ws.bigPot = Math.max(ws.bigPot, pot);
  t.result = { showdown: false, wins: { [w]: pot }, hands: {}, pots: [{ amount: pot, winners: [w] }] };
  t.phase = 'show';
  t.toAct = -1;
  t.nextAt = now + 2600;
  say(t, `${t.seats[w].name} wins ${pot}`);
  t.seq++;
}

function showdown(t: Table, now: number) {
  const live: number[] = [];
  t.seats.forEach((s, i) => { if (!s.folded) live.push(i); });
  const score: Record<number, number> = {};
  for (const i of live) score[i] = evaluate([...t.seats[i].hole, ...t.board]);
  const levels = [...new Set(live.map((i) => t.seats[i].total))].sort((a, b) => a - b);
  const pots: { amount: number; elig: number[] }[] = [];
  let prev = 0;
  for (const L of levels) {
    const amount = t.seats.reduce((a, s) => a + Math.min(s.total, L) - Math.min(s.total, prev), 0);
    const elig = live.filter((i) => t.seats[i].total >= L);
    const last = pots[pots.length - 1];
    if (last && last.elig.length === elig.length) last.amount += amount;
    else if (amount > 0) pots.push({ amount, elig });
    prev = L;
  }
  const all = t.seats.reduce((a, s) => a + s.total, 0);
  const counted = pots.reduce((a, p) => a + p.amount, 0);
  if (pots.length && all > counted) pots[pots.length - 1].amount += all - counted;

  const res: HandResult = { showdown: true, wins: {}, hands: {}, pots: [] };
  for (const i of live) { res.hands[i] = handName(score[i]); stat(t.seats[i]).sd++; }
  for (const p of pots) {
    const best = Math.max(...p.elig.map((i) => score[i]));
    const winners = p.elig.filter((i) => score[i] === best);
    // odd chips go to the first winner(s) left of the button
    const order = winners.slice().sort((a, b) => ((a - t.button - 1 + 16) % t.seats.length) - ((b - t.button - 1 + 16) % t.seats.length));
    const share = Math.floor(p.amount / winners.length);
    let rem = p.amount - share * winners.length;
    for (const i of order) {
      const amt = share + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      res.wins[i] = (res.wins[i] || 0) + amt;
      t.seats[i].chips += amt;
    }
    res.pots.push({ amount: p.amount, winners });
  }
  for (const [i, amt] of Object.entries(res.wins)) { const ws = stat(t.seats[Number(i)]); ws.won++; ws.sdWon++; ws.bigPot = Math.max(ws.bigPot, amt); }
  t.result = res;
  t.reveal = true;
  t.equities = null;
  t.phase = 'show';
  t.toAct = -1;
  t.nextAt = now + 6500;
  for (const i of Object.keys(res.wins).map(Number)) say(t, `${t.seats[i].name} wins ${res.wins[i]} with ${res.hands[i]}`);
  t.seq++;
}

function endHand(t: Table, now: number) {
  for (const s of t.seats) {
    if (!s.out && s.chips === 0) {
      s.out = true;
      s.bustHand = t.handNo;
      say(t, `${s.name} is eliminated`);
    }
  }
  startHand(t, now);
}

/** Apply a player action. Returns an error string, or null on success. */
export function applyAction(t: Table, i: number, a: Action, now: number): string | null {
  if (t.status !== 'active' || t.phase !== 'bet' || t.toAct !== i) return 'It is not your turn';
  const s = t.seats[i];
  const toCall = Math.max(0, t.curBet - s.bet);
  let type = a.type;
  if (type === 'call' && toCall === 0) type = 'check';
  if (type === 'raise' && s.bet + s.chips <= t.curBet) type = 'call';
  if (type === 'fold') {
    s.folded = true;
    s.last = 'Fold';
    say(t, `${s.name} folds`);
  } else if (type === 'check') {
    if (toCall > 0) return 'You cannot check here';
    s.last = 'Check';
    say(t, `${s.name} checks`);
  } else if (type === 'call') {
    put(s, toCall);
    s.last = s.allIn ? 'All-in' : `Call ${toCall}`;
    say(t, s.allIn ? `${s.name} calls all-in` : `${s.name} calls ${toCall}`);
  } else if (type === 'raise') {
    const maxTo = s.bet + s.chips;
    const minTo = t.curBet === 0 ? t.bb : t.curBet + t.minRaise;
    let to = Math.floor(Number(a.amount));
    if (!Number.isFinite(to)) to = minTo;
    to = Math.min(Math.max(to, minTo), maxTo);
    const opening = t.curBet === 0;
    const raiseBy = to - t.curBet;
    put(s, to - s.bet);
    if (raiseBy >= t.minRaise) t.minRaise = raiseBy;
    t.curBet = to;
    for (const o of t.seats) if (o !== s && canAct(o)) o.acted = false;
    s.last = s.allIn ? `All-in ${to}` : opening ? `Bet ${to}` : `Raise ${to}`;
    say(t, s.allIn ? `${s.name} is all-in for ${to}` : opening ? `${s.name} bets ${to}` : `${s.name} raises to ${to}`);
  } else return 'Unknown action';
  s.acted = true;
  t.seq++;
  advance(t, i, now);
  return null;
}

/** Advance timers (bots, timeouts, dealing, next hand). Returns true if the table changed. */
export function step(t: Table, now: number): boolean {
  if (t.status === 'done') return false;
  if (t.status === 'pending') {
    if (now < t.startAt) return false;
    t.status = 'active';
    startHand(t, now);
    return true;
  }
  if (t.phase === 'bet') {
    const s = t.seats[t.toAct];
    if (!s) { startHand(t, now); return true; }
    const auto = s.bot || s.away;
    if (now < t.deadline + (auto ? 0 : 1200)) return false;
    if (s.bot) {
      const a = botDecide(t, t.toAct);
      if (applyAction(t, t.toAct, a, now)) applyAction(t, t.toAct, { type: t.curBet > s.bet ? 'fold' : 'check' }, now);
    } else {
      if (!s.away) {
        s.timeouts++;
        if (s.timeouts >= 2) s.away = true;
      }
      applyAction(t, t.toAct, { type: t.curBet > s.bet ? 'fold' : 'check' }, now);
    }
    return true;
  }
  if (t.phase === 'runout') {
    if (now < t.nextAt) return false;
    if (t.street === 3) showdown(t, now);
    else {
      dealStreet(t);
      computeEquities(t);
      t.nextAt = now + (t.street === 3 ? 1800 : 2200);
    }
    return true;
  }
  if (t.phase === 'show') {
    if (now < t.nextAt) return false;
    endHand(t, now);
    return true;
  }
  // idle but active: should not happen, recover
  startHand(t, now);
  return true;
}

export function potOf(t: Table) {
  return t.seats.reduce((a, s) => a + s.total, 0);
}

export function tableView(t: Table, viewer: string | null, now: number): TableView {
  const hero = viewer ? t.seats.findIndex((s) => s.pid === viewer) : -1;
  const b = blindsAt(t, now);
  const next = b.level + 1 < LEVELS.length ? LEVELS[b.level + 1] : null;
  return {
    id: t.id, round: t.round, idx: t.idx, final: t.final, status: t.status, startAt: t.startAt, endAt: t.endAt,
    levelMs: t.levelMs, handNo: t.handNo, button: t.button, phase: t.phase, street: t.street, board: t.board,
    curBet: t.curBet, minRaise: t.minRaise, toAct: t.phase === 'bet' ? t.toAct : -1, deadline: t.deadline,
    turnStart: t.turnStart, sb: t.sb, bb: t.bb, level: t.level,
    nextBlinds: next ? [next[0] * t.mult, next[1] * t.mult] : null,
    pot: potOf(t),
    seats: t.seats.map((s, i) => ({
      pid: s.pid, name: s.name, bot: s.bot, chips: s.chips,
      hole: s.hole.length === 0 || s.folded ? [] : i === hero || t.reveal ? s.hole : [-1, -1],
      folded: s.folded, allIn: s.allIn, bet: s.bet, out: s.out, last: s.last, away: s.away,
    })),
    result: t.result, equities: t.equities, log: t.log.slice(-25), ranking: t.ranking, hero, seq: t.seq,
  };
}

export function tableSummary(t: Table): TableSummary {
  return {
    id: t.id, idx: t.idx, final: t.final, status: t.status, startAt: t.startAt, endAt: t.endAt, handNo: t.handNo,
    pot: potOf(t), bb: t.bb,
    seats: t.seats.map((s) => ({ pid: s.pid, name: s.name, bot: s.bot, chips: s.chips, out: s.out || (t.status === 'done' && s.chips === 0) })),
    ranking: t.ranking,
  };
}
