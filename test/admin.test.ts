// Owner hot streaks, overflow blackjack tables, chat clean-up and the bigger ATM (in-memory store).
import assert from 'node:assert';
import * as T from '../lib/casino/tables';
import type * as B from '../lib/casino/blackjack';
import { casino, grantHot, hotLeft, ATM_AMOUNTS } from '../lib/casino/wallet';
import { chatKey } from '../lib/chat';
import { getMany, put } from '../lib/store';

const G = (n: number) => ({ id: 'g1', n });

async function main() {
  // ---- blackjack: five straight wins whatever the player does, then the streak is over
  for (const style of ['hit', 'stand', 'double', 'split'] as const) {
    const t = T.newTable('bj', 'us');
    let now = 1e12, wins = 0;
    for (let i = 0; i < 5; i++) {
      now += 30000;
      T.touch(t, 'c', 'Callie', now, {}, G(5)); T.touch(t, 'x', 'Other', now);
      T.act(t, 'c', { op: 'bet', amount: 100 }, 1e6, now); T.act(t, 'x', { op: 'bet', amount: 100 }, 1e6, now);
      const core = (t as any).core as B.BJCore;
      let guard = 0;
      while (core.phase !== 'done') {
        now += 500;
        assert.notEqual(core.phase, 'insurance', 'the dealer never shows an ace during a streak');
        const id = core.order[core.turn];
        const v = T.tableView(t, id, 1e6, now) as T.BJView;
        const mv = id === 'x' ? 'stand' : style === 'split' && v.can.split ? 'split' : style === 'double' && v.can.double ? 'double' : style === 'hit' && guard < 3 ? 'hit' : 'stand';
        T.act(t, id, { op: 'play', move: mv }, 1e6, now);
        assert(++guard < 60);
      }
      const box = (t.members.c as any).box as B.BJBox;
      assert(box.net > 0 && box.hands.every((h) => h.paid > h.bet), `streak hand ${i} (${style}) wins: ${JSON.stringify(box.hands.map((h) => h.result))}`);
      wins++;
      assert.equal((t.members.c as any).hot, 5 - wins);
    }
    assert.equal((t.members.c as any).hot, 0);
    assert(!JSON.stringify(T.tableView(t, 'x', 0, now)).includes('"hot"'), 'nobody at the table can see the streak');
  }
  // ---- roulette: the ball lands on the player's number five times
  {
    const t = T.newTable('roulette', 'us');
    let now = 1e12;
    for (let i = 0; i < 7; i++) {
      now += 20000;
      T.touch(t, 'c', 'Callie', now, {}, G(5));
      const spot = ['n:17', 'red', 'n:0', 'col:1', 'n:36', 'n:5', 'n:5'][i];
      const real = Object.keys((T.tableView(t, 'c', 1e6, now) as any).bets).length; assert.equal(real, 0);
      try { T.act(t, 'c', { op: 'bet', spot, amount: 10 }, 1e6, now); } catch { T.act(t, 'c', { op: 'bet', spot: 'n:17', amount: 10 }, 1e6, now); }
      T.act(t, 'c', { op: 'ready' }, 1e6, now);
      now += T.SPIN_MS + 10; T.tick(t, now);
      const last = (t.members.c as any).last;
      if (i < 5) assert(last.back > last.staked, `roulette streak spin ${i}`);
    }
    assert.equal((t.members.c as any).hot, 0);
  }
  // ---- craps: every roll that decides the player's bets is a winner, five times
  {
    const t = T.newTable('craps', 'us');
    let now = 1e12, wins = 0, losses = 0;
    for (let i = 0; i < 40 && wins < 5; i++) {
      now += 5000;
      T.touch(t, 'c', 'Callie', now, {}, G(5));
      const s = (t.members.c as any).s;
      if (!s.pass) T.act(t, 'c', { op: 'bet', spot: 'pass', amount: 10 }, 1e6, now);
      if (!s.field) T.act(t, 'c', { op: 'bet', spot: 'field', amount: 10 }, 1e6, now);
      T.act(t, 'c', { op: 'roll' }, 1e6, now);
      const last = (t.members.c as any).last;
      if (last?.rollNo === (t as any).rollNo) { if (last.net > 0) wins++; else if (last.net < 0) losses++; }
    }
    assert(wins === 5 && losses === 0, `craps streak: ${wins} wins, ${losses} losses`);
    assert.equal((t.members.c as any).hot, 0);
  }
  console.log('hot streaks: blackjack (hit / stand / double / split), roulette and craps all pay five times, then stop');

  // ---- through the API: only the owner can grant; the count is tracked; a second table gets nothing
  const open = async (name: string) => { const r = await casino({ op: 'open', name }); return { wid: r.id!, token: r.token!, pub: r.wallet.pub }; };
  const cal = await open('Callie');
  await assert.rejects(grantHot(cal.wid, cal.token, cal.pub, 5), /owner/);
  const owner = await open('Boss');
  process.env.POKER_TIP_WALLET = owner.wid;
  await grantHot(owner.wid, owner.token, cal.pub, 5);
  assert.deepEqual(await hotLeft([cal.pub]), { [cal.pub]: 5 });
  await casino({ ...cal, game: 'roulette', room: 'RIG', op: 'bet', spot: 'n:17', amount: 10 });
  await casino({ ...cal, game: 'craps', room: 'RIG', op: 'state' });
  const tabs = await getMany(['ct:RIG:roulette-us', 'ct:RIG:craps']);
  assert.equal((tabs.get('ct:RIG:roulette-us')!.value as any).members[cal.pub].hot, 5);
  assert.equal((tabs.get('ct:RIG:craps')!.value as any).members[cal.pub].hot, 0, 'the streak is used at one table only');
  await grantHot(owner.wid, owner.token, cal.pub, 0);
  await casino({ ...cal, game: 'roulette', room: 'RIG', op: 'state' });
  assert.equal(((await getMany(['ct:RIG:roulette-us'])).get('ct:RIG:roulette-us')!.value as any).members[cal.pub].hot, 0, 'the owner can cancel');
  assert.deepEqual(await hotLeft([cal.pub]), {});
  console.log('hot streak API: owner only, one table, cancellable');

  // ---- blackjack: the 8th player opens table 2, and stays there
  const ps = [];
  for (let i = 0; i < 9; i++) { const p = await open('P' + i); const r = await casino({ ...p, game: 'bj', room: 'FULL', op: 'state' }); ps.push({ ...p, tbl: r.tbl! }); }
  assert.deepEqual(ps.map((p) => p.tbl), [1, 1, 1, 1, 1, 1, 1, 2, 2]);
  const again = await casino({ ...ps[7], game: 'bj', room: 'FULL', op: 'bet', amount: 25, tbl: 2 });
  assert(again.tbl === 2 && (again.table as T.BJView).seat >= 0 && (again.table as T.BJView).seats.filter(Boolean).length === 2);
  const moved = await casino({ ...ps[8], game: 'bj', room: 'FULL', op: 'state', tbl: 1 }); // table 1 is full: stays seated at table 2
  assert.equal(moved.tbl, 2);
  const three = await casino({ ...ps[8], game: 'bj', room: 'FULL', op: 'state', tbl: 3 });
  assert(three.tbl === 3 && (three.table as T.BJView).seat >= 0, 'a player may move to an open table');
  console.log('blackjack tables: 7 seats fill table 1, the next players are seated at table 2');

  // ---- chat is wiped once the room has been empty for a while
  await casino({ ...cal, room: 'TALK', op: 'chat', text: 'hello there' });
  assert.equal((await casino({ ...cal, room: 'TALK', op: 'state' })).chat.length, 1);
  const k = chatKey('c:TALK');
  const rec = (await getMany([k])).get(k)!;
  await put(k, rec.version, { ...(rec.value as object), seen: Date.now() - 4 * 60000 }); // everyone left four minutes ago
  assert.equal((await casino({ ...cal, room: 'TALK', op: 'state' })).chat.length, 0, 'history is gone when someone comes back');
  const after = await casino({ ...cal, room: 'TALK', op: 'chat', text: 'anyone?' });
  assert(after.chat.length === 1 && after.chat[0].id === 2, 'message ids keep counting up');
  console.log('chat: history deleted after the room empties');

  // ---- ATM
  assert.equal(Math.max(...ATM_AMOUNTS), 1000000);
  const before = (await casino({ ...cal, op: 'state' })).wallet.chips;
  const got = await casino({ ...cal, op: 'atm', amount: 1000000 });
  assert.equal(got.wallet.chips, before + 1000000 - 92500);
  console.log('atm: up to 1,000,000 a trip');
}
main().then(() => console.log('ok'), (e) => { console.error(e); process.exit(1); });
