// Every Discogs request goes through here: your token (kept only in this browser),
// an app User-Agent, and a limiter that stays under Discogs' 60 requests a minute.

const API = 'https://api.discogs.com';
export const USER_AGENT = 'ShelfPersonalCollection/1.0 (personal, single user)';
const WINDOW_MS = 60_000;
const LOCAL_MAX = 55;

export class DiscogsError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Discogs {
  private sent: number[] = [];
  private remaining = 60;
  private chain: Promise<unknown> = Promise.resolve();
  private username?: string;
  private usernameFor = '';
  private tokenOf: () => string;
  private fetchImpl: typeof fetch;

  constructor(token: string | (() => string), fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    this.tokenOf = typeof token === 'function' ? token : () => token;
    this.fetchImpl = fetchImpl;
  }

  get connected() {
    return this.tokenOf().trim().length > 0;
  }

  private async slot() {
    for (;;) {
      const now = Date.now();
      this.sent = this.sent.filter((t) => now - t < WINDOW_MS);
      const limit = this.remaining <= 1 ? 0 : LOCAL_MAX;
      if (this.sent.length < limit) break;
      if (limit === 0 && this.sent.length === 0) {
        this.remaining = 60;
        continue;
      }
      await sleep(Math.max(WINDOW_MS - (now - this.sent[0]) + 50, 250));
    }
    this.sent.push(Date.now());
  }

  /** GET a Discogs API path. Requests run one at a time, in order. */
  get<T>(path: string, token?: string): Promise<T> {
    const run = async (): Promise<T> => {
      const tok = (token ?? this.tokenOf()).trim();
      if (!tok) throw new DiscogsError('Discogs isn’t connected yet: add your token in Settings.', 503);
      for (let attempt = 0; ; attempt++) {
        await this.slot();
        let res: Response;
        try {
          res = await this.fetchImpl(API + path, {
            headers: { Authorization: `Discogs token=${tok}`, 'User-Agent': USER_AGENT, Accept: 'application/json' },
            signal: AbortSignal.timeout(20_000),
          });
        } catch {
          // Discogs' refusals (a wrong token, or too many requests) carry no CORS header, so the
          // browser can only report a network error. A no-cors probe tells "Discogs is there" apart
          // from "no connection"; which of the two refusals it was can't be seen from a web page.
          const reachable = await this.fetchImpl(API + '/', { mode: 'no-cors', signal: AbortSignal.timeout(10_000) }).then(() => true, () => false);
          if (reachable) {
            throw new DiscogsError(
              this.sent.length >= LOCAL_MAX - 5
                ? 'Discogs is busy right now. Try again in a minute.'
                : 'Discogs refused the request. If this keeps happening, the token is wrong or was revoked: make a new one on discogs.com and enter it in Settings.',
              401,
            );
          }
          throw new DiscogsError('Couldn’t reach Discogs. Check the internet connection.');
        }
        const left = res.headers.get('x-discogs-ratelimit-remaining');
        if (left !== null && Number.isFinite(Number(left))) this.remaining = Number(left);
        if (res.status === 429 && attempt === 0) {
          this.remaining = 0;
          continue;
        }
        if (res.status === 401) throw new DiscogsError('Discogs refused the token. Make a new one on discogs.com and enter it in Settings.', 401);
        if (res.status === 404) throw new DiscogsError('Discogs has no such release.', 404);
        if (!res.ok) throw new DiscogsError(`Discogs answered ${res.status}. Try again in a minute.`);
        return (await res.json()) as T;
      }
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  async identity(): Promise<string> {
    const tok = this.tokenOf();
    if (!this.username || this.usernameFor !== tok) {
      this.username = (await this.get<{ username: string }>('/oauth/identity')).username;
      this.usernameFor = tok;
    }
    return this.username;
  }
}
