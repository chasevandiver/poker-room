import { NextResponse } from 'next/server';
import { createTourney, Oops } from '@/lib/tournament';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const b = await req.json();
    return NextResponse.json(await createTourney(b.name, b.playerName, b.minutes, b.wid, b.wtoken, b.open === true));
  } catch (e) {
    if (e instanceof Oops) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
