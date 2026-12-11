'use client';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CasinoState } from '@/lib/casino/wallet';
import { fmt } from '../Bits';
import { Chat, type ChatLine } from '../Chat';
import { BADGES, GAMES, ICONS, REACTION_MAX } from '@/lib/casino/games';
import { isMuted, setMuted, sfx } from '@/lib/sound';

export { GAMES };
const GAME_KEY: Record<string, string> = { blackjack: 'bj', 'high-roller': 'bjhigh', roulette: 'roulette', craps: 'craps', 'bubble-craps': 'bubble', slots: 'slots', 'video-poker': 'vpoker', baccarat: 'baccarat', 'three-card': 'tcp', crash: 'crash', 'horse-racing': 'race' };
const cleanRoom = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'VEGAS';

/** One connection to the casino: the player's bankroll, the shared table they are sitting at, and the room chat. */
export function useCasino(slug: string) {
  const game = GAME_KEY[slug] || '';
  const [st, setSt] = useState<CasinoState | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [banner, setBanner] = useState<{ id: number; name: string; text: string } | null>(null);
  /** A short good-news message (a gift arrived, the daily bonus…). */
  const flash = useCallback((m: string) => { setNote(m); setTimeout(() => setNote((n) => (n === m ? '' : n)), 7000); }, []);
  const [room, setRoomState] = useState('');
  const [wheel, setWheelState] = useState<'us' | 'eu'>('us');
  const ident = useRef<{ wid: string; token: string } | null>(null);
  const ctx = useRef({ room: '', wheel: 'us', chatAfter: 0, seq: 0, applied: 0, holdUntil: 0, epoch: 0, tbl: 0 });
  const cur = useRef<CasinoState | null>(null);
  const buffered = useRef<CasinoState | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const offset = useRef(0);
  /** A game can delay showing a new state (e.g. until the dice stop). Return the delay in ms. */
  const gate = useRef<((next: CasinoState, cur: CasinoState) => number) | null>(null);

  const raw = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/casino', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    return { ok: res.ok, j };
  };
  const show = (s: CasinoState) => { cur.current = s; setSt(s); };
  const apply = useCallback((s: CasinoState, seq: number, epoch: number) => {
    const c = ctx.current;
    if (epoch !== c.epoch) return; // answer for a room we already left
    if (s.tbl) c.tbl = s.tbl; // stay at the blackjack table the house seated us at
    if (s.chat?.length) {
      const fresh = s.chat.filter((m) => m.id > c.chatAfter);
      if (fresh.length) { c.chatAfter = fresh[fresh.length - 1].id; setChat((old) => [...old, ...fresh].slice(-80)); }
      const big = fresh.filter((m) => m.big && m.who !== s.wallet.pub && s.now - m.t < 15000).pop(); // someone else in the room just hit it big
      if (big) { setBanner({ id: big.id, name: big.name, text: big.text }); sfx('bonus'); setTimeout(() => setBanner((b) => (b && b.id === big.id ? null : b)), 6500); }
    }
    if (s.gifts?.length) { flash(s.gifts.map((g) => `🎁 ${g.from} sent you ${fmt(g.amount)} chips`).join(' · ')); sfx('bonus'); }
    if (seq < c.applied) return;
    c.applied = seq;
    offset.current = s.now - Date.now();
    if (Date.now() < c.holdUntil) { buffered.current = s; return; }
    const d = cur.current && gate.current ? gate.current(s, cur.current) : 0;
    if (d > 0) { buffered.current = s; hold(d); return; }
    show(s);
  }, [flash]);
  const hold = (ms: number) => {
    const c = ctx.current;
    c.holdUntil = Date.now() + ms;
    setTimeout(() => { if (Date.now() >= c.holdUntil - 5 && buffered.current) { show(buffered.current); buffered.current = null; } }, ms);
  };

  const send = useCallback(async (body: Record<string, unknown>, quiet = false): Promise<CasinoState | null> => {
    if (!ident.current) return null;
    const c = ctx.current;
    const seq = ++c.seq, epoch = c.epoch;
    try {
      const r = await raw({ game, room: c.room, wheel: c.wheel, tbl: c.tbl, pub: cur.current?.wallet.pub, chatAfter: c.chatAfter, ...body, ...ident.current });
      if (!r.ok) { if (!quiet) setErr(r.j.error || 'Something went wrong'); return null; }
      apply(r.j, seq, epoch);
      return r.j;
    } catch { if (!quiet) setErr('Network problem — try again'); return null; }
  }, [game, apply]);
  /** Player actions run one at a time, in the order they were made. */
  const call = useCallback((body: Record<string, unknown>): Promise<CasinoState | null> => {
    setErr('');
    const p = queue.current.then(async () => { setBusy(true); try { return await send(body); } finally { setBusy(false); } });
    queue.current = p.catch(() => null);
    return p;
  }, [send]);

  // open the bankroll, pick the room, then keep polling
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let inflight = false;
    (async () => {
      try {
        const fromUrl = new URLSearchParams(window.location.search).get('room');
        const r0 = cleanRoom(fromUrl || localStorage.getItem('casino:room') || 'VEGAS');
        const w0 = localStorage.getItem('casino:wheel') === 'eu' ? 'eu' : 'us';
        ctx.current.room = r0; ctx.current.wheel = w0;
        setRoomState(r0); setWheelState(w0);
        localStorage.setItem('casino:room', r0);
        const saved = localStorage.getItem('casino:wallet');
        if (saved) {
          ident.current = JSON.parse(saved);
          const r = await raw({ op: 'open', ...ident.current });
          if (!r.ok) ident.current = null;
        }
        if (!ident.current) {
          const r = await raw({ op: 'open', name: localStorage.getItem('poker:name') || '' });
          if (!r.ok) return setErr(r.j.error || 'Could not open a bankroll');
          ident.current = { wid: r.j.id, token: r.j.token };
          localStorage.setItem('casino:wallet', JSON.stringify(ident.current));
        }
        if (stop) return;
        await send({ op: 'state' });
        timer = setInterval(async () => { if (inflight) return; inflight = true; await send({ op: 'state' }, true); inflight = false; }, 1000);
      } catch { setErr('Network problem — refresh to try again'); }
    })();
    return () => { stop = true; if (timer) clearInterval(timer); };
  }, [send]);

  const reset = () => {
    const c = ctx.current;
    c.epoch++; c.applied = 0; c.holdUntil = 0; buffered.current = null;
  };
  const setRoom = (code: string) => {
    const r = cleanRoom(code);
    const c = ctx.current;
    if (r === c.room) return;
    reset();
    c.room = r; c.chatAfter = 0; c.tbl = 0;
    setChat([]); setRoomState(r);
    localStorage.setItem('casino:room', r);
    window.history.replaceState(null, '', r === 'VEGAS' ? window.location.pathname : `${window.location.pathname}?room=${r}`);
    send({ op: 'state' });
  };
  /** Move to another blackjack table in this room (the house seats you elsewhere if it is full). */
  const setTable = (n: number) => {
    const c = ctx.current;
    if (n === c.tbl) return;
    reset();
    c.tbl = n;
    send({ op: 'state' });
  };
  const setWheel = (w: 'us' | 'eu') => {
    if (w === ctx.current.wheel) return;
    reset();
    ctx.current.wheel = w; setWheelState(w);
    localStorage.setItem('casino:wheel', w);
    send({ op: 'state' });
  };
  const say = async (text: string): Promise<string | null> => {
    if (!ident.current) return 'Not connected';
    try {
      const c = ctx.current;
      const seq = ++c.seq, epoch = c.epoch;
      const r = await raw({ game, room: c.room, wheel: c.wheel, chatAfter: c.chatAfter, op: 'chat', text, ...ident.current });
      if (!r.ok) return r.j.error || 'Could not send';
      apply(r.j, seq, epoch);
      return null;
    } catch { return 'Network problem — try again'; }
  };
  const now = () => Date.now() + offset.current;
  return { w: st?.wallet ?? null, table: st?.table ?? null, chat, room, wheel, setRoom, setWheel, setTable, tbl: st?.tbl ?? 0, note, flash, banner, call, send, say, hold, gate, err, setErr, busy, now, slug };
}
export type CasinoApi = ReturnType<typeof useCasino>;

/** Re-render a few times a second for countdowns; returns the server-corrected time. */
export function useNow(api: CasinoApi, ms = 250) {
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
  return api.now();
}
export const secs = (deadline: number, now: number) => Math.max(0, Math.ceil((deadline - now) / 1000));

export function StorageWarning() {
  const [bad, setBad] = useState<string[] | null>(null);
  useEffect(() => {
    if (['localhost', '127.0.0.1'].includes(window.location.hostname)) return;
    fetch('/api/health').then((r) => r.json()).then((j) => setBad(j.storage !== 'database' ? j.missing || [] : null)).catch(() => {});
  }, []);
  if (!bad) return null;
  return <div className="warn">⚠️ The game database is not connected{bad.length ? ` — missing in Vercel: ${bad.join(', ')}` : ''}. Games and chips will not save reliably until it is.</div>;
}

export function CasinoShell({ api, title, children }: { api: CasinoApi; title: string; children: React.ReactNode }) {
  const { w, call, err } = api;
  const [tab, setTab] = useState<'chat' | 'room'>('chat');
  const [atm, setAtm] = useState(false);
  const [mute, setMute] = useState(false);
  useEffect(() => setMute(isMuted()), []);
  const [sheet, setSheet] = useState<'' | 'side' | 'games'>('');
  const [card, setCard] = useState(false);
  const lastId = api.chat.length ? api.chat[api.chat.length - 1].id : 0;
  const [seen, setSeen] = useState<number | null>(null);
  const chatOpen = sheet === 'side' && tab === 'chat';
  useEffect(() => { if (w && (seen === null || chatOpen)) setSeen(lastId); }, [lastId, chatOpen, !!w]); // eslint-disable-line react-hooks/exhaustive-deps
  const unread = seen === null ? 0 : api.chat.filter((m) => m.id > seen && m.who !== w?.pub).length;
  const chips = useCount(w?.chips ?? 0);
  const q = api.room && api.room !== 'VEGAS' ? `?room=${api.room}` : '';
  const daily = async () => {
    const r = await call({ op: 'daily' });
    if (r?.last?.bonus) { api.flash(`🎁 Daily bonus: +${fmt(r.last.bonus)} chips — day ${r.last.streak} of your streak. Come back tomorrow for more.`); sfx('bonus'); }
  };
  return (
    <div className="page casino">
      <header className="top">
        <Link href="/" className="brand"><i>♠</i><span> The Card Room</span></Link>
        <b className="top-title">{title}</b>
        <nav className="games-nav"><Link href="/leaderboard" className={title === 'Leaderboard' ? 'on' : ''}>🏆 Leaderboard</Link>{GAMES.map((g) => <Link key={g.slug} href={`/casino/${g.slug}${api.room && api.room !== 'VEGAS' ? `?room=${api.room}` : ''}`} className={g.name === title ? 'on' : ''}>{g.name.replace('Lucky Sevens ', '').replace(' Blackjack', '').replace('Three Card Poker', '3 Card').replace('Bubble Craps', 'Bubble')}</Link>)}</nav>
        {w?.daily.ready && <button className="btn daily-btn" onClick={daily} title="Free chips once a day — more for every day in a row, up to 7">🎁 <span>Daily </span>+{short(w.daily.next)}</button>}
        {w && <button className={`btn atm-btn ${w.chips < 100 ? 'broke' : ''}`} onClick={() => setAtm(true)}>🏧<span> ATM</span></button>}
        <button className="btn ghost mute-btn" onClick={() => { setMuted(!mute); setMute(!mute); }} title={mute ? 'Sound is off' : 'Sound is on'} aria-label={mute ? 'Turn sound on' : 'Turn sound off'}>{mute ? '🔇' : '🔊'}</button>
        {w && <NameBadge api={api} />}
        <div className="bank"><span>Bankroll</span><b>{w ? fmt(chips) : '—'}</b></div>
      </header>
      <StorageWarning />
      {atm && w && <Atm api={api} onClose={() => setAtm(false)} />}
      {!w ? <main className="center-page">{err ? <p className="err">{err}</p> : <div className="spinner" />}</main> : (
        <main className="casino-main">
          <section className="game-col">
            {children}
            {err && <p className="err toast" role="alert" onClick={() => api.setErr('')}>{err}</p>}
            {api.note && !err && <p className="toast note" role="status">{api.note}</p>}
            {api.banner && <div key={api.banner.id} className="bigwin-banner" role="status"><b>{api.banner.name}</b> {api.banner.text.replace(/^🎉 /, '')} 🎉</div>}
          </section>
          {sheet && <div className="sheet-back" onClick={() => setSheet('')} />}
          <aside className={`side ${sheet === 'side' ? 'open' : ''}`}>
            <button className="sheet-grab" aria-label="Close" onClick={() => setSheet('')} />
            <div className="seg side-tabs">
              <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>Chat</button>
              <button className={tab === 'room' ? 'on' : ''} onClick={() => setTab('room')}>Room · {api.room === 'VEGAS' ? 'Main floor' : api.room}</button>
            </div>
            <div className={`side-pane ${tab === 'room' ? 'show-room' : 'show-chat'}`}>
              <RoomPanel api={api} />
              <Chat msgs={api.chat} me={w.pub} onSend={api.say} blocked={w.name ? undefined : 'Pick a name to join the chat.'} title={`Chat · ${api.room === 'VEGAS' ? 'Main floor' : `Room ${api.room}`}`} />
            </div>
          </aside>
        </main>
      )}
      {sheet === 'games' && (
        <div className="sheet games-sheet" role="dialog" aria-label="Games">
          <button className="sheet-grab" aria-label="Close" onClick={() => setSheet('')} />
          <h4>Casino floor</h4>
          <div className="gs-grid">
            {GAMES.map((g) => <Link key={g.slug} href={`/casino/${g.slug}${q}`} className={g.name === title ? 'on' : ''} onClick={() => setSheet('')}><i>{g.icon}</i><b>{g.name.replace('Lucky Sevens ', '').replace('High Roller Blackjack', 'High Roller').replace('Three Card Poker', '3 Card Poker')}</b></Link>)}
          </div>
          <div className="gs-row">
            <Link href="/" className="btn ghost">♠ Lobby &amp; poker</Link>
            <button className="btn ghost" onClick={() => { setMuted(!mute); setMute(!mute); }}>{mute ? '🔇 Sound off' : '🔊 Sound on'}</button>
          </div>
        </div>
      )}
      {card && w && createPortal(<PlayerCard api={api} onClose={() => setCard(false)} />, document.body)}
      <nav className="tabbar" aria-label="App">
        <button className={sheet === 'games' ? 'on' : ''} onClick={() => setSheet(sheet === 'games' ? '' : 'games')}><i>🎰</i><span>Games</span></button>
        <Link href="/leaderboard" className={title === 'Leaderboard' && !sheet ? 'on' : ''}><i>🏆</i><span>Ranks</span></Link>
        <button className={chatOpen ? 'on' : ''} onClick={() => { if (chatOpen) setSheet(''); else { setTab('chat'); setSheet('side'); } }}><i>💬{unread > 0 && <em>{unread > 9 ? '9+' : unread}</em>}</i><span>Chat</span></button>
        <button className={sheet === 'side' && tab === 'room' ? 'on' : ''} onClick={() => { if (sheet === 'side' && tab === 'room') setSheet(''); else { setTab('room'); setSheet('side'); } }}><i>👥</i><span>Room</span></button>
        <button onClick={() => { setSheet(''); if (w?.name) setCard(true); }}><i>{w?.icon || '👤'}</i><span>{w?.name || 'Me'}</span></button>
      </nav>
    </div>
  );
}

/** Counts the bankroll up or down to its new value instead of snapping. */
function useCount(v: number) {
  const [n, setN] = useState(v);
  const from = useRef(v);
  useEffect(() => {
    const a = from.current, t0 = performance.now();
    if (a === v) return;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 700), e = 1 - Math.pow(1 - k, 3);
      const x = Math.round(a + (v - a) * e);
      from.current = x; setN(x);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [v]);
  return n;
}

const ATM_AMOUNTS = [1000, 5000, 25000, 100000, 500000, 1000000];
const atmFee = (n: number) => Math.ceil(n * 0.0925);
const SHAME = ['The machine hums suspiciously.', 'A man in a trench coat nods at you.', 'The screen flickers. Was that a skull?', 'Your receipt is printed on a napkin.', 'The ATM whispers: "see you soon."', 'Somewhere, your accountant just felt a chill.', 'The pit boss saw that. Everyone saw that.'];

/** The only way to get more chips: a deeply untrustworthy cash machine that skims 9.25% off every withdrawal. */
function Atm({ api, onClose }: { api: CasinoApi; onClose: () => void }) {
  const w = api.w!;
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<{ amount: number; fee: number; got: number; trips: number; fees: number; line: string } | null>(null);
  const a = (w.stats as Record<string, { played: number; lost: number } | undefined>).atm;
  const take = async (amount: number) => {
    setBusy(true);
    const r = await api.call({ op: 'atm', amount });
    setBusy(false);
    if (r?.last) setReceipt({ ...r.last, line: SHAME[Math.floor(Math.random() * SHAME.length)] });
  };
  return (
    <div className="atm-back" onClick={onClose}>
      <div className="atm" role="dialog" aria-label="ATM" onClick={(e) => e.stopPropagation()}>
        <div className="atm-top"><b>QUIK-CA$H</b><span>totally legit ATM · est. last tuesday</span></div>
        <div className="atm-screen">
          {receipt ? (
            <div className="atm-receipt">
              <p>*** RECEIPT ***</p>
              <p><span>WITHDRAWAL</span><b>{fmt(receipt.amount)}</b></p>
              <p className="bad"><span>&quot;CONVENIENCE&quot; FEE 9.25%</span><b>−{fmt(receipt.fee)}</b></p>
              <p className="good"><span>CHIPS DISPENSED</span><b>{fmt(receipt.got)}</b></p>
              <p><span>WALKS OF SHAME</span><b>{receipt.trips}</b></p>
              <p><span>TOTAL FEES PAID</span><b>{fmt(receipt.fees)}</b></p>
              <p className="atm-line">{receipt.line}</p>
            </div>
          ) : (
            <>
              <p className="atm-hello">WELCOME, VALUED &quot;CUSTOMER&quot;</p>
              <p>BALANCE: {fmt(w.chips)} CHIPS</p>
              <p>SELECT AMOUNT. A SMALL 9.25% FEE APPLIES. NO REFUNDS. NO QUESTIONS.</p>
              <p className="muted">{a?.played ? `PREVIOUS VISITS: ${a.played} · FEES PAID: ${fmt(a.lost)}` : 'FIRST VISIT? IT ALWAYS STARTS WITH ONE.'}</p>
            </>
          )}
        </div>
        <div className="atm-keys">
          {ATM_AMOUNTS.map((n) => <button key={n} disabled={busy} onClick={() => take(n)}><b>{fmt(n)}</b><span>fee {fmt(atmFee(n))} · get {fmt(n - atmFee(n))}</span></button>)}
        </div>
        <p className="atm-fine">Play chips only — no real money, ever. Every withdrawal and fee is shown on the leaderboard for all to see.</p>
        <button className="btn ghost wide" onClick={onClose}>{receipt ? 'Take the chips and walk away' : 'Walk away with dignity'}</button>
      </div>
    </div>
  );
}

function RoomPanel({ api }: { api: CasinoApi }) {
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const players = api.table?.players ?? [];
  const main = api.room === 'VEGAS';
  const link = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}${main ? '' : `?room=${api.room}`}` : '';
  return (
    <div className="panel roompanel">
      <h4>{main ? 'Main floor' : `Private room ${api.room}`}</h4>
      <p className="muted small0">{main ? 'Everyone on the main floor plays at the same tables.' : 'Only people with this room code are at these tables.'}</p>
      {api.table && (
        <ul className="rp-list">
          {players.map((p) => (
            <li key={p.id} className={`${p.me ? 'you' : ''} ${p.away ? 'away' : ''}`}><span>{p.name}{p.me ? ' (you)' : ''}</span><b>{p.total ? fmt(p.total) : '—'}</b></li>
          ))}
        </ul>
      )}
      {api.table && <p className="muted small0">{players.length} at this table · chips in play shown</p>}
      {api.table?.kind === 'bj' && api.tbl > 0 && (
        <div className="rp-tables">
          <span className="muted small0">Blackjack table — a new one opens when the seats fill up</span>
          <div>{Array.from({ length: Math.min(8, api.tbl + 1) }, (_, i) => i + 1).map((n) => <button key={n} className={`btn ghost ${n === api.tbl ? 'on' : ''}`} onClick={() => api.setTable(n)}>{n}</button>)}</div>
        </div>
      )}
      <div className="rp-row">
        <input value={code} maxLength={8} placeholder="Room code" aria-label="Room code" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && code) { api.setRoom(code); setCode(''); } }} />
        <button className="btn ghost" disabled={!code} onClick={() => { api.setRoom(code); setCode(''); }}>Go</button>
      </div>
      <div className="rp-row">
        <button className="btn ghost" onClick={() => api.setRoom(Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join(''))}>New private room</button>
        {!main && <button className="btn ghost" onClick={() => api.setRoom('VEGAS')}>Main floor</button>}
      </div>
      <button className="btn ghost wide" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Link copied' : 'Copy invite link'}</button>
    </div>
  );
}

/** Your name in the menu bar: tap it to set or change the name shown at tables, in chat and on the leaderboard. */
export function NameBadge({ api }: { api: CasinoApi }) {
  const w = api.w!;
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState('');
  const open = edit || !w.name;
  const save = async () => {
    const n = name.trim();
    if (!n) { setEdit(false); return; }
    localStorage.setItem('poker:name', n);
    if (await api.call({ op: 'name', name: n })) { setEdit(false); setName(''); }
  };
  const [card, setCard] = useState(false);
  if (!open) return <><button className="namebadge" onClick={() => setCard(true)} title="Your player card: name, lucky charm and table talk"><span>Player</span><b>{w.icon ? `${w.icon} ` : ''}{w.name} ✎</b></button>{card && createPortal(<PlayerCard api={api} onClose={() => setCard(false)} />, document.body)}</>;
  return (
    <div className={`namebadge editing ${w.name ? '' : 'need'}`}>
      <input autoFocus={edit} value={name} maxLength={16} placeholder="Enter your name" aria-label="Your name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEdit(false); }} />
      <button className="btn gold" disabled={!name.trim()} onClick={save}>Save</button>
    </div>
  );
}

const WIN_IDEAS = ['Winner winner, chicken dinner!', 'Too easy.', 'Drinks are on me!', 'Read it and weep.'];
const LOSS_IDEAS = ['Who shuffled this?!', 'I meant to do that.', 'ATM, here I come…', 'Rigged. Obviously.'];
/** Player card: name, lucky charm, and what you say at the table after a big win or a big loss. */
function PlayerCard({ api, onClose }: { api: CasinoApi; onClose: () => void }) {
  const w = api.w!;
  const [name, setName] = useState(w.name);
  const [icon, setIcon] = useState(w.icon);
  const [win, setWin] = useState(w.rx[0]);
  const [loss, setLoss] = useState(w.rx[1]);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ code: string; minutes: number } | null>(null);
  const getCode = async () => { const r = await api.call({ op: 'linkcode' }); if (r?.last?.code) setLink(r.last); };
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    localStorage.setItem('poker:name', name.trim());
    const ok = await api.call({ op: 'profile', name, icon, win, loss });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <div className="atm-back" onClick={onClose}>
      <div className="pcard" role="dialog" aria-label="Player card" onClick={(e) => e.stopPropagation()}>
        <h3>Player card</h3>
        <div className="pcard-id"><span>Player ID</span><code>{w.pub}</code><button onClick={() => navigator.clipboard?.writeText(w.pub)}>Copy</button></div>
        <label>Name<input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} placeholder="Your name" /></label>
        <div className="pcard-lbl">Lucky charm <span className="muted">shown by your name at the table</span></div>
        <div className="pcard-icons">
          <button className={icon === '' ? 'on' : ''} onClick={() => setIcon('')}>None</button>
          {ICONS.map((i) => <button key={i} className={icon === i ? 'on' : ''} onClick={() => setIcon(i)}>{i}</button>)}
        </div>
        <label>Enter your reaction to big wins<input value={win} maxLength={REACTION_MAX} onChange={(e) => setWin(e.target.value)} placeholder={WIN_IDEAS[0]} /></label>
        <div className="pcard-ideas">{WIN_IDEAS.map((t) => <button key={t} onClick={() => setWin(t)}>{t}</button>)}</div>
        <label>Enter your reaction to big losses<input value={loss} maxLength={REACTION_MAX} onChange={(e) => setLoss(e.target.value)} placeholder={LOSS_IDEAS[0]} /></label>
        <div className="pcard-ideas">{LOSS_IDEAS.map((t) => <button key={t} onClick={() => setLoss(t)}>{t}</button>)}</div>
        <p className="muted small0">Your reactions pop up over your seat at the blackjack tables for everyone to see — on a blackjack, a big double or split, or a heavy loss.</p>
        <div className="pcard-lbl">Badges <span className="muted">your best three sit next to your name at the tables</span></div>
        <div className="pcard-badges">{Object.entries(BADGES).map(([k, b]) => <span key={k} className={w.badges.includes(k) ? 'on' : ''} title={b.how}><i>{b.icon}</i><b>{b.name}</b><em>{b.how}</em></span>)}</div>
        <div className="pcard-dev">
          <b>Play on your phone or another computer</b>
          {link ? (
            <>
              <code>{link.code}</code>
              <span>On the other device open The Card Room, tap <i>“Already play on another device?”</i> on the main menu and enter this code. Good for {link.minutes} minutes, one use.</span>
              <button onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/?device=${link.code}`)}>Copy a link instead</button>
            </>
          ) : (
            <>
              <span>Your name, chips, stats and flair live in this browser. A transfer code carries them to another device, and both then share the same bankroll.</span>
              <button onClick={getCode}>Get a transfer code</button>
            </>
          )}
        </div>
        <div className="pcard-row"><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn gold" disabled={busy || !name.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></div>
      </div>
    </div>
  );
}

/** The sign above every table: game name, limits and who is here. */
export function Sign({ name, sub, className = '' }: { name: string; sub?: string; className?: string }) {
  return <div className={`sign ${className}`}><b>{name}</b>{sub && <span>{sub}</span>}</div>;
}

export const CHIPS = [5, 25, 100, 500, 1000];
export const short = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.0', '')}k` : String(n));
/** A betting chip. `other` draws the smaller marker used for other players' bets. */
export function Tok({ n, other }: { n: number; other?: boolean }) {
  if (!n) return null;
  const c = n >= 25000 ? 25000 : n >= 5000 ? 5000 : n >= 1000 ? 1000 : n >= 500 ? 500 : n >= 100 ? 100 : n >= 25 ? 25 : n >= 5 ? 5 : 1;
  return <span className={`tok c${c} ${other ? 'other' : ''}`}>{short(n)}</span>;
}

/** Other players' chips on a spot: one small chip per player, in that player's colour. */
export function Toks({ list }: { list?: { c: number; n: number }[] }) {
  if (!list?.length) return null;
  return <span className="ptoks">{list.slice(0, 3).map((x, i) => <i key={i} className={`ptok pc${x.c}`}>{short(x.n)}</i>)}{list.length > 3 && <i className="ptok more">+{list.length - 3}</i>}</span>;
}
type StripPlayer = { id: string; name: string; me: boolean; away: boolean; total: number; c: number; ready: boolean; net: number; icon: string; badge: string };
/** Who is at the table: each player's chip colour, what they have riding, and what the last spin or roll did for them. */
export function PlayerStrip({ players, shooter, showNet = true }: { players: StripPlayer[]; shooter?: string; showNet?: boolean }) {
  const here = players.filter((p) => p.me || !p.away || p.total > 0);
  return (
    <div className="pstrip" aria-label="Players at this table">
      {here.map((p) => (
        <span key={p.id} className={`pp ${p.me ? 'me' : ''} ${p.away ? 'away' : ''}`}>
          <i className={`pdot ${p.me ? 'mine' : `pc${p.c}`}`}>{p.id === shooter ? '🎲' : (p.icon || (p.name[0] || '?').toUpperCase())}</i>
          <b>{p.me ? 'You' : p.name}{p.badge ? ` ${p.badge}` : ''}</b>
          <em>{p.total ? short(p.total) : '—'}</em>
          {showNet && p.net !== 0 && <u className={p.net > 0 ? 'good' : 'bad'}>{p.net > 0 ? '+' : '−'}{short(Math.abs(p.net))}</u>}
          {p.ready && <u className="good">✓</u>}
        </span>
      ))}
      {here.length === 1 && <span className="pp hint">Share the room so friends can join this table</span>}
    </div>
  );
}
