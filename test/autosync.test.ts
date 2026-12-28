import { describe, expect, it } from 'vitest';
import { Discogs } from '../web/src/core/discogs.ts';
import { Catalog } from '../web/src/core/catalog.ts';
import { AUTO_EVERY_MS, DiscogsAutoSync } from '../web/src/core/autosync.ts';
import { memoryKV } from '../web/src/core/kv.ts';
import { merge, Store } from '../web/src/core/store.ts';

const memStorage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const basic = (id: number, title: string) => ({
  id, title, year: 2020, master_id: id + 1000, cover_image: '', thumb: '',
  artists: [{ name: 'Lake Signal' }], labels: [{ name: 'Morning Press', catno: `MP${id}` }], formats: [{ name: 'Vinyl', qty: '1', descriptions: ['LP'] }],
});
const copy = (instance: number, id: number, title: string) => ({ instance_id: instance, folder_id: 1, rating: 0, date_added: '2026-01-01T10:00:00-08:00', basic_information: basic(id, title) });

function setup() {
  let collection = [copy(1, 42, 'Glass Hours'), copy(2, 43, 'Low Tide')];
  let wants = [{ date_added: '2026-02-01T10:00:00-08:00', basic_information: basic(50, 'Wanted') }];
  let calls = 0;
  const impl = (async (input: string | URL) => {
    const u = new URL(String(input));
    calls++;
    const body = u.pathname === '/oauth/identity' ? { username: 'tester' }
      : u.pathname.endsWith('/collection/folders') ? { folders: [{ id: 1, name: 'Uncategorized' }] }
      : u.pathname.endsWith('/collection/fields') ? { fields: [] }
      : u.pathname.includes('/collection/folders/0/releases') ? { pagination: { pages: 1 }, releases: collection }
      : u.pathname.endsWith('/wants') ? { pagination: { pages: 1 }, wants }
      : {};
    return new Response(JSON.stringify(body), { status: 200, headers: { 'x-discogs-ratelimit-remaining': '59' } });
  }) as typeof fetch;
  let now = 1_800_000_000_000;
  const store = new Store(undefined, undefined, () => now);
  const ls = memStorage();
  const catalog = new Catalog(store, new Discogs('token-for-tests-1234567890', impl), memoryKV(), ls, () => now);
  const auto = new DiscogsAutoSync(catalog, ls, () => now);
  return {
    store, catalog, auto, ls,
    set collection(c: typeof collection) { collection = c; },
    set wants(w: typeof wants) { wants = w; },
    get calls() { return calls; },
    tick: (ms: number) => { now += ms; },
  };
}
const titles = (s: Store) => s.listItems({}).map((i) => i.title).sort();

describe('keeping in step with Discogs', () => {
  it('adds new records and takes off ones removed on Discogs', async () => {
    const t = setup();
    const r1 = await t.auto.maybe();
    expect(r1?.added).toBe(2);
    expect(titles(t.store)).toEqual(['Glass Hours', 'Low Tide']);
    t.collection = [copy(1, 42, 'Glass Hours'), copy(3, 44, 'New One')];
    t.tick(AUTO_EVERY_MS);
    const r2 = await t.auto.maybe();
    expect(r2).toMatchObject({ added: 1, removed: 1 });
    expect(titles(t.store)).toEqual(['Glass Hours', 'New One']);
  });

  it('waits 30 minutes between automatic syncs, and can be switched off', async () => {
    const t = setup();
    await t.auto.maybe();
    const calls = t.calls;
    t.tick(AUTO_EVERY_MS - 1);
    expect(await t.auto.maybe()).toBeNull();
    expect(t.calls).toBe(calls);
    t.tick(1);
    t.auto.on = false;
    expect(await t.auto.maybe()).toBeNull();
    t.auto.on = true;
    expect(await t.auto.maybe()).not.toBeNull();
  });

  it('keeps CSV or hand-added copies Discogs never matched, and never empties the shelf on an empty reply', async () => {
    const t = setup();
    t.store.importItems([{ releaseId: 99, dateAdded: '2025-05-05 10:00:00', artist: 'Only Here', title: 'Local', labels: '', catno: '', format: 'CD', media: 'cd', year: null, folder: '', rating: null, mediaCondition: '', sleeveCondition: '', notes: '' } as never], []);
    await t.auto.run();
    expect(titles(t.store)).toEqual(['Glass Hours', 'Local', 'Low Tide']);
    t.collection = [];
    await t.auto.run();
    expect(titles(t.store)).toEqual(['Glass Hours', 'Local', 'Low Tide']);
  });

  it('a removal stays removed when merged with an older copy from another device', async () => {
    const t = setup();
    await t.auto.run();
    const before = structuredClone(t.store.doc);
    t.collection = [copy(1, 42, 'Glass Hours')];
    t.tick(1000);
    await t.auto.run();
    const merged = new Store(merge(before, t.store.doc));
    expect(titles(merged)).toEqual(['Glass Hours']);
  });

  it('changes nothing when Discogs has nothing new', async () => {
    const t = setup();
    await t.auto.run();
    let commits = 0;
    t.store.onChange(() => commits++);
    t.tick(AUTO_EVERY_MS);
    const r = await t.auto.run();
    expect(r).toMatchObject({ added: 0, changed: 0, removed: 0 });
    expect(commits).toBe(0);
  });

  it('fetches the wishlist with each sync', async () => {
    const t = setup();
    await t.auto.run();
    expect((await t.catalog.wantlist()).items.map((i) => i.title)).toEqual(['Wanted']);
    t.wants = [];
    t.tick(AUTO_EVERY_MS);
    await t.auto.run();
    expect((await t.catalog.wantlist()).items).toEqual([]);
  });

  it('remembers an error and shows it', async () => {
    const t = setup();
    t.collection = null as never;
    expect(await t.auto.run()).toBeNull();
    expect(t.auto.status().error).toBeTruthy();
  });
});
