// npm run preview: draws every mood with made-up data into preview/ (or the folder you pass), plus a gallery page.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Neighbor, renderScene } from './render/scene';
import { type Fur, type LangSetting, type Mood, MOODS } from './types';

const out = resolve(process.cwd(), process.argv[2] ?? 'preview');
mkdirSync(out, { recursive: true });

// Placeholder handles, not real people.
const neighbors: Neighbor[] = [
  { login: 'octocat', fur: 'golden', mood: 'chill' },
  { login: 'your-friend', fur: 'dark', mood: 'sunbathing' },
  { login: 'some-dev', fur: 'silver', mood: 'active' },
  { login: 'night-owl', fur: 'brown', mood: 'sleeping' },
  { login: 'capybara', fur: 'golden', mood: 'diving' },
  { login: 'yacare', fur: 'dark', mood: 'fed' },
];

const samples: Record<string, Mood> = {
  fed: { kind: 'fed', user: 'octocat' },
  release: { kind: 'release', tag: 'v1.2.0', repo: 'rookery' },
  merged: { kind: 'merged', n: 1, repo: 'rookery' },
  stars: { kind: 'stars', n: 3 },
  follower: { kind: 'follower', n: 1 },
  diving: { kind: 'diving', repo: 'rookery', depth: 0.6 },
  active: { kind: 'active' },
  chill: { kind: 'chill' },
  sunbathing: { kind: 'sunbathing' },
  sleeping: { kind: 'sleeping' },
};

const lang = (process.env.ROOKERY_LANG as LangSetting) || 'all';
const fur = (process.env.ROOKERY_FUR as Fur) || 'brown';
const files: string[] = [];
for (const kind of MOODS) {
  const svg = renderScene({
    login: 'AlexisAmit',
    mood: samples[kind],
    fur,
    lang,
    streak: 12,
    fish: { enabled: true, total: 14, last: 'octocat' },
    colony: { count: 7, neighbors },
  });
  writeFileSync(join(out, `${kind}.svg`), svg);
  files.push(kind);
}

// The day rookery launches: nobody else on the rock yet.
writeFileSync(
  join(out, 'launch-day.svg'),
  renderScene({
    login: 'AlexisAmit',
    mood: { kind: 'chill' },
    fur,
    lang,
    streak: 0,
    fish: { enabled: true, total: 0 },
    colony: { count: 1, neighbors: [] },
  }),
);
files.push('launch-day');

const cards = files.map((f) => `<figure><img src="${f}.svg" alt="${f}"><figcaption>${f}</figcaption></figure>`).join('\n');
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>rookery preview</title>
<style>body{font:14px system-ui;background:#0d1117;color:#c9d1d9;margin:24px}figure{margin:0 0 28px}img{width:768px;max-width:100%;border-radius:6px;display:block}figcaption{margin-top:6px;opacity:.8}</style>
<h1>rookery preview</h1>
${cards}
`,
);
console.log(`Wrote ${files.length} scenes to ${out}`);
