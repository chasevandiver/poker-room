import { randomBytes, randomInt } from 'crypto';
import { BOT_NAMES } from './bots';
import { applyAction, newTable, START_STACK, step, tableSummary, tableView } from './engine';
import { getMany, put } from './store';
import { Oops } from './oops';
import { ownsWallet, recordPoker } from './casino/wallet';
import { say } from './chat';
export { Oops };
import type { Action, OpenTable, RoomState, Table, Tourney } from './types';

export const MAX_PLAYERS = 48;
export const SEATS = 8;
const ROUND_BREAK_MS = 15000;
const FIRST_DEAL_MS = 6000;

const tKey = (code: string) => `t:${code.toUpperCase()}`;
const tbKey = (code: string, id: string) => `tb:${code.toUpperCase()}:${id}`;
const id = () => randomBytes(9).toString('base64url');
const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);


function seeded(seed: string) {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** Deterministic seating so that two servers racing to build a round build the same tables. */
function buildTables(t: Tourney, round: number, entrants: { pid: string; name: string; bot: boolean; chips: number }[], startAt: number): Table[] {
  const r = seeded(`${t.code}:${round}:${t.createdAt}`);
  const list = entrants.slice().sort((a, b) => (a.pid < b.pid ? -1 : 1));
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  const n = Math.ceil(list.length / SEATS);
  const groups: typeof list[] = Array.from({ length: n }, () => []);
  list.forEach((p, i) => groups[i % n].push(p));
  return groups.map((players, i) => newTable({
    id: `r${round}t${i + 1}`, code: t.code, round, idx: i + 1, final: n === 1, startAt, minutes: t.minutes, players,
  }));
}

// ---- open tables: a small index of room codes that the home page lists for anyone to join ----
const OPEN_KEY = 'open:index';
const OPEN_MAX = 40;
const OPEN_TTL_MS = 3 * 60 * 60 * 1000;
type OpenIndex = { code: string; at: number }[];

async function listOpen(code: string) {
  for (let i = 0; i < 6; i++) {
    const rec = (await getMany([OPEN_KEY])).get(OPEN_KEY);
    const now = Date.now();
    const list = ((rec?.value as OpenIndex) || []).filter((x) => x.code !== code && now - x.at < OPEN_TTL_MS);
    list.unshift({ code, at: now });
    if (await put(OPEN_KEY, rec?.version ?? 0, list.slice(0, OPEN_MAX))) return;
  }
}

/** Open rooms that are still waiting in the lobby, newest first. Rooms that started or went stale drop off the index. */
export async function openTables(): Promise<OpenTable[]> {
  const rec = (await getMany([OPEN_KEY])).get(OPEN_KEY);
  const index = (rec?.value as OpenIndex) || [];
  if (!index.length) return [];
  const now = Date.now();
  const recs = await getMany(index.map((x) => tKey(x.code)));
  const out: OpenTable[] = [];
  const keep: OpenIndex = [];
  for (const x of index) {
    const t = recs.get(tKey(x.code))?.value as Tourney | undefined;
    if (!t || !t.open || t.status !== 'lobby' || now - x.at >= OPEN_TTL_MS) continue;
    keep.push(x);
    if (t.players.length >= MAX_PLAYERS) continue;
    out.push({ code: t.code, name: t.name, host: t.players.find((p) => p.id === t.hostId)?.name || 'Host', players: t.players.length, minutes: t.minutes });
  }
  if (keep.length !== index.length && rec) await put(OPEN_KEY, rec.version, keep).catch(() => false); // best-effort tidy
  return out;
}

export async function createTourney(name: unknown, hostName: unknown, minutes: unknown, wid?: unknown, wtoken?: unknown, open?: unknown) {
  const linked = (await ownsWallet(wid, wtoken)) ? String(wid) : undefined;
  const host = clean(hostName, 16);
  if (!host) throw new Oops('Enter your name');
  const mins = [3, 5, 10, 15, 20].includes(Number(minutes)) ? Number(minutes) : 15;
  for (let tries = 0; tries < 6; tries++) {
    const code = Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join('');
    const p = { id: id(), name: host, bot: false, token: id(), wid: linked };
    const t: Tourney = {
      code, name: clean(name, 40) || `${host}'s Tournament`, hostId: p.id, status: 'lobby', minutes: mins,
      players: [p], round: 0, tables: [], history: [], podium: null, createdAt: Date.now(), open: open === true,
    };
    if (await put(tKey(code), 0, t)) {
      if (t.open) await listOpen(code).catch((e) => console.error('open index', e));
      return { code, pid: p.id, token: p.token };
    }
  }
  throw new Oops('Could not create a room, try again', 500);
}

async function loadT(code: string) {
  const rec = (await getMany([tKey(code)])).get(tKey(code));
  if (!rec) throw new Oops('Tournament not found', 404);
  return { t: rec.value as Tourney, version: rec.version };
}

/** Read–modify–write the tournament doc with retries. */
async function mutate<R>(code: string, fn: (t: Tourney) => R): Promise<R> {
  for (let i = 0; i < 6; i++) {
    const { t, version } = await loadT(code);
    const out = fn(t);
    if (await put(tKey(code), version, t)) return out;
  }
  throw new Oops('Busy, try again', 409);
}

const auth = (t: Tourney, pid: unknown, token: unknown) => {
  const p = t.players.find((x) => x.id === pid && x.token === token && !x.bot);
  if (!p) throw new Oops('Not signed in to this tournament', 401);
  return p;
};

export async function join(code: string, playerName: unknown, wid?: unknown, wtoken?: unknown) {
  const linked = (await ownsWallet(wid, wtoken)) ? String(wid) : undefined;
  const name = clean(playerName, 16);
  if (!name) throw new Oops('Enter your name');
  return mutate(code, (t) => {
    if (t.status !== 'lobby') throw new Oops('This tournament has already started');
    if (t.players.length >= MAX_PLAYERS) throw new Oops('Tournament is full');
    let final = name, n = 2;
    while (t.players.some((p) => p.name.toLowerCase() === final.toLowerCase())) final = `${name.slice(0, 13)} ${n++}`;
    const p = { id: id(), name: final, bot: false, token: id(), wid: linked };
    t.players.push(p);
    return { pid: p.id, token: p.token };
  });
}

export async function addBots(code: string, pid: unknown, token: unknown, mode: unknown) {
  return mutate(code, (t) => {
    if (auth(t, pid, token).id !== t.hostId) throw new Oops('Only the host can do that', 403);
    if (t.status !== 'lobby') throw new Oops('Already started');
    if (mode === 'clear') { t.players = t.players.filter((p) => !p.bot); return; }
    const n = t.players.length;
    let add = mode === 'table' ? SEATS : mode === 'fill' ? (n % SEATS === 0 ? 0 : SEATS - (n % SEATS)) : 1;
    add = Math.min(add, MAX_PLAYERS - n);
    const free = BOT_NAMES.filter((b) => !t.players.some((p) => p.name === b));
    for (let i = 0; i < add && free.length; i++) {
      const name = free.splice(randomInt(free.length), 1)[0];
      t.players.push({ id: id(), name, bot: true, token: '' });
    }
  });
}

export async function leave(code: string, pid: unknown, token: unknown) {
  return mutate(code, (t) => {
    const p = auth(t, pid, token);
    if (t.status !== 'lobby' || p.id === t.hostId) return;
    t.players = t.players.filter((x) => x.id !== p.id);
  });
}

export async function start(code: string, pid: unknown, token: unknown) {
  const { t, version } = await loadT(code);
  if (auth(t, pid, token).id !== t.hostId) throw new Oops('Only the host can start', 403);
  if (t.status !== 'lobby') return;
  if (t.players.length < 2) throw new Oops('You need at least 2 players — add some bots or share the link');
  const tables = buildTables(t, 1, t.players.map((p) => ({ pid: p.id, name: p.name, bot: p.bot, chips: START_STACK })), Date.now() + FIRST_DEAL_MS);
  await Promise.all(tables.map((tb) => put(tbKey(code, tb.id), 0, tb)));
  t.status = 'running';
  t.round = 1;
  t.tables = tables.map((tb) => tb.id);
  if (!(await put(tKey(code), version, t))) throw new Oops('Busy, try again', 409);
}

async function loadTables(t: Tourney) {
  const keys = t.tables.map((x) => tbKey(t.code, x));
  const recs = await getMany(keys);
  return keys.map((k) => recs.get(k)).filter(Boolean) as { version: number; value: Table }[];
}

/** Everyone who polls drives the game forward: timers, bots, dealing and round changes all happen here. */
export async function tick(code: string, viewer: string | null, watch: string | null): Promise<RoomState> {
  let { t, version } = await loadT(code);
  let now = Date.now();
  let tables: Table[] = [];
  if (t.status !== 'lobby') {
    let recs = await loadTables(t);
    let stale = false;
    await Promise.all(recs.map(async (rec) => {
      const tb = rec.value;
      let changed = step(tb, now);
      const mine = viewer ? tb.seats.find((s) => s.pid === viewer) : null;
      if (mine && mine.away && tb.status === 'active') { mine.away = false; mine.timeouts = 0; changed = true; }
      if (changed && !(await put(tbKey(code, tb.id), rec.version, tb))) stale = true;
    }));
    if (stale) recs = await loadTables(t);
    tables = recs.map((r) => r.value);

    if (t.status === 'running' && tables.length === t.tables.length && tables.every((tb) => tb.status === 'done')) {
      t.history.push({ round: t.round, final: tables.length === 1 && tables[0].final, tables: tables.map((tb) => ({ id: tb.id, idx: tb.idx, ranking: tb.ranking || [] })) });
      const through = tables.flatMap((tb) => (tb.ranking || []).filter((r) => r.chips > 0).slice(0, 3));
      if ((tables.length === 1 && tables[0].final) || through.length < 2) {
        t.status = 'done';
        t.podium = tables.length === 1 ? tables[0].ranking : through;
      } else {
        const next = buildTables(t, t.round + 1, through.map((r) => ({ pid: r.pid, name: r.name, bot: r.bot, chips: r.chips })), now + ROUND_BREAK_MS);
        await Promise.all(next.map((tb) => put(tbKey(code, tb.id), 0, tb)));
        t.round++;
        t.tables = next.map((tb) => tb.id);
      }
      if (await put(tKey(code), version, t)) { // only the server that wins this write records lifetime stats
        const widOf = new Map(t.players.filter((p) => p.wid).map((p) => [p.id, p.wid!]));
        const ups: Parameters<typeof recordPoker>[0] = [];
        for (const tb of tables) for (const r of tb.ranking || []) {
          const wid = widOf.get(r.pid);
          if (wid && r.st) ups.push({ wid, add: { hands: r.st.hands, handsWon: r.st.won, showdowns: r.st.sd, showdownsWon: r.st.sdWon, bigPot: r.st.bigPot } });
        }
        if (t.status === 'done') for (const [pid, wid] of widOf) {
          const place = (t.podium || []).find((r) => r.pid === pid)?.place ?? 99;
          const onlyTable = t.history.length === 1;
          ups.push({ wid, add: { tournaments: 1, wins: place === 1 ? 1 : 0, podiums: place <= 3 && (!onlyTable || (t.podium || []).length > 3) ? 1 : 0 } });
        }
        await recordPoker(ups).catch((e) => console.error('stats', e));
      }
      ({ t, version } = await loadT(code));
      tables = (await loadTables(t)).map((r) => r.value);
      now = Date.now();
    }
  }

  const me = viewer && t.players.some((p) => p.id === viewer) ? viewer : null;
  const myTable = me ? tables.find((tb) => tb.seats.some((s) => s.pid === me)) : undefined;
  const shown = tables.find((tb) => tb.id === watch) || myTable || null;
  return {
    now,
    t: {
      code: t.code, name: t.name, status: t.status, round: t.round, hostId: t.hostId, minutes: t.minutes, open: !!t.open,
      players: t.players.map((p) => ({ id: p.id, name: p.name, bot: p.bot })), podium: t.podium, history: t.history,
    },
    tables: tables.map(tableSummary),
    me: { pid: me, tableId: myTable ? myTable.id : null },
    table: shown ? tableView(shown, me, now) : null,
  };
}

export async function act(code: string, pid: unknown, token: unknown, tableId: unknown, action: Action) {
  for (let i = 0; i < 5; i++) {
    const keys = [tKey(code), tbKey(code, String(tableId))];
    const recs = await getMany(keys);
    const tr = recs.get(keys[0]);
    const br = recs.get(keys[1]);
    if (!tr || !br) throw new Oops('Table not found', 404);
    const p = auth(tr.value as Tourney, pid, token);
    const tb = br.value as Table;
    const seat = tb.seats.findIndex((s) => s.pid === p.id);
    if (seat < 0) throw new Oops('You are not seated at this table', 403);
    const err = applyAction(tb, seat, action, Date.now());
    if (err) throw new Oops(err);
    tb.seats[seat].timeouts = 0;
    tb.seats[seat].away = false;
    if (await put(keys[1], br.version, tb)) return;
  }
  throw new Oops('Busy, try again', 409);
}

/** Table talk: anyone who has joined the tournament can chat with the whole room. */
export async function chatSend(code: string, pid: unknown, token: unknown, text: unknown) {
  const { t } = await loadT(code);
  const p = auth(t, pid, token);
  await say(`t:${code.toUpperCase()}`, p.id, p.name, text);
}
