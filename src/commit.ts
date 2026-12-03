// Commits files straight through the Git Data API, so the workflow needs no checkout step.
import { createHash } from 'node:crypto';
import { ApiError, type GitHub, sleep } from './api';

export interface RepoRef {
  owner: string;
  repo: string;
}

export interface FileChange {
  path: string;
  content: string;
}

export interface Head {
  branch: string;
  commit: string;
  tree: string;
  blobs: Map<string, string>; // path to blob sha
}

/** The sha git would give this content, so unchanged files can be skipped without downloading them. */
export function blobSha(content: string): string {
  const buf = Buffer.from(content, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

const branchCache = new Map<string, string>();
const refPath = (branch: string) => branch.split('/').map(encodeURIComponent).join('/');

export async function readHead(gh: GitHub, ref: RepoRef): Promise<Head> {
  const base = `/repos/${ref.owner}/${ref.repo}`;
  let branch = branchCache.get(base);
  if (!branch) {
    branch = (await gh.get<{ default_branch: string }>(base)).default_branch;
    branchCache.set(base, branch);
  }
  let commit: string;
  try {
    commit = (await gh.get<{ object: { sha: string } }>(`${base}/git/ref/heads/${refPath(branch)}`)).object.sha;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
      throw new Error(`${ref.owner}/${ref.repo} has no commits yet. Add a README to it first, then run rookery again.`);
    }
    throw err;
  }
  const tree = (await gh.get<{ tree: { sha: string } }>(`${base}/git/commits/${commit}`)).tree.sha;
  const listing = await gh.get<{ tree: { path: string; sha: string; type: string }[] }>(`${base}/git/trees/${tree}?recursive=1`);
  const blobs = new Map(listing.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
  return { branch, commit, tree, blobs };
}

export async function readText(gh: GitHub, ref: RepoRef, head: Head, path: string): Promise<string | null> {
  const sha = head.blobs.get(path);
  if (!sha) return null;
  const blob = await gh.get<{ content: string; encoding: string }>(`/repos/${ref.owner}/${ref.repo}/git/blobs/${sha}`);
  return Buffer.from(blob.content, blob.encoding === 'base64' ? 'base64' : 'utf8').toString('utf8');
}

export type CommitResult = 'committed' | 'unchanged' | 'skipped';

/**
 * Reads the branch head, asks produce() for files, commits only what changed.
 * If someone else committed in between (two fish at once), it starts over from the new head.
 */
export async function commitWithRetry(
  gh: GitHub,
  ref: RepoRef,
  produce: (head: Head) => Promise<{ files: FileChange[]; message: string } | null>,
  attempts = 5,
): Promise<CommitResult> {
  const base = `/repos/${ref.owner}/${ref.repo}`;
  for (let attempt = 1; ; attempt++) {
    const head = await readHead(gh, ref);
    const plan = await produce(head);
    if (!plan) return 'skipped';
    const changed = plan.files.filter((f) => head.blobs.get(f.path) !== blobSha(f.content));
    if (changed.length === 0) return 'unchanged';
    const tree = await gh.post<{ sha: string }>(`${base}/git/trees`, {
      base_tree: head.tree,
      tree: changed.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })),
    });
    const commit = await gh.post<{ sha: string }>(`${base}/git/commits`, { message: plan.message, tree: tree.sha, parents: [head.commit] });
    try {
      await gh.patch(`${base}/git/refs/heads/${refPath(head.branch)}`, { sha: commit.sha, force: false });
      return 'committed';
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && attempt < attempts) {
        await sleep(500 + Math.random() * 1500 * attempt);
        continue;
      }
      throw err;
    }
  }
}
