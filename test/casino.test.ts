import assert from 'node:assert';
import { randomInt } from 'crypto';
import { exactOdds, spin } from '../lib/casino/slots';
import { spots, spinWheel } from '../lib/casino/roulette';
import * as C from '../lib/casino/craps';
import * as B from '../lib/casino/blackjack';

const rng = (n: number) => randomInt(n);
const pct = (x: number) => (x * 100).toFixed(2) + '%';

// ---- slots: exact maths vs. simulation
const so = exactOdds();
assert(so.rtp > 0.9 && so.rtp < 0.97, 'slot rtp ' + so.rtp);
let ret = 0; const SN = 400000;
for (let i = 0; i < SN; i++) ret += spin(rng).pays;
assert(Math.abs(ret / SN - so.rtp) < 0.03, `slot sim ${ret / SN} vs ${so.rtp}`);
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
function basic(v: B.BJView): string {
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
  const st = B.newBJ();
  let chips = 1e9, start = chips, wagered = 0, naturals = 0, hands = 0, dealerBust = 0;
  for (let i = 0; i < 300000; i++) {
    const before = chips;
    chips += B.deal(st, 10, chips, rng); hands++;
    if (st.phase === 'insurance') chips += B.insurance(st, false, chips);
    let guard = 0;
    while (st.phase === 'play') { chips += B.play(st, basic(B.bjView(st, chips)), chips); assert(++guard < 40); }
    assert.equal(st.phase, 'done');
    assert.equal(chips - before, st.net, 'blackjack conservation');
    wagered += st.hands.reduce((a, h) => a + h.bet, 0);
    if (st.hands.length === 1 && st.hands[0].result === 'Blackjack!') naturals++;
    if (B.total(st.dealer).total > 21) dealerBust++;
    for (const h of st.hands) assert(h.cards.length >= 2 && st.hands.length <= 4);
    assert(B.total(st.dealer).total >= 17 || st.dealer.length === 2);
  }
  const edge = (start - chips) / (hands * 10);
  assert(edge > -0.006 && edge < 0.016, 'blackjack edge ' + edge);
  assert(Math.abs(naturals / hands - 0.0453) < 0.004, 'naturals ' + naturals / hands);
  console.log(`blackjack: house edge ${pct(edge)} with basic strategy over ${hands} hands (theory ≈0.4%), player naturals ${pct(naturals / hands)}`);
}
console.log('ok');
