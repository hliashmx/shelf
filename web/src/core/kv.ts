// Device-only storage for Discogs data (never synced, deleted after 6 hours).
// IndexedDB in the browser, a plain Map in tests.

export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  entries<T>(): Promise<[string, T][]>;
}

export function memoryKV(): KV {
  const m = new Map<string, unknown>();
  return {
    get: async <T>(k: string) => m.get(k) as T | undefined,
    set: async (k, v) => void m.set(k, v),
    del: async (k) => void m.delete(k),
    entries: async <T>() => [...m.entries()] as [string, T][],
  };
}

export function indexedKV(name = 'shelf-discogs-cache'): KV {
  if (typeof indexedDB === 'undefined') return memoryKV();
  const db = new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest) => {
    const s = (await db).transaction('kv', mode).objectStore('kv');
    return new Promise<T>((resolve, reject) => {
      const r = fn(s);
      r.onsuccess = () => resolve(r.result as T);
      r.onerror = () => reject(r.error);
    });
  };
  const fallback = memoryKV();
  const safe = <A extends unknown[], R>(f: (...a: A) => Promise<R>, g: (...a: A) => Promise<R>) =>
    (...a: A) => f(...a).catch(() => g(...a));
  return {
    get: safe((k: string) => run<unknown>('readonly', (s) => s.get(k)), fallback.get) as KV['get'],
    set: safe(async (k: string, v: unknown) => void (await run('readwrite', (s) => s.put(v, k))), fallback.set),
    del: safe(async (k: string) => void (await run('readwrite', (s) => s.delete(k))), fallback.del),
    entries: safe(async () => {
      const keys = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
      const vals = await run<unknown[]>('readonly', (s) => s.getAll());
      return keys.map((k, i) => [String(k), vals[i]] as [string, unknown]);
    }, fallback.entries) as KV['entries'],
  };
}
