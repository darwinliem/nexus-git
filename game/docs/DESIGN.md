# Game Design — Tetris Siege

## Pillars

1. **One board, two jobs.** The tetris board is both a puzzle and your economy.
   Where you place a block decides *when* an army spawns and *what* it's made of.
2. **Read before you clear.** Every node shows its soldier type, so a clever
   clear is a deliberate army composition, not a lucky dump.
3. **Battles play themselves.** Once soldiers spawn you don't micro them — the
   drama is in what you *sent*, so attention stays on the board.
4. **Short, spicy rounds.** A match is 2–4 minutes; the loop rewards a quick
   "just one more."

## The core loop

```
random shape ─▶ rotate & place on grid ─▶ complete a row OR column
      ▲                                             │
      │                                             ▼
   next shape ◀── board frees up ◀── cells hatch → soldiers spawn at your castle
                                              │
                                              ▼
                        soldiers auto-march & fight → damage enemy castle → win
```

### Board rules

- Grid is **8×10** (portrait-friendly). Tunable in `DEFAULT_CONFIG`.
- Shapes are the 7 standard tetrominoes from a **7-bag** randomizer (fair, no
  droughts). No gravity — you place anywhere it fits.
- **Both rows and columns clear.** This is the key twist vs Tetris: vertical
  play matters, so the board fills in two dimensions and the puzzle is denser.
- Each of a piece's 4 nodes is pre-assigned a **soldier type** (weighted roll).
  On clear, every cleared node hatches one soldier of its type. An
  intersection cell (row ∩ column) hatches once.
- If no legal placement remains for the next shape, that castle is overrun — you
  lose. (Keep the board breathing.)

### Why clears = economy

The number of soldiers you send in a wave equals the number of cleared cells, so
a **double clear** (a row and a column at once) is a burst. Filling the board
edge-to-edge and popping several lines is the "big push". This gives placement
real tension: stack for a big wave vs. clear early to keep pressure.

## Soldier roster

Six types form a soft rock-paper-scissors triangle plus two support pieces. All
numbers live in `src/sim/units.ts` (single source of truth for client, server,
and tests).

| Unit | HP | Atk | Rate | Range | Speed | Skill |
| --- | --- | --- | --- | --- | --- | --- |
| **Footman** (infantry) | 70 | 10 | 1.1/s | melee | 9 | — solid frontline filler |
| **Archer** | 38 | 9 | 1.3/s | 16 | 8 | **Pierce** — ignores taunt, snipes backline |
| **Cavalry** | 95 | 12 | 1.0/s | melee | 16 | **Charge** — first strike ×2.5 |
| **Mage** | 34 | 14 | 0.7/s | 14 | 7 | **Splash** — hits everything near the target |
| **Cleric** (healer) | 40 | 4 | 0.9/s | 12 | 8 | **Heal** — mends the most-wounded ally |
| **Golem** (tank) | 220 | 8 | 0.6/s | melee | 5 | **Taunt** — nearby enemies must hit it |

### The balance triangle

- **Cavalry beats Archers/backline** — fast enough to close the gap, and the
  charge bonus deletes squishies on contact.
- **Archers beat Mages/Clerics** — out-range the fragile support before it acts;
  pierce means a wall of tanks can't hide them.
- **Mage + Golem wall beats Cavalry** — the Golem taunts the charge onto its
  huge HP pool while the Mage's splash melts the clustered horde.
- **Cleric** is a multiplier, not a win condition — it makes any push sticky but
  dies fast if left exposed (that's the Archer's job to punish).

Spawn **weights** (in `units.ts`) bias the block bag toward frontline units and
make Mage/Cleric/Golem rarer, so a splash-heavy or tank-heavy army is something
you *engineer* by holding those nodes for the right line.

### Skills, implemented

All skills are resolved deterministically in `battle.ts`:

- **Charge** — primed whenever a soldier moves, spent on its next hit.
- **Splash** — half-damage to enemies within `skillValue` of the primary target.
- **Heal** — pulses HP to the most-wounded in-range ally on the unit's cadence.
- **Taunt** — redirects non-pierce attackers within the taunt radius to the tank.
- **Pierce** — the attacker ignores taunt redirection (archer snipes freely).

## Battlefield model

A **1-D lane** between the two castles (A at `x=0`, B at `x=lane`). Soldiers
advance toward the enemy castle, stop to fight the nearest valid target in range,
and hammer the castle when nothing blocks them. 1-D keeps the sim tiny and
perfectly deterministic; the renderer fakes a third dimension (per-soldier depth
from a hash of its id) for the isometric look. This can grow to multi-lane later
without changing the economy.

## Match flow & win conditions

- **Win:** reduce the enemy castle to 0 HP.
- **Lose:** your castle hits 0, or your board jams (no legal placement).
- Castle HP (default 300) sets pacing; raise it for longer, more strategic
  matches, lower it for blitz.

## Difficulty (single-player / vs-AI)

The AI's only knob today is **placement cadence** (`createAi(interval)`): faster
cadence = more waves = harder. A tuned ladder (piece-lookahead depth, cadence,
starting handicap) is a Phase-2 item in the roadmap.

## Art direction

- **Board:** flat, high-contrast, color-per-soldier-type with a one-letter glyph
  so type is readable at a glance. Calm, UI-like.
- **Battle:** cartoon isometric, chunky pawns with team-colored outlines (blue =
  you, red = enemy) and floating HP pips. Readable silhouettes over realism.

The contrast is deliberate: the board is where you *think*, the battlefield is
where you *feel* the payoff.
