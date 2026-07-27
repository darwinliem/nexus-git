# ⚔️ Tetris Siege

A PvP **tetris-placement tower-defense**. You are handed random tetromino
shapes and fit them onto a flat grid. Complete a **full row _or_ column** and
those cells "hatch" — every node becomes a soldier whose type was printed on the
block. Your army marches across an isometric battlefield and auto-fights the
enemy's army. Raze the opposing castle to win.

This directory is the **web vertical slice**: a browser-playable prototype of
the full core loop, built to later wrap into an Android app (Capacitor / WebView)
and to back an authoritative Go server. It is self-contained and does **not**
touch the surrounding repository.

## Play it

```bash
cd game
pnpm install
pnpm dev        # open the printed localhost URL
```

- **Move pointer** over the board to aim the current piece (ghost preview).
- **Tap / click** a cell to drop the piece with its top-left there.
- **Rotate** button or `R` / `Space`.
- Clear a row/column → soldiers spawn at your castle and march right.
- You are the blue castle (left); a greedy AI is the red castle (right).

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Vite dev server with HMR |
| `pnpm build` | Typecheck (`tsc --noEmit`) + production build to `dist/` |
| `pnpm test` | Run the deterministic-sim unit tests (Vitest) |
| `pnpm typecheck` | Strict typecheck only |

## Architecture

The **rules** are a pure, framework-free, deterministic simulation. The
**renderer** only reads that state and draws it. Nothing about the sim depends
on the DOM, so the exact same code can run headless on the server to re-verify a
match (anti-cheat) — see [`docs/SERVER.md`](docs/SERVER.md).

```
src/
  sim/            ← pure deterministic core (unit-tested, no DOM)
    rng.ts        mulberry32 seeded PRNG — whole state is one uint32
    tetromino.ts  7-bag piece generator + rotation
    units.ts      soldier roster + balance data (single source of truth)
    board.ts      grid placement + row/column clear + hatch list
    battle.ts     1-D auto-battler (targeting, skills, castle HP)
    game.ts       match state = 2 boards + shared battlefield
    ai.ts         greedy opponent (Tetris heuristic)
  render/
    board.ts      flat 2-D grid + pointer hit-testing
    battle.ts     cartoon-isometric battle scene
  main.ts         canvas, fixed-step loop, input, HUD
tests/            Vitest coverage of the sim (determinism, clears, combat)
docs/             design, server/netcode, monetization, roadmap
```

## Why deterministic?

Same `seed` + same command stream ⇒ identical outcome, bit for bit. That single
property buys us:

- **Cheap netcode** — clients exchange inputs, not entity snapshots.
- **Anti-cheat** — the server replays the match and rejects impossible results.
- **Replays & spectating** — a match is just its seed + input log.
- **Reliable tests** — see `tests/sim.test.ts`.

## Status

Implemented: full single-device core loop vs AI, 6 balanced soldier types with
skills, row+column clears, isometric battle, win/lose. See
[`docs/ROADMAP.md`](docs/ROADMAP.md) for what comes next (real server, real PvP,
economy, Android wrap).

## Documentation

- [`docs/DESIGN.md`](docs/DESIGN.md) — game design & balance
- [`docs/SERVER.md`](docs/SERVER.md) — server / netcode architecture
- [`docs/MONETIZATION.md`](docs/MONETIZATION.md) — ads, IAP, gacha, economy
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — phased plan to launch
