'use client';
import { useEffect, useMemo, useState } from 'react';
import type { GameStats, PokerStats } from '@/lib/casino/wallet';
import { fmt } from './Bits';
import { CasinoShell, useCasino } from './casino/shell';

type Row = { pub: string; name: string; chips: number; rebuys: number; stats?: Record<string, GameStats>; poker?: PokerStats; bet?: number; won?: number; winp?: number | null; today?: number };
type Col = { key: string; label: string; get: (r: Row) => number; show?: (v: number, r: Row) => string; hint?: string };

const TABS = [['all', 'Overall'], ['bj', 'Blackjack'], ['roulette', 'Roulette'], ['craps', 'Craps'], ['bubble', 'Bubble Craps'], ['slots', 'Slots'], ['vpoker', 'Video Poker'], ['baccarat', 'Baccarat'], ['tcp', '3 Card Poker'], ['poker', 'Poker']] as const;
const ZERO: GameStats = { played: 0, won: 0, lost: 0, push: 0, wagered: 0, returned: 0, bigWin: 0, bigLoss: 0 };
const pct = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—');
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(Math.round(v)))}`;
const ratio = (a: number, b: number) => (b > 0 ? a / b : NaN);

function total(r: Row): GameStats {
  const t = { ...ZERO };
  for (const [k, g] of Object.entries(r.stats || {})) {
    if (k === 'atm' || k === 'tips' || k === 'today') continue;
    t.played += g.played; t.won += g.won; t.lost += g.lost; t.push += g.push; t.wagered += g.wagered; t.returned += g.returned;
    t.bigWin = Math.max(t.bigWin, g.bigWin); t.bigLoss = Math.max(t.bigLoss, g.bigLoss);
  }
  return t;
}
function gameCols(get: (r: Row) => GameStats): Col[] {
  return [
    { key: 'played', label: 'Rounds', get: (r) => get(r).played, hint: 'Decided hands, spins or rolls' },
    { key: 'won', label: 'Won', get: (r) => get(r).won },
    { key: 'lost', label: 'Lost', get: (r) => get(r).lost },
    { key: 'push', label: 'Push', get: (r) => get(r).push },
    { key: 'winp', label: 'Win %', get: (r) => ratio(get(r).won, get(r).played), show: pct, hint: 'Rounds won ÷ rounds played' },
    { key: 'wag', label: 'Wagered', get: (r) => get(r).wagered },
    { key: 'avg', label: 'Avg bet', get: (r) => ratio(get(r).wagered, get(r).played), show: (v) => (Number.isFinite(v) ? fmt(Math.round(v)) : '—') },
    { key: 'net', label: 'Net chips', get: (r) => get(r).returned - get(r).wagered, show: signed, hint: 'Chips won minus chips lost' },
    { key: 'rtp', label: 'Return %', get: (r) => ratio(get(r).returned, get(r).wagered), show: pct, hint: 'Chips paid back ÷ chips wagered (100% = break even)' },
    { key: 'bw', label: 'Biggest win', get: (r) => get(r).bigWin },
    { key: 'bl', label: 'Biggest loss', get: (r) => get(r).bigLoss },
  ];
}
const P = (r: Row): PokerStats => r.poker || { tournaments: 0, wins: 0, podiums: 0, hands: 0, handsWon: 0, showdowns: 0, showdownsWon: 0, bigPot: 0 };
const POKER: Col[] = [
  { key: 'tw', label: 'Tourney wins', get: (r) => P(r).wins },
  { key: 't', label: 'Tourneys', get: (r) => P(r).tournaments },
  { key: 'twp', label: 'Win %', get: (r) => ratio(P(r).wins, P(r).tournaments), show: pct },
  { key: 'pod', label: 'Top 3', get: (r) => P(r).podiums },
  { key: 'h', label: 'Hands', get: (r) => P(r).hands },
  { key: 'hw', label: 'Hands won', get: (r) => P(r).handsWon },
  { key: 'hwp', label: 'Hand win %', get: (r) => ratio(P(r).handsWon, P(r).hands), show: pct },
  { key: 'sd', label: 'Showdowns', get: (r) => P(r).showdowns },
  { key: 'sdp', label: 'Showdown win %', get: (r) => ratio(P(r).showdownsWon, P(r).showdowns), show: pct },
  { key: 'bp', label: 'Biggest pot', get: (r) => P(r).bigPot },
];

export default function Leaderboard() {
  const api = useCasino('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tab, setTab] = useState<string>('all');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'chips', dir: -1 });
  const [full, setFull] = useState(false);
  const [hot, setHot] = useState<Record<string, number>>({});
  const [gift, setGift] = useState<{ pub: string; amt: string } | null>(null);
  const sendGift = async (r: Row) => {
    const amount = Math.floor(Number(gift?.amt));
    if (!(amount > 0)) return;
    const res = await api.call({ op: 'gift', to: r.pub, amount });
    if (res?.last?.to) { api.flash(`🎁 Sent ${fmt(amount)} chips to ${res.last.to}`); setGift(null); load(); }
  };
  const ident = () => {
    try { return (JSON.parse(localStorage.getItem('casino:wallet') || '{}') || {}) as { wid?: string; token?: string }; } catch { return {}; }
  };
  /** Owner only: the player's next `n` rounds at blackjack, roulette or craps are winners (0 cancels). */
  const streak = async (pub: string, n: number) => {
    const res = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...ident(), pub, n }) });
    if (res.ok) setHot((h) => { const o = { ...h }; if (n) o[pub] = n; else delete o[pub]; return o; });
  };
  const load = () => {
    const id = ident();
    return fetch('/api/leaderboard', { cache: 'no-store', headers: id.wid && id.token ? { 'x-wid': id.wid, 'x-token': id.token } : {} })
      .then((r) => r.json()).then((j) => { setFull(!!j.full); setRows(j.rows || []); setHot(j.hot || {}); }).catch(() => setRows([]));
  };
  const myName = api.w?.name;
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [myName]);

  const cols = useMemo<Col[]>(() => {
    if (!full) return [
      { key: 'chips', label: 'Chip stack', get: (r) => r.chips, hint: 'Current bankroll' },
      { key: 'bet', label: 'Money bet', get: (r) => r.bet || 0, hint: 'Total chips wagered across every game' },
      { key: 'mwon', label: 'Money won', get: (r) => r.won || 0, hint: 'Total chips paid back on those bets' },
      { key: 'winp', label: 'Win %', get: (r) => (r.winp == null ? NaN : r.winp), show: pct, hint: 'Share of bets that won' },
      { key: 'today', label: 'Today', get: (r) => r.today || 0, show: signed, hint: 'Chips won or lost today — sort by this for today\'s biggest winner' },
    ];
    if (tab === 'poker') return POKER;
    if (tab === 'all') return [
      { key: 'chips', label: 'Chips', get: (r) => r.chips, hint: 'Current casino bankroll' },
      { key: 'today', label: 'Today', get: (r) => { const t = r.stats?.today as (GameStats & { day?: number }) | undefined; return t && t.day === Math.floor((Date.now() - 6 * 3600000) / 86400000) ? t.returned - t.wagered : 0; }, show: signed, hint: 'Chips won or lost today' },
      { key: 'life', label: 'Lifetime net', get: (r) => r.chips - 10000 * (1 + (r.rebuys || 0)) - (r.stats?.atm?.wagered || 0), show: signed, hint: 'Chips minus the starting 10,000 and everything taken out of the ATM' },
      { key: 'atm', label: '🏧 ATM trips', get: (r) => (r.stats?.atm?.played || 0) + (r.rebuys || 0), hint: 'Walks of shame to the ATM' },
      { key: 'atmout', label: 'ATM withdrawn', get: (r) => (r.stats?.atm?.wagered || 0) + 10000 * (r.rebuys || 0) },
      { key: 'atmfee', label: 'ATM fees paid', get: (r) => r.stats?.atm?.lost || 0, hint: '9.25% of every withdrawal, gone forever' },
      ...gameCols(total).filter((c) => !['push', 'avg'].includes(c.key)),
    ];
    return gameCols((r) => r.stats?.[tab] || ZERO);
  }, [tab, full]);
  useEffect(() => { setSort({ key: tab === 'all' ? 'chips' : tab === 'poker' ? 'tw' : 'net', dir: -1 }); }, [tab, full]);

  const sorted = useMemo(() => {
    const c = cols.find((x) => x.key === sort.key) || cols[0];
    const val = (r: Row) => { const v = c.get(r); return Number.isFinite(v) ? v : -Infinity; };
    return (rows || []).slice().sort((a, b) => (val(a) - val(b)) * sort.dir || b.chips - a.chips);
  }, [rows, cols, sort]);

  return (
    <CasinoShell api={api} title="Leaderboard">
      <div className="lb">
        <div className="lb-head"><h2>🏆 Leaderboard</h2><span className="muted">Updates every 15 seconds · tap a column to sort</span></div>
        {full && <p className="muted lb-owner">Owner view — only you see the full stats. Everyone else sees chip stack, money bet, money won and win %. <b>🔥 Hot streak</b> makes that player win their next 5 rounds at blackjack, roulette or craps (at whichever table they play first); <b>🧊</b> makes them lose their next 5. Only you can see or set it.</p>}
        {full && <div className="seg lb-tabs">{TABS.map(([k, n]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>)}</div>}
        <div className="lb-scroll">
          <table className="lb-table">
            <thead><tr><th>#</th><th className="l">Player</th>{full && <th className="l">Hot streak</th>}
              {cols.map((c) => <th key={c.key} title={c.hint} className={sort.key === c.key ? 'sorted' : ''} onClick={() => setSort({ key: c.key, dir: sort.key === c.key && sort.dir === -1 ? 1 : -1 })}>{c.label}{sort.key === c.key ? (sort.dir === -1 ? ' ▼' : ' ▲') : ''}</th>)}<th className="l">Send chips</th>
            </tr></thead>
            <tbody>
              {sorted.map((r, i) => (
                <tr key={r.pub} className={r.pub === api.w?.pub ? 'you' : ''}>
                  <td>{i < 3 && sort.dir === -1 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td><td className="l">{r.name}{r.pub === api.w?.pub ? ' (you)' : ''}</td>
                  {full && <td className="l">{hot[r.pub] ? <button className={`lb-hot on ${hot[r.pub] < 0 ? 'cold' : ''}`} title="Tap to cancel" onClick={() => streak(r.pub, 0)}>{hot[r.pub] > 0 ? '🔥' : '🧊'} {Math.abs(hot[r.pub])} left ✕</button> : <><button className="lb-hot" onClick={() => streak(r.pub, 5)}>🔥 Win 5</button> <button className="lb-hot" onClick={() => streak(r.pub, -5)}>🧊 Lose 5</button></>}</td>}
                  {cols.map((c) => { const v = c.get(r); return <td key={c.key} className={c.show === signed ? (v > 0 ? 'good' : v < 0 ? 'bad' : '') : ''}>{c.show ? c.show(v, r) : fmt(v)}</td>; })}
                  <td className="l lb-gift">{r.pub === api.w?.pub ? '' : gift?.pub === r.pub ? (
                    <><input autoFocus inputMode="numeric" placeholder="Amount" aria-label={`Chips to send to ${r.name}`} value={gift.amt} onChange={(e) => setGift({ pub: r.pub, amt: e.target.value.replace(/[^0-9]/g, '').slice(0, 12) })} onKeyDown={(e) => { if (e.key === 'Enter') sendGift(r); if (e.key === 'Escape') setGift(null); }} /><button className="lb-hot on" disabled={!Number(gift.amt)} onClick={() => sendGift(r)}>Send</button><button className="lb-hot" onClick={() => setGift(null)}>✕</button></>
                  ) : <button className="lb-hot" onClick={() => setGift({ pub: r.pub, amt: '' })}>🎁 Send</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows && rows.length === 0 && <p className="muted" style={{ textAlign: 'center', padding: 20 }}>No players yet — pick a name and play a hand to get on the board.</p>}
          {!rows && <div className="spinner" style={{ margin: '30px auto' }} />}
        </div>
      </div>
    </CasinoShell>
  );
}
