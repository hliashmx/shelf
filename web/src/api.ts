import { autoSync, catalog, discogs, store } from './core/app.ts';
import { parseDiscogsCsv } from './core/csv.ts';
import { BadRequest, type Choice, type OldAnswers } from './core/store.ts';
import type { Wait } from './wish.ts';
import { BASE_TASTE, applyLearned, learn, mostYoudPay, type Answers, type BySide, type Lesson, type Side, type Taste } from './recommend.ts';
import { factsOf, formatText, type DRelease } from './core/catalog.ts';
import { options } from './core/decide.ts';

export type Media = 'vinyl' | 'cd' | 'other';

export interface Item {
  id: string;
  releaseId: number;
  artist: string;
  title: string;
  labels: string;
  catno: string;
  format: string;
  media: Media;
  year: number | null;
  folder: string;
  dateAdded: string;
  rating: number | null;
  mediaCondition: string;
  sleeveCondition: string;
  notes: string;
}

/** A release (pressing), owned or not. */
export interface Album {
  releaseId: number;
  artist: string;
  title: string;
  labels: string;
  catno: string;
  format: string;
  media: Media;
  year: number | null;
  copies: number;
  addedAt?: string;
  listenedAt?: string | null;
}

export interface Copy {
  id: string;
  folder: string;
  dateAdded: string;
  rating: number | null;
  mediaCondition: string;
  sleeveCondition: string;
  notes: string;
}

export interface DiscogsInfo {
  url: string;
  country: string;
  released: string;
  genres: string[];
  styles: string[];
  notes: string;
  format: string;
  labels: { name: string; catno: string }[];
  tracklist: { position: string; title: string; duration: string; heading: boolean }[];
  identifiers: { type: string; value: string; description: string }[];
  masterId: number | null;
  hasCover: boolean;
}

export interface Release extends Album {
  copyDetails: Copy[];
  queue: { position: number | null; listenedAt: string | null } | null;
  lists: number[];
  discogs: DiscogsInfo | null;
  discogsError: string;
}

export interface SearchResult {
  releaseId: number;
  artist: string;
  title: string;
  year: number | null;
  country: string;
  format: string[];
  media: Media;
  label: string;
  catno: string;
  hasCover: boolean;
  owned: boolean;
  discogsUrl: string;
}

export interface SearchPage {
  results: SearchResult[];
  page: number;
  pages: number;
  items: number;
  barcode: boolean;
}

export interface Version {
  releaseId: number;
  title: string;
  format: string;
  label: string;
  catno: string;
  country: string;
  year: number | null;
  media: Media;
}

export interface WishItem {
  releaseId: number;
  artist: string;
  title: string;
  year: number | null;
  format: string;
  media: Media;
  labels: string;
  catno: string;
  dateAdded: string;
  notes: string;
  masterId: number | null;
  owned: boolean;
  decided: Choice | null;
  wait: Wait | null;
}

export interface Market {
  numForSale: number;
  lowest: { value: number; currency: string } | null;
  blocked: boolean;
  checkedAt: string;
}

export interface DecideOption {
  releaseId: number;
  format: string;
  country: string;
  year: number | null;
  label: string;
  catno: string;
  media: Media;
}

export interface Saved {
  vinylId: number | null;
  cdId: number | null;
  answers: OldAnswers & Answers;
  shopVinyl: number | null;
  shopCd: number | null;
  shipVinyl?: number | null;
  shipCd?: number | null;
  choice: Choice | null;
  recommended: Choice | null;
  why?: string | null;
  waitSide?: Side;
  waitId?: number;
  updatedAt?: string;
}

export interface DecideOptions {
  albumKey: string;
  start: { releaseId: number; title: string; artist: { artist: string } };
  listening: { tracks: number; minutes: number | null; sides: number | null };
  vinyl: DecideOption[];
  cd: DecideOption[];
  candidates: BySide<number[]>;
  shelf: { owned: BySide<number>; artist: BySide<number> };
  saved: Saved | null;
}

export interface DiscogsStatus {
  connected: boolean;
  username?: string;
  error?: string;
}

export interface ListSummary {
  id: number;
  name: string;
  count: number;
  owned: number;
  covers: Album[];
}

export interface ListDetail {
  id: number;
  name: string;
  items: Album[];
}

export interface Stats {
  total: number;
  vinyl: number;
  cd: number;
  other: number;
  lastImport: { at: string; filename: string | null; rows: number } | null;
}

export interface ImportSummary {
  rows: number;
  added: number;
  updated: number;
  skipped: { line: number; reason: string }[];
  notInFile: number;
  changed?: number;
  removed?: number;
}

/** Tell the rest of the page (e.g. the nav badge) that the queue or lists changed. */
export const changed = () => dispatchEvent(new Event('shelf:changed'));

/** Run a step on your data; errors become rejected promises like a server's would. */
const run = <T,>(fn: () => T): Promise<T> => {
  try {
    return Promise.resolve(fn());
  } catch (e) {
    return Promise.reject(e);
  }
};
const send = async <T,>(fn: () => T | Promise<T>) => {
  const r = await fn();
  changed();
  return r;
};

/** The parts of a Discogs release the album page shows. */
function discogsView(r: DRelease): DiscogsInfo {
  return {
    url: r.uri,
    country: r.country ?? '',
    released: r.released_formatted ?? r.released ?? '',
    genres: r.genres ?? [],
    styles: r.styles ?? [],
    notes: (r.notes ?? '').slice(0, 4000),
    format: formatText(r.formats),
    labels: (r.labels ?? []).map((l) => ({ name: l.name.replace(/\s*\(\d+\)$/, ''), catno: l.catno ?? '' })),
    tracklist: (r.tracklist ?? []).map((t) => ({ position: t.position, title: t.title, duration: t.duration, heading: t.type_ === 'heading' })),
    identifiers: (r.identifiers ?? [])
      .filter((i) => ['Barcode', 'Matrix / Runout', 'Label Code', 'Rights Society'].includes(i.type))
      .slice(0, 12)
      .map((i) => ({ type: i.type, value: i.value, description: i.description ?? '' })),
    masterId: r.master_id ?? null,
    hasCover: !!r.images?.length,
  };
}

/** Facts for an album you're about to queue or list: only fetched if it isn't in your data yet. */
const factsFor = async (id: number) => (store.has(id) ? undefined : await catalog.facts(id));

async function release(id: number): Promise<Release> {
  let discogsData: DRelease | null = null;
  let discogsError = '';
  if (discogs.connected) {
    try {
      discogsData = await catalog.release(id);
    } catch (e) {
      discogsError = e instanceof Error ? e.message : String(e);
    }
  }
  const mine = store.album(id);
  if (!mine && !discogsData) throw new Error(discogsError || 'That album isn’t known yet.');
  const album: Album = mine ?? { releaseId: id, ...(({ id: _, ...f }) => f)(factsOf(discogsData!)), copies: 0 };
  return { ...album, ...store.whereIs(id), discogs: discogsData ? discogsView(discogsData) : null, discogsError };
}

export const api = {
  stats: () => run(() => store.stats() as Stats),
  list: (p: { media: string; sort: string; q: string }) =>
    run(() => {
      catalog.refreshCollectionCovers();
      return store.listItems(p) as Item[];
    }),
  release,
  importCsv: (text: string, filename: string) =>
    send(() => {
      if (!text.trim()) throw new BadRequest('The file is empty.');
      const parsed = parseDiscogsCsv(text);
      return store.importItems(parsed.items, parsed.skipped, filename.slice(0, 200));
    }),

  search: (q: string, format: string, page = 1) =>
    catalog.search(q, format === 'vinyl' || format === 'cd' ? format : 'all', page) as Promise<SearchPage>,
  versions: async (id: number) => {
    const r = await catalog.release(id);
    return { versions: r.master_id ? await catalog.versions(r.master_id) : [] };
  },
  /** Sync with Discogs now: adds, updates, and takes off records you removed there. */
  syncDiscogs: () => send(async () => {
    const r = await autoSync.run();
    if (!r) throw new Error(autoSync.status().error ?? 'Couldn’t reach Discogs. Try again in a minute.');
    return r;
  }),
  wishlistAt: () => catalog.wantlistAt(),

  wishlist: async (force = false) => {
    const w = await catalog.wantlist({ force });
    const decided = store.decisions();
    return {
      ...w,
      items: w.items.map((i) => {
        const d = decided[i.masterId ? `m${i.masterId}` : `r${i.releaseId}`];
        const wait: Wait | null = d?.choice === 'wait' && d.waitSide && d.waitId
          ? { side: d.waitSide, releaseId: d.waitId, max: mostYoudPay(store.taste() ?? BASE_TASTE, d.answers, d.waitSide), ship: (d.waitSide === 'vinyl' ? d.shipVinyl : d.shipCd) ?? 0 }
          : null;
        return { ...i, owned: store.owned(i.releaseId), decided: d?.choice ?? null, wait };
      }),
    } as { items: WishItem[]; checkedAt: string; user: string };
  },
  market: (id: number) => catalog.marketStats(id) as Promise<Market>,
  decideOptions: (id: number) => options(catalog, id) as Promise<DecideOptions>,
  decideSave: (key: string, s: Saved) => run(() => store.saveDecision(key, s as unknown as Record<string, unknown>) as Saved),
  taste: () => store.taste(),
  tasteSave: (t: Taste) => store.saveTaste(t),
  lesson: (): Lesson | null => {
    const t = store.taste();
    return t && learn(t, Object.values(store.decisions()));
  },
  /** Take the offered change, or keep things as they are. Either way it isn't offered again for these albums. */
  lessonAnswer: (l: Lesson, yes: boolean) => {
    const t = store.taste()!;
    return store.saveTaste(yes ? applyLearned(t, l) : t);
  },

  queue: () => run(() => store.getQueue() as { queue: Album[]; listened: Album[] }),
  queueAdd: (releaseId: number, where: 'top' | 'end' = 'end') =>
    send(async () => store.queueAdd(releaseId, where, await factsFor(releaseId))),
  queueOrder: (releaseIds: number[]) => send(() => store.queueOrder(releaseIds)),
  queueListened: (id: number) => send(() => store.queueListened(id)),
  queueRemove: (id: number) => send(() => store.queueRemove(id)),

  lists: () => run(() => store.getLists() as ListSummary[]),
  listGet: (id: number) => run(() => store.getList(id) as ListDetail),
  listCreate: (name: string) => send(() => store.createList(name)),
  listRename: (id: number, name: string) => send(() => store.renameList(id, name)),
  listDelete: (id: number) => send(() => store.deleteList(id)),
  listAdd: (id: number, releaseId: number) => send(async () => store.listAdd(id, releaseId, await factsFor(releaseId))),
  listRemove: (id: number, releaseId: number) => send(() => store.listRemove(id, releaseId)),
  listOrder: (id: number, releaseIds: number[]) => send(() => store.listOrder(id, releaseIds)),
};

let statusPromise: Promise<DiscogsStatus> | null = null;
/** Asked once per page load (and again after the token changes). */
export const discogsStatus = () =>
  (statusPromise ??= !discogs.connected
    ? Promise.resolve({ connected: false })
    : discogs.identity().then((username) => ({ connected: true, username }), (e) => ({ connected: false, error: e instanceof Error ? e.message : String(e) })));
export const resetDiscogsStatus = () => {
  statusPromise = null;
};
