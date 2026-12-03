import type { Activity } from './activity';
import { DAY, HOUR, type State } from './state';
import type { Mood } from './types';

/** How long a visitor's fish keeps the sea lion busy. */
export const FED_FOR = 12 * HOUR;

/**
 * First match wins:
 * fed > release > merged PR > new stars > new followers > deep dive > active > chill > sunbathing > sleeping
 */
export function pickMood(activity: Activity, state: State, now: Date): Mood {
  const t = now.getTime();
  const since = (iso?: string | null) => (iso ? t - Date.parse(iso) : Number.POSITIVE_INFINITY);

  if (state.fish.last && since(state.fish.last.at) < FED_FOR) return { kind: 'fed', user: state.fish.last.user };

  const release = activity.releases[0];
  if (release) return { kind: 'release', tag: release.tag, repo: release.repo };

  if (activity.mergedPRs.length > 0) {
    return { kind: 'merged', n: activity.mergedPRs.length, repo: activity.mergedPRs[0].repo.split('/').pop() };
  }

  if (state.recent.stars && since(state.recent.stars.at) < DAY) return { kind: 'stars', n: state.recent.stars.n };
  if (state.recent.followers && since(state.recent.followers.at) < DAY) return { kind: 'follower', n: state.recent.followers.n };

  const idle = since(activity.lastActiveAt);
  const top = activity.topRepo;
  if (top && idle < 2 * DAY && activity.weekCommits >= 6 && top.count / activity.weekCommits >= 0.7) {
    return { kind: 'diving', repo: top.name, depth: Math.min(1, top.count / 30) };
  }

  if (idle < DAY) return { kind: 'active' };
  if (idle < 3 * DAY) return { kind: 'chill' };
  if (idle < 14 * DAY) return { kind: 'sunbathing' };
  return { kind: 'sleeping' };
}
