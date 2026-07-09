import {
  COLS, ROWS, TILE, WRAP_ROW, GATE, START, DEN_SLOTS,
  isOpenForForager, isOpenForPredator, isOpen, inDen, isGate,
  tileCenter, MAZE,
} from './maze';
import {
  Dir, DIRS, DIR_LIST, dirEq, opposite, neighbor, moverXY, tileLOS,
  segNearPoint, bfsField,
} from './geometry';

export type State =
  | 'TITLE' | 'HOWTO' | 'DIVE' | 'PLAY' | 'PAUSE' | 'CLEARED' | 'GAMEOVER';

export interface Mover {
  fr: number; fc: number; tr: number; tc: number; t: number; // tile-locked position
  dir: Dir; moving: boolean;
}

export type PredKind = 'lure' | 'listener' | 'flarefish';

export interface Predator extends Mover {
  kind: PredKind;
  hunting: boolean;
  linger: number;       // time remaining hunting after losing the fix
  fixR: number; fixC: number;
  exited: boolean;      // has left the den into the corridors
  released: boolean;    // release timer elapsed
  vel: number;          // Listener dynamic speed
  recovering: number;   // Listener overshoot recovery timer
  tellTimer: number;    // Listener self-pulse cadence / Flarefish flare cadence
  charge: number;       // Flarefish charge-up progress (0 while idle)
  animT: number;
}

export interface Glimpse { // frozen predator sighting from a sonar ping
  kind: PredKind; x: number; y: number; facing: number; life: number; max: number;
}
export interface SonarRing { x: number; y: number; life: number; max: number; range: number; color: 'cyan' | 'violet'; }
export interface FlareFx { x: number; y: number; life: number; max: number; }
export interface Ink { x: number; y: number; life: number; }
export interface Drifter extends Mover { life: number; }

const SIM_HZ = 120;
const SIM_DT = 1 / SIM_HZ;

const FORAGER_SPEED = 128;
const SONAR_CD = 3.5;
const SONAR_MARK = 1.5;
const INK_CD = 8;
const INK_LIFE = 3;
const INK_RADIUS = 80;
const FLARE_RADIUS = 192;
const DRIFTER_INTERVAL = 25;
const DRIFTER_LIFE = 12;

function key(r: number, c: number) { return r * COLS + c; }

export class Game {
  state: State = 'TITLE';
  menuIndex = 0;              // title menu / pause menu / gameover menu
  score = 0;
  lives = 3;
  depth = 1;

  // forager
  forager!: Mover;
  desired: Dir | null = null;
  brightness = 0; // G
  vision = 96;

  // abilities
  sonarCd = 0;
  inkCd = 0;

  // world
  revealed: boolean[][] = [];
  plankton: boolean[][] = [];
  planktonLeft = 0;
  litLevel: Float32Array = new Float32Array(ROWS * COLS); // 0 fog,1 remembered,2 lit (per frame)
  sonarLit: Float32Array = new Float32Array(ROWS * COLS); // fading lit from sonar/flare

  predators: Predator[] = [];
  glimpses: Glimpse[] = [];
  rings: SonarRing[] = [];
  flares: FlareFx[] = [];
  inks: Ink[] = [];
  drifter: Drifter | null = null;
  drifterTimer = 0;

  releaseClock = 0; // time since control resumed
  diveTimer = 0;
  clearedTimer = 0;
  caughtFlash = 0;

  // event flags for audio (consumed by main)
  events: string[] = [];

  distToForager: number[][] = [];
  distToExit: number[][] = [];

  private acc = 0;

  constructor() {
    this.distToExit = bfsField([{ r: 4, c: 17 }], isOpenForPredator);
    this.resetWorldArrays();
  }

  private resetWorldArrays() {
    this.revealed = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
    this.plankton = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  }

  // ---- menu / state entry ----
  startGame() {
    this.score = 0;
    this.lives = 3;
    this.depth = 1;
    this.newTrench(true);
  }

  newTrench(resetFog: boolean) {
    if (resetFog) this.resetWorldArrays();
    // fill plankton
    this.planktonLeft = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const open = MAZE[r][c] === '.';
      const mouth = r === WRAP_ROW && (c === 0 || c === COLS - 1);
      if (open && !inDen(r, c) && !mouth) { this.plankton[r][c] = true; this.planktonLeft++; }
      else this.plankton[r][c] = false;
    }
    this.drifter = null;
    this.drifterTimer = 0;
    this.resetPositions();
    this.state = 'DIVE';
    this.diveTimer = 2.2;
  }

  resetPositions() {
    this.forager = {
      fr: START.r, fc: START.c, tr: START.r, tc: START.c, t: 0,
      dir: DIRS.left, moving: false,
    };
    this.desired = null;
    this.brightness = 0;
    this.sonarCd = 0;
    this.inkCd = 0;
    this.releaseClock = 0;
    this.glimpses = [];
    this.rings = [];
    this.flares = [];
    this.inks = [];
    const kinds: PredKind[] = ['lure', 'listener', 'flarefish'];
    this.predators = kinds.map((kind, i) => {
      const slot = DEN_SLOTS[i];
      return {
        kind, fr: slot.r, fc: slot.c, tr: slot.r, tc: slot.c, t: 0,
        dir: DIRS.up, moving: false, hunting: false, linger: 0, fixR: 0, fixC: 0,
        exited: false, released: false, vel: 120, recovering: 0, tellTimer: 0,
        charge: 0, animT: 0,
      };
    });
  }

  // ---- input ----  tokens: up|down|left|right|space|enter|shift|esc
  press(k: string) {
    const nav = k === 'up' ? -1 : k === 'down' ? 1 : 0;
    const confirm = k === 'enter' || k === 'space';
    if (this.state === 'PLAY') {
      if (k === 'up') this.desired = DIRS.up;
      else if (k === 'down') this.desired = DIRS.down;
      else if (k === 'left') this.desired = DIRS.left;
      else if (k === 'right') this.desired = DIRS.right;
      else if (k === 'space') this.emitSonar();
      else if (k === 'shift') this.dropInk();
      else if (k === 'esc') { this.state = 'PAUSE'; this.menuIndex = 0; }
    } else if (this.state === 'PAUSE') {
      if (nav) this.menuIndex = (this.menuIndex + nav + 3) % 3;
      else if (confirm) this.pauseSelect();
      else if (k === 'esc') this.state = 'PLAY';
    } else if (this.state === 'TITLE') {
      if (nav) this.menuIndex = (this.menuIndex + nav + 2) % 2;
      else if (confirm) { if (this.menuIndex === 0) this.startGame(); else { this.state = 'HOWTO'; } }
    } else if (this.state === 'HOWTO') {
      if (confirm || k === 'esc') this.state = 'TITLE';
    } else if (this.state === 'GAMEOVER') {
      if (nav) this.menuIndex = (this.menuIndex + nav + 2) % 2;
      else if (confirm) { if (this.menuIndex === 0) this.startGame(); else { this.state = 'TITLE'; this.menuIndex = 0; } }
    }
  }

  private pauseSelect() {
    if (this.menuIndex === 0) this.state = 'PLAY';
    else if (this.menuIndex === 1) { this.startGame(); }
    else { this.state = 'TITLE'; this.menuIndex = 0; }
  }

  private emitSonar() {
    if (this.sonarCd > 0) return;
    this.sonarCd = SONAR_CD;
    const E = Math.max(5, 9 - (this.depth - 1));
    const src = { r: this.forager.fr, c: this.forager.fc };
    // flood through open tiles up to E steps
    const dist = bfsField([src], isOpen);
    const flooded: { r: number; c: number }[] = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (dist[r][c] <= E) {
        this.revealed[r][c] = true;
        this.sonarLit[key(r, c)] = 1;
        flooded.push({ r, c });
      }
    }
    // mark predators & drifter within flood
    const set = new Set(flooded.map((f) => key(f.r, f.c)));
    for (const p of this.predators) {
      if (!p.exited) continue;
      if (set.has(key(p.fr, p.fc)) || set.has(key(p.tr, p.tc))) {
        const pos = moverXY(p.fr, p.fc, p.tr, p.tc, p.t);
        this.glimpses.push({ kind: p.kind, x: pos.x, y: pos.y, facing: facing(p.dir), life: SONAR_MARK, max: SONAR_MARK });
        // pinging alerts predators: Listener strongly, others briefly
        if (p.kind === 'listener') { p.hunting = true; p.linger = 5; p.fixR = src.r; p.fixC = src.c; }
        else { p.hunting = true; p.linger = 2; p.fixR = src.r; p.fixC = src.c; }
      }
    }
    // Listener anywhere is pulled hard toward the ping
    for (const p of this.predators) {
      if (p.kind === 'listener' && p.exited) { p.hunting = true; p.linger = 5; p.fixR = src.r; p.fixC = src.c; }
    }
    const c = tileCenter(src.r, src.c);
    this.rings.push({ x: c.x, y: c.y, life: 0.9, max: 0.9, range: E * TILE, color: 'cyan' });
    this.events.push('sonar');
  }

  private dropInk() {
    if (this.inkCd > 0) return;
    this.inkCd = INK_CD;
    const p = moverXY(this.forager.fr, this.forager.fc, this.forager.tr, this.forager.tc, this.forager.t);
    this.inks.push({ x: p.x, y: p.y, life: INK_LIFE });
    this.events.push('ink');
  }

  // ---- main tick ----
  update(dtReal: number) {
    // consume audio events between frames; keep last
    this.acc += Math.min(dtReal, 0.1);
    while (this.acc >= SIM_DT) { this.step(SIM_DT); this.acc -= SIM_DT; }
    this.computeVisibility();
  }

  private step(dt: number) {
    if (this.state === 'DIVE') {
      this.diveTimer -= dt;
      if (this.diveTimer <= 0) { this.state = 'PLAY'; }
      return;
    }
    if (this.state === 'CLEARED') {
      this.clearedTimer -= dt;
      if (this.clearedTimer <= 0) { this.depth++; this.newTrench(true); }
      return;
    }
    if (this.state !== 'PLAY') return;

    this.releaseClock += dt;
    if (this.sonarCd > 0) this.sonarCd = Math.max(0, this.sonarCd - dt);
    if (this.inkCd > 0) this.inkCd = Math.max(0, this.inkCd - dt);
    if (this.caughtFlash > 0) this.caughtFlash -= dt;

    // brightness decay
    this.brightness *= Math.pow(0.5, dt / 0.9);
    if (this.brightness < 0.001) this.brightness = 0;
    this.vision = 96 + 64 * this.brightness;

    // fade sonar/flare lit
    for (let i = 0; i < this.sonarLit.length; i++) {
      if (this.sonarLit[i] > 0) this.sonarLit[i] = Math.max(0, this.sonarLit[i] - dt / SONAR_MARK);
    }

    this.moveForager(dt);
    this.updateDistFields();
    for (const p of this.predators) this.updatePredator(p, dt);
    this.updateDrifter(dt);

    // effects lifetimes
    this.rings = this.rings.filter((r) => (r.life -= dt) > 0);
    this.flares = this.flares.filter((f) => (f.life -= dt) > 0);
    this.inks = this.inks.filter((k) => (k.life -= dt) > 0);
    this.glimpses = this.glimpses.filter((g) => (g.life -= dt) > 0);

    this.checkContact();
  }

  private updateDistFields() {
    this.distToForager = bfsField([{ r: this.forager.fr, c: this.forager.fc }], isOpenForForager);
  }

  // ---------- forager movement ----------
  private moveForager(dt: number) {
    const f = this.forager;
    // reverse instantly
    if (this.desired && f.moving && dirEq(this.desired, opposite(f.dir))) {
      const nf = { r: f.tr, c: f.tc }, nt = { r: f.fr, c: f.fc };
      f.fr = nf.r; f.fc = nf.c; f.tr = nt.r; f.tc = nt.c; f.t = 1 - f.t; f.dir = opposite(f.dir);
    }
    if (!f.moving) {
      // from rest, only start when the player asks (don't drift without input)
      if (!this.desired) return;
      const n = neighbor(f.fr, f.fc, this.desired);
      if (isOpenForForager(n.r, n.c)) { f.tr = n.r; f.tc = n.c; f.dir = this.desired; f.moving = true; f.t = 0; }
      else return;
    }
    let adv = (FORAGER_SPEED * dt) / TILE;
    f.t += adv;
    while (f.t >= 1) {
      f.t -= 1;
      f.fr = f.tr; f.fc = f.tc;
      this.foragerArrive(f.fr, f.fc);
      const d = this.foragerChoose(f.fr, f.fc);
      if (d) { const n = neighbor(f.fr, f.fc, d); f.tr = n.r; f.tc = n.c; f.dir = d; }
      else { f.moving = false; f.t = 0; break; }
    }
  }

  private foragerChoose(r: number, c: number): Dir | null {
    if (this.desired) {
      const n = neighbor(r, c, this.desired);
      if (isOpenForForager(n.r, n.c)) return this.desired;
    }
    const n = neighbor(r, c, this.forager.dir);
    if (isOpenForForager(n.r, n.c)) return this.forager.dir;
    return null;
  }

  private foragerArrive(r: number, c: number) {
    this.revealAround(r, c);
    if (this.plankton[r][c]) {
      this.plankton[r][c] = false;
      this.planktonLeft--;
      this.score += 10;
      this.brightness = Math.min(1, this.brightness + 0.34);
      this.events.push('eat');
      if (this.planktonLeft <= 0) {
        this.score += 500;
        this.state = 'CLEARED';
        this.clearedTimer = 2.2;
        this.events.push('clear');
      }
    }
    if (this.drifter) {
      const d = this.drifter;
      if (d.fr === r && d.fc === c) { this.eatDrifter(); }
    }
  }

  private revealAround(r: number, c: number) {
    for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
      const px = (dr * dr + dc * dc) * TILE * TILE;
      if (px <= 96 * 96 && tileLOS(r, c, rr, cc)) this.revealed[rr][cc] = true;
    }
  }

  private eatDrifter() {
    this.score += 200;
    this.drifter = null;
    this.brightness = Math.min(1, this.brightness + 0.34);
    this.events.push('bonus');
  }

  // ---------- predators ----------
  private updatePredator(p: Predator, dt: number) {
    p.animT += dt;
    // release schedule
    if (!p.released) {
      const rt = p.kind === 'lure' ? 0 : p.kind === 'listener' ? 5 : 10;
      if (this.releaseClock >= rt) p.released = true;
    }
    // tells / sensing
    this.senseAndTell(p, dt);

    // choose speed
    let speed: number;
    const mult = Math.min(1.4, 1 + 0.08 * (this.depth - 1));
    if (p.kind === 'listener') {
      let target: number;
      if (!p.exited) target = 120;
      else if (p.recovering > 0) { target = 90; p.recovering -= dt; }
      else target = p.hunting ? 184 : 120;
      target *= mult;
      const accel = 60;
      if (p.vel < target) p.vel = Math.min(target, p.vel + accel * dt);
      else p.vel = Math.max(target, p.vel - accel * 2.2 * dt);
      speed = p.vel;
    } else {
      speed = 116 * mult;
    }

    this.stepPredator(p, dt, speed);
  }

  private senseAndTell(p: Predator, dt: number) {
    if (p.linger > 0) { p.linger -= dt; if (p.linger <= 0) p.hunting = false; }
    const fpos = moverXY(this.forager.fr, this.forager.fc, this.forager.tr, this.forager.tc, this.forager.t);
    const ppos = moverXY(p.fr, p.fc, p.tr, p.tc, p.t);

    const blinded = (p.kind === 'lure' || p.kind === 'flarefish') && this.isBlinded(ppos, fpos);

    if (p.kind === 'lure') {
      const R = 128 + 192 * this.brightness;
      const d = Math.hypot(fpos.x - ppos.x, fpos.y - ppos.y);
      if (p.exited && !blinded && d <= R && tileLOS(p.fr, p.fc, this.forager.fr, this.forager.fc)) {
        p.hunting = true; p.linger = 2; p.fixR = this.forager.fr; p.fixC = this.forager.fc;
      } else if (blinded) { p.hunting = false; p.linger = 0; }
    } else if (p.kind === 'listener') {
      // close-range hearing
      const d = Math.hypot(fpos.x - ppos.x, fpos.y - ppos.y);
      if (p.exited && d <= 2 * TILE) { p.hunting = true; p.linger = Math.max(p.linger, 1.2); p.fixR = this.forager.fr; p.fixC = this.forager.fc; }
      // periodic self-pulse tell
      p.tellTimer -= dt;
      if (p.exited && p.tellTimer <= 0) {
        p.tellTimer = 3;
        this.rings.push({ x: ppos.x, y: ppos.y, life: 0.9, max: 0.9, range: 3 * TILE, color: 'violet' });
        // brief self-reveal
        const dist = bfsField([{ r: p.fr, c: p.fc }], isOpen);
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
          if (dist[r][c] <= 2) { this.revealed[r][c] = true; this.sonarLit[key(r, c)] = Math.max(this.sonarLit[key(r, c)], 0.7); }
        }
        this.glimpses.push({ kind: p.kind, x: ppos.x, y: ppos.y, facing: facing(p.dir), life: 0.9, max: 0.9 });
        this.events.push('lpulse');
      }
      if (p.hunting) { p.fixR = this.forager.fr; p.fixC = this.forager.fc; }
    } else { // flarefish
      p.tellTimer -= dt;
      if (p.exited && p.charge === 0 && p.tellTimer <= 0) { p.charge = 0.0001; }
      if (p.charge > 0) {
        p.charge += dt;
        if (p.charge >= 0.5 && p.charge - dt < 0.5) {
          // bloom
          this.flares.push({ x: ppos.x, y: ppos.y, life: 1.5, max: 1.5 });
          // reveal radius (LOS)
          this.revealRadius(p.fr, p.fc, FLARE_RADIUS);
          this.events.push('flare');
          // acquire if forager in radius & not blinded
          const d = Math.hypot(fpos.x - ppos.x, fpos.y - ppos.y);
          if (!this.isBlinded(ppos, fpos) && d <= FLARE_RADIUS && tileLOS(p.fr, p.fc, this.forager.fr, this.forager.fc)) {
            p.hunting = true; p.linger = 4; p.fixR = this.forager.fr; p.fixC = this.forager.fc;
          }
        }
        if (p.charge >= 1.5) { p.charge = 0; p.tellTimer = 7; }
      }
      if (blinded) { p.hunting = false; p.linger = 0; }
      if (p.hunting) { p.fixR = this.forager.fr; p.fixC = this.forager.fc; }
    }
  }

  private isBlinded(ppos: { x: number; y: number }, fpos: { x: number; y: number }): boolean {
    for (const ink of this.inks) {
      if (Math.hypot(ppos.x - ink.x, ppos.y - ink.y) <= INK_RADIUS) return true;
      if (segNearPoint(fpos.x, fpos.y, ppos.x, ppos.y, ink.x, ink.y, INK_RADIUS)) return true;
    }
    return false;
  }

  private revealRadius(r0: number, c0: number, rad: number) {
    const tr = Math.ceil(rad / TILE);
    for (let dr = -tr; dr <= tr; dr++) for (let dc = -tr; dc <= tr; dc++) {
      const rr = r0 + dr, cc = c0 + dc;
      if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
      const c = tileCenter(rr, cc), o = tileCenter(r0, c0);
      if (Math.hypot(c.x - o.x, c.y - o.y) <= rad && tileLOS(r0, c0, rr, cc)) {
        this.revealed[rr][cc] = true;
        this.sonarLit[key(rr, cc)] = Math.max(this.sonarLit[key(rr, cc)], 1);
      }
    }
  }

  private stepPredator(p: Predator, dt: number, speed: number) {
    if (!p.moving) {
      const d = this.predChoose(p);
      if (d) { const n = neighbor(p.fr, p.fc, d); p.tr = n.r; p.tc = n.c; p.dir = d; p.moving = true; p.t = 0; }
      else return;
    }
    p.t += (speed * dt) / TILE;
    let guard = 0;
    while (p.t >= 1 && guard++ < 8) {
      p.t -= 1;
      p.fr = p.tr; p.fc = p.tc;
      if (!p.exited && (p.fr <= 4)) p.exited = true; // left the den upward
      const d = this.predChoose(p);
      if (d) { const n = neighbor(p.fr, p.fc, d); p.tr = n.r; p.tc = n.c; p.dir = d; }
      else { p.moving = false; p.t = 0; break; }
    }
  }

  private predOpen(p: Predator, r: number, c: number): boolean {
    if (!p.exited) return isOpenForPredator(r, c);
    // once out, stay in corridors (never re-enter den/gate)
    return isOpenForForager(r, c);
  }

  private predChoose(p: Predator): Dir | null {
    // not released: idle wander inside den
    if (!p.released) {
      const opts = DIR_LIST.filter((d) => { const n = neighbor(p.fr, p.fc, d); return inDen(n.r, n.c) && isOpenForPredator(n.r, n.c); });
      if (!opts.length) return null;
      const rev = opposite(p.dir);
      const nonrev = opts.filter((d) => !dirEq(d, rev));
      const pool = nonrev.length ? nonrev : opts;
      return pool[(Math.random() * pool.length) | 0];
    }
    // released but not yet out: head for the gate/exit
    if (!p.exited) {
      let best: Dir | null = null, bestD = Infinity;
      for (const d of DIR_LIST) {
        const n = neighbor(p.fr, p.fc, d);
        if (!isOpenForPredator(n.r, n.c)) continue;
        const dd = this.distToExit[n.r]?.[n.c] ?? Infinity;
        if (dd < bestD) { bestD = dd; best = d; }
      }
      return best;
    }
    // out: hunt or patrol
    const rev = opposite(p.dir);
    const opts = DIR_LIST.filter((d) => { const n = neighbor(p.fr, p.fc, d); return this.predOpen(p, n.r, n.c) && !isGate(n.r, n.c); });
    if (!opts.length) return null;
    const nonrev = opts.filter((d) => !dirEq(d, rev));
    const pool = nonrev.length ? nonrev : opts;

    if (p.hunting) {
      // greedy toward fix using BFS field to forager (fix ~ forager tile)
      let best: Dir | null = null, bestD = Infinity;
      for (const d of pool) {
        const n = neighbor(p.fr, p.fc, d);
        const dd = this.distToForager[n.r]?.[n.c] ?? Infinity;
        if (dd < bestD) { bestD = dd; best = d; }
      }
      if (best && p.kind === 'listener') {
        // cornering constraint: cannot turn above 130 px/s
        if (!dirEq(best, p.dir) && p.vel > 130) {
          const straight = neighbor(p.fr, p.fc, p.dir);
          if (this.predOpen(p, straight.r, straight.c) && !isGate(straight.r, straight.c)) {
            p.recovering = 0.9; // overshoot: keep straight, slow down
            return p.dir;
          }
        }
      }
      if (best) return best;
    }
    // patrol
    return pool[(Math.random() * pool.length) | 0];
  }

  // ---------- drifter ----------
  private updateDrifter(dt: number) {
    if (this.state !== 'PLAY') return;
    if (!this.drifter) {
      if (this.planktonLeft > 0) {
        this.drifterTimer += dt;
        if (this.drifterTimer >= DRIFTER_INTERVAL) {
          this.drifterTimer = 0;
          this.drifter = { fr: GATE.r, fc: GATE.c, tr: GATE.r, tc: GATE.c, t: 0, dir: DIRS.up, moving: false, life: DRIFTER_LIFE };
        }
      }
      return;
    }
    const d = this.drifter;
    d.life -= dt;
    if (d.life <= 0) { this.drifter = null; return; }
    if (!d.moving) {
      const dir = this.drifterChoose(d);
      if (dir) { const n = neighbor(d.fr, d.fc, dir); d.tr = n.r; d.tc = n.c; d.dir = dir; d.moving = true; d.t = 0; }
      else return;
    }
    d.t += (64 * dt) / TILE;
    let guard = 0;
    while (d.t >= 1 && guard++ < 8) {
      d.t -= 1; d.fr = d.tr; d.fc = d.tc;
      if (this.forager.fr === d.fr && this.forager.fc === d.fc) { this.eatDrifter(); return; }
      const dir = this.drifterChoose(d);
      if (dir) { const n = neighbor(d.fr, d.fc, dir); d.tr = n.r; d.tc = n.c; d.dir = dir; }
      else { d.moving = false; d.t = 0; break; }
    }
  }

  private drifterChoose(d: Drifter): Dir | null {
    const rev = opposite(d.dir);
    const opts = DIR_LIST.filter((dir) => {
      const n = neighbor(d.fr, d.fc, dir);
      const mouth = n.r === WRAP_ROW && (n.c === 0 || n.c === COLS - 1);
      return (isOpenForForager(n.r, n.c) || mouth) && !isGate(n.r, n.c);
    });
    if (!opts.length) return null;
    const nonrev = opts.filter((dir) => !dirEq(dir, rev));
    const pool = nonrev.length ? nonrev : opts;
    return pool[(Math.random() * pool.length) | 0];
  }

  // ---------- contact ----------
  private checkContact() {
    const fp = moverXY(this.forager.fr, this.forager.fc, this.forager.tr, this.forager.tc, this.forager.t);
    for (const p of this.predators) {
      if (!p.exited) continue;
      const pp = moverXY(p.fr, p.fc, p.tr, p.tc, p.t);
      if (Math.hypot(fp.x - pp.x, fp.y - pp.y) < 20) { this.loseLife(); return; }
    }
  }

  private loseLife() {
    this.lives--;
    this.events.push('caught');
    this.caughtFlash = 0.6;
    if (this.lives <= 0) {
      this.state = 'GAMEOVER';
      this.menuIndex = 0;
    } else {
      this.resetPositions();
      this.state = 'DIVE';
      this.diveTimer = 2.2;
    }
  }

  // ---------- visibility (per render frame) ----------
  computeVisibility() {
    const lit = this.litLevel;
    lit.fill(0);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (this.revealed[r][c]) lit[key(r, c)] = 1; // remembered
    }
    if (this.state === 'PLAY' || this.state === 'DIVE' || this.state === 'PAUSE' || this.state === 'CLEARED') {
      // passive light: LOS within vision
      const f = this.forager;
      const V = this.vision;
      const tr = Math.ceil(V / TILE) + 1;
      for (let dr = -tr; dr <= tr; dr++) for (let dc = -tr; dc <= tr; dc++) {
        const rr = f.fr + dr, cc = f.fc + dc;
        if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
        const oc = tileCenter(f.fr, f.fc), tc = tileCenter(rr, cc);
        if (Math.hypot(tc.x - oc.x, tc.y - oc.y) <= V && tileLOS(f.fr, f.fc, rr, cc)) {
          this.revealed[rr][cc] = true;
          lit[key(rr, cc)] = 2;
        }
      }
      // sonar / flare lit
      for (let i = 0; i < this.sonarLit.length; i++) {
        if (this.sonarLit[i] > 0.02) lit[i] = Math.max(lit[i], 1 + this.sonarLit[i]);
      }
    }
  }

  // is a predator currently visible to the player? returns draw mode
  predVisible(p: Predator): { live: boolean; alpha: number } | null {
    if (!p.exited) return null;
    const litHere = Math.max(this.litLevel[key(p.fr, p.fc)], this.litLevel[key(p.tr, p.tc)]);
    if (litHere >= 2) return { live: true, alpha: 1 };
    // sonar/flare lit
    if (litHere > 1) return { live: true, alpha: Math.min(1, litHere - 1) };
    // Lure tell: faint if within 3 tiles & LOS
    if (p.kind === 'lure') {
      const fpos = moverXY(this.forager.fr, this.forager.fc, this.forager.tr, this.forager.tc, this.forager.t);
      const ppos = moverXY(p.fr, p.fc, p.tr, p.tc, p.t);
      if (Math.hypot(fpos.x - ppos.x, fpos.y - ppos.y) <= 3 * TILE && tileLOS(this.forager.fr, this.forager.fc, p.fr, p.fc)) {
        return { live: true, alpha: 0.5 };
      }
    }
    // Flarefish charge-up telegraph
    if (p.kind === 'flarefish' && p.charge > 0) return { live: true, alpha: 0.85 };
    return null;
  }
}

function facing(d: Dir): number {
  if (d.dr > 0) return 0; if (d.dr < 0) return 1; if (d.dc < 0) return 2; return 3;
}
