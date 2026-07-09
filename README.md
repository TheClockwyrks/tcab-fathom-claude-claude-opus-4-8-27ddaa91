# Fathom — Hunt in the Dark

**Fathom** is a bioluminescent deep-sea maze chase that runs entirely in the
browser. You are a small glowing forager threading the flooded corridors of a
pitch-dark trench, grazing drifting **plankton** while three very different
predators hunt you. The trench is dark: you only know what your own light has
touched or what a **sonar** pulse has revealed, so the game is as much about
*sensing* where the danger is as about outrunning it.

Each predator answers to a different signal you give off:

- **The Lure** (amber) hunts your **light**. Eating brightens you and widens its
  reach — go dim, or drop **ink**, to lose it.
- **The Listener** (violet) hunts your **sound**. Ink does nothing; it is faster
  than you but slow to corner, so **juke** it down side passages it overshoots.
- **The Flarefish** (orange) is blind until its **flare** catches you. Leave the
  lit radius before the bloom — or ink it — so it never gets a fix.

Clear every plankton to descend to the next, deeper, faster trench. You have
three lives. Managing what you reveal — light travels straight, sound bends
around corners — is the whole game.

## Controls

| Action | Keys |
| --- | --- |
| Move | Arrow keys, or `W` `A` `S` `D` |
| Sonar pulse | `Space` |
| Ink cloud | `Shift` |
| Pause | `Esc` or `P` |
| Menus / confirm | `↑` `↓` to move, `Enter` or `Space` to select, `Esc` to go back |
| Mute audio | `M` |

## Running it

Requires only Node.js (18+) and npm — no other toolchain.

```sh
npm ci          # install dependencies (uses the committed package-lock.json)
npm run dev     # start the Vite dev server, then open the printed URL
```

## Production build

```sh
npm ci
npm run build   # type-checks, then bundles a static site into dist/
```

The build lands in `dist/` with `index.html` at its root. It is fully static —
no backend, accounts, or network calls — and uses a **relative base path**, so
serving `dist/` as-is from any static file server works at any sub-path. To
preview the production build locally:

```sh
npm run preview
```

## How it works

- **Rendering:** TypeScript + Canvas 2D on a fixed `1280×720` logical stage that
  scales and letterboxes to any window. Sprites (the forager, the three
  predators, the sonar pulse, the flare bloom, and the trench autotiles) are the
  provided art under `assets/`, composited over runtime-drawn light, fog, and
  HUD.
- **Simulation:** a fixed `120 Hz` timestep decoupled from rendering, so tile
  movement and timing are reproducible.
- **Sensing:** a fog-of-war visibility system — line-of-sight passive light, a
  corridor-flooding sonar pulse, and the Flarefish's flare — over a per-trench
  memory of the explored maze.

## Project layout

```
assets/            provided sprite sheets (one PNG per frame)
index.html         entry document
src/
  main.ts          bootstrap, game loop, letterbox fit
  game.ts          state machine, simulation, sensing, predators
  render.ts        all drawing (world, effects, HUD, menus)
  maze.ts          the frozen maze layout + tile helpers
  geometry.ts      movement, wrap, line-of-sight, BFS fields
  assets.ts        sprite loading (page-relative) and sonar tinting
  input.ts         keyboard mapping
  audio.ts         Web Audio synth cues (optional, muteable)
tools/             maze generator and Playwright verification/capture scripts
proof/             captured screenshots and clips (see specs/proof.md)
```

The maze in `src/maze.ts` was produced by `tools/genmaze.mjs` (a symmetric,
braided, fully-connected, one-tile-wide layout with a central den and a wrap
tunnel) and frozen for determinism.
