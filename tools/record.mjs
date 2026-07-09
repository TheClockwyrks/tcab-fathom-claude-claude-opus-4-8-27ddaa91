// Record the two proof clips with Playwright's native webm recording.
// Usage: node tools/record.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8092, PREFIX = '/runs/clip/build';
const BASE = `http://localhost:${PORT}${PREFIX}/`;
const srv = spawn('node', ['tools/serve.mjs', String(PORT), PREFIX, 'dist'], { stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 600));

const browser = await chromium.launch({ args: ['--no-sandbox'] });
fs.mkdirSync('proof/tmp', { recursive: true });

async function newGame() {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1,
    recordVideo: { dir: 'proof/tmp', size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter'); // DIVE
  await page.waitForTimeout(2600);
  return { ctx, page };
}
const hold = async (page, k, ms) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); };
const freeze = (page) => page.evaluate(() => {
  const g = window.__game, f = g.forager, isOpen = window.__openForager;
  g.desired = null; f.moving = false; f.tr = f.fr; f.tc = f.fc; f.t = 0;
  const dirs = [{ dr: -1, dc: 0 }, { dr: 1, dc: 0 }, { dr: 0, dc: -1 }, { dr: 0, dc: 1 }];
  const w = dirs.find((d) => !isOpen(f.fr + d.dr, f.fc + d.dc)); if (w) f.dir = w;
});

async function save(ctx, page, name) {
  const vpath = await page.video().path();
  await ctx.close(); // finalizes the video
  fs.copyFileSync(vpath, path.join('proof', name));
  console.log('saved', name);
}

// ---------- sonar clip ----------
{
  const { ctx, page } = await newGame();
  await hold(page, 'ArrowLeft', 500);
  await hold(page, 'ArrowUp', 800);
  await hold(page, 'ArrowRight', 400);
  await freeze(page);
  await page.waitForTimeout(200);
  // place a predator around a corner, out of straight LOS, within sonar range
  const placed = await page.evaluate(() => {
    const g = window.__game;
    const spot = window.__aroundCorner(4, 8);
    if (!spot) return null;
    const p = g.predators.find((x) => x.kind === 'listener') || g.predators[0];
    p.released = true; p.exited = true; p.moving = false;
    p.fr = spot.r; p.fc = spot.c; p.tr = spot.r; p.tc = spot.c; p.t = 0;
    return spot;
  });
  console.log('sonar clip: predator around corner at', JSON.stringify(placed));
  await page.waitForTimeout(500);
  await page.keyboard.press('Space'); // ping — floods around the corner, marks predator
  await page.waitForTimeout(350);
  if (process.env.DEBUG_SHOTS) await page.screenshot({ path: 'proof/dbg_sonar.png' });
  await page.waitForTimeout(1650);
  await page.keyboard.press('Space'); // second ping refreshes marks near end
  await page.waitForTimeout(1500);
  await save(ctx, page, 'sonar.webm');
}

// ---------- hunt clip ----------
{
  const { ctx, page } = await newGame();
  // The forager starts on the fully-open bottom corridor. Put the bright forager
  // there, place the Lure a few tiles behind (left), and flee right: the slower
  // Lure chases in line-of-sight along the straightaway, then is shaken by ink.
  await page.evaluate(() => {
    const g = window.__game; const f = g.forager;
    g.brightness = 1;
    const lure = g.predators.find((p) => p.kind === 'lure');
    lure.released = true; lure.exited = true; lure.hunting = true; lure.linger = 4;
    lure.fixR = f.fr; lure.fixC = f.fc;
    lure.fr = f.fr; lure.fc = f.fc - 4; lure.tr = f.fr; lure.tc = f.fc - 4; lure.t = 0;
    lure.dir = { dr: 0, dc: 1 };
  });
  await page.keyboard.down('ArrowRight'); // flee right along the bottom corridor
  await page.waitForTimeout(1400);
  if (process.env.DEBUG_SHOTS) await page.screenshot({ path: 'proof/dbg_hunt_chase.png' });
  await page.waitForTimeout(900);
  // SHAKE: ink blinds the sight-hunting Lure, and going dim shrinks its range
  await page.keyboard.press('ShiftLeft');
  await page.evaluate(() => { window.__game.brightness = 0; });
  if (process.env.DEBUG_SHOTS) await page.screenshot({ path: 'proof/dbg_hunt_ink.png' });
  await page.waitForTimeout(1400);
  await page.keyboard.up('ArrowRight');
  await save(ctx, page, 'hunt.webm');
}

await browser.close();
srv.kill();
fs.rmSync('proof/tmp', { recursive: true, force: true });
console.log('done');
