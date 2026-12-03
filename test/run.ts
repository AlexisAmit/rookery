// npm test: unit tests plus end-to-end runs of dist/index.js against a pretend GitHub.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchActivity, streakFrom } from '../src/activity';
import type { GitHub } from '../src/api';
import { cleanDir, rankNeighbors } from '../src/colony';
import { inspectWorkflow } from '../src/colonyJob';
import { blobSha } from '../src/commit';
import { bubble, fishComment } from '../src/i18n';
import { pickMood } from '../src/mood';
import { renderScene } from '../src/render/scene';
import { emptyState, isFishIssue, parseState, tossFish, trackCounts } from '../src/state';
import { MOODS } from '../src/types';
import { MockGitHub } from './mock';

const tests: [string, () => unknown][] = [];
const test = (name: string, fn: () => unknown) => tests.push([name, fn]);
function eq(actual: unknown, expected: unknown, note = ''): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${note} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function ok(value: unknown, note: string): void {
  if (!value) throw new Error(note);
}

const NOW = new Date();
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const base = {
  login: 'me',
  found: true,
  failed: false,
  followers: 10,
  stars: 5,
  streak: 3,
  totalContributions: 100,
  lastActiveAt: ago(2 * HOUR),
  weekCommits: 4,
  topRepo: { name: 'x', count: 2 },
  mergedPRs: [],
  releases: [],
};

// ---------- unit tests ----------

test('blob sha matches git', () => {
  const content = 'hola, lobo marino 🐟\n';
  const file = join(mkdtempSync(join(tmpdir(), 'blob-')), 'f');
  writeFileSync(file, content);
  eq(blobSha(content), execFileSync('git', ['hash-object', file]).toString().trim());
});

test('streak counts back from yesterday when today is empty', () => {
  const d = (counts: number[]) => counts.map((count, i) => ({ date: `2026-11-${10 + i}`, count }));
  eq(streakFrom(d([1, 0, 1, 1, 0])), 2);
  eq(streakFrom(d([1, 0, 1, 1, 1])), 3);
  eq(streakFrom(d([0, 0])), 0);
});

test('mood priorities', () => {
  const st = emptyState('me', 'brown');
  eq(pickMood({ ...base }, st, NOW).kind, 'active');
  eq(pickMood({ ...base, lastActiveAt: ago(2 * DAY) }, st, NOW).kind, 'chill');
  eq(pickMood({ ...base, lastActiveAt: ago(5 * DAY) }, st, NOW).kind, 'sunbathing');
  eq(pickMood({ ...base, lastActiveAt: null }, st, NOW).kind, 'sleeping');
  eq(pickMood({ ...base, weekCommits: 20, topRepo: { name: 'rookery', count: 18 } }, st, NOW).kind, 'diving');
  eq(pickMood({ ...base, mergedPRs: [{ repo: 'a/b', number: 1, mergedAt: ago(HOUR) }] }, st, NOW), { kind: 'merged', n: 1, repo: 'b' });
  const withRelease = { ...base, mergedPRs: [{ repo: 'a/b', number: 1, mergedAt: ago(HOUR) }], releases: [{ repo: 'b', tag: 'v1', publishedAt: ago(HOUR) }] };
  eq(pickMood(withRelease, st, NOW).kind, 'release');
  tossFish(st, 'octocat', 1, NOW);
  eq(pickMood(withRelease, st, NOW), { kind: 'fed', user: 'octocat' });
  eq(pickMood(withRelease, st, new Date(NOW.getTime() + 13 * HOUR)).kind, 'release');
});

test('stars and followers only count once there is a baseline', () => {
  const st = emptyState('me', 'brown');
  trackCounts(st, 5, 10, NOW);
  eq(st.recent, {});
  trackCounts(st, 7, 10, NOW);
  eq(st.recent.stars?.n, 2);
  trackCounts(st, 8, 11, new Date(NOW.getTime() + HOUR));
  eq(st.recent.stars?.n, 3, 'stars add up within a day');
  eq(st.recent.followers?.n, 1);
  trackCounts(st, 8, 11, new Date(NOW.getTime() + 2 * DAY));
  eq(st.recent, { stars: undefined, followers: undefined }, 'bursts expire');
});

test('one fish per person per day, and no double counting', () => {
  const st = emptyState('me', 'brown');
  eq(tossFish(st, 'octocat', 1, NOW), 'fed');
  eq(tossFish(st, 'octocat', 2, NOW), 'full');
  eq(tossFish(st, 'hubot', 1, NOW), 'repeat');
  eq(tossFish(st, 'octocat', 3, new Date(NOW.getTime() + DAY + 1)), 'fed');
  eq(st.fish.total, 2);
  eq(st.fish.feeders.octocat.n, 2);
});

test('state.json that is broken or hostile falls back to defaults', () => {
  eq(parseState('not json', 'me', 'brown').fish.total, 0);
  const st = parseState(JSON.stringify({ mood: 'evil', fish: { total: 'x', feeders: { '<script>': { n: 1, at: NOW.toISOString() } } } }), 'me', 'golden');
  eq(st.mood, 'chill');
  eq(st.fish.feeders, {});
  eq(st.fur, 'golden');
});

test('fish issues need the rookery title', () => {
  ok(isFishIssue('rookery: toss a fish 🐟'), 'prefilled title');
  ok(isFishIssue('  Rookery fish'), 'case and spaces');
  ok(!isFishIssue('Question about your fish tank'), 'random issue');
  ok(!isFishIssue('rookeryyy'), 'word boundary');
});

test('workflow inspection', () => {
  const wf = (extra: string) => `jobs:\n  pet:\n    steps:\n      - uses: AlexisAmit/rookery@v1\n        with:\n${extra}`;
  eq(inspectWorkflow(wf(''), 'AlexisAmit/rookery'), { optOut: false, dir: 'rookery' });
  eq(inspectWorkflow(wf('          colony: false\n'), 'AlexisAmit/rookery'), { optOut: true, dir: 'rookery' });
  eq(inspectWorkflow(wf("          output-dir: 'assets/pet'\n"), 'AlexisAmit/rookery'), { optOut: false, dir: 'assets/pet' });
  eq(inspectWorkflow(wf('          output-dir: ../../etc\n'), 'AlexisAmit/rookery'), { optOut: false, dir: 'rookery' });
  eq(inspectWorkflow('uses: someone/else@v1', 'AlexisAmit/rookery'), null);
  eq(inspectWorkflow('uses: AlexisAmit/rookery-fork@v1', 'AlexisAmit/rookery'), null);
});

test('clean output dir', () => {
  eq(cleanDir('./pets/'), 'pets');
  eq(cleanDir('../secret'), 'rookery');
  eq(cleanDir(''), 'rookery');
});

test('neighbors: mutuals first, never yourself, same order all day', () => {
  const m = (login: string) => ({ login, repo: `${login}/${login}`, dir: 'rookery' });
  const members = ['me', 'a', 'b', 'c', 'd', 'e'].map(m);
  const ranked = rankNeighbors(members, 'ME', new Set(['c', 'd']), new Set(['d', 'e']), '2026-12-03');
  eq(ranked.length, 5);
  eq(ranked[0].login, 'd', 'mutual first');
  eq(ranked[1].login, 'c', 'then following');
  eq(ranked[2].login, 'e', 'then followers');
  eq(rankNeighbors(members, 'me', new Set(), new Set(), '2026-12-03'), rankNeighbors(members, 'me', new Set(), new Set(), '2026-12-03'));
});

test('every line has all three languages and no long dashes', () => {
  const moods = [
    { kind: 'fed', user: 'octocat' },
    { kind: 'release', tag: 'v1.0.0' },
    { kind: 'merged', n: 2, repo: 'x' },
    { kind: 'stars', n: 1 },
    { kind: 'follower', n: 3 },
    { kind: 'diving', repo: 'x' },
    { kind: 'active' },
    { kind: 'chill' },
    { kind: 'sunbathing' },
    { kind: 'sleeping' },
  ] as const;
  for (const mood of moods) {
    const line = bubble(mood);
    for (const lang of ['gn', 'en', 'es'] as const) {
      ok(line[lang].length > 0, `${mood.kind} ${lang} is empty`);
      ok(!/[\u2013\u2014]/.test(line[lang]), `${mood.kind} ${lang} has a long dash`);
      ok(!line[lang].includes('{'), `${mood.kind} ${lang} has a leftover placeholder`);
    }
  }
  ok(!/[\u2013\u2014]/.test(fishComment('fed', 'x', 'u') + fishComment('full', 'x', 'u')), 'comments have a long dash');
});

test('every scene is well-formed SVG with escaped text', () => {
  for (const kind of MOODS) {
    const svg = renderScene({
      login: 'AlexisAmit',
      mood: { kind, user: '<b>&"x', repo: 'a<b', tag: 'v1&2', n: 2, depth: 1 },
      fur: 'silver',
      lang: kind === 'chill' ? 'es' : 'all',
      streak: 9,
      fish: { enabled: true, total: 3, last: 'o"ctocat' },
      colony: { count: 3, neighbors: [{ login: 'a-b', fur: 'dark', mood: 'sleeping' }, { login: 'c', fur: 'golden', mood: 'diving' }] },
    });
    const file = join(tmpdir(), `scene-${kind}.svg`);
    writeFileSync(file, svg);
    execFileSync('python3', ['-c', 'import sys, xml.dom.minidom; xml.dom.minidom.parse(sys.argv[1])', file]);
    ok(!/[\u2013\u2014]/.test(svg), `${kind} scene has a long dash`);
    ok(svg.length < 120_000, `${kind} scene is ${svg.length} bytes`);
  }
});

test('activity: releases and PRs from the last day, focus repo, last active', async () => {
  const data = graphql({
    stars: 4,
    followers: 2,
    days: [0, 3, 2, 0],
    week: [['site', 2], ['rookery', 9]],
    prs: [{ number: 4, mergedAt: ago(3 * HOUR), repository: { nameWithOwner: 'AlexisAmit/rookery' } }, null, {}],
  });
  (data.data.user.recent.nodes as unknown[]) = [
    { name: 'rookery', releases: { nodes: [{ tagName: 'v1.0.0', publishedAt: ago(5 * HOUR), isDraft: false }] } },
    { name: 'old', releases: { nodes: [{ tagName: 'v0.1', publishedAt: ago(3 * DAY), isDraft: false }] } },
    { name: 'draft', releases: { nodes: [{ tagName: 'v9', publishedAt: null, isDraft: true }] } },
  ];
  const fake = { graphql: async () => data.data, get: async () => [{ created_at: ago(20 * 60_000) }] } as unknown as GitHub;
  const a = await fetchActivity(fake, 'AlexisAmit', NOW);
  eq(a.releases.map((r) => r.tag), ['v1.0.0']);
  eq(a.mergedPRs.map((p) => p.number), [4]);
  eq(a.topRepo, { name: 'rookery', count: 9 });
  eq(a.weekCommits, 11);
  eq(a.streak, 2);
  eq(a.lastActiveAt, ago(20 * 60_000));
  eq([a.stars, a.followers], [4, 2]);
});

// ---------- end to end ----------

function calendar(counts: number[]) {
  return counts.map((count, i) => ({ date: new Date(NOW.getTime() - (counts.length - 1 - i) * DAY).toISOString().slice(0, 10), contributionCount: count }));
}

function graphql(o: { stars: number; followers: number; days: number[]; week: [string, number][]; prs?: unknown[]; release?: unknown }) {
  return {
    data: {
      user: {
        login: 'AlexisAmit',
        followers: { totalCount: o.followers },
        top: { nodes: [{ stargazerCount: o.stars }] },
        recent: { nodes: [{ name: 'rookery', releases: { nodes: o.release ? [o.release] : [] } }] },
        year: { contributionCalendar: { totalContributions: o.days.reduce((a, b) => a + b, 0), weeks: [{ contributionDays: calendar(o.days) }] } },
        week: { commitContributionsByRepository: o.week.map(([name, n]) => ({ repository: { name }, contributions: { totalCount: n } })) },
      },
      prs: { nodes: o.prs ?? [] },
    },
  };
}

async function runAction(mock: MockGitHub, repo: string, event: string, payload: unknown, inputs: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rookery-run-'));
  const eventPath = join(dir, 'event.json');
  const outPath = join(dir, 'out.txt');
  writeFileSync(eventPath, JSON.stringify(payload));
  writeFileSync(outPath, '');
  const api = `http://127.0.0.1:${mock.port}`;
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    GITHUB_REPOSITORY: repo,
    GITHUB_EVENT_NAME: event,
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_API_URL: api,
    GITHUB_GRAPHQL_URL: `${api}/graphql`,
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_OUTPUT: outPath,
    GITHUB_WORKSPACE: dir,
    ROOKERY_RAW_URL: `${api}/raw`,
    ROOKERY_SEARCH_PAUSE_MS: '10',
    'INPUT_GITHUB-TOKEN': 'test-token',
    'INPUT_COLONY-URL': `${api}/raw/AlexisAmit/rookery/HEAD/colony.json`,
  };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  const child = spawn(process.execPath, [join(process.cwd(), 'dist/index.js')], { env });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const code = await new Promise<number>((resolve) => child.on('close', (c) => resolve(c ?? 0)));
  const outputs: Record<string, string> = {};
  const raw = readFileSync(outPath, 'utf8');
  for (const m of raw.matchAll(/^(\S+)<<(\S+)\n([\s\S]*?)\n\2$/gm)) outputs[m[1]] = m[3];
  return { code, log, outputs };
}

const PROFILE = 'AlexisAmit/AlexisAmit';

async function endToEnd(): Promise<void> {
  const mock = new MockGitHub();
  await mock.start();
  try {
    mock.addRepo(PROFILE, { 'README.md': '# hi\n' });
    mock.addRepo('octocat/octocat', { 'README.md': '# octo\n', 'rookery/state.json': JSON.stringify({ fur: 'golden', mood: 'sunbathing' }) });
    mock.addRepo('AlexisAmit/rookery', {
      'colony.json': JSON.stringify({
        updated: NOW.toISOString(),
        count: 3,
        members: [
          { login: 'AlexisAmit', repo: PROFILE, dir: 'rookery' },
          { login: 'octocat', repo: 'octocat/octocat', dir: 'rookery' },
          { login: 'hubot', repo: 'hubot/hubot', dir: 'rookery', fur: 'silver', mood: 'sleeping' },
        ],
      }),
    });
    mock.graphql = graphql({ stars: 5, followers: 10, days: [1, 2, 3, 0, 4, 5, 1], week: [['rookery', 5], ['site', 3]] });
    mock.events = [{ created_at: ago(2 * HOUR) }];
    mock.following = ['octocat'];

    // 1. a scheduled run draws the scene and commits it
    let r = await runAction(mock, PROFILE, 'schedule', {});
    eq(r.code, 0, r.log);
    eq(r.outputs, { mood: 'active', committed: 'true' }, r.log);
    const state = JSON.parse(mock.file(PROFILE, 'rookery/state.json')!);
    eq([state.mood, state.streak, state.seen.stars, state.fur], ['active', 3, 5, 'brown']);
    const svg = mock.file(PROFILE, 'rookery/rookery.svg')!;
    ok(svg.startsWith('<svg') && svg.includes('@octocat') && svg.includes('@hubot'), 'scene shows the neighbors');
    ok(svg.includes('rookery · 3 sea lions'), 'colony count');
    ok(!mock.requests.some((q) => q.includes('/search/')), 'no code search from a profile');

    // 2. nothing changed: no new commit
    const commits = mock.commitCount(PROFILE);
    r = await runAction(mock, PROFILE, 'schedule', {});
    eq(r.outputs.committed, 'false', r.log);
    eq(mock.commitCount(PROFILE), commits, 'no empty commits');

    // 3. three new stars
    mock.graphql = graphql({ stars: 8, followers: 10, days: [1, 2, 3, 0, 4, 5, 1], week: [['rookery', 5], ['site', 3]] });
    r = await runAction(mock, PROFILE, 'schedule', {});
    eq(r.outputs.mood, 'stars', r.log);
    ok(mock.file(PROFILE, 'rookery/rookery.svg')!.includes('+3 stars!'), 'stars bubble');

    // 4. a visitor tosses a fish
    const fishIssue = (n: number, login: string, title = 'rookery: toss a fish 🐟') => ({
      action: 'opened',
      issue: { number: n, title, user: { login, type: 'User' } },
    });
    r = await runAction(mock, PROFILE, 'issues', fishIssue(5, 'octocat'));
    eq(r.outputs.mood, 'fed', r.log);
    eq(mock.headMessage(PROFILE), 'rookery: fish from @octocat');
    ok(mock.comments.at(-1)!.body.includes('Caught it'), 'thank-you comment');
    eq(mock.issueUpdates.at(-1), { issue: 5, state: 'closed', reason: 'completed' });
    eq(JSON.parse(mock.file(PROFILE, 'rookery/state.json')!).fish.total, 1);

    // 5. same visitor again the same day
    const before = mock.commitCount(PROFILE);
    r = await runAction(mock, PROFILE, 'issues', fishIssue(6, 'octocat'));
    eq(r.code, 0, r.log);
    eq(mock.commitCount(PROFILE), before, 'no commit for a refused fish');
    ok(mock.comments.at(-1)!.body.includes('come back tomorrow'), 'come back tomorrow');
    eq(mock.issueUpdates.at(-1), { issue: 6, state: 'closed', reason: 'not_planned' });

    // 6. someone pushes at the same moment: retry keeps both changes
    mock.conflictOnce = true;
    r = await runAction(mock, PROFILE, 'issues', fishIssue(7, 'hubot'));
    eq(r.code, 0, r.log);
    eq(JSON.parse(mock.file(PROFILE, 'rookery/state.json')!).fish.total, 2);
    eq(mock.file(PROFILE, 'NOTES.md'), 'someone else got here first\n', 'other commit kept');

    // 7. an unrelated issue is left alone
    const comments = mock.comments.length;
    r = await runAction(mock, PROFILE, 'issues', fishIssue(8, 'someone', 'Question about your site'));
    eq(r.code, 0, r.log);
    eq(mock.comments.length, comments, 'no comment on a normal issue');
    ok(!mock.issueUpdates.some((u) => u.issue === 8), 'normal issue stays open');

    // 8. the colony job in the rookery repo
    const wf = (extra = '') => `on: schedule\njobs:\n  pet:\n    steps:\n      - uses: AlexisAmit/rookery@v1\n${extra}`;
    mock.addRepo('tupa/tupa', { '.github/workflows/pet.yml': wf('        with:\n          output-dir: pets\n          fur: silver\n'), 'pets/state.json': JSON.stringify({ fur: 'silver', mood: 'diving' }) });
    mock.addRepo('shy/shy', { '.github/workflows/rookery.yml': wf('        with:\n          colony: false\n') });
    mock.addRepo('fake/repo', { '.github/workflows/ci.yml': 'uses: AlexisAmit/rookery-lookalike@v1\n' });
    mock.addRepo(PROFILE + '-x', {});
    mock.repos.get(PROFILE)!; // profile already exists
    mock.pushOther(PROFILE, '.github/workflows/rookery.yml', wf());
    const item = (full: string, path: string) => ({ path, repository: { full_name: full, name: full.split('/')[1], owner: { login: full.split('/')[0] } } });
    mock.searchItems = [
      item(PROFILE, '.github/workflows/rookery.yml'),
      item('tupa/tupa', '.github/workflows/pet.yml'),
      item('shy/shy', '.github/workflows/rookery.yml'),
      item('fake/repo', '.github/workflows/ci.yml'),
      item('AlexisAmit/rookery', '.github/workflows/colony.yml'),
    ];
    r = await runAction(mock, 'AlexisAmit/rookery', 'schedule', {}, { mode: 'colony' });
    eq(r.code, 0, r.log);
    const colony = JSON.parse(mock.file('AlexisAmit/rookery', 'colony.json')!);
    eq(
      colony.members.map((m: { login: string; dir: string; fur?: string }) => [m.login, m.dir, m.fur ?? null]),
      [
        ['AlexisAmit', 'rookery', 'brown'],
        ['tupa', 'pets', 'silver'],
      ],
    );

    // 9. GitHub not answering keeps the current scene
    const quiet = mock.commitCount(PROFILE);
    const saved = mock.graphql;
    mock.graphql = { errors: [{ message: 'something broke' }] };
    r = await runAction(mock, PROFILE, 'schedule', {});
    eq([r.code, r.outputs.committed], [0, 'false'], r.log);
    eq(mock.commitCount(PROFILE), quiet, 'no commit when GitHub fails');
    mock.graphql = saved;

    // 10. search finding nobody does not wipe the colony
    mock.searchItems = [];
    r = await runAction(mock, 'AlexisAmit/rookery', 'schedule', {}, { mode: 'colony' });
    eq(r.code, 0, r.log);
    eq(JSON.parse(mock.file('AlexisAmit/rookery', 'colony.json')!).count, 2, 'colony kept');
  } finally {
    mock.stop();
  }
}

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log(`ok   ${name}`);
    } catch (err) {
      failed++;
      console.log(`FAIL ${name}\n     ${(err as Error).message}`);
    }
  }
  try {
    await endToEnd();
    console.log('ok   end to end: schedule, no-op, stars, fish, refused fish, conflict retry, normal issue, colony job, outage');
  } catch (err) {
    failed++;
    console.log(`FAIL end to end\n     ${(err as Error).message}`);
  }
  console.log(failed ? `\n${failed} failed` : '\nall good');
  process.exitCode = failed ? 1 : 0;
})();
