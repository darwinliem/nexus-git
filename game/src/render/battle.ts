// Cartoon-isometric battle scene. This is purely presentational: it reads the
// deterministic BattleState and never mutates it. All "randomness" (lateral
// spread, bob) is derived from stable soldier ids so replays look identical.

import type { BattleState, Owner, Soldier } from '../sim/battle';
import type { Rect } from './board';
import { SOLDIERS } from '../sim/units';

const TEAM_COLOR: Record<Owner, string> = { A: '#58a6ff', B: '#ff7b72' };

// Stable per-soldier depth in [0,1] for the fake third dimension.
function depthOf(s: Soldier): number {
  return ((s.id * 2654435761) % 1000) / 1000;
}

function laneToX(state: BattleState, rect: Rect, xLane: number): number {
  const m = rect.w * 0.09;
  return rect.x + m + (xLane / state.lane) * (rect.w - 2 * m);
}

function project(state: BattleState, rect: Rect, s: Soldier) {
  const groundTop = rect.y + rect.h * 0.42;
  const groundBot = rect.y + rect.h * 0.86;
  const d = depthOf(s);
  const y = groundTop + d * (groundBot - groundTop);
  const scale = 0.7 + d * 0.6; // nearer rows drawn larger
  return { x: laneToX(state, rect, s.x), y, scale };
}

function drawGround(ctx: CanvasRenderingContext2D, rect: Rect) {
  const g = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
  g.addColorStop(0, '#243b2e');
  g.addColorStop(1, '#1a2b22');
  ctx.fillStyle = g;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  // Iso-ish field: a trapezoid lighter strip suggesting perspective.
  ctx.beginPath();
  ctx.moveTo(rect.x + rect.w * 0.16, rect.y + rect.h * 0.42);
  ctx.lineTo(rect.x + rect.w * 0.84, rect.y + rect.h * 0.42);
  ctx.lineTo(rect.x + rect.w * 0.99, rect.y + rect.h * 0.88);
  ctx.lineTo(rect.x + rect.w * 0.01, rect.y + rect.h * 0.88);
  ctx.closePath();
  ctx.fillStyle = '#2c4a38';
  ctx.fill();
}

function drawCastle(ctx: CanvasRenderingContext2D, cx: number, baseY: number, color: string, hp: number, maxHp: number, flip: boolean) {
  const w = 46;
  const h = 64;
  const x = cx - w / 2;
  const y = baseY - h;
  // Body
  ctx.fillStyle = flip ? '#5b3b3b' : '#3b475b';
  ctx.fillRect(x, y, w, h);
  // Battlements
  ctx.fillStyle = flip ? '#7a4d4d' : '#4d5c7a';
  for (let i = 0; i < 4; i++) ctx.fillRect(x + i * (w / 4), y - 8, w / 4 - 3, 8);
  // Banner
  ctx.fillStyle = color;
  ctx.fillRect(cx - 3, y - 26, 6, 20);
  ctx.beginPath();
  ctx.moveTo(cx + 3, y - 26);
  ctx.lineTo(cx + 20, y - 22);
  ctx.lineTo(cx + 3, y - 16);
  ctx.closePath();
  ctx.fill();
  // HP bar
  const bw = 60;
  const bx = cx - bw / 2;
  const by = y - 42;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(bx - 1, by - 1, bw + 2, 8);
  ctx.fillStyle = '#30363d';
  ctx.fillRect(bx, by, bw, 6);
  ctx.fillStyle = color;
  ctx.fillRect(bx, by, bw * Math.max(0, hp / maxHp), 6);
}

function drawSoldier(ctx: CanvasRenderingContext2D, s: Soldier, px: number, py: number, scale: number) {
  const st = SOLDIERS[s.kind];
  const r = 8 * scale;
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(px, py + r * 0.9, r * 1.1, r * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body (kind color) with team-colored outline
  ctx.beginPath();
  ctx.arc(px, py, r, 0, Math.PI * 2);
  ctx.fillStyle = st.color;
  ctx.fill();
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = TEAM_COLOR[s.owner];
  ctx.stroke();
  // Head
  ctx.beginPath();
  ctx.arc(px, py - r * 0.9, r * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = '#f0e6d2';
  ctx.fill();
  // HP pip
  const bw = r * 2;
  ctx.fillStyle = '#30363d';
  ctx.fillRect(px - bw / 2, py - r * 1.9, bw, 3 * scale);
  ctx.fillStyle = s.hp / s.maxHp > 0.35 ? '#7ee787' : '#f85149';
  ctx.fillRect(px - bw / 2, py - r * 1.9, bw * Math.max(0, s.hp / s.maxHp), 3 * scale);
}

export function drawBattle(ctx: CanvasRenderingContext2D, rect: Rect, state: BattleState) {
  drawGround(ctx, rect);
  const baseY = rect.y + rect.h * 0.84;
  drawCastle(ctx, laneToX(state, rect, 0), baseY, TEAM_COLOR.A, state.castleHp.A, state.maxCastleHp, false);
  drawCastle(ctx, laneToX(state, rect, state.lane), baseY, TEAM_COLOR.B, state.castleHp.B, state.maxCastleHp, true);

  // Painter's order: far soldiers first so near ones overlap correctly.
  const sorted = [...state.soldiers].sort((a, b) => depthOf(a) - depthOf(b));
  for (const s of sorted) {
    const p = project(state, rect, s);
    drawSoldier(ctx, s, p.x, p.y, p.scale);
  }
}
