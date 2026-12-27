import { describe, expect, it } from 'vitest';
import { pickAlbum, weight, type PickHistory } from '../web/src/pick.ts';
import type { Item } from '../web/src/api.ts';

const item = (releaseId: number, id = `c${releaseId}`): Item => ({
  id, releaseId, artist: `Artist ${releaseId}`, title: `Album ${releaseId}`, labels: '', catno: '', format: 'LP',
  media: 'vinyl', year: 2000, folder: '', dateAdded: '', rating: null, mediaCondition: '', sleeveCondition: '', notes: '',
} as Item);
const NOW = Date.parse('2026-12-27T12:00:00Z');
const none: PickHistory = { queued: new Set(), listened: new Map() };

describe('weight', () => {
  it('is 1 for albums never marked listened', () => expect(weight(1, none, NOW)).toBe(1));
  it('is low right after a listen and back to 1 after 60 days', () => {
    const h: PickHistory = { queued: new Set(), listened: new Map([[1, '2026-12-27 10:00:00'], [2, '2026-10-01 10:00:00']]) };
    expect(weight(1, h, NOW)).toBe(0.05);
    expect(weight(2, h, NOW)).toBe(1);
  });
});

describe('pickAlbum', () => {
  it('returns null for an empty shelf', () => expect(pickAlbum([], none)).toBeNull());
  it('counts several copies of a release once', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 50; i++) seen.add(pickAlbum([item(1, 'a'), item(1, 'b'), item(2)], none, new Set(), () => i / 50)!.releaseId);
    expect([...seen].sort()).toEqual([1, 2]);
  });
  it('leaves out albums already in Listen next and ones shown this round', () => {
    const h: PickHistory = { queued: new Set([1]), listened: new Map() };
    for (let i = 0; i < 20; i++) expect(pickAlbum([item(1), item(2), item(3)], h, new Set([2]), () => i / 20)!.releaseId).toBe(3);
  });
  it('still picks when everything is queued or shown', () => {
    const h: PickHistory = { queued: new Set([1, 2]), listened: new Map() };
    expect(pickAlbum([item(1), item(2)], h, new Set([1, 2]))).not.toBeNull();
  });
  it('leans away from albums just listened to', () => {
    const h: PickHistory = { queued: new Set(), listened: new Map([[1, '2026-12-27 11:00:00']]) };
    let ones = 0;
    for (let i = 0; i < 1000; i++) if (pickAlbum([item(1), item(2)], h, new Set(), () => i / 1000, NOW)!.releaseId === 1) ones++;
    expect(ones).toBeLessThan(60);
  });
});
