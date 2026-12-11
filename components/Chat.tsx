'use client';
import { useEffect, useRef, useState } from 'react';

export interface ChatLine { id: number; t: number; who: string; name: string; text: string; big?: boolean }

function hue(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
}

/** Room chat. `me` is the viewer's public id; `blocked` explains why the viewer cannot talk (if they cannot). */
export function Chat({ msgs, me, onSend, blocked, title = 'Table talk' }: { msgs: ChatLine[]; me: string | null; onSend: (text: string) => Promise<string | null>; blocked?: string; title?: string }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const last = msgs.length ? msgs[msgs.length - 1].id : 0;
  useEffect(() => { const el = body.current; if (el) el.scrollTop = el.scrollHeight; }, [last]);
  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true); setErr('');
    const e = await onSend(t);
    setSending(false);
    if (e) setErr(e); else setText('');
  };
  return (
    <div className="panel chat">
      <h4>{title}</h4>
      <div className="chat-body" ref={body} aria-live="polite">
        {msgs.length === 0 && <p className="muted chat-empty">No messages yet — say hello.</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`chat-line ${m.who === me ? 'mine' : ''} ${m.big ? 'big' : ''}`}>
            <b style={{ color: `hsl(${hue(m.who)} 70% 68%)` }}>{m.name}</b>
            <span>{m.text}</span>
          </div>
        ))}
      </div>
      {blocked ? <p className="muted chat-blocked">{blocked}</p> : (
        <div className="chat-in">
          <input value={text} maxLength={200} placeholder="Message the room…" aria-label="Chat message" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
          <button className="btn gold" disabled={sending || !text.trim()} onClick={send}>Send</button>
        </div>
      )}
      {err && <p className="err chat-err">{err}</p>}
    </div>
  );
}
