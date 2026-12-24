// How the wishlist is filtered and ordered, and when a waiting album is worth another look.

import type { Choice } from './core/store.ts';
import type { Side } from './recommend.ts';

export type Status = 'undecided' | 'waiting' | 'decided';
export const statusOf = (c: Choice | null): Status => (c === null ? 'undecided' : c === 'wait' ? 'waiting' : 'decided');

/** What to check for an album you're waiting on. `max` is null if you haven't said what you normally pay. */
export interface Wait { side: Side; releaseId: number; max: number | null; ship: number }

export type Checked = { price: number | null } | 'error' | undefined; // undefined = not checked yet

export function waitState(w: Wait | null, c: Checked): { state: 'unknown' | 'checking' | 'none' | 'in' | 'over' | 'price'; price: number | null } {
  if (!w || c === 'error') return { state: 'unknown', price: null };
  if (!c) return { state: 'checking', price: null };
  if (c.price === null) return { state: 'none', price: null };
  const price = Math.round((c.price + w.ship) * 100) / 100;
  return { state: w.max === null ? 'price' : price <= w.max ? 'in' : 'over', price };
}

/** Keeps the order given, but skipped albums go last and, while waiting, those in range go first. */
export function arrange<T extends { decided: Choice | null }>(items: T[], inRange: (i: T) => boolean): T[] {
  const rank = (i: T) => (i.decided === 'skip' ? 2 : i.decided === 'wait' && inRange(i) ? 0 : 1);
  return [...items].sort((a, b) => rank(a) - rank(b));
}
