# Monetization & Economy

Design goal: **respect the player**. The game must be fully enjoyable and
competitively fair for someone who never pays. Money buys *time* and *cosmetics*,
never raw combat power that can't be earned. This protects retention (the real
driver of ad + IAP revenue) and keeps the PvP ladder honest.

## Revenue streams

### 1. Non-intrusive ads

- **Interstitial between matches** — a short ad on some match-end screens,
  frequency-capped (e.g. ≤1 per few minutes, never mid-match, never before a
  ranked match starts). Skippable after a few seconds.
- **Rewarded video (opt-in only)** — the workhorse. Player *chooses* to watch for
  a benefit:
  - Double the coins/materials from a finished match.
  - A free extra gacha/chest roll on a cooldown.
  - Refill an energy/ticket if that system is used.
- **No banner ads** during play — they cheapen the feel and hurt the board's
  readability.

Rule of thumb: ads are a **reward tap**, not a tax. The only forced ad is the
occasional light interstitial; everything valuable is opt-in rewarded video.

### 2. In-app purchases (soft currency & convenience)

- **Coins** (soft currency, also freely earned) — spend on unit **upgrades** and
  crafting. Buyable to skip the grind, but the ceiling is the same for everyone.
- **Gems** (hard/premium currency) — buy cosmetics, gacha pulls, and convenience
  (instant upgrade completion, extra loadout slots).
- **Battle Pass / season track** — a cheap seasonal pass with a free lane and a
  premium lane. Best value/retention lever; rewards are cosmetics + currency, not
  power.
- **Cosmetic bundles** — castle skins, banner flags, soldier "chibi" skins, board
  themes, victory FX. Pure vanity, highest-margin, zero balance impact.
- **Starter / value packs** — one-time coin+gem bundles for new spenders.

### 3. Gacha (cosmetics + duplicates-into-upgrades)

A collectible layer that is **cosmetic-forward and power-fair**:

- Pulls yield **soldier skins/variants** and **upgrade materials**, not unique
  units that outclass free ones.
- Every soldier type is obtainable free through play; gacha accelerates
  *leveling* and grants *looks*.
- **Server-authoritative rolls** with published drop rates and a **pity counter**
  (guaranteed rare within N pulls) for trust and legal compliance.
- Duplicates convert to upgrade materials so a pull is never "wasted".

## The upgrade & materials economy

```
play matches ──▶ earn Coins + Materials ──▶ upgrade unit levels (stat tuning)
      │                     ▲                         │
      │                     │                         ▼
  rewarded ads      gacha / chests            higher account power ceiling
  (double rewards)  (skins + materials)     (capped; matched by MMR in PvP)
```

- **Unit upgrades** nudge stats (HP/atk) within a **capped band**. In **ranked**
  PvP, upgrades are **normalized** (everyone fights at cap) so skill decides
  matches. In casual/PvE they carry, giving upgrades a place to matter without
  pay-to-win in the mode that counts.
- **Materials** are type-specific (e.g. "archer feathers") so progression has
  direction and gacha duplicates feed it.
- **Coins** are the universal upgrade fuel; earned every match, buyable to skip.

## What we will NOT do

- No selling win-rate: no paid units or upgrades that beat free players in ranked.
- No pay-to-continue / paywalled losses.
- No forced full-screen ads mid-match or before ranked.
- No hidden gacha odds — rates and pity are shown.
- No energy system that hard-gates play at launch (revisit only if data demands,
  and only as a rewarded-video refill, never a paywall).

## Server-side integrity (see SERVER.md)

- **Receipts validated server-side** (Google Play Billing) before granting goods.
- **Gacha RNG on the server** with audited pulls; client only animates the result.
- **Economy is server-authoritative** — coins/materials/inventory live in
  Postgres; the client never mints currency.

## Rough funnel priorities

1. **Retention first** — fun core loop + fair PvP → long sessions → ad inventory.
2. **Rewarded video** — highest-consent, highest-goodwill revenue.
3. **Battle Pass** — predictable recurring revenue, cosmetic-driven.
4. **Cosmetic IAP / gacha** — margin and whales, zero balance cost.
5. **Convenience IAP** — coin/gem packs for players who'd rather buy time.

Tune numbers with live data — treat every value here as a starting hypothesis.
