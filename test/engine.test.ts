import assert from 'node:assert';
import { evaluate, handName, showdownEquity, equityVsRandom } from '../lib/cards';
import { newTable, step, applyAction, START_STACK } from '../lib/engine';

const c = (s: string) => s.split(' ').map((x) => {
  const r = ['2','3','4','5','6','7','8','9','T','J','Q','K','A'].indexOf(x[0]);
  return r * 4 + 'shdc'.indexOf(x[1]);
});
const name = (s: string) => handName(evaluate(c(s)));
assert.equal(name('As Ks Qs Js Ts 2d 3c'), 'Royal Flush');
assert.equal(name('5s 4s 3s 2s As Kd Kc'), 'Straight Flush, Five high');
assert.equal(name('9s 9h 9d 9c As Kd Kc'), 'Four of a Kind, Nines');
assert.equal(name('9s 9h 9d Kh As Kd Kc'), 'Full House, Kings full of Nines');
assert.equal(name('9s 9h 9d Kh 2s 2d Kc'), 'Full House, Nines full of Kings');
assert.equal(name('9s 2s 7s Kh As Kd Ks'), 'Flush, Ace high');
assert.equal(name('9s 8h 7d 6h 5s Kd Kc'), 'Straight, Nine high');
assert.equal(name('As 2h 3d 4h 5s Kd Kc'), 'Straight, Five high');
assert.equal(name('9s 9h 9d 6h 5s Kd 2c'), 'Three of a Kind, Nines');
assert.equal(name('9s 9h 6d 6h 5s 5d Kc'), 'Two Pair, Nines and Sixes');
assert.equal(name('9s 9h 7d 6h 5s 2d Kc'), 'Pair of Nines');
assert.equal(name('9s Jh 7d 6h 5s 2d Kc'), 'King High');
assert(evaluate(c('As Ah Kd Kh 2s 3d 4c')) > evaluate(c('As Ah Qd Qh Ks 3d 4c')));
assert(evaluate(c('As Ah Kd 7h 2s 3d 9c')) > evaluate(c('As Ah Qd Jh Ts 3d 4c')));
assert.equal(evaluate(c('As Kh 2d 3h 4s 5d 9c')), evaluate(c('Ad Qh 2d 3h 4s 5d 9c')));

// known odds: AA vs KK preflop ~ 81-82%; AKs vs random ~ 67%
const eq = showdownEquity([c('As Ah'), c('Ks Kh')], []);
assert(eq[0] > 0.78 && eq[0] < 0.86, 'AA v KK ' + eq[0]);
const e2 = equityVsRandom(c('As Ks'), [], 1, 20000);
assert(e2 > 0.64 && e2 < 0.70, 'AKs ' + e2);
const e3 = showdownEquity([c('As Ah'), c('7s 2h')], c('7d 7c 2s'));
assert(e3[1] > 0.9, 'boat ' + e3[1]);

// full bot tables with chip conservation at every step
let hands = 0, showdowns = 0, splits = 0;
for (let g = 0; g < 60; g++) {
  const n = 2 + (g % 7);
  const final = g % 2 === 0;
  const players = Array.from({ length: n }, (_, i) => ({ pid: `p${g}_${i}`, name: `P${i}`, bot: i % 3 !== 0 || g % 4 === 0, chips: START_STACK }));
  const t = newTable({ id: 'x', code: 'T', round: 1, idx: 1, final, startAt: 0, minutes: 15, players });
  const total = n * START_STACK;
  let now = 0, guard = 0;
  while (t.status !== 'done') {
    now += 700;
    const before = t.handNo;
    // humans act randomly & legally through the public action API
    if (t.phase === 'bet' && !t.seats[t.toAct].bot) {
      const s = t.seats[t.toAct];
      const r = Math.random();
      const toCall = t.curBet - s.bet;
      const a = r < 0.15 ? { type: 'fold' as const } : r < 0.7 ? { type: (toCall > 0 ? 'call' : 'check') as 'call' | 'check' } : { type: 'raise' as const, amount: r < 0.8 ? 1e9 : t.curBet + t.minRaise * (1 + Math.floor(Math.random() * 3)) };
      const err = applyAction(t, t.toAct, a, now);
      assert.equal(err, null);
    } else step(t, now);
    if (t.handNo !== before) hands++;
    if (t.phase === 'show' && t.result?.showdown) { showdowns++; if (Object.keys(t.result.wins).length > 1) splits++; }
    const sum = t.seats.reduce((a, s) => a + s.chips + (t.phase === 'show' || t.status === 'done' ? 0 : s.total), 0);
    assert.equal(sum, total, `chips leaked g${g} hand ${t.handNo} phase ${t.phase}: ${sum} vs ${total}`);
    for (const s of t.seats) assert(s.chips >= 0 && s.bet >= 0);
    assert(++guard < 200000, 'stuck');
  }
  assert(t.ranking && t.ranking.length === n);
  assert.equal(t.ranking!.reduce((a, r) => a + r.chips, 0), total);
  const alive = t.ranking!.filter((r) => r.chips > 0).length;
  if (now < t.endAt) assert(alive <= (final ? 1 : 3), `ended early with ${alive}`);
}
console.log(`ok — ${hands} hands, ${showdowns} showdown ticks, ${splits} multi-winner`);
