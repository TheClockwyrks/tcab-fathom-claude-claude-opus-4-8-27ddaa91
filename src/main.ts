import { Game } from './game';
import { isOpenForForager, isOpen, ROWS, COLS } from './maze';
import { bfsField, tileLOS } from './geometry';
import { loadAssets, tintSheet } from './assets';
import { render, STAGE_W, STAGE_H, RenderAssets } from './render';
import { attachInput } from './input';
import { Audio } from './audio';

async function main() {
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;

  const assets = await loadAssets();
  const rassets: RenderAssets = {
    ...assets,
    sonarCyan: tintSheet(assets.sonar, [94, 242, 255]),
    sonarViolet: tintSheet(assets.sonar, [196, 107, 255]),
  };

  const game = new Game();
  const audio = new Audio();
  attachInput(game, () => audio.start());

  // 'M' toggles mute
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyM') audio.toggleMute(); });

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
  }
  window.addEventListener('resize', resize);
  resize();

  let last = performance.now();
  function frame(now: number) {
    const dt = (now - last) / 1000;
    last = now;

    game.update(dt);
    for (const ev of game.events) audio.cue(ev);
    game.events.length = 0;

    // fit 1280x720 into the canvas, centered (letterbox)
    const scale = Math.min(canvas.width / STAGE_W, canvas.height / STAGE_H);
    const ox = (canvas.width - STAGE_W * scale) / 2;
    const oy = (canvas.height - STAGE_H * scale) / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#03060c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    // clip to stage
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, STAGE_W, STAGE_H);
    ctx.clip();
    render(ctx, game, rassets, now / 1000);
    ctx.restore();

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  (window as any).__game = game; // for verification harness
  (window as any).__openForager = (r: number, c: number) => isOpenForForager(r, c);
  // debug helper: find an open tile around a corner (out of straight LOS) within
  // sonar corridor range, for capturing the sonar/hunt proof clips.
  (window as any).__aroundCorner = (minStep: number, maxStep: number) => {
    const f = game.forager;
    const dist = bfsField([{ r: f.fr, c: f.fc }], isOpen);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (!isOpenForForager(r, c)) continue;
      if (dist[r][c] >= minStep && dist[r][c] <= maxStep && !tileLOS(f.fr, f.fc, r, c)) return { r, c };
    }
    return null;
  };
}

main().catch((err) => {
  console.error(err);
  document.body.innerHTML = `<pre style="color:#e6edf3;padding:20px">Failed to start: ${err?.message || err}</pre>`;
});
