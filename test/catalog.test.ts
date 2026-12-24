import { describe, expect, it } from 'vitest';
import { Discogs } from '../web/src/core/discogs.ts';
import { Catalog, FRESH_MS, artistText, formatText, mediaOf, splitSearchTitle } from '../web/src/core/catalog.ts';
import { memoryKV } from '../web/src/core/kv.ts';
import { Store } from '../web/src/core/store.ts';
import { candidates, listening, pickBuy, pickDefault } from '../web/src/core/decide.ts';

const TOKEN = 'secret-test-token-1234567890';

const memStorage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

function fakeDiscogs(routes: Record<string, (u: URL) => unknown>, opts: { status?: number } = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    calls.push({ url: u.pathname + u.search, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const key = Object.keys(routes).find((k) => u.pathname.startsWith(k));
    if (!key) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(routes[key](u)), { status: opts.status ?? 200, headers: { 'x-discogs-ratelimit-remaining': '59' } });
  }) as typeof fetch;
  return { discogs: new Discogs(TOKEN, impl), calls };
}

const RELEASE = {
  id: 42, title: 'Glass Hours', year: 2020, country: 'Europe', uri: 'https://www.discogs.com/release/42-Lake-Signal-Glass-Hours',
  artists: [{ name: 'Lake Signal' }], artists_sort: 'Lake Signal', labels: [{ name: 'Morning Press', catno: 'MP001LP' }],
  formats: [{ name: 'Vinyl', qty: '1', descriptions: ['LP', 'Album'] }], master_id: 7,
  images: [{ type: 'primary', uri: 'https://i.discogs.com/full.jpg', uri150: 'https://i.discogs.com/thumb.jpg', width: 600, height: 600 }],
  tracklist: [{ position: 'A1', type_: 'track', title: 'Sister', duration: '' }],
};

describe('turning Discogs data into app fields', () => {
  it('formats', () => {
    expect(formatText([{ name: 'Vinyl', qty: '2', descriptions: ['LP', 'Album', 'Limited Edition'], text: 'Blue' }])).toBe('2xLP, Album, Limited Edition, Blue');
    expect(formatText([{ name: 'CD', qty: '1', descriptions: ['Album', 'Reissue'] }])).toBe('CD, Album, Reissue');
    expect(formatText([{ name: 'Vinyl', descriptions: ['LP'] }, { name: 'Vinyl', descriptions: ['LP'] }])).toBe('LP + LP');
    expect(formatText([{ name: 'Vinyl', descriptions: ['Album'] }])).toBe('Vinyl, Album');
  });
  it('media, artists, search titles', () => {
    expect(mediaOf(['Vinyl', 'LP'])).toBe('vinyl');
    expect(mediaOf(['CD', 'Album'])).toBe('cd');
    expect(mediaOf(['Cassette'])).toBe('other');
    expect(artistText([{ name: 'MF Doom', join: 'and' }, { name: 'Madlib (2)' }])).toBe('MF Doom and Madlib');
    expect(artistText([{ name: 'A', join: ',' }, { name: 'B', join: '&' }, { name: 'C' }])).toBe('A, B & C');
    expect(splitSearchTitle('Harbour Lights (12) - Low Tide')).toEqual({ artist: 'Harbour Lights', title: 'Low Tide' });
  });
});

describe('Discogs client', () => {
  it('sends the token and a User-Agent, and never puts the token in errors', async () => {
    const { discogs, calls } = fakeDiscogs({ '/releases/': () => ({}) }, { status: 401 });
    const err = (await discogs.get('/releases/1').catch((e: unknown) => e)) as Error;
    expect(calls[0].headers.authorization).toBe(`Discogs token=${TOKEN}`);
    expect(calls[0].headers['user-agent']).toMatch(/^ShelfPersonalCollection\//);
    expect(err.message).not.toContain(TOKEN);
  });
  it('refuses without a token', async () => {
    await expect(new Discogs('').get('/x')).rejects.toThrow(/isn’t connected/);
  });
});

describe('6-hour rule', () => {
  function setup() {
    let now = 1_000_000_000_000;
    const { discogs, calls } = fakeDiscogs({ '/releases/': () => RELEASE, '/database/search': () => ({ pagination: { page: 1, pages: 1, items: 0 }, results: [] }) });
    const ls = memStorage();
    const kv = memoryKV();
    const catalog = new Catalog(new Store(), discogs, kv, ls, () => now);
    return { catalog, calls, ls, kv, tick: (ms: number) => (now += ms) };
  }

  it('reuses data younger than 6 hours and refetches older data', async () => {
    const { catalog, calls, tick } = setup();
    await catalog.release(42);
    await catalog.release(42);
    expect(calls.filter((c) => c.url.startsWith('/releases/42'))).toHaveLength(1);
    expect(calls[0].url).toContain('curr_abbr=EUR');
    tick(FRESH_MS + 1);
    await catalog.release(42);
    expect(calls.filter((c) => c.url.startsWith('/releases/42'))).toHaveLength(2);
  });

  it('knows cover addresses for 6 hours only, and never downloads images', async () => {
    const { catalog, calls, tick } = setup();
    expect(await catalog.coverUrl(42, 'full')).toBe('https://i.discogs.com/full.jpg');
    expect(catalog.coverCached(42, 'thumb')).toBe('https://i.discogs.com/thumb.jpg');
    tick(FRESH_MS);
    expect(catalog.coverCached(42, 'full')).toBeUndefined();
    expect(calls.some((c) => c.url.endsWith('.jpg'))).toBe(false);
  });

  it('purge deletes everything older than 6 hours', async () => {
    const { catalog, kv, ls, tick } = setup();
    await catalog.release(42);
    tick(FRESH_MS + 1);
    expect(await catalog.purge()).toEqual({ releases: 1, covers: 1 });
    expect(await kv.entries()).toEqual([]);
    expect(JSON.parse(ls.getItem('shelf:covers')!)).toEqual({});
  });

  it('searches barcodes by barcode and text by q', async () => {
    const { catalog, calls } = setup();
    await catalog.search('4 012345 678901', 'all');
    await catalog.search('lake signal glass hours', 'vinyl');
    expect(calls[0].url).toContain('barcode=4012345678901');
    expect(calls[1].url).toContain('q=lake+signal+glass+hours');
    expect(calls[1].url).toContain('format=Vinyl');
  });

  it('keeps no Discogs data in your synced document', async () => {
    const { catalog } = setup();
    await catalog.release(42);
    expect(JSON.stringify(catalog.store.doc)).not.toContain('Glass Hours');
  });
});

describe('decision helpers', () => {
  it('works out length and sides', () => {
    expect(listening([
      { position: 'A1', duration: '4:00', type_: 'track' },
      { position: 'B1', duration: '1:02:30', type_: 'track' },
      { position: '', duration: '', type_: 'heading' },
    ])).toEqual({ tracks: 2, minutes: 67, sides: 2 });
    expect(listening([{ position: '1', duration: '', type_: 'track' }])).toEqual({ tracks: 1, minutes: null, sides: null });
  });
  it('suggests the start release, else a regular European pressing', () => {
    const o = (id: number, format: string, country: string, year: number) => ({ releaseId: id, format, country, year, label: '', catno: '', media: 'cd' as const });
    const list = [o(1, 'CD, Album, Unofficial Release', 'Europe', 2024), o(2, 'CD, Album', 'US', 2020), o(3, 'CD, Album', 'Europe', 2015)];
    expect(pickDefault(list, 99)?.releaseId).toBe(3);
    expect(pickDefault(list, 2)?.releaseId).toBe(2);
    expect(pickDefault([], 1)).toBeNull();
    expect(candidates(list, 99)).toEqual([3, 2]);
    expect(candidates([list[0]], 99)).toEqual([1]);
  });
  it('picks a pressing to buy without inventing prices', () => {
    const p = (m: Record<number, number>) => (id: number) => m[id] ?? null;
    expect(pickBuy([1, 2, 3], p({ 1: 20, 2: 18 }))).toBe(1);
    expect(pickBuy([1, 2, 3], p({ 1: 20, 3: 10 }))).toBe(3);
    expect(pickBuy([1, 2], p({}))).toBe(1);
    expect(pickBuy([], p({}))).toBeNull();
  });
  it('loads the oldest and the newest pressings of a popular album', async () => {
    const { discogs, calls } = fakeDiscogs({
      '/masters/7/versions': (u) => {
        const page = Number(u.searchParams.get('page'));
        return { pagination: { pages: 9 }, versions: [{ id: page, title: 'x', format: 'LP', label: '', country: '', released: '2000', catno: '', major_formats: ['Vinyl'] }] };
      },
    });
    const c = new Catalog(new Store(), discogs, memoryKV(), memStorage());
    expect((await c.versions(7)).map((v) => v.releaseId)).toEqual([1, 7, 8, 9]);
    expect(calls).toHaveLength(4);
  });
});
