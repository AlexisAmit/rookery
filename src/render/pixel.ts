export interface Sprite {
  w: number;
  h: number;
  rows: readonly string[];
}

export type Palette = Readonly<Record<string, string | undefined>>;

/**
 * Turns a sprite into SVG: one <path> per color, each horizontal run of pixels is one
 * rectangle. (x, y) is the top-left corner in scene pixels. flip mirrors it horizontally.
 */
export function drawSprite(sprite: Sprite, palette: Palette, x = 0, y = 0, flip = false): string {
  const runs = new Map<string, string[]>();
  for (let row = 0; row < sprite.h; row++) {
    const line = sprite.rows[row] ?? '';
    let col = 0;
    while (col < sprite.w) {
      const ch = line[col] ?? '.';
      let end = col + 1;
      while (end < sprite.w && (line[end] ?? '.') === ch) end++;
      const color = palette[ch];
      if (color) {
        const len = end - col;
        const px = flip ? sprite.w - end : col;
        const list = runs.get(color) ?? [];
        list.push(`M${x + px} ${y + row}h${len}v1h-${len}z`);
        runs.set(color, list);
      }
      col = end;
    }
  }
  return [...runs].map(([color, d]) => `<path fill="${color}" d="${d.join('')}"/>`).join('');
}

/** Small deterministic random generator, so the same input always draws the same scene. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Builds a sprite from a fill test, outlining the edge pixels and shading top and left. */
export function shape(w: number, h: number, inside: (x: number, y: number) => boolean, pick: (x: number, y: number, edge: boolean) => string): Sprite {
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let line = '';
    for (let x = 0; x < w; x++) {
      if (!inside(x, y)) {
        line += '.';
        continue;
      }
      const edge = !inside(x + 1, y) || !inside(x - 1, y) || !inside(x, y + 1) || !inside(x, y - 1);
      line += pick(x, y, edge);
    }
    rows.push(line);
  }
  return { w, h, rows };
}
