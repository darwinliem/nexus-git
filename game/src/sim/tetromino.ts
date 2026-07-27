// Tetromino definitions. Unlike classic Tetris there is no gravity: a shape is
// offered, the player rotates it and drops it anywhere it fits on the grid.

export type Cell = { x: number; y: number };
export type PieceId = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';

// Base cell layout for each piece, expressed in a small local box. Rotation is
// derived at runtime so we keep the source data minimal.
const BASE: Record<PieceId, Cell[]> = {
  I: [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }],
  O: [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 1 }],
  T: [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }],
  S: [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  Z: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 1 }],
  J: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }],
  L: [{ x: 2, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }],
};

export const PIECE_IDS = Object.keys(BASE) as PieceId[];

// Rotate cells 90° clockwise inside a 4x4 box, then normalize to the origin so
// the shape hugs (0,0). O and I keep their nice look because we re-normalize.
function rotateCw(cells: Cell[]): Cell[] {
  const rotated = cells.map((c) => ({ x: 3 - c.y, y: c.x }));
  return normalize(rotated);
}

export function normalize(cells: Cell[]): Cell[] {
  const minX = Math.min(...cells.map((c) => c.x));
  const minY = Math.min(...cells.map((c) => c.y));
  return cells
    .map((c) => ({ x: c.x - minX, y: c.y - minY }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

// The 4 rotation states of a piece, de-duplicated (O has 1, I/S/Z have 2).
export function rotations(id: PieceId): Cell[][] {
  const states: Cell[][] = [];
  let cur = normalize(BASE[id]);
  for (let i = 0; i < 4; i++) {
    if (!states.some((s) => sameShape(s, cur))) states.push(cur);
    cur = rotateCw(cur);
  }
  return states;
}

function sameShape(a: Cell[], b: Cell[]): boolean {
  if (a.length !== b.length) return false;
  const key = (c: Cell[]) => c.map((p) => `${p.x},${p.y}`).join('|');
  return key(a) === key(b);
}

// A 7-bag randomizer: emits every piece once before repeating, which keeps the
// stream fair and prevents drought/flood runs. Deterministic given `roll`.
export class PieceBag {
  private queue: PieceId[] = [];
  constructor(private roll: () => number) {}

  private refill(): void {
    const bag = [...PIECE_IDS];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(this.roll() * (i + 1));
      [bag[i], bag[j]] = [bag[j]!, bag[i]!];
    }
    this.queue.push(...bag);
  }

  next(): PieceId {
    if (this.queue.length === 0) this.refill();
    return this.queue.shift()!;
  }

  peek(n: number): PieceId[] {
    while (this.queue.length < n) this.refill();
    return this.queue.slice(0, n);
  }
}
