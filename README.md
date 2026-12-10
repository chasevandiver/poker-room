# The Card Room

Free, just-for-fun No-Limit Texas Hold'em tournaments. No money, no accounts.

- Up to 48 players across six 8-seat tables; empty seats can be filled with bots
- 5,000 starting chips, blinds 25/50 rising through five levels over each table's clock
- Each table plays for 15 minutes (configurable); the top 3 chip counts advance, carrying their stacks
- Rounds repeat until one final table decides the podium
- Server-side dealing with a cryptographically secure Fisher–Yates shuffle; hole cards never leave the server until showdown
- Live win odds for your hand (Monte Carlo), pot odds, and all-in equities

## Casino floor

Single-player games against the house with a 10,000-chip play-money bankroll (free rebuy when you bust).
Every outcome is drawn on the server with Node's cryptographic RNG; the browser only animates the result.

| Game | Rules | House edge |
| --- | --- | --- |
| Blackjack | 6 decks, 3:2, dealer stands on all 17s and peeks, double any two cards and after split, split to 4 hands, late surrender, insurance | about 0.4% with basic strategy |
| Roulette | American (0, 00) or European (0) wheel; straight, split, street, corner, six line, top line, dozens, columns, even-money bets | 5.26% / 2.70% (top line 7.89%) |
| Craps and Bubble Craps | Pass, don't pass, come, don't come, 3-4-5x odds, place bets, field (2x on 2, 3x on 12), hardways, one-roll props | 1.41% pass line, 0% on odds |
| Slots | 3-reel stepper, 22-stop strips on 64-stop weighted virtual reels, sevens, bars and cherries | 6.59% (93.41% return) |

`npm test` checks these numbers: exact enumeration for slots, roulette and one-roll craps bets, simulation for the rest.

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
