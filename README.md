# The Card Room

Free, just-for-fun No-Limit Texas Hold'em tournaments. No money, no accounts.

- Up to 48 players across six 8-seat tables; empty seats can be filled with bots
- 5,000 starting chips, blinds 25/50 rising through five levels over each table's clock
- Each table plays for 15 minutes (configurable); the top 3 chip counts advance, carrying their stacks
- Rounds repeat until one final table decides the podium
- Server-side dealing with a cryptographically secure Fisher–Yates shuffle; hole cards never leave the server until showdown
- Live win odds for your hand (Monte Carlo), pot odds, and all-in equities

## How it works

Next.js on Vercel. Game state lives in a tiny versioned key-value table on Supabase, reached only through two
secret-protected Postgres functions (`poker_get`, `poker_put`). Every player's browser polls once a second, and
each poll advances timers, bots, dealing and round changes with compare-and-swap writes, so no always-on server is needed.

## Run locally

```bash
npm install
npm run dev
```

Without the three `POKER_*` variables in `.env.example` the app uses an in-memory store, which is fine for local play.

```bash
npm test
```

runs the hand evaluator, odds and full-table simulation checks.
