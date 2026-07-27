// Top-level match state: two players, each with a placement board and a shared
// battlefield between their castles. This module is the single source of truth
// the renderer draws and the (future) server re-simulates.

import { createRng, type Rng } from './rng';
import { PieceBag, rotations, normalize, type Cell, type PieceId } from './tetromino';
import {
  createBoard,
  canPlace,
  place,
  clearLines,
  hasAnyPlacement,
  type Board,
} from './board';
import { rollSoldier, type SoldierKind } from './units';
import {
  createBattle,
  spawnSoldier,
  stepBattle,
  checkWinner,
  type BattleState,
  type Owner,
} from './battle';

export type { Owner } from './battle';

// A single tetromino node carries its own hatch-type so the player can read the
// board and plan which soldiers a line-clear will produce.
export interface PieceNode {
  cell: Cell;
  kind: SoldierKind;
}

export interface ActivePiece {
  id: PieceId;
  nodes: PieceNode[];
}

export interface PlayerState {
  board: Board;
  bag: PieceBag;
  current: ActivePiece;
  soldiersSent: number;
  linesCleared: number;
}

export interface GameConfig {
  boardW: number;
  boardH: number;
  lane: number;
  castleHp: number;
  tickRate: number; // fixed sim steps per second
}

export const DEFAULT_CONFIG: GameConfig = {
  boardW: 8,
  boardH: 10,
  lane: 120,
  castleHp: 300,
  tickRate: 30,
};

export type GameStatus = 'playing' | 'won' | 'lost';

export interface GameState {
  rng: Rng;
  config: GameConfig;
  players: Record<Owner, PlayerState>;
  battle: BattleState;
  status: GameStatus;
  winner: Owner | null;
  elapsed: number;
  acc: number; // leftover sub-tick time carried between frames
}

function makePiece(bag: PieceBag, roll: () => number): ActivePiece {
  const id = bag.next();
  const base = normalize(rotationBase(id));
  return { id, nodes: base.map((cell) => ({ cell, kind: rollSoldier(roll) })) };
}

// First rotation state doubles as the spawn layout.
function rotationBase(id: PieceId): Cell[] {
  return rotations(id)[0]!;
}

function makePlayer(rng: Rng, cfg: GameConfig): PlayerState {
  const bag = new PieceBag(() => rng.next());
  return {
    board: createBoard(cfg.boardW, cfg.boardH),
    bag,
    current: makePiece(bag, () => rng.next()),
    soldiersSent: 0,
    linesCleared: 0,
  };
}

export function createGame(seed: number, cfg: GameConfig = DEFAULT_CONFIG): GameState {
  const rng = createRng(seed);
  return {
    rng,
    config: cfg,
    players: { A: makePlayer(rng, cfg), B: makePlayer(rng, cfg) },
    battle: createBattle(cfg.lane, cfg.castleHp),
    status: 'playing',
    winner: null,
    elapsed: 0,
    acc: 0,
  };
}

// Rotate the active piece clockwise, keeping each node's soldier-kind attached.
export function rotatePiece(p: ActivePiece): ActivePiece {
  const rotated = p.nodes.map((n) => ({ ...n, cell: { x: 3 - n.cell.y, y: n.cell.x } }));
  const minX = Math.min(...rotated.map((n) => n.cell.x));
  const minY = Math.min(...rotated.map((n) => n.cell.y));
  return {
    id: p.id,
    nodes: rotated.map((n) => ({ ...n, cell: { x: n.cell.x - minX, y: n.cell.y - minY } })),
  };
}

export function absoluteCells(p: ActivePiece, ox: number, oy: number): Cell[] {
  return p.nodes.map((n) => ({ x: n.cell.x + ox, y: n.cell.y + oy }));
}

export interface PlaceResult {
  ok: boolean;
  linesCleared: number;
  spawned: SoldierKind[];
}

// Attempt to drop the player's current piece with its top-left at (ox, oy).
export function placePiece(state: GameState, owner: Owner, ox: number, oy: number): PlaceResult {
  if (state.status !== 'playing') return { ok: false, linesCleared: 0, spawned: [] };
  const p = state.players[owner];
  const cells = absoluteCells(p.current, ox, oy);
  if (!canPlace(p.board, cells)) return { ok: false, linesCleared: 0, spawned: [] };

  place(p.board, cells, p.current.nodes.map((n) => n.kind));
  const cleared = clearLines(p.board);
  for (const kind of cleared.spawned) {
    spawnSoldier(state.battle, owner, kind);
    p.soldiersSent++;
  }
  p.linesCleared += cleared.rows.length + cleared.cols.length;

  // Draw the next shape and check the player can still act.
  p.current = makePiece(p.bag, () => state.rng.next());
  const shapes = rotations(p.current.id);
  if (!hasAnyPlacement(p.board, shapes)) {
    // Board jammed: that castle can no longer reinforce and is overrun.
    resolve(state, owner === 'A' ? 'B' : 'A');
  }

  return {
    ok: true,
    linesCleared: cleared.rows.length + cleared.cols.length,
    spawned: cleared.spawned,
  };
}

function resolve(state: GameState, winner: Owner): void {
  if (state.status !== 'playing') return;
  state.battle.castleHp[winner === 'A' ? 'B' : 'A'] = 0;
  finishFrom(state);
}

function finishFrom(state: GameState): void {
  const w = checkWinner(state.battle);
  if (w) {
    state.winner = w;
    state.status = w === 'A' ? 'won' : 'lost'; // 'A' is always the human player
  }
}

// Advance the battle simulation by real seconds, stepping at the fixed tick
// rate for determinism. Accumulator lives in the caller.
export function stepGame(state: GameState, seconds: number): void {
  if (state.status !== 'playing') return;
  const step = 1 / state.config.tickRate;
  state.acc += seconds;
  while (state.acc >= step) {
    stepBattle(state.battle, step);
    state.acc -= step;
    state.elapsed += step;
    finishFrom(state);
    if (state.status !== 'playing') return;
  }
}
