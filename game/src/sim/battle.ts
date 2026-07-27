// Deterministic auto-battler. Soldiers live on a 1-D lane between two castles
// and act every fixed tick with no player input. Given identical state and dt
// the result is byte-for-byte reproducible, which is what lets the server
// re-simulate a match for anti-cheat.

import { SOLDIERS, type SoldierKind } from './units';

export type Owner = 'A' | 'B';

export interface Soldier {
  id: number;
  owner: Owner;
  kind: SoldierKind;
  x: number;
  hp: number;
  maxHp: number;
  cooldown: number; // seconds until the next action is ready
  hasCharge: boolean; // cavalry: primed while moving, spent on first strike
}

export interface BattleState {
  lane: number; // castle A at x=0, castle B at x=lane
  soldiers: Soldier[];
  castleHp: Record<Owner, number>;
  maxCastleHp: number;
  nextId: number;
}

export function createBattle(lane: number, castleHp: number): BattleState {
  return {
    lane,
    soldiers: [],
    castleHp: { A: castleHp, B: castleHp },
    maxCastleHp: castleHp,
    nextId: 1,
  };
}

const dirOf = (o: Owner) => (o === 'A' ? 1 : -1);
const enemyCastleX = (s: BattleState, o: Owner) => (o === 'A' ? s.lane : 0);
const enemyOf = (o: Owner): Owner => (o === 'A' ? 'B' : 'A');

export function spawnSoldier(s: BattleState, owner: Owner, kind: SoldierKind): Soldier {
  const st = SOLDIERS[kind];
  const sol: Soldier = {
    id: s.nextId++,
    owner,
    kind,
    x: owner === 'A' ? 0 : s.lane,
    hp: st.maxHp,
    maxHp: st.maxHp,
    cooldown: 0,
    hasCharge: true,
  };
  s.soldiers.push(sol);
  return sol;
}

const dist = (a: Soldier, b: Soldier) => Math.abs(a.x - b.x);

// Pick the soldier this attacker should hit. Taunting tanks pull nearby
// attackers off the backline; archers "pierce" past taunt to snipe freely.
function chooseTarget(attacker: Soldier, enemies: Soldier[]): Soldier | null {
  const stats = SOLDIERS[attacker.kind];
  const inRange = enemies.filter((e) => dist(attacker, e) <= stats.range);
  if (inRange.length === 0) return null;

  if (stats.skill !== 'pierce') {
    const taunts = inRange.filter(
      (e) => SOLDIERS[e.kind].skill === 'taunt' && dist(attacker, e) <= SOLDIERS[e.kind].skillValue,
    );
    const pool = taunts.length > 0 ? taunts : inRange;
    return pool.reduce((best, e) => (dist(attacker, e) < dist(attacker, best) ? e : best));
  }
  return inRange.reduce((best, e) => (dist(attacker, e) < dist(attacker, best) ? e : best));
}

function applyDamage(target: Soldier, amount: number): void {
  target.hp -= amount;
}

// One fixed simulation tick.
export function stepBattle(state: BattleState, dt: number): void {
  // Stable ordering => deterministic damage application.
  const order = [...state.soldiers].sort((a, b) => a.id - b.id);

  for (const sol of order) {
    if (sol.hp <= 0) continue;
    const stats = SOLDIERS[sol.kind];
    sol.cooldown = Math.max(0, sol.cooldown - dt);

    const enemies = state.soldiers.filter((e) => e.owner !== sol.owner && e.hp > 0);
    const allies = state.soldiers.filter((e) => e.owner === sol.owner && e.hp > 0 && e !== sol);

    // Healers prioritise mending the most-wounded ally in range.
    if (stats.skill === 'heal') {
      const wounded = allies
        .filter((a) => a.hp < a.maxHp && dist(sol, a) <= stats.range)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (wounded) {
        if (sol.cooldown <= 0) {
          wounded.hp = Math.min(wounded.maxHp, wounded.hp + stats.skillValue);
          sol.cooldown = 1 / stats.attacksPerSec;
        }
        continue; // hold position while channeling
      }
      // else fall through and behave like a weak skirmisher
    }

    const target = chooseTarget(sol, enemies);

    if (target) {
      if (sol.cooldown <= 0) {
        let dmg = stats.attack;
        if (stats.skill === 'charge' && sol.hasCharge) {
          dmg *= stats.skillValue;
          sol.hasCharge = false;
        }
        applyDamage(target, dmg);

        // Mage splash hits everything hugging the primary target.
        if (stats.skill === 'splash') {
          for (const e of enemies) {
            if (e !== target && Math.abs(e.x - target.x) <= stats.skillValue) {
              applyDamage(e, stats.attack * 0.5);
            }
          }
        }
        sol.cooldown = 1 / stats.attacksPerSec;
      }
      continue; // engaged: hold the line
    }

    // No enemy in reach: assault the enemy castle if we've arrived, else march.
    const castleX = enemyCastleX(state, sol.owner);
    if (Math.abs(sol.x - castleX) <= stats.range) {
      if (sol.cooldown <= 0) {
        state.castleHp[enemyOf(sol.owner)] -= stats.attack;
        sol.cooldown = 1 / stats.attacksPerSec;
      }
    } else {
      sol.x += dirOf(sol.owner) * stats.moveSpeed * dt;
      sol.x = Math.max(0, Math.min(state.lane, sol.x));
      sol.hasCharge = true; // re-prime charge whenever we advance
    }
  }

  state.soldiers = state.soldiers.filter((s) => s.hp > 0);
}

export type BattleOutcome = Owner | null;

// Returns the winner once a castle falls, otherwise null.
export function checkWinner(state: BattleState): BattleOutcome {
  if (state.castleHp.A <= 0 && state.castleHp.B <= 0) {
    return state.castleHp.A <= state.castleHp.B ? 'B' : 'A';
  }
  if (state.castleHp.B <= 0) return 'A';
  if (state.castleHp.A <= 0) return 'B';
  return null;
}
