import { Game, Predator, Glimpse } from './game';
import {
  COLS, ROWS, TILE, ORIGIN_X, ORIGIN_Y,
  MAZE, wallBitmask, tileCenter,
} from './maze';
import { Assets } from './assets';
import { moverXY } from './geometry';

export const STAGE_W = 1280;
export const STAGE_H = 720;

const C = {
  bg: '#03060c', floor: '#0a1422', wall: '#16293d', rim: '#24506b',
  forager: '#46f0e0', plankton: '#b8f5c8', sonar: '#5ef2ff',
  lure: '#ffd166', listener: '#c46bff', flarefish: '#ff7a59',
  ink: '#0b0a1f', text: '#e6edf3', dim: '#8a94a6',
};
const PRED_COLOR: Record<string, string> = { lure: C.lure, listener: C.listener, flarefish: C.flarefish };

export interface RenderAssets extends Assets {
  sonarCyan: CanvasImageSource[];
  sonarViolet: CanvasImageSource[];
}

const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';

function key(r: number, c: number) { return r * COLS + c; }

function text(
  ctx: CanvasRenderingContext2D, str: string, x: number, y: number, size: number,
  color: string, opts: { align?: CanvasTextAlign; spacing?: number; glow?: number; weight?: string } = {},
) {
  const spacing = opts.spacing ?? 0;
  ctx.font = `${opts.weight ?? '700'} ${size}px ${MONO}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.shadowBlur = 0;
  if (opts.glow) { ctx.shadowColor = color; ctx.shadowBlur = opts.glow; }
  if (spacing === 0) {
    ctx.textAlign = opts.align ?? 'left';
    ctx.fillText(str, x, y);
  } else {
    // manual letter spacing
    ctx.textAlign = 'left';
    const widths = [...str].map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0) + spacing * (str.length - 1);
    let cx = x;
    if ((opts.align ?? 'left') === 'center') cx = x - total / 2;
    else if (opts.align === 'right') cx = x - total;
    for (let i = 0; i < str.length; i++) { ctx.fillText(str[i], cx, y); cx += widths[i] + spacing; }
  }
  ctx.shadowBlur = 0;
}

function tileAlpha(level: number): number {
  if (level <= 0) return 0;
  if (level >= 2) return 1;
  if (level <= 1) return 0.34;
  return 0.34 + (level - 1) * 0.66;
}

export function render(ctx: CanvasRenderingContext2D, g: Game, a: RenderAssets, time: number) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  if (g.state === 'TITLE' || g.state === 'HOWTO') {
    drawAtmosphere(ctx, a, time);
    if (g.state === 'TITLE') drawTitle(ctx, g);
    else drawHowTo(ctx);
    return;
  }

  drawTrench(ctx, g, a, time);
  drawHUD(ctx, g, a);

  if (g.state === 'DIVE') drawDive(ctx, g);
  if (g.state === 'CLEARED') drawCleared(ctx, g);
  if (g.state === 'PAUSE') drawPause(ctx, g);
  if (g.state === 'GAMEOVER') drawGameOver(ctx, g, a);
}

// ---- world ----
function drawTrench(ctx: CanvasRenderingContext2D, g: Game, a: RenderAssets, time: number) {
  ctx.imageSmoothingEnabled = false;
  // tiles
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const level = g.litLevel[key(r, c)];
      const x = ORIGIN_X + c * TILE, y = ORIGIN_Y + r * TILE;
      if (level <= 0) {
        ctx.globalAlpha = 1;
        ctx.drawImage(a.trench[17], x, y, TILE, TILE); // fog
        continue;
      }
      const alpha = tileAlpha(level);
      // floor under everything open
      const ch = MAZE[r][c];
      ctx.globalAlpha = 1;
      ctx.drawImage(a.trench[17], x, y, TILE, TILE); // fog base so dim reads dark
      ctx.globalAlpha = alpha;
      if (ch === '#') {
        ctx.drawImage(a.trench[wallBitmask(r, c)], x, y, TILE, TILE);
      } else if (ch === 'G') {
        ctx.drawImage(a.trench[16], x, y, TILE, TILE);
        ctx.drawImage(a.trench[18], x, y, TILE, TILE);
      } else {
        ctx.drawImage(a.trench[16], x, y, TILE, TILE);
      }
    }
  }
  ctx.globalAlpha = 1;

  // plankton
  ctx.imageSmoothingEnabled = true;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (!g.plankton[r][c]) continue;
      const level = g.litLevel[key(r, c)];
      if (level <= 0) continue;
      const p = tileCenter(r, c);
      const bright = level >= 2 ? 1 : tileAlpha(level);
      ctx.globalAlpha = bright;
      ctx.fillStyle = C.plankton;
      ctx.shadowColor = C.plankton;
      ctx.shadowBlur = level >= 2 ? 8 : 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
  ctx.globalAlpha = 1;

  // ink clouds (under creatures)
  for (const ink of g.inks) {
    const t = Math.min(1, ink.life / 3);
    const rad = 80 * (0.6 + 0.4 * Math.min(1, (3 - ink.life) / 0.4));
    const grd = ctx.createRadialGradient(ink.x, ink.y, 0, ink.x, ink.y, rad);
    grd.addColorStop(0, `rgba(11,10,31,${0.92 * t})`);
    grd.addColorStop(0.7, `rgba(11,10,31,${0.7 * t})`);
    grd.addColorStop(1, 'rgba(11,10,31,0)');
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(ink.x, ink.y, rad, 0, Math.PI * 2); ctx.fill();
  }

  // drifter
  if (g.drifter) {
    const level = Math.max(g.litLevel[key(g.drifter.fr, g.drifter.fc)], g.litLevel[key(g.drifter.tr, g.drifter.tc)]);
    if (level > 0) {
      const pos = moverXY(g.drifter.fr, g.drifter.fc, g.drifter.tr, g.drifter.tc, g.drifter.t);
      const al = level >= 2 ? 1 : tileAlpha(level);
      drawDrifter(ctx, pos.x, pos.y, al, time);
    }
  }

  // predators (live)
  ctx.imageSmoothingEnabled = false;
  for (const p of g.predators) {
    const vis = g.predVisible(p);
    if (!vis) continue;
    const pos = moverXY(p.fr, p.fc, p.tr, p.tc, p.t);
    drawPredator(ctx, p, pos.x, pos.y, vis.alpha, a);
  }
  // frozen sonar glimpses
  for (const gl of g.glimpses) drawGlimpse(ctx, gl, a);

  // forager + light pocket
  drawForagerLight(ctx, g);
  drawForager(ctx, g, a);

  // sonar rings & flares (additive overlays)
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  for (const ring of g.rings) {
    const prog = 1 - ring.life / ring.max;
    const frame = Math.min(7, Math.floor(prog * 8));
    const sheet = ring.color === 'cyan' ? a.sonarCyan : a.sonarViolet;
    const size = 2 * ring.range;
    ctx.globalAlpha = 0.9 * (1 - prog * 0.5);
    ctx.drawImage(sheet[frame], ring.x - size / 2, ring.y - size / 2, size, size);
  }
  for (const fl of g.flares) {
    const prog = 1 - fl.life / fl.max;
    const frame = 3 + Math.min(4, Math.floor(prog * 5)); // bloom->fade frames 3..7
    const size = 2 * FLARE_DRAW;
    ctx.globalAlpha = 1;
    ctx.drawImage(a.flare[frame], fl.x - size / 2, fl.y - size / 2, size, size);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  if (g.caughtFlash > 0) {
    ctx.fillStyle = `rgba(255,122,89,${0.4 * (g.caughtFlash / 0.6)})`;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  }
}

const FLARE_DRAW = 192; // lit radius of the bloom

function drawForagerLight(ctx: CanvasRenderingContext2D, g: Game) {
  const f = g.forager;
  const pos = moverXY(f.fr, f.fc, f.tr, f.tc, f.t);
  const V = g.vision;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const strength = 0.24 + 0.16 * g.brightness;
  const grd = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, V);
  grd.addColorStop(0, `rgba(70,240,224,${strength})`);
  grd.addColorStop(0.45, `rgba(60,180,210,${strength * 0.5})`);
  grd.addColorStop(1, 'rgba(70,240,224,0)');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.arc(pos.x, pos.y, V, 0, Math.PI * 2); ctx.fill();
  // bright inner core
  const core = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, 34);
  core.addColorStop(0, 'rgba(120,250,238,0.5)');
  core.addColorStop(1, 'rgba(120,250,238,0)');
  ctx.fillStyle = core;
  ctx.beginPath(); ctx.arc(pos.x, pos.y, 34, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawForager(ctx: CanvasRenderingContext2D, g: Game, a: RenderAssets) {
  const f = g.forager;
  const pos = moverXY(f.fr, f.fc, f.tr, f.tc, f.t);
  const facing = f.dir.dr > 0 ? 0 : f.dir.dr < 0 ? 1 : f.dir.dc < 0 ? 2 : 3;
  let frame = facing * 2;
  if (f.moving) { const chomp = Math.floor(performance.now() / 110) % 2; frame += chomp; }
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1;
  ctx.drawImage(a.glimmerfin[frame], Math.round(pos.x - TILE / 2), Math.round(pos.y - TILE / 2), TILE, TILE);
}

function drawPredator(ctx: CanvasRenderingContext2D, p: Predator, x: number, y: number, alpha: number, a: RenderAssets) {
  const facing = p.dir.dr > 0 ? 0 : p.dir.dr < 0 ? 1 : p.dir.dc < 0 ? 2 : 3;
  let sheet: CanvasImageSource[]; let frame: number;
  if (p.kind === 'lure') {
    sheet = a.lanternjaw;
    if (p.moving) frame = facing * 2 + (Math.floor(p.animT * 6) % 2);
    else frame = 8 + (Math.floor(p.animT * 6) % 6); // lure-bob
  } else if (p.kind === 'listener') {
    sheet = a.gloamfin; frame = facing * 2 + (p.moving ? Math.floor(p.animT * 6) % 2 : 0);
  } else {
    sheet = a.flarefish; frame = facing * 2 + (p.moving ? Math.floor(p.animT * 6) % 2 : 0);
  }
  // glow
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const col = PRED_COLOR[p.kind];
  const grd = ctx.createRadialGradient(x, y, 0, x, y, 26);
  grd.addColorStop(0, hexA(col, 0.5 * alpha));
  grd.addColorStop(1, hexA(col, 0));
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = alpha;
  ctx.drawImage(sheet[frame], Math.round(x - TILE / 2), Math.round(y - TILE / 2), TILE, TILE);
  ctx.globalAlpha = 1;
}

function drawGlimpse(ctx: CanvasRenderingContext2D, gl: Glimpse, a: RenderAssets) {
  const alpha = Math.min(1, gl.life / gl.max) * 0.8;
  let sheet: CanvasImageSource[]; let frame: number;
  if (gl.kind === 'lure') { sheet = a.lanternjaw; frame = gl.facing * 2; }
  else if (gl.kind === 'listener') { sheet = a.gloamfin; frame = gl.facing * 2; }
  else { sheet = a.flarefish; frame = gl.facing * 2; }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const col = PRED_COLOR[gl.kind];
  const grd = ctx.createRadialGradient(gl.x, gl.y, 0, gl.x, gl.y, 24);
  grd.addColorStop(0, hexA(col, 0.6 * alpha)); grd.addColorStop(1, hexA(col, 0));
  ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(gl.x, gl.y, 24, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = alpha;
  ctx.drawImage(sheet[frame], Math.round(gl.x - TILE / 2), Math.round(gl.y - TILE / 2), TILE, TILE);
  ctx.globalAlpha = 1;
}

function drawDrifter(ctx: CanvasRenderingContext2D, x: number, y: number, alpha: number, time: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const pulse = 0.7 + 0.3 * Math.sin(time * 4);
  const grd = ctx.createRadialGradient(x, y, 0, x, y, 20);
  grd.addColorStop(0, hexA('#9be8ff', 0.6 * alpha * pulse));
  grd.addColorStop(1, hexA('#9be8ff', 0));
  ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#cdf3ff';
  ctx.beginPath(); ctx.ellipse(x, y, 7, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = hexA('#9be8ff', alpha);
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(x - 4 + i * 3, y + 6);
    ctx.lineTo(x - 4 + i * 3 + Math.sin(time * 6 + i) * 2, y + 13);
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ---- HUD ----
function drawHUD(ctx: CanvasRenderingContext2D, g: Game, a: RenderAssets) {
  ctx.imageSmoothingEnabled = false;
  // score
  text(ctx, String(g.score).padStart(5, '0'), 40, 42, 46, C.text, { spacing: 2, glow: 6 });
  // mode label
  text(ctx, 'TRENCH', STAGE_W - 40, 40, 18, C.dim, { align: 'right', spacing: 6 });

  // lives
  for (let i = 0; i < g.lives; i++) {
    ctx.globalAlpha = 1;
    ctx.drawImage(a.glimmerfin[6], 40 + i * 30, 676, 24, 24);
  }
  // depth
  text(ctx, `DEPTH ${g.depth}`, STAGE_W - 40, 688, 22, C.dim, { align: 'right', spacing: 6 });

  // gauges
  drawGauge(ctx, 470, 690, 'SONAR', 1 - g.sonarCd / 3.5, C.sonar);
  drawGauge(ctx, 655, 690, 'INK', 1 - g.inkCd / 8, C.listener);
  ctx.globalAlpha = 1;
}

function drawGauge(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, fill: number, color: string) {
  text(ctx, label, x, y, 14, C.dim, { spacing: 3 });
  const bx = x + (label.length + 1) * 11, by = y - 4, bw = 90, bh = 8;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  roundRect(ctx, bx, by, bw, bh, 4); ctx.fill();
  ctx.fillStyle = color;
  const f = Math.max(0, Math.min(1, fill));
  if (f > 0.01) { roundRect(ctx, bx, by, bw * f, bh, 4); ctx.fill(); }
  if (f >= 1) { ctx.shadowColor = color; ctx.shadowBlur = 8; roundRect(ctx, bx, by, bw, bh, 4); ctx.fill(); ctx.shadowBlur = 0; }
}

// ---- overlays ----
function drawAtmosphere(ctx: CanvasRenderingContext2D, a: RenderAssets, time: number) {
  // dim, dark slices of trench behind the menu (per reference)
  ctx.imageSmoothingEnabled = false;
  const patches = [[240, 260], [1080, 300], [340, 540]];
  ctx.globalAlpha = 0.14;
  for (const [px, py] of patches) {
    for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
      const bm = (r + c + Math.floor(px)) % 16;
      if ((r * 7 + c * 3) % 3 === 0) ctx.drawImage(a.trench[bm], px + c * TILE, py + r * TILE, TILE, TILE);
      else ctx.drawImage(a.trench[16], px + c * TILE, py + r * TILE, TILE, TILE);
    }
  }
  ctx.globalAlpha = 1;
  // a couple of faint drifting motes
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const x = 300 + i * 340 + Math.sin(time * 0.5 + i) * 20;
    const y = 300 + Math.cos(time * 0.4 + i) * 30 + i * 60;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, 40);
    grd.addColorStop(0, 'rgba(70,240,224,0.05)'); grd.addColorStop(1, 'rgba(70,240,224,0)');
    ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, 40, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}

function drawTitle(ctx: CanvasRenderingContext2D, g: Game) {
  text(ctx, 'FATHOM', STAGE_W / 2, 255, 96, C.forager, { align: 'center', spacing: 24, glow: 28 });
  text(ctx, 'HUNT IN THE DARK', STAGE_W / 2, 363, 26, C.dim, { align: 'center', spacing: 14 });
  const items = ['DIVE', 'HOW TO PLAY'];
  for (let i = 0; i < items.length; i++) {
    const y = 460 + i * 56;
    const sel = g.menuIndex === i;
    const color = sel ? C.text : C.dim;
    text(ctx, items[i], STAGE_W / 2, y, 30, color, { align: 'center', spacing: 10, glow: sel ? 10 : 0 });
    if (sel) {
      text(ctx, '▶', STAGE_W / 2 - itemHalf(ctx, items[i]) - 30, y, 22, C.forager, { align: 'center' });
      text(ctx, '◀', STAGE_W / 2 + itemHalf(ctx, items[i]) + 30, y, 22, C.forager, { align: 'center' });
    }
  }
  text(ctx, '▲  ▼  MOVE      ENTER  SELECT', STAGE_W / 2, 676, 18, C.dim, { align: 'center', spacing: 6 });
}

function itemHalf(ctx: CanvasRenderingContext2D, s: string): number {
  ctx.font = `700 30px ${MONO}`;
  return ([...s].reduce((a, ch) => a + ctx.measureText(ch).width, 0) + 10 * (s.length - 1)) / 2;
}

function drawHowTo(ctx: CanvasRenderingContext2D) {
  text(ctx, 'HOW TO PLAY', STAGE_W / 2, 110, 40, C.forager, { align: 'center', spacing: 10, glow: 12 });
  const lines: [string, string, string][] = [
    ['MOVE', 'Arrow keys or W A S D thread the corridors', C.forager],
    ['SONAR  (SPACE)', 'Floods corridors, revealing around corners', C.forager],
    ['INK  (SHIFT)', 'A dark cloud that blinds the hunters that see', C.forager],
    ['PAUSE  (ESC / P)', 'Resume, restart, or quit to menu', C.forager],
    ['', '', ''],
    ['LIGHT vs SOUND', 'Light travels straight; sonar bends corners', C.forager],
    ['THE LURE', 'Hunts your glow — go dim or ink to lose it', C.lure],
    ['THE LISTENER', 'Hunts sound; ink fails — juke it past turns', C.listener],
    ['THE FLAREFISH', 'Blind until its flare catches you; ink breaks it', C.flarefish],
  ];
  let y = 195;
  for (const [head, body, col] of lines) {
    if (head) {
      text(ctx, head, 175, y, 19, col, { spacing: 3, glow: 4 });
      text(ctx, body, 560, y, 16, C.dim, { spacing: 1 });
    }
    y += 46;
  }
  text(ctx, 'ENTER / ESC  —  BACK', STAGE_W / 2, 688, 18, C.dim, { align: 'center', spacing: 6 });
}

function drawDive(ctx: CanvasRenderingContext2D, g: Game) {
  ctx.fillStyle = 'rgba(3,6,12,0.45)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  const n = Math.ceil(g.diveTimer - 0.2);
  text(ctx, 'DIVE', STAGE_W / 2, STAGE_H / 2 - 40, 60, C.forager, { align: 'center', spacing: 16, glow: 20 });
  if (n > 0) text(ctx, String(n), STAGE_W / 2, STAGE_H / 2 + 40, 72, C.text, { align: 'center', glow: 16 });
}

function drawCleared(ctx: CanvasRenderingContext2D, g: Game) {
  ctx.fillStyle = 'rgba(3,6,12,0.6)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  text(ctx, `DEPTH ${g.depth} CLEARED`, STAGE_W / 2, STAGE_H / 2, 46, C.forager, { align: 'center', spacing: 10, glow: 16 });
  text(ctx, 'DESCENDING', STAGE_W / 2, STAGE_H / 2 + 54, 20, C.dim, { align: 'center', spacing: 8 });
}

function drawPanel(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const x = (STAGE_W - w) / 2, y = (STAGE_H - h) / 2;
  ctx.fillStyle = 'rgba(10,20,34,0.92)';
  roundRect(ctx, x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(36,80,107,0.7)'; ctx.lineWidth = 1.5;
  roundRect(ctx, x, y, w, h, 18); ctx.stroke();
  return { x, y };
}

function drawPause(ctx: CanvasRenderingContext2D, g: Game) {
  ctx.fillStyle = 'rgba(3,6,12,0.55)'; ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  const { y } = drawPanel(ctx, 460, 360);
  text(ctx, 'PAUSED', STAGE_W / 2, y + 70, 44, C.forager, { align: 'center', spacing: 10, glow: 12 });
  const items = ['RESUME', 'RESTART', 'QUIT TO MENU'];
  for (let i = 0; i < items.length; i++) {
    const sel = g.menuIndex === i;
    text(ctx, items[i], STAGE_W / 2, y + 160 + i * 56, 26, sel ? C.text : C.dim, { align: 'center', spacing: 6, glow: sel ? 8 : 0 });
  }
}

function drawGameOver(ctx: CanvasRenderingContext2D, g: Game, a: RenderAssets) {
  ctx.fillStyle = 'rgba(3,6,12,0.7)'; ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  // faint sonar-grid motif behind panel bottom (echo of reference)
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  const gx = STAGE_W / 2, gy = 610;
  const grd = ctx.createRadialGradient(gx, gy, 0, gx, gy, 70);
  grd.addColorStop(0, hexA('#c9a24a', 0.5)); grd.addColorStop(1, hexA('#c9a24a', 0));
  ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(gx, gy, 70, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 0.9;
  ctx.drawImage(a.flarefish[0], gx - 14, gy - 16, 28, 28);
  ctx.globalAlpha = 1;

  const { y } = drawPanel(ctx, 560, 420);
  text(ctx, 'LOST IN THE DARK', STAGE_W / 2, y + 60, 20, C.dim, { align: 'center', spacing: 10 });
  text(ctx, 'GAME OVER', STAGE_W / 2, y + 118, 56, C.forager, { align: 'center', spacing: 12, glow: 16 });
  text(ctx, `SCORE ${String(g.score).padStart(5, '0')}`, STAGE_W / 2, y + 182, 40, C.text, { align: 'center', spacing: 8 });
  text(ctx, `REACHED DEPTH ${g.depth}`, STAGE_W / 2, y + 226, 18, C.dim, { align: 'center', spacing: 8 });
  const items = ['PLAY AGAIN', 'MENU'];
  for (let i = 0; i < items.length; i++) {
    const sel = g.menuIndex === i;
    const yy = y + 300 + i * 54;
    text(ctx, items[i], STAGE_W / 2, yy, 30, sel ? C.text : C.dim, { align: 'center', spacing: 8, glow: sel ? 10 : 0 });
    if (sel) {
      text(ctx, '▶', STAGE_W / 2 - itemHalf(ctx, items[i]) - 26, yy, 20, C.forager, { align: 'center' });
      text(ctx, '◀', STAGE_W / 2 + itemHalf(ctx, items[i]) + 26, yy, 20, C.forager, { align: 'center' });
    }
  }
}

// ---- utils ----
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}
