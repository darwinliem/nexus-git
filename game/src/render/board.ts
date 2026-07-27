// Flat 2-D renderer for the placement board plus pointer hit-testing. The board
// is intentionally clean/flat to contrast with the isometric battle above it.

import type { Board } from '../sim/board';
import type { ActivePiece } from '../sim/game';
import { canPlace } from '../sim/board';
import { absoluteCells } from '../sim/game';
import { SOLDIERS } from '../sim/units';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoardLayout {
  rect: Rect;
  cell: number;
  ox: number; // pixel origin of grid (centered in rect)
  oy: number;
}

export function layoutBoard(board: Board, rect: Rect): BoardLayout {
  const cell = Math.floor(Math.min(rect.w / board.width, rect.h / board.height));
  const gridW = cell * board.width;
  const gridH = cell * board.height;
  return {
    rect,
    cell,
    ox: rect.x + (rect.w - gridW) / 2,
    oy: rect.y + (rect.h - gridH) / 2,
  };
}

// Which grid cell does a screen point fall on? null if outside the grid.
export function pointToCell(l: BoardLayout, board: Board, px: number, py: number) {
  const gx = Math.floor((px - l.ox) / l.cell);
  const gy = Math.floor((py - l.oy) / l.cell);
  if (gx < 0 || gy < 0 || gx >= board.width || gy >= board.height) return null;
  return { x: gx, y: gy };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCellSprite(
  ctx: CanvasRenderingContext2D,
  l: BoardLayout,
  gx: number,
  gy: number,
  color: string,
  label: string,
  alpha = 1,
) {
  const pad = Math.max(1, Math.floor(l.cell * 0.06));
  const x = l.ox + gx * l.cell + pad;
  const y = l.oy + gy * l.cell + pad;
  const s = l.cell - pad * 2;
  ctx.globalAlpha = alpha;
  roundRect(ctx, x, y, s, s, Math.floor(s * 0.22));
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = alpha * 0.9;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.font = `${Math.floor(s * 0.5)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + s / 2, y + s / 2 + 1);
  ctx.globalAlpha = 1;
}

const KIND_LABEL: Record<string, string> = {
  infantry: 'F',
  archer: 'A',
  cavalry: 'C',
  mage: 'M',
  healer: '+',
  tank: 'G',
};

export function drawBoard(
  ctx: CanvasRenderingContext2D,
  l: BoardLayout,
  board: Board,
  piece: ActivePiece | null,
  hover: { x: number; y: number } | null,
) {
  // Backing panel + grid lines.
  roundRect(ctx, l.ox - 6, l.oy - 6, l.cell * board.width + 12, l.cell * board.height + 12, 10);
  ctx.fillStyle = '#161b22';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= board.width; x++) {
    ctx.beginPath();
    ctx.moveTo(l.ox + x * l.cell, l.oy);
    ctx.lineTo(l.ox + x * l.cell, l.oy + board.height * l.cell);
    ctx.stroke();
  }
  for (let y = 0; y <= board.height; y++) {
    ctx.beginPath();
    ctx.moveTo(l.ox, l.oy + y * l.cell);
    ctx.lineTo(l.ox + board.width * l.cell, l.oy + y * l.cell);
    ctx.stroke();
  }

  // Placed nodes.
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const k = board.grid[y * board.width + x];
      if (k) drawCellSprite(ctx, l, x, y, SOLDIERS[k].color, KIND_LABEL[k]!);
    }
  }

  // Ghost of the active piece under the pointer.
  if (piece && hover) {
    const cells = absoluteCells(piece, hover.x, hover.y);
    const ok = canPlace(board, cells);
    cells.forEach((c, i) => {
      if (c.x < 0 || c.y < 0 || c.x >= board.width || c.y >= board.height) return;
      const kind = piece.nodes[i]!.kind;
      drawCellSprite(ctx, l, c.x, c.y, ok ? SOLDIERS[kind].color : '#f85149', KIND_LABEL[kind]!, ok ? 0.55 : 0.4);
    });
  }
}
