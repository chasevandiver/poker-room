'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card } from '@/components/Card';
import { GAMES, StorageWarning } from '@/components/casino/shell';
import { claimDevice, ensureWallet } from '@/lib/client-wallet';
import type { OpenTable } from '@/lib/types';

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(15);
  const [code, setCode] = useState('');
  const [open, setOpen] = useState(false);
  const [openTables, setOpenTables] = useState<OpenTable[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [nameErr, setNameErr] = useState('');
  useEffect(() => { const n = localStorage.getItem('poker:name') || ''; setName(n); setSaved(n); setDraft(n); setLoaded(true); }, []);

  // open tables anyone can join, refreshed while the page is visible
  useEffect(() => {
    let dead = false;
    const load = async () => {
      if (document.hidden) return;
      try { const j = await (await fetch('/api/open', { cache: 'no-store' })).json(); if (!dead && Array.isArray(j.tables)) setOpenTables(j.tables); } catch { /* keep the last list */ }
    };
    load();
    const iv = setInterval(load, 8000);
    return () => { dead = true; clearInterval(iv); };
  }, []);

  const [devOpen, setDevOpen] = useState(false);
  const [devCode, setDevCode] = useState('');
  const [devBusy, setDevBusy] = useState(false);
  const [devMsg, setDevMsg] = useState('');
  const claim = async (code: string) => {
    if (devBusy || code.length !== 6) return;
    setDevBusy(true); setDevMsg('');
    const e = await claimDevice(code);
    setDevBusy(false);
    if (e) { setDevMsg(e); return; }
    const n = localStorage.getItem('poker:name') || '';
    setName(n); setSaved(n); setDraft(n); setEditing(false); setDevOpen(false); setDevCode('');
    setDevMsg(n ? `Welcome back, ${n} — this device now has your chips and stats.` : 'Done — this device now has your chips and stats.');
    window.history.replaceState(null, '', window.location.pathname);
  };
  useEffect(() => {
    const c = (new URLSearchParams(window.location.search).get('device') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (c.length === 6) { setDevOpen(true); setDevCode(c); claim(c); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveName = async () => {
    const n = draft.trim();
    if (!n || saving) return;
    setSaving(true); setNameErr('');
    const ok = await ensureWallet(n);
    setSaving(false);
    if (!ok) { setNameErr('Could not save your name — try again'); return; }
    localStorage.setItem('poker:name', n);
    setSaved(n); setName(n); setEditing(false);
  };

  const create = async () => {
    setBusy(true); setErr('');
    try {
      const wl = await ensureWallet(name);
      const res = await fetch('/api/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: title, playerName: name, minutes, open, wid: wl?.wid, wtoken: wl?.token }) });
      const j = await res.json();
      if (!res.ok) { setErr(j.error || 'Could not create the tournament'); return; }
      localStorage.setItem(`poker:${j.code}`, JSON.stringify({ pid: j.pid, token: j.token }));
      localStorage.setItem('poker:name', name);
      router.push(`/t/${j.code}`);
    } catch { setErr('Network problem — try again'); } finally { setBusy(false); }
  };

  return (
    <main className="home">
      <div className="hero">
        <div className="fan" aria-hidden>
          {[48, 49, 50, 51].map((c, i) => <Card key={c} c={c} w="92px" style={{ transform: `rotate(${(i - 1.5) * 13}deg) translateY(${Math.abs(i - 1.5) * 9}px)` }} />)}
        </div>
        <h1>The Card Room</h1>
        <p className="tag-line">Poker tournaments with your friends and a full casino floor — blackjack, roulette, craps and slots with real casino rules and odds. Play money only — just for fun.</p>
      </div>
      <StorageWarning />
      {loaded && (saved && !editing ? (
        <section className="who set">
          <div className="who-txt"><span>Playing as</span><b>{saved}</b><small>This name is on the leaderboard for every game.</small></div>
          <button className="btn ghost" onClick={() => { setDraft(saved); setEditing(true); }}>✎ Change name</button>
        </section>
      ) : (
        <section className={`who ${saved ? '' : 'need'}`}>
          <div className="who-txt"><span>{saved ? 'Change your name' : 'Step 1'}</span><b>{saved ? 'What should we call you?' : 'Enter your player name'}</b><small>It tracks your chips, wins and losses on the leaderboard across every game.</small></div>
          <div className="who-form">
            <input autoFocus={editing} value={draft} maxLength={16} placeholder="Your name" aria-label="Your player name" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape' && saved) setEditing(false); }} />
            <button className="btn gold big" disabled={!draft.trim() || saving} onClick={saveName}>{saving ? 'Saving…' : 'Save name'}</button>
            {saved && <button className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
        </section>
      ))}
      {nameErr && <p className="err who-err">{nameErr}</p>}
      {loaded && (
        <div className="dev">
          {devOpen ? (
            <div className="dev-form">
              <span>Enter the transfer code from your other device (tap your name there to get one):</span>
              <input value={devCode} maxLength={6} placeholder="ABC123" aria-label="Transfer code" autoCapitalize="characters" autoComplete="off" onChange={(e) => setDevCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} onKeyDown={(e) => e.key === 'Enter' && claim(devCode)} />
              <button className="btn gold" disabled={devBusy || devCode.length !== 6} onClick={() => claim(devCode)}>{devBusy ? 'Checking…' : 'Use code'}</button>
              <button className="btn ghost" onClick={() => { setDevOpen(false); setDevMsg(''); }}>Cancel</button>
              {saved && <small>This replaces “{saved}” on this device with the player from the other one.</small>}
            </div>
          ) : <button className="dev-link" onClick={() => { setDevOpen(true); setDevMsg(''); }}>Already play on another device? Bring your name and chips here →</button>}
          {devMsg && <p className={devMsg.startsWith('Welcome') || devMsg.startsWith('Done') ? 'dev-ok' : 'err'}>{devMsg}</p>}
        </div>
      )}
      <h2 className="sec">Casino floor</h2>
      <div className="floor">
        {GAMES.map((g) => (
          <Link key={g.slug} href={`/casino/${g.slug}`} className="tile">
            <span className="tile-ico">{g.icon}</span><b>{g.name}</b><span className="muted">{g.blurb}</span>
          </Link>
        ))}
        <Link href="/leaderboard" className="tile gold-tile"><span className="tile-ico">🏆</span><b>Leaderboard</b><span className="muted">Chip counts, win rates and biggest wins for every player and game</span></Link>
      </div>
      <h2 className="sec">Poker tournaments</h2>
      <div className="home-grid">
        <section className="card-panel">
          <h2>Host a tournament</h2>
          <label>Your name<input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chase" /></label>
          <label>Tournament name<input value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder="Friday Night Poker" /></label>
          <label>Time per table
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              <option value={15}>15 minutes (standard)</option>
              <option value={20}>20 minutes</option>
              <option value={10}>10 minutes</option>
              <option value={5}>5 minutes (turbo)</option>
              <option value={3}>3 minutes (quick demo)</option>
            </select>
          </label>
          <div className="lbl">Who can join
            <div className="seg vis" role="radiogroup" aria-label="Who can join">
              <button type="button" role="radio" aria-checked={!open} className={open ? '' : 'on'} onClick={() => setOpen(false)}>🔒 Invite only</button>
              <button type="button" role="radio" aria-checked={open} className={open ? 'on' : ''} onClick={() => setOpen(true)}>🌐 Open table</button>
            </div>
            <small className="muted">{open ? 'Listed on this page so anyone can take a seat. You still get a link to share.' : 'Only people you send the link or room code to can join.'}</small>
          </div>
          <button className="btn gold big" disabled={busy || !name.trim()} onClick={create}>Open the poker room</button>
          {err && <p className="err">{err}</p>}
        </section>
        <section className="card-panel">
          <h2>Join with a code</h2>
          <label>Room code<input value={code} maxLength={5} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCDE" className="code-in" onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && router.push(`/t/${code}`)} /></label>
          <button className="btn ghost big" disabled={code.length !== 5} onClick={() => router.push(`/t/${code}`)}>Find my seat</button>
          <h3 className="open-h">Open tables</h3>
          {openTables.length ? (
            <ul className="open-list">
              {openTables.map((o) => (
                <li key={o.code}>
                  <div><b>{o.name}</b><span className="muted">Host {o.host} · {o.players} seated · {o.minutes} min tables</span></div>
                  <Link className="btn gold" href={`/t/${o.code}`}>Join</Link>
                </li>
              ))}
            </ul>
          ) : <p className="muted open-none">No open tables right now. Host one and pick “Open table”.</p>}
          <ul className="facts col">
            <li>Up to <b>48 players</b> across <b>6 tables</b></li>
            <li><b>5,000</b> chips, blinds from <b>25/50</b></li>
            <li>Fair shuffles, real odds shown live</li>
            <li>Fill empty seats with bots</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
