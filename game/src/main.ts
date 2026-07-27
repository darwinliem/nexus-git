// App shell: owns the canvas, the fixed-step game loop, pointer/keyboard input
// and the on-canvas HUD. All rules live in src/sim; this file only drives them.

import { createGame, placePiece, rotatePiece, stepGame, type GameState } from './sim/game';
import { createAi, stepAi, type AiController } from './sim/ai';
import { SOLDIERS, SOLDIER_KINDS } from './sim/units';
import { layoutBoard, pointToCell, drawBoard, type Rect } from './render/board';
import { drawBattle } from './render/battle';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const rotateBtn = document.getElementById('rotate') as HTMLButtonElement;
const newGameBtn = document.getElementById('newgame') as HTMLButtonElement;

let state: GameState;
let ai: AiController;
let hover: { x: number; y: number } | null = null;
let seed = Math.floor(Math.random() * 1e9);

function reset() {
  state = createGame(seed);
  ai = createAi(1.4);
}
reset();

// ---- layout ----------------------------------------------------------------
interface Layout {
  battle: Rect;
  board: Rect;
  hud: Rect;
}
function computeLayout(w: number, h: number): Layout {
  const battleH = Math.round(h * 0.44);
  const hudW = Math.min(170, Math.round(w * 0.34));
  return {
    battle: { x: 0, y: 0, w, h: battleH },
    board: { x: 0, y: battleH, w: w - hudW, h: h - battleH },
    hud: { x: w - hudW, y: battleH, w: hudW, h: h - battleH },
  };
}

// ---- HUD -------------------------------------------------------------------
const KIND_LABEL: Record<string, string> = {
  infantry: 'F',
  archer: 'A',
  cavalry: 'C',
  mage: 'M',
  healer: '+',
  tank: 'G',
};

function drawHud(rect: Rect) {
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  const pad = 12;
  let y = rect.y + pad;
  const left = rect.x + pad;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#e6edf3';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('NEXT', left, y);
  y += 18;

  // Next-piece preview with per-node soldier colors.
  const piece = state.players.A.current;
  const cell = 14;
  for (const n of piece.nodes) {
    const px = left + n.cell.x * cell;
    const py = y + n.cell.y * cell;
    ctx.fillStyle = SOLDIERS[n.kind].color;
    ctx.fillRect(px, py, cell - 2, cell - 2);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.font = '9px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(KIND_LABEL[n.kind]!, px + (cell - 2) / 2, py + 2);
    ctx.textAlign = 'left';
  }
  y += cell * 3 + 14;

  // Stats.
  ctx.fillStyle = '#8b949e';
  ctx.font = '11px system-ui';
  const stat = (label: string, val: string) => {
    ctx.fillStyle = '#8b949e';
    ctx.fillText(label, left, y);
    ctx.fillStyle = '#e6edf3';
    ctx.textAlign = 'right';
    ctx.fillText(val, rect.x + rect.w - pad, y);
    ctx.textAlign = 'left';
    y += 16;
  };
  stat('Your castle', String(Math.max(0, Math.ceil(state.battle.castleHp.A))));
  stat('Enemy castle', String(Math.max(0, Math.ceil(state.battle.castleHp.B))));
  stat('Lines', String(state.players.A.linesCleared));
  stat('Army sent', String(state.players.A.soldiersSent));
  y += 8;

  // Roster legend.
  ctx.fillStyle = '#e6edf3';
  ctx.font = '600 12px system-ui';
  ctx.fillText('ROSTER', left, y);
  y += 16;
  ctx.font = '10px system-ui';
  for (const k of SOLDIER_KINDS) {
    const s = SOLDIERS[k];
    ctx.fillStyle = s.color;
    ctx.fillRect(left, y, 10, 10);
    ctx.fillStyle = '#c9d1d9';
    ctx.fillText(`${s.name}`, left + 16, y);
    y += 15;
  }
}

function drawOverlay(w: number, h: number) {
  if (state.status === 'playing') return;
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = state.status === 'won' ? '#7ee787' : '#f85149';
  ctx.font = '700 34px system-ui, sans-serif';
  ctx.fillText(state.status === 'won' ? 'VICTORY' : 'DEFEAT', w / 2, h / 2 - 20);
  ctx.fillStyle = '#e6edf3';
  ctx.font = '15px system-ui';
  ctx.fillText('Tap “New Game” to play again', w / 2, h / 2 + 18);
}

// ---- loop ------------------------------------------------------------------
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  stepAi(state, ai, dt);
  stepGame(state, dt);

  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const L = computeLayout(w, h);

  ctx.clearRect(0, 0, w, h);
  drawBattle(ctx, L.battle, state.battle);
  const bl = layoutBoard(state.players.A.board, L.board);
  drawBoard(ctx, bl, state.players.A.board, state.players.A.current, hover);
  drawHud(L.hud);
  drawOverlay(w, h);

  requestAnimationFrame(frame);
}

// ---- input -----------------------------------------------------------------
function eventCell(ev: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  const px = ev.clientX - r.left;
  const py = ev.clientY - r.top;
  const L = computeLayout(canvas.clientWidth, canvas.clientHeight);
  const bl = layoutBoard(state.players.A.board, L.board);
  return pointToCell(bl, state.players.A.board, px, py);
}

canvas.addEventListener('pointermove', (ev) => {
  hover = eventCell(ev);
});
canvas.addEventListener('pointerleave', () => {
  hover = null;
});
canvas.addEventListener('pointerdown', (ev) => {
  const c = eventCell(ev);
  if (!c) return;
  placePiece(state, 'A', c.x, c.y);
});

rotateBtn.addEventListener('click', () => {
  state.players.A.current = rotatePiece(state.players.A.current);
});
newGameBtn.addEventListener('click', () => {
  seed = Math.floor(Math.random() * 1e9);
  reset();
});
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'r' || ev.key === 'R' || ev.key === ' ') {
    ev.preventDefault();
    state.players.A.current = rotatePiece(state.players.A.current);
  }
});

// ---- hi-dpi sizing ---------------------------------------------------------
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
