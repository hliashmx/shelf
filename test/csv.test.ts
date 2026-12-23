import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { artistSortKey, classifyMedia, cleanArtist, parseDiscogsCsv, parseYear } from '../web/src/core/csv.ts';
import { Store } from '../web/src/core/store.ts';
import { badge, parseFormat } from '../web/src/formats.ts';

const SAMPLE = readFileSync(new URL('./fixtures/sample.csv', import.meta.url), 'utf8');

describe('format classification', () => {
  it.each([
    ['LP, Album, RE', 'vinyl'],
    ['2xLP, Album, GZ ', 'vinyl'],
    ['12", Single', 'vinyl'],
    ['7", Single', 'vinyl'],
    ['LP + LP + Album, Ltd, RE, 25t', 'vinyl'],
    ['CD, Album, RE, RM, Sof', 'cd'],
    ['2xCD, Comp', 'cd'],
    ['Cass, Album', 'other'],
  ])('%s → %s', (f, m) => expect(classifyMedia(f)).toBe(m));
});

describe('helpers', () => {
  it('cleans Discogs artist numbering', () => {
    expect(cleanArtist('Harbour Lights (12)')).toBe('Harbour Lights');
    expect(cleanArtist('North, South & Co')).toBe('North, South & Co');
  });
  it('sorts "The X" under X', () => expect(artistSortKey('The Night Owls')).toBe('night owls'));
  it('treats year 0 as unknown', () => {
    expect(parseYear('0')).toBeNull();
    expect(parseYear('1982')).toBe(1982);
  });
  it('makes badges', () => {
    expect(badge('2xLP, Album')).toBe('2×LP');
    expect(badge('LP, Bro + LP, Bro + Album, Ltd, RE, RP, Gat')).toBe('2×LP');
    expect(badge('12", Single')).toBe('12"');
    expect(badge('Vinyl, LP, Album')).toBe('LP');
    expect(badge('Vinyl, Album')).toBe('Vinyl');
    expect(parseFormat('LP, Album, RE, RM, 180').words).toEqual(['Album', 'Reissue', 'Remastered', '180 g']);
  });
});

describe('CSV import', () => {
  it('parses quoted fields and skips rows without release_id', () => {
    const { items, skipped } = parseDiscogsCsv(SAMPLE);
    expect(items).toHaveLength(4);
    expect(skipped).toEqual([{ line: 6, reason: 'no release_id' }]);
    expect(items[0]).toMatchObject({ releaseId: 1001, labels: 'North Room', catno: 'NRM003LP, NRM003LPI' });
    expect(items[1].format).toBe('12", Single');
  });

  it('rejects files that are not Discogs exports', () => {
    expect(() => parseDiscogsCsv('name,email\na,b\n')).toThrow(/Discogs collection export/);
  });

  it('is idempotent and never deletes', () => {
    const db = new Store();
    const { items, skipped } = parseDiscogsCsv(SAMPLE);
    expect(db.importItems(items, skipped)).toMatchObject({ added: 4, updated: 0 });
    expect(db.importItems(items, skipped)).toMatchObject({ added: 0, updated: 4 });
    const smaller = db.importItems(items.slice(0, 2), []);
    expect(smaller).toMatchObject({ added: 0, updated: 2, notInFile: 2 });
    expect(db.listItems({})).toHaveLength(4);
  });

  it('filters, sorts and searches', () => {
    const db = new Store();
    const { items } = parseDiscogsCsv(SAMPLE);
    db.importItems(items, []);
    expect(db.listItems({ media: 'cd' }).map((r) => r.title)).toEqual(['Northern Light']);
    expect(db.listItems({ sort: 'artist' }).map((r) => r.artist)).toEqual([
      'Alma Vey', 'Harbour Lights', 'The Night Owls', 'Paper Moons With The Lanterns',
    ]);
    expect(db.listItems({ sort: 'year' })[0]).toMatchObject({ year: 2026 });
    expect(db.listItems({ q: 'glasshouse' })).toHaveLength(1);
    expect(db.listItems({ q: '100%' })).toHaveLength(0);
    expect(db.listItems({ sort: 'added' }).map((r) => r.releaseId)).toEqual([1001, 1111, 1002, 2222]);
  });
});
