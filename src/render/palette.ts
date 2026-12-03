import type { Fur } from '../types';
import type { Palette } from './pixel';

const FUR: Record<Fur, { o: string; s: string; B: string; l: string }> = {
  brown: { o: '#3b2416', s: '#6e4529', B: '#8f5d3b', l: '#b8875e' },
  golden: { o: '#4a3014', s: '#91672f', B: '#b9894a', l: '#dcb479' },
  dark: { o: '#1c1410', s: '#3e2e25', B: '#574236', l: '#7a6150' },
  silver: { o: '#2b2e34', s: '#686c74', B: '#8d929a', l: '#bcc1c8' },
};

export function furPalette(fur: Fur): Palette {
  const f = FUR[fur];
  return { o: f.o, s: f.s, B: f.B, l: f.l, e: '#141414', n: '#1b1b1b', m: '#b03a48', h: '#eadbc4', w: '#ffffff' };
}

export const SKY = ['#5aaee6', '#6fbbec', '#86c8f0', '#9fd5f4', '#b9e1f7'];
export const SEA = { foam: '#eaf8ff', crest: '#9ad6f2', top: '#3c97cc', mid: '#2b7bb0', deep: '#1f6195', abyss: '#174d7a' };
export const INK = '#10273d';
