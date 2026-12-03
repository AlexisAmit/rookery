// Everything in the scene that is not a sea lion.
import { type Palette, type Sprite, seeded, shape } from './pixel';

export const BALL: Sprite = {
  w: 7,
  h: 7,
  rows: ['..ooo..', '.oRWWo.', 'oRRWUUo', 'oRWWWUo', 'oYWWUUo', '.oYYUo.', '..ooo..'],
};
export const BALL_PAL: Palette = { o: '#2a1d1d', R: '#e84545', W: '#fdfdfd', U: '#3d7de3', Y: '#f4c542' };

// Faces left, so it flies toward a sea lion standing on its left.
export const FISH: Sprite = {
  w: 10,
  h: 5,
  rows: ['..oooo..oo', '.oLLLLooSo', 'oeSSSSSSo.', '.oDDDDooSo', '..oooo..oo'],
};
export const FISH_PAL: Palette = { o: '#1e3a52', L: '#d7ecf7', S: '#94bed6', D: '#6593b2', e: '#0d1b26' };

export const SHADES: Sprite = { w: 7, h: 2, rows: ['ooookkk', '....kgk'] };
export const SHADES_PAL: Palette = { o: '#1a1a1a', k: '#121212', g: '#7fb3e6' };

export const SPARKLE: Sprite = { w: 5, h: 5, rows: ['..y..', '..Y..', 'yYWYy', '..Y..', '..y..'] };
export const SPARKLE_PAL: Palette = { y: '#f7c948', Y: '#ffe27a', W: '#ffffff' };

export const BUOY: Sprite = {
  w: 7,
  h: 12,
  rows: ['...L...', '...o...', '..oRo..', '..oRo..', '.oWWWo.', '.oRRRo.', '.oWWWo.', 'oRRRRRo', 'oWWWWWo', 'oRRRRRo', 'oRRRRRo', '.ooooo.'],
};
export const BUOY_PAL: Palette = { o: '#3a1414', R: '#e24b3b', W: '#fbf4ea', L: '#ffe27a' };

export const CLOUD: Sprite = {
  w: 18,
  h: 6,
  rows: [
    '......WWWW........',
    '....WWWWWWWW.WW...',
    '..WWWWWWWWWWWWWW..',
    '.WWWWWWWWWWWWWWWW.',
    'WWWWWWWWWWWWWWWWWW',
    '.cccccccccccccccc.',
  ],
};
export const CLOUD_PAL: Palette = { W: '#ffffff', c: '#d9edf9' };

export const SUN_PAL: Palette = { c: '#ffe58a', y: '#ffd24d', r: '#ffeaa3' };
export const MOON_PAL: Palette = { c: '#f4f1de', y: '#d9d4b8' };

export const HEART: Sprite = { w: 7, h: 6, rows: ['.oo.oo.', 'oRRoRRo', 'oRRRRRo', '.oRRRo.', '..oRo..', '...o...'] };
export const HEART_PAL: Palette = { o: '#5a1420', R: '#ef5a6f' };

export const SPLASH: Sprite = { w: 9, h: 4, rows: ['.w..w..w.', 'w.w.w.w.w', '.wwwwwww.', 'ccccccccc'] };
export const SPLASH_PAL: Palette = { w: '#ffffff', c: '#bfe7fb' };

export const BARK: Sprite = { w: 4, h: 7, rows: ['...o', '..o.', '....', 'oo..', '....', '..o.', '...o'] };
export const BARK_PAL: Palette = { o: '#10273d' };

/** A crescent moon for night scenes. */
export function moon(radius = 5): Sprite {
  const size = radius * 2 + 1;
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let line = '';
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - radius, y - radius);
      const cut = Math.hypot(x - radius - 3, y - radius + 2);
      line += d <= radius + 0.3 && cut > radius - 0.5 ? (d > radius - 1 ? 'y' : 'c') : '.';
    }
    rows.push(line);
  }
  return { w: size, h: size, rows };
}

export function sun(radius = 5): Sprite {
  const size = radius * 2 + 7;
  const mid = (size - 1) / 2;
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let line = '';
    for (let x = 0; x < size; x++) {
      const dx = x - mid;
      const dy = y - mid;
      const d = Math.hypot(dx, dy);
      const ray = (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)) && d > radius + 1.5 && d < radius + 3.6;
      line += d <= radius - 1.2 ? 'c' : d <= radius + 0.4 ? 'y' : ray ? 'r' : '.';
    }
    rows.push(line);
  }
  return { w: size, h: size, rows };
}

/** A circus hoop seen from the side: a tall ring with red and white stripes. */
export function hoop(w = 9, h = 19): Sprite {
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let line = '';
    for (let x = 0; x < w; x++) {
      const nx = (x - cx) / (cx + 0.5);
      const ny = (y - cy) / (cy + 0.5);
      const d = Math.hypot(nx, ny);
      const ring = d <= 1 && d >= 0.62;
      line += ring ? (Math.floor((y + 1) / 3) % 2 === 0 ? 'R' : 'W') : '.';
    }
    rows.push(line);
  }
  return { w, h, rows };
}
export const HOOP_PAL: Palette = { R: '#e5483a', W: '#fff6e8' };

export const ROCK_PAL: Palette = { o: '#2f2b28', d: '#5a544e', r: '#77706a', R: '#958d85', H: '#b2aaa1', g: '#5e8a4a', G: '#79a85e' };

/**
 * A rock with a mostly flat top. Bottom rows end up under the water.
 * flat (0 to 1) controls how wide the flat part is.
 */
export function rock(w: number, h: number, seed: number, flat = 0.55): Sprite {
  const rand = seeded(seed);
  const raw: number[] = [];
  for (let x = 0; x < w; x++) {
    const u = Math.abs((x / (w - 1)) * 2 - 1);
    const shoulder = Math.max(0, (u - flat) / (1 - flat));
    raw.push(shoulder ** 1.6 * (h - 3) + (rand() - 0.5) * 1.6);
  }
  const top = raw.map((v, i) => Math.round(((raw[i - 1] ?? v) + v * 2 + (raw[i + 1] ?? v)) / 4) + 1);
  const inside = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && y >= top[x];
  const moss = new Set<number>();
  for (let i = 0; i < Math.max(2, Math.floor(w / 12)); i++) moss.add(Math.floor(rand() * w));
  return shape(w, h, inside, (x, y, edge) => {
    if (edge && y !== h - 1) return 'o';
    const depth = y - top[x];
    if (depth <= 1 && [...moss].some((m) => Math.abs(m - x) <= 1)) return depth === 0 ? 'G' : 'g';
    if (depth === 1) return 'H';
    if (depth === 2) return 'R';
    if (x < w * 0.25 || depth > h * 0.55) return 'd';
    return (x * 7 + y * 13) % 11 === 0 ? 'd' : 'r';
  });
}
