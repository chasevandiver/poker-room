import { NextResponse } from 'next/server';
import { act, addBots, chatSend, join, leave, Oops, start, tick } from '@/lib/tournament';
import { readChat } from '@/lib/chat';

export const dynamic = 'force-dynamic';

function fail(e: unknown) {
  if (e instanceof Oops) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error(e);
  return NextResponse.json({ error: 'Server error' }, { status: 500 });
}

export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const q = new URL(req.url).searchParams;
    const [state, chat] = await Promise.all([tick(code.toUpperCase(), q.get('pid'), q.get('table')), readChat(`t:${code.toUpperCase()}`, q.get('chat'))]);
    return NextResponse.json({ ...state, chat }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const code = (await ctx.params).code.toUpperCase();
    const b = await req.json();
    switch (b.op) {
      case 'join': return NextResponse.json(await join(code, b.playerName, b.wid, b.wtoken));
      case 'bots': await addBots(code, b.pid, b.token, b.mode); break;
      case 'leave': await leave(code, b.pid, b.token); break;
      case 'start': await start(code, b.pid, b.token); break;
      case 'chat': await chatSend(code, b.pid, b.token, b.text); break;
      case 'act': await act(code, b.pid, b.token, b.table, { type: b.type, amount: b.amount }); break;
      default: throw new Oops('Unknown request');
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
