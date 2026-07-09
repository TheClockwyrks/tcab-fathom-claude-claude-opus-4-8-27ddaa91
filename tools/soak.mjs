// Longer soak: play with input for a while, assert no errors, and check that the
// core systems tick (predators release & hunt, plankton drops). Also grabs the
// how-to and pause screens for review. Usage: node tools/soak.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = 8093, PREFIX = '/x/y/build';
const BASE = `http://localhost:${PORT}${PREFIX}/`;
const srv = spawn('node', ['tools/serve.mjs', String(PORT), PREFIX, 'dist'], { stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 600));

const errors = [];
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);

// how-to screen
await page.keyboard.press('ArrowDown'); // select HOW TO PLAY
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/howto.png' });
await page.keyboard.press('Escape'); // back to menu
await page.keyboard.press('ArrowUp'); // DIVE
await page.keyboard.press('Enter');
await page.waitForTimeout(2600);

// play with pseudo-random directional input for ~18s
const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const start = Date.now();
let pinged = 0, inked = 0;
while (Date.now() - start < 18000) {
  const k = keys[(rnd() * 4) | 0];
  await page.keyboard.down(k);
  await page.waitForTimeout(250 + rnd() * 400);
  await page.keyboard.up(k);
  if (rnd() < 0.25) { await page.keyboard.press('Space'); pinged++; }
  if (rnd() < 0.12) { await page.keyboard.press('ShiftLeft'); inked++; }
}
const snap = await page.evaluate(() => {
  const g = window.__game;
  return {
    state: g.state, score: g.score, lives: g.lives, depth: g.depth,
    planktonLeft: g.planktonLeft,
    predExited: g.predators.map((p) => p.exited),
    anyHunting: g.predators.some((p) => p.hunting),
  };
});
console.log('after soak:', JSON.stringify(snap), 'pings', pinged, 'inks', inked);

// pause screen
if (snap.state === 'PLAY') {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.screenshot({ path: '/tmp/pause.png' });
}

// resize sanity: shrink & grow, ensure it still renders without throwing
for (const [w, h] of [[640, 360], [1920, 1080], [900, 900]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(200);
}

console.log('CONSOLE ERRORS:', errors.length);
errors.slice(0, 10).forEach((e) => console.log('  ', e));
await browser.close();
srv.kill();
process.exit(errors.length ? 1 : 0);
