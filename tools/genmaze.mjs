// Fathom maze generator.
// Produces a 36x18 tile maze satisfying the constraints in specs/playfield.md:
//  - 1-wide corridors, no 2x2 open blocks (den exempt)
//  - left/right mirror symmetric (center columns 17/18 exempt for the den gate)
//  - fully connected, no dead ends (den exempt)
//  - solid border except one horizontal wrap tunnel
//  - a central den with a single top gate
// Run: node tools/genmaze.mjs [seed]
// It prints the maze and, when valid, a JS constant to paste into src/maze.ts.

const W = 36, H = 18;

// --- deterministic RNG ---
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function build(seed) {
  const rnd = mulberry32(seed);
  const g = Array.from({ length: H }, () => Array(W).fill('#'));
  const open = (r, c) => { if (r >= 0 && r < H && c >= 0 && c < W) g[r][c] = '.'; };
  const wall = (r, c) => { if (r >= 0 && r < H && c >= 0 && c < W) g[r][c] = '#'; };
  const isOpen = (r, c) => r >= 0 && r < H && c >= 0 && c < W && g[r][c] !== '#';

  // Left-half cell lattice. Cells sit at even columns 2..16 and even rows 2..16.
  const cellCols = [2, 4, 6, 8, 10, 12, 14, 16];
  const cellRows = [2, 4, 6, 8, 10, 12, 14, 16];
  const nc = cellCols.length, nr = cellRows.length;

  // recursive backtracker over left cells
  const visited = Array.from({ length: nr }, () => Array(nc).fill(false));
  const stack = [[0, 0]];
  visited[0][0] = true;
  open(cellRows[0], cellCols[0]);
  while (stack.length) {
    const [ri, ci] = stack[stack.length - 1];
    const nbrs = [];
    if (ri > 0 && !visited[ri - 1][ci]) nbrs.push([ri - 1, ci]);
    if (ri < nr - 1 && !visited[ri + 1][ci]) nbrs.push([ri + 1, ci]);
    if (ci > 0 && !visited[ri][ci - 1]) nbrs.push([ri, ci - 1]);
    if (ci < nc - 1 && !visited[ri][ci + 1]) nbrs.push([ri, ci + 1]);
    if (!nbrs.length) { stack.pop(); continue; }
    const [nri, nci] = nbrs[(rnd() * nbrs.length) | 0];
    visited[nri][nci] = true;
    // carve cell and the wall tile between
    open(cellRows[nri], cellCols[nci]);
    open((cellRows[ri] + cellRows[nri]) / 2, (cellCols[ci] + cellCols[nci]) / 2);
    stack.push([nri, nci]);
  }

  // Braid: remove dead-end cells by opening an extra passage.
  for (let ri = 0; ri < nr; ri++) for (let ci = 0; ci < nc; ci++) {
    const r = cellRows[ri], c = cellCols[ci];
    const dirs = [];
    if (isOpen(r - 1, c)) dirs.push('N'); if (isOpen(r + 1, c)) dirs.push('S');
    if (isOpen(r, c - 1)) dirs.push('W'); if (isOpen(r, c + 1)) dirs.push('E');
    if (dirs.length <= 1) {
      const cand = [];
      if (ri > 0) cand.push([r - 1, c]); if (ri < nr - 1) cand.push([r + 1, c]);
      if (ci > 0) cand.push([r, c - 1]); if (ci < nc - 1) cand.push([r, c + 1]);
      const closed = cand.filter(([pr, pc]) => !isOpen(pr, pc));
      const pick = (closed.length ? closed : cand)[(rnd() * (closed.length ? closed.length : cand.length)) | 0];
      if (pick) open(pick[0], pick[1]);
    }
  }

  // Mirror left (cols 0..17) to right (cols 18..35).
  for (let r = 0; r < H; r++) for (let c = 18; c < W; c++) g[r][c] = g[r][35 - c];

  // Center crossings so the two halves connect (open cols 17,18 at spread rows).
  for (const r of [2, 8, 16]) { open(r, 17); open(r, 18); }

  // --- Den: central chamber, cols 15..20 rows 7..9, ring wall, single top gate at col 17 ---
  const denRows = [7, 8, 9], denCols = [15, 16, 17, 18, 19, 20];
  // ring walls
  for (let c = 14; c <= 21; c++) { wall(6, c); wall(10, c); }
  for (let r = 7; r <= 9; r++) { wall(r, 14); wall(r, 21); }
  // interior
  for (const r of denRows) for (const c of denCols) open(r, c);
  // gate + vertical exit corridor at col 17 up to a cell row
  g[6][17] = 'G';
  open(5, 17); open(4, 17);
  // keep col 18 (mirror of 17) walled along the exit so the exit stays 1-wide
  wall(5, 18); wall(4, 18); wall(5, 16); wall(6, 16); wall(6, 18);
  wall(3, 17); // cap so exit joins row4 cell lane only sideways

  // Wrap tunnel at row 12 (a cell row): pierce both edges, connect inward.
  const wrapRow = 12;
  for (let c = 0; c <= 2; c++) { open(wrapRow, c); open(wrapRow, 35 - c); }

  return g;
}

// --- repair passes ---
function neighborsOpen(g, r, c) {
  let n = 0; const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of dirs) {
    let rr = r + dr, cc = c + dc;
    if (cc < 0) cc = 35; if (cc > 35) cc = 0; // wrap
    if (rr >= 0 && rr < H && g[rr][cc] !== '#') n++;
  }
  return n;
}
function inDen(r, c) { return r >= 6 && r <= 10 && c >= 14 && c <= 21; }

function repair(g) {
  const isW = (r, c) => r >= 0 && r < H && c >= 0 && c < W && g[r][c] === '#';
  const isO = (r, c) => r >= 0 && r < H && c >= 0 && c < W && g[r][c] !== '#';
  const open = (r, c) => { g[r][c] = '.'; g[r][35 - c] = g[r][35 - c] === 'G' ? 'G' : '.'; };
  const wall = (r, c) => { g[r][c] = '#'; if (g[r][35 - c] !== 'G') g[r][35 - c] = '#'; };
  for (let iter = 0; iter < 200; iter++) {
    let changed = false;
    // kill 2x2 open blocks (outside den)
    for (let r = 0; r < H - 1; r++) for (let c = 0; c < W - 1; c++) {
      if (inDen(r, c) || inDen(r + 1, c + 1)) continue;
      if (isO(r, c) && isO(r + 1, c) && isO(r, c + 1) && isO(r + 1, c + 1)) {
        // wall the corner (and its mirror) that keeps others alive; prefer bottom-right
        wall(r + 1, c + 1); changed = true;
      }
    }
    // kill dead ends (outside den + not tunnel mouths): open a wall neighbor
    for (let r = 1; r < H - 1; r++) for (let c = 0; c < W; c++) {
      if (g[r][c] === '#' || inDen(r, c)) continue;
      if (c === 0 || c === 35) continue; // tunnel mouths handled by wrap
      if (neighborsOpen(g, r, c) <= 1) {
        const cand = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]
          .filter(([pr, pc]) => pr > 0 && pr < H - 1 && pc > 0 && pc < W - 1 && isW(pr, pc) && !inDen(pr, pc));
        if (cand.length) { const [pr, pc] = cand[0]; open(pr, pc); changed = true; }
        else { wall(r, c); changed = true; } // give up: seal the stub
      }
    }
    if (!changed) break;
  }
}

// --- validation ---
function validate(g) {
  const errs = [];
  const isO = (r, c) => r >= 0 && r < H && c >= 0 && c < W && g[r][c] !== '#';
  // symmetry (exempt center cols 17,18 which carry the single gate/exit)
  for (let r = 0; r < H; r++) for (let c = 0; c < 17; c++) {
    const a = g[r][c] === '#' ? '#' : '.', b = g[r][35 - c] === '#' ? '#' : '.';
    if (a !== b) errs.push(`asym r${r} c${c}`);
  }
  // 2x2 open (den exempt)
  for (let r = 0; r < H - 1; r++) for (let c = 0; c < W - 1; c++) {
    if (inDen(r, c) || inDen(r + 1, c + 1)) continue;
    if (isO(r, c) && isO(r + 1, c) && isO(r, c + 1) && isO(r + 1, c + 1)) errs.push(`2x2 r${r} c${c}`);
  }
  // dead ends (den exempt, tunnel mouths exempt)
  for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) {
    if (!isO(r, c) || inDen(r, c)) continue;
    if (neighborsOpen(g, r, c) <= 1) errs.push(`dead r${r} c${c}`);
  }
  // border solid except wrap row 12
  for (let c = 0; c < W; c++) { if (isO(0, c)) errs.push(`border top c${c}`); if (isO(H - 1, c)) errs.push(`border bot c${c}`); }
  for (let r = 0; r < H; r++) { if (r !== 12) { if (isO(r, 0)) errs.push(`border left r${r}`); if (isO(r, 35)) errs.push(`border right r${r}`); } }
  // connectivity of all open tiles (with wrap)
  const seen = Array.from({ length: H }, () => Array(W).fill(false));
  let start = null;
  for (let r = 0; r < H && !start; r++) for (let c = 0; c < W; c++) if (isO(r, c)) { start = [r, c]; break; }
  const st = [start]; seen[start[0]][start[1]] = true; let count = 1;
  while (st.length) {
    const [r, c] = st.pop();
    const nb = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
    if (c === 0) nb.push([r, 35]); if (c === 35) nb.push([r, 0]);
    for (let [rr, cc] of nb) {
      if (rr < 0 || rr >= H || cc < 0 || cc >= W) continue;
      if (isO(rr, cc) && !seen[rr][cc]) { seen[rr][cc] = true; count++; st.push([rr, cc]); }
    }
  }
  let total = 0;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (isO(r, c)) total++;
  if (count !== total) errs.push(`disconnected ${count}/${total}`);
  return errs;
}

function render(g) { return g.map(row => row.join('')).join('\n'); }
function openCount(g) { let n = 0; for (const row of g) for (const t of row) if (t !== '#') n++; return n; }

const argSeed = process.argv[2] ? parseInt(process.argv[2]) : null;
let best = null;
const seeds = argSeed !== null ? [argSeed] : Array.from({ length: 4000 }, (_, i) => i + 1);
for (const s of seeds) {
  const g = build(s);
  repair(g);
  const errs = validate(g);
  const oc = openCount(g);
  if (errs.length === 0) {
    if (!best || oc > best.oc) best = { s, g, oc };
    if (argSeed !== null) break;
  }
}
if (!best) { console.log('NO VALID MAZE FOUND'); process.exit(1); }
console.log(`seed=${best.s} open=${best.oc}/${(W - 2) * (H - 2)}`);
console.log(render(best.g));
console.log('\n--- JS ---');
console.log('export const MAZE = [');
console.log(best.g.map(row => `  ${JSON.stringify(row.join(''))},`).join('\n'));
console.log('];');
