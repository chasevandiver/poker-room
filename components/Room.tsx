'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomState, TableSummary } from '@/lib/types';
import { clock, fmt } from './Bits';
import { ensureWallet } from '@/lib/client-wallet';
import { HandLog, PokerTable, Standings, TableHud } from './PokerTable';
import { Chat, type ChatLine } from './Chat';
import { useWinFx } from './Fx';

type Ident = { pid: string; token: string };

export default function Room({ code }: { code: string }) {
  const [ident, setIdent] = useState<Ident | null>(null);
  const [ready, setReady] = useState(false);
  const [st, setSt] = useState<RoomState | null>(null);
  const [err, setErr] = useState('');
  const [fatal, setFatal] = useState('');
  const [now, setNow] = useState(0);
  const [view, setView] = useState<'auto' | 'room'>('auto');
  const [watch, setWatch] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [sideTab, setSideTab] = useState<'chat' | 'log'>('chat');
  const chatAfter = useRef(0);
  const fx = useWinFx();
  const offset = useRef(0);
  const inflight = useRef(false);
  const identRef = useRef<Ident | null>(null);
  const watchRef = useRef<string | null>(null);
  const lastMine = useRef<string | null>(null);
  identRef.current = ident;
  watchRef.current = watch;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`poker:${code}`);
      if (raw) setIdent(JSON.parse(raw));
      setName(localStorage.getItem('poker:name') || '');
    } catch {}
    setReady(true);
  }, [code]);

  const poll = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const q = new URLSearchParams();
      if (identRef.current) q.set('pid', identRef.current.pid);
      if (watchRef.current) q.set('table', watchRef.current);
      q.set('chat', String(chatAfter.current));
      const res = await fetch(`/api/t/${code}?${q}`, { cache: 'no-store' });
      if (res.status === 404) { setFatal('That tournament code was not found. It may have expired.'); return; }
      if (!res.ok) return;
      const s: RoomState = await res.json();
      offset.current = s.now - Date.now();
      const fresh = (s.chat || []).filter((m) => m.id > chatAfter.current);
      if (fresh.length) { chatAfter.current = fresh[fresh.length - 1].id; setChat((old) => [...old, ...fresh].slice(-80)); }
      // when the server seats us at a new table (next round), follow it
      if (s.me.tableId !== lastMine.current) {
        lastMine.current = s.me.tableId;
        if (s.me.tableId) { setWatch(null); setView('auto'); }
      }
      setSt(s);
    } catch {} finally { inflight.current = false; }
  }, [code]);

  useEffect(() => {
    if (!ready) return;
    poll();
    const a = setInterval(poll, 1000);
    const b = setInterval(() => setNow(Date.now() + offset.current), 200);
    return () => { clearInterval(a); clearInterval(b); };
  }, [ready, poll]);

  const post = async (body: Record<string, unknown>) => {
    setErr('');
    setBusy(true);
    try {
      const res = await fetch(`/api/t/${code}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, pid: ident?.pid, token: ident?.token }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(j.error || 'Something went wrong'); return null; }
      inflight.current = false;
      await poll();
      return j;
    } catch { setErr('Network problem — try again'); return null; } finally { setBusy(false); }
  };

  const doJoin = async () => {
    const wl = await ensureWallet(name);
    const j = await post({ op: 'join', playerName: name, wid: wl?.wid, wtoken: wl?.token });
    if (j?.pid) {
      const id = { pid: j.pid, token: j.token };
      localStorage.setItem(`poker:${code}`, JSON.stringify(id));
      localStorage.setItem('poker:name', name);
      setIdent(id);
    }
  };

  const sendChat = async (text: string): Promise<string | null> => {
    try {
      const res = await fetch(`/api/t/${code}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'chat', text, pid: ident?.pid, token: ident?.token }) });
      if (!res.ok) return (await res.json().catch(() => ({}))).error || 'Could not send';
      inflight.current = false;
      poll();
      return null;
    } catch { return 'Network problem — try again'; }
  };

  if (fatal) return <main className="center-page"><div className="card-panel"><h2>Hmm.</h2><p>{fatal}</p><Link className="btn gold" href="/">Back to the lobby</Link></div></main>;
  if (!st) return <main className="center-page"><div className="spinner" /></main>;

  const t = st.t;
  const amIn = !!st.me.pid;
  const isHost = st.me.pid === t.hostId;
  const share = typeof window !== 'undefined' ? `${window.location.origin}/t/${code}` : '';
  const chatBox = <Chat msgs={chat} me={st.me.pid} onSend={sendChat} blocked={amIn ? undefined : 'Take a seat in the tournament to chat.'} title="Tournament chat" />;

  const header = (
    <header className="top">
      <Link href="/" className="brand">♠ The Card Room</Link>
      <div className="top-mid"><b>{t.name}</b><span>{t.status === 'lobby' ? 'Lobby' : t.status === 'done' ? 'Finished' : `Round ${t.round}`} · code {t.code}</span></div>
      <div className="top-right">
        {t.status === 'running' && <button className="btn ghost" onClick={() => setView(view === 'room' ? 'auto' : 'room')}>{view === 'room' ? 'Back to table' : 'Poker room'}</button>}
      </div>
    </header>
  );

  // ---------------- lobby ----------------
  if (t.status === 'lobby') {
    const tablesN = Math.max(1, Math.ceil(t.players.length / 8));
    return (
      <div className="page">{header}
        <main className="lobby">
          <section className="card-panel">
            <h2>{t.name}</h2>
            <p className="muted">{t.open ? '🌐 Open table: listed on the home page so anyone can take a seat. You can share this link too.' : '🔒 Invite only: share this link and everyone who opens it can take a seat.'}</p>
            <div className="share"><code>{share}</code><button className="btn ghost" onClick={() => navigator.clipboard?.writeText(share)}>Copy</button></div>
            <ul className="facts">
              <li><b>{fmt(5000)}</b> starting chips</li>
              <li><b>{t.minutes} min</b> per table</li>
              <li>Blinds <b>25/50</b>, up every <b>{clock((t.minutes * 60000) / 5)}</b></li>
              <li><b>Top 3</b> stacks at each table advance</li>
            </ul>
            {!amIn ? (
              <div className="join-row">
                <input value={name} maxLength={16} placeholder="Your name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doJoin()} />
                <button className="btn gold" disabled={busy || !name.trim()} onClick={doJoin}>Take a seat</button>
              </div>
            ) : isHost ? (
              <div className="host">
                <div className="host-row">
                  <button className="btn ghost" disabled={busy} onClick={() => post({ op: 'bots', mode: 'one' })}>+ 1 bot</button>
                  <button className="btn ghost" disabled={busy} onClick={() => post({ op: 'bots', mode: 'fill' })}>Fill table with bots</button>
                  <button className="btn ghost" disabled={busy} onClick={() => post({ op: 'bots', mode: 'table' })}>+ Table of 8 bots</button>
                  <button className="btn ghost" disabled={busy} onClick={() => post({ op: 'bots', mode: 'clear' })}>Remove bots</button>
                </div>
                <button className="btn gold big" disabled={busy || t.players.length < 2} onClick={() => post({ op: 'start' })}>
                  Start tournament · {t.players.length} players · {tablesN} table{tablesN > 1 ? 's' : ''}
                </button>
              </div>
            ) : <p className="muted">You&apos;re in. Waiting for the host to start…</p>}
            {err && <p className="err">{err}</p>}
          </section>
          <section className="card-panel">
            <h3>Players ({t.players.length}/48)</h3>
            <div className="plist">
              {t.players.map((p) => (
                <span key={p.id} className={`pchip ${p.id === st.me.pid ? 'you' : ''}`}>{p.bot ? '🤖 ' : ''}{p.name}{p.id === t.hostId ? ' ★' : ''}</span>
              ))}
            </div>
          </section>
          {chatBox}
        </main>
      </div>
    );
  }

  // ---------------- finished ----------------
  if (t.status === 'done' && view !== 'room') {
    const pod = t.podium || [];
    return (
      <div className="page">{header}
        <main className="lobby">
          <section className="card-panel podium">
            <h2>🏆 {pod[0]?.name} wins {t.name}!</h2>
            <div className="steps">
              {[1, 0, 2].map((k) => pod[k] && (
                <div key={k} className={`step s${k}`}><div className="medal">{['🥇', '🥈', '🥉'][k]}</div><b>{pod[k].name}</b><span>{fmt(pod[k].chips)} chips</span></div>
              ))}
            </div>
            <ol className="rank wide">{pod.slice(3).map((r) => <li key={r.pid}><span>{r.place}. {r.name}</span><span>{fmt(r.chips)}</span></li>)}</ol>
            <Link className="btn gold" href="/">Run another tournament</Link>
          </section>
          <History st={st} />
          {chatBox}
        </main>
      </div>
    );
  }

  // ---------------- poker room overview ----------------
  const tv = st.table;
  if (view === 'room' || !tv) {
    return (
      <div className="page">{header}
        <main className="roomview">
          <h2>Poker room · Round {t.round}{st.tables.length === 1 && st.tables[0].final ? ' · Final table' : ''}</h2>
          <div className="tgrid">
            {st.tables.map((tb) => (
              <MiniTable key={tb.id} tb={tb} now={now} mine={tb.id === st.me.tableId} me={st.me.pid}
                onOpen={() => { setWatch(tb.id === st.me.tableId ? null : tb.id); watchRef.current = tb.id === st.me.tableId ? null : tb.id; setView('auto'); poll(); }} />
            ))}
          </div>
          <History st={st} />
        </main>
      </div>
    );
  }

  // ---------------- at a table ----------------
  return (
    <div className="page poker-page">{header}
      <main className="play">
        <div className="play-main">
          <TableHud v={tv} now={now} />
          <PokerTable v={tv} now={now} busy={busy} onWin={fx.fire} onAct={(type, amount) => post({ op: 'act', table: tv.id, type, amount })} />
          {err && <p className="err toast" onClick={() => setErr('')}>{err}</p>}
        </div>
        <aside className="side">
          <Standings v={tv} />
          <div className="seg side-tabs">
            <button className={sideTab === 'chat' ? 'on' : ''} onClick={() => setSideTab('chat')}>Chat</button>
            <button className={sideTab === 'log' ? 'on' : ''} onClick={() => setSideTab('log')}>Hand history</button>
          </div>
          {sideTab === 'chat' ? chatBox : <HandLog v={tv} />}
        </aside>
      </main>
      {fx.node}
    </div>
  );
}

function MiniTable({ tb, now, mine, me, onOpen }: { tb: TableSummary; now: number; mine: boolean; me: string | null; onOpen: () => void }) {
  const rows = tb.seats.slice().sort((a, b) => Number(a.out) - Number(b.out) || b.chips - a.chips);
  return (
    <div className={`mini ${mine ? 'mine' : ''}`}>
      <div className="mini-head">
        <b>{tb.final ? 'Final table' : `Table ${tb.idx}`}</b>
        <span className={tb.status === 'active' && tb.endAt - now < 60000 ? 'hot' : ''}>
          {tb.status === 'done' ? 'Complete' : tb.status === 'pending' ? `Starts in ${Math.max(0, Math.ceil((tb.startAt - now) / 1000))}s` : `⏱ ${clock(tb.endAt - now)}`}
        </span>
      </div>
      <div className="mini-felt">
        <span>{tb.status === 'active' ? `Hand #${tb.handNo} · pot ${fmt(tb.pot)}` : tb.status === 'done' ? 'Finished' : 'Seating…'}</span>
      </div>
      <ol className="stand">
        {rows.map((s, k) => (
          <li key={s.pid} className={`${k < 3 && !s.out ? 'adv' : ''} ${s.out ? 'gone' : ''} ${s.pid === me ? 'you' : ''} ${k === 2 ? 'cutline' : ''}`}>
            <span className="pl">{k + 1}</span><span className="nm">{s.bot ? '🤖 ' : ''}{s.name}</span><span className="ch">{s.out ? 'out' : fmt(s.chips)}</span>
          </li>
        ))}
      </ol>
      <button className={`btn ${mine ? 'gold' : 'ghost'}`} onClick={onOpen}>{mine ? 'Go to my seat' : 'Watch table'}</button>
    </div>
  );
}

function History({ st }: { st: RoomState }) {
  if (!st.t.history.length) return null;
  return (
    <section className="card-panel">
      <h3>Results so far</h3>
      <div className="hist">
        {st.t.history.map((h) => (
          <div key={h.round}>
            <h4>{h.final ? 'Final table' : `Round ${h.round}`}</h4>
            {h.tables.map((tb) => (
              <p key={tb.id}><span className="muted">{h.final ? '' : `Table ${tb.idx}: `}</span>
                {tb.ranking.slice(0, 3).map((r) => `${r.name} (${fmt(r.chips)})`).join(' · ')}</p>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
