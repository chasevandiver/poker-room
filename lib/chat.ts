// Room chat: one small document per room holding the most recent messages.
import { getMany, put, type Rec } from './store';
import { Oops } from './oops';

export interface ChatMsg { id: number; t: number; who: string; name: string; text: string; big?: boolean }
interface ChatDoc { n: number; msgs: ChatMsg[]; seen?: number }
const BEAT = 45000; // while anyone is in the room, the chat is marked as "in use" about this often
const IDLE = 3 * 60000; // nobody has been in the room for this long: the history is thrown away
const idle = (doc: ChatDoc, now: number) => doc.seen !== undefined && now - doc.seen > IDLE;

/** Called whenever someone in the room checks the chat. Keeps the room marked as occupied and wipes the history once everyone has left. */
export async function chatBeat(k: string, rec: Rec | undefined): Promise<Rec | undefined> {
  if (!rec) return rec;
  const doc = rec.value as ChatDoc, now = Date.now();
  if (doc.seen !== undefined && now - doc.seen < BEAT) return rec;
  const next: ChatDoc = { n: doc.n, msgs: idle(doc, now) ? [] : doc.msgs, seen: now };
  await put(k, rec.version, next).catch(() => false);
  return { ...rec, value: next };
}
const KEEP = 60;
export const CHAT_MAX = 200;

export const chatKey = (scope: string) => `chat:${scope}`;
export function chatAfter(rec: Rec | undefined, after: unknown): ChatMsg[] {
  const a = Number(after) || 0;
  return rec ? (rec.value as ChatDoc).msgs.filter((m) => m.id > a) : [];
}
export async function readChat(scope: string, after: unknown): Promise<ChatMsg[]> {
  const k = chatKey(scope);
  return chatAfter(await chatBeat(k, (await getMany([k])).get(k)), after);
}

export async function say(scope: string, who: string, name: string, text: unknown, big = false) {
  const clean = String(text ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
  if (!clean) throw new Oops('Type a message first');
  const k = chatKey(scope);
  for (let i = 0; i < 5; i++) {
    const rec = (await getMany([k])).get(k);
    const doc: ChatDoc = rec ? (rec.value as ChatDoc) : { n: 0, msgs: [] };
    const now = Date.now();
    if (idle(doc, now)) doc.msgs = [];
    doc.seen = now;
    const mine = doc.msgs.filter((m) => m.who === who);
    if (mine.length && now - mine[mine.length - 1].t < 700) throw new Oops('Slow down a little');
    if (mine.filter((m) => now - m.t < 10000).length >= 6) throw new Oops('Slow down a little');
    doc.msgs.push({ id: ++doc.n, t: now, who, name: name || 'Guest', text: clean, ...(big ? { big: true } : {}) });
    if (doc.msgs.length > KEEP) doc.msgs.splice(0, doc.msgs.length - KEEP);
    if (await put(k, rec ? rec.version : 0, doc)) return;
  }
  throw new Oops('Busy, try again', 409);
}
