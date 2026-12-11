'use client';
import { useEffect, useMemo, useState } from 'react';
import type { GameStats, PokerStats } from '@/lib/casino/wallet';
import { fmt } from './Bits';
import { CasinoShell, useCasino } from './casino/shell';

type Row = { pub: string; name: string; chips: number; rebuys: number; stats?: Record<string, GameStats>; poker?: PokerStats; bet?: number; won?: number; winp?: number | null; today?: number; level?: number; trophies?: number; wk?: { chips: number; rounds: number } | null };
type Soc = { bounty: Record<string, number>; iou: { from: string; fromName: string; to: string; toName: string; amount: number }[] };
const MODES = { gift: ['🎁 Send chips', 'Send'], duel: ['⚔️ Dice duel', 'Challenge'], bounty: ['🎯 Bounty', 'Post bounty'], loan: ['🤝 Lend', 'Lend'] } as const;
type Mode = keyof typeof MODES;
const MODE_HELP: Record<Mode, string> = { gift: 'A gift — theirs to keep.', duel: 'You both put this up and roll two dice each. High roll takes the pot.', bounty: 'Whoever beats them in a dice duel collects it.', loan: 'They get the chips now; the debt shows on the leaderboard until it is paid back.' };
type Col = { key: string; label: string; get: (r: Row) => number; show?: (v: number, r: Row) => string; hint?: string };

const TABS = [['all', 'Overall'], ['bj', 'Blackjack'], ['roulette', 'Roulette'], ['craps', 'Craps'], ['bubble', 'Bubble Craps'], ['slots', 'Slots'], ['vpoker', 'Video Poker'], ['baccarat', 'Baccarat'], ['tcp', '3 Card Poker'], ['crash', 'Crash'], ['race', 'Horse Racing'], ['poker', 'Poker']] as const;
const ZERO: GameStats = { played: 0, won: 0, lost: 0, push: 0, wagered: 0, returned: 0, bigWin: 0, bigLoss: 0 };
const pct = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—');
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(Math.round(v)))}`;
const ratio = (a: number, b: number) => (b > 0 ? a / b : NaN);

function total(r: Row): GameStats {
  const t = { ...ZERO };
  for (const [k, g] of Object.entries(r.stats || {})) {
    if (k === 'atm' || k === 'tips' || k === 'today' || k === 'meta') continue;
    t.played += g.played; t.won += g.won; t.lost += g.lost; t.push += g.push; t.wagered += g.wagered; t.returned += g.returned;
    t.bigWin = Math.max(t.bigWin, g.bigWin); t.bigLoss = Math.max(t.bigLoss, g.bigLoss);
  }
  return t;
}
const WK: Col = { key: 'wk', label: '🏆 Weekly', get: (r) => (r.wk ? r.wk.chips : NaN), show: (v) => (Number.isFinite(v) ? fmt(v) : '—'), hint: 'This week\'s tournament stack — everyone starts on 10,000, biggest stack on Sunday night wins' };
const LV: Col = { key: 'lvl', label: '⭐ Level', get: (r) => r.level || 1, hint: 'Earned by playing rounds' };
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
  const [mode, setMode] = useState<Mode>('gift');
  const [soc, setSoc] = useState<Soc>({ bounty: {}, iou: [] });
  const [open, setOpen] = useState('');
  const sendGift = async (r: Row) => {
    const amount = Math.floor(Number(gift?.amt));
    if (!(amount > 0)) return;
    const res = await api.call({ op: mode, to: r.pub, amount });
    if (!res) return;
    api.flash(mode === 'gift' ? `🎁 Sent ${fmt(amount)} chips to ${r.name}` : mode === 'duel' ? `⚔️ Challenge sent — ${r.name} has 10 minutes to answer` : mode === 'bounty' ? `🎯 ${fmt(amount)} bounty posted on ${r.name}` : `🤝 Lent ${fmt(amount)} chips to ${r.name}`);
    setGift(null); load();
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
      .then((r) => r.json()).then((j) => { setFull(!!j.full); setRows(j.rows || []); setHot(j.hot || {}); setSoc(j.soc || { bounty: {}, iou: [] }); }).catch(() => setRows([]));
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
      WK, LV,
    ];
    if (tab === 'poker') return POKER;
    if (tab === 'all') return [
      { key: 'chips', label: 'Chips', get: (r) => r.chips, hint: 'Current casino bankroll' },
      WK, LV,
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

  const cur = cols.find((x) => x.key === sort.key) || cols[0];
  const show = (c: Col, r: Row) => { const v = c.get(r); return c.show ? c.show(v, r) : fmt(v); };
  const tone = (c: Col, r: Row) => { const v = c.get(r); return c.show === signed ? (v > 0 ? 'good' : v < 0 ? 'bad' : '') : ''; };
  const hue = (id: string) => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360; return h; };
  const Av = ({ r, big }: { r: Row; big?: boolean }) => <span className={`lb-av ${big ? 'big' : ''}`} style={{ '--h': hue(r.pub) } as React.CSSProperties}>{(r.name.trim()[0] || '?').toUpperCase()}</span>;
  const me = api.w?.pub;
  const myRank = sorted.findIndex((r) => r.pub === me);
  const podium = sort.dir === -1 && sorted.length >= 3 ? [sorted[1], sorted[0], sorted[2]] : null;
  const second = cols.find((c) => c.key === (cur.key === 'chips' ? 'today' : 'chips'));

  return (
    <CasinoShell api={api} title="Leaderboard">
      <div className="lb">
        <div className="lb-head"><h2>🏆 Leaderboard</h2><span className="muted">{myRank >= 0 ? `You are #${myRank + 1} of ${sorted.length} · ` : ''}live, updates every 15 seconds</span></div>
        {full && <details className="lb-owner"><summary>Owner view — only you see the full stats and the streak buttons</summary><p className="muted">Everyone else sees chip stack, money bet, money won, win % and today. <b>🔥 Win 5</b> makes that player win their next 5 rounds at blackjack, roulette or craps (at whichever table they play first); <b>🧊 Lose 5</b> makes them lose their next 5. Tap a player to find the buttons.</p></details>}
        {full && <div className="lb-pills lb-tabs">{TABS.map(([k, n]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>)}</div>}
        {api.soc && (api.soc.owe.length > 0 || api.soc.owed.length > 0 || api.soc.bounty > 0) && (
          <div className="lb-debts">
            {api.soc.bounty > 0 && <p>🎯 There is a <b>{fmt(api.soc.bounty)}</b> chip bounty on your head — anyone who beats you in a dice duel collects it.</p>}
            {api.soc.owe.map((x) => <p key={x.id}>🤝 You owe <b>{x.name}</b> {fmt(x.amount)} chips <button className="btn gold" disabled={!api.w || api.w.chips < 1} onClick={() => api.call({ op: 'repay', id: x.id, amount: Math.min(x.amount, api.w!.chips) }).then(load)}>Pay back{api.w && api.w.chips < x.amount ? ` ${fmt(api.w.chips)}` : ''}</button></p>)}
            {api.soc.owed.map((x) => <p key={x.id}>🤝 <b>{x.name}</b> owes you {fmt(x.amount)} chips <button className="btn ghost" onClick={() => api.call({ op: 'forgive', id: x.id }).then(load)}>Forgive it</button></p>)}
          </div>
        )}
        <div className="lb-pills lb-sorts" aria-label="Rank by">
          <span>Rank by</span>
          {cols.map((c) => <button key={c.key} title={c.hint} className={cur.key === c.key ? 'on' : ''} onClick={() => setSort({ key: c.key, dir: cur.key === c.key && sort.dir === -1 ? 1 : -1 })}>{c.label}{cur.key === c.key ? (sort.dir === -1 ? ' ↓' : ' ↑') : ''}</button>)}
        </div>
        {podium && (
          <div className="lb-podium">
            {podium.map((r, i) => { const place = [2, 1, 3][i]; return (
              <button key={r.pub} className={`lb-pod p${place} ${r.pub === me ? 'you' : ''}`} onClick={() => setOpen(open === r.pub ? '' : r.pub)}>
                <span className="lb-medal">{['🥇', '🥈', '🥉'][place - 1]}</span>
                <Av r={r} big />
                <b>{r.name}</b>
                <em className={tone(cur, r)}>{show(cur, r)}</em>
                <i>{place}</i>
              </button>
            ); })}
          </div>
        )}
        <div className="lb-list">
          {sorted.map((r, i) => (
            <div key={r.pub} className={`lb-row ${r.pub === me ? 'you' : ''} ${open === r.pub ? 'open' : ''}`}>
              <button className="lb-main" aria-expanded={open === r.pub} onClick={() => { setOpen(open === r.pub ? '' : r.pub); setGift(null); }}>
                <span className="lb-rank">{i + 1}</span>
                <Av r={r} />
                <span className="lb-name"><b>{r.name}<u className="lvu">Lv {r.level || 1}</u>{r.trophies ? <u className="hotu">🥇{r.trophies > 1 ? `×${r.trophies}` : ''}</u> : null}{soc.bounty[r.pub] ? <u className="bountyu">🎯 {fmt(soc.bounty[r.pub])}</u> : null}{r.pub === me ? <u>you</u> : null}{hot[r.pub] ? <u className={hot[r.pub] > 0 ? 'hotu' : 'coldu'}>{hot[r.pub] > 0 ? '🔥' : '🧊'} {Math.abs(hot[r.pub])}</u> : null}</b>{second && <small>{second.label} <span className={tone(second, r)}>{show(second, r)}</span></small>}</span>
                <span className="lb-val"><b className={tone(cur, r)}>{show(cur, r)}</b><small>{cur.label}</small></span>
                <span className="lb-chev" aria-hidden>›</span>
              </button>
              {open === r.pub && (
                <div className="lb-more">
                  <div className="lb-stats">{cols.map((c) => <span key={c.key} title={c.hint}><small>{c.label}</small><b className={tone(c, r)}>{show(c, r)}</b></span>)}</div>
                  {full && <div className="lb-act"><span>Streak</span>{hot[r.pub] ? <button className={`lb-hot on ${hot[r.pub] < 0 ? 'cold' : ''}`} title="Tap to cancel" onClick={() => streak(r.pub, 0)}>{hot[r.pub] > 0 ? '🔥' : '🧊'} {Math.abs(hot[r.pub])} left ✕</button> : <><button className="lb-hot" onClick={() => streak(r.pub, 5)}>🔥 Win 5</button><button className="lb-hot" onClick={() => streak(r.pub, -5)}>🧊 Lose 5</button></>}</div>}
                  {soc.iou.filter((x) => x.to === r.pub || x.from === r.pub).length > 0 && <div className="lb-iou">{soc.iou.filter((x) => x.to === r.pub).map((x, k) => <span key={`o${k}`} className="bad">Owes {x.fromName} {fmt(x.amount)}</span>)}{soc.iou.filter((x) => x.from === r.pub).map((x, k) => <span key={`l${k}`} className="good">{x.toName} owes them {fmt(x.amount)}</span>)}</div>}
                  {r.pub !== me && api.w && (
                    <div className="lb-act lb-gift">
                      <div className="lb-modes">{(Object.keys(MODES) as Mode[]).map((m) => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{MODES[m][0]}</button>)}</div>
                      <span className="lb-help">{MODE_HELP[mode]}{mode === 'bounty' && soc.bounty[r.pub] ? ` Current bounty: ${fmt(soc.bounty[r.pub])}.` : ''}</span>
                      {[1000, 10000, 100000, 1000000].map((n) => <button key={n} className={`lb-hot ${gift?.pub === r.pub && Number(gift.amt) === n ? 'on' : ''}`} disabled={n > api.w!.chips} onClick={() => setGift({ pub: r.pub, amt: String(n) })}>{n >= 1000000 ? '1M' : `${n / 1000}k`}</button>)}
                      <input inputMode="numeric" placeholder="Other amount" aria-label={`Chips to send to ${r.name}`} value={gift?.pub === r.pub ? gift.amt : ''} onChange={(e) => setGift({ pub: r.pub, amt: e.target.value.replace(/[^0-9]/g, '').slice(0, 12) })} onKeyDown={(e) => { if (e.key === 'Enter') sendGift(r); }} />
                      <button className="btn gold" disabled={gift?.pub !== r.pub || !Number(gift.amt)} onClick={() => sendGift(r)}>{MODES[mode][1]}{gift?.pub === r.pub && Number(gift.amt) ? ` ${fmt(Number(gift.amt))}` : ''}</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          {rows && rows.length === 0 && <p className="muted" style={{ textAlign: 'center', padding: 20 }}>No players yet — pick a name and play a hand to get on the board.</p>}
          {!rows && <div className="spinner" style={{ margin: '30px auto' }} />}
        </div>
      </div>
    </CasinoShell>
  );
}
