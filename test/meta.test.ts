// Craps long shots, the slots bonus, levels, daily challenges, the lucky wheel, the weekly tournament, duels, bounties, loans and reactions.
import assert from 'node:assert';
import { randomInt } from 'crypto';
import * as C from '../lib/casino/craps';
import { exactOdds, CHESTS, FREE_SPINS } from '../lib/casino/slots';
import { casino } from '../lib/casino/wallet';
import { levelOf, questsFor, questProgress, WEEKLY_ROOM, WEEKLY_STACK, WHEEL, wheelSlot, WHEEL_TOTAL, xpAt } from '../lib/casino/meta';
import { socPublic } from '../lib/casino/social';

const d6 = () => randomInt(6) + 1;
const pct = (x: number) => (x * 100).toFixed(1) + '%';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // ---- craps long shots: play each bet to its end many times
  const out: string[] = [];
  for (const [kind, lo, hi] of [['small', 0.88, 0.97], ['tall', 0.88, 0.97], ['all', 0.84, 1.02], ['fire', 0.70, 0.90]] as const) {
    let staked = 0, back = 0;
    const N = kind === 'fire' ? 400000 : 150000;
    for (let i = 0; i < N; i++) {
      const s = C.newCraps();
      C.bet(s, kind, 10, 1e9); staked += 10;
      for (let k = 0; k < 2000 && s.side?.[kind]; k++) back += C.roll(s, d6(), d6()).back;
      assert(!s.side?.[kind], 'the bet resolves');
    }
    assert(back / staked > lo && back / staked < hi, `${kind} returns ${back / staked}`);
    out.push(`${kind} ${pct(back / staked)}`);
  }
  { // rules: fire needs a come-out, bets lock once the dice roll, they count as chips on the table
    const s = C.newCraps();
    C.bet(s, 'fire', 50, 1000); C.bet(s, 'all', 25, 1000);
    assert(C.tableTotal(s) === 75);
    assert.throws(() => C.bet(s, 'fire', 50, 1000), /already/);
    assert(C.remove(s, 'all') === 25);
    C.bet(s, 'small', 25, 1000);
    C.roll(s, 2, 2); // point 4
    assert.throws(() => C.remove(s, 'small'), /stays up/);
    assert.throws(() => C.bet({ ...C.newCraps(), point: 6 }, 'fire', 5, 100), /come-out/);
    assert(s.side!.small!.hit.includes(4));
    const r = C.roll(s, 2, 2); // made the point: one fire point
    assert(s.side!.fire!.hit.length === 1 && r.events.some((e) => e.spot === 'fire'));
    const r2 = C.roll(s, 3, 4); // come-out seven: small loses, fire lives on
    assert(!s.side!.small && s.side!.fire && r2.events.some((e) => e.spot === 'small' && e.delta === -25));
  }
  console.log(`craps long shots return ${out.join(', ')}`);

  // ---- slots: the whole machine including the bonus pays under 97%
  const so = exactOdds();
  assert(so.rtp > 0.93 && so.rtp < 0.97 && so.base < so.rtp, `slots ${so.rtp}`);

  const open = async (name: string) => { const r = await casino({ op: 'open', name }); return { wid: r.id!, token: r.token!, pub: r.wallet.pub }; };
  const a = await open('Ann'), b = await open('Bob');

  // ---- slots bonus through the API: spin until both kinds have come up
  let s = await casino({ ...a, op: 'atm', amount: 1000000 });
  let free = 0, picks = 0, staked = 0, got = 0;
  for (let i = 0; i < 6000 && (!free || !picks); i++) {
    s = await casino({ ...a, game: 'slots', op: 'spin', amount: 5 });
    staked += 5; got += s.last.won;
    if (s.last.bonus === 'free') {
      free++;
      assert(s.wallet.fs && s.wallet.fs.left === FREE_SPINS);
      for (let k = FREE_SPINS; k > 0; k--) {
        const before = s.wallet.chips;
        s = await casino({ ...a, game: 'slots', op: 'spin', amount: 5 });
        assert(s.wallet.chips === before + s.last.won && s.last.free.left === k - 1, 'a free spin costs nothing');
        got += s.last.won;
      }
      assert(!s.wallet.fs);
    }
    if (s.last.bonus === 'pick') {
      picks++;
      assert(s.wallet.pick);
      await assert.rejects(casino({ ...a, game: 'slots', op: 'spin', amount: 5 }), /chest/);
      const before = s.wallet.chips;
      s = await casino({ ...a, game: 'slots', op: 'pick', i: 2 });
      assert(s.last.chests.slice().sort((x: number, y: number) => x - y).join() === CHESTS.join() && s.last.won === 5 * s.last.chests[2] && s.wallet.chips === before + s.last.won && !s.wallet.pick);
      got += s.last.won;
    }
  }
  assert(free && picks, 'both bonuses seen');
  console.log(`slots: ${pct(so.rtp)} with the bonus (${pct(so.base)} on the reels); free spins and prize chests ok`);

  // ---- levels and looks
  assert(levelOf(0) === 1 && levelOf(xpAt(5)) === 5 && levelOf(xpAt(5) - 1) === 4);
  assert(s.wallet.level > 1 && s.wallet.xp >= s.wallet.xpLo && s.wallet.xp < s.wallet.xpHi, 'played rounds earn levels');
  await assert.rejects(casino({ ...b, op: 'look', felt: 'felt-black' }), /level 10/);
  await assert.rejects(casino({ ...b, op: 'look', felt: 'dice-red' }), /Unknown/);
  let bs = await casino({ ...b, game: 'slots', op: 'spin', amount: 5 });
  // the first level-up pays a bonus
  let upSeen: any = null;
  for (let i = 0; i < 60 && !upSeen; i++) { bs = await casino({ ...b, game: 'slots', op: 'spin', amount: 500 }); if (bs.wallet.pick) bs = await casino({ ...b, game: 'slots', op: 'pick', i: 0 }); upSeen = bs.up; }
  assert(upSeen && upSeen.level >= 2 && upSeen.bonus >= 500 && upSeen.unlocks.includes('Midnight blue'), 'level up');
  bs = await casino({ ...b, op: 'look', felt: 'felt-blue' });
  assert(bs.wallet.look.felt === 'felt-blue');

  // ---- daily challenges
  const today = Math.floor((Date.now() - 6 * 3600000) / 86400000), qs = questsFor(today);
  assert(qs.length === 3 && questsFor(today)[0].text === qs[0].text && qs.every((q) => q.reward > 0));
  assert(questProgress({ kind: 'games', goal: 3, text: '', reward: 1 }, { g: { craps: 1, bubble: 2, bj: 1 }, won: 0, wagered: 0, big: 0 }) === 2);
  assert(s.wallet.quests.length === 3);
  await assert.rejects(casino({ ...a, op: 'quest', i: 3 }), /all three/);
  // finish whatever today's challenges are by playing them
  const play: Record<string, () => Promise<unknown>> = {
    slots: async () => { const x = await casino({ ...a, game: 'slots', op: 'spin', amount: 1000 }); if (x.wallet.pick) await casino({ ...a, game: 'slots', op: 'pick', i: 0 }); },
    baccarat: () => casino({ ...a, game: 'baccarat', op: 'deal', bets: { banker: 1000 } }),
    vpoker: async () => { await casino({ ...a, game: 'vpoker', op: 'deal', amount: 1000 }); await casino({ ...a, game: 'vpoker', op: 'draw', hold: [] }); },
    tcp: async () => { await casino({ ...a, game: 'tcp', op: 'deal', ante: 1000 }); await casino({ ...a, game: 'tcp', op: 'play' }); },
  };
  const tableGame = qs.some((q) => q.kind === 'play' && !play[q.game!]);
  if (!tableGame) {
    for (let i = 0; i < 400; i++) {
      s = await casino({ ...a, op: 'state' });
      const open3 = s.wallet.quests.filter((q) => q.prog < q.goal);
      if (!open3.length) break;
      for (const q of qs) if (q.kind === 'play') await play[q.game!]();
      await play.baccarat(); await play.vpoker(); await play.slots();
    }
    s = await casino({ ...a, op: 'state' });
    assert(s.wallet.quests.every((q) => q.prog >= q.goal), 'challenges done: ' + JSON.stringify(s.wallet.quests));
    let chips = s.wallet.bank;
    for (let i = 0; i < 3; i++) { s = await casino({ ...a, op: 'quest', i }); assert(s.wallet.bank >= chips + qs[i].reward); chips = s.wallet.bank; }
    await assert.rejects(casino({ ...a, op: 'quest', i: 0 }), /Already/);
    assert(s.wallet.questAll.ready);
    s = await casino({ ...a, op: 'quest', i: 3 });
    assert(s.wallet.questAll.got && !s.wallet.questAll.ready);
  }
  console.log(`levels, looks and daily challenges ok${tableGame ? " (today's challenges need a table game: claim flow skipped)" : ''}`);

  // ---- the lucky wheel
  const seenSlots = new Set<number>();
  for (let n = 0; n < WHEEL_TOTAL; n++) seenSlots.add(wheelSlot(n));
  assert(seenSlots.size === WHEEL.length);
  s = await casino({ ...a, op: 'daily' });
  assert(s.last.base === WHEEL[s.last.slot] && s.last.bonus === s.last.base + 250);

  // ---- weekly tournament: its own stack, the bankroll is untouched
  const main0 = (await casino({ ...a, op: 'state' })).wallet.bank;
  let wkS = await casino({ ...a, room: WEEKLY_ROOM, game: 'baccarat', op: 'state' });
  assert(wkS.wallet.weekly.on && wkS.wallet.chips === WEEKLY_STACK && wkS.wallet.bank === main0);
  await assert.rejects(casino({ ...a, room: WEEKLY_ROOM, game: 'baccarat', op: 'deal', bets: { banker: WEEKLY_STACK + 1 } }), /Not enough/);
  wkS = await casino({ ...a, room: WEEKLY_ROOM, game: 'baccarat', op: 'deal', bets: { banker: 1000 } });
  assert(wkS.wallet.chips === WEEKLY_STACK + wkS.last.back - 1000 && wkS.wallet.bank === main0 && wkS.wallet.weekly.rounds === 1, 'tournament chips only');
  // a shared table in the tournament room also uses the tournament stack
  const before = wkS.wallet.chips;
  wkS = await casino({ ...a, room: WEEKLY_ROOM, game: 'roulette', op: 'bet', spot: 'n:17', amount: 500 });
  wkS = await casino({ ...a, room: WEEKLY_ROOM, game: 'roulette', op: 'state' });
  assert(wkS.wallet.chips === before - 500 && wkS.wallet.bank === main0, `table stake comes from the tournament stack: ${wkS.wallet.chips} vs ${before}`);
  // a video poker hand dealt in the tournament is paid in tournament chips wherever the draw is sent from
  wkS = await casino({ ...a, room: WEEKLY_ROOM, game: 'vpoker', op: 'deal', amount: 100 });
  const mid = wkS.wallet.chips;
  const dr = await casino({ ...a, game: 'vpoker', op: 'draw', hold: [] });
  assert(dr.wallet.bank === main0 && dr.wallet.weekly.chips === mid + dr.last.won, 'no chips leak between the stacks');
  console.log('lucky wheel and weekly tournament stack ok');

  // ---- duels, bounties and loans
  const chipsOf = async (p: typeof a) => (await casino({ ...p, op: 'state' })).wallet.bank;
  const settle = async (p: typeof a) => { await casino({ ...p, op: 'state' }); return chipsOf(p); };
  let ca = await settle(a), cb = await settle(b);
  await assert.rejects(casino({ ...a, op: 'duel', to: a.pub, amount: 500 }), /you/);
  await assert.rejects(casino({ ...a, op: 'duel', to: b.pub, amount: 5 }), /minimum/);
  await casino({ ...a, op: 'bounty', to: b.pub, amount: 1000 });
  assert((await socPublic()).bounty[b.pub] === 1000);
  await wait(750);
  await casino({ ...a, op: 'duel', to: b.pub, amount: 2000 });
  assert((await chipsOf(a)) === ca - 3000);
  let vb = await casino({ ...b, op: 'state' });
  assert(vb.soc!.duels.length === 1 && !vb.soc!.duels[0].mine && vb.soc!.duels[0].stake === 2000 && vb.soc!.bounty === 1000);
  await wait(750);
  await casino({ ...b, op: 'duelyes', id: vb.soc!.duels[0].id });
  vb = await casino({ ...b, op: 'state' });
  const done = vb.soc!.duels[0].done!;
  assert(done && done.a[0] + done.a[1] !== done.b[0] + done.b[1]);
  const na = await settle(a), nb = await settle(b);
  if (done.won) assert(nb === cb + 2000 && na === ca - 3000, 'Bob wins the pot, his bounty stays');
  else assert(na === ca - 3000 + 4000 + 1000 && nb === cb - 2000, 'Ann wins the pot and collects the bounty on Bob');
  assert(((await socPublic()).bounty[b.pub] || 0) === (done.won ? 1000 : 0));
  assert(na + nb === ca + cb - (done.won ? 1000 : 0), 'no chips made or lost');
  // declining returns the stake
  ca = na; cb = nb;
  await wait(750);
  await casino({ ...a, op: 'duel', to: b.pub, amount: 500 });
  vb = await casino({ ...b, op: 'state' });
  const openDuel = vb.soc!.duels.find((d) => !d.done)!;
  await wait(750);
  await casino({ ...b, op: 'duelno', id: openDuel.id });
  assert((await settle(a)) === ca && (await settle(b)) === cb);
  // loans
  await wait(750);
  await casino({ ...a, op: 'loan', to: b.pub, amount: 3000 });
  assert((await settle(b)) === cb + 3000 && (await settle(a)) === ca - 3000);
  vb = await casino({ ...b, op: 'state' });
  assert(vb.soc!.owe.length === 1 && vb.soc!.owe[0].amount === 3000 && vb.soc!.owe[0].name === 'Ann');
  await wait(750);
  await casino({ ...b, op: 'repay', id: vb.soc!.owe[0].id, amount: 1000 });
  assert((await settle(a)) === ca - 2000 && (await socPublic()).iou[0].amount === 2000);
  const va = await casino({ ...a, op: 'state' });
  await wait(750);
  await casino({ ...a, op: 'forgive', id: va.soc!.owed[0].id });
  assert((await socPublic()).iou.length === 0 && (await settle(b)) === cb + 2000);
  console.log('duels, bounties and loans ok: every chip accounted for');

  // ---- reactions float to everyone in the room, once
  await casino({ ...a, room: 'RXROOM', game: 'craps', op: 'react', e: '🔥' });
  await assert.rejects(casino({ ...a, room: 'RXROOM', game: 'craps', op: 'react', e: '<script>' }), /tray/);
  const rb = await casino({ ...b, room: 'RXROOM', game: 'craps', op: 'state' });
  assert(rb.rx!.length === 1 && rb.rx![0].e === '🔥' && rb.rx![0].name === 'Ann');
  const rb2 = await casino({ ...b, room: 'RXROOM', game: 'craps', op: 'state', rxAfter: rb.rx![0].n });
  assert(!rb2.rx);
  // fire bet through the shared table
  const cs = await casino({ ...b, room: 'RXROOM', game: 'craps', op: 'bet', spot: 'fire', amount: 25 });
  assert((cs.table as any).s.side.fire.a === 25 && (cs.table as any).players.find((p: any) => p.me).total === 25);
  console.log('reactions and table side bets ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
