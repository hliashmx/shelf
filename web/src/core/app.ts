// The one copy of everything the pages use: your data, Discogs and sync.

import { DiscogsAutoSync } from './autosync.ts';
import { Catalog, type SyncStorage } from './catalog.ts';
import { Discogs } from './discogs.ts';
import { indexedKV, memoryKV } from './kv.ts';
import { parseDoc, Store } from './store.ts';
import { GitHubSync, type SyncSettings } from './sync.ts';

const memory = (): SyncStorage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const ls: SyncStorage = typeof localStorage !== 'undefined' ? localStorage : memory();

const DOC = 'shelf:doc';
function load() {
  try {
    return parseDoc(ls.getItem(DOC));
  } catch {
    return parseDoc(null);
  }
}

export const settings = {
  get discogsToken() { return ls.getItem('shelf:discogsToken') ?? ''; },
  set discogsToken(v: string) { v ? ls.setItem('shelf:discogsToken', v.trim()) : ls.removeItem('shelf:discogsToken'); },
  get sync(): SyncSettings | null {
    const repo = ls.getItem('shelf:syncRepo'), token = ls.getItem('shelf:syncToken');
    return repo && token ? { repo, token } : null;
  },
  set sync(v: SyncSettings | null) {
    if (v) {
      ls.setItem('shelf:syncRepo', v.repo.trim());
      ls.setItem('shelf:syncToken', v.token.trim());
    } else {
      ls.removeItem('shelf:syncRepo');
      ls.removeItem('shelf:syncToken');
      ls.removeItem('shelf:syncAt');
    }
  },
};

export const store = new Store(load(), (d) => {
  try {
    ls.setItem(DOC, JSON.stringify(d));
  } catch {
    console.warn('Shelf: this browser’s storage is full.');
  }
});
export const discogs = new Discogs(() => settings.discogsToken);
export const catalog = new Catalog(store, discogs, typeof indexedDB !== 'undefined' ? indexedKV() : memoryKV(), ls);
export const sync = new GitHubSync(store, () => settings.sync, ls);
export const autoSync = new DiscogsAutoSync(catalog, ls);

/** Forget everything kept on this device (the synced copy on GitHub stays). */
export function forgetDevice() {
  for (const k of ['shelf:doc', 'shelf:covers', 'shelf:discogsToken', 'shelf:syncRepo', 'shelf:syncToken', 'shelf:syncAt', 'shelf:searches', 'shelf:discogsSyncAt', 'shelf:discogsSyncLast', 'shelf:discogsAuto']) ls.removeItem(k);
  if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase('shelf-discogs-cache');
}

if (typeof window !== 'undefined') {
  void catalog.purge();
  setInterval(() => void catalog.purge(), 30 * 60_000);
  // Pull other devices' changes when the app opens or comes back to the front.
  let lastPull = 0;
  const pull = () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastPull < 20_000) return;
    lastPull = Date.now();
    sync.schedule(0);
    // Then, if it's been half an hour, catch up with Discogs (after the pull, so merges see both).
    setTimeout(() => void autoSync.maybe(), 3000);
  };
  pull();
  document.addEventListener('visibilitychange', pull);
  addEventListener('focus', pull);
  addEventListener('online', () => sync.schedule(0));
  setInterval(pull, 2 * 60_000);
  // Another tab changed the data: load it.
  addEventListener('storage', (e) => {
    if (e.key === DOC) store.replace(load(), 'sync');
  });
}
