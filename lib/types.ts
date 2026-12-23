export interface Seat {
  pid: string;
  name: string;
  bot: boolean;
  chips: number;
  hole: number[];
  folded: boolean;
  allIn: boolean;
  bet: number; // chips committed on the current street
  total: number; // chips committed this hand
  acted: boolean;
  out: boolean; // eliminated from this table
  bustHand: number;
  startStack: number;
  last: string;
  timeouts: number;
  away: boolean;
  st?: SeatStats;
}

export interface SeatStats { hands: number; won: number; sd: number; sdWon: number; bigPot: number }

export interface HandResult {
  showdown: boolean;
  wins: Record<number, number>; // seat index -> chips won
  hands: Record<number, string>; // seat index -> hand description
  pots: { amount: number; winners: number[] }[];
}

export interface RankRow {
  pid: string;
  name: string;
  bot: boolean;
  chips: number;
  place: number;
  st?: SeatStats;
}

export interface Table {
  id: string;
  code: string;
  round: number;
  idx: number;
  final: boolean;
  seats: Seat[];
  status: 'pending' | 'active' | 'done';
  startAt: number;
  endAt: number;
  levelMs: number;
  mult: number;
  handNo: number;
  button: number;
  phase: 'idle' | 'bet' | 'runout' | 'show';
  street: number; // 0 preflop, 1 flop, 2 turn, 3 river
  deck: number[];
  board: number[];
  curBet: number;
  minRaise: number;
  toAct: number;
  deadline: number;
  turnStart: number;
  nextAt: number;
  sb: number;
  bb: number;
  level: number;
  reveal: boolean;
  result: HandResult | null;
  equities: Record<number, number> | null;
  log: string[];
  ranking: RankRow[] | null;
  seq: number;
}

export interface Player {
  id: string;
  name: string;
  bot: boolean;
  token: string;
  wid?: string;
}

export interface Tourney {
  code: string;
  name: string;
  hostId: string;
  status: 'lobby' | 'running' | 'done';
  minutes: number;
  players: Player[];
  round: number;
  tables: string[]; // table ids of the current round
  history: { round: number; final: boolean; tables: { id: string; idx: number; ranking: RankRow[] }[] }[];
  podium: RankRow[] | null;
  createdAt: number;
  open?: boolean; // listed on the home page for anyone to join
}

export type Action = { type: 'fold' | 'check' | 'call' | 'raise'; amount?: number };

// ---------- what the browser receives ----------
export interface SeatView {
  pid: string;
  name: string;
  bot: boolean;
  chips: number;
  hole: number[]; // -1 = face-down card
  folded: boolean;
  allIn: boolean;
  bet: number;
  out: boolean;
  last: string;
  away: boolean;
}

export interface TableView {
  id: string;
  round: number;
  idx: number;
  final: boolean;
  status: Table['status'];
  startAt: number;
  endAt: number;
  levelMs: number;
  handNo: number;
  button: number;
  phase: Table['phase'];
  street: number;
  board: number[];
  curBet: number;
  minRaise: number;
  toAct: number;
  deadline: number;
  turnStart: number;
  sb: number;
  bb: number;
  level: number;
  nextBlinds: [number, number] | null;
  pot: number;
  seats: SeatView[];
  result: HandResult | null;
  equities: Record<number, number> | null;
  log: string[];
  ranking: RankRow[] | null;
  hero: number; // viewer's seat index or -1
  seq: number;
}

export interface TableSummary {
  id: string;
  idx: number;
  final: boolean;
  status: Table['status'];
  startAt: number;
  endAt: number;
  handNo: number;
  pot: number;
  bb: number;
  seats: { pid: string; name: string; bot: boolean; chips: number; out: boolean }[];
  ranking: RankRow[] | null;
}

export interface RoomState {
  now: number;
  t: {
    code: string;
    name: string;
    status: Tourney['status'];
    round: number;
    hostId: string;
    minutes: number;
    open: boolean;
    players: { id: string; name: string; bot: boolean }[];
    podium: RankRow[] | null;
    history: Tourney['history'];
  };
  tables: TableSummary[];
  me: { pid: string | null; tableId: string | null };
  table: TableView | null;
  chat?: { id: number; t: number; who: string; name: string; text: string }[];
}

export interface OpenTable {
  code: string;
  name: string;
  host: string;
  players: number;
  minutes: number;
}
