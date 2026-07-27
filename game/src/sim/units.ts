// Soldier roster and balance data.
//
// Design intent: a soft rock-paper-scissors triangle so no single spam wins.
//   - Cavalry crashes into Archers (fast, closes the gap, charge burst).
//   - Archers shred Mages/Healers (out-range squishy backline).
//   - Mage/Tank walls stall Cavalry (splash + high HP soak).
// Healers amplify whatever they escort; Tanks taunt to protect the backline.

export type SoldierKind =
  | 'infantry'
  | 'archer'
  | 'cavalry'
  | 'mage'
  | 'healer'
  | 'tank';

export type SkillId = 'none' | 'charge' | 'splash' | 'heal' | 'taunt' | 'pierce';

export interface SoldierStats {
  kind: SoldierKind;
  name: string;
  color: string; // board-cell + sprite tint
  maxHp: number;
  attack: number;
  attacksPerSec: number;
  range: number; // battlefield units; melee ~= 2
  moveSpeed: number; // battlefield units / sec
  skill: SkillId;
  skillValue: number; // magnitude the skill uses (radius, mult, heal amount)
  weight: number; // relative spawn frequency in the block bag
}

export const SOLDIERS: Record<SoldierKind, SoldierStats> = {
  infantry: {
    kind: 'infantry',
    name: 'Footman',
    color: '#c9d1d9',
    maxHp: 70,
    attack: 10,
    attacksPerSec: 1.1,
    range: 2,
    moveSpeed: 9,
    skill: 'none',
    skillValue: 0,
    weight: 30,
  },
  archer: {
    kind: 'archer',
    name: 'Archer',
    color: '#7ee787',
    maxHp: 38,
    attack: 9,
    attacksPerSec: 1.3,
    range: 16,
    moveSpeed: 8,
    skill: 'pierce',
    skillValue: 0.35, // ignores this fraction of a hit's mitigation-by-taunt
    weight: 22,
  },
  cavalry: {
    kind: 'cavalry',
    name: 'Cavalry',
    color: '#ffa657',
    maxHp: 95,
    attack: 12,
    attacksPerSec: 1.0,
    range: 2,
    moveSpeed: 16,
    skill: 'charge',
    skillValue: 2.5, // first strike after moving deals x2.5
    weight: 16,
  },
  mage: {
    kind: 'mage',
    name: 'Mage',
    color: '#d2a8ff',
    maxHp: 34,
    attack: 14,
    attacksPerSec: 0.7,
    range: 14,
    moveSpeed: 7,
    skill: 'splash',
    skillValue: 6, // splash radius around the primary target
    weight: 12,
  },
  healer: {
    kind: 'healer',
    name: 'Cleric',
    color: '#79c0ff',
    maxHp: 40,
    attack: 4,
    attacksPerSec: 0.9,
    range: 12,
    moveSpeed: 8,
    skill: 'heal',
    skillValue: 12, // HP restored to the most-wounded nearby ally per tick-pulse
    weight: 10,
  },
  tank: {
    kind: 'tank',
    name: 'Golem',
    color: '#8b949e',
    maxHp: 220,
    attack: 8,
    attacksPerSec: 0.6,
    range: 2,
    moveSpeed: 5,
    skill: 'taunt',
    skillValue: 10, // taunt radius; nearby enemies prefer to hit this unit
    weight: 10,
  },
};

export const SOLDIER_KINDS = Object.keys(SOLDIERS) as SoldierKind[];

// Weighted draw used when a board node is assigned its soldier type.
export function rollSoldier(roll: () => number): SoldierKind {
  const total = SOLDIER_KINDS.reduce((s, k) => s + SOLDIERS[k].weight, 0);
  let t = roll() * total;
  for (const k of SOLDIER_KINDS) {
    t -= SOLDIERS[k].weight;
    if (t < 0) return k;
  }
  return 'infantry';
}
