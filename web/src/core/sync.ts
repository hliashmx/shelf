// Keeps your data the same on every device through one file, shelf.json,
// in a PRIVATE GitHub repository of yours. Each sync reads the file, merges it
// with this device's copy and writes it back if anything is new.
// It refuses to use a repository that isn't private.

import { canon, merge, parseDoc, type Store } from './store.ts';
import type { SyncStorage } from './catalog.ts';

const FILE = 'shelf.json';
const API = 'https://api.github.com';

export interface SyncSettings { repo: string; token: string }
export interface SyncStatus { state: 'off' | 'syncing' | 'ok' | 'error'; at?: number; error?: string }

const b64encode = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const b64decode = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export class SyncError extends Error {}

export class GitHubSync {
  status: SyncStatus = { state: 'off' };
  private store: Store;
  private settings: () => SyncSettings | null;
  private fetchImpl: typeof fetch;
  private ls: SyncStorage;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private again = false;
  private listeners = new Set<() => void>();

  constructor(store: Store, settings: () => SyncSettings | null, ls: SyncStorage, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    this.store = store;
    this.settings = settings;
    this.ls = ls;
    this.fetchImpl = fetchImpl;
    const at = Number(ls.getItem('shelf:syncAt'));
    if (settings()) this.status = { state: 'ok', ...(at ? { at } : {}) };
    store.onChange((origin) => origin === 'local' && this.schedule());
  }

  onStatus(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private set(s: SyncStatus) {
    this.status = s;
    for (const fn of this.listeners) fn();
  }

  private async gh(path: string, token: string, init: RequestInit = {}) {
    let res: Response;
    try {
      res = await this.fetchImpl(`${API}${path}`, {
        ...init,
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      });
    } catch {
      throw new SyncError('Couldn’t reach GitHub. Check the internet connection.');
    }
    if (res.status === 401) throw new SyncError('GitHub refused the token. It may have expired: make a new one and enter it in Settings.');
    return res;
  }

  /** Check a repository before using it: it must exist, be private, and the token must be able to write to it. */
  async check(s: SyncSettings) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(s.repo)) throw new SyncError('Write the repository as owner/name, for example you/shelf-data.');
    const res = await this.gh(`/repos/${s.repo}`, s.token);
    if (res.status === 404) throw new SyncError('That repository wasn’t found, or the token can’t see it.');
    if (!res.ok) throw new SyncError(`GitHub answered ${res.status}.`);
    const r = (await res.json()) as { private: boolean; full_name: string; permissions?: { push?: boolean } };
    if (!r.private) throw new SyncError(`${r.full_name} is public. Your data only syncs to a private repository.`);
    if (r.permissions && r.permissions.push === false) throw new SyncError('The token can read but not write that repository. Give it Contents: Read and write.');
    return r.full_name;
  }

  schedule(ms = 1500) {
    if (!this.settings()) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync().catch(() => {}), ms);
  }

  /** Read, merge, write back. Runs one at a time; a request during a run queues one more run. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.once();
        } while (this.again);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async once(retry = true): Promise<void> {
    const s = this.settings();
    if (!s) return this.set({ state: 'off' });
    this.set({ ...this.status, state: 'syncing' });
    try {
      const path = `/repos/${s.repo}/contents/${FILE}`;
      const res = await this.gh(path, s.token);
      let remote = null, sha: string | undefined;
      if (res.ok) {
        const body = (await res.json()) as { content: string; sha: string; private?: boolean };
        remote = parseDoc(b64decode(body.content));
        sha = body.sha;
      } else if (res.status === 404) {
        await this.check(s); // the file isn't there yet: make sure the repo is private before the first write
      } else {
        throw new SyncError(`GitHub answered ${res.status}.`);
      }
      const local = this.store.doc;
      const merged = remote ? merge(local, remote) : local;
      if (canon(merged) !== canon(local)) this.store.replace(merged, 'sync');
      if (!remote || canon(merged) !== canon(remote)) {
        const put = await this.gh(path, s.token, {
          method: 'PUT',
          body: JSON.stringify({ message: 'Shelf sync', content: b64encode(JSON.stringify(merged, null, 1)), ...(sha ? { sha } : {}) }),
        });
        if ((put.status === 409 || put.status === 422) && retry) return this.once(false);
        if (put.status === 403 || put.status === 404) throw new SyncError('The token can’t write to that repository. Give it Contents: Read and write.');
        if (!put.ok) throw new SyncError(`GitHub answered ${put.status} while saving.`);
      }
      const at = Date.now();
      this.ls.setItem('shelf:syncAt', String(at));
      this.set({ state: 'ok', at });
    } catch (e) {
      this.set({ ...this.status, state: 'error', error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
  }
}
