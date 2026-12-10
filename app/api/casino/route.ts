import { NextResponse } from 'next/server';
import { casino } from '@/lib/casino/wallet';
import { Oops } from '@/lib/tournament';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    return NextResponse.json(await casino(await req.json()), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof Oops) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
