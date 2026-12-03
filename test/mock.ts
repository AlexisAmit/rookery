// A pretend GitHub: just enough REST, GraphQL, git data and raw file hosting to run the action end to end.
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { blobSha } from '../src/commit';

interface Commit {
  tree: string;
  parents: string[];
  message: string;
}

interface Repo {
  head: string;
  commits: Map<string, Commit>;
  trees: Map<string, Map<string, string>>;
}

const sha = (text: string) => createHash('sha1').update(text).digest('hex');

export class MockGitHub {
  repos = new Map<string, Repo>();
  blobs = new Map<string, string>();
  raw = new Map<string, string>();
  graphql: unknown = { data: { user: null, prs: { nodes: [] } } };
  events: { created_at: string }[] = [];
  following: string[] = [];
  followers: string[] = [];
  searchItems: unknown[] = [];
  comments: { issue: number; body: string }[] = [];
  issueUpdates: { issue: number; state: string; reason: string }[] = [];
  conflictOnce = false;
  requests: string[] = [];
  private server: Server | null = null;
  port = 0;

  private tree(files: Map<string, string>): string {
    const id = sha(JSON.stringify([...files].sort()));
    return id;
  }

  addRepo(full: string, files: Record<string, string>): void {
    const map = new Map<string, string>();
    for (const [path, content] of Object.entries(files)) {
      const id = blobSha(content);
      this.blobs.set(id, content);
      map.set(path, id);
    }
    const tree = this.tree(map);
    const commit = sha(`init ${full}`);
    this.repos.set(full, { head: commit, commits: new Map([[commit, { tree, parents: [], message: 'init' }]]), trees: new Map([[tree, map]]) });
  }

  /** Commits a file as if someone else pushed it. */
  pushOther(full: string, path: string, content: string): void {
    const repo = this.repos.get(full)!;
    const base = repo.trees.get(repo.commits.get(repo.head)!.tree)!;
    const map = new Map(base);
    const id = blobSha(content);
    this.blobs.set(id, content);
    map.set(path, id);
    const tree = this.tree(map);
    repo.trees.set(tree, map);
    const commit = sha(`${repo.head} ${tree} other`);
    repo.commits.set(commit, { tree, parents: [repo.head], message: 'other' });
    repo.head = commit;
  }

  file(full: string, path: string): string | undefined {
    const repo = this.repos.get(full);
    if (!repo) return undefined;
    const id = repo.trees.get(repo.commits.get(repo.head)!.tree)!.get(path);
    return id ? this.blobs.get(id) : undefined;
  }

  commitCount(full: string): number {
    return this.repos.get(full)?.commits.size ?? 0;
  }

  headMessage(full: string): string {
    const repo = this.repos.get(full)!;
    return repo.commits.get(repo.head)!.message;
  }

  async start(): Promise<number> {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => this.handle(req, res, body ? JSON.parse(body) : undefined));
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', () => resolve()));
    this.port = (this.server!.address() as { port: number }).port;
    return this.port;
  }

  stop(): void {
    this.server?.close();
  }

  private send(res: ServerResponse, status: number, data?: unknown, text = false): void {
    res.writeHead(status, { 'content-type': text ? 'text/plain' : 'application/json' });
    res.end(data === undefined ? '' : text ? String(data) : JSON.stringify(data));
  }

  private handle(req: IncomingMessage, res: ServerResponse, body: any): void {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;
    const method = req.method ?? 'GET';
    this.requests.push(`${method} ${path}`);

    if (path.startsWith('/raw/')) {
      const key = path.slice(5);
      if (this.raw.has(key)) return this.send(res, 200, this.raw.get(key), true);
      const m = key.match(/^([^/]+\/[^/]+)\/HEAD\/(.+)$/);
      const content = m ? this.file(m[1], m[2]) : undefined;
      return content === undefined ? this.send(res, 404, 'nope', true) : this.send(res, 200, content, true);
    }
    if (path === '/graphql') return this.send(res, 200, this.graphql);
    if (/^\/users\/[^/]+\/events\/public$/.test(path)) return this.send(res, 200, this.events);
    if (/^\/users\/[^/]+\/following$/.test(path)) return this.send(res, 200, url.searchParams.get('page') === '1' ? this.following.map((login) => ({ login })) : []);
    if (/^\/users\/[^/]+\/followers$/.test(path)) return this.send(res, 200, url.searchParams.get('page') === '1' ? this.followers.map((login) => ({ login })) : []);
    if (path === '/search/code') return this.send(res, 200, { items: url.searchParams.get('page') === '1' ? this.searchItems : [], incomplete_results: false });

    const m = path.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    if (!m) return this.send(res, 404, { message: 'Not Found' });
    const full = m[1];
    const rest = m[2] ?? '';
    const repo = this.repos.get(full);
    if (!repo) return this.send(res, 404, { message: 'Not Found' });

    if (method === 'GET' && rest === '') return this.send(res, 200, { default_branch: 'main' });
    if (method === 'GET' && rest === '/git/ref/heads/main') return this.send(res, 200, { object: { sha: repo.head } });
    let g = rest.match(/^\/git\/commits\/(\w+)$/);
    if (method === 'GET' && g) return this.send(res, 200, { sha: g[1], tree: { sha: repo.commits.get(g[1])!.tree } });
    g = rest.match(/^\/git\/trees\/(\w+)$/);
    if (method === 'GET' && g) {
      const tree = repo.trees.get(g[1])!;
      return this.send(res, 200, { tree: [...tree].map(([p, s]) => ({ path: p, sha: s, type: 'blob' })) });
    }
    g = rest.match(/^\/git\/blobs\/(\w+)$/);
    if (method === 'GET' && g) return this.send(res, 200, { content: Buffer.from(this.blobs.get(g[1])!).toString('base64'), encoding: 'base64' });
    if (method === 'POST' && rest === '/git/trees') {
      const map = new Map(repo.trees.get(body.base_tree)!);
      for (const entry of body.tree) {
        const id = blobSha(entry.content);
        this.blobs.set(id, entry.content);
        map.set(entry.path, id);
      }
      const tree = this.tree(map);
      repo.trees.set(tree, map);
      return this.send(res, 201, { sha: tree });
    }
    if (method === 'POST' && rest === '/git/commits') {
      const commit = sha(`${body.tree} ${body.parents.join(',')} ${body.message} ${repo.commits.size}`);
      repo.commits.set(commit, { tree: body.tree, parents: body.parents, message: body.message });
      return this.send(res, 201, { sha: commit });
    }
    if (method === 'PATCH' && rest === '/git/refs/heads/main') {
      if (this.conflictOnce) {
        this.conflictOnce = false;
        this.pushOther(full, 'NOTES.md', 'someone else got here first\n');
        return this.send(res, 422, { message: 'Update is not a fast forward' });
      }
      const commit = repo.commits.get(body.sha)!;
      if (commit.parents[0] !== repo.head) return this.send(res, 422, { message: 'Update is not a fast forward' });
      repo.head = body.sha;
      return this.send(res, 200, { object: { sha: body.sha } });
    }
    g = rest.match(/^\/issues\/(\d+)\/comments$/);
    if (method === 'POST' && g) {
      this.comments.push({ issue: Number(g[1]), body: body.body });
      return this.send(res, 201, { id: 1 });
    }
    g = rest.match(/^\/issues\/(\d+)$/);
    if (method === 'PATCH' && g) {
      this.issueUpdates.push({ issue: Number(g[1]), state: body.state, reason: body.state_reason });
      return this.send(res, 200, {});
    }
    return this.send(res, 404, { message: `No mock for ${method} ${path}` });
  }
}
