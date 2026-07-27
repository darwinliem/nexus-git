# Roadmap

From the current web vertical slice to a shippable Android PvP game. Each phase
ends at something playable/testable.

## ✅ Phase 0 — Vertical slice (this directory)

- [x] Deterministic sim core (RNG, 7-bag, board, row+column clears, hatching).
- [x] 1-D auto-battler with 6 soldier types and 5 skills.
- [x] Flat board + cartoon-isometric battle renderer.
- [x] Playable single-device loop vs a greedy AI; win/lose.
- [x] Unit tests proving determinism & mechanics (`pnpm test`).

## Phase 1 — Feel & content

- [ ] Juice: spawn/hatch pop, hit sparks, castle-damage shake, SFX, music.
- [ ] Line-clear feedback that reads the composition you sent.
- [ ] Piece **hold** slot and a 3-piece next queue.
- [ ] AI difficulty ladder (lookahead depth + cadence + handicap).
- [ ] Tutorial: teach column-clears and "read the nodes" explicitly.
- [ ] Onboarding balance pass on `units.ts` weights & stats using sim batch runs.

## Phase 2 — Real PvP server (see `docs/SERVER.md`)

- [ ] Port the deterministic core to Go; wire `tests/sim.test.ts` as shared
      cross-language test vectors.
- [ ] Match server: WebSocket rooms, seed assignment, input relay, apply-tick
      scheduling.
- [ ] Periodic state-hash desync detection + resync path.
- [ ] Matchmaking queue (Redis) with basic MMR buckets.
- [ ] Replay capture (`seed + input log`) to object storage.
- [ ] Client: swap local-only loop for predicted-local + server-authoritative.

## Phase 3 — Accounts, economy, progression

- [ ] Auth + profiles (Postgres); Google sign-in.
- [ ] Server-authoritative coins/materials/inventory + capped unit upgrades.
- [ ] Ranked mode with upgrade **normalization** (skill-decided); casual/PvE
      where upgrades carry.
- [ ] Gacha service with published rates + pity, server-side rolls.
- [ ] Store with server-side receipt validation (Google Play Billing).

## Phase 4 — Android wrap & launch

- [ ] Wrap the web build with **Capacitor** (or a thin WebView shell);
      `base: './'` is already set for this. Evaluate a native/WebGL renderer only
      if canvas perf on low-end devices demands it.
- [ ] Rewarded-video + interstitial SDK integration (frequency-capped per
      `docs/MONETIZATION.md`).
- [ ] Push notifications, deep links, share-a-replay.
- [ ] Store listing, age rating, gacha-odds disclosure, privacy policy.
- [ ] Soft launch in one region → tune retention/economy on live data → scale.

## Cross-cutting / tech debt to watch

- Keep **all** balance numbers in `src/sim/units.ts` (and the Go mirror) — never
  duplicate stats into the renderer.
- Every rule change ships with a sim test; determinism is a hard invariant.
- Batch-sim harness (run thousands of AI-vs-AI matches headless) for balance
  telemetry before touching live numbers.
- Consider multi-lane battlefield only after 1-D balance is solid; the economy
  and netcode don't need to change for it.
