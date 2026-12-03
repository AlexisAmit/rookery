import { type Fur, type MoodKind, isMood } from './types';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export interface Burst {
  at: string;
  n: number;
}

export interface Feeder {
  n: number;
  at: string;
}

/** Everything the sea lion remembers between runs. Lives next to rookery.svg as state.json. */
export interface State {
  version: 1;
  login: string;
  fur: Fur;
  mood: MoodKind;
  streak: number;
  updatedAt: string;
  seen: { stars: number | null; followers: number | null };
  recent: { stars?: Burst; followers?: Burst };
  fish: {
    total: number;
    last?: { user: string; at: string };
    feeders: Record<string, Feeder>;
    issues: number[];
  };
}

export function emptyState(login: string, fur: Fur): State {
  return {
    version: 1,
    login,
    fur,
    mood: 'chill',
    streak: 0,
    updatedAt: '',
    seen: { stars: null, followers: null },
    recent: {},
    fish: { total: 0, feeders: {}, issues: [] },
  };
}

const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const str = (value: unknown) => (typeof value === 'string' ? value : undefined);
const isDate = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));

function burst(value: any): Burst | undefined {
  if (value && isDate(value.at) && typeof value.n === 'number' && value.n > 0) return { at: value.at, n: value.n };
  return undefined;
}

/** Reads state.json without trusting it: anything malformed falls back to defaults. */
export function parseState(text: string | null, login: string, fur: Fur): State {
  const state = emptyState(login, fur);
  if (!text) return state;
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    return state;
  }
  if (!raw || typeof raw !== 'object') return state;
  if (isMood(raw.mood)) state.mood = raw.mood;
  if (isDate(raw.updatedAt)) state.updatedAt = raw.updatedAt;
  state.streak = num(raw.streak, 0);
  const seen = raw.seen ?? {};
  state.seen.stars = typeof seen.stars === 'number' ? seen.stars : null;
  state.seen.followers = typeof seen.followers === 'number' ? seen.followers : null;
  state.recent.stars = burst(raw.recent?.stars);
  state.recent.followers = burst(raw.recent?.followers);
  const fish = raw.fish ?? {};
  state.fish.total = num(fish.total, 0);
  if (fish.last && str(fish.last.user) && isDate(fish.last.at)) state.fish.last = { user: fish.last.user, at: fish.last.at };
  if (fish.feeders && typeof fish.feeders === 'object') {
    for (const [user, value] of Object.entries<any>(fish.feeders)) {
      if (/^[A-Za-z0-9-]{1,39}$/.test(user) && typeof value?.n === 'number' && isDate(value.at)) {
        state.fish.feeders[user] = { n: value.n, at: value.at };
      }
    }
  }
  if (Array.isArray(fish.issues)) state.fish.issues = fish.issues.filter((n: unknown) => typeof n === 'number').slice(-30);
  return state;
}

export function serializeState(state: State): string {
  const clean = JSON.parse(JSON.stringify(state)); // drops undefined fields
  return `${JSON.stringify(clean, null, 2)}\n`;
}

function bump(seen: number | null, current: number, previous: Burst | undefined, now: Date): Burst | undefined {
  const fresh = previous && now.getTime() - Date.parse(previous.at) < DAY ? previous : undefined;
  if (seen === null || current <= seen) return fresh;
  return { at: now.toISOString(), n: (fresh?.n ?? 0) + (current - seen) };
}

/** Remembers star and follower counts so the next run can tell what is new. */
export function trackCounts(state: State, stars: number | null, followers: number | null, now: Date): void {
  if (stars !== null) {
    state.recent.stars = bump(state.seen.stars, stars, state.recent.stars, now);
    state.seen.stars = stars;
  }
  if (followers !== null) {
    state.recent.followers = bump(state.seen.followers, followers, state.recent.followers, now);
    state.seen.followers = followers;
  }
}

/** Fish issues are the ones the README link opens: the title starts with "rookery". */
export function isFishIssue(title: string): boolean {
  return /^\s*rookery\b/i.test(title);
}

export type FishResult = 'fed' | 'full' | 'repeat';

/** One fish per person per day. Issue numbers are remembered so a re-run never counts twice. */
export function tossFish(state: State, user: string, issue: number, now: Date): FishResult {
  if (state.fish.issues.includes(issue)) return 'repeat';
  const previous = state.fish.feeders[user];
  if (previous && now.getTime() - Date.parse(previous.at) < DAY) return 'full';
  const at = now.toISOString();
  state.fish.total += 1;
  state.fish.last = { user, at };
  state.fish.feeders[user] = { n: (previous?.n ?? 0) + 1, at };
  state.fish.issues = [...state.fish.issues, issue].slice(-30);
  const ranked = topFeeders(state, 50);
  state.fish.feeders = Object.fromEntries(ranked.map((f) => [f.user, { n: f.n, at: f.at }]));
  return 'fed';
}

export function topFeeders(state: State, count: number): { user: string; n: number; at: string }[] {
  return Object.entries(state.fish.feeders)
    .map(([user, f]) => ({ user, n: f.n, at: f.at }))
    .sort((a, b) => b.n - a.n || b.at.localeCompare(a.at))
    .slice(0, count);
}
