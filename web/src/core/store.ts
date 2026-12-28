// All of your own data in one document: the collection, Listen next, lists and decisions.
// It lives in this browser and, if sync is set up, in a private GitHub repository.
// Every record carries `u` (when it last changed) so two devices can be merged:
// the newer record wins, and deletions leave a dated note in `gone`.

import { BASE_TASTE, QUESTIONS, REASONS, type Level, type Question, type Taste } from '../recommend.ts';
import { artistSortKey, cleanArtist, type CsvItem, type Media } from './csv.ts';

export class NotFound extends Error {}
export class BadRequest extends Error {}

export interface Rel { artist: string; title: string; labels: string; catno: string; format: string; media: Media; year: number | null; u: number }
export interface CopyRow {
  releaseId: number; folder: string; dateAdded: string; rating: number | null; mediaCondition: string;
  sleeveCondition: string; notes: string; source: 'csv' | 'discogs'; instanceId: number | null; u: number;
}
export interface QueueRow { pos: number; addedAt: string; listenedAt: string | null; u: number }
export interface ListRow { name: string; createdAt: string; pos: number; items: { releaseId: number; addedAt: string }[]; u: number }
export type Choice = 'vinyl' | 'cd' | 'wait' | 'skip';
/** The three yes/no answers from before the scale. Still read, no longer asked. */
export interface OldAnswers { artwork?: boolean; fullPlay?: boolean; skip?: boolean }
export interface Decision {
  vinylId: number | null; cdId: number | null; answers: OldAnswers & Partial<Record<Question, Level>>;
  shopVinyl: number | null; shopCd: number | null; shipVinyl?: number | null; shipCd?: number | null;
  choice: Choice | null; recommended: Choice | null; why?: string | null;
  /** While waiting: the format and pressing to watch the price of. */
  waitSide?: 'vinyl' | 'cd'; waitId?: number;
  updatedAt: string; u: number;
}
export interface Doc {
  v: 1;
  releases: Record<string, Rel>;
  items: Record<string, CopyRow>;
  queue: Record<string, QueueRow>;
  lists: Record<string, ListRow>;
  decisions: Record<string, Decision>;
  taste: (Taste & { u: number }) | null;
  lastImport: { at: string; filename: string | null; rows: number; u: number } | null;
  gone: Record<string, number>;
}

export interface ReleaseFields { id: number; artist: string; title: string; labels: string; catno: string; format: string; media: Media; year: number | null }
export interface ImportSummary { rows: number; added: number; updated: number; skipped: { line: number; reason: string }[]; notInFile: number; changed?: number; removed?: number }
export type SortKey = 'added' | 'artist' | 'year';

export const emptyDoc = (): Doc => ({ v: 1, releases: {}, items: {}, queue: {}, lists: {}, decisions: {}, taste: null, lastImport: null, gone: {} });

/** "YYYY-MM-DD HH:MM:SS" in UTC, the format the pages already show. */
export const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

/** JSON with sorted keys, so two equal documents give the same text. */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Combine two copies of the document (this device's and the synced one). */
export function merge(a: Doc, b: Doc): Doc {
  const gone: Record<string, number> = { ...a.gone };
  for (const [k, t] of Object.entries(b.gone ?? {})) gone[k] = Math.max(gone[k] ?? 0, t);
  function pick<T extends { u: number }>(name: string, x: Record<string, T> = {}, y: Record<string, T> = {}) {
    const out: Record<string, T> = {};
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const p = x[key], q = y[key];
      const v = !p ? q : !q ? p : q.u > p.u ? q : p;
      const g = gone[`${name}:${key}`];
      if (g !== undefined && g >= v.u) continue;
      out[key] = v;
    }
    return out;
  }
  const ta = a.taste ?? null, tb = b.taste ?? null;
  const la = a.lastImport, lb = b.lastImport;
  return {
    v: 1,
    releases: pick('releases', a.releases, b.releases),
    items: pick('items', a.items, b.items),
    queue: pick('queue', a.queue, b.queue),
    lists: pick('lists', a.lists, b.lists),
    decisions: pick('decisions', a.decisions, b.decisions),
    taste: !ta ? tb : !tb ? ta : tb.u > ta.u ? tb : ta,
    lastImport: !la ? lb : !lb ? la : lb.u > la.u ? lb : la,
    gone,
  };
}

/** Bring a document from storage or a file into shape (unknown or broken parts are dropped). */
export function parseDoc(text: string | null | undefined): Doc {
  if (!text) return emptyDoc();
  const d = JSON.parse(text) as Partial<Doc>;
  if (!d || typeof d !== 'object' || d.v !== 1) throw new Error('This isn’t a Shelf data file.');
  return { ...emptyDoc(), ...d } as Doc;
}

const isLevel = (v: unknown): v is Level => v === 0 || v === 1 || v === 2 || v === 3;

const cleanName = (name: unknown) => {
  const n = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (!n) throw new BadRequest('Give the list a name.');
  if (n.length > 80) throw new BadRequest('That name is too long (80 characters at most).');
  return n;
};

export class Store {
  doc: Doc;
  private last = 0;
  private listeners = new Set<(origin: 'local' | 'sync') => void>();
  private clock: () => number;
  private persist: (d: Doc) => void;

  constructor(doc: Doc = emptyDoc(), persist: (d: Doc) => void = () => {}, clock: () => number = () => Date.now()) {
    this.doc = doc;
    this.persist = persist;
    this.clock = clock;
  }

  onChange(fn: (origin: 'local' | 'sync') => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  /** A change time later than any before it, so the latest edit always wins. */
  private t() {
    this.last = Math.max(this.clock(), this.last + 1);
    return this.last;
  }
  private now() { return stamp(this.clock()); }

  private commit(origin: 'local' | 'sync' = 'local') {
    this.prune();
    this.persist(this.doc);
    for (const fn of this.listeners) fn(origin);
  }

  /** Swap in a merged document (from sync or a backup file). */
  replace(doc: Doc, origin: 'local' | 'sync' = 'sync') {
    this.doc = doc;
    this.commit(origin);
  }

  /** Albums only stay in the document while something points at them. */
  private prune() {
    const used = new Set<string>();
    for (const c of Object.values(this.doc.items)) used.add(String(c.releaseId));
    for (const k of Object.keys(this.doc.queue)) used.add(k);
    for (const l of Object.values(this.doc.lists)) for (const i of l.items) used.add(String(i.releaseId));
    for (const k of Object.keys(this.doc.releases)) if (!used.has(k)) delete this.doc.releases[k];
  }

  /* ---------- Albums ---------- */

  has(id: number) { return !!this.doc.releases[id]; }
  owned(id: number) { return Object.values(this.doc.items).some((c) => c.releaseId === id); }

  album(id: number) {
    const r = this.doc.releases[id];
    if (!r) return null;
    const copies = Object.values(this.doc.items).filter((c) => c.releaseId === id).length;
    return { releaseId: id, artist: r.artist, title: r.title, labels: r.labels, catno: r.catno, format: r.format, media: r.media, year: r.year, copies };
  }
  private albumOrThrow(id: number) {
    const a = this.album(id);
    if (!a) throw new NotFound('That album isn’t known yet.');
    return a;
  }

  /** Remember an album's basic facts. Returns whether anything changed (no commit). */
  private put(r: ReleaseFields, onlyIfMissing: boolean) {
    const old = this.doc.releases[r.id];
    if (old && onlyIfMissing) return false;
    const next = { artist: cleanArtist(r.artist), title: r.title, labels: r.labels, catno: r.catno, format: r.format, media: r.media, year: r.year };
    if (old && canon({ ...old, u: 0 }) === canon({ ...next, u: 0 })) return false;
    this.doc.releases[r.id] = { ...next, u: this.t() };
    return true;
  }
  remember(r: ReleaseFields) {
    if (this.put(r, true)) this.persist(this.doc);
  }

  /* ---------- Collection ---------- */

  listItems(q: { media?: string; sort?: string; q?: string }) {
    const words = (q.q ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const rows = Object.entries(this.doc.items).flatMap(([id, c]) => {
      const r = this.doc.releases[c.releaseId];
      if (!r) return [];
      if (q.media && q.media !== 'all' && r.media !== q.media) return [];
      if (words.length) {
        const hay = [r.artist, r.title, r.labels, r.catno].join('\n').toLowerCase();
        if (!words.every((w) => hay.includes(w) || String(r.year) === w)) return [];
      }
      return [{
        id, releaseId: c.releaseId, artist: r.artist, title: r.title, labels: r.labels, catno: r.catno, format: r.format,
        media: r.media, year: r.year, folder: c.folder, dateAdded: c.dateAdded, rating: c.rating,
        mediaCondition: c.mediaCondition, sleeveCondition: c.sleeveCondition, notes: c.notes, sortKey: artistSortKey(r.artist),
      }];
    });
    const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
    const nullsLast = (a: number | null, b: number | null) => (a === null) === (b === null) ? 0 : a === null ? 1 : -1;
    const sort = q.sort === 'artist' || q.sort === 'year' ? q.sort : 'added';
    rows.sort((a, b) =>
      sort === 'added' ? cmp(b.dateAdded, a.dateAdded) || cmp(a.sortKey, b.sortKey) || cmp(a.title, b.title)
      : sort === 'artist' ? cmp(a.sortKey, b.sortKey) || nullsLast(a.year, b.year) || cmp(a.year ?? 0, b.year ?? 0) || cmp(a.title, b.title)
      : nullsLast(a.year, b.year) || cmp(b.year ?? 0, a.year ?? 0) || cmp(a.sortKey, b.sortKey) || cmp(a.title, b.title));
    return rows.map(({ sortKey: _, ...r }) => r);
  }

  stats() {
    const by = { vinyl: 0, cd: 0, other: 0 };
    for (const c of Object.values(this.doc.items)) {
      const m = this.doc.releases[c.releaseId]?.media;
      if (m) by[m]++;
    }
    const li = this.doc.lastImport;
    return { total: by.vinyl + by.cd + by.other, ...by, lastImport: li ? { at: li.at, filename: li.filename, rows: li.rows } : null };
  }

  /** CSV import: adds and updates, never deletes. A copy is the same if release and date added match. */
  importItems(items: CsvItem[], skipped: ImportSummary['skipped'], filename?: string): ImportSummary {
    let added = 0, updated = 0;
    const seen = new Set<string>();
    for (const it of items) {
      this.put({ id: it.releaseId, artist: it.artist, title: it.title, labels: it.labels, catno: it.catno, format: it.format, media: it.media, year: it.year }, false);
      const key = `${it.releaseId}@${it.dateAdded}`;
      const old = this.doc.items[key];
      const fields = { folder: it.folder, rating: it.rating, mediaCondition: it.mediaCondition, sleeveCondition: it.sleeveCondition, notes: it.notes };
      if (old) {
        if (canon({ ...old, ...fields }) !== canon(old)) this.doc.items[key] = { ...old, ...fields, u: this.t() };
        updated++;
      } else {
        this.doc.items[key] = { releaseId: it.releaseId, dateAdded: it.dateAdded, ...fields, source: 'csv', instanceId: null, u: this.t() };
        added++;
      }
      seen.add(key);
    }
    this.doc.lastImport = { at: this.now(), filename: filename ?? null, rows: items.length, u: this.t() };
    this.commit();
    const notInFile = Object.entries(this.doc.items).filter(([k, c]) => c.source === 'csv' && !seen.has(k)).length;
    return { rows: items.length, added, updated, skipped, notInFile };
  }

  /** Copies read from your Discogs collection: matched by Discogs' instance id, else by album (and date). */
  /**
   * Bring the shelf in step with your Discogs collection. With `removeMissing`, a copy that came from
   * Discogs (it has an instance id) and is no longer there is taken off; copies from a CSV or added by
   * hand that Discogs never matched are always kept, and an empty collection removes nothing.
   */
  applyDiscogsCollection(entries: { release: ReleaseFields; instanceId: number; folder: string; dateAdded: string; rating: number | null; mediaCondition: string; sleeveCondition: string; notes: string }[], opts: { removeMissing?: boolean } = {}): ImportSummary {
    let added = 0, updated = 0, changed = 0, removed = 0;
    const seen = new Set<string>();
    let facts = 0;
    for (const e of entries) {
      if (this.put(e.release, false)) facts++;
      const all = Object.entries(this.doc.items);
      const mine = all.find(([, c]) => c.instanceId === e.instanceId)
        ?? all.filter(([k, c]) => c.releaseId === e.release.id && c.instanceId === null && !seen.has(k))
          .sort(([, a], [, b]) => Number(b.dateAdded === e.dateAdded) - Number(a.dateAdded === e.dateAdded) || (a.dateAdded < b.dateAdded ? -1 : 1))[0];
      const fields = { instanceId: e.instanceId, folder: e.folder, rating: e.rating, mediaCondition: e.mediaCondition, sleeveCondition: e.sleeveCondition, notes: e.notes };
      if (mine) {
        const [k, c] = mine;
        if (canon({ ...c, ...fields }) !== canon(c)) {
          this.doc.items[k] = { ...c, ...fields, u: this.t() };
          changed++;
        }
        seen.add(k);
        updated++;
      } else {
        const k = `${e.release.id}@${e.dateAdded}#${e.instanceId}`;
        this.doc.items[k] = { releaseId: e.release.id, dateAdded: e.dateAdded, source: 'discogs', ...fields, u: this.t() };
        seen.add(k);
        added++;
      }
    }
    if (opts.removeMissing && entries.length > 0) {
      for (const [k, c] of Object.entries(this.doc.items)) {
        if (seen.has(k) || c.instanceId === null) continue;
        delete this.doc.items[k];
        this.doc.gone[`items:${k}`] = this.t();
        removed++;
      }
    }
    // Nothing new: leave the document alone, so a background check doesn't upload anything.
    if (added || changed || removed || facts || this.doc.lastImport?.filename !== 'Discogs sync' || this.doc.lastImport.rows !== entries.length) {
      this.doc.lastImport = { at: this.now(), filename: 'Discogs sync', rows: entries.length, u: this.t() };
      this.commit();
    }
    const notInFile = Object.keys(this.doc.items).filter((k) => !seen.has(k)).length;
    return { rows: entries.length, added, updated, skipped: [], notInFile, changed, removed };
  }

  /* ---------- Listen next ---------- */

  private active() {
    return Object.entries(this.doc.queue).filter(([, q]) => !q.listenedAt)
      .sort(([, a], [, b]) => a.pos - b.pos || (a.addedAt < b.addedAt ? -1 : 1)).map(([k]) => k);
  }
  /** Number the queue 1, 2, 3… again, touching only what moved. */
  private compact(order = this.active()) {
    order.forEach((k, i) => {
      const q = this.doc.queue[k];
      if (q.pos !== i + 1) this.doc.queue[k] = { ...q, pos: i + 1, u: this.t() };
    });
  }

  getQueue() {
    const queue = this.active().map((k) => ({ ...this.albumOrThrow(Number(k)), addedAt: this.doc.queue[k].addedAt }));
    const listened = Object.entries(this.doc.queue).filter(([, q]) => q.listenedAt)
      .sort(([, a], [, b]) => (a.listenedAt! < b.listenedAt! ? 1 : -1))
      .flatMap(([k, q]) => (this.album(Number(k)) ? [{ ...this.album(Number(k))!, listenedAt: q.listenedAt }] : []));
    return { queue, listened };
  }

  queueAdd(id: number, where: 'top' | 'end' = 'end', facts?: ReleaseFields) {
    if (facts) this.put(facts, true);
    this.albumOrThrow(id);
    const order = this.active().filter((k) => k !== String(id));
    if (where === 'top') order.unshift(String(id));
    else order.push(String(id));
    this.doc.queue[id] = { pos: 0, addedAt: this.now(), listenedAt: null, u: this.t() };
    this.compact(order);
    this.commit();
  }

  queueOrder(ids: number[]) {
    const current = this.active();
    const a = [...current].sort().join(','), b = ids.map(String).sort().join(',');
    if (a !== b || new Set(ids).size !== ids.length) throw new BadRequest('The list changed in the meantime. Reload and try again.');
    this.compact(ids.map(String));
    this.commit();
  }

  queueListened(id: number) {
    const q = this.doc.queue[id];
    if (!q || q.listenedAt) throw new NotFound('That album isn’t in Listen next.');
    this.doc.queue[id] = { ...q, listenedAt: this.now(), pos: 0, u: this.t() };
    this.compact();
    this.commit();
  }

  queueRemove(id: number) {
    if (!this.doc.queue[id]) throw new NotFound('That album isn’t in Listen next.');
    delete this.doc.queue[id];
    this.doc.gone[`queue:${id}`] = this.t();
    this.compact();
    this.commit();
  }

  /* ---------- Lists ---------- */

  private list(id: number) {
    const l = this.doc.lists[id];
    if (!l) throw new NotFound('That list doesn’t exist.');
    return l;
  }
  private nameFree(name: string, except?: number) {
    if (Object.entries(this.doc.lists).some(([k, l]) => Number(k) !== except && l.name.toLowerCase() === name.toLowerCase())) {
      throw new BadRequest('You already have a list with that name.');
    }
  }

  getLists() {
    return Object.entries(this.doc.lists).sort(([, a], [, b]) => a.pos - b.pos || (a.createdAt < b.createdAt ? -1 : 1))
      .map(([k, l]) => ({
        id: Number(k), name: l.name, count: l.items.length,
        owned: l.items.filter((i) => this.owned(i.releaseId)).length,
        covers: l.items.slice(0, 4).flatMap((i) => (this.album(i.releaseId) ? [this.album(i.releaseId)!] : [])),
      }));
  }

  createList(name: unknown) {
    const n = cleanName(name);
    this.nameFree(n);
    let id: number;
    do id = 1 + Math.floor(Math.random() * 2_000_000_000); while (this.doc.lists[id] || this.doc.gone[`lists:${id}`]);
    const pos = Math.max(0, ...Object.values(this.doc.lists).map((l) => l.pos)) + 1;
    this.doc.lists[id] = { name: n, createdAt: this.now(), pos, items: [], u: this.t() };
    this.commit();
    return { id, name: n };
  }

  renameList(id: number, name: unknown) {
    const l = this.list(id);
    const n = cleanName(name);
    this.nameFree(n, id);
    this.doc.lists[id] = { ...l, name: n, u: this.t() };
    this.commit();
    return { id, name: n };
  }

  deleteList(id: number) {
    this.list(id);
    delete this.doc.lists[id];
    this.doc.gone[`lists:${id}`] = this.t();
    this.commit();
  }

  getList(id: number) {
    const l = this.list(id);
    return {
      id, name: l.name,
      items: l.items.flatMap((i) => {
        const a = this.album(i.releaseId);
        return a ? [{ ...a, addedAt: i.addedAt, listenedAt: this.doc.queue[i.releaseId]?.listenedAt ?? null }] : [];
      }),
    };
  }

  listAdd(id: number, releaseId: number, facts?: ReleaseFields) {
    const l = this.list(id);
    if (facts) this.put(facts, true);
    this.albumOrThrow(releaseId);
    if (l.items.some((i) => i.releaseId === releaseId)) return;
    this.doc.lists[id] = { ...l, items: [...l.items, { releaseId, addedAt: this.now() }], u: this.t() };
    this.commit();
  }

  listRemove(id: number, releaseId: number) {
    const l = this.list(id);
    if (!l.items.some((i) => i.releaseId === releaseId)) throw new NotFound('That album isn’t on this list.');
    this.doc.lists[id] = { ...l, items: l.items.filter((i) => i.releaseId !== releaseId), u: this.t() };
    this.commit();
  }

  listOrder(id: number, ids: number[]) {
    const l = this.list(id);
    const a = l.items.map((i) => i.releaseId).sort().join(','), b = [...ids].sort().join(',');
    if (a !== b || new Set(ids).size !== ids.length) throw new BadRequest('The list changed in the meantime. Reload and try again.');
    const by = new Map(l.items.map((i) => [i.releaseId, i]));
    this.doc.lists[id] = { ...l, items: ids.map((r) => by.get(r)!), u: this.t() };
    this.commit();
  }

  /** Lists an album is on, its copies and its place in Listen next. */
  whereIs(id: number) {
    const q = this.doc.queue[id];
    return {
      copyDetails: Object.entries(this.doc.items).filter(([, c]) => c.releaseId === id)
        .sort(([, a], [, b]) => (a.dateAdded < b.dateAdded ? -1 : 1))
        .map(([k, c]) => ({ id: k, folder: c.folder, dateAdded: c.dateAdded, rating: c.rating, mediaCondition: c.mediaCondition, sleeveCondition: c.sleeveCondition, notes: c.notes })),
      queue: q ? { position: q.listenedAt ? null : q.pos, listenedAt: q.listenedAt } : null,
      lists: Object.entries(this.doc.lists).filter(([, l]) => l.items.some((i) => i.releaseId === id)).map(([k]) => Number(k)),
    };
  }

  /* ---------- Vinyl or CD decisions ---------- */

  decision(key: string) {
    const d = this.doc.decisions[key];
    if (!d) return null;
    const { u: _, ...rest } = d;
    return rest;
  }
  decisions() { return this.doc.decisions; }

  saveDecision(key: string, body: Record<string, unknown>) {
    if (!/^[mr]\d+$/.test(key)) throw new BadRequest('Bad album key.');
    const price = (v: unknown) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n < 100_000 ? Math.round(n * 100) / 100 : null;
    };
    const id = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);
    const side = (v: unknown) => ((v === 'vinyl' || v === 'cd' || v === 'wait' || v === 'skip' ? v : null) as Choice | null);
    const given = body.answers as Record<string, unknown> | undefined;
    const answers: Decision['answers'] = {};
    for (const k of ['artwork', 'fullPlay', 'skip'] as const) {
      const a = given?.[k];
      if (typeof a === 'boolean') answers[k] = a;
    }
    for (const k of QUESTIONS) if (isLevel(given?.[k])) answers[k] = given![k] as Level;
    const choice = side(body.choice);
    const why = choice === 'vinyl' || choice === 'cd' ? REASONS[choice].find((r) => r.why === body.why)?.why ?? null : null;
    const next = {
      vinylId: id(body.vinylId), cdId: id(body.cdId), answers, shopVinyl: price(body.shopVinyl), shopCd: price(body.shopCd),
      shipVinyl: price(body.shipVinyl), shipCd: price(body.shipCd), choice, why, recommended: side(body.recommended),
      ...(choice === 'wait' && (body.waitSide === 'vinyl' || body.waitSide === 'cd') && id(body.waitId)
        ? { waitSide: body.waitSide as 'vinyl' | 'cd', waitId: id(body.waitId)! } : {}),
    };
    // Looking at an old decision isn't a change: leave its date alone.
    const old = this.doc.decisions[key];
    if (!old || canon({ ...old, updatedAt: 0, u: 0 }) !== canon({ ...next, updatedAt: 0, u: 0 })) {
      this.doc.decisions[key] = { ...next, updatedAt: this.now(), u: this.t() };
      this.commit();
    }
    return this.decision(key)!;
  }

  /* ---------- What usually matters to you ---------- */

  taste(): Taste | null {
    if (!this.doc.taste) return null;
    const { u: _, ...t } = this.doc.taste;
    return { ...BASE_TASTE, ...t };
  }
  /** Saving counts as having dealt with every overrule so far. */
  saveTaste(body: Taste): Taste {
    const pick = <T,>(v: T, ok: boolean, d: T) => (ok ? v : d);
    const level = (k: 'sleeve' | 'ease' | 'cost' | 'space') => pick(body[k], isLevel(body[k]), BASE_TASTE[k]);
    const usual = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 100_000 ? Math.round(v * 100) / 100 : null);
    const u = this.t();
    this.doc.taste = {
      sound: pick(body.sound, [-2, -1, 0, 1, 2].includes(body.sound), BASE_TASTE.sound),
      sleeve: level('sleeve'), ease: level('ease'), cost: level('cost'), space: level('space'),
      vinylPrice: usual(body.vinylPrice), cdPrice: usual(body.cdPrice), learnedAt: u, u,
    };
    this.commit();
    return this.taste()!;
  }

  /** Copies on your shelf per format: of this album, and of anything by this artist. */
  shelfFacts(artist: string, title: string, releaseIds: Set<number>) {
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const owned = { vinyl: 0, cd: 0 }, byArtist = { vinyl: 0, cd: 0 };
    for (const c of Object.values(this.doc.items)) {
      const r = this.doc.releases[c.releaseId];
      if (!r || r.media === 'other') continue;
      const sameArtist = same(r.artist, artist);
      if (releaseIds.has(c.releaseId) || (sameArtist && same(r.title, title))) owned[r.media]++;
      else if (sameArtist && !/^various/i.test(artist)) byArtist[r.media]++;
    }
    return { owned, artist: byArtist };
  }
}
