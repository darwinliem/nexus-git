// Greedy opponent. It scores every legal placement of its current piece with a
// classic Tetris-style heuristic (reward clears, punish holes and height) and
// commits the best one on a fixed cadence. Deterministic given the game RNG.

import { rotations, type Cell } from './tetromino';
import { canPlace, clearLines, type Board } from './board';
import { placePiece, rotatePiece, absoluteCells, type GameState } from './game';

export interface AiController {
  cooldown: number;
  interval: number; // seconds between placements (difficulty knob)
}

export function createAi(interval = 1.4): AiController {
  return { cooldown: interval, interval };
}

function cloneBoard(b: Board): Board {
  return { width: b.width, height: b.height, grid: [...b.grid] };
}

// Heuristic score for a candidate board (higher is better).
function evaluate(b: Board, clearedLines: number): number {
  let holes = 0;
  let aggHeight = 0;
  const heights: number[] = [];
  for (let x = 0; x < b.width; x++) {
    let seen = false;
    let colHeight = 0;
    for (let y = 0; y < b.height; y++) {
      const filled = b.grid[y * b.width + x] !== null;
      if (filled && !seen) {
        seen = true;
        colHeight = b.height - y;
      } else if (!filled && seen) {
        holes++;
      }
    }
    heights.push(colHeight);
    aggHeight += colHeight;
  }
  let bumpiness = 0;
  for (let x = 0; x < heights.length - 1; x++) {
    bumpiness += Math.abs(heights[x]! - heights[x + 1]!);
  }
  return clearedLines * 120 - holes * 6 - aggHeight * 1.2 - bumpiness * 0.8;
}

interface Move {
  rotations: number;
  ox: number;
  oy: number;
  score: number;
}

function bestMove(state: GameState): Move | null {
  const player = state.players.B;
  let best: Move | null = null;
  const rots = rotations(player.current.id).length;

  let piece = player.current;
  for (let r = 0; r < rots; r++) {
    const shape: Cell[] = piece.nodes.map((n) => n.cell);
    const maxX = Math.max(...shape.map((c) => c.x));
    const maxY = Math.max(...shape.map((c) => c.y));
    for (let ox = 0; ox + maxX < player.board.width; ox++) {
      for (let oy = 0; oy + maxY < player.board.height; oy++) {
        const cells = absoluteCells(piece, ox, oy);
        if (!canPlace(player.board, cells)) continue;
        const test = cloneBoard(player.board);
        cells.forEach((c) => {
          test.grid[c.y * test.width + c.x] = piece.nodes[0]!.kind;
        });
        const cleared = clearLines(test);
        const linesCount = cleared.rows.length + cleared.cols.length;
        const score = evaluate(test, linesCount);
        if (!best || score > best.score) best = { rotations: r, ox, oy, score };
      }
    }
    piece = rotatePiece(piece);
  }
  return best;
}

// Tick the AI; may place at most one piece per call.
export function stepAi(state: GameState, ai: AiController, dt: number): void {
  if (state.status !== 'playing') return;
  ai.cooldown -= dt;
  if (ai.cooldown > 0) return;
  ai.cooldown = ai.interval;

  const move = bestMove(state);
  if (!move) return;
  for (let r = 0; r < move.rotations; r++) {
    state.players.B.current = rotatePiece(state.players.B.current);
  }
  placePiece(state, 'B', move.ox, move.oy);
}
