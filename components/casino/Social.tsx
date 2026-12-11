'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dealer, DEALERS, fmt } from '../Bits';
import { ANTICS, DRINKS, FLAIR } from '@/lib/casino/games';
import { short, type CasinoApi } from './shell';

type Person = { id: string; name: string; icon: string; me: boolean };
type Fx = { id: number; kind: string; from: string; seat: number; at: number };

/** The bar and shop: drinks and tips, antics the whole table sees, and flair you keep. */
export function Bar({ api, people, high, dealer, onClose }: { api: CasinoApi; people: Person[]; high: boolean; dealer: string; onClose: () => void }) {
  const othersN = people.filter((s) => !s.me).length;
  const [tab, setTab] = useState<'bar' | 'scene' | 'flex'>('bar');
  const [to, setTo] = useState<string>(othersN ? 'all' : people.find((s) => s.me)?.id ?? '');
  const n = to === 'all' ? othersN : 1;
  const w = api.w!;
  const chips = w.chips;
  const send = async (body: Record<string, unknown>) => { if (await api.call(body)) onClose(); };
  return (
    <div className="atm-back" onClick={onClose}>
      <div className={`bar ${high ? 'high' : ''}`} role="dialog" aria-label="Bar and shop" onClick={(e) => e.stopPropagation()}>
        <h3>🍸 Bar &amp; Shop <span className="bar-chips">{fmt(chips)} chips</span></h3>
        <div className="seg bar-tabs">
          <button className={tab === 'bar' ? 'on' : ''} onClick={() => setTab('bar')}>Drinks &amp; tips</button>
          <button className={tab === 'scene' ? 'on' : ''} onClick={() => setTab('scene')}>Cause a scene</button>
          <button className={tab === 'flex' ? 'on' : ''} onClick={() => setTab('flex')}>Flex</button>
        </div>
        {tab === 'bar' && <>
          <div className="pcard-lbl">Who is it for?</div>
          <div className="bar-who">
            {othersN > 0 && <button className={to === 'all' ? 'on' : ''} onClick={() => setTo('all')}>Round for the table ({othersN})</button>}
            {people.map((s) => <button key={s.id} className={to === s.id ? 'on' : ''} onClick={() => setTo(s.id)}>{s.icon} {s.me ? 'Me' : s.name}</button>)}
          </div>
          <div className="bar-menu">
            {Object.entries(DRINKS).map(([k, d]) => (
              <button key={k} disabled={!to || d.price * n > chips} onClick={() => send({ op: 'drink', to, item: k })}><i>{d.icon}</i><b>{d.name}</b><span>{fmt(d.price * n)}</span></button>
            ))}
          </div>
          <div className="pcard-lbl">Tip {dealer}</div>
          <div className="bar-who">{(high ? [500, 2500, 10000] : [25, 100, 500]).map((a) => <button key={a} disabled={a > chips} onClick={() => send({ op: 'tip', amount: a })}>💰 {fmt(a)}</button>)}</div>
        </>}
        {tab === 'scene' && <>
          <div className="pcard-lbl">Everyone at the table sees it — and the room hears about it in chat.</div>
          <div className="bar-menu">
            {Object.entries(ANTICS).map(([k, a]) => (
              <button key={k} disabled={a.price > chips} onClick={() => send({ op: 'fx', item: k })}><i>{a.icon}</i><b>{a.name}</b><span>{fmt(a.price)}</span></button>
            ))}
          </div>
        </>}
        {tab === 'flex' && <>
          <div className="pcard-lbl">Yours for good. Shown at your seat at every blackjack table.</div>
          <div className="bar-menu">
            {Object.entries(FLAIR).map(([k, f]) => {
              const owned = w.own.includes(k), on = w.wear[f.slot] === k;
              return (
                <button key={k} className={on ? 'on' : ''} disabled={!owned && f.price > chips}
                  onClick={() => api.call(owned ? { op: 'wear', slot: f.slot, item: on ? '' : k } : { op: 'buy', item: k })}>
                  <i>{f.icon}</i><b>{f.name}</b><span>{on ? 'On show — tap to put away' : owned ? 'Owned — tap to show' : fmt(f.price)}</span>
                </button>
              );
            })}
          </div>
        </>}
        <p className="muted small0">Play chips only — nothing here costs real money.</p>
        <button className="btn ghost wide" onClick={onClose}>Back to the table</button>
      </div>
    </div>
  );
}

/** Antics bought by anyone at the table, each played exactly once. */
export function useTableFx(api: CasinoApi, fx: Fx[]) {
  const [live, setLive] = useState<Fx[]>([]);
  const played = useRef<Set<number> | null>(null);
  const sig = fx.map((f) => f.id).join();
  useEffect(() => {
    const t = api.now();
    if (!played.current) played.current = new Set(fx.filter((f) => t - f.at > 3000).map((f) => f.id));
    for (const f of fx) {
      if (played.current.has(f.id)) continue;
      played.current.add(f.id);
      setLive((l) => [...l, f]);
      setTimeout(() => setLive((l) => l.filter((x) => x.id !== f.id)), f.kind === 'rain' ? 6500 : 4800);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  return live;
}

export function Rain({ from }: { from: string }) {
  return (
    <div className="bj-rain" aria-hidden>
      {Array.from({ length: 44 }, (_, i) => <i key={i} style={{ left: `${(i * 37 + 11) % 100}%`, animationDelay: `${((i * 0.173) % 2.6).toFixed(2)}s`, animationDuration: `${(2.2 + (i % 5) * 0.35).toFixed(2)}s`, fontSize: `calc(var(--u) * ${2.2 + (i % 4) * 0.6})` }}>{i % 7 === 0 ? '💰' : '💵'}</i>)}
      <b>{from} makes it rain!</b>
    </div>
  );
}

/** Roulette and craps: the dealer, the Bar & Shop button, everyone's nameplates and drinks, and the antics. */
export function SocialLayer({ api, shift }: { api: CasinoApi; shift: number }) {
  const t = api.table;
  const [bar, setBar] = useState(false);
  const live = useTableFx(api, t?.fx ?? []);
  if (!t) return null;
  const dealer = DEALERS.floor[Math.abs(Math.floor(shift)) % DEALERS.floor.length];
  const here = t.players.filter((p) => p.me || !p.away);
  const line = live.map((f) => ({ f, a: ANTICS[f.kind] })).filter((x) => x.a?.dealer).pop();
  return (
    <>
      <div className="soc">
        {live.filter((f) => f.kind === 'rain').map((f) => <Rain key={f.id} from={f.from} />)}
        <div className="soc-top">
          <div className={`soc-dealer ${live.some((f) => f.kind !== 'rain') || t.tip ? '' : 'idle'}`}>
            <Dealer key={dealer.id} look={dealer} />
            {live.filter((f) => f.kind !== 'rain' && ANTICS[f.kind]).map((f) => (
              <span key={f.id}>
                <span className={`bj-throw ${f.kind}`}>{ANTICS[f.kind].icon}</span>
                {f.kind !== 'rose' && <span className={`bj-splat ${f.kind}`} />}
              </span>
            ))}
            {line ? <div key={line.f.id} className="bj-bubble dealer late">{line.a.dealer!.replace('{name}', line.f.from)}</div>
              : t.tip ? <div key={t.tip.at} className="bj-bubble dealer">Thank you, {t.tip.name}! <i>+{fmt(t.tip.amount)}</i></div> : null}
          </div>
          <div className="bj-dealername"><span>Your dealer</span><b>{dealer.name}</b></div>
          <button className="bj-barbtn" onClick={() => setBar(true)} title="Drinks, tips, antics and flair">🍸 <span>Bar &amp; Shop</span></button>
        </div>
        <div className="soc-rail">
          {here.slice(0, 8).map((p) => (
            <span key={p.id} className="soc-seat">
              {p.chair && <span className={`bj-chair ${p.chair}`} aria-hidden>{p.chair === 'chair-throne' ? <i>👑</i> : null}</span>}
              <span className={`bj-plate ${p.me ? 'me' : ''} ${p.plate}`}><b>{!p.me && <i className={`pdot pc${p.c}`} />}{p.plate === 'plate-diamond' ? '💎 ' : ''}{p.icon ? `${p.icon} ` : ''}{p.name}{p.me ? ' (you)' : ''}{p.badge ? ` ${p.badge}` : ''}{p.total > 0 && <em> {short(p.total)}</em>}{p.net !== 0 && <u className={p.net > 0 ? 'good' : 'bad'}> {p.net > 0 ? '+' : '−'}{short(Math.abs(p.net))}</u>}</b></span>
              {p.drink && DRINKS[p.drink.item] && <span className="soc-drink" title={`${DRINKS[p.drink.item].name} — from ${p.drink.from}`}>{DRINKS[p.drink.item].icon}</span>}
            </span>
          ))}
        </div>
      </div>
      {bar && createPortal(<Bar api={api} people={here.map((p) => ({ id: p.id, name: p.name, icon: p.icon, me: p.me }))} high={false} dealer={dealer.name} onClose={() => setBar(false)} />, document.body)}
    </>
  );
}
