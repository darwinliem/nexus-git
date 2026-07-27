# Server & Netcode Architecture

The prototype runs the whole simulation on the client vs. an AI. This document
describes the **authoritative server** that turns it into real, cheat-resistant
PvP. It is a design + a concrete API; the deterministic core in `src/sim` is the
piece that makes it cheap.

## Guiding principle: input-only, replay-verified

The simulation is **deterministic**: `seed + ordered inputs ⇒ identical state`.
So we never ship entity snapshots over the wire. Clients exchange **inputs**
(piece placements), each client runs the *same* sim locally for instant feedback,
and the server runs the *same* sim as the single source of truth. Any client
whose reported result diverges from the server's replay is cheating.

This is the lockstep / deterministic-rollback model used by RTS and fighting
games, and it's why the core was built framework-free and side-effect-free.

## Topology

```
 ┌────────────┐   WebSocket    ┌──────────────────────┐   gRPC/HTTP   ┌───────────┐
 │  Player A  │◀──────────────▶│  Match server (Go)   │◀─────────────▶│  Services │
 │ (Android/  │   inputs +     │  - authoritative sim │  profiles,    │  - auth   │
 │  web)      │   ticks        │  - relays inputs     │  economy,     │  - store  │
 └────────────┘                │  - detects desync    │  matchmaking  │  - gacha  │
 ┌────────────┐                │                      │               │  - ranks  │
 │  Player B  │◀──────────────▶│                      │               └───────────┘
 └────────────┘                └──────────┬───────────┘
                                          │ Postgres (accounts, inventory, ranks)
                                          │ Redis   (matchmaking queue, live match state, presence)
                                          └── Object store (replays: seed + input log)
```

Why Go: the surrounding repo is Go, goroutines map naturally to one-per-match
loops, and the deterministic core can be **ported to Go** (or run via a shared
spec + test vectors) so client and server agree exactly.

## Match lifecycle

1. **Queue.** Client asks to matchmake. Server pushes it into a Redis-backed
   queue bucketed by rank/MMR.
2. **Pair & seed.** Server pairs two players, generates a match `seed`, assigns
   sides (`A`/`B`), and opens a WebSocket room. Both clients `createGame(seed)`.
3. **Play (lockstep-lite).** The battle sim advances on a fixed tick (30/s).
   Placements are asynchronous player actions stamped with the tick they apply
   on. Each client sends `PLACE {tick, owner, ox, oy, rotations}`; the server
   validates, assigns an authoritative apply-tick, and **relays to both**. Both
   sims apply the input at the same tick → they stay identical.
4. **Reconcile.** Every N ticks each client sends a lightweight **state hash**
   (castle HP + soldier count + RNG seed). Server compares against its own sim.
   Match on mismatch → the diverging client is corrected/kicked.
5. **Resolve.** Server's sim declares the winner. It writes the **replay**
   (`{seed, inputs[]}` — a few KB) to object storage, updates ranks/economy, and
   closes the room.

Because a full match is just its seed and input log, replays, spectating, and
"share this match" all fall out for free.

## Handling latency

- The **board** is local and self-paced — placing pieces needs no round trip, so
  input lag never hurts the puzzle.
- Only **spawn events** cross to the opponent's view. A soldier that spawns on
  your board appears on the shared battlefield after one relay hop; a ~100–200ms
  delay is invisible in an auto-battler.
- The battle sim tolerates small input delays by scheduling each placement on a
  near-future apply-tick (input delay buffer), the standard lockstep trick.

## Anti-cheat

- **Server is authoritative.** The client sim is a prediction; the server sim is
  truth. A hacked client can lie about its result but the server recomputes it.
- **Input validation.** Every `PLACE` is checked against the server's board
  state (in bounds, cells empty, legal rotation) before it's accepted.
- **Server owns the RNG.** The seed and every `rng.next()` consumption order are
  fixed by the sim, so a client can't roll itself better soldiers.
- **Replay audit.** Suspicious matches are re-simulated offline from the log.

## Deterministic core: portability contract

To keep client (TS) and server (Go) in lockstep, the sim obeys rules that must
hold in **both** languages:

- Integer/float math kept simple and order-stable; iterate entities in ascending
  `id`, apply damage immediately (see `stepBattle`).
- The PRNG is `mulberry32` over a single `uint32` — trivially re-implementable in
  Go with identical output.
- No wall-clock, no `Map`-iteration-order dependence, no floating locale/format.
- `tests/sim.test.ts` doubles as a **cross-language test vector**: the Go port
  must reproduce the same seeded outcomes.

## API sketch

### WebSocket (match channel)

```jsonc
// client → server
{ "t": "place", "tick": 412, "ox": 3, "oy": 7, "rotations": 1 }
{ "t": "hash",  "tick": 420, "h": "9f3a…" }        // periodic desync check
{ "t": "ping",  "ts": 172… }

// server → clients
{ "t": "start",  "seed": 8123, "side": "A", "tickRate": 30 }
{ "t": "apply",  "tick": 415, "side": "A", "ox": 3, "oy": 7, "rotations": 1 }
{ "t": "spawn",  "tick": 415, "side": "A", "kinds": ["cavalry","archer"] }
{ "t": "result", "winner": "B", "replayId": "r_92a…" }
{ "t": "resync", "tick": 420, "snapshot": { /* full state, rare */ } }
```

### REST / gRPC (out of band)

```
POST /v1/matchmake            → { ticket }           enter queue
GET  /v1/match/:id/replay     → { seed, inputs[] }   fetch a replay
GET  /v1/profile              → account, MMR, cosmetics
POST /v1/store/purchase       → server-validated receipt (see MONETIZATION.md)
GET  /v1/inventory            → owned units, materials, coins
POST /v1/gacha/pull           → server rolls (server-authoritative RNG)
```

## Data model (first cut)

- **Postgres:** `accounts`, `inventory` (units/materials/coins), `unit_levels`
  (per-account upgrades), `ranks`, `purchases` (audited), `match_results`.
- **Redis:** matchmaking queue, presence, live-match scratch state, rate limits.
- **Object store:** replay logs (`seed + input stream`), cheap and immutable.

## Scaling notes

- One goroutine per live match; matches are independent and horizontally
  shardable. Redis pub/sub (or a thin router) directs a player's socket to the
  node hosting their match.
- Stateless REST tier scales separately from the stateful match tier.
- A match's authoritative cost is tiny (1-D sim, a handful of entities), so a
  single node hosts thousands of concurrent matches.

## Build order

Start with a **relay + authoritative-sim** server for 1v1 (steps 1–5 above)
before ranks/economy. The economy and gacha services (see `MONETIZATION.md`) hang
off the REST tier and don't touch the match loop.
