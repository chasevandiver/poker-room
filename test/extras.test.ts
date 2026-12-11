// Side bets, cold streaks, the three extra games, gifts, the daily bonus and badges (in-memory store).
import assert from 'node:assert';
import { randomInt } from 'crypto';
import * as T from '../lib/casino/tables';
import * as B from '../lib/casino/blackjack';
import { vpRank } from '../lib/casino/vpoker';
import { bacPay, playBaccarat } from '../lib/casino/baccarat';
import { tcpRank, tcpSettle, dealerQualifies } from '../lib/casino/tcp';
import { shuffledDeck } from '../lib/cards';
import { casino, grantHot, hotLeft } from '../lib/casino/wallet';

const rng = (n: number) => randomInt(n);
const C = (s: string) => s.split(' ').map((x) => '23456789TJQKA'.indexOf(x[0]) * 4 + 'shdc'.indexOf(x[1]));
const pct = (x: number) => (x * 100).toFixed(2) + '%';

async function main() {
  // ---- side bets
  assert.deepEqual(B.perfectPair(...(C('Kh Kh') as [number, number])), ['Perfect pair', 25]);
  assert.deepEqual(B.perfectPair(...(C('Kh Kd') as [number, number])), ['Colored pair', 12]);
  assert.deepEqual(B.perfectPair(...(C('Kh Ks') as [number, number])), ['Mixed pair', 6]);
  assert.equal(B.perfectPair(...(C('Kh Qh') as [number, number])), null);
  const t3 = (s: string) => B.twentyOnePlus3(...(C(s) as [number, number, number]))?.[0] ?? '';
  assert.deepEqual([t3('7h 7h 7h'), t3('5s 6s 7s'), t3('7h 7d 7s'), t3('Ah 2s 3d'), t3('Qh Kd As'), t3('2h 9h Kh'), t3('Kh As 2d'), t3('2h 9h Kd')], ['Suited trips', 'Straight flush', 'Three of a kind', 'Straight', 'Straight', 'Flush', '', '']);
  {
    const t = T.newTable('bj', 'us');
    T.touch(t, 'a', 'A', 1e12); T.touch(t, 'z', 'Z', 1e12); // with someone still deciding, the bet can be taken back
    T.act(t, 'a', { op: 'bet', amount: 10, pp: 5, t3: 5 }, 1e6, 1e12);
    assert(T.ledger(t, 'a')!.net === -20 && T.stake(t, 'a') === 20);
    T.act(t, 'a', { op: 'unbet' }, 1e6, 1e12);
    const was = (t.members.a as any).seat, free = [0, 1, 2, 3, 4, 5, 6].find((x) => x !== was && x !== (t.members.z as any).seat)!;
    assert.throws(() => T.act(t, 'a', { op: 'sit', seat: (t.members.z as any).seat }, 1e6, 1e12), /taken/);
    T.act(t, 'a', { op: 'bet', amount: 10 }, 1e6, 1e12); T.act(t, 'a', { op: 'sit', seat: free }, 1e6, 1e12);
    assert((t.members.a as any).seat === free && T.ledger(t, 'a')!.net === 0, 'moving seats takes the bet back');
    assert(T.ledger(t, 'a')!.net === 0 && T.stake(t, 'a') === 0);
  }
  {
    const t = T.newTable('bj', 'us');
    let now = 1e12, staked = 0, back = 0, hits = 0;
    for (let i = 0; i < 3000; i++) {
      now += 30000; T.touch(t, 'a', 'A', now);
      T.act(t, 'a', { op: 'bet', amount: 10, pp: 5, t3: 5 }, 1e6, now);
      const core = (t as any).core as B.BJCore, box = (t.members.a as any).box as B.BJBox;
      let g = 0;
      while (core.phase !== 'done') { now += 500; if (core.phase === 'insurance') T.act(t, 'a', { op: 'insurance', take: false }, 1e6, now); else T.act(t, 'a', { op: 'play', move: 'stand' }, 1e6, now); assert(++g < 20); }
      assert.equal(box.sideStake, 10);
      staked += 10; back += box.sidePaid!; if (box.sidePaid) hits++;
      assert.equal(box.staked, 20 + Math.max(0, box.ins)); assert.equal(box.net, box.back - box.staked);
    }
    assert.equal(T.ledger(t, 'a')!.net, T.ledger(t, 'a')!.st.returned - T.ledger(t, 'a')!.st.wagered, 'ledger matches the tally');
    assert(hits > 300 && hits < 700 && back / staked > 0.6 && back / staked < 1.3, `side bets ${hits} hits, return ${back / staked}`);
    console.log(`blackjack side bets: ${hits} of 3000 rounds paid, return ${pct(back / staked)}`);
  }
  // ---- cold streak: five straight losses at each table game
  for (const style of ['hit', 'stand', 'double'] as const) {
    const t = T.newTable('bj', 'us');
    let now = 1e12;
    for (let i = 0; i < 5; i++) {
      now += 30000; T.touch(t, 'c', 'C', now, {}, { id: 'g', n: -5 });
      T.act(t, 'c', { op: 'bet', amount: 100 }, 1e6, now);
      const core = (t as any).core as B.BJCore;
      let g = 0;
      while (core.phase !== 'done') { now += 500; assert.notEqual(core.phase, 'insurance'); const v = T.tableView(t, 'c', 1e6, now) as T.BJView; T.act(t, 'c', { op: 'play', move: style === 'double' && v.can.double ? 'double' : style === 'hit' && g < 2 ? 'hit' : 'stand' }, 1e6, now); assert(++g < 20); }
      assert((t.members.c as any).box.net < 0, `cold hand ${i} (${style}) loses`);
    }
    assert.equal((t.members.c as any).cold, 0);
  }
  {
    const t = T.newTable('roulette', 'us');
    let now = 1e12;
    for (let i = 0; i < 5; i++) {
      now += 20000; T.touch(t, 'c', 'C', now, {}, { id: 'g', n: -5 });
      for (let k = 0; k < 30; k++) T.act(t, 'c', { op: 'bet', spot: `n:${k}`, amount: 10 }, 1e6, now); // covers most of the wheel
      T.act(t, 'c', { op: 'ready' }, 1e6, now); now += T.SPIN_MS + 10; T.tick(t, now);
      assert.equal((t.members.c as any).last.back, 0);
    }
    const c = T.newTable('craps', 'us');
    let losses = 0, wins = 0;
    for (let i = 0; i < 60 && losses < 5; i++) {
      now += 5000; T.touch(c, 'c', 'C', now, {}, { id: 'g', n: -5 });
      if (!(c.members.c as any).s.pass) T.act(c, 'c', { op: 'bet', spot: 'pass', amount: 10 }, 1e6, now);
      T.act(c, 'c', { op: 'roll' }, 1e6, now);
      const last = (c.members.c as any).last;
      if (last?.rollNo === (c as any).rollNo) { if (last.net < 0) losses++; else if (last.net > 0) wins++; }
    }
    assert(losses === 5 && wins === 0);
  }
  console.log('cold streaks: blackjack, roulette and craps all lose five times, then stop');

  // ---- video poker
  const vp = (s: string) => vpRank(C(s)).label;
  assert.deepEqual([vp('Th Jh Qh Kh Ah'), vp('9h Th Jh Qh Kh'), vp('9h 9s 9d 9c Kh'), vp('9h 9s 9d Kc Kh'), vp('2h 9h 4h Kh Jh'), vp('Ah 2s 3d 4c 5h'), vp('Th Js Qd Kc Ah'), vp('9h 9s 9d 2c Kh'), vp('9h 9s 2d 2c Kh'), vp('Jh Js 2d 3c Kh'), vp('Th Ts 2d 3c Kh'), vp('Qh Ks Ad 2c 3h')],
    ['Royal flush', 'Straight flush', 'Four of a kind', 'Full house', 'Flush', 'Straight', 'Straight', 'Three of a kind', 'Two pair', 'Jacks or better', '', '']);
  // ---- baccarat: house edge close to the textbook 1.24% / 1.06% / 14.4%
  const N = 400000; const ret = { player: 0, banker: 0, tie: 0 };
  for (let i = 0; i < N; i++) { const r = playBaccarat(rng); ret.player += bacPay({ player: 100, banker: 0, tie: 0 }, r.winner); ret.banker += bacPay({ player: 0, banker: 100, tie: 0 }, r.winner); ret.tie += bacPay({ player: 0, banker: 0, tie: 100 }, r.winner); }
  const edge = (x: number) => 1 - x / (N * 100);
  assert(Math.abs(edge(ret.player) - 0.0124) < 0.006 && Math.abs(edge(ret.banker) - 0.0106) < 0.006 && Math.abs(edge(ret.tie) - 0.144) < 0.03, JSON.stringify(ret));
  console.log(`baccarat: edge player ${pct(edge(ret.player))}, banker ${pct(edge(ret.banker))}, tie ${pct(edge(ret.tie))}`);
  // ---- three card poker
  const k3 = (s: string) => tcpRank(C(s));
  assert.deepEqual(['5h 6h 7h', '7h 7s 7d', 'Ah 2s 3d', '2h 9h Kh', '9h 9s Kd', 'Ah Ks 9d'].map((s) => k3(s).label), ['Straight flush', 'Three of a kind', 'Straight', 'Flush', 'Pair', 'High card']);
  assert(k3('Qh Ks Ad').score > k3('Ah 2s 3d').score && k3('2h 3s 4d').score > k3('Ah 2s 3d').score && k3('9h 9s 2d').score > k3('8h 8s Ad').score && k3('9h 9s Kd').score > k3('9d 9c Qd').score);
  assert(dealerQualifies(C('Qh 2s 3d')) && !dealerQualifies(C('Jh Ts 8d')) && dealerQualifies(C('2h 2s 3d')));
  let st = 0, bk = 0, pst = 0, pbk = 0;
  for (let i = 0; i < 300000; i++) {
    const d = shuffledDeck(rng), me = d.slice(0, 3), dl = d.slice(3, 6);
    const play = tcpRank(me).score >= tcpRank(C('Qh 6s 4d')).score; // the optimal strategy: play Q-6-4 or better
    const r = tcpSettle(me, dl, 100, 0, play); st += 100; bk += r.back - (r.staked - 100);
    const p = tcpSettle(me, dl, 100, 100, true); pst += 100; pbk += p.ppWin;
  }
  assert(Math.abs(1 - bk / st - 0.0337) < 0.012, `tcp ante edge ${1 - bk / st}`);
  assert(Math.abs(1 - pbk / pst - 0.0232) < 0.03, `pair plus edge ${1 - pbk / pst}`);
  console.log(`three card poker: ante/play edge ${pct(1 - bk / st)} of the ante (theory 3.37%), pair plus ${pct(1 - pbk / pst)}`);

  // ---- through the API
  const open = async (name: string) => { const r = await casino({ op: 'open', name }); return { wid: r.id!, token: r.token!, pub: r.wallet.pub }; };
  const a = await open('Ann'), b = await open('Bob');
  // video poker round trip
  let s = await casino({ ...a, game: 'vpoker', op: 'deal', amount: 100 });
  assert(s.wallet.chips === 9900 && s.wallet.vp!.cards.length === 5 && !('deck' in s.wallet.vp!));
  await assert.rejects(casino({ ...a, game: 'vpoker', op: 'deal', amount: 100 }), /Finish/);
  s = await casino({ ...a, game: 'vpoker', op: 'draw', hold: [true, true, false, false, true] });
  assert(s.wallet.vp === null && s.wallet.chips === 9900 + s.last.won && s.last.won === 100 * vpRank(s.last.cards).pays && s.wallet.stats.vpoker.played === 1);
  // baccarat
  let chips = s.wallet.chips;
  s = await casino({ ...a, game: 'baccarat', op: 'deal', bets: { player: 100, tie: 10 } });
  assert.equal(s.wallet.chips, chips - 110 + s.last.back); assert.equal(s.last.back, bacPay({ player: 100, banker: 0, tie: 10 }, s.last.winner));
  // three card poker
  chips = s.wallet.chips;
  s = await casino({ ...a, game: 'tcp', op: 'deal', ante: 100, pp: 50 });
  assert(s.wallet.chips === chips - 150 && s.wallet.tcp!.me.length === 3 && !('dealer' in s.wallet.tcp!));
  s = await casino({ ...a, game: 'tcp', op: 'play' });
  assert(s.wallet.chips === chips - 250 + s.last.back && s.last.dealer.length === 3 && s.wallet.tcp === null);
  s = await casino({ ...a, game: 'tcp', op: 'deal', ante: 100 }); s = await casino({ ...a, game: 'tcp', op: 'fold' });
  assert(s.last.back === 0 && s.wallet.stats.tcp.played === 2);
  // gifts arrive exactly once
  chips = s.wallet.chips;
  await assert.rejects(casino({ ...a, op: 'gift', to: a.pub, amount: 5 }), /you/);
  await assert.rejects(casino({ ...a, op: 'gift', to: 'nobody', amount: 5 }), /found/);
  await assert.rejects(casino({ ...a, op: 'gift', to: b.pub, amount: 1e9 }), /many/);
  s = await casino({ ...a, op: 'gift', to: b.pub, amount: 2500 });
  assert(s.wallet.chips === chips - 2500 && s.last.to === 'Bob');
  const { pub: _bp, ...bOld } = b; // a browser that never sends its public id still gets the gift
  let r = await casino({ ...bOld, op: 'state' });
  assert(r.wallet.chips === 12500 && r.gifts![0].from === 'Ann' && r.gifts![0].amount === 2500);
  r = await casino({ ...b, op: 'state' });
  assert(r.wallet.chips === 12500 && !r.gifts);
  // daily bonus
  assert(r.wallet.daily.ready);
  r = await casino({ ...b, op: 'daily' });
  assert(r.last.bonus === r.last.base + 250 && r.last.base >= 500 && !r.wallet.daily.ready && r.wallet.daily.streak === 1, 'wheel');
  await assert.rejects(casino({ ...b, op: 'daily' }), /tomorrow/);
  // badges and today's figures
  assert(s.wallet.badges.includes('first') && !s.wallet.badges.includes('whale') && s.wallet.stats.today!.played === 4);
  // big win reaches the room chat, flagged
  const hi = await open('Hi');
  for (let i = 0; i < 200; i++) await casino({ ...hi, op: 'atm', amount: 1000000 });
  let seen = false;
  for (let i = 0; i < 400 && !seen; i++) { const x = await casino({ ...hi, game: 'baccarat', room: 'BIGW', op: 'deal', bets: { tie: 5000 } }); seen = x.chat.some((m) => m.big && /won 40,000 at baccarat/.test(m.text)); await new Promise((res) => setTimeout(res, 1)); }
  assert(seen, 'a tie at 8:1 is announced');
  // cold streak through the owner API
  const owner = await open('Boss'); process.env.POKER_TIP_WALLET = owner.wid;
  await grantHot(owner.wid, owner.token, b.pub, -5);
  assert.deepEqual(await hotLeft([b.pub]), { [b.pub]: -5 });
  // shared tables show whose chips are whose
  {
    const p1 = await open('Red'), p2 = await open('Blue');
    await casino({ ...p1, game: 'craps', room: 'COLR', op: 'bet', spot: 'pass', amount: 100 });
    const v2 = (await casino({ ...p2, game: 'craps', room: 'COLR', op: 'bet', spot: 'pass', amount: 25 })).table as any;
    const me = v2.players.find((x: any) => x.me), other = v2.players.find((x: any) => !x.me);
    assert(me.c !== other.c && other.total === 100 && me.total === 25, 'each player has a colour and a total');
    assert.deepEqual(v2.by.pass, [{ c: other.c, n: 100 }]);
    const r1 = (await casino({ ...p1, game: 'roulette', room: 'COLR', op: 'bet', spot: 'n:17', amount: 50 })).table as any;
    assert(!r1.by['n:17'], 'your own chips are not listed among the others');
    const r2 = (await casino({ ...p2, game: 'roulette', room: 'COLR', op: 'state' })).table as any;
    assert(r2.by['n:17'][0].n === 50 && r2.players.length === 2);
  }
  console.log('api: video poker, baccarat, three card poker, gifts, daily bonus, badges, big-win announcement, cold streak, player colours ok');
}
main().then(() => console.log('ok'), (e) => { console.error(e); process.exit(1); });
