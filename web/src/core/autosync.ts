// Keeps the shelf and the wishlist in step with Discogs without a button:
// when the app opens or comes back to the front, at most every 30 minutes,
// it reads your collection (one request per 100 records) and your wantlist.
// Nothing on Discogs is ever changed. Off with Settings → Discogs.

import type { Catalog, SyncStorage } from './catalog.ts';
import type { ImportSummary } from './store.ts';

export const AUTO_EVERY_MS = 30 * 60_000;
const AT = 'shelf:discogsSyncAt';
const OFF = 'shelf:discogsAuto';
const LAST = 'shelf:discogsSyncLast';

export interface AutoStatus {
  on: boolean;
  running: boolean;
  at: number | null;
  last: { added: number; changed: number; removed: number; rows: number } | null;
  error: string | null;
}

export class DiscogsAutoSync {
  private catalog: Catalog;
  private ls: SyncStorage;
  private now: () => number;
  private running: Promise<ImportSummary | null> | null = null;
  private error: string | null = null;
  private listeners = new Set<() => void>();
  private done = new Set<(r: ImportSummary) => void>();

  constructor(catalog: Catalog, ls: SyncStorage, now: () => number = () => Date.now()) {
    this.catalog = catalog;
    this.ls = ls;
    this.now = now;
  }

  get on() { return this.ls.getItem(OFF) !== 'off'; }
  set on(v: boolean) {
    if (v) this.ls.removeItem(OFF);
    else this.ls.setItem(OFF, 'off');
    this.emit();
  }

  status(): AutoStatus {
    let last: AutoStatus['last'] = null;
    try { last = JSON.parse(this.ls.getItem(LAST) ?? 'null'); } catch { /* ignore */ }
    const at = Number(this.ls.getItem(AT)) || null;
    return { on: this.on, running: !!this.running, at, last, error: this.error };
  }

  onStatus(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  /** Called after each sync that went through, with what it did. */
  onDone(fn: (r: ImportSummary) => void) {
    this.done.add(fn);
    return () => void this.done.delete(fn);
  }
  private emit() { for (const fn of this.listeners) fn(); }

  /** Sync if it's switched on, Discogs is connected and the last sync is old enough. */
  maybe(): Promise<ImportSummary | null> {
    if (!this.on || !this.catalog.discogs.connected) return Promise.resolve(null);
    const at = Number(this.ls.getItem(AT)) || 0;
    if (this.now() - at < AUTO_EVERY_MS) return Promise.resolve(null);
    return this.run();
  }

  /** Sync now, whatever the time (the button in Settings). */
  run(): Promise<ImportSummary | null> {
    if (this.running) return this.running;
    // Stamp the start, so other tabs and a failing connection don't retry in a loop.
    this.ls.setItem(AT, String(this.now()));
    this.error = null;
    this.running = (async () => {
      try {
        const r = await this.catalog.syncCollection({ removeMissing: true });
        this.ls.setItem(LAST, JSON.stringify({ added: r.added, changed: r.changed ?? 0, removed: r.removed ?? 0, rows: r.rows }));
        // Fetch the wishlist too, so it's fresh when you open it.
        await this.catalog.wantlist({ force: true }).catch(() => undefined);
        for (const fn of this.done) fn(r);
        return r;
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e);
        return null;
      } finally {
        this.running = null;
        this.emit();
      }
    })();
    this.emit();
    return this.running;
  }
}
