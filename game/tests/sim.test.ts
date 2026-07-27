import { describe, it, expect } from 'vitest';
import { createRng } from '../src/sim/rng';
import { PieceBag, PIECE_IDS } from '../src/sim/tetromino';
import { createBoard, place, clearLines, canPlace } from '../src/sim/board';
import { createBattle, spawnSoldier, stepBattle, checkWinner } from '../src/sim/battle';
import {
  createGame,
  placePiece,
  stepGame,
  rotatePiece,
  absoluteCells,
  DEFAULT_CONFIG,
} from '../src/sim/game';
import { createAi, stepAi } from '../src/sim/ai';

describe('rng', () => {
  it('is reproducible for a given seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 5 }, () => a.next());
    const seqB = Array.from({ length: 5 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('diverges for different seeds', () => {
    const a = createRng(1).next();
    const b = createRng(2).next();
    expect(a).not.toEqual(b);
  });
});

describe('piece bag', () => {
  it('emits every piece once per 7-bag', () => {
    const bag = new PieceBag(() => createRng(7).next());
    const drawn = Array.from({ length: 7 }, () => bag.next());
    expect(new Set(drawn).size).toBe(PIECE_IDS.length);
  });

  it('exposes a stable peek', () => {
    const r = createRng(9);
    const bag = new PieceBag(() => r.next());
    expect(bag.peek(3)).toHaveLength(3);
  });
});

describe('board clears', () => {
  it('clears a full row and hatches one soldier per node', () => {
    const b = createBoard(4, 4);
    for (let x = 0; x < 4; x++) place(b, [{ x, y: 3 }], ['infantry']);
    const res = clearLines(b);
    expect(res.rows).toEqual([3]);
    expect(res.spawned).toHaveLength(4);
    expect(b.grid.every((c) => c === null)).toBe(true);
  });

  it('clears a full column', () => {
    const b = createBoard(4, 4);
    for (let y = 0; y < 4; y++) place(b, [{ x: 0, y }], ['archer']);
    const res = clearLines(b);
    expect(res.cols).toEqual([0]);
    expect(res.spawned).toEqual(['archer', 'archer', 'archer', 'archer']);
  });

  it('counts an intersecting cell only once', () => {
    const b = createBoard(3, 3);
    // Fill the whole 3x3 board: 3 rows + 3 cols all clear, 9 unique nodes.
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) place(b, [{ x, y }], ['infantry']);
    const res = clearLines(b);
    expect(res.rows).toEqual([0, 1, 2]);
    expect(res.cols).toEqual([0, 1, 2]);
    expect(res.spawned).toHaveLength(9);
  });

  it('rejects out-of-bounds and overlapping placements', () => {
    const b = createBoard(3, 3);
    place(b, [{ x: 1, y: 1 }], ['tank']);
    expect(canPlace(b, [{ x: 1, y: 1 }])).toBe(false);
    expect(canPlace(b, [{ x: 3, y: 0 }])).toBe(false);
    expect(canPlace(b, [{ x: 0, y: 0 }])).toBe(true);
  });
});

describe('battle', () => {
  it('a lone soldier eventually razes the enemy castle', () => {
    const bs = createBattle(40, 100);
    spawnSoldier(bs, 'A', 'cavalry');
    for (let i = 0; i < 2000 && checkWinner(bs) === null; i++) stepBattle(bs, 1 / 30);
    expect(checkWinner(bs)).toBe('A');
    expect(bs.castleHp.B).toBeLessThanOrEqual(0);
  });

  it('opposing armies trade damage', () => {
    const bs = createBattle(20, 500);
    spawnSoldier(bs, 'A', 'infantry');
    spawnSoldier(bs, 'B', 'infantry');
    const before = bs.soldiers.map((s) => s.hp);
    for (let i = 0; i < 60; i++) stepBattle(bs, 1 / 30);
    const totalHpNow = bs.soldiers.reduce((s, x) => s + x.hp, 0);
    expect(totalHpNow).toBeLessThan(before[0]! + before[1]!);
  });

  it('is deterministic for identical inputs', () => {
    const run = () => {
      const bs = createBattle(60, 200);
      spawnSoldier(bs, 'A', 'archer');
      spawnSoldier(bs, 'A', 'mage');
      spawnSoldier(bs, 'B', 'cavalry');
      spawnSoldier(bs, 'B', 'tank');
      for (let i = 0; i < 300; i++) stepBattle(bs, 1 / 30);
      return { hp: bs.castleHp, n: bs.soldiers.length };
    };
    expect(run()).toEqual(run());
  });
});

describe('game orchestration', () => {
  it('rotating a piece preserves its four soldier nodes', () => {
    const g = createGame(123);
    const before = g.players.A.current.nodes.map((n) => n.kind).sort();
    const rotated = rotatePiece(g.players.A.current);
    const after = rotated.nodes.map((n) => n.kind).sort();
    expect(after).toEqual(before);
    expect(rotated.nodes).toHaveLength(4);
  });

  it('placing a clearing line spawns soldiers into the battle', () => {
    const g = createGame(5, { ...DEFAULT_CONFIG, boardW: 4, boardH: 4 });
    // Manually fill row 3 except two cells, then drop a piece to complete it.
    const b = g.players.A.board;
    b.grid[b.width * 3 + 0] = 'infantry';
    b.grid[b.width * 3 + 1] = 'infantry';
    // Force a horizontal I-piece-like current by overwriting nodes.
    g.players.A.current = {
      id: 'I',
      nodes: [
        { cell: { x: 0, y: 0 }, kind: 'archer' },
        { cell: { x: 1, y: 0 }, kind: 'archer' },
      ],
    };
    const res = placePiece(g, 'A', 2, 3);
    expect(res.ok).toBe(true);
    expect(res.linesCleared).toBeGreaterThanOrEqual(1);
    expect(g.battle.soldiers.length).toBeGreaterThan(0);
  });

  it('produces identical outcomes from the same seed (AI vs AI)', () => {
    const play = () => {
      const g = createGame(999);
      const ai1 = createAi(0.5);
      const ai2 = createAi(0.5);
      for (let i = 0; i < 1200 && g.status === 'playing'; i++) {
        stepAi(g, ai1, 1 / 30);
        // second bot drives player A via a mirrored controller
        driveA(g, ai2, 1 / 30);
        stepGame(g, 1 / 30);
      }
      return { status: g.status, hp: g.battle.castleHp, elapsed: g.elapsed };
    };
    expect(play()).toEqual(play());
  });
});

// Minimal helper: run the same greedy logic for player A so the determinism
// test exercises both boards.
function driveA(g: ReturnType<typeof createGame>, ai: ReturnType<typeof createAi>, dt: number) {
  if (g.status !== 'playing') return;
  ai.cooldown -= dt;
  if (ai.cooldown > 0) return;
  ai.cooldown = ai.interval;
  const p = g.players.A;
  const shape = p.current.nodes.map((n) => n.cell);
  const maxX = Math.max(...shape.map((c) => c.x));
  for (let ox = 0; ox + maxX < p.board.width; ox++) {
    const cells = absoluteCells(p.current, ox, 0);
    // Drop to the lowest valid oy.
    let placed = false;
    for (let oy = p.board.height; oy >= 0; oy--) {
      const c = absoluteCells(p.current, ox, oy);
      if (c.every((cc) => cc.y < p.board.height && p.board.grid[cc.y * p.board.width + cc.x] === null && cc.x < p.board.width)) {
        if (placePiece(g, 'A', ox, oy).ok) {
          placed = true;
          break;
        }
      }
    }
    if (placed) break;
    void cells;
  }
}
