// Runs once a day in the rookery repo itself: finds every workflow that uses the action
// through code search and writes colony.json. No server needed.
import { fetchText, type GitHub, sleep } from './api';
import { cleanDir, type ColonyFile, type Member, parseColony } from './colony';
import { log, rawUrl } from './env';
import { isFur, isMood } from './types';

interface SearchItem {
  path: string;
  repository: { full_name: string; name: string; owner: { login: string } };
}

// Code search allows about 10 requests a minute. Tests shorten the pause.
const PAUSE = Number(process.env.ROOKERY_SEARCH_PAUSE_MS ?? 7000);

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Checks that a workflow really uses the action, and reads its colony and output-dir settings. */
export function inspectWorkflow(text: string, actionRepo: string): { optOut: boolean; dir: string } | null {
  if (!new RegExp(`uses:\\s*['"]?${escapeRe(actionRepo)}@`, 'i').test(text)) return null;
  const optOut = /^\s*colony:\s*['"]?(false|no|off)['"]?\s*(#.*)?$/im.test(text);
  const dir = text.match(/^\s*output-dir:\s*['"]?([^'"\s#]+)['"]?\s*(#.*)?$/im)?.[1] ?? 'rookery';
  return { optOut, dir: cleanDir(dir) };
}

async function search(gh: GitHub, query: string): Promise<{ items: SearchItem[]; incomplete: boolean }> {
  const items: SearchItem[] = [];
  let incomplete = false;
  for (let page = 1; page <= 10; page++) {
    const res = await gh.get<{ items: SearchItem[]; incomplete_results: boolean }>(`/search/code?q=${encodeURIComponent(query)}&per_page=100&page=${page}`);
    items.push(...res.items);
    incomplete ||= res.incomplete_results;
    if (res.items.length < 100) break;
    await sleep(PAUSE);
  }
  return { items, incomplete };
}

export async function rebuildColony(gh: GitHub, searchGh: GitHub, actionRepo: string, previous: ColonyFile | null, now: Date): Promise<ColonyFile | null> {
  const found = new Map<string, Set<string>>(); // repo full name to workflow paths
  let incomplete = false;
  const queries = [`"${actionRepo}" path:.github/workflows`, `${actionRepo.split('/').join(' ')} path:.github/workflows`];
  const errors: string[] = [];
  for (const [i, query] of queries.entries()) {
    if (i > 0) await sleep(PAUSE);
    try {
      const res = await search(searchGh, query);
      incomplete ||= res.incomplete;
      for (const item of res.items) {
        const paths = found.get(item.repository.full_name) ?? new Set<string>();
        paths.add(item.path);
        found.set(item.repository.full_name, paths);
      }
    } catch (err) {
      errors.push((err as Error).message);
      log.warn(`Code search for ${query} failed: ${(err as Error).message}`);
    }
  }
  if (errors.length === queries.length) {
    const status = errors.some((e) => /\((401|403)\)/.test(e))
      ? ' If the token is the problem, add a fine-grained personal access token (no extra permissions) as the ROOKERY_SEARCH_TOKEN secret.'
      : '';
    throw new Error(`Code search failed.${status} ${errors[0]}`);
  }

  const members = new Map<string, Member>();
  for (const [full, paths] of found) {
    if (full.toLowerCase() === actionRepo.toLowerCase()) continue;
    const [owner, name] = full.split('/');
    let member: Member | null = null;
    let optedOut = false;
    for (const path of paths) {
      const text = await fetchText(`${rawUrl()}/${full}/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`);
      const info = text ? inspectWorkflow(text, actionRepo) : null;
      if (!info) continue;
      if (info.optOut) optedOut = true;
      member = { login: owner, repo: full, dir: info.dir };
    }
    if (!member || optedOut) continue;
    const existing = members.get(owner.toLowerCase());
    // a profile repo (name equals owner) wins over any other repo of the same person
    if (existing && existing.repo.split('/')[1].toLowerCase() === owner.toLowerCase() && name.toLowerCase() !== owner.toLowerCase()) continue;
    members.set(owner.toLowerCase(), member);
  }

  for (const member of members.values()) {
    const text = await fetchText(`${rawUrl()}/${member.repo}/HEAD/${member.dir}/state.json`, 5000);
    if (!text) continue;
    try {
      const raw = JSON.parse(text);
      if (isFur(raw.fur)) member.fur = raw.fur;
      if (isMood(raw.mood)) member.mood = raw.mood;
    } catch {
      // state.json is optional here
    }
  }

  const list = [...members.values()].sort((a, b) => a.login.toLowerCase().localeCompare(b.login.toLowerCase()));
  if (list.length === 0 && (previous?.members.length ?? 0) > 0) {
    log.warn('Code search found nobody, which is more likely a search hiccup than everyone leaving. Keeping the old list.');
    return null;
  }
  if (incomplete && list.length < (previous?.members.length ?? 0)) {
    log.warn('Code search timed out and returned fewer sea lions than before. Keeping the old list.');
    return null;
  }
  return { updated: now.toISOString(), count: list.length, members: list };
}

export function sameMembers(a: ColonyFile | null, b: ColonyFile): boolean {
  return !!a && JSON.stringify(a.members) === JSON.stringify(b.members);
}

export function serializeColony(file: ColonyFile): string {
  return `${JSON.stringify(JSON.parse(JSON.stringify(file)), null, 2)}\n`;
}

export { parseColony };
