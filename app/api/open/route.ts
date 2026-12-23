import { NextResponse } from 'next/server';
import { openTables } from '@/lib/tournament';

export const dynamic = 'force-dynamic';

/** Open poker rooms still in the lobby, newest first. */
export async function GET() {
  try {
    return NextResponse.json({ tables: await openTables() }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
