'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WalletView } from '@/lib/casino/wallet';
import { fmt } from '../Bits';
import { GAMES } from '@/lib/casino/games';

export { GAMES };

export function useWallet() {
  const [w, setW] = useState<WalletView | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const ident = useRef<{ wid: string; token: string } | null>(null);

  const raw = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/casino', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, j };
  };
  useEffect(() => {
    (async () => {
      try {
        const saved = localStorage.getItem('casino:wallet');
        if (saved) {
          ident.current = JSON.parse(saved);
          const r = await raw({ op: 'open', ...ident.current });
          if (r.ok) return setW(r.j);
        }
        const r = await raw({ op: 'open', name: localStorage.getItem('poker:name') || '' });
        if (!r.ok) return setErr(r.j.error || 'Could not open a bankroll');
        ident.current = { wid: r.j.id, token: r.j.token };
        localStorage.setItem('casino:wallet', JSON.stringify(ident.current));
        setW(r.j);
      } catch { setErr('Network problem — refresh to try again'); }
    })();
  }, []);

  const call = useCallback(async (body: Record<string, unknown>): Promise<WalletView | null> => {
    if (!ident.current) return null;
    setBusy(true); setErr('');
    try {
      const r = await raw({ ...body, ...ident.current });
      if (!r.ok) { setErr(r.j.error || 'Something went wrong'); return null; }
      setW(r.j);
      return r.j;
    } catch { setErr('Network problem — try again'); return null; } finally { setBusy(false); }
  }, []);
  /** Like call, but leaves the on-screen wallet alone so an animation can finish before the result shows. */
  const peek = useCallback(async (body: Record<string, unknown>): Promise<WalletView | null> => {
    if (!ident.current) return null;
    setBusy(true); setErr('');
    try {
      const r = await raw({ ...body, ...ident.current });
      if (!r.ok) { setErr(r.j.error || 'Something went wrong'); return null; }
      return r.j;
    } catch { setErr('Network problem — try again'); return null; } finally { setBusy(false); }
  }, []);
  return { w, setW, call, peek, err, setErr, busy };
}
export type WalletApi = ReturnType<typeof useWallet>;

export function StorageWarning() {
  const [bad, setBad] = useState<string[] | null>(null);
  useEffect(() => {
    if (['localhost', '127.0.0.1'].includes(window.location.hostname)) return;
    fetch('/api/health').then((r) => r.json()).then((j) => setBad(j.storage !== 'database' ? j.missing || [] : null)).catch(() => {});
  }, []);
  if (!bad) return null;
  return <div className="warn">⚠️ The game database is not connected{bad.length ? ` — missing in Vercel: ${bad.join(', ')}` : ''}. Games and chips will not save reliably until it is.</div>;
}

export function CasinoShell({ api, title, children }: { api: WalletApi; title: string; children: React.ReactNode }) {
  const { w, call, err } = api;
  return (
    <div className="page">
      <header className="top">
        <Link href="/" className="brand">♠ The Card Room</Link>
        <nav className="games-nav">{GAMES.map((g) => <Link key={g.slug} href={`/casino/${g.slug}`} className={g.name === title ? 'on' : ''}>{g.name.replace('Lucky Sevens ', '')}</Link>)}<Link href="/leaderboard" className={title === 'Leaderboard' ? 'on' : ''}>🏆 Leaderboard</Link></nav>
        <div className="bank"><span>Bankroll</span><b>{w ? fmt(w.chips) : '—'}</b></div>
      </header>
      <StorageWarning />
      <main className="casino-main">
        {!w ? <div className="center-page">{err ? <p className="err">{err}</p> : <div className="spinner" />}</div> : (
          <>
            {!w.name && <NamePrompt api={api} />}
            {children}
            {err && <p className="err toast">{err}</p>}
            {w.chips < 100 && <p className="rebuy"><button className="btn gold" onClick={() => call({ game: 'wallet', op: 'rebuy' })}>Out of chips? Rebuy {fmt(10000)} (free)</button></p>}
          </>
        )}
      </main>
    </div>
  );
}

function NamePrompt({ api }: { api: WalletApi }) {
  const [name, setName] = useState('');
  const save = () => { if (name.trim()) { localStorage.setItem('poker:name', name.trim()); api.call({ game: 'wallet', op: 'name', name }); } };
  return (
    <div className="nameprompt">
      <span>Pick a name to appear on the leaderboard:</span>
      <input value={name} maxLength={16} placeholder="Your name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      <button className="btn gold" disabled={!name.trim()} onClick={save}>Save</button>
    </div>
  );
}

export const CHIPS = [5, 25, 100, 500, 1000];
export function ChipPicker({ value, onChange, chips = CHIPS }: { value: number; onChange: (n: number) => void; chips?: number[] }) {
  return (
    <div className="picker" role="radiogroup" aria-label="Chip value">
      {chips.map((c) => <button key={c} role="radio" aria-checked={c === value} className={`pchipbtn c${c} ${c === value ? 'on' : ''}`} onClick={() => onChange(c)}>{c >= 1000 ? `${c / 1000}K` : c}</button>)}
    </div>
  );
}
export const short = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.0', '')}k` : String(n));
export function Tok({ n }: { n: number }) {
  if (!n) return null;
  const c = n >= 1000 ? 1000 : n >= 500 ? 500 : n >= 100 ? 100 : n >= 25 ? 25 : 5;
  return <span className={`tok c${c}`}>{short(n)}</span>;
}
