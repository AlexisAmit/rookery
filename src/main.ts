import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type Activity, fetchActivity } from './activity';
import { GitHub } from './api';
import { cleanDir, loadColony, parseColony } from './colony';
import { rebuildColony, sameMembers, serializeColony } from './colonyJob';
import { type CommitResult, commitWithRetry, type FileChange, type RepoRef, readText } from './commit';
import { boolInput, type Context, context, input, intInput, log, setOutput, summary } from './env';
import { fishComment } from './i18n';
import { pickMood } from './mood';
import type { Neighbor } from './render/scene';
import { renderScene } from './render/scene';
import { DAY, type FishResult, isFishIssue, parseState, serializeState, tossFish, trackCounts } from './state';
import { type Fur, isFur, type LangSetting, LANGS, type Mood } from './types';

const DEFAULT_COLONY_URL = 'https://raw.githubusercontent.com/AlexisAmit/rookery/main/colony.json';

interface Settings {
  login: string;
  dir: string;
  fur: Fur;
  lang: LangSetting;
  fish: boolean;
  colony: boolean;
  colonySize: number;
  colonyUrl: string;
  dryRun: boolean;
}

function settings(ctx: Context): Settings {
  const fur = input('fur', 'brown').toLowerCase();
  if (!isFur(fur)) log.warn(`Unknown fur "${fur}", using brown. Pick brown, golden, dark or silver.`);
  const lang = input('language', 'all').toLowerCase();
  const langOk = lang === 'all' || (LANGS as readonly string[]).includes(lang);
  if (!langOk) log.warn(`Unknown language "${lang}", cycling all three. Pick all, gn, en or es.`);
  return {
    login: input('username', ctx.owner),
    dir: cleanDir(input('output-dir', 'rookery')),
    fur: isFur(fur) ? fur : 'brown',
    lang: langOk ? (lang as LangSetting) : 'all',
    fish: boolInput('fish', true),
    colony: boolInput('colony', true),
    colonySize: intInput('colony-size', 6, 0, 6),
    colonyUrl: input('colony-url', DEFAULT_COLONY_URL),
    dryRun: boolInput('dry-run', false),
  };
}

interface Build {
  files: FileChange[];
  message: string;
  mood: Mood;
  fish: FishResult | null;
}

/** Everything that depends on the current state.json. Pure, so a retry can run it again. */
function build(
  s: Settings,
  current: string | null,
  activity: Activity,
  colony: { count: number; neighbors: Neighbor[] } | null,
  fish: { user: string; issue: number } | null,
  now: Date,
): Build {
  const state = parseState(current, s.login, s.fur);
  state.login = s.login;
  state.fur = s.fur;
  trackCounts(state, activity.stars, activity.followers, now);
  const fishResult = fish ? tossFish(state, fish.user, fish.issue, now) : null;
  const mood = pickMood(activity, state, now);
  // if GitHub did not answer, keep the streak we already knew
  const streak = activity.failed ? state.streak : activity.streak;
  state.mood = mood.kind;
  state.streak = streak;
  const svg = renderScene({
    login: s.login,
    mood,
    fur: s.fur,
    lang: s.lang,
    streak,
    fish: { enabled: s.fish, total: state.fish.total, last: state.fish.last?.user },
    colony,
  });
  let json = serializeState(state);
  if (json !== current) {
    state.updatedAt = now.toISOString();
    json = serializeState(state);
  }
  return {
    files: [
      { path: `${s.dir}/state.json`, content: json },
      { path: `${s.dir}/rookery.svg`, content: svg },
    ],
    message: fish ? `rookery: fish from @${fish.user}` : `rookery: ${mood.kind}`,
    mood,
    fish: fishResult,
  };
}

async function runPet(ctx: Context, gh: GitHub, now: Date): Promise<void> {
  const s = settings(ctx);
  const repo: RepoRef = { owner: ctx.owner, repo: ctx.repo };

  let fish: { user: string; issue: number } | null = null;
  if (ctx.eventName === 'issues') {
    const issue = ctx.payload.issue;
    if (!s.fish) return log.info('Fish tossing is turned off, leaving the issue alone.');
    if (ctx.payload.action !== 'opened' || !issue || !isFishIssue(String(issue.title ?? ''))) {
      return log.info('Not a fish issue, nothing to do.');
    }
    if (issue.user?.type === 'Bot') return log.info('Bots do not get to feed the sea lion.');
    fish = { user: String(issue.user.login), issue: Number(issue.number) };
  }

  const activity = await fetchActivity(gh, s.login, now);
  if (activity.failed && !fish) {
    log.warn('GitHub did not answer, so the sea lion keeps its current scene until the next run.');
    setOutput('committed', 'false');
    return;
  }
  const colony = s.colony ? await loadColony(gh, s.login, s.colonyUrl, s.colonySize, now) : null;
  log.info(`Read activity for ${s.login}: streak ${activity.streak}, last active ${activity.lastActiveAt ?? 'unknown'}.`);

  let last: Build | null = null;
  let result: CommitResult;
  if (s.dryRun) {
    const statePath = join(ctx.workspace, s.dir, 'state.json');
    let current: string | null = null;
    try {
      current = readFileSync(statePath, 'utf8');
    } catch {
      current = null;
    }
    last = build(s, current, activity, colony, fish, now);
    for (const f of last.files) {
      const target = join(ctx.workspace, f.path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, f.content);
    }
    log.info(`Dry run: wrote ${last.files.map((f) => f.path).join(' and ')}.`);
    result = 'skipped';
  } else {
    result = await commitWithRetry(gh, repo, async (head) => {
      last = build(s, await readText(gh, repo, head, `${s.dir}/state.json`), activity, colony, fish, now);
      // a fish that was refused changes nothing worth a commit
      if (fish && last.fish !== 'fed') return null;
      return { files: last.files, message: last.message };
    });
  }
  const done = last as Build | null;
  if (!done) throw new Error('Nothing was built.');

  if (fish && done.fish && !s.dryRun) {
    const base = `/repos/${repo.owner}/${repo.repo}/issues/${fish.issue}`;
    if (done.fish !== 'repeat') await gh.post(`${base}/comments`, { body: fishComment(done.fish, fish.user, `${ctx.serverUrl}/${s.login}`) });
    await gh.patch(base, { state: 'closed', state_reason: done.fish === 'fed' ? 'completed' : 'not_planned' });
  }

  log.info(`The sea lion is ${done.mood.kind}. Commit: ${result}.`);
  setOutput('mood', done.mood.kind);
  setOutput('committed', String(result === 'committed'));
  summary(`### rookery\nThe sea lion is **${done.mood.kind}**. Streak: ${activity.streak}. Commit: ${result}.`);
}

async function runColony(ctx: Context, gh: GitHub, now: Date): Promise<void> {
  const actionRepo = `${ctx.owner}/${ctx.repo}`;
  const searchToken = input('search-token');
  const searchGh = searchToken ? new GitHub(searchToken, ctx.apiUrl, ctx.graphqlUrl) : gh;
  const repo: RepoRef = { owner: ctx.owner, repo: ctx.repo };
  let count = 0;
  const result = await commitWithRetry(gh, repo, async (head) => {
    const previous = parseColony(await readText(gh, repo, head, 'colony.json'));
    const next = await rebuildColony(gh, searchGh, actionRepo, previous, now);
    if (!next) return null;
    count = next.count;
    const fresh = previous && now.getTime() - Date.parse(previous.updated || '1970-01-01') < 7 * DAY;
    if (sameMembers(previous, next) && fresh) return null;
    return { files: [{ path: 'colony.json', content: serializeColony(next) }], message: `colony: ${next.count} sea lions` };
  }, 2);
  log.info(`Colony has ${count} sea lions. Commit: ${result}.`);
  setOutput('committed', String(result === 'committed'));
  summary(`### rookery colony\n${count} sea lions. Commit: ${result}.`);
}

async function main(): Promise<void> {
  const ctx = context();
  const token = input('github-token');
  if (!token) throw new Error('No token. Leave github-token at its default or pass one.');
  if (!ctx.owner || !ctx.repo) throw new Error('GITHUB_REPOSITORY is not set. rookery runs inside GitHub Actions.');
  const gh = new GitHub(token, ctx.apiUrl, ctx.graphqlUrl);
  const now = new Date();
  if (input('mode', 'auto').toLowerCase() === 'colony') return runColony(ctx, gh, now);
  return runPet(ctx, gh, now);
}

main().catch((err: Error) => {
  const hint = /not accessible by integration|\(403\)/i.test(err.message)
    ? ' Check that the workflow has permissions: contents: write (and issues: write for fish).'
    : '';
  log.error(`${err.message}${hint}`);
  process.exitCode = 1;
});
