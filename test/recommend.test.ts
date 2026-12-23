import { describe, expect, it } from 'vitest';
import { bestPrice, recommend } from '../web/src/recommend.ts';

const none = { vinyl: null, cd: null };

describe('recommend', () => {
  it('artwork + full play → vinyl, with both reasons in one sentence', () => {
    const r = recommend({ artwork: true, fullPlay: true, skip: false }, none);
    expect(r.side).toBe('vinyl');
    expect(r.reason).toMatch(/^Vinyl, because you want the artwork .* and you’ll play it start to finish\.$/);
  });
  it('only skipping → CD', () => {
    expect(recommend({ artwork: false, fullPlay: false, skip: true }, none).side).toBe('cd');
  });
  it('two vinyl reasons beat one CD reason', () => {
    const r = recommend({ artwork: true, fullPlay: true, skip: true }, none);
    expect(r.side).toBe('vinyl');
    expect(r.reason).toContain('outweighs skipping');
  });
  it('mentions when the recommended format costs more', () => {
    const r = recommend({ artwork: true }, { vinyl: 32, cd: 12.5 });
    expect(r.side).toBe('vinyl');
    expect(r.reason).toContain('€19.50 more');
  });
  it('a draw is settled by price', () => {
    const r = recommend({ artwork: true, skip: true }, { vinyl: 30, cd: 11 });
    expect(r.side).toBe('cd');
    expect(r.reason).toContain('€11');
    expect(recommend({}, { vinyl: 9, cd: 11 }).side).toBe('vinyl');
  });
  it('a draw without prices never invents one', () => {
    const r = recommend({ artwork: true, skip: true }, { vinyl: 20, cd: null });
    expect(r.side).toBe('cd');
    expect(r.reason).toMatch(/no price to compare/);
    expect(r.reason).not.toMatch(/€/);
  });
  it('only one format exists', () => {
    expect(recommend({ artwork: true }, none, { vinyl: false, cd: true }).side).toBe('cd');
    expect(recommend({ skip: true }, none, { vinyl: true, cd: false }).side).toBe('vinyl');
  });
  it('every reason is one sentence', () => {
    for (const a of [{}, { artwork: true }, { fullPlay: true }, { skip: true }, { artwork: true, skip: true }]) {
      for (const p of [none, { vinyl: 20, cd: 10 }]) {
        const { reason } = recommend(a, p);
        expect(reason.match(/[.!?](\s|$)/g)).toHaveLength(1);
      }
    }
  });
  it('bestPrice picks the lower known price', () => {
    expect(bestPrice(13.76, 12)).toBe(12);
    expect(bestPrice(null, undefined)).toBeNull();
    expect(bestPrice(0, 15)).toBe(15);
  });
});
