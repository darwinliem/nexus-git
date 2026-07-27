// The flat placement grid. Each occupied cell remembers which soldier kind its
// "node" will hatch into when the cell is cleared as part of a full row/column.

import type { Cell } from './tetromino';
import type { SoldierKind } from './units';

export interface Board {
  width: number;
  height: number;
  grid: (SoldierKind | null)[]; // row-major, length = width*height
}

export function createBoard(width: number, height: number): Board {
  return { width, height, grid: new Array(width * height).fill(null) };
}

export const idx = (b: Board, x: number, y: number): number => y * b.width + x;

export function inBounds(b: Board, x: number, y: number): boolean {
  return x >= 0 && x < b.width && y >= 0 && y < b.height;
}

export function cellAt(b: Board, x: number, y: number): SoldierKind | null {
  return inBounds(b, x, y) ? b.grid[idx(b, x, y)]! : null;
}

// Can every absolute cell be placed (in bounds and currently empty)?
export function canPlace(b: Board, cells: Cell[]): boolean {
  return cells.every(
    (c) => inBounds(b, c.x, c.y) && b.grid[idx(b, c.x, c.y)] === null,
  );
}

export function place(b: Board, cells: Cell[], kinds: SoldierKind[]): void {
  cells.forEach((c, i) => {
    b.grid[idx(b, c.x, c.y)] = kinds[i]!;
  });
}

export interface ClearResult {
  spawned: SoldierKind[]; // one soldier per cleared node
  rows: number[];
  cols: number[];
}

// Clear all full rows and full columns simultaneously. A cell sitting on the
// intersection of a cleared row and column is only counted (and hatched) once.
export function clearLines(b: Board): ClearResult {
  const rows: number[] = [];
  const cols: number[] = [];

  for (let y = 0; y < b.height; y++) {
    let full = true;
    for (let x = 0; x < b.width; x++) {
      if (b.grid[idx(b, x, y)] === null) {
        full = false;
        break;
      }
    }
    if (full) rows.push(y);
  }

  for (let x = 0; x < b.width; x++) {
    let full = true;
    for (let y = 0; y < b.height; y++) {
      if (b.grid[idx(b, x, y)] === null) {
        full = false;
        break;
      }
    }
    if (full) cols.push(x);
  }

  const toClear = new Set<number>();
  for (const y of rows) for (let x = 0; x < b.width; x++) toClear.add(idx(b, x, y));
  for (const x of cols) for (let y = 0; y < b.height; y++) toClear.add(idx(b, x, y));

  // Deterministic hatch order: ascending cell index.
  const spawned: SoldierKind[] = [];
  for (const i of [...toClear].sort((a, c) => a - c)) {
    const k = b.grid[i];
    if (k) spawned.push(k);
    b.grid[i] = null;
  }

  return { spawned, rows, cols };
}

// True when the player has no legal placement for any rotation of a shape.
export function hasAnyPlacement(b: Board, shapes: Cell[][]): boolean {
  for (const shape of shapes) {
    for (let y = 0; y < b.height; y++) {
      for (let x = 0; x < b.width; x++) {
        const cells = shape.map((c) => ({ x: c.x + x, y: c.y + y }));
        if (canPlace(b, cells)) return true;
      }
    }
  }
  return false;
}
