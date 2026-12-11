import assert from 'node:assert';
import { randomInt } from 'crypto';
import { exactOdds, spin } from '../lib/casino/slots';
import { spots, spinWheel } from '../lib/casino/roulette';
import * as C from '../lib/casino/craps';
import * as B from '../lib/casino/blackjack';
import * as T from '../lib/casino/tables';

const rng = (n: number) => randomInt(n);
const pct = (x: number) => (x * 100).toFixed(2) + '%';

// ---- slots: exact maths vs. simulation
const so = exactOdds();
assert(so.rtp > 0.9 && so.rtp < 0.97, 'slot rtp ' + so.rtp);
let ret = 0; const SN = 400000;
for (let i = 0; i < SN; i++) ret += spin(rng).pays;
assert(Math.abs(ret / SN - so.base) < 0.03, `slot sim ${ret / SN} vs ${so.base}`);
console.log(`slots: exact RTP ${pct(so.rtp)}, hit rate ${pct(so.hit)}, jackpot 1 in ${so.jackpotOneIn}; simulated ${pct(ret / SN)}`);

// ---- roulette: every bet has exactly the textbook house edge
for (const wheel of ['eu', 'us'] as const) {
  const n = wheel === 'eu' ? 37 : 38;
  const all = spots(wheel);
  assert.equal(new Set(all.map((s) => s.id)).size, all.length);
  for (const s of all) {
    const ev = (s.nums.length * (s.pays + 1) - n) / n;
    const want = wheel === 'eu' ? -1 / 37 : s.nums.length === 5 ? -3 / 38 : -2 / 38;
    assert(Math.abs(ev - want) < 1e-12, `${wheel} ${s.id} ev ${ev}`);
  }
  const counts = new Array(n).fill(0);
  for (let i = 0; i < 200000; i++) counts[spinWheel(wheel, { 'n:17': 1 }, rng).result]++;
  for (const c of counts) assert(Math.abs(c - 200000 / n) < 600, 'pocket bias ' + c);
  console.log(`roulette ${wheel}: ${all.length} legal bets, edge ${pct(wheel === 'eu' ? 1 / 37 : 2 / 38)}, pockets uniform`);
}
assert.throws(() => spinWheel('eu', { 'n:37': 5 }, rng));
assert.throws(() => spinWheel('us', { 'split:1-5': 5 }, rng));

// ---- craps: exact expectation of one-roll bets over the 36 dice combinations
const oneRoll = (spot: string) => {
  let net = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
    const s = C.newCraps();
    C.bet(s, spot, 30, 1000);
    net += C.roll(s, a, b).back - 30;
    assert.equal(C.tableTotal(s), 0);
  }
  return net / (36 * 30);
};
const near = (x: number, want: number, what: string) => assert(Math.abs(x - want) < 1e-9, `${what}: ${x} vs ${want}`);
near(oneRoll('field'), -1 / 36, 'field');
near(oneRoll('any7'), -1 / 6, 'any7');
near(oneRoll('anyCraps'), -1 / 9, 'any craps');
near(oneRoll('yo'), -1 / 9, 'yo');
near(oneRoll('two'), -5 / 36, 'two');
assert.equal(C.oddsWin(4, 10), 20); assert.equal(C.oddsWin(5, 10), 15); assert.equal(C.oddsWin(6, 10), 12);
assert.equal(C.placeWin(6, 12), 14); assert.equal(C.placeWin(5, 10), 14); assert.equal(C.placeWin(4, 10), 18);
assert.equal(C.layWin(4, 20), 10); assert.equal(C.layWin(9, 30), 20); assert.equal(C.layWin(8, 12), 10);

// line bets by simulation, with money conservation checked on every roll
function simLine(spot: 'pass' | 'dont', odds: boolean) {
  let chips = 0, staked = 0, decisions = 0;
  const s = C.newCraps();
  while (decisions < 300000) {
    if (!s.point && !s[spot]) { chips += C.bet(s, spot, 10, 1e9); staked += 10; decisions++; }
    if (odds && s.point && spot === 'pass' && !s.passOdds) chips += C.bet(s, 'passOdds', 20, 1e9);
    const before = chips + C.tableTotal(s);
    const r = C.roll(s, rng(6) + 1, rng(6) + 1);
    chips += r.back;
    const delta = r.events.reduce((a, e) => a + e.delta, 0);
    assert.equal(chips + C.tableTotal(s), before + delta, 'craps conservation');
  }
  return chips / staked;
}
const pass = simLine('pass', false), dont = simLine('dont', false), po = simLine('pass', true);
assert(Math.abs(pass + 0.01414) < 0.006, 'pass edge ' + pass);
assert(Math.abs(dont + 0.01364) < 0.006, 'dont edge ' + dont);
assert(Math.abs(po + 0.01414) < 0.012, 'pass+odds edge per flat unit ' + po);
console.log(`craps: field ${pct(1 / 36)}, pass ${pct(-pass)} (theory 1.41%), don't pass ${pct(-dont)} (theory 1.36%), odds add no edge (${pct(-po)})`);

// come bets, place bets and hardways through a scripted shooter
{
  const s = C.newCraps(); let chips = 1000;
  chips += C.bet(s, 'pass', 10, chips);
  chips += C.roll(s, 3, 3).back; assert.equal(s.point, 6);
  chips += C.bet(s, 'passOdds', 50, chips); assert.throws(() => C.bet(s, 'passOdds', 1, chips));
  chips += C.bet(s, 'come', 10, chips); chips += C.bet(s, 'place:8', 12, chips); chips += C.bet(s, 'hard:8', 5, chips);
  chips += C.roll(s, 4, 4).back; // hard 8: place 8 pays 14, hard 8 pays 45+5, come moves to 8
  assert.equal(chips, 1000 - 10 - 50 - 10 - 12 - 5 + 14 + 50); assert.equal(s.comePts[8].flat, 10);
  chips += C.bet(s, 'comeOdds:8', 50, chips);
  chips += C.roll(s, 2, 4).back; // point made: 10+10 flat, 50+60 odds
  assert.equal(s.point, 0); assert.equal(chips, 977 - 50 + 20 + 110);
  chips += C.roll(s, 3, 4).back; // come-out seven: come flat loses, come odds returned, place off
  assert.equal(chips, 1057 + 50); assert.equal(s.place[8], 12); assert.equal(C.tableTotal(s), 12);
  assert.throws(() => C.bet(s, 'come', 10, chips));
}

// ---- blackjack
const up = (c: number) => { const r = c >> 2; return r === 12 ? 11 : r >= 8 ? 10 : r + 2; };
function basic(v: { hands: (B.BJHand & { total: number; soft: boolean })[]; active: number; dealer: number[]; can: ReturnType<typeof B.options> }): string {
  const h = v.hands[v.active], d = up(v.dealer[0]);
  const pair = h.cards.length === 2 && up(h.cards[0]) === up(h.cards[1]);
  if (v.can.split && pair) {
    const p = up(h.cards[0]);
    if (p === 11 || p === 8) return 'split';
    if ((p === 2 || p === 3 || p === 7) && d <= 7) return 'split';
    if (p === 6 && d <= 6) return 'split';
    if (p === 9 && d !== 7 && d <= 9) return 'split';
  }
  if (h.soft) {
    if (h.total >= 19) return 'stand';
    if (h.total === 18) return d >= 9 ? 'hit' : v.can.double && d >= 3 && d <= 6 ? 'double' : 'stand';
    return v.can.double && d >= 4 && d <= 6 ? 'double' : 'hit';
  }
  if (h.total >= 17) return 'stand';
  if (v.can.surrender && ((h.total === 16 && d >= 9) || (h.total === 15 && d === 10))) return 'surrender';
  if (h.total >= 13) return d <= 6 ? 'stand' : 'hit';
  if (h.total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
  if (h.total === 11) return v.can.double && d <= 10 ? 'double' : 'hit';
  if (h.total === 10) return v.can.double && d <= 9 ? 'double' : 'hit';
  if (h.total === 9) return v.can.double && d >= 3 && d <= 6 ? 'double' : 'hit';
  return 'hit';
}
{
  // three players share one shoe and one dealer hand, all playing basic strategy
  const core = B.newCore();
  const ids = ['a', 'b', 'c'];
  const boxes: B.Boxes = Object.fromEntries(ids.map((id) => [id, B.newBox()]));
  const chips: Record<string, number> = { a: 1e9, b: 1e9, c: 1e9 };
  const pay: B.Pay = (id, amt) => { chips[id] += amt; };
  let hands = 0, naturals = 0;
  for (let i = 0; i < 100000; i++) {
    const before = { ...chips };
    for (const id of ids) { boxes[id].bet = 10; pay(id, -10); }
    B.dealRound(core, boxes, ids, rng, pay); hands += 3;
    const dealt = ids.map((id) => boxes[id].hands[0].cards.slice());
    if (core.phase === 'insurance') { for (const id of ids) if (core.phase === 'insurance') B.insure(core, boxes, id, false, chips[id], pay); }
    let guard = 0;
    while (core.phase === 'play') {
      const id = core.order[core.turn], b = boxes[id];
      const v = { hands: b.hands.map((h) => ({ ...h, ...B.total(h.cards) })), active: b.active, dealer: core.dealer, can: B.options(core, boxes, id, chips[id]) };
      assert(v.can.hit, 'player to act can always hit');
      for (const o of ids) if (o !== id) assert(!B.options(core, boxes, o, chips[o]).hit, 'only one player acts at a time');
      B.move(core, boxes, id, basic(v), chips[id], pay);
      assert(++guard < 120);
    }
    assert.equal(core.phase, 'done');
    for (const [k, id] of ids.entries()) {
      const b = boxes[id];
      assert.equal(chips[id] - before[id], b.net, 'blackjack conservation');
      assert.equal(b.back - b.staked, b.net);
      assert(b.hands.length <= 4 && b.hands.every((h) => h.cards.length >= 2 && h.done));
      assert(!b.inHand && b.bet === 0);
      if (B.natural(dealt[k]) && b.hands[0].result === 'Blackjack!') naturals++;
    }
    assert(B.total(core.dealer).total >= 17 || core.dealer.length === 2);
    assert(new Set([...core.shoe]).size <= 52 && core.shoe.length > 20);
  }
  const lost = ids.reduce((a, id) => a + (1e9 - chips[id]), 0);
  const edge = lost / (hands * 10);
  assert(edge > -0.006 && edge < 0.016, 'blackjack edge ' + edge);
  assert(Math.abs(naturals / hands - 0.0453) < 0.004, 'naturals ' + naturals / hands);
  console.log(`blackjack: 3 players on one shoe, house edge ${pct(edge)} with basic strategy over ${hands} hands (theory ≈0.4%), player naturals ${pct(naturals / hands)}`);
}

// ---- shared tables: chips are conserved between bankroll ledgers and the felt
{
  const now0 = 1e12;
  const check = (t: T.CasinoTable, start: Record<string, number>, label: string) => {
    for (const id of Object.keys(t.members)) {
      const m = T.ledger(t, id)!;
      assert.equal(m.st.returned - m.st.wagered - T.stake(t, id), m.net - start[id], label + ' ledger matches results for ' + id);
    }
  };
  // roulette: two players, one wheel
  {
    const t = T.newTable('roulette', 'us');
    let now = now0;
    for (const id of ['p1', 'p2']) T.touch(t, id, id, now);
    const start = { p1: 0, p2: 0 };
    let spins = 0, same = 0;
    for (let i = 0; i < 3000; i++) {
      now += 1000; for (const id of ['p1', 'p2']) T.touch(t, id, id, now);
      T.act(t, 'p1', { op: 'bet', spot: 'red:' + [...Array(36)].map((_, k) => k + 1).filter((n) => [1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36].includes(n)).join('-'), amount: 10 }, 1e6, now);
      T.act(t, 'p2', { op: 'bet', spot: 'n:17', amount: 5 }, 1e6, now);
      assert.equal((t as any).phase, 'bet', 'wheel waits for both players');
      T.act(t, 'p1', { op: 'ready' }, 1e6, now);
      assert.equal((t as any).phase, 'bet');
      T.act(t, 'p2', { op: 'ready' }, 1e6, now);
      assert.equal((t as any).phase, 'spin');
      assert.throws(() => T.act(t, 'p1', { op: 'bet', spot: 'n:17', amount: 5 }, 1e6, now), /No more bets/);
      now += T.SPIN_MS + 1; T.tick(t, now);
      assert.equal((t as any).phase, 'bet');
      const v1 = T.tableView(t, 'p1', 0, now) as T.RouletteView, v2 = T.tableView(t, 'p2', 0, now) as T.RouletteView;
      assert.equal(v1.last!.result, v2.last!.result, 'both players see the same number');
      spins++; if (v1.last!.back > 0 && v2.last!.back > 0) same++;
      check(t, start, 'roulette');
    }
    const m1 = T.ledger(t, 'p1')!, m2 = T.ledger(t, 'p2')!;
    assert.equal(m1.st.played, spins);
    console.log(`shared roulette: ${spins} spins, red player net ${m1.net}, straight-up player net ${m2.net}`);
  }
  // craps: shooter rolls, everyone is paid off the same dice, dice pass on a seven-out
  for (const kind of ['craps', 'bubble'] as const) {
    const t = T.newTable(kind, 'us');
    let now = now0;
    const ids = ['p1', 'p2', 'p3'];
    for (const id of ids) T.touch(t, id, id, now);
    const start = { p1: 0, p2: 0, p3: 0 };
    let rolls = 0;
    const shooters = new Set<string>();
    for (let i = 0; i < 6000; i++) {
      now += 2000; for (const id of ids) T.touch(t, id, id, now);
      const v = T.tableView(t, 'p1', 0, now) as T.CrapsView;
      if (!v.point) { T.act(t, 'p1', { op: 'bet', spot: 'pass', amount: 10 }, 1e6, now); T.act(t, 'p2', { op: 'bet', spot: 'dont', amount: 10 }, 1e6, now); }
      else if (!v.s.passOdds) T.act(t, 'p1', { op: 'bet', spot: 'passOdds', amount: 20 }, 1e6, now);
      T.act(t, 'p3', { op: 'bet', spot: 'field', amount: 5 }, 1e6, now);
      const before = (t as any).rollNo;
      if (kind === 'bubble') {
        T.act(t, 'p1', { op: 'roll' }, 1e6, now); T.act(t, 'p3', { op: 'roll' }, 1e6, now);
        if (ids.every((id) => T.stake(t, id) > 0 || id === 'p2')) { /* p2 may or may not have a bet */ }
        if (T.stake(t, 'p2') > 0) { assert.equal((t as any).rollNo, before, 'bubble waits until everyone is ready'); T.act(t, 'p2', { op: 'roll' }, 1e6, now); }
      } else {
        const sh = (t as any).shooter as string;
        shooters.add(sh);
        const other = ids.find((id) => id !== sh && T.stake(t, id) > 0);
        if (other) assert.throws(() => T.act(t, other, { op: 'roll' }, 1e6, now), /has the dice/);
        T.act(t, sh, { op: 'roll' }, 1e6, now);
      }
      assert.equal((t as any).rollNo, before + 1, kind + ' rolled');
      rolls++;
      for (const id of ids) assert.equal((t.members[id] as any).s.point, (t as any).ref.point, 'every player sees the same point');
      check(t, start, kind);
    }
    if (kind === 'craps') assert(shooters.size === 3, 'the dice went around the table');
    console.log(`shared ${kind}: ${rolls} rolls, pass+odds net ${T.ledger(t, 'p1')!.net}, don't pass net ${T.ledger(t, 'p2')!.net}, field net ${T.ledger(t, 'p3')!.net}`);
  }
  // blackjack table: seats, betting clock, turn clock
  {
    const t = T.newTable('bj', 'us');
    let now = now0;
    const ids = ['p1', 'p2', 'p3'];
    for (const id of ids) T.touch(t, id, id, now);
    const start = { p1: 0, p2: 0, p3: 0 };
    const seats = ids.map((id) => (t.members[id] as any).seat);
    assert(new Set(seats).size === 3 && seats.every((s) => s >= 0), 'everyone gets their own seat');
    let rounds = 0;
    for (let i = 0; i < 4000; i++) {
      now += 30000; for (const id of ids) T.touch(t, id, id, now); // the table pauses to show the last hand
      T.act(t, 'p1', { op: 'bet', amount: 25 }, 1e6, now);
      T.act(t, 'p2', { op: 'bet', amount: 50 }, 1e6, now);
      assert.notEqual((t as any).core.phase, 'play', 'waits for the third player');
      if (i % 2) T.act(t, 'p3', { op: 'bet', amount: 5 }, 1e6, now);
      else { now += 15001; for (const id of ids) T.touch(t, id, id, now); T.tick(t, now); } // p3 sits this one out; the clock deals
      const core = (t as any).core as B.BJCore;
      assert(core.phase !== 'bet', 'cards are out');
      assert.equal(core.order.length, i % 2 ? 3 : 2);
      const st = core.order.map((id) => (t.members[id] as any).seat);
      assert(st.every((x, k) => k === 0 || x < st[k - 1]), 'play runs from the right-hand seat to the left');
      let guard = 0;
      while (core.phase !== 'done') {
        now += 500; for (const id of ids) T.touch(t, id, id, now);
        if (core.phase === 'insurance') { for (const id of core.order.slice()) if (core.phase === 'insurance') T.act(t, id, { op: 'insurance', take: id === 'p2' }, 1e6, now); continue; }
        const id = core.order[core.turn];
        if (id === 'p1') { now += 25001; T.tick(t, now); } // p1 never acts: the clock stands for them
        else {
          const v = T.tableView(t, id, 1e6, now) as T.BJView;
          const seat = v.seats.find((s) => s?.me)!;
          T.act(t, id, { op: 'play', move: basic({ hands: seat.hands, active: seat.active, dealer: v.dealer, can: v.can }) }, 1e6, now);
        }
        assert(++guard < 200);
      }
      rounds++;
      check(t, start, 'blackjack table');
      const vv = T.tableView(t, 'p3', 0, now) as T.BJView;
      assert(vv.dealer.every((c) => c >= 0), 'dealer hand is open at the end');
    }
    console.log(`shared blackjack: ${rounds} rounds at one table, nets ${ids.map((id) => T.ledger(t, id)!.net).join(' / ')}`);
  }
  // high-roller salon, the bar, tips and table talk
  {
    const t = T.newTable('bj', 'us', true);
    let now = now0;
    T.touch(t, 'a', 'Ann', now, { rx: ['Too easy.', 'Rigged!'], icon: '👑' });
    T.touch(t, 'b', 'Bob', now);
    assert.throws(() => T.act(t, 'a', { op: 'bet', amount: 100 }, 1e6, now), /minimum/, 'salon minimum is enforced');
    const note = T.act(t, 'a', { op: 'drink', to: 'all', item: 'whiskey' }, 1e6, now);
    assert(/round/.test(String(note)) && T.ledger(t, 'a')!.net === -250 && (t.members.b as any).drink.item === 'whiskey', 'a round costs one drink per other player');
    assert.throws(() => T.act(t, 'a', { op: 'drink', to: 'all', item: 'champagne' }, 500, now), /Not enough/);
    T.act(t, 'b', { op: 'tip', amount: 500 }, 1e6, now);
    assert.equal(T.ledger(t, 'b')!.net, -500);
    let said = 0;
    for (let i = 0; i < 300; i++) {
      now += 30000; T.touch(t, 'a', 'Ann', now, { rx: ['Too easy.', 'Rigged!'], icon: '👑' }); T.touch(t, 'b', 'Bob', now);
      T.act(t, 'a', { op: 'bet', amount: 500 }, 1e6, now); T.act(t, 'b', { op: 'bet', amount: 500 }, 1e6, now);
      const core = (t as any).core as B.BJCore;
      let guard = 0;
      while (core.phase !== 'done') {
        now += 500;
        if (core.phase === 'insurance') { for (const id of core.order.slice()) if (core.phase === 'insurance') T.act(t, id, { op: 'insurance', take: false }, 1e6, now); continue; }
        const id = core.order[core.turn];
        const v = T.tableView(t, id, 1e6, now) as T.BJView;
        T.act(t, id, { op: 'play', move: v.can.double ? 'double' : 'stand' }, 1e6, now);
        assert(++guard < 50);
      }
      const v = T.tableView(t, 'b', 1e6, now) as T.BJView;
      const ann = v.seats.find((x) => x && x.name === 'Ann')!, bob = v.seats.find((x) => x && x.name === 'Bob')!;
      assert(v.high && v.min === 500 && ann.icon === '👑' && bob.say === '');
      const big = Math.abs(ann.net) >= 1000 || ann.hands.some((h) => h.result === 'Blackjack!'); // a double, or a natural
      assert.equal(ann.say, !big ? '' : ann.net > 0 ? 'Too easy.' : 'Rigged!');
      if (big) said++;
    }
    assert(said > 150);
    console.log(`high-roller salon: minimum, drinks, tips and ${said} table reactions ok`);
  }
}
console.log('ok');
