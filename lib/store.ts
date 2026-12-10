// Tiny versioned key-value store with compare-and-swap.
// Production: two locked-down Postgres functions on Supabase. Local dev: in-memory.
export interface Rec<T = unknown> {
  version: number;
  value: T;
}

// The project URL is a public identifier (not a secret), so it has a default; the key and secret must come from the environment.
const URL = process.env.POKER_SUPABASE_URL || 'https://xzgestuworrffqtcyrhf.supabase.co';
const KEY = process.env.POKER_SUPABASE_KEY;
const SECRET = process.env.POKER_STORE_SECRET;
const remote = !!(URL && KEY && SECRET);

const g = globalThis as unknown as { __pokerMem?: Map<string, Rec> };
const mem = (g.__pokerMem ??= new Map<string, Rec>());

async function rpc(fn: string, body: Record<string, unknown>) {
  const res = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: KEY!, authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ p_secret: SECRET, ...body }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`store ${fn} failed: ${res.status}`);
  return res.json();
}

export async function getMany(keys: string[]): Promise<Map<string, Rec>> {
  const out = new Map<string, Rec>();
  if (!keys.length) return out;
  if (!remote) {
    for (const k of keys) {
      const r = mem.get(k);
      if (r) out.set(k, { version: r.version, value: structuredClone(r.value) });
    }
    return out;
  }
  const rows = (await rpc('poker_get', { p_keys: keys })) as { key: string; version: number; value: unknown }[];
  for (const r of rows) out.set(r.key, { version: r.version, value: r.value });
  return out;
}

/** Write `value` only if the stored version still equals `version` (0 = create). */
export async function put(key: string, version: number, value: unknown): Promise<boolean> {
  if (!remote) {
    const cur = mem.get(key);
    if (version === 0 ? !!cur : !cur || cur.version !== version) return false;
    mem.set(key, { version: version + 1, value: structuredClone(value) });
    return true;
  }
  return (await rpc('poker_put', { p_key: key, p_version: version, p_value: value })) === true;
}

/** 'database' when Supabase is configured; 'memory' is only safe for local development. */
export function storeMode(): 'database' | 'memory' {
  return remote ? 'database' : 'memory';
}

/** Names of required settings that are missing (never their values). */
export function missingConfig(): string[] {
  return ['POKER_SUPABASE_KEY', 'POKER_STORE_SECRET'].filter((k) => !process.env[k]);
}

/** Public leaderboard fields of every named bankroll, richest first. */
export async function leaderboardRows(): Promise<any[]> {
  if (remote) return (await rpc('poker_leaderboard', {})) as any[];
  const rows: any[] = [];
  for (const [k, r] of mem) {
    const v = r.value as any;
    if (k.startsWith('w:') && v.name) rows.push({ pub: v.pub, name: v.name, chips: v.chips, rebuys: v.rebuys, stats: v.stats, poker: v.poker });
  }
  return rows.sort((a, b) => b.chips - a.chips).slice(0, 300);
}
