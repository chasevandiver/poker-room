import { NextResponse } from 'next/server';
import { leaderboardRows } from '@/lib/store';
import { dayOf, hotLeft, isOwner } from '@/lib/casino/wallet';
import { socPublic } from '@/lib/casino/social';
import { levelOf, weekOfDay } from '@/lib/casino/meta';

export const dynamic = 'force-dynamic';

/** Public board: chip stack, money bet, money won and win percentage. The room owner gets every stat. */
export async function GET(req: Request) {
  try {
    const [raw, soc] = await Promise.all([leaderboardRows(), socPublic()]);
    const wk = weekOfDay(dayOf(Date.now()));
    // level and this week's tournament stack ride along with every row
    const extra = (r: any) => { const m = r.stats?.meta; return { level: levelOf(m?.xp || 0), trophies: m?.trophies || 0, wk: m && m.wk === wk && (m.wkRounds || 0) > 0 ? { chips: m.wkChips || 0, rounds: m.wkRounds || 0 } : null }; };
    const rows = raw.map((r) => ({ ...r, ...extra(r) }));
    const headers = { 'cache-control': 'no-store' };
    if (await isOwner(req.headers.get('x-wid'), req.headers.get('x-token'))) return NextResponse.json({ full: true, soc, rows, hot: await hotLeft(rows.map((r) => String(r.pub))) }, { headers });
    const brief = rows.map((r) => {
      let bet = 0, won = 0, rounds = 0, wins = 0;
      for (const [k, g] of Object.entries((r.stats || {}) as Record<string, { played: number; won: number; wagered: number; returned: number }>)) {
        if (k === 'atm' || k === 'tips' || k === 'today' || k === 'meta') continue;
        bet += g.wagered || 0; won += g.returned || 0; rounds += g.played || 0; wins += g.won || 0;
      }
      const t = r.stats?.today;
      return { pub: r.pub, name: r.name, chips: r.chips, level: r.level, trophies: r.trophies, wk: r.wk, bet, won, winp: rounds ? wins / rounds : null, today: t && t.day === dayOf(Date.now()) ? t.returned - t.wagered : 0 };
    });
    return NextResponse.json({ full: false, soc, rows: brief }, { headers });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
