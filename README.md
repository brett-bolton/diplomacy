# Diplomacy companion

A phone-first companion app for playing *Diplomacy* at the table, with or without the physical board.

- Players submit orders privately from their phones (no install). There are two ways to set up a game:
  - **Names first:** the creator names the player for each empire, and each person gets a one-time link, shown as a QR code or sent by text or email from the creator's phone.
  - **Join first:** the creator shares one invite link or QR code. People join and enter their names, then powers are picked by the players, dealt at random, or assigned by the creator. The number of players is chosen up front or set by how many join, and the creator starts the game.

  Either way, the creator can play, be a game master who doesn't play, or just set the game up.
- Orders are built from lists of legal options and locked in with a 2-step submit.
- An optional turn timer is run by the game master.
- An optional time limit for the whole game is chosen when the game is created. Every screen counts it down. When it runs out, the open phase is adjudicated with the orders locked in by then and the game ends: whoever holds the most supply centers wins, and a tie is a shared win. A Fall is always finished first, so the centers it won are counted: if it dislodged units there is no time for retreats, and those units are disbanded. The clock doesn't pause and the limit can't be changed.
- Orders are adjudicated per the 5th edition (2008) rulebook, verified against the DATC test suite, with a plain-English explanation for every result.
- Every phase is stored, so the group can step back through the game on the map.
- A table view (`/g/<code>/tv`, opened from Game setup) puts the game on a TV everyone can see while they play on their phones. It shows the map with every territory named and supply-center counts, the timer, who's still ordering (never what), and a carousel of every turn: pick one (or use the arrow keys) to see its orders on the map. Each new turn is shown by itself as soon as it's adjudicated. It keeps the screen awake. Spectators get the same view on their Board tab; players see the map on their Orders tab.
- Each game has a Sandbox tab. It starts from the current position with your drafted orders, takes orders for every power, and plays on through retreats and Winter builds with the same rules as the real game. Units only change through orders, and nothing in it is submitted or shared. A free-form adjudicator, where you can place any units, is at `/adjudicate`, no game needed.
- Board features are a per-game setting. On: after each turn the app lists what to change on the physical board, in an order that never puts two pieces in one space. Off: the map in the app is the board, and everyone sees a summary of what changed. The creator or game master can switch it at any time.

Not affiliated with Hasbro or Avalon Hill. *Diplomacy* is a trademark of Hasbro, Inc.

## Development

```bash
npm install
neon link --project-id round-fog-72255858   # once; pulls DATABASE_URL into .env.local
neon checkout dev                           # work against the dev database branch
npm run db:migrate                          # apply migrations (uses the direct URL)
npm run dev                                 # http://localhost:3000
npm test                                    # engine, DATC suite and API tests
npm run typecheck
```

- **Database:** Neon Postgres. `production` branch for the live app, `dev` branch for local work and Vercel previews. Tests use PGlite (in-process Postgres), so they need no network.
- **Schema changes:** edit `src/server/schema.ts`, run `npm run db:generate`, then `npm run db:migrate` against `dev`. Before deploying, migrate `production` too.
- **Secrets:** `.env.local` is git-ignored and filled by `neon env pull` / `vercel env pull`. Never commit connection strings.

## Deploying

The repo is linked to the Vercel project `diplomacy`. `DATABASE_URL` is set for Production (Neon `production` branch), Preview and Development (Neon `dev` branch).

```bash
vercel          # preview deployment
vercel --prod   # production
```

## Layout

- `src/engine/` — pure, deterministic rules engine (map, legal orders, adjudicator, phases). No I/O. See `src/engine/README.md` for every rule choice.
- `src/server/` — Drizzle schema, game service (all the rules about who can do what, when) and route-handler helpers.
- `src/app/` — Next.js pages and `/api/games/*` route handlers.
- `src/ui/` — phone UI components. `src/map/` — the board renderer.

## License

Code: MIT (see `LICENSE`). The adapted map artwork is CC BY-SA 3.0 (see `LICENSE-map.md`).
