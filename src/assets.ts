// Sprite loading. Every asset is a folder of per-frame PNGs under /assets.
// We resolve them through Vite's glob so URLs are page-relative and work from
// any base path (see specs/assets.md).

const urls = import.meta.glob('../assets/**/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export type Sheet = HTMLImageElement[];

export interface Assets {
  glimmerfin: Sheet; // forager, 8
  lanternjaw: Sheet; // Lure, 16
  gloamfin: Sheet;   // Listener, 8
  flarefish: Sheet;  // Flarefish, 8
  sonar: Sheet;      // sonar pulse, 8
  flare: Sheet;      // flare bloom, 8
  trench: Sheet;     // trench tiles, 19
}

function loadFolder(name: string, count: number): Promise<Sheet> {
  const imgs: HTMLImageElement[] = [];
  const promises: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    const key = Object.keys(urls).find((k) => k.endsWith(`/${name}/${i}.png`));
    if (!key) throw new Error(`missing asset ${name}/${i}.png`);
    const img = new Image();
    imgs[i] = img;
    promises.push(
      new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error(`failed to load ${name}/${i}.png`));
        img.src = urls[key];
      }),
    );
  }
  return Promise.all(promises).then(() => imgs);
}

export async function loadAssets(): Promise<Assets> {
  const [glimmerfin, lanternjaw, gloamfin, flarefish, sonar, flare, trench] = await Promise.all([
    loadFolder('glimmerfin', 8),
    loadFolder('lanternjaw', 16),
    loadFolder('gloamfin', 8),
    loadFolder('flarefish', 8),
    loadFolder('sonar-pulse', 8),
    loadFolder('flare-bloom', 8),
    loadFolder('trench-walls', 19),
  ]);
  return { glimmerfin, lanternjaw, gloamfin, flarefish, sonar, flare, trench };
}

// Pre-tint the grayscale sonar sheet to a colour by multiply (specs/assets.md).
export function tintSheet(sheet: Sheet, color: [number, number, number]): HTMLCanvasElement[] {
  return sheet.map((img) => {
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
    ctx.fillRect(0, 0, c.width, c.height);
    // restore alpha of the source (multiply keeps it, but be safe)
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(img, 0, 0);
    return c;
  });
}
