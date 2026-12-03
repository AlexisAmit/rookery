const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Counts what a reader sees as characters, so letters like g̃ count once. */
export function graphemes(text: string): number {
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

/** Monospace estimate: every character is about 0.6 of the font size wide. */
export function textWidth(text: string, size: number): number {
  return graphemes(text) * size * 0.6;
}

export function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
