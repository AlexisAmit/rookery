"use strict";

// src/main.ts
var import_node_fs2 = require("node:fs");
var import_node_path = require("node:path");

// src/env.ts
var import_node_fs = require("node:fs");
var import_node_crypto = require("node:crypto");
function rawUrl() {
  return process.env.ROOKERY_RAW_URL ?? "https://raw.githubusercontent.com";
}
function input(name, fallback = "") {
  const value = process.env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`];
  return value === void 0 || value.trim() === "" ? fallback : value.trim();
}
function boolInput(name, fallback) {
  const value = input(name).toLowerCase();
  if (!value) return fallback;
  return ["true", "yes", "on", "1"].includes(value);
}
function intInput(name, fallback, min, max) {
  const value = Number.parseInt(input(name), 10);
  if (Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}
function escapeCommand(text) {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}
var log = {
  info: (message) => console.log(message),
  warn: (message) => console.log(`::warning::${escapeCommand(message)}`),
  error: (message) => console.log(`::error::${escapeCommand(message)}`)
};
function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  const delimiter = `rookery_${(0, import_node_crypto.randomBytes)(6).toString("hex")}`;
  (0, import_node_fs.appendFileSync)(file, `${name}<<${delimiter}
${value}
${delimiter}
`);
}
function summary(markdown) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) (0, import_node_fs.appendFileSync)(file, `${markdown}
`);
}
function context() {
  const [owner = "", repo = ""] = (process.env.GITHUB_REPOSITORY ?? "").split("/");
  let payload = {};
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath) {
    try {
      payload = JSON.parse((0, import_node_fs.readFileSync)(eventPath, "utf8"));
    } catch {
      payload = {};
    }
  }
  return {
    eventName: process.env.GITHUB_EVENT_NAME ?? "",
    payload,
    owner,
    repo,
    apiUrl: process.env.GITHUB_API_URL ?? "https://api.github.com",
    graphqlUrl: process.env.GITHUB_GRAPHQL_URL ?? "https://api.github.com/graphql",
    serverUrl: process.env.GITHUB_SERVER_URL ?? "https://github.com",
    workspace: process.env.GITHUB_WORKSPACE ?? process.cwd()
  };
}

// src/types.ts
var MOODS = ["fed", "release", "merged", "stars", "follower", "diving", "active", "chill", "sunbathing", "sleeping"];
var FURS = ["brown", "golden", "dark", "silver"];
var LANGS = ["gn", "en", "es"];
function isMood(value) {
  return typeof value === "string" && MOODS.includes(value);
}
function isFur(value) {
  return typeof value === "string" && FURS.includes(value);
}

// src/state.ts
var HOUR = 36e5;
var DAY = 24 * HOUR;
function emptyState(login, fur) {
  return {
    version: 1,
    login,
    fur,
    mood: "chill",
    streak: 0,
    updatedAt: "",
    seen: { stars: null, followers: null },
    recent: {},
    fish: { total: 0, feeders: {}, issues: [] }
  };
}
var num = (value, fallback) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
var str = (value) => typeof value === "string" ? value : void 0;
var isDate = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
function burst(value) {
  if (value && isDate(value.at) && typeof value.n === "number" && value.n > 0) return { at: value.at, n: value.n };
  return void 0;
}
function parseState(text, login, fur) {
  const state = emptyState(login, fur);
  if (!text) return state;
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return state;
  }
  if (!raw || typeof raw !== "object") return state;
  if (isMood(raw.mood)) state.mood = raw.mood;
  if (isDate(raw.updatedAt)) state.updatedAt = raw.updatedAt;
  state.streak = num(raw.streak, 0);
  const seen = raw.seen ?? {};
  state.seen.stars = typeof seen.stars === "number" ? seen.stars : null;
  state.seen.followers = typeof seen.followers === "number" ? seen.followers : null;
  state.recent.stars = burst(raw.recent?.stars);
  state.recent.followers = burst(raw.recent?.followers);
  const fish = raw.fish ?? {};
  state.fish.total = num(fish.total, 0);
  if (fish.last && str(fish.last.user) && isDate(fish.last.at)) state.fish.last = { user: fish.last.user, at: fish.last.at };
  if (fish.feeders && typeof fish.feeders === "object") {
    for (const [user, value] of Object.entries(fish.feeders)) {
      if (/^[A-Za-z0-9-]{1,39}$/.test(user) && typeof value?.n === "number" && isDate(value.at)) {
        state.fish.feeders[user] = { n: value.n, at: value.at };
      }
    }
  }
  if (Array.isArray(fish.issues)) state.fish.issues = fish.issues.filter((n) => typeof n === "number").slice(-30);
  return state;
}
function serializeState(state) {
  const clean = JSON.parse(JSON.stringify(state));
  return `${JSON.stringify(clean, null, 2)}
`;
}
function bump(seen, current, previous, now) {
  const fresh = previous && now.getTime() - Date.parse(previous.at) < DAY ? previous : void 0;
  if (seen === null || current <= seen) return fresh;
  return { at: now.toISOString(), n: (fresh?.n ?? 0) + (current - seen) };
}
function trackCounts(state, stars, followers, now) {
  if (stars !== null) {
    state.recent.stars = bump(state.seen.stars, stars, state.recent.stars, now);
    state.seen.stars = stars;
  }
  if (followers !== null) {
    state.recent.followers = bump(state.seen.followers, followers, state.recent.followers, now);
    state.seen.followers = followers;
  }
}
function isFishIssue(title) {
  return /^\s*rookery\b/i.test(title);
}
function tossFish(state, user, issue, now) {
  if (state.fish.issues.includes(issue)) return "repeat";
  const previous = state.fish.feeders[user];
  if (previous && now.getTime() - Date.parse(previous.at) < DAY) return "full";
  const at = now.toISOString();
  state.fish.total += 1;
  state.fish.last = { user, at };
  state.fish.feeders[user] = { n: (previous?.n ?? 0) + 1, at };
  state.fish.issues = [...state.fish.issues, issue].slice(-30);
  const ranked = topFeeders(state, 50);
  state.fish.feeders = Object.fromEntries(ranked.map((f) => [f.user, { n: f.n, at: f.at }]));
  return "fed";
}
function topFeeders(state, count) {
  return Object.entries(state.fish.feeders).map(([user, f]) => ({ user, n: f.n, at: f.at })).sort((a, b) => b.n - a.n || b.at.localeCompare(a.at)).slice(0, count);
}

// src/activity.ts
var QUERY = `query($login: String!, $weekFrom: DateTime!, $now: DateTime!, $prs: String!) {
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
function emptyActivity(login) {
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
    releases: []
  };
}
function streakFrom(days) {
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  let streak = 0;
  while (i >= 0 && days[i].count > 0) {
    streak++;
    i--;
  }
  return streak;
}
var searchDate = (date) => `${date.toISOString().slice(0, 19)}+00:00`;
async function fetchActivity(gh, login, now) {
  const activity = emptyActivity(login);
  const dayAgo = new Date(now.getTime() - DAY);
  let data = null;
  try {
    data = await gh.graphql(QUERY, {
      login,
      weekFrom: new Date(now.getTime() - 7 * DAY).toISOString(),
      now: now.toISOString(),
      prs: `is:pr is:merged author:${login} merged:>=${searchDate(dayAgo)}`
    });
  } catch (err) {
    activity.failed = true;
    log.warn(`Could not read activity for ${login}: ${err.message}`);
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
  try {
    const events = await gh.get(`/users/${encodeURIComponent(login)}/events/public?per_page=5`);
    const latest = events?.[0]?.created_at;
    if (latest && (!activity.lastActiveAt || Date.parse(latest) > Date.parse(activity.lastActiveAt))) activity.lastActiveAt = latest;
  } catch (err) {
    log.warn(`Could not read recent events: ${err.message}`);
  }
  return activity;
}

// src/api.ts
var ApiError = class extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
  status;
};
var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var GitHub = class {
  constructor(token, apiUrl = "https://api.github.com", graphqlUrl = "https://api.github.com/graphql") {
    this.token = token;
    this.apiUrl = apiUrl;
    this.graphqlUrl = graphqlUrl;
  }
  token;
  apiUrl;
  graphqlUrl;
  async request(method, path, body) {
    const url = path.startsWith("http") ? path : `${this.apiUrl}${path}`;
    for (let attempt = 1; ; attempt++) {
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: {
            authorization: `Bearer ${this.token}`,
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
            "user-agent": "rookery",
            "content-type": "application/json"
          },
          body: body === void 0 ? void 0 : JSON.stringify(body),
          signal: AbortSignal.timeout(2e4)
        });
      } catch (err) {
        if (attempt < 3) {
          await sleep(1e3 * attempt);
          continue;
        }
        throw err;
      }
      if (res.ok) {
        if (res.status === 204) return void 0;
        const text2 = await res.text();
        return text2 ? JSON.parse(text2) : void 0;
      }
      const limited = res.status === 429 || res.status === 403 && (res.headers.has("retry-after") || res.headers.get("x-ratelimit-remaining") === "0");
      if ((res.status >= 500 || limited) && attempt < 3) {
        const wait = Number(res.headers.get("retry-after")) * 1e3 || 2e3 * attempt;
        await sleep(Math.min(wait, 6e4));
        continue;
      }
      const text = await res.text().catch(() => "");
      let message = text;
      try {
        message = JSON.parse(text).message ?? text;
      } catch {
      }
      throw new ApiError(`${method} ${path.replace(this.apiUrl, "")} failed (${res.status}): ${message}`, res.status);
    }
  }
  get(path) {
    return this.request("GET", path);
  }
  async getOrNull(path) {
    try {
      return await this.get(path);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }
  post(path, body) {
    return this.request("POST", path, body);
  }
  patch(path, body) {
    return this.request("PATCH", path, body);
  }
  async graphql(query, variables) {
    const result = await this.request("POST", this.graphqlUrl, { query, variables });
    const errors = result.errors?.map((e) => e.message).join("; ");
    if (errors && !result.data) throw new ApiError(`GraphQL: ${errors}`, 200);
    if (errors) log.warn(`GraphQL returned partial data: ${errors}`);
    return result.data;
  }
};
async function fetchText(url, timeoutMs = 8e3) {
  try {
    const res = await fetch(url, { headers: { "user-agent": "rookery" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

// src/render/pixel.ts
function drawSprite(sprite, palette, x = 0, y = 0, flip = false) {
  const runs = /* @__PURE__ */ new Map();
  for (let row = 0; row < sprite.h; row++) {
    const line = sprite.rows[row] ?? "";
    let col = 0;
    while (col < sprite.w) {
      const ch = line[col] ?? ".";
      let end = col + 1;
      while (end < sprite.w && (line[end] ?? ".") === ch) end++;
      const color = palette[ch];
      if (color) {
        const len = end - col;
        const px = flip ? sprite.w - end : col;
        const list = runs.get(color) ?? [];
        list.push(`M${x + px} ${y + row}h${len}v1h-${len}z`);
        runs.set(color, list);
      }
      col = end;
    }
  }
  return [...runs].map(([color, d]) => `<path fill="${color}" d="${d.join("")}"/>`).join("");
}
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function shape(w, h, inside, pick) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    let line = "";
    for (let x = 0; x < w; x++) {
      if (!inside(x, y)) {
        line += ".";
        continue;
      }
      const edge = !inside(x + 1, y) || !inside(x - 1, y) || !inside(x, y + 1) || !inside(x, y - 1);
      line += pick(x, y, edge);
    }
    rows.push(line);
  }
  return { w, h, rows };
}

// src/colony.ts
var LOGIN = /^[A-Za-z0-9-]{1,39}$/;
var REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
var DIR = /^[A-Za-z0-9._/-]{1,100}$/;
function cleanDir(dir) {
  const trimmed = dir.trim().replace(/^\.?\/+/, "").replace(/\/+$/, "");
  return trimmed && DIR.test(trimmed) && !trimmed.split("/").includes("..") ? trimmed : "rookery";
}
function parseColony(text) {
  if (!text) return null;
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(raw?.members)) return null;
  const members = [];
  for (const m of raw.members) {
    if (!LOGIN.test(m?.login ?? "") || !REPO.test(m?.repo ?? "")) continue;
    members.push({
      login: m.login,
      repo: m.repo,
      dir: cleanDir(typeof m.dir === "string" ? m.dir : "rookery"),
      fur: isFur(m.fur) ? m.fur : void 0,
      mood: isMood(m.mood) ? m.mood : void 0
    });
  }
  return { updated: typeof raw.updated === "string" ? raw.updated : "", count: members.length, members };
}
function rankNeighbors(members, me, following, followers, day) {
  const rand = seeded(hash(`${day}:${me.toLowerCase()}`));
  const tier = (m) => {
    const login = m.login.toLowerCase();
    const a = following.has(login);
    const b = followers.has(login);
    return a && b ? 0 : a ? 1 : b ? 2 : 3;
  };
  return members.filter((m) => m.login.toLowerCase() !== me.toLowerCase()).map((m) => ({ m, r: rand() })).sort((x, y) => tier(x.m) - tier(y.m) || x.r - y.r).map((x) => x.m);
}
async function logins(gh, path) {
  const found = /* @__PURE__ */ new Set();
  try {
    for (let page = 1; page <= 3; page++) {
      const users = await gh.get(`${path}?per_page=100&page=${page}`);
      users.forEach((u) => found.add(u.login.toLowerCase()));
      if (users.length < 100) break;
    }
  } catch (err) {
    log.warn(`Could not read ${path}: ${err.message}`);
  }
  return found;
}
async function loadColony(gh, me, url, size, now) {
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
    picked.map(async (m) => {
      let fur = m.fur;
      let mood = m.mood;
      const text = await fetchText(`${rawUrl()}/${m.repo}/HEAD/${m.dir}/state.json`, 5e3);
      if (text) {
        try {
          const raw = JSON.parse(text);
          if (isFur(raw.fur)) fur = raw.fur;
          if (isMood(raw.mood)) mood = raw.mood;
        } catch {
        }
      }
      return { login: m.login, fur: fur ?? FURS[hash(m.login) % FURS.length], mood: mood ?? "chill" };
    })
  );
  return { count, neighbors };
}

// src/colonyJob.ts
var PAUSE = Number(process.env.ROOKERY_SEARCH_PAUSE_MS ?? 7e3);
var escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function inspectWorkflow(text, actionRepo) {
  if (!new RegExp(`uses:\\s*['"]?${escapeRe(actionRepo)}@`, "i").test(text)) return null;
  const optOut = /^\s*colony:\s*['"]?(false|no|off)['"]?\s*(#.*)?$/im.test(text);
  const dir = text.match(/^\s*output-dir:\s*['"]?([^'"\s#]+)['"]?\s*(#.*)?$/im)?.[1] ?? "rookery";
  return { optOut, dir: cleanDir(dir) };
}
async function search(gh, query) {
  const items = [];
  let incomplete = false;
  for (let page = 1; page <= 10; page++) {
    const res = await gh.get(`/search/code?q=${encodeURIComponent(query)}&per_page=100&page=${page}`);
    items.push(...res.items);
    incomplete ||= res.incomplete_results;
    if (res.items.length < 100) break;
    await sleep(PAUSE);
  }
  return { items, incomplete };
}
async function rebuildColony(gh, searchGh, actionRepo, previous, now) {
  const found = /* @__PURE__ */ new Map();
  let incomplete = false;
  const queries = [`"${actionRepo}" path:.github/workflows`, `${actionRepo.split("/").join(" ")} path:.github/workflows`];
  const errors = [];
  for (const [i, query] of queries.entries()) {
    if (i > 0) await sleep(PAUSE);
    try {
      const res = await search(searchGh, query);
      incomplete ||= res.incomplete;
      for (const item of res.items) {
        const paths = found.get(item.repository.full_name) ?? /* @__PURE__ */ new Set();
        paths.add(item.path);
        found.set(item.repository.full_name, paths);
      }
    } catch (err) {
      errors.push(err.message);
      log.warn(`Code search for ${query} failed: ${err.message}`);
    }
  }
  if (errors.length === queries.length) {
    const status = errors.some((e) => /\((401|403)\)/.test(e)) ? " If the token is the problem, add a fine-grained personal access token (no extra permissions) as the ROOKERY_SEARCH_TOKEN secret." : "";
    throw new Error(`Code search failed.${status} ${errors[0]}`);
  }
  const members = /* @__PURE__ */ new Map();
  for (const [full, paths] of found) {
    if (full.toLowerCase() === actionRepo.toLowerCase()) continue;
    const [owner, name] = full.split("/");
    let member = null;
    let optedOut = false;
    for (const path of paths) {
      const text = await fetchText(`${rawUrl()}/${full}/HEAD/${path.split("/").map(encodeURIComponent).join("/")}`);
      const info = text ? inspectWorkflow(text, actionRepo) : null;
      if (!info) continue;
      if (info.optOut) optedOut = true;
      member = { login: owner, repo: full, dir: info.dir };
    }
    if (!member || optedOut) continue;
    const existing = members.get(owner.toLowerCase());
    if (existing && existing.repo.split("/")[1].toLowerCase() === owner.toLowerCase() && name.toLowerCase() !== owner.toLowerCase()) continue;
    members.set(owner.toLowerCase(), member);
  }
  for (const member of members.values()) {
    const text = await fetchText(`${rawUrl()}/${member.repo}/HEAD/${member.dir}/state.json`, 5e3);
    if (!text) continue;
    try {
      const raw = JSON.parse(text);
      if (isFur(raw.fur)) member.fur = raw.fur;
      if (isMood(raw.mood)) member.mood = raw.mood;
    } catch {
    }
  }
  const list = [...members.values()].sort((a, b) => a.login.toLowerCase().localeCompare(b.login.toLowerCase()));
  if (list.length === 0 && (previous?.members.length ?? 0) > 0) {
    log.warn("Code search found nobody, which is more likely a search hiccup than everyone leaving. Keeping the old list.");
    return null;
  }
  if (incomplete && list.length < (previous?.members.length ?? 0)) {
    log.warn("Code search timed out and returned fewer sea lions than before. Keeping the old list.");
    return null;
  }
  return { updated: now.toISOString(), count: list.length, members: list };
}
function sameMembers(a, b) {
  return !!a && JSON.stringify(a.members) === JSON.stringify(b.members);
}
function serializeColony(file) {
  return `${JSON.stringify(JSON.parse(JSON.stringify(file)), null, 2)}
`;
}

// src/commit.ts
var import_node_crypto2 = require("node:crypto");
function blobSha(content) {
  const buf = Buffer.from(content, "utf8");
  return (0, import_node_crypto2.createHash)("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
}
var branchCache = /* @__PURE__ */ new Map();
var refPath = (branch) => branch.split("/").map(encodeURIComponent).join("/");
async function readHead(gh, ref) {
  const base = `/repos/${ref.owner}/${ref.repo}`;
  let branch = branchCache.get(base);
  if (!branch) {
    branch = (await gh.get(base)).default_branch;
    branchCache.set(base, branch);
  }
  let commit;
  try {
    commit = (await gh.get(`${base}/git/ref/heads/${refPath(branch)}`)).object.sha;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
      throw new Error(`${ref.owner}/${ref.repo} has no commits yet. Add a README to it first, then run rookery again.`);
    }
    throw err;
  }
  const tree = (await gh.get(`${base}/git/commits/${commit}`)).tree.sha;
  const listing = await gh.get(`${base}/git/trees/${tree}?recursive=1`);
  const blobs = new Map(listing.tree.filter((e) => e.type === "blob").map((e) => [e.path, e.sha]));
  return { branch, commit, tree, blobs };
}
async function readText(gh, ref, head, path) {
  const sha = head.blobs.get(path);
  if (!sha) return null;
  const blob = await gh.get(`/repos/${ref.owner}/${ref.repo}/git/blobs/${sha}`);
  return Buffer.from(blob.content, blob.encoding === "base64" ? "base64" : "utf8").toString("utf8");
}
async function commitWithRetry(gh, ref, produce, attempts = 5) {
  const base = `/repos/${ref.owner}/${ref.repo}`;
  for (let attempt = 1; ; attempt++) {
    const head = await readHead(gh, ref);
    const plan = await produce(head);
    if (!plan) return "skipped";
    const changed = plan.files.filter((f) => head.blobs.get(f.path) !== blobSha(f.content));
    if (changed.length === 0) return "unchanged";
    const tree = await gh.post(`${base}/git/trees`, {
      base_tree: head.tree,
      tree: changed.map((f) => ({ path: f.path, mode: "100644", type: "blob", content: f.content }))
    });
    const commit = await gh.post(`${base}/git/commits`, { message: plan.message, tree: tree.sha, parents: [head.commit] });
    try {
      await gh.patch(`${base}/git/refs/heads/${refPath(head.branch)}`, { sha: commit.sha, force: false });
      return "committed";
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && attempt < attempts) {
        await sleep(500 + Math.random() * 1500 * attempt);
        continue;
      }
      throw err;
    }
  }
}

// src/i18n.ts
var BUBBLES = {
  fed: { gn: "Aguyje @{user}!", en: "Thanks @{user}!", es: "\xA1Gracias @{user}!" },
  release: { gn: "{tag} os\u1EBDma!", en: "Shipped {tag}!", es: "\xA1Sali\xF3 {tag}!" },
  merged1: { gn: "PR oike!", en: "PR merged!", es: "\xA1Entr\xF3 el PR!" },
  mergedN: { gn: "{n} PR oike!", en: "{n} PRs merged!", es: "\xA1Entraron {n} PRs!" },
  stars1: { gn: "Mbyja pyahu!", en: "A new star!", es: "\xA1Una estrella nueva!" },
  starsN: { gn: "+{n} mbyja!", en: "+{n} stars!", es: "\xA1+{n} estrellas!" },
  follower1: { gn: "Ir\u0169 pyahu!", en: "New friend!", es: "\xA1Nuevo amigo!" },
  followerN: { gn: "+{n} ir\u0169 pyahu!", en: "+{n} new friends!", es: "\xA1+{n} amigos nuevos!" },
  diving: { gn: "Aike {repo}-pe", en: "Deep in {repo}", es: "Metido en {repo}" },
  active: { gn: "Amba'apo h\xEDna!", en: "Busy day!", es: "\xA1D\xEDa movido!" },
  chill: { gn: "Ajepytu'u", en: "Just chillin'", es: "Tranqui nom\xE1s" },
  sunbathing: { gn: "Kuarahy por\xE3...", en: "Sunbathing...", es: "Tomando sol..." },
  sleeping: { gn: "Ake... zzz", en: "Napping... zzz", es: "Siestita... zzz" }
};
var UI = {
  cta: { gn: "Embou pete\u0129 pira", en: "Click to toss a fish", es: "Hac\xE9 clic y tirale un pez" },
  streak1: { gn: "1 \xE1ra", en: "1-day streak", es: "Racha de 1 d\xEDa" },
  streakN: { gn: "{n} \xE1ra", en: "{n}-day streak", es: "Racha de {n} d\xEDas" },
  fish1: { gn: "1 pira \xB7 @{user}", en: "1 fish \xB7 from @{user}", es: "1 pez \xB7 de @{user}" },
  fishN: { gn: "{n} pira \xB7 @{user}", en: "{n} fish \xB7 last from @{user}", es: "{n} peces \xB7 el \xFAltimo de @{user}" },
  colony1: { gn: "rookery \xB7 1 lobo marino", en: "rookery \xB7 1 sea lion", es: "rookery \xB7 1 lobo marino" },
  colonyN: { gn: "rookery \xB7 {n} lobo marino", en: "rookery \xB7 {n} sea lions", es: "rookery \xB7 {n} lobos marinos" }
};
function cut(text, max) {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}\u2026`;
}
function fill(line, vars) {
  const one = (template) => template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ""));
  return { gn: one(line.gn), en: one(line.en), es: one(line.es) };
}
function bubble(mood) {
  const vars = {
    user: mood.user ? cut(mood.user, 15) : "",
    n: mood.n,
    repo: mood.repo ? cut(mood.repo, 16) : "",
    tag: mood.tag ? cut(mood.tag, 12) : ""
  };
  const plural = (mood.n ?? 1) === 1 ? "1" : "N";
  switch (mood.kind) {
    case "merged":
      return fill(BUBBLES[`merged${plural}`], vars);
    case "stars":
      return fill(BUBBLES[`stars${plural}`], vars);
    case "follower":
      return fill(BUBBLES[`follower${plural}`], vars);
    default:
      return fill(BUBBLES[mood.kind], vars);
  }
}
function ctaLine() {
  return UI.cta;
}
function streakLine(days) {
  return fill(days === 1 ? UI.streak1 : UI.streakN, { n: days });
}
function fishLine(total, user) {
  return fill(total === 1 ? UI.fish1 : UI.fishN, { n: total, user: cut(user, 15) });
}
function colonyLine(count) {
  return fill(count === 1 ? UI.colony1 : UI.colonyN, { n: count });
}
function fishComment(result, user, profileUrl) {
  if (result === "fed") {
    return [
      `\u{1F41F} **Caught it!** Thanks @${user}, the sea lion is happy.`,
      `\u{1F41F} **\xA1Lo atrap\xF3!** Gracias @${user}, el lobo marino est\xE1 feliz.`,
      `\u{1F41F} **Aguyje @${user}!** Lobo marino ovy'aiterei.`,
      "",
      `<sub>[See it on the profile](${profileUrl}) \xB7 made with rookery</sub>`
    ].join("\n");
  }
  return [
    "\u{1F41F} Already had your fish today, come back tomorrow!",
    "\u{1F41F} Ya comi\xF3 tu pez de hoy, \xA1volv\xE9 ma\xF1ana!",
    "\u{1F41F} Ko'\u1EBDr\xF5 eju jey!",
    "",
    `<sub>[See it on the profile](${profileUrl}) \xB7 made with rookery</sub>`
  ].join("\n");
}

// src/mood.ts
var FED_FOR = 12 * HOUR;
function pickMood(activity, state, now) {
  const t = now.getTime();
  const since = (iso) => iso ? t - Date.parse(iso) : Number.POSITIVE_INFINITY;
  if (state.fish.last && since(state.fish.last.at) < FED_FOR) return { kind: "fed", user: state.fish.last.user };
  const release = activity.releases[0];
  if (release) return { kind: "release", tag: release.tag, repo: release.repo };
  if (activity.mergedPRs.length > 0) {
    return { kind: "merged", n: activity.mergedPRs.length, repo: activity.mergedPRs[0].repo.split("/").pop() };
  }
  if (state.recent.stars && since(state.recent.stars.at) < DAY) return { kind: "stars", n: state.recent.stars.n };
  if (state.recent.followers && since(state.recent.followers.at) < DAY) return { kind: "follower", n: state.recent.followers.n };
  const idle = since(activity.lastActiveAt);
  const top = activity.topRepo;
  if (top && idle < 2 * DAY && activity.weekCommits >= 6 && top.count / activity.weekCommits >= 0.7) {
    return { kind: "diving", repo: top.name, depth: Math.min(1, top.count / 30) };
  }
  if (idle < DAY) return { kind: "active" };
  if (idle < 3 * DAY) return { kind: "chill" };
  if (idle < 14 * DAY) return { kind: "sunbathing" };
  return { kind: "sleeping" };
}

// src/render/palette.ts
var FUR = {
  brown: { o: "#3b2416", s: "#6e4529", B: "#8f5d3b", l: "#b8875e" },
  golden: { o: "#4a3014", s: "#91672f", B: "#b9894a", l: "#dcb479" },
  dark: { o: "#1c1410", s: "#3e2e25", B: "#574236", l: "#7a6150" },
  silver: { o: "#2b2e34", s: "#686c74", B: "#8d929a", l: "#bcc1c8" }
};
function furPalette(fur) {
  const f = FUR[fur];
  return { o: f.o, s: f.s, B: f.B, l: f.l, e: "#141414", n: "#1b1b1b", m: "#b03a48", h: "#eadbc4", w: "#ffffff" };
}
var SKY = ["#5aaee6", "#6fbbec", "#86c8f0", "#9fd5f4", "#b9e1f7"];
var SEA = { foam: "#eaf8ff", crest: "#9ad6f2", top: "#3c97cc", mid: "#2b7bb0", deep: "#1f6195", abyss: "#174d7a" };
var INK = "#10273d";

// src/render/props.ts
var BALL = {
  w: 7,
  h: 7,
  rows: ["..ooo..", ".oRWWo.", "oRRWUUo", "oRWWWUo", "oYWWUUo", ".oYYUo.", "..ooo.."]
};
var BALL_PAL = { o: "#2a1d1d", R: "#e84545", W: "#fdfdfd", U: "#3d7de3", Y: "#f4c542" };
var FISH = {
  w: 10,
  h: 5,
  rows: ["..oooo..oo", ".oLLLLooSo", "oeSSSSSSo.", ".oDDDDooSo", "..oooo..oo"]
};
var FISH_PAL = { o: "#1e3a52", L: "#d7ecf7", S: "#94bed6", D: "#6593b2", e: "#0d1b26" };
var SHADES = { w: 7, h: 2, rows: ["ooookkk", "....kgk"] };
var SHADES_PAL = { o: "#1a1a1a", k: "#121212", g: "#7fb3e6" };
var SPARKLE = { w: 5, h: 5, rows: ["..y..", "..Y..", "yYWYy", "..Y..", "..y.."] };
var SPARKLE_PAL = { y: "#f7c948", Y: "#ffe27a", W: "#ffffff" };
var BUOY = {
  w: 7,
  h: 12,
  rows: ["...L...", "...o...", "..oRo..", "..oRo..", ".oWWWo.", ".oRRRo.", ".oWWWo.", "oRRRRRo", "oWWWWWo", "oRRRRRo", "oRRRRRo", ".ooooo."]
};
var BUOY_PAL = { o: "#3a1414", R: "#e24b3b", W: "#fbf4ea", L: "#ffe27a" };
var CLOUD = {
  w: 18,
  h: 6,
  rows: [
    "......WWWW........",
    "....WWWWWWWW.WW...",
    "..WWWWWWWWWWWWWW..",
    ".WWWWWWWWWWWWWWWW.",
    "WWWWWWWWWWWWWWWWWW",
    ".cccccccccccccccc."
  ]
};
var CLOUD_PAL = { W: "#ffffff", c: "#d9edf9" };
var SUN_PAL = { c: "#ffe58a", y: "#ffd24d", r: "#ffeaa3" };
var MOON_PAL = { c: "#f4f1de", y: "#d9d4b8" };
var HEART = { w: 7, h: 6, rows: [".oo.oo.", "oRRoRRo", "oRRRRRo", ".oRRRo.", "..oRo..", "...o..."] };
var HEART_PAL = { o: "#5a1420", R: "#ef5a6f" };
var SPLASH = { w: 9, h: 4, rows: [".w..w..w.", "w.w.w.w.w", ".wwwwwww.", "ccccccccc"] };
var SPLASH_PAL = { w: "#ffffff", c: "#bfe7fb" };
var BARK = { w: 4, h: 7, rows: ["...o", "..o.", "....", "oo..", "....", "..o.", "...o"] };
var BARK_PAL = { o: "#10273d" };
function moon(radius = 5) {
  const size = radius * 2 + 1;
  const rows = [];
  for (let y = 0; y < size; y++) {
    let line = "";
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - radius, y - radius);
      const cut2 = Math.hypot(x - radius - 3, y - radius + 2);
      line += d <= radius + 0.3 && cut2 > radius - 0.5 ? d > radius - 1 ? "y" : "c" : ".";
    }
    rows.push(line);
  }
  return { w: size, h: size, rows };
}
function sun(radius = 5) {
  const size = radius * 2 + 7;
  const mid = (size - 1) / 2;
  const rows = [];
  for (let y = 0; y < size; y++) {
    let line = "";
    for (let x = 0; x < size; x++) {
      const dx = x - mid;
      const dy = y - mid;
      const d = Math.hypot(dx, dy);
      const ray = (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)) && d > radius + 1.5 && d < radius + 3.6;
      line += d <= radius - 1.2 ? "c" : d <= radius + 0.4 ? "y" : ray ? "r" : ".";
    }
    rows.push(line);
  }
  return { w: size, h: size, rows };
}
function hoop(w = 9, h = 19) {
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const rows = [];
  for (let y = 0; y < h; y++) {
    let line = "";
    for (let x = 0; x < w; x++) {
      const nx = (x - cx) / (cx + 0.5);
      const ny = (y - cy) / (cy + 0.5);
      const d = Math.hypot(nx, ny);
      const ring = d <= 1 && d >= 0.62;
      line += ring ? Math.floor((y + 1) / 3) % 2 === 0 ? "R" : "W" : ".";
    }
    rows.push(line);
  }
  return { w, h, rows };
}
var HOOP_PAL = { R: "#e5483a", W: "#fff6e8" };
var ROCK_PAL = { o: "#2f2b28", d: "#5a544e", r: "#77706a", R: "#958d85", H: "#b2aaa1", g: "#5e8a4a", G: "#79a85e" };
function rock(w, h, seed, flat = 0.55) {
  const rand = seeded(seed);
  const raw = [];
  for (let x = 0; x < w; x++) {
    const u = Math.abs(x / (w - 1) * 2 - 1);
    const shoulder = Math.max(0, (u - flat) / (1 - flat));
    raw.push(shoulder ** 1.6 * (h - 3) + (rand() - 0.5) * 1.6);
  }
  const top = raw.map((v, i) => Math.round(((raw[i - 1] ?? v) + v * 2 + (raw[i + 1] ?? v)) / 4) + 1);
  const inside = (x, y) => x >= 0 && x < w && y >= 0 && y < h && y >= top[x];
  const moss = /* @__PURE__ */ new Set();
  for (let i = 0; i < Math.max(2, Math.floor(w / 12)); i++) moss.add(Math.floor(rand() * w));
  return shape(w, h, inside, (x, y, edge) => {
    if (edge && y !== h - 1) return "o";
    const depth = y - top[x];
    if (depth <= 1 && [...moss].some((m) => Math.abs(m - x) <= 1)) return depth === 0 ? "G" : "g";
    if (depth === 1) return "H";
    if (depth === 2) return "R";
    if (x < w * 0.25 || depth > h * 0.55) return "d";
    return (x * 7 + y * 13) % 11 === 0 ? "d" : "r";
  });
}

// src/render/sealion.ts
var SEA_LION = {
  sit: { w: 28, h: 24, rows: [
    "................oooo........",
    "...............osBBloo......",
    "..............osBBBBelo.....",
    "..............osoBBBeBloo...",
    "..............osBBBBBBBBln..",
    "...............osBBBBBBhsnn.",
    "...............osBBBBBsoo...",
    "...............osBBBBlo.....",
    "..............osBBBllo......",
    ".............osBBBBBllo.....",
    "............osBBBBBBBllo....",
    "..........ooBBBBBBBBBllo....",
    "........ooBBBBBBBBBBBBllo...",
    ".......osBBBBBBBBBBBooolo...",
    "......osBBBBBBBBBBBosBloo...",
    ".....osBBBBBBBBBBBBosBloo...",
    "....osBBBBBBBBBBBBBBosBlo...",
    "....osBBBBBBBBBBBBBBosBlo...",
    "...osBBBBBBBBBBBBBBBBosBlo..",
    "...osBBBBBBBBBBBBBBBBosBlo..",
    ".ooosBBBBBBBBBBBBBBBlosBBlo.",
    "osBosssssssssssssssssosBBlo.",
    "oossoooooooooooooooooossssso",
    "..ooooo...............oooooo"
  ] },
  blink: { w: 28, h: 24, rows: [
    "................oooo........",
    "...............osBBloo......",
    "..............osBBBBBlo.....",
    "..............osoBBooBloo...",
    "..............osBBBBBBBBln..",
    "...............osBBBBBBhsnn.",
    "...............osBBBBBsoo...",
    "...............osBBBBlo.....",
    "..............osBBBllo......",
    ".............osBBBBBllo.....",
    "............osBBBBBBBllo....",
    "..........ooBBBBBBBBBllo....",
    "........ooBBBBBBBBBBBBllo...",
    ".......osBBBBBBBBBBBooolo...",
    "......osBBBBBBBBBBBosBloo...",
    ".....osBBBBBBBBBBBBosBloo...",
    "....osBBBBBBBBBBBBBBosBlo...",
    "....osBBBBBBBBBBBBBBosBlo...",
    "...osBBBBBBBBBBBBBBBBosBlo..",
    "...osBBBBBBBBBBBBBBBBosBlo..",
    ".ooosBBBBBBBBBBBBBBBlosBBlo.",
    "osBosssssssssssssssssosBBlo.",
    "oossoooooooooooooooooossssso",
    "..ooooo...............oooooo"
  ] },
  clap: { w: 28, h: 24, rows: [
    "................oooo........",
    "...............osBBloo......",
    "..............osBBBBelo.....",
    "..............osoBBBeBloo...",
    "..............osBBBBBBBBln..",
    "...............osBBBBBBhsnn.",
    "...............osBBBBBsoo...",
    "...............osBBBBlo.....",
    "..............osBBBllo......",
    ".............osBBBBBllo.....",
    "............osBBBBBBBlooo...",
    "..........ooBBBBBBBBBolBloo.",
    "........ooBBBBBBBBBBBollBBlo",
    ".......osBBBBBBBBBBBBosBBsso",
    "......osBBBBBBBBBBBBBBossoo.",
    ".....osBBBBBBBBBBBBBBBooo...",
    "....osBBBBBBBBBBBBBBBBBlo...",
    "....osBBBBBBBBBBBBBBBBBlo...",
    "...osBBBBBBBBBBBBBBBBBBlo...",
    "...osBBBBBBBBBBBBBBBBBBlo...",
    ".ooosBBBBBBBBBBBBBBBBBlo....",
    "osBossssssssssssssssssso....",
    "oossooooooooooooooooooo.....",
    "..ooooo....................."
  ] },
  up: { w: 28, h: 26, rows: [
    "......................oon...",
    "....................ooBBnn..",
    "..................ooBBBBBlo.",
    "................ooBBeBBhBlo.",
    "...............osBBBeBBBlo..",
    "...............osoBBBBBBlo..",
    "...............osBBBBlllo...",
    "................osBBBllso...",
    "................osBBBllo....",
    "...............osBBBllo.....",
    "..............osBBBBllo.....",
    ".............osBBBBBllo.....",
    "............osBBBBBBBllo....",
    "..........ooBBBBBBBBBllo....",
    "........ooBBBBBBBBBBBBllo...",
    ".......osBBBBBBBBBBBooolo...",
    "......osBBBBBBBBBBBosBloo...",
    ".....osBBBBBBBBBBBBosBloo...",
    "....osBBBBBBBBBBBBBBosBlo...",
    "....osBBBBBBBBBBBBBBosBlo...",
    "...osBBBBBBBBBBBBBBBBosBlo..",
    "...osBBBBBBBBBBBBBBBBosBlo..",
    ".ooosBBBBBBBBBBBBBBBlosBBlo.",
    "osBosssssssssssssssssosBBlo.",
    "oossoooooooooooooooooossssso",
    "..ooooo...............oooooo"
  ] },
  upOpen: { w: 28, h: 26, rows: [
    "......................oon...",
    "....................ooBBnn..",
    "..................ooBBBBBoo.",
    "................ooBBeBBhmmo.",
    "...............osBBBeBBmmo..",
    "...............osoBBBBoooo..",
    "...............osBBBBlllo...",
    "................osBBBllso...",
    "................osBBBllo....",
    "...............osBBBllo.....",
    "..............osBBBBllo.....",
    ".............osBBBBBllo.....",
    "............osBBBBBBBllo....",
    "..........ooBBBBBBBBBllo....",
    "........ooBBBBBBBBBBBBllo...",
    ".......osBBBBBBBBBBBooolo...",
    "......osBBBBBBBBBBBosBloo...",
    ".....osBBBBBBBBBBBBosBloo...",
    "....osBBBBBBBBBBBBBBosBlo...",
    "....osBBBBBBBBBBBBBBosBlo...",
    "...osBBBBBBBBBBBBBBBBosBlo..",
    "...osBBBBBBBBBBBBBBBBosBlo..",
    ".ooosBBBBBBBBBBBBBBBlosBBlo.",
    "osBosssssssssssssssssosBBlo.",
    "oossoooooooooooooooooossssso",
    "..ooooo...............oooooo"
  ] },
  swim1: { w: 32, h: 12, rows: [
    "......................ooooo.....",
    "ooo.........ooooooooooBBBBloo...",
    "osso...oooooBBBBBBBBBBBBBBeBlo..",
    ".ooooooBBBBBBBBBBBBBBBBoBBBBBlo.",
    "..ooBBBBBBBBBBBBBBBBBBBBBBBBBBnn",
    ".ossBBBBBBBBBBBBBBBBBBBBBBBBBhsn",
    ".ooosssBBBBBBBBBBooooBBBBBBssoo.",
    "ossoooossssBBBBoossoBBBBsssoo...",
    "ooo....oooossoossoosssssooo.....",
    "...........oossooooooooo........",
    "...........oooo.................",
    "................................"
  ] },
  swim2: { w: 32, h: 12, rows: [
    "......................ooooo.....",
    "ooo.........ooooooooooBBBBloo...",
    "osso...oooooBBBBBBBBBBBBBBeBlo..",
    ".ooooooBBBBBBBBBBBBBBBBoBBBBBlo.",
    "..ooBBBBBBBBBBBBBBBBBBBBBBBBBBnn",
    ".ossBBBBBBBBBBBBBBBBBBBBBBBBBhsn",
    ".ooosssBBBBBBBBBBBBooooBBBBssoo.",
    "ossoooossssBBBBBBBBosBlosssoo...",
    "ooo....oooosssssssssosBlooo.....",
    "...........ooooooooooosso.......",
    "......................oooo......",
    "................................"
  ] },
  lie: { w: 30, h: 12, rows: [
    "..............................",
    "..............................",
    ".........ooooooo..............",
    "......oooBBBBBBlooo...........",
    "....ooBBBBBBBBBBBBloo.oooo....",
    "...osBBBBBBBBBBBBBBBlosBBloo..",
    "..osBBBBBBBBBBBBBBBBBosoBeBlo.",
    ".osBBBBBBBBBBBBBBBBBBosBBeBBnn",
    "oosBBBBBBBBBBBBBBBBBBosBBBBhsn",
    "osBBBBBBBBBBBoooooooBosssssso.",
    "osssssssssssosssssssosoooooo..",
    ".oooooooooooooooooooooooo....."
  ] },
  lie2: { w: 30, h: 12, rows: [
    "..............................",
    "..........ooooo...............",
    ".......oooBBBBlooo............",
    ".....ooBBBBBBBBBBloo..........",
    "....osBBBBBBBBBBBBBlo.oooo....",
    "...osBBBBBBBBBBBBBBBlosBBloo..",
    "..osBBBBBBBBBBBBBBBBBosoBeBlo.",
    ".osBBBBBBBBBBBBBBBBBBosBBeBBnn",
    "oosBBBBBBBBBBBBBBBBBBosBBBBhsn",
    "osBBBBBBBBBBBoooooooBosssssso.",
    "osssssssssssosssssssosoooooo..",
    ".oooooooooooooooooooooooo....."
  ] },
  sleep1: { w: 30, h: 12, rows: [
    "..............................",
    "..............................",
    ".........ooooooo..............",
    "......oooBBBBBBlooo...........",
    "....ooBBBBBBBBBBBBloo.oooo....",
    "...osBBBBBBBBBBBBBBBlosBBloo..",
    "..osBBBBBBBBBBBBBBBBBosoBBBlo.",
    ".osBBBBBBBBBBBBBBBBBBosBooBBnn",
    "oosBBBBBBBBBBBBBBBBBBosBBBBhsn",
    "osBBBBBBBBBBBoooooooBosssssso.",
    "osssssssssssosssssssosoooooo..",
    ".oooooooooooooooooooooooo....."
  ] },
  sleep2: { w: 30, h: 12, rows: [
    "..............................",
    "..........ooooo...............",
    ".......oooBBBBlooo............",
    ".....ooBBBBBBBBBBloo..........",
    "....osBBBBBBBBBBBBBlo.oooo....",
    "...osBBBBBBBBBBBBBBBlosBBloo..",
    "..osBBBBBBBBBBBBBBBBBosoBBBlo.",
    ".osBBBBBBBBBBBBBBBBBBosBooBBnn",
    "oosBBBBBBBBBBBBBBBBBBosBBBBhsn",
    "osBBBBBBBBBBBoooooooBosssssso.",
    "osssssssssssosssssssosoooooo..",
    ".oooooooooooooooooooooooo....."
  ] }
};

// src/render/text.ts
var segmenter = new Intl.Segmenter(void 0, { granularity: "grapheme" });
function graphemes(text) {
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}
function textWidth(text, size) {
  return graphemes(text) * size * 0.6;
}
function esc(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// src/render/scene.ts
var W = 192;
var H = 80;
var SCALE = 4;
var WATER = 54;
var GROUND = 49;
var SEAL_X = 28;
var COLONY_GROUND = 51;
var FONT = `ui-monospace,SFMono-Regular,Menlo,Consolas,'DejaVu Sans Mono','Liberation Mono',monospace`;
var LANG_CYCLE = 9;
var NIGHT_SKY = ["#0d1a35", "#122243", "#182b52", "#1f3561", "#283f6f"];
var NIGHT_SEA = { foam: "#9fb8d6", crest: "#5d7fa8", top: "#21466f", mid: "#1a3a5f", deep: "#14304f", abyss: "#0f2640" };
var fmt = (n) => +n.toFixed(2);
var Css = class {
  frames = /* @__PURE__ */ new Map();
  classes = /* @__PURE__ */ new Map();
  keyframes(body) {
    let name = this.frames.get(body);
    if (!name) {
      name = `k${this.frames.size}`;
      this.frames.set(body, name);
    }
    return name;
  }
  cls(rule) {
    let name = this.classes.get(rule);
    if (!name) {
      name = `c${this.classes.size}`;
      this.classes.set(rule, name);
    }
    return name;
  }
  toString() {
    const frames2 = [...this.frames].map(([body, name]) => `@keyframes ${name}{${body}}`).join("");
    const classes = [...this.classes].map(([rule, name]) => `.${name}{${rule}}`).join("");
    return frames2 + classes;
  }
};
function visibleDuring(ranges) {
  const out = [];
  let cursor = 0;
  for (const [a, b] of ranges) {
    if (a > cursor) out.push(`${fmt(cursor)}%{opacity:0}`, `${fmt(a - 0.01)}%{opacity:0}`);
    out.push(`${fmt(a)}%{opacity:1}`, `${fmt(b)}%{opacity:1}`);
    cursor = b + 0.01;
  }
  if (cursor < 100) out.push(`${fmt(cursor)}%{opacity:0}`, "100%{opacity:0}");
  return out.join("");
}
function frames(css, content, ranges, seconds, neighbor2 = false) {
  const name = css.keyframes(visibleDuring(ranges));
  const visibleAtStart = ranges[0]?.[0] === 0 ? 1 : 0;
  const delay = neighbor2 ? ";animation-delay:var(--d,0s)" : "";
  return `<g class="${css.cls(`opacity:${visibleAtStart};animation:${name} ${seconds}s linear infinite${delay}`)}">${content}</g>`;
}
function motion(css, content, body, seconds, extra = "") {
  const name = css.keyframes(body);
  return `<g class="${css.cls(`animation:${name} ${seconds}s linear infinite${extra}`)}">${content}</g>`;
}
function langTurn(css, content, index, count) {
  if (count === 1) return content;
  const seg = 100 / count;
  const fade = 2;
  const a = index * seg;
  const b = (index + 1) * seg;
  const body = index === 0 ? `0%{opacity:1}${fmt(b - fade)}%{opacity:1}${fmt(b)}%{opacity:0}${fmt(100 - fade)}%{opacity:0}100%{opacity:1}` : `0%{opacity:0}${fmt(a - fade)}%{opacity:0}${fmt(a)}%{opacity:1}${fmt(b - fade)}%{opacity:1}${fmt(b)}%{opacity:0}${b < 100 ? "100%{opacity:0}" : ""}`;
  const name = css.keyframes(body);
  return `<g class="${css.cls(`opacity:${index === 0 ? 1 : 0};animation:${name} ${LANG_CYCLE}s linear infinite`)}">${content}</g>`;
}
function langs(setting) {
  return setting === "all" ? [...LANGS] : [setting];
}
function seal(name, pal, x, ground, flip = false) {
  const sprite = SEA_LION[name];
  return drawSprite(sprite, pal, x, ground - sprite.h, flip);
}
function label(css, text, x, y, anchor, size = 3.2) {
  const cls = css.cls(`font:700 ${size}px ${FONT};fill:#fff;paint-order:stroke;stroke:${INK};stroke-width:.9px;stroke-linejoin:round`);
  return `<text x="${fmt(x)}" y="${fmt(y)}" text-anchor="${anchor}" class="${cls}">${esc(text)}</text>`;
}
function cyclingLabel(css, line, setting, x, y, anchor) {
  const list = langs(setting);
  return list.map((lang, i) => langTurn(css, label(css, line[lang], x, y, anchor), i, list.length)).join("");
}
function boxPath(x, y, w, h) {
  return `M${x} ${y - 1}h${w}v1h1v${h}h-1v1h-${w}v-1h-1v-${h}h1z`;
}
function speech(css, line, setting, spot) {
  const size = 4;
  const h = 9;
  const list = langs(setting);
  const text = css.cls(`font:700 ${size}px ${FONT};fill:#1d2733`);
  return list.map((lang, i) => {
    const w = Math.ceil(textWidth(line[lang], size)) + 6;
    const x = Math.min(spot.x, W - w - 3);
    const y = spot.bottom - h;
    let svg = `<path fill="rgba(16,39,61,.28)" d="${boxPath(x + 1, y + 1, w, h)}"/>`;
    svg += `<path fill="${INK}" d="${boxPath(x, y, w, h)}"/><path fill="#fff" d="M${x} ${y}h${w}v${h}h-${w}z"/>`;
    if (spot.tail) {
      const tail = { w: 6, h: 4, rows: [".oWWWo", "oWWWo.", "oWWo..", "oo...."] };
      svg += drawSprite(tail, { o: INK, W: "#fff" }, spot.x + 1, spot.bottom);
    }
    for (const [dx, dy] of spot.dots ?? []) {
      svg += `<path fill="${INK}" d="M${dx} ${dy - 1}h2v1h1v2h-1v1h-2v-1h-1v-2h1z"/><path fill="#fff" d="M${dx} ${dy}h2v2h-2z"/>`;
    }
    svg += `<text x="${x + 3}" y="${fmt(y + 6.3)}" class="${text}">${esc(line[lang])}</text>`;
    return langTurn(css, svg, i, list.length);
  }).join("");
}
function sky(css, night, seed) {
  const colors = night ? NIGHT_SKY : SKY;
  const bands = [0, 10, 20, 31, 42, WATER];
  let svg = "";
  for (let i = 0; i < colors.length; i++) {
    svg += `<path fill="${colors[i]}" d="M0 ${bands[i]}h${W}v${bands[i + 1] - bands[i]}h-${W}z"/>`;
    if (i > 0) {
      let d = "";
      for (let x = i % 2; x < W; x += 2) d += `M${x} ${bands[i]}h1v1h-1z`;
      svg += `<path fill="${colors[i - 1]}" d="${d}"/>`;
    }
  }
  if (night) {
    const rand = seeded(seed);
    for (let i = 0; i < 26; i++) {
      const x = Math.floor(rand() * W);
      const y = Math.floor(rand() * 44);
      if (x < 76 && y < 11) continue;
      const star = `<path fill="#fdf6d8" d="M${x} ${y}h1v1h-1z"/>`;
      const delay = fmt(rand() * 3);
      svg += i % 3 === 0 ? motion(css, star, "0%,100%{opacity:1}50%{opacity:.2}", 3, `;animation-delay:-${delay}s`) : star;
    }
    svg += drawSprite(moon(5), MOON_PAL, 160, 8);
  } else {
    svg += drawSprite(sun(5), SUN_PAL, 160, 6);
    svg += motion(css, drawSprite(CLOUD, CLOUD_PAL, 0, 16), `0%{transform:translateX(-24px)}100%{transform:translateX(${W + 4}px)}`, 80, ";animation-delay:-30s");
    svg += motion(css, drawSprite(CLOUD, CLOUD_PAL, 0, 30), `0%{transform:translateX(-24px)}100%{transform:translateX(${W + 4}px)}`, 110, ";animation-delay:-85s");
  }
  return svg;
}
function seaBack(css, night) {
  const s = night ? NIGHT_SEA : SEA;
  let svg = `<path fill="${s.top}" d="M0 ${WATER}h${W}v4h-${W}z"/>`;
  svg += `<path fill="${s.mid}" d="M0 ${WATER + 4}h${W}v7h-${W}z"/>`;
  svg += `<path fill="${s.deep}" d="M0 ${WATER + 11}h${W}v8h-${W}z"/>`;
  svg += `<path fill="${s.abyss}" d="M0 ${WATER + 19}h${W}v${H - WATER - 19}h-${W}z"/>`;
  let foam = "";
  let crest = "";
  for (let x = -12; x < W + 12; x += 12) {
    foam += `M${x} ${WATER}h4v1h-4z`;
    crest += `M${x + 6} ${WATER + 1}h3v1h-3z`;
  }
  svg += motion(css, `<path fill="${s.foam}" d="${foam}"/><path fill="${s.crest}" d="${crest}"/>`, "0%{transform:translateX(0)}100%{transform:translateX(-12px)}", 3);
  return svg;
}
function seaFront(css, night) {
  const s = night ? NIGHT_SEA : SEA;
  let svg = `<path fill="${s.mid}" opacity=".5" d="M0 ${WATER + 3}h${W}v${H - WATER - 3}h-${W}z"/>`;
  let lines = "";
  for (let x = -16; x < W + 16; x += 16) {
    lines += `M${x} ${WATER + 8}h5v1h-5z M${x + 9} ${WATER + 15}h4v1h-4z M${x + 3} ${WATER + 22}h3v1h-3z`;
  }
  svg += motion(css, `<path fill="${s.crest}" opacity=".45" d="${lines}"/>`, "0%{transform:translateX(-16px)}100%{transform:translateX(0)}", 7);
  return svg;
}
function arcKeyframes() {
  const stops = ["0%{transform:translate(-20px,26px) rotate(-55deg);opacity:0}"];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = -20 + 40 * t;
    const y = 26 - 104 * t * (1 - t);
    const angle = Math.max(-55, Math.min(55, Math.atan2(-104 * (1 - 2 * t), 40) * 180 / Math.PI));
    const pct = 6 + 66 * t;
    stops.push(`${fmt(pct)}%{transform:translate(${fmt(x)}px,${fmt(y)}px) rotate(${fmt(angle)}deg);opacity:1}`);
  }
  stops.push("72.5%{opacity:0}100%{transform:translate(20px,26px) rotate(55deg);opacity:0}");
  return stops.join("");
}
function mainStage(css, mood, pal) {
  const sitY = GROUND;
  const head = { x: 58, bottom: 21, tail: true };
  const low = { x: 58, bottom: 37, tail: true };
  const twinkle = "0%,100%{opacity:0}40%,60%{opacity:1}";
  switch (mood.kind) {
    case "fed": {
      const ups = frames(css, seal("up", pal, SEAL_X, sitY), [[0, 34], [46, 52], [58, 64]], 4);
      const open = frames(css, seal("upOpen", pal, SEAL_X, sitY), [[34, 46], [52, 58], [64, 70]], 4);
      const sit = frames(css, seal("sit", pal, SEAL_X, sitY), [[70, 100]], 4);
      const fishPath = "0%{transform:translate(-24px,-44px) rotate(-30deg);opacity:1}12%{transform:translate(-16px,-38px) rotate(-45deg)}24%{transform:translate(-9px,-26px) rotate(-60deg)}32%{transform:translate(-3px,-11px) rotate(-80deg)}37%{transform:translate(0,0) rotate(-90deg);opacity:1}37.5%{opacity:0}100%{transform:translate(0,0) rotate(-90deg);opacity:0}";
      const fish = motion(css, drawSprite(FISH, FISH_PAL, 48, 17), fishPath, 4, ";transform-box:fill-box;transform-origin:center");
      const heart = motion(
        css,
        drawSprite(HEART, HEART_PAL, 41, 15),
        "0%,72%{opacity:0;transform:translateY(0)}75%{opacity:1}92%{opacity:1;transform:translateY(-4px)}96%,100%{opacity:0;transform:translateY(-5px)}",
        4
      );
      return { back: ups + open + sit + heart, front: "", over: fish, spot: head };
    }
    case "release": {
      const hoop2 = hoop(9, 19);
      const hx = 87;
      const hy = 24;
      const leaper = motion(css, drawSprite(SEA_LION.swim1, pal, 75, 27), arcKeyframes(), 3, ";transform-box:fill-box;transform-origin:center");
      const backHalf = drawSprite({ w: 5, h: hoop2.h, rows: hoop2.rows.map((r) => r.slice(0, 5)) }, HOOP_PAL, hx, hy);
      const frontHalf = drawSprite({ w: 4, h: hoop2.h, rows: hoop2.rows.map((r) => r.slice(5)) }, HOOP_PAL, hx + 5, hy);
      const splashIn = motion(css, drawSprite(SPLASH, SPLASH_PAL, 66, 51), visibleDuring([[4, 14]]), 3);
      const splashOut = motion(css, drawSprite(SPLASH, SPLASH_PAL, 103, 51), visibleDuring([[70, 82]]), 3);
      const sparkles = motion(css, drawSprite(SPARKLE, SPARKLE_PAL, 80, 18), twinkle, 1.5) + motion(css, drawSprite(SPARKLE, SPARKLE_PAL, 98, 22), twinkle, 1.5, ";animation-delay:-.7s");
      return { back: backHalf + leaper + frontHalf + sparkles, front: splashIn + splashOut, over: "", spot: { x: 18, bottom: 40, tail: false } };
    }
    case "merged": {
      const body = seal("up", pal, SEAL_X, sitY);
      const ball = motion(
        css,
        drawSprite(BALL, BALL_PAL, 49, 17),
        "0%{transform:translateY(0);animation-timing-function:ease-out}50%{transform:translateY(-7px);animation-timing-function:ease-in}100%{transform:translateY(0)}",
        0.9
      );
      return { back: body + ball, front: "", over: "", spot: head };
    }
    case "stars": {
      const sit = frames(css, seal("sit", pal, SEAL_X, sitY), [[0, 25], [50, 75]], 1.2);
      const clap = frames(css, seal("clap", pal, SEAL_X, sitY), [[25, 50], [75, 100]], 1.2);
      const sparkles = [
        [33, 17, 0],
        [47, 11, 0.5],
        [62, 26, 1]
      ].map(([x, y, d]) => motion(css, drawSprite(SPARKLE, SPARKLE_PAL, x, y), twinkle, 1.5, `;animation-delay:-${d}s`)).join("");
      return { back: sit + clap + sparkles, front: "", over: "", spot: head };
    }
    case "follower": {
      const up = frames(css, seal("up", pal, SEAL_X, sitY), [[0, 8], [16, 24], [32, 100]], 2.4);
      const open = frames(css, seal("upOpen", pal, SEAL_X, sitY), [[8, 16], [24, 32]], 2.4);
      const bark = frames(css, drawSprite(BARK, BARK_PAL, 56, 22), [[8, 16], [24, 32]], 2.4);
      return { back: up + open + bark, front: "", over: "", spot: head };
    }
    case "diving": {
      const depth = Math.round((mood.depth ?? 0.5) * 8);
      const y = WATER + 5 + depth;
      const swim = frames(css, drawSprite(SEA_LION.swim1, pal, 40, y), [[0, 50]], 0.8) + frames(css, drawSprite(SEA_LION.swim2, pal, 40, y), [[50, 100]], 0.8);
      const flip = motion(css, swim, "0%,49.9%{transform:scaleX(1)}50%,100%{transform:scaleX(-1)}", 12, ";transform-box:fill-box;transform-origin:center");
      const air = [0, 0.8, 1.6].map(
        (d, i) => motion(
          css,
          `<path fill="#d4f0ff" d="M${54 + i * 2} ${y - 2}h2v2h-2z"/>`,
          "0%{transform:translateY(0);opacity:.9}100%{transform:translateY(-12px);opacity:0}",
          2.4,
          `;animation-delay:-${d}s`
        )
      ).join("");
      const path = motion(css, flip + air, "0%{transform:translateX(0)}50%{transform:translateX(64px)}100%{transform:translateX(0)}", 12, ";animation-timing-function:ease-in-out");
      return { back: path, front: "", over: "", spot: { x: 18, bottom: 40, tail: false, dots: [[50, 44], [55, 48]] } };
    }
    case "sunbathing": {
      const shades = drawSprite(SHADES, SHADES_PAL, SEAL_X - 1 + 21, sitY - 12 + 6);
      const a = frames(css, seal("lie", pal, SEAL_X - 1, sitY) + shades, [[0, 50]], 4);
      const b = frames(css, seal("lie2", pal, SEAL_X - 1, sitY) + shades, [[50, 100]], 4);
      return { back: a + b, front: "", over: "", spot: low };
    }
    case "sleeping": {
      const a = frames(css, seal("sleep1", pal, SEAL_X - 1, sitY), [[0, 50]], 4);
      const b = frames(css, seal("sleep2", pal, SEAL_X - 1, sitY), [[50, 100]], 4);
      const zs = [0, 1, 2].map(
        (i) => motion(
          css,
          label(css, "z", 49 - i, 40, "middle", 3 + i),
          "0%{transform:translate(0,0);opacity:0}15%{opacity:1}100%{transform:translate(-5px,-11px);opacity:0}",
          3,
          `;animation-delay:-${i}s`
        )
      ).join("");
      return { back: a + b + zs, front: "", over: "", spot: low };
    }
    case "active": {
      const sit = frames(css, seal("sit", pal, SEAL_X, sitY), [[0, 35], [55, 90]], 3.2);
      const up = frames(css, seal("up", pal, SEAL_X, sitY), [[35, 55]], 3.2);
      const blink = frames(css, seal("blink", pal, SEAL_X, sitY), [[90, 100]], 3.2);
      return { back: sit + up + blink, front: "", over: "", spot: head };
    }
    case "chill":
    default: {
      const sit = frames(css, seal("sit", pal, SEAL_X, sitY), [[0, 93]], 4.5);
      const blink = frames(css, seal("blink", pal, SEAL_X, sitY), [[93, 100]], 4.5);
      return { back: sit + blink, front: "", over: "", spot: head };
    }
  }
}
function neighbor(css, n, cx) {
  const pal = furPalette(n.fur);
  const delay = -(hash(n.login) % 4e3 / 1e3);
  const scale = 0.75;
  let inner = "";
  let x = cx - 10.5;
  let y = COLONY_GROUND - 18;
  if (n.mood === "sleeping" || n.mood === "sunbathing") {
    const shades = n.mood === "sunbathing" ? drawSprite(SHADES, SHADES_PAL, 21, 6) : "";
    const [a, b] = n.mood === "sleeping" ? ["sleep1", "sleep2"] : ["lie", "lie2"];
    inner = frames(css, drawSprite(SEA_LION[a], pal) + shades, [[0, 50]], 4, true) + frames(css, drawSprite(SEA_LION[b], pal) + shades, [[50, 100]], 4, true);
    x = cx - 11;
    y = WATER - 9;
  } else if (n.mood === "diving") {
    inner = motion(css, drawSprite(SEA_LION.swim1, pal), "0%,100%{transform:translateY(0)}50%{transform:translateY(1px)}", 2.6, ";animation-delay:var(--d,0s)");
    x = cx - 12;
    y = WATER - 4;
  } else {
    inner = frames(css, drawSprite(SEA_LION.sit, pal), [[0, 93]], 4.5, true) + frames(css, drawSprite(SEA_LION.blink, pal), [[93, 100]], 4.5, true);
  }
  return `<g transform="translate(${fmt(Math.round(x * 4) / 4)} ${y}) scale(${scale})" style="--d:${fmt(delay)}s">${inner}</g>`;
}
function renderScene(input2) {
  const css = new Css();
  const seed = hash(input2.login);
  const night = input2.mood.kind === "sleeping";
  const pal = furPalette(input2.fur);
  const stage = mainStage(css, input2.mood, pal);
  const parts = [];
  parts.push(sky(css, night, seed));
  parts.push(seaBack(css, night));
  parts.push(drawSprite(rock(56, 17, seed), ROCK_PAL, 15, GROUND - 1));
  parts.push(drawSprite(rock(82, 15, seed + 7, 0.72), ROCK_PAL, 108, COLONY_GROUND - 1));
  const neighbors = input2.colony?.neighbors ?? [];
  const slots = neighbors.map((_, i) => Math.round(neighbors.length === 1 ? 148 : 117 + i * 62 / (neighbors.length - 1)));
  const layer = (m) => m === "diving" ? 2 : m === "sleeping" || m === "sunbathing" ? 1 : 0;
  for (const depth of [0, 1, 2]) {
    neighbors.forEach((n, i) => {
      if (layer(n.mood) === depth) parts.push(neighbor(css, n, slots[i]));
    });
  }
  const buoy = drawSprite({ ...BUOY, rows: BUOY.rows.map((r, i) => i === 0 ? "......." : r) }, BUOY_PAL, 5, 44);
  const light = input2.streak >= 7 ? motion(css, '<path fill="#ffe27a" d="M8 44h1v1h-1z"/>', "0%,100%{opacity:1}50%{opacity:.15}", 1.6) : "";
  parts.push(motion(css, buoy + light, "0%,100%{transform:translateY(0)}50%{transform:translateY(1px)}", 3));
  parts.push(stage.back);
  parts.push(seaFront(css, night));
  if (night) parts.push(`<path fill="#08122a" opacity=".32" d="M0 30h${W}v${H - 30}h-${W}z"/>`);
  parts.push(stage.front);
  parts.push(speech(css, bubble(input2.mood), input2.lang, stage.spot));
  parts.push(stage.over);
  if (input2.fish.enabled) parts.push(cyclingLabel(css, ctaLine(), input2.lang, 3, 7, "start"));
  const lines = [];
  if (input2.streak > 0) lines.push(streakLine(input2.streak));
  if (input2.fish.enabled && input2.fish.total > 0 && input2.fish.last) lines.push(fishLine(input2.fish.total, input2.fish.last));
  lines.forEach((line, i) => parts.push(cyclingLabel(css, line, input2.lang, 3, H - 4 - (lines.length - 1 - i) * 6, "start")));
  neighbors.forEach((n, i) => parts.push(label(css, `@${cut(n.login, 12)}`, slots[i], 64 + i % 2 * 6, "middle", 3)));
  if (input2.colony) parts.push(cyclingLabel(css, colonyLine(input2.colony.count), input2.lang, W - 3, H - 4, "end"));
  const title = `${input2.login}'s sea lion is ${input2.mood.kind}`;
  const style = `${css}@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title><style>${style}</style>${parts.join("")}</svg>
`;
}

// src/main.ts
var DEFAULT_COLONY_URL = "https://raw.githubusercontent.com/AlexisAmit/rookery/main/colony.json";
function settings(ctx) {
  const fur = input("fur", "brown").toLowerCase();
  if (!isFur(fur)) log.warn(`Unknown fur "${fur}", using brown. Pick brown, golden, dark or silver.`);
  const lang = input("language", "all").toLowerCase();
  const langOk = lang === "all" || LANGS.includes(lang);
  if (!langOk) log.warn(`Unknown language "${lang}", cycling all three. Pick all, gn, en or es.`);
  return {
    login: input("username", ctx.owner),
    dir: cleanDir(input("output-dir", "rookery")),
    fur: isFur(fur) ? fur : "brown",
    lang: langOk ? lang : "all",
    fish: boolInput("fish", true),
    colony: boolInput("colony", true),
    colonySize: intInput("colony-size", 6, 0, 6),
    colonyUrl: input("colony-url", DEFAULT_COLONY_URL),
    dryRun: boolInput("dry-run", false)
  };
}
function build(s, current, activity, colony, fish, now) {
  const state = parseState(current, s.login, s.fur);
  state.login = s.login;
  state.fur = s.fur;
  trackCounts(state, activity.stars, activity.followers, now);
  const fishResult = fish ? tossFish(state, fish.user, fish.issue, now) : null;
  const mood = pickMood(activity, state, now);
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
    colony
  });
  let json = serializeState(state);
  if (json !== current) {
    state.updatedAt = now.toISOString();
    json = serializeState(state);
  }
  return {
    files: [
      { path: `${s.dir}/state.json`, content: json },
      { path: `${s.dir}/rookery.svg`, content: svg }
    ],
    message: fish ? `rookery: fish from @${fish.user}` : `rookery: ${mood.kind}`,
    mood,
    fish: fishResult
  };
}
async function runPet(ctx, gh, now) {
  const s = settings(ctx);
  const repo = { owner: ctx.owner, repo: ctx.repo };
  let fish = null;
  if (ctx.eventName === "issues") {
    const issue = ctx.payload.issue;
    if (!s.fish) return log.info("Fish tossing is turned off, leaving the issue alone.");
    if (ctx.payload.action !== "opened" || !issue || !isFishIssue(String(issue.title ?? ""))) {
      return log.info("Not a fish issue, nothing to do.");
    }
    if (issue.user?.type === "Bot") return log.info("Bots do not get to feed the sea lion.");
    fish = { user: String(issue.user.login), issue: Number(issue.number) };
  }
  const activity = await fetchActivity(gh, s.login, now);
  if (activity.failed && !fish) {
    log.warn("GitHub did not answer, so the sea lion keeps its current scene until the next run.");
    setOutput("committed", "false");
    return;
  }
  const colony = s.colony ? await loadColony(gh, s.login, s.colonyUrl, s.colonySize, now) : null;
  log.info(`Read activity for ${s.login}: streak ${activity.streak}, last active ${activity.lastActiveAt ?? "unknown"}.`);
  let last = null;
  let result;
  if (s.dryRun) {
    const statePath = (0, import_node_path.join)(ctx.workspace, s.dir, "state.json");
    let current = null;
    try {
      current = (0, import_node_fs2.readFileSync)(statePath, "utf8");
    } catch {
      current = null;
    }
    last = build(s, current, activity, colony, fish, now);
    for (const f of last.files) {
      const target = (0, import_node_path.join)(ctx.workspace, f.path);
      (0, import_node_fs2.mkdirSync)((0, import_node_path.dirname)(target), { recursive: true });
      (0, import_node_fs2.writeFileSync)(target, f.content);
    }
    log.info(`Dry run: wrote ${last.files.map((f) => f.path).join(" and ")}.`);
    result = "skipped";
  } else {
    result = await commitWithRetry(gh, repo, async (head) => {
      last = build(s, await readText(gh, repo, head, `${s.dir}/state.json`), activity, colony, fish, now);
      if (fish && last.fish !== "fed") return null;
      return { files: last.files, message: last.message };
    });
  }
  const done = last;
  if (!done) throw new Error("Nothing was built.");
  if (fish && done.fish && !s.dryRun) {
    const base = `/repos/${repo.owner}/${repo.repo}/issues/${fish.issue}`;
    if (done.fish !== "repeat") await gh.post(`${base}/comments`, { body: fishComment(done.fish, fish.user, `${ctx.serverUrl}/${s.login}`) });
    await gh.patch(base, { state: "closed", state_reason: done.fish === "fed" ? "completed" : "not_planned" });
  }
  log.info(`The sea lion is ${done.mood.kind}. Commit: ${result}.`);
  setOutput("mood", done.mood.kind);
  setOutput("committed", String(result === "committed"));
  summary(`### rookery
The sea lion is **${done.mood.kind}**. Streak: ${activity.streak}. Commit: ${result}.`);
}
async function runColony(ctx, gh, now) {
  const actionRepo = `${ctx.owner}/${ctx.repo}`;
  const searchToken = input("search-token");
  const searchGh = searchToken ? new GitHub(searchToken, ctx.apiUrl, ctx.graphqlUrl) : gh;
  const repo = { owner: ctx.owner, repo: ctx.repo };
  let count = 0;
  const result = await commitWithRetry(gh, repo, async (head) => {
    const previous = parseColony(await readText(gh, repo, head, "colony.json"));
    const next = await rebuildColony(gh, searchGh, actionRepo, previous, now);
    if (!next) return null;
    count = next.count;
    const fresh = previous && now.getTime() - Date.parse(previous.updated || "1970-01-01") < 7 * DAY;
    if (sameMembers(previous, next) && fresh) return null;
    return { files: [{ path: "colony.json", content: serializeColony(next) }], message: `colony: ${next.count} sea lions` };
  }, 2);
  log.info(`Colony has ${count} sea lions. Commit: ${result}.`);
  setOutput("committed", String(result === "committed"));
  summary(`### rookery colony
${count} sea lions. Commit: ${result}.`);
}
async function main() {
  const ctx = context();
  const token = input("github-token");
  if (!token) throw new Error("No token. Leave github-token at its default or pass one.");
  if (!ctx.owner || !ctx.repo) throw new Error("GITHUB_REPOSITORY is not set. rookery runs inside GitHub Actions.");
  const gh = new GitHub(token, ctx.apiUrl, ctx.graphqlUrl);
  const now = /* @__PURE__ */ new Date();
  if (input("mode", "auto").toLowerCase() === "colony") return runColony(ctx, gh, now);
  return runPet(ctx, gh, now);
}
main().catch((err) => {
  const hint = /not accessible by integration|\(403\)/i.test(err.message) ? " Check that the workflow has permissions: contents: write (and issues: write for fish)." : "";
  log.error(`${err.message}${hint}`);
  process.exitCode = 1;
});
