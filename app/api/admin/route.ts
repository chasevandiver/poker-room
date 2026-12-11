import { NextResponse } from 'next/server';
import { grantHot } from '@/lib/casino/wallet';
import { Oops } from '@/lib/tournament';

export const dynamic = 'force-dynamic';

/** Room owner only: give a player a hot streak at the table games (or take it away with n = 0). */
export async function POST(req: Request) {
  try {
    const b = await req.json();
    return NextResponse.json(await grantHot(b.wid, b.token, b.pub, b.n), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof Oops) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
