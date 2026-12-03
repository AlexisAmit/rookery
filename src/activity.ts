import type { GitHub } from './api';
import { log } from './env';
import { DAY } from './state';

export interface Activity {
  login: string;
  found: boolean; // false for organizations or when GitHub could not be reached
  failed: boolean; // true when GitHub did not answer
  followers: number | null;
  stars: number | null;
  streak: number;
  totalContributions: number;
  lastActiveAt: string | null;
  weekCommits: number;
  topRepo: { name: string; count: number } | null;
  mergedPRs: { repo: string; number: number; mergedAt: string }[];
  releases: { repo: string; tag: string; publishedAt: string }[];
}

const QUERY = `query($login: String!, $weekFrom: DateTime!, $now: DateTime!, $prs: String!) {
  user(login: $login) {
    login
    followers { totalCount }
    top: repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: {field: STARGAZERS, direction: DESC}) {
      nodes { stargazerCount }
    }
    recent: repositories(first: 20, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: {field: PUSHED_AT, direction: DESC}) {
      nodes {
        name
        releases(first: 1, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { tagName publishedAt isDraft } }
      }
    }
    year: contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
    week: contributionsCollection(from: $weekFrom, to: $now) {
      commitContributionsByRepository(maxRepositories: 5) {
        repository { name }
        contributions { totalCount }
      }
    }
  }
  prs: search(query: $prs, type: ISSUE, first: 10) {
    nodes { ... on PullRequest { number mergedAt repository { nameWithOwner } } }
  }
}`;

interface QueryResult {
  user: null | {
    login: string;
    followers: { totalCount: number };
    top: { nodes: { stargazerCount: number }[] };
    recent: { nodes: { name: string; releases: { nodes: { tagName: string; publishedAt: string | null; isDraft: boolean }[] } }[] };
    year: { contributionCalendar: { totalContributions: number; weeks: { contributionDays: { date: string; contributionCount: number }[] }[] } };
    week: { commitContributionsByRepository: { repository: { name: string }; contributions: { totalCount: number } }[] };
  };
  prs: { nodes: ({ number?: number; mergedAt?: string; repository?: { nameWithOwner: string } } | null)[] } | null;
}

export function emptyActivity(login: string): Activity {
  return {
    login,
    found: false,
    failed: false,
    followers: null,
    stars: null,
    streak: 0,
    totalContributions: 0,
    lastActiveAt: null,
    weekCommits: 0,
    topRepo: null,
    mergedPRs: [],
    releases: [],
  };
}

/** Days in a row with at least one contribution. Today only counts once it has one. */
export function streakFrom(days: { date: string; count: number }[]): number {
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  let streak = 0;
  while (i >= 0 && days[i].count > 0) {
    streak++;
    i--;
  }
  return streak;
}

const searchDate = (date: Date) => `${date.toISOString().slice(0, 19)}+00:00`;

export async function fetchActivity(gh: GitHub, login: string, now: Date): Promise<Activity> {
  const activity = emptyActivity(login);
  const dayAgo = new Date(now.getTime() - DAY);
  let data: QueryResult | null = null;
  try {
    data = await gh.graphql<QueryResult>(QUERY, {
      login,
      weekFrom: new Date(now.getTime() - 7 * DAY).toISOString(),
      now: now.toISOString(),
      prs: `is:pr is:merged author:${login} merged:>=${searchDate(dayAgo)}`,
    });
  } catch (err) {
    activity.failed = true;
    log.warn(`Could not read activity for ${login}: ${(err as Error).message}`);
  }

  const user = data?.user;
  if (user) {
    activity.found = true;
    activity.followers = user.followers.totalCount;
    activity.stars = user.top.nodes.reduce((sum, repo) => sum + repo.stargazerCount, 0);

    const days = user.year.contributionCalendar.weeks.flatMap((w) => w.contributionDays).map((d) => ({ date: d.date, count: d.contributionCount }));
    activity.totalContributions = user.year.contributionCalendar.totalContributions;
    activity.streak = streakFrom(days);
    const lastDay = [...days].reverse().find((d) => d.count > 0);
    if (lastDay) {
      const noon = Math.min(Date.parse(`${lastDay.date}T12:00:00Z`), now.getTime());
      activity.lastActiveAt = new Date(noon).toISOString();
    }

    const byRepo = user.week.commitContributionsByRepository.map((r) => ({ name: r.repository.name, count: r.contributions.totalCount }));
    activity.weekCommits = byRepo.reduce((sum, r) => sum + r.count, 0);
    activity.topRepo = byRepo.sort((a, b) => b.count - a.count)[0] ?? null;

    for (const repo of user.recent.nodes) {
      const release = repo.releases.nodes[0];
      if (release && !release.isDraft && release.publishedAt && Date.parse(release.publishedAt) >= dayAgo.getTime()) {
        activity.releases.push({ repo: repo.name, tag: release.tagName, publishedAt: release.publishedAt });
      }
    }
    activity.releases.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }

  for (const pr of data?.prs?.nodes ?? []) {
    if (pr?.number && pr.mergedAt && pr.repository) {
      activity.mergedPRs.push({ repo: pr.repository.nameWithOwner, number: pr.number, mergedAt: pr.mergedAt });
    }
  }
  activity.mergedPRs.sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));

  // The events feed has exact times; the calendar only has dates. Use whichever is newer.
  try {
    const events = await gh.get<{ created_at: string }[]>(`/users/${encodeURIComponent(login)}/events/public?per_page=5`);
    const latest = events?.[0]?.created_at;
    if (latest && (!activity.lastActiveAt || Date.parse(latest) > Date.parse(activity.lastActiveAt))) activity.lastActiveAt = latest;
  } catch (err) {
    log.warn(`Could not read recent events: ${(err as Error).message}`);
  }
  return activity;
}
