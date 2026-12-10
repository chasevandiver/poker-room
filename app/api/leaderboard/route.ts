import { NextResponse } from 'next/server';
import { leaderboardRows } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json({ rows: await leaderboardRows() }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
