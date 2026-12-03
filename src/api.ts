import { log } from './env';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Minimal GitHub REST + GraphQL client on top of fetch. */
export class GitHub {
  constructor(
    private readonly token: string,
    private readonly apiUrl = 'https://api.github.com',
    private readonly graphqlUrl = 'https://api.github.com/graphql',
  ) {}

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = path.startsWith('http') ? path : `${this.apiUrl}${path}`;
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method,
          headers: {
            authorization: `Bearer ${this.token}`,
            accept: 'application/vnd.github+json',
            'x-github-api-version': '2022-11-28',
            'user-agent': 'rookery',
            'content-type': 'application/json',
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(20_000),
        });
      } catch (err) {
        if (attempt < 3) {
          await sleep(1000 * attempt);
          continue;
        }
        throw err;
      }
      if (res.ok) {
        if (res.status === 204) return undefined as T;
        const text = await res.text();
        return (text ? JSON.parse(text) : undefined) as T;
      }
      const limited =
        res.status === 429 || (res.status === 403 && (res.headers.has('retry-after') || res.headers.get('x-ratelimit-remaining') === '0'));
      if ((res.status >= 500 || limited) && attempt < 3) {
        const wait = Number(res.headers.get('retry-after')) * 1000 || 2000 * attempt;
        await sleep(Math.min(wait, 60_000));
        continue;
      }
      const text = await res.text().catch(() => '');
      let message = text;
      try {
        message = JSON.parse(text).message ?? text;
      } catch {
        // not JSON, keep the raw text
      }
      throw new ApiError(`${method} ${path.replace(this.apiUrl, '')} failed (${res.status}): ${message}`, res.status);
    }
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  async getOrNull<T>(path: string): Promise<T | null> {
    try {
      return await this.get<T>(path);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, body);
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('PATCH', path, body);
  }

  async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const result = await this.request<{ data?: T; errors?: { message: string }[] }>('POST', this.graphqlUrl, { query, variables });
    const errors = result.errors?.map((e) => e.message).join('; ');
    if (errors && !result.data) throw new ApiError(`GraphQL: ${errors}`, 200);
    if (errors) log.warn(`GraphQL returned partial data: ${errors}`);
    return result.data as T;
  }
}

/** Plain GET for public files (raw.githubusercontent.com). Returns null on any failure. */
export async function fetchText(url: string, timeoutMs = 8000): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'rookery' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}
