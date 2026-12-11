// Crash and horse racing: the odds, and a full round of each at a shared table.
import assert from 'node:assert';
import * as T from '../lib/casino/tables';
import { crashAt, crashMs, crashPoint, CRASH_BET_MS } from '../lib/casino/crash';
import * as R from '../lib/casino/race';

let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

// crash: any cash-out target returns about 97%
for (const x of [1.5, 2, 5, 20]) {
  let back = 0; const N = 400000;
  for (let i = 0; i < N; i++) if (crashPoint(rnd()) >= x) back += x;
  const rtp = back / N;
  assert(rtp > 0.94 && rtp < 1.0, `crash at ${x}x returns ${rtp}`);
}
assert(crashAt(0) === 1 && Math.abs(crashAt(crashMs(2)) - 2) <= 0.01 && crashPoint(0) === 1 && crashPoint(0.5) === 1.94);
console.log('crash: every cash-out target returns about 97%');

// racing: every pool keeps a margin, races are under 30 seconds, horses never run backwards
{
  const tot = { w: [0, 0], p: [0, 0], s: [0, 0], x: [0, 0] };
  let longest = 0;
  for (let r = 0; r < 4000; r++) {
    const { horses, track } = R.newRace(rnd);
    assert(horses.length >= 6 && horses.length <= 8 && ['turf', 'dirt'].includes(track.surface));
    assert(Math.abs(horses.reduce((a, h) => a + h.p, 0) - 1) < 1e-9);
    const res = R.runRace(horses, rnd);
    assert(new Set(res.order).size === horses.length);
    longest = Math.max(longest, ...res.times);
    for (let k = 1; k < res.order.length; k++) assert(res.times[res.order[k]] > res.times[res.order[k - 1]]);
    if (r < 200) for (const [i, h] of horses.entries()) { let prev = -1; for (let t = 0; t <= res.times[i]; t += 250) { const x = R.progress(h, res.times[i], t); assert(x >= prev, 'forwards only'); prev = x; } assert(Math.abs(R.progress(h, res.times[i], res.times[i]) - 1) < 1e-9); }
    const bets: Record<string, number> = {};
    for (const h of horses) { bets[`w:${h.no}`] = 100; bets[`p:${h.no}`] = 100; bets[`s:${h.no}`] = 100; }
    bets[`x:${horses[0].no}-${horses[1].no}`] = 100; bets['x:2-1'] = 100;
    for (const id of Object.keys(bets)) assert(R.validBet(horses, id));
    const { wins } = R.settle(horses, res.order, bets);
    for (const [id, amt] of Object.entries(bets)) { const k = id[0] as 'w'; tot[k][0] += amt; tot[k][1] += wins[id] || 0; }
  }
  assert(longest < 28000, `longest race ${longest}ms`);
  const rtp = Object.fromEntries(Object.entries(tot).map(([k, [a, b]]) => [k, b / a]));
  for (const [k, v] of Object.entries(rtp)) assert(v > 0.6 && v < 0.97, `${k} returns ${v}`);
  assert(!R.validBet(R.newRace(rnd).horses, 'x:1-1') && !R.validBet(R.newRace(rnd).horses, 'w:9'));
  console.log(`racing: returns win ${(rtp.w * 100).toFixed(1)}%, place ${(rtp.p * 100).toFixed(1)}%, show ${(rtp.s * 100).toFixed(1)}%, exacta ${(rtp.x * 100).toFixed(1)}%; longest race ${(longest / 1000).toFixed(1)}s`);
}

// a crash round with two players: one cashes out by hand, one rides an auto cash-out or busts
{
  let done = 0;
  for (let n = 0; n < 300 && done < 40; n++) {
    const t = T.newTable('crash', 'us') as any;
    let now = 1000;
    T.touch(t, 'a', 'Ann', now); T.touch(t, 'b', 'Bob', now);
    T.act(t, 'a', { op: 'bet', amount: 100 }, 1000, now);
    T.act(t, 'b', { op: 'bet', amount: 50, auto: 1.5 }, 1000, now);
    assert(t.phase === 'bet' && t.betUntil === now + CRASH_BET_MS && T.stake(t, 'a') === 100);
    assert.throws(() => T.act(t, 'a', { op: 'cashout' }, 1000, now), /Nothing|cash/);
    now += CRASH_BET_MS; T.tick(t, now);
    assert(t.phase !== 'bet');
    const v = T.tableView(t, 'a', 1000, now) as T.CrashView;
    if (t.phase === 'fly') assert(v.point === 0, 'the crash point is secret while flying');
    assert.throws(() => T.act(t, 'a', { op: 'bet', amount: 5 }, 1000, now), /next round/);
    if (t.point < 1.3) continue;
    now = t.startAt + crashMs(1.2) + 5;
    T.act(t, 'a', { op: 'cashout' }, 1000, now);
    assert(t.members.a.out >= 1.2 && t.members.a.out < 1.22 && t.members.a.net === -100 + Math.floor(100 * t.members.a.out));
    assert.throws(() => T.act(t, 'a', { op: 'cashout' }, 1000, now), /Already/);
    now = t.bustAt + 1; T.tick(t, now);
    assert(t.phase === 'bust' && t.members.b.net === (t.point >= 1.5 ? -50 + 75 : -50), 'auto cash-out pays only if the round got there');
    const vb = T.tableView(t, 'b', 1000, now) as T.CrashView;
    assert(vb.point === t.point && vb.list.length === 2 && vb.last!.point === t.point);
    now += 5000; T.tick(t, now);
    assert(t.phase === 'bet' && t.round === 2 && T.stake(t, 'a') === 0);
    done++;
  }
  assert(done >= 20);
  console.log('crash table: bets, secret crash point, manual and automatic cash-outs, next round ok');
}

// a race with two bettors
{
  const t = T.newTable('race', 'us') as any;
  let now = 1000;
  T.touch(t, 'a', 'Ann', now); T.touch(t, 'b', 'Bob', now);
  for (const h of t.horses) T.act(t, 'a', { op: 'bet', spot: `w:${h.no}`, amount: 10 }, 1000, now);
  T.act(t, 'b', { op: 'bet', spot: 's:1', amount: 20 }, 1000, now);
  assert.throws(() => T.act(t, 'b', { op: 'bet', spot: 'w:99', amount: 20 }, 1000, now), /not a bet/);
  const v0 = T.tableView(t, 'b', 1000, now) as T.RaceView;
  assert(v0.phase === 'bet' && v0.order.length === 0 && v0.by['w:1'][0].n === 10 && v0.deadline > now);
  T.act(t, 'a', { op: 'ready' }, 1000, now);
  assert(t.phase === 'bet', 'waits for everyone');
  T.act(t, 'b', { op: 'ready' }, 1000, now);
  assert(t.phase === 'run' && t.endAt - t.startAt < 29000);
  assert.throws(() => T.act(t, 'b', { op: 'bet', spot: 'w:1', amount: 20 }, 1000, now), /closed/);
  now = t.endAt + 1; T.tick(t, now);
  const winner = t.horses[t.order[0]];
  assert(t.phase === 'done' && t.members.a.net === -10 * t.horses.length + Math.floor(10 * (winner.win + 1)));
  const first3 = t.order.slice(0, 3).includes(0);
  assert(t.members.b.net === (first3 ? -20 + Math.floor(20 * (t.horses[0].show + 1)) : -20));
  const old = t.horses.map((h: any) => h.name).join();
  now += 9000; T.tick(t, now);
  assert(t.phase === 'bet' && t.round === 2 && t.horses.map((h: any) => h.name).join() !== old && T.stake(t, 'a') === 0);
  console.log('race table: tickets, ready-up, result, payouts, new field ok');
}
console.log('ok');
