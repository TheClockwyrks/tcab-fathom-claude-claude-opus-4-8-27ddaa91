import {
  COLS, ROWS, TILE, ORIGIN_X, WRAP_ROW,
  tileCenter, isWall,
} from './maze';

export interface Dir { dr: number; dc: number; }
export const DIRS = {
  up: { dr: -1, dc: 0 },
  down: { dr: 1, dc: 0 },
  left: { dr: 0, dc: -1 },
  right: { dr: 0, dc: 1 },
} as const;
export const DIR_LIST: Dir[] = [DIRS.up, DIRS.down, DIRS.left, DIRS.right];

export function dirEq(a: Dir | null, b: Dir | null): boolean {
  return !!a && !!b && a.dr === b.dr && a.dc === b.dc;
}
export function opposite(a: Dir): Dir {
  return { dr: -a.dr, dc: -a.dc };
}

// facing index: 0 down, 1 up, 2 left, 3 right (matches sprite frame pairs).
export function facingIndex(d: Dir): number {
  if (d.dr > 0) return 0;
  if (d.dr < 0) return 1;
  if (d.dc < 0) return 2;
  return 3;
}

// Neighbour tile with horizontal wrap at WRAP_ROW. Returns null-ish out of bounds.
export function neighbor(r: number, c: number, d: Dir): { r: number; c: number } {
  let nr = r + d.dr, nc = c + d.dc;
  if (nc < 0) nc = r === WRAP_ROW ? COLS - 1 : -1;
  else if (nc >= COLS) nc = r === WRAP_ROW ? 0 : COLS;
  return { r: nr, c: nc };
}

// Continuous position for a mover between from-tile and to-tile, wrap-aware.
export function moverXY(
  fr: number, fc: number, tr: number, tc: number, t: number,
): { x: number; y: number } {
  const from = tileCenter(fr, fc);
  const to = tileCenter(tr, tc);
  const isWrap = Math.abs(fc - tc) > 1;
  if (isWrap) {
    const y = from.y;
    const s = t * TILE;
    const rightEdge = ORIGIN_X + COLS * TILE; // 1216
    if (fc === 0 && tc === COLS - 1) {
      // moving left off the left edge, reappearing on the right
      const x = s <= TILE / 2 ? from.x - s : rightEdge - (s - TILE / 2);
      return { x, y };
    } else {
      // moving right off the right edge, reappearing on the left
      const x = s <= TILE / 2 ? from.x + s : ORIGIN_X + (s - TILE / 2);
      return { x, y };
    }
  }
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

// Raycast line-of-sight between two tiles: blocked if a wall lies strictly
// between them. The target tile may itself be a wall (you see the near face).
export function tileLOS(r0: number, c0: number, r1: number, c1: number): boolean {
  const a = tileCenter(r0, c0);
  const b = tileCenter(r1, c1);
  const dx = b.x - a.x, dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / 6));
  for (let i = 1; i < steps; i++) {
    const x = a.x + (dx * i) / steps;
    const y = a.y + (dy * i) / steps;
    const c = Math.floor((x - ORIGIN_X) / TILE);
    const r = Math.floor((y - 80) / TILE);
    if (r === r1 && c === c1) continue;
    if (r === r0 && c === c0) continue;
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false;
    if (isWall(r, c)) return false;
  }
  return true;
}

// Does the segment p0->p1 pass within `rad` of point q? (for ink line blocking)
export function segNearPoint(
  x0: number, y0: number, x1: number, y1: number, qx: number, qy: number, rad: number,
): boolean {
  const vx = x1 - x0, vy = y1 - y0;
  const wx = qx - x0, wy = qy - y0;
  const len2 = vx * vx + vy * vy || 1;
  let tproj = (wx * vx + wy * vy) / len2;
  tproj = Math.max(0, Math.min(1, tproj));
  const px = x0 + vx * tproj, py = y0 + vy * tproj;
  return Math.hypot(px - qx, py - qy) <= rad;
}

// BFS distance field from a set of source tiles over `passable` tiles (wrap-aware).
export function bfsField(
  sources: { r: number; c: number }[],
  passable: (r: number, c: number) => boolean,
): number[][] {
  const dist: number[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(Infinity));
  const q: { r: number; c: number }[] = [];
  for (const s of sources) {
    if (passable(s.r, s.c)) { dist[s.r][s.c] = 0; q.push(s); }
  }
  let head = 0;
  while (head < q.length) {
    const { r, c } = q[head++];
    const d = dist[r][c] + 1;
    for (const dir of DIR_LIST) {
      const n = neighbor(r, c, dir);
      if (n.c < 0 || n.c >= COLS || n.r < 0 || n.r >= ROWS) continue;
      if (!passable(n.r, n.c)) continue;
      if (d < dist[n.r][n.c]) { dist[n.r][n.c] = d; q.push(n); }
    }
  }
  return dist;
}
