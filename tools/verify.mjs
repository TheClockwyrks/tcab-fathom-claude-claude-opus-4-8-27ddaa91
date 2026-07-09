// Load the built game from a sub-path, check for errors/404s, drive it, and
// capture screenshots. Usage: node tools/verify.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const PORT = 8091, PREFIX = '/runs/abc123/build';
const BASE = `http://localhost:${PORT}${PREFIX}/`;

const srv = spawn('node', ['tools/serve.mjs', String(PORT), PREFIX, 'dist'], { stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 600));

const errors = [], failed = [];
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => failed.push(r.url() + ' ' + r.failure()?.errorText));
page.on('response', (r) => { if (r.status() >= 400) failed.push(r.url() + ' -> ' + r.status()); });

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
fs.mkdirSync('proof', { recursive: true });
await page.screenshot({ path: 'proof/title.png' });
console.log('captured title');

// helpers
const press = async (k, times = 1, delay = 60) => {
  for (let i = 0; i < times; i++) { await page.keyboard.press(k); await page.waitForTimeout(delay); }
};
const hold = async (k, ms) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); };

// state probe
const gstate = async () => page.evaluate(() => window.__game?.state);
const gget = async (fn) => page.evaluate(fn);

// start game (DIVE selected)
await press('Enter');
await page.waitForTimeout(2600); // dive countdown

// drive around a bit to explore, then ping sonar to reveal a pocket
console.log('state after start:', await gstate());
await hold('ArrowLeft', 500);
await hold('ArrowUp', 900);
await hold('ArrowRight', 600);
await hold('ArrowUp', 600);
// freeze the forager on a tile so line-of-sight is stable for the shot:
// face it into a wall so it cannot resume moving.
await page.evaluate(() => {
  const g = window.__game; const f = g.forager; const isOpen = window.__openForager;
  g.desired = null; f.moving = false; f.tr = f.fr; f.tc = f.fc; f.t = 0;
  const dirs = [{ dr: -1, dc: 0 }, { dr: 1, dc: 0 }, { dr: 0, dc: -1 }, { dr: 0, dc: 1 }];
  const wallDir = dirs.find((d) => !isOpen(f.fr + d.dr, f.fc + d.dc));
  if (wallDir) f.dir = wallDir;
});
await page.waitForTimeout(120);
await press('Space'); // ping — reveals the pocket / around corners
await page.waitForTimeout(120);
// place the Lure two tiles away in a lit, open, line-of-sight corridor
await page.evaluate(() => {
  const g = window.__game; const f = g.forager;
  const isOpen = window.__openForager;
  const lure = g.predators.find((p) => p.kind === 'lure');
  lure.released = true; lure.exited = true; lure.moving = false;
  const dirs = [{ dr: 0, dc: -1 }, { dr: 0, dc: 1 }, { dr: -1, dc: 0 }, { dr: 1, dc: 0 }];
  let placed = null;
  for (const d of dirs) if (isOpen(f.fr + d.dr, f.fc + d.dc) && isOpen(f.fr + 2 * d.dr, f.fc + 2 * d.dc)) { placed = [f.fr + 2 * d.dr, f.fc + 2 * d.dc, d]; break; }
  if (!placed) for (const d of dirs) if (isOpen(f.fr + d.dr, f.fc + d.dc)) { placed = [f.fr + d.dr, f.fc + d.dc, d]; break; }
  if (placed) {
    const [r, c, d] = placed;
    lure.fr = r; lure.fc = c; lure.tr = r; lure.tc = c; lure.t = 0;
    lure.dir = { dr: -d.dr, dc: -d.dc };
  }
});
await page.waitForTimeout(60);
const vis = await page.evaluate(() => {
  const g = window.__game; const f = g.forager;
  const lure = g.predators.find((p) => p.kind === 'lure');
  return {
    forager: [f.fr, f.fc], lure: [lure.fr, lure.fc],
    litAtLure: g.litLevel[lure.fr * 36 + lure.fc],
    preds: g.predators.map((p) => ({ kind: p.kind, exited: p.exited, vis: !!g.predVisible(p) })),
  };
});
console.log('probe:', JSON.stringify(vis));
await page.screenshot({ path: 'proof/gameplay.png' });
console.log('captured gameplay; planktonLeft=', await gget(() => window.__game.planktonLeft), 'state=', await gstate());

// force a real game over: last life, then guaranteed contact while in PLAY
await page.evaluate(() => { const g = window.__game; g.lives = 1; g.state = 'PLAY'; g.diveTimer = 0; });
for (let i = 0; i < 40 && (await gstate()) !== 'GAMEOVER'; i++) {
  await page.evaluate(() => {
    const g = window.__game; if (g.state !== 'PLAY') { g.state = 'PLAY'; g.diveTimer = 0; }
    const p = g.predators[0]; p.exited = true; p.released = true;
    p.fr = g.forager.fr; p.fc = g.forager.fc; p.tr = g.forager.tr; p.tc = g.forager.tc; p.t = g.forager.t;
  });
  await page.waitForTimeout(40);
}
await page.waitForTimeout(700); // let the caught flash fade
await page.screenshot({ path: 'proof/game-over.png' });
console.log('captured game-over; state=', await gstate());

console.log('\nCONSOLE ERRORS:', errors.length);
errors.slice(0, 20).forEach((e) => console.log('  ', e));
console.log('FAILED REQUESTS:', failed.length);
failed.slice(0, 20).forEach((f) => console.log('  ', f));

await browser.close();
srv.kill();
process.exit(errors.length || failed.length ? 1 : 0);
