// Browser helper: one saved bankroll per browser doubles as the player's leaderboard identity.
export type WalletIdent = { wid: string; token: string };

/** Use a transfer code from another device: this browser becomes that player (name, chips, stats and all). */
export async function claimDevice(code: string): Promise<string | null> {
  try {
    const r = await fetch('/api/casino', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'linkuse', code }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id) return j.error || 'That code did not work';
    localStorage.setItem('casino:wallet', JSON.stringify({ wid: j.id, token: j.token }));
    if (j.wallet?.name) localStorage.setItem('poker:name', j.wallet.name);
    return null;
  } catch { return 'Network problem — try again'; }
}

export async function ensureWallet(name?: string): Promise<WalletIdent | null> {
  const post = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/casino', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok ? r.json() : null;
  };
  try {
    let ident: WalletIdent | null = JSON.parse(localStorage.getItem('casino:wallet') || 'null');
    let w = ident ? await post({ op: 'open', ...ident }) : null;
    if (!w) {
      w = await post({ op: 'open', name });
      if (!w) return null;
      ident = { wid: w.id, token: w.token };
      localStorage.setItem('casino:wallet', JSON.stringify(ident));
    }
    if (name && name.trim() && w.wallet?.name !== name.trim()) await post({ op: 'name', name, ...ident });
    return ident;
  } catch { return null; }
}
