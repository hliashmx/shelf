// "Pick for me": one album from the shelf, chosen at random but leaning away from what you played lately.
import type { Album, Item } from './api.ts';

export interface PickHistory {
  /** releases in Listen next now (left out: they're already lined up) */
  queued: Set<number>;
  /** release → when you marked it listened (ISO / "YYYY-MM-DD HH:MM:SS") */
  listened: Map<number, string>;
}

export function historyFrom(q: { queue: Album[]; listened: Album[] }): PickHistory {
  const listened = new Map<number, string>();
  for (const a of q.listened) if (a.listenedAt) listened.set(a.releaseId, a.listenedAt);
  return { queued: new Set(q.queue.map((a) => a.releaseId)), listened };
}

/** How likely an album is to come up: 1 if never marked listened, rising back to 1 over 60 days after a listen. */
export function weight(releaseId: number, h: PickHistory, now = Date.now()): number {
  const at = h.listened.get(releaseId);
  if (!at) return 1;
  const t = Date.parse(at.includes('T') ? at : at.replace(' ', 'T') + 'Z');
  if (Number.isNaN(t)) return 1;
  const days = (now - t) / 86_400_000;
  return Math.min(1, Math.max(0.05, days / 60));
}

/**
 * One album from `items` (the shelf as filtered on screen; several copies of a release count once).
 * Albums in Listen next and those in `skip` (already shown this round) are left out while others remain.
 */
export function pickAlbum(items: Item[], h: PickHistory, skip: Set<number> = new Set(), rnd = Math.random, now = Date.now()): Item | null {
  const byRelease = new Map<number, Item>();
  for (const it of items) if (!byRelease.has(it.releaseId)) byRelease.set(it.releaseId, it);
  const all = [...byRelease.values()];
  let pool = all.filter((it) => !h.queued.has(it.releaseId) && !skip.has(it.releaseId));
  if (pool.length === 0) pool = all.filter((it) => !skip.has(it.releaseId));
  if (pool.length === 0) pool = all;
  if (pool.length === 0) return null;
  const ws = pool.map((it) => weight(it.releaseId, h, now));
  let r = rnd() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= ws[i];
    if (r < 0) return pool[i];
  }
  return pool[pool.length - 1];
}
