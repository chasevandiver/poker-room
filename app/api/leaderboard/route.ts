import { NextResponse } from 'next/server';
import { leaderboardRows } from '@/lib/store';
import { dayOf, hotLeft, isOwner } from '@/lib/casino/wallet';

export const dynamic = 'force-dynamic';

/** Public board: chip stack, money bet, money won and win percentage. The room owner gets every stat. */
export async function GET(req: Request) {
  try {
    const rows = await leaderboardRows();
    const headers = { 'cache-control': 'no-store' };
    if (await isOwner(req.headers.get('x-wid'), req.headers.get('x-token'))) return NextResponse.json({ full: true, rows, hot: await hotLeft(rows.map((r) => String(r.pub))) }, { headers });
    const brief = rows.map((r) => {
      let bet = 0, won = 0, rounds = 0, wins = 0;
      for (const [k, g] of Object.entries((r.stats || {}) as Record<string, { played: number; won: number; wagered: number; returned: number }>)) {
        if (k === 'atm' || k === 'tips' || k === 'today') continue;
        bet += g.wagered || 0; won += g.returned || 0; rounds += g.played || 0; wins += g.won || 0;
      }
      const t = r.stats?.today;
      return { pub: r.pub, name: r.name, chips: r.chips, bet, won, winp: rounds ? wins / rounds : null, today: t && t.day === dayOf(Date.now()) ? t.returned - t.wagered : 0 };
    });
    return NextResponse.json({ full: false, rows: brief }, { headers });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
