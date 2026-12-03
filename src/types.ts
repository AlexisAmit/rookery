export const MOODS = ['fed', 'release', 'merged', 'stars', 'follower', 'diving', 'active', 'chill', 'sunbathing', 'sleeping'] as const;
export type MoodKind = (typeof MOODS)[number];

export interface Mood {
  kind: MoodKind;
  user?: string; // who tossed the last fish
  n?: number; // how many stars, followers or PRs
  repo?: string; // repo for merged PRs, releases and deep dives
  tag?: string; // release tag
  depth?: number; // 0 to 1, how deep the dive goes
}

export const FURS = ['brown', 'golden', 'dark', 'silver'] as const;
export type Fur = (typeof FURS)[number];

export const LANGS = ['gn', 'en', 'es'] as const;
export type Lang = (typeof LANGS)[number];
export type LangSetting = Lang | 'all';

export function isMood(value: unknown): value is MoodKind {
  return typeof value === 'string' && (MOODS as readonly string[]).includes(value);
}

export function isFur(value: unknown): value is Fur {
  return typeof value === 'string' && (FURS as readonly string[]).includes(value);
}
