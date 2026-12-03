// The colony: everyone who installed rookery. colony.json is rebuilt once a day by the
// rookery repo itself (see colonyJob.ts). Each sea lion reads it and picks its neighbors.
import { fetchText, type GitHub } from './api';
import { log, rawUrl } from './env';
import { hash, seeded } from './render/pixel';
import type { Neighbor } from './render/scene';
import { type Fur, FURS, isFur, isMood, type MoodKind } from './types';

export interface Member {
  login: string;
  repo: string; // owner/name of the repo that runs the workflow
  dir: string; // output-dir inside that repo
  fur?: Fur;
  mood?: MoodKind;
}

export interface ColonyFile {
  updated: string;
  count: number;
  members: Member[];
}

const LOGIN = /^[A-Za-z0-9-]{1,39}$/;
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const DIR = /^[A-Za-z0-9._/-]{1,100}$/;

export function cleanDir(dir: string): string {
  const trimmed = dir.trim().replace(/^\.?\/+/, '').replace(/\/+$/, '');
  return trimmed && DIR.test(trimmed) && !trimmed.split('/').includes('..') ? trimmed : 'rookery';
}

export function parseColony(text: string | null): ColonyFile | null {
  if (!text) return null;
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(raw?.members)) return null;
  const members: Member[] = [];
  for (const m of raw.members) {
    if (!LOGIN.test(m?.login ?? '') || !REPO.test(m?.repo ?? '')) continue;
    members.push({
      login: m.login,
      repo: m.repo,
      dir: cleanDir(typeof m.dir === 'string' ? m.dir : 'rookery'),
      fur: isFur(m.fur) ? m.fur : undefined,
      mood: isMood(m.mood) ? m.mood : undefined,
    });
  }
  return { updated: typeof raw.updated === 'string' ? raw.updated : '', count: members.length, members };
}

/** Mutuals first, then people you follow, then your followers, then everyone else. Reshuffled daily. */
export function rankNeighbors(members: Member[], me: string, following: Set<string>, followers: Set<string>, day: string): Member[] {
  const rand = seeded(hash(`${day}:${me.toLowerCase()}`));
  const tier = (m: Member) => {
    const login = m.login.toLowerCase();
    const a = following.has(login);
    const b = followers.has(login);
    return a && b ? 0 : a ? 1 : b ? 2 : 3;
  };
  return members
    .filter((m) => m.login.toLowerCase() !== me.toLowerCase())
    .map((m) => ({ m, r: rand() }))
    .sort((x, y) => tier(x.m) - tier(y.m) || x.r - y.r)
    .map((x) => x.m);
}

async function logins(gh: GitHub, path: string): Promise<Set<string>> {
  const found = new Set<string>();
  try {
    for (let page = 1; page <= 3; page++) {
      const users = await gh.get<{ login: string }[]>(`${path}?per_page=100&page=${page}`);
      users.forEach((u) => found.add(u.login.toLowerCase()));
      if (users.length < 100) break;
    }
  } catch (err) {
    log.warn(`Could not read ${path}: ${(err as Error).message}`);
  }
  return found;
}

export async function loadColony(gh: GitHub, me: string, url: string, size: number, now: Date): Promise<{ count: number; neighbors: Neighbor[] }> {
  const file = parseColony(await fetchText(url));
  if (!file) {
    log.warn(`Could not load the colony list from ${url}. Showing the rock without neighbors.`);
    return { count: 1, neighbors: [] };
  }
  const listed = file.members.some((m) => m.login.toLowerCase() === me.toLowerCase());
  const count = file.members.length + (listed ? 0 : 1);
  if (size <= 0 || file.members.length === 0) return { count, neighbors: [] };

  const user = encodeURIComponent(me);
  const [following, followers] = await Promise.all([logins(gh, `/users/${user}/following`), logins(gh, `/users/${user}/followers`)]);
  const picked = rankNeighbors(file.members, me, following, followers, now.toISOString().slice(0, 10)).slice(0, size);

  const neighbors = await Promise.all(
    picked.map(async (m): Promise<Neighbor> => {
      let fur = m.fur;
      let mood = m.mood;
      const text = await fetchText(`${rawUrl()}/${m.repo}/HEAD/${m.dir}/state.json`, 5000);
      if (text) {
        try {
          const raw = JSON.parse(text);
          if (isFur(raw.fur)) fur = raw.fur;
          if (isMood(raw.mood)) mood = raw.mood;
        } catch {
          // keep what colony.json said
        }
      }
      return { login: m.login, fur: fur ?? FURS[hash(m.login) % FURS.length], mood: mood ?? 'chill' };
    }),
  );
  return { count, neighbors };
}
