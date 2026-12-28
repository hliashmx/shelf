// Discogs data with the API Terms of Use built in:
// - nothing from Discogs is shown if it is more than 6 hours old (it is fetched again),
// - cached Discogs data and cover addresses are deleted once they are 6 hours old,
// - covers are shown straight from Discogs' image server, never copied.

import { cleanArtist, type Media } from './csv.ts';
import { Discogs, DiscogsError } from './discogs.ts';
import type { KV } from './kv.ts';
import type { ReleaseFields, Store } from './store.ts';

export const FRESH_MS = 6 * 60 * 60 * 1000;
export type SyncStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface DFormat { name: string; qty?: string; descriptions?: string[]; text?: string }
interface DArtist { name: string; anv?: string; join?: string }
interface DLabel { name: string; catno?: string }
interface DImage { type: string; uri: string; uri150: string; width: number; height: number }
export interface DRelease {
  id: number; title: string; year?: number; country?: string; released?: string; released_formatted?: string; uri: string;
  artists?: DArtist[]; artists_sort?: string; labels?: DLabel[]; formats?: DFormat[]; genres?: string[]; styles?: string[];
  notes?: string; tracklist?: { position: string; type_: string; title: string; duration: string }[];
  identifiers?: { type: string; value: string; description?: string }[]; images?: DImage[]; master_id?: number;
}

const VINYL_SIZES = /^(LP|EP|12"|10"|7"|Single Sided)$/;

/** Formats as one line in Discogs' short style, e.g. `2xLP, Album, Limited Edition, Blue`. */
export function formatText(formats: DFormat[] = []): string {
  return formats
    .map((f) => {
      const qty = Number(f.qty ?? 1) > 1 ? `${f.qty}x` : '';
      const desc = f.descriptions ?? [];
      const size = f.name === 'Vinyl' ? desc.find((d) => VINYL_SIZES.test(d)) : undefined;
      const head = qty + (size ?? f.name);
      const rest = desc.filter((d) => d !== size);
      if (f.name === 'Vinyl' && !size) rest.unshift('Vinyl');
      return [head, ...rest, ...(f.text ? [f.text] : [])].filter((x, i, a) => a.indexOf(x) === i).join(', ');
    })
    .join(' + ');
}

export function mediaOf(names: string[]): Media {
  if (names.some((n) => n === 'CD' || n === 'CDr' || n === 'SACD')) return 'cd';
  if (names.some((n) => n === 'Vinyl' || n === 'Lathe Cut' || n === 'Flexi-disc')) return 'vinyl';
  return 'other';
}

export function artistText(artists: DArtist[] = []): string {
  return cleanArtist(
    artists.map((a, i) => (a.anv || a.name) + (i < artists.length - 1 ? (a.join === ',' ? ', ' : ` ${a.join || '&'} `) : '')).join(''),
  );
}

const unique = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x?.trim()))].join(', ');

export function splitSearchTitle(t: string) {
  const i = t.indexOf(' - ');
  return i === -1 ? { artist: '', title: t } : { artist: cleanArtist(t.slice(0, i)), title: t.slice(i + 3) };
}

/** The basic facts of a Discogs release, as the app keeps them. */
export function factsOf(r: DRelease): ReleaseFields {
  return {
    id: r.id,
    artist: r.artists_sort ? cleanArtist(r.artists_sort) : artistText(r.artists),
    title: r.title,
    labels: unique((r.labels ?? []).map((l) => cleanArtist(l.name))),
    catno: unique((r.labels ?? []).map((l) => l.catno)),
    format: formatText(r.formats),
    media: mediaOf((r.formats ?? []).map((f) => f.name)),
    year: r.year || null,
  };
}

type Basic = { id: number; master_id?: number; title: string; year: number; artists: DArtist[]; labels: DLabel[]; formats: DFormat[]; cover_image?: string; thumb?: string };
const basicFacts = (b: Basic): ReleaseFields => ({
  id: b.id, artist: artistText(b.artists), title: b.title,
  labels: unique(b.labels.map((l) => cleanArtist(l.name))), catno: unique(b.labels.map((l) => l.catno)),
  format: formatText(b.formats), media: mediaOf(b.formats.map((f) => f.name)), year: b.year || null,
});

type CoverEntry = [full: string | null, thumb: string | null, at: number];
const COVERS_KEY = 'shelf:covers';

export class Catalog {
  readonly store: Store;
  readonly discogs: Discogs;
  private kv: KV;
  private ls: SyncStorage;
  private now: () => number;
  private memo = new Map<string, { at: number; value: unknown }>();
  private inflight = new Map<string, Promise<unknown>>();
  private covers: Record<string, CoverEntry>;
  private coverListeners = new Set<() => void>();
  private lastCoverSync = 0;
  /** Settles when a bulk cover refresh (one request per 100 records) is done. */
  bulk: Promise<void> = Promise.resolve();

  constructor(store: Store, discogs: Discogs, kv: KV, ls: SyncStorage, now: () => number = () => Date.now()) {
    this.store = store;
    this.discogs = discogs;
    this.kv = kv;
    this.ls = ls;
    this.now = now;
    try {
      this.covers = JSON.parse(ls.getItem(COVERS_KEY) ?? '{}');
    } catch {
      this.covers = {};
    }
  }

  private once<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const running = this.inflight.get(key) as Promise<T> | undefined;
    if (running) return running;
    const p = fn().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private async memoized<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
    const hit = this.memo.get(key) as { at: number; value: T } | undefined;
    if (hit && this.now() - hit.at < ttl) return hit.value;
    const value = await this.once(key, fn);
    this.memo.set(key, { at: this.now(), value });
    return value;
  }

  /* ---------- Covers ---------- */

  onCovers(fn: () => void) {
    this.coverListeners.add(fn);
    return () => void this.coverListeners.delete(fn);
  }
  private saveCovers(list: { id: number; full?: string | null; thumb?: string | null }[], onlyIfMissing = false) {
    const at = this.now();
    let changed = false;
    for (const c of list) {
      if (onlyIfMissing && this.coverCached(c.id, 'full') !== undefined) continue;
      const ok = c.full && !c.full.includes('spacer.gif');
      this.covers[c.id] = [ok ? c.full! : null, ok ? c.thumb || null : null, at];
      changed = true;
    }
    if (!changed) return;
    try {
      this.ls.setItem(COVERS_KEY, JSON.stringify(this.covers));
    } catch { /* storage full: covers still work for this visit */ }
    for (const fn of this.coverListeners) fn();
  }
  /** The cover address if known and fresh: a URL, null for "no image", undefined for "not known". */
  coverCached(id: number, size: 'full' | 'thumb'): string | null | undefined {
    const c = this.covers[id];
    if (!c || this.now() - c[2] >= FRESH_MS) return undefined;
    return size === 'full' ? c[0] : c[1] ?? c[0];
  }
  async coverUrl(id: number, size: 'full' | 'thumb'): Promise<string | null> {
    const hit = this.coverCached(id, size);
    if (hit !== undefined) return hit;
    await this.release(id);
    return this.coverCached(id, size) ?? null;
  }

  /* ---------- Releases ---------- */

  /** A release from Discogs, never older than 6 hours. */
  async release(id: number, opts: { force?: boolean } = {}): Promise<DRelease> {
    const hit = await this.kv.get<{ at: number; json: DRelease }>(`release:${id}`);
    if (hit && !opts.force && this.now() - hit.at < FRESH_MS) return hit.json;
    return this.once(`release:${id}`, async () => {
      const r = await this.discogs.get<DRelease>(`/releases/${id}?curr_abbr=EUR`);
      await this.kv.set(`release:${id}`, { at: this.now(), json: r });
      const img = r.images?.find((i) => i.type === 'primary') ?? r.images?.[0];
      this.saveCovers([{ id, full: img?.uri ?? null, thumb: img?.uri150 ?? null }]);
      return r;
    });
  }

  /** Basic facts: from your data if the album is there, else from Discogs. */
  async facts(id: number): Promise<ReleaseFields> {
    const a = this.store.album(id);
    if (a) return { id, artist: a.artist, title: a.title, labels: a.labels, catno: a.catno, format: a.format, media: a.media, year: a.year };
    return factsOf(await this.release(id));
  }

  /** Database search. Barcodes (8–14 digits) search the barcode field. */
  async search(query: string, format: 'all' | 'vinyl' | 'cd', page = 1) {
    const q = query.trim().slice(0, 200);
    if (!q) return { results: [], page: 1, pages: 0, items: 0, barcode: false };
    const digits = q.replace(/[\s-]/g, '');
    const barcode = /^\d{8,14}$/.test(digits);
    const params = new URLSearchParams({ type: 'release', per_page: '24', page: String(Math.max(1, Math.min(page, 50))) });
    if (barcode) params.set('barcode', digits);
    else params.set('q', q);
    if (format !== 'all') params.set('format', format === 'vinyl' ? 'Vinyl' : 'CD');
    const data = await this.memoized(`search:${params}`, 15 * 60_000, () =>
      this.discogs.get<{
        pagination: { page: number; pages: number; items: number };
        results: { id: number; title: string; year?: string; country?: string; format?: string[]; label?: string[]; catno?: string; cover_image?: string; thumb?: string; uri?: string }[];
      }>(`/database/search?${params}`),
    );
    this.saveCovers(data.results.map((r) => ({ id: r.id, full: r.cover_image, thumb: r.thumb })), true);
    const results = data.results.map((r) => {
      const { artist, title } = splitSearchTitle(r.title);
      return {
        releaseId: r.id, artist, title,
        year: r.year ? Number(r.year) || null : null,
        country: r.country ?? '',
        format: (r.format ?? []).filter((f, i, a) => a.indexOf(f) === i),
        media: mediaOf(r.format ?? []),
        label: unique((r.label ?? []).slice(0, 2)),
        catno: r.catno ?? '',
        hasCover: !!r.cover_image && !r.cover_image.includes('spacer.gif'),
        owned: this.store.owned(r.id),
        discogsUrl: `https://www.discogs.com${r.uri ?? `/release/${r.id}`}`,
      };
    });
    return { results, page: data.pagination.page, pages: data.pagination.pages, items: data.pagination.items, barcode };
  }

  /** Other pressings of the same album (Discogs "master" versions). */
  async versions(masterId: number) {
    type Page = {
      pagination?: { pages: number };
      versions: { id: number; title: string; format: string; label: string; country: string; released: string; catno: string; major_formats?: string[] }[];
    };
    const versions = await this.memoized(`versions:${masterId}`, 30 * 60_000, async () => {
      const get = (page: number) => this.discogs.get<Page>(`/masters/${masterId}/versions?per_page=100&sort=released&sort_order=asc&page=${page}`);
      const first = await get(1);
      const all = [...first.versions];
      // Oldest first, so the pressings in shops now are on the last pages: take up to three of those.
      const pages = first.pagination?.pages ?? 1;
      for (let p = Math.max(2, pages - 2); p <= pages; p++) all.push(...(await get(p)).versions);
      return [...new Map(all.map((v) => [v.id, v])).values()];
    });
    return versions.map((v) => {
      const media = mediaOf(v.major_formats ?? []);
      const format = media === 'cd' && !/\bCD/.test(v.format) ? `CD, ${v.format}`
        : media === 'vinyl' && !/LP|Vinyl|"/.test(v.format) ? `Vinyl, ${v.format}` : v.format;
      return { releaseId: v.id, title: v.title, format, label: v.label, catno: v.catno, country: v.country, year: Number(String(v.released).slice(0, 4)) || null, media };
    });
  }

  /** Marketplace numbers for one release, in EUR. Null price means nobody is selling it. */
  marketStats(id: number) {
    return this.memoized(`stats:${id}`, 10 * 60_000, async () => {
      const s = await this.discogs.get<{ num_for_sale: number; lowest_price: { value: number; currency: string } | null; blocked_from_sale: boolean }>(
        `/marketplace/stats/${id}?curr_abbr=EUR`,
      );
      return {
        numForSale: s.num_for_sale ?? 0,
        lowest: s.lowest_price ? { value: s.lowest_price.value, currency: s.lowest_price.currency } : null,
        blocked: !!s.blocked_from_sale,
        checkedAt: new Date(this.now()).toISOString(),
      };
    });
  }

  /** When the wantlist in memory was fetched (0 = not yet). */
  wantlistAt() { return this.memo.get('wantlist')?.at ?? 0; }

  /** Your Discogs wantlist, at most 10 minutes old (or fetched now with `force`). */
  wantlist(opts: { force?: boolean } = {}) {
    if (opts.force) this.memo.delete('wantlist');
    return this.memoized('wantlist', 10 * 60_000, async () => {
      const user = await this.discogs.identity();
      const out: { releaseId: number; artist: string; title: string; year: number | null; format: string; media: Media; labels: string; catno: string; dateAdded: string; notes: string; masterId: number | null }[] = [];
      for (let page = 1; ; page++) {
        const data = await this.discogs.get<{ pagination: { pages: number }; wants: { date_added: string; notes?: string; basic_information: Basic }[] }>(
          `/users/${encodeURIComponent(user)}/wants?per_page=100&page=${page}`,
        );
        this.saveCovers(data.wants.map((w) => ({ id: w.basic_information.id, full: w.basic_information.cover_image, thumb: w.basic_information.thumb })));
        for (const w of data.wants) {
          const f = basicFacts(w.basic_information);
          out.push({
            releaseId: f.id, artist: f.artist, title: f.title, year: f.year, format: f.format, media: f.media, labels: f.labels, catno: f.catno,
            dateAdded: w.date_added.slice(0, 19).replace('T', ' '), notes: w.notes ?? '', masterId: w.basic_information.master_id || null,
          });
        }
        if (page >= data.pagination.pages) break;
      }
      return { items: out, checkedAt: new Date(this.now()).toISOString(), user };
    });
  }

  /* ---------- Your collection from Discogs ---------- */

  private async *collectionPages() {
    const user = encodeURIComponent(await this.discogs.identity());
    for (let page = 1; ; page++) {
      const data = await this.discogs.get<{
        pagination: { pages: number };
        releases: { instance_id: number; folder_id: number; rating: number; date_added: string; notes?: { field_id: number; value: string }[]; basic_information: Basic }[];
      }>(`/users/${user}/collection/folders/0/releases?per_page=100&page=${page}&sort=added&sort_order=desc`);
      this.saveCovers(data.releases.map((r) => ({ id: r.basic_information.id, full: r.basic_information.cover_image, thumb: r.basic_information.thumb })));
      yield data.releases;
      if (page >= data.pagination.pages) break;
    }
  }

  /** Fresh cover addresses for the whole collection, 100 records per request, at most every 10 minutes. */
  refreshCollectionCovers(): void {
    if (!this.discogs.connected || this.now() - this.lastCoverSync < 10 * 60_000) return;
    const ids = new Set(this.store.listItems({}).map((i) => i.releaseId));
    const stale = [...ids].some((id) => {
      const c = this.covers[id];
      return !c || this.now() - c[2] > FRESH_MS - 30 * 60_000;
    });
    if (!stale) return;
    this.lastCoverSync = this.now();
    this.bulk = this.once('cover-sync', async () => {
      for await (const _page of this.collectionPages());
    }).catch(() => undefined);
  }

  /** Import / update the collection straight from Discogs. Deletes only with `removeMissing` (see Store). */
  async syncCollection(opts: { removeMissing?: boolean } = {}) {
    this.lastCoverSync = this.now();
    const user = encodeURIComponent(await this.discogs.identity());
    const folders = new Map((await this.discogs.get<{ folders: { id: number; name: string }[] }>(`/users/${user}/collection/folders`)).folders.map((f) => [f.id, f.name]));
    const fields = new Map((await this.discogs.get<{ fields: { id: number; name: string }[] }>(`/users/${user}/collection/fields`)).fields.map((f) => [f.id, f.name]));
    const entries = [];
    for await (const page of this.collectionPages()) {
      for (const it of page) {
        const note = (name: string) => it.notes?.find((n) => fields.get(n.field_id) === name)?.value ?? '';
        entries.push({
          release: basicFacts(it.basic_information), instanceId: it.instance_id, folder: folders.get(it.folder_id) ?? '',
          dateAdded: it.date_added.slice(0, 19).replace('T', ' '), rating: it.rating || null,
          mediaCondition: note('Media Condition'), sleeveCondition: note('Sleeve Condition'), notes: note('Notes'),
        });
      }
    }
    return this.store.applyDiscogsCollection(entries, opts);
  }

  /** Delete Discogs data and cover addresses older than 6 hours. */
  async purge() {
    const cutoff = this.now() - FRESH_MS;
    let releases = 0, covers = 0;
    for (const [k, v] of await this.kv.entries<{ at: number }>()) {
      if (!v || v.at < cutoff) {
        await this.kv.del(k);
        releases++;
      }
    }
    for (const [k, c] of Object.entries(this.covers)) {
      if (c[2] < cutoff) {
        delete this.covers[k];
        covers++;
      }
    }
    if (covers) this.ls.setItem(COVERS_KEY, JSON.stringify(this.covers));
    for (const [k, v] of this.memo) if (this.now() - v.at > 60 * 60_000) this.memo.delete(k);
    return { releases, covers };
  }
}

export { DiscogsError };
