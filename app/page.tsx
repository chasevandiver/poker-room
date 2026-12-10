'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card } from '@/components/Card';
import { GAMES, StorageWarning } from '@/components/casino/shell';
import { ensureWallet } from '@/lib/client-wallet';

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(15);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setName(localStorage.getItem('poker:name') || ''); }, []);

  const create = async () => {
    setBusy(true); setErr('');
    try {
      const wl = await ensureWallet(name);
      const res = await fetch('/api/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: title, playerName: name, minutes, wid: wl?.wid, wtoken: wl?.token }) });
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
          <button className="btn gold big" disabled={busy || !name.trim()} onClick={create}>Open the poker room</button>
          {err && <p className="err">{err}</p>}
        </section>
        <section className="card-panel">
          <h2>Join with a code</h2>
          <label>Room code<input value={code} maxLength={5} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCDE" className="code-in" onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && router.push(`/t/${code}`)} /></label>
          <button className="btn ghost big" disabled={code.length !== 5} onClick={() => router.push(`/t/${code}`)}>Find my seat</button>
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
