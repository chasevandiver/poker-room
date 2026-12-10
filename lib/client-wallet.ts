// Browser helper: one saved bankroll per browser doubles as the player's leaderboard identity.
export type WalletIdent = { wid: string; token: string };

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
    if (name && name.trim() && w.name !== name.trim()) await post({ game: 'wallet', op: 'name', name, ...ident });
    return ident;
  } catch { return null; }
}
